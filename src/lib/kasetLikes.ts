// Kaset (bilgisayardaki dosya) beğenileri. Spotify bu dosyaları bilmez: beğeni yalnız Naphian'ın
// ayarlarında durur, Spotify'a hiçbir şey gönderilmez. Beğenilen Şarkılar'da "Kasetlerden" bölümünde görünür.
import type { KasetLibrary } from "./kaset";
import { setSetting, settings } from "./settings";

/** Beğenilen kasetler, kaset listesi gibi açılıp çalınırken kullanılan kimlik. */
export const LIKED_TAPE = "liked";

export const isKasetUri = (uri: string | undefined | null) => !!uri?.startsWith("kaset:");
/** Kalp düğmesi bu öğede çalışır mı? */
export const canLike = (uri: string | undefined | null) => isKasetUri(uri) || !!uri?.startsWith("spotify:");

export type KasetLike = { id: string; at: number };

/** Beğenilen kasetler, son beğenilen başta. Kitaplıktan çıkan dosya listelenmez, geri eklenince beğenisi de döner. */
export function likedKasetIds(lib: KasetLibrary, likes: KasetLike[] = settings.get().kasetLiked): string[] {
  const have = new Set(lib.tracks.map((t) => t.id));
  return likes.filter((l) => have.has(l.id)).map((l) => l.id);
}

/** Bir kasetin şarkıları; null: bütün kitaplık, LIKED_TAPE: beğenilenler. */
export function tapeIds(lib: KasetLibrary, id: string | null): string[] {
  if (id === null) return lib.tracks.map((t) => t.id);
  if (id === LIKED_TAPE) return likedKasetIds(lib);
  return lib.tapes.find((t) => t.id === id)?.track_ids ?? [];
}

/** Beğen / beğeniyi kaldır. Kaldırılanları döndürür (geri alınca eski yerlerine dönsünler). */
export function setKasetLikes(ids: string[], value: boolean): KasetLike[] {
  const now = settings.get().kasetLiked;
  if (!value) {
    setSetting("kasetLiked", now.filter((l) => !ids.includes(l.id)));
    return now.filter((l) => ids.includes(l.id));
  }
  const have = new Set(now.map((l) => l.id));
  const add = ids.filter((id) => !have.has(id)).map((id) => ({ id, at: Date.now() }));
  if (add.length) setSetting("kasetLiked", [...add, ...now]);
  return [];
}

export function restoreKasetLikes(old: KasetLike[]) {
  const now = settings.get().kasetLiked;
  const back = old.filter((o) => !now.some((l) => l.id === o.id));
  setSetting("kasetLiked", [...now, ...back].sort((a, b) => b.at - a.at));
}
