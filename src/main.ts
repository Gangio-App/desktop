// keep first: sets the profile folder before anything reads it
import "./native/profile";

import { join } from "node:path";

import { BrowserWindow, app, shell } from "electron";
import started from "electron-squirrel-startup";

import { autoLaunch } from "./native/autoLaunch";
import "./native/badges";
import "./native/shareWatch";
import { config } from "./native/config";
import { initDiscordRpc } from "./native/discordRpc";
import { closeSplash, createSplashWindow, sendSplashStatus } from "./native/splash";
import { initTray } from "./native/tray";
import { initUpdater } from "./native/updater";
import {
  BUILD_URL,
  bringToFront,
  createMainWindow,
  mainWindow,
} from "./native/window";

// Squirrel-specific logic
// create/remove shortcuts on Windows when installing / uninstalling
// we just need to close out of the app immediately
if (started) {
  app.quit();
}

// Register gangio:// protocol
if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient("gangio", process.execPath, [
      join(__dirname, "..", "main.js"),
    ]);
  }
} else {
  app.setAsDefaultProtocolClient("gangio");
}

// disable hw-accel if so requested
if (!config.hardwareAcceleration) {
  app.disableHardwareAcceleration();
} else {
  // Optimize for high-performance voice and video (safe flags only)
  app.commandLine.appendSwitch('enable-features', 'WebRtcHideLocalIpsWithMdns');
}

// ensure only one copy of the application can run
const acquiredLock = app.requestSingleInstanceLock();

if (acquiredLock) {
  // create and configure the app when electron is ready
  app.on("ready", () => {
    const startHidden =
      app.commandLine.hasSwitch("hidden") || config.startMinimisedToTray;

    // Branded splash only while Gangio loads. Updates never block startup.
    const splash = startHidden ? undefined : createSplashWindow();
    createMainWindow({ show: false });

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

    // Show the app as soon as it has loaded (or after 15s no matter what)
    const safety = setTimeout(reveal, 15_000);
    // one listener for the first load and every retry (it used to add a new
    // listener on each retry)
    const onLoaded = () => setTimeout(reveal, 150);
    mainWindow.webContents.on("did-finish-load", onLoaded);

    // Can't reach Gangio yet: keep the splash up and retry with a countdown
    let retryTimer: NodeJS.Timeout | undefined;
    const onFailed = (
      _event: Electron.Event,
      code: number,
      _desc: string,
      _url: string,
      isMainFrame: boolean,
    ) => {
      // -3 = aborted (a newer navigation replaced this one)
      if (!isMainFrame || code === -3 || revealed) return;
      clearTimeout(safety);
      clearInterval(retryTimer);
      let seconds = 5;
      const tick = () =>
        sendSplashStatus(splash, {
          phase: "offline",
          message: `Can't reach Gangio. Retrying in ${seconds}s…`,
          retryIn: seconds,
        });
      tick();
      retryTimer = setInterval(() => {
        seconds -= 1;
        if (seconds > 0) return tick();
        clearInterval(retryTimer);
        sendSplashStatus(splash, { phase: "starting", message: "Connecting…" });
        mainWindow.loadURL(BUILD_URL.toString());
      }, 1000);
    };
    mainWindow.webContents.on("did-fail-load", onFailed);

    // stop watching the startup once the app is shown
    const stopStartupWatch = () => {
      clearInterval(retryTimer);
      mainWindow.webContents.off("did-finish-load", onLoaded);
      mainWindow.webContents.off("did-fail-load", onFailed);
    };
    mainWindow.once("show", stopStartupWatch);
    if (startHidden) mainWindow.webContents.once("did-finish-load", stopStartupWatch);

    // Background updates: download silently, apply on next launch
    initUpdater();

    // enable auto start on Windows and MacOS
    if (config.firstLaunch) {
      if (process.platform === "win32" || process.platform === "darwin") {
        autoLaunch.enable();
      }
      config.firstLaunch = false;
    }

    // Setup UI/Tray
    initTray();
    initDiscordRpc("Gangio");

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
} else {
  app.quit();
}
