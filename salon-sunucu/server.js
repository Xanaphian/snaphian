// Naphian Salon: genel sohbet sunucusu.
// HTTP (kimlik, fotoğraf yükleme) + WebSocket (anlık mesajlar). Önünde Caddy durur (TLS);
// bu süreç yalnız 127.0.0.1'i dinler.
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { WebSocketServer } from "ws";
import sharp from "sharp";
import { openDb } from "./db.js";
import { createEsle, esleCode, eslePage, isCode } from "./esle.js";
import { cleanFx } from "./fx.js";

const env = process.env;
const PORT = Number(env.SALON_PORT || 8790);
const HOST = env.SALON_HOST || "127.0.0.1";
const DATA = env.SALON_DATA || "./data";
const UPLOADS = path.join(DATA, "uploads");
const SECRET = env.SALON_SECRET || "";
const ADMINS = new Set((env.SALON_ADMINS || "").split(",").map((s) => s.trim()).filter(Boolean));
const SPOTIFY_ME = env.SALON_SPOTIFY_ME || "https://api.spotify.com/v1/me";
const TOKEN_TTL_MS = 12 * 3600_000;
const MAX_TEXT = 1000;
const MAX_NAME = 32;
const MAX_UPLOAD = 5 * 1024 * 1024;
const IMAGE_DAYS = Number(env.SALON_IMAGE_DAYS || 30);
const MESSAGE_DAYS = Number(env.SALON_MESSAGE_DAYS || 90);
const HISTORY_PAGE = 50;

if (SECRET.length < 32) {
  console.error("SALON_SECRET en az 32 karakter olmalı.");
  process.exit(1);
}
fs.mkdirSync(UPLOADS, { recursive: true });
const store = openDb(path.join(DATA, "salon.db"));

// ---------- Yardımcılar ----------

/** Kontrol karakterlerini atar, boşlukları sadeleştirir. */
export function cleanText(s, max) {
  if (typeof s !== "string") return "";
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}
function cleanName(s) {
  return cleanText(String(s ?? "").replace(/\s+/g, " "), MAX_NAME) || "Dinleyici";
}

function sign(uid, exp) {
  const body = `${Buffer.from(uid).toString("base64url")}.${exp}`;
  const mac = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  return `${body}.${mac}`;
}
function verify(token) {
  if (typeof token !== "string") return null;
  const [u, exp, mac] = token.split(".");
  if (!u || !exp || !mac) return null;
  const want = crypto.createHmac("sha256", SECRET).update(`${u}.${exp}`).digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Number(exp) < Date.now()) return null;
  return Buffer.from(u, "base64url").toString();
}

/** Basit kayan pencere sınırlayıcı. */
function limiter(max, windowMs) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, arr] of hits) if (!arr.length || arr[arr.length - 1] < now - windowMs) hits.delete(k);
  }, 60_000).unref();
  return (key) => {
    const now = Date.now();
    const arr = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
    if (arr.length >= max) {
      hits.set(key, arr);
      return false;
    }
    arr.push(now);
    hits.set(key, arr);
    return true;
  };
}
const rlAuthIp = limiter(20, 10 * 60_000);
const rlMsg = limiter(5, 10_000);
const rlUpload = limiter(20, 3600_000);
const rlUploadIp = limiter(40, 3600_000);
const rlConnIp = limiter(30, 60_000);
const rlUsers = limiter(60, 60_000);

function clientIp(req) {
  // Caddy X-Forwarded-For ekler; doğrudan bağlantıda soket adresi.
  const xf = req.headers["x-forwarded-for"];
  if (typeof xf === "string" && req.socket.remoteAddress === "127.0.0.1") return xf.split(",")[0].trim();
  return req.socket.remoteAddress ?? "?";
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > max) {
        reject(Object.assign(new Error("too_large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const IMG_HOST = /^https:\/\/([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com)\//i;
// Profil fotoğrafı Facebook bağlantılı hesaplarda Facebook'un sunucusundan gelir
const AVATAR_HOST = /^https:\/\/([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com|fbsbx\.com|fbcdn\.net)\//i;
/** Şarkı kartı: yalnız bilinen alanlar, Spotify dışı resim adresi kabul edilmez. */
export function cleanTrack(t) {
  if (!t || typeof t !== "object") return null;
  const name = cleanText(t.name, 200);
  if (!name) return null;
  const uri = typeof t.uri === "string" && /^spotify:(track|episode):[A-Za-z0-9]{10,40}$/.test(t.uri) ? t.uri : null;
  const image = typeof t.image === "string" && IMG_HOST.test(t.image) && t.image.length < 300 ? t.image : null;
  const num = (v, max) => (Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : 0);
  return {
    uri,
    name,
    artist: cleanText(t.artist, 200),
    album: cleanText(t.album, 200),
    image,
    dur: num(t.dur, 24 * 3600_000),
    pos: num(t.pos, 24 * 3600_000),
    local: !uri,
    // paylaşanın açık efekti (yoksa alan hiç yazılmaz; eski uygulamalar etkilenmez)
    ...(uri && cleanFx(t.fx) ? { fx: cleanFx(t.fx) } : {}),
  };
}

/** Mesajlara eklenen profil fotoğrafı: kullanıcı başına kısa süre önbellekte. */
const avatarCache = new Map();
function avatarOf(uid) {
  if (!uid) return null;
  const c = avatarCache.get(uid);
  if (c && c.at > Date.now() - 300_000) return c.v;
  const v = store.getUser(uid)?.avatar ?? null;
  avatarCache.set(uid, { v, at: Date.now() });
  return v;
}

function publicMsg(m) {
  if (!m) return null;
  let reply = null;
  if (m.reply_to) {
    const r = store.getMessage(m.reply_to);
    if (r) reply = { id: r.id, name: r.name, kind: r.kind, text: r.deleted ? "" : r.text.slice(0, 140), deleted: !!r.deleted };
  }
  return {
    id: m.id,
    uid: m.uid,
    name: m.name,
    avatar: avatarOf(m.uid),
    kind: m.kind,
    text: m.text,
    reply,
    track: m.track ? JSON.parse(m.track) : null,
    image: m.image ? `/u/${m.image}` : null,
    ts: m.ts,
    deleted: !!m.deleted,
  };
}

// ---------- WebSocket ----------

/** @type {Map<import("ws").WebSocket, {uid: string, name: string}>} */
const clients = new Map();

function broadcast(obj) {
  const data = JSON.stringify(obj);
  for (const ws of clients.keys()) if (ws.readyState === 1) ws.send(data);
}
function onlineCount() {
  return new Set([...clients.values()].map((c) => c.uid)).size;
}
let lastOnline = -1;
function pushOnline() {
  const n = onlineCount();
  if (n === lastOnline) return;
  lastOnline = n;
  broadcast({ t: "online", n });
}

function systemMessage(text) {
  const m = store.addMessage({ uid: null, name: "Sohbet", kind: "system", text, ts: Date.now() });
  broadcast({ t: "msg", m: publicMsg(m) });
}

function handle(ws, me, raw) {
  let p;
  try {
    p = JSON.parse(raw);
  } catch {
    return;
  }
  if (!p || typeof p !== "object") return;
  const err = (code, text) => ws.send(JSON.stringify({ t: "error", code, text, ref: p.ref }));
  const user = store.getUser(me.uid);
  if (!user || user.banned) {
    err("banned", "Sohbete erişimin kapatıldı.");
    return ws.close(4003, "banned");
  }
  const admin = ADMINS.has(me.uid);

  switch (p.t) {
    case "ping":
      return ws.send('{"t":"pong"}');
    case "history": {
      const before = Number.isInteger(p.before) && p.before > 0 ? p.before : undefined;
      const rows = store.history(before, HISTORY_PAGE).map(publicMsg);
      return ws.send(JSON.stringify({ t: "history", before: before ?? null, msgs: rows, more: rows.length === HISTORY_PAGE }));
    }
    case "send": {
      if (user.muted_until > Date.now()) return err("muted", "Şu an susturuldun.");
      if (!rlMsg(me.uid)) return err("rate", "Çok hızlı yazıyorsun, biraz bekle.");
      const text = cleanText(p.text, MAX_TEXT);
      const track = p.track ? cleanTrack(p.track) : null;
      const image = typeof p.image === "string" && /^[a-f0-9]{32}\.webp$/.test(p.image) && fs.existsSync(path.join(UPLOADS, p.image)) ? p.image : null;
      if (!text && !track && !image) return err("empty", "Boş mesaj gönderilemez.");
      let reply_to = null;
      if (Number.isInteger(p.replyTo)) {
        const r = store.getMessage(p.replyTo);
        if (r && !r.deleted) reply_to = r.id;
      }
      const kind = track ? "track" : image ? "image" : "text";
      const m = store.addMessage({ uid: me.uid, name: me.name, kind, text, reply_to, track: track ? JSON.stringify(track) : null, image, ts: Date.now() });
      return broadcast({ t: "msg", m: publicMsg(m), ref: p.ref });
    }
    case "delete": {
      const m = Number.isInteger(p.id) ? store.getMessage(p.id) : null;
      if (!m || m.deleted) return;
      if (m.uid !== me.uid && !admin) return err("forbidden", "Bu mesajı silemezsin.");
      store.deleteMessage(m.id);
      if (m.image) fs.rm(path.join(UPLOADS, m.image), { force: true }, () => {});
      return broadcast({ t: "deleted", id: m.id });
    }
    case "report": {
      if (Number.isInteger(p.id)) store.report(p.id, me.uid);
      return ws.send(JSON.stringify({ t: "reported", id: p.id }));
    }
    case "mod": {
      // Yönetici: {t:"mod", action:"ban"|"unban"|"mute"|"unmute", id:<mesaj kimliği>, minutes?}
      if (!admin) return err("forbidden", "Yetkin yok.");
      const m = Number.isInteger(p.id) ? store.getMessage(p.id) : null;
      if (!m || !m.uid || ADMINS.has(m.uid)) return;
      if (p.action === "ban" || p.action === "unban") store.setBan(m.uid, p.action === "ban");
      else if (p.action === "mute") store.setMute(m.uid, Date.now() + Math.min(Math.max(Number(p.minutes) || 60, 1), 60 * 24 * 30) * 60_000);
      else if (p.action === "unmute") store.setMute(m.uid, 0);
      else return;
      if (p.action === "ban") {
        for (const [c, info] of clients) if (info.uid === m.uid) c.close(4003, "banned");
      }
      return ws.send(JSON.stringify({ t: "modded", id: p.id, action: p.action }));
    }
  }
}

// ---------- HTTP ----------

async function handleAuth(req, res) {
  if (!rlAuthIp(clientIp(req))) return sendJson(res, 429, { error: "rate" });
  let body;
  try {
    body = JSON.parse((await readBody(req, 8 * 1024)).toString() || "{}");
  } catch {
    return sendJson(res, 400, { error: "bad_json" });
  }
  const spotifyToken = typeof body.spotifyToken === "string" ? body.spotifyToken : "";
  if (!spotifyToken || spotifyToken.length > 2048) return sendJson(res, 400, { error: "no_token" });
  let me;
  try {
    const r = await fetch(SPOTIFY_ME, { headers: { Authorization: `Bearer ${spotifyToken}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return sendJson(res, 401, { error: "spotify_rejected" });
    me = await r.json();
  } catch {
    return sendJson(res, 502, { error: "spotify_unreachable" });
  }
  if (!me || typeof me.id !== "string" || !me.id) return sendJson(res, 401, { error: "spotify_rejected" });
  const uid = `spotify:${me.id}`;
  const existing = store.getUser(uid);
  if (existing?.banned) return sendJson(res, 403, { error: "banned" });
  const name = cleanName(body.name || me.display_name || me.id);
  // Spotify profil fotoğrafı (yalnız Spotify'ın kendi resim sunucularından)
  const imgs = Array.isArray(me.images) ? me.images.filter((i) => typeof i?.url === "string" && AVATAR_HOST.test(i.url) && i.url.length < 500) : [];
  imgs.sort((a, b) => (a.width ?? 999) - (b.width ?? 999));
  const avatar = (imgs.find((i) => (i.width ?? 0) >= 64) ?? imgs[imgs.length - 1])?.url ?? null;
  const { isNew } = store.upsertUser(uid, name, avatar);
  avatarCache.delete(uid);
  // "aramıza katıldı" yalnız kurulumu bitirip Sohbete ilk kez bağlanan hesap için, bir kez.
  if (isNew) systemMessage(`${name} aramıza katıldı`);
  const exp = Date.now() + TOKEN_TTL_MS;
  return sendJson(res, 200, { token: sign(uid, exp), exp, uid, name, admin: ADMINS.has(uid) });
}

/** Eşlik et için kimlik: Sohbet hesabı açmaz, yalnız Spotify'ı doğrular. */
async function handleEsleAuth(req, res) {
  if (!rlAuthIp(clientIp(req))) return sendJson(res, 429, { error: "rate" });
  let body;
  try {
    body = JSON.parse((await readBody(req, 8 * 1024)).toString() || "{}");
  } catch {
    return sendJson(res, 400, { error: "bad_json" });
  }
  const spotifyToken = typeof body.spotifyToken === "string" ? body.spotifyToken : "";
  if (!spotifyToken || spotifyToken.length > 2048) return sendJson(res, 400, { error: "no_token" });
  let me;
  try {
    const r = await fetch(SPOTIFY_ME, { headers: { Authorization: `Bearer ${spotifyToken}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return sendJson(res, 401, { error: "spotify_rejected" });
    me = await r.json();
  } catch {
    return sendJson(res, 502, { error: "spotify_unreachable" });
  }
  if (!me || typeof me.id !== "string" || !me.id) return sendJson(res, 401, { error: "spotify_rejected" });
  const uid = `spotify:${me.id}`;
  const exp = Date.now() + TOKEN_TTL_MS;
  return sendJson(res, 200, { token: sign(uid, exp), exp, code: esleCode(SECRET, uid), name: cleanName(body.name || me.display_name || me.id) });
}

async function handleUpload(req, res) {
  const auth = req.headers.authorization ?? "";
  const uid = verify(auth.startsWith("Bearer ") ? auth.slice(7) : "");
  const user = uid && store.getUser(uid);
  if (!user || user.banned) return sendJson(res, 401, { error: "unauthorized" });
  if (user.muted_until > Date.now()) return sendJson(res, 403, { error: "muted" });
  if (!rlUpload(uid) || !rlUploadIp(clientIp(req))) return sendJson(res, 429, { error: "rate" });
  const len = Number(req.headers["content-length"] || 0);
  if (len > MAX_UPLOAD) return sendJson(res, 413, { error: "too_large" });
  let buf;
  try {
    buf = await readBody(req, MAX_UPLOAD);
  } catch (e) {
    return sendJson(res, e.status || 400, { error: "too_large" });
  }
  // İçerik türünü başlığa değil dosyanın kendisine bakarak anla, sonra yeniden kodla:
  // EXIF/GPS dahil tüm üst veri silinir, olası zararlı içerik dışarıda kalır.
  let out;
  try {
    const img = sharp(buf, { limitInputPixels: 40_000_000, failOn: "error" });
    const meta = await img.metadata();
    if (!["jpeg", "png", "webp", "gif"].includes(meta.format ?? "")) return sendJson(res, 415, { error: "bad_type" });
    out = await img.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  } catch {
    return sendJson(res, 415, { error: "bad_image" });
  }
  const name = `${crypto.randomBytes(16).toString("hex")}.webp`;
  await fs.promises.writeFile(path.join(UPLOADS, name), out, { mode: 0o640 });
  return sendJson(res, 200, { image: name, url: `/u/${name}` });
}

/** Naphian kullanıcısını profil aramasına uygun biçime çevirir (Spotify kimliği önekisiz). */
export function publicUser(u) {
  return { id: String(u.uid).replace(/^spotify:/, ""), name: u.name, avatar: u.avatar ?? null };
}

/**
 * Profil araması: Spotify Web API kullanıcı aramıyor (ve kişisel katmanda /users/{id} kapalı),
 * bu yüzden Sohbet'e bir kez bağlanmış Naphian kullanıcıları ad ya da kimlikle bulunur.
 * Yalnız giriş yapmış (Salon anahtarı olan) kullanıcılar arayabilir.
 */
function handleUsers(req, res, url) {
  const auth = req.headers.authorization ?? "";
  const uid = verify(auth.startsWith("Bearer ") ? auth.slice(7) : "");
  const me = uid && store.getUser(uid);
  if (!me || me.banned) return sendJson(res, 401, { error: "unauthorized" });
  if (!rlUsers(uid)) return sendJson(res, 429, { error: "rate" });
  const rest = url.pathname.slice("/api/users".length);
  if (rest.startsWith("/")) {
    const id = decodeURIComponent(rest.slice(1));
    if (!id || id.length > 128) return sendJson(res, 404, { error: "not_found" });
    const u = store.getUser(`spotify:${id}`);
    if (!u || u.banned) return sendJson(res, 404, { error: "not_found" });
    return sendJson(res, 200, publicUser(u));
  }
  const q = cleanText(url.searchParams.get("q") ?? "", 64).replace(/\s+/g, " ");
  if (q.length < 2) return sendJson(res, 200, { users: [] });
  const limit = Math.min(20, Math.max(1, Number(url.searchParams.get("limit")) || 10));
  return sendJson(res, 200, { users: store.findUsers(q, limit).map(publicUser) });
}

const server = http.createServer(async (req, res) => {
  // Uygulama tauri:// ya da http://tauri.localhost kökeninden istek atar. Çerez yok, kimlik
  // Authorization başlığında; bu yüzden her kökene izin vermek güvenli.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Max-Age", "86400");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }
  try {
    const url = new URL(req.url ?? "/", "http://x");
    if (req.method === "POST" && url.pathname === "/api/auth") return await handleAuth(req, res);
    if (req.method === "POST" && url.pathname === "/api/upload") return await handleUpload(req, res);
    if (req.method === "POST" && url.pathname === "/api/esle-auth") return await handleEsleAuth(req, res);
    if (req.method === "GET" && url.pathname.startsWith("/api/esle/")) {
      const code = url.pathname.slice(10);
      if (!isCode(code)) return sendJson(res, 404, { error: "not_found" });
      return sendJson(res, 200, esle.snapshot(code));
    }
    if (req.method === "GET" && url.pathname.startsWith("/esle/")) {
      const code = url.pathname.slice(6);
      if (!isCode(code)) return sendJson(res, 404, { error: "not_found" });
      const body = eslePage(code, esle.snapshot(code));
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      });
      return res.end(body);
    }
    if (req.method === "GET" && (url.pathname === "/api/users" || url.pathname.startsWith("/api/users/"))) return handleUsers(req, res, url);
    if (req.method === "GET" && url.pathname === "/api/health") return sendJson(res, 200, { ok: true, online: onlineCount() });
    // Geliştirmede fotoğrafları da sun (üretimde Caddy doğrudan diskten sunar).
    if (req.method === "GET" && url.pathname.startsWith("/u/") && env.SALON_SERVE_UPLOADS === "1") {
      const f = url.pathname.slice(3);
      if (!/^[a-f0-9]{32}\.webp$/.test(f)) return sendJson(res, 404, { error: "not_found" });
      const p = path.join(UPLOADS, f);
      if (!fs.existsSync(p)) return sendJson(res, 404, { error: "not_found" });
      res.writeHead(200, { "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff" });
      return fs.createReadStream(p).pipe(res);
    }
    sendJson(res, 404, { error: "not_found" });
  } catch (e) {
    console.error("http", e);
    if (!res.headersSent) sendJson(res, 500, { error: "server" });
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
server.on("upgrade", (req, socket, head) => {
  // Bozuk adres ("//" gibi) burada hata fırlatırsa bütün sunucu çökerdi
  let url;
  try {
    url = new URL(req.url ?? "/", "http://x");
  } catch {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    return socket.destroy();
  }
  if ((url.pathname !== "/ws" && url.pathname !== "/esle/ws") || !rlConnIp(clientIp(req))) {
    socket.write("HTTP/1.1 429 Too Many Requests\r\n\r\n");
    return socket.destroy();
  }
  if (url.pathname === "/esle/ws") return esleWss.handleUpgrade(req, socket, head, (ws) => esleWss.emit("connection", ws, req));
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});

// ---------- Eşlik et ----------

const esle = createEsle();
const rlEsle = limiter(40, 10_000);
const esleWss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 });
esleWss.on("connection", (ws) => {
  let authed = false;
  const authTimer = setTimeout(() => !authed && ws.close(4001, "auth_timeout"), 10_000);
  let alive = true;
  ws.on("pong", () => (alive = true));
  const hb = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 30_000);
  ws.on("message", (data) => {
    let p;
    try {
      p = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (!authed) {
      const uid = p?.t === "auth" ? verify(p.token) : null;
      if (!uid) return ws.close(4001, "auth");
      authed = true;
      clearTimeout(authTimer);
      const code = esleCode(SECRET, uid);
      esle.join(ws, uid, cleanName(p.name), code);
      return ws.send(JSON.stringify({ t: "ready", code }));
    }
    if (!rlEsle(ws)) return;
    try {
      esle.handle(ws, p);
    } catch (e) {
      console.error("esle", e);
    }
  });
  ws.on("close", () => {
    clearTimeout(authTimer);
    clearInterval(hb);
    esle.leave(ws);
  });
  ws.on("error", () => {});
});

wss.on("connection", (ws) => {
  // Anahtar adreste değil ilk mesajda gelir (loglara düşmesin). 10 sn içinde gelmezse kapat.
  let me = null;
  const authTimer = setTimeout(() => !me && ws.close(4001, "auth_timeout"), 10_000);
  let alive = true;
  ws.on("pong", () => (alive = true));
  const hb = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 30_000);

  ws.on("message", (data) => {
    const raw = data.toString();
    if (!me) {
      let p;
      try {
        p = JSON.parse(raw);
      } catch {
        return ws.close(4001, "auth");
      }
      const uid = p?.t === "auth" ? verify(p.token) : null;
      const user = uid && store.getUser(uid);
      if (!user || user.banned) return ws.close(4001, "auth");
      me = { uid, name: user.name };
      clearTimeout(authTimer);
      clients.set(ws, me);
      ws.send(JSON.stringify({ t: "ready", uid, name: user.name, admin: ADMINS.has(uid) }));
      pushOnline();
      return;
    }
    try {
      handle(ws, me, raw);
    } catch (e) {
      console.error("ws", e);
    }
  });
  ws.on("close", () => {
    clearTimeout(authTimer);
    clearInterval(hb);
    clients.delete(ws);
    pushOnline();
  });
  ws.on("error", () => {});
});

// Saatlik temizlik: süresi dolan fotoğraflar ve eski mesajlar.
function cleanup() {
  try {
    const files = store.cleanup(IMAGE_DAYS * 86400_000, MESSAGE_DAYS * 86400_000);
    for (const f of files) fs.rm(path.join(UPLOADS, f), { force: true }, () => {});
  } catch (e) {
    console.error("cleanup", e);
  }
}
setInterval(cleanup, 3600_000).unref();
cleanup();

server.listen(PORT, HOST, () => console.log(`salon ${HOST}:${PORT} dinliyor`));

function shutdown() {
  for (const ws of clients.keys()) ws.close(1012, "restart");
  for (const ws of esleWss.clients) ws.close(1012, "restart");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
