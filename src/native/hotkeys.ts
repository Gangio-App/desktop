import type { BrowserWindow } from "electron";
import { globalShortcut, ipcMain } from "electron";

/**
 * Global keyboard shortcuts for mute and deafen, so they keep working while a
 * game or another app has focus. The web app sends the combos it has bound
 * ("Mod+Shift+M") and gets told which one fired.
 */
const ACTIONS = new Set(["toggle_mute", "toggle_deafen"]);

const KEY_NAMES: Record<string, string> = {
  ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
  " ": "Space", Escape: "Esc", PageUp: "PageUp", PageDown: "PageDown",
};

/** "Mod+Shift+M" -> "CommandOrControl+Shift+M", or undefined when it can't be global */
function accelerator(combo: string): string | undefined {
  const parts = combo.split("+");
  const key = parts.pop();
  if (!key) return undefined;
  const mods = parts.map((p) => (p === "Mod" ? "CommandOrControl" : p));
  // a lone key or lone Shift would steal normal typing everywhere
  if (!mods.some((m) => m === "CommandOrControl" || m === "Ctrl" || m === "Alt")) {
    if (!/^F\d{1,2}$/.test(key)) return undefined;
  }
  if (!mods.every((m) => ["CommandOrControl", "Ctrl", "Alt", "Shift"].includes(m))) return undefined;
  return [...mods, KEY_NAMES[key] ?? key].join("+");
}

export function attachHotkeys(owner: BrowserWindow) {
  let registered: string[] = [];

  const clear = () => {
    for (const a of registered) globalShortcut.unregister(a);
    registered = [];
  };

  const onSet = (event: Electron.IpcMainInvokeEvent, bindings: unknown): string[] => {
    if (owner.isDestroyed() || event.sender !== owner.webContents) return [];
    clear();
    const done: string[] = [];
    if (!bindings || typeof bindings !== "object") return done;
    for (const [id, combo] of Object.entries(bindings as Record<string, unknown>)) {
      if (!ACTIONS.has(id) || typeof combo !== "string" || !combo || combo.length > 40) continue;
      const acc = accelerator(combo);
      if (!acc || registered.includes(acc)) continue;
      try {
        const ok = globalShortcut.register(acc, () => {
          if (!owner.isDestroyed()) owner.webContents.send("gangio:hotkey", id);
        });
        if (ok) {
          registered.push(acc);
          done.push(id);
        }
      } catch {
        // an accelerator Electron doesn't understand: leave it to the in-app shortcut
      }
    }
    return done;
  };

  ipcMain.handle("gangio:hotkeys-set", onSet);
  owner.once("closed", () => {
    ipcMain.removeHandler("gangio:hotkeys-set");
    clear();
  });
}
