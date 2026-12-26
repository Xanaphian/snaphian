// Podcast bölümleri: kaydedilenler (Spotify'daki "Bölümlerin") ve takip edilen podcastlerin yeni bölümleri.
import type { Track } from "./types";
import { likesChanged } from "./player";
import { onAccountSwitch } from "./library";
import { sp } from "./spotify";
import { stripHtml } from "./format";
import { setSetting, settings } from "./settings";
import { toast } from "./ui";

let saved: { at: number; items: Track[] } | null = null;
export async function savedEpisodes(force = false): Promise<Track[]> {
  if (!force && saved && Date.now() - saved.at < 10 * 60_000 && likesChanged() <= saved.at) return saved.items;
  const items = await sp.allSavedEpisodes();
  saved = { at: Date.now(), items };
  return items;
}

/** Yeni bölümler en çok bu kadar podcastten toplanır (podcast başına bir istek). */
const MAX_SHOWS = 20;
let fresh: { at: number; items: Track[] } | null = null;

onAccountSwitch(() => (saved = fresh = null));

/** Takip ettiğin podcastlerin son `days` gündeki bölümleri, yeniden eskiye. Yarım saat saklanır. */
export async function newEpisodes(force = false, days = 45): Promise<Track[]> {
  if (!force && fresh && Date.now() - fresh.at < 30 * 60_000) return fresh.items;
  const shows = (await sp.allSavedShows()).slice(0, MAX_SHOWS);
  const since = Date.now() - days * 86400_000;
  const out: Track[] = [];
  let k = 0;
  let failed: unknown = null;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (k < shows.length) {
        const s = shows[k++];
        const eps = await sp.showLatest(s.id).catch((e) => ((failed = e), [] as Track[]));
        for (const e of eps)
          if (Date.parse(e.release_date ?? "") >= since) out.push({ ...e, show: { id: s.id, name: s.name, uri: s.uri }, artists: [{ id: s.id, name: s.name, uri: s.uri }], images: e.images?.length ? e.images : s.images });
      }
    }),
  );
  if (!out.length && failed) throw failed;
  out.sort((a, b) => (b.release_date ?? "").localeCompare(a.release_date ?? ""));
  if (!failed) fresh = { at: Date.now(), items: out };
  return out;
}

/** Elle işaretlenen bölüm işaretine, ötekiler Spotify'ın bildiğine bakar. */
export const epDone = (e: Pick<Track, "uri" | "fully_played">) => settings.get().epMarks[e.uri] ?? !!e.fully_played;
const MAX_MARKS = 2000;
export function markEpisode(uri: string, done: boolean) {
  const { [uri]: _, ...rest } = settings.get().epMarks;
  setSetting("epMarks", Object.fromEntries([...Object.entries(rest).slice(1 - MAX_MARKS), [uri, done]]));
  toast(done ? "BÖLÜM DİNLENDİ OLARAK İŞARETLENDİ" : "BÖLÜM DİNLENMEDİ OLARAK İŞARETLENDİ", "ok");
}
/** Bölümün başlayacağı yer: dinlendiyse ya da dinlenmedi denmişse baştan. */
export const epStart = (e: Track) => (epDone(e) || e.uri in settings.get().epMarks ? 0 : e.resume_ms);

export const epPercent = (e: Track) => (e.uri in settings.get().epMarks ? 0 : e.resume_ms && e.duration_ms ? Math.min(100, (e.resume_ms / e.duration_ms) * 100) : 0);
export const epText = (e: Track) => stripHtml(e.description).slice(0, 220);
