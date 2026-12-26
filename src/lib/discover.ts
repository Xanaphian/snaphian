// Haftalık keşif ve Günün karışımı. Spotify kendi algoritmik listelerini (Discover Weekly,
// Daily Mix) uygulamalara kapattı; bu yüzden ikisi de dinlediklerinden, öneri motoruyla
// (radio.ts) burada kurulur ve dönem boyunca saklanır (hafta / gün).
import { recentRequests, sp } from "./spotify";
import { buildRadio } from "./radio";
import { history } from "./history";
import { isHidden } from "./hidden";
import { onAccountSwitch } from "./library";
import { logLine } from "./tauri";
import type { AlbumRef, Track } from "./types";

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
    if (!Array.isArray(v)) return null;
    const list = (v as Track[]).filter((t) => !isHidden(t)); // kurulduktan sonra gizlenenler
    return list.length ? list : null;
  } catch {
    return null;
  }
}
/** Hesap değişince artar: eski hesap için kurulmaya başlanan karışım yenisinde saklanmasın. */
let account = 0;
/** Bir karışımın kurulumu: istek başarısız olduysa (internet, istek sınırı) eksik liste saklanmaz. */
interface Build {
  missed: boolean;
  /** İlk hata: hiç şarkı çıkmadıysa "önce biraz dinlemen lazım" yerine bu gösterilir. */
  err?: unknown;
  account: number;
}
const start = (): Build => ({ missed: false, account });
/** Hata verirse yerine `or` kullanılır ve kurulum eksik sayılır. */
const part = <T, U>(b: Build, p: Promise<T>, or: U): Promise<T | U> =>
  p.catch((e) => {
    b.missed = true;
    b.err ??= e;
    logLine(`mix: ${e}`);
    return or;
  });

function save(prefix: string, key: string, tracks: Track[], b: Build) {
  if (b.missed || b.account !== account || !tracks.length) return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(prefix) && k !== key) localStorage.removeItem(k);
    }
    localStorage.setItem(key, JSON.stringify(tracks));
  } catch {}
}

/** Karışımlar dinlenenlerden kurulur: başka hesaba geçilince eskininkiler çıkmasın. */
onAccountSwitch(() => {
  account++;
  for (const p of ["naphian.discover.", "naphian.dailymix.", "naphian.moment.", "naphian.releases."])
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(p)) localStorage.removeItem(k);
    } catch {}
});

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
      if (!t || skip.has(t.uri) || isHidden(t)) continue;
      skip.add(t.uri);
      out.push(t);
      if (out.length >= max) break;
    }
  return out;
}

const tracksOf = (b: Build, p: Promise<{ items: (Track | null)[] }>) => part(b, p.then((x) => x.items.filter(Boolean) as Track[]), [] as Track[]);

/**
 * Haftalık keşif: bu hafta çok dinlediğin şarkılardan 3 tohumla kurulan, bilmediğin şarkılar
 * (çok dinlediklerin ve son çalınanlar çıkarılır). Her pazartesi yenilenir.
 */
export async function weeklyDiscover(fresh = false): Promise<Track[]> {
  const key = `naphian.discover.w${week()}`;
  if (!fresh) {
    const c = load(key);
    if (c) return c;
  }
  const b = start();
  const r = rng(week() * 7919 + (fresh ? Date.now() : 0));
  const [short, mid, recent] = await Promise.all([
    tracksOf(b, sp.topTracks("short_term")),
    tracksOf(b, sp.topTracks("medium_term")),
    part(b, sp.recentlyPlayed().then((x: { track: Track }[]) => x.map((i) => i.track)), [] as Track[]),
  ]);
  const known = new Set([...short, ...mid, ...recent].map((t) => t.uri));
  const seeds = pickSeeds(short.length >= 3 ? short : [...short, ...mid], 3, r);
  if (!seeds.length) throw b.err ?? new Error("Önce biraz dinlemen lazım: keşif çok dinlediklerinden kurulur.");
  const lists: Track[][] = [];
  for (const s of seeds) {
    const main = s.artists[0]?.id;
    // keşif: tohumun kendi sanatçısı yerine yakın sanatçılar öne
    const recs = await part(b, buildRadio(s, 30), [] as Track[]);
    lists.push(shuffle(recs.filter((t) => t.artists[0]?.id !== main), r));
  }
  const out = interleave(lists, known, 30);
  if (!out.length) throw b.err ?? new Error("Öneri bulunamadı");
  save("naphian.discover.", key, out, b);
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
  const b = start();
  const r = rng(day() * 104729 + (fresh ? Date.now() : 0));
  const [mid, long] = await Promise.all([tracksOf(b, sp.topTracks("medium_term")), tracksOf(b, sp.topTracks("long_term"))]);
  const pool = [...mid, ...long];
  const seeds = pickSeeds(pool, 1, r);
  if (!seeds.length) throw b.err ?? new Error("Önce biraz dinlemen lazım: karışım çok dinlediklerinden kurulur.");
  const fav = shuffle(pool, r).slice(0, 20);
  const near: Track[] = [];
  for (const s of seeds) near.push(...(await part(b, buildRadio(s, 25), [] as Track[])));
  if (!near.length) b.missed = true;
  const out = interleave([fav, shuffle(near, r)], new Set(), 40);
  save("naphian.dailymix.", key, out, b);
  return out;
}

// ---- Günün saatine göre karışım (Spotify'daki "daylist" gibi) ----

export type Moment = "sabah" | "gunduz" | "aksam" | "gece";
const MOMENTS: Record<Moment, { title: string; from: number; to: number }> = {
  sabah: { title: "Sabah karışımı", from: 5, to: 11 },
  gunduz: { title: "Gündüz karışımı", from: 11, to: 17 },
  aksam: { title: "Akşam karışımı", from: 17, to: 22 },
  gece: { title: "Gece karışımı", from: 22, to: 5 },
};
const inMoment = (m: Moment, h: number) => {
  const { from, to } = MOMENTS[m];
  return from < to ? h >= from && h < to : h >= from || h < to;
};
export const momentNow = (h = new Date().getHours()): Moment => (Object.keys(MOMENTS) as Moment[]).find((m) => inMoment(m, h))!;
export const momentTitle = () => MOMENTS[momentNow()].title;

/** Günün bu saatlerinde dinlediklerin (Naphian'daki geçmişten) ve onlara yakın şarkılar. */
export async function momentMix(fresh = false): Promise<Track[]> {
  const m = momentNow();
  // Gece karışımı gece yarısını aşar: sabaha kadar aynı karışım kalsın
  const d = day() - (new Date().getHours() < MOMENTS.sabah.from ? 1 : 0);
  const key = `naphian.moment.d${d}.${m}`;
  if (!fresh) {
    const c = load(key);
    if (c) return c;
  }
  const b = start();
  const r = rng(d * 15485863 + m.length + m.charCodeAt(0) + (fresh ? Date.now() : 0));
  const count = new Map<string, { n: number; t: Track }>();
  for (const p of history()) {
    if (p.source !== "spotify" || !p.uri.startsWith("spotify:track:") || !inMoment(m, new Date(p.at).getHours())) continue;
    const e = count.get(p.uri);
    if (e) e.n++;
    else
      count.set(p.uri, {
        n: 1,
        t: { id: p.uri.split(":")[2], uri: p.uri, name: p.name, artists: [{ id: "", name: p.artist, uri: "" }], album: p.cover ? { id: "", name: "", uri: "", images: [{ url: p.cover }] } : undefined, duration_ms: p.dur ?? p.ms, type: "track" },
      });
  }
  const top = await tracksOf(b, sp.topTracks("short_term"));
  // Geçmiş kaydı kısa bilgi tutar; şarkı çok dinlenenlerde de varsa tam bilgisini kullan
  const full = new Map(top.map((t) => [t.uri, t]));
  const mine = [...count.values()].sort((a, b) => b.n - a.n).slice(0, 25).map((e) => full.get(e.t.uri) ?? e.t);
  // Bu saatte henüz az dinleme varsa bu aralar çok dinlediklerinle tamamla
  const fav = shuffle(mine.length >= 8 ? mine : [...mine, ...shuffle(top, r).slice(0, 15 - mine.length)], r);
  if (!fav.length) throw b.err ?? new Error("Önce biraz dinlemen lazım: karışım dinlediklerinden kurulur.");
  let seed = pickSeeds(fav, 1, r)[0];
  if (!seed) seed = (await sp.track(fav[0].id).catch(() => null)) ?? pickSeeds(top, 1, r)[0];
  const near = seed ? await part(b, buildRadio(seed, 20), [] as Track[]) : [];
  const out = interleave([fav, shuffle(near, r)], new Set(), 35);
  save("naphian.moment.", key, out, b);
  return out;
}

// ---- Yeni çıkanlar ----

export function releaseAt(d?: string): number | null {
  if (!d || d.length < 10) return null;
  const t = Date.parse(d + "T12:00:00");
  return Number.isFinite(t) ? t : null;
}

/** Çok dinlediğin ve takip ettiğin sanatçıların son `days` gündeki albüm ve teklileri, yeniden eskiye. */
export async function latestReleases(days = 120, b: Build = start()): Promise<{ a: AlbumRef; at: number }[]> {
  const [top, fol] = await Promise.all([part(b, sp.topArtists("short_term").then((p) => p.items), []), part(b, sp.followedArtists(), [])]);
  const ids: string[] = [];
  for (const a of [...top, ...fol]) if (a?.id && !ids.includes(a.id)) ids.push(a.id);
  if (!ids.length) throw b.err ?? new Error("Sanatçı bilgisi alınamadı");
  const pick = ids.slice(0, 16);
  const since = Date.now() - days * 86400_000;
  const found = new Map<string, { a: AlbumRef; at: number }>();
  // aynı anda 4 istek: Spotify'ı boğmadan
  let k = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (k < pick.length) {
        const id = pick[k++];
        const pg = await part(b, sp.artistLatest(id), null);
        for (const a of pg?.items ?? []) {
          const at = a ? releaseAt(a.release_date) : null;
          if (a && at && at >= since && !found.has(a.id)) found.set(a.id, { a, at });
        }
      }
    }),
  );
  return [...found.values()].sort((x, y) => y.at - x.at).slice(0, 60);
}

/** Cuma başlayan hafta (yeni müzik cuma çıkar). */
const fridayWeek = () => Math.floor((day() - 1) / 7);

/** Yeni çıkanlar karışımı (Release Radar gibi): sevdiğin sanatçıların yeni çıkışlarından şarkılar. Her cuma yenilenir. */
export async function releaseMix(fresh = false): Promise<Track[]> {
  const key = `naphian.releases.w${fridayWeek()}`;
  if (!fresh) {
    const c = load(key);
    if (c) return c;
  }
  const b = start();
  const albums = (await latestReleases(60, b)).slice(0, 15);
  const lists: Track[][] = [];
  for (const { a } of albums) {
    // Tekliden 1, albümden 2 şarkı: tek bir albüm listeyi kaplamasın
    const al = await part(b, sp.album(a.id), null);
    if (al) lists.push(al.tracks.filter((t) => t.playable !== false).slice(0, a.album_type === "single" ? 1 : 2).map((t) => ({ ...t, album: a })));
  }
  const out = interleave(lists, new Set(), 30);
  if (!out.length) throw b.err ?? new Error("Son iki ayda sevdiğin sanatçılardan yeni çıkan yok.");
  save("naphian.releases.", key, out, b);
  return out;
}

// ---- Ana sayfadaki "Sana özel" kartları ----

export type MixId = "weekly" | "moment" | "daily" | "releases";
export interface MixInfo {
  id: MixId;
  title: () => string;
  sub: string;
  note: string;
  /** Kapağın renkleri */
  colors: [string, string];
  build: (fresh?: boolean) => Promise<Track[]>;
}
export const MIXES: MixInfo[] = [
  { id: "weekly", title: () => "Haftalık keşif", sub: "Bilmediğin ama seveceğin şarkılar", note: "Her pazartesi yenilenir", colors: ["#5b2be0", "#19c8c0"], build: weeklyDiscover },
  { id: "moment", title: momentTitle, sub: "Günün bu saatinde dinlediklerin", note: "Günde dört kez değişir", colors: ["#f2652a", "#7a2bd0"], build: momentMix },
  { id: "daily", title: () => "Günün karışımı", sub: "Sevdiklerin ve onlara yakın şarkılar", note: "Her gün yenilenir", colors: ["#0f8a5f", "#c9d63a"], build: dailyMix },
  { id: "releases", title: () => "Yeni çıkanlar", sub: "Sevdiğin sanatçıların yeni şarkıları", note: "Her cuma yenilenir", colors: ["#d81f5b", "#ffb03a"], build: releaseMix },
];
export const mixById = (id: string) => MIXES.find((m) => m.id === id) ?? MIXES[0];

/** Karışımı kurar (kurulmuşu varsa saklananı verir). Spotify istek sınırına yaklaşıldıysa beklenir. */
export function loadMix(id: MixId, fresh = false): Promise<Track[]> {
  if (fresh && recentRequests(10 * 60_000) > 150) return Promise.reject(new Error("Spotify şu an yoğun, birkaç dakika sonra yeniden dene."));
  return mixById(id).build(fresh);
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

/** Karışımın kapağı: renkli zemin üstünde dalgalar ve adı. */
export function mixCover(m: MixInfo): string {
  const [a, b] = m.colors;
  const words = m.title().split(" ");
  const mid = Math.ceil(words.length / 2);
  const lines = [words.slice(0, mid).join(" "), words.slice(mid).join(" ")];
  const waves = [0, 1, 2, 3, 4].map((i) => `<path d='M-20 ${70 + i * 22}C60 ${20 + i * 26} 110 ${140 + i * 12} 190 ${70 + i * 20}S300 ${40 + i * 24} 330 ${80 + i * 18}' stroke-opacity='${0.55 - i * 0.09}'/>`).join("");
  return (
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 300'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${a}'/><stop offset='1' stop-color='${b}'/></linearGradient></defs><rect width='300' height='300' fill='url(#g)'/><g fill='none' stroke='#fff' stroke-width='5'>${waves}</g><g fill='#fff' font-family='Segoe UI,system-ui,sans-serif' font-weight='800' font-size='40'><text x='22' y='232'>${esc(lines[0])}</text><text x='22' y='274'>${esc(lines[1])}</text></g></svg>`,
    )
  );
}
