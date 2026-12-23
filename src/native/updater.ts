import { Notification, app, autoUpdater } from "electron";

import { allowQuit, bringToFront, mainWindow } from "./window";

/**
 * Seamless background updates.
 *
 * - Never blocks startup: the app opens straight away.
 * - Checks shortly after launch and then every half hour, downloads silently.
 * - Once downloaded the update is applied the next time Gangio starts
 *   (Squirrel handles that). For anyone who wants it right now there is a
 *   green icon in the title bar, a row in the desktop settings and the tray
 *   menu, plus a system notification when Gangio is in the background.
 */

export type UpdateStatus = "none" | "checking" | "downloading" | "ready";

/** what the web app gets to know (window.native.updates) */
export type UpdateState = {
  status: UpdateStatus;
  /** the version that is waiting, once it is ready */
  version?: string;
  /** when the last check finished */
  checkedAt?: number;
  /** the last check didn't get through */
  failed?: boolean;
};

const REPO = "Gangio-App/desktop";
const FIRST_CHECK_MS = 8_000;
const INTERVAL_MS = 30 * 60 * 1000;

let status: UpdateStatus = "none";
let details: Omit<UpdateState, "status"> = {};
const listeners: ((s: UpdateStatus) => void)[] = [];
let started = false;

export const getUpdateStatus = () => status;
export const getUpdateState = (): UpdateState => ({ status, ...details });

export function onUpdateStatus(fn: (s: UpdateStatus) => void) {
  listeners.push(fn);
}

function setStatus(next: UpdateStatus, more: Omit<UpdateState, "status"> = {}) {
  status = next;
  details = { ...details, ...more };
  for (const fn of listeners) fn(next);
  send("update-state", getUpdateState());
}

function send(channel: string, payload?: unknown) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

/**
 * Whether this build can self-update (installed Windows/macOS builds only)
 */
export const canUpdate = () =>
  app.isPackaged && (process.platform === "win32" || process.platform === "darwin");

/**
 * Ask the update server for a newer version (no-op while busy or ready)
 */
export function checkForUpdates() {
  if (!canUpdate() || status !== "none") return;
  setStatus("checking");
  try {
    autoUpdater.checkForUpdates();
  } catch (err) {
    console.error("[updater] check failed", err);
    setStatus("none", { checkedAt: Date.now(), failed: true });
  }
}

/**
 * Restart now and apply the downloaded update
 */
export function restartToUpdate() {
  if (status !== "ready") return;
  // macOS closes the windows before it quits: without this, "close to tray"
  // would only hide them and nothing would restart
  allowQuit();
  autoUpdater.quitAndInstall();
}

/** Gangio may sit in the tray for days: say so there, but never on top of it */
function notifyReady(version?: string) {
  if (!Notification.isSupported()) return;
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()) return;
  const tr = app.getLocale().toLowerCase().startsWith("tr");
  const name = version ? `Gangio ${version}` : tr ? "Gangio'nun yeni sürümü" : "A new version of Gangio";
  const notification = new Notification({
    title: tr ? `${name} hazır` : `${name} is ready`,
    body: tr ? "Güncellemek için tıkla." : "Click to update.",
    silent: true,
  });
  // opens the window, where the update card is waiting
  notification.on("click", () => bringToFront());
  notification.show();
}

export function initUpdater() {
  if (started || !canUpdate()) return;
  started = true;

  autoUpdater.setFeedURL({
    url: `https://update.electronjs.org/${REPO}/${process.platform}-${process.arch}/${app.getVersion()}`,
  });

  autoUpdater.on("checking-for-update", () => setStatus("checking"));
  autoUpdater.on("update-not-available", () => setStatus("none", { checkedAt: Date.now(), failed: false }));
  autoUpdater.on("update-available", () => {
    setStatus("downloading");
    send("update-available");
  });
  autoUpdater.on("update-downloaded", (_event, _notes, releaseName) => {
    const version = /\d+\.\d+\.\d+/.exec(releaseName ?? "")?.[0];
    setStatus("ready", { version, checkedAt: Date.now(), failed: false });
    send("update-ready", { releaseName });
    notifyReady(version);
  });
  autoUpdater.on("error", (err) => {
    // Offline, rate limited, etc. Stay quiet and try again next interval.
    console.error("[updater]", err?.message ?? err);
    setStatus("none", { checkedAt: Date.now(), failed: true });
  });

  // Tell a freshly (re)loaded window about an update that is already waiting
  app.on("browser-window-created", (_e, win) => {
    win.webContents.on("did-finish-load", () => {
      if (status === "ready") win.webContents.send("update-ready", {});
      else if (status === "downloading") win.webContents.send("update-available");
    });
  });

  setTimeout(checkForUpdates, FIRST_CHECK_MS);
  setInterval(checkForUpdates, INTERVAL_MS);
}
