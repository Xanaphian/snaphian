// Tek oynatıcı yüzü: Spotify (Soloist) ve Kaset aynı düğmelerle yönetilir.
import { isPrivate, privacy } from "./privacy";
import { createStore, useStore } from "./store";
import { currentPosition, ensureSoloist, noteLocalVolume, send, soloist, soloistErrorText, waitLoggedIn, type NowItem, type QueueEntry } from "./soloist";
import {
  kaset,
  kasetSpeed,
  nextKaset,
  pauseKaset,
  prevKaset,
  seekKaset,
  setKasetStartHook,
  setKasetEndHook,
  setKasetShuffle,
  setKasetVolume,
  toggleKaset,
  coverSrc,
} from "./kaset";
import { settings, setSetting, DISCORD_APP_ID } from "./settings";
import { esle, esleUrl, hostUpdate } from "./esle";
import { canLike, isKasetUri, restoreKasetLikes, setKasetLikes } from "./kasetLikes";
import { fetchMeta, useFilledItem } from "./fillMeta";
import { sp, SpotifyError } from "./spotify";
import { buildRadio, RADIO_SIZE } from "./radio";
import { libraryEdited, onAccountSwitch } from "./library";
import { allowHidden, hiddenAllowed, isHidden } from "./hidden";
import type { Track } from "./types";
import { invoke, isTauri, listen, logLine } from "./tauri";
import { toast } from "./ui";

export type Source = "spotify" | "kaset";

interface PlayerState {
  source: Source;
  liked: Record<string, boolean>;
  sleepAt: number | null; // ms epoch
  sleepEndOfTrack: boolean;
}

export const player = createStore<PlayerState>({ source: "spotify", liked: {}, sleepAt: null, sleepEndOfTrack: false });

export interface Now {
  source: Source;
  playing: boolean;
  item: NowItem | null;
  durationMs: number;
}

export function useNow(): Now {
  const p = useStore(player, (s) => s.source);
  const sp = useStore(soloist, (s) => ({ status: s.status, item: s.item }));
  const k = useStore(kaset, (s) => ({ playing: s.playing, current: s.current, durationMs: s.durationMs }));
  const spItem = useFilledItem(p === "kaset" && k.current ? null : sp.item);
  if (p === "kaset" && k.current) {
    return {
      source: "kaset",
      playing: k.playing,
      durationMs: k.durationMs || k.current.duration_ms,
      item: {
        uri: `kaset:${k.current.id}`,
        name: k.current.title,
        artists: [{ name: k.current.artist }],
        album: k.current.album ? { name: k.current.album } : undefined,
        cover: coverSrc(k.current),
        durationMs: k.durationMs || k.current.duration_ms,
        type: "kaset",
      },
    };
  }
  return { source: "spotify", playing: sp.status === "playing" || sp.status === "buffering", item: spItem, durationMs: spItem?.durationMs ?? 0 };
}

/** Çalan sesin hızı (Slowed / Speed Up yalnız kasetlerde; 1 = normal). */
export const speedNow = () => (player.get().source === "kaset" ? kasetSpeed() : 1);

export function positionNow(): number {
  return player.get().source === "kaset" ? kaset.get().positionMs : currentPosition();
}

/** Son çalma isteği: motor ya da cihaz beklenirken yenisi geldiyse eskisi sonradan başlamaz. */
let playSeq = 0;

// Kaset başlayınca Spotify'ı duraklat.
setKasetStartHook(() => {
  const st = soloist.get().status;
  if (st === "playing" || st === "buffering") send("pause");
  playSeq++; // cihazı bekleyen Spotify çalması kasetin üstüne başlamasın
  player.set({ source: "kaset" });
});

// Kaset kendiliğinden bitince "şarkı bitince dur" uygulanır.
setKasetEndHook(() => {
  if (!player.get().sleepEndOfTrack || player.get().source !== "kaset") return false;
  player.set({ sleepEndOfTrack: false });
  toast("UYKU ZAMANLAYICISI: MÜZİK DURDU", "info");
  return true;
});

function useSpotify() {
  if (player.get().source !== "spotify") {
    pauseKaset();
    player.set({ source: "spotify" });
  }
}

/** Soloist'i hazırla; ilk kez eşleştirme gerekiyorsa kullanıcıya söyle. */
async function ready(): Promise<boolean> {
  try {
    await ensureSoloist();
  } catch (e) {
    toast(soloistErrorText(e), "error");
    return false;
  }
  if (soloist.get().loggedIn) return true;
  // Kayıtlı oturumla Spotify'a bağlanmış ama henüz seçilmemişse cihaz listesinde görünür:
  // Web API'den doğrudan bu cihaza çalabiliriz, telefondan seçmeye gerek kalmaz.
  if (await deviceId()) return true;
  toast("SPOTIFY UYGULAMASINDAN CİHAZ OLARAK '" + (settings.get().deviceName || "Naphian").toLocaleUpperCase("tr-TR") + "' SEÇ", "info");
  if (await waitLoggedIn(60000)) return true;
  if (soloist.get().phase === "waiting_pair") toast("CİHAZ LİSTEDE ÇIKMIYOR MU? AYARLAR > SES MOTORU'NDAN TARAYICIYLA BAĞLAN", "info");
  return false;
}

let deviceIdCache: { id: string; at: number } | null = null;
/**
 * Spotify'ın cihaz listesinde bu motorun adını taşıyan cihazlar. Güncellemeden ya da yeniden
 * başlatmadan sonra kapatılan eski motor bir süre aynı adla listede kalır; o zaman iki "Naphian"
 * olur. Etkin olan öne, sonra listedeki sıra.
 */
async function deviceIds(): Promise<string[]> {
  const name = (soloist.get().deviceName || settings.get().deviceName || "Naphian").toLowerCase();
  try {
    const devices: any[] = await sp.devices();
    const exact = devices.filter((x) => x?.id && String(x.name).toLowerCase() === name);
    const loose = devices.filter((x) => x?.id && !exact.includes(x) && String(x.name).toLowerCase().includes(name));
    const list = [...exact, ...loose].sort((a, b) => Number(!!b.is_active) - Number(!!a.is_active));
    if (!list.length) logLine(`device '${name}' not in list: ${devices.map((x) => x.name).join(", ") || "(boş)"}`);
    return list.map((x) => String(x.id));
  } catch (e) {
    logLine(`devices failed: ${e}`);
    return [];
  }
}

async function deviceId(): Promise<string | null> {
  if (deviceIdCache && Date.now() - deviceIdCache.at < 60000) return deviceIdCache.id;
  const [id] = await deviceIds();
  if (id) deviceIdCache = { id, at: Date.now() };
  return id ?? null;
}

const isNotFound = (e: unknown) => e instanceof SpotifyError && e.status === 404;

/**
 * Web API isteğini bu motorun cihazına gönderir. Önbellekteki kimlik eskimişse (motor yeniden
 * başladı, Spotify cihazı "bulunamadı" diyor) listedeki öbür aynı adlı cihazları dener; hiçbiri
 * olmazsa motor Spotify'a yeni bağlanıyor olabilir: kısa aralıklarla listeyi yeniden sorar.
 */
async function withDevice(run: (id: string) => Promise<unknown>, live = () => true): Promise<boolean> {
  const tried = new Set<string>();
  let last: unknown = null;
  for (const wait of [0, 1500, 3000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    const cached = wait === 0 && deviceIdCache && Date.now() - deviceIdCache.at < 60000 ? [deviceIdCache.id] : [];
    const ids = [...cached, ...(await deviceIds()).filter((x) => !cached.includes(x))];
    for (const id of ids) {
      if (tried.has(id) && wait === 0) continue;
      if (!live()) return true;
      tried.add(id);
      try {
        await run(id);
        deviceIdCache = { id, at: Date.now() };
        return true;
      } catch (e) {
        last = e;
        deviceIdCache = null;
        if (!isNotFound(e)) throw e;
        logLine(`device ${id.slice(0, 8)} not found, trying next`);
      }
    }
  }
  if (last) throw last;
  return false;
}

// ---- Otomatik bağlanma ----
// Motor açılınca kayıtlı oturumla Spotify'a bağlanır ve hesabın cihaz listesinde görünür,
// ama telefondan seçilene kadar "etkin" olmaz. Cihazı listede bulup çalmayı ona aktarırız:
// başka bir cihazda müzik çalıyorsa ona dokunmayız (kullanıcı çal'a basınca zaten gelir).
let activating = false;
let activateStart = 0;
export const engineLink = createStore<{ seen: boolean | null; note: string }>({ seen: null, note: "" });

async function tryActivate(): Promise<boolean> {
  deviceIdCache = null;
  const id = await deviceId();
  if (!id) {
    engineLink.set({ seen: false, note: "Spotify cihaz listesinde henüz görünmüyor" });
    return false;
  }
  engineLink.set({ seen: true, note: "Spotify cihaz listesinde görünüyor" });
  try {
    const pb = await sp.playback().catch(() => null);
    const name = (soloist.get().deviceName || settings.get().deviceName || "Naphian").toLowerCase();
    // Başka bir cihazda çalıyorsa ona dokunma (aynı adlı eski motor kaydı "başka cihaz" sayılmaz).
    const elsewhere = pb?.is_playing && pb?.device?.id && pb.device.id !== id && String(pb.device.name ?? "").toLowerCase() !== name;
    if (elsewhere) {
      engineLink.set({ seen: true, note: `Şu an ${pb.device.name ?? "başka bir cihazda"} çalıyor; Naphian'da çal'a basınca buraya geçer` });
      return true;
    }
    if (!(await withDevice((d) => sp.transfer(d, false)))) return false;
    logLine("soloist: Web API ile etkinleştirildi");
    send("get_auth_state");
    return true;
  } catch (e) {
    logLine(`transfer failed: ${e}`);
    return false;
  }
}

function startAutoActivate() {
  if (activating || !isTauri) return;
  activating = true;
  activateStart = Date.now();
  const loop = async () => {
    const s = soloist.get();
    if (s.loggedIn || !s.connected) {
      activating = false;
      return;
    }
    let done = false;
    try {
      done = await tryActivate();
    } catch {}
    const elapsed = Date.now() - activateStart;
    if (done || elapsed > 180000) {
      activating = false;
      return;
    }
    setTimeout(loop, elapsed < 30000 ? 4000 : 15000);
  };
  setTimeout(loop, 1500);
}

soloist.sub(() => {
  const s = soloist.get();
  if (s.connected && !s.loggedIn && s.phase === "waiting_pair") startAutoActivate();
  if (s.loggedIn && engineLink.get().seen !== true) engineLink.set({ seen: true, note: "Bağlı" });
});

export interface PlayRequest {
  /** Albüm, liste, sanatçı ya da podcast URI'si. */
  contextUri?: string;
  /** Şarkılar bir listeden tek tek verildiyse (karışık çal) o listenin adresi */
  from?: string;
  /** Bağlam yoksa çalınacak URI listesi (en çok 100 gönderilir). */
  uris?: string[];
  /** Bağlam içinde başlanacak şarkı. */
  startUri?: string;
  /** Bağlam içinde başlanacak sıra (startUri yoksa). */
  startIndex?: number;
  /** Kullanıcının seçtiği şarkı (yalnız startIndex ile açılırken: gizliyse de çalsın diye). */
  pickedUri?: string;
  positionMs?: number;
  /** Bu şarkıyla önerilen sıra (radyo) kurulsun: önce şarkı çalar, ardından ~60 öneri eklenir. */
  radio?: Track;
}

/**
 * Başkasının listesi arka planda, ses kısıkken okunuyor (contextTracks.readSilently): çalan şarkı
 * birkaç saniyeliğine değişip geri döner. Bu geçici değişim "şarkı bitince dur", bildirim ve
 * kaldığı yer kaydı tarafından gerçek bir şarkı değişimi sanılmasın.
 */
let silentRead = false;
export function setSilentRead(on: boolean) {
  silentRead = on;
}
export const isSilentRead = () => silentRead;

let radioSeq = 0;
let radioBuilding = 0;
let userPlays = 0;
let userPlayAt = -1e9;

/** Kullanıcının elle yaptığı şarkı değişimleri (çal, ileri, geri): eşlik bunu görünce biter. */
let manualChanges = 0;
export const manualChangeCount = () => manualChanges;
/** Son ileri/geri düğmesi hangi yöne gitti (gizli şarkı aynı yöne atlansın). */
let skipDir: "next" | "prev" = "next";
let skipAt = -1e9;
export const lastSkipDir = () => (performance.now() - skipAt < 5000 ? skipDir : "next");

function markUserPlay() {
  manualChanges++;
  userPlays++;
  userPlayAt = performance.now();
}

/** Kullanıcının başlattığı çalmaların sayısı ve sonuncusunun zamanı (sessiz liste okuması bunların üstüne yazmasın diye). */
export const userPlayMark = () => ({ n: userPlays, at: userPlayAt });
/** Önerilen sıra şu an kuruluyor mu? */
export const radioPending = () => radioBuilding > 0;

const idOf = (uri?: string) => uri?.split(":").pop() ?? "";

/** Soloist sırasındaki öğeyi öneri listesinin kullandığı şarkı biçimine çevirir. */
function nowItemTrack(it: NowItem): Track {
  return {
    id: idOf(it.uri),
    uri: it.uri,
    name: it.name,
    artists: it.artists.map((a) => ({ id: idOf(a.uri), name: a.name, uri: a.uri ?? "" })),
    album: it.album ? { id: idOf(it.album.uri) || it.album.name, name: it.album.name, uri: it.album.uri ?? "", images: it.cover ? [{ url: it.cover }] : [] } : undefined,
    duration_ms: it.durationMs,
    type: "track",
  };
}

/** Tersi: listedeki şarkıyı sıra girdisi olarak. */
export const trackNowItem = (t: Track): NowItem => ({ uri: t.uri, name: t.name, artists: t.artists, album: t.album ? { name: t.album.name, uri: t.album.uri } : undefined, cover: t.album?.images?.[0]?.url, durationMs: t.duration_ms, type: t.type });

const hasAutoplay = () => soloist.get().upcoming.some((q) => q.source === "autoplay");

/** Spotify'ın otomatik oynatması sıraya öneri koydu mu? Birkaç saniye sırayı sorar. */
async function waitSpotifyAutoplay(seq: number): Promise<boolean> {
  for (const wait of [1500, 2000, 2500, 3000]) {
    await new Promise((r) => setTimeout(r, wait));
    if (seq !== radioSeq) return false;
    if (hasAutoplay()) break;
    send("get_queue", { limit: 60 });
  }
  await new Promise((r) => setTimeout(r, 600));
  if (hasAutoplay()) {
    send("get_queue", { limit: 60 });
    await new Promise((r) => setTimeout(r, 800)); // tam sıranın gelmesini bekle (yayın 10 girdiyle sınırlı)
    return true;
  }
  return false;
}

/** Şarkıyı hemen çalar, ardından önerilen sırayı kurup şarkının kaldığı yerden sırayla sürdürür. */
export async function startRadio(seed: Track, opts: { quiet?: boolean } = {}) {
  markUserPlay();
  allowHidden(seed.uri);
  radioBuilding++;
  try {
    await buildAndPlayRadio(seed, opts);
  } finally {
    radioBuilding--;
  }
}

async function buildAndPlayRadio(seed: Track, opts: { quiet?: boolean }) {
  const seq = ++radioSeq;
  // Sıra tek kez kurulur: önce Spotify'ın kendi önerilerini bekleriz, sonra onlarla ya da
  // onlarsız kurarız. (Eskiden hemen bir kez, öneri gelince bir kez daha kuruluyordu;
  // her şarkı açılışı Spotify'a iki kat istek atıyor, istek sınırına takılıyordu.)
  const build = (picks: Track[]) =>
    buildRadio(seed, RADIO_SIZE, picks).catch((e) => {
      logLine(`radio build failed: ${e}`);
      return picks;
    });
  await playSpotify({ uris: [seed.uri], startIndex: 0 }, true);
  // Önce Spotify'ın kendi önerileri: tek şarkılık bağlam bitince Spotify otomatik oynatmayla
  // benzer şarkıları kendisi sıraya koyar (sırada "autoplay" kaynağıyla görünür).
  // Spotify az şarkı koyuyor (8-10); onları alıp sanatçılarıyla 60'a tamamlarız.
  const fromSpotify = isTauri && (await waitSpotifyAutoplay(seq));
  if (seq !== radioSeq) return;
  const picks = fromSpotify ? soloist.get().upcoming.filter((q) => q.source === "autoplay").map((q) => nowItemTrack(q.item)) : [];
  const recs = await build(picks);
  if (seq !== radioSeq) return; // bu arada başka bir şey çalındı
  if (!recs.length) {
    if (!opts.quiet) toast("ÖNERİ BULUNAMADI", "info");
    return;
  }
  const s = soloist.get();
  if (isTauri && s.item && s.item.uri !== seed.uri) return; // kullanıcı şarkı değiştirdi
  const uris = [seed.uri, ...recs.map((t) => t.uri)];
  await playSpotify({ uris, startIndex: 0, positionMs: isTauri ? Math.round(currentPosition()) : 0 }, true);
  if (!isTauri) {
    soloist.set({
      upcoming: recs.map((t, i) => ({
        uid: `r${i}`,
        source: "autoplay",
        item: trackNowItem(t),
      })),
    });
  }
  toast(`${recs.length} ŞARKILIK ÖNERİLEN SIRA HAZIR`, "ok");
  window.setTimeout(() => send("get_queue", { limit: 0 }), 1200);
}

/** Karışık çalınan listenin adresi: Spotify tek tek verilen şarkılarda hangi listeden geldiğini söylemez. */
let origin: { uri: string; tracks: Set<string> } | null = null;
/** Çalan şarkının listesi, albümü…: karışık çalınanlarda da. */
export const playingContext = () => {
  const s = soloist.get();
  return s.item && origin?.tracks.has(s.item.uri) ? origin.uri : s.contextUri;
};

/**
 * Spotify'da çal. Önce Web API ile (bağlam + başlangıç şarkısı birlikte),
 * olmazsa Soloist'in kendi "play" komutuyla dener.
 */
export async function playSpotify(req: PlayRequest, internal = false) {
  if (!internal) {
    origin = req.from && req.uris ? { uri: req.from, tracks: new Set(req.uris) } : null;
    radioSeq++; // yeni bir çalma, yarım kalan öneri kurulumunu iptal eder
    markUserPlay();
    // Kullanıcının kendi açtığı şarkı gizli olsa da çalar
    allowHidden(req.startUri ?? req.pickedUri ?? (req.uris?.length === 1 ? req.uris[0] : undefined));
  }
  if (req.radio && settings.get().radioOnPlay !== false) return startRadio(req.radio);
  if (!isTauri) {
    useSpotify();
    soloist.set({ status: "playing", positionAt: performance.now() });
    return;
  }
  useSpotify();
  const seq = ++playSeq;
  const live = () => seq === playSeq;
  if (!(await ready()) || !live()) return;
  if (await deviceId()) {
    if (!live()) return;
    try {
      let body: any;
      if (req.contextUri) {
        body = { context_uri: req.contextUri };
        if (req.startUri) body.offset = { uri: req.startUri };
        else if (typeof req.startIndex === "number") body.offset = { position: req.startIndex };
      } else if (req.uris?.length) {
        let uris = req.uris;
        let start = req.startUri ? Math.max(0, uris.indexOf(req.startUri)) : req.startIndex ?? 0;
        if (uris.length > 100) {
          const from = Math.max(0, Math.min(start, uris.length - 100));
          uris = uris.slice(from, from + 100);
          start -= from;
        }
        body = { uris, offset: { position: start } };
      }
      if (req.positionMs && body) body.position_ms = req.positionMs;
      if (await withDevice((d) => sp.play(d, body), live)) return;
    } catch (e) {
      deviceIdCache = null;
      logLine(`web api play failed: ${e}`);
      if (e instanceof SpotifyError && e.status === 403) {
        toast(e.message, "error");
        return;
      }
    }
  }
  if (!live()) return;
  // Yedek yol: Soloist komutu (bağlamın başından ya da tek şarkı).
  const uri = req.contextUri && !req.startUri ? req.contextUri : req.startUri ?? req.uris?.[req.startIndex ?? 0] ?? req.contextUri;
  if (!uri) return;
  if (!send("play", { uri })) toast("SES MOTORUNA ULAŞILAMADI", "error");
}

export async function playUri(uri: string) {
  return playSpotify({ uris: [uri] });
}

export async function addToSpotifyQueue(uris: string[]) {
  if (!(await ready())) return;
  const tracks = uris.filter((u) => u.startsWith("spotify:track:") || u.startsWith("spotify:episode:"));
  for (const u of tracks) send("add_to_queue", { uri: u });
  toast(tracks.length === 1 ? "SIRAYA EKLENDİ" : `${tracks.length} ŞARKI SIRAYA EKLENDİ`, "ok");
}

// ---- Düğmeler ----

export function togglePlay() {
  if (player.get().source === "kaset") return toggleKaset();
  const s = soloist.get();
  // uygulama yeni açıldı: son şarkı kaldığı saniyeden sürsün
  if (resumePending && resume && (!s.item || s.item.uri === resume.item.uri) && s.status !== "playing") return void resumeNow();
  if (!isTauri) {
    // Tarayıcı önizlemesi: motor yok, yalnız durumu çevir.
    const pos = currentPosition();
    soloist.set({ status: s.status === "playing" ? "paused" : "playing", positionMs: pos, positionAt: performance.now() });
    return;
  }
  if (!s.connected || !s.loggedIn) {
    useSpotify();
    ready().then(async (ok) => {
      if (!ok) return;
      if (soloist.get().loggedIn) return void send("play");
      // Motor henüz seçilmedi ama listede: çalmayı Web API ile buraya aktar.
      await withDevice((d) => sp.transfer(d, true)).catch((e) => logLine(`transfer play failed: ${e}`));
    });
    return;
  }
  send(s.status === "playing" || s.status === "buffering" ? "pause" : "play");
}

export function next() {
  manualChanges++;
  skipDir = "next";
  if (player.get().source === "kaset") return nextKaset();
  send("skip_next");
}

export function prev() {
  manualChanges++;
  skipDir = "prev";
  skipAt = performance.now();
  if (player.get().source === "kaset") return prevKaset();
  send("skip_prev");
}

export function seek(ms: number) {
  if (player.get().source === "kaset") return seekKaset(ms);
  ms = Math.max(0, Math.round(ms));
  // Açılışta duraklatılmış gösterilen son şarkı sarıldıysa çalınca oradan başlasın
  if (resumePending && resume && soloist.get().item?.uri === resume.item.uri) resume = { ...resume, pos: ms };
  send("seek", { position_ms: ms });
  soloist.set({ positionMs: ms, positionAt: performance.now() });
}

/** Konumu şu ankine göre oynat (podcastte 15 sn, klavyeyle 5 sn). */
export function seekBy(ms: number) {
  const dur = (player.get().source === "kaset" ? kaset.get().current?.duration_ms : soloist.get().item?.durationMs) ?? 0;
  if (!dur) return;
  seek(Math.max(0, Math.min(dur - 1000, positionNow() + ms)));
}

let volTimer: number | undefined;
export function setVolume(v: number) {
  v = Math.max(0, Math.min(100, Math.round(v)));
  setSetting("volume", v);
  setKasetVolume(v);
  soloist.set({ volume: v });
  noteLocalVolume();
  // anında duyulsun: ilk değişiklik hemen gider, çevirirken en çok 40 ms'de bir, son değer de mutlaka
  pendingVol = v;
  const now = performance.now();
  if (now - volSentAt >= 40) flushVolume();
  else if (!volTimer) volTimer = window.setTimeout(flushVolume, 40 - (now - volSentAt));
}
/** Sessize al; yeniden basınca eski düzeye döner. */
let volBefore = 50;
export function toggleMute() {
  const v = settings.get().volume;
  if (v) volBefore = v;
  setVolume(v ? 0 : volBefore);
}

let pendingVol: number | null = null;
let volSentAt = 0;
function flushVolume() {
  volTimer = undefined;
  if (pendingVol === null) return;
  send("set_volume", { volume: pendingVol });
  pendingVol = null;
  volSentAt = performance.now();
}

export function toggleShuffle() {
  if (player.get().source === "kaset") {
    setKasetShuffle(!settings.get().kasetShuffle);
    return;
  }
  send("set_shuffle", { enabled: !soloist.get().shuffle });
}

/** off → context → track → off (Soloist belgesindeki sıraya göre). */
export function cycleRepeat() {
  if (player.get().source === "kaset") {
    const r = settings.get().kasetRepeat;
    setSetting("kasetRepeat", r === "off" ? "all" : r === "all" ? "one" : "off");
    return;
  }
  const r = soloist.get().repeat;
  if (r === "off") {
    send("set_repeat_track", { enabled: false });
    send("set_repeat_context", { enabled: true });
  } else if (r === "context") {
    send("set_repeat_context", { enabled: false });
    send("set_repeat_track", { enabled: true });
  } else {
    send("set_repeat_track", { enabled: false });
    send("set_repeat_context", { enabled: false });
  }
}

// ---- Beğeni ----

/** Şu an sorulmakta olanlar: liste sayfa sayfa yüklenirken aynı şarkılar yeniden sorulmasın, yanıt beklensin. */
const askingLiked = new Map<string, Promise<void>>();
onAccountSwitch(() => {
  askingLiked.clear();
  player.set({ liked: kasetHearts() });
});

/** Kaset beğenileri ayarlarda durur; kalp düğmeleri hepsini tek yerden (player.liked) okur. */
const kasetHearts = () => Object.fromEntries(settings.get().kasetLiked.map((l) => [`kaset:${l.id}`, true]));
let heartsOf: unknown;
function syncKasetHearts() {
  const now = settings.get().kasetLiked;
  if (now === heartsOf) return;
  heartsOf = now;
  player.set((s) => ({ liked: { ...Object.fromEntries(Object.entries(s.liked).filter(([u]) => !isKasetUri(u))), ...kasetHearts() } }));
}
settings.sub(syncKasetHearts);
syncKasetHearts();

export async function refreshLiked(uris: string[]) {
  const unknown = uris.filter((u) => u.startsWith("spotify:") && !(u in player.get().liked));
  const waits = new Set(unknown.map((u) => askingLiked.get(u)));
  waits.delete(undefined);
  const fresh = unknown.filter((u) => !askingLiked.has(u));
  if (fresh.length) {
    const p = askLiked(fresh).finally(() => fresh.forEach((u) => askingLiked.delete(u)));
    fresh.forEach((u) => askingLiked.set(u, p));
    waits.add(p);
  }
  await Promise.all(waits);
}

async function askLiked(uris: string[]) {
  try {
    const flags = await sp.libraryContains(uris);
    player.set((s) => {
      const liked = { ...s.liked };
      // yanıt beklenirken elle beğenilen/kaldırılan şarkı eski bilgiyle ezilmesin
      uris.forEach((u, i) => u in liked || (liked[u] = !!flags[i]));
      return { liked };
    });
  } catch {}
}

/** Beğeniler en son ne zaman değişti (Beğenilen Şarkılar sayfası listesini buna göre tazeler). */
let likesChangedAt = 0;
export const likesChanged = () => likesChangedAt;

/** Beğen / beğeniyi kaldır. Spotify kabul ettiyse true döner. Kasetler Spotify'a gönderilmez, yalnız Naphian'da saklanır. */
export async function setLiked(uris: string[], value: boolean): Promise<boolean> {
  const tapes = uris.filter(isKasetUri);
  if (tapes.length) {
    const gone = setKasetLikes(tapes.map((u) => u.slice(6)), value);
    uris = uris.filter((u) => !isKasetUri(u));
    if (!uris.length) {
      toast(value ? "BEĞENİLENLERE EKLENDİ · YALNIZ NAPHIAN'DA" : "BEĞENİLENLERDEN ÇIKARILDI", "ok", value ? undefined : { label: "GERİ AL", run: () => restoreKasetLikes(gone) });
      return true;
    }
  }
  const before = player.get().liked;
  player.set((s) => {
    const liked = { ...s.liked };
    uris.forEach((u) => (liked[u] = value));
    return { liked };
  });
  try {
    if (value) await sp.librarySave(uris);
    else await sp.libraryRemove(uris);
    likesChangedAt = Date.now();
    libraryEdited(uris);
    toast(value ? "KİTAPLIĞA EKLENDİ" : "KİTAPLIKTAN ÇIKARILDI", "ok", value ? undefined : { label: "GERİ AL", run: () => setLiked(uris, true) });
    return true;
  } catch (e) {
    // yalnız bu şarkıları eski haline döndür (bu arada değişen diğer beğeniler kalsın)
    player.set((s) => {
      const liked = { ...s.liked };
      uris.forEach((u) => {
        if (u in before) liked[u] = before[u];
        else delete liked[u];
      });
      return { liked };
    });
    toast(e instanceof SpotifyError ? e.message : String(e), "error");
    return false;
  }
}

// ---- Uyku zamanlayıcısı ----

/** Hazır süreler (dakika): sağ tık menüsü ve uyku penceresi aynı listeyi gösterir. */
export const SLEEP_MINUTES = [5, 10, 15, 30, 45, 60, 90];
export const sleepEndLabel = () => (soloist.get().item?.uri.startsWith("spotify:episode:") && player.get().source !== "kaset" ? "BÖLÜM BİTİNCE" : "ŞARKI BİTİNCE");

let sleepTimer: number | undefined;
export function setSleep(minutes: number | "end" | null) {
  clearTimeout(sleepTimer);
  if (minutes === null) {
    player.set({ sleepAt: null, sleepEndOfTrack: false });
    return;
  }
  if (minutes === "end") {
    player.set({ sleepAt: null, sleepEndOfTrack: true });
    toast(`${sleepEndLabel()} DURACAK`, "ok");
    return;
  }
  const at = Date.now() + minutes * 60000;
  player.set({ sleepAt: at, sleepEndOfTrack: false });
  sleepTimer = window.setTimeout(() => {
    stopAll();
    player.set({ sleepAt: null });
    toast("UYKU ZAMANLAYICISI: MÜZİK DURDU", "info");
  }, minutes * 60000);
  toast(`${minutes} DAKİKA SONRA DURACAK`, "ok");
}

/** Spotify çalıyor mu (yükleniyor da sayılır: o arada duraklatma/çalma isteği kaybolmasın). */
const spotifyBusy = () => {
  const st = soloist.get().status;
  return st === "playing" || st === "buffering";
};

export function stopAll() {
  pauseKaset();
  if (spotifyBusy()) send("pause");
}

/** Uyku zamanlayıcısı az önce durdurdu mu: sıradaki şarkı gizliyse atlama komutu müziği yeniden başlatmasın. */
let sleepStopAt = -1e9;
export const sleepJustStopped = () => performance.now() - sleepStopAt < 3000;

// Şarkı değişince "şarkı bitince dur" ayarını uygula.
let lastUri = "";
/** Önceki durum: şu ana kadar ilerlemiş konumu (sona gelmiş miydi) hesaplamak için. */
let prevSoloist = soloist.get();
soloist.sub(() => {
  const s = soloist.get();
  if (silentRead) return; // geçici şarkı: önceki durum (prevSoloist, lastUri) korunur
  const uri = s.item?.uri ?? "";
  const pos = currentPosition(s);
  const sleepNow = () => {
    sleepStopAt = performance.now();
    send("pause");
    player.set({ sleepEndOfTrack: false });
    toast("UYKU ZAMANLAYICISI: MÜZİK DURDU", "info");
  };
  if (uri && uri !== lastUri) {
    if (lastUri && player.get().sleepEndOfTrack && player.get().source === "spotify") sleepNow();
    lastUri = uri;
  } else if (
    // Şarkı tekrarında şarkı değişmez: sondan başa dönünce dur
    uri &&
    s.repeat === "track" &&
    player.get().sleepEndOfTrack &&
    player.get().source === "spotify" &&
    s.item?.durationMs &&
    prevSoloist.item?.uri === uri &&
    currentPosition(prevSoloist) > s.item.durationMs - 5000 &&
    pos < 3000
  ) {
    sleepNow();
  }
  prevSoloist = s;
});
let lastKaset = "";
kaset.sub(() => {
  const id = kaset.get().current?.id ?? "";
  if (id && id !== lastKaset) {
    if (lastKaset && player.get().sleepEndOfTrack && player.get().source === "kaset") {
      pauseKaset();
      player.set({ sleepEndOfTrack: false });
      toast("UYKU ZAMANLAYICISI: MÜZİK DURDU", "info");
    }
    lastKaset = id;
  }
  // Çalan kaset silindi: düğmeler ekranda görünen Spotify şarkısına dönsün
  if (!id && player.get().source === "kaset") player.set({ source: "spotify" });
});

// ---- Discord, Windows medya kontrolleri, başlık ----

let presenceTimer: number | undefined;
let presenceSeq = 0;
let lastPresenceKey = "";
let lastStateKey = "";
/** Çalan şarkı Discord'da ve eşlikte görünsün mü: ayar açık ve gizli oturum kapalı. */
const showOutside = () => settings.get().discordOn && !isPrivate();
/** Yalnız anlamlı bir şey değişince (şarkı, çal/dur, kaynak, ayar) güncelle; konum değişimi sayılmaz. */
function presenceKey(): string {
  const src = player.get().source;
  const k = kaset.get();
  const s = soloist.get();
  const id = src === "kaset" ? k.current?.id : s.item?.uri;
  const playing = src === "kaset" ? k.playing : s.status === "playing";
  const dur = src === "kaset" ? Math.round(k.durationMs / 1000) : s.item?.durationMs;
  // Konum ileri/geri atlarsa (sarma) da güncelle: beklenen konumdan 3 sn'den fazla sapma
  const drift = Math.round((positionNow() / speedNow() - (playing ? performance.now() : 0)) / 3000);
  const liked = likedNow();
  return `${src}|${id}|${playing}|${dur}|${s.item?.cover}|${s.item?.artists.length}|${showOutside()}|${DISCORD_APP_ID}|${drift}|${speedNow()}|${liked}|${esle.get().code}`;
}

/** Çalan şarkının beğenilebilen adresi. */
function likeUri(): string | null {
  const k = kaset.get().current;
  const uri = player.get().source === "kaset" ? k && `kaset:${k.id}` : soloist.get().item?.uri;
  return uri && canLike(uri) ? uri : null;
}

/** Çalan şarkı beğenilmiş mi (görev çubuğu önizlemesindeki beğen tuşu için); null: beğenilemez. */
function likedNow(): boolean | null {
  const uri = likeUri();
  return uri ? !!player.get().liked[uri] : null;
}

// Pencere başlığı: görev çubuğu önizlemesinde ve Alt+Tab'da çalan şarkı görünsün.
// Tauri'de document.title yerel pencere başlığına yansımaz; ayrıca setTitle çağrılır.
let lastWindowTitle = "";
function setWindowTitle(title: string) {
  document.title = title;
  if (!isTauri || title === lastWindowTitle) return;
  lastWindowTitle = title;
  import("@tauri-apps/api/window")
    .then(({ getCurrentWindow }) => getCurrentWindow().setTitle(title))
    .catch(() => {});
}

function pushPresence() {
  const key = presenceKey();
  if (key === lastStateKey) return;
  lastStateKey = key;
  clearTimeout(presenceTimer);
  const seq = ++presenceSeq;
  presenceTimer = window.setTimeout(async () => {
    const src = player.get().source;
    const k = kaset.get();
    const s = soloist.get();
    let item = src === "kaset" && k.current
      ? { name: k.current.title, artists: [{ name: k.current.artist }], album: k.current.album ? { name: k.current.album } : undefined, cover: undefined as string | undefined, durationMs: k.durationMs, uri: "" }
      : s.item;
    // Spotify bazen çalan şarkıyı yalnız adı ile verir (sanatçı ve kapak yok). Discord kartı ve
    // eşlik edenler için eksik bilgiyi şarkının kendisinden tamamla.
    if (item && src !== "kaset" && showOutside() && item.uri.startsWith("spotify:track:") && (!item.artists.length || !item.cover)) {
      const meta = await fetchMeta(item.uri);
      if (seq !== presenceSeq) return;
      if (meta) item = { ...item, name: item.name || meta.name || "", artists: item.artists.length ? item.artists : meta.artists ?? [], album: item.album ?? meta.album, cover: item.cover ?? meta.cover, durationMs: item.durationMs || meta.durationMs || 0 };
    }
    const playing = src === "kaset" ? k.playing : s.status === "playing";
    const pos = positionNow();
    const artist = item?.artists.map((a) => a.name).join(", ") ?? "";

    setWindowTitle(item?.name ? `${playing ? "▶" : "❚❚"} ${item.name}${artist ? ` · ${artist}` : ""} — Naphian` : "Naphian");

    if (!isTauri) return;
    invoke("media_update", {
      info: item ? { title: item.name, artist, album: item.album?.name ?? null, cover_url: item.cover ?? null, duration_ms: item.durationMs || null, position_ms: Math.round(pos), playing, liked: likedNow() } : null,
    }).catch(() => {});

    const appId = DISCORD_APP_ID;
    // Eşlik et: Spotify şarkısı çalarken durum sunucuya gider, eşlik edenler takip eder.
    const shareable = !!item && playing && src !== "kaset" && /^spotify:(track|episode):/.test(item.uri);
    hostUpdate(
      showOutside() && !!appId,
      shareable && item
        ? { uri: item.uri, name: item.name, artist, image: item.cover?.startsWith("https://") ? item.cover : null, dur: Math.round(item.durationMs || 0), pos: Math.round(pos), playing }
        : null,
    );
    if (!showOutside() || !appId) {
      if (lastPresenceKey !== "off") invoke("discord_set", { appId: "", presence: null }).catch(() => {});
      lastPresenceKey = "off";
      return;
    }
    const share = shareable ? esleUrl() : null;
    const key = `${item?.uri}|${item?.name}|${artist}|${item?.cover}|${playing}|${Math.round(pos / 5000)}|${speedNow()}|${share}`;
    if (key === lastPresenceKey) return;
    lastPresenceKey = key;
    const now = Math.round(Date.now());
    // Discord çubuğu gerçek zamanla ilerler: hız değiştiyse süreler ona göre
    const speed = speedNow();
    const startMs = Math.round(now - pos / speed);
    invoke("discord_set", {
      appId,
      presence:
        item && playing
          ? {
              title: item.name,
              artist,
              album: item.album?.name ?? null,
              cover_url: item.cover?.startsWith("https://") ? item.cover : null,
              start_ms: startMs,
              end_ms: item.durationMs ? startMs + Math.round(item.durationMs / speed) : null,
              // "Eşlik et": Naphian'da canlı eşlik sayfası; kod henüz yoksa Spotify bağlantısı.
              url: share ?? (item.uri?.startsWith("spotify:") ? `https://open.spotify.com/${item.uri.split(":")[1]}/${item.uri.split(":")[2]}` : null),
            }
          : null,
    }).catch((e) => logLine(`discord_set hata: ${e}`));
  }, 400);
}

let notifiedUri = "";
async function notifySong() {
  const s = soloist.get();
  if (silentRead || !settings.get().notifySong || !s.item || s.item.uri === notifiedUri || s.status !== "playing") return;
  if (isHidden(s.item) && !hiddenAllowed(s.item.uri)) return; // birazdan atlanacak
  notifiedUri = s.item.uri;
  if (document.hasFocus()) return;
  try {
    if (Notification.permission === "default") await Notification.requestPermission();
    if (Notification.permission === "granted")
      new Notification(s.item.name, { body: s.item.artists.map((a) => a.name).join(", "), icon: s.item.cover, silent: true });
  } catch {}
}

// ---- Kaldığı yerden sürdür ----
// Çalan şarkı ve konumu birkaç saniyede bir saklanır; uygulama yeniden açılınca ilk
// "çal" o şarkıyı kaldığı saniyeden başlatır (baştan değil).
const RESUME_KEY = "naphian.resume";
interface Resume {
  item: NowItem;
  contextUri: string | null;
  pos: number;
  at: number;
}
let resume: Resume | null = null;
let resumePending = false;

function readResume(): Resume | null {
  try {
    const r = JSON.parse(localStorage.getItem(RESUME_KEY) || "null");
    return r?.item?.uri && typeof r.pos === "number" ? r : null;
  } catch {
    return null;
  }
}

/** Şu anki şarkıyı ve saniyesini sakla (güncelleme kurulmadan önce de çağrılır). */
export function saveResume() {
  if (resumePending || silentRead) return; // önceki oturumun kaydı henüz kullanılmadı / geçici şarkı
  const s = soloist.get();
  if (!s.item || player.get().source !== "spotify") return;
  // motor durduruldu/koptu: konum bilgisi bayat, son iyi kayıt kalsın
  if (s.status === "idle" || !s.connected) return;
  try {
    localStorage.setItem(RESUME_KEY, JSON.stringify({ item: s.item, contextUri: s.contextUri, pos: Math.round(currentPosition(s)), at: Date.now() }));
  } catch {}
}

/** Motor bir şey göstermiyorsa son şarkıyı duraklatılmış olarak ekrana koy. */
function showResume() {
  if (!resumePending || !resume) return;
  const s = soloist.get();
  if (s.status === "playing" || s.status === "buffering") {
    resumePending = false;
    return; // çalma başka yerden (telefon, liste) başladı: kayıt bırakılır, başladığı yere dokunulmaz
  }
  if (!s.item) soloist.set({ item: resume.item, status: "paused", contextUri: resume.contextUri, positionMs: resume.pos, positionAt: performance.now() });
  else if (s.item.uri === resume.item.uri && Math.abs(s.positionMs - resume.pos) > 1500) soloist.set({ positionMs: resume.pos, positionAt: performance.now() });
}

function resumeNow() {
  const r = resume!;
  resumePending = false;
  const pos = r.item.durationMs && r.pos > r.item.durationMs - 3000 ? 0 : r.pos;
  const ctx = r.contextUri && /^spotify:(playlist|album|artist|show):|^spotify:user:[^:]+:collection$/.test(r.contextUri) ? r.contextUri : null;
  playSpotify(ctx ? { contextUri: ctx, startUri: r.item.uri, positionMs: pos } : { uris: [r.item.uri], startIndex: 0, positionMs: pos }).then(() => {
    // yedek yol konum taşımaz: şarkı başladıysa kaldığı yere atla
    window.setTimeout(() => {
      const s = soloist.get();
      if (pos > 3000 && s.item?.uri === r.item.uri && currentPosition(s) < pos - 3000) seek(pos);
    }, 1500);
  });
}

export function initPlayer() {
  resume = readResume();
  resumePending = !!resume;
  showResume();
  soloist.sub(showResume);
  let lastStatus = soloist.get().status;
  soloist.sub(() => {
    const st = soloist.get().status;
    if (st !== lastStatus) (lastStatus = st), saveResume(); // duraklatınca hemen sakla
  });
  window.setInterval(() => soloist.get().status === "playing" && saveResume(), 3000);
  window.addEventListener("beforeunload", saveResume);
  soloist.sub(pushPresence);
  soloist.sub(notifySong);
  kaset.sub(pushPresence);
  player.sub(pushPresence);
  settings.sub(pushPresence);
  privacy.sub(pushPresence);
  esle.sub(pushPresence);
  // Ses seviyesini Soloist'e ilk bağlantıda bildir.
  let sentVolume = false;
  soloist.sub(() => {
    const s = soloist.get();
    if (s.loggedIn && !sentVolume) {
      sentVolume = true;
      send("set_volume", { volume: settings.get().volume });
    }
    if (!s.connected) sentVolume = false;
  });
  setKasetVolume(settings.get().volume);
  if (isTauri) {
    listen<string>("media-key", (k) => {
      if (k === "toggle") togglePlay();
      // yüklenirken gelen "çal" tuşu duraklatmaya dönmesin
      else if (k === "play") (player.get().source === "kaset" ? !kaset.get().playing : !spotifyBusy()) && togglePlay();
      else if (k === "pause") stopAll();
      else if (k === "next") next();
      else if (k === "prev") prev();
      else if (k === "like") {
        const uri = likeUri();
        if (uri) setLiked([uri], !player.get().liked[uri]);
      }
    });
  }
}

// ---- Sırayı düzenleme ----
// Soloist sıraya yalnızca sona ekleyebiliyor; yer değiştirme ve atlama için çalmayı
// yeni sırayla, şarkının kaldığı yerden yeniden başlatırız (Web API, en çok 100 şarkı).

/** Sıradakilerin yeni düzeni: çalan şarkı kaldığı yerden sürer, ardından bu sıra gelir. */
export async function setSpotifyUpcoming(entries: QueueEntry[]) {
  const s = soloist.get();
  if (!s.item) return;
  const paused = s.status === "paused";
  soloist.set({ upcoming: entries });
  const uris = [s.item.uri, ...entries.map((q) => q.item.uri)].slice(0, 100);
  await playSpotify({ uris, startIndex: 0, pickedUri: s.item.uri, positionMs: Math.round(currentPosition()) });
  if (paused) send("pause"); // duraklatılmışken sırayı düzenlemek müziği başlatmasın
  if (entries.length > 99) toast("SIRANIN İLK 99 ŞARKISI KORUNDU", "info");
  window.setTimeout(() => send("get_queue", { limit: 0 }), 1200);
}

/** Gösterilecek sıra: "Liste bitince devam et" kapalıysa Spotify'ın önerileri çalmayacağı için görünmez. */
export const shownUpcoming = (up: QueueEntry[]) => (settings.get().autoplayOn ? up : up.filter((q) => q.source !== "autoplay"));

/** Sırada elle eklenmiş şarkı varsa "Sıraya ekle" onların arkasına koyar; bu, hepsinin önüne geçirir. */
export const hasOwnQueue = () => player.get().source === "spotify" && soloist.get().upcoming.some((q) => q.source === "queue");
export async function playNext(items: NowItem[]) {
  await setSpotifyUpcoming([...items.map((item, i) => ({ uid: `n${Date.now()}${i}`, source: "queue", item })), ...soloist.get().upcoming]);
  toast(items.length > 1 ? `${items.length} ŞARKI SIRADAKİ` : "BUNDAN SONRA ÇALACAK", "ok");
}

/** Sıradan bir şarkıyı çıkar. */
export const removeFromUpcoming = (index: number) => setSpotifyUpcoming(soloist.get().upcoming.filter((_, i) => i !== index));

/** Sırayı boşalt: çalan şarkı sürer, bitince Spotify otomatik oynatmaya geçer. */
export const clearUpcoming = () => setSpotifyUpcoming([]);

/** Sıradaki bir şarkıya atla (öncekiler sıradan düşer). */
export async function playFromUpcoming(index: number) {
  const up = soloist.get().upcoming;
  if (!up[index]) return;
  soloist.set({ upcoming: up.slice(index + 1) });
  await playSpotify({ uris: up.slice(index, index + 100).map((q) => q.item.uri), startIndex: 0, pickedUri: up[index].item.uri });
  window.setTimeout(() => send("get_queue", { limit: 0 }), 1200);
}
