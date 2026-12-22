import {
  type BrowserWindow,
  app,
  clipboard,
  ipcMain,
  net,
  powerMonitor,
  protocol,
} from "electron";

import { version } from "../../package.json";

import offlineHtml from "./offline.html?raw";

/**
 * The "can't connect" screen.
 *
 * Whenever the main document of the web app fails to load (no internet, DNS,
 * refused connection, a 5xx from the server, a bad certificate) or the page
 * keeps crashing, the main window shows a bundled page instead of Chromium's
 * blank white error page. It works out why with a couple of tiny probes,
 * shows a stable error code, retries with backoff and goes back to the app
 * by itself once the server answers again.
 *
 * Once the web app has loaded it handles lost connections itself (it has its
 * own reconnect banner), so this only takes over when a page load fails.
 */

export const OFFLINE_SCHEME = "gangio-offline";
const OFFLINE_URL = `${OFFLINE_SCHEME}://screen/`;

// must happen before the app is ready
protocol.registerSchemesAsPrivileged([
  { scheme: OFFLINE_SCHEME, privileges: { standard: true, secure: true } },
]);

export type ConnectionKind =
  | "offline"
  | "dns"
  | "server"
  | "server-error"
  | "tls"
  | "crash";

export type ConnectionState = {
  /** stable code shown to the user and written to the log */
  code: string;
  kind: ConnectionKind;
  /** HTTP status for server errors */
  status?: number;
  /** Chromium net error, e.g. ERR_CONNECTION_REFUSED / -102 */
  netError?: { name: string; code: number };
  url: string;
  /** ISO time the problem was first seen */
  at: string;
  attempt: number;
  /** epoch ms of the next automatic retry, null = no automatic retry */
  retryAt: number | null;
  /** a check is running right now */
  checking: boolean;
  version: string;
  locale: string;
  customFrame: boolean;
  platform: NodeJS.Platform;
};

/** 2, 4, 8, 16, then every 30 seconds */
const BACKOFF_S = [2, 4, 8, 16, 30];
const PROBE_TIMEOUT_MS = 5_000;
/** small public endpoints that answer quickly; any answer = internet works */
const DEFAULT_INTERNET_PROBES = [
  "https://www.gstatic.com/generate_204",
  "https://cloudflare.com/cdn-cgi/trace",
  "http://www.msftconnecttest.com/connecttest.txt",
];
/** renderer crashes within CRASH_WINDOW_MS before we stop reloading */
const CRASH_LIMIT = 3;
const CRASH_WINDOW_MS = 60_000;

// development builds can point the internet probe at a closed port to
// simulate "no internet" without touching the real network
const INTERNET_PROBES =
  !app.isPackaged && process.env.GANGIO_PROBE_URLS
    ? process.env.GANGIO_PROBE_URLS.split(",").map((s) => s.trim()).filter(Boolean)
    : DEFAULT_INTERNET_PROBES;

let win: BrowserWindow | undefined;
let appUrl: URL;
let getCustomFrame: () => boolean = () => false;

let state: ConnectionState | undefined;
/** the window is showing (or loading) the offline page */
let active = false;
let attempt = 0;
let retryTimer: NodeJS.Timeout | undefined;
let onlineTimer: NodeJS.Timeout | undefined;
let lastOnline = true;
let checking = false;
/** a retry is loading the app; its did-finish-load ends the screen */
let appLoadPending = false;
/** 5xx status of a main document we cancelled, see onHeadersReceived */
let blockedStatus: number | undefined;
const crashes: number[] = [];

const alive = () => !!win && !win.isDestroyed();
const isOfflinePage = (url: string) => url.startsWith(`${OFFLINE_SCHEME}:`);
const locale = () => (app.getLocale() || "en").toLowerCase();

const TLS_ERROR = /CERT|SSL|_TLS|INSECURE/;
const DNS_ERROR = /NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|DNS_/;
const OFFLINE_ERROR = /INTERNET_DISCONNECTED|NETWORK_CHANGED|NETWORK_IO_SUSPENDED/;

function codeFor(kind: ConnectionKind, status?: number) {
  switch (kind) {
    case "offline":
      return "GNG-NET-OFFLINE";
    case "dns":
      return "GNG-DNS";
    case "server":
      return "GNG-SRV-UNREACHABLE";
    case "server-error":
      return `GNG-SRV-${status ?? 500}`;
    case "tls":
      return "GNG-TLS";
    case "crash":
      return "GNG-CRASH";
  }
}

/** "net::ERR_CONNECTION_REFUSED" / "ERR_CONNECTION_REFUSED" → name only */
function netErrorName(text: string | undefined) {
  return /ERR_[A-Z0-9_]+/.exec(text ?? "")?.[0];
}

type ProbeResult = { ok: boolean; status?: number; error?: string };

async function probe(url: string, method: "HEAD" | "GET" = "HEAD"): Promise<ProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await net.fetch(url, {
      method,
      cache: "no-store",
      redirect: "follow",
      signal: controller.signal,
    });
    return { ok: true, status: res.status };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: controller.signal.aborted ? "ERR_TIMED_OUT" : netErrorName(message) ?? message,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** true when at least one neutral public endpoint answers */
async function internetWorks() {
  if (!net.isOnline()) return false;
  const results = await Promise.all(INTERNET_PROBES.map((url) => probe(url)));
  return results.some((r) => r.ok);
}

/** HEAD the app address: answered below 500 = the server is back */
const probeServer = () => probe(appUrl.toString());

type Failure = {
  netError?: { name: string; code: number };
  status?: number;
  crash?: boolean;
};

/** quick guess straight from the error, before any probe has finished */
function guessKind(f: Failure): ConnectionKind {
  const name = f.netError?.name ?? "";
  if (f.crash) return "crash";
  if (f.status) return "server-error";
  if (TLS_ERROR.test(name)) return "tls";
  if (!net.isOnline() || OFFLINE_ERROR.test(name)) return "offline";
  if (DNS_ERROR.test(name)) return "dns";
  return "server";
}

/**
 * Work out why the app could not load. Tells "the internet is down" apart
 * from "our server is down" with a HEAD to our server and to neutral hosts.
 */
async function diagnose(f: Failure, server?: ProbeResult): Promise<{ kind: ConnectionKind; status?: number }> {
  if (f.crash) return { kind: "crash" };
  const name = f.netError?.name ?? "";
  if (TLS_ERROR.test(name)) return { kind: "tls" };
  if (!net.isOnline()) return { kind: "offline" };

  const [internet, srv] = await Promise.all([
    internetWorks(),
    server ? Promise.resolve(server) : probeServer(),
  ]);

  if (srv.ok && srv.status && srv.status >= 500) return { kind: "server-error", status: srv.status };
  if (f.status) return { kind: "server-error", status: f.status };
  if (!srv.ok && TLS_ERROR.test(srv.error ?? "")) return { kind: "tls" };
  if (!internet) return { kind: "offline" };
  if (DNS_ERROR.test(name) || DNS_ERROR.test(srv.error ?? "")) return { kind: "dns" };
  return { kind: "server" };
}

function pushState() {
  if (!win || !alive() || !state || !isOfflinePage(win.webContents.getURL())) return;
  win.webContents.send("offline:state", state);
}

function setState(next: Partial<ConnectionState>) {
  state = { ...state, ...next } as ConnectionState;
  pushState();
}

function log(prefix: string) {
  if (!state) return;
  const err = state.netError ? ` net::${state.netError.name} (${state.netError.code})` : "";
  const status = state.status ? ` HTTP ${state.status}` : "";
  console.warn(`[connection] ${prefix} ${state.code}${err}${status} ${state.url} attempt=${state.attempt}`);
}

function stopTimers() {
  clearTimeout(retryTimer);
  retryTimer = undefined;
}

function scheduleRetry() {
  stopTimers();
  if (!state || state.kind === "crash") {
    // a crash is not fixed by waiting; only the button retries
    setState({ retryAt: null, checking: false });
    return;
  }
  const seconds = BACKOFF_S[Math.min(attempt, BACKOFF_S.length - 1)];
  attempt += 1;
  const retryAt = Date.now() + seconds * 1000;
  setState({ retryAt, checking: false, attempt });
  retryTimer = setTimeout(() => void retryNow("timer"), seconds * 1000);
}

/** watch the OS network state while the screen is up: retry when it comes back */
function startOnlineWatch() {
  if (onlineTimer) return;
  lastOnline = net.isOnline();
  onlineTimer = setInterval(() => {
    const online = net.isOnline();
    if (online && !lastOnline) void retryNow("back online");
    lastOnline = online;
  }, 2_000);
}

function stopOnlineWatch() {
  clearInterval(onlineTimer);
  onlineTimer = undefined;
}

function loadApp() {
  if (!alive()) return;
  appLoadPending = true;
  win.loadURL(appUrl.toString()).catch((): undefined => undefined);
}

/** show the offline page (if not already) and classify the failure */
async function showOffline(f: Failure, url: string) {
  if (!alive()) return;
  stopTimers();
  const kind = guessKind(f);
  const first = !active;
  active = true;
  startOnlineWatch();

  state = {
    code: codeFor(kind, f.status),
    kind,
    status: f.status,
    netError: f.netError,
    url,
    at: first || !state ? new Date().toISOString() : state.at,
    attempt,
    retryAt: null,
    checking: kind !== "crash",
    version,
    locale: locale(),
    customFrame: getCustomFrame(),
    platform: process.platform,
  };

  if (!isOfflinePage(win.webContents.getURL())) {
    const query = new URLSearchParams({
      lang: state.locale,
      kind: state.kind,
      code: state.code,
      frame: state.customFrame ? "custom" : "native",
    });
    win.loadURL(`${OFFLINE_URL}?${query}`).catch((): undefined => undefined);
  } else {
    pushState();
  }

  if (kind === "crash") {
    log("showing");
    scheduleRetry();
    return;
  }

  checking = true;
  try {
    const result = await diagnose(f);
    if (!active) return;
    setState({ kind: result.kind, status: result.status, code: codeFor(result.kind, result.status) });
    log("showing");
  } finally {
    checking = false;
  }
  if (active) scheduleRetry();
}

/**
 * Retry now: check the server first and only load the app when it answers,
 * so a still-broken connection does not flash a failed load.
 */
export async function retryNow(reason: string) {
  if (!active || !alive() || checking) return;
  stopTimers();
  checking = true;
  setState({ checking: true, retryAt: null });
  console.info(`[connection] retry (${reason})`);
  try {
    if (state?.kind === "crash") {
      crashes.length = 0;
      loadApp();
      return;
    }
    const server = await probeServer();
    if (!active) return;
    if (server.ok && server.status < 500) {
      loadApp();
      return;
    }
    // the server answered (with a 5xx): there is no network error any more
    const failure: Failure = {
      netError: undefined,
      status: server.ok ? server.status : undefined,
    };
    if (!server.ok) {
      const name = server.error ?? state?.netError?.name ?? "ERR_FAILED";
      failure.netError = { name, code: state?.netError?.name === name ? state.netError.code : 0 };
    }
    const result = await diagnose(failure, server);
    if (!active) return;
    setState({
      kind: result.kind,
      status: result.status,
      code: codeFor(result.kind, result.status),
      netError: failure.netError,
    });
    log("still failing");
    scheduleRetry();
  } finally {
    checking = false;
  }
}

/** F5 / Ctrl+R: retry from the offline page instead of reloading it */
export function reloadMainWindow() {
  if (!alive()) return;
  if (active && isOfflinePage(win.webContents.getURL())) {
    void retryNow("reload shortcut");
  } else {
    win.webContents.reload();
  }
}

/**
 * The page crashed or was killed (out of memory, GPU reset...). Reload it,
 * but stop after a few crashes in a row and show the crash screen instead of
 * a reload loop.
 */
export function handleRendererGone(details: Electron.RenderProcessGoneDetails) {
  if (details.reason === "clean-exit" || !alive()) return;
  const now = Date.now();
  while (crashes.length && now - crashes[0] > CRASH_WINDOW_MS) crashes.shift();
  crashes.push(now);

  const onOfflinePage = isOfflinePage(win.webContents.getURL());
  if (crashes.length >= CRASH_LIMIT && !onOfflinePage) {
    console.error(`[connection] renderer crashed ${crashes.length} times, showing the crash screen`);
    // the crashed page is gone; load the screen into a fresh renderer
    active = false;
    void showOffline(
      { crash: true, netError: { name: details.reason.toUpperCase().replace(/-/g, "_"), code: details.exitCode } },
      appUrl.toString(),
    );
    return;
  }

  const delay = crashes.length > 1 ? 5_000 : 250;
  setTimeout(() => {
    if (!alive()) return;
    if (onOfflinePage) {
      win.loadURL(win.webContents.getURL()).catch((): undefined => undefined);
    } else {
      loadApp();
    }
  }, delay);
}

let protocolReady = false;
let ipcReady = false;

function registerProtocol() {
  if (protocolReady) return;
  protocolReady = true;
  protocol.handle(OFFLINE_SCHEME, () =>
    new Response(offlineHtml, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy":
          "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:",
        "cache-control": "no-store",
      },
    }),
  );
}

function registerIpc() {
  if (ipcReady) return;
  ipcReady = true;
  const fromOfflinePage = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) =>
    alive() && e.sender === win.webContents && isOfflinePage(e.sender.getURL());

  ipcMain.handle("offline:get-state", (e) => (fromOfflinePage(e) ? state : undefined));
  ipcMain.on("offline:retry", (e, reason: unknown) => {
    if (fromOfflinePage(e)) void retryNow(typeof reason === "string" ? reason : "button");
  });
  ipcMain.on("offline:copy", (e, text: unknown) => {
    if (!fromOfflinePage(e) || typeof text !== "string") return;
    // clipboard.writeText returns a Promise since Electron 44
    void Promise.resolve(clipboard.writeText(text.slice(0, 4000))).catch((): undefined => undefined);
  });

  // after sleep the connection usually comes back a moment later
  powerMonitor.on("resume", () => setTimeout(() => void retryNow("resume"), 3_000));
}

/**
 * Watch the main window: show the connection screen when its main document
 * fails to load and go back to the app when it works again.
 */
export function attachConnectionGuard(
  window: BrowserWindow,
  url: URL,
  customFrame: () => boolean,
) {
  win = window;
  appUrl = url;
  getCustomFrame = customFrame;
  registerProtocol();
  registerIpc();

  const contents = window.webContents;

  contents.on("did-fail-load", (_e, code, description, failedUrl, isMainFrame) => {
    // -3 = aborted (a newer navigation replaced this one)
    if (!isMainFrame || code === -3 || isOfflinePage(failedUrl)) return;
    const status = blockedStatus;
    blockedStatus = undefined;
    appLoadPending = false;
    const name = netErrorName(description) ?? description ?? "ERR_FAILED";
    console.warn(`[connection] load failed: net::${name} (${code}) ${failedUrl}`);
    void showOffline(
      status ? { status } : { netError: { name, code } },
      failedUrl || appUrl.toString(),
    );
  });

  // A 502/503/504 from the server (or the proxy in front of it) would show
  // the proxy's plain error page; cancel it and show our screen instead.
  // The cancelled load ends in did-fail-load above.
  contents.session.webRequest.onHeadersReceived(
    { urls: [`${appUrl.origin}/*`] },
    (details, callback) => {
      if (
        details.resourceType === "mainFrame" &&
        details.webContentsId === contents.id &&
        details.statusCode >= 500
      ) {
        blockedStatus = details.statusCode;
        callback({ cancel: true });
        return;
      }
      callback({});
    },
  );

  contents.on("did-finish-load", () => {
    const current = contents.getURL();
    if (isOfflinePage(current)) {
      pushState();
      return;
    }
    // (Chromium may also finish loading its empty error page after a
    // failed load; that must not count as connected)
    if (active && !appLoadPending) return;
    // the app loaded: leave the connection screen
    if (active) console.info("[connection] connected again");
    appLoadPending = false;
    active = false;
    attempt = 0;
    state = undefined;
    stopTimers();
    stopOnlineWatch();
  });

  window.on("closed", () => {
    stopTimers();
    stopOnlineWatch();
    active = false;
  });
}

/** the connection screen is showing */
export const isConnectionScreenActive = () => active;
