import { type ChildProcess, spawn } from "node:child_process";

import type { BrowserWindow } from "electron";
import { ipcMain } from "electron";

import { canReadKeys, isKeyDown } from "./win32";

/**
 * Push to talk that keeps working while a game has focus. A browser page only
 * sees keys while it is focused, so on Windows the state of the bound key is
 * read every few milliseconds, only while a key is bound and you are in a call.
 * A PowerShell helper does the same where the native call is unavailable.
 */
const POLL_MS = 15;
const VK: Record<string, number> = {
  Space: 0x20, Tab: 0x09, CapsLock: 0x14, Enter: 0x0d, Backspace: 0x08,
  Shift: 0x10, Control: 0x11, Alt: 0x12, Mod: 0x11,
  ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28,
  Insert: 0x2d, Delete: 0x2e, Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22,
  "`": 0xc0, "-": 0xbd, "=": 0xbb, ",": 0xbc, ".": 0xbe, "/": 0xbf, ";": 0xba,
  "'": 0xde, "[": 0xdb, "]": 0xdd, "\\": 0xdc,
};

function vkFor(token: string): number | undefined {
  if (token in VK) return VK[token];
  if (/^[A-Z]$/.test(token)) return token.charCodeAt(0);
  if (/^[0-9]$/.test(token)) return token.charCodeAt(0);
  const f = token.match(/^F(\d{1,2})$/);
  if (f && +f[1] >= 1 && +f[1] <= 24) return 0x70 + +f[1] - 1;
  const n = token.match(/^Numpad(\d)$/);
  if (n) return 0x60 + +n[1];
  return undefined;
}

const script = (vk: number) => `
Add-Type -Namespace G -Name K -MemberDefinition '[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int k);'
$d=$false
while($true){
  $s=([G.K]::GetAsyncKeyState(${vk}) -band 0x8000) -ne 0
  if($s -ne $d){ $d=$s; [Console]::Out.WriteLine($(if($s){'D'}else{'U'})); [Console]::Out.Flush() }
  Start-Sleep -Milliseconds 15
}`;

export function attachPushToTalk(owner: BrowserWindow) {
  let child: ChildProcess | undefined;
  let poll: NodeJS.Timeout | undefined;
  let down = false;

  const send = (held: boolean) => {
    if (down === held) return;
    down = held;
    if (!owner.isDestroyed()) owner.webContents.send("gangio:ptt", held);
  };

  function stop() {
    clearInterval(poll);
    poll = undefined;
    const c = child;
    child = undefined;
    if (c && !c.killed) c.kill();
    send(false);
  }

  function start(token: string) {
    stop();
    if (process.platform !== "win32") return;
    const vk = vkFor(token);
    if (!vk) return;
    if (canReadKeys()) {
      poll = setInterval(() => send(isKeyDown(vk)), POLL_MS);
      return;
    }
    const encoded = Buffer.from(script(vk), "utf16le").toString("base64");
    const proc = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    child = proc;
    let buffer = "";
    proc.stdout?.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) if (line === "D") send(true); else if (line === "U") send(false);
    });
    proc.on("exit", () => { if (child === proc) { child = undefined; send(false); } });
  }

  const onSet = (_e: Electron.IpcMainEvent, token: unknown) => {
    if (typeof token === "string" && token.length <= 16) start(token);
    else stop();
  };
  ipcMain.on("gangio:ptt-set", onSet);
  owner.once("closed", () => {
    ipcMain.removeListener("gangio:ptt-set", onSet);
    stop();
  });
}
