import type { BrowserWindow } from "electron";
import { globalShortcut, ipcMain } from "electron";

import { keyCodes, splitCombo } from "./keys";
import { canReadKeys, isKeyDown } from "./win32";

/**
 * Global keyboard shortcuts for mute and deafen, so they keep working while a
 * game or another app has focus. The web app sends the combos it has bound
 * ("Mod+Shift+M") while you are in a call and gets told which one fired.
 *
 * Two ways in, because neither covers everything:
 * - a system shortcut, which also works over apps run as administrator, but
 *   can't be a plain key and fails when another app already owns the combo
 * - on Windows, reading the keys themselves, like push to talk does
 */
const ACTIONS = new Set(["toggle_mute", "toggle_deafen"]);
const POLL_MS = 15;
// a held system shortcut repeats, the first time after up to half a second
const REPEAT_MS = 600;
const SETTLE_MS = 80;

const KEY_NAMES: Record<string, string> = {
  ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
  " ": "Space", Escape: "Esc", "+": "Plus",
};

/** "Mod+Shift+M" -> "CommandOrControl+Shift+M", or undefined when it can't be a system shortcut */
function accelerator(combo: string): string | undefined {
  const { mods: names, key } = splitCombo(combo);
  if (!key) return undefined;
  const mods = names.map((p) => (p === "Mod" ? "CommandOrControl" : p));
  // a system shortcut takes the key away from every other app: never a lone key or Shift
  if (!mods.some((m) => m === "CommandOrControl" || m === "Ctrl" || m === "Alt")) {
    if (!/^F\d{1,2}$/.test(key)) return undefined;
  }
  if (!mods.every((m) => ["CommandOrControl", "Ctrl", "Alt", "Shift"].includes(m))) return undefined;
  return [...mods, KEY_NAMES[key] ?? key].join("+");
}

const MODIFIERS = { Mod: 0x11, Alt: 0x12, Shift: 0x10 };

/** Tells whether exactly this combo is held, or undefined when its key is unknown */
function reader(combo: string): (() => boolean) | undefined {
  const { mods, key } = splitCombo(combo);
  const codes = keyCodes(key);
  if (!codes.length) return undefined;
  const wanted = Object.entries(MODIFIERS)
    .filter(([, code]) => !codes.includes(code))
    .map(([name, code]) => ({ code, held: mods.includes(name) }));
  return () => codes.some(isKeyDown) && wanted.every((m) => isKeyDown(m.code) === m.held);
}

export function attachHotkeys(owner: BrowserWindow) {
  let registered: string[] = [];
  let poll: NodeJS.Timeout | undefined;
  /** when each action last fired */
  const fired = new Map<string, number>();

  const clear = () => {
    for (const a of registered) globalShortcut.unregister(a);
    registered = [];
    clearInterval(poll);
    poll = undefined;
    fired.clear();
  };

  // both ways in can notice the same press: it counts once
  const press = (id: string) => {
    const now = Date.now();
    const again = now - (fired.get(id) ?? 0) < REPEAT_MS;
    fired.set(id, now);
    if (!again && !owner.isDestroyed()) owner.webContents.send("gangio:hotkey", id);
  };

  const register = (id: string, combo: string) => {
    const acc = accelerator(combo);
    if (!acc || registered.includes(acc)) return false;
    try {
      if (!globalShortcut.register(acc, () => press(id))) return false;
    } catch {
      return false; // a key Electron has no name for
    }
    registered.push(acc);
    return true;
  };

  const onSet = (event: Electron.IpcMainInvokeEvent, bindings: unknown): string[] => {
    if (owner.isDestroyed() || event.sender !== owner.webContents) return [];
    clear();
    const done: string[] = [];
    if (!bindings || typeof bindings !== "object") return done;
    const watched: { id: string; held: () => boolean; down: boolean }[] = [];
    for (const [id, combo] of Object.entries(bindings as Record<string, unknown>)) {
      if (!ACTIONS.has(id) || typeof combo !== "string" || !combo || combo.length > 40) continue;
      const system = register(id, combo);
      const held = canReadKeys() ? reader(combo) : undefined;
      // keys already held while binding (you just set this shortcut) don't count as a press
      if (held) watched.push({ id, held, down: held() });
      if (system || held) done.push(id);
    }
    if (watched.length) {
      poll = setInterval(() => {
        for (const w of watched) {
          const down = w.held();
          if (down === w.down) continue;
          w.down = down;
          if (down) press(w.id);
          // let go: the next press counts, but a late system event for this one doesn't
          else if (fired.has(w.id)) fired.set(w.id, Date.now() - REPEAT_MS + SETTLE_MS);
        }
      }, POLL_MS);
    }
    return done;
  };

  ipcMain.handle("gangio:hotkeys-set", onSet);
  owner.once("closed", () => {
    ipcMain.removeHandler("gangio:hotkeys-set");
    clear();
  });
}
