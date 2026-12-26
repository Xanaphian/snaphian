// Eşlik et (Spotify'daki "Beraber Dinle" gibi). Discord kartındaki "Eşlik et" düğmesi
// sohbet.xanaphian.com/esle/<kod> sayfasını açar; sayfa naphian://esle/<kod> ile Naphian'ı
// çağırır. Eşlik eden, dinleyen şarkı değiştirdikçe, sardıkça ya da durdurdukça aynısını yapar;
// kendisi başka bir şarkı açınca ya da "Ayrıl" deyince eşlik biter.
//
// Dinleyen tarafı: Discord durumu açıkken çalan şarkı, konum ve çal/dur bilgisi sunucuya gider.
// Kimlik Spotify ile doğrulanır; Sohbet hesabı açılmaz.
import { createStore } from "./store";
import { invoke, isTauri, listen, logLine } from "./tauri";
import { settings } from "./settings";
import { library, onAccountSwitch } from "./library";
import { soloist, send as soloistSend } from "./soloist";
import { toast } from "./ui";
import { heartbeat } from "./wsBeat";

const SERVER = "https://sohbet.xanaphian.com";
const WS_URL = SERVER.replace(/^http/, "ws") + "/esle/ws";
const CODE_KEY = "naphian.esleCode";

export interface HostState {
  uri: string;
  name: string;
  artist: string;
  image: string | null;
  dur: number;
  pos: number;
  playing: boolean;
}

interface Following {
  code: string;
  name: string;
  online: boolean;
  track: { name: string; artist: string; image: string | null } | null;
}

interface EsleState {
  /** Bu kullanıcının paylaşım kodu (Discord düğmesinin adresi). */
  code: string;
  /** Bana eşlik eden kişi sayısı. */
  followers: number;
  following: Following | null;
}

export const esle = createStore<EsleState>({
  code: (() => {
    try {
      return localStorage.getItem(CODE_KEY) ?? "";
    } catch {
      return "";
    }
  })(),
  followers: 0,
  following: null,
});

/** Discord "Eşlik et" düğmesinin adresi; kod henüz yoksa null. */
export const esleUrl = (): string | null => (esle.get().code ? `${SERVER}/esle/${esle.get().code}` : null);

let token = "";
let tokenExp = 0;
let ws: WebSocket | null = null;
let ready = false;
let retry = 0;
let retryTimer = 0;
let lastHost: HostState | null | undefined;
let wantHost = false;

async function auth(): Promise<boolean> {
  if (token && tokenExp - Date.now() > 60_000) return true;
  const name = (settings.get().profileName || library.get().me?.display_name || "").trim();
  for (const force of [false, true]) {
    const spotifyToken = await invoke<string>("auth_token", { force }).catch(() => "");
    if (!spotifyToken) return false;
    try {
      const r = await fetch(`${SERVER}/api/esle-auth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spotifyToken, name }), signal: AbortSignal.timeout(15_000) });
      if (r.status === 401 && !force) continue;
      if (!r.ok) return false;
      const j = await r.json();
      if (!j?.token) return false;
      token = j.token;
      tokenExp = j.exp;
      setCode(j.code);
      return true;
    } catch (e) {
      logLine(`esle: auth ${e}`);
      return false;
    }
  }
  return false;
}

function setCode(code: unknown) {
  if (typeof code !== "string" || !code || code === esle.get().code) return;
  try {
    localStorage.setItem(CODE_KEY, code);
  } catch {}
  esle.set({ code });
}

const needed = () => wantHost || !!esle.get().following;

function schedule() {
  clearTimeout(retryTimer);
  if (!needed()) return;
  const ms = Math.min(120_000, 3000 * 2 ** Math.min(retry, 5));
  retry++;
  retryTimer = window.setTimeout(connect, ms);
}

async function connect() {
  if (!isTauri || !needed() || (ws && ws.readyState <= 1)) return;
  if (!(await auth())) return schedule();
  if (!needed() || (ws && ws.readyState <= 1)) return; // kimlik beklenirken kapatılmış olabilir
  const sock = new WebSocket(WS_URL);
  ws = sock;
  ready = false;
  const name = (settings.get().profileName || library.get().me?.display_name || "").trim();
  sock.onopen = () => sock.send(JSON.stringify({ t: "auth", token, name }));
  sock.onmessage = (ev) => {
    let m: any;
    try {
      m = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    if (m.t === "ready") {
      ready = true;
      retry = 0;
      heartbeat(sock);
      setCode(m.code);
      if (wantHost && lastHost !== undefined) sendHost();
      const f = esle.get().following;
      if (f) sock.send(JSON.stringify({ t: "follow", code: f.code }));
    } else if (m.t === "count") {
      esle.set({ followers: Number(m.n) || 0 });
    } else if (m.t === "state") {
      onState(m);
    } else if (m.t === "error" && m.code === "bad_code") {
      toast("Eşlik bağlantısı geçersiz.", "error");
      stopFollowing(false);
    }
  };
  sock.onclose = (ev) => {
    if (ws !== sock) return; // kapatılan ya da yerine yenisi açılan eski bağlantı
    ws = null;
    ready = false;
    if (ev.code === 4001) token = "";
    schedule();
  };
  sock.onerror = () => {};
}

// İnternet dönünce uzun yeniden deneme aralığını bekleme
if (isTauri) window.addEventListener("online", () => needed() && ws?.readyState !== 1 && (clearTimeout(retryTimer), void connect()));

function close() {
  clearTimeout(retryTimer);
  ws?.close(1000);
  ws = null;
  ready = false;
}

function sendHost() {
  if (!ws || !ready || lastHost === undefined) return;
  const name = (settings.get().profileName || library.get().me?.display_name || "").trim();
  ws.send(JSON.stringify({ t: "host", name, s: lastHost }));
}

// Başka hesaba geçildi: kod ve anahtar eski hesabındı
onAccountSwitch(() => {
  token = "";
  close();
  try {
    localStorage.removeItem(CODE_KEY);
  } catch {}
  esle.set({ code: "", followers: 0 });
  retry = 0;
  // yeni hesabın adı bu çağrıdan hemen sonra yazılır: onunla bağlansın
  retryTimer = window.setTimeout(connect, 0);
});

/**
 * Dinleyen tarafı: Discord durumu her güncellendiğinde çağrılır. s null: durdu ya da
 * Spotify dışı (kaset) bir şey çalıyor. on=false: Discord durumu kapalı, paylaşım biter.
 */
export function hostUpdate(on: boolean, s: HostState | null) {
  if (!isTauri) return;
  if (!on) {
    if (wantHost) {
      wantHost = false;
      lastHost = null;
      sendHost();
      if (!needed()) close();
    }
    return;
  }
  wantHost = true;
  lastHost = s;
  if (ws && ready) sendHost();
  else void connect();
}

// ---- Eşlik eden ----

let applying = Promise.resolve();
let stateSeq = 0;

function onState(m: any) {
  const f = esle.get().following;
  if (!f || m.code !== f.code) return;
  const s: HostState | null = m.s ?? null;
  esle.set({
    following: {
      code: f.code,
      name: m.name || f.name,
      online: !!m.online,
      track: s ? { name: s.name, artist: s.artist, image: s.image } : f.track,
    },
  });
  if (!m.online) return;
  const at = performance.now();
  // Dinleyen şarkıları hızlı geçerse aradakiler tek tek çalınmaz, yalnız sonuncusu uygulanır
  const seq = ++stateSeq;
  applying = applying.then(() => (seq === stateSeq && esle.get().following?.code === f.code ? apply(s, at) : undefined)).catch((e) => logLine(`esle: apply ${e}`));
}

async function apply(s: HostState | null, receivedAt: number) {
  const { player, playSpotify, seek, positionNow } = await import("./player");
  const st = soloist.get();
  const playing = st.status === "playing" || st.status === "buffering";
  if (!s || !s.playing) {
    if (playing) soloistSend("pause");
    return;
  }
  // Mesaj geldiğinden beri geçen süre de eklensin.
  const target = Math.round(s.pos + (performance.now() - receivedAt));
  // Kaset çalarken de buraya: playSpotify kaseti susturur, yoksa ikisi üst üste çalar
  if (st.item?.uri !== s.uri || player.get().source === "kaset") {
    await playSpotify({ uris: [s.uri], positionMs: target + 600 }, true);
    return;
  }
  if (Math.abs(positionNow() - target) > 2500) seek(target);
  if (!playing) soloistSend("play");
}

let unsubWatch: (() => void) | null = null;

/** naphian://esle/<kod> geldi: o kişiye eşlik etmeye başla. */
export async function startFollowing(code: string) {
  if (!/^[A-Za-z0-9_-]{8,24}$/.test(code)) return;
  if (code === esle.get().code) {
    toast("Bu senin kendi eşlik bağlantın.", "info");
    return;
  }
  esle.set({ following: { code, name: "", online: true, track: null } });
  if (ws && ready) ws.send(JSON.stringify({ t: "follow", code }));
  else {
    retry = 0;
    void connect();
  }
  unsubWatch?.();
  // Kullanıcı kendisi başka bir şarkı açarsa ya da ileri/geri geçerse eşlik biter (Spotify'daki
  // gibi). Şarkı kendiliğinden bitip sıradakine geçerse bitmez: dinleyenin yeni şarkısı gelir.
  const { manualChangeCount } = await import("./player");
  const base = manualChangeCount();
  unsubWatch = soloist.sub(() => {
    if (manualChangeCount() !== base) stopFollowing(true, "Başka bir şarkı açtın, eşlik bitti.");
  });
  toast("Eşlik ediliyor: şarkı değiştikçe sen de aynısını dinleyeceksin.", "ok");
}

export function stopFollowing(notify = true, text = "Eşlik bitti.") {
  if (!esle.get().following) return;
  ws?.readyState === 1 && ready && ws.send(JSON.stringify({ t: "unfollow" }));
  esle.set({ following: null });
  unsubWatch?.();
  unsubWatch = null;
  if (notify) toast(text, "info");
  if (!needed()) close();
}

function handleLink(url: string | null | undefined) {
  if (!url) return;
  const m = /^naphian:\/\/esle\/([A-Za-z0-9_-]{8,24})\/?$/i.exec(url.trim());
  if (m) void startFollowing(m[1]);
}

/** Uygulama açılınca: bekleyen naphian:// adresini al ve yenilerini dinle. */
export function initEsle() {
  if (!isTauri) return;
  listen<string>("deep-link", () => {
    invoke<string | null>("deep_link_take").then(handleLink).catch(() => {});
  }).catch(() => {});
  invoke<string | null>("deep_link_take").then(handleLink).catch(() => {});
}
