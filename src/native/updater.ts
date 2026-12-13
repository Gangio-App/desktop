import { app, autoUpdater } from "electron";

import { mainWindow } from "./window";

/**
 * Seamless background updates.
 *
 * - Never blocks startup: the app opens straight away.
 * - Checks shortly after launch and then every hour, downloads silently.
 * - Once downloaded the update is applied the next time Gangio starts
 *   (Squirrel handles that), and the in-app title bar offers
 *   "Restart to update" for anyone who wants it right now.
 */

export type UpdateStatus = "none" | "checking" | "downloading" | "ready";

const REPO = "Gangio-App/desktop";
const FIRST_CHECK_MS = 8_000;
const INTERVAL_MS = 60 * 60 * 1000;

let status: UpdateStatus = "none";
const listeners: ((s: UpdateStatus) => void)[] = [];
let started = false;

export const getUpdateStatus = () => status;

export function onUpdateStatus(fn: (s: UpdateStatus) => void) {
  listeners.push(fn);
}

function setStatus(next: UpdateStatus) {
  status = next;
  for (const fn of listeners) fn(next);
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
  if (!canUpdate() || status === "downloading" || status === "ready") return;
  setStatus("checking");
  try {
    autoUpdater.checkForUpdates();
  } catch (err) {
    console.error("[updater] check failed", err);
    setStatus("none");
  }
}

/**
 * Restart now and apply the downloaded update
 */
export function restartToUpdate() {
  if (status === "ready") autoUpdater.quitAndInstall();
}

export function initUpdater() {
  if (started || !canUpdate()) return;
  started = true;

  autoUpdater.setFeedURL({
    url: `https://update.electronjs.org/${REPO}/${process.platform}-${process.arch}/${app.getVersion()}`,
  });

  autoUpdater.on("checking-for-update", () => setStatus("checking"));
  autoUpdater.on("update-not-available", () => setStatus("none"));
  autoUpdater.on("update-available", () => {
    setStatus("downloading");
    send("update-available");
  });
  autoUpdater.on("update-downloaded", (_event, _notes, releaseName) => {
    setStatus("ready");
    send("update-ready", { releaseName });
  });
  autoUpdater.on("error", (err) => {
    // Offline, rate limited, etc. Stay quiet and try again next interval.
    console.error("[updater]", err?.message ?? err);
    setStatus("none");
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
