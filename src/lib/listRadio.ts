// Liste ya da albüm radyosu (Spotify'daki "Çalma listesi radyosuna git"): içindeki birkaç şarkıya
// yakın, ama listede olmayan şarkılardan bir sıra.
import { playSpotify } from "./player";
import { buildRadio } from "./radio";
import { recentRequests } from "./spotify";
import type { Track } from "./types";
import { toast } from "./ui";

const SEEDS = 3;
const PER_SEED = 25;
let seq = 0;

/** Farklı sanatçılardan rastgele birkaç şarkı. */
function pickSeeds(tracks: Track[]): Track[] {
  const pool = tracks.filter((t) => t.type === "track" && t.artists[0]?.id);
  const out: Track[] = [];
  while (pool.length && out.length < SEEDS) {
    const [t] = pool.splice(Math.floor(Math.random() * pool.length), 1);
    if (!out.some((x) => x.artists[0].id === t.artists[0].id)) out.push(t);
  }
  return out;
}

/** Listeler sırayla birer şarkı verir; tekrarlar ve `not` içindekiler atılır. */
export function weave(lists: Track[][], not: Set<string>): Track[] {
  const seen = new Set(not);
  const out: Track[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++)
    for (const l of lists) if (l[i] && !seen.has(l[i].uri)) (seen.add(l[i].uri), out.push(l[i]));
  return out;
}

export async function listRadio(tracks: Track[], name: string) {
  const seeds = pickSeeds(tracks);
  if (!seeds.length) return toast("BURADA RADYO KURULACAK ŞARKI YOK", "info");
  if (recentRequests(10 * 60_000) > 150) return toast("SPOTIFY ŞU AN YOĞUN, BİRKAÇ DAKİKA SONRA YENİDEN DENE", "info");
  const mine = ++seq;
  toast("RADYO KURULUYOR…", "info");
  const lists = await Promise.all(seeds.map((s) => buildRadio(s, PER_SEED).catch(() => [] as Track[])));
  if (mine !== seq) return;
  const songs = weave(lists, new Set(tracks.map((t) => t.uri)));
  if (!songs.length) return toast("YAKIN ŞARKI BULUNAMADI", "info");
  await playSpotify({ uris: songs.map((t) => t.uri) });
  toast(`"${name.toLocaleUpperCase("tr-TR")}" RADYOSU: ${songs.length} ŞARKI`, "ok");
}
