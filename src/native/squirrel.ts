import { spawn } from "node:child_process";
import { basename, dirname, resolve } from "node:path";

import { app } from "electron";

/**
 * Squirrel (the Windows installer) starts Gangio with one of these arguments
 * after installing, updating or uninstalling. Returns whether this start was
 * one of them: the app then quits by itself and must not open anything.
 */
export function handleSquirrelEvent(): boolean {
  if (process.platform !== "win32") return false;
  const event = process.argv[1];
  const shortcut =
    event === "--squirrel-install" || event === "--squirrel-updated"
      ? "--createShortcut"
      : event === "--squirrel-uninstall"
        ? "--removeShortcut"
        : undefined;

  if (shortcut) {
    const updateExe = resolve(dirname(process.execPath), "..", "Update.exe");
    const child = spawn(updateExe, [`${shortcut}=${basename(process.execPath)}`], { detached: true });
    child.on("close", () => app.quit());
    child.on("error", () => app.quit());
    return true;
  }
  if (event === "--squirrel-obsolete") {
    app.quit();
    return true;
  }
  return false;
}
