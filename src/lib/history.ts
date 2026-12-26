// Yerel dinleme geçmişi (istatistik sayfası için). 30 saniyeden uzun
// dinlenen şarkılar kaydedilir; son 60 gün tutulur.
import { soloist } from "./soloist";
import { kaset, coverSrc } from "./kaset";
import { isSilentRead, playedFrom, player } from "./player";
import { isPrivate, privacy } from "./privacy";
import { addToRecap } from "./recap";
import { isOffTaste } from "./taste";

export interface Play {
  uri: string;
  name: string;
  artist: string;
  cover?: string;
  at: number;
  ms: number;
  /** Şarkının süresi ve ilk sanatçısı (eski kayıtlarda yok) */
  dur?: number;
  lead?: string;
  source: "spotify" | "kaset";
  /** Karışımlara katılmayan bir listeden çalındı ya da şarkının kendisi katılmıyor (taste.ts) */
  off?: 1;
}

const KEY = "dalga-history-v1";
const KEEP_MS = 60 * 86400000;

function read(): Play[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function write(list: Play[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(-5000)));
  } catch {}
}

export function history(): Play[] {
  const cut = Date.now() - KEEP_MS;
  return read().filter((p) => p.at > cut);
}

/** Dinleme geçmişini siler (yıl özetinin sayaçları ayrı durur). */
export function clearHistory() {
  write([]);
}

let cur: { key: string; play: Omit<Play, "ms" | "at">; started: number; acc: number; playing: boolean; secret?: boolean } | null = null;

/**
 * Süre küçük adımlarla toplanır. Bilgisayar çalarken uyursa araya giren saatler dinleme sayılmasın:
 * iki ölçüm arası bundan uzunsa yalnız bu kadarı eklenir.
 */
const TICK_MS = 30_000;
const MAX_STEP = 90_000;
function count() {
  if (!cur) return;
  const now = Date.now();
  if (cur.playing) cur.acc += Math.max(0, Math.min(MAX_STEP, now - cur.started));
  cur.started = now;
}

function save(info: Omit<Play, "ms" | "at">, ms: number) {
  if (ms < 30000) return;
  const list = history();
  const play = { ...info, at: Date.now(), ms };
  addToRecap(play, list);
  list.push(play);
  write(list);
}

/** Tekrar açıkken aynı şarkı baştan başlayınca şarkı değişmiş görünmez: süresi dolan her tur ayrı dinlemedir. */
function splitRepeats() {
  const dur = cur?.play.dur ?? 0;
  if (!cur || dur < 30000) return;
  // 30 sn pay: biraz geri sarıp dinlemek yeni tur sayılmasın
  while (cur.acc >= dur + 30000) {
    if (!cur.secret) save(cur.play, dur);
    cur.acc -= dur;
  }
}

function flush() {
  if (!cur) return;
  count();
  splitRepeats();
  if (!cur.secret) save(cur.play, cur.acc);
  cur = null;
}

function update() {
  if (isSilentRead()) return; // liste okumak için geçici açılan şarkı dinlenmiş sayılmasın
  const src = player.get().source;
  let key = "",
    playing = false,
    info: Omit<Play, "ms" | "at"> | null = null;
  if (src === "kaset") {
    const k = kaset.get();
    if (k.current) {
      key = "kaset:" + k.current.id;
      playing = k.playing;
      info = { uri: key, name: k.current.title, artist: k.current.artist, cover: coverSrc(k.current), dur: k.current.duration_ms, source: "kaset" };
    }
  } else {
    const s = soloist.get();
    if (s.item) {
      key = s.item.uri;
      playing = s.status === "playing";
      info = { uri: s.item.uri, name: s.item.name, artist: s.item.artists.map((a) => a.name).join(", "), cover: s.item.cover, dur: s.item.durationMs, lead: s.item.artists[0]?.name, source: "spotify", ...(isOffTaste(s.contextUri ?? playedFrom(s.item.uri)) || isOffTaste(s.item.uri) ? { off: 1 as const } : {}) };
    }
  }
  if (!cur || cur.key !== key) {
    flush();
    if (info) cur = { key, play: info, started: Date.now(), acc: 0, playing, secret: isPrivate() };
    return;
  }
  if (isPrivate()) cur.secret = true; // bir kısmı bile gizliyse kaydedilmez
  // Spotify bazen şarkıyı önce adsız ve kapaksız bildirir: tam bilgi gelince kaydı tamamla
  if (info?.name && (!cur.play.name || !cur.play.artist || !cur.play.cover)) cur.play = info;
  if (cur.playing !== playing) {
    count();
    cur.playing = playing;
  }
}

export function initHistory() {
  soloist.sub(update);
  kaset.sub(update);
  player.sub(update);
  privacy.sub(update);
  window.setInterval(() => (count(), splitRepeats()), TICK_MS);
  window.addEventListener("beforeunload", flush);
}
