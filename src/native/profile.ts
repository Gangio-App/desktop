import { join } from "node:path";

import { app } from "electron";

/**
 * Development builds use their own profile folder ("Gangio-dev"), so they can
 * run next to an installed Gangio: same folder meant the same single-instance
 * lock, and the dev build quit straight away.
 *
 * Must be imported before anything that reads the userData path
 * (electron-store, the single-instance lock).
 */
if (!app.isPackaged) {
  app.setPath(
    "userData",
    // GANGIO_PROFILE_DIR: a throwaway profile for test runs, so they do not
    // fight over the single-instance lock with a dev build already running
    process.env.GANGIO_PROFILE_DIR ||
      join(app.getPath("appData"), `${app.getName()}-dev`),
  );
}

// GANGIO_DEBUG_PORT=9333 pnpm start → attach Chrome DevTools / Playwright
// over CDP to profile the page (development builds only)
if (!app.isPackaged && process.env.GANGIO_DEBUG_PORT) {
  app.commandLine.appendSwitch("remote-debugging-port", process.env.GANGIO_DEBUG_PORT);
}
