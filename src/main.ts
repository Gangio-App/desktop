import { attachGameDetection } from "./native/games";
import { attachHotkeys } from "./native/hotkeys";
import { attachPushToTalk } from "./native/pushToTalk";
import { attachVoiceOverlay } from "./native/voiceOverlay";
import { join } from "node:path";

import { BrowserWindow, app, shell } from "electron";
import started from "electron-squirrel-startup";

import { autoLaunch } from "./native/autoLaunch";
import { config } from "./native/config";
import { destroyDiscordRpc, initDiscordRpc } from "./native/discordRpc";
import { closeSplash, createSplashWindow, sendSplashStatus } from "./native/splash";
import { initTray } from "./native/tray";
import { initUpdater } from "./native/updater";
import { BUILD_URL, createMainWindow, mainWindow } from "./native/window";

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
    attachVoiceOverlay(mainWindow, BUILD_URL.origin);
    attachGameDetection(mainWindow);
    attachPushToTalk(mainWindow);
    attachHotkeys(mainWindow);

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
    mainWindow.webContents.once("did-finish-load", () => setTimeout(reveal, 150));

    // Can't reach Gangio yet: keep the splash up and retry with a countdown
    let retryTimer: NodeJS.Timeout | undefined;
    mainWindow.webContents.on(
      "did-fail-load",
      (_event, code, _desc, _url, isMainFrame) => {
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
          mainWindow.webContents.once("did-finish-load", () => setTimeout(reveal, 150));
        }, 1000);
      },
    );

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
    app.once("before-quit", destroyDiscordRpc);

    // Fix for notifications
    app.name = "Gangio";
    app.setAppUserModelId("Gangio");
  });

  // focus the window if we try to launch again
  app.on("second-instance", () => {
    mainWindow.show();
    mainWindow.restore();
    mainWindow.focus();
  });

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
      attachVoiceOverlay(mainWindow, BUILD_URL.origin);
      attachGameDetection(mainWindow);
      attachPushToTalk(mainWindow);
      attachHotkeys(mainWindow);
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  // ensure URLs launch in external context
  app.on("web-contents-created", (_, contents) => {
    // prevent navigation out of build URL origin
    contents.on("will-navigate", (event, navigationUrl) => {
      if (new URL(navigationUrl).origin !== BUILD_URL.origin) {
        event.preventDefault();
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
  app.on("open-url", (event, url) => {
    event.preventDefault();
    if (mainWindow) {
      mainWindow.show();
      mainWindow.restore();
      mainWindow.focus();
    }
  });
} else {
  app.quit();
}
