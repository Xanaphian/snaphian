// Şarkıları okunamayan listeler (başkasına ait listeler, Şubat 2026 geliştirici modu kuralı)
// için yasal yol: liste Soloist'te çalarken resmi `get_queue` komutu sıradaki şarkıları verir.
// Liste çalınınca sıradaki "context" girişlerinden şarkı listesini çıkarıp saklarız.
import { currentPosition, entityToItem, onSoloistEvent, send, soloist, type NowItem } from "./soloist";
import { player, playSpotify, radioPending, userPlayMark } from "./player";
import { kaset } from "./kaset";
import { settings } from "./settings";
import type { Track } from "./types";

const KEY = "naphian.ctxTracks.";

export interface Learned {
  tracks: Track[];
  shuffled: boolean;
  at: number;
}

function idOf(uri?: string) {
  return uri?.split(":")[2] ?? "";
}

function toTrack(it: NowItem): Track {
  return {
    id: idOf(it.uri) || it.uri,
    uri: it.uri,
    name: it.name,
    artists: it.artists.map((a) => ({ id: idOf(a.uri), name: a.name, uri: a.uri ?? "" })),
    album: it.album
      ? { id: idOf(it.album.uri), name: it.album.name, uri: it.album.uri ?? "", images: it.cover ? [{ url: it.cover }] : [] }
      : undefined,
    duration_ms: it.durationMs,
    type: it.type === "episode" ? "episode" : "track",
    images: it.cover ? [{ url: it.cover }] : [],
  };
}

export function cachedTracks(contextUri: string): Learned | null {
  try {
    const raw = localStorage.getItem(KEY + contextUri);
    return raw ? (JSON.parse(raw) as Learned) : null;
  } catch {
    return null;
  }
}

/** En çok bu kadar liste saklanır; fazlası (en eski okunanlar) silinir ki depolama dolmasın. */
const KEEP = 30;

function prune(keep: number) {
  const all: { k: string; at: number }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith(KEY)) continue;
    let at = 0;
    try {
      at = Number(JSON.parse(localStorage.getItem(k) ?? "{}")?.at) || 0;
    } catch {}
    all.push({ k, at });
  }
  all.sort((a, b) => b.at - a.at);
  for (const x of all.slice(keep)) localStorage.removeItem(x.k);
}

function save(contextUri: string, l: Learned) {
  const text = JSON.stringify(l);
  try {
    localStorage.setItem(KEY + contextUri, text);
    prune(KEEP);
  } catch {
    // Depolama dolu: eski listeleri atıp bir kez daha dene; yine olmazsa yalnız bu oturumda göster.
    try {
      prune(5);
      localStorage.setItem(KEY + contextUri, text);
    } catch {}
  }
}

/** Bu bağlam şu an Soloist'te mi çalıyor? */
export function isPlayingContext(contextUri: string) {
  return soloist.get().contextUri === contextUri;
}

/** Soloist'ten tüm sırayı iste ve bu listeye ait şarkıları çıkar. */
/** ordered: karışığı biz kapattık; durum olayı gecikse bile sıra gerçek sıradır. */
export function learnFromQueue(contextUri: string, timeoutMs = 5000, ordered = false): Promise<Learned | null> {
  return new Promise((resolve) => {
    let best: any = null;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      off();
      window.clearTimeout(timer);
      const st = soloist.get();
      if (!best || st.contextUri !== contextUri) return resolve(null);
      const list: NowItem[] = [];
      const seen = new Set<string>();
      const push = (uid: string | undefined, e: any) => {
        const key = uid ?? e?.uri;
        if (!key || seen.has(key) || (st.item && e?.uri === st.item.uri)) return false;
        seen.add(key);
        const it = entityToItem(e);
        if (it) list.push(it);
        return true;
      };
      // Önceki girişler başka bir listeden kalmış olabilir; çalan şarkıdan itibaren al.
      if (st.item) {
        list.push(st.item);
      }
      for (const q of (best.upcoming ?? []) as any[]) {
        if (q.source !== "context") continue;
        if (!push(q.uid, q.item)) break; // tekrar modunda başa dönünce dur
      }
      if (!list.length) return resolve(null);
      const shuffled = ordered ? false : st.shuffle;
      const learned: Learned = { tracks: list.map(toTrack), shuffled, at: Date.now() };
      // Karışık sıra listenin gerçek sırası değil; saklama.
      if (!shuffled) save(contextUri, learned);
      resolve(learned);
    };
    const off = onSoloistEvent((ev) => {
      if (ev.type !== "queue_changed") return;
      if (!best || (ev.upcoming?.length ?? 0) > (best.upcoming?.length ?? 0)) best = ev;
      // Tam yanıt geldiyse (10'dan uzun ya da sıra kısa) biraz daha bekleyip bitir.
      window.setTimeout(finish, 600);
    });
    const timer = window.setTimeout(finish, timeoutMs);
    if (!send("get_queue", { limit: 0 })) finish();
  });
}

/** Çal komutundan sonra bağlamın Soloist'e geçmesini bekle. */
export async function waitForContext(contextUri: string, timeoutMs = 8000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (isPlayingContext(contextUri) && soloist.get().item) return true;
    await new Promise((r) => window.setTimeout(r, 300));
  }
  return false;
}

async function waitFor(cond: () => boolean, timeoutMs: number) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (cond()) return true;
    await new Promise((r) => window.setTimeout(r, 150));
  }
  return false;
}

let busy = false;

/**
 * Düğmeye basmadan oku: sesi kısıp listeyi kısa süre yükler, sırayı okur, sonra
 * önceki şarkıya kaldığı yerden döner (duruyorsa yine durur), sesi geri açar.
 * Kaset çalıyorsa ya da başka bir okuma sürüyorsa hiçbir şey yapmaz.
 * Okuma sırasında kullanıcı başka bir şey başlatırsa eski şarkıya dönmez; onunki sürer.
 */
export async function silentLearn(contextUri: string): Promise<Learned | null> {
  if (busy || !soloist.get().loggedIn) return null;
  busy = true;
  try {
    // Az önce başlatılan bir şarkı ya da kurulmakta olan önerilen sıra varsa önce yerleşmesini bekle:
    // yoksa "önceki şarkı" diye eskisini kaydedip yeni başlayanın üstüne yazardık.
    await waitFor(() => !radioPending() && performance.now() - userPlayMark().at > 1500, 12000);
    if (radioPending()) return null;
    const s = soloist.get();
    if (!s.loggedIn || kaset.get().playing) return null;
    if (s.contextUri === contextUri) return await learnFromQueue(contextUri);
    return await readSilently(contextUri);
  } finally {
    busy = false;
  }
}

async function readSilently(contextUri: string): Promise<Learned | null> {
  const s = soloist.get();
  const prev = {
    ctx: s.contextUri,
    item: s.item?.uri ?? null,
    pos: currentPosition(s),
    playing: s.status === "playing",
    shuffle: s.shuffle,
    source: player.get().source,
  };
  const mark = userPlayMark().n;
  /** Okuma sürerken kullanıcı kendi bir şey başlattı mı (şarkı, liste, önerilen sıra, kaset)? */
  const moved = () => userPlayMark().n !== mark || kaset.get().playing;
  const vol = Math.round(settings.get().volume);
  const t0 = performance.now();
  let learned: Learned | null = null;
  try {
    send("set_volume", { volume: 0 });
    if (prev.shuffle) send("set_shuffle", { enabled: false });
    // internal: yarım kalan önerilen sıra kurulumunu iptal etmesin, kullanıcı çalması sayılmasın.
    await playSpotify({ contextUri }, true);
    const loaded = () => isPlayingContext(contextUri) && !!soloist.get().item;
    await waitFor(() => moved() || loaded(), 6000);
    if (!moved() && loaded()) learned = await learnFromQueue(contextUri, 3000, true);
  } finally {
    try {
      if (moved()) {
        // Geçici liste duyulmasın diye kullanıcının başlattığının devreye girmesini kısaca bekle.
        const temp = soloist.get().item?.uri;
        await waitFor(() => kaset.get().playing || soloist.get().contextUri !== contextUri || soloist.get().item?.uri !== temp, 1200);
      } else if (prev.item) {
        await playSpotify(prev.ctx ? { contextUri: prev.ctx, startUri: prev.item, positionMs: prev.pos } : { uris: [prev.item], positionMs: prev.pos }, true);
        await waitFor(() => moved() || soloist.get().item?.uri === prev.item, 4000);
        // Bazı durumlarda başlangıç konumu yok sayılıyor ve şarkı baştan başlıyor; kaldığı saniyeye açıkça sar.
        // Çalıyorduysa geçen süreyi de ekle: şarkı geri sarılmış gibi değil, kısa bir sessizlik gibi hissettirsin.
        const target = Math.round(prev.pos + (prev.playing ? performance.now() - t0 : 0));
        if (target > 1000 && !moved() && soloist.get().item?.uri === prev.item) {
          send("seek", { position_ms: target });
          soloist.set({ positionMs: target, positionAt: performance.now() });
          await waitFor(() => moved() || Math.abs(currentPosition() - target) < 4000, 1500);
        }
      }
      if (prev.shuffle) send("set_shuffle", { enabled: true });
      if (!prev.playing && !moved()) {
        send("pause");
        await waitFor(() => moved() || soloist.get().status !== "playing", 2000);
      }
    } finally {
      // Sesi yumuşakça geri aç.
      for (const f of [0.35, 0.7]) {
        send("set_volume", { volume: Math.round(vol * f) });
        await new Promise((r) => window.setTimeout(r, 90));
      }
      send("set_volume", { volume: vol });
      if (!moved()) player.set({ source: prev.source });
    }
  }
  return learned;
}

/**
 * Düğmeyle okuma: önce sessizce dener; olmazsa listeyi gerçekten çalıp sırayı okur.
 * Kullanıcı bu arada başka bir şey başlattıysa (aborted) onun üstüne listeyi çalmaz.
 */
export async function learnOrPlay(contextUri: string): Promise<{ learned: Learned | null; aborted: boolean }> {
  const mark = userPlayMark().n;
  let learned = await silentLearn(contextUri);
  if (learned) return { learned, aborted: false };
  if (userPlayMark().n !== mark || kaset.get().playing) return { learned: null, aborted: true };
  if (!isPlayingContext(contextUri)) await playSpotify({ contextUri });
  learned = (await waitForContext(contextUri)) ? await learnFromQueue(contextUri) : null;
  return { learned, aborted: false };
}

// ---- Çalan şarkıyı hiç kesmeden okuma ----
// Müzik çalarken tıklamada okumayız (yoksa şarkı ~1 sn donar). Okuma, çalan şarkı bitip
// yenisi başlarken ya da müzik durduğunda yapılır; o an zaten şarkılar arası geçiş vardır.
const waiting = new Map<string, ((l: Learned | null) => void)[]>();
let hooked = false;
let flushing = false;

/** Bekleyen liste var mı (arayüzde "şarkı bitince gelecek" yazmak için). */
export function isWaiting(contextUri: string) {
  return waiting.has(contextUri);
}

async function flush() {
  if (flushing || !waiting.size) return;
  flushing = true;
  try {
    for (const [uri, cbs] of [...waiting]) {
      const l = cachedTracks(uri) ?? (await silentLearn(uri));
      if (!l && soloist.get().status === "playing") continue; // olmadıysa bir sonraki geçişte tekrar dene
      waiting.delete(uri);
      cbs.forEach((f) => f(l));
    }
  } finally {
    flushing = false;
  }
}

function hook() {
  if (hooked) return;
  hooked = true;
  onSoloistEvent((ev) => {
    if (flushing || busy) return; // kendi okumamızın olayları
    if (ev.type === "track_changed" || (ev.type === "playback_changed" && (ev.status === "paused" || ev.status === "idle"))) {
      window.setTimeout(flush, ev.type === "track_changed" ? 150 : 0);
    }
  });
}

/**
 * Saklanan liste varsa hemen döner. Müzik çalmıyorsa hemen (duyulmadan) okur.
 * Çalıyorsa çalan şarkıyı kesmez: okuma şarkı değişince ya da müzik durunca yapılır.
 */
export function learnWhenQuiet(contextUri: string): Promise<Learned | null> {
  const c = cachedTracks(contextUri);
  if (c) return Promise.resolve(c);
  const s = soloist.get();
  if (s.contextUri === contextUri) return learnFromQueue(contextUri);
  if (s.status !== "playing" && !kaset.get().playing) return silentLearn(contextUri);
  hook();
  return new Promise((res) => {
    waiting.set(contextUri, [...(waiting.get(contextUri) ?? []), res]);
  });
}
