// Salon: Naphian kullanıcılarının genel sohbeti. Sunucu: salon-sunucu/ (VDS'te, Caddy arkasında).
// Kimlik: Spotify erişim anahtarı bir kez sunucuya gider, sunucu /v1/me ile doğrulayıp kendi
// kısa ömürlü anahtarını verir. Spotify anahtarı sunucuda saklanmaz.
import { createStore } from "./store";
import { invoke, isTauri, logLine } from "./tauri";
import { settings } from "./settings";
import { library, onAccountSwitch } from "./library";
import { player, positionNow } from "./player";
import { soloist } from "./soloist";
import { kaset } from "./kaset";
import { heartbeat } from "./wsBeat";

export const SALON_URL = "https://sohbet.xanaphian.com";
const WS_URL = SALON_URL.replace(/^http/, "ws") + "/ws";

export interface SalonTrack {
  uri: string | null;
  name: string;
  artist: string;
  album: string;
  image: string | null;
  dur: number;
  pos: number;
  local: boolean;
  /** Paylaşanın o an açık ses efekti (yoksa alan gelmez) */
  fx?: { mode: string; amount: number; d16: boolean };
}
export interface SalonMsg {
  id: number;
  uid: string | null;
  name: string;
  /** Spotify profil fotoğrafı */
  avatar?: string | null;
  kind: "text" | "track" | "image" | "system";
  text: string;
  reply: { id: number; name: string; kind: string; text: string; deleted: boolean } | null;
  track: SalonTrack | null;
  image: string | null;
  ts: number;
  deleted: boolean;
}

interface SalonState {
  status: "off" | "connecting" | "ready" | "error";
  error: string;
  msgs: SalonMsg[];
  more: boolean;
  loadingMore: boolean;
  online: number;
  unread: number;
  uid: string;
  admin: boolean;
  /** Salon ekranı açık mı (okunmamış sayacı için). */
  viewing: boolean;
  replyTo: SalonMsg | null;
  /** Çarkla seçili mesajın sırası (msgs içinde). -1: en alttaki. */
  sel: number;
  sending: boolean;
  /** Standart/klasik görünümde sağdaki sohbet paneli açık mı */
  panel: boolean;
}

export const salon = createStore<SalonState>({
  status: "off",
  error: "",
  msgs: [],
  more: false,
  loadingMore: false,
  online: 0,
  unread: 0,
  uid: "",
  admin: false,
  viewing: false,
  replyTo: null,
  sel: -1,
  sending: false,
  panel: false,
});

let token = "";
let tokenExp = 0;
let ws: WebSocket | null = null;
let retry = 0;
let retryTimer = 0;
let started = false;

export const imageUrl = (p: string | null) => (p ? (p.startsWith("http") ? p : SALON_URL + p) : "");

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => window.setTimeout(() => rej(new Error("timeout")), ms))]);
}

async function auth(quiet = false): Promise<boolean> {
  if (token && tokenExp - Date.now() > 60_000) return true;
  let spotifyToken = "";
  try {
    // Zaman aşımı: Spotify anahtarı alınamazsa ekran "Bağlanıyor…"da asılı kalmasın
    spotifyToken = await withTimeout(invoke<string>("auth_token", { force: false }), 15_000);
    if (!spotifyToken) throw new Error("empty token");
  } catch (e) {
    logLine(`salon: spotify token failed ${e}`);
    if (!quiet) salon.set({ status: "error", error: "Sohbet için Spotify'a giriş yapmalısın." });
    return false;
  }
  const s = settings.get();
  const name = (s.profileName || library.get().me?.display_name || "").trim();
  try {
    logLine("salon: auth request");
    const r = await fetch(`${SALON_URL}/api/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spotifyToken, name }),
      signal: AbortSignal.timeout(15_000),
    });
    logLine(`salon: auth status ${r.status}`);
    if (r.status === 403) {
      if (!quiet) salon.set({ status: "error", error: "Sohbete erişimin kapatıldı." });
      return false;
    }
    if (r.status === 401) {
      // Spotify anahtarı eskimiş olabilir: bir kez yenileyip dene
      spotifyToken = await invoke<string>("auth_token", { force: true }).catch(() => "");
      if (!spotifyToken) return false;
      const r2 = await fetch(`${SALON_URL}/api/auth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spotifyToken, name }), signal: AbortSignal.timeout(15_000) });
      if (!r2.ok) return false;
      return takeToken(await r2.json());
    }
    if (!r.ok) return false;
    return takeToken(await r.json());
  } catch (e) {
    logLine(`salon: auth failed ${e}`);
    return false;
  }
}
/** Sohbet ekranı açılmadan da Salon anahtarı al (profil araması için); aynı anda tek istek. */
let quietAuth: Promise<boolean> | null = null;
function authQuiet(): Promise<boolean> {
  if (token && tokenExp - Date.now() > 60_000) return Promise.resolve(true);
  quietAuth ??= auth(true).finally(() => (quietAuth = null));
  return quietAuth;
}

/** Sohbet'e en az bir kez bağlanmış bir Naphian kullanıcısı (profil araması için). */
export interface NaphianUser {
  /** Spotify kullanıcı kimliği */
  id: string;
  name: string;
  avatar: string | null;
}

async function usersApi<T>(path: string): Promise<T | null> {
  // Sohbeti kapatan kullanıcı adına sunucuya hiç gidilmez
  if (!isTauri || !settings.get().salonOn || !(await authQuiet())) return null;
  try {
    const r = await fetch(`${SALON_URL}/api/users${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
    if (r.status === 401) token = ""; // anahtar eskimiş: bir dahakine yenisi alınır
    // Sunucu bu ucu henüz bilmiyorsa (eski sürüm) 404 döner: sessizce boş geç
    return r.ok ? ((await r.json()) as T) : null;
  } catch (e) {
    logLine(`salon: users ${path.slice(0, 40)} failed ${e}`);
    return null;
  }
}

/** Naphian kullanıcılarında ada ya da Spotify kimliğine göre arama. */
export async function findNaphianUsers(q: string, limit = 10): Promise<NaphianUser[]> {
  const j = await usersApi<{ users?: NaphianUser[] }>(`?q=${encodeURIComponent(q)}&limit=${limit}`);
  return Array.isArray(j?.users) ? j!.users.filter((u) => u && typeof u.id === "string") : [];
}

/** Tek bir Naphian kullanıcısının adı ve fotoğrafı (yoksa null). */
export async function naphianUser(id: string): Promise<NaphianUser | null> {
  const j = await usersApi<NaphianUser>(`/${encodeURIComponent(id)}`);
  return j && typeof j.id === "string" ? j : null;
}

function takeToken(j: any): boolean {
  if (!j?.token) return false;
  token = j.token;
  tokenExp = j.exp;
  salon.set({ uid: j.uid, admin: !!j.admin });
  return true;
}

function schedule() {
  clearTimeout(retryTimer);
  const ms = Math.min(60_000, 2000 * 2 ** Math.min(retry, 5)) + Math.random() * 1000;
  retry++;
  retryTimer = window.setTimeout(connect, ms);
}

async function connect() {
  if (!started || (ws && ws.readyState <= 1)) return;
  salon.set({ status: "connecting", error: "" });
  const ok = await auth();
  // Kimlik beklenirken sohbet kapatılmış ya da başka bir bağlantı kurulmuş olabilir
  if (!started) return void salon.set({ status: "off", error: "" });
  if (ws && ws.readyState <= 1) return;
  if (!ok) {
    if (salon.get().status !== "error") salon.set({ status: "error", error: "Sohbete bağlanılamadı." });
    return schedule();
  }
  const sock = new WebSocket(WS_URL);
  ws = sock;
  sock.onopen = () => sock.send(JSON.stringify({ t: "auth", token }));
  sock.onmessage = (ev) => {
    let p: any;
    try {
      p = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    if (p.t === "ready") heartbeat(sock);
    onPacket(p);
  };
  sock.onclose = (ev) => {
    logLine(`salon: ws closed ${ev.code}`);
    // Kapatılan (sohbet ayardan kapandı) ya da yerine yenisi açılan eski bağlantı: yeniden bağlanma
    if (ws !== sock) return;
    ws = null;
    // Yanıtı artık gelmeyecek istekler düğmeleri kilitli bırakmasın
    salon.set({ sending: false, loadingMore: false });
    if (ev.code === 4003) {
      salon.set({ status: "error", error: "Sohbete erişimin kapatıldı." });
      return;
    }
    if (ev.code === 4001) token = ""; // anahtar geçersiz: yeniden al
    salon.set({ status: "connecting" });
    schedule();
  };
  sock.onerror = () => {};
}

function onPacket(p: any) {
  const s = salon.get();
  switch (p.t) {
    case "ready":
      logLine("salon: ready");
      retry = 0;
      salon.set({ status: "ready", uid: p.uid, admin: !!p.admin });
      send({ t: "history" });
      return;
    case "history": {
      const msgs: SalonMsg[] = p.msgs ?? [];
      if (p.before) {
        // Yukarı kaydırınca gelen eski mesajlar: seçim aynı mesajda kalsın
        const sel = s.sel >= 0 ? s.sel + msgs.length : s.sel;
        salon.set({ msgs: [...msgs, ...s.msgs], more: !!p.more, loadingMore: false, sel });
      } else {
        // Yeniden bağlanıldı: bağlantı yokken yazılanlar da okunmamış sayılsın
        const last = s.msgs[s.msgs.length - 1]?.id;
        const missed = last === undefined || s.viewing ? 0 : msgs.filter((m) => m.id > last && m.uid && m.uid !== s.uid && !m.deleted).length;
        salon.set({ msgs, more: !!p.more, loadingMore: false, sel: -1, unread: s.unread + missed });
      }
      return;
    }
    case "msg": {
      if (s.msgs.some((m) => m.id === p.m.id)) return;
      const mine = p.m.uid === s.uid;
      // En çok 400 mesaj tutulur: baştan düşen kadar seçim de kayar, düşenler yukarı kaydırınca yeniden gelir
      const all = [...s.msgs, p.m];
      const drop = Math.max(0, all.length - 400);
      salon.set({
        msgs: drop ? all.slice(drop) : all,
        ...(drop ? { more: true, sel: s.sel >= 0 ? Math.max(0, s.sel - drop) : s.sel } : {}),
        unread: s.viewing || mine ? s.unread : s.unread + 1,
        sending: mine ? false : s.sending,
      });
      return;
    }
    case "deleted":
      // Silinen mesajı alıntılayan yanıtlarda da metni kalmasın
      salon.set({
        msgs: s.msgs.map((m) =>
          m.id === p.id ? { ...m, deleted: true, text: "", track: null, image: null } : m.reply?.id === p.id ? { ...m, reply: { ...m.reply!, deleted: true, text: "" } } : m,
        ),
        ...(s.replyTo?.id === p.id ? { replyTo: null } : {}),
      });
      return;
    case "online":
      salon.set({ online: p.n });
      return;
    case "error":
      salon.set({ sending: false });
      import("./ui").then(({ toast }) => toast(String(p.text || "Sohbet hatası").toLocaleUpperCase("tr-TR"), "error"));
      return;
    case "reported":
      import("./ui").then(({ toast }) => toast("BİLDİRİLDİ, TEŞEKKÜRLER", "ok"));
      return;
  }
}

function send(obj: unknown): boolean {
  if (!ws || ws.readyState !== 1) return false;
  ws.send(JSON.stringify(obj));
  return true;
}

/** Açılışta (giriş yapılmış ve kurulum bitmişse) bir kez çağrılır. İlk bağlantıda sunucu
 *  "<İsim> aramıza katıldı" mesajını yazar. */
export function initSalon() {
  if (started || !isTauri) return;
  if (!settings.get().salonOn) return;
  started = true;
  logLine("salon: init");
  connect();
}
// Uygulama uykudan dönünce bağlantı kopmuş olabilir
if (isTauri) window.addEventListener("online", () => started && ws?.readyState !== 1 && (clearTimeout(retryTimer), connect()));

// Başka hesaba geçilince eski hesabın adıyla yazılmasın: kimlik yeniden alınır
onAccountSwitch(() => {
  token = "";
  const sock = ws;
  ws = null;
  sock?.close(1000);
  salon.set({ uid: "", admin: false, replyTo: null, sending: false, loadingMore: false });
  if (!started) return;
  retry = 0;
  clearTimeout(retryTimer);
  // yeni hesabın adı bu çağrıdan hemen sonra yazılır: onunla bağlansın
  retryTimer = window.setTimeout(connect, 0);
});

export function stopSalon() {
  if (!started) return;
  started = false;
  clearTimeout(retryTimer);
  const sock = ws;
  ws = null;
  sock?.close(1000);
  salon.set({ status: "off", sending: false, loadingMore: false });
}

export function setViewing(on: boolean) {
  salon.set(on ? { viewing: true, unread: 0 } : { viewing: false, replyTo: null, sel: -1 });
}

export function loadOlder() {
  const s = salon.get();
  if (!s.more || s.loadingMore || !s.msgs.length) return;
  if (send({ t: "history", before: s.msgs[0].id })) salon.set({ loadingMore: true });
}

export function sendText(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  const s = salon.get();
  if (!send({ t: "send", text: t, replyTo: s.replyTo?.id })) return false;
  salon.set({ replyTo: null, sel: -1 });
  return true;
}

/** Çalan şarkıyı kart olarak paylaşır. */
export function shareNow(): boolean {
  const p = player.get();
  let track: Omit<SalonTrack, "local"> | null = null;
  if (p.source === "kaset") {
    const k = kaset.get();
    const c = k.current;
    if (c) track = { uri: null, name: c.title, artist: c.artist, album: c.album ?? "", image: null, dur: k.durationMs || c.duration_ms, pos: Math.round(positionNow()) };
  } else {
    const it = soloist.get().item;
    if (it) {
      track = {
        uri: it.uri?.startsWith("spotify:") ? it.uri : null,
        name: it.name,
        artist: it.artists.map((a) => a.name).join(", "),
        album: it.album?.name ?? "",
        image: it.cover ?? null,
        dur: it.durationMs,
        pos: Math.round(positionNow()),
      };
      // dinlediği efektle paylaşsın: tıklayan aynı efektle çalar
      const st = settings.get();
      if (st.fxMode !== "off" || st.fx16d) track.fx = { mode: st.fxMode, amount: st.fxAmount, d16: st.fx16d };
    }
  }
  if (!track) return false;
  const s = salon.get();
  if (!send({ t: "send", track, replyTo: s.replyTo?.id })) return false;
  salon.set({ replyTo: null, sel: -1 });
  return true;
}

/** Fotoğrafı küçültüp yükler, sonra mesaj olarak gönderir. */
export async function sendImage(file: Blob): Promise<void> {
  if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error("Yalnız JPG, PNG, WEBP ya da GIF gönderilebilir.");
  if (file.size > 20 * 1024 * 1024) throw new Error("Fotoğraf çok büyük.");
  if (!(await auth())) throw new Error("Sohbete bağlanılamadı.");
  salon.set({ sending: true });
  try {
    let body: Blob = file;
    // Büyük resmi göndermeden önce küçült (sunucu yine de yeniden kodlar)
    if (file.type !== "image/gif") {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
      body = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Fotoğraf okunamadı."))), "image/webp", 0.85));
    }
    if (body.size > 5 * 1024 * 1024) throw new Error("Fotoğraf 5 MB'tan büyük.");
    const r = await fetch(`${SALON_URL}/api/upload`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": body.type || "application/octet-stream" }, body, signal: AbortSignal.timeout(60_000) }).catch(() => {
      throw new Error("Fotoğraf gönderilemedi, bağlantını kontrol et.");
    });
    if (r.status === 429) throw new Error("Çok fazla fotoğraf gönderdin, biraz bekle.");
    if (!r.ok) throw new Error("Fotoğraf gönderilemedi.");
    const j = await r.json();
    const s = salon.get();
    if (!send({ t: "send", image: j.image, replyTo: s.replyTo?.id })) throw new Error("Sohbet bağlantısı yok.");
    salon.set({ replyTo: null, sel: -1 });
  } catch (e) {
    salon.set({ sending: false });
    throw e;
  }
}

export const deleteMsg = (id: number) => send({ t: "delete", id });
export const reportMsg = (id: number) => send({ t: "report", id });
export const modMsg = (id: number, action: "ban" | "mute" | "unmute" | "unban", minutes?: number) => send({ t: "mod", id, action, minutes });
export const setReply = (m: SalonMsg | null) => salon.set({ replyTo: m });

/** Çarkla mesajlar arasında gezinme. */
export function stepSel(d: number) {
  const s = salon.get();
  const n = s.msgs.length;
  if (!n) return;
  const cur = s.sel < 0 ? n - 1 : s.sel;
  const next = Math.max(0, Math.min(n - 1, cur + d));
  salon.set({ sel: next === n - 1 && d > 0 ? -1 : next });
  if (next < 3) loadOlder();
}

// Tarayıcı önizlemesi (?salondemo): sunucu olmadan örnek mesajlarla görünüm denemesi.
if (!isTauri && typeof location !== "undefined" && location.search.includes("salondemo")) {
  const now = Date.now();
  salon.set({
    status: "ready",
    online: 7,
    uid: "spotify:ben",
    msgs: [
      { id: 1, uid: null, name: "Sohbet", kind: "system", text: "Ayşe aramıza katıldı", reply: null, track: null, image: null, ts: now - 600_000, deleted: false },
      { id: 2, uid: "spotify:ayse", name: "Ayşe", kind: "text", text: "Selam herkese! Bugün ne dinliyorsunuz?", reply: null, track: null, image: null, ts: now - 500_000, deleted: false },
      { id: 3, uid: "spotify:ben", name: "Enes", kind: "track", text: "", reply: { id: 2, name: "Ayşe", kind: "text", text: "Selam herkese! Bugün ne dinliyorsunuz?", deleted: false }, track: { uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC", name: "Bir Çocuk Sevdim", artist: "Serin", album: "Bin Parça", image: null, dur: 267000, pos: 120000, local: false, fx: { mode: "plak", amount: 0.6, d16: true } }, image: null, ts: now - 400_000, deleted: false },
      { id: 4, uid: "spotify:mert", name: "Mert", kind: "text", text: "Çok iyi şarkı 🔥", reply: { id: 3, name: "Enes", kind: "track", text: "", deleted: false }, track: null, image: null, ts: now - 300_000, deleted: false },
      { id: 6, uid: "spotify:mert", name: "Mert", kind: "text", text: "Ben de şu an onu açtım", reply: null, track: null, image: null, ts: now - 280_000, deleted: false },
      { id: 5, uid: null, name: "Sohbet", kind: "system", text: "Mert aramıza katıldı", reply: null, track: null, image: null, ts: now - 200_000, deleted: false },
    ],
  });
}
