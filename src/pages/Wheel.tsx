// Deneysel "Çark" görünümü: ortada çarkla sürülen taşınabilir bir çalar, solda
// çalma listeleri (PL), sağda çalan şarkı + sıradakiler (JAM) ve görselleştirici (VS).
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import { Cover, Marquee } from "../components/common";
import { Spectrum, VuMeters } from "../components/Visualizer";
import { useTicker } from "../components/Hifi";
import { WindowControls } from "../components/Layout";
import { useStore } from "../lib/store";
import { library, loadLibrary } from "../lib/library";
import { kaset, playKaset, coverSrc } from "../lib/kaset";
import { soloist } from "../lib/soloist";
import { settings, setSetting } from "../lib/settings";
import { next, player, playSpotify, positionNow, prev, setLiked, setVolume, togglePlay, useNow } from "../lib/player";
import { bestImage, sp } from "../lib/spotify";
import { fmtTime } from "../lib/format";
import { ui } from "../lib/ui";
import type { Playlist } from "../lib/types";

interface Row {
  key: string;
  label: string;
  sub?: string;
  cover?: string;
  /** sağda ">" işareti: içine girilir */
  more?: boolean;
  run: () => void;
}

type Screen =
  | { kind: "menu" }
  | { kind: "playlists" }
  | { kind: "tapes" }
  | { kind: "now" }
  | { kind: "queue" }
  | { kind: "list"; id: string; title: string };

interface ListData {
  title: string;
  rows: Row[];
  loading: boolean;
  error?: string;
}

const STEP_DEG = 22; // çarkta bir satır için gereken dönüş

export function WheelView() {
  const now = useNow();
  const lib = useStore(library, (s) => ({ playlists: s.playlists, me: s.me, loaded: s.loaded }));
  const tapes = useStore(kaset, (s) => s.library);
  const upcoming = useStore(soloist, (s) => s.upcoming.slice(0, 12));
  const vol = useStore(settings, (s) => s.volume);

  const [stack, setStack] = useState<Screen[]>([{ kind: "menu" }]);
  const [sel, setSel] = useState<number[]>([0]);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState<ListData | null>(null);
  const [lists, setLists] = useState<Record<string, ListData>>({});
  const [angle, setAngle] = useState(0);
  const [press, setPress] = useState<string | null>(null);
  const screen = stack[stack.length - 1];
  const searching = q.trim().length > 0;

  useEffect(() => {
    if (!lib.loaded) loadLibrary();
  }, []);

  // ---- Arama satırı ----
  useEffect(() => {
    const term = q.trim();
    if (!term) {
      setSearch(null);
      return;
    }
    setSearch({ title: "ARA", rows: [], loading: true });
    const t = setTimeout(async () => {
      try {
        const r = await sp.search(term, ["track"], 0, 20);
        const tracks = (r.tracks?.items ?? []).filter(Boolean) as any[];
        setSearch({
          title: "ARA",
          loading: false,
          rows: tracks.map((t) => ({
            key: t.uri,
            label: t.name,
            sub: t.artists.map((a: any) => a.name).join(", "),
            cover: bestImage(t.album?.images, 64),
            run: () => {
              playSpotify({ uris: tracks.map((x) => x.uri), startUri: t.uri });
              goNow();
            },
          })),
        });
        setSelAt(0);
      } catch (e) {
        setSearch({ title: "ARA", rows: [], loading: false, error: String((e as Error)?.message ?? e) });
      }
    }, 320);
    return () => clearTimeout(t);
  }, [q]);

  // ---- Liste yükleyici ----
  const openPlaylist = (p: Playlist) => openList(`pl:${p.id}`, p.name, async () => {
    const page = await sp.playlistItems(p.id, 0, 100);
    const tracks = page.items.filter(Boolean);
    return tracks.map((t, i) => ({
      key: `${t.uri}:${i}`,
      label: t.name,
      sub: t.artists.map((a) => a.name).join(", "),
      cover: bestImage(t.album?.images, 64),
      run: () => {
        playSpotify({ contextUri: p.uri, ...(typeof t.pos === "number" ? { startIndex: t.pos } : { startUri: t.uri }) });
        goNow();
      },
    }));
  });

  const openLiked = () => openList("liked", "Beğenilenler", async () => {
    const page = await sp.savedTracks(0, 50);
    const tracks = page.items.filter(Boolean);
    const me = library.get().me;
    return tracks.map((t) => ({
      key: t.uri,
      label: t.name,
      sub: t.artists.map((a) => a.name).join(", "),
      cover: bestImage(t.album?.images, 64),
      run: () => {
        if (me) playSpotify({ contextUri: `spotify:user:${me.id}:collection`, startUri: t.uri });
        else playSpotify({ uris: tracks.map((x) => x.uri), startUri: t.uri });
        goNow();
      },
    }));
  });

  const openTape = (id: string | null, name: string) => openList(`tape:${id ?? "all"}`, name, async () => {
    const lib = kaset.get().library;
    const ids = id ? lib.tapes.find((t) => t.id === id)?.track_ids ?? [] : lib.tracks.map((t) => t.id);
    return ids
      .map((tid) => lib.tracks.find((t) => t.id === tid))
      .filter(Boolean)
      .map((t) => ({
        key: t!.id,
        label: t!.title,
        sub: t!.artist,
        cover: coverSrc(t!),
        run: () => {
          playKaset(ids, t!.id, id);
          goNow();
        },
      }));
  });

  function openList(id: string, title: string, load: () => Promise<Row[]>) {
    setQ("");
    push({ kind: "list", id, title });
    if (lists[id] && !lists[id].error) return;
    setLists((m) => ({ ...m, [id]: { title, rows: [], loading: true } }));
    load()
      .then((rows) => setLists((m) => ({ ...m, [id]: { title, rows, loading: false } })))
      .catch((e) => {
        setLists((m) => ({ ...m, [id]: { title, rows: [], loading: false, error: String((e as Error)?.message ?? e) } }));
      });
  }

  // ---- Gezinti ----
  function push(s: Screen) {
    setStack((st) => [...st, s]);
    setSel((x) => [...x, 0]);
  }
  function back() {
    if (searching) {
      setQ("");
      return;
    }
    setStack((st) => (st.length > 1 ? st.slice(0, -1) : st));
    setSel((x) => (x.length > 1 ? x.slice(0, -1) : x));
  }
  function goNow() {
    setStack((st) => (st[st.length - 1].kind === "now" ? st : [...st, { kind: "now" }]));
    setSel((x) => [...x, 0]);
  }
  function setSelAt(i: number) {
    setSel((x) => [...x.slice(0, -1), i]);
  }

  const menuRows: Row[] = [
    { key: "now", label: "Şimdi çalıyor", more: true, run: goNow },
    { key: "pl", label: "Çalma listeleri", more: true, run: () => push({ kind: "playlists" }) },
    { key: "liked", label: "Beğenilenler", more: true, run: openLiked },
    { key: "tapes", label: "Kasetler", more: true, run: () => push({ kind: "tapes" }) },
    { key: "queue", label: "Sırada", more: true, run: () => push({ kind: "queue" }) },
    {
      key: "search",
      label: "Ara",
      more: true,
      run: () => document.getElementById("wheel-search")?.focus(),
    },
    { key: "exit", label: "Normal görünüme dön", run: () => setSetting("wheelMode", false) },
  ];

  const playlistRows: Row[] = lib.playlists.map((p) => ({
    key: p.id,
    label: p.name,
    sub: p.owner.display_name,
    cover: bestImage(p.images, 64),
    more: true,
    run: () => openPlaylist(p),
  }));

  const tapeRows: Row[] = [
    { key: "all", label: "Bütün dosyalar", sub: `${tapes.tracks.length} şarkı`, more: true, run: () => openTape(null, "Bütün dosyalar") },
    ...tapes.tapes.map((t) => ({ key: t.id, label: t.name, sub: `${t.track_ids.length} şarkı`, more: true, run: () => openTape(t.id, t.name) })),
  ];

  const queueRows: Row[] = upcoming.map((u) => ({
    key: u.uid,
    label: u.item.name,
    sub: u.item.artists.map((a) => a.name).join(", "),
    cover: u.item.cover,
    run: () => {},
  }));

  let title = "NAPHIAN";
  let rows: Row[] = [];
  let loading = false;
  let error: string | undefined;
  if (searching) {
    title = "ARA";
    rows = search?.rows ?? [];
    loading = !!search?.loading;
    error = search?.error;
  } else if (screen.kind === "menu") rows = menuRows;
  else if (screen.kind === "playlists") {
    title = "Çalma listeleri";
    rows = playlistRows;
    loading = !lib.loaded;
  } else if (screen.kind === "tapes") {
    title = "Kasetler";
    rows = tapeRows;
  } else if (screen.kind === "queue") {
    title = "Sırada";
    rows = queueRows;
  } else if (screen.kind === "list") {
    const d = lists[screen.id];
    title = screen.title;
    rows = d?.rows ?? [];
    loading = d?.loading ?? true;
    error = d?.error;
  } else if (screen.kind === "now") title = "Şimdi çalıyor";

  const cur = Math.min(sel[sel.length - 1] ?? 0, Math.max(0, rows.length - 1));
  const isNow = !searching && screen.kind === "now";

  // ---- Çark ----
  function step(d: number) {
    if (isNow) {
      setVolume(settings.get().volume + d * 2);
      return;
    }
    if (!rows.length) return;
    setSelAt(Math.max(0, Math.min(rows.length - 1, cur + d)));
  }
  function select() {
    if (isNow) {
      togglePlay();
      return;
    }
    rows[cur]?.run();
  }
  const stepRef = useRef(step);
  stepRef.current = step;
  const selectRef = useRef(select);
  selectRef.current = select;
  const backRef = useRef(back);
  backRef.current = back;

  const wheelRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ last: number; acc: number; moved: boolean; zone: string | null } | null>(null);
  const angAt = (e: PointerEvent) => {
    const r = wheelRef.current!.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
  };
  const onDown = (e: PointerEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest(".wh-center")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { last: angAt(e), acc: 0, moved: false, zone: (t.closest(".wh-z") as HTMLElement | null)?.dataset.z ?? null };
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const a = angAt(e);
    let delta = a - d.last;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    d.last = a;
    d.acc += delta;
    setAngle((x) => x + delta);
    while (Math.abs(d.acc) >= STEP_DEG) {
      d.moved = true;
      const dir = Math.sign(d.acc);
      d.acc -= dir * STEP_DEG;
      stepRef.current(dir);
    }
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    const zone = d?.zone;
    if (!d || d.moved || !zone) return;
    e.preventDefault();
    flash(zone);
    if (zone === "menu") backRef.current();
    else if (zone === "prev") prev();
    else if (zone === "next") next();
    else if (zone === "play") togglePlay();
  };
  function flash(z: string) {
    setPress(z);
    setTimeout(() => setPress((p) => (p === z ? null : p)), 160);
  }

  // Fare tekerleği ve klavye
  const wheelAcc = useRef(0);
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    wheelAcc.current += e.deltaY;
    setAngle((x) => x + e.deltaY / 6);
    while (Math.abs(wheelAcc.current) >= 50) {
      const dir = Math.sign(wheelAcc.current);
      wheelAcc.current -= dir * 50;
      stepRef.current(dir);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT";
      if (ui.get().dialog || ui.get().palette || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        stepRef.current(1);
        setAngle((x) => x + STEP_DEG);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        stepRef.current(-1);
        setAngle((x) => x - STEP_DEG);
      } else if (e.key === "Enter") {
        e.preventDefault();
        flash("center");
        selectRef.current();
      } else if (e.key === "Escape" || (e.key === "Backspace" && !typing)) {
        e.preventDefault();
        flash("menu");
        backRef.current();
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Seçili satır görünür kalsın
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(".wl-row.on")?.scrollIntoView({ block: "nearest" });
  }, [cur, rows.length, title]);

  const activePl = screen.kind === "list" ? screen.id : "";

  return (
    <div class="wheel-app">
      <header class="wh-top" data-tauri-drag-region>
        <span class="wh-brand" data-tauri-drag-region>
          NAPHIAN <small data-tauri-drag-region>ÇARK · DENEYSEL</small>
        </span>
        <div class="wh-top-r" data-tauri-drag-region>
          <button class="wh-exit" onClick={() => setSetting("wheelMode", false)} title="Normal görünüme dön (Ctrl+J)">
            <Icon name="panel" size={14} /> Normal görünüm
          </button>
          <WindowControls />
        </div>
      </header>

      <div class="wh-stage">
        {/* Sol kanat: çalma listeleri */}
        <aside class="wh-wing w-l">
          <div class="wh-wing-head">
            <span class="wh-tag">PL</span>
            <span class="wh-wing-title">Çalma listeleri</span>
          </div>
          <div class="wh-wing-scroll">
            <button class={`wh-pl ${activePl === "liked" ? "on" : ""}`} onClick={openLiked}>
              <span class="wh-pl-heart">
                <Icon name="heart" size={14} />
              </span>
              <span class="tt">
                <span class="t-name">Beğenilenler</span>
                <span class="t-artist">Kitaplık</span>
              </span>
            </button>
            {lib.playlists.map((p) => (
              <button key={p.id} class={`wh-pl ${activePl === `pl:${p.id}` ? "on" : ""}`} onClick={() => openPlaylist(p)}>
                <Cover src={bestImage(p.images, 64)} size={34} label={p.name} />
                <span class="tt">
                  <span class="t-name">{p.name}</span>
                  <span class="t-artist">{p.owner.display_name}</span>
                </span>
              </button>
            ))}
            {tapes.tapes.map((t) => (
              <button key={t.id} class={`wh-pl ${activePl === `tape:${t.id}` ? "on" : ""}`} onClick={() => openTape(t.id, t.name)}>
                <span class="wh-pl-tape">
                  <Icon name="tape" size={16} />
                </span>
                <span class="tt">
                  <span class="t-name">{t.name}</span>
                  <span class="t-artist">Kaset · {t.track_ids.length}</span>
                </span>
              </button>
            ))}
          </div>
        </aside>

        {/* Cihaz */}
        <div class="wh-device">
          <span class="wh-led" title={now.playing ? "Çalıyor" : "Duraklatıldı"} data-on={now.playing ? "1" : "0"} />
          <div class="wh-screen">
            <form
              class="wh-search"
              onSubmit={(e) => {
                e.preventDefault();
                (document.activeElement as HTMLElement | null)?.blur?.();
              }}
            >
              <Icon name="search" size={13} />
              <input id="wheel-search" placeholder="Ara…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} spellcheck={false} />
              <span class="wh-batt" title={now.playing ? "Çalıyor" : "Duraklatıldı"}>
                {now.playing ? <Icon name="play" size={10} /> : <Icon name="pause" size={10} />}
              </span>
            </form>
            <div class="wh-title">{title}</div>
            {isNow ? (
              <NowScreen />
            ) : (
              <div class="wl" ref={listRef}>
                {loading && !rows.length ? <div class="wl-note">Yükleniyor…</div> : null}
                {error ? <div class="wl-note err">{error}</div> : null}
                {!loading && !error && !rows.length ? <div class="wl-note">{searching ? "Sonuç yok" : "Boş"}</div> : null}
                {rows.map((r, i) => (
                  <button
                    key={r.key}
                    class={`wl-row ${i === cur ? "on" : ""}`}
                    onClick={() => {
                      setSelAt(i);
                      r.run();
                    }}
                    onMouseEnter={() => setSelAt(i)}
                  >
                    {r.cover !== undefined || r.sub ? <Cover src={r.cover} size={26} label={r.label} /> : null}
                    <span class="tt">
                      <span class="t-name">{r.label}</span>
                      {r.sub ? <span class="t-artist">{r.sub}</span> : null}
                    </span>
                    {r.more ? <span class="wl-more">›</span> : null}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div
            class="wh-wheel"
            ref={wheelRef}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={() => (drag.current = null)}
            onWheel={onWheel}
            title="Çevir: gez · Ortası: seç"
          >
            <div class="wh-ring" style={{ "--a": `${angle}deg` }}>
              <span class="wh-grip" />
            </div>
            <button class={`wh-z z-menu ${press === "menu" ? "p" : ""}`} data-z="menu" title="Menü / geri">
              MENÜ
            </button>
            <button class={`wh-z z-prev ${press === "prev" ? "p" : ""}`} data-z="prev" title="Önceki">
              <Icon name="prev" size={13} />
            </button>
            <button class={`wh-z z-next ${press === "next" ? "p" : ""}`} data-z="next" title="Sonraki">
              <Icon name="next" size={13} />
            </button>
            <button class={`wh-z z-play ${press === "play" ? "p" : ""}`} data-z="play" title="Çal / duraklat">
              <Icon name="play" size={11} />
              <Icon name="pause" size={11} />
            </button>
            <button
              class={`wh-center ${press === "center" ? "p" : ""}`}
              onClick={() => {
                flash("center");
                select();
              }}
              title="Seç"
            />
          </div>

          <Speaker vol={vol} />
        </div>

        {/* Sağ kanat: JAM (çalan + sıra) ve VS (görselleştirici) */}
        <aside class="wh-wing w-r">
          <div class="wh-wing-head">
            <span class="wh-tag">JAM</span>
            <span class="wh-wing-title">Şimdi çalıyor</span>
            <span class="wh-tag vs">VS</span>
          </div>
          <JamPanel />
          <div class="wh-vs">
            <Spectrum bars={20} height={44} segs={12} peaks />
            <VuMeters class="wh-vu" />
          </div>
        </aside>
      </div>
    </div>
  );
}

function NowScreen() {
  const now = useNow();
  const pos = useTicker(positionNow, 250);
  const vol = useStore(settings, (s) => s.volume);
  const dur = now.durationMs || 0;
  const pct = dur ? Math.min(100, (pos / dur) * 100) : 0;
  if (!now.item) return <div class="wl-note">Bir şey çalmıyor. MENÜ ile listelere dön.</div>;
  return (
    <div class="wn">
      <div class="wn-main">
        <Cover src={now.item.cover} size={92} label={now.item.name} />
        <div class="wn-text">
          <Marquee text={now.item.name} class="wn-name" />
          <div class="wn-artist">{now.item.artists.map((a) => a.name).join(", ")}</div>
          <div class="wn-album">{now.item.album?.name ?? ""}</div>
        </div>
      </div>
      <div class="wn-bar">
        <span style={{ width: `${pct}%` }} />
      </div>
      <div class="wn-times">
        <span>{fmtTime(pos)}</span>
        <span>{now.playing ? "ÇALIYOR" : "DURAKLATILDI"}</span>
        <span>-{fmtTime(Math.max(0, dur - pos))}</span>
      </div>
      <div class="wn-hint">Çarkı çevir: ses %{Math.round(vol)}</div>
    </div>
  );
}

function JamPanel() {
  const now = useNow();
  const liked = useStore(player, (s) => (now.item ? !!s.liked[now.item.uri] : false));
  const up = useStore(soloist, (s) => s.upcoming.slice(0, 3));
  const k = useStore(kaset, (s) => ({ queue: s.queue, index: s.index, lib: s.library }));
  const ctx = useStore(soloist, (s) => s.contextName);
  const isK = now.source === "kaset";
  const nextItems = useMemo(
    () =>
      isK
        ? k.queue.slice(k.index + 1, k.index + 4).map((id) => {
            const t = k.lib.tracks.find((x) => x.id === id);
            return { key: id, name: t?.title ?? "?", artist: t?.artist ?? "", cover: coverSrc(t) };
          })
        : up.map((q) => ({ key: q.uid, name: q.item.name, artist: q.item.artists.map((a) => a.name).join(", "), cover: q.item.cover })),
    [isK, k, up],
  );
  return (
    <div class="wh-jam">
      <div class="wj-now">
        <Cover src={now.item?.cover} size={64} label={now.item?.name ?? ""} />
        <div class="tt">
          <Marquee text={now.item?.name ?? "—"} class="t-name" />
          <span class="t-artist">{now.item?.artists.map((a) => a.name).join(", ") ?? ""}</span>
          <span class="wj-ctx">{isK ? "Kasetler" : ctx ?? ""}</span>
        </div>
        {now.item && !isK ? (
          <button class={`like ${liked ? "on" : ""}`} onClick={() => setLiked([now.item!.uri], !liked)} title="Beğen">
            <Icon name={liked ? "heart" : "heartOutline"} />
          </button>
        ) : null}
      </div>
      <div class="wj-next-h">Sırada</div>
      {nextItems.length === 0 ? <div class="wl-note">Sıra boş</div> : null}
      {nextItems.map((n) => (
        <div class="wj-row" key={n.key}>
          <Cover src={n.cover} size={26} label={n.name} />
          <span class="tt">
            <span class="t-name">{n.name}</span>
            <span class="t-artist">{n.artist}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Alttaki hoparlör: dalgalar sesi gösterir; tıkla ya da tekerlekle değiştir. */
function Speaker({ vol }: { vol: number }) {
  const lit = vol <= 0 ? 0 : vol < 34 ? 1 : vol < 67 ? 2 : 3;
  const acc = useRef(0);
  return (
    <div
      class="wh-speaker"
      onWheel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        acc.current += e.deltaY;
        while (Math.abs(acc.current) >= 40) {
          const d = Math.sign(acc.current);
          acc.current -= d * 40;
          setVolume(settings.get().volume - d * 4);
        }
      }}
      title={`Ses %${Math.round(vol)} · tekerlekle değiştir`}
    >
      <button class="wh-spk" onClick={() => setVolume(vol > 0 ? 0 : 60)} title={vol > 0 ? "Sessiz" : "Sesi aç"}>
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3.5 9h4L13 4.5v15L7.5 15h-4z" fill="currentColor" />
        </svg>
      </button>
      {[1, 2, 3].map((n) => (
        <button key={n} class={`wh-arc a${n} ${lit >= n ? "on" : ""}`} onClick={() => setVolume(n === 1 ? 25 : n === 2 ? 55 : 90)} aria-label={`Ses ${n}`}>
          <svg width={8 + n * 5} height={10 + n * 8} viewBox={`0 0 ${8 + n * 5} ${10 + n * 8}`} aria-hidden="true">
            <path d={`M2 2 Q ${6 + n * 5} ${5 + n * 4} 2 ${8 + n * 8}`} fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
          </svg>
        </button>
      ))}
      <span class="wh-vol">%{Math.round(vol)}</span>
    </div>
  );
}
