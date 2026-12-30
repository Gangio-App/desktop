import { BrowserWindow, nativeImage } from "electron";

import windowIconAsset from "../../assets/desktop/hicolor/128x128.png?inline";

import warp from "../../assets/desktop/warp.webp?inline";

export type SplashPhase = "starting" | "offline";

export type SplashPayload = {
  phase: SplashPhase;
  message?: string;
  retryIn?: number;
};

/**
 * Branded launch screen matching the in-app loader.
 * It is only shown while Gangio loads; updates happen in the background.
 */
export function createSplashWindow() {
  const windowIcon = nativeImage.createFromDataURL(windowIconAsset);

  const splash = new BrowserWindow({
    width: 360,
    height: 360,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    transparent: true,
    frame: false,
    show: false,
    skipTaskbar: false,
    center: true,
    backgroundColor: "#00000000",
    icon: windowIcon,
    title: "Gangio",
    webPreferences: {
      // the splash is plain HTML; status updates are pushed with
      // executeJavaScript, so it needs no Node.js access
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });

  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self' 'unsafe-inline' data:; img-src 'self' data:; script-src 'self' 'unsafe-inline'" />
    <title>Gangio</title>
    <style>
      html, body {
        width: 100%; height: 100%; margin: 0; overflow: hidden;
        font: 600 14px/1.4 Inter, "Segoe UI", system-ui, sans-serif;
        user-select: none; color: #f2f3f7;
      }
      .card {
        position: absolute; inset: 10px; border-radius: 24px;
        background: #292c35; border: 1px solid #ffffff12;
        box-shadow: 0 4px 10px #0003;
        display: flex; flex-direction: column; align-items: center;
        justify-content: center; gap: 14px; -webkit-app-region: drag;
      }
      body.leaving .card { opacity: 0; transition: opacity .25s ease; }
      .mark { width: 132px; height: 132px; }
      .still { display: none; }
      .status { display: flex; flex-direction: column-reverse; gap: 20px; align-items: center; }
      .text { max-width: 290px; text-align: center; overflow-wrap: anywhere; }
      .track { width: 160px; height: 4px; border-radius: 4px; background: #ffffff22; overflow: hidden; }
      .bar { width: 40%; height: 100%; border-radius: inherit; background: #7c5cff;
        animation: slide 1.2s cubic-bezier(.6,0,.4,1) infinite; }
      @keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(250%); } }
      .offline .bar { animation: none; width: 100%; background: #ffba68; }
      .offline .text { color: #ffcf96; }
      @media (prefers-reduced-motion: reduce) {
        .mark, .bar { display: none; }
        .still { display: block; width: 82px; height: 82px; margin: 25px; }
      }
    </style>
  </head>
  <body>
    <div class="card" id="card">
      <img class="mark" src="${warp}" alt="" />
      <img class="still" src="${windowIconAsset}" alt="" />
      <div class="status">
        <div class="text" id="text">Starting Gangio…</div>
        <div class="track"><div class="bar"></div></div>
      </div>
    </div>
    <script>
      const card = document.getElementById('card');
      const text = document.getElementById('text');
      window.__splashStatus = (p) => {
        card.classList.toggle('offline', p && p.phase === 'offline');
        if (p && p.message) text.textContent = p.message;
      };
      window.__splashLeave = () => document.body.classList.add('leaving');
    </script>
  </body>
</html>`;

  splash.once("ready-to-show", () => splash.show());
  splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

  return splash;
}

export function sendSplashStatus(
  splash: BrowserWindow | undefined,
  payload: SplashPayload,
) {
  if (!splash || splash.isDestroyed()) return;
  splash.webContents
    .executeJavaScript(`window.__splashStatus?.(${JSON.stringify(payload)})`)
    .catch((): undefined => undefined);
}

/**
 * Fade the splash out and close it
 */
export function closeSplash(splash: BrowserWindow | undefined) {
  if (!splash || splash.isDestroyed()) return;
  splash.webContents
    .executeJavaScript("window.__splashLeave?.()")
    .catch((): undefined => undefined);
  setTimeout(() => {
    if (!splash.isDestroyed()) splash.close();
  }, 260);
}
