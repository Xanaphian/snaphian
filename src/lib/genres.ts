// Beğenilen şarkıların türleri (Spotify'daki tür düğmeleri). Spotify türü şarkıya değil sanatçıya
// yazıyor: sanatçılar 50'şer sorulur, sonuç bu bilgisayarda saklanır ve bir daha sorulmaz.
import type { Track } from "./types";
import { recentRequests, sp } from "./spotify";

/** Spotify'ın yüzlerce ince türü ("anatolian rock", "turkish trap") bu ana türlerde toplanır. */
const FAMILIES: [name: string, re: RegExp][] = [
  ["Rap", /\brap\b|hip[ -]?hop|trap|drill|grime|boom bap/],
  ["Arabesk", /arabesk|fantezi/],
  ["Halk müziği", /\bhalk\b|t[uü]rk[uü]\b|folk|özgün müzik|ozgun muzik|asik|bağlama/],
  ["Metal", /metal|djent|grindcore/],
  ["Punk", /punk|\bemo\b|hardcore(?! hip)/],
  ["Rock", /rock|grunge|shoegaze|britpop/],
  ["Indie", /indie|bedroom|dream pop/],
  ["K-pop", /k-?pop|j-?pop|k-?rap|anime/],
  ["Pop", /pop(?!ular)/],
  ["Elektronik", /electro|elektronik|house|techno|trance|\bedm\b|dance|dubstep|drum and bass|\bdnb\b|synthwave|big room|\bgarage\b(?! rock)|breakbeat|phonk/],
  ["R&B ve soul", /r&b|soul|funk|motown|disco/],
  ["Caz ve blues", /jazz|\bcaz\b|blues|bossa|swing/],
  ["Klasik", /classical|klasik|orchestra|opera|baroque|piano|composer/],
  ["Sakin", /lo-?fi|ambient|chill|downtempo|new age|sleep|acoustic/],
  ["Latin", /latin|reggaeton|salsa|bachata|flamenco|corrido|sertanejo|brazilian/],
  ["Reggae", /reggae(?!ton)|dancehall|\bska\b|dub\b/],
  ["Country", /country|americana|bluegrass/],
  ["Film ve oyun", /soundtrack|score|video game|\bost\b|musical|show tunes/],
];

export function familiesOf(genres: string[] | undefined): string[] {
  const out: string[] = [];
  for (const [name, re] of FAMILIES) if (genres?.some((g) => re.test(g.toLowerCase()))) out.push(name);
  // "k-pop" ve "synth-pop indie" gibi türler ana Pop'u da doldurmasın
  if (out.includes("K-pop") && !genres!.some((g) => /pop/i.test(g) && !/[kj]-?pop/i.test(g))) return out.filter((x) => x !== "Pop");
  return out;
}

const KEY = "dalga.genres.v1";
const MAX = 4000;
/** sanatçı kimliği → ana türleri (boş dizi: soruldu, Spotify'da türü yok) */
let map: Record<string, string[]> | null = null;
function known(): Record<string, string[]> {
  if (map) return map;
  try {
    map = JSON.parse(localStorage.getItem(KEY) ?? "{}") || {};
  } catch {
    map = {};
  }
  return map!;
}
function keep() {
  const e = Object.entries(known());
  if (e.length > MAX) map = Object.fromEntries(e.slice(-MAX));
  try {
    localStorage.setItem(KEY, JSON.stringify(map));
  } catch {}
}

/** Toplu sanatçı ucu bu uygulamaya kapalı: oturum boyunca bir daha denenmez. */
let closed = false;
let running: Promise<void> | null = null;

const idsOf = (tracks: Track[]) => [...new Set(tracks.filter((t) => t.type === "track").map((t) => t.artists[0]?.id).filter(Boolean) as string[])];

/** Listedeki sanatçıların bilinmeyen türlerini sorar. Her 50 sanatçı bir istek; bir seferde en çok 20 istek. */
export function learnGenres(tracks: Track[], onStep: () => void): Promise<void> {
  if (running) return running.then(() => learnGenres(tracks, onStep));
  const todo = idsOf(tracks).filter((id) => !(id in known()));
  if (!todo.length) return Promise.resolve();
  running = (async () => {
    for (let i = 0; !closed && i < todo.length && i < 1000; i += 50) {
      if (recentRequests(10 * 60_000) > 150) return; // kota dolmasın: kalanı sonraki açılışta
      const ids = todo.slice(i, i + 50);
      try {
        const list = await sp.artists(ids);
        for (const id of ids) known()[id] = familiesOf(list.find((a) => a.id === id)?.genres);
        keep();
        onStep();
      } catch (e) {
        const st = (e as { status?: number })?.status;
        if (st !== 403 && st !== 404 && st !== 410) return; // geçici hata: sonraki açılışta yeniden
        closed = true;
      }
    }
    if (!closed) return;
    // Toplu uç kapalıysa takip edilen ve çok dinlenen sanatçıların türleri yeter
    const [f, ...tops] = await Promise.all([
      sp.followedArtists().catch(() => []),
      ...["short_term", "medium_term", "long_term"].map((r) => sp.topArtists(r).then((p) => p.items).catch(() => [])),
    ]);
    for (const a of [f, ...tops].flat()) if (a?.id && a.genres?.length) known()[a.id] = familiesOf(a.genres);
    keep();
    onStep();
  })().finally(() => (running = null));
  return running;
}

export const inGenre = (t: Track, g: string) => !!known()[t.artists[0]?.id ?? ""]?.includes(g);

/** Türün listedeki yeri (kapak rengi hep aynı kalsın diye). */
export const familyNo = (g: string) => FAMILIES.findIndex(([n]) => n === g);

/** Çok dinlenen sanatçılardan ana türler, en çok geçenden başlayarak (istek atmaz). */
export function topFamilies(artists: { genres?: string[] }[], max: number): string[] {
  const n = new Map<string, number>();
  for (const a of artists) for (const g of familiesOf(a.genres)) n.set(g, (n.get(g) ?? 0) + 1);
  return [...n].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]).slice(0, max).map(([g]) => g);
}

/** Listedeki türler, en kalabalıktan başlayarak. Tek şarkılık türler ve listenin hepsini kapsayan tek tür gösterilmez. */
export function genreCounts(tracks: Track[]): [name: string, n: number][] {
  const n = new Map<string, number>();
  for (const t of tracks) for (const g of known()[t.artists[0]?.id ?? ""] ?? []) n.set(g, (n.get(g) ?? 0) + 1);
  const out = [...n].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]);
  return out.length === 1 && out[0][1] === tracks.length ? [] : out;
}
