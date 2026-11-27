import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "./Icon";
import { Cover, Marquee } from "./common";
import { Spectrum, VuMeters } from "./Visualizer";
import { useStore } from "../lib/store";
import { go, goBack, goForward, openMenu, ui, type Route } from "../lib/ui";
import { library, loadLibrary } from "../lib/library";
import { bestImage, idFromUri } from "../lib/spotify";
import { cycleRepeat, next, player, positionNow, prev, seek, setLiked, setVolume, toggleShuffle, togglePlay, useNow, refreshLiked } from "../lib/player";
import { soloist } from "../lib/soloist";
import { kaset, setFx } from "../lib/kaset";
import { settings, setSetting, type FxMode } from "../lib/settings";
import { fmtTime, upper } from "../lib/format";
import { getLyrics, lineIndex, type Lyrics } from "../lib/lyrics";
import { enterMini } from "../lib/window";

const NAV: { route: Route; label: string; icon: string }[] = [
  { route: { page: "home" }, label: "ANA SAYFA", icon: "home" },
  { route: { page: "search" }, label: "ARA", icon: "search" },
  { route: { page: "library" }, label: "KİTAPLIK", icon: "library" },
  { route: { page: "liked" }, label: "BEĞENİLENLER", icon: "heart" },
  { route: { page: "kaset" }, label: "KASETLER", icon: "tape" },
  { route: { page: "queue" }, label: "SIRA", icon: "queue" },
  { route: { page: "lyrics" }, label: "SÖZLER", icon: "lyrics" },
  { route: { page: "stats" }, label: "İSTATİSTİK", icon: "stats" },
];

export function Sidebar() {
  const route = useStore(ui, (s) => s.route);
  const lib = useStore(library, (s) => ({ playlists: s.playlists, loaded: s.loaded, me: s.me }));
  const ctx = useStore(soloist, (s) => s.contextUri);
  const [filter, setFilter] = useState("");
  const list = lib.playlists.filter((p) => !filter || p.name.toLocaleLowerCase("tr-TR").includes(filter.toLocaleLowerCase("tr-TR")));
  return (
    <aside class="sidebar panel">
      <div class="brand">
        <span class="brand-word">DALGA</span>
        <span class="brand-sub">HI-FI</span>
      </div>
      <nav class="nav">
        {NAV.map((n) => (
          <button key={n.label} class={`nav-btn ${route.page === n.route.page ? "on" : ""}`} onClick={() => go(n.route)}>
            <span class="led" />
            <Icon name={n.icon} />
            <span>{n.label}</span>
          </button>
        ))}
      </nav>
      <button class="nav-btn hifi-btn" onClick={() => ui.set({ view: "deck" })} title="Hi-Fi görünümü (Ctrl+D)">
        <span class="led" />
        <Icon name="expand" />
        <span>HI-FI DECK</span>
      </button>
      <div class="side-head">
        <span>LİSTELERİN</span>
        <button class="icon-btn" title="Yeni liste" onClick={() => ui.set({ dialog: { kind: "newPlaylist" } })}>
          <Icon name="plus" size={14} />
        </button>
      </div>
      {lib.playlists.length > 8 ? (
        <input class="side-filter" placeholder="Süz…" value={filter} onInput={(e) => setFilter((e.target as HTMLInputElement).value)} />
      ) : null}
      <div class="side-list">
        {!lib.loaded ? <div class="side-loading">YÜKLENİYOR…</div> : null}
        {list.map((p) => (
          <button
            key={p.id}
            class={`side-item ${route.page === "playlist" && (route as any).id === p.id ? "on" : ""} ${ctx === p.uri ? "playing" : ""}`}
            onClick={() => go({ page: "playlist", id: p.id })}
            onContextMenu={(e) =>
              openMenu(e, [
                { label: "AÇ", run: () => go({ page: "playlist", id: p.id }) },
                ...(p.owner.id === lib.me?.id ? [{ label: "DÜZENLE", run: () => ui.set({ dialog: { kind: "editPlaylist", id: p.id } }) }] : []),
                { label: "YENİLE", run: () => loadLibrary(true) },
              ])
            }
            title={p.name}
          >
            <Cover src={bestImage(p.images, 40)} size={28} label={p.name} />
            <span class="side-name">{p.name}</span>
          </button>
        ))}
      </div>
      <button class={`nav-btn settings ${route.page === "settings" ? "on" : ""}`} onClick={() => go({ page: "settings" })}>
        <span class="led" />
        <Icon name="settings" />
        <span>AYARLAR</span>
      </button>
    </aside>
  );
}

export function TopBar() {
  const s = useStore(ui, (x) => ({ back: x.back.length, fwd: x.forward.length, route: x.route }));
  const me = useStore(library, (x) => x.me);
  const sol = useStore(soloist, (x) => ({ phase: x.phase, connected: x.connected, loggedIn: x.loggedIn }));
  const [q, setQ] = useState("");
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 10000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (s.route.page === "search") setQ((s.route as any).q ?? "");
  }, [s.route]);
  const submit = (e: Event) => {
    e.preventDefault();
    go({ page: "search", q: q.trim() });
  };
  const status = sol.phase === "ready" ? "BAĞLI" : sol.phase === "waiting_pair" ? "EŞLEŞME BEKLİYOR" : sol.phase === "starting" ? "BAŞLIYOR" : sol.phase === "error" ? "HATA" : "KAPALI";
  return (
    <header class="topbar panel">
      <button class="icon-btn" disabled={!s.back} onClick={goBack} title="Geri (Alt+←)">
        <Icon name="back" />
      </button>
      <button class="icon-btn" disabled={!s.fwd} onClick={goForward} title="İleri (Alt+→)">
        <Icon name="forward" />
      </button>
      <form class="search-box" onSubmit={submit}>
        <Icon name="search" />
        <input
          id="global-search"
          placeholder="Şarkı, sanatçı, albüm, liste ara…  (Ctrl+L)"
          value={q}
          onInput={(e) => {
            const v = (e.target as HTMLInputElement).value;
            setQ(v);
            if (s.route.page === "search") ui.set({ route: { page: "search", q: v } });
            else if (v.trim()) go({ page: "search", q: v });
          }}
          onFocus={() => s.route.page !== "search" && q && go({ page: "search", q })}
        />
        <button class="btn sm" type="submit">
          ARA
        </button>
      </form>
      <button class="chip" onClick={() => ui.set({ palette: true })} title="Komut paleti">
        CTRL+K
      </button>
      <button class={`chip status ${sol.phase}`} onClick={() => go({ page: "settings", tab: "motor" })} title="Ses motoru durumu">
        <span class="led" /> {status}
      </button>
      <div class="clock lcd">{clock.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</div>
      <button class="me" onClick={() => go({ page: "settings", tab: "hesap" })} title={me?.display_name ?? ""}>
        <Cover src={bestImage(me?.images, 40)} size={28} round label={me?.display_name ?? "?"} />
      </button>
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
];

function SeekBar({ durationMs }: { durationMs: number }) {
  const [pos, setPos] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 4 kez/sn yeterli
    const t = setInterval(() => setPos(positionNow()), 250);
    return () => clearInterval(t);
  }, []);
  const shown = drag ?? pos;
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
          if (!durationMs) return;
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
        role="slider"
        aria-valuemin={0}
        aria-valuemax={durationMs}
        aria-valuenow={shown}
      >
        <div class="seek-fill" style={{ width: `${pct}%` }} />
        <div class="seek-knob" style={{ left: `${pct}%` }} />
      </div>
      <span class="lcd t">{fmtTime(durationMs)}</span>
    </div>
  );
}

function Volume() {
  const vol = useStore(settings, (s) => s.volume);
  const [before, setBefore] = useState(70);
  return (
    <div class="volume" onWheel={(e) => setVolume(vol + (e.deltaY < 0 ? 5 : -5))}>
      <button
        class="icon-btn"
        title={vol ? "Sessiz" : "Sesi aç"}
        onClick={() => {
          if (vol) {
            setBefore(vol);
            setVolume(0);
          } else setVolume(before || 50);
        }}
      >
        <Icon name={vol ? "volume" : "mute"} />
      </button>
      <input type="range" min={0} max={100} value={vol} onInput={(e) => setVolume(Number((e.target as HTMLInputElement).value))} title={`Ses ${vol}`} />
      <span class="lcd vol-n">{String(vol).padStart(2, "0")}</span>
    </div>
  );
}

export function PlayerBar() {
  const now = useNow();
  const sol = useStore(soloist, (s) => ({ shuffle: s.shuffle, repeat: s.repeat, phase: s.phase }));
  const kSet = useStore(settings, (s) => ({ shuffle: s.kasetShuffle, repeat: s.kasetRepeat, fx: s.fxMode, amount: s.fxAmount, panel: s.rightPanel }));
  const liked = useStore(player, (s) => (now.item ? s.liked[now.item.uri] : false));
  const sleep = useStore(player, (s) => s.sleepAt !== null || s.sleepEndOfTrack);
  const isK = now.source === "kaset";
  const shuffle = isK ? kSet.shuffle : sol.shuffle;
  const repeat = isK ? (kSet.repeat === "all" ? "context" : kSet.repeat === "one" ? "track" : "off") : sol.repeat;

  useEffect(() => {
    if (now.item?.uri.startsWith("spotify:")) refreshLiked([now.item.uri]);
  }, [now.item?.uri]);

  const fxMenu = (e: MouseEvent) =>
    openMenu(e, [
      ...FX.map((f) => ({ label: (kSet.fx === f.id ? "● " : "  ") + f.label, run: () => setFx(f.id) })),
      { label: "", sep: true },
      ...[
        ["AZ", 0.25],
        ["ORTA", 0.55],
        ["ÇOK", 1],
      ].map(([l, v]) => ({ label: (Math.abs(kSet.amount - (v as number)) < 0.05 ? "● " : "  ") + "ETKİ: " + l, run: () => setFx(kSet.fx, v as number) })),
    ]);

  return (
    <footer class="deck panel">
      <div class="deck-now">
        <button class="deck-cover" onClick={() => ui.set({ view: "deck" })} title="Hi-Fi görünümü (Ctrl+D)">
          <Cover src={now.item?.cover} size={64} label={now.item?.name ?? ""} />
        </button>
        <div class="deck-text">
          {now.item ? (
            <>
              <Marquee text={now.item.name} class="deck-title" />
              <div class="deck-artist">
                {now.item.artists.map((a, i) => (
                  <span key={i}>
                    {i ? ", " : ""}
                    <a onClick={() => a.uri?.startsWith("spotify:artist:") && go({ page: "artist", id: idFromUri(a.uri) })}>{a.name}</a>
                  </span>
                ))}
              </div>
              <div class="deck-src">{isK ? "KASET" : "SPOTIFY"}</div>
            </>
          ) : (
            <div class="deck-idle lcd">{sol.phase === "ready" ? "ÇALMAYA HAZIR" : "BİR ŞARKI SEÇ"}</div>
          )}
        </div>
        {now.item && !isK ? (
          <button class={`like ${liked ? "on" : ""}`} title="Beğen (Ctrl+S)" onClick={() => setLiked([now.item!.uri], !liked)}>
            <Icon name={liked ? "heart" : "heartOutline"} />
          </button>
        ) : null}
      </div>

      <div class="deck-center">
        <div class="transport">
          <button class={`key small ${shuffle ? "lit" : ""}`} onClick={toggleShuffle} title="Karıştır">
            <Icon name="shuffle" />
          </button>
          <button class="key" onClick={prev} title="Önceki (Ctrl+←)">
            <Icon name="prev" />
          </button>
          <button class="key big" onClick={togglePlay} title="Çal / Duraklat (Boşluk)">
            <Icon name={now.playing ? "pause" : "play"} size={20} />
          </button>
          <button class="key" onClick={next} title="Sonraki (Ctrl+→)">
            <Icon name="next" />
          </button>
          <button class={`key small ${repeat !== "off" ? "lit" : ""}`} onClick={cycleRepeat} title={repeat === "track" ? "Tekrar: şarkı" : repeat === "context" ? "Tekrar: liste" : "Tekrar kapalı"}>
            <Icon name={repeat === "track" ? "repeatOne" : "repeat"} />
          </button>
        </div>
        <SeekBar durationMs={now.durationMs} />
      </div>

      <div class="deck-right">
        <VuMeters />
        <div class="deck-tools">
          <button class={`chip ${kSet.fx !== "off" ? "lit" : ""}`} onClick={fxMenu} title={isK ? "Ses efekti" : "Ses efektleri yalnız kasetlerde çalışır"}>
            <Icon name="fx" size={14} /> {FX.find((f) => f.id === kSet.fx)?.label}
          </button>
          <button class={`icon-btn ${sleep ? "lit" : ""}`} onClick={() => ui.set({ dialog: { kind: "sleep" } })} title="Uyku zamanlayıcısı">
            <Icon name="moon" />
          </button>
          <button class="icon-btn" onClick={() => go({ page: "queue" })} title="Sıra">
            <Icon name="queue" />
          </button>
          <button class={`icon-btn ${kSet.panel ? "lit" : ""}`} onClick={() => setSetting("rightPanel", !kSet.panel)} title="Sağ panel">
            <Icon name="panel" />
          </button>
          <button class="icon-btn" onClick={() => ui.set({ view: "deck" })} title="Hi-Fi görünümü (Ctrl+D)">
            <Icon name="expand" />
          </button>
          <button class="icon-btn" onClick={enterMini} title="Mini oynatıcı (Ctrl+Shift+M)">
            <Icon name="mini" />
          </button>
          <Volume />
        </div>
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
    if (!now.item) return;
    let alive = true;
    getLyrics(now.item.name, now.item.artists[0]?.name ?? "", now.item.album?.name ?? "", now.item.durationMs).then((l) => alive && setLyr(l));
    return () => {
      alive = false;
    };
  }, [now.item?.uri, now.item?.name]);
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
          <span class="ml-cur">{idx >= 0 ? lines[idx].text || "♪" : "♪"}</span>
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
  const up = useStore(soloist, (s) => s.upcoming.slice(0, 5));
  const k = useStore(kaset, (s) => ({ queue: s.queue, index: s.index, lib: s.library }));
  const ctxName = useStore(soloist, (s) => s.contextName);
  const nextItems =
    now.source === "kaset"
      ? k.queue.slice(k.index + 1, k.index + 6).map((id) => {
          const t = k.lib.tracks.find((x) => x.id === id);
          return { key: id, name: t?.title ?? "?", artist: t?.artist ?? "", cover: undefined as string | undefined };
        })
      : up.map((q) => ({ key: q.uid, name: q.item.name, artist: q.item.artists.map((a) => a.name).join(", "), cover: q.item.cover }));
  return (
    <aside class="right panel">
      <div class="rp-cover">
        <Cover src={now.item?.cover} size="100%" label={now.item?.name ?? ""} />
      </div>
      <div class="rp-title">{now.item?.name ?? "—"}</div>
      <div class="rp-artist">{now.item?.artists.map((a) => a.name).join(", ")}</div>
      {ctxName && now.source === "spotify" ? <div class="rp-ctx">ÇALIYOR: {upper(ctxName)}</div> : null}
      <Spectrum bars={20} height={34} />
      <MiniLyrics />
      <div class="rp-head">
        <span>SIRADAKİLER</span>
        <button class="link" onClick={() => go({ page: "queue" })}>
          TÜMÜ
        </button>
      </div>
      <div class="rp-next">
        {nextItems.length === 0 ? <div class="dim">SIRA BOŞ</div> : null}
        {nextItems.map((n) => (
          <div class="rp-row" key={n.key}>
            <Cover src={n.cover} size={32} label={n.name} />
            <div class="tt">
              <span class="t-name">{n.name}</span>
              <span class="t-artist">{n.artist}</span>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
