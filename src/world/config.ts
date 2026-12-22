import { contextBridge, ipcRenderer } from "electron";

// Read the config synchronously once, so `desktopConfig.get()` never returns
// undefined (the title bar reads it while the page is still starting up).
let config: DesktopConfig = ipcRenderer.sendSync("config:get");

ipcRenderer.on("config", (_, data: DesktopConfig) => (config = data));

contextBridge.exposeInMainWorld("desktopConfig", {
  get: () => config,
  set: (config: Partial<DesktopConfig>) => ipcRenderer.send("config", config),
  getAutostart() {
    return ipcRenderer.invoke("getAutostart") as Promise<boolean>;
  },
  setAutostart(value: boolean) {
    return ipcRenderer.invoke("setAutostart", value) as Promise<boolean>;
  },
});
