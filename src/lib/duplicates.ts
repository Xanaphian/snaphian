// Çalma listesindeki tekrarlar: aynı şarkının birden çok eklenmiş hali ve aynı kaydın başka albümdeki kopyası.
import type { Track } from "./types";

const plain = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
/** Aynı ad, aynı ilk sanatçı ve süre farkı en çok 2 saniye: aynı kayıt sayılır (canlı ya da remix adıyla ayrılır). */
const SAME_MS = 2000;

/** Çıkarılacak satırların sıra numaraları; her şarkının ilk geçtiği yer kalır. */
export function findDuplicates(tracks: Track[]): number[] {
  const uris = new Set<string>();
  const songs = new Map<string, number[]>();
  const out: number[] = [];
  tracks.forEach((t, i) => {
    if (!/^spotify:(track|episode):/.test(t.uri)) return; // bilgisayardaki dosya silinirse geri eklenemez
    const key = `${plain(t.name)}|${plain(t.artists[0]?.name ?? "")}`;
    const same = songs.get(key) ?? [];
    if (uris.has(t.uri) || (t.type !== "episode" && same.some((ms) => Math.abs(ms - t.duration_ms) <= SAME_MS))) return void out.push(i);
    uris.add(t.uri);
    songs.set(key, [...same, t.duration_ms]);
  });
  return out;
}
