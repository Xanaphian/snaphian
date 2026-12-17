import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Track } from "../lib/types";
import { Cover } from "./common";
import { Icon } from "./Icon";
import { fmtDate, fmtTime } from "../lib/format";
import { fmtPlays } from "../lib/stats";
import { useStore } from "../lib/store";
import { soloist } from "../lib/soloist";
import { player, refreshLiked, setLiked, addToSpotifyQueue, startRadio } from "../lib/player";
import { bestImage, idFromUri, openLink } from "../lib/spotify";
import { go, openMenu, toast, ui, type MenuItem } from "../lib/ui";

export interface TrackListProps {
  tracks: Track[];
  onPlay: (track: Track, index: number) => void;
  showAlbum?: boolean;
  showAdded?: boolean;
  showCover?: boolean;
  numbered?: boolean;
  /** Kendi listende "listeden kaldır" için. */
  onRemove?: (tracks: Track[]) => void;
  emptyText?: string;
  /** Liste yeniden sıralanabilir mi (sürükle bırak). */
  onMove?: (from: number, to: number) => void;
  /** Şarkı URI'sine göre dinlenme sayıları; albüm sütunu yokken onun yerinde gösterilir. */
  plays?: Record<string, number> | null;
}

const PAGE = 150;

export function TrackList({ tracks, onPlay, showAlbum = true, showAdded = false, showCover = true, numbered = false, onRemove, emptyText, onMove, plays }: TrackListProps) {
  const nowUri = useStore(soloist, (s) => (player.get().source === "spotify" ? s.item?.uri : null));
  const playing = useStore(soloist, (s) => s.status === "playing");
  const liked = useStore(player, (s) => s.liked);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelected(new Set());
    // Açılmış satır sayısını koru: taşıma/kaldırma sonrası uzun liste 150 satıra çöküp kaydırma başa atlamasın.
    setLimit((l) => Math.max(PAGE, Math.min(l, Math.ceil(tracks.length / PAGE) * PAGE)));
  }, [tracks]);

  const visible = useMemo(() => tracks.slice(0, limit), [tracks, limit]);

  useEffect(() => {
    refreshLiked(visible.map((t) => t.uri));
  }, [visible]);

  useEffect(() => {
    if (!sentinel.current || limit >= tracks.length) return;
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) setLimit((l) => l + PAGE);
    });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [limit, tracks.length]);

  if (tracks.length === 0) return <div class="tracklist-empty">{emptyText ?? "BURADA ŞARKI YOK"}</div>;

  const click = (e: MouseEvent, i: number) => {
    if (e.shiftKey && anchor !== null) {
      const [a, b] = [Math.min(anchor, i), Math.max(anchor, i)];
      const s = new Set(selected);
      for (let k = a; k <= b; k++) s.add(k);
      setSelected(s);
    } else if (e.ctrlKey || e.metaKey) {
      const s = new Set(selected);
      s.has(i) ? s.delete(i) : s.add(i);
      setSelected(s);
      setAnchor(i);
    } else {
      setSelected(new Set([i]));
      setAnchor(i);
    }
  };

  const menu = (e: MouseEvent, i: number) => {
    let sel = selected;
    if (!sel.has(i)) {
      sel = new Set([i]);
      setSelected(sel);
      setAnchor(i);
    }
    const list = [...sel].sort((a, b) => a - b).map((k) => tracks[k]);
    const uris = list.map((t) => t.uri);
    const one = list.length === 1 ? list[0] : null;
    const allLiked = list.every((t) => liked[t.uri]);
    const items: MenuItem[] = [
      { label: one ? "ÇAL" : `${list.length} ŞARKIYI ÇAL`, run: () => onPlay(list[0], tracks.indexOf(list[0])) },
      ...(one?.type === "track" ? [{ label: "ÖNERİLEN SIRA BAŞLAT", run: () => startRadio(one) }] : []),
      { label: "SIRAYA EKLE", run: () => addToSpotifyQueue(uris) },
      { label: "LİSTEYE EKLE…", run: () => ui.set({ dialog: { kind: "addToPlaylist", uris } }) },
      { label: allLiked ? "BEĞENİLENLERDEN ÇIKAR" : "BEĞEN", run: () => setLiked(uris, !allLiked) },
      { label: "", sep: true },
    ];
    if (one?.type === "track") {
      if (one.artists[0]?.id) items.push({ label: "SANATÇIYA GİT", run: () => go({ page: "artist", id: one.artists[0].id }) });
      if (one.album?.id) items.push({ label: "ALBÜME GİT", run: () => go({ page: "album", id: one.album!.id }) });
    }
    if (one?.type === "episode" && one.show?.id) items.push({ label: "PODCAST'E GİT", run: () => go({ page: "show", id: one.show!.id }) });
    if (one) {
      items.push({
        label: "BAĞLANTIYI KOPYALA",
        run: () => navigator.clipboard.writeText(openLink(one.uri)).then(() => toast("BAĞLANTI KOPYALANDI", "ok")),
      });
    }
    if (onRemove) {
      items.push({ label: "", sep: true });
      items.push({ label: list.length > 1 ? `${list.length} ŞARKIYI LİSTEDEN KALDIR` : "LİSTEDEN KALDIR", danger: true, run: () => onRemove(list) });
    }
    openMenu(e, items);
  };

  const keydown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && selected.size) {
      const i = Math.min(...selected);
      onPlay(tracks[i], i);
    } else if (e.key === "Delete" && onRemove && selected.size) {
      onRemove([...selected].map((k) => tracks[k]));
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && tracks.length) {
      e.preventDefault();
      const cur = anchor ?? -1;
      const n = Math.max(0, Math.min(tracks.length - 1, cur + (e.key === "ArrowDown" ? 1 : -1)));
      setSelected(new Set([n]));
      setAnchor(n);
      if (n >= limit) setLimit(n + PAGE);
      // sayfada birden çok liste olabilir: yalnız bu listenin satırına kaydır
      (e.currentTarget as HTMLElement).querySelector(`[data-row="${n}"]`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "a" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      setSelected(new Set(tracks.map((_, i) => i)));
    }
  };

  // Dinlenme sayısı albüm sütununun yerini alır: her temadaki sütun düzeni aynı kalır.
  const playsCol = !showAlbum && !!plays && Object.keys(plays).length > 0;
  const cols = ["num", "title", showAlbum || playsCol ? "album" : "", showAdded ? "added" : "", "like", "dur"].filter(Boolean).join(" ");

  return (
    <div class={`tracklist cols-${cols.replace(/ /g, "-")}`} tabIndex={0} onKeyDown={keydown}>
      <div class="tl-head">
        <span class="c-num">#</span>
        <span class="c-title">Başlık</span>
        {showAlbum ? <span class="c-album">Albüm</span> : playsCol ? <span class="c-album c-plays">Dinlenme</span> : null}
        {showAdded ? <span class="c-added">Eklenme tarihi</span> : null}
        <span class="c-like" />
        <span class="c-dur">Süre</span>
      </div>
      {visible.map((t, i) => {
        const isNow = nowUri === t.uri;
        const img = showCover ? bestImage(t.album?.images ?? t.images, 60) : undefined;
        return (
          <div
            key={t.uri + ":" + (t.pos ?? i)}
            data-row={i}
            class={`tl-row ${selected.has(i) ? "sel" : ""} ${isNow ? "now" : ""} ${t.playable === false ? "dim" : ""} ${dragOver === i ? "drop" : ""}`}
            onClick={(e) => click(e, i)}
            onDblClick={() => onPlay(t, i)}
            onContextMenu={(e) => menu(e, i)}
            draggable={!!onMove}
            onDragStart={() => setDragFrom(i)}
            onDragOver={(e) => {
              if (dragFrom === null) return;
              e.preventDefault();
              setDragOver(i);
            }}
            onDragEnd={() => {
              setDragFrom(null);
              setDragOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragFrom !== null && dragFrom !== i && onMove) onMove(dragFrom, i);
              setDragFrom(null);
              setDragOver(null);
            }}
          >
            <span class="c-num">
              <span class="n">{isNow && playing ? <span class="eq-mini"><i /><i /><i /></span> : numbered ? (t as any).track_number ?? i + 1 : i + 1}</span>
              <button
                class="row-play"
                title="Çal"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlay(t, i);
                }}
              >
                <Icon name="play" size={12} />
              </button>
            </span>
            <span class="c-title">
              {showCover ? <Cover src={img} size={36} label={t.name} /> : null}
              <span class="tt">
                <span class="t-name">
                  {t.explicit ? <span class="badge">E</span> : null}
                  {t.name}
                </span>
                <span class="t-artist">
                  {t.artists.map((a, k) => (
                    <span key={a.uri || k}>
                      {k > 0 ? ", " : ""}
                      <a
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!a.id) return;
                          if (t.type === "episode") go({ page: "show", id: a.id });
                          else go({ page: "artist", id: a.id });
                        }}
                      >
                        {a.name}
                      </a>
                    </span>
                  ))}
                  {t.type === "episode" && t.resume_ms && !t.fully_played ? <span class="resume"> · {fmtTime(t.duration_ms - t.resume_ms)} KALDI</span> : null}
                </span>
              </span>
            </span>
            {showAlbum ? (
              <span class="c-album">
                {t.album ? (
                  <a
                    onClick={(e) => {
                      e.stopPropagation();
                      if (t.album!.id) go({ page: "album", id: t.album!.id });
                    }}
                  >
                    {t.album.name}
                  </a>
                ) : t.release_date ? (
                  fmtDate(t.release_date)
                ) : null}
              </span>
            ) : playsCol ? (
              <span class="c-album c-plays" title="Spotify'daki dinlenme sayısı">
                {plays![t.uri] !== undefined ? fmtPlays(plays![t.uri]) : ""}
              </span>
            ) : null}
            {showAdded ? <span class="c-added">{fmtDate(t.added_at)}</span> : null}
            <span class="c-like">
              {t.uri.startsWith("spotify:") ? (
                <button
                  class={`like ${liked[t.uri] ? "on" : ""}`}
                  title={liked[t.uri] ? "Beğenilenlerden çıkar" : "Beğen"}
                  onClick={(e) => {
                    e.stopPropagation();
                    setLiked([t.uri], !liked[t.uri]);
                  }}
                >
                  <Icon name={liked[t.uri] ? "heart" : "heartOutline"} size={14} />
                </button>
              ) : null}
            </span>
            <span class="c-dur">{fmtTime(t.duration_ms)}</span>
          </div>
        );
      })}
      {limit < tracks.length ? <div ref={sentinel} class="tl-more">YÜKLENİYOR…</div> : null}
    </div>
  );
}

export const trackIdOf = (t: Track) => idFromUri(t.uri);
