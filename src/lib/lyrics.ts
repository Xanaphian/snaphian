// Şarkı sözleri: LRCLIB (lrclib.net) açık API'si. Anahtar istemez.
import { isTauri } from "./tauri";

export interface LyricLine {
  ms: number;
  text: string;
  /** Kaynak kelime zamanı verdiyse (genişletilmiş LRC) her kelimenin başlangıcı */
  words?: number[];
}

export interface Lyrics {
  synced: LyricLine[] | null;
  plain: string | null;
  instrumental: boolean;
}

const cache = new Map<string, Promise<Lyrics | null>>();
/** Site yanıt vermezse söz ekranı "aranıyor"da kalmasın. */
const WAIT_MS = 20_000;

const WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;

/** Genişletilmiş LRC'deki <dk:sn.ss> işaretlerinden kelime başlangıçları; her kelimede yoksa kullanılmaz. */
function wordStarts(body: string, text: string): number[] | undefined {
  const out: number[] = [];
  let gap = true; // önceki parça boşlukla bitti: yeni kelime başlıyor (yoksa aynı kelimenin hecesi)
  for (const m of body.matchAll(/<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>([^<]*)/g)) {
    const starts = gap || /^\s/.test(m[4]);
    gap = /\s$/.test(m[4]) || (gap && !m[4]);
    if (!m[4].trim()) continue;
    if (/\s/.test(m[4].trim())) return undefined;
    if (starts) out.push(Number(m[1]) * 60000 + Number(m[2]) * 1000 + Number((m[3] ?? "0").padEnd(3, "0")));
  }
  return out.length && out.length === text.split(" ").length ? out : undefined;
}

export function parseLrc(lrc: string): LyricLine[] {
  const out: LyricLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (tags.length === 0) continue;
    const body = raw.replace(/\[[^\]]*\]/g, "");
    const text = body.replace(WORD_TAG, "").replace(/\s+/g, " ").trim();
    const words = tags.length === 1 ? wordStarts(body, text) : undefined;
    for (const t of tags) {
      const frac = t[3] ? Number(t[3].padEnd(3, "0").slice(0, 3)) : 0;
      out.push({ ms: Number(t[1]) * 60000 + Number(t[2]) * 1000 + frac, text, ...(words ? { words } : {}) });
    }
  }
  return out.sort((a, b) => a.ms - b.ms);
}

/** Şu anki satırın sırası (yoksa -1). */
export function lineIndex(lines: LyricLine[], ms: number): number {
  let lo = 0,
    hi = lines.length - 1,
    ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].ms <= ms + 150) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** Kelimenin söylenme ağırlığı: yaklaşık hece sayısı (ünlüler); Latin dışı yazılarda harf sayısı. */
function weight(word: string): number {
  const vowels = word.normalize("NFD").match(/[aeıioöuüy]/gi)?.length ?? 0;
  if (vowels) return vowels + 0.4;
  return /[^\u0000-\u024f]/.test(word) ? Math.max(1, word.length * 0.6) : 1;
}

/**
 * Satırdaki her kelimenin başlangıç ve bitişi (ms). LRCLIB çoğunlukla yalnız satır zamanı verir;
 * o zaman satırın süresi kelimelere hece sayısına göre dağıtılır, yani kelime zamanı tahminidir.
 * Satırdan sonra uzun bir ara varsa kelimeler bütün araya yayılmaz.
 */
export function wordSpans(lines: LyricLine[], i: number, durationMs = 0): { from: number; to: number }[] {
  const line = lines[i];
  if (!line?.text) return [];
  const words = line.text.split(/\s+/);
  const next = lines.slice(i + 1).find((l) => l.ms > line.ms)?.ms ?? Math.max(durationMs, line.ms + 1500);
  if (line.words) {
    const w = line.words;
    return w.map((from, k) => ({ from, to: Math.max(from + 80, w[k + 1] ?? Math.min(next, from + 900)) }));
  }
  const weights = words.map(weight);
  const total = weights.reduce((a, b) => a + b, 0);
  const span = Math.min((next - line.ms) * 0.94, total * 420 + 400);
  let at = line.ms;
  return weights.map((w) => {
    const from = at;
    at += (w / total) * span;
    return { from, to: at };
  });
}

function cleanTitle(t: string) {
  return t
    .replace(/\s*[-–]\s*(remaster(ed)?|live|mono|stereo|radio edit|\d{4} remaster).*$/i, "")
    .replace(/\s*\((feat|ft|with)\.? [^)]*\)/i, "")
    .trim();
}

async function fetchLyrics(title: string, artist: string, album: string, durationMs: number): Promise<Lyrics | null> {
  if (!isTauri) return demoLyrics();
  const headers = { "Lrclib-Client": "Naphian" };
  const to = (r: any): Lyrics | null =>
    r
      ? {
          synced: r.syncedLyrics ? parseLrc(r.syncedLyrics) : null,
          plain: r.plainLyrics ?? null,
          instrumental: !!r.instrumental,
        }
      : null;
  const q = new URLSearchParams({ track_name: title, artist_name: artist });
  if (album) q.set("album_name", album);
  if (durationMs) q.set("duration", String(Math.round(durationMs / 1000)));
  /** Tam eşleşen kayıtta yalnız düz metin varsa: aynı şarkının zamanlı bir kaydı aranır, yoksa bu gösterilir. */
  let plainOnly: Lyrics | null = null;
  try {
    const r = await fetch(`https://lrclib.net/api/get?${q}`, { headers, signal: AbortSignal.timeout(WAIT_MS) });
    if (r.ok) {
      const got = to(await r.json());
      if (got && (got.synced?.length || got.instrumental)) return got;
      if (got?.plain) plainOnly = got;
    }
  } catch {}
  // Tam eşleşme yoksa arama yap ve süresi en yakın olanı seç.
  try {
    const sq = new URLSearchParams({ track_name: cleanTitle(title), artist_name: artist });
    const r = await fetch(`https://lrclib.net/api/search?${sq}`, { headers, signal: AbortSignal.timeout(WAIT_MS) });
    if (!r.ok) return plainOnly;
    const list: any[] = await r.json();
    if (!Array.isArray(list) || list.length === 0) return plainOnly;
    const target = durationMs / 1000;
    list.sort((a, b) => {
      const sa = (a.syncedLyrics ? 0 : 30) + Math.abs((a.duration ?? 0) - target);
      const sb = (b.syncedLyrics ? 0 : 30) + Math.abs((b.duration ?? 0) - target);
      return sa - sb;
    });
    const best = list[0];
    const off = target ? Math.abs((best.duration ?? target) - target) : 0;
    // Zamanlar yalnız süresi neredeyse aynı olan kayıtta tutar
    if (plainOnly) return best.syncedLyrics && target && off <= 3 ? to(best) : plainOnly;
    if (off > 12) return null;
    return to(best);
  } catch {
    return plainOnly;
  }
}

export function getLyrics(title: string, artist: string, album = "", durationMs = 0): Promise<Lyrics | null> {
  const key = `${title}|${artist}|${Math.round(durationMs / 2000)}`;
  let p = cache.get(key);
  if (!p) {
    p = fetchLyrics(title, artist, album, durationMs);
    cache.set(key, p);
    p.then((v) => {
      if (!v) window.setTimeout(() => cache.delete(key), 60000);
    });
  }
  return p;
}

function demoLyrics(): Lyrics {
  const lines = [
    "Şehrin ışıkları arkada kalır",
    "Radyoda eski bir şarkı çalar",
    "Kaset döner, bant hışırdar",
    "Gece uzun, yol da uzar",
    "",
    "Dalga dalga gelir sesler",
    "Hoparlörde eski hevesler",
    "Bir frekans bulur kalbim",
    "Sabaha kadar dinlerim",
  ];
  return { synced: lines.map((text, i) => ({ ms: i * 8000, text })), plain: lines.join("\n"), instrumental: false };
}
