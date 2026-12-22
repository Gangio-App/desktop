import {
  BrowserWindow,
  type WebContents,
  desktopCapturer,
  ipcMain,
  systemPreferences,
} from "electron";

import {
  cleanKeywords,
  createShareWatchState,
  nextShareable,
} from "./shareWatchLogic";

/** How often windows are listed while the user is in a call */
const POLL_MS = 4000;

/**
 * Whether windows can be listed quietly on this system.
 * - macOS: only with the Screen Recording permission already granted,
 *   otherwise listing would show the permission prompt.
 * - Linux on Wayland: listing opens the system share dialog each time.
 */
export function shareWatchSupported() {
  if (process.platform === "win32") return true;
  if (process.platform === "darwin") {
    return systemPreferences.getMediaAccessStatus("screen") === "granted";
  }
  if (process.platform === "linux") {
    return (
      process.env.XDG_SESSION_TYPE !== "wayland" && !process.env.WAYLAND_DISPLAY
    );
  }
  return false;
}

type Watch = {
  timer: ReturnType<typeof setInterval>;
  stop: () => void;
};

/** One watch per page (normally only the main window) */
const watches = new Map<number, Watch>();

/**
 * Start listing windows for a page and send it `shareable-window` events
 */
function startWatch(contents: WebContents, keywords: string[]) {
  stopWatch(contents.id);

  const state = createShareWatchState();
  let busy = false;

  const poll = async () => {
    if (busy || contents.isDestroyed()) return;
    busy = true;
    try {
      const sources = await desktopCapturer.getSources({
        types: ["window"],
        // no thumbnails or icons: only the titles are needed
        thumbnailSize: { width: 0, height: 0 },
        fetchWindowIcons: false,
      });

      const ownIds = new Set(
        BrowserWindow.getAllWindows()
          .filter((w) => !w.isDestroyed())
          .map((w) => w.getMediaSourceId()),
      );

      const found = nextShareable(
        state,
        sources.map((s) => ({ id: s.id, name: s.name })),
        keywords,
        ownIds,
      );

      if (found && !contents.isDestroyed()) {
        contents.send("shareable-window", found);
      }
    } catch (err) {
      console.warn("[share-watch] could not list windows", err);
    } finally {
      busy = false;
    }
  };

  const timer = setInterval(poll, POLL_MS);
  void poll();

  // the page reloaded or went away: it asks again when it is back in a call
  const onNavigate = (
    _e: unknown,
    _url: string,
    inPlace: boolean,
    isMainFrame: boolean,
  ) => {
    if (isMainFrame && !inPlace) stopWatch(contents.id);
  };
  const onGone = () => stopWatch(contents.id);
  contents.on("did-start-navigation", onNavigate);
  contents.once("destroyed", onGone);

  watches.set(contents.id, {
    timer,
    stop: () => {
      clearInterval(timer);
      if (!contents.isDestroyed()) {
        contents.off("did-start-navigation", onNavigate);
        contents.off("destroyed", onGone);
      }
    },
  });
}

function stopWatch(id: number) {
  const watch = watches.get(id);
  if (!watch) return;
  watches.delete(id);
  watch.stop();
}

/**
 * `set-screen-share-watch`: the page turns watching on when it joins a voice
 * call and off when it leaves. Resolves to whether watching is on.
 */
ipcMain.handle(
  "set-screen-share-watch",
  (event, enabled: unknown, options?: { keywords?: unknown }) => {
    const contents = event.sender;
    if (enabled !== true || !shareWatchSupported()) {
      stopWatch(contents.id);
      return false;
    }
    const keywords = cleanKeywords(options?.keywords);
    if (!keywords.length) {
      stopWatch(contents.id);
      return false;
    }
    startWatch(contents, keywords);
    return true;
  },
);
