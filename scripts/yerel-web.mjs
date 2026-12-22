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
import dns from "node:dns";

// Bazı ağlarda (ör. telefon hotspot) sistem DNS'i alan adını çözemiyor:
// önce sistemi dene, olmazsa Cloudflare/Google DNS'ine sor.
const yedekDns = new dns.Resolver();
yedekDns.setServers(["1.1.1.1", "8.8.8.8"]);
function lookup(host, opts, cb) {
  if (typeof opts === "function") [cb, opts] = [opts, {}];
  dns.lookup(host, opts, (err, addr, fam) => {
    if (!err) return cb(null, addr, fam);
    yedekDns.resolve4(host, (e2, list) => {
      if (e2 || !list?.length) return cb(err);
      if (opts.all) return cb(null, list.map((a) => ({ address: a, family: 4 })));
      cb(null, list[0], 4);
    });
  });
}

const UPSTREAM = "gangio.chromemt2.fun";
const DIST = path.resolve(
  process.argv[2] || "../gangio-web-entegrasyon/packages/client/dist",
);
const PORT = Number(process.argv[3] || 4180);
const LOCAL = `http://127.0.0.1:${PORT}`;
const PROXIED = /^\/(api|ws|autumn|january|livekit|gifbox)(\/|$|\?)/;

// GANGIO_ONIZLEME_YILBASI=1: sunucu tarafı yayına alınmadan yılbaşı mağazasını
// ve Noel Gang çekilişini görmek için sahte veri. Yalnız önizleme; satın alma
// ve katılım canlıya gitmez.
const YILBASI = process.env.GANGIO_ONIZLEME_YILBASI === "1";
const ADMIN = path.resolve(process.env.GANGIO_ADMIN_PANEL || "../gangio-admin-panel");
const XMAS_UNTIL = Date.parse("2027-01-07T21:00:00Z");
const XMAS_ITEMS = [
  ["xmas-holly-wreath", "Holly Wreath", "frame", null, 900, "rare", "xmas-holly-wreath.svg"],
  ["xmas-snow-globe", "Snow Globe", "frame", null, 1400, "epic", "xmas-snow-globe.svg"],
  ["xmas-north-star", "North Star", "frame", null, 2000, "legendary", "xmas-north-star.svg"],
  ["name-candy-cane", "Candy Cane", "name_effect", "candy-cane", 2000, "epic"],
  ["name-frostbite", "Frostbite", "name_effect", "frostbite", 2200, "epic"],
  ["name-tree-lights", "Tree Lights", "name_effect", "tree-lights", 2800, "legendary"],
  ["name-evergreen", "Evergreen", "name_effect", "evergreen", 1800, "rare"],
  ["font-mountains-of-christmas", "Mountains of Christmas", "name_font", "mountains-of-christmas", 900, "rare"],
].map(([id, name, type, style, price, rarity, image]) => ({
  id, name, type, style, price, rarity,
  image: image ? "/shop-assets/" + image : null,
  limited_until: XMAS_UNTIL,
  collection: "xmas-2026",
}));
let raffleJoined = false;
const raffle = () => ({
  id: "noel-gang-2026",
  entry_price: 100,
  closes_at: Date.parse("2026-12-31T21:00:00Z"),
  entries: 37 + (raffleJoined ? 1 : 0),
  joined: raffleJoined,
  drawn: false,
  winners: [],
  you_won: false,
  winner_count: 3,
  prize: { frame: "raffle-sans-2026", tag: "ŞANS", badge: "2026 Şans" },
});

function previewApi(req, res) {
  const url = req.url.split("?")[0];
  if (url === "/api/shop/public/raffle" || url === "/api/shop/public/raffle/join") {
    if (url.endsWith("/join")) raffleJoined = true;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(raffle()));
    return true;
  }
  // yeni görseller henüz sunucuda yok: yerel admin-panel klasöründen
  const local =
    url.startsWith("/shop-assets/") ? path.join(ADMIN, "public", url)
    : url.startsWith("/assets/badges/") ? path.join(ADMIN, "seed-assets", "badges", path.basename(url))
    : null;
  if (local && fs.existsSync(local)) {
    res.writeHead(200, { "content-type": MIME[path.extname(local)] || "application/octet-stream" });
    fs.createReadStream(local).pipe(res);
    return true;
  }
  return false;
}

/** /api/shop/public/* yanıtına yılbaşı ürünlerini ekle */
function withXmas(body) {
  try {
    const p = JSON.parse(body);
    if (!Array.isArray(p.items)) return body;
    const have = new Set(p.items.map((i) => i.id));
    p.items = [...XMAS_ITEMS.filter((i) => !have.has(i.id)), ...p.items];
    return JSON.stringify(p);
  } catch {
    return body;
  }
}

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
    { host: UPSTREAM, port: 443, path: req.url, method: req.method, headers, lookup },
    (ur) => {
      const h = { ...ur.headers };
      for (const k of Object.keys(h))
        if (k.startsWith("access-control-")) delete h[k];
      const ct = String(h["content-type"] || "");
      const shopJson = YILBASI && ct.includes("json") && req.url.startsWith("/api/shop/public/");
      if ((ct.includes("json") && /^\/api\/?(\?|$)/.test(req.url)) || shopJson) {
        const chunks = [];
        ur.on("data", (c) => chunks.push(c));
        ur.on("end", () => {
          let body = rewrite(Buffer.concat(chunks).toString("utf8"));
          if (shopJson) body = withXmas(body);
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
    // bağlantı yanıt yarıdayken koparsa başlık zaten gitmiştir
    if (res.headersSent) res.destroy(e);
    else res.writeHead(502).end(String(e));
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

const server = http.createServer((req, res) => {
  if (YILBASI && previewApi(req, res)) return;
  return PROXIED.test(req.url) || missingAsset(req.url)
    ? proxy(req, res)
    : serveStatic(req, res);
});

// WebSocket (ws, livekit) yükseltmelerini TLS üzerinden canlıya aktar.
server.on("upgrade", (req, socket, head) => {
  const up = tls.connect({ port: 443, host: UPSTREAM, servername: UPSTREAM, lookup }, () => {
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
  console.log(`yerel web: ${LOCAL}/app  (dist: ${DIST})${YILBASI ? "  [yılbaşı önizleme verisi]" : ""}`),
);
