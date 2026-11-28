// Çark: sol pencere (Playlists). Normal görünümdeki kitaplık sekmeleri + Kaset sekmesi,
// cihazın diliyle: metal sekme tuşları, gömme arama yuvası, numaralı satırlar.
import { useEffect, useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import { Cover } from "../components/common";
import { loadLibTab } from "../components/Layout";
import { useStore } from "../lib/store";
import { library, loadLibrary } from "../lib/library";
import { kaset } from "../lib/kaset";
import { bestImage } from "../lib/spotify";
import { openMenu, ui } from "../lib/ui";
import type { Playlist } from "../lib/types";

export type WTab = "lists" | "artists" | "albums" | "shows" | "tapes";
type Sort = "custom" | "az" | "za";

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

export interface LibActions {
  active: string;
  openLiked: () => void;
  openPlaylist: (p: Playlist) => void;
  openArtist: (uri: string, name: string) => void;
  openAlbum: (uri: string, name: string) => void;
  openTape: (id: string | null, name: string) => void;
  /** sağ tık: öğe çaların ekranında seçenekleriyle açılır */
  onOptions: (o: WOpt) => void;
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
  icon?: "heart" | "tape";
  color?: string | null;
  round?: boolean;
  run: () => void;
  pin?: boolean;
  opt: WOpt;
}

export function WheelLibrary(a: LibActions) {
  const lib = useStore(library, (s) => ({ playlists: s.playlists, loaded: s.loaded }));
  const tapes = useStore(kaset, (s) => s.library);
  const [tab, setTabRaw] = useState<WTab>(readTab);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<Sort>("custom");
  const [extra, setExtra] = useState<{ tab: WTab; items: any[]; loading: boolean; error: boolean }>({ tab: "lists", items: [], loading: false, error: false });
  const setTab = (t: WTab) => {
    setTabRaw(t);
    try {
      localStorage.setItem("wheel.libTab", t);
    } catch {}
  };
  useEffect(() => {
    if (tab === "lists" || tab === "tapes") return;
    let alive = true;
    setExtra({ tab, items: [], loading: true, error: false });
    loadLibTab(tab)
      .then((items) => alive && setExtra({ tab, items, loading: false, error: false }))
      .catch(() => alive && setExtra({ tab, items: [], loading: false, error: true }));
    return () => {
      alive = false;
    };
  }, [tab]);

  let rows: Row[] = [];
  if (tab === "lists") {
    rows = [
      { key: "liked", active: "liked", name: "Beğenilen Şarkılar", sub: "Çalma listesi", icon: "heart", run: a.openLiked, pin: true, opt: { kind: "liked" } },
      ...lib.playlists.map((p) => ({ key: p.id, active: `pl:${p.id}`, name: p.name, sub: p.owner.display_name ?? "Çalma listesi", cover: bestImage(p.images, 64), run: () => a.openPlaylist(p), opt: { kind: "playlist", p } as WOpt })),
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
  }
  const f = filter.toLocaleLowerCase("tr-TR");
  const pinned = rows.filter((r) => r.pin && (!f || r.name.toLocaleLowerCase("tr-TR").includes(f)));
  let rest = rows.filter((r) => !r.pin && (!f || r.name.toLocaleLowerCase("tr-TR").includes(f)));
  if (sort !== "custom") rest = [...rest].sort((x, y) => x.name.localeCompare(y.name, "tr") * (sort === "az" ? 1 : -1));
  const shown = [...pinned, ...rest];
  const loading = (tab === "lists" && !lib.loaded) || (tab !== "lists" && tab !== "tapes" && extra.loading);
  const nextSort: Record<Sort, Sort> = { custom: "az", az: "za", za: "custom" };
  const sortLabel = sort === "custom" ? "ÖZEL" : sort === "az" ? "A→Z" : "Z→A";
  const plus = (e: MouseEvent) =>
    openMenu(e, [
      { label: "YENİ ÇALMA LİSTESİ", run: () => ui.set({ dialog: { kind: "newPlaylist" } }) },
      {
        label: "KİTAPLIĞI YENİLE",
        run: () => {
          loadLibrary(true);
          if (tab !== "lists" && tab !== "tapes") loadLibTab(tab, true).then((items) => setExtra({ tab, items, loading: false, error: false }));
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
        <button class="wlb-key" onClick={() => setSort(nextSort[sort])} title="Sıralama: özel sıra, A→Z, Z→A">
          {sortLabel}
        </button>
        <button class="wlb-key sq" onClick={plus} title="Ekle / yenile">
          <Icon name="plus" size={12} />
        </button>
      </div>
      <div class="wlb-list">
        {loading && !shown.length ? <div class="wlb-note">Yükleniyor…</div> : null}
        {extra.error && extra.tab === tab ? <div class="wlb-note">Spotify bu listeyi şu an vermedi.</div> : null}
        {!loading && !shown.length && !(extra.error && extra.tab === tab) ? <div class="wlb-note">{f ? "Eşleşen yok" : "Burada henüz bir şey yok"}</div> : null}
        {shown.map((r, i) => (
          <button
            key={r.key}
            class={`wlb-row ${a.active === r.active ? "on" : ""}`}
            onClick={r.run}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              a.onOptions(r.opt);
            }}
            title={`${r.name} · sağ tık: seçenekler`}
          >
            <span class="wlb-n">{r.pin ? "★" : String(i + 1 - pinned.length).padStart(2, "0")}</span>
            {r.icon ? (
              <span class={`wlb-ic ${r.icon}`} style={r.color ? { background: r.color } : undefined}>
                <Icon name={r.icon} size={15} />
              </span>
            ) : (
              <Cover src={r.cover} size={34} round={r.round} label={r.name} />
            )}
            <span class="wlb-t">
              <span class="wlb-name">{r.name}</span>
              <span class="wlb-sub">{r.sub}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
