import "./world/config";
import "./world/window";

import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("gangioVoiceOverlay", {
  update: (rows:unknown) => ipcRenderer.send("gangio:voice-overlay", rows),
});
