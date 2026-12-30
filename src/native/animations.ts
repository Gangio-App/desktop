import type { BrowserWindow } from "electron";
import { GANGIO_ORIGIN } from "./domain";
import { app, powerMonitor } from "electron";

/** No mouse or keyboard input for this long counts as away */
const IDLE_SECONDS = (!app.isPackaged && Number(process.env.GANGIO_IDLE_SECONDS)) || 60;

/**
 * Decides whether decorations may move. Avatar frames, GIFs and name effects
 * draw many times a second for as long as they are on screen, which used more
 * than a whole processor core. They only move while Gangio is in front and
 * someone is there to see it. (world/animations.ts does the page's side.)
 */
export function attachAnimationSaver(owner: BrowserWindow) {
  let mode = "balanced";
  let sampled = 0;
  let moving: boolean | undefined;
  let timer: NodeJS.Timeout | undefined;

  function apply(next: boolean) {
    if (moving === next || owner.isDestroyed()) return;
    moving = next;
    owner.webContents.setImageAnimationPolicy(next && mode !== "eco" ? "animate" : "noAnimation");
    owner.webContents.send("gangio:animate", next);
  }

  function check() {
    clearTimeout(timer);
    if (owner.isDestroyed()) return;
    if (!owner.isFocused()) return apply(false);
    const idle = powerMonitor.getSystemIdleTime() >= IDLE_SECONDS;
    apply(!idle);
    // look more often while away, to start again right when someone is back
    timer = setTimeout(check, idle ? 500 : 5_000);
  }

  const contents = owner.webContents;
  function trusted(e: Electron.IpcMainEvent) {
    return !owner.isDestroyed() && e.senderFrame === contents.mainFrame &&
      contents.getURL().startsWith(GANGIO_ORIGIN + "/");
  }
  contents.ipc.on("gangio:mode", (e, value: unknown) => {
    if (!trusted(e) || (value !== "gaming" && value !== "eco" && value !== "balanced")) return;
    mode = value;
    moving = undefined;
    check();
  });
  contents.ipc.on("gangio:resources", e => {
    if (!trusted(e) || Date.now() - sampled < 1500) return;
    sampled = Date.now();
    const processes = app.getAppMetrics();
    const renderer = processes.find(p => p.pid === contents.getOSProcessId());
    if (!renderer) return;
    contents.send("gangio:resources", Math.round(renderer.memory.workingSetSize / 1024),
      Math.round(renderer.cpu.percentCPUUsage * 10) / 10);
  });
  contents.on("did-start-navigation", (_, _url, inPlace, main) => {
    if (main && !inPlace) mode = "balanced";
  });
  owner.on("focus", check);
  owner.on("blur", check);
  owner.webContents.on("did-finish-load", () => {
    moving = undefined; // the new page knows nothing yet
    check();
  });
  owner.once("closed", () => clearTimeout(timer));
}
