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

  restartToUpdate: () => ipcRenderer.send("restart-to-update"),

  onUpdateAvailable: (callback: () => void) =>
    ipcRenderer.on("update-available", () => callback()),

  onUpdateReady: (callback: () => void) =>
    ipcRenderer.on("update-ready", () => callback()),

  setBadgeCount: (count: number) => ipcRenderer.send("setBadgeCount", count),
});

// Web notifications are shown as native notifications by Electron itself.
// (A preload override of window.Notification used to live here, but with
// context isolation it never reached the page.)
