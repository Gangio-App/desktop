import type dbus from "@homebridge/dbus-native";

import { NativeImage, app, ipcMain, nativeImage } from "electron";

import { showTrayUnread } from "./tray";
import { mainWindow } from "./window";

// internal state
const nativeIcons: Record<number, NativeImage> = {};
let current = 0;
let sessionBus: dbus.MessageBus | null;

export async function setBadgeCount(count: number) {
  if (typeof count !== "number" || !Number.isFinite(count)) return;
  count = Math.max(-1, Math.floor(count));
  if (!mainWindow || mainWindow.isDestroyed()) return;

  // the page only sends changes; a repeat has nothing to redraw
  if (count === current) return;
  current = count;
  showTrayUnread(count);

  // Use Electron's built-in badge API where supported (macOS, some Linux)
  // app.setBadgeCount works on macOS only since Electron 44
  // (Windows uses the overlay icon, Linux the D-Bus launcher entry below)
  if (process.platform === "darwin") {
    app.setBadgeCount(count === -1 ? 1 : count);
  }

  switch (process.platform) {
    case "win32":
      if (count === 0) {
        mainWindow.setOverlayIcon(null, "No Notifications");
      } else {
        const badgeId = count === -1 ? -1 : Math.min(count, 10);
        if (!nativeIcons[badgeId]) {
          nativeIcons[badgeId] = nativeImage.createFromDataURL(
            await import(`../../assets/desktop/badges/${badgeId}.ico?asset`).then(
              (asset) => asset.default,
            ),
          );
        }
        // a newer number may have come in while the picture was loading
        if (count !== current || mainWindow.isDestroyed()) return;
        mainWindow.setOverlayIcon(
          nativeIcons[badgeId],
          count === -1 ? `Unread Messages` : `${count} Notifications`,
        );
      }
      break;

    case "linux":
      // Send D-Bus message for Linux launchers (libunity support)
      try {
        // only Linux needs this library
        const { default: dbus } = await import("@homebridge/dbus-native");
        // @ts-expect-error sessionBus exists at runtime but is missing from the typings
        if (!sessionBus) sessionBus = dbus.sessionBus();
        if (sessionBus) {
          // @ts-expect-error undocumented API
          sessionBus.connection.message({
            // @ts-expect-error undocumented API
            type: dbus.messageType.signal,
            serial: 1,
            path: "/",
            interface: "com.canonical.Unity.LauncherEntry",
            member: "Update",
            signature: "sa{sv}",
            body: [
              process.env.container === "1"
                ? "application://pro.gangio.GangioDesktop.desktop" // flatpak handling
                : "application://pro.gangio.GangioDesktop.desktop", // matched with .desktop file ID
              [
                ["count", ["x", Math.max(count, 0)]],
                ["count-visible", ["b", count !== 0]],
              ],
            ],
          });
        }
      } catch {
        // DBus might not be available or supported
      }
      break;

    case "darwin":
      app.dock?.setBadge(count === -1 ? "•" : count === 0 ? "" : count.toString());
      break;
  }
}

ipcMain.on("setBadgeCount", (_event, count: number) => setBadgeCount(count));
