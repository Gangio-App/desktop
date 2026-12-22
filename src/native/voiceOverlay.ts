import { BrowserWindow, globalShortcut, ipcMain, screen } from "electron";

type Person = {
  name:string; speaking:boolean; muted:boolean; deafened:boolean; sharing:boolean; video:boolean;
  avatar?:string; channel?:string; server?:string;
};
const hotkey = "CommandOrControl+Shift+O";
const WIDTH = 280, HEADER = 28, ROW = 38;
// Floats straight over the game: no card, only small labels that stay readable on any picture.
const markup = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https:">
<style>
html,body{margin:0;background:transparent;overflow:hidden}
body{color:#fff;font:600 14px system-ui,'Segoe UI',sans-serif;text-shadow:0 1px 2px #000d,0 0 6px #0008}
header{display:flex;align-items:center;gap:6px;height:24px;padding:0 2px 4px;font-size:12px;color:#d8d5e6}
header svg{flex:none;opacity:.8}
header b{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
header small{color:#a9a5bd;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
section{display:grid;gap:6px}
.row{display:flex;align-items:center;gap:9px;height:32px}
.av{flex:none;width:28px;height:28px;border-radius:50%;background:#4a4466;opacity:.55}
.av img{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block}
.tag{display:flex;align-items:center;gap:6px;max-width:220px}
.tag span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:14px;color:#9d9aae}
.speaking .av{opacity:1}
.speaking .tag span{color:#f4f2ee}
svg.ic{flex:none;width:14px;height:14px;color:#c9c6d6}
svg.red{color:#ff7478}
.live{flex:none;padding:0 5px;border-radius:4px;background:#7c5cff;font:800 9px/15px system-ui;letter-spacing:.05em;text-shadow:none}
</style><header></header><section></section>`;
const icon = {
  channel:'<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a1 1 0 0 0-1 1v8.3A3.5 3.5 0 1 0 13 15.5V6h3a1 1 0 0 0 0-2h-3a1 1 0 0 0-1-1Z" opacity="0"/><path d="M3 10v4a1 1 0 0 0 1 1h3l4.3 3.4A1 1 0 0 0 13 17.6V6.4a1 1 0 0 0-1.7-.8L7 9H4a1 1 0 0 0-1 1Zm13.5-2.1a1 1 0 0 0-.1 1.4 4.5 4.5 0 0 1 0 5.4 1 1 0 1 0 1.6 1.2 6.5 6.5 0 0 0 0-7.8 1 1 0 0 0-1.5-.2Z"/></svg>',
  mute:'<svg class="ic red" viewBox="0 0 24 24" fill="currentColor"><path d="M12 15a3.5 3.5 0 0 0 3.5-3.5V6a3.5 3.5 0 0 0-7 0v5.5A3.5 3.5 0 0 0 12 15Zm6-3.5a1 1 0 1 0-2 0 4 4 0 0 1-8 0 1 1 0 1 0-2 0 6 6 0 0 0 5 5.9V20H9.5a1 1 0 1 0 0 2h5a1 1 0 1 0 0-2H13v-2.6a6 6 0 0 0 5-5.9Z"/><path d="M4 3.5 20.5 20" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  deaf:'<svg class="ic red" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a9 9 0 0 0-9 9v6a3 3 0 0 0 3 3h1a1 1 0 0 0 1-1v-6a1 1 0 0 0-1-1H5v-1a7 7 0 0 1 14 0v1h-2a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h1a3 3 0 0 0 3-3v-6a9 9 0 0 0-9-9Z"/><path d="M4 3.5 20.5 20" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  video:'<svg class="ic" viewBox="0 0 24 24" fill="currentColor"><path d="M4 6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-1.6l5 2.9A1 1 0 0 0 22 16.5v-9a1 1 0 0 0-1.5-.8L15 9.6V8a2 2 0 0 0-2-2H4Z"/></svg>',
};

// Runs once in the overlay. Someone starting to speak is by far the most common
// update: that only switches a class, rows and pictures are not built again.
const painter = `{
  const icon = ${JSON.stringify(icon)};
  const head = document.querySelector('header'), list = document.querySelector('section');
  let place = '', built = [];
  const build = (p) => {
    const row=document.createElement('div'), av=document.createElement('div'), tag=document.createElement('div'), label=document.createElement('span');
    row.className='row';
    av.className='av';
    if (p.avatar) { const img=document.createElement('img'); img.src=p.avatar; img.alt=''; img.onerror=()=>img.remove(); av.append(img); }
    tag.className='tag'; label.textContent=p.name; tag.append(label);
    if (p.sharing) { const live=document.createElement('i'); live.className='live'; live.textContent='LIVE'; live.style.fontStyle='normal'; tag.append(live); }
    if (p.video) tag.insertAdjacentHTML('beforeend', icon.video);
    if (p.muted) tag.insertAdjacentHTML('beforeend', icon.mute);
    if (p.deafened) tag.insertAdjacentHTML('beforeend', icon.deaf);
    row.append(av,tag);
    return row;
  };
  window.paint = (people) => {
    const where = JSON.stringify([people[0]?.channel, people[0]?.server]);
    if (where !== place) {
      place = where;
      head.replaceChildren();
      if (people[0]?.channel) {
        const label=document.createElement('b'), server=document.createElement('small');
        head.insertAdjacentHTML('beforeend', icon.channel);
        label.textContent=people[0].channel; head.append(label);
        if (people[0].server) { server.textContent=people[0].server; head.append(server); }
      }
    }
    built = people.map((p, i) => {
      const key = JSON.stringify([p.name, p.avatar, p.muted, p.deafened, p.sharing, p.video]);
      const old = built[i];
      const next = old?.key === key ? old : { key, row: build(p) };
      next.row.classList.toggle('speaking', p.speaking);
      if (next !== old) old ? old.row.replaceWith(next.row) : list.append(next.row);
      return next;
    });
    while (list.children.length > built.length) list.lastChild.remove();
  };
}
0`; // a function as the result could not be sent back

export function attachVoiceOverlay(owner:BrowserWindow, origin:string) {
  let overlay:BrowserWindow | undefined;
  let previous = "";
  let previousHeight = 0;
  let people:Person[] = [];
  let hidden = false;
  let ready = false;
  let registered = false;

  function releaseWindow() {
    const win = overlay;
    overlay = undefined;
    ready = false;
    previous = "";
    previousHeight = 0;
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
    const height = HEADER + people.length * ROW;
    if (height !== previousHeight) target.setContentSize(WIDTH, height);
    previousHeight = height;
    void target.webContents.executeJavaScript(`paint(${rows})`).then(() => {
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
      win.webContents.once("did-finish-load",()=>{
        void win.webContents.executeJavaScript(painter).then(()=>{if(win===overlay){ready=true;paint()}}).catch(()=>{if(win===overlay)close()});
      });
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
