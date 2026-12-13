// Yerel web önizleme köprüsü (yalnız geliştirme).
// Web worktree'sinin dist çıktısını sunar; /api, /ws, /autumn, /january,
// /livekit, /gifbox isteklerini canlı sunucuya aktarır. Böylece masaüstü
// uygulaması GANGIO_ORIGIN_OVERRIDE=http://127.0.0.1:4180 ile yayınlanmamış
// web değişikliklerini canlı veriyle gösterir.
//
// Kullanım: node scripts/yerel-web.mjs [dist-klasörü] [port]
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import tls from "node:tls";

const UPSTREAM = "gangio.chromemt2.fun";
const DIST = path.resolve(
  process.argv[2] || "../gangio-web-entegrasyon/packages/client/dist",
);
const PORT = Number(process.argv[3] || 4180);
const LOCAL = `http://127.0.0.1:${PORT}`;
const PROXIED = /^\/(api|ws|autumn|january|livekit|gifbox)(\/|$|\?)/;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".wasm": "application/wasm",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogg": "audio/ogg",
  ".webmanifest": "application/manifest+json",
};

// Canlı adresleri yerel köprüye çevir (aynı köken → CORS yok).
const rewrite = (s) =>
  s
    .replaceAll(`wss://${UPSTREAM}`, `ws://127.0.0.1:${PORT}`)
    .replaceAll(`https://${UPSTREAM}`, LOCAL);

function serveStatic(req, res) {
  const url = new URL(req.url, LOCAL);
  let file = path.join(DIST, decodeURIComponent(url.pathname));
  if (!file.startsWith(DIST)) return res.writeHead(403).end();
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory())
    file = path.join(DIST, "index.html");
  const ext = path.extname(file);
  const type = MIME[ext] || "application/octet-stream";
  if (ext !== ".js" && ext !== ".html") {
    // Video/ses için parça (Range) desteği.
    const size = fs.statSync(file).size;
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      res.writeHead(206, {
        "content-type": type,
        "accept-ranges": "bytes",
        "content-range": `bytes ${start}-${end}/${size}`,
        "content-length": end - start + 1,
      });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, {
      "content-type": type,
      "accept-ranges": "bytes",
      "content-length": size,
      "cache-control": "no-store",
    });
    return fs.createReadStream(file).pipe(res);
  }
  const body = rewrite(fs.readFileSync(file, "utf8"));
  res.writeHead(200, {
    "content-type": type,
    "cache-control": "no-store",
  });
  res.end(body);
}

function proxy(req, res) {
  const headers = { ...req.headers, host: UPSTREAM };
  delete headers.origin;
  delete headers.referer;
  delete headers["accept-encoding"];
  const up = https.request(
    { host: UPSTREAM, port: 443, path: req.url, method: req.method, headers },
    (ur) => {
      const h = { ...ur.headers };
      for (const k of Object.keys(h))
        if (k.startsWith("access-control-")) delete h[k];
      const ct = String(h["content-type"] || "");
      if (ct.includes("json") && /^\/api\/?(\?|$)/.test(req.url)) {
        const chunks = [];
        ur.on("data", (c) => chunks.push(c));
        ur.on("end", () => {
          const body = rewrite(Buffer.concat(chunks).toString("utf8"));
          delete h["content-length"];
          res.writeHead(ur.statusCode, h);
          res.end(body);
        });
      } else {
        res.writeHead(ur.statusCode, h);
        ur.pipe(res);
      }
    },
  );
  up.on("error", (e) => {
    res.writeHead(502).end(String(e));
  });
  req.pipe(up);
}

// dist'te olmayan uzantılı dosyalar (ör. /shop-assets/*.webp) canlı
// sunucunun kendi klasörlerinde durur: onları da canlıdan getir.
function missingAsset(url) {
  const p = decodeURIComponent(new URL(url, LOCAL).pathname);
  if (!path.extname(p)) return false;
  const file = path.join(DIST, p);
  return !file.startsWith(DIST) || !fs.existsSync(file);
}

const server = http.createServer((req, res) =>
  PROXIED.test(req.url) || missingAsset(req.url)
    ? proxy(req, res)
    : serveStatic(req, res),
);

// WebSocket (ws, livekit) yükseltmelerini TLS üzerinden canlıya aktar.
server.on("upgrade", (req, socket, head) => {
  const up = tls.connect(443, UPSTREAM, { servername: UPSTREAM }, () => {
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const k = req.rawHeaders[i];
      const lk = k.toLowerCase();
      if (lk === "host") lines.push(`Host: ${UPSTREAM}`);
      else if (lk === "origin") lines.push(`Origin: https://${UPSTREAM}`);
      else lines.push(`${k}: ${req.rawHeaders[i + 1]}`);
    }
    up.write(lines.join("\r\n") + "\r\n\r\n");
    if (head?.length) up.write(head);
    up.pipe(socket);
    socket.pipe(up);
  });
  up.on("error", () => socket.destroy());
  socket.on("error", () => up.destroy());
});

server.listen(PORT, "127.0.0.1", () =>
  console.log(`yerel web: ${LOCAL}/app  (dist: ${DIST})`),
);
