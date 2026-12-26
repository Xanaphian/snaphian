// "Karışım kur": tür, yıl ve tanıdıklık seçerek kendi karışımını kurma. Seçim karışımın kimliğinde
// durur ("custom:Rock|1990|mix|30"), böylece sayfası geri/ileri ve yenilemeyle çalışır.
import type { Track } from "./types";
import { learnGenres, inGenre } from "./genres";
import { isHidden } from "./hidden";
import { knownLiked } from "./liked";
import { buildRadio } from "./radio";
import { recentRequests, sp } from "./spotify";

export type Known = "fav" | "mix" | "new";
export interface MixPick {
  genre: string;
  /** On yılın ilk yılı; 0: hepsi */
  decade: number;
  known: Known;
  size: number;
}
export const DECADES = [2020, 2010, 2000, 1990, 1980, 1970, 1960];

export const pickId = (p: MixPick) => `custom:${p.genre}|${p.decade}|${p.known}|${p.size}`;
export function readPick(v: string): MixPick {
  const [genre = "", d, k, n] = v.split("|");
  return { genre, decade: Number(d) || 0, known: k === "fav" || k === "new" ? k : "mix", size: Math.min(100, Math.max(10, Number(n) || 30)) };
}

/** Ana türün Spotify'daki adları (aramada tür adı birebir ister). */
const NAMES: Record<string, string[]> = {
  Rap: ["turkish hip hop", "hip hop", "rap"],
  Arabesk: ["arabesk"],
  "Halk müziği": ["turkish folk", "folk"],
  Metal: ["metal", "heavy metal"],
  Punk: ["punk", "pop punk"],
  Rock: ["rock", "anatolian rock", "alternative rock"],
  Indie: ["indie", "turkish indie"],
  "K-pop": ["k-pop"],
  Pop: ["pop", "turkish pop"],
  Elektronik: ["electronic", "house", "edm"],
  "R&B ve soul": ["r&b", "soul", "funk"],
  "Caz ve blues": ["jazz", "blues"],
  Klasik: ["classical", "classical piano"],
  Sakin: ["lo-fi", "ambient", "chillout"],
  Latin: ["latin", "reggaeton"],
  Reggae: ["reggae"],
  Country: ["country"],
  "Film ve oyun": ["soundtrack", "video game music"],
};
export const PICK_GENRES = Object.keys(NAMES);

const shuffle = <T,>(xs: T[]) => {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const yearOf = (t: Track) => Number(t.album?.release_date?.slice(0, 4)) || 0;

/** Her sanatçıdan en çok `max` şarkı; aynı ad iki kez (single ve albüm hâli) girmesin. */
function spread(list: Track[], max: number): Track[] {
  const n = new Map<string, number>();
  const seen = new Set<string>();
  return list.filter((t) => {
    const a = t.artists[0]?.name ?? "";
    const key = `${a}|${t.name.replace(/\s*[-(].*$/, "")}`.toLowerCase();
    const c = n.get(a) ?? 0;
    if (isHidden(t) || t.playable === false || c >= max || seen.has(key)) return false;
    n.set(a, c + 1);
    seen.add(key);
    return true;
  });
}

type Fail = (e: unknown) => void;
const none = (fail: Fail) => (e: unknown) => (fail(e), [] as Track[]);

async function search(p: MixPick, want: number, fail: Fail): Promise<Track[]> {
  const years = p.decade ? ` year:${p.decade}-${p.decade + 9}` : "";
  const qs = p.genre ? shuffle(NAMES[p.genre] ?? [p.genre.toLowerCase()]).map((g) => `genre:"${g}"${years}`) : [years.trim()];
  // Her istek 10 şarkı: gereken kadar, farklı sayfalardan
  const calls = Math.min(8, Math.ceil((want * 1.6) / 10));
  const pages = await Promise.all(
    Array.from({ length: calls }, (_, i) => {
      const lap = Math.floor(i / qs.length);
      return sp.search(qs[i % qs.length], ["track"], lap * 10 + Math.floor(Math.random() * 3) * 40, 10).then((r) => (r.tracks?.items ?? []) as Track[], none(fail));
    }),
  );
  return shuffle(pages.flat()).filter((t) => !p.decade || !yearOf(t) || (yearOf(t) >= p.decade && yearOf(t) < p.decade + 10));
}

/** `miss`: bir istek başarısız oldu, liste eksik olabilir (çağıran saklamasın). */
export async function buildCustom(p: MixPick, notMine: Set<string>, miss: Fail = () => {}): Promise<Track[]> {
  if (recentRequests(10 * 60_000) > 150) throw new Error("Spotify şu an yoğun, birkaç dakika sonra yeniden dene.");
  let err: unknown;
  const fail: Fail = (e) => ((err ??= e), miss(e));
  const tops = await Promise.all(["short_term", "medium_term", "long_term"].map((r) => sp.topTracks(r).then((x) => x.items.filter(Boolean) as Track[], none(fail))));
  const mine = [...new Map([...tops.flat(), ...(knownLiked() ?? [])].filter((t) => t.type === "track" && !notMine.has(t.uri)).map((t) => [t.uri, t])).values()];
  if (p.genre) await learnGenres(mine, () => {});
  const fits = (t: Track) => (!p.genre || inGenre(t, p.genre)) && (!p.decade || (yearOf(t) >= p.decade && yearOf(t) < p.decade + 10));
  const fav = spread(shuffle(mine.filter(fits)), 4);
  if (p.known === "fav") {
    if (!fav.length) throw err ?? new Error("Çok dinlediklerin arasında buna uyan şarkı yok. \"Karışık\" ya da \"Yeni\" seçmeyi dene.");
    return fav.slice(0, p.size);
  }
  const own = new Set(mine.map((t) => t.uri));
  const need = p.known === "new" ? p.size : Math.max(Math.ceil(p.size / 2), p.size - fav.length);
  let found: Track[];
  if (p.genre || p.decade) found = await search(p, need, fail);
  else {
    const seeds = shuffle(mine.filter((t) => t.artists[0]?.id)).slice(0, 2);
    found = (await Promise.all(seeds.map((s) => buildRadio(s, need).catch(none(fail))))).flat();
  }
  const fresh = spread([...new Map(shuffle(found).filter((t) => t.type === "track" && !own.has(t.uri)).map((t) => [t.uri, t])).values()], 3);
  if (p.known === "new") {
    if (!fresh.length) throw err ?? new Error("Buna uyan yeni şarkı bulunamadı. Başka bir tür ya da yıl dene.");
    return fresh.slice(0, p.size);
  }
  // Sırayla bir sevdiğin, bir yeni; biri biterse ötekiyle sürer
  const out: Track[] = [];
  for (let i = 0; out.length < p.size && (i < fav.length || i < fresh.length); i++) out.push(...[fav[i], fresh[i]].filter(Boolean));
  if (!out.length) throw err ?? new Error("Buna uyan şarkı bulunamadı. Başka bir tür ya da yıl dene.");
  return out.slice(0, p.size);
}
