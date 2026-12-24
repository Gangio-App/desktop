import { charKey } from "./win32";

/** Windows' own numbers for the keys the web app can bind, by the name it gives them */
const VK: Record<string, number> = {
  " ": 0x20, Space: 0x20, Tab: 0x09, CapsLock: 0x14, Enter: 0x0d, Backspace: 0x08, Escape: 0x1b,
  Shift: 0x10, Control: 0x11, Ctrl: 0x11, Mod: 0x11, Alt: 0x12,
  ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28,
  Insert: 0x2d, Delete: 0x2e, Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22,
  Pause: 0x13, ScrollLock: 0x91, NumLock: 0x90, PrintScreen: 0x2c, ContextMenu: 0x5d,
  // left, right, middle, then the two side buttons
  Mouse1: 0x01, Mouse2: 0x02, Mouse3: 0x04, Mouse4: 0x05, Mouse5: 0x06,
};

// where these sit on a US keyboard, for when the layout can't be asked
const US: Record<string, number> = {
  "`": 0xc0, "-": 0xbd, "=": 0xbb, ",": 0xbc, ".": 0xbe, "/": 0xbf, ";": 0xba,
  "'": 0xde, "[": 0xdb, "]": 0xdd, "\\": 0xdc,
};

// and these on a Turkish Q keyboard, for when Windows answers for another layout
const TURKISH: Record<string, number> = { "Ş": 0xba, "İ": 0xde, "Ğ": 0xdb, "Ü": 0xdd, "Ö": 0xbf, "Ç": 0xdc };

// the number pad types the same characters as the main keys
const NUMPAD: Record<string, number> = { "*": 0x6a, "+": 0x6b, "-": 0x6d, ".": 0x6e, ",": 0x6e, "/": 0x6f };

/** Every key that counts as this one: "5" is on the main row and on the number pad */
export function keyCodes(name: string): number[] {
  if (name in VK) return [VK[name]];
  // a Turkish keyboard has two of these, and both are called I in upper case
  if (name === "I") return [...new Set([0x49, charKey("i") ?? 0x49])];
  if (/^[A-Z]$/.test(name)) return [name.charCodeAt(0)];
  if (/^\d$/.test(name)) return [name.charCodeAt(0), 0x60 + +name];
  const f = /^F(\d{1,2})$/.exec(name);
  if (f && +f[1] >= 1 && +f[1] <= 24) return [0x70 + +f[1] - 1];
  const n = /^Numpad(\d)$/.exec(name);
  if (n) return [0x60 + +n[1]];
  // letters and signs that move with the keyboard layout, like Ş or Ö
  const main = [...name].length === 1 ? (charKey(name) ?? US[name] ?? TURKISH[name]) : undefined;
  return [main, NUMPAD[name]].filter((code): code is number => code !== undefined);
}

/** "Mod+Shift+M" in parts; the key itself can be a plus sign */
export function splitCombo(combo: string): { mods: string[]; key: string } {
  const mods = combo.split("+");
  let key = mods.pop() ?? "";
  if (!key && combo.endsWith("+")) {
    key = "+";
    if (mods.at(-1) === "") mods.pop();
  }
  return { mods, key };
}
