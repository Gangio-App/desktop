import { contextBridge, ipcRenderer } from "electron";

/**
 * Bridge for the bundled connection screen (gangio-offline://), see
 * native/connection.ts. Not exposed to the web app.
 */
if (location.protocol === "gangio-offline:") {
  contextBridge.exposeInMainWorld("gangioOffline", {
    getState: () => ipcRenderer.invoke("offline:get-state"),
    onState: (callback: (state: unknown) => void) => {
      ipcRenderer.on("offline:state", (_, state: unknown) => callback(state));
    },
    retry: (reason?: string) => ipcRenderer.send("offline:retry", reason ?? "button"),
    copy: (text: string) => ipcRenderer.send("offline:copy", text),
  });
}
