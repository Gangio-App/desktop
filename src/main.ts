// keep first: sets the profile folder before anything reads it
import "./native/profile";

import { attachGameDetection } from "./native/games";
import { attachHotkeys } from "./native/hotkeys";
import { attachPushToTalk } from "./native/pushToTalk";
import { attachVoiceOverlay } from "./native/voiceOverlay";

import { BrowserWindow, app, shell } from "electron";

import { attachAnimationSaver } from "./native/animations";
import { autoLaunch } from "./native/autoLaunch";
import "./native/badges";
import "./native/shareWatch";
import { config } from "./native/config";
import { destroyDiscordRpc, initDiscordRpc } from "./native/discordRpc";
import { handleSquirrelEvent } from "./native/squirrel";
import { closeSplash, createSplashWindow } from "./native/splash";
import { setupGraphics } from "./native/graphics";
import { attachMemorySaver } from "./native/memory";
import { initTray } from "./native/tray";
import { initUpdater } from "./native/updater";
import {
  BUILD_URL,
  bringToFront,
  createMainWindow,
  mainWindow,
} from "./native/window";

// The installer starts the app to add or remove shortcuts: do that and quit
const installing = handleSquirrelEvent();

// Register gangio:// protocol. Installed builds only: a development build took
// the links over from the installed Gangio and left them pointing at itself.
if (app.isPackaged) {
  app.setAsDefaultProtocolClient("gangio");
}

// software drawing when asked for, or when the graphics driver keeps crashing
setupGraphics();
app.commandLine.appendSwitch("enable-features", "WebRtcHideLocalIpsWithMdns");

/** Everything that belongs to the main window */
function attachFeatures() {
  attachVoiceOverlay(mainWindow, BUILD_URL.origin);
  attachGameDetection(mainWindow);
  attachPushToTalk(mainWindow);
  attachHotkeys(mainWindow);
  attachMemorySaver(mainWindow);
  attachAnimationSaver(mainWindow);
}

// ensure only one copy of the application can run
const acquiredLock = !installing && app.requestSingleInstanceLock();

if (acquiredLock) {
  // create and configure the app when electron is ready
  app.on("ready", () => {
    const startHidden =
      app.commandLine.hasSwitch("hidden") || config.startMinimisedToTray;

    // Branded splash only while Gangio loads. Updates never block startup.
    const splash = startHidden ? undefined : createSplashWindow();
    createMainWindow({ show: false });
    attachFeatures();

    let revealed = false;
    const reveal = () => {
      if (revealed) return;
      revealed = true;
      clearTimeout(safety);
      if (!startHidden) {
        mainWindow.show();
        if (config.windowState.isMaximised) mainWindow.maximize();
        mainWindow.focus();
      }
      closeSplash(splash);
    };

    // Show the app as soon as it has loaded (or after 15s no matter what).
    // If Gangio can't be reached the window loads the connection screen
    // (see native/connection.ts), which counts as loaded too: no splash
    // stuck on screen and no blank window.
    const safety = setTimeout(reveal, 15_000);
    const onLoaded = () => setTimeout(reveal, 150);
    mainWindow.webContents.once("did-finish-load", onLoaded);

    // Background updates: download silently, apply on next launch
    initUpdater();

    // enable auto start on Windows and MacOS
    if (config.firstLaunch) {
      // a development build would add the bare electron.exe to startup
      if (app.isPackaged && (process.platform === "win32" || process.platform === "darwin")) {
        autoLaunch.enable();
      }
      config.firstLaunch = false;
    }

    // Setup UI/Tray
    initTray();
    // can wait until the window is up
    setTimeout(() => void initDiscordRpc("Gangio"), 5_000);
    app.once("before-quit", destroyDiscordRpc);

    // Fix for notifications
    app.name = "Gangio";
    app.setAppUserModelId("Gangio");
  });

  // focus the window if we try to launch again
  app.on("second-instance", () => bringToFront());

  // macOS specific behaviour to keep app active in dock:
  // (irrespective of the minimise-to-tray option)

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
      attachFeatures();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  // ensure URLs launch in external context
  app.on("web-contents-created", (_, contents) => {
    // prevent navigation out of build URL origin
    contents.on("will-navigate", (event, navigationUrl) => {
      let url: URL;
      try {
        url = new URL(navigationUrl);
      } catch {
        event.preventDefault();
        return;
      }
      if (url.origin === BUILD_URL.origin) return;
      event.preventDefault();
      // open other websites in the browser instead of silently ignoring them
      if (url.protocol === "https:" || url.protocol === "http:") {
        shell.openExternal(url.toString());
      }
    });

    // handle links externally
    contents.setWindowOpenHandler(({ url }) => {
      if (
        url.startsWith("http:") ||
        url.startsWith("https:") ||
        url.startsWith("mailto:")
      ) {
        setImmediate(() => {
          shell.openExternal(url);
        });
      }

      return { action: "deny" };
    });
  });

  // Handle deep links on macOS
  app.on("open-url", (event) => {
    event.preventDefault();
    bringToFront();
  });

  // log helper process crashes (GPU, network...) so they show up in reports
  app.on("child-process-gone", (_event, details) => {
    if (details.reason !== "clean-exit") {
      console.error("[app] child process gone:", details.type, details.reason);
    }
  });
} else if (!installing) {
  app.quit();
}
