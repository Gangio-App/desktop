import { join } from "node:path";

import {
  BrowserWindow,
  Menu,
  MenuItem,
  type MenuItemConstructorOptions,
  app,
  clipboard,
  desktopCapturer,
  ipcMain,
  nativeImage,
  powerMonitor,
} from "electron";

import windowIconAsset from "../../assets/desktop/hicolor/512x512.png?asset";

import { config } from "./config";
import {
  attachConnectionGuard,
  handleRendererGone,
  reloadMainWindow,
} from "./connection";
import { GANGIO_ORIGIN } from "./domain";
import { updateTrayMenu } from "./tray";
import { restartToUpdate } from "./updater";

// global reference to main window
export let mainWindow: BrowserWindow;

// currently in-use build
// (GANGIO_ORIGIN_OVERRIDE points development builds at a test server, used to
// try the connection screen with a refused port, a 502 or a missing host)
export const BUILD_URL = new URL(
  app.commandLine.hasSwitch("force-server")
    ? app.commandLine.getSwitchValue("force-server")
    : !app.isPackaged && process.env.GANGIO_ORIGIN_OVERRIDE
      ? `${process.env.GANGIO_ORIGIN_OVERRIDE.replace(/\/+$/, "")}/app`
      : /*MAIN_WINDOW_VITE_DEV_SERVER_URL ??*/ `${GANGIO_ORIGIN}/app`,
);

// internal window state
let shouldQuit = false;

/** dark surface of the web app (and of the connection screen) */
export const THEME_BACKGROUND = "#1e1f22";

// load the window icon
const windowIcon = nativeImage.createFromDataURL(windowIconAsset);

/**
 * Pauses every CSS animation while the window is not focused, like Discord
 * does with animated avatars. Decorative animations (name effects, role
 * shimmer, boosted banners) otherwise keep the GPU busy all day.
 */
const PAUSE_ANIMATIONS_CSS =
  "*, *::before, *::after { animation-play-state: paused !important; }";
let pauseCssKey: string | undefined;

async function setAnimationsPaused(paused: boolean) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const contents = mainWindow.webContents;

  try {
    if (paused && !pauseCssKey) {
      pauseCssKey = "pending";
      const key = await contents.insertCSS(PAUSE_ANIMATIONS_CSS);
      // focus came back while we were inserting
      if (pauseCssKey !== "pending") {
        await contents.removeInsertedCSS(key);
      } else {
        pauseCssKey = key;
      }
    } else if (!paused && pauseCssKey) {
      const key = pauseCssKey;
      pauseCssKey = undefined;
      if (key !== "pending") await contents.removeInsertedCSS(key);
    }
  } catch {
    // page navigated or window closed, inserted CSS is gone with it
    pauseCssKey = undefined;
  }
}

/**
 * Create the main application window
 */
export function createMainWindow(options?: { show?: boolean }) {
  // (CLI arg --hidden or config)
  const startHidden =
    app.commandLine.hasSwitch("hidden") || config.startMinimisedToTray;

  const shouldShow = options?.show ?? !startHidden;

  const state = config.windowState;
  const hasSize = state.width > 0 && state.height > 0;
  const hasPosition = state.x > 0 || state.y > 0;

  // create the window with its last size and position straight away,
  // instead of resizing it afterwards (that caused a visible jump)
  mainWindow = new BrowserWindow({
    minWidth: 300,
    minHeight: 300,
    width: hasSize ? state.width : 1280,
    height: hasSize ? state.height : 720,
    ...(hasPosition ? { x: state.x, y: state.y } : { center: true }),
    // same dark surface as the app and the connection screen: no white flash
    backgroundColor: THEME_BACKGROUND,
    frame: !config.customFrame,
    icon: windowIcon,
    show: shouldShow,
    webPreferences: {
      // relative to `.vite/build`
      preload: join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: config.spellchecker,
    },
  });

  // hide the options
  mainWindow.setMenu(null);

  // maximise the window if it was maximised before
  // (a hidden window is maximised when it is first revealed instead)
  if (shouldShow && state.isMaximised) {
    mainWindow.maximize();
  }

  // show the connection screen instead of a blank page when loading fails
  attachConnectionGuard(mainWindow, BUILD_URL, () => config.customFrame);

  // load the entrypoint (a failure is handled by the connection screen)
  mainWindow.loadURL(BUILD_URL.toString()).catch((): undefined => undefined);

  // minimise window to tray
  mainWindow.on("close", (event) => {
    config.flushWindowState();
    if (!shouldQuit && config.minimiseToTray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  // update tray menu when window is shown/hidden
  mainWindow.on("show", updateTrayMenu);
  mainWindow.on("hide", updateTrayMenu);

  // keep track of window state (written to disk with a delay, see config.ts)
  function generateState() {
    if (mainWindow.isDestroyed() || mainWindow.isMinimized()) return;
    const isMaximised = mainWindow.isMaximized();
    // keep the restored bounds while maximised, so un-maximising after a
    // restart returns to the size the user picked
    const bounds = isMaximised
      ? mainWindow.getNormalBounds()
      : mainWindow.getBounds();
    config.windowState = {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      isMaximised,
    };
  }

  mainWindow.on("maximize", generateState);
  mainWindow.on("unmaximize", generateState);

  // tell the page when the window is (un)maximised, so the title bar button
  // stays right also when the user maximises with a double click or Win+Up
  const sendMaximised = () => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send("maximised-change", mainWindow.isMaximized());
    }
  };
  mainWindow.on("maximize", sendMaximised);
  mainWindow.on("unmaximize", sendMaximised);
  mainWindow.on("moved", generateState);
  mainWindow.on("resized", generateState);

  // pause decorative animations while the window is in the background
  mainWindow.on("blur", () => setAnimationsPaused(true));
  mainWindow.on("focus", () => setAnimationsPaused(false));
  mainWindow.webContents.on("did-start-navigation", (_e, _url, inPlace, isMainFrame) => {
    if (isMainFrame && !inPlace) pauseCssKey = undefined;
  });
  mainWindow.webContents.on("did-finish-load", () => {
    if (!mainWindow.isFocused()) setAnimationsPaused(true);
  });

  // rebind zoom controls to be more sensible
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const mod = input.control || input.meta;

    if (mod && (input.key === "=" || input.key === "+")) {
      // zoom in (+)
      event.preventDefault();
      mainWindow.webContents.setZoomLevel(
        Math.min(mainWindow.webContents.getZoomLevel() + 1, 5),
      );
    } else if (mod && input.key === "-") {
      // zoom out (-)
      event.preventDefault();
      mainWindow.webContents.setZoomLevel(
        Math.max(mainWindow.webContents.getZoomLevel() - 1, -5),
      );
    } else if (mod && input.key === "0") {
      // reset zoom to default.
      event.preventDefault();
      mainWindow.webContents.setZoomLevel(0);
    } else if (input.key === "F5" || (mod && input.key.toLowerCase() === "r")) {
      event.preventDefault();
      // on the connection screen this retries instead of reloading it
      reloadMainWindow();
    } else if (
      !app.isPackaged &&
      (input.key === "F12" ||
        (mod && input.shift && input.key.toLowerCase() === "i"))
    ) {
      event.preventDefault();
      mainWindow.webContents.toggleDevTools();
    }
  });

  // send the config
  mainWindow.webContents.on("did-finish-load", () => config.sync());

  // context menu: spellcheck suggestions plus the usual edit actions
  mainWindow.webContents.on("context-menu", (_, params) => {
    const menu = new Menu();
    const contents = mainWindow.webContents;

    // add all suggestions
    for (const suggestion of params.dictionarySuggestions) {
      menu.append(
        new MenuItem({
          label: suggestion,
          click: () => contents.replaceMisspelling(suggestion),
        }),
      );
    }

    // allow users to add the misspelled word to the dictionary
    if (params.misspelledWord) {
      menu.append(
        new MenuItem({
          label: "Add to dictionary",
          click: () =>
            contents.session.addWordToSpellCheckerDictionary(
              params.misspelledWord,
            ),
        }),
      );
    }

    const edit: MenuItemConstructorOptions[] = [];
    if (params.isEditable) {
      if (params.editFlags.canCut) edit.push({ label: "Cut", role: "cut" });
      if (params.editFlags.canCopy) edit.push({ label: "Copy", role: "copy" });
      if (params.editFlags.canPaste)
        edit.push({ label: "Paste", role: "paste" });
      if (params.editFlags.canSelectAll)
        edit.push({ label: "Select all", role: "selectAll" });
    } else if (params.selectionText.trim()) {
      edit.push({ label: "Copy", role: "copy" });
    }

    if (params.linkURL && /^https?:/.test(params.linkURL)) {
      edit.push({
        label: "Copy link",
        // clipboard.writeText returns a Promise since Electron 44
        click: () => void Promise.resolve(clipboard.writeText(params.linkURL)).catch((): undefined => undefined),
      });
    }

    if (edit.length) {
      if (menu.items.length) menu.append(new MenuItem({ type: "separator" }));
      for (const item of edit) menu.append(new MenuItem(item));
    }

    // add an option to toggle spellchecker
    if (params.isEditable) {
      if (menu.items.length) menu.append(new MenuItem({ type: "separator" }));
      menu.append(
        new MenuItem({
          label: config.spellchecker
            ? "Turn off spellcheck"
            : "Turn on spellcheck",
          click() {
            config.spellchecker = !config.spellchecker;
          },
        }),
      );
    }

    // show menu if we've generated enough entries
    if (menu.items.length > 0) {
      menu.popup({ window: mainWindow });
    }
  });

  // the page crashed or was killed (out of memory, GPU reset...): reload it
  // instead of leaving the user on a blank window; after repeated crashes
  // the connection screen shows GNG-CRASH instead of a reload loop
  mainWindow.webContents.on("render-process-gone", (_e, details) => {
    console.error("[window] renderer gone:", details.reason, details.exitCode);
    handleRendererGone(details);
  });

  mainWindow.on("unresponsive", () =>
    console.warn("[window] page is not responding"),
  );
  mainWindow.on("responsive", () => console.info("[window] page responsive"));
}

/**
 * IPC handlers are registered once for the lifetime of the app. They used to
 * be registered every time the window was created, which threw on macOS
 * when the window was re-opened from the dock.
 */
function registerIpcHandlers() {
  const win = () =>
    mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;

  ipcMain.on("minimise", () => win()?.minimize());
  ipcMain.on("maximise", () => {
    const w = win();
    if (!w) return;
    // The web app also calls maximise() when a notification is clicked, to
    // bring the window forward. Toggling then un-maximised the window, so
    // while the window is in the background only bring it to the front.
    if (!w.isVisible() || w.isMinimized() || !w.isFocused()) {
      bringToFront();
      return;
    }
    if (w.isMaximized()) {
      w.unmaximize();
    } else {
      w.maximize();
    }
  });
  ipcMain.on("close", () => win()?.close());
  ipcMain.on("focus", () => bringToFront());

  // seconds since the last keyboard/mouse input anywhere on the computer
  // (used by the web app to auto-mute in voice when the user is away)
  ipcMain.handle("get-system-idle-time", () => powerMonitor.getSystemIdleTime());
  ipcMain.on("is-maximised", (event) => {
    event.returnValue = win()?.isMaximized() ?? false;
  });

  ipcMain.on("restart-to-update", () => restartToUpdate());

  // handle desktop capture sources
  ipcMain.handle(
    "get-desktop-sources",
    async (
      _,
      options: {
        types?: ("window" | "screen")[];
        thumbnailSize?: { width: number; height: number };
        fetchWindowIcons?: boolean;
      } = {},
    ) => {
      const sources = await desktopCapturer.getSources({
        types: options.types || ["window", "screen"],
        // the picker shows small previews; 500x500 made each one ~1 MB
        thumbnailSize: options.thumbnailSize || { width: 320, height: 180 },
        fetchWindowIcons: options.fetchWindowIcons ?? true,
      });
      return sources.map((source) => ({
        id: source.id,
        name: source.name,
        display_id: source.display_id,
        thumbnailDataUrl: source.thumbnail.isEmpty()
          ? undefined
          : `data:image/jpeg;base64,${source.thumbnail.toJPEG(80).toString("base64")}`,
        appIconDataUrl: source.appIcon ? source.appIcon.toDataURL() : undefined,
      }));
    },
  );
}

registerIpcHandlers();

/**
 * Show, restore and focus the main window
 */
export function bringToFront() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) mainWindow.show();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

/**
 * Quit the entire app
 */
export function quitApp() {
  shouldQuit = true;
  config.flushWindowState();
  app.quit();
}

// Ensure global app quit works properly
app.on("before-quit", () => {
  shouldQuit = true;
  config.flushWindowState();
});
