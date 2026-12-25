import { contextBridge, ipcRenderer } from "electron";

import { version } from "../../package.json";

contextBridge.exposeInMainWorld("native", {
  versions: {
    node: () => process.versions.node,
    chrome: () => process.versions.chrome,
    electron: () => process.versions.electron,
    desktop: () => version,
  },

  minimise: () => ipcRenderer.send("minimise"),
  maximise: () => ipcRenderer.send("maximise"),
  close: () => ipcRenderer.send("close"),
  /** Bring the window to the front (use this for notification clicks) */
  focus: () => ipcRenderer.send("focus"),

  /** Seconds since the last keyboard/mouse input anywhere on the computer */
  getSystemIdleTime: () =>
    ipcRenderer.invoke("get-system-idle-time") as Promise<number>,

  /** Whether the window is maximised right now */
  isMaximised: () => ipcRenderer.sendSync("is-maximised") as boolean,

  /** Called with true/false whenever the window is maximised or restored */
  onMaximisedChange: (callback: (maximised: boolean) => void) => {
    const listener = (_: unknown, maximised: boolean) => callback(maximised);
    ipcRenderer.on("maximised-change", listener);
    return () => {
      ipcRenderer.off("maximised-change", listener);
    };
  },

  getDesktopSources: (options: unknown) =>
    ipcRenderer.invoke("get-desktop-sources", options),

  prepareDisplayMedia: (sourceId: string, includeAudio: boolean) =>
    ipcRenderer.invoke("prepare-display-media", sourceId, includeAudio),

  /**
   * Watch for windows worth sharing (call on joining voice, `false` on
   * leaving). Resolves to whether watching is on: false when turned off or
   * when this system cannot list windows quietly (macOS without the Screen
   * Recording permission, Linux on Wayland).
   */
  setScreenShareWatch: (enabled: boolean, options?: { keywords?: string[] }) =>
    ipcRenderer.invoke(
      "set-screen-share-watch",
      enabled,
      options,
    ) as Promise<boolean>,

  /**
   * Called when a window whose title has a keyword opens, changes to such a
   * title or comes to the front. Returns a function that stops listening.
   */
  onShareableWindow: (
    callback: (window: {
      id: string;
      name: string;
      keyword: string;
      reason: "opened" | "focused";
    }) => void,
  ) => {
    const listener = (
      _: unknown,
      window: {
        id: string;
        name: string;
        keyword: string;
        reason: "opened" | "focused";
      },
    ) => callback(window);
    ipcRenderer.on("shareable-window", listener);
    return () => {
      ipcRenderer.off("shareable-window", listener);
    };
  },

  restartToUpdate: () => ipcRenderer.send("restart-to-update"),

  onUpdateAvailable: (callback: () => void) =>
    ipcRenderer.on("update-available", () => callback()),

  onUpdateReady: (callback: () => void) =>
    ipcRenderer.on("update-ready", () => callback()),

  /** Updates of the desktop app, see native/updater.ts */
  updates: {
    get: () => ipcRenderer.invoke("update-state"),
    check: () => ipcRenderer.send("update-check"),
    onChange: (callback: (update: unknown) => void) => {
      const listener = (_: unknown, update: unknown) => callback(update);
      ipcRenderer.on("update-state", listener);
      return () => {
        ipcRenderer.off("update-state", listener);
      };
    },
  },

  setBadgeCount: (count: number) => ipcRenderer.send("setBadgeCount", count),
});

// Web notifications are shown as native notifications by Electron itself.
// (A preload override of window.Notification used to live here, but with
// context isolation it never reached the page.)
