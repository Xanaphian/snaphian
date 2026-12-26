// Dinlenme sayıları ve aylık dinleyiciler (Rust tarafı: src-tauri/src/stats.rs).
// Spotify'ın açık Web API'si bunları vermiyor; Spotify'ın kendi uygulamalarının kullandığı uç,
// gömülü librespot motorundaki oturumla sorulur. Oturum yoksa (Soloist seçili, motor kapalı
// ya da giriş yapılmamış) null döner ve ekranlar dinlenme sütununu göstermez.
import { stripHtml } from "./format";
import type { Artist, Track } from "./types";
import { invoke, logLine } from "./tauri";
import { idFromUri } from "./spotify";

export interface ArtistStats {
  monthlyListeners?: number;
  followers?: number;
  /** Spotify'daki "Popüler" sırası, dinlenme sayısıyla */
  top: Track[];
  plays: Record<string, number>;
  /** Spotify'daki "Hayranları bunları da seviyor" */
  related: Artist[];
  /** Kısa yaşam öyküsü (düz yazı) */
  bio?: string;
}

const TTL = 10 * 60 * 1000;
const artistCache = new Map<string, { at: number; p: Promise<ArtistStats | null> }>();
const albumCache = new Map<string, { at: number; p: Promise<Record<string, number> | null> }>();
let lastErr = "";

async function query(op: string, variables: Record<string, unknown>): Promise<any | null> {
  try {
    return await invoke<any>("spotify_stats", { op, variables });
  } catch (e) {
    const msg = String(e);
    // "oturum yok" olağan durum; diğer hatalar bir kez günlüğe
    if (!msg.includes("stats_no_session") && msg !== lastErr) logLine(`dinlenme sayıları: ${msg}`);
    lastErr = msg;
    return null;
  }
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

function toTrack(raw: any): Track | null {
  const t = raw?.track;
  if (!t?.uri?.startsWith("spotify:track:")) return null;
  const album = t.albumOfTrack;
  return {
    id: t.id ?? idFromUri(t.uri),
    uri: t.uri,
    name: t.name ?? "",
    artists: (t.artists?.items ?? []).map((a: any) => ({ id: a?.uri ? idFromUri(a.uri) : "", name: a?.profile?.name ?? "", uri: a?.uri ?? "" })),
    album: album?.uri
      ? { id: idFromUri(album.uri), uri: album.uri, name: album.name ?? "", images: (album.coverArt?.sources ?? []).map((s: any) => ({ url: s.url, width: s.width ?? null, height: s.height ?? null })) }
      : undefined,
    duration_ms: t.duration?.totalMilliseconds ?? 0,
    explicit: t.contentRating?.label === "EXPLICIT",
    type: "track",
    playable: t.playability?.playable !== false,
  };
}

/** Sanatçının aylık dinleyicisi, takipçisi ve popüler şarkılarının dinlenme sayıları. */
export function artistStats(id: string): Promise<ArtistStats | null> {
  const hit = artistCache.get(id);
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  const p = query("queryArtistOverview", { uri: `spotify:artist:${id}`, locale: "", preReleaseV2: false, includeMusicVideoPreviews: false }).then((d) => {
    const a = d?.artistUnion;
    if (!a || a.__typename === "NotFound") return null;
    const items: any[] = a.discography?.topTracks?.items ?? [];
    const plays: Record<string, number> = {};
    const top: Track[] = [];
    for (const it of items) {
      const t = toTrack(it);
      if (!t) continue;
      top.push(t);
      const n = num(it.track?.playcount);
      if (n !== undefined) plays[t.uri] = n;
    }
    const related = ((a.relatedContent?.relatedArtists?.items ?? []) as any[])
      .filter((x) => x?.uri && x.profile?.name)
      .map((x): Artist => ({ id: idFromUri(x.uri), uri: x.uri, name: x.profile.name, images: (x.visuals?.avatarImage?.sources ?? []).map((s: any) => ({ url: s.url, width: s.width ?? null, height: s.height ?? null })) }));
    return { monthlyListeners: num(a.stats?.monthlyListeners), followers: num(a.stats?.followers), top, plays, related, bio: stripHtml(a.profile?.biography?.text ?? "").trim() || undefined };
  });
  artistCache.set(id, { at: Date.now(), p });
  p.then((r) => r || artistCache.delete(id));
  return p;
}

/** Albümdeki şarkıların dinlenme sayıları (şarkı URI'sine göre). */
export function albumPlays(id: string): Promise<Record<string, number> | null> {
  const hit = albumCache.get(id);
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  const p = (async () => {
    const plays: Record<string, number> = {};
    for (let offset = 0; offset < 1000; offset += 50) {
      const d = await query("getAlbum", { uri: `spotify:album:${id}`, locale: "", offset, limit: 50 });
      const tr = d?.albumUnion?.tracksV2;
      if (!tr) return offset ? plays : null;
      for (const it of tr.items ?? []) {
        const n = num(it?.track?.playcount);
        if (it?.track?.uri && n !== undefined) plays[it.track.uri] = n;
      }
      if (!tr.items?.length || offset + 50 >= (tr.totalCount ?? 0)) break;
    }
    return Object.keys(plays).length ? plays : null;
  })();
  albumCache.set(id, { at: Date.now(), p });
  p.then((r) => r || albumCache.delete(id));
  return p;
}

/** 45376026 → "45.376.026" */
export const fmtPlays = (n: number) => n.toLocaleString("tr-TR");
