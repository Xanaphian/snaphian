// Önerilen sıra ("radyo"): bir şarkı açılınca Spotify'daki gibi ~60 şarkılık karışık bir sıra kurar.
// Spotify 2024 sonundan beri yeni uygulamalara /recommendations ve related-artists uçlarını
// kapattı; bu yüzden açık kalan uçlardan aday topluyoruz:
//  - tohum sanatçının ve şarkıdaki diğer sanatçıların popüler şarkıları
//  - bu şarkılarda düet yaptıkları sanatçılar ("benzer sanatçı" yerine)
//  - sanatçının türleri varsa, türü en çok örtüşen sanatçılar
//  - dinleyicinin en çok dinlediklerinden yalnızca bu sanatçılara ait olanlar
//  - aday azsa bir halka dış: yakın sanatçıların düet yaptığı sanatçılar
// Bağlantısız şarkıyla doldurma yapılmaz (tür kayması olmasın).
// Asıl yol Spotify'ın kendi otomatik oynatması (player.ts); bu liste yalnız o gelmezse kurulur.
// Sonra sırayı dizer: aynı albümden iki şarkı art arda gelmez, aynı sanatçı art arda gelmez,
// tohum sanatçı sıraya yayılır.
import { recentRequests, sp } from "./spotify";
import type { Artist, Track } from "./types";
import { logLine } from "./tauri";
import { isHidden } from "./hidden";

export const RADIO_SIZE = 60;

interface Cand {
  t: Track;
  /** 0..1, yüksek = tohuma daha yakın */
  w: number;
}

const norm = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .replace(/\s*[\(\[].*?[\)\]]\s*/g, " ")
    .replace(/\s+-\s+.*$/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const songKey = (t: Track) => `${norm(t.name)}|${t.artists[0]?.id ?? ""}`;
const albumKey = (t: Track) => t.album?.id || t.album?.name || `?${t.id}`;
const artistKey = (t: Track) => t.artists[0]?.id || t.artists[0]?.name || "?";

async function safe<T>(p: Promise<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch (e) {
    logLine(`radio: ${e}`);
    return fallback;
  }
}

/** Bir sanatçının şarkıları: popülerler + (az gelirse) arama ile daha derin olanlar. */
async function artistTracks(id: string, name: string, deep: boolean): Promise<Track[]> {
  const top = await safe(sp.artistTop(id, name), [] as Track[]);
  if (!deep && top.length >= 5) return top;
  const q = `artist:"${name.replace(/"/g, "")}"`;
  const pages = await Promise.all((deep ? [0, 10] : [10]).map((off) => safe(sp.search(q, ["track"], off, 10), null as any)));
  // Arama ada göre eşleştirir: "artist:Ece" başka Ece'leri de getirir. Yalnız bu sanatçının şarkıları kalsın.
  const more = pages
    .flatMap((p) => (p?.tracks?.items ?? []) as (Track | null)[])
    .filter((t): t is Track => !!t && t.artists.some((a) => a.id === id));
  return [...top, ...more];
}

/**
 * Türü örtüşen sanatçılar: tür aramasından gelen sanatçılardan tohumla en çok türü paylaşanlar.
 * (Rastgele tür şarkıları alakasız çıkıyordu; sanatçı üzerinden gitmek daha isabetli.)
 */
export async function genreArtists(genres: string[], skip: Set<string>): Promise<Artist[]> {
  if (!genres.length) return [];
  const set = new Set(genres);
  const pages = await Promise.all(
    genres.slice(0, 2).flatMap((g) => [0].map((off) => safe(sp.search(`genre:"${g.replace(/"/g, "")}"`, ["artist"], off, 10), null as any))),
  );
  const seen = new Set<string>();
  const out: { a: Artist; score: number }[] = [];
  pages.forEach((p, pi) =>
    ((p?.artists?.items ?? []) as (Artist | null)[]).forEach((a, i) => {
      if (!a || skip.has(a.id) || seen.has(a.id)) return;
      seen.add(a.id);
      const shared = (a.genres ?? []).filter((g) => set.has(g)).length;
      if (shared === 0 || (genres.length > 1 && shared < 2 && (a.genres?.length ?? 0) > 2)) return;
      out.push({ a, score: shared * 10 - (pi % 2) * 3 - i * 0.3 });
    }),
  );
  return out.sort((x, y) => y.score - x.score).map((x) => x.a);
}

/** Tohum şarkıdan aday havuzu toplar. */
async function collect(seed: Track, spotifyPicks: Track[]): Promise<Cand[]> {
  const seedArtists = seed.artists.filter((a) => a.id).slice(0, 3);
  const main = seedArtists[0];
  if (!main) return [];
  const seedIds = new Set(seedArtists.map((a) => a.id));

  // Spotify kotayı istek sayısıyla ölçüyor ve dolunca saatlerce kilitliyor: son 10 dakikada
  // çok istek gittiyse (art arda şarkı açılışı) sıra daha az istekle, yalnız temel kaynaklardan kurulur.
  const busy = recentRequests(10 * 60_000) > 120;
  const [mainInfo, mainTracks, coTracks, topShort, topMid, topArtists, recent] = await Promise.all([
    safe(sp.artist(main.id), null as Artist | null),
    artistTracks(main.id, main.name, true),
    busy ? Promise.resolve([] as Track[]) : Promise.all(seedArtists.slice(1, 3).map((a) => artistTracks(a.id, a.name, false))).then((x) => x.flat()),
    // Kişisel listeler 30 dk önbellekte, son çalınanlar 10 dk: art arda kurulan sıralar yeniden sormaz.
    busy ? Promise.resolve([] as Track[]) : safe(sp.topTracks("short_term").then((p) => p.items.filter(Boolean) as Track[]), [] as Track[]),
    busy ? Promise.resolve([] as Track[]) : safe(sp.topTracks("medium_term").then((p) => p.items.filter(Boolean) as Track[]), [] as Track[]),
    busy ? Promise.resolve([] as Artist[]) : safe(sp.topArtists("medium_term").then((p) => p.items.filter(Boolean) as Artist[]), [] as Artist[]),
    busy ? Promise.resolve([] as Track[]) : safe(sp.recentlyPlayed(10 * 60_000).then((r: any[]) => r.map((x) => x.track as Track)), [] as Track[]),
  ]);

  const genres = (mainInfo?.genres ?? []).slice(0, 3);
  const genreSet = new Set(genres);

  // "Benzer sanatçı" yerine: tohum sanatçıyla aynı şarkıda geçen sanatçılar.
  const collab = new Map<string, { id: string; name: string; n: number }>();
  for (const t of [...mainTracks, ...coTracks]) {
    for (const a of t.artists) {
      if (!a.id || seedIds.has(a.id)) continue;
      const c = collab.get(a.id) ?? { id: a.id, name: a.name, n: 0 };
      c.n++;
      collab.set(a.id, c);
    }
  }
  // Dinleyicinin sevdiği, türü örtüşen sanatçılar.
  const genreFriends = topArtists.filter((a) => !seedIds.has(a.id) && a.genres?.some((g) => genreSet.has(g)));
  const collabTop = [...collab.values()].sort((a, b) => b.n - a.n).slice(0, 6);
  const skip = new Set([...seedIds, ...collab.keys()]);
  const gArtists = busy ? [] : await safe(genreArtists(genres, skip), [] as Artist[]);
  // Spotify'ın kendi otomatik oynatmasının seçtiği sanatçılar en isabetli "benzer sanatçı".
  const pickArtists = new Map<string, { id: string; name: string; n: number }>();
  for (const t of spotifyPicks) for (const a of t.artists) if (a.id && !seedIds.has(a.id) && !pickArtists.has(a.id)) pickArtists.set(a.id, { id: a.id, name: a.name, n: 0 });
  const relatedArtists = [
    ...[...pickArtists.values()].slice(0, 8),
    ...collabTop,
    ...genreFriends.map((a) => ({ id: a.id, name: a.name, n: 0 })),
    ...gArtists.slice(0, 6).map((a) => ({ id: a.id, name: a.name, n: 0 })),
  ];
  const seenRel = new Set<string>();
  const rel = relatedArtists.filter((a) => (seenRel.has(a.id) ? false : (seenRel.add(a.id), true))).slice(0, busy ? 4 : 7);

  const relTracks = await Promise.all(rel.map((a) => artistTracks(a.id, a.name, false).then((ts) => ts.slice(0, 6)))).then((x) => x.flat());

  const relIds = new Set(rel.map((a) => a.id));
  const friendIds = new Set(genreFriends.map((a) => a.id));

  // Aday az kaldıysa (ör. klasik müzik: az düet, tür bilgisi yok) bir halka daha dış:
  // yakın sanatçıların şarkılarında geçen sanatçılar. Yine yalnız bağlantılı sanatçılar.
  let ring2: Track[] = [];
  const near = new Set([...seedIds, ...relIds]);
  const roughCount = spotifyPicks.length + mainTracks.length + coTracks.length + relTracks.length;
  if (!busy && roughCount < RADIO_SIZE * 1.5) {
    const c2 = new Map<string, { id: string; name: string; n: number }>();
    for (const t of relTracks)
      for (const a of t.artists) {
        if (!a.id || near.has(a.id)) continue;
        const c = c2.get(a.id) ?? { id: a.id, name: a.name, n: 0 };
        c.n++;
        c2.set(a.id, c);
      }
    const ring = [...c2.values()].sort((a, b) => b.n - a.n).slice(0, 3);
    ring2 = await Promise.all(ring.map((a) => artistTracks(a.id, a.name, false).then((ts) => ts.slice(0, 4)))).then((x) => x.flat());
    ring.forEach((a) => near.add(a.id));
  }

  // Kişisel listelerden (en çok dinlenenler, son çalınanlar) YALNIZ tohuma yakın sanatçıların
  // şarkıları. Eskiden 60'a tamamlamak için dinleyicinin bütün listesi sona ekleniyordu;
  // klasik bir şarkıdan sonra Türkçe pop gelmesinin sebebi buydu. Artık dolgu yok: liste kısa
  // kalırsa sıra bitince Spotify'ın kendi otomatik oynatması aynı havada sürdürür.
  const personal = [...topShort, ...topMid, ...recent];
  const personalNear = personal.filter((t) => t.artists.some((a) => near.has(a.id) || friendIds.has(a.id)));

  const out: Cand[] = [];
  const add = (list: Track[], w: number) => {
    for (const t of list) if (t && t.type === "track" && t.playable !== false && !isHidden(t)) out.push({ t, w: w + Math.random() * 0.15 });
  };
  add(spotifyPicks, 1.3);
  add(mainTracks, 1);
  add(coTracks, 0.9);
  add(relTracks, 0.8);
  add(personalNear, 0.75);
  add(ring2, 0.6);
  return out;
}

/**
 * Adaylardan sırayı dizer. Kurallar:
 * - aynı şarkı (aynı ad + sanatçı, remaster/live dahil) bir kez
 * - aynı albümden iki şarkı art arda gelmez, mümkünse son 4 şarkıda tekrar etmez
 * - aynı sanatçı art arda gelmez; tohum sanatçı ~her 4-5 şarkıda bir
 * - sanatçı başına sınır (tohum 14, diğerleri 4)
 */
export function arrange(seed: Track, cands: Cand[], size = RADIO_SIZE, caps = { seed: 20, other: 5 }): Track[] {
  const seen = new Set<string>([songKey(seed), seed.id]);
  const perArtist = new Map<string, number>();
  const pool: Cand[] = [];
  const seedArtist = artistKey(seed);
  for (const c of cands.sort((a, b) => b.w - a.w)) {
    const k = songKey(c.t);
    if (seen.has(k) || seen.has(c.t.id)) continue;
    const ak = artistKey(c.t);
    const cap = ak === seedArtist ? caps.seed : caps.other;
    const n = perArtist.get(ak) ?? 0;
    if (n >= cap) continue;
    perArtist.set(ak, n + 1);
    seen.add(k);
    seen.add(c.t.id);
    pool.push(c);
  }

  const out: Track[] = [];
  const recentAlbums: string[] = [albumKey(seed)];
  const recentArtists: string[] = [seedArtist];
  let sinceSeed = 0;
  while (out.length < size && pool.length) {
    let best = -1;
    let bestScore = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const t = pool[i].t;
      const al = albumKey(t);
      const ar = artistKey(t);
      if (al === recentAlbums[0]) continue; // kesin kural: aynı albüm art arda yok
      let s = pool[i].w;
      if (ar === recentArtists[0]) s -= 3;
      const ai = recentAlbums.indexOf(al);
      if (ai > 0 && ai < 4) s -= 1.2 - ai * 0.2;
      const ri = recentArtists.indexOf(ar);
      if (ri > 0 && ri < 3) s -= 0.6;
      // tohum sanatçıyı yay: araya 3-4 şarkı girince öne çıkar
      if (ar === seedArtist) s += sinceSeed >= 4 ? 0.8 : sinceSeed < 2 ? -0.8 : 0;
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    }
    if (best < 0) break; // kalanların hepsi bir önceki albümden
    const [c] = pool.splice(best, 1);
    out.push(c.t);
    recentAlbums.unshift(albumKey(c.t));
    recentArtists.unshift(artistKey(c.t));
    recentAlbums.length = Math.min(recentAlbums.length, 6);
    recentArtists.length = Math.min(recentArtists.length, 6);
    sinceSeed = artistKey(c.t) === seedArtist ? 0 : sinceSeed + 1;
  }
  return out;
}

/**
 * Tohum şarkıdan sonra gelecek önerilen şarkılar (tohum dahil değil).
 * Yalnız tohumla bağlantılı adaylardan kurulur; yeterli aday yoksa liste `size`'dan kısa olabilir.
 */
export async function buildRadio(seed: Track, size = RADIO_SIZE, spotifyPicks: Track[] = []): Promise<Track[]> {
  const cands = await collect(seed, spotifyPicks);
  // Az aday çıkarsa sanatçı sınırlarını gevşetip yeniden diz (havuz yine yalnız yakın sanatçılar).
  let out = arrange(seed, cands.slice(), size);
  if (out.length < size) out = arrange(seed, cands.slice(), size, { seed: 30, other: 10 });
  if (out.length < size) out = arrange(seed, cands.slice(), size, { seed: 60, other: 60 });
  return out;
}
