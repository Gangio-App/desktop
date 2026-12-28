import type { BrowserWindow } from "electron";
import { app, ipcMain } from "electron";

/** Out of sight for this long before memory is given back */
const DELAY_MS = (!app.isPackaged && Number(process.env.GANGIO_TRIM_MS)) || 60_000;

/**
 * Gives memory back while Gangio sits in the tray or is minimised: caches
 * (decoded images, compiled code) are dropped and rebuilt when needed.
 * Skipped while something is playing, so a call never stutters.
 */
export function attachMemorySaver(owner: BrowserWindow) {
  let timer: NodeJS.Timeout | undefined;
  let sharing = false;
  const setSharing = (event: Electron.IpcMainEvent, active: unknown) => {
    if (!owner.isDestroyed() && event.sender === owner.webContents &&
        event.senderFrame === owner.webContents.mainFrame) sharing = active === true;
  };
  ipcMain.on("gangio:sharing", setSharing);
  owner.webContents.on("did-start-navigation", (_, _url, inPlace, main) => {
    if (main && !inPlace) sharing = false;
  });
  owner.once("closed", () => ipcMain.off("gangio:sharing", setSharing));


  // Ask the renderer to drop cold caches before resorting to GC. No profiler
  // or forced collection during foreground use or an active capture.
  let lastTrim = 0;
  const monitor = setInterval(() => {
    if (owner.isDestroyed() || Date.now() - lastTrim < 120_000) return;
    const pid = owner.webContents.getOSProcessId();
    const renderer = app.getAppMetrics().find(p => p.pid === pid);
    if (renderer && renderer.memory.workingSetSize >= 512 * 1024) {
      lastTrim = Date.now();
      owner.webContents.send("gangio:trim");
    }
  }, 30_000);
  owner.once("closed", () => clearInterval(monitor));

  const trim = async () => {
    if (owner.isDestroyed()) return;
    const contents = owner.webContents;
    if (owner.isVisible() && !owner.isMinimized()) return;
    if (sharing || contents.isCurrentlyAudible() || contents.isBeingCaptured()) return schedule();
    const { debugger: cdp } = contents;
    // developer tools or another client is using it
    if (cdp.isAttached() || contents.isDevToolsOpened()) return;
    try {
      cdp.attach();
      await cdp.sendCommand("Memory.simulatePressureNotification", { level: "critical" });
    } catch (err) {
      console.warn("[memory] could not trim", err);
    } finally {
      if (!contents.isDestroyed() && cdp.isAttached()) cdp.detach();
    }
  };

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => void trim(), DELAY_MS);
  }
  const cancel = () => clearTimeout(timer);

  owner.on("hide", schedule);
  owner.on("minimize", schedule);
  owner.on("show", cancel);
  owner.on("restore", cancel);
  owner.once("closed", cancel);
}
