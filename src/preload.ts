import "./world/config";
import "./world/window";

import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("gangioVoiceOverlay", {
  update: (rows:unknown) => ipcRenderer.send("gangio:voice-overlay", rows),
});

contextBridge.exposeInMainWorld("gangioGames", {
  ask: () => ipcRenderer.send("gangio:game-ask"),
  enable: (on:boolean) => ipcRenderer.send("gangio:game-enable", on),
  onChange: (cb:(game:string|null)=>void) => {
    const listener = (_e:unknown, game:unknown) => cb(typeof game === "string" ? game : null);
    ipcRenderer.on("gangio:game", listener);
    return () => ipcRenderer.removeListener("gangio:game", listener);
  },
});

contextBridge.exposeInMainWorld("gangioPtt", {
  // global key listening only exists on Windows for now
  supported: process.platform === "win32",
  // key name as the app binds it ("V", "F5", "CapsLock"...), null stops listening
  set: (key:string|null) => ipcRenderer.send("gangio:ptt-set", key),
  onChange: (cb:(held:boolean)=>void) => {
    const listener = (_e:unknown, held:unknown) => cb(held === true);
    ipcRenderer.on("gangio:ptt", listener);
    return () => ipcRenderer.removeListener("gangio:ptt", listener);
  },
});
