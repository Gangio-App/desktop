import { type JSONSchema } from "json-schema-typed";

import { ipcMain } from "electron";
import Store from "electron-store";

import { destroyDiscordRpc, initDiscordRpc } from "./discordRpc";
import { mainWindow } from "./window";

const schema = {
  firstLaunch: {
    type: "boolean",
  } as JSONSchema.Boolean,
  customFrame: {
    type: "boolean",
  } as JSONSchema.Boolean,
  minimiseToTray: {
    type: "boolean",
  } as JSONSchema.Boolean,
  startMinimisedToTray: {
    type: "boolean",
  } as JSONSchema.Boolean,
  spellchecker: {
    type: "boolean",
  } as JSONSchema.Boolean,
  hardwareAcceleration: {
    type: "boolean",
  } as JSONSchema.Boolean,
  discordRpc: {
    type: "boolean",
  } as JSONSchema.Boolean,
  windowState: {
    type: "object",
    properties: {
      x: {
        type: "number",
      } as JSONSchema.Number,
      y: {
        type: "number",
      } as JSONSchema.Number,
      width: {
        type: "number",
      } as JSONSchema.Number,
      height: {
        type: "number",
      } as JSONSchema.Number,
      isMaximised: {
        type: "boolean",
      } as JSONSchema.Boolean,
    },
  } as JSONSchema.Object,
};

const DEFAULTS: DesktopConfig = {
  firstLaunch: true,
  customFrame: true,
  minimiseToTray: true,
  startMinimisedToTray: false,
  spellchecker: true,
  hardwareAcceleration: true,
  discordRpc: true,
  windowState: {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    isMaximised: false,
  },
};

// electron-store typings do not work with this TS setup, so use a narrow shim
const store = new Store({ schema, defaults: DEFAULTS }) as never as {
  get<K extends keyof DesktopConfig>(key: K): DesktopConfig[K];
  set<K extends keyof DesktopConfig>(key: K, value: DesktopConfig[K]): void;
};

/**
 * Keys the web app may change through `desktopConfig.set`.
 * `windowState` and `firstLaunch` are managed by the desktop app itself.
 */
const RENDERER_WRITABLE: ReadonlySet<keyof DesktopConfig> = new Set([
  "customFrame",
  "minimiseToTray",
  "startMinimisedToTray",
  "spellchecker",
  "hardwareAcceleration",
  "discordRpc",
]);

/**
 * How long to wait after the last move/resize before writing the window
 * position to disk. electron-store writes synchronously, so saving on every
 * move event made dragging and resizing the window stutter.
 */
const WINDOW_STATE_SAVE_DELAY_MS = 500;

class Config {
  // in-memory copy of the window state, flushed to disk with a delay
  private pendingWindowState: DesktopConfig["windowState"] | undefined;
  private windowStateTimer: NodeJS.Timeout | undefined;

  /**
   * Send the current configuration to the web app
   */
  sync() {
    if (!mainWindow || mainWindow.isDestroyed()) return;

    mainWindow.webContents.send("config", this.snapshot());
  }

  snapshot(): DesktopConfig {
    return {
      firstLaunch: this.firstLaunch,
      customFrame: this.customFrame,
      minimiseToTray: this.minimiseToTray,
      startMinimisedToTray: this.startMinimisedToTray,
      spellchecker: this.spellchecker,
      hardwareAcceleration: this.hardwareAcceleration,
      discordRpc: this.discordRpc,
      windowState: this.windowState,
    };
  }

  private write<K extends keyof DesktopConfig>(
    key: K,
    value: DesktopConfig[K],
  ) {
    if (store.get(key) === value) return;
    store.set(key, value);
    this.sync();
  }

  get firstLaunch() {
    return store.get("firstLaunch");
  }

  set firstLaunch(value: boolean) {
    this.write("firstLaunch", value);
  }

  get customFrame() {
    return store.get("customFrame");
  }

  set customFrame(value: boolean) {
    this.write("customFrame", value);
  }

  get minimiseToTray() {
    return store.get("minimiseToTray");
  }

  set minimiseToTray(value: boolean) {
    this.write("minimiseToTray", value);
  }

  get startMinimisedToTray() {
    return store.get("startMinimisedToTray");
  }

  set startMinimisedToTray(value: boolean) {
    this.write("startMinimisedToTray", value);
  }

  get spellchecker() {
    return store.get("spellchecker");
  }

  set spellchecker(value: boolean) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.session.setSpellCheckerEnabled(value);
    }

    this.write("spellchecker", value);
  }

  get hardwareAcceleration() {
    return store.get("hardwareAcceleration");
  }

  set hardwareAcceleration(value: boolean) {
    this.write("hardwareAcceleration", value);
  }

  get discordRpc() {
    return store.get("discordRpc");
  }

  set discordRpc(value: boolean) {
    const changed = store.get("discordRpc") !== value;
    this.write("discordRpc", value);

    if (!changed) return;
    if (value) {
      initDiscordRpc();
    } else {
      destroyDiscordRpc();
    }
  }

  get windowState() {
    return this.pendingWindowState ?? store.get("windowState");
  }

  /**
   * Remember the window position. Written to disk with a short delay and
   * never pushed to the web app, which does not use it.
   */
  set windowState(value: DesktopConfig["windowState"]) {
    this.pendingWindowState = value;
    clearTimeout(this.windowStateTimer);
    this.windowStateTimer = setTimeout(
      () => this.flushWindowState(),
      WINDOW_STATE_SAVE_DELAY_MS,
    );
  }

  /**
   * Write a pending window state to disk now (used when quitting)
   */
  flushWindowState() {
    clearTimeout(this.windowStateTimer);
    this.windowStateTimer = undefined;
    if (!this.pendingWindowState) return;
    store.set("windowState", this.pendingWindowState);
    this.pendingWindowState = undefined;
  }
}

export const config = new Config();

ipcMain.on("config", (_, newConfig: Partial<DesktopConfig>) => {
  if (!newConfig || typeof newConfig !== "object") return;

  for (const [key, value] of Object.entries(newConfig)) {
    const k = key as keyof DesktopConfig;
    // ignore unknown keys, desktop-managed keys and wrongly typed values
    if (!RENDERER_WRITABLE.has(k) || typeof value !== "boolean") continue;
    (config as unknown as Record<string, boolean>)[k] = value;
  }
});

// let the preload read the config synchronously, so the web app never sees
// an empty config before the first push
ipcMain.on("config:get", (event) => {
  event.returnValue = config.snapshot();
});
