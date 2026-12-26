// Çark: sol pencere (Playlists). Normal görünümdeki kitaplık sekmeleri + Kaset sekmesi,
// cihazın diliyle: metal sekme tuşları, gömme arama yuvası, numaralı satırlar.
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import { Cover, useRetryOnline } from "../components/common";
import { SORT_NAMES, playedLists, sortLib } from "../lib/recentLists";
import { loadLibTab } from "../components/Layout";
import { useStore } from "../lib/store";
import { setSetting, settings } from "../lib/settings";
import { library, loadLibrary } from "../lib/library";
import { kaset } from "../lib/kaset";
import { folderMenu, groupLists, newFolder, toggleFolder, type ListFolder } from "../lib/folders";
import { bestImage } from "../lib/spotify";
import { openMenu, toastError, ui } from "../lib/ui";
import type { Playlist } from "../lib/types";

export type WTab = "lists" | "artists" | "albums" | "shows" | "tapes";

const TABS: [WTab, string][] = [
  ["lists", "LİSTE"],
  ["artists", "SANATÇI"],
  ["albums", "ALBÜM"],
  ["shows", "PODCAST"],
  ["tapes", "KASET"],
];

function readTab(): WTab {
  try {
    const t = localStorage.getItem("wheel.libTab") as WTab | null;
    if (t && TABS.some(([k]) => k === t)) return t;
  } catch {}
  return "lists";
}

const ORDER_KEY = (t: WTab) => `wheel.order.${t}`;
/** Çalma listeleri: sabitliler en üstte (son sabitlenen en başta), kalanlar panelde elle verilen sırayla. */
export function orderPlaylists<T extends { id: string }>(list: T[], pins: string[]): T[] {
  const pos = new Map(readOrder("lists").map((k, i) => [k, i]));
  const base = new Map(list.map((p, i) => [p.id, i]));
  const rank = (p: T) => (pos.has(p.id) ? pos.get(p.id)! : pos.size + base.get(p.id)!);
  const pinned = pins.map((id) => list.find((p) => p.id === id)).filter((p): p is T => !!p);
  return [...pinned, ...list.filter((p) => !pins.includes(p.id)).sort((x, y) => rank(x) - rank(y))];
}
function readOrder(t: WTab): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(ORDER_KEY(t)) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
const HOLD_MS = 280;

export interface LibActions {
  active: string;
  openLiked: () => void;
  openPlaylist: (p: Playlist) => void;
  openArtist: (uri: string, name: string) => void;
  openAlbum: (uri: string, name: string) => void;
  openTape: (id: string | null, name: string) => void;
  /** Kaydedilen ve yeni podcast bölümleri */
  openEpisodes: () => void;
  /** sağ tık: öğe çaların ekranında seçenekleriyle açılır */
  onOptions: (o: WOpt) => void;
  /** çift tık: öğeyi hemen çal */
  onPlay?: (o: WOpt) => void;
}

export type WOpt =
  | { kind: "liked" }
  | { kind: "playlist"; p: Playlist }
  | { kind: "artist" | "album" | "show"; uri: string; name: string; cover?: string; sub: string }
  | { kind: "tape"; id: string | null; name: string; count: number };

interface Row {
  key: string;
  active: string;
  name: string;
  sub: string;
  cover?: string;
  icon?: "heart" | "tape" | "folder" | "podcast";
  color?: string | null;
  round?: boolean;
  run: () => void;
  pin?: boolean;
  /** Klasör satırı: tıklayınca altındaki listeler açılır */
  folder?: ListFolder;
  /** Klasörün içindeki liste */
  inside?: boolean;
  opt?: WOpt;
}

export function WheelLibrary(a: LibActions) {
  const pins = useStore(settings, (s) => s.wheelPins ?? []);
  const folders = useStore(settings, (s) => s.listFolders);
  const lib = useStore(library, (s) => ({ playlists: s.playlists, loaded: s.loaded }));
  const savedRev = useStore(library, (s) => s.savedRev);
  const tapes = useStore(kaset, (s) => s.library);
  const [tab, setTabRaw] = useState<WTab>(readTab);
  const [filter, setFilter] = useState("");
  const sort = useStore(settings, (s) => s.libSort);
  useStore(playedLists, (s) => (sort === "recent" ? s.at : null));
  const [extra, setExtra] = useState<{ tab: WTab; items: any[]; loading: boolean; error: boolean }>({ tab: "lists", items: [], loading: false, error: false });
  const [again, setAgain] = useState(0);
  const setTab = (t: WTab) => {
    setTabRaw(t);
    try {
      localStorage.setItem("wheel.libTab", t);
    } catch {}
  };
  const [order, setOrder] = useState<string[]>(() => readOrder(readTab()));
  useEffect(() => setOrder(readOrder(tab)), [tab]);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const hold = useRef<{ timer: number; x: number; y: number; move: (e: PointerEvent) => void } | null>(null);
  const dragged = useRef(0);
  const listEl = useRef<HTMLDivElement>(null);
  const restRef = useRef<Row[]>([]);
  const pinCount = useRef(0);
  const targetAt = (y: number) => {
    const els = [...(listEl.current?.querySelectorAll<HTMLElement>(".wlb-row.dr") ?? [])];
    let t = els.length - 1;
    for (let k = 0; k < els.length; k++) {
      const r = els[k].getBoundingClientRect();
      if (y < r.top + r.height / 2) {
        t = k;
        break;
      }
    }
    return Math.max(0, t);
  };
  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const to = targetAt(e.clientY);
      if (to !== d.to) setDrag({ from: d.from, to });
      const sc = listEl.current;
      if (sc) {
        const r = sc.getBoundingClientRect();
        if (e.clientY < r.top + 36) sc.scrollTop -= 10;
        else if (e.clientY > r.bottom - 36) sc.scrollTop += 10;
      }
    };
    const up = () => {
      const d = dragRef.current;
      setDrag(null);
      document.body.classList.remove("q-dragging");
      dragged.current = Date.now();
      if (d && d.from !== d.to) {
        // restRef zaten yeni düzende (sürüklerken öyle çizildi)
        const next = restRef.current.map((r) => r.key);
        setOrder(next);
        try {
          localStorage.setItem(ORDER_KEY(tab), JSON.stringify(next));
        } catch {}
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    window.addEventListener("pointercancel", up, { once: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [!!drag]);
  // basılı tutunca ya da basılıyken yukarı/aşağı çekince sürükleme başlar
  const down = (e: PointerEvent, i: number) => {
    if (e.button !== 0) return;
    const start = () => {
      cancelHold();
      setDrag({ from: i, to: i });
      document.body.classList.add("q-dragging");
    };
    const x = e.clientX,
      y = e.clientY;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientY - y) > 8 && Math.abs(ev.clientY - y) > Math.abs(ev.clientX - x)) start();
      else if (Math.abs(ev.clientX - x) > 14) cancelHold();
    };
    const timer = window.setTimeout(start, HOLD_MS);
    hold.current = { timer, x, y, move };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", cancelHold, { once: true });
    window.addEventListener("pointercancel", cancelHold, { once: true });
  };
  const cancelHold = () => {
    const h = hold.current;
    if (!h) return;
    clearTimeout(h.timer);
    window.removeEventListener("pointermove", h.move);
    window.removeEventListener("pointerup", cancelHold);
    window.removeEventListener("pointercancel", cancelHold);
    hold.current = null;
  };

  useEffect(() => {
    if (tab === "lists" || tab === "tapes") return;
    let alive = true;
    setExtra((x) => ({ tab, items: x.tab === tab ? x.items : [], loading: true, error: false }));
    loadLibTab(tab)
      .then((items) => alive && setExtra({ tab, items, loading: false, error: false }))
      .catch(() => alive && setExtra({ tab, items: [], loading: false, error: true }));
    return () => {
      alive = false;
    };
  }, [tab, savedRev, again]);
  useRetryOnline(extra.error, () => setAgain((n) => n + 1));

  let rows: Row[] = [];
  if (tab === "lists") {
    const pl = (p: Playlist, more?: Partial<Row>): Row => ({ key: p.id, active: `pl:${p.id}`, name: p.name, sub: p.owner.display_name ?? "Çalma listesi", cover: bestImage(p.images, 64), run: () => a.openPlaylist(p), opt: { kind: "playlist", p }, ...more });
    // Ararken klasörler açılır, sonuç düz liste olur
    const g = groupLists(sort === "custom" ? lib.playlists : [...lib.playlists].sort((x, y) => x.name.localeCompare(y.name, "tr") * (sort === "az" ? 1 : -1)), pins, filter ? [] : folders, sort !== "custom");
    rows = [
      { key: "liked", active: "liked", name: "Beğenilen Şarkılar", sub: "Çalma listesi", icon: "heart", run: a.openLiked, pin: true, opt: { kind: "liked" } },
      ...g.pinned.map((p) => pl(p, { pin: true })),
      ...g.folders.flatMap(({ f: fo, lists }): Row[] => [
        { key: fo.id, active: fo.id, name: fo.name, sub: `Klasör · ${lists.length} liste`, icon: "folder", run: () => toggleFolder(fo.id), pin: true, folder: fo },
        ...(fo.open ? lists.map((p) => pl(p, { key: `f:${p.id}`, pin: true, inside: true })) : []),
      ]),
      ...g.rest.map((p) => pl(p)),
    ];
  } else if (tab === "tapes") {
    rows = [
      { key: "all", active: "tape:all", name: "Kasetçalar", sub: `Yerel · ${tapes.tracks.length} şarkı · ${tapes.tapes.length} kaset`, icon: "tape", run: () => a.openTape(null, "Kasetçalar"), pin: true, opt: { kind: "tape", id: null, name: "Kasetçalar", count: tapes.tracks.length } },
      ...tapes.tapes.map((t) => ({ key: t.id, active: `tape:${t.id}`, name: t.name, sub: `Kaset · ${t.track_ids.length} şarkı`, icon: "tape" as const, color: t.color, run: () => a.openTape(t.id, t.name), opt: { kind: "tape", id: t.id, name: t.name, count: t.track_ids.length } as WOpt })),
    ];
  } else if (extra.tab === tab) {
    rows = extra.items.map((x): Row => {
      const kind = tab === "artists" ? "artist" : tab === "albums" ? "album" : "show";
      const sub = tab === "artists" ? "Sanatçı" : tab === "albums" ? (x.artists?.map((r: any) => r.name).join(", ") ?? "Albüm") : (x.publisher ?? "Podcast");
      return {
        opt: { kind, uri: x.uri, name: x.name ?? "", cover: bestImage(x.images, 128), sub },
        key: x.id,
        active: `${kind}:${x.id}`,
        name: x.name ?? "",
        sub: tab === "artists" ? "Sanatçı" : tab === "albums" ? (x.artists?.map((r: any) => r.name).join(", ") ?? "Albüm") : (x.publisher ?? "Podcast"),
        cover: bestImage(x.images, 64),
        round: tab === "artists",
        run: () => (tab === "artists" ? a.openArtist(x.uri, x.name) : a.openAlbum(x.uri, x.name)),
      };
    });
    if (tab === "shows") rows.unshift({ key: "episodes", active: "episodes", name: "Bölümlerin", sub: "Kaydedilen ve yeni bölümler", icon: "podcast", run: a.openEpisodes, pin: true });
  }
  const f = filter.toLocaleLowerCase("tr-TR");
  const pinned = rows.filter((r) => r.pin && (!f || r.name.toLocaleLowerCase("tr-TR").includes(f)));
  let rest = rows.filter((r) => !r.pin && (!f || r.name.toLocaleLowerCase("tr-TR").includes(f)));
  if (sort !== "custom") rest = sortLib(rest, sort, (r) => ({ name: r.name, uri: r.opt?.kind === "playlist" ? r.opt.p.uri : r.opt && "uri" in r.opt ? r.opt.uri : undefined, owner: r.sub }));
  else {
    // özel sıra: basılı tutup sürükleyerek kaydedilen düzen (bu bilgisayarda saklanır)
    const pos = new Map(order.map((k, i) => [k, i]));
    const base = new Map(rest.map((r, i) => [r.key, i]));
    const rank = (r: Row) => (pos.has(r.key) ? pos.get(r.key)! : order.length + base.get(r.key)!);
    rest = [...rest].sort((x, y) => rank(x) - rank(y));
  }
  const canDrag = sort === "custom" && !f;
  if (drag) {
    const [x] = rest.splice(drag.from, 1);
    rest.splice(drag.to, 0, x);
  }
  const shown = [...pinned, ...rest];
  restRef.current = rest;
  pinCount.current = pinned.length;
  const loading = (tab === "lists" && !lib.loaded) || (tab !== "lists" && tab !== "tapes" && extra.loading);
  const sortLabel = { custom: "ÖZEL", recent: "SON", owner: "KİŞİ", az: "A→Z", za: "Z→A" }[sort];
  const plus = (e: MouseEvent) =>
    openMenu(e, [
      { label: "YENİ ÇALMA LİSTESİ", run: () => ui.set({ dialog: { kind: "newPlaylist" } }) },
      { label: "BAŞKA UYGULAMADAN LİSTE TAŞI", run: () => ui.set({ dialog: { kind: "listImport" } }) },
      { label: "YENİ KLASÖR", run: () => newFolder() },
      {
        label: "KİTAPLIĞI YENİLE",
        run: () => {
          loadLibrary(true);
          if (tab !== "lists" && tab !== "tapes") loadLibTab(tab, true).then((items) => setExtra((x) => (x.tab === tab ? { tab, items, loading: false, error: false } : x))).catch(toastError);
        },
      },
    ]);

  return (
    <div class="wlb">
      <div class="wlb-tabs" role="tablist">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} class={`wlb-tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
            <i />
            {l}
          </button>
        ))}
      </div>
      <div class="wlb-bar">
        <label class="wlb-search">
          <Icon name="search" size={12} />
          <input placeholder="Kitaplıkta ara" value={filter} onInput={(e) => setFilter((e.target as HTMLInputElement).value)} />
          {filter ? (
            <button class="wlb-x" title="Temizle" onClick={() => setFilter("")}>
              <Icon name="close" size={10} />
            </button>
          ) : null}
        </label>
        <button class="wlb-key" onClick={(e) => openMenu(e, SORT_NAMES.map(([k, l]) => ({ label: (sort === k ? "● " : "  ") + l, raw: true, run: () => setSetting("libSort", k) })))} title={`Sıralama: ${SORT_NAMES.find(([k]) => k === sort)?.[1]}`}>
          {sortLabel}
        </button>
        <button class="wlb-key sq" onClick={plus} title="Ekle / yenile">
          <Icon name="plus" size={12} />
        </button>
      </div>
      <div class={`wlb-list ${drag ? "dragging" : ""}`} ref={listEl}>
        {loading && !shown.length ? <div class="wlb-note">Yükleniyor…</div> : null}
        {extra.error && extra.tab === tab ? <div class="wlb-note">Spotify bu listeyi şu an vermedi.</div> : null}
        {!loading && !shown.length && !(extra.error && extra.tab === tab) ? <div class="wlb-note">{f ? "Eşleşen yok" : "Burada henüz bir şey yok"}</div> : null}
        {shown.map((r, i) => {
          const ri = i - pinned.length;
          const dr = canDrag && !r.pin;
          return (
          <button
            key={r.key}
            class={`wlb-row ${a.active === r.active ? "on" : ""} ${dr ? "dr" : ""} ${drag && ri === drag.to ? "lift" : ""} ${r.inside ? "in-folder" : ""} ${r.folder?.open ? "open" : ""}`}
            onClick={() => {
              if (Date.now() - dragged.current < 250) return;
              r.run();
            }}
            onDblClick={() => {
              if (Date.now() - dragged.current < 250) return;
              if (r.opt) a.onPlay?.(r.opt);
            }}
            onPointerDown={dr ? (e) => down(e, ri) : undefined}
            onDragStart={(e) => e.preventDefault()}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (r.folder) openMenu(e, folderMenu(r.folder));
              else if (r.opt) a.onOptions(r.opt);
            }}
            title={r.folder ? `${r.name} · sağ tık: klasör seçenekleri` : dr ? `${r.name} · çift tık: çal · basılı tutup sürükle: yerini değiştir · sağ tık: seçenekler` : `${r.name} · çift tık: çal · sağ tık: seçenekler`}
          >
            {r.icon ? (
              <span class={`wlb-ic ${r.icon}`} style={r.color ? { background: r.color } : undefined}>
                <Icon name={r.icon} size={15} />
              </span>
            ) : (
              <Cover src={r.cover} size={46} round={r.round} label={r.name} />
            )}
            <span class="wlb-t">
              <span class="wlb-name">
                {r.opt?.kind === "playlist" && pins.includes(r.opt.p.id) ? (
                  <span class="wlb-pin" title="Sabitli">
                    <Icon name="pin" size={11} />
                  </span>
                ) : null}
                {r.name}
              </span>
              <span class="wlb-sub">{r.sub}</span>
            </span>
          </button>
          );
        })}
      </div>
    </div>
  );
}
