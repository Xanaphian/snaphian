// Spotify ses motoru WebSocket istemcisi (Soloist ya da gömülü librespot).
// İki motor da aynı dili konuşur; librespot ayrıca sesi ikili çerçeveler olarak
// gönderir (44,1 kHz stereo f32) ve bu ses kasetlerin ses yoluna (efekt, EQ,
// görselleştirici) girer.
// Belge: developer.spotify.com/documentation/soloist/reference/websocket-api
// Komut: {"type":"command","command":"play","uri":"..."}
// Olaylar: auth_state, playback_state, track_changed, playback_changed,
// volume_changed, device_changed, context_changed, options_changed,
// position_sync, queue_changed, command_result, error
import { createStore } from "./store";
import { invoke, isTauri, listen, logLine } from "./tauri";
import { setSetting, settings } from "./settings";
import { flushPcm, pushPcm, setPcmLive, setPcmVolume } from "./kaset";

export type Engine = "librespot" | "soloist";
/** Şu an seçili motor (ayar değişince motor yeniden başlatılana kadar çalışan motor geçerli). */
let runningEngine: Engine | null = null;
export const engineName = (): Engine => runningEngine ?? settings.get().engine ?? "soloist";
export const isLibrespot = () => engineName() === "librespot";

export interface Entity {
  uri: string;
  entity_type?: string;
  decorations?: {
    identity?: { name?: string };
    visual_identity?: { cover?: { url: string; size?: string }[] };
    parent?: { entity?: Entity };
    creators?: Entity[];
    playback?: { duration_ms?: number };
  };
}

export interface NowItem {
  uri: string;
  name: string;
  artists: { name: string; uri?: string }[];
  album?: { name: string; uri?: string };
  cover?: string;
  durationMs: number;
  type: string;
}

export interface QueueEntry {
  uid: string;
  source: string;
  item: NowItem;
}

export type Phase =
  | "off" // kurulmamış ya da durdurulmuş
  | "starting"
  | "waiting_pair" // çalışıyor ama Spotify Connect oturumu yok: cihazı Spotify'dan seçmek gerek
  | "ready"
  | "error";

export interface SoloistState {
  phase: Phase;
  error: string | null;
  port: number | null;
  connected: boolean;
  loggedIn: boolean;
  /** Motor yeni açıldı, kayıtlı oturum henüz yükleniyor olabilir */
  restoring: boolean;
  isActive: boolean;
  deviceName: string;
  status: "idle" | "playing" | "paused" | "buffering";
  item: NowItem | null;
  contextUri: string | null;
  contextName: string | null;
  positionMs: number;
  positionAt: number; // performance.now() karşılığı
  speed: number;
  volume: number;
  shuffle: boolean;
  repeat: "off" | "context" | "track";
  actions: Record<string, unknown>;
  previous: QueueEntry[];
  upcoming: QueueEntry[];
}

export const soloist = createStore<SoloistState>({
  phase: "off",
  error: null,
  port: null,
  connected: false,
  loggedIn: false,
  restoring: false,
  isActive: false,
  deviceName: "",
  status: "idle",
  item: null,
  contextUri: null,
  contextName: null,
  positionMs: 0,
  positionAt: 0,
  speed: 1,
  volume: 70,
  shuffle: false,
  repeat: "off",
  actions: {},
  previous: [],
  upcoming: [],
});

// Librespot sesi Naphian'dan geçer: ses düzeyi burada uygulanır (motor tam seviyede gönderir).
// Soloist'te ses düzeyini Soloist kendisi uygular; yakalanan sesi olduğu gibi çalarız.
let lastVol = "";
const applyPcmVolume = () => {
  const v = isLibrespot() ? soloist.get().volume : 100;
  const key = `${engineName()}:${v}`;
  if (key !== lastVol) {
    lastVol = key;
    setPcmVolume(v);
  }
};
soloist.sub(applyPcmVolume);
settings.sub(applyPcmVolume);

function pickCover(e?: Entity): string | undefined {
  const covers = e?.decorations?.visual_identity?.cover ?? [];
  const order = ["large", "xlarge", "default", "small"];
  for (const size of order) {
    const c = covers.find((x) => x.size === size);
    if (c) return c.url;
  }
  return covers[0]?.url;
}

export function entityToItem(e: Entity | null | undefined): NowItem | null {
  if (!e || !e.uri) return null;
  const d = e.decorations ?? {};
  const parent = d.parent?.entity;
  return {
    uri: e.uri,
    name: d.identity?.name ?? "",
    artists: (d.creators ?? []).map((c) => ({ name: c.decorations?.identity?.name ?? "", uri: c.uri })).filter((a) => a.name),
    album: parent ? { name: parent.decorations?.identity?.name ?? "", uri: parent.uri } : undefined,
    cover: pickCover(e) ?? pickCover(parent),
    durationMs: d.playback?.duration_ms ?? 0,
    type: e.entity_type ?? e.uri.split(":")[1] ?? "track",
  };
}

function queueEntries(list: any[] | undefined): QueueEntry[] {
  return (list ?? [])
    .map((q) => ({ uid: q.uid ?? q.item?.uri, source: q.source ?? "context", item: entityToItem(q.item) }))
    .filter((q): q is QueueEntry => !!q.item);
}

/** Şu anki konumu tahmin et (Soloist zaman damgalı konum gönderir). */
let localVolumeAt = 0;
/** Ses bu uygulamadan değiştirildi (motorun yankısı kısa süre yok sayılır). */
export function noteLocalVolume() {
  localVolumeAt = performance.now();
}

export function currentPosition(s: SoloistState = soloist.get()): number {
  if (s.status !== "playing") return s.positionMs;
  const elapsed = (performance.now() - s.positionAt) * s.speed;
  const pos = s.positionMs + elapsed;
  return s.item?.durationMs ? Math.min(pos, s.item.durationMs) : pos;
}

type EnginePosition = { position_ms?: number; timestamp_ms?: number; speed?: number } | undefined;
/** Motorun bildirdiği konumu, çalma durumuna göre gecikmesi eklenmiş alanlara çevirir (konum yoksa boş). */
function positionPatch(p: EnginePosition, status: string): Partial<SoloistState> {
  if (!p || typeof p.position_ms !== "number") return {};
  // timestamp_ms Soloist'in duvar saatine göre; aradaki farkı hesaba kat.
  const lag = typeof p.timestamp_ms === "number" ? Math.max(0, Date.now() - p.timestamp_ms) : 0;
  const speed = typeof p.speed === "number" ? p.speed : 1;
  return {
    positionMs: p.position_ms + (status === "playing" ? lag * speed : 0),
    positionAt: performance.now(),
    speed,
  };
}

let ws: WebSocket | null = null;
let reconnectTimer: number | undefined;
let wanted = false;
let earlyRetried = false;
let retries: number[] = [];
const waiters: Array<(ok: boolean) => void> = [];

// Kayıtlı oturum motor açıldıktan birkaç saniye sonra geri yüklenir; ilk auth_state
// çoğu zaman "giriş yok" der ve giriş tamamlanınca yeni olay gelmeyebilir. Bu yüzden
// eşleşme beklerken durumu düzenli sorarız (önce sık, sonra seyrek).
let authPoll: number | undefined;
let authPollStart = 0;
function stopAuthPoll() {
  clearTimeout(authPoll);
  authPoll = undefined;
}
function scheduleAuthPoll() {
  if (authPoll !== undefined) return;
  if (!authPollStart) authPollStart = Date.now();
  const elapsed = Date.now() - authPollStart;
  if (elapsed >= restoreAfterMs() && soloist.get().restoring) {
    soloist.set({ restoring: false });
    tryRestoreSession();
  }
  const delay = elapsed < 30000 ? 1500 : elapsed < 120000 ? 4000 : 10000;
  authPoll = window.setTimeout(() => {
    authPoll = undefined;
    if (soloist.get().loggedIn || !ws || ws.readyState !== WebSocket.OPEN) return;
    send("get_auth_state");
    send("get_state");
    scheduleAuthPoll();
  }, delay);
}

// Güncellemeden hemen sonraki açılışta oturum normalde 2-6 sn'de gelir; gelmezse 30 sn
// beklemeden yedeği geri koy (kullanıcı o arada "çalmıyor" deyip uygulamayı kapatıyordu).
function restoreAfterMs(): number {
  try {
    const at = Number(localStorage.getItem("naphian.updatedAt") || 0);
    if (at && Date.now() - at < 10 * 60 * 1000) return 10000;
  } catch {}
  return 30000;
}

// Kayıtlı oturum bir şekilde kaybolduysa (ör. güncelleme sırasında motor sert kapatıldı)
// son çalışan oturumun yedeğini bir kez geri koyup motoru yeniden başlat.
let restoreTried = false;
function tryRestoreSession() {
  if (restoreTried || !isTauri || isLibrespot()) return;
  restoreTried = true;
  invoke<boolean>("soloist_restore_session")
    .then((restored) => {
      if (!restored) return;
      logLine("soloist: oturum yedeği geri yüklendi, motor yeniden başlıyor");
      if (ws) {
        ws.onclose = null;
        ws.close();
        ws = null;
      }
      soloist.set({ connected: false, port: null });
      return ensureSoloist();
    })
    .catch((e) => logLine(`soloist restore: ${e}`));
}

let lastSnapshot = 0;
function snapshotSession() {
  if (!isTauri || isLibrespot() || Date.now() - lastSnapshot < 60000) return;
  lastSnapshot = Date.now();
  // Motor oturumu diske yazsın diye biraz bekle.
  window.setTimeout(() => invoke("soloist_save_session").catch(() => {}), 5000);
}

/** Yalnızca oturum açıkken gelebilen bir olay geldi: motor giriş yapmış demektir. */
function clearUpdateMark() {
  try {
    localStorage.removeItem("naphian.updatedAt");
  } catch {}
}

function markLoggedIn() {
  if (soloist.get().loggedIn) return;
  clearUpdateMark();
  stopAuthPoll();
  soloist.set({ loggedIn: true, restoring: false, phase: "ready", error: null });
  snapshotSession();
  send("get_auth_state");
  send("get_queue", { limit: 30 });
  waiters.splice(0).forEach((w) => w(true));
}

type Listener = (ev: any) => void;
const eventListeners = new Set<Listener>();
export function onSoloistEvent(fn: Listener) {
  eventListeners.add(fn);
  return () => eventListeners.delete(fn);
}

function handle(ev: any) {
  switch (ev.type) {
    case "auth_state": {
      const loggedIn = !!ev.logged_in;
      soloist.set({
        loggedIn,
        isActive: !!ev.is_active,
        deviceName: ev.device_name ?? soloist.get().deviceName,
        phase: loggedIn ? "ready" : "waiting_pair",
        ...(loggedIn ? { restoring: false } : {}),
        error: null,
      });
      if (loggedIn) {
        clearUpdateMark();
        stopAuthPoll();
        authPollStart = 0;
        snapshotSession();
        send("get_state");
        send("get_queue", { limit: 30 });
        waiters.splice(0).forEach((w) => w(true));
      } else {
        scheduleAuthPoll();
      }
      break;
    }
    case "playback_state": {
      markLoggedIn();
      const o = ev.options ?? {};
      soloist.set({
        status: ev.status ?? "idle",
        item: entityToItem(ev.item),
        contextUri: ev.context?.uri ?? null,
        contextName: ev.context?.decorations?.identity?.name ?? null,
        volume: typeof ev.volume === "number" && performance.now() - localVolumeAt > 600 ? ev.volume : soloist.get().volume,
        isActive: ev.is_active ?? soloist.get().isActive,
        shuffle: !!o.shuffle,
        repeat: o.repeat ?? "off",
        actions: ev.available_actions ?? {},
        // Durumla birlikte: ayrı yazılınca dinleyenler yeni durumu eski konumla görüyordu
        ...positionPatch(ev.position, ev.status ?? "idle"),
      });
      break;
    }
    case "track_changed":
      soloist.set({ item: entityToItem(ev.item), positionMs: 0, positionAt: performance.now() });
      break;
    case "playback_changed": {
      const pos = currentPosition();
      soloist.set({ status: ev.status ?? "idle", positionMs: pos, positionAt: performance.now() });
      break;
    }
    case "volume_changed":
      // düğme çevrilirken motorun geç gelen eski değerleri düğmeyi geri zıplatmasın
      if (typeof ev.volume === "number" && performance.now() - localVolumeAt > 600) soloist.set({ volume: ev.volume });
      break;
    case "device_changed":
      soloist.set({ isActive: !!ev.is_active, deviceName: ev.device_name ?? soloist.get().deviceName });
      break;
    case "context_changed":
      soloist.set({ contextUri: ev.context?.uri ?? null, contextName: ev.context?.decorations?.identity?.name ?? null });
      break;
    case "options_changed":
      soloist.set({ shuffle: !!ev.options?.shuffle, repeat: ev.options?.repeat ?? "off" });
      break;
    case "position_sync":
      soloist.set(positionPatch(ev.position, soloist.get().status));
      break;
    case "queue_changed":
      markLoggedIn();
      soloist.set({ previous: queueEntries(ev.previous), upcoming: queueEntries(ev.upcoming) });
      break;
    case "pcm_flush":
      flushPcm();
      break;
    case "error":
      logLine(`${engineName()} error: ${ev.message}`);
      if (String(ev.message ?? "").startsWith("librespot_")) soloist.set({ error: String(ev.message) });
      if (ev.message === "librespot_blocked") fallbackToSoloist();
      break;
  }
  eventListeners.forEach((f) => f(ev));
}

function connect(port: number) {
  clearTimeout(reconnectTimer);
  if (ws) {
    ws.onclose = null;
    ws.close();
  }
  const sock = new WebSocket(`ws://127.0.0.1:${port}`);
  sock.binaryType = "arraybuffer";
  ws = sock;
  sock.onopen = () => {
    soloist.set({ connected: true, loggedIn: false, restoring: true });
    authPollStart = Date.now();
    stopAuthPoll();
    send("get_auth_state");
  };
  sock.onmessage = (m) => {
    if (m.data instanceof ArrayBuffer) {
      pushPcm(m.data);
      return;
    }
    try {
      handle(JSON.parse(String(m.data)));
    } catch (e) {
      logLine(`soloist bad message: ${e}`);
    }
  };
  sock.onclose = () => {
    if (ws !== sock) return;
    ws = null;
    // Motor gitti: şarkı çalıyor gibi görünüp süre ilerlemesin (dinleme süresine de yazılmasın)
    const { status } = soloist.get();
    soloist.set({ connected: false, ...(status === "playing" || status === "buffering" ? { status: "paused", positionMs: currentPosition(), positionAt: performance.now() } : {}) });
    setPcmLive(false);
    if (!wanted) return;
    // Motor art arda çöküyorsa sonsuza kadar yeniden başlatma: 1 dakikada 4 denemeden sonra dur.
    const now = Date.now();
    retries = retries.filter((t) => now - t < 60000);
    if (retries.length >= 4) {
      wanted = false;
      soloist.set({ phase: "error", error: soloist.get().error ?? "soloist_exit: tekrar tekrar kapandı" });
      return;
    }
    retries.push(now);
    reconnectTimer = window.setTimeout(() => ensureSoloist().catch(() => {}), 1500 * retries.length);
  };
  sock.onerror = () => {};
}

export function send(command: string, args: Record<string, unknown> = {}): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  // Librespot sırayı dışarı vermez: sıra Web API'den okunur ve sıraya ekleme Web API ile yapılır.
  if (isLibrespot() && (command === "get_queue" || command === "add_to_queue")) {
    webQueue(command, args).catch((e) => logLine(`librespot queue: ${e}`));
    return true;
  }
  ws.send(JSON.stringify({ type: "command", command, ...args }));
  return true;
}

async function webQueue(command: string, args: Record<string, unknown>) {
  const { api, sp } = await import("./spotify");
  if (command === "add_to_queue") {
    await api("/me/player/queue", { method: "POST", query: { uri: String(args.uri ?? "") } });
    window.setTimeout(() => send("get_queue"), 400);
    return;
  }
  const q = await sp.queue();
  const upcoming: QueueEntry[] = q.queue.map((t, i) => ({
    uid: `${t.uri}#${i}`,
    source: "context",
    item: {
      uri: t.uri,
      name: t.name,
      artists: t.artists.map((a) => ({ name: a.name, uri: a.uri })),
      album: t.album ? { name: t.album.name, uri: t.album.uri } : undefined,
      cover: t.album?.images?.[0]?.url ?? t.images?.[0]?.url,
      durationMs: t.duration_ms,
      type: t.type,
    },
  }));
  handle({ type: "queue_changed", previous: soloist.get().previous, upcoming });
}

/**
 * Spotify bu hesapta librespot'a şarkı anahtarı vermiyor (hiçbir şarkı açılmıyor):
 * resmi motora geç ve kullanıcıya söyle. Soloist kurulu değilse Ayarlar'a yönlendir.
 */
let fellBack = 0;
async function fallbackToSoloist() {
  // Kullanıcı librespot'u yeniden seçerse yine geçilsin; yalnız art arda tetiklenmesin.
  if (Date.now() - fellBack < 15000 || !isLibrespot()) return;
  fellBack = Date.now();
  logLine("librespot: şarkılar açılmıyor, Soloist'e geçiliyor");
  const { toast } = await import("./ui");
  await stopSoloist();
  setSetting("engine", "soloist");
  const st = await invoke<{ installed: boolean; has_key: boolean }>("soloist_status").catch(() => null);
  if (st?.installed && st.has_key) {
    toast("SPOTIFY BU HESAPTA LIBRESPOT'A İZİN VERMİYOR, SOLOIST'E GEÇİLDİ", "info");
    ensureSoloist().catch(() => {});
  } else {
    toast("SPOTIFY BU HESAPTA LIBRESPOT'A İZİN VERMİYOR. AYARLAR > SES MOTORU'NDAN SOLOIST'İ KUR", "error");
  }
}

/** Librespot: tarayıcıda Spotify ile giriş (telefondan eşleştirmeye alternatif). */
export function loginBrowser(): boolean {
  return send("login_browser");
}

/**
 * Naphian, Spotify'ın cihaz listesinde çıkmıyorsa: yerel ağda bulunmayı gerektirmeyen yol.
 * Librespot'a geçer ve tarayıcıda Spotify girişini açar; giriş bitince cihaz hesaba doğrudan bağlanır.
 * Kayıtlı giriş varsa tarayıcı açılmadan bağlanır. Motora ulaşılamazsa false.
 */
export async function connectWithoutPairing(): Promise<boolean> {
  if (engineName() !== "librespot" || settings.get().engine !== "librespot") {
    await stopSoloist();
    setSetting("engine", "librespot");
  }
  await ensureSoloist();
  const saved = isTauri && (await invoke<{ has_credentials: boolean }>("librespot_status").catch(() => null))?.has_credentials;
  if (saved && (await waitLoggedIn(8000))) return true;
  // Motor açıldı ama WebSocket'in bağlanması bir an sürer
  for (let i = 0; i < 50 && !soloist.get().connected; i++) await new Promise((r) => setTimeout(r, 100));
  return soloist.get().loggedIn || loginBrowser();
}

export const soloistErrors: Record<string, string> = {
  librespot_login: "SPOTIFY GİRİŞİ KABUL ETMEDİ, YENİDEN EŞLEŞTİR",
  librespot_oauth: "TARAYICIYLA GİRİŞ TAMAMLANAMADI",
  librespot_spawn: "SES MOTORU (LIBRESPOT) BAŞLATILAMADI",
  librespot_blocked: "SPOTIFY BU HESAPTA LIBRESPOT'A ŞARKI VERMİYOR, SOLOIST KULLAN",
  soloist_missing: "SES MOTORU (SOLOIST) KURULU DEĞİL",
  soloist_key_missing: "SOLOIST API ANAHTARI GİRİLMEMİŞ",
  soloist_expired: "SOLOIST SÜRÜMÜNÜN SÜRESİ DOLMUŞ, GÜNCELLE",
  soloist_key_rejected: "SPOTIFY SOLOIST ANAHTARINI KABUL ETMEDİ",
  soloist_timeout: "SOLOIST AÇILAMADI (ZAMAN AŞIMI)",
  soloist_spawn: "SOLOIST BAŞLATILAMADI",
  soloist_exit: "SOLOIST KAPANDI",
  soloist_unsupported_platform: "BU SİSTEM SOLOIST'İ DESTEKLEMİYOR",
  soloist_download: "SOLOIST İNDİRİLEMEDİ",
};

export function soloistErrorText(e: unknown): string {
  const s = String(e);
  for (const [k, v] of Object.entries(soloistErrors)) if (s.startsWith(k)) return v;
  return s.toLocaleUpperCase("tr-TR").slice(0, 140);
}

let starting: Promise<void> | null = null;
/** Motor kaç kez durduruldu: açılırken durdurulan ya da değiştirilen motor sonradan bağlanmasın. */
let stops = 0;
let startedAt = 0;

/** Seçili motoru başlat (gerekirse) ve WebSocket'e bağlan. */
export async function ensureSoloist(): Promise<void> {
  if (!isTauri) {
    mockSoloist();
    return;
  }
  wanted = true;
  // Bağlantı kuruluyorsa (açılışta çal'a basınca) motoru ikinci kez başlatıp yarım bağlantıyı kesme
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  if (starting) {
    if (startedAt === stops) return starting;
    // Açılmakta olan motor bu arada durduruldu (motor değiştirildi): bitmesini bekle, sonra yenisini aç
    await starting.catch(() => {});
    return ensureSoloist();
  }
  const at = (startedAt = stops);
  starting = (async () => {
    soloist.set({ phase: "starting", error: null });
    try {
      const engine: Engine = settings.get().engine ?? "soloist";
      runningEngine = engine;
      const port = await invoke<number>(`${engine}_start`, { deviceName: settings.get().deviceName || "Naphian", volume: Math.round(settings.get().volume) });
      if (at !== stops) {
        await invoke(`${engine}_stop`).catch(() => {});
        return;
      }
      soloist.set({ port });
      connect(port);
    } catch (e) {
      if (at !== stops) return;
      soloist.set({ phase: "error", error: String(e) });
      throw e;
    } finally {
      starting = null;
    }
  })();
  // Motor açılır açılmaz kapandıysa (örneğin güncellemeden kalan eski süreç yüzünden)
  // bir kez daha dene; ikinci denemede eski süreç kapatılmış olur.
  const first = starting;
  if (!earlyRetried) {
    starting = first.catch(async (e) => {
      if (!String(e).startsWith("soloist_exit") && !String(e).startsWith("soloist_timeout")) throw e;
      earlyRetried = true;
      await new Promise((r) => setTimeout(r, 2000));
      return ensureSoloist();
    });
  }
  return starting;
}

export async function stopSoloist() {
  wanted = false;
  stops++;
  stopAuthPoll();
  clearTimeout(reconnectTimer);
  if (ws) {
    ws.onclose = null;
    ws.close();
    ws = null;
  }
  setPcmLive(false);
  if (isTauri) await invoke(`${engineName()}_stop`).catch(() => {});
  runningEngine = null;
  soloist.set({ phase: "off", connected: false, loggedIn: false, status: "idle", port: null });
}

/** Giriş yapılana (cihaz Spotify'dan seçilene) kadar bekle. */
export function waitLoggedIn(timeoutMs = 120000): Promise<boolean> {
  if (soloist.get().loggedIn) return Promise.resolve(true);
  return new Promise((resolve) => {
    const t = window.setTimeout(() => resolve(false), timeoutMs);
    waiters.push((ok) => {
      clearTimeout(t);
      resolve(ok);
    });
  });
}

let listening = false;
export function initSoloistEvents() {
  if (listening || !isTauri) return;
  listening = true;
  listen<{ code: number | null; expired: boolean; log_tail: string }>("soloist-exited", (p) => {
    soloist.set({
      phase: "error",
      connected: false,
      loggedIn: false,
      status: "idle",
      error: p.expired ? "soloist_expired" : `soloist_exit: ${p.code ?? "?"} ${p.log_tail}`,
    });
    logLine(`soloist exited ${p.code}`);
  });
}

// ---- Tarayıcı önizlemesi ----
let mocked = false;
function mockSoloist() {
  if (mocked) return;
  mocked = true;
  import("./mock").then(({ mockTracks, fakeCover }) => {
    const t = mockTracks[4];
    soloist.set({
      phase: "ready",
      connected: true,
      loggedIn: true,
      isActive: true,
      deviceName: "Naphian",
      status: "paused",
      item: {
        uri: t.uri,
        name: t.name,
        artists: t.artists.map((a) => ({ name: a.name, uri: a.uri })),
        album: { name: t.album.name, uri: t.album.uri },
        cover: fakeCover(4, "NY"),
        durationMs: t.duration_ms,
        type: "track",
      },
      positionMs: 64000,
      positionAt: performance.now(),
      upcoming: mockTracks.slice(5, 11).map((x, i) => ({
        uid: x.uri,
        source: i < 2 ? "queue" : "context",
        // ?bare: Spotify'ın bazen yalnız adresle gönderdiği sıra ögelerini dener
        item: /[?&]bare\b/.test(location.search) && i % 2
          ? { uri: x.uri, name: "", artists: [], durationMs: 0, type: "track" }
          : { uri: x.uri, name: x.name, artists: x.artists.map((a) => ({ name: a.name })), cover: fakeCover(i + 5), durationMs: x.duration_ms, type: "track" },
      })),
    });
  });
}
