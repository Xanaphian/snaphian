// Kitaplık, sıra, sözler ve istatistik sayfaları.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { bestImage, idFromUri, sp } from "../lib/spotify";
import type { AlbumRef, Artist, Show, Track } from "../lib/types";
import { Card, Cover, Empty, ErrorBox, SkeletonGrid, useAsync } from "../components/common";
import { TrackList } from "../components/TrackList";
import { go, toast, ui } from "../lib/ui";
import { playSpotify, shownUpcoming, useNow, seek, setSpotifyUpcoming, playFromUpcoming, removeFromUpcoming } from "../lib/player";
import { useStore } from "../lib/store";
import { library, loadLibrary } from "../lib/library";
import { soloist, send, type QueueEntry } from "../lib/soloist";
import { kaset, coverSrc, moveKaset, jumpKaset, removeFromKasetQueue, setKasetUpcoming } from "../lib/kaset";
import { QueueList, type QItem } from "../components/QueueList";
import { getLyrics, type Lyrics } from "../lib/lyrics";
import { setSetting, settings } from "../lib/settings";
import { FlowBackground, LyricWords, useLyricSync } from "../components/FlowLyrics";
import { sentence } from "../lib/format";
import { history } from "../lib/history";
import { useFilled } from "../lib/fillMeta";
import { Icon } from "../components/Icon";

// ---------------- Kitaplık ----------------

type LibTab = "playlists" | "albums" | "artists" | "shows";

/** Beğenilen Şarkılar kartının kapağı (diğer yerlerdeki mor kalple aynı; boş çizgili kutu yerine). */
const LIKED_COVER =
  "data:image/svg+xml," +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 300'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#4b2bb3'/><stop offset='1' stop-color='#a78bfa'/></linearGradient></defs><rect width='300' height='300' fill='url(#g)'/><path fill='#fff' d='M150 208l-8-7c-30-27-50-45-50-67 0-18 14-32 32-32 10 0 20 5 26 12 6-7 16-12 26-12 18 0 32 14 32 32 0 22-20 40-50 67l-8 7z'/></svg>",
  );

/** "Bölümlerin" kartının kapağı. */
const EPISODES_COVER =
  "data:image/svg+xml," +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 300'><rect width='300' height='300' fill='#0f6b54'/><g fill='none' stroke='#fff' stroke-width='14' stroke-linecap='round'><path d='M107 193a60 60 0 1 1 86 0M83 217a94 94 0 1 1 134 0'/></g><circle cx='150' cy='150' r='20' fill='#fff'/><path fill='#fff' d='M136 184h28l-6 56h-16z'/></svg>",
  );

export function LibraryPage({ tab: initial }: { tab?: string }) {
  const [tab, setTab] = useState<LibTab>((initial as LibTab) || "playlists");
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<"recent" | "name">("recent");
  const pls = useStore(library, (s) => ({ playlists: s.playlists, loaded: s.loaded, me: s.me }));
  const savedRev = useStore(library, (s) => s.savedRev);
  const albums = useAsync(async () => (tab === "albums" ? sp.allSavedAlbums() : ([] as AlbumRef[])), [tab, savedRev]);
  const artists = useAsync(() => (tab === "artists" ? sp.followedArtists() : Promise.resolve([] as Artist[])), [tab, savedRev]);
  const shows = useAsync(async () => (tab === "shows" ? sp.allSavedShows() : ([] as Show[])), [tab, savedRev]);
  const n = filter.trim().toLocaleLowerCase("tr-TR");
  const match = (s: string) => !n || s.toLocaleLowerCase("tr-TR").includes(n);
  const order = <T extends { name: string }>(list: T[]) => (sort === "name" ? [...list].sort((a, b) => a.name.localeCompare(b.name, "tr")) : list);
  return (
    <div class="page">
      <h1 class="page-title">KİTAPLIK</h1>
      <div class="tabs">
        {(
          [
            ["playlists", "LİSTELER"],
            ["albums", "ALBÜMLER"],
            ["artists", "SANATÇILAR"],
            ["shows", "PODCAST"],
          ] as [LibTab, string][]
        ).map(([id, l]) => (
          <button key={id} class={`tab ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>
            {sentence(l)}
          </button>
        ))}
        <span class="grow" />
        <input class="input sm" placeholder="Süz…" value={filter} onInput={(e) => setFilter((e.target as HTMLInputElement).value)} />
        <select class="input sm" value={sort} onChange={(e) => setSort((e.target as HTMLSelectElement).value as any)}>
          <option value="recent">SON EKLENEN</option>
          <option value="name">A → Z</option>
        </select>
      </div>
      {tab === "playlists" ? (
        <>
          <div class="row gap">
            <button class="btn" onClick={() => ui.set({ dialog: { kind: "newPlaylist" } })}>
              <Icon name="plus" /> YENİ LİSTE
            </button>
            <button class="btn" title="Başka bir uygulamadaki listeni şarkı adlarından kur" onClick={() => ui.set({ dialog: { kind: "listImport" } })}>
              <Icon name="folder" /> LİSTE TAŞI
            </button>
            <button class="btn" onClick={() => loadLibrary(true)}>
              <Icon name="refresh" /> YENİLE
            </button>
          </div>
          <div class="grid wrap">
            {match("Beğenilen Şarkılar") ? <Card img={LIKED_COVER} title="Beğenilen Şarkılar" sub="Çalma listesi" onOpen={() => go({ page: "liked" })} /> : null}
            {order(pls.playlists.filter((p) => match(p.name))).map((p) => (
              <Card
                key={p.id} uri={p.uri}
                img={bestImage(p.images)}
                title={p.name}
                sub={`${p.owner.id === pls.me?.id ? "Sen" : p.owner.display_name ?? ""}${p.total ? " · " + p.total : ""}`}
                onOpen={() => go({ page: "playlist", id: p.id })}
                onPlay={() => playSpotify({ contextUri: p.uri })}
              />
            ))}
          </div>
          {!pls.loaded ? <SkeletonGrid /> : null}
        </>
      ) : null}
      {tab === "albums" ? (
        albums.error ? (
          <ErrorBox error={albums.error} retry={albums.reload} />
        ) : albums.loading && !albums.data?.length ? (
          <SkeletonGrid />
        ) : (albums.data ?? []).length === 0 ? (
          <Empty title="KAYDEDİLMİŞ ALBÜM YOK" />
        ) : (
          <div class="grid wrap">
            {order((albums.data ?? []).filter((a) => match(a.name + " " + (a.artists?.map((x) => x.name).join(" ") ?? "")))).map((a) => (
              <Card key={a.id} uri={a.uri} img={bestImage(a.images)} title={a.name} sub={a.artists?.map((x) => x.name).join(", ")} onOpen={() => go({ page: "album", id: a.id })} onPlay={() => playSpotify({ contextUri: a.uri })} />
            ))}
          </div>
        )
      ) : null}
      {tab === "artists" ? (
        artists.error ? (
          <ErrorBox error={artists.error} retry={artists.reload} />
        ) : artists.loading && !artists.data?.length ? (
          <SkeletonGrid />
        ) : (artists.data ?? []).length === 0 ? (
          <Empty title="TAKİP ETTİĞİN SANATÇI YOK" />
        ) : (
          <div class="grid wrap">
            {order((artists.data ?? []).filter((a) => match(a.name))).map((a) => (
              <Card key={a.id} uri={a.uri} round img={bestImage(a.images)} title={a.name} sub="Sanatçı" onOpen={() => go({ page: "artist", id: a.id })} onPlay={() => playSpotify({ contextUri: a.uri })} />
            ))}
          </div>
        )
      ) : null}
      {tab === "shows" ? (
        shows.error ? (
          <ErrorBox error={shows.error} retry={shows.reload} />
        ) : shows.loading && !shows.data?.length ? (
          <SkeletonGrid />
        ) : (
          <div class="grid wrap">
            {match("Bölümlerin") ? <Card img={EPISODES_COVER} title="Bölümlerin" sub="Kaydedilen ve yeni bölümler" onOpen={() => go({ page: "episodes" })} /> : null}
            {order((shows.data ?? []).filter((s) => match(s.name))).map((s) => (
              <Card key={s.id} uri={s.uri} img={bestImage(s.images)} title={s.name} sub={s.publisher ?? "PODCAST"} onOpen={() => go({ page: "show", id: s.id })} />
            ))}
          </div>
        )
      ) : null}
    </div>
  );
}

// ---------------- Sıra ----------------

const mix = <T,>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};
/** Seçilenler başta, kalanlar kendi sırasıyla. */
const toTop = <T,>(a: T[], idx: number[]): T[] => [...idx.map((i) => a[i]), ...a.filter((_, i) => !idx.includes(i))];

/** Sırayı değiştirir; bildirimdeki düğmeyle eski sıra geri gelir. */
function changeQueue(entries: QueueEntry[], text: string) {
  const before = soloist.get().upcoming;
  setSpotifyUpcoming(entries);
  toast(text, "ok", { label: "GERİ AL", run: () => setSpotifyUpcoming(before) });
}

function QueueHead({ onClear, onMix, uris }: { onClear?: () => void; /** Sırayı yeniden karıştır */ onMix?: () => void; /** Sırayı listeye kaydet (Spotify şarkıları) */ uris?: string[] }) {
  return (
    <div class="row between q-head">
      <h2 class="sub-title">SIRADAKİLER</h2>
      <span class="grow" />
      {onMix ? (
        <button class="btn sm" title="Sıradaki şarkıları yeni bir düzende karıştır" onClick={onMix}>
          <Icon name="shuffle" size={14} /> Yeniden karıştır
        </button>
      ) : null}
      {uris?.length ? (
        <button class="btn sm" title="Çalan şarkıyı ve sıradakileri yeni listeye kaydet" onClick={() => ui.set({ dialog: { kind: "newPlaylist", uris, name: `Sıram · ${new Date().toLocaleDateString("tr-TR", { day: "numeric", month: "long" })}` } })}>
          <Icon name="plus" size={14} /> Liste olarak kaydet
        </button>
      ) : null}
      {onClear ? (
        <button class="btn sm" onClick={onClear}>
          <Icon name="trash" size={14} /> Sırayı temizle
        </button>
      ) : null}
    </div>
  );
}

const clearQueue = () => changeQueue([], "SIRA TEMİZLENDİ");

/** Sıra ile Son dinlediklerin arasında geçiş (Spotify'daki sıra panelinin iki sekmesi). */
export const QueueTabs = ({ on }: { on: "queue" | "recent" }) => (
  <div class="tabs ep-tabs">
    <button class={`tab ${on === "queue" ? "on" : ""}`} onClick={() => go({ page: "queue" })}>
      Sıra
    </button>
    <button class={`tab ${on === "recent" ? "on" : ""}`} onClick={() => go({ page: "recent" })}>
      Son dinlediklerin
    </button>
  </div>
);

export function QueuePage({ tabs = true }: { tabs?: boolean }) {
  const now = useNow();
  const raw = useStore(soloist, (x) => ({ upcoming: x.upcoming, previous: x.previous, connected: x.connected, ctx: x.contextName }));
  const auto = useStore(settings, (x) => x.autoplayOn);
  const s = useMemo(() => ({ ...raw, upcoming: shownUpcoming(raw.upcoming) }), [raw, auto]);
  const k = useStore(kaset, (x) => ({ queue: x.queue, index: x.index, lib: x.library }));
  // Sıra bazen yalnız şarkı adresiyle gelir: boş satır görünmesin, adı ve kapağı tamamla.
  const upcoming = useFilled(s.upcoming, 60);
  useEffect(() => {
    send("get_queue", { limit: 0 });
  }, []);
  if (now.source === "kaset") {
    const items = k.queue
      .map((id, i) => {
        const t = k.lib.tracks.find((x) => x.id === id);
        return t ? { key: `${id}:${i}`, name: t.title, artists: [{ name: t.artist }], cover: coverSrc(t), durationMs: t.duration_ms, uri: `kaset:${id}`, abs: i } : null;
      })
      .filter(Boolean) as (QItem & { abs: number })[];
    const cur = items.find((x) => x.abs === k.index);
    const up = items.filter((x) => x.abs > k.index);
    const done = items.filter((x) => x.abs < k.index);
    return (
      <div class="page">
        <h1 class="page-title">SIRA · KASET</h1>
        {tabs ? <QueueTabs on="queue" /> : null}
        {cur ? (
          <>
            <h2 class="sub-title keep">Şimdi çalıyor</h2>
            <QueueList items={[cur]} />
          </>
        ) : null}
        <QueueHead onMix={up.length > 1 ? () => setKasetUpcoming(mix(up.map((x) => k.queue[x.abs]))) : undefined} onClear={up.length ? () => removeFromKasetQueue(up.map((x) => x.abs)) : undefined} />
        {up.length ? (
          <QueueList items={up} onMove={(f, t) => moveKaset(up[f].abs, up[t].abs)} onPlay={(i) => jumpKaset(up[i].abs)} onRemove={(i) => removeFromKasetQueue([up[i].abs])} onRemoveMany={(is) => removeFromKasetQueue(is.map((i) => up[i].abs))} onTop={(is) => setKasetUpcoming(toTop(up.map((x) => k.queue[x.abs]), is))} />
        ) : (
          <div class="dim pad">SIRADA ŞARKI YOK</div>
        )}
        {done.length ? (
          <>
            <h2 class="sub-title">ÖNCEKİLER</h2>
            <QueueList items={done} past onPlay={(i) => jumpKaset(done[i].abs)} />
          </>
        ) : null}
        <p class="note">Basılı tutup sürükleyerek ya da soldaki tutamaktan sıranın yerini değiştirebilirsin. Çift tıkla: o şarkıya atla.</p>
      </div>
    );
  }
  const badge = (src: string) => (src === "queue" ? "SIRAYA EKLENDİ" : src === "autoplay" ? "OTOMATİK" : "LİSTE");
  const toItem = (q: QueueEntry, i: number, past = false): QItem => ({
    key: `${past ? "p" : "u"}:${q.uid}:${i}`,
    name: q.item.name,
    artists: q.item.artists,
    album: q.item.album,
    cover: q.item.cover,
    durationMs: q.item.durationMs,
    badge: badge(q.source),
    uri: q.item.uri,
  });
  const move = (from: number, to: number) => {
    const list = [...s.upcoming];
    const [x] = list.splice(from, 1);
    list.splice(to, 0, x);
    setSpotifyUpcoming(list);
  };
  return (
    <div class="page">
      <h1 class="page-title">SIRA</h1>
      {tabs ? <QueueTabs on="queue" /> : null}
      {!s.connected ? <Empty title="SES MOTORU BAĞLI DEĞİL">Bir şarkı çalınca sıra burada görünür.</Empty> : null}
      {now.item ? (
        <>
          <h2 class="sub-title keep">Şimdi çalıyor{s.ctx ? ` · ${s.ctx}` : ""}</h2>
          <div class="q-now">
            <QueueList items={[{ key: "now", name: now.item.name, artists: now.item.artists, album: now.item.album, cover: now.item.cover, durationMs: now.item.durationMs, uri: now.item.uri }]} />
          </div>
        </>
      ) : null}
      <QueueHead onMix={s.upcoming.length > 1 ? () => changeQueue(mix(s.upcoming), "SIRA YENİDEN KARIŞTIRILDI") : undefined} onClear={s.upcoming.length ? clearQueue : undefined} uris={s.upcoming.length ? [now.item?.uri, ...s.upcoming.map((q) => q.item.uri)].filter((u): u is string => !!u?.startsWith("spotify:track:")) : undefined} />
      {s.upcoming.length ? (
        <QueueList items={upcoming.map((q, i) => toItem(q, i))} onMove={move} onPlay={(i) => playFromUpcoming(i)} onRemove={removeFromUpcoming} onRemoveMany={(is) => changeQueue(s.upcoming.filter((_, i) => !is.includes(i)), `${is.length} ŞARKI SIRADAN ÇIKARILDI`)} onTop={(is) => setSpotifyUpcoming(toTop(s.upcoming, is))} />
      ) : (
        <div class="dim pad">SIRADA ŞARKI YOK</div>
      )}
      {s.previous.length ? (
        <>
          <h2 class="sub-title">ÖNCEKİLER</h2>
          <QueueList items={s.previous.slice(0, 15).map((q, i) => toItem(q, i, true))} past />
        </>
      ) : null}
      <p class="note">Basılı tutup sürükleyerek ya da soldaki tutamaktan sıranın yerini değiştirebilirsin; şarkı adına tıkla albüme, sanatçı adına tıkla sanatçıya git; çift tıkla o şarkıya atla, Ctrl ya da Shift ile birden çok şarkı seç, sağ tıkla daha fazlası. Spotify sırayı yerinde değiştirmeye izin vermediği için yeni düzen, çalan şarkı kaldığı yerden sürecek şekilde yeniden başlatılır.</p>
    </div>
  );
}

// ---------------- Sözler ----------------

export function LyricsPage() {
  const now = useNow();
  const [lyr, setLyr] = useState<Lyrics | null | undefined>(undefined);
  const std = useStore(settings, (s) => s.standardMode);
  const flowOn = useStore(settings, (s) => s.lyricsFlow);
  const bg = useStore(settings, (s) => s.stdBg);
  const box = useRef<HTMLDivElement>(null);
  const userScroll = useRef(0);
  const idx = useLyricSync(lyr?.synced, box, now.durationMs);
  useEffect(() => {
    setLyr(undefined);
    if (!now.item) return;
    let alive = true;
    getLyrics(now.item.name, now.item.artists[0]?.name ?? "", now.item.album?.name ?? "", now.item.durationMs).then((l) => alive && setLyr(l));
    return () => {
      alive = false;
    };
  }, [now.item?.uri, now.item?.name, now.item?.artists[0]?.name]);
  useEffect(() => {
    if (Date.now() - userScroll.current < 4000) return;
    const el = box.current?.querySelector(`[data-l="${idx}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [idx]);
  if (!now.item) return <div class="page"><Empty icon="lyrics" title="ŞU AN BİR ŞEY ÇALMIYOR" /></div>;
  // Kendi arka planın varken akan renkler resmi kapatmasın: orada sade görünüm kullanılır.
  const canFlow = std && bg === "none";
  const flow = canFlow && flowOn;
  return (
    <div class={`page lyrics-page ${flow ? "flow" : ""}`}>
      {flow ? <FlowBackground cover={now.item.cover} /> : null}
      <div class="lyr-head">
        <Cover src={now.item.cover} size={72} label={now.item.name} />
        <div>
          <div class="lyr-title">{now.item.name}</div>
          <div class="dim">{now.item.artists.map((a) => a.name).join(", ")}</div>
        </div>
        {lyr && !lyr.instrumental && (lyr.synced?.length || lyr.plain) ? (
          <button class="icon-btn lyr-share-btn" title="Sözleri görsel olarak paylaş" onClick={() => ui.set({ dialog: { kind: "lyricShare" } })}>
            <Icon name="share" size={16} />
          </button>
        ) : null}
        {canFlow ? (
          <button class={`icon-btn lyr-flow-btn ${flow ? "on" : ""}`} aria-pressed={flow} aria-label="Akan arka plan" title={flow ? "Akan arka planı kapat" : "Akan arka planı aç"} onClick={() => setSetting("lyricsFlow", !flowOn)}>
            <Icon name="spark" size={16} />
          </button>
        ) : null}
      </div>
      <div class="lyr-body" ref={box} onWheel={() => (userScroll.current = Date.now())}>
        {lyr === undefined ? <div class="dim">SÖZLER ARANIYOR…</div> : null}
        {lyr === null ? (
          <Empty icon="lyrics" title="SÖZ BULUNAMADI">
            Sözler LRCLIB'den geliyor; bu şarkı orada yok.
          </Empty>
        ) : null}
        {lyr?.instrumental ? <div class="lyr-line cur">♪ ENSTRÜMANTAL ♪</div> : null}
        {lyr?.synced?.length
          ? lyr.synced.map((l, i) => (
              <div key={i} data-l={i} class={`lyr-line ${i === idx ? "cur" : i < idx ? "past" : ""}`}
                style={std ? { "--d": Math.min(6, Math.abs(i - Math.max(0, idx))) } : undefined}
                onClick={() => {
                  userScroll.current = 0;
                  seek(l.ms);
                }}
                title="Bu satıra atla"
              >
                <LyricWords text={l.text} letters={Math.abs(i - Math.max(0, idx)) <= 1} />
              </div>
            ))
          : lyr?.plain
            ? lyr.plain.split("\n").map((l, i) => (
                <div key={i} class="lyr-line plain">
                  {l || " "}
                </div>
              ))
            : null}
      </div>
      <div class="fine">SÖZLER: LRCLIB.NET</div>
    </div>
  );
}

// ---------------- İstatistik ----------------

export function StatsPage() {
  const [range, setRange] = useState<"short_term" | "medium_term" | "long_term">("short_term");
  const top = useAsync(() => Promise.all([sp.topTracks(range), sp.topArtists(range)]), [range]);
  const local = useMemo(() => history(), []);
  const days = useMemo(() => {
    const out: { label: string; min: number }[] = [];
    for (let d = 13; d >= 0; d--) {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - d);
      const end = start.getTime() + 86400000;
      const ms = local.filter((p) => p.at >= start.getTime() && p.at < end).reduce((s, p) => s + p.ms, 0);
      out.push({ label: start.toLocaleDateString("tr-TR", { day: "numeric", month: "short" }), min: Math.round(ms / 60000) });
    }
    return out;
  }, [local]);
  const max = Math.max(1, ...days.map((d) => d.min));
  const totalMin = days.reduce((s, d) => s + d.min, 0);
  const topLocal = useMemo(() => {
    const cut = Date.now() - 14 * 86400000;
    const m = new Map<string, { name: string; artist: string; cover?: string; n: number; ms: number; uri: string }>();
    for (const p of local.filter((x) => x.at > cut)) {
      const e = m.get(p.uri) ?? { name: p.name, artist: p.artist, cover: p.cover, n: 0, ms: 0, uri: p.uri };
      e.n++;
      e.ms += p.ms;
      m.set(p.uri, e);
    }
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 10);
  }, [local]);
  return (
    <div class="page">
      <div class="row between">
        <h1 class="page-title">İSTATİSTİK</h1>
        <button class="btn primary" onClick={() => go({ page: "recap" })}>
          <Icon name="spark" /> {new Date().getFullYear()} özetin
        </button>
      </div>
      <section class="panel-inset stats-chart">
        <div class="row between">
          <h2 class="sub-title keep">Son 14 gün · Naphian'da</h2>
          <span class="lcd">{totalMin} DAKİKA</span>
        </div>
        <div class="bars">
          {days.map((d) => (
            <div class="bar-col" key={d.label} title={`${d.label}: ${d.min} dk`}>
              <div class="bar" style={{ height: `${(d.min / max) * 100}%` }} />
              <span class="bar-l">{d.label.split(" ")[0]}</span>
            </div>
          ))}
        </div>
        {topLocal.length ? (
          <div class="top-local">
            {topLocal.map((t, i) => (
              <div class="q-row" key={t.uri}>
                <span class="lcd n">{String(i + 1).padStart(2, "0")}</span>
                <Cover src={t.cover} size={36} label={t.name} />
                <div class="tt">
                  <span class="t-name">{t.name}</span>
                  <span class="t-artist">{t.artist}</span>
                </div>
                <span class="lcd">{t.n}×</span>
              </div>
            ))}
          </div>
        ) : (
          <div class="dim pad">HENÜZ KAYIT YOK. 30 SANİYEDEN UZUN DİNLEDİĞİN ŞARKILAR BURAYA YAZILIR.</div>
        )}
      </section>
      <div class="tabs">
        {(
          [
            ["short_term", "SON 4 HAFTA"],
            ["medium_term", "SON 6 AY"],
            ["long_term", "TÜM ZAMANLAR"],
          ] as const
        ).map(([id, l]) => (
          <button key={id} class={`tab ${range === id ? "on" : ""}`} onClick={() => setRange(id)}>
            {sentence(l)}
          </button>
        ))}
      </div>
      {top.error ? <ErrorBox error={top.error} retry={top.reload} /> : null}
      {top.data ? (
        <>
          <h2 class="sub-title keep">Spotify'a göre en çok dinlediğin sanatçılar</h2>
          <div class="grid wrap">
            {top.data[1].items.slice(0, 12).map((a, i) => (
              <Card key={a.id} uri={a.uri} round img={bestImage(a.images)} title={`${i + 1}. ${a.name}`} onOpen={() => go({ page: "artist", id: a.id })} onPlay={() => playSpotify({ contextUri: a.uri })} />
            ))}
          </div>
          <h2 class="sub-title">EN ÇOK DİNLEDİĞİN ŞARKILAR</h2>
          <TrackList tracks={top.data[0].items as Track[]} onPlay={(t) => playSpotify({ uris: top.data![0].items.map((x) => x.uri), startUri: t.uri, radio: t as Track })} />
        </>
      ) : null}
    </div>
  );
}

export { idFromUri };
