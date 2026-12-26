// Hi-Fi Raf teması için ana sayfa: LCD karşılama, döner kaynak düğmesi,
// sabitlenen listeler, VFD liste modülleri ve albüm modülü.
import { useEffect, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { bestImage } from "../lib/spotify";
import type { Playlist, Track } from "../lib/types";
import { Cover, ErrorBox, Marquee, useRetryOnline } from "../components/common";
import { Icon } from "../components/Icon";
import { go, ui } from "../lib/ui";
import { playSpotify } from "../lib/player";
import { useStore } from "../lib/store";
import { library, loadLibrary } from "../lib/library";
import { greeting } from "../lib/format";
import { kaset, playKaset, coverSrc } from "../lib/kaset";
import { loadHome, type HomeData } from "./Home";
import { HomeExtras } from "./HomeExtras";
import { MIXES, mixCover, moreMixes } from "../lib/discover";
import { playMix } from "./Mix";
import { openCollectionMenu } from "../lib/collectionMenu";

type Src = "all" | "music" | "podcast" | "kaset";
const SOURCES: [Src, string][] = [
  ["all", "TÜMÜ"],
  ["music", "MÜZİK"],
  ["podcast", "PODCASTLER"],
  ["kaset", "KASETLER"],
];
const ANGLE: Record<Src, number> = { all: -50, music: 50, podcast: -130, kaset: 130 };

const up = (s: string) => s.toLocaleUpperCase("tr-TR");
const n2 = (i: number) => String(i + 1).padStart(2, "0");
const names = (t: Track) => t.artists.map((a) => a.name).join(", ");

function ago(iso?: string): string {
  if (!iso) return "";
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${Math.max(1, min)} DK`;
  const h = Math.round(min / 60);
  if (h < 24 && new Date(iso).toDateString() === new Date().toDateString()) return `${h} SA`;
  const d = new Date();
  d.setDate(d.getDate() - 1);
  if (new Date(iso).toDateString() === d.toDateString()) return "DÜN";
  return `${Math.max(2, Math.round(h / 24))} GÜN`;
}

function todayStats(d: HomeData | null, fallbackArtist?: string): string {
  if (!d) return "YÜKLENİYOR…";
  const n = d.today.length;
  const ms = d.today.reduce((a, t) => a + (t.duration_ms || 0), 0);
  const count: Record<string, number> = {};
  for (const t of d.today) for (const a of t.artists.slice(0, 1)) count[a.name] = (count[a.name] ?? 0) + 1;
  const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallbackArtist;
  const parts: string[] = [];
  if (n) {
    parts.push(`BUGÜN ${n} ŞARKI`);
    const m = Math.round(ms / 60000);
    parts.push(m >= 60 ? `${Math.floor(m / 60)} SA ${m % 60} DK` : `${m} DK`);
  } else parts.push("BUGÜN HENÜZ ÇALMADIN");
  if (top) parts.push(`EN ÇOK: ${up(top)}`);
  return parts.join(" · ");
}

function Module({ title, more, children, cls = "" }: { title: string; more?: { label: string; run: () => void }; children: ComponentChildren; cls?: string }) {
  return (
    <section class={`rk-mod ${cls}`}>
      <div class="rk-mh">
        <h2>{title}</h2>
        {more ? (
          <button class="rk-more" onClick={more.run}>
            {more.label} ›
          </button>
        ) : null}
      </div>
      <div class="rk-body">{children}</div>
    </section>
  );
}

function Row({ i, rank, img, title, sub, right, round, onPlay, onOpen }: { i: number; rank?: boolean; img?: string; title: string; sub: string; right?: ComponentChildren; round?: boolean; onPlay: () => void; onOpen?: () => void }) {
  return (
    <div class="rk-row" tabIndex={0} onClick={onPlay} onKeyDown={(e) => e.key === "Enter" && onPlay()} title={`${title} — çal`}>
      {rank ? <span class="rk-rank">#{n2(i)}</span> : <span class="rk-no">{n2(i)}</span>}
      <div class="rk-art">
        <Cover src={img} size={40} round={round} />
        <span class="rk-playic">
          <Icon name="play" size={14} />
        </span>
      </div>
      <div class="rk-tx">
        <b>{title}</b>
        <small
          onClick={(e) => {
            if (!onOpen) return;
            e.stopPropagation();
            onOpen();
          }}
          class={onOpen ? "rk-link" : ""}
        >
          {sub}
        </small>
      </div>
      {right}
    </div>
  );
}

function Tile({ img, title, sub, round, onOpen, onPlay, uri }: { uri?: string; img?: string; title: string; sub?: string; round?: boolean; onOpen: () => void; onPlay?: () => void }) {
  return (
    <div class="rk-tile" tabIndex={0} onClick={onOpen} onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen()} onContextMenu={uri ? (e) => openCollectionMenu(e, uri, title) : undefined} title={title}>
      <div class="rk-tart">
        <Cover src={img} size="100%" round={round} label={title} />
        {onPlay ? (
          <button
            class="rk-tplay"
            title="Çal"
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
          >
            <Icon name="play" size={16} />
          </button>
        ) : null}
      </div>
      <b>{up(title)}</b>
      {sub ? <small>{sub}</small> : null}
    </div>
  );
}

export function HomeRack() {
  const [data, setData] = useState<HomeData | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [src, setSrc] = useState<Src>("all");
  const [moreRecent, setMoreRecent] = useState(false);
  const [moreTop, setMoreTop] = useState(false);
  const lib = useStore(library, (s) => ({ playlists: s.playlists, me: s.me, error: s.error }));
  const kTracks = useStore(kaset, (s) => s.library.tracks);
  const load = () => {
    setErr(null);
    loadHome().then(setData, setErr);
  };
  useEffect(load, []);
  useRetryOnline(!!err, load);

  const show = (k: Src) => src === "all" || src === k;
  const name = lib.me?.display_name;
  const pinned: Playlist[] = (() => {
    const recent = (data?.recentContexts ?? [])
      .filter((c) => c.type === "playlist")
      .map((c) => lib.playlists.find((p) => p.uri === c.uri))
      .filter((p): p is Playlist => !!p);
    const rest = lib.playlists.filter((p) => !recent.includes(p));
    return [...recent, ...rest].slice(0, 8);
  })();
  const cycle = () => setSrc(SOURCES[(SOURCES.findIndex(([k]) => k === src) + 1) % SOURCES.length][0]);
  const recent = data?.recent ?? [];
  const top = data?.topTracks ?? [];

  return (
    <div class="page home rk">
      <div class="rk-top">
        <div class="rk-lcd">
          {/* dar pencerede ad ve özet "…" ile kesilmesin: sığmayınca ekranda kayar */}
          <Marquee class="rk-greet" text={`${greeting()}${name ? `, ${up(name)}` : ""}`} />
          <Marquee class="rk-stat" text={todayStats(data, data?.topArtists[0]?.name)} />
        </div>
        <div class="rk-rot" role="radiogroup" aria-label="Kaynak">
          <button class="rk-knob" title="Kaynağı değiştir" onClick={cycle} style={{ "--a": `${ANGLE[src]}deg` } as any} />
          {SOURCES.map(([k, l], i) => (
            <button key={k} role="radio" aria-checked={src === k} class={`rk-rl p${i} ${src === k ? "on" : ""}`} onClick={() => setSrc(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>

      {lib.error ? <ErrorBox error={lib.error} retry={() => loadLibrary(true)} /> : null}
      {err ? <ErrorBox error={err} retry={load} /> : null}

      {show("music") && pinned.length ? (
        <div class="quick-grid rk-pins">
          {pinned.map((p) => (
            <button key={p.id} class="quick" onClick={() => go({ page: "playlist", id: p.id })}>
              <Cover src={bestImage(p.images, 64)} size={52} label={p.name} />
              <span>{p.name}</span>
              <span
                class="quick-play"
                title="Çal"
                onClick={(e) => {
                  e.stopPropagation();
                  playSpotify({ contextUri: p.uri });
                }}
              >
                <Icon name="play" size={14} />
              </span>
            </button>
          ))}
        </div>
      ) : null}

      {show("music") && lib.me ? (
        <Module title="SANA ÖZEL" more={{ label: "YIL ÖZETİ", run: () => go({ page: "recap" }) }}>
          <div class="rk-tiles rk-foryou">
            {MIXES.map((m) => (
              <Tile key={m.id} img={mixCover(m)} title={m.title()} sub={m.sub} onOpen={() => go({ page: "mix", id: m.id })} onPlay={() => playMix(m.id)} />
            ))}
          </div>
        </Module>
      ) : null}

      {show("music") && data?.topTracks.length ? (
        <Module title="KARIŞIMLARIN" more={{ label: "KARIŞIM KUR", run: () => ui.set({ dialog: { kind: "mixMaker" } }) }}>
          <div class="rk-tiles rk-foryou">
            {moreMixes(data.topArtists, data.topTracks).map((m) => (
              <Tile key={m.id} img={mixCover(m)} title={m.title()} sub={m.sub} onOpen={() => go({ page: "mix", id: m.id })} onPlay={() => playMix(m.id)} />
            ))}
          </div>
        </Module>
      ) : null}

      {show("music") && (recent.length || top.length || !data) ? (
        <div class="rk-two">
          <Module title="SON ÇALINANLAR" more={recent.length > 6 ? { label: moreRecent ? "DARALT" : "TÜMÜ", run: () => setMoreRecent(!moreRecent) } : undefined}>
            {!data ? <div class="rk-empty">YÜKLENİYOR…</div> : null}
            {recent.slice(0, moreRecent ? 20 : 6).map((t, i) => (
              <Row
                key={t.uri}
                i={i}
                img={bestImage(t.album?.images, 64)}
                title={t.name}
                sub={names(t)}
                right={<span class="rk-ago">{ago(data?.playedAt[t.uri])}</span>}
                onPlay={() => playSpotify({ uris: recent.map((x) => x.uri), startUri: t.uri, radio: t })}
                onOpen={t.album ? () => go({ page: "album", id: t.album!.id }) : undefined}
              />
            ))}
          </Module>
          <Module title="BU ARALAR ÇOK DİNLEDİKLERİN" more={top.length > 6 ? { label: moreTop ? "DARALT" : "TÜMÜ", run: () => setMoreTop(!moreTop) } : undefined}>
            {!data ? <div class="rk-empty">YÜKLENİYOR…</div> : null}
            {top.slice(0, moreTop ? 20 : 6).map((t, i) => (
              <Row
                key={t.uri}
                i={i}
                rank
                img={bestImage(t.album?.images, 64)}
                title={t.name}
                sub={names(t)}
                right={
                  <span class="rk-meter">
                    <span style={{ width: `${Math.max(12, 100 - i * (88 / Math.max(1, Math.min(top.length, moreTop ? 20 : 6) - 1)))}%` }} />
                  </span>
                }
                onPlay={() => playSpotify({ uris: top.map((x) => x.uri), startUri: t.uri, radio: t })}
                onOpen={t.album ? () => go({ page: "album", id: t.album!.id }) : undefined}
              />
            ))}
          </Module>
        </div>
      ) : null}

      {show("music") && data?.albums.length ? (
        <Module title="KAYDETTİĞİN ALBÜMLER" more={{ label: "TÜMÜ", run: () => go({ page: "library", tab: "albums" }) }}>
          <div class="rk-tiles">
            {data.albums.slice(0, 8).map((a) => (
              <Tile key={a.id} uri={a.uri} img={bestImage(a.images)} title={a.name} sub={a.artists?.map((x) => x.name).join(", ")} onOpen={() => go({ page: "album", id: a.id })} onPlay={() => playSpotify({ contextUri: a.uri })} />
            ))}
          </div>
        </Module>
      ) : null}

      {show("podcast") && data?.shows.length ? (
        <Module title="PODCAST'LERİN" more={{ label: "TÜMÜ", run: () => go({ page: "library", tab: "shows" }) }}>
          <div class="rk-tiles">
            {data.shows.slice(0, 8).map((s) => (
              <Tile key={s.id} uri={s.uri} img={bestImage(s.images)} title={s.name} sub={s.publisher ?? "Podcast"} onOpen={() => go({ page: "show", id: s.id })} />
            ))}
          </div>
        </Module>
      ) : null}

      {show("kaset") && kTracks.length ? (
        <Module title="KASETLERİN" more={{ label: "TÜMÜ", run: () => go({ page: "kaset" }) }}>
          <div class="rk-tiles">
            {kTracks.slice(0, 8).map((t) => (
              <Tile key={t.id} img={coverSrc(t)} title={t.title} sub={t.artist} onOpen={() => go({ page: "kaset" })} onPlay={() => playKaset(kTracks.map((x) => x.id), t.id)} />
            ))}
          </div>
        </Module>
      ) : null}

      <HomeExtras data={data} music={show("music")} kasetOn={show("kaset")} />

      {src === "podcast" && data && !data.shows.length ? <div class="rk-empty big">KAYDETTİĞİN PODCAST YOK</div> : null}
      {src === "kaset" && !kTracks.length ? <div class="rk-empty big">HENÜZ KASET YOK</div> : null}
    </div>
  );
}
