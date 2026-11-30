// Haftalık keşif ve Günün karışımı. Spotify kendi algoritmik listelerini (Discover Weekly,
// Daily Mix) uygulamalara kapattı; bu yüzden ikisi de dinlediklerinden, öneri motoruyla
// (radio.ts) burada kurulur ve dönem boyunca saklanır (hafta / gün).
import { sp } from "./spotify";
import { buildRadio } from "./radio";
import type { Track } from "./types";

const day = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400_000);
/** Pazartesi başlayan hafta numarası (1970-01-05 bir pazartesi). */
const week = () => Math.floor((day() - 4) / 7);

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(xs: T[], r: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function load(key: string): Track[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    return Array.isArray(v) && v.length ? v : null;
  } catch {
    return null;
  }
}
function save(prefix: string, key: string, tracks: Track[]) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(prefix) && k !== key) localStorage.removeItem(k);
    }
    localStorage.setItem(key, JSON.stringify(tracks));
  } catch {}
}

/** Tohumlar: farklı sanatçılardan, döneme göre değişen şarkılar. */
function pickSeeds(pool: Track[], n: number, r: () => number): Track[] {
  const out: Track[] = [];
  const artists = new Set<string>();
  for (const t of shuffle(pool, r)) {
    const a = t.artists[0]?.id;
    if (!a || artists.has(a)) continue;
    artists.add(a);
    out.push(t);
    if (out.length >= n) break;
  }
  return out;
}

/** Listeleri sırayla birer birer karıştırır, aynı şarkıyı bir kez alır. */
function interleave(lists: Track[][], skip: Set<string>, max: number): Track[] {
  const out: Track[] = [];
  for (let i = 0; out.length < max && lists.some((l) => i < l.length); i++)
    for (const l of lists) {
      const t = l[i];
      if (!t || skip.has(t.uri)) continue;
      skip.add(t.uri);
      out.push(t);
      if (out.length >= max) break;
    }
  return out;
}

const tracksOf = (p: Promise<{ items: (Track | null)[] }>) => p.then((x) => x.items.filter(Boolean) as Track[]).catch(() => [] as Track[]);

/**
 * Haftalık keşif: bu hafta çok dinlediğin şarkılardan 4 tohumla kurulan, bilmediğin şarkılar
 * (çok dinlediklerin ve son çalınanlar çıkarılır). Her pazartesi yenilenir.
 */
export async function weeklyDiscover(fresh = false): Promise<Track[]> {
  const key = `naphian.discover.w${week()}`;
  if (!fresh) {
    const c = load(key);
    if (c) return c;
  }
  const r = rng(week() * 7919 + (fresh ? Date.now() : 0));
  const [short, mid, recent] = await Promise.all([
    tracksOf(sp.topTracks("short_term")),
    tracksOf(sp.topTracks("medium_term")),
    sp.recentlyPlayed().then((x: { track: Track }[]) => x.map((i) => i.track)).catch(() => [] as Track[]),
  ]);
  const known = new Set([...short, ...mid, ...recent].map((t) => t.uri));
  const seeds = pickSeeds(short.length >= 4 ? short : [...short, ...mid], 4, r);
  if (!seeds.length) throw new Error("Önce biraz dinlemen lazım: keşif çok dinlediklerinden kurulur.");
  const lists: Track[][] = [];
  for (const s of seeds) {
    const main = s.artists[0]?.id;
    // keşif: tohumun kendi sanatçısı yerine yakın sanatçılar öne
    const recs = await buildRadio(s, 30).catch(() => [] as Track[]);
    lists.push(shuffle(recs.filter((t) => t.artists[0]?.id !== main), r));
  }
  const out = interleave(lists, known, 30);
  if (!out.length) throw new Error("Öneri bulunamadı");
  save("naphian.discover.", key, out);
  return out;
}

/**
 * Günün karışımı: sevdiğin şarkılarla onlara yakın yeni şarkılar yarı yarıya. Her gün yenilenir.
 */
export async function dailyMix(fresh = false): Promise<Track[]> {
  const key = `naphian.dailymix.d${day()}`;
  if (!fresh) {
    const c = load(key);
    if (c) return c;
  }
  const r = rng(day() * 104729 + (fresh ? Date.now() : 0));
  const [mid, long] = await Promise.all([tracksOf(sp.topTracks("medium_term")), tracksOf(sp.topTracks("long_term"))]);
  const pool = [...mid, ...long];
  const seeds = pickSeeds(pool, 2, r);
  if (!seeds.length) throw new Error("Önce biraz dinlemen lazım: karışım çok dinlediklerinden kurulur.");
  const fav = shuffle(pool, r).slice(0, 20);
  const near: Track[] = [];
  for (const s of seeds) near.push(...(await buildRadio(s, 15).catch(() => [] as Track[])));
  const out = interleave([fav, shuffle(near, r)], new Set(), 40);
  save("naphian.dailymix.", key, out);
  return out;
}
