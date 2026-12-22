import type { BrowserWindow } from "electron";
import { app } from "electron";

/** Out of sight for this long before memory is given back */
const DELAY_MS = (!app.isPackaged && Number(process.env.GANGIO_TRIM_MS)) || 60_000;

/**
 * Gives memory back while Gangio sits in the tray or is minimised: caches
 * (decoded images, compiled code) are dropped and rebuilt when needed.
 * Skipped while something is playing, so a call never stutters.
 */
export function attachMemorySaver(owner: BrowserWindow) {
  let timer: NodeJS.Timeout | undefined;

  const trim = async () => {
    if (owner.isDestroyed()) return;
    const contents = owner.webContents;
    if (contents.isCurrentlyAudible()) return schedule();
    const { debugger: cdp } = contents;
    // developer tools or another client is using it
    if (cdp.isAttached() || contents.isDevToolsOpened()) return;
    try {
      cdp.attach();
      await cdp.sendCommand("Memory.simulatePressureNotification", { level: "critical" });
      await cdp.sendCommand("HeapProfiler.collectGarbage");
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
