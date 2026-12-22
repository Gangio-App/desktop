import type { BrowserWindow } from "electron";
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
  let moving: boolean | undefined;
  let timer: NodeJS.Timeout | undefined;

  function apply(next: boolean) {
    if (moving === next || owner.isDestroyed()) return;
    moving = next;
    owner.webContents.setImageAnimationPolicy(next ? "animate" : "noAnimation");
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

  owner.on("focus", check);
  owner.on("blur", check);
  owner.webContents.on("did-finish-load", () => {
    moving = undefined; // the new page knows nothing yet
    check();
  });
  owner.once("closed", () => clearTimeout(timer));
}
