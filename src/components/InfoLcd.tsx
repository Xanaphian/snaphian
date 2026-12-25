import { useEffect, useState } from "preact/hooks";
import { api } from "../lib/spotify";
import type { NowItem } from "../lib/soloist";

interface Info {
  year?: string;
  pop?: number;
  album?: string;
  albumType?: string;
  genre?: string;
  trackNo?: number;
  total?: number;
}

const memo = new Map<string, Info>();

async function load(item: NowItem): Promise<Info> {
  const hit = memo.get(item.uri);
  if (hit) return hit;
  const id = item.uri.split(":")[2];
  const info: Info = { album: item.album?.name };
  let ok = true;
  if (item.uri.startsWith("spotify:track:") && id) {
    try {
      const t = await api<any>(`/tracks/${id}`);
      info.year = (t?.album?.release_date ?? "").slice(0, 4) || undefined;
      info.pop = typeof t?.popularity === "number" ? t.popularity : undefined;
      info.album = t?.album?.name ?? info.album;
      info.albumType = t?.album?.album_type;
      info.trackNo = t?.track_number;
      info.total = t?.album?.total_tracks;
      const aid = t?.artists?.[0]?.id;
      if (aid) {
        const a = await api<any>(`/artists/${aid}`).catch(() => ((ok = false), null));
        const g = a?.genres?.[0];
        if (g) info.genre = String(g);
      }
    } catch {
      ok = false;
      /* sessizce eksik bırak: LCD yalnız bildiğini gösterir */
    }
  }
  if (ok) memo.set(item.uri, info); // alınamadıysa şarkı yeniden çalınca bir daha denensin
  return info;
}

const up = (s: string) => s.toLocaleUpperCase("tr-TR");

/** Hi-Fi Raf: VU ibrelerinin yerine şarkının gerçek künyesini gösteren yeşil LCD. */
export function InfoLcd({ item, source }: { item: NowItem | null; source: "spotify" | "kaset" }) {
  const [info, setInfo] = useState<Info>({});
  useEffect(() => {
    let live = true;
    setInfo({ album: item?.album?.name });
    if (item) load(item).then((i) => live && setInfo(i));
    return () => {
      live = false;
    };
  }, [item?.uri]);

  const parts: string[] = [];
  if (info.album) parts.push(`ALBÜM: ${up(info.album)}`);
  if (item?.artists?.length) parts.push(`SANATÇI: ${up(item.artists.map((a) => a.name).join(", "))}`);
  if (info.genre) parts.push(`TÜR: ${up(info.genre)}`);
  if (info.trackNo) parts.push(`${info.trackNo}. ŞARKI`);
  const ticker = item ? parts.join("  ·  ") : "NAPHIAN  ·  BİR ŞARKI SEÇ";
  const kind = info.albumType === "single" ? "SINGLE" : info.albumType === "compilation" ? "DERLEME" : "ALBÜM";

  return (
    <div class="info-lcd" aria-label="Şarkı bilgisi">
      <div class="il-row">
        <span>{info.year ? `YIL ${info.year}` : source === "kaset" ? "KASET" : "YIL ----"}</span>
        <span>{info.pop !== undefined ? `POP ★${info.pop}` : ""}</span>
      </div>
      <div class="il-scroll">
        <span key={item?.uri ?? "none"}>
          ◂ {ticker} ◂&nbsp;&nbsp;&nbsp;&nbsp;◂ {ticker} ◂
        </span>
      </div>
      <div class="il-row">
        <span>{info.trackNo && info.total ? `PARÇA ${String(info.trackNo).padStart(2, "0")}/${String(info.total).padStart(2, "0")}` : source === "kaset" ? "YEREL DOSYA" : "PARÇA --/--"}</span>
        <span>{source === "kaset" ? "LINE ST" : `${info.albumType ? kind : "SPOTIFY"} ST`}</span>
      </div>
    </div>
  );
}
