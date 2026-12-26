// Podcast bölümleri: kaydedilenler (Spotify'daki "Bölümlerin") ve takip edilen podcastlerin yeni bölümleri.
import type { Track } from "./types";
import { likesChanged } from "./player";
import { onAccountSwitch } from "./library";
import { sp } from "./spotify";
import { stripHtml } from "./format";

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

export const epPercent = (e: Track) => (e.resume_ms && e.duration_ms ? Math.min(100, (e.resume_ms / e.duration_ms) * 100) : 0);
export const epText = (e: Track) => stripHtml(e.description).slice(0, 220);
