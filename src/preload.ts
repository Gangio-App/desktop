import "./world/config";
import "./world/window";
import "./world/animations";
import "./world/offline";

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
  // the Roblox experience being played, only looked up while enabled
  enableDetail: (on:boolean) => ipcRenderer.send("gangio:game-detail-enable", on),
  onDetail: (cb:(detail:string|null)=>void) => {
    const listener = (_e:unknown, detail:unknown) => cb(typeof detail === "string" ? detail : null);
    ipcRenderer.on("gangio:game-detail", listener);
    return () => ipcRenderer.removeListener("gangio:game-detail", listener);
  },
});

contextBridge.exposeInMainWorld("gangioHotkeys", {
  // bind global shortcuts ({ toggle_mute: "Mod+Shift+M" }); resolves to the ones that got registered
  set: (bindings:Record<string,string>) => ipcRenderer.invoke("gangio:hotkeys-set", bindings) as Promise<string[]>,
  onTrigger: (cb:(id:string)=>void) => {
    const listener = (_e:unknown, id:unknown) => { if (typeof id === "string") cb(id); };
    ipcRenderer.on("gangio:hotkey", listener);
    return () => ipcRenderer.removeListener("gangio:hotkey", listener);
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
