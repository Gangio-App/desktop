import { type ChildProcess, spawn } from "node:child_process";

import type { BrowserWindow } from "electron";
import { ipcMain } from "electron";

import { keyCodes } from "./keys";
import { canReadKeys, isKeyDown } from "./win32";

/**
 * Push to talk that keeps working while a game has focus. A browser page only
 * sees keys while it is focused, so on Windows the state of the bound key is
 * read every few milliseconds, only while a key is bound and you are in a call.
 * A PowerShell helper does the same where the native call is unavailable.
 */
const POLL_MS = 15;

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
    const codes = keyCodes(token);
    if (!codes.length) return;
    if (canReadKeys()) {
      poll = setInterval(() => send(codes.some(isKeyDown)), POLL_MS);
      return;
    }
    const encoded = Buffer.from(script(codes[0]), "utf16le").toString("base64");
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
