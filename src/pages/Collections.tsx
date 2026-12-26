// Liste, albüm, sanatçı, beğenilenler ve podcast sayfaları.
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { bestImage, clearApiCache, openLink, recentRequests, sp } from "../lib/spotify";
import type { AlbumRef, Artist, Playlist, Track } from "../lib/types";
import { Card, Cover, Empty, ErrorBox, Shelf, Skeleton, useAsync } from "../components/common";
import { TrackList, type ListSort, type SortKey } from "../components/TrackList";
import { PlaylistRecs } from "../components/PlaylistRecs";
import { albumPlays, artistStats, fmtPlays } from "../lib/stats";
import { Icon } from "../components/Icon";
import { askConfirm, go, openMenu, toast, toastError, ui } from "../lib/ui";
import { likesChanged, player, playSpotify, refreshLiked, setLiked, addToSpotifyQueue, startRadio } from "../lib/player";
import { createStore, useStore } from "../lib/store";
import { isOwn, library, listEdits, loadLibrary, noteListEdit, onAccountSwitch } from "../lib/library";
import { moveToFolderMenu, togglePin } from "../lib/folders";
import { hideArtist, isArtistHidden, showArtist } from "../lib/hidden";
import { setSetting, settings } from "../lib/settings";
import { cachedTracks, learnFromQueue, learnOrPlay, silentLearn, type Learned } from "../lib/contextTracks";
import { soloist } from "../lib/soloist";
import { allLiked, keepLiked, knownLiked } from "../lib/liked";
import { songsIn } from "../lib/clipboard";
import { listRadio } from "../lib/listRadio";
import { findDuplicates } from "../lib/duplicates";
import { addToList } from "../lib/playlistAdd";
import { shareItem } from "../lib/collectionMenu";
import { tasteItem } from "../lib/taste";
import { history } from "../lib/history";
import { playCounts } from "../lib/recap";
import { coverItems } from "../lib/playlistCover";
import { playlistOps } from "../lib/playlistOps";
import { profileInfo } from "../lib/profiles";
import { releaseAt } from "../lib/discover";
import { genreArtists } from "../lib/radio";
import { EpisodeRow } from "./Episodes";
import { genreCounts, inGenre, learnGenres } from "../lib/genres";
import { fmtDate, fmtTotal, plural, stripHtml, upper, year } from "../lib/format";

export function Header({
  img,
  kind,
  title,
  meta,
  desc,
  round,
  liked,
  plain,
  onCover,
  children,
}: {
  img?: string;
  kind: string;
  title: string;
  meta?: ComponentChildren;
  desc?: string;
  round?: boolean;
  liked?: boolean;
  /** Arkadaki renkli geçiş olmadan, temanın düz panel zemini (profil, sanatçı) */
  plain?: boolean;
  /** Kapağa basınca (kendi listende kapağı değiştir) */
  onCover?: (e: MouseEvent) => void;
  children?: ComponentChildren;
}) {
  return (
    <header class={`col-head ${liked ? "liked" : ""} ${plain ? "plain" : ""}`}>
      {liked ? (
        <div class="col-cover liked-cover">
          <Icon name="heart" size={64} />
        </div>
      ) : onCover ? (
        <button class="cover-edit" title="Kapağı değiştir" onClick={onCover}>
          <Cover src={img} size={180} label={title} class="col-cover" />
          <span>
            <Icon name="image" size={28} /> Kapağı değiştir
          </span>
        </button>
      ) : (
        <Cover src={img} size={180} round={round} label={title} class="col-cover" />
      )}
      <div class="col-info">
        <div class="col-kind">{kind}</div>
        <h1 class={`col-title ${title.length > 28 ? "long" : ""}`}>{title}</h1>
        {desc ? <div class="col-desc">{desc}</div> : null}
        {meta ? <div class="col-meta">{meta}</div> : null}
        <div class="col-actions">{children}</div>
      </div>
    </header>
  );
}

const SORTS: [SortKey, string][] = [
  ["custom", "ÖZEL SIRA"],
  ["title", "BAŞLIK"],
  ["artist", "SANATÇI"],
  ["album", "ALBÜM"],
  ["added", "EKLENME TARİHİ"],
  ["duration", "SÜRE"],
  ["mine", "EN ÇOK DİNLEDİĞİM"],
];

const SORT_KEY = "dalga.listSort.v1";
type Saved = Record<string, [SortKey, boolean]>;
const readSorts = (): Saved => {
  try {
    return JSON.parse(localStorage.getItem(SORT_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
};

/** Listede arama ve sıralama. Sıralama liste başına hatırlanır (`key`: listenin kimliği). */
function useFilterSort(tracks: Track[], key: string) {
  const [filter, setFilter] = useState("");
  const [[sort, desc], setOrder] = useState<[SortKey, boolean]>(() => readSorts()[key] ?? ["custom", false]);
  useEffect(() => {
    setFilter("");
    setOrder(readSorts()[key] ?? ["custom", false]);
  }, [key]);
  const save = (s: SortKey, d: boolean) => {
    setOrder([s, d]);
    const { [key]: _, ...rest } = readSorts();
    // Varsayılan sıra saklanmaz; en çok 200 liste
    const next = s === "custom" && !d ? rest : { ...Object.fromEntries(Object.entries(rest).slice(-199)), [key]: [s, d] };
    try {
      localStorage.setItem(SORT_KEY, JSON.stringify(next));
    } catch {}
  };
  const mine = useMemo(() => (sort === "mine" ? playCounts(history()) : null), [sort, tracks]);
  const list = useMemo(() => {
    const n = filter.trim().toLocaleLowerCase("tr-TR");
    let out = n
      ? tracks.filter((t) => `${t.name} ${t.artists.map((a) => a.name).join(" ")} ${t.album?.name ?? ""}`.toLocaleLowerCase("tr-TR").includes(n))
      : tracks;
    if (sort !== "custom") {
      const key = (t: Track): string | number =>
        sort === "mine" ? -(mine!.get(t.uri) ?? 0) : sort === "title" ? t.name : sort === "artist" ? t.artists[0]?.name ?? "" : sort === "album" ? t.album?.name ?? "" : sort === "added" ? t.added_at ?? "" : t.duration_ms;
      out = [...out].sort((a, b) => {
        const ka = key(a),
          kb = key(b);
        const r = typeof ka === "number" ? ka - (kb as number) : String(ka).localeCompare(String(kb), "tr");
        return desc ? -r : r;
      });
    } else if (desc) out = [...out].reverse();
    return out;
  }, [tracks, filter, sort, desc, mine]);
  const tight = useStore(settings, (s) => s.trackView === "compact");
  const controls = (
    <div class="list-tools">
      <input class="input sm" placeholder="Listede ara…" value={filter} onInput={(e) => setFilter((e.target as HTMLInputElement).value)} />
      <select class="input sm" value={sort} onChange={(e) => save((e.target as HTMLSelectElement).value as SortKey, desc)}>
        {SORTS.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      <button class="icon-btn" title={desc ? "Azalan" : "Artan"} onClick={() => save(sort, !desc)}>
        {desc ? "↓" : "↑"}
      </button>
      <button class={`icon-btn ${tight ? "lit" : ""}`} aria-pressed={tight} title={tight ? "Kapaklı liste" : "Sık liste: kapaksız, tek satır"} onClick={() => setSetting("trackView", tight ? "list" : "compact")}>
        <Icon name="rows" size={14} />
      </button>
    </div>
  );
  const heads: ListSort = { key: sort, desc, set: save };
  return { list, controls, heads, mine, sorted: sort !== "custom" || desc || !!filter.trim() };
}

function PlayButtons({ onPlay, onShuffle }: { onPlay: () => void; onShuffle?: () => void }) {
  return (
    <>
      <button class="btn primary big" onClick={onPlay}>
        <Icon name="play" /> Çal
      </button>
      {onShuffle ? (
        <button class="btn" onClick={onShuffle} title="Karışık çal">
          <Icon name="shuffle" /> Karışık
        </button>
      ) : null}
    </>
  );
}

function SaveButton({ uri }: { uri: string }) {
  const liked = useStore(player, (s) => s.liked[uri]);
  useEffect(() => {
    refreshLiked([uri]);
  }, [uri]);
  return (
    <button class={`btn ${liked ? "lit" : ""}`} onClick={() => setLiked([uri], !liked)} title={liked ? "Kitaplıktan çıkar" : "Kitaplığa ekle"}>
      <Icon name={liked ? "heart" : "heartOutline"} /> {liked ? "Kitaplıkta" : "Kaydet"}
    </button>
  );
}

function shuffled<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

/** Listeye birden çok kişi şarkı eklediyse ekleyenin adını veren işlev. Adı bilinmeyenler bir kez sorulur. */
function useAdders(tracks: Track[] | null, pl: Playlist | null | undefined) {
  const me = useStore(library, (s) => s.me);
  const [names, setNames] = useState<Record<string, string>>({});
  const ids = useMemo(() => [...new Set((tracks ?? []).map((t) => t.added_by).filter((x): x is string => !!x))], [tracks]);
  const key = ids.length > 1 ? ids.join() : "";
  useEffect(() => {
    if (!key) return;
    let live = true;
    for (const u of key.split(",").slice(0, 12)) {
      if (u === me?.id || u === pl?.owner.id) continue;
      profileInfo(u).then((p) => live && setNames((n) => ({ ...n, [u]: p.name })), () => {});
    }
    return () => {
      live = false;
    };
  }, [key, me?.id, pl?.owner.id]);
  if (!key) return undefined;
  return (t: Track) => {
    const u = t.added_by;
    if (!u) return undefined;
    return (u === me?.id ? me?.display_name : u === pl?.owner.id ? pl?.owner.display_name : names[u]) || u;
  };
}

// ---------------- Çalma listesi ----------------

export function PlaylistPage({ id }: { id: string }) {
  const me = useStore(library, (s) => s.me);
  const meta = useAsync(() => sp.playlist(id), [id]);
  const pl = meta.data;
  const own = isOwn(pl);
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [itemsErr, setItemsErr] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [learned, setLearned] = useState<Learned | null>(null);
  const [learning, setLearning] = useState(false);
  const ctxUri = useStore(soloist, (s) => s.contextUri);
  const pinned = useStore(settings, (s) => (s.wheelPins ?? []).includes(id));

  // Her yüklemede artar: yarıda kalan eski yükleme (başka liste, yenileme) sonucu üstüne yazmasın.
  const loadSeq = useRef(0);
  const loadedAt = useRef(0);
  /** `quiet`: ekrandaki liste durur, yenisi hazır olunca yerine geçer (başka yerden şarkı eklendi). */
  const loadItems = async (quiet = false) => {
    const seq = ++loadSeq.current;
    loadedAt.current = Date.now();
    if (!quiet) setTracks(null);
    setItemsErr(null);
    setLoadingMore(false);
    try {
      let all: Track[] = [];
      let offset = 0;
      for (let guard = 0; guard < 100; guard++) {
        const p = await sp.playlistItems(id, offset);
        if (seq !== loadSeq.current) return;
        all = [...all, ...p.items];
        const last = !p.next;
        if (!quiet || last) setTracks(all);
        if (last) break;
        offset += 100;
        if (!quiet) setLoadingMore(true);
      }
    } catch (e) {
      if (seq !== loadSeq.current || quiet) return;
      setItemsErr(e);
      setTracks([]);
    }
    setLoadingMore(false);
  };

  useEffect(() => {
    if (!pl) return;
    loadItems();
  }, [pl?.id, me?.id]);

  // Bu liste açıkken başka yerden (sürükle bırak, sağ tık) şarkı eklendi
  const editedAt = useStore(listEdits, (s) => s[id] ?? 0);
  useEffect(() => {
    if (pl && editedAt > loadedAt.current) loadItems(!!tracks && !loadingMore);
  }, [editedAt]);
  /** Değişikliği bu sayfa yaptı ve ekranda zaten gösterdi: yeniden yükleme gerekmez. */
  const edited = () => {
    clearApiCache(`/playlists/${id}`);
    noteListEdit(id);
    loadedAt.current = Date.now();
    loadLibrary(true);
  };

  // Kopyalanan şarkı bağlantıları: Ctrl + V ile bu listeye eklenir
  useEffect(() => {
    if (!own || !pl) return;
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input, textarea, [contenteditable]") || ui.get().dialog || ui.get().palette || ui.get().view !== "app") return;
      const uris = songsIn(e.clipboardData?.getData("text") ?? "");
      if (uris.length) void addToList(id, pl.name, uris);
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [own, pl?.id, pl?.name]);

  // Başkasının listesi: Spotify şarkıları vermiyor. Liste çalarken Soloist sırasından okuruz.
  const itemsSt = (itemsErr as { status?: number } | null)?.status;
  const restricted = itemsSt === 403 || itemsSt === 404;
  useEffect(() => {
    if (!restricted || !pl) return setLearned(null);
    const c = cachedTracks(pl.uri);
    setLearned(c);
    if (c) return;
    // Saklı liste yoksa düğme beklemeden arka planda oku (ses kısık, çalan şarkıya geri döner).
    let live = true;
    setLearning(true);
    silentLearn(pl.uri)
      .then((l) => live && l && setLearned(l))
      .finally(() => live && setLearning(false));
    return () => {
      live = false;
    };
  }, [pl?.uri, restricted]);
  useEffect(() => {
    if (!pl || !restricted || ctxUri !== pl.uri) return;
    let live = true;
    learnFromQueue(pl.uri).then((l) => live && l && setLearned(l));
    return () => {
      live = false;
    };
  }, [pl?.uri, restricted, ctxUri]);

  const playAndLearn = async () => {
    if (!pl || learning) return;
    setLearning(true);
    try {
      const { learned: l, aborted } = await learnOrPlay(pl.uri);
      if (l) {
        setLearned(l);
        if (l.shuffled) toast("KARIŞIK ÇALMA AÇIK: SIRA LİSTENİN GERÇEK SIRASI DEĞİL", "info");
      } else if (!aborted) toast("ŞARKILAR OKUNAMADI. LİSTE NAPHIAN'DA ÇALIYOR MU?", "error");
    } finally {
      setLearning(false);
    }
  };

  const viewTracks = restricted ? learned?.tracks ?? null : tracks;
  const { list, controls, heads, mine, sorted } = useFilterSort(viewTracks ?? [], id);
  const addedBy = useAdders(viewTracks, pl);
  // Kapak değişince önce kitaplıktaki kayıt güncellenir
  const libImages = useStore(library, (s) => s.playlists.find((p) => p.id === id)?.images);

  if (meta.error) return <div class="page"><ErrorBox error={meta.error} retry={meta.reload} /></div>;
  if (!pl) return <div class="page"><Skeleton /></div>;

  const total = (viewTracks ?? []).reduce((s, t) => s + t.duration_ms, 0);

  // Şarkı adresiyle çal: sıra numarası liste açıldıktan sonra kayabilir (ortak listeye şarkı
  // eklenip silinmesi, bölgede çalınamayan şarkılar) ve komşu şarkı çalardı. Numara yalnız aynı
  // şarkı listede birden çok kez geçiyorsa (hangisi olduğu ancak böyle anlaşılır) kullanılır.
  const play = (t?: Track) =>
    playSpotify(
      t
        ? { contextUri: pl.uri, ...(typeof t.pos === "number" && !sorted && (viewTracks ?? []).filter((x) => x.uri === t.uri).length > 1 ? { startIndex: t.pos, pickedUri: t.uri } : { startUri: t.uri }) }
        : { contextUri: pl.uri },
    );

  const remove = async (items: Track[]) => {
    const uris = [...new Set(items.map((t) => t.uri))];
    const before = tracks ?? [];
    // Kalanların sıra numarası yenilenir: çift tıklayınca doğru şarkı çalsın.
    setTracks(before.filter((t) => !uris.includes(t.uri)).map((t, i) => (typeof t.pos === "number" ? { ...t, pos: i } : t)));
    try {
      await sp.removeFromPlaylist(id, uris.map((uri) => ({ uri })), pl.snapshot_id);
      edited();
      toast(`${uris.length} ŞARKI LİSTEDEN KALDIRILDI`, "ok", {
        label: "GERİ AL",
        run: async () => {
          try {
            // Eski yerlerine, küçük sıradan büyüğe ekle.
            const back = before.filter((t) => uris.includes(t.uri)).sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
            for (const t of back) await sp.addToPlaylist(id, [t.uri], t.pos);
            edited();
            loadItems();
          } catch (e) {
            toastError(e);
          }
        },
      });
    } catch (e) {
      setTracks(before);
      toastError(e);
    }
  };

  const dedupe = async () => {
    if (!tracks) return;
    const before = tracks;
    const drop = new Set(findDuplicates(before));
    if (!drop.size) return toast("BU LİSTEDE TEKRAR EDEN ŞARKI YOK", "ok");
    const names = [...new Set([...drop].map((i) => before[i].name))];
    if (!(await askConfirm(`${drop.size} tekrar bulundu: ${names.slice(0, 4).join(", ")}${names.length > 4 ? "…" : ""}. Çıkarılsın mı? Her şarkının ilk eklendiği yer kalır.`, "TEKRARLARI ÇIKAR"))) return;
    const keep = before.filter((_, i) => !drop.has(i));
    const uris = [...new Set([...drop].map((i) => before[i].uri))];
    // Spotify bir şarkıyı silince listedeki bütün kopyaları gider: kalacak olan eski yerine geri konur
    const back = keep.flatMap((t, i) => (uris.includes(t.uri) ? [{ uri: t.uri, pos: i }] : []));
    setTracks(keep.map((t, i) => ({ ...t, pos: i })));
    const putBack = async () => {
      try {
        while (back.length) {
          await sp.addToPlaylist(id, [back[0].uri], back[0].pos);
          back.shift();
        }
        edited();
        toast(`${drop.size} TEKRAR ÇIKARILDI`, "ok");
      } catch {
        // Yarıda kaldı (bağlantı koptu): kalan şarkılar kaybolmasın
        toast(`${back.length} ŞARKI YERİNE KONAMADI`, "error", { label: "TEKRAR DENE", run: () => void putBack() }, 120_000);
      }
    };
    try {
      await sp.removeFromPlaylist(id, uris.map((uri) => ({ uri })), pl.snapshot_id);
    } catch (e) {
      setTracks(before);
      return toastError(e);
    }
    await putBack();
  };

  const move = async (from: number, to: number) => {
    if (!tracks) return;
    const before = tracks;
    const next = [...tracks];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    setTracks(next.map((t, i) => ({ ...t, pos: i })));
    try {
      await sp.reorderPlaylist(id, from, to > from ? to + 1 : to);
      edited();
    } catch (e) {
      setTracks(before);
      toastError(e);
    }
  };

  return (
    <div class="page">
      <Header
        img={bestImage(libImages ?? pl.images, 300)}
        onCover={pl.owner.id === me?.id ? (e) => openMenu(e, coverItems(id)) : undefined}
        kind={pl.collaborative ? "ORTAK LİSTE" : pl.public ? "HERKESE AÇIK LİSTE" : "ÇALMA LİSTESİ"}
        title={pl.name}
        desc={stripHtml(pl.description)}
        meta={
          <>
            <b>{pl.owner.display_name ?? pl.owner.id}</b>
            {viewTracks?.length ? ` · ${plural(viewTracks.length, "şarkı")} · ${fmtTotal(total)}` : pl.total ? ` · ${plural(pl.total, "şarkı")}` : ""}
          </>
        }
      >
        <PlayButtons onPlay={() => play()} onShuffle={viewTracks?.length ? () => playSpotify({ uris: shuffled(viewTracks.map((t) => t.uri)).slice(0, 100), from: pl.uri }) : undefined} />
        {!own ? <SaveButton uri={pl.uri} /> : null}
        <button
          class="icon-btn"
          title="Daha fazla"
          onClick={(e) =>
            openMenu(e, [
              { label: pinned ? "SABİTLEMEYİ KALDIR" : "KİTAPLIKTA SABİTLE", icon: "pin", run: () => togglePin(id) },
              moveToFolderMenu(id),
              ...(own ? [{ label: "DÜZENLE", icon: "settings", run: () => ui.set({ dialog: { kind: "editPlaylist", id } }) }] : []),
              ...(viewTracks?.length ? [{ label: "HEPSİNİ SIRAYA EKLE", icon: "queue", run: () => addToSpotifyQueue(viewTracks.map((t) => t.uri)) }] : []),
              ...(viewTracks?.length ? [{ label: "BAŞKA LİSTEYE KOPYALA", icon: "plus", run: () => ui.set({ dialog: { kind: "addToPlaylist", uris: viewTracks.map((t) => t.uri) } }) }] : []),
              ...(own && tracks?.length && !loadingMore ? [{ label: "TEKRARLARI ÇIKAR", icon: "check", run: () => void dedupe() }] : []),
              ...(viewTracks?.length ? [{ label: "LİSTE RADYOSU", icon: "radio", run: () => void listRadio(viewTracks, pl.name) }] : []),
              { label: "BAĞLANTIYI KOPYALA", icon: "share", run: () => navigator.clipboard.writeText(openLink(pl.uri)).then(() => toast("KOPYALANDI", "ok")) }, shareItem(pl.uri), tasteItem(pl.uri),
              ...(pl.owner.id === me?.id ? playlistOps(pl) : []),
              { label: "YENİLE", icon: "refresh", run: () => { clearApiCache(id); meta.reload(); loadItems(); loadLibrary(true); } },
            ])
          }
        >
          <Icon name="more" />
        </button>
      </Header>
      {viewTracks && viewTracks.length > 0 ? controls : null}
      {tracks === null ? <Skeleton /> : null}
      {restricted && learned ? (
        <div class="dim pad">
          Spotify bu listenin şarkılarını göstermiyor; aşağıdakiler liste çalarken ses motorunun sırasından okundu
          {learned.shuffled ? " (karışık sırada)" : ""}.{" "}
          <button class="btn" disabled={learning} onClick={playAndLearn}>
            {learning ? "OKUNUYOR…" : "TEKRAR OKU"}
          </button>
        </div>
      ) : restricted ? (
        <Empty icon="lyrics" title="ŞARKI LİSTESİ GÖRÜNTÜLENEMİYOR">
          Spotify Şubat 2026'dan beri bir listenin şarkılarını yalnızca sahibine ve ortaklarına gösteriyor. Listeyi çalınca şarkılarını ses motorunun sırasından okuyup burada gösterebiliriz.
          <div class="pad">
            <button class="btn" disabled={learning} onClick={playAndLearn}>
              {learning ? "OKUNUYOR…" : "ÇAL VE ŞARKILARI GÖSTER"}
            </button>
          </div>
        </Empty>
      ) : itemsErr ? (
        <ErrorBox error={itemsErr} retry={() => loadItems()} />
      ) : null}
      {viewTracks && (!restricted || learned) ? (
        <TrackList
          tracks={list}
          showAdded
          sort={heads}
          addedBy={addedBy}
          mine={mine}
          onPlay={(t) => play(t)}
          onRemove={own ? remove : undefined}
          onMove={own && !sorted && !loadingMore ? move : undefined}
          emptyText={viewTracks.length ? "EŞLEŞEN ŞARKI YOK" : "LİSTE BOŞ. AŞAĞIDAN ŞARKI ARAYIP EKLEYEBİLİRSİN."}
        />
      ) : null}
      {own && tracks && !loadingMore && !itemsErr ? <PlaylistRecs key={id} id={id} tracks={tracks} onAdded={(t) => (loadedAt.current = Date.now(), setTracks((l) => [...(l ?? []), { ...t, added_at: new Date().toISOString(), pos: l?.length ?? 0 }]))} /> : null}
      {loadingMore ? <div class="dim pad">DEVAMI YÜKLENİYOR…</div> : null}
    </div>
  );
}

// ---------------- Albüm ----------------

export function AlbumPage({ id }: { id: string }) {
  const { data: al, error, reload } = useAsync(() => sp.album(id), [id]);
  const { data: plays } = useAsync(() => albumPlays(id), [id]);
  if (error) return <div class="page"><ErrorBox error={error} retry={reload} /></div>;
  if (!al) return <div class="page"><Skeleton /></div>;
  const total = al.tracks.reduce((s, t) => s + t.duration_ms, 0);
  const kind = al.album_type === "single" ? "TEKLİ" : al.album_type === "compilation" ? "DERLEME" : "ALBÜM";
  return (
    <div class="page">
      <Header
        img={bestImage(al.images, 300)}
        kind={kind}
        title={al.name}
        meta={
          <>
            {al.artists?.map((a, i) => (
              <span key={a.id}>
                {i ? ", " : ""}
                <a onClick={() => go({ page: "artist", id: a.id })}>
                  <b>{a.name}</b>
                </a>
              </span>
            ))}
            {` · ${year(al.release_date)} · ${plural(al.tracks.length, "şarkı")} · ${fmtTotal(total)}`}
          </>
        }
      >
        <PlayButtons onPlay={() => playSpotify({ contextUri: al.uri })} onShuffle={() => playSpotify({ uris: shuffled(al.tracks.map((t) => t.uri)), from: al.uri })} />
        <SaveButton uri={al.uri} />
        <button class="icon-btn" title="Daha fazla" onClick={(e) => openMenu(e, [
          { label: "HEPSİNİ SIRAYA EKLE", icon: "queue", run: () => addToSpotifyQueue(al.tracks.map((t) => t.uri)) },
          { label: "LİSTEYE EKLE…", icon: "plus", run: () => ui.set({ dialog: { kind: "addToPlaylist", uris: al.tracks.map((t) => t.uri) } }) },
          { label: "ALBÜM RADYOSU", icon: "radio", run: () => void listRadio(al.tracks, al.name) },
          { label: "BAĞLANTIYI KOPYALA", icon: "share", run: () => navigator.clipboard.writeText(openLink(al.uri)).then(() => toast("KOPYALANDI", "ok")) }, shareItem(al.uri), tasteItem(al.uri),
        ])}>
          <Icon name="more" />
        </button>
      </Header>
      <TrackList tracks={al.tracks} showAlbum={false} showCover={false} numbered plays={plays} onPlay={(t) => playSpotify({ contextUri: al.uri, startUri: t.uri })} />
      <div class="fine">
        {fmtDate(al.release_date)}
        {al.copyrights?.[0] ? ` · ${al.copyrights[0].text}` : ""}
      </div>
      {al.artists?.[0]?.id ? <MoreByArtist artist={al.artists[0]} not={al.id} /> : null}
    </div>
  );
}

/** Albümün altında sanatçının diğer albümleri. */
function MoreByArtist({ artist, not }: { artist: { id: string; name: string }; not: string }) {
  const { data } = useAsync(() => sp.artistLatest(artist.id).then((r) => r.items.filter((a): a is AlbumRef => !!a && a.id !== not)).catch(() => [] as AlbumRef[]), [artist.id, not]);
  if (!data?.length) return null;
  return (
    <Shelf title={`${artist.name}: diğer albümler`} more={() => go({ page: "artist", id: artist.id })}>
      {data.map((a) => (
        <Card key={a.id} uri={a.uri} img={bestImage(a.images)} title={a.name} sub={`${year(a.release_date)} · ${a.album_type === "single" ? "Tekli" : "Albüm"}`} onOpen={() => go({ page: "album", id: a.id })} onPlay={() => playSpotify({ contextUri: a.uri })} />
      ))}
    </Shelf>
  );
}

// ---------------- Sanatçı ----------------

export function ArtistPage({ id }: { id: string }) {
  const { data, error, reload } = useAsync(async () => {
    const artist = await sp.artist(id);
    const [top, albums, singles, comps, stats] = await Promise.all([
      sp.artistTop(id, artist.name).catch(() => [] as Track[]),
      sp.artistAlbums(id, "album").catch(() => ({ items: [] as AlbumRef[] })),
      sp.artistAlbums(id, "single").catch(() => ({ items: [] as AlbumRef[] })),
      sp.artistAlbums(id, "compilation,appears_on").catch(() => ({ items: [] as AlbumRef[] })),
      artistStats(id).catch(() => null),
    ]);
    // Spotify'ın kendi "Popüler" sırası (dinlenme sayılarıyla) varsa onu göster
    const ranked = stats?.top.length && Object.keys(stats.plays).length ? stats : null;
    return { artist, top: ranked ? ranked.top : top, plays: ranked?.plays ?? null, listeners: stats?.monthlyListeners, bio: stats?.bio, related: stats?.related ?? [], albums: albums.items, singles: singles.items, comps: comps.items };
  }, [id]);
  if (error) return <div class="page"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div class="page"><Skeleton /></div>;
  const { artist } = data;
  const disco = (tab: "album" | "single" | "compilation") => go({ page: "discography", id: artist.id, name: artist.name, tab });
  const latest = newest([...data.albums, ...data.singles]);
  const grid = (list: (AlbumRef | undefined)[]) =>
    list.filter((a): a is AlbumRef => !!a).map((a) => (
      <Card key={a.id} uri={a.uri} img={bestImage(a.images)} title={a.name} sub={`${year(a.release_date)} · ${a.album_type === "single" ? "Tekli" : "Albüm"}`} onOpen={() => go({ page: "album", id: a.id })} onPlay={() => playSpotify({ contextUri: a.uri })} />
    ));
  return (
    <div class="page">
      <Header plain img={bestImage(artist.images, 300)} round kind="SANATÇI" title={artist.name} meta={[data.listeners !== undefined ? `${fmtPlays(data.listeners)} aylık dinleyici` : "", artist.genres?.length ? upper(artist.genres.slice(0, 4).join(" · ")) : ""].filter(Boolean).join(" · ") || undefined}>
        <PlayButtons onPlay={() => playSpotify({ contextUri: artist.uri })} onShuffle={data.top.length ? () => playSpotify({ uris: shuffled(data.top.map((t) => t.uri)) }) : undefined} />
        <SaveButton uri={artist.uri} />
        {data.top.length ? (
          <button class="btn" title="Bu sanatçıya yakın şarkılarla sıra kur" onClick={() => (toast("ÖNERİLEN SIRA KURULUYOR…", "info"), startRadio(data.top[Math.floor(Math.random() * Math.min(5, data.top.length))]))}>
            <Icon name="radio" /> Radyo
          </button>
        ) : null}
        <button
          class="icon-btn"
          title="Daha fazla"
          onClick={(e) =>
            openMenu(e, [
              ...(data.top.length
                ? [
                    { label: "POPÜLER ŞARKILARI SIRAYA EKLE", icon: "queue", run: () => addToSpotifyQueue(data.top.map((t) => t.uri)) },
                    { label: "POPÜLER ŞARKILARI LİSTEYE EKLE…", icon: "plus", run: () => ui.set({ dialog: { kind: "addToPlaylist" as const, uris: data.top.map((t) => t.uri) } }) },
                  ]
                : []),
              isArtistHidden(artist) ? { label: "GİZLEMEYİ KALDIR", icon: "hide", run: () => showArtist(artist) } : { label: "SANATÇIYI GİZLE", icon: "hide", run: () => hideArtist(artist) },
              { label: "BAĞLANTIYI KOPYALA", icon: "share", run: () => navigator.clipboard.writeText(openLink(artist.uri)).then(() => toast("KOPYALANDI", "ok")) }, shareItem(artist.uri),
            ])
          }
        >
          <Icon name="more" />
        </button>
      </Header>
      {latest ? (
        <button class="latest" onClick={() => go({ page: "album", id: latest.id })}>
          <Cover src={bestImage(latest.images, 100)} size={72} label={latest.name} />
          <span>
            <small>Son çıkan · {fmtDate(latest.release_date)}</small>
            <b>{latest.name}</b>
            <small>{latest.album_type === "single" ? "Tekli" : "Albüm"}</small>
          </span>
        </button>
      ) : null}
      {data.top.length ? (
        <section class="shelf">
          <div class="shelf-head">
            <h2>Popüler</h2>
          </div>
          <TrackList tracks={data.top.slice(0, 10)} showAlbum={!data.plays} plays={data.plays} onPlay={(t) => playSpotify({ uris: data.top.map((x) => x.uri), startUri: t.uri })} />
        </section>
      ) : null}
      <LikedOf id={artist.id} name={artist.name} />
      {data.albums.length ? <Shelf title="Albümler" more={() => disco("album")}>{grid(data.albums)}</Shelf> : null}
      {data.singles.length ? <Shelf title="Tekliler ve EP'ler" more={() => disco("single")}>{grid(data.singles)}</Shelf> : null}
      {data.comps.length ? <Shelf title="Yer aldığı albümler" more={() => disco("compilation")}>{grid(data.comps)}</Shelf> : null}
      <Similar artist={artist} known={data.related} />
      <ArtistLists artist={artist} />
      {data.bio ? <Bio text={data.bio} /> : null}
      {!data.top.length && !data.albums.length && !data.singles.length ? <Empty title="Bu sanatçı için içerik alınamadı">Spotify bu sanatçının albümlerini şu an vermedi. Sanatçıyı çalmak için yukarıdaki Çal düğmesini kullanabilirsin.</Empty> : null}
    </div>
  );
}

/** Son bir yıldaki en yeni çıkış. */
function newest(list: (AlbumRef | undefined)[]): AlbumRef | undefined {
  const since = Date.now() - 365 * 86400_000;
  return list
    .filter((a): a is AlbumRef => !!a && (releaseAt(a.release_date) ?? 0) > since)
    .sort((a, b) => releaseAt(b.release_date)! - releaseAt(a.release_date)!)[0];
}

/** Benzer sanatçılar: Spotify'ın kendi listesi, o yoksa aynı türden sanatçılar. */
function Similar({ artist, known }: { artist: Artist; known: Artist[] }) {
  const [found, setFound] = useState<Artist[]>([]);
  useEffect(() => {
    setFound([]);
    if (known.length || !artist.genres?.length || recentRequests(10 * 60_000) > 120) return;
    let live = true;
    genreArtists(artist.genres.slice(0, 3), new Set([artist.id])).then((l) => live && setFound(l));
    return () => {
      live = false;
    };
  }, [artist.id, known]);
  const list = (known.length ? known : found).filter((a) => !isArtistHidden(a)).slice(0, 18);
  if (!list.length) return null;
  return (
    <Shelf title="Benzer sanatçılar" count={list.length}>
      {list.map((a) => (
        <Card key={a.id} uri={a.uri} round img={bestImage(a.images)} title={a.name} sub="Sanatçı" onOpen={() => go({ page: "artist", id: a.id })} onPlay={() => playSpotify({ contextUri: a.uri })} />
      ))}
    </Shelf>
  );
}

/** Adında sanatçının geçtiği çalma listeleri ("Bu …", "… en iyileri"). */
function ArtistLists({ artist }: { artist: Artist }) {
  const { data } = useAsync(async () => {
    if (recentRequests(10 * 60_000) > 120) return [] as Playlist[];
    const n = artist.name.toLocaleLowerCase("tr-TR");
    const r = await sp.search(artist.name, ["playlist"], 0, 10).catch(() => null);
    return (r?.playlists?.items ?? []).filter((p): p is Playlist => !!p && p.name.toLocaleLowerCase("tr-TR").includes(n));
  }, [artist.id]);
  if (!data?.length) return null;
  return (
    <Shelf title={`${artist.name} olan listeler`} count={data.length}>
      {data.map((p) => (
        <Card key={p.id} uri={p.uri} img={bestImage(p.images)} title={p.name} sub={p.owner.display_name ?? "Çalma listesi"} onOpen={() => go({ page: "playlist", id: p.id })} onPlay={() => playSpotify({ contextUri: p.uri })} />
      ))}
    </Shelf>
  );
}

function Bio({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 320;
  return (
    <section class="shelf bio">
      <div class="shelf-head">
        <h2>Hakkında</h2>
        {long ? (
          <button class="link" onClick={() => setOpen(!open)}>
            {open ? "Daralt" : "Devamını oku"}
          </button>
        ) : null}
      </div>
      <p class={long && !open ? "cut" : ""}>{text}</p>
    </section>
  );
}

/** Bu sanatçıdan beğendiklerin. Beğenilenler daha önce okunduysa hemen, yoksa düğmeye basınca gelir. */
function LikedOf({ id, name }: { id: string; name: string }) {
  const [all, setAll] = useState<Track[] | null>(knownLiked);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [id]);
  const mine = useMemo(() => all?.filter((t) => t.artists.some((a) => a.id === id)) ?? [], [all, id]);
  if (!all)
    return (
      <button class="btn liked-of" disabled={busy} onClick={() => (setBusy(true), allLiked().then(setAll, toastError).finally(() => setBusy(false)))}>
        <Icon name="heart" size={14} /> {busy ? "Beğendiklerin aranıyor…" : "Beğendiklerin arasında ara"}
      </button>
    );
  if (!mine.length) return null;
  return (
    <section class="shelf">
      <div class="shelf-head">
        <h2 class="keep">Beğendiklerin · {plural(mine.length, "şarkı")}</h2>
        {mine.length > 5 ? (
          <button class="link" onClick={() => setOpen(!open)}>
            {open ? "Daralt" : "Tümünü göster"}
          </button>
        ) : null}
      </div>
      <TrackList tracks={open ? mine : mine.slice(0, 5)} onPlay={(t) => playSpotify({ uris: mine.map((x) => x.uri), startUri: t.uri })} emptyText={`${name} şarkısı beğenmedin`} />
    </section>
  );
}

// ---------------- Beğenilen şarkılar ----------------

/** Sayfa dışında tutulur: yüklenirken sayfadan çıkıp dönünce aynı yükleme sürer, baştan ikinci kez başlamaz. */
const likedList = createStore<{ tracks: Track[] | null; total: number; err: unknown; loading: boolean; at: number }>({ tracks: null, total: 0, err: null, loading: false, at: 0 });
/** Başka hesaba geçilince artar: süren yükleme eski hesabın şarkılarını yazmasın */
let likedRun = 0;
onAccountSwitch(() => {
  likedRun++;
  likedList.set({ tracks: null, total: 0, err: null, loading: false, at: 0 });
});
/** Liste yüklendikten sonra başka yerden (kalp düğmesi, sağ tık) beğeni değişti mi? */
const likedStale = () => Date.now() - likedList.get().at >= 120000 || likesChanged() > likedList.get().at;

async function loadLiked(force = false) {
  if (likedList.get().loading || (!force && !likedStale())) return;
  const at = Date.now(); // yüklenirken beğeni değişirse liste eski sayılsın
  const run = ++likedRun;
  likedList.set({ err: null, loading: true });
  try {
    let all: Track[] = [];
    let offset = 0;
    // Yenilemede ekrandaki uzun liste kısalıp baştan uzamasın: yenisi hazır olunca değişir
    const first = !likedList.get().tracks;
    for (let guard = 0; guard < 200; guard++) {
      const p = await sp.savedTracks(offset, 50);
      if (run !== likedRun) return;
      all = [...all, ...p.items];
      // Buradaki her şarkı beğenilmiştir: listeye girmeden işaretle ki ayrıca sorulmasın
      if (likesChanged() <= at)
        player.set((s) => {
          const liked = { ...s.liked };
          p.items.forEach((t) => (liked[t.uri] = true));
          return { liked };
        });
      likedList.set(first ? { total: p.total, tracks: all } : { total: p.total });
      if (!p.next) break;
      offset += 50;
    }
    likedList.set({ at, tracks: all, total: all.length });
    keepLiked(all, at);
  } catch (e) {
    if (run !== likedRun) return;
    likedList.set({ err: e });
  }
  likedList.set({ loading: false });
}

export function LikedPage() {
  const me = useStore(library, (s) => s.me);
  const { tracks: all, total, err, loading } = useStore(likedList, (s) => s);
  // Buradan kaldırılan şarkı listeden düşer; "geri al" denirse (yeniden beğenilince) yerine geri gelir.
  const [gone, setGone] = useState<Set<string>>(() => new Set((all ?? []).filter((t) => player.get().liked[t.uri] === false).map((t) => t.uri)));
  const likedMap = useStore(player, (s) => s.liked);
  const tracks = useMemo(() => all && all.filter((t) => !(gone.has(t.uri) && !likedMap[t.uri])), [all, gone, likedMap]);

  useEffect(() => void loadLiked(), []);
  // Sayfa açıkken başka hesaba geçildiyse onun beğenileri yüklensin
  useEffect(() => {
    if (me) void loadLiked();
  }, [me?.id]);

  // Tür düğmeleri: liste bitince bilinmeyen sanatçıların türü bir kez sorulur, gelince düğmeler dolar
  const [genre, setGenre] = useState<string | null>(null);
  const [learned, setLearned] = useState(0);
  useEffect(() => {
    if (loading || !tracks?.length) return;
    let alive = true;
    learnGenres(tracks, () => alive && setLearned((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [loading, tracks]);
  const genres = useMemo(() => genreCounts(tracks ?? []), [tracks, learned]);
  // Türün son şarkısı da kaldırıldıysa süzgeç boş listede takılı kalmasın
  const on = genre && genres.some(([g]) => g === genre) ? genre : null;
  const ofGenre = useMemo(() => (on ? (tracks ?? []).filter((t) => inGenre(t, on)) : tracks ?? []), [tracks, on, learned]);
  const { list, controls, heads, mine } = useFilterSort(ofGenre, "liked");
  const play = (t?: Track) => {
    const uris = (on ? list : tracks ?? []).map((x) => x.uri);
    if (me && !on) playSpotify({ contextUri: `spotify:user:${me.id}:collection`, startUri: t?.uri });
    else playSpotify({ uris, startUri: t?.uri });
  };
  const remove = async (items: Track[]) => {
    const uris = items.map((t) => t.uri);
    // Spotify kabul etmediyse satırlar yerinde kalır.
    if (await setLiked(uris, false)) setGone((g) => new Set([...g, ...uris]));
  };
  const dur = ofGenre.reduce((s, t) => s + t.duration_ms, 0);
  return (
    <div class="page">
      <Header kind="Çalma listesi" title="Beğenilen Şarkılar" liked meta={`${on ? `${on} · ` : ""}${plural(on ? ofGenre.length : loading ? total || tracks?.length || 0 : tracks?.length ?? total, "şarkı")}${tracks ? " · " + fmtTotal(dur) : ""}${loading ? " · YÜKLENİYOR…" : ""}`}>
        <PlayButtons onPlay={() => play()} onShuffle={ofGenre.length ? () => playSpotify({ uris: shuffled(ofGenre.map((t) => t.uri)).slice(0, 100), from: me ? `spotify:user:${me.id}:collection` : undefined }) : undefined} />
        <button class="icon-btn" title="Yenile" onClick={() => loadLiked(true)}>
          <Icon name="refresh" />
        </button>
        {tracks?.length ? (
          <button
            class="icon-btn"
            title="Daha fazla"
            onClick={(e) =>
              openMenu(e, [
                { label: "İLK 100 ŞARKIYI SIRAYA EKLE", run: () => addToSpotifyQueue(list.slice(0, 100).map((t) => t.uri)) },
                { label: "HEPSİNİ BİR LİSTEYE KOPYALA…", run: () => ui.set({ dialog: { kind: "addToPlaylist", uris: list.map((t) => t.uri) } }) },
                ...(on ? [{ label: `Yeni liste yap: ${on}`, raw: true, run: () => ui.set({ dialog: { kind: "newPlaylist" as const, uris: list.map((t) => t.uri), name: `Beğendiklerim · ${on}` } }) }] : []),
              ])
            }
          >
            <Icon name="more" />
          </button>
        ) : null}
      </Header>
      {genres.length ? (
        <div class="chips genres" role="group" aria-label="Türe göre süz">
          {genres.slice(0, 14).map(([g, n]) => (
            <button key={g} class={`chip ${on === g ? "on" : ""}`} aria-pressed={on === g} title={on === g ? "Süzgeci kaldır" : `${n} şarkı`} onClick={() => setGenre(on === g ? null : g)}>
              {g}
              {on === g ? <Icon name="close" size={11} /> : null}
            </button>
          ))}
        </div>
      ) : null}
      {tracks?.length ? controls : null}
      {err ? <ErrorBox error={err} retry={() => loadLiked(true)} /> : null}
      {tracks === null ? <Skeleton /> : <TrackList tracks={list} showAdded sort={heads} mine={mine} onPlay={(t) => play(t)} onRemove={remove} emptyText="HENÜZ BEĞENDİĞİN ŞARKI YOK" />}
    </div>
  );
}

// ---------------- Podcast ----------------

const EP_TABS = [
  ["all", "Tüm bölümler"],
  ["new", "Dinlenmemiş"],
  ["half", "Yarım kalan"],
] as const;

export function ShowPage({ id }: { id: string }) {
  const { data, error, reload } = useAsync(async () => {
    const [show, eps] = await Promise.all([sp.show(id), sp.showEpisodes(id)]);
    return { show, eps: eps.items, next: eps.next, total: eps.total };
  }, [id]);
  const [old, setOld] = useState(false);
  const [q, setQ] = useState("");
  const [more, setMore] = useState<Track[]>([]);
  /** En eskiden: podcastin sonundan başa doğru okunan bölümler ve sıradaki sayfanın yeri */
  const [tail, setTail] = useState<{ eps: Track[]; at: number } | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [epTab, setEpTab] = useState<(typeof EP_TABS)[number][0]>("all");
  const moreBusy = useRef(false);
  useEffect(() => {
    setMore([]);
    setHasMore(true);
    setTail(null);
    setOld(false);
    setQ("");
  }, [id]);
  if (error) return <div class="page"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div class="page"><Skeleton /></div>;
  const eps = old && tail ? tail.eps : [...data.eps, ...more];
  useEffect(() => {
    refreshLiked(eps.map((e) => e.uri));
  }, [eps.length, id]);
  const n = q.trim().toLocaleLowerCase("tr-TR");
  const shown = eps.filter((e) => (epTab === "all" || (!e.fully_played && (epTab === "new" || !!e.resume_ms))) && (!n || `${e.name} ${e.description ?? ""}`.toLocaleLowerCase("tr-TR").includes(n)));
  /** Sondan bir sayfa okur; bölümler eskiden yeniye dizilir. */
  const readTail = async (from: number, have: Track[]) => {
    if (moreBusy.current) return;
    moreBusy.current = true;
    try {
      const at = Math.max(0, from - 50);
      // Son sayfa kısa kalıyorsa önceki sayfayla çakışan bölümler bir kez alınır
      const p = await sp.showEpisodes(id, at);
      setTail({ eps: [...have, ...[...p.items].reverse().filter((x) => !have.some((y) => y.uri === x.uri))], at });
      setOld(true);
    } catch (e) {
      toastError(e);
    }
    moreBusy.current = false;
  };
  const flip = () => {
    if (old) return setOld(false);
    if (tail) return setOld(true);
    // Hepsi zaten elimizdeyse yeniden okunmaz
    const all = [...data.eps, ...more];
    if (all.length >= data.total) return setTail({ eps: [...all].reverse(), at: 0 }), setOld(true);
    readTail(data.total, []);
  };
  const canMore = old && tail ? tail.at > 0 : !!data.next && hasMore;
  const loadMore = async () => {
    if (moreBusy.current) return; // çift tık aynı bölümleri iki kez eklemesin
    moreBusy.current = true;
    try {
      const p = await sp.showEpisodes(id, eps.length);
      setMore((m) => [...m, ...p.items.filter((x) => !m.some((y) => y.uri === x.uri))]);
      setHasMore(!!p.next);
    } catch (e) {
      toastError(e);
    }
    moreBusy.current = false;
  };
  return (
    <div class="page">
      <Header img={bestImage(data.show.images, 300)} kind="PODCAST" title={data.show.name} desc={stripHtml(data.show.description).slice(0, 300)} meta={data.show.publisher}>
        <PlayButtons onPlay={() => eps[0] && playSpotify({ contextUri: data.show.uri, startUri: eps[0].uri })} />
        <SaveButton uri={data.show.uri} />
        <button class="icon-btn" title="Bağlantıyı kopyala" onClick={() => navigator.clipboard.writeText(openLink(data.show.uri)).then(() => toast("KOPYALANDI", "ok"))}>
          <Icon name="share" />
        </button>
      </Header>
      <div class="tabs ep-tabs">
        {EP_TABS.map(([k, l]) => (
          <button key={k} class={`tab ${epTab === k ? "on" : ""}`} onClick={() => setEpTab(k)}>
            {l}
          </button>
        ))}
        <span class="grow" />
        <input class="input sm" placeholder="Bölümlerde ara…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <button class="btn sm" onClick={flip} title="Sıralamayı değiştir">
          {old ? "En eskiden ↑" : "En yeniden ↓"}
        </button>
      </div>
      <div class="episodes">
        {!shown.length ? <div class="dim pad">{n ? (canMore ? "Yüklenen bölümlerde yok. Aşağıdan daha fazlasını yükleyebilirsin." : "Eşleşen bölüm yok.") : epTab === "half" ? "Yarım bıraktığın bölüm yok." : "Buradaki bölümlerin hepsini dinledin."}</div> : null}
        {shown.map((e) => (
          <EpisodeRow key={e.uri} e={e} onPlay={() => playSpotify({ contextUri: data.show.uri, startUri: e.uri, positionMs: e.fully_played ? 0 : e.resume_ms })} />
        ))}
      </div>
      {canMore ? (
        <button class="btn more" onClick={() => (old && tail ? readTail(tail.at, tail.eps) : loadMore())}>
          {old ? "DAHA YENİ BÖLÜMLER" : "DAHA ESKİ BÖLÜMLER"}
        </button>
      ) : null}
    </div>
  );
}
