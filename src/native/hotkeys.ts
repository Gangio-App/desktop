import type { BrowserWindow } from "electron";
import { globalShortcut, ipcMain } from "electron";

import { keyCodes, splitCombo } from "./keys";
import { canReadKeys, isKeyDown, wasKeyDown } from "./win32";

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
  // Windows has no system shortcuts for mouse buttons, reading them works
  if (!key || /^Mouse\d/.test(key)) return undefined;
  const mods = names.map((p) => (p === "Mod" ? "CommandOrControl" : p));
  // a system shortcut takes the key away from every other app: never a lone key or Shift
  if (!mods.some((m) => m === "CommandOrControl" || m === "Ctrl" || m === "Alt")) {
    if (!/^F\d{1,2}$/.test(key)) return undefined;
  }
  if (!mods.every((m) => ["CommandOrControl", "Ctrl", "Alt", "Shift"].includes(m))) return undefined;
  return [...mods, KEY_NAMES[key] ?? key].join("+");
}

const MODIFIERS = { Mod: 0x11, Alt: 0x12, Shift: 0x10 };

type Watched = { id: string; codes: number[]; mods: number[]; down: boolean };

/** What to look for on the keyboard, or undefined when the key is unknown */
function watch(id: string, combo: string): Watched | undefined {
  const { mods, key } = splitCombo(combo);
  const codes = keyCodes(key);
  if (!codes.length) return undefined;
  const wanted = Object.entries(MODIFIERS).filter(([name, code]) => mods.includes(name) && !codes.includes(code));
  return { id, codes, mods: wanted.map(([, code]) => code), down: false };
}

/**
 * The shortcuts held right now. Other modifiers may be down as well: in a game
 * you hold Shift to run or Ctrl to crouch while you mute. When two shortcuts
 * share a key, the one with more of its modifiers held wins.
 */
function heldNow(all: Watched[]): Set<string> {
  const seen = new Map<number, boolean>();
  const pressed = (code: number) => {
    let down = seen.get(code);
    if (down === undefined) seen.set(code, (down = wasKeyDown(code)));
    return down;
  };
  // every key is looked at, so an old tap can't count later
  const on = all.filter((w) => w.codes.map(pressed).some(Boolean) && w.mods.every(isKeyDown));
  const beaten = (w: Watched) =>
    on.some((o) => o.mods.length > w.mods.length && o.codes.some((code) => w.codes.includes(code)));
  return new Set(on.filter((w) => !beaten(w)).map((w) => w.id));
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
    if (!owner.isDestroyed()) owner.webContents.setBackgroundThrottling(true);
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
    const watched: Watched[] = [];
    for (const [id, combo] of Object.entries(bindings as Record<string, unknown>)) {
      if (!ACTIONS.has(id) || typeof combo !== "string" || !combo || combo.length > 40) continue;
      const system = register(id, combo);
      const keys = canReadKeys() ? watch(id, combo) : undefined;
      if (keys) watched.push(keys);
      if (system || keys) done.push(id);
    }
    // behind a full-screen game the page would get the lowest priority, and mute seconds late
    if (done.length) owner.webContents.setBackgroundThrottling(false);
    if (watched.length) {
      // keys already held while binding (you just set this shortcut) don't count as a press
      const before = heldNow(watched);
      for (const w of watched) w.down = before.has(w.id);
      poll = setInterval(() => {
        const held = heldNow(watched);
        for (const w of watched) {
          const down = held.has(w.id);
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
