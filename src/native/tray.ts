import { Menu, Tray, nativeImage } from "electron";

import trayIconAsset from "../../assets/desktop/hicolor/64x64.png?asset";
import { version } from "../../package.json";

import {
  canUpdate,
  checkForUpdates,
  getUpdateStatus,
  onUpdateStatus,
  restartToUpdate,
} from "./updater";
import { mainWindow, quitApp } from "./window";

// internal tray state
let tray: Tray = null;

onUpdateStatus(() => updateTrayMenu());

// Create and resize tray icon for macOS
function createTrayIcon() {
  const image = nativeImage.createFromDataURL(trayIconAsset);
  return process.platform === "darwin" ? image.resize({ width: 18, height: 18 }) : image;

}

export function initTray() {
  const trayIcon = createTrayIcon();
  tray = new Tray(trayIcon);
  updateTrayMenu();
  tray.setToolTip("Gangio for Desktop");
  tray.on("click", () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

export function updateTrayMenu() {
  if (!tray) return;

  const menuItems: Electron.MenuItemConstructorOptions[] = [
    { label: `Gangio for Desktop (v${version})`, type: "normal", enabled: false },
    { type: "separator" },
  ];

  const updateStatus = getUpdateStatus();
  if (updateStatus === "checking") {
    menuItems.push({ label: "Checking for updates…", enabled: false });
  } else if (updateStatus === "downloading") {
    menuItems.push({ label: "Downloading update in the background…", enabled: false });
  } else if (updateStatus === "ready") {
    menuItems.push({ label: "Restart to update", click: restartToUpdate });
  } else if (canUpdate()) {
    menuItems.push({ label: "Check for updates", click: checkForUpdates });
  }
  menuItems.push({ type: "separator" });

  const isVisible = mainWindow ? mainWindow.isVisible() : false;

  menuItems.push(
    {
      label: isVisible ? "Hide Gangio" : "Show Gangio",
      type: "normal",
      click() {
        if (!mainWindow) return;
        if (mainWindow.isVisible()) {
          mainWindow.hide();
        } else {
          mainWindow.show();
        }
      },
    },
    {
      label: "Quit Gangio",
      type: "normal",
      click: quitApp,
    },
  );

  tray.setContextMenu(Menu.buildFromTemplate(menuItems));
}
