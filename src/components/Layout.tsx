import { installUpdate, updates } from "../lib/updater";
import { Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "./Icon";
import { Cover, Marquee, useRetryOnline } from "./common";
import { Spectrum, VuMeters, posTickMs } from "./Visualizer";
import { useStore } from "../lib/store";
import { go, goBack, goForward, openMenu, toast, toastError, togglePage, ui, type MenuItem, type Route } from "../lib/ui";
import { outputMenuItems, refreshOpenMenu } from "../lib/output";
import { library, loadLibrary } from "../lib/library";
import { bestImage, idFromUri, sp } from "../lib/spotify";
import { cycleRepeat, next, player, playFromUpcoming, playSpotify, positionNow, prev, seek, seekBy, setLiked, setVolume, toggleMute, toggleShuffle, togglePlay, useNow, refreshLiked } from "../lib/player";
import { folderMenu, groupLists, moveToFolderMenu, newFolder, toggleFolder, togglePin } from "../lib/folders";
import { openDevices } from "../lib/devices";
import { SPEED_OPTS, isFast } from "../lib/tempo";
import { pressSlowed, setTempo } from "../lib/tempoApply";
import { dragStart } from "../lib/drag";
import { openCollectionMenu, shareItem } from "../lib/collectionMenu";
import { tasteItem } from "../lib/taste";
import { pressShuffle, toggleSmartMix } from "../lib/smartMix";
import { eqActive } from "../lib/eq";
import { AboutArtist } from "./AboutArtist";
import type { Playlist } from "../lib/types";
import { soloist } from "../lib/soloist";
import { jumpKaset, kaset, setFx, setFx16d } from "../lib/kaset";
import { settings, setSetting, type FxMode } from "../lib/settings";
import { salon } from "../lib/salon";
import { fmtTime } from "../lib/format";
import { getLyrics, lineIndex, type Lyrics } from "../lib/lyrics";
import { privacy, togglePrivate } from "../lib/privacy";
import { jumpToPlaying } from "../lib/jump";
import { playlistOps } from "../lib/playlistOps";
import { SORT_NAMES, playedLists, sortLib } from "../lib/recentLists";
import { enterMini } from "../lib/window";
import { invoke, isTauri } from "../lib/tauri";
import { QuickSettings } from "./QuickSettings";
import { PatchNotesButton } from "./PatchNotes";
import { openPatchNotes } from "../lib/patchNotes";
import { VolumeKnob } from "./VolumeKnob";
import { HifiDeck } from "./HifiDeck";
import { nowItemMenuItems } from "../lib/trackMenu";
import { InfoLcd } from "./InfoLcd";
import { themeById } from "../lib/themes";


/** Spotify düzeni: üstte gezinme kutusu, altında "Kitaplığın" kutusu. */
export type LibTab = "lists" | "artists" | "albums" | "shows";
const libCache: Partial<Record<Exclude<LibTab, "lists">, { at: number; rev: number; items: any[] }>> = {};
export async function loadLibTab(tab: Exclude<LibTab, "lists">, force = false): Promise<any[]> {
  const c = libCache[tab];
  const rev = library.get().savedRev;
  if (c && !force && c.rev === rev && Date.now() - c.at < 10 * 60 * 1000) return c.items;
  const items =
    tab === "artists"
      ? await sp.followedArtists()
      : tab === "albums"
        ? await sp.allSavedAlbums()
        : await sp.allSavedShows();
  libCache[tab] = { at: Date.now(), rev, items: items.filter(Boolean) };
  return libCache[tab]!.items;
}

/** Kitaplığın görünümü (sıralama menüsünde). */
const VIEWS = [
  ["list", "LİSTE GÖRÜNÜMÜ"],
  ["compact", "SIKIŞIK GÖRÜNÜM"],
  ["grid", "IZGARA GÖRÜNÜMÜ"],
] as const;

export function Sidebar() {
  const route = useStore(ui, (s) => s.route);
  const lib = useStore(library, (s) => ({ playlists: s.playlists, loaded: s.loaded, me: s.me }));
  const savedRev = useStore(library, (s) => s.savedRev);
  const tapes = useStore(kaset, (s) => ({ tapes: s.library.tapes, count: s.library.tracks.length }));
  const ctx = useStore(soloist, (s) => s.contextUri);
  const src = useStore(player, (s) => s.source);
  const kTape = useStore(kaset, (s) => (s.playing ? s.tapeId ?? "all" : null));
  const [filter, setFilter] = useState("");
  const [tab, setTab] = useState<LibTab>("lists");
  const sort = useStore(settings, (s) => s.libSort);
  useStore(playedLists, (s) => (sort === "recent" ? s.at : null)); // yeni çalınan liste üste çıksın
  const [extra, setExtra] = useState<{ tab: LibTab; items: any[]; loading: boolean; error: boolean }>({ tab: "lists", items: [], loading: false, error: false });
  const [again, setAgain] = useState(0);
  useRetryOnline(extra.error, () => setAgain((n) => n + 1));
  useEffect(() => {
    if (tab === "lists") return;
    let alive = true;
    setExtra({ tab, items: libCache[tab]?.items ?? [], loading: true, error: false });
    loadLibTab(tab)
      .then((items) => alive && setExtra({ tab, items, loading: false, error: false }))
      .catch(() => alive && setExtra({ tab, items: [], loading: false, error: true }));
    return () => {
      alive = false;
    };
  }, [tab, savedRev, again]);
  const f = filter.toLocaleLowerCase("tr-TR");
  const match = (n: string) => !f || n.toLocaleLowerCase("tr-TR").includes(f);
  const lists = sortLib(lib.playlists.filter((p) => match(p.name)), sort, (p) => ({ name: p.name, uri: p.uri, owner: p.owner.display_name }));
  const { pins, folders } = useStore(settings, (s) => ({ pins: s.wheelPins ?? [], folders: s.listFolders }));
  const mini = useStore(settings, (s) => s.sideMini);
  const view = useStore(settings, (s) => (s.sideMini ? "list" : s.libView));
  const groups = groupLists(lists, pins, folders, sort !== "custom");
  const tapeRows = sortLib(tapes.tapes.filter((t) => match(t.name)), sort, (t) => ({ name: t.name }));
  const extraRows = sortLib(extra.items.filter((x) => match(x.name ?? "")), sort, (x) => ({ name: x.name ?? "", uri: x.uri, owner: x.artists?.[0]?.name ?? x.publisher ?? "" }));
  const sortLabel = SORT_NAMES.find(([k]) => k === sort)?.[1] ?? "Özel sıra";
  const sortMenu = (e: MouseEvent) =>
    openMenu(e, [
      ...SORT_NAMES.map(([k, l]): MenuItem => ({ label: (sort === k ? "● " : "  ") + l, raw: true, run: () => setSetting("libSort", k) })),
      { label: "", sep: true },
      ...VIEWS.map(([v, l]): MenuItem => ({ label: (view === v ? "● " : "  ") + l, run: () => setSetting("libView", v) })),
    ]);
  const plusMenu = (e: MouseEvent) =>
    openMenu(e, [
      { label: "YENİ ÇALMA LİSTESİ", run: () => ui.set({ dialog: { kind: "newPlaylist" } }) },
      { label: "BAŞKA UYGULAMADAN LİSTE TAŞI", run: () => ui.set({ dialog: { kind: "listImport" } }) },
      { label: "YENİ KLASÖR", run: () => newFolder() },
      { label: "KASETLERE DOSYA EKLE", run: () => go({ page: "kaset" }) },
      { label: "KİTAPLIĞI YENİLE", run: () => { loadLibrary(true); if (tab !== "lists") loadLibTab(tab, true).then((items) => setExtra((x) => (x.tab === tab ? { tab, items, loading: false, error: false } : x))).catch(toastError); } },
    ]);
  const listRow = (p: Playlist, inFolder = false) => (
    <button
      key={(inFolder ? "f:" : "") + p.id}
      class={`lrow ${inFolder ? "in-folder" : ""} ${route.page === "playlist" && (route as any).id === p.id ? "on" : ""} ${ctx === p.uri && src === "spotify" ? "playing" : ""}`}
      data-drop={p.owner.id === lib.me?.id || p.collaborative ? `pl:${p.id}` : inFolder ? undefined : "nofolder"}
      onPointerDown={(e) => dragStart(e, () => ({ kind: "list", id: p.id, label: p.name }))}
      onClick={() => go({ page: "playlist", id: p.id })}
      onContextMenu={(e) =>
        openMenu(e, [
          { label: "AÇ", run: () => go({ page: "playlist", id: p.id }) },
          { label: "ÇAL", run: () => playSpotify({ contextUri: p.uri }) },
          { label: pins.includes(p.id) ? "SABİTLEMEYİ KALDIR" : "SABİTLE", run: () => togglePin(p.id) },
          moveToFolderMenu(p.id),
          shareItem(p.uri),
          tasteItem(p.uri),
          { label: "", sep: true },
          ...(p.owner.id === lib.me?.id ? [{ label: "DÜZENLE", run: () => ui.set({ dialog: { kind: "editPlaylist", id: p.id } }) }, ...playlistOps(p)] : []),
          { label: "YENİLE", run: () => loadLibrary(true) },
        ])
      }
      title={p.name}
    >
      <Cover src={bestImage(p.images, 64)} size={44} label={p.name} />
      <span class="lrow-text">
        <span class="lrow-name">{p.name}</span>
        <span class="lrow-sub">
          {pins.includes(p.id) ? <Icon name="pin" size={10} class="pinned" /> : null}
          {p.owner.display_name ?? "Çalma listesi"}
        </span>
      </span>
      {ctx === p.uri && src === "spotify" ? <Icon name="volume" size={14} class="lrow-playing" /> : null}
    </button>
  );
  const TABS: [LibTab, string][] = [
    ["lists", "Liste"],
    ["artists", "Sanatçı"],
    ["albums", "Albüm"],
    ["shows", "Podcast"],
  ];
  return (
    <aside class="sidebar">
      <section class="side-box side-lib">
        <header class="lib-head">
          <button class="lib-title" onClick={() => go({ page: "library" })} title="Kitaplığı aç">
            <Icon name="library" size={18} />
            <span>Kitaplığın</span>
          </button>
          <button class="icon-btn lib-fold" title={mini ? "Kitaplığı genişlet (Alt+Shift+L)" : "Kitaplığı daralt (Alt+Shift+L)"} aria-expanded={!mini} onClick={() => setSetting("sideMini", !mini)}>
            <Icon name={mini ? "forward" : "back"} size={14} />
          </button>
        </header>
        <label class="lib-search">
          <Icon name="search" size={14} />
          <input placeholder="Kitaplıkta ara" value={filter} onInput={(e) => setFilter((e.target as HTMLInputElement).value)} />
          {filter ? (
            <button class="icon-btn" title="Temizle" onClick={() => setFilter("")}>
              <Icon name="close" size={12} />
            </button>
          ) : null}
        </label>
        <div class="lib-tabs" role="tablist">
          {TABS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} class={`lib-tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>
        <div class="lib-tools">
          <button class="lib-tool" title="Ekle" onClick={plusMenu}>
            <Icon name="plus" size={14} />
          </button>
          <button class="lib-tool sort" onClick={sortMenu} title="Sıralama ve görünüm">
            {sortLabel} <Icon name="queue" size={12} />
          </button>
        </div>
        <div class={`side-list v-${view}`} data-drop="nofolder">
          {tab === "lists" ? (
            <>
              {match("Beğenilen Şarkılar") ? (
                <button data-drop="liked" title="Beğenilen Şarkılar" class={`lrow ${route.page === "liked" ? "on" : ""}`} onClick={() => go({ page: "liked" })}>
                  <span class="lcover liked">
                    <Icon name="heart" size={18} />
                  </span>
                  <span class="lrow-text">
                    <span class="lrow-name">Beğenilen Şarkılar</span>
                    <span class="lrow-sub">
                      <Icon name="pin" size={10} class="pinned" /> Çalma listesi
                    </span>
                  </span>
                </button>
              ) : null}
              {match("Kasetçalar") ? (
                <button title="Kasetçalar" class={`lrow ${route.page === "kaset" && !(route as any).tape ? "on" : ""} ${kTape === "all" && src === "kaset" ? "playing" : ""}`} onClick={() => go({ page: "kaset" })}>
                  <span class="lcover tape">
                    <Icon name="tape" size={18} />
                  </span>
                  <span class="lrow-text">
                    <span class="lrow-name">Kasetçalar</span>
                    <span class="lrow-sub">
                      <Icon name="pin" size={10} class="pinned" /> Yerel · {tapes.count} şarkı · {tapes.tapes.length} kaset
                    </span>
                  </span>
                </button>
              ) : null}
              {tapeRows.map((t) => (
                <button
                  key={t.id}
                  title={t.name}
                  class={`lrow ${route.page === "kaset" && (route as any).tape === t.id ? "on" : ""} ${kTape === t.id && src === "kaset" ? "playing" : ""}`}
                  onClick={() => go({ page: "kaset", tape: t.id })}
                >
                  <span class="lcover tape" style={{ background: t.color ?? undefined }}>
                    <Icon name="tape" size={18} />
                  </span>
                  <span class="lrow-text">
                    <span class="lrow-name">{t.name}</span>
                    <span class="lrow-sub">Kaset · {t.track_ids.length} şarkı</span>
                  </span>
                </button>
              ))}
              {!lib.loaded ? <div class="side-loading">Yükleniyor…</div> : null}
              {/* Ararken klasörler açılır: sonuç düz liste */}
              {f ? (
                lists.map((p) => listRow(p))
              ) : (
                <>
                  {groups.pinned.map((p) => listRow(p))}
                  {groups.folders.map(({ f: fo, lists: inside }) => (
                    <Fragment key={fo.id}>
                      <button data-drop={`folder:${fo.id}`} class={`lrow folder ${fo.open ? "open" : ""}`} aria-expanded={fo.open} title={fo.name} onClick={() => toggleFolder(fo.id)} onContextMenu={(e) => openMenu(e, folderMenu(fo))}>
                        <span class="lcover fold">
                          <Icon name="folder" size={18} />
                        </span>
                        <span class="lrow-text">
                          <span class="lrow-name">{fo.name}</span>
                          <span class="lrow-sub">Klasör · {inside.length} liste</span>
                        </span>
                        <Icon name="forward" size={12} class="fold-arrow" />
                      </button>
                      {fo.open ? (
                        <div class="folder-in" data-drop={`folder:${fo.id}`}>
                          {inside.map((p) => listRow(p, true))}
                          {!inside.length ? <div class="side-loading in-folder">Boş. Bir listeyi klasörün üstüne sürükle.</div> : null}
                        </div>
                      ) : null}
                    </Fragment>
                  ))}
                  {groups.rest.map((p) => listRow(p))}
                </>
              )}
            </>
          ) : (
            <>
              {tab === "shows" && match("Bölümlerin") ? (
                <button class={`lrow ${route.page === "episodes" ? "on" : ""}`} onClick={() => go({ page: "episodes" })}>
                  <span class="lcover eps">
                    <Icon name="podcast" size={18} />
                  </span>
                  <span class="lrow-text">
                    <span class="lrow-name">Bölümlerin</span>
                    <span class="lrow-sub">
                      <Icon name="pin" size={10} class="pinned" /> Kaydedilen ve yeni bölümler
                    </span>
                  </span>
                </button>
              ) : null}
              {extra.loading && !extraRows.length ? <div class="side-loading">Yükleniyor…</div> : null}
              {extra.error ? <div class="side-loading">Spotify bu listeyi şu an vermedi.</div> : null}
              {!extra.loading && !extra.error && !extraRows.length ? <div class="side-loading">Burada henüz bir şey yok.</div> : null}
              {extraRows.map((x) => {
                const page = tab === "artists" ? "artist" : tab === "albums" ? "album" : "show";
                const on = route.page === page && (route as any).id === x.id;
                const sub = tab === "artists" ? "Sanatçı" : tab === "albums" ? (x.artists?.map((a: any) => a.name).join(", ") ?? "Albüm") : (x.publisher ?? "Podcast");
                return (
                  <button key={x.id} class={`lrow ${on ? "on" : ""} ${ctx === x.uri && src === "spotify" ? "playing" : ""}`} onClick={() => go({ page, id: x.id } as Route)} onContextMenu={(e) => openCollectionMenu(e, x.uri, x.name)} title={x.name}>
                    <Cover src={bestImage(x.images, 64)} size={44} round={tab === "artists"} label={x.name} />
                    <span class="lrow-text">
                      <span class="lrow-name">{x.name}</span>
                      <span class="lrow-sub">{sub}</span>
                    </span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      </section>
      <SideCover />
      <SideResizer />
    </aside>
  );
}

/** Sol alttaki büyük kapak paneli. Üst kenarından sürükleyerek boyutlanır, çift tık eski haline döndürür. */
const COVER_DEFAULT = 170;
function SideCover() {
  const st = useStore(settings, (x) => ({ on: x.sideCover, size: x.sideCoverSize, layout: x.sideCoverLayout }));
  const now = useNow();
  const [pos, setPos] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const [width, setWidth] = useState(300);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!st.on) return;
    const tick = () => setPos(positionNow());
    tick();
    const t = setInterval(tick, now.playing ? 500 : 2000);
    return () => clearInterval(t);
  }, [st.on, now.playing, now.item?.uri]);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(() => ref.current && setWidth(ref.current.clientWidth));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [st.on]);
  if (!st.on) return null;
  const size = drag ?? st.size;
  const startDrag = (e: PointerEvent) => {
    e.preventDefault();
    const y0 = e.clientY;
    const s0 = size;
    let cur = s0;
    const move = (ev: PointerEvent) => {
      cur = Math.max(110, Math.min(520, s0 + (y0 - ev.clientY)));
      setDrag(cur);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      setSetting("sideCoverSize", Math.round(cur));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const pixel = document.documentElement.classList.contains("pixel");
  const inner = size - (pixel ? 56 : 24);
  const stack = st.layout === "stack";
  const innerW = width - (pixel ? 32 : 24);
  // Üst üste: kapak genişliği kadar, altına ad + saat satırı sığsın.
  // Yan yana: kapak yükseklik kadar, sağdaki bilgi sütununa en az 120 piksel kalsın.
  // Dar pencerede sol sütun yalnız simgelerden oluşur: kapak o genişliğe sığar, yazılar görünmez.
  const rail = width < 130;
  const art = rail ? Math.max(40, width - 12) : stack ? Math.max(64, Math.min(innerW, inner - 44)) : Math.max(64, Math.min(inner, innerW - 132));
  const item = now.item;
  const dur = now.durationMs || 0;
  const pct = dur ? Math.min(1, pos / dur) : 0;
  const dashes = 14;
  const lit = Math.round(pct * dashes);
  const big = art >= 200;
  return (
    <section ref={ref} class={`side-box side-cover ${big ? "big" : ""} ${rail ? "rail" : stack ? "stack" : ""}`} style={{ height: rail ? "auto" : `${size}px` }}>
      <div class="sc-grip" onPointerDown={startDrag} onDblClick={() => setSetting("sideCoverSize", COVER_DEFAULT)} title="Sürükleyerek boyutlandır, çift tıklayınca eski haline döner" />
      <button class="sc-art" onClick={() => ui.set({ view: "deck" })} title="Hi-Fi görünümü (Ctrl+D)">
        <Cover src={item?.cover} size={art} label={item?.name ?? "N"} />
      </button>
      {rail ? null : stack ? (
        <div class="sc-row">
          <div class="sc-text">
            {item ? <Marquee text={item.name} class="sc-title" /> : <div class="sc-title">Bir şarkı seç</div>}
            <div class="sc-artist">{item?.artists?.map((a) => a.name).join(", ") ?? ""}</div>
          </div>
          <div class="sc-clock" title="Geçen süre">{fmtTime(pos)}</div>
        </div>
      ) : (
      <div class="sc-info">
        <div class="sc-clock" title="Geçen süre">{fmtTime(pos)}</div>
        <div class="sc-dash" aria-hidden="true">
          {Array.from({ length: dashes }, (_, k) => (
            <i key={k} class={k < lit ? "on" : ""} />
          ))}
        </div>
        {item ? <Marquee text={item.name} class="sc-title" /> : <div class="sc-title">Bir şarkı seç</div>}
        <div class="sc-artist">{item?.artists?.map((a) => a.name).join(", ") ?? ""}</div>
        {big && item?.album?.name ? <div class="sc-album">{item.album.name}</div> : null}
        <div class={`sc-state ${now.playing ? "on" : ""}`}>{item ? (now.playing ? "▶ ÇALIYOR" : "❚❚ DURDU") : ""}</div>
      </div>
      )}
      <button class="icon-btn sc-close" title="Paneli gizle (Ayarlar > Görünüm'den geri açılır)" onClick={() => {
          setSetting("sideCover", false);
          toast("KAPAK PANELİ GİZLENDİ", "info", { label: "GERİ AL", run: () => setSetting("sideCover", true) });
        }}>
        <Icon name="close" size={14} />
      </button>
    </section>
  );
}

/** Sol sütunun sağ kenarı: sürükleyerek genişlet, çift tıkla eski haline. */
export function SideResizer() {
  const start = (e: PointerEvent) => {
    e.preventDefault();
    const side = document.querySelector(".sidebar") as HTMLElement | null;
    if (!side) return;
    const x0 = e.clientX;
    const w0 = side.getBoundingClientRect().width;
    let cur = w0;
    const app = document.querySelector(".app") as HTMLElement | null;
    app?.classList.add("wide-side");
    const move = (ev: PointerEvent) => {
      cur = Math.max(220, Math.min(Math.round(window.innerWidth * 0.5), w0 + ev.clientX - x0));
      app?.style.setProperty("--side-w", `${cur}px`);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSetting("sideWidth", Math.round(cur));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return <div class="side-resizer" onPointerDown={start} onDblClick={() => setSetting("sideWidth", 0)} title="Sürükleyerek genişlet, çift tıklayınca eski haline döner" />;
}

/** Sağ panelin sol kenarı: sürükleyerek genişlet, çift tıkla eski haline. */
function RightResizer() {
  const start = (e: PointerEvent) => {
    e.preventDefault();
    const right = document.querySelector(".right") as HTMLElement | null;
    if (!right) return;
    const x0 = e.clientX;
    const w0 = right.getBoundingClientRect().width;
    let cur = w0;
    const app = document.querySelector(".app") as HTMLElement | null;
    app?.classList.add("wide-right");
    const move = (ev: PointerEvent) => {
      cur = Math.max(240, Math.min(Math.round(window.innerWidth * 0.4), w0 - (ev.clientX - x0)));
      app?.style.setProperty("--right-w", `${cur}px`);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSetting("rightWidth", Math.round(cur));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return <div class="right-resizer" onPointerDown={start} onDblClick={() => setSetting("rightWidth", 0)} title="Sürükleyerek genişlet, çift tıklayınca eski haline döner" />;
}

/** Çerçevesiz pencere için küçült / büyüt / kapat (Spotify gibi sağ üstte). */
export function WindowControls() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    if (!isTauri) return;
    let un: (() => void) | undefined;
    let dead = false;
    (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const w = getCurrentWindow();
      setMax(await w.isMaximized());
      const u = await w.onResized(async () => !dead && setMax(await w.isMaximized()));
      if (dead) u();
      else un = u;
    })().catch(() => {});
    return () => {
      dead = true;
      un?.();
    };
  }, []);
  if (!isTauri && !location.search.includes("wc")) return null; // ?wc: tarayıcı önizlemesinde de göster
  const act = (fn: "minimize" | "toggleMaximize" | "close") => async () => {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow()[fn]();
  };
  return (
    <div class="win-ctl">
      <button class="wc" title="Küçült" onClick={act("minimize")}>
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 5h10" stroke="currentColor" stroke-width="1" /></svg>
      </button>
      <button class="wc" title={max ? "Önceki boyut" : "Büyüt"} onClick={act("toggleMaximize")}>
        {max ? (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1"><path d="M2.5 2.5V.5h7v7h-2" /><rect x=".5" y="2.5" width="7" height="7" /></svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1"><rect x=".5" y=".5" width="9" height="9" /></svg>
        )}
      </button>
      <button class="wc close" title="Kapat" onClick={act("close")}>
        <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" stroke-width="1"><path d="M0 0l10 10M10 0L0 10" /></svg>
      </button>
    </div>
  );
}

/** Yeni sürüm varken sağ üstte beliren düğme: tek tıkla kurar ve yeniden başlatır. */
function UpdateButton() {
  const u = useStore(updates, (x) => x);
  if (u.phase === "idle" || u.phase === "error") return null;
  const label = u.phase === "downloading" ? `İndiriliyor %${u.pct ?? 0}` : u.phase === "installing" ? "Kuruluyor…" : "Güncelle";
  const title = u.phase === "ready" ? `Naphian ${u.version} hazır. Tıkla, kurulsun ve yeniden açılsın.` : `Naphian ${u.version}`;
  return (
    <button class={`tb-update ${u.phase}`} disabled={u.phase !== "ready"} onClick={() => void installUpdate()} title={title}>
      <Icon name="refresh" size={16} />
      <span>{label}</span>
      {u.phase === "ready" ? <span class="tb-update-dot" /> : null}
    </button>
  );
}

/** Yeni sürüm hazır olunca kendiliğinden çıkan, kapatılana kadar duran şerit. */
export function UpdateBanner() {
  const u = useStore(updates, (x) => x);
  const [hidden, setHidden] = useState("");
  if (u.phase !== "ready" && u.phase !== "installing") return null;
  if (hidden === u.version) return null;
  return (
    <div class="update-banner" role="status">
      <Icon name="refresh" size={16} />
      <span>
        <b>Yeni sürüm hazır:</b> Naphian {u.version}
      </span>
      <button class="ub-go" disabled={u.phase === "installing"} onClick={() => void installUpdate()}>
        {u.phase === "installing" ? "Kuruluyor…" : "Şimdi güncelle"}
      </button>
      {u.phase === "ready" ? (
        <button class="ub-later" onClick={() => setHidden(u.version)} title="Sağ üstteki Güncelle düğmesinden sonra da kurabilirsin">
          Sonra
        </button>
      ) : null}
    </div>
  );
}

export function TopBar() {
  const s = useStore(ui, (x) => ({ back: x.back.length, fwd: x.forward.length, route: x.route }));
  const me = useStore(library, (x) => x.me);
  const sol = useStore(soloist, (x) => ({ phase: x.phase, restoring: x.restoring }));
  const [q, setQ] = useState("");
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 10000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    // Aramadan çıkınca kutu boşalsın (Spotify gibi)
    setQ(s.route.page === "search" ? ((s.route as any).q ?? "") : "");
  }, [s.route]);
  const submit = (e: Event) => {
    e.preventDefault();
    go({ page: "search", q: q.trim() });
  };
  const status = sol.phase === "ready" ? "Bağlı" : sol.phase === "waiting_pair" ? (sol.restoring ? "Oturum yükleniyor" : "Eşleşme bekliyor") : sol.phase === "starting" ? "Başlıyor" : sol.phase === "error" ? "Motor hatası" : "Motor kapalı";
  const quick = useStore(ui, (x) => x.quick);
  const sohbetU = useStore(salon, (x) => ({ panel: x.panel, unread: x.unread }));
  const sohbet = { ...sohbetU, on: useStore(settings, (x) => x.salonOn) };
  const hush = useStore(privacy, (x) => x.on);
  const meMenu = (e: MouseEvent) =>
    openMenu(e, [
      { label: "PROFİL", run: () => go({ page: "profile" }) },
      { label: "HESAP", run: () => go({ page: "settings", tab: "hesap" }) },
      { label: "YIL ÖZETİ", run: () => go({ page: "recap" }) },
      { label: "SON DİNLEDİKLERİN", run: () => go({ page: "recent" }) },
      { label: "YENİLİKLER", run: () => go({ page: "news" }) },
      { label: "İSTATİSTİKLER", run: () => go({ page: "stats" }) },
      { label: "SES MOTORU", run: () => go({ page: "settings", tab: "motor" }) },
      { label: (hush ? "● " : "") + "GİZLİ OTURUM", run: togglePrivate },
      { label: "AYARLAR", run: () => go({ page: "settings" }) },
      { label: "YAMA NOTLARI", run: openPatchNotes },
      { label: "", sep: true },
      { label: "KOMUT PALETİ  (CTRL+K)", run: () => ui.set({ palette: true }) },
      { label: "KLAVYE KISAYOLLARI  (CTRL+/)", run: () => ui.set({ dialog: { kind: "keys" } }) },
      ...(isTauri ? [{ label: "", sep: true }, { label: "TAMAMEN KAPAT", run: () => void invoke("app_quit") }] : []),
    ]);
  return (
    <header class="topbar" data-tauri-drag-region>
      <div class="tb-left" data-tauri-drag-region>
        <button class="icon-btn round dark" disabled={!s.back} onClick={goBack} title="Geri (Alt+←)">
          <Icon name="back" />
        </button>
        <button class="icon-btn round dark" disabled={!s.fwd} onClick={goForward} title="İleri (Alt+→)">
          <Icon name="forward" />
        </button>
        <button class={`icon-btn round dark home-left ${s.route.page === "home" ? "on" : ""}`} onClick={() => go({ page: "home" })} title="Ana sayfa">
          <Icon name="home" size={18} />
        </button>
        <span class="tb-brand" data-tauri-drag-region>
          NAPHIAN<small data-tauri-drag-region>CONTROL UNIT</small>
        </span>
      </div>
      <div class="tb-center" data-tauri-drag-region>
        <form class="search-pill" onSubmit={submit}>
          <Icon name="search" size={18} />
          <input
            id="global-search"
            placeholder="Ne çalmak istiyorsun?"
            value={q}
            onInput={(e) => {
              const v = (e.target as HTMLInputElement).value;
              setQ(v);
              if (s.route.page === "search") ui.set({ route: { page: "search", q: v } });
              else if (v.trim()) go({ page: "search", q: v });
            }}
            onFocus={() => s.route.page !== "search" && q && go({ page: "search", q })}
          />
          <span class="kbd">Ctrl L</span>
          <span class="sp-sep" />
          <button type="button" class="icon-btn" title="Kitaplığa göz at" onClick={() => go({ page: "library" })}>
            <Icon name="library" size={18} />
          </button>
        </form>
      </div>
      <div class="tb-right" data-tauri-drag-region>
        <button class={`engine-dot ${sol.phase}`} onClick={() => go({ page: "settings", tab: "motor" })} title={`Ses motoru: ${status}`}>
          <span class="led" />
          <span class="engine-text">{status}</span>
        </button>
        <UpdateButton />
        <div class="clock lcd" title="Saat">
          {clock.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}
        </div>
        {sohbet.on ? (
          <button class={`tb-gear tb-sohbet ${sohbet.panel ? "on" : ""}`} onClick={() => salon.set({ panel: !sohbet.panel })} title="Sohbet">
            <Icon name="chat" size={18} />
            {sohbet.unread && !sohbet.panel ? <span class="sl-badge">{sohbet.unread > 99 ? "99+" : sohbet.unread}</span> : null}
          </button>
        ) : null}
        <PatchNotesButton />
        <button class={`tb-gear ${quick ? "on" : ""}`} onClick={() => ui.set({ quick: !quick })} title="Görünüm ve ayarlar (Ctrl+,)" aria-expanded={quick}>
          <Icon name="settings" size={18} />
        </button>
        {hush ? (
          <button class="tb-gear tb-hush on" onClick={togglePrivate} title="Gizli oturum açık: dinlediklerin Naphian'da kaydedilmiyor, Discord'da görünmüyor. Kapatmak için tıkla.">
            <Icon name="mask" size={18} />
          </button>
        ) : null}
        <button class="me" onClick={meMenu} title={me?.display_name ?? "Hesap"}>
          <Cover src={settings.get().profilePhoto || bestImage(me?.images, 40)} size={32} round label={settings.get().profileName || me?.display_name || "?"} />
        </button>
        <WindowControls />
      </div>
      <QuickSettings />
    </header>
  );
}

const FX: { id: FxMode; label: string }[] = [
  { id: "off", label: "KAPALI" },
  { id: "plak", label: "PLAK" },
  { id: "kaset", label: "KASET" },
  { id: "radyo", label: "RADYO" },
  { id: "salon", label: "SALON" },
  { id: "bas", label: "BAS+" },
  { id: "lofi", label: "LO-FI" },
  { id: "gramofon", label: "GRAMOFON" },
  { id: "konser", label: "KONSER" },
  { id: "telefon", label: "TELEFON" },
  { id: "sualti", label: "SU ALTI" },
  { id: "oyun", label: "8-BIT" },
  { id: "eko", label: "EKO" },
  { id: "uzay", label: "UZAY" },
  { id: "robot", label: "ROBOT" },
  { id: "megafon", label: "MEGAFON" },
  { id: "ruya", label: "RÜYA" },
];

/** Kaset efekti (EQ) menüsü: deck ve Çark görünümü ortak kullanır. */
function fxMenuItems(): MenuItem[] {
  const { fxMode: fx, fx16d: d16, tempo } = settings.get();
  return [
    { label: (eqActive() ? "● " : "  ") + "Ekolayzer…", run: () => ui.set({ dialog: { kind: "eq" } }) },
    { label: "", sep: true },
    // Efektlerden bağımsız iki tuş: hız (ve oda) her şarkıda geçerli kalır.
    { label: (tempo === "slowrev" ? "● " : "  ") + "Slowed + Reverb", raw: true, run: pressSlowed },
    { label: (isFast(tempo) ? "● " : "  ") + "Speed Up", raw: true, sub: SPEED_OPTS.map(([id, l]) => ({ label: (tempo === id ? "● " : "  ") + l, raw: true, run: () => setTempo(id) })) },
    { label: "", sep: true },
    ...FX.map((f) => ({ label: (fx === f.id ? "● " : "  ") + f.label, run: () => setFx(f.id) })),
    { label: "", sep: true },
    {
      label: "ETKİ",
      slider: {
        select: (s) => Math.round(s.fxAmount * 100),
        onChange: (v) => setFx(settings.get().fxMode, v / 100),
        min: 0,
        max: 100,
        step: 1,
        format: (v) => `%${v}`,
        disabledWhen: (s) => s.fxMode === "off" && !s.fx16d,
        hint: "Önce bir efekt seç",
      },
    },
    // 16D: ses kafanın etrafında döner; seçili efektin (Salon vb.) üstüne açılıp kapanır.
    { label: "", sep: true },
    { label: (d16 ? "  " : "● ") + "16D kapalı", run: () => setFx16d(false) },
    { label: (d16 ? "● " : "  ") + "16D açık", run: () => setFx16d(true) },
    ...outputMenuItems(fxMenuItems),
  ];
}

export function openFxMenu(e: MouseEvent, _isK: boolean) {
  openMenu(e, fxMenuItems());
  refreshOpenMenu(fxMenuItems);
}

export function fxLabel(): string {
  return FX.find((f) => f.id === settings.get().fxMode)?.label ?? "";
}

export function SeekBar({ durationMs }: { durationMs: number }) {
  const [pos, setPos] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const perf = useStore(settings, (s) => s.perf);
  useEffect(() => {
    // Performans moduna göre: Tasarruf 1/sn, Dengeli 4/sn, Akıcı 10/sn
    const t = setInterval(() => setPos(positionNow()), posTickMs(perf));
    return () => clearInterval(t);
  }, [perf]);
  // Klavyeyle ilerletme: tuş basılı tutulurken her adımda değil, bırakınca bir kez sarılır.
  const [nudge, setNudge] = useState<number | null>(null);
  const nudgeT = useRef<number | undefined>(undefined);
  useEffect(() => {
    setNudge(null);
    return () => clearTimeout(nudgeT.current);
  }, [durationMs]);
  const onKey = (e: KeyboardEvent) => {
    if (!durationMs || e.ctrlKey || e.altKey || e.metaKey) return;
    const cur = nudge ?? positionNow();
    const to =
      e.key === "ArrowRight" || e.key === "ArrowUp" ? cur + 5000
      : e.key === "ArrowLeft" || e.key === "ArrowDown" ? cur - 5000
      : e.key === "PageUp" ? cur + 30000
      : e.key === "PageDown" ? cur - 30000
      : e.key === "Home" ? 0
      : null;
    if (to === null) return;
    e.preventDefault();
    const ms = Math.max(0, Math.min(durationMs - 1000, to));
    setNudge(ms);
    clearTimeout(nudgeT.current);
    nudgeT.current = window.setTimeout(() => {
      seek(ms);
      setPos(ms);
      setNudge(null);
    }, 250);
  };
  const shown = drag ?? nudge ?? pos;
  const pct = durationMs ? Math.min(100, (shown / durationMs) * 100) : 0;
  const at = (e: PointerEvent) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * durationMs;
  };
  return (
    <div class="seek">
      <span class="lcd t">{fmtTime(shown)}</span>
      <div
        class="seek-bar"
        ref={bar}
        onPointerDown={(e) => {
          if (!durationMs || e.button !== 0) return;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          setDrag(at(e));
        }}
        onPointerMove={(e) => drag !== null && setDrag(at(e))}
        onPointerUp={(e) => {
          if (drag === null) return;
          seek(at(e));
          setPos(at(e));
          setDrag(null);
        }}
        // sürükleme yarıda kesilirse süre göstergesi donup kalmasın
        onPointerCancel={() => setDrag(null)}
        onLostPointerCapture={() => setDrag(null)}
        role="slider"
        tabIndex={0}
        onKeyDown={onKey}
        aria-label="Şarkı konumu"
        aria-valuemin={0}
        aria-valuemax={durationMs}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={`${fmtTime(shown)} / ${fmtTime(durationMs)}`}
      >
        <div class="seek-fill" style={{ width: `${pct}%` }} />
        <div class="seek-knob" style={{ left: `${pct}%` }} />
      </div>
      <span class="lcd t">{fmtTime(durationMs)}</span>
    </div>
  );
}

/** Merdiven biçiminde ses göstergesi: tıkla ya da sürükle. */
function StairVolume({ vol }: { vol: number }) {
  const N = 24;
  const set = (e: PointerEvent, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setVolume(Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 100));
  };
  const lit = Math.round((vol / 100) * N);
  return (
    <div
      class="stair-vol"
      role="slider"
      aria-label="Ses"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={vol}
      tabIndex={0}
      title={`Ses ${vol}`}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.metaKey) return; // Ctrl+ok genel kısayol: ikisi birden çalışmasın
        if (e.key === "ArrowRight" || e.key === "ArrowUp") setVolume(Math.min(100, vol + 5));
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") setVolume(Math.max(0, vol - 5));
      }}
      onPointerDown={(e) => {
        const el = e.currentTarget as HTMLElement;
        el.setPointerCapture(e.pointerId);
        set(e, el);
        const move = (ev: PointerEvent) => set(ev, el);
        const up = () => {
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", up);
          el.removeEventListener("pointercancel", up);
          el.removeEventListener("lostpointercapture", up);
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", up);
        el.addEventListener("lostpointercapture", up);
      }}
    >
      {Array.from({ length: N }, (_, i) => (
        <i key={i} class={i < lit ? "on" : ""} style={{ height: `${25 + (75 * (i + 1)) / N}%` }} />
      ))}
    </div>
  );
}

/** Standart görünüm: ince ses çubuğu (üstüne gelince vurgu rengi ve tutamak). */
function LineVolume({ vol }: { vol: number }) {
  const set = (e: PointerEvent, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setVolume(Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 100));
  };
  return (
    <div
      class="line-vol"
      role="slider"
      aria-label="Ses"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={vol}
      tabIndex={0}
      title={`Ses ${vol}`}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.metaKey) return; // Ctrl+ok genel kısayol: ikisi birden çalışmasın
        if (e.key === "ArrowRight" || e.key === "ArrowUp") setVolume(Math.min(100, vol + 5));
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") setVolume(Math.max(0, vol - 5));
      }}
      onPointerDown={(e) => {
        const el = e.currentTarget as HTMLElement;
        el.setPointerCapture(e.pointerId);
        el.classList.add("drag");
        set(e, el);
        const move = (ev: PointerEvent) => set(ev, el);
        const up = () => {
          el.classList.remove("drag");
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", up);
          el.removeEventListener("pointercancel", up);
          el.removeEventListener("lostpointercapture", up);
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", up);
        el.addEventListener("lostpointercapture", up);
      }}
    >
      <div class="lv-track">
        <div class="lv-fill" style={{ width: `${vol}%` }} />
        <div class="lv-knob" style={{ left: `${vol}%` }} />
      </div>
    </div>
  );
}

function Volume() {
  const vol = useStore(settings, (s) => s.volume);
  const std = useStore(settings, (s) => s.standardMode);
  const rack = useStore(settings, (s) => !!themeById(s.theme).rack && !s.standardMode);
  if (rack) return <VolumeKnob vol={vol} />;
  return (
    <div class="volume" onWheel={(e) => setVolume(vol + (e.deltaY < 0 ? 5 : -5))}>
      <button
        class="icon-btn"
        title={vol ? "Sessiz (M)" : "Sesi aç (M)"}
        onClick={toggleMute}
      >
        <Icon name={vol ? "volume" : "mute"} />
      </button>
      {std ? <LineVolume vol={vol} /> : <StairVolume vol={vol} />}
      <span class="lcd vol-n">{String(vol).padStart(2, "0")}</span>
    </div>
  );
}


export function PlayerBar() {
  const now = useNow();
  const route = useStore(ui, (s) => s.route);
  const sol = useStore(soloist, (s) => ({ shuffle: s.shuffle, repeat: s.repeat, phase: s.phase, active: s.isActive }));
  const kSet = useStore(settings, (s) => ({ shuffle: s.kasetShuffle, repeat: s.kasetRepeat, fx: s.fxMode, d16: s.fx16d, amount: s.fxAmount, panel: s.rightPanel, lsFx: true }));
  const liked = useStore(player, (s) => (now.item ? s.liked[now.item.uri] : false));
  const sleep = useStore(player, (s) => s.sleepAt !== null || s.sleepEndOfTrack);
  const rack = useStore(settings, (s) => !!themeById(s.theme).rack && !s.standardMode);
  const std = useStore(settings, (s) => s.standardMode);
  const isK = now.source === "kaset";
  const shuffle = isK ? kSet.shuffle : sol.shuffle;
  const repeat = isK ? (kSet.repeat === "all" ? "context" : kSet.repeat === "one" ? "track" : "off") : sol.repeat;

  useEffect(() => {
    if (now.item?.uri.startsWith("spotify:")) refreshLiked([now.item.uri]);
  }, [now.item?.uri]);

  const fxMenu = (e: MouseEvent) => openFxMenu(e, isK);
  const eqOn = useStore(settings, (s) => eqActive() || s.tempo !== "off");
  const mixOn = useStore(settings, (s) => s.smartMix);
  const mix = mixOn && !isK; // mixLit() ile aynı koşul
  const episode = !isK && !!now.item?.uri.startsWith("spotify:episode:");
  const mixItem: MenuItem = { label: (mixOn ? "● " : "  ") + "AKILLI MİX", run: toggleSmartMix };
  const shuffleMenu = (e: MouseEvent) => openMenu(e, [{ label: (shuffle ? "● " : "  ") + "KARIŞTIR", run: toggleShuffle }, mixItem]);

  const tools = [
          <button key="t0" class={`tbtn ${kSet.panel ? "lit" : ""}`} onClick={() => setSetting("rightPanel", !kSet.panel)} title="Şimdi çalıyor paneli" data-l="PANEL">
            <Icon name="panel" />
          </button>,
          <button key="t1" class={`tbtn ${route.page === "lyrics" ? "lit" : ""}`} onClick={() => togglePage({ page: "lyrics" })} title={route.page === "lyrics" ? "Sözleri kapat" : "Sözler"} data-l="SÖZ">
            <Icon name="mic" />
          </button>,
          <button key="t2" data-drop="queue" class={`tbtn ${route.page === "queue" ? "lit" : ""}`} onClick={() => togglePage({ page: "queue" })} title={route.page === "queue" ? "Sırayı kapat" : "Sıra"} data-l="SIRA">
            <Icon name="queue" />
          </button>,
          ...(rack
            ? []
            : [
                <button key="td" class="tbtn t-dev" onClick={openDevices} title="Bir cihaza bağlan" data-l="CİHAZ">
                  <Icon name="devices" />
                </button>,
              ]),
          <button key="t3" class={`tbtn t-sleep ${sleep ? "lit" : ""}`} onClick={() => ui.set({ dialog: { kind: "sleep" } })} title="Uyku zamanlayıcısı" data-l="UYKU">
            <Icon name="moon" />
          </button>,
          <button key="t4" class={`tbtn ${eqOn || (kSet.fx !== "off" || kSet.d16) && (isK || kSet.lsFx) ? "lit" : ""} ${isK || kSet.lsFx ? "" : "dim"}`} onClick={fxMenu} data-l="EQ" title={`Ekolayzer ve efekt: ${FX.find((f) => f.id === kSet.fx)?.label}`}>
            <Icon name="fx" />
          </button>,
          <button key="t5"
            class="tbtn"
            title="Daha fazla"
            data-l="DAHA"
            onClick={(e) =>
              openMenu(e, [
                ...(std ? [{ label: "DİNLEME MODU  (F11)", run: () => ui.set({ view: "listen" }) }] : []),
                ...(rack ? [{ label: "BİR CİHAZA BAĞLAN…", run: () => void openDevices(e) }] : []),
                mixItem,
                ...(!isK && now.item?.uri.startsWith("spotify:track:") ? [{ label: "ÇALAN ŞARKIYI LİSTEYE EKLE…", run: () => ui.set({ dialog: { kind: "addToPlaylist", uris: [now.item!.uri] } }) }] : []),
                { label: "MİNİ OYNATICI  (CTRL+SHIFT+M)", run: enterMini },
                { label: "HI-FI GÖRÜNÜMÜ  (CTRL+D)", run: () => ui.set({ view: "deck" }) },
                { label: "ÇALAN ŞARKIYA GİT  (ALT+SHIFT+J)", run: jumpToPlaying },
                { label: "SÖZLER SAYFASI", run: () => go({ page: "lyrics" }) },
                { label: "UYKU ZAMANLAYICISI…", run: () => ui.set({ dialog: { kind: "sleep" } }) },
                { label: "SES MOTORU", run: () => go({ page: "settings", tab: "motor" }) },
              ])
            }
          >
            <Icon name="more" />
          </button>,
          ...(std
            ? [
                <button key="tm" class="tbtn t-mini" onClick={enterMini} title="Mini oynatıcı (Ctrl+Shift+M)" data-l="MİNİ">
                  <Icon name="mini" />
                </button>,
                <button key="t6" class="tbtn t-full" onClick={() => ui.set({ view: "listen" })} title="Dinleme modu (F11)" data-l="TAM">
                  <Icon name="expand" />
                </button>,
              ]
            : []),
  ];

  const nowMenu = (e: MouseEvent) => {
    const items = !isK && now.item ? nowItemMenuItems(now.item) : null;
    if (items) openMenu(e, [{ label: "ÇALAN ŞARKIYA GİT", icon: "queue", run: jumpToPlaying }, ...items.slice(1)]);
  };

  if (rack) return <HifiDeck episode={episode} onShuffleMenu={shuffleMenu} mix={mix} shuffle={shuffle} repeat={repeat} liked={!!liked} isK={isK} tools={tools} />;

  return (
    <footer class="deck">
      <div class="deck-now" onContextMenu={nowMenu}>
        {now.item ? (
          <>
            <button class="deck-cover" onClick={() => ui.set({ view: std ? "listen" : "deck" })} title={std ? "Dinleme modu (F11)" : "Hi-Fi görünümü (Ctrl+D)"}>
              <Cover src={now.item.cover} size={56} label={now.item.name} />
              <span class="deck-cover-hint">
                <Icon name="expand" size={14} />
              </span>
            </button>
            <div class="deck-text">
              <Marquee text={now.item.name} class="deck-title" />
              <div class="deck-artist">
                {(now.item.artists ?? []).map((a, i) => (
                  <span key={i}>
                    {i ? ", " : ""}
                    <a onClick={() => a.uri?.startsWith("spotify:artist:") && go({ page: "artist", id: idFromUri(a.uri) })}>{a.name}</a>
                  </span>
                ))}
              </div>
              <span class={`dev-tag ${isK || sol.active ? "here" : ""}`}>{isK ? "KASET · BU BİLGİSAYAR" : sol.active ? "NAPHIAN'DA ÇALIYOR" : "BAŞKA CİHAZDA ÇALIYOR"}</span>
            </div>
            {now.item ? (
              <>
                <button class={`like ${liked ? "on" : ""}`} title={liked ? "Beğenilenlerden çıkar (Ctrl+S)" : "Beğenilenlere ekle (Ctrl+S)"} onClick={() => setLiked([now.item!.uri], !liked)}>
                  <Icon name={liked ? "heart" : "heartOutline"} />
                </button>
                {episode || isK ? null : (
                  <button class="like add" title="Çalma listesine ekle" onClick={() => ui.set({ dialog: { kind: "addToPlaylist", uris: [now.item!.uri] } })}>
                    <Icon name="plus" />
                  </button>
                )}
              </>
            ) : null}
          </>
        ) : (
          <div class="deck-idle">
            <span class="lcd">{sol.phase === "ready" ? "ÇALMAYA HAZIR" : "BİR ŞARKI SEÇ"}</span>
          </div>
        )}
      </div>

      <div class="deck-center">
        <div class="transport">
          {episode ? (
            <button class="tbtn" onClick={() => seekBy(-15000)} title="15 saniye geri (Shift+←)">
              <Icon name="back15" size={18} />
            </button>
          ) : (
            <button class={`tbtn ${shuffle || mix ? "lit" : ""}`} onClick={pressShuffle} onContextMenu={shuffleMenu} title={`${mix ? "Akıllı Mix'i kapat" : shuffle ? "Karıştırmayı kapat" : "Karıştır"} (Ctrl+Shift+S) · sağ tık: Akıllı Mix${mix ? " açık" : ""}`}>
              <Icon name={mix ? "mixSmart" : "shuffle"} />
            </button>
          )}
          <button class="tbtn" onClick={prev} title="Önceki (Ctrl+←)">
            <Icon name="prev" />
          </button>
          <button class="play-btn" onClick={togglePlay} title={now.playing ? "Duraklat (Boşluk)" : "Çal (Boşluk)"}>
            <Icon name={now.playing ? "pause" : "play"} size={16} />
          </button>
          <button class="tbtn" onClick={next} title="Sonraki (Ctrl+→)">
            <Icon name="next" />
          </button>
          {episode ? (
            <button class="tbtn" onClick={() => seekBy(15000)} title="15 saniye ileri (Shift+→)">
              <Icon name="fwd15" size={18} />
            </button>
          ) : (
            <button class={`tbtn ${repeat !== "off" ? "lit" : ""}`} onClick={cycleRepeat} title={repeat === "track" ? "Tekrar: şarkı" : repeat === "context" ? "Tekrar: liste" : "Tekrarla"}>
              <Icon name={repeat === "track" ? "repeatOne" : "repeat"} />
            </button>
          )}
        </div>
        <SeekBar durationMs={now.durationMs} />
      </div>

      <div class="deck-right">
        <div class="deck-tools">
          {tools}
        </div>
        <Volume />
      </div>
    </footer>
  );
}

function MiniLyrics() {
  const now = useNow();
  const [lyr, setLyr] = useState<Lyrics | null | undefined>(undefined);
  const [idx, setIdx] = useState(-1);
  useEffect(() => {
    setLyr(undefined);
    setIdx(-1);
    if (!now.item) return;
    let alive = true;
    getLyrics(now.item.name, now.item.artists[0]?.name ?? "", now.item.album?.name ?? "", now.item.durationMs).then((l) => alive && setLyr(l));
    return () => {
      alive = false;
    };
  }, [now.item?.uri, now.item?.name, now.item?.artists[0]?.name]);
  useEffect(() => {
    if (!lyr?.synced) return;
    const t = setInterval(() => setIdx(lineIndex(lyr.synced!, positionNow())), 250);
    return () => clearInterval(t);
  }, [lyr]);
  if (!now.item) return null;
  const lines = lyr?.synced;
  return (
    <button class="mini-lyrics" onClick={() => go({ page: "lyrics" })} title="Sözler sayfası">
      {lyr === undefined ? (
        <span class="dim">SÖZLER ARANIYOR…</span>
      ) : lyr?.instrumental ? (
        <span class="dim">♪ ENSTRÜMANTAL ♪</span>
      ) : lines && lines.length ? (
        <>
          <span class="ml-prev">{lines[idx - 1]?.text ?? ""}</span>
          <span class="ml-cur">{lines[idx]?.text || "♪"}</span>
          <span class="ml-next">{lines[idx + 1]?.text ?? ""}</span>
        </>
      ) : lyr?.plain ? (
        <span class="dim">SÖZLER VAR (ZAMANLAMASIZ)</span>
      ) : (
        <span class="dim">SÖZ BULUNAMADI</span>
      )}
    </button>
  );
}


export function RightPanel() {
  const now = useNow();
  const up = useStore(soloist, (s) => s.upcoming.slice(0, 4));
  const auto = useStore(settings, (s) => s.autoplayOn);
  const k = useStore(kaset, (s) => ({ queue: s.queue, index: s.index, lib: s.library }));
  const ctxName = useStore(soloist, (s) => s.contextName);
  const salonOn = useStore(settings, (s) => s.salonOn);
  const liked = useStore(player, (s) => (now.item ? !!s.liked[now.item.uri] : false));
  const rack = useStore(settings, (s) => !!themeById(s.theme).rack && !s.standardMode);
  const isK = now.source === "kaset";
  const nextItems = isK
    ? k.queue.slice(k.index + 1, k.index + 5).map((id, i) => {
        const t = k.lib.tracks.find((x) => x.id === id);
        return { key: id, name: t?.title ?? "?", artist: t?.artist ?? "", cover: undefined as string | undefined, play: () => jumpKaset(k.index + 1 + i) };
      })
    : up.filter((q) => auto || q.source !== "autoplay").map((q, i) => ({ key: q.uid, name: q.item.name, artist: (q.item.artists ?? []).map((a) => a.name).join(", "), cover: q.item.cover, play: () => void playFromUpcoming(i) }));
  return (
    <aside class="right">
      <RightResizer />
      <header class="rp-top">
        <button class="rp-ctxname" title="Çalan şarkının listesine git (Alt+Shift+J)" onClick={jumpToPlaying}>
          {isK ? "Kasetler" : ctxName ?? "Şimdi çalıyor"}
        </button>
        {salonOn ? (
          <button class="icon-btn rp-chat" title="Sohbete geç" onClick={() => salon.set({ panel: true })}>
            <Icon name="chat" size={15} />
          </button>
        ) : null}
        <button class="icon-btn" title="Paneli kapat" onClick={() => setSetting("rightPanel", false)}>
          <Icon name="close" size={14} />
        </button>
      </header>
      <div class="rp-scroll">
        <div class="rp-cover">
          <Cover src={now.item?.cover} size="100%" label={now.item?.name ?? ""} />
        </div>
        <div class="rp-titlerow">
          <div class="rp-titles">
            <Marquee text={now.item?.name ?? "—"} class="rp-title" />
            <div class="rp-artist">{now.item?.artists?.map((a) => a.name).join(", ")}</div>
          </div>
          {now.item ? (
            <button class={`like ${liked ? "on" : ""}`} onClick={() => setLiked([now.item!.uri], !liked)} title="Beğen">
              <Icon name={liked ? "heart" : "heartOutline"} />
            </button>
          ) : null}
        </div>

        <section class="rp-card">
          <header class="rp-card-head">
            <span>Sözler</span>
            <button class="link" onClick={() => go({ page: "lyrics" })}>
              Tümünü göster
            </button>
          </header>
          <MiniLyrics />
        </section>

        {rack ? (
          <section class="rp-card rp-info">
            <header class="rp-card-head">
              <span>Şarkı bilgisi</span>
            </header>
            <InfoLcd item={now.item} source={now.source} />
          </section>
        ) : (
          <section class="rp-card">
            <header class="rp-card-head">
              <span>Seviye</span>
              <span class="dim small">{isK ? "gerçek ses" : "temsili"}</span>
            </header>
            <VuMeters class="rp-vu" />
            <Spectrum bars={24} height={30} />
          </section>
        )}

        {isK ? null : <AboutArtist uri={now.item?.artists?.[0]?.uri} />}

        <section class="rp-card">
          <header class="rp-card-head">
            <span>Sırada</span>
            <button class="link" onClick={() => go({ page: "queue" })}>
              Sırayı aç
            </button>
          </header>
          {nextItems.length === 0 ? <div class="dim small">Sıra boş</div> : null}
          {nextItems.map((n) => (
            <button class="rp-row" key={n.key} title={`${n.name}: bu şarkıya geç`} onClick={n.play}>
              <Cover src={n.cover} size={40} label={n.name} />
              <span class="tt">
                <span class="t-name">{n.name}</span>
                <span class="t-artist">{n.artist}</span>
              </span>
            </button>
          ))}
        </section>
      </div>
    </aside>
  );
}
