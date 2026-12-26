import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Track } from "../lib/types";
import { Cover } from "./common";
import { Icon } from "./Icon";
import { fmtDate, fmtTime } from "../lib/format";
import { fmtPlays } from "../lib/stats";
import { useStore } from "../lib/store";
import { soloist } from "../lib/soloist";
import { player, refreshLiked, setLiked } from "../lib/player";
import { bestImage, idFromUri } from "../lib/spotify";
import { go, openMenu, type MenuItem } from "../lib/ui";
import { trackMenuItems, trackTarget } from "../lib/trackMenu";
import { settings } from "../lib/settings";
import { isHidden } from "../lib/hidden";
import { epDone, epPercent } from "../lib/episodes";
import { dragStart } from "../lib/drag";
import { copySongs } from "../lib/clipboard";
import { jump } from "../lib/jump";
import { showRow, useRowWindow } from "../lib/rowWindow";
import { pickLoop, playPickLoop, stopPickLoop } from "../lib/pickLoop";

export type SortKey = "custom" | "title" | "artist" | "album" | "added" | "duration" | "mine";
export interface ListSort {
  key: SortKey;
  desc: boolean;
  set: (key: SortKey, desc: boolean) => void;
}

/** Sütun başlığı: basınca artan, azalan, sonra yine listenin kendi sırası. "Başlık" ardından sanatçıya da geçer. */
function SortHead({ s, k, label }: { s?: ListSort; k: SortKey; label: string }) {
  if (!s) return <>{label}</>;
  const cur = s.key === k || (k === "title" && s.key === "artist");
  const next = () => {
    if (!cur) s.set(k, false);
    else if (!s.desc) s.set(s.key, true);
    else if (k === "title" && s.key === "title") s.set("artist", false);
    else s.set("custom", false);
  };
  return (
    <button class={`tl-sort ${cur ? "on" : ""}`} title="Sırala" onClick={next} onDblClick={(e) => e.stopPropagation()}>
      {cur && s.key === "artist" ? "Sanatçı" : label}
      {cur ? <span aria-label={s.desc ? "azalan" : "artan"}>{s.desc ? "▼" : "▲"}</span> : null}
    </button>
  );
}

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
  /** Sütun başlığına basınca sıralama. */
  sort?: ListSort;
  /** Şarkıyı listeye kim ekledi (ortak listelerde tarihin altında). */
  addedBy?: (t: Track) => string | undefined;
  /** Kaç kez dinlediğin; verilirse sanatçının yanında yazar. */
  mine?: Map<string, number> | null;
  /** Şarkı URI'sine göre dinlenme sayıları; albüm sütunu yokken onun yerinde gösterilir. */
  plays?: Record<string, number> | null;
}

/** Beğeni bilgisi bu boyda parçalar hâlinde istenir. */
const PAGE = 150;

export function TrackList({ tracks, onPlay, showAlbum = true, showAdded = false, showCover = true, numbered = false, onRemove, emptyText, onMove, plays, sort, addedBy, mine }: TrackListProps) {
  const nowUri = useStore(soloist, (s) => (player.get().source === "spotify" ? s.item?.uri : null));
  const playing = useStore(soloist, (s) => s.status === "playing");
  const liked = useStore(player, (s) => s.liked);
  useStore(settings, (s) => [s.hiddenTracks, s.hiddenArtists, s.noExplicit]); // gizlenince satır hemen solsun
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const tight = useStore(settings, (s) => s.trackView === "compact");
  const box = useRef<HTMLDivElement>(null);
  const win = useRowWindow(box, tracks.length);
  const winRef = useRef(win);
  winRef.current = win;
  // Seçili şarkılar döngüsü (ayarlardan açılır): satır solundaki kutularla işaretlenen şarkılar
  const pickOn = useStore(settings, (s) => s.pickLoop);
  const loopUris = useStore(pickLoop, (s) => s.uris);
  const [picks, setPicks] = useState<Set<string>>(new Set());

  // Liste sayfa sayfa uzarken seçim kalır; içeriği değişince (süzme, sıralama, silme) sıfırlanır
  const before = useRef(tracks);
  useEffect(() => {
    const b = before.current;
    before.current = tracks;
    const n = b.length;
    if (n && tracks.length > n && b[0].uri === tracks[0].uri && b[n - 1].uri === tracks[n - 1].uri) return;
    setSelected(new Set());
    // Liste kısaldıysa (arama, kaldırma) eski başlangıç satırı artık yok: Shift ile seçim olmayan satırları almasın
    setAnchor((x) => (x !== null && x >= tracks.length ? null : x));
  }, [tracks]);

  // "Çalan şarkıya git": şarkı bu listedeyse satırına kay ve seç (sayfa sayfa yüklenen listede gelene kadar bekler)
  const jumpUri = useStore(jump, (s) => s.uri);
  useEffect(() => {
    const i = jumpUri ? tracks.findIndex((t) => t.uri === jumpUri) : -1;
    if (i < 0 || !box.current) return;
    jump.set({ uri: "" });
    // Sayfanın kendi kaydırması (yeni sayfa başa döner) bittikten sonra
    window.setTimeout(() => {
      if (!box.current) return;
      showRow(box.current, winRef.current, i);
      setSelected(new Set([i]));
      setAnchor(i);
    }, 60);
  }, [jumpUri, tracks]);

  const visible = useMemo(() => tracks.slice(win.from, win.to), [tracks, win.from, win.to]);

  // Beğeniler yalnız bakılan bölüm için sorulur; hızlı kaydırırken geçilen bölümler atlanır
  const p0 = Math.floor(win.from / PAGE) * PAGE;
  const p1 = Math.ceil(win.to / PAGE) * PAGE;
  useEffect(() => {
    const ask = () => void refreshLiked(tracks.slice(p0, p1).map((t) => t.uri));
    if (!p0) return ask();
    const t = window.setTimeout(ask, 150);
    return () => clearTimeout(t);
  }, [tracks, p0, p1]);

  // işaretliler listedeki sırasıyla (listeden kalkan şarkı düşer)
  const picked = pickOn ? tracks.filter((t) => picks.has(t.uri)).map((t) => t.uri) : [];
  const pickedSet = new Set(picked);
  const loopHere = loopUris.length > 0 && loopUris.some((u) => pickedSet.has(u));
  const togglePick = (uris: string[], on?: boolean) => {
    const s = new Set(picks);
    const add = on ?? !uris.every((u) => s.has(u));
    for (const u of uris) add ? s.add(u) : s.delete(u);
    setPicks(s);
  };
  /** İşaretli bir şarkı açılınca yalnız işaretliler arasında döngü kurulur; öbürleri her zamanki gibi. */
  const playRow = (t: Track, i: number) => {
    if (picked.length && pickedSet.has(t.uri)) playPickLoop(picked, t.uri);
    else onPlay(t, i);
  };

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
    const one = list.length === 1;
    const items = trackMenuItems(list.map(trackTarget), {
      play: () => onPlay(list[0], tracks.indexOf(list[0])),
      onRemove: onRemove ? () => onRemove(list) : undefined,
    });
    // Seçili şarkılar döngüsü açıksa döngü satırları "Çal"ın hemen altına girer.
    if (pickOn) {
      const loopItems: MenuItem[] = [
        { label: uris.every((u) => pickedSet.has(u)) ? "DÖNGÜ SEÇİMİNDEN ÇIKAR" : "DÖNGÜ İÇİN SEÇ", icon: "repeat", run: () => togglePick(uris) },
        ...(!one ? [{ label: `BU ${list.length} ŞARKIYI DÖNGÜDE ÇAL`, icon: "repeat", run: () => (togglePick(uris, true), playPickLoop(uris)) }] : []),
        ...(picked.length ? [{ label: `SEÇİLİ ${picked.length} ŞARKIYI DÖNGÜDE ÇAL`, icon: "repeat", run: () => playPickLoop(picked) }] : []),
      ];
      items.splice(1, 0, ...loopItems);
    }
    openMenu(e, items);
  };

  const keydown = (e: KeyboardEvent) => {
    // Odak satırdaki bir düğmedeyse Enter yalnız o düğmeye basar
    const onButton = !!(e.target as HTMLElement).closest("button, a");
    if (e.key === "Enter" && selected.size && !onButton) {
      const i = Math.min(...selected);
      playRow(tracks[i], i);
    } else if (e.key === "Delete" && onRemove && selected.size) {
      onRemove([...selected].map((k) => tracks[k]));
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.ctrlKey && !e.metaKey && !e.altKey && tracks.length) {
      e.preventDefault();
      const cur = anchor ?? -1;
      const n = Math.max(0, Math.min(tracks.length - 1, cur + (e.key === "ArrowDown" ? 1 : -1)));
      setSelected(new Set(e.shiftKey ? [...selected, n] : [n])); // Shift ile seçim uzar
      setAnchor(n);
      // sayfada birden çok liste olabilir: yalnız bu listenin satırına kaydır
      showRow(e.currentTarget as HTMLElement, win, n);
    } else if (e.key === "a" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      setSelected(new Set(tracks.map((_, i) => i)));
    } else if ((e.key === "c" || e.key === "C") && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && selected.size) {
      e.preventDefault();
      copySongs([...selected].sort((a, b) => a - b).map((k) => tracks[k].uri));
    }
  };

  // Çok diskli albüm: her diskin başına başlık (parça parça çizilen uzun listede satır hesabını bozmasın diye yalnız kısa listede)
  const discs = numbered && win.from === 0 && win.to === tracks.length && new Set(tracks.map((t) => t.disc_number)).size > 1;
  // Dinlenme sayısı albüm sütununun yerini alır: her temadaki sütun düzeni aynı kalır.
  const playsCol = !showAlbum && !!plays && Object.keys(plays).length > 0;
  const cols = ["num", "title", showAlbum || playsCol ? "album" : "", showAdded ? "added" : "", "like", "dur"].filter(Boolean).join(" ");

  return (
    <div class={`tracklist cols-${cols.replace(/ /g, "-")} ${pickOn ? "picking" : ""} ${tight ? "tight" : ""}`} tabIndex={0} onKeyDown={keydown} ref={box}>
      {pickOn ? (
        <div class={`tl-pickbar ${loopHere ? "looping" : ""}`}>
          <span class="tl-pickinfo">
            <Icon name="repeat" size={14} />
            {loopHere
              ? `${loopUris.length} SEÇİLİ ŞARKI DÖNGÜDE`
              : picked.length
                ? `${picked.length} ŞARKI SEÇİLİ`
                : "DÖNGÜYE ALMAK İSTEDİĞİN ŞARKILARIN SOLUNDAKİ KUTUYU İŞARETLE"}
          </span>
          {picked.length ? (
            <button class="btn sm" onClick={() => playPickLoop(picked)}>
              SEÇİLENLERİ DÖNGÜDE ÇAL
            </button>
          ) : null}
          {picked.length ? (
            <button class="btn sm" onClick={() => setPicks(new Set())}>
              SEÇİMİ TEMİZLE
            </button>
          ) : null}
          {loopUris.length ? (
            <button class="btn sm" onClick={() => stopPickLoop()}>
              DÖNGÜYÜ BİTİR
            </button>
          ) : null}
        </div>
      ) : null}
      <div class="tl-head">
        {pickOn ? (
          <button
            class={`tl-pick ${picked.length && picked.length === tracks.length ? "on" : ""}`}
            title={picked.length === tracks.length ? "Hiçbirini seçme" : "Hepsini seç"}
            onClick={() => togglePick(tracks.map((t) => t.uri), picked.length !== tracks.length)}
          >
            <Icon name="check" size={11} />
          </button>
        ) : null}
        <span class="c-num">#</span>
        <span class="c-title"><SortHead s={sort} k="title" label="Başlık" /></span>
        {showAlbum ? <span class="c-album"><SortHead s={sort} k="album" label="Albüm" /></span> : playsCol ? <span class="c-album c-plays">Dinlenme</span> : null}
        {showAdded ? <span class="c-added"><SortHead s={sort} k="added" label="Eklenme tarihi" /></span> : null}
        <span class="c-like" />
        <span class="c-dur"><SortHead s={sort} k="duration" label="Süre" /></span>
      </div>
      {win.top ? <div key="gap" class="tl-gap" style={{ height: `${win.top}px` }} /> : null}
      {visible.flatMap((t, k) => {
        const i = win.from + k;
        const isNow = nowUri === t.uri;
        const img = showCover && !tight ? bestImage(t.album?.images ?? t.images, 60) : undefined;
        const disc = discs && t.disc_number !== tracks[i - 1]?.disc_number ? t.disc_number : 0;
        const who = tight ? undefined : addedBy?.(t);
        const row = (
          <div
            key={t.uri + ":" + (t.pos ?? i)}
            data-row={i}
            class={`tl-row ${pickOn && pickedSet.has(t.uri) ? "picked" : ""} ${selected.has(i) ? "sel" : ""} ${isNow ? "now" : ""} ${t.playable === false || isHidden(t) ? "dim" : ""} ${isHidden(t) ? "hid" : ""}`}
            onClick={(e) => click(e, i)}
            onDblClick={() => playRow(t, i)}
            onContextMenu={(e) => menu(e, i)}
            data-drop={onMove ? `row:${i}` : undefined}
            onPointerDown={(e) => {
              const list = (e.currentTarget as HTMLElement).parentElement!;
              dragStart(e, () => {
                // Seçili satırlardan biri tutulduysa hepsi, değilse yalnız o şarkı
                const many = selected.has(i) && selected.size > 1 ? [...selected].sort((a, b) => a - b).map((k) => tracks[k]) : [t];
                return {
                  kind: "songs",
                  label: many.length > 1 ? `${many.length} şarkı` : `${t.name} · ${t.artists[0]?.name ?? ""}`,
                  uris: many.map((x) => x.uri).filter((u) => u.startsWith("spotify:")),
                  move: onMove && many.length === 1 ? { list, from: i, to: onMove } : undefined,
                };
              });
            }}
          >
            {pickOn ? (
              <button
                class={`tl-pick ${pickedSet.has(t.uri) ? "on" : ""}`}
                title={pickedSet.has(t.uri) ? "Döngüden çıkar" : "Döngü için seç"}
                aria-pressed={pickedSet.has(t.uri)}
                onClick={(e) => {
                  e.stopPropagation();
                  togglePick([t.uri]);
                }}
                onDblClick={(e) => e.stopPropagation()}
              >
                <Icon name="check" size={11} />
              </button>
            ) : null}
            <span class="c-num">
              <span class="n">{isNow && playing ? <span class="eq-mini"><i /><i /><i /></span> : numbered ? t.track_number ?? i + 1 : i + 1}</span>
              <button
                class="row-play"
                title="Çal"
                onClick={(e) => {
                  e.stopPropagation();
                  playRow(t, i);
                }}
              >
                <Icon name="play" size={12} />
              </button>
            </span>
            <span class="c-title">
              {showCover && !tight ? <Cover src={img} size={36} label={t.name} /> : null}
              <span class="tt">
                <span class="t-name">
                  {isHidden(t) ? <Icon name="hide" size={12} class="t-hid" /> : null}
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
                  {t.type === "episode" && epPercent(t) && !epDone(t) ? <span class="resume"> · {fmtTime(t.duration_ms - t.resume_ms!)} KALDI</span> : null}
                  {mine?.get(t.uri) ? <span class="t-mine"> · {mine.get(t.uri)} kez</span> : null}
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
            {showAdded ? (
              <span class="c-added">
                {fmtDate(t.added_at)}
                {who ? <small title={`Ekleyen: ${who}`}>{who}</small> : null}
              </span>
            ) : null}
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
        if (!disc) return row;
        return [
          <div key={`disk-${disc}`} class="tl-disc">
            <Icon name="disc" size={14} /> Disk {disc}
          </div>,
          row,
        ];
      })}
      {win.bottom ? <div key="gap-end" class="tl-gap" style={{ height: `${win.bottom}px` }} /> : null}
    </div>
  );
}

export const trackIdOf = (t: Track) => idFromUri(t.uri);
