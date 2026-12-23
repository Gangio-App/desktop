import { Menu, Tray, app, nativeImage } from "electron";

import trayIconAsset from "../../assets/desktop/hicolor/64x64.png?asset";
import menuAsset from "../../assets/desktop/menu.png?asset";
import menu15xAsset from "../../assets/desktop/menu@1.5x.png?asset";
import menu2xAsset from "../../assets/desktop/menu@2x.png?asset";
import trayUnreadAsset from "../../assets/desktop/tray-unread.png?asset";
import { version } from "../../package.json";

import {
  canUpdate,
  checkForUpdates,
  getUpdateState,
  onUpdateStatus,
  restartToUpdate,
} from "./updater";
import { bringToFront, mainWindow, quitApp } from "./window";

// internal tray state
let tray: Tray = null;
let unread = 0;

onUpdateStatus(() => updateTrayMenu());

// Create and resize tray icon for macOS
function createTrayIcon(asset: string) {
  const image = nativeImage.createFromDataURL(asset);
  return process.platform === "darwin" ? image.resize({ width: 18, height: 18 }) : image;
}

/** The pictures in menu.png, side by side */
const MENU_ICONS = ["g", "message", "check", "download", "restart", "hide", "show", "quit"] as const;
const menuIcons = new Map<string, Electron.NativeImage>();

/** A grey icon for the menu, sharp on high resolution screens too */
function menuIcon(name: (typeof MENU_ICONS)[number]) {
  let icon = menuIcons.get(name);
  if (!icon) {
    icon = nativeImage.createEmpty();
    for (const [asset, scaleFactor] of [[menuAsset, 1], [menu15xAsset, 1.5], [menu2xAsset, 2]] as const) {
      const size = 16 * scaleFactor;
      const picture = nativeImage
        .createFromDataURL(asset)
        .crop({ x: MENU_ICONS.indexOf(name) * size, y: 0, width: size, height: size });
      icon.addRepresentation({ scaleFactor, dataURL: picture.toDataURL() });
    }
    menuIcons.set(name, icon);
  }
  return icon;
}

function texts() {
  if (app.getLocale().toLowerCase().startsWith("tr")) {
    return {
      messages: (n: number) => (n > 0 ? `${n > 99 ? "99+" : n} yeni mesaj` : "Yeni mesajlar"),
      checking: "Güncellemeler kontrol ediliyor…",
      downloading: "Güncelleme indiriliyor…",
      restart: (v?: string) => (v ? `Gangio ${v} için yeniden başlat` : "Güncellemek için yeniden başlat"),
      check: "Güncellemeleri kontrol et",
      hide: "Gangio'yu gizle",
      show: "Gangio'yu aç",
      quit: "Gangio'dan çık",
    };
  }
  return {
    messages: (n: number) =>
      n > 0 ? `${n > 99 ? "99+" : n} new ${n === 1 ? "message" : "messages"}` : "New messages",
    checking: "Checking for updates…",
    downloading: "Downloading an update…",
    restart: (v?: string) => (v ? `Restart to get Gangio ${v}` : "Restart to update"),
    check: "Check for updates",
    hide: "Hide Gangio",
    show: "Open Gangio",
    quit: "Quit Gangio",
  };
}

export function initTray() {
  tray = new Tray(createTrayIcon(trayIconAsset));
  updateTrayMenu();
  showTrayUnread(unread);
  tray.on("click", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      bringToFront();
    }
  });
}

/**
 * A red dot on the tray icon while there are new messages
 * @param count Number of messages, -1 for "some", 0 for none
 */
export function showTrayUnread(count: number) {
  const changed = !!count !== !!unread;
  unread = count;
  if (!tray) return;
  if (changed) {
    tray.setImage(createTrayIcon(count ? trayUnreadAsset : trayIconAsset));
  }
  tray.setToolTip(count ? `Gangio · ${texts().messages(count)}` : "Gangio");
  updateTrayMenu();
}

export function updateTrayMenu() {
  if (!tray) return;
  const t = texts();

  const menuItems: Electron.MenuItemConstructorOptions[] = [
    { label: `Gangio ${version}`, icon: menuIcon("g"), click: bringToFront },
  ];
  if (unread) menuItems.push({ label: t.messages(unread), icon: menuIcon("message"), click: bringToFront });
  menuItems.push({ type: "separator" });

  const update = getUpdateState();
  if (update.status === "checking") {
    menuItems.push({ label: t.checking, icon: menuIcon("check"), enabled: false }, { type: "separator" });
  } else if (update.status === "downloading") {
    menuItems.push({ label: t.downloading, icon: menuIcon("download"), enabled: false }, { type: "separator" });
  } else if (update.status === "ready") {
    menuItems.push({ label: t.restart(update.version), icon: menuIcon("restart"), click: restartToUpdate }, { type: "separator" });
  } else if (canUpdate()) {
    menuItems.push({ label: t.check, icon: menuIcon("check"), click: checkForUpdates }, { type: "separator" });
  }

  const visible = !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible();
  menuItems.push(
    visible
      ? { label: t.hide, icon: menuIcon("hide"), click: () => mainWindow.hide() }
      : { label: t.show, icon: menuIcon("show"), click: bringToFront },
    { label: t.quit, icon: menuIcon("quit"), click: quitApp },
  );

  tray.setContextMenu(Menu.buildFromTemplate(menuItems));
}
