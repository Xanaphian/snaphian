import { useEffect, useState } from "preact/hooks";
import { bestImage, sp } from "../lib/spotify";
import type { AlbumRef, Artist, Playlist, Show, Track } from "../lib/types";
import { Card, Cover, Empty, ErrorBox, Shelf, SkeletonGrid, useRetryOnline } from "../components/common";
import { Icon } from "../components/Icon";
import { go } from "../lib/ui";
import { playSpotify } from "../lib/player";
import { useStore } from "../lib/store";
import { library, loadLibrary } from "../lib/library";
import { greeting, sentence } from "../lib/format";
import { kaset, playKaset, coverSrc } from "../lib/kaset";
import { settings } from "../lib/settings";
import { themeById } from "../lib/themes";
import { HomeRack } from "./HomeRack";
import { ForYou, MoreMixes } from "./Mix";

export interface HomeData {
  recent: Track[];
  /** Son çalınanların ne zaman çalındığı (uri → ISO zaman) ve bugünkü dinlemeler. */
  playedAt: Record<string, string>;
  today: Track[];
  recentContexts: { uri: string; type: string }[];
  topTracks: Track[];
  topArtists: Artist[];
  albums: AlbumRef[];
  shows: Show[];
  /** Podcastler alınamadıysa hatası ("podcast yok" ile karışmasın) */
  showsError?: unknown;
}

let cached: { at: number; rev: number; data: HomeData } | null = null;

export async function loadHome(): Promise<HomeData> {
  const rev = library.get().savedRev;
  if (cached && cached.rev === rev && Date.now() - cached.at < 5 * 60000) return cached.data;
  // Biri başarısız olursa diğerleri yine gösterilsin.
  const failed: unknown[] = [];
  let showsError: unknown;
  const safe = <T,>(p: Promise<T>, fallback: T) =>
    p.catch((e) => {
      failed.push(e);
      return fallback;
    });
  const [recent, top, artists, albums, shows] = await Promise.all([
    safe(sp.recentlyPlayed(), [] as { track: Track; context: any }[]),
    safe(sp.topTracks("short_term"), { items: [] as Track[], total: 0, next: null, offset: 0 }),
    safe(sp.topArtists("medium_term"), { items: [] as Artist[], total: 0, next: null, offset: 0 }),
    safe(sp.savedAlbums(), { items: [] as AlbumRef[], total: 0, next: null, offset: 0 }),
    safe(sp.savedShows().catch((e) => Promise.reject((showsError = e))), { items: [] as Show[], total: 0, next: null, offset: 0 }),
  ]);
  const seen = new Set<string>();
  const recentTracks: Track[] = [];
  const ctxSeen = new Set<string>();
  const recentContexts: { uri: string; type: string }[] = [];
  const playedAt: Record<string, string> = {};
  const today: Track[] = [];
  const day = new Date().toDateString();
  for (const r of recent as { track: Track; context: any; played_at?: string }[]) {
    if (r.played_at && new Date(r.played_at).toDateString() === day) today.push(r.track);
    if (!seen.has(r.track.uri)) {
      seen.add(r.track.uri);
      recentTracks.push(r.track);
      if (r.played_at) playedAt[r.track.uri] = r.played_at;
    }
    const c = r.context;
    if (c?.uri && !ctxSeen.has(c.uri)) {
      ctxSeen.add(c.uri);
      recentContexts.push({ uri: c.uri, type: c.type });
    }
  }
  // Hiçbiri gelmediyse (internet yok, oturum düştü) boş sayfa yerine hatayı göster.
  if (failed.length === 5) throw failed[0];
  const data = { recent: recentTracks, playedAt, today, recentContexts, topTracks: top.items, topArtists: artists.items, albums: albums.items, shows: shows.items, showsError };
  // Eksik gelen sonucu 5 dakika saklama: bir sonraki açılışta yeniden denensin.
  cached = failed.length ? null : { at: Date.now(), rev, data };
  return data;
}

export function HomePage() {
  const rack = useStore(settings, (s) => !!themeById(s.theme).rack && !s.standardMode);
  return rack ? <HomeRack /> : <HomeClassic />;
}

function HomeClassic() {
  const [data, setData] = useState<HomeData | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const lib = useStore(library, (s) => ({ playlists: s.playlists, me: s.me, error: s.error }));
  const kTracks = useStore(kaset, (s) => s.library.tracks);
  const kLoaded = useStore(kaset, (s) => s.loaded);
  const [chip, setChip] = useState<"all" | "music" | "podcast" | "kaset">("all");
  const show = (k: "music" | "podcast" | "kaset") => chip === "all" || chip === k;
  const load = () => {
    setErr(null);
    loadHome().then(setData, setErr);
  };
  useEffect(load, []);
  useRetryOnline(!!err, load);

  const recentPlaylists: Playlist[] = (data?.recentContexts ?? [])
    .filter((c) => c.type === "playlist")
    .map((c) => lib.playlists.find((p) => p.uri === c.uri))
    .filter((p): p is Playlist => !!p);

  return (
    <div class="page home">
      <div class="home-chips">
        {(
          [
            ["all", "Tümü"],
            ["music", "Müzik"],
            ["podcast", "Podcastler"],
            ["kaset", "Kasetler"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} class={`pill ${chip === k ? "on" : ""}`} onClick={() => setChip(k)}>
            {l}
          </button>
        ))}
        <span class="grow" />
        <button class="icon-btn" title="Yenilikler: sevdiğin sanatçılardan ve podcastlerden yeni çıkanlar" onClick={() => go({ page: "news" })}>
          <Icon name="bell" size={18} />
        </button>
        <button class="icon-btn" title="Son dinlediklerin" onClick={() => go({ page: "recent" })}>
          <Icon name="clock" size={18} />
        </button>
      </div>
      <h1 class="page-title greet">
        {sentence(greeting())}
        {lib.me?.display_name ? `, ${lib.me.display_name}` : ""}
      </h1>
      {lib.error ? <ErrorBox error={lib.error} retry={() => loadLibrary(true)} /> : null}
      {err ? <ErrorBox error={err} retry={load} /> : null}

      {show("music") && (recentPlaylists.length || lib.playlists.length) ? (
        <div class="quick-grid">
          {(recentPlaylists.length ? recentPlaylists : lib.playlists).slice(0, 8).map((p) => (
            <button key={p.id} class="quick" onClick={() => go({ page: "playlist", id: p.id })}>
              <Cover src={bestImage(p.images, 64)} size={56} />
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

      {show("music") && lib.me ? <ForYou /> : null}
      {show("music") && data?.topTracks.length ? <MoreMixes artists={data.topArtists} tracks={data.topTracks} /> : null}

      {!data && !err && chip !== "kaset" ? <SkeletonGrid n={6} /> : null}

      {show("music") && data?.recent.length ? (
        <Shelf title="SON ÇALINANLAR" more={() => go({ page: "recent" })}>
          {data.recent.slice(0, 18).map((t) => (
            <Card
              key={t.uri}
              img={bestImage(t.album?.images)}
              title={t.name}
              sub={t.artists.map((a) => a.name).join(", ")}
              onOpen={() => t.album && go({ page: "album", id: t.album.id })}
              onPlay={() => playSpotify({ uris: data.recent.map((x) => x.uri), startUri: t.uri, radio: t })}
            />
          ))}
        </Shelf>
      ) : null}

      {show("music") && data?.topTracks.length ? (
        <Shelf title="BU ARALAR ÇOK DİNLEDİKLERİN" count={data.topTracks.length}>
          {data.topTracks.slice(0, 18).map((t) => (
            <Card
              key={t.uri}
              img={bestImage(t.album?.images)}
              title={t.name}
              sub={t.artists.map((a) => a.name).join(", ")}
              onOpen={() => t.album && go({ page: "album", id: t.album.id })}
              onPlay={() => playSpotify({ uris: data.topTracks.map((x) => x.uri), startUri: t.uri, radio: t })}
            />
          ))}
        </Shelf>
      ) : null}

      {show("music") && data?.topArtists.length ? (
        <Shelf title="SANATÇILARIN" count={data.topArtists.length}>
          {data.topArtists.slice(0, 18).map((a) => (
            <Card key={a.id} uri={a.uri} round img={bestImage(a.images)} title={a.name} sub="Sanatçı" onOpen={() => go({ page: "artist", id: a.id })} onPlay={() => playSpotify({ contextUri: a.uri })} />
          ))}
        </Shelf>
      ) : null}

      {show("music") && lib.playlists.length ? (
        <Shelf title="ÇALMA LİSTELERİN" count={lib.playlists.length}>
          {lib.playlists.slice(0, 24).map((p) => (
            <Card
              key={p.id} uri={p.uri}
              img={bestImage(p.images)}
              title={p.name}
              sub={p.owner.display_name ?? ""}
              onOpen={() => go({ page: "playlist", id: p.id })}
              onPlay={() => playSpotify({ contextUri: p.uri })}
            />
          ))}
        </Shelf>
      ) : null}

      {show("music") && data?.albums.length ? (
        <Shelf title="KAYDETTİĞİN ALBÜMLER" count={data.albums.length}>
          {data.albums.slice(0, 18).map((a) => (
            <Card
              key={a.id} uri={a.uri}
              img={bestImage(a.images)}
              title={a.name}
              sub={a.artists?.map((x) => x.name).join(", ")}
              onOpen={() => go({ page: "album", id: a.id })}
              onPlay={() => playSpotify({ contextUri: a.uri })}
            />
          ))}
        </Shelf>
      ) : null}

      {show("podcast") && data?.shows.length ? (
        <Shelf title="PODCAST'LERİN" count={data.shows.length}>
          {data.shows.slice(0, 18).map((s) => (
            <Card key={s.id} uri={s.uri} img={bestImage(s.images)} title={s.name} sub={s.publisher ?? "Podcast"} onOpen={() => go({ page: "show", id: s.id })} />
          ))}
        </Shelf>
      ) : null}

      {show("kaset") && kTracks.length ? (
        <Shelf title="KASETLERİN" count={kTracks.length} more={() => go({ page: "kaset" })}>
          {kTracks.slice(0, 6).map((t) => (
            <Card key={t.id} img={coverSrc(t)} title={t.title} sub={t.artist} onOpen={() => go({ page: "kaset" })} onPlay={() => playKaset(kTracks.map((x) => x.id), t.id)} />
          ))}
        </Shelf>
      ) : null}

      {/* Seçilen bölümde hiçbir şey yoksa sayfa bomboş kalmasın */}
      {chip === "podcast" && data && !data.shows.length ? (
        data.showsError ? (
          <ErrorBox error={data.showsError} retry={load} />
        ) : (
          <Empty icon="podcast" title="TAKİP ETTİĞİN PODCAST YOK">
            Aramada PODCAST sekmesinden bulup takip ettiklerin burada görünür.
          </Empty>
        )
      ) : null}
      {chip === "kaset" && kLoaded && !kTracks.length ? (
        <Empty icon="tape" title="HENÜZ KASETİN YOK">
          <p>Bilgisayarındaki ses dosyalarını kaset olarak ekleyebilirsin.</p>
          <button class="btn" onClick={() => go({ page: "kaset" })}>
            Kasetlere git
          </button>
        </Empty>
      ) : null}
      {chip === "music" && data && !lib.playlists.length && !data.recent.length && !data.topTracks.length && !data.topArtists.length && !data.albums.length ? (
        <Empty icon="disc" title="BURASI HENÜZ BOŞ">Bir şeyler dinledikçe son çalınanlar ve listelerin burada görünür.</Empty>
      ) : null}
    </div>
  );
}
