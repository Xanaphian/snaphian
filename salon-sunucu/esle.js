// Eşlik et (beraber dinle): Discord kartındaki "Eşlik et" düğmesi buraya gelir.
// Dinleyen (host) çaldığı şarkıyı, konumu ve çal/dur bilgisini gönderir; eşlik edenler
// (follower) her değişiklikte aynı şarkıya ve konuma geçer. Sohbet hesabı gerekmez:
// kimlik Spotify ile doğrulanır ama Sohbet'e kullanıcı kaydı açılmaz.
import crypto from "node:crypto";

const CODE_RE = /^[A-Za-z0-9_-]{8,24}$/;
const URI_RE = /^spotify:(track|episode):[A-Za-z0-9]{10,40}$/;
const IMG_HOST = /^https:\/\/([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com)\//i;

export const isCode = (c) => typeof c === "string" && CODE_RE.test(c);

/** Kullanıcıya sabit, geri çözülemeyen paylaşım kodu. */
export function esleCode(secret, uid) {
  return crypto.createHmac("sha256", secret).update(`esle:${uid}`).digest("base64url").slice(0, 12);
}

function clean(s, max) {
  return typeof s === "string" ? s.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, max) : "";
}

/** Dinleyenin gönderdiği durum: yalnız bilinen alanlar. Çalmıyorsa ya da şarkı yoksa null. */
export function cleanState(s) {
  if (!s || typeof s !== "object") return null;
  const uri = typeof s.uri === "string" && URI_RE.test(s.uri) ? s.uri : null;
  if (!uri) return null;
  const num = (v, max) => (Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : 0);
  return {
    uri,
    name: clean(s.name, 200),
    artist: clean(s.artist, 200),
    image: typeof s.image === "string" && IMG_HOST.test(s.image) && s.image.length < 300 ? s.image : null,
    dur: num(s.dur, 24 * 3600_000),
    pos: num(s.pos, 24 * 3600_000),
    playing: s.playing === true,
  };
}

/** Şu anki konum: durum geldiğinden beri geçen süre eklenir. */
function withNow(h) {
  if (!h.state) return null;
  const s = h.state;
  const pos = s.playing ? Math.min(s.dur || Infinity, s.pos + (Date.now() - h.at)) : s.pos;
  return { ...s, pos: Math.round(pos) };
}

export function createEsle() {
  /** @type {Map<string, {uid: string, name: string, state: any, at: number, conns: Set<any>}>} */
  const hosts = new Map();
  /** @type {Map<string, Set<any>>} kod -> eşlik eden soketler */
  const followers = new Map();
  /** @type {Map<any, {uid: string, name: string, code: string, follow: string | null}>} */
  const socks = new Map();

  const send = (ws, obj) => ws.readyState === 1 && ws.send(JSON.stringify(obj));

  function snapshot(code) {
    const h = hosts.get(code);
    if (!h) return { t: "state", code, name: "", s: null, online: false };
    return { t: "state", code, name: h.name, s: withNow(h), online: true };
  }
  function pushFollowers(code) {
    const set = followers.get(code);
    if (!set?.size) return;
    const msg = snapshot(code);
    for (const ws of set) send(ws, msg);
  }
  function pushCount(code) {
    const h = hosts.get(code);
    if (!h) return;
    const n = followers.get(code)?.size ?? 0;
    for (const ws of h.conns) send(ws, { t: "count", n });
  }
  function unfollow(ws) {
    const me = socks.get(ws);
    if (!me?.follow) return;
    const code = me.follow;
    me.follow = null;
    const set = followers.get(code);
    set?.delete(ws);
    if (set && !set.size) followers.delete(code);
    pushCount(code);
  }

  return {
    hosts,
    followers,
    /** Kimliği doğrulanmış yeni soket. */
    join(ws, uid, name, code) {
      socks.set(ws, { uid, name, code, follow: null });
    },
    leave(ws) {
      const me = socks.get(ws);
      if (!me) return;
      unfollow(ws);
      const h = hosts.get(me.code);
      if (h) {
        h.conns.delete(ws);
        if (!h.conns.size) {
          hosts.delete(me.code);
          pushFollowers(me.code);
        }
      }
      socks.delete(ws);
    },
    /** Snapshot (HTTP sayfası için). */
    snapshot,
    handle(ws, p) {
      const me = socks.get(ws);
      if (!me || !p || typeof p !== "object") return;
      switch (p.t) {
        case "ping":
          return send(ws, { t: "pong" });
        case "host": {
          // Dinleyen: durumunu yayınlar. s: null -> durdu / şarkı yok.
          let h = hosts.get(me.code);
          if (!h) {
            h = { uid: me.uid, name: me.name, state: null, at: Date.now(), conns: new Set() };
            hosts.set(me.code, h);
          }
          h.conns.add(ws);
          if (typeof p.name === "string" && p.name.trim()) h.name = clean(p.name, 32);
          h.state = cleanState(p.s);
          h.at = Date.now();
          pushFollowers(me.code);
          return send(ws, { t: "count", n: followers.get(me.code)?.size ?? 0 });
        }
        case "follow": {
          if (!isCode(p.code) || p.code === me.code) return send(ws, { t: "error", code: "bad_code" });
          unfollow(ws);
          let set = followers.get(p.code);
          if (set && set.size >= 200) return send(ws, { t: "error", code: "full" });
          if (!set) followers.set(p.code, (set = new Set()));
          me.follow = p.code;
          set.add(ws);
          pushCount(p.code);
          return send(ws, snapshot(p.code));
        }
        case "unfollow":
          return unfollow(ws);
      }
    },
  };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * Discord düğmesi yalnız https adresi kabul ediyor; bu sayfa açılır açılmaz Naphian'ı
 * (naphian://) çağırır. Naphian kurulu değilse Spotify uygulamasında aynı şarkıyı açar.
 */
export function eslePage(code, snap) {
  const s = snap?.s;
  const title = s ? `${s.name}${s.artist ? " · " + s.artist : ""}` : "Naphian";
  const trackId = s?.uri ? s.uri.split(":")[2] : "";
  const kind = s?.uri ? s.uri.split(":")[1] : "track";
  const spotifyApp = trackId ? `spotify:${kind}:${trackId}` : "spotify:";
  const naphian = `naphian://esle/${code}`;
  return `<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(snap?.name ? snap.name + " ile dinle" : "Naphian ile eşlik et")}</title>
<meta name="robots" content="noindex">
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#141414;color:#eee;font:15px system-ui,sans-serif}
.k{max-width:360px;padding:28px;text-align:center}
img{width:160px;height:160px;border-radius:8px;object-fit:cover;background:#222}
h1{font-size:18px;margin:16px 0 4px}p{color:#aaa;margin:6px 0 18px}
a{display:block;margin:8px 0;padding:10px;border-radius:6px;background:#2a2a2a;color:#fff;text-decoration:none}
a.n{background:#d8d8d8;color:#111}
</style></head><body><div class="k">
${s?.image ? `<img src="${esc(s.image)}" alt="">` : ""}
<h1>${esc(title)}</h1>
<p id="m">${snap?.online ? `${esc(snap.name || "Arkadaşın")} ile eşlik etmek için Naphian açılıyor…` : "Bu kişi şu an Naphian'da dinlemiyor."}</p>
<a class="n" href="${esc(naphian)}">Naphian'da eşlik et</a>
<a href="${esc(spotifyApp)}">Spotify uygulamasında aç</a>
<a href="https://xanaphian.com/uygulamalar/snaphian">Naphian'ı indir</a>
</div>
<script>
(function(){
  var left=false;
  function gone(){left=true;}
  window.addEventListener("blur",gone);
  document.addEventListener("visibilitychange",function(){if(document.hidden)gone();});
  location.href=${JSON.stringify(naphian)};
  setTimeout(function(){
    if(left){document.getElementById("m").textContent="Naphian'da açıldı. Bu sekmeyi kapatabilirsin.";try{window.close();}catch(e){}return;}
    // Naphian kurulu değil: Spotify uygulamasında aç
    location.href=${JSON.stringify(spotifyApp)};
    setTimeout(function(){document.getElementById("m").textContent="Spotify uygulamasında açıldı. Bu sekmeyi kapatabilirsin.";try{window.close();}catch(e){}},1500);
  },3500);
})();
</script></body></html>`;
}
