// Spotify Soloist WebSocket istemcisi.
// Belge: developer.spotify.com/documentation/soloist/reference/websocket-api
// Komut: {"type":"command","command":"play","uri":"..."}
// Olaylar: auth_state, playback_state, track_changed, playback_changed,
// volume_changed, device_changed, context_changed, options_changed,
// position_sync, queue_changed, command_result, error
import { createStore } from "./store";
import { invoke, isTauri, listen, logLine } from "./tauri";
import { settings } from "./settings";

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
export function currentPosition(s: SoloistState = soloist.get()): number {
  if (s.status !== "playing") return s.positionMs;
  const elapsed = (performance.now() - s.positionAt) * s.speed;
  const pos = s.positionMs + elapsed;
  return s.item?.durationMs ? Math.min(pos, s.item.durationMs) : pos;
}

function applyPosition(p: { position_ms?: number; timestamp_ms?: number; speed?: number } | undefined) {
  if (!p || typeof p.position_ms !== "number") return;
  // timestamp_ms Soloist'in duvar saatine göre; aradaki farkı hesaba kat.
  const lag = typeof p.timestamp_ms === "number" ? Math.max(0, Date.now() - p.timestamp_ms) : 0;
  const speed = typeof p.speed === "number" ? p.speed : 1;
  const st = soloist.get();
  soloist.set({
    positionMs: p.position_ms + (st.status === "playing" ? lag * speed : 0),
    positionAt: performance.now(),
    speed,
  });
}

let ws: WebSocket | null = null;
let reconnectTimer: number | undefined;
let wanted = false;
let earlyRetried = false;
let retries: number[] = [];
const waiters: Array<(ok: boolean) => void> = [];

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
        error: null,
      });
      if (loggedIn) {
        send("get_state");
        send("get_queue", { limit: 30 });
        waiters.splice(0).forEach((w) => w(true));
      }
      break;
    }
    case "playback_state": {
      const o = ev.options ?? {};
      soloist.set({
        status: ev.status ?? "idle",
        item: entityToItem(ev.item),
        contextUri: ev.context?.uri ?? null,
        contextName: ev.context?.decorations?.identity?.name ?? null,
        volume: typeof ev.volume === "number" ? ev.volume : soloist.get().volume,
        isActive: ev.is_active ?? soloist.get().isActive,
        shuffle: !!o.shuffle,
        repeat: o.repeat ?? "off",
        actions: ev.available_actions ?? {},
      });
      applyPosition(ev.position);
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
      if (typeof ev.volume === "number") soloist.set({ volume: ev.volume });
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
      applyPosition(ev.position);
      break;
    case "queue_changed":
      soloist.set({ previous: queueEntries(ev.previous), upcoming: queueEntries(ev.upcoming) });
      break;
    case "error":
      logLine(`soloist error: ${ev.message}`);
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
  ws = sock;
  sock.onopen = () => {
    soloist.set({ connected: true });
    send("get_auth_state");
  };
  sock.onmessage = (m) => {
    try {
      handle(JSON.parse(String(m.data)));
    } catch (e) {
      logLine(`soloist bad message: ${e}`);
    }
  };
  sock.onclose = () => {
    if (ws !== sock) return;
    ws = null;
    soloist.set({ connected: false });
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
  ws.send(JSON.stringify({ type: "command", command, ...args }));
  return true;
}

export const soloistErrors: Record<string, string> = {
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

/** Soloist'i başlat (gerekirse) ve WebSocket'e bağlan. */
export async function ensureSoloist(): Promise<void> {
  if (!isTauri) {
    mockSoloist();
    return;
  }
  wanted = true;
  if (ws && ws.readyState === WebSocket.OPEN) return;
  if (starting) return starting;
  starting = (async () => {
    soloist.set({ phase: "starting", error: null });
    try {
      const port = await invoke<number>("soloist_start", { deviceName: settings.get().deviceName || "Naphian", volume: Math.round(settings.get().volume) });
      soloist.set({ port });
      connect(port);
    } catch (e) {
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
  clearTimeout(reconnectTimer);
  if (ws) {
    ws.onclose = null;
    ws.close();
    ws = null;
  }
  if (isTauri) await invoke("soloist_stop").catch(() => {});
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
        item: { uri: x.uri, name: x.name, artists: x.artists.map((a) => ({ name: a.name })), cover: fakeCover(i + 5), durationMs: x.duration_ms, type: "track" },
      })),
    });
  });
}
