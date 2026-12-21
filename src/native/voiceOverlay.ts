import { BrowserWindow, globalShortcut, ipcMain, screen } from "electron";

type Person = {
  name:string; speaking:boolean; muted:boolean; deafened:boolean; sharing:boolean; video:boolean;
  avatar?:string; channel?:string; server?:string;
};
const hotkey = "CommandOrControl+Shift+O";
const WIDTH = 300, HEADER = 34, ROW = 38;
// Floats straight over the game: no card, only small labels that stay readable on any picture.
const markup = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https:">
<style>
html,body{margin:0;background:transparent;overflow:hidden}
body{color:#fff;font:600 14px system-ui,'Segoe UI',sans-serif;text-shadow:0 1px 3px #000c}
header{display:flex;align-items:center;gap:7px;height:28px;padding:0 4px 6px;font-size:13px;letter-spacing:.01em}
header svg{flex:none;opacity:.9}
header b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
header small{color:#d9d3f5;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
section{display:grid;gap:6px}
.row{display:flex;align-items:center;gap:8px;height:32px}
.av{position:relative;flex:none;width:32px;height:32px;border-radius:50%;background:#3b3558 center/cover;box-shadow:0 0 0 2px #0009}
.av img{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block}
.speaking .av{box-shadow:0 0 0 2px #45efae,0 0 0 4px #45efae44}
.tag{display:flex;align-items:center;gap:6px;max-width:210px;height:24px;padding:0 9px;border-radius:8px;background:#0b0a14a8}
.tag span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:14px}
.off .tag span{color:#e8e5f3}
svg.ic{flex:none;width:15px;height:15px}
.red{color:#ff6b6f}
.live{flex:none;padding:1px 6px;border-radius:5px;background:#7c5cff;font:800 10px system-ui;letter-spacing:.05em}
</style><header></header><section></section>`;
const icon = {
  channel:'<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a1 1 0 0 0-1 1v8.3A3.5 3.5 0 1 0 13 15.5V6h3a1 1 0 0 0 0-2h-3a1 1 0 0 0-1-1Z" opacity="0"/><path d="M3 10v4a1 1 0 0 0 1 1h3l4.3 3.4A1 1 0 0 0 13 17.6V6.4a1 1 0 0 0-1.7-.8L7 9H4a1 1 0 0 0-1 1Zm13.5-2.1a1 1 0 0 0-.1 1.4 4.5 4.5 0 0 1 0 5.4 1 1 0 1 0 1.6 1.2 6.5 6.5 0 0 0 0-7.8 1 1 0 0 0-1.5-.2Z"/></svg>',
  mute:'<svg class="ic red" viewBox="0 0 24 24" fill="currentColor"><path d="M12 15a3.5 3.5 0 0 0 3.5-3.5V6a3.5 3.5 0 0 0-7 0v5.5A3.5 3.5 0 0 0 12 15Zm6-3.5a1 1 0 1 0-2 0 4 4 0 0 1-8 0 1 1 0 1 0-2 0 6 6 0 0 0 5 5.9V20H9.5a1 1 0 1 0 0 2h5a1 1 0 1 0 0-2H13v-2.6a6 6 0 0 0 5-5.9Z"/><path d="M4 3.5 20.5 20" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  deaf:'<svg class="ic red" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a9 9 0 0 0-9 9v6a3 3 0 0 0 3 3h1a1 1 0 0 0 1-1v-6a1 1 0 0 0-1-1H5v-1a7 7 0 0 1 14 0v1h-2a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h1a3 3 0 0 0 3-3v-6a9 9 0 0 0-9-9Z"/><path d="M4 3.5 20.5 20" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  video:'<svg class="ic" viewBox="0 0 24 24" fill="currentColor"><path d="M4 6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-1.6l5 2.9A1 1 0 0 0 22 16.5v-9a1 1 0 0 0-1.5-.8L15 9.6V8a2 2 0 0 0-2-2H4Z"/></svg>',
};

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
    const head = people[0];
    target.setContentSize(WIDTH, HEADER + people.length * ROW);
    void target.webContents.executeJavaScript(`{
      const people = ${rows}, icon = ${JSON.stringify(icon)};
      const head = document.querySelector('header'), list = document.querySelector('section');
      head.replaceChildren();
      if (people[0]?.channel) {
        const label=document.createElement('b'), place=document.createElement('small');
        head.insertAdjacentHTML('beforeend', icon.channel);
        label.textContent=people[0].channel; head.append(label);
        if (people[0].server) { place.textContent=people[0].server; head.append(place); }
      }
      list.replaceChildren(...people.map(p=>{
        const row=document.createElement('div'), av=document.createElement('div'), tag=document.createElement('div'), label=document.createElement('span');
        row.className='row'+(p.speaking?' speaking':'')+(p.muted||p.deafened?' off':'');
        av.className='av';
        if (p.avatar) { const img=document.createElement('img'); img.src=p.avatar; img.alt=''; img.onerror=()=>img.remove(); av.append(img); }
        tag.className='tag'; label.textContent=p.name; tag.append(label);
        if (p.sharing) { const live=document.createElement('i'); live.className='live'; live.textContent='LIVE'; live.style.fontStyle='normal'; tag.append(live); }
        if (p.video) tag.insertAdjacentHTML('beforeend', icon.video);
        if (p.muted) tag.insertAdjacentHTML('beforeend', icon.mute);
        if (p.deafened) tag.insertAdjacentHTML('beforeend', icon.deaf);
        row.append(av,tag);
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
    const text = (v:unknown, n:number) => typeof v === "string" ? v.slice(0,n) : undefined;
    const image = (v:unknown) => {
      try { const u = new URL(String(v)); return u.protocol === "https:" ? u.href : undefined; } catch { return undefined; }
    };
    people = data.slice(0,8).map(p=>({
      name:text(p?.name,48) ?? "Gangio", avatar:image(p?.avatar),
      channel:text(p?.channel,40), server:text(p?.server,40),
      speaking:p?.speaking === true, muted:p?.muted === true, deafened:p?.deafened === true,
      sharing:p?.sharing === true, video:p?.video === true,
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
        x:area.x+16,y:area.y+16,width:WIDTH,height:HEADER+ROW,show:false,transparent:true,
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
