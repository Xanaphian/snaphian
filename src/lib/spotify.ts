// Spotify Web API istemcisi (Şubat 2026 geliştirici modu kurallarına göre).
// - Kitaplık kaydetme/silme: /me/library (URI listesi)
// - Liste şarkıları: /playlists/{id}/items (yalnız sahibi ya da ortağı olduğun listeler)
// - Arama: en çok 10 sonuç, sayfalar offset ile
import { invoke, isTauri, logLine } from "./tauri";
import type { Album, AlbumRef, Artist, ArtistRef, Img, Page, Playlist, Show, Track, User } from "./types";
import { mockApi } from "./mock";
import { noteExplicit } from "./explicit";
import { createStore } from "./store";

const BASE = "https://api.spotify.com/v1";

export class SpotifyError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

function trMessage(status: number, raw: string): string {
  if (status === 401) return "SPOTIFY OTURUMU GEÇERSİZ, AYARLARDAN TEKRAR GİRİŞ YAP";
  if (status === 403) {
    if (/premium/i.test(raw)) return "BU İŞLEM İÇİN SPOTIFY PREMIUM GEREKİYOR";
    return "SPOTIFY BUNA İZİN VERMEDİ";
  }
  if (status === 404) return "BULUNAMADI";
  if (status === 429) return "SPOTIFY ÇOK FAZLA İSTEK DEDİ, BİRAZ BEKLE";
  if (status >= 500) return "SPOTIFY ŞU AN CEVAP VERMİYOR";
  if (status === 0) return "İNTERNET BAĞLANTISI YOK";
  return `SPOTIFY HATASI (${status})`;
}

async function token(force = false): Promise<string> {
  try {
    return await invoke<string>("auth_token", { force });
  } catch (e) {
    // Jeton yenilenirken internet yoksa bu da sıradan bir bağlantı hatasıdır
    if (/^network/.test(String(e))) throw offline();
    throw e;
  }
}

// ---- İnternet gidince ----
// Windows ile birlikte açılınca Wi-Fi henüz bağlanmamış olabiliyor; ilk yüklemeler hata verip
// kullanıcı "yeniden dene"ye basana kadar öyle kalıyordu. İnternet gidince ara ara yoklanır,
// dönünce `back` artar: hata veren kitaplık ve sayfalar kendiliğinden yeniden yüklenir.
export const net = createStore<{ lost: boolean; back: number }>({ lost: false, back: 0 });
let probeTimer: ReturnType<typeof setTimeout> | undefined;
let probeWait = 0;
function offline(): SpotifyError {
  if (!net.get().lost) {
    net.set({ lost: true });
    probeWait = 5000;
    probeTimer = setTimeout(probe, probeWait);
  }
  return new SpotifyError(0, "network", trMessage(0, ""));
}
function reached() {
  if (!net.get().lost) return;
  clearTimeout(probeTimer);
  net.set((s) => ({ lost: false, back: s.back + 1 }));
}
async function probe() {
  clearTimeout(probeTimer);
  try {
    await api("/me", { cache: false });
  } catch (e) {
    if (e instanceof SpotifyError && e.status === 0) {
      probeWait = Math.min(120_000, probeWait * 2);
      clearTimeout(probeTimer);
      probeTimer = setTimeout(probe, probeWait);
      return;
    }
  }
  reached(); // giriş ya da istek sınırı hatası da olsa internet geldi
}
if (typeof window !== "undefined") window.addEventListener("online", () => net.get().lost && void probe());

type Query = Record<string, string | number | boolean | undefined | null>;
interface ReqOpts {
  method?: string;
  query?: Query;
  body?: unknown;
  /** GET yanıtını kısa süre önbelleğe alma. */
  cache?: boolean;
}

const cache = new Map<string, { at: number; data: unknown }>();
const CACHE_MS = 180_000;
/** Arama, sanatçı, albüm gibi pek değişmeyen yanıtlar daha uzun tutulur. */
const LONG_CACHE_MS = 15 * 60_000;
/** Sık dinlenenler günler içinde pek değişmez: 30 dk. */
const TOP_CACHE_MS = 30 * 60_000;
const ttl = (url: string) => (/\/v1\/me\/top\//.test(url) ? TOP_CACHE_MS : /\/v1\/(search|artists|albums)\b/.test(url) ? LONG_CACHE_MS : CACHE_MS);

// ---- İstek sayacı ----
// Spotify kotayı sayısıyla ölçüyor ama ne kadar olduğunu söylemiyor. Hangi uca ne kadar istek
// gittiğini dalga.log'a yazarız (5 dakikada bir özet, 429 gelince son 10 dakika), böylece kota
// dolduğunda sebebi tahmin etmek yerine görürüz.
const reqLog: { t: number; k: string }[] = [];
const REQ_KEEP_MS = 15 * 60_000;
const reqKey = (method: string, url: string) =>
  method + " " + url.replace(/^https?:\/\/[^/]+\/v1/, "").replace(/\?.*$/, "").replace(/\/[0-9A-Za-z]{22}(?=\/|$)/g, "/:id");
function countRequest(method: string, url: string) {
  const now = Date.now();
  reqLog.push({ t: now, k: reqKey(method, url) });
  while (reqLog.length && now - reqLog[0].t > REQ_KEEP_MS) reqLog.shift();
}
/** Son `ms` içinde Spotify'a giden istek sayısı. */
export function recentRequests(ms: number): number {
  const from = Date.now() - ms;
  let n = 0;
  for (let i = reqLog.length - 1; i >= 0 && reqLog[i].t >= from; i--) n++;
  return n;
}
function requestSummary(ms: number): string {
  const from = Date.now() - ms;
  const by = new Map<string, number>();
  for (const r of reqLog) if (r.t >= from) by.set(r.k, (by.get(r.k) ?? 0) + 1);
  const total = [...by.values()].reduce((a, b) => a + b, 0);
  const top = [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} x${n}`);
  return `${total} istek: ${top.join(", ") || "-"}`;
}
let lastSummaryAt = Date.now();
function maybeLogSummary() {
  if (Date.now() - lastSummaryAt < 5 * 60_000) return;
  lastSummaryAt = Date.now();
  if (reqLog.length) logLine(`spotify son 5 dk: ${requestSummary(5 * 60_000)}`);
}
export function clearApiCache(prefix?: string) {
  // Şu an yolda olan okumalar değişiklikten önceki hâli getirebilir: sonuçları önbelleğe girmesin,
  // sonraki okuma da onlara eklenmeyip yeni istek atsın.
  for (const [url, p] of pending) {
    if (prefix && !url.includes(prefix)) continue;
    p.stale = true;
    pending.delete(url);
  }
  if (!prefix) cache.clear();
  else for (const k of cache.keys()) if (k.includes(prefix)) cache.delete(k);
}

/** Önbellek sınırsız büyümesin (yazdıkça arama her harfte yeni kayıt açar). */
const CACHE_MAX = 300;
function pruneCache() {
  if (cache.size <= CACHE_MAX) return;
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at >= ttl(k)) cache.delete(k);
  for (const k of cache.keys()) {
    if (cache.size <= CACHE_MAX) break;
    cache.delete(k);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- İstek sınırı (429) koruması ----
// Spotify sınırı uygulamanın tüm kullanıcıları için ortak ve 30 saniyelik pencereyle sayılır.
// 429 gelince Retry-After süresi boyunca HİÇ istek atmayız (eskiden her çağrı kendi başına
// 10 sn sonra iki kez daha deniyordu; aynı anda 6 istek 18'e çıkıyor, ceza süresi uzuyordu).
// Spotify uzun ceza verebiliyor (QUOTA_EXCEEDED, Retry-After 8997 sn görüldü). Bekleme
// uygulama yeniden açılınca da hatırlansın, yoksa açılışta yine istek atıp cezayı tazeleriz.
const BLOCK_KEY = "naphian.spotifyBlockedUntil";
let blockedUntil = (() => {
  try {
    const v = Number(localStorage.getItem(BLOCK_KEY));
    return Number.isFinite(v) && v > Date.now() ? v : 0;
  } catch {
    return 0;
  }
})();
let strikes = 0;
let probedAt = 0;
export const rateLimitedFor = () => Math.max(0, blockedUntil - Date.now());
/** Spotify bağlantısı (Client ID) değişince eski kaydın cezası yeni kayda taşınmasın. */
export function resetRateLimit() {
  blockedUntil = 0;
  strikes = 0;
  try {
    localStorage.removeItem(BLOCK_KEY);
  } catch {}
}
function limitError(): SpotifyError {
  const s = Math.ceil(rateLimitedFor() / 1000);
  const until = new Date(blockedUntil).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  const msg =
    s > 600
      ? `SPOTIFY İSTEK SINIRI DOLDU, ${Math.ceil(s / 60)} DK BEKLE (SAAT ${until})`
      : s > 1
        ? `SPOTIFY ÇOK FAZLA İSTEK DEDİ, ${s > 90 ? `${Math.ceil(s / 60)} DK` : `${s} SN`} BEKLE`
        : trMessage(429, "");
  return new SpotifyError(429, "rate_limited", msg);
}
/** Aynı anda en çok bu kadar istek uçar; fazlası sıra bekler (ani patlamalar sınırı tetikliyor). */
const MAX_IN_FLIGHT = 4;
/** Yanıt bu sürede gelmezse istek bırakılır: donan dört istek (uykudan dönüş, kopan Wi-Fi) sırayı tıkamasın. */
const REQ_TIMEOUT = 25_000;
let inFlight = 0;
const waiters: (() => void)[] = [];
async function slot(): Promise<() => void> {
  if (inFlight >= MAX_IN_FLIGHT) await new Promise<void>((r) => waiters.push(r));
  inFlight++;
  return () => {
    inFlight--;
    waiters.shift()?.();
  };
}
/** Aynı adrese aynı anda giden GET'ler tek istekte birleşir. */
interface Pending {
  run: Promise<unknown>;
  /** İstek yoldayken önbellek temizlendi: sonucu saklanmaz. */
  stale: boolean;
}
const pending = new Map<string, Pending>();

export async function api<T>(path: string, opts: ReqOpts = {}): Promise<T> {
  if (!isTauri) return mockApi(path, opts) as Promise<T>;
  const method = opts.method ?? "GET";
  let url = path.startsWith("http") ? path : BASE + path;
  if (opts.query) {
    const u = new URL(url);
    for (const [k, v] of Object.entries(opts.query)) if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
    url = u.toString();
  }
  if (method !== "GET") return send<T>(path, url, method, opts);
  const p = pending.get(url);
  if (p) return p.run as Promise<T>;
  const mine: Pending = { run: Promise.resolve(), stale: false };
  const run = send<T>(path, url, method, opts, mine).finally(() => {
    if (pending.get(url) === mine) pending.delete(url);
  });
  mine.run = run;
  pending.set(url, mine);
  return run;
}

async function send<T>(path: string, url: string, method: string, opts: ReqOpts, self?: Pending): Promise<T> {
  // POST iki kez işlenirse şarkı iki kez eklenir ya da liste iki kez oluşur: yanıtı bilinmiyorsa tekrarlanmaz
  const repeatable = method !== "POST";
  const useCache = method === "GET" && opts.cache !== false;
  if (useCache) {
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < ttl(url)) return hit.data as T;
  }
  let tok = await token();
  for (let attempt = 0; attempt < 3; attempt++) {
    // Ceza süresindeyken: kısa kaldıysa bekle, uzunsa hiç istek atmadan söyle
    // (çal/duraklat gibi oynatıcı komutları yine de denenir: kullanıcı bastı)
    if (rateLimitedFor() > 0 && !(method !== "GET" && path.startsWith("/me/player"))) {
      if (rateLimitedFor() > 3000) throw limitError();
      await sleep(rateLimitedFor());
    }
    let res: Response;
    let body = "";
    const done = await slot();
    countRequest(method, url);
    maybeLogSummary();
    try {
      res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${tok}`,
          ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        // çalma komutunda kullanıcı bekliyor: daha kısa
        signal: AbortSignal.timeout(path.startsWith("/me/player") ? 10_000 : REQ_TIMEOUT),
      });
      // Gövde de aynı süre içinde gelmeli
      if (res.ok) body = await res.text();
    } catch {
      done();
      if (attempt < 2 && repeatable) {
        await sleep(800);
        continue;
      }
      throw offline();
    }
    done();
    reached();
    if (res.status === 401 && attempt === 0) {
      tok = await token(true);
      continue;
    }
    if (res.status === 429) {
      let sec = Number(res.headers.get("Retry-After"));
      // Arayüz başlığı göremiyor (CORS): gerçek süreyi Rust tarafından bir kez sor
      if (!(Number.isFinite(sec) && sec > 0) && Date.now() - probedAt > 30_000) {
        probedAt = Date.now();
        const real = await invoke<number | null>("spotify_retry_after", { token: tok, url: method === "GET" ? url : null }).catch(() => null);
        if (typeof real === "number" && real > 0) sec = real;
      }
      // Başlık okunamazsa üst üste gelen her 429'da bekleme ikiye katlanır (5 sn → 60 sn)
      strikes++;
      const wait = (Number.isFinite(sec) && sec > 0 ? sec : Math.min(60, 5 * 2 ** (strikes - 1))) * 1000;
      blockedUntil = Math.max(blockedUntil, Date.now() + wait);
      try {
        if (wait >= 60_000) localStorage.setItem(BLOCK_KEY, String(blockedUntil));
      } catch {}
      logLine(`spotify 429 ${path} retry-after=${Number.isFinite(sec) && sec > 0 ? sec : "yok"} bekleme=${wait / 1000}s | son 10 dk ${requestSummary(10 * 60_000)}`);
      // Yalnız kısa cezada bir kez yeniden dene; uzunsa döngü başında hata olarak döner
      if (attempt < 1 && wait <= 3000) continue;
      throw limitError();
    }
    if (res.status >= 500 && attempt < 1 && repeatable) {
      await sleep(1000);
      continue;
    }
    if (!res.ok) {
      const raw = await res.text().catch(() => "");
      let msg = raw;
      try {
        msg = JSON.parse(raw)?.error?.message ?? raw;
      } catch {}
      throw new SpotifyError(res.status, String(msg).slice(0, 200), trMessage(res.status, String(msg)));
    }
    strikes = 0;
    // Çalma komutları (çal, aktar, sıraya ekle) kitaplığı değiştirmez: yalnız oynatıcı kayıtlarını at.
    if (method !== "GET") clearApiCache(path.startsWith("/me/player") ? "/me/player" : undefined);
    let data: unknown = null;
    try {
      data = body ? JSON.parse(body) : null;
    } catch (e) {
      // Oynatıcı komutları bazen JSON olmayan bir gövdeyle döner; işlem yine de başarılıdır
      if (method === "GET") throw e;
    }
    if (useCache && !self?.stale) {
      cache.delete(url); // yeniden eklenince sıranın sonuna geçsin
      cache.set(url, { at: Date.now(), data });
      pruneCache();
    }
    return data as T;
  }
  throw new SpotifyError(0, "retry", "SPOTIFY'A ULAŞILAMADI");
}

/** /artists/{id}/top-tracks geliştirici modunda kapalı olabilir; bir kez reddedilince atlanır. */
let topTracksClosed = false;
/** Spotify Şubat 2026'da kişisel katmanda /users/{id} ve /users/{id}/playlists uçlarını kapattı. */
let usersClosed = false;
const isClosed = (e: unknown) => e instanceof SpotifyError && (e.status === 403 || e.status === 410);

// ---- Dönüştürücüler ----

export function bestImage(images: Img[] | undefined | null, min = 200): string | undefined {
  if (!images || images.length === 0) return undefined;
  const sorted = [...images].sort((a, b) => (a.width ?? 640) - (b.width ?? 640));
  return (sorted.find((i) => (i.width ?? 640) >= min) ?? sorted[sorted.length - 1]).url;
}

function artistRef(a: any): ArtistRef {
  return { id: a?.id ?? "", name: a?.name ?? "", uri: a?.uri ?? "" };
}

function albumRef(a: any): AlbumRef | undefined {
  if (!a) return undefined;
  return {
    id: a.id,
    name: a.name ?? "",
    uri: a.uri,
    images: a.images ?? [],
    release_date: a.release_date,
    album_type: a.album_type,
    artists: (a.artists ?? []).map(artistRef),
    total_tracks: a.total_tracks,
  };
}

export function toTrack(t: any, extra: Partial<Track> = {}): Track | null {
  if (!t || !t.uri) return null;
  if (t.type === "episode") {
    noteExplicit(t.uri, t.explicit);
    return {
      id: t.id,
      uri: t.uri,
      name: t.name ?? "",
      artists: t.show ? [{ id: t.show.id, name: t.show.name, uri: t.show.uri }] : [],
      duration_ms: t.duration_ms ?? 0,
      type: "episode",
      images: t.images ?? t.show?.images ?? [],
      show: t.show ? { id: t.show.id, name: t.show.name, uri: t.show.uri } : undefined,
      resume_ms: t.resume_point?.resume_position_ms,
      fully_played: t.resume_point?.fully_played,
      release_date: t.release_date,
      description: t.description,
      explicit: t.explicit,
      ...extra,
    };
  }
  noteExplicit(t.uri, t.explicit);
  return {
    id: t.id ?? t.uri,
    uri: t.uri,
    name: t.name ?? "",
    artists: (t.artists ?? []).map(artistRef),
    album: albumRef(t.album),
    duration_ms: t.duration_ms ?? 0,
    explicit: t.explicit,
    type: "track",
    playable: t.is_playable,
    track_number: t.track_number,
    disc_number: t.disc_number,
    ...extra,
  };
}

function toPlaylist(p: any): Playlist {
  return {
    id: p.id,
    uri: p.uri,
    name: p.name ?? "",
    description: p.description,
    images: p.images ?? [],
    owner: { id: p.owner?.id, display_name: p.owner?.display_name },
    public: p.public,
    collaborative: p.collaborative,
    // Şubat 2026: "tracks" alanı "items" oldu.
    total: p.items?.total ?? p.tracks?.total,
    snapshot_id: p.snapshot_id,
  };
}

function toArtist(a: any): Artist {
  return { id: a.id, uri: a.uri, name: a.name ?? "", images: a.images ?? [], genres: a.genres };
}

function toShow(s: any): Show {
  return {
    id: s.id,
    uri: s.uri,
    name: s.name ?? "",
    publisher: s.publisher,
    description: s.description,
    images: s.images ?? [],
    total_episodes: s.total_episodes,
  };
}

/** Sayfalı bir listeyi sonuna kadar okur. İlk sayfa hata verirse hata döner; sonrakilerde eldekiyle yetinir. */
async function everyPage<T>(get: (offset: number) => Promise<Page<T>>, max = 1000): Promise<T[]> {
  const out: T[] = [];
  for (let off = 0; off < max; off += 50) {
    let p: Page<T>;
    try {
      p = await get(off);
    } catch (e) {
      if (!off) throw e;
      break;
    }
    out.push(...p.items);
    if (!p.next) break;
  }
  return out;
}

/** Spotify listelerin arasına boş satır koyabiliyor (silinmiş liste, kaldırılmış şarkı): tek boş satır bütün sayfayı bozmasın. */
function page<T>(raw: any, map: (x: any, i: number) => T | null): Page<T> {
  return {
    items: (raw?.items ?? []).map((x: any, i: number) => (x ? map(x, i) : null)).filter(Boolean) as T[],
    total: raw?.total ?? 0,
    next: raw?.next ?? null,
    offset: raw?.offset ?? 0,
  };
}

// ---- Uç noktalar ----

let recentMemo: { at: number; data: { track: Track; played_at: string; context: any }[] } | null = null;
/** Başka hesaba geçildi: son çalınanlar eski hesabındı. */
export const forgetRecent = () => void (recentMemo = null);
async function fetchRecent(): Promise<{ track: Track; played_at: string; context: any }[]> {
  const raw = await api<any>("/me/player/recently-played", { query: { limit: 50 }, cache: false });
  return (raw?.items ?? []).map((it: any) => ({ track: toTrack(it?.track)!, played_at: it?.played_at, context: it?.context })).filter((x: any) => x.track);
}

export const sp = {
  me: () => api<User>("/me"),
  /** Başka bir Spotify kullanıcısının herkese açık profili */
  user: (id: string) => api<User & { followers?: { total?: number } }>(`/users/${encodeURIComponent(id)}`),
  /** Başka bir kullanıcının herkese açık çalma listeleri */
  userPlaylists: async (id: string, offset = 0) => page(await api<any>(`/users/${encodeURIComponent(id)}/playlists`, { query: { limit: 50, offset } }), toPlaylist),
  /** Uçlar bu uygulamaya kapalı mı (kapalıysa boşuna istek atılmaz). */
  usersClosed: () => usersClosed,
  /** Profil: uç kapalıysa ya da kullanıcı yoksa null (hata fırlatmaz). */
  async userMaybe(id: string): Promise<(User & { followers?: { total?: number } }) | null> {
    if (usersClosed) return null;
    try {
      return await sp.user(id);
    } catch (e) {
      if (isClosed(e)) usersClosed = true;
      return null;
    }
  },
  /** Herkese açık listelerin ilk 200'ü; uç kapalıysa null. */
  async userPlaylistsMaybe(id: string, onPage?: (items: Playlist[]) => void): Promise<Playlist[] | null> {
    if (usersClosed) return null;
    const out: Playlist[] = [];
    for (let i = 0, offset = 0; i < 4; i++, offset += 50) {
      let pg: Page<Playlist>;
      try {
        pg = await sp.userPlaylists(id, offset);
      } catch (e) {
        if (isClosed(e)) usersClosed = true;
        if (i === 0) return null;
        break;
      }
      const items = pg.items.filter(Boolean);
      out.push(...items);
      onPage?.(items);
      if (!pg.next) break;
    }
    return out;
  },

  myPlaylists: async (offset = 0) => page(await api<any>("/me/playlists", { query: { limit: 50, offset } }), toPlaylist),

  async allMyPlaylists(max = 500): Promise<Playlist[]> {
    const out: Playlist[] = [];
    let offset = 0;
    while (offset < max) {
      const p = await sp.myPlaylists(offset);
      out.push(...p.items);
      if (!p.next) break;
      offset += 50;
    }
    return out;
  },

  playlist: async (id: string) => toPlaylist(await api<any>(`/playlists/${id}`, { query: { fields: undefined } })),

  async playlistItems(id: string, offset = 0, limit = 100): Promise<Page<Track>> {
    const raw = await api<any>(`/playlists/${id}/items`, { query: { limit, offset } });
    // Sıra numarası Spotify'daki yeridir: boş satırlar da sayılır
    return page(raw, (it, i) => toTrack(it.item ?? it.track, { added_at: it.added_at, added_by: it.added_by?.id || undefined, pos: offset + i }));
  },

  async album(id: string): Promise<Album> {
    const a = await api<any>(`/albums/${id}`);
    const ref = albumRef(a)!;
    const tracks: Track[] = (a.tracks?.items ?? []).map((t: any) => toTrack(t && { ...t, album: a }));
    let next: string | null = a.tracks?.next ?? null;
    while (next && tracks.length < 500) {
      const more = await api<any>(next);
      tracks.push(...(more.items ?? []).map((t: any) => toTrack(t && { ...t, album: a })));
      next = more.next;
    }
    return { ...ref, tracks: tracks.filter(Boolean), label: a.label, copyrights: a.copyrights };
  },

  artist: async (id: string) => toArtist(await api<any>(`/artists/${id}`)),

  /** En çok 50 sanatçı tek istekte (kişisel katmanda Aralık 2026'da yeniden açıldı). */
  artists: async (ids: string[]): Promise<Artist[]> => ((await api<any>("/artists", { query: { ids: ids.join(",") } }))?.artists ?? []).filter(Boolean).map(toArtist),

  track: async (id: string) => toTrack(await api<any>(`/tracks/${id}`)),

  /** Spotify 2026'dan beri geliştirme modundaki uygulamalarda bu uçta en çok 10'luk sayfa veriyor; sayfalayarak topla. */
  artistAlbums: async (id: string, groups = "album,single,compilation", offset = 0) => {
    const items: any[] = [];
    let total = 0;
    let off = offset;
    for (let i = 0; i < 6; i++) {
      const raw = await api<any>(`/artists/${id}/albums`, { query: { include_groups: groups, limit: 10, offset: off } });
      items.push(...(raw.items ?? []));
      total = raw.total ?? items.length;
      if (!raw.next || !raw.items?.length) break;
      off += raw.items.length;
    }
    return page({ items, total, next: null, offset }, albumRef);
  },

  /** Sanatçının son çıkan albüm ve teklileri: tek istek (Yeni çıkanlar ekranı için). */
  artistLatest: async (id: string) => page(await api<any>(`/artists/${id}/albums`, { query: { include_groups: "album,single", limit: 10, offset: 0 } }), albumRef),

  /** Sanatçının popüler şarkıları: top-tracks ucu kapalıysa aramaya düş. */
  async artistTop(id: string, name: string): Promise<Track[]> {
    if (!topTracksClosed)
      try {
        const raw = await api<any>(`/artists/${id}/top-tracks`, { query: { market: "from_token" } });
        const list = (raw.tracks ?? []).map((t: any) => toTrack(t)).filter(Boolean) as Track[];
        if (list.length) return list;
      } catch (e) {
        // Uç bu uygulamaya kapalıysa her sanatçıda boşuna bir istek daha atmayalım
        if (e instanceof SpotifyError && (e.status === 403 || e.status === 404)) topTracksClosed = true;
      }
    const r = await this.search(`artist:"${name.replace(/"/g, "")}"`, ["track"], 0, 10);
    return (r.tracks?.items ?? []).filter((t): t is Track => !!t && t.artists.some((a) => a.id === id));
  },

  /** Arama kutusuna Spotify bağlantısı yapıştırıldıysa yalnız o şey bulunur (sanki tek sonuçlu arama gibi). */
  async byLink(link: { type: string; id: string }) {
    const { type, id } = link;
    const one = <T>(on: boolean, item: T | null | undefined): Page<T> | null => (on && item ? { items: [item], total: 1, next: null, offset: 0 } as Page<T> : null);
    const raw = await api<any>(`/${type}s/${encodeURIComponent(id)}`);
    return {
      tracks: one(type === "track" || type === "episode", type === "track" || type === "episode" ? toTrack(raw) : null),
      artists: one(type === "artist", type === "artist" ? toArtist(raw) : null),
      albums: one(type === "album", type === "album" ? albumRef(raw) : null),
      playlists: one(type === "playlist", type === "playlist" ? toPlaylist(raw) : null),
      shows: one(type === "show", type === "show" ? toShow(raw) : null),
      episodes: null as Page<Track> | null,
    };
  },

  async search(q: string, types: string[], offset = 0, limit = 10) {
    const link = parseLink(q);
    if (link) return sp.byLink(link);
    const raw = await api<any>("/search", { query: { q, type: types.join(","), limit, offset } });
    return {
      tracks: raw.tracks ? page(raw.tracks, (t) => toTrack(t)) : null,
      artists: raw.artists ? page(raw.artists, (a) => (a ? toArtist(a) : null)) : null,
      albums: raw.albums ? page(raw.albums, (a) => (a ? albumRef(a) ?? null : null)) : null,
      playlists: raw.playlists ? page(raw.playlists, (p) => (p ? toPlaylist(p) : null)) : null,
      shows: raw.shows ? page(raw.shows, (s) => (s ? toShow(s) : null)) : null,
      episodes: raw.episodes ? page(raw.episodes, (e) => toTrack(e)) : null,
    };
  },

  savedTracks: async (offset = 0, limit = 50) =>
    page(await api<any>("/me/tracks", { query: { limit, offset } }), (it: any) => toTrack(it.track, { added_at: it.added_at })),

  savedAlbums: async (offset = 0) =>
    page(await api<any>("/me/albums", { query: { limit: 50, offset } }), (it: any) => albumRef(it.album) ?? null),

  async followedArtists(): Promise<Artist[]> {
    const out: Artist[] = [];
    let after: string | undefined;
    for (let i = 0; i < 10; i++) {
      const raw = await api<any>("/me/following", { query: { type: "artist", limit: 50, after } });
      out.push(...(raw.artists?.items ?? []).filter(Boolean).map(toArtist));
      after = raw.artists?.cursors?.after;
      if (!after || !raw.artists?.next) break;
    }
    return out;
  },

  savedShows: async (offset = 0) =>
    page(await api<any>("/me/shows", { query: { limit: 50, offset } }), (it: any) => (it.show ? toShow(it.show) : null)),

  /** Kaydedilen albümlerin / podcastlerin hepsi (en çok 1000). */
  allSavedAlbums: () => everyPage((off) => sp.savedAlbums(off)),
  allSavedShows: () => everyPage((off) => sp.savedShows(off)),

  /** Kaydedilen podcast bölümleri (Spotify'daki "Bölümlerin"). */
  savedEpisodes: async (offset = 0) =>
    page(await api<any>("/me/episodes", { query: { limit: 50, offset } }), (it: any) => (it?.episode ? toTrack({ ...it.episode, type: "episode" }, { added_at: it.added_at }) : null)),
  allSavedEpisodes: () => everyPage((off) => sp.savedEpisodes(off)),

  show: async (id: string) => toShow(await api<any>(`/shows/${id}`)),

  showEpisodes: async (id: string, offset = 0) =>
    page(await api<any>(`/shows/${id}/episodes`, { query: { limit: 50, offset } }), (e: any) => toTrack({ ...e, type: "episode" })),

  /** Podcastin son 5 bölümü: tek küçük istek ("Yeni bölümler" için). */
  showLatest: async (id: string) =>
    page(await api<any>(`/shows/${id}/episodes`, { query: { limit: 5, offset: 0 } }), (e: any) => toTrack({ ...e, type: "episode" })).items,

  recentlyPlayed: async (maxAgeMs = 0) => {
    if (maxAgeMs > 0 && recentMemo && Date.now() - recentMemo.at < maxAgeMs) return recentMemo.data;
    const data = await fetchRecent();
    recentMemo = { at: Date.now(), data };
    return data;
  },

  topTracks: async (range = "short_term") =>
    page(await api<any>("/me/top/tracks", { query: { limit: 50, time_range: range } }), (t) => toTrack(t)),

  topArtists: async (range = "medium_term") =>
    page(await api<any>("/me/top/artists", { query: { limit: 30, time_range: range } }), toArtist),

  async libraryContains(uris: string[]): Promise<boolean[]> {
    if (uris.length === 0) return [];
    const out: boolean[] = [];
    for (let i = 0; i < uris.length; i += 40) {
      const chunk = uris.slice(i, i + 40);
      const r = await api<boolean[]>("/me/library/contains", { query: { uris: chunk.join(",") }, cache: false });
      out.push(...(Array.isArray(r) ? r : chunk.map(() => false)));
    }
    return out;
  },

  async librarySave(uris: string[]) {
    for (let i = 0; i < uris.length; i += 40) await api("/me/library", { method: "PUT", query: { uris: uris.slice(i, i + 40).join(",") } });
  },

  async libraryRemove(uris: string[]) {
    for (let i = 0; i < uris.length; i += 40) await api("/me/library", { method: "DELETE", query: { uris: uris.slice(i, i + 40).join(",") } });
  },

  createPlaylist: async (name: string, description = "", isPublic = false) =>
    toPlaylist(await api<any>("/me/playlists", { method: "POST", body: { name, description, public: isPublic } })),

  updatePlaylist: (id: string, body: { name?: string; description?: string; public?: boolean }) =>
    api(`/playlists/${id}`, { method: "PUT", body }),

  async addToPlaylist(id: string, uris: string[], position?: number) {
    for (let i = 0; i < uris.length; i += 100) {
      await api(`/playlists/${id}/items`, {
        method: "POST",
        body: { uris: uris.slice(i, i + 100), ...(position !== undefined ? { position: position + i } : {}) },
      });
    }
  },

  /** Çalma listesi kapağını değiştirir. jpegB64: başında "data:" olmayan, en fazla 256 KB base64 JPEG. */
  async uploadPlaylistCover(id: string, jpegB64: string) {
    if (!isTauri) return;
    let tok = await token();
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(`${BASE}/playlists/${id}/images`, { method: "PUT", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "image/jpeg" }, body: jpegB64 });
      if (res.status === 401 && attempt === 0) {
        tok = await token(true);
        continue;
      }
      if (!res.ok) throw new SpotifyError(res.status, "cover", trMessage(res.status, ""));
      clearApiCache(`/playlists/${id}`);
      clearApiCache("/me/playlists");
      return;
    }
  },

  /** Spotify bir istekte en çok 100 şarkı kaldırır: fazlası parça parça gider. */
  async removeFromPlaylist(id: string, items: { uri: string }[], snapshot_id?: string) {
    for (let i = 0; i < items.length; i += 100) {
      const r = await api<{ snapshot_id?: string } | null>(`/playlists/${id}/items`, { method: "DELETE", body: { items: items.slice(i, i + 100), ...(snapshot_id ? { snapshot_id } : {}) } });
      snapshot_id = r?.snapshot_id ?? snapshot_id;
    }
  },

  reorderPlaylist: (id: string, range_start: number, insert_before: number, snapshot_id?: string) =>
    api<any>(`/playlists/${id}/items`, { method: "PUT", body: { range_start, insert_before, range_length: 1, snapshot_id } }),

  devices: async () => (await api<any>("/me/player/devices", { cache: false }))?.devices ?? [],

  /** Çalmayı bu cihaza aktarır (Spotify Connect). play=false ise duraklatılmış gelir. */
  transfer: (deviceId: string, play = false) => api("/me/player", { method: "PUT", body: { device_ids: [deviceId], play } }),

  /** Şu anki çalma durumu; hiçbir yerde bir şey açık değilse null. */
  playback: () => api<any>("/me/player", { cache: false }),

  play: (deviceId: string, body: { context_uri?: string; uris?: string[]; offset?: { uri?: string; position?: number }; position_ms?: number }) =>
    api("/me/player/play", { method: "PUT", query: { device_id: deviceId }, body }),

  queue: async () => {
    const raw = await api<any>("/me/player/queue", { cache: false });
    return { current: toTrack(raw?.currently_playing), queue: (raw?.queue ?? []).map((t: any) => toTrack(t)).filter(Boolean) as Track[] };
  },
};

/** "https://open.spotify.com/intl-tr/track/…?si=…" ya da "spotify:track:…" adresinden tür ve kimlik. */
export function parseLink(q: string): { type: string; id: string } | null {
  const m = q.trim().match(/^(?:spotify:|(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-z-]+\/)?)(track|album|artist|playlist|show|episode)[:/]([A-Za-z0-9]+)(?:[/?#].*)?$/i);
  return m ? { type: m[1].toLowerCase(), id: m[2] } : null;
}

export function idFromUri(uri: string): string {
  return uri.split(":").pop() ?? uri;
}

export function openLink(uri: string): string {
  const parts = uri.split(":");
  if (parts.length >= 3) return `https://open.spotify.com/${parts[1]}/${parts[2]}`;
  return "https://open.spotify.com/";
}
