import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { app } from "electron";

import { config } from "./config";

/**
 * Keeps Gangio usable on computers with a broken or missing graphics driver.
 *
 * - The GPU process crashing again and again: the next starts draw in
 *   software. Tried again after every Gangio update, which may bring a fix.
 * - No working GPU at all (old PC, virtual machine): decorative animations
 *   are reduced, as every frame of them is drawn by the processor.
 *
 * The user's own "hardware acceleration" setting is never changed.
 */
type State = { software?: string; reduced?: string };

const CRASH_LIMIT = 3;
const CRASH_WINDOW_MS = 5 * 60_000;

const file = () => join(app.getPath("userData"), "graphics.json");

function read(): State {
  try {
    const state = JSON.parse(readFileSync(file(), "utf8"));
    return state && typeof state === "object" ? state : {};
  } catch {
    return {}; // first start
  }
}

function save(state: State) {
  try {
    writeFileSync(file(), JSON.stringify(state));
  } catch (err) {
    console.warn("[graphics] could not save", err);
  }
}

/** Call before the app is ready */
export function setupGraphics() {
  const state = read();
  const version = app.getVersion();
  const software = !config.hardwareAcceleration || state.software === version;

  if (software) app.disableHardwareAcceleration();
  if (software || state.reduced === version) {
    app.commandLine.appendSwitch("force-prefers-reduced-motion");
  }

  let crashes: number[] = [];
  app.on("child-process-gone", (_event, details) => {
    if (details.type !== "GPU" || ["clean-exit", "killed"].includes(details.reason)) return;
    const now = Date.now();
    crashes = [...crashes.filter((at) => now - at < CRASH_WINDOW_MS), now];
    if (crashes.length < CRASH_LIMIT || state.software === version) return;
    console.error("[graphics] GPU keeps crashing, drawing in software from the next start");
    state.software = version;
    save(state);
  });

  // known once the first page has been drawn
  app.once("browser-window-created", (_event, window) => {
    window.webContents.once("did-finish-load", () => {
      if (software) return;
      const reduced = app.getGPUFeatureStatus().gpu_compositing !== "enabled" ? version : undefined;
      if (reduced === state.reduced) return;
      state.reduced = reduced;
      save(state);
    });
  });
}
