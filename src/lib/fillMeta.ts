// Spotify sırası bazen yalnız şarkı adresiyle gelir (ad, sanatçı, kapak yok). Bunlar listede
// boş satır gibi görünüyordu: eksik bilgiyi şarkının kendisinden çekip tamamlar.
import { useEffect, useState } from "preact/hooks";
import { bestImage, sp } from "./spotify";
import type { NowItem } from "./soloist";

const cache = new Map<string, Partial<NowItem>>();
const pending = new Set<string>();
/** Alınamayan şarkılar: liste her çizildiğinde aynı istek yeniden atılmasın, bir dakika beklenir. */
const failedAt = new Map<string, number>();
const RETRY_MS = 60_000;
const subs = new Set<() => void>();

function want(uri: string) {
  if (cache.has(uri) || pending.has(uri) || !uri.startsWith("spotify:track:")) return;
  if (Date.now() - (failedAt.get(uri) ?? -Infinity) < RETRY_MS) return;
  pending.add(uri);
  sp.track(uri.split(":")[2])
    .then((t) => {
      if (!t) return void failedAt.set(uri, Date.now());
      failedAt.delete(uri);
      cache.set(uri, {
        name: t.name,
        artists: t.artists.map((a) => ({ name: a.name, uri: a.uri })),
        album: t.album ? { name: t.album.name, uri: t.album.uri } : undefined,
        cover: bestImage(t.album?.images, 300),
        durationMs: t.duration_ms,
      });
      subs.forEach((f) => f());
    })
    .catch(() => failedAt.set(uri, Date.now()))
    .finally(() => pending.delete(uri));
}

/** Tek şarkının eksik bilgisini getirir (önbellekli). Discord durumu için kullanılır. */
export async function fetchMeta(uri: string): Promise<Partial<NowItem> | null> {
  if (!uri.startsWith("spotify:track:")) return null;
  const hit = cache.get(uri);
  if (hit?.cover && hit.artists?.length) return hit;
  try {
    const t = await sp.track(uri.split(":")[2]);
    if (!t) return null;
    const meta: Partial<NowItem> = {
      name: t.name,
      artists: t.artists.map((a) => ({ name: a.name, uri: a.uri })),
      album: t.album ? { name: t.album.name, uri: t.album.uri } : undefined,
      cover: bestImage(t.album?.images, 300),
      durationMs: t.duration_ms,
    };
    cache.set(uri, meta);
    return meta;
  } catch {
    return null;
  }
}

export const isBare = (it: NowItem) => !it.name || (!it.artists.length && !it.cover);

/** Eksik ögeleri tamamlanmış hâliyle döndürür; bilgi gelince bileşen yeniden çizilir. */
export function useFilled<T extends { item: NowItem }>(list: T[], max = 30): T[] {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    subs.add(f);
    return () => void subs.delete(f);
  }, []);
  useEffect(() => {
    list.slice(0, max).forEach((e) => isBare(e.item) && want(e.item.uri));
  });
  return list.map((e) => {
    if (!isBare(e.item)) return e;
    const c = cache.get(e.item.uri);
    if (!c) return e;
    const item = { ...e.item, ...c, name: e.item.name || c.name || "", artists: e.item.artists.length ? e.item.artists : c.artists ?? [], cover: e.item.cover ?? c.cover };
    return { ...e, item };
  });
}

/** Çalan şarkı sanatçısız gelirse (Spotify bazen yalnız adı verir) eksikleri şarkının kendisinden tamamlar. */
export function useFilledItem(item: NowItem | null): NowItem | null {
  const [, tick] = useState(0);
  const missing = !!item && item.uri.startsWith("spotify:track:") && (!item.artists.length || !item.cover || !item.name);
  useEffect(() => {
    if (!missing || !item) return;
    const f = () => tick((n) => n + 1);
    subs.add(f);
    want(item.uri);
    return () => void subs.delete(f);
  }, [missing, item?.uri]);
  if (!missing || !item) return item;
  const c = cache.get(item.uri);
  if (!c) return item;
  return { ...item, name: item.name || c.name || "", artists: item.artists.length ? item.artists : c.artists ?? [], album: item.album ?? c.album, cover: item.cover ?? c.cover, durationMs: item.durationMs || c.durationMs || 0 };
}
