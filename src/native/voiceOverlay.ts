import { BrowserWindow, globalShortcut, ipcMain, screen } from "electron";

type Person = { name:string; speaking:boolean; muted:boolean };
const hotkey = "CommandOrControl+Shift+O";
const markup = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
body{margin:0;color:white;font:600 14px system-ui}
main{width:fit-content;max-width:230px;padding:8px 12px;border-radius:14px;background:#151420da;border:1px solid #ffffff20}
b{color:#c6bbff;font-size:12px}
div{display:flex;align-items:center;height:29px;gap:9px}
span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
i{border-radius:50%;background:#9995aa;width:9px;height:9px;flex:none}
.active i{background:#45efae;box-shadow:0 0 9px #45efae99}
.mute i{background:#ff8585;height:3px;border-radius:2px}
</style><main><b>gangio</b><section></section></main>`;

export function attachVoiceOverlay(owner:BrowserWindow, origin:string) {
  let overlay:BrowserWindow | undefined;
  let previous = "";
  let people:Person[] = [];
  let hidden = false;
  let ready = false;
  let registered = false;

  function releaseWindow() {
    const win = overlay;
    overlay = undefined;
    ready = false;
    previous = "";
    if (win && !win.isDestroyed()) win.destroy();
  }

  function close() {
    if (registered) globalShortcut.unregister(hotkey);
    registered = false;
    hidden = false;
    people = [];
    releaseWindow();
  }

  function paint() {
    if (!overlay || !ready || hidden) return;
    // The isolated overlay has no preload or Node access. Names are text only.
    const rows = JSON.stringify(people);
    if (rows === previous) return;
    previous = rows;
    const target = overlay;
    void target.webContents.executeJavaScript(`{
      const list = document.querySelector('section');
      list.replaceChildren(...${rows}.map(p=>{
        const row=document.createElement('div'), label=document.createElement('span');
        label.textContent=p.name;
        row.className=p.muted?'mute':p.speaking?'active':'';
        row.append(document.createElement('i'),label);
        return row;
      }));
    }`).then(() => {
      if (target === overlay && !hidden && !target.isVisible()) target.showInactive();
    }).catch(()=>{if(target === overlay) close()});
  }

  const receive = (event:Electron.IpcMainEvent, data:unknown) => {
    if (owner.isDestroyed() || !event.senderFrame || event.sender !== owner.webContents ||
        event.senderFrame !== owner.webContents.mainFrame ||
        new URL(event.senderFrame.url).origin !== origin) return;
    if (!Array.isArray(data) || !data.length) return close();
    people = data.slice(0,6).map(p=>({
      name:typeof p?.name === "string" ? p.name.slice(0,48) : "Gangio",
      speaking:p?.speaking === true, muted:p?.muted === true,
    }));
    if (!registered) {
      registered = globalShortcut.register(hotkey, () => {
        hidden = !hidden;
        if (hidden) releaseWindow();
        else render();
      });
    }
    render();
  };

  function render() {
    if (hidden) return;
    if (!overlay) {
      const area = screen.getPrimaryDisplay().workArea;
      const win = overlay = new BrowserWindow({
        x:area.x+16,y:area.y+16,width:260,height:226,show:false,transparent:true,
        frame:false,skipTaskbar:true,resizable:false,focusable:false,hasShadow:false,
        webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}
      });
      win.setIgnoreMouseEvents(true);
      win.setAlwaysOnTop(true,"screen-saver");
      win.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true});
      win.webContents.once("did-finish-load",()=>{if(win===overlay){ready=true;paint()}});
      win.on("closed",()=>{if(win===overlay){overlay=undefined;close()}});
      void win.loadURL("data:text/html;charset=utf-8,"+encodeURIComponent(markup)).catch(()=>{if(win===overlay)close()});
    }
    paint();
  }
  ipcMain.on("gangio:voice-overlay",receive);
  owner.once("closed",()=>{
    ipcMain.removeListener("gangio:voice-overlay",receive);
    close();
  });
  owner.webContents.on("render-process-gone",close);
  owner.webContents.on("did-start-navigation",(_e,_url,inPlace,main)=>{if(main&&!inPlace)close()});
}
