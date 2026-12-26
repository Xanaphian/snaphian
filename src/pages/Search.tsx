import { kindOf, remember, type Opened } from "../lib/recentOpened";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { BROWSE } from "../lib/browse";
import { bestImage, idFromUri, parseLink, rateLimitedFor, sp, type SpotifyError } from "../lib/spotify";
import type { AlbumRef, Artist, Playlist, Show, Track } from "../lib/types";
import { Card, Empty, ErrorBox, Skeleton, useRetryOnline } from "../components/common";
import { TrackList } from "../components/TrackList";
import { go, openMenu, type Route } from "../lib/ui";
import { trackMenuItems, trackTarget } from "../lib/trackMenu";
import { Icon } from "../components/Icon";
import { playSpotify } from "../lib/player";
import { useStore } from "../lib/store";
import { library } from "../lib/library";
import { knownLiked } from "../lib/liked";
import { EpisodeRow } from "./Episodes";
import { settings, setSetting } from "../lib/settings";
import { sentence, year } from "../lib/format";
import { searchProfiles, type ProfileHit } from "../lib/profiles";

type Tab = "all" | "track" | "artist" | "album" | "playlist" | "show" | "episode" | "user";
type SpTab = Exclude<Tab, "all" | "user">;
const TABS: [Tab, string][] = [
  ["all", "TÜMÜ"],
  ["track", "ŞARKILAR"],
  ["artist", "SANATÇILAR"],
  ["album", "ALBÜMLER"],
  ["playlist", "LİSTELER"],
  ["show", "PODCAST"],
  ["episode", "BÖLÜMLER"],
  ["user", "PROFİLLER"],
];

interface Results {
  tracks: Track[];
  artists: Artist[];
  albums: AlbumRef[];
  playlists: Playlist[];
  shows: Show[];
  episodes: Track[];
  users: ProfileHit[];
  more: Record<string, boolean>;
}

function saveRecent(q: string) {
  if (q.length < 2 || parseLink(q)) return;
  const cur = settings.get().recentSearches;
  if (cur[0] === q) return;
  setSetting("recentSearches", [q, ...cur.filter((x) => x.toLocaleLowerCase("tr-TR") !== q.toLocaleLowerCase("tr-TR"))].slice(0, 10));
}

/** Sonuca git: şarkıysa çal, değilse sayfasını aç. */
async function openHit(o: Opened) {
  remember(o);
  const id = idFromUri(o.uri);
  if (kindOf(o.uri) !== "track") return go({ page: kindOf(o.uri), id } as Route);
  const t = await sp.track(id).catch(() => null);
  playSpotify({ uris: [o.uri], radio: t ?? undefined });
}

function Hit({ uri, title, sub, img, onForget }: { uri: string; title: string; sub: string; img?: string; onForget?: () => void }) {
  const o = { uri, name: title, sub, img };
  const track = kindOf(uri) === "track";
  const card = (
    <Card uri={track ? undefined : uri} round={kindOf(uri) === "artist"} img={img} title={title} sub={sub} onOpen={() => openHit(o)} onPlay={kindOf(uri) === "show" ? undefined : track ? () => openHit(o) : () => (remember(o), playSpotify({ contextUri: uri }))} />
  );
  if (!onForget) return card;
  return (
    <div class="hit-wrap">
      {card}
      <button class="hit-x" title="Buradan kaldır" onClick={onForget}>
        <Icon name="close" size={12} />
      </button>
    </div>
  );
}

const empty = (): Results => ({ tracks: [], artists: [], albums: [], playlists: [], shows: [], episodes: [], users: [], more: {} });

export function SearchPage({ q, start }: { q?: string; start?: string }) {
  const query = (q ?? "").trim();
  const [tab, setTab] = useState<Tab>((start as Tab) ?? "all");
  // Türe basınca aynı sayfa yeni sekmeyle açılır
  useEffect(() => setTab((start as Tab) ?? "all"), [start]);
  const [res, setRes] = useState<Results>(empty());
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const recent = useStore(settings, (s) => s.recentSearches);
  const opened = useStore(settings, (s) => s.recentOpened);
  const lib = useStore(library, (s) => s.playlists);
  const [retry, setRetry] = useState(0);
  useRetryOnline(!!err, () => setRetry((n) => n + 1));

  useEffect(() => {
    setErr(null);
    // Yeni sonuçlar gelene kadar eskileri ekranda tut (yazarken titremesin).
    if (!query) {
      setRes(empty());
      setLoading(false);
      return;
    }
    setLoading(true);
    let alive = true;
    let retryT: number | undefined;
    const t = window.setTimeout(async () => {
      try {
        // Spotify kullanıcı aramıyor: profiller ayrı toplanır (lib/profiles.ts)
        if (tab === "user") {
          const users = await searchProfiles(query, { deep: true });
          if (alive) setRes({ ...empty(), users });
          return;
        }
        const types = tab === "all" ? ["track", "artist", "album", "playlist", "show", "episode"] : [tab];
        const r = await sp.search(query, types, 0, 10);
        if (!alive) return;
        if (tab === "all")
          // Tümü'nde profiller şarkılardan sonra gelir, aramayı bekletmesin
          searchProfiles(query, { playlists: r.playlists?.items ?? [] })
            .then((users) => alive && setRes((cur) => ({ ...cur, users })))
            .catch(() => {});
        setRes((cur) => ({
          users: tab === "all" ? cur.users : [],
          tracks: r.tracks?.items ?? [],
          artists: r.artists?.items ?? [],
          albums: r.albums?.items ?? [],
          playlists: r.playlists?.items ?? [],
          shows: r.shows?.items ?? [],
          episodes: r.episodes?.items ?? [],
          more: {
            track: !!r.tracks?.next,
            artist: !!r.artists?.next,
            album: !!r.albums?.next,
            playlist: !!r.playlists?.next,
            show: !!r.shows?.next,
            episode: !!r.episodes?.next,
          },
        }));
      } catch (e) {
        if (alive) setErr(e);
        // Spotify "bekle" dediyse süre dolunca kendiliğinden yeniden dene
        if (alive && (e as SpotifyError)?.status === 429) retryT = window.setTimeout(() => setRetry((n) => n + 1), Math.max(1000, rateLimitedFor() + 300));
      } finally {
        if (alive) setLoading(false);
      }
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
      clearTimeout(retryT);
    };
  }, [query, tab, retry]);

  // Son aramalar: yazarken her ara hâl ("rad", "radio"…) değil, yalnız üzerinde durulan ya da
  // sonucuna gidilen arama saklanır.
  const lastQuery = useRef(query);
  lastQuery.current = query;
  useEffect(() => {
    if (!query) return;
    const t = window.setTimeout(() => saveRecent(query), 1500);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => () => saveRecent(lastQuery.current), []);

  // Kilit ref'te (çift tıklama aynı sayfayı iki kez eklemesin), görünüm state'te
  const moreReq = useRef<object | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  useEffect(() => {
    moreReq.current = null;
    setMoreBusy(false);
  }, [query, tab]);
  /** Tür başına Spotify'dan kaç sonuç istendi. Listedeki sayıya bakılmaz: Spotify bazı satırları boş gönderir, onlar elenir. */
  const nextAt = useRef<Record<string, number>>({});
  useEffect(() => {
    nextAt.current = {};
  }, [query, tab, retry]);
  const loadMore = async (type: SpTab) => {
    if (moreReq.current) return;
    const req = (moreReq.current = {});
    setMoreBusy(true);
    const key = (type + "s") as keyof Results;
    const offset = nextAt.current[type] ?? 10;
    const asked = query;
    try {
      const r = await sp.search(query, [type], offset, 10);
      // bu arada arama değiştiyse eski sonuçları yeni listeye ekleme
      if (asked === lastQuery.current && moreReq.current === req) {
        const page = (r as any)[type + "s"];
        nextAt.current[type] = offset + 10;
        const seen = new Set((res[key] as { uri: string }[]).map((x) => x.uri));
        const fresh = ((page?.items ?? []) as { uri: string }[]).filter((x) => !seen.has(x.uri));
        setRes((cur) => ({ ...cur, [key]: [...(cur[key] as unknown[]), ...fresh], more: { ...cur.more, [type]: !!page?.next } }));
      }
    } catch (e) {
      if (moreReq.current === req) setErr(e);
    }
    if (moreReq.current === req) {
      moreReq.current = null;
      setMoreBusy(false);
    }
  };

  // Beğenilenler bu oturumda okunduysa içlerinden eşleşenler: Spotify'a istek gitmez
  const likedMatches = useMemo(() => {
    const n = query.toLocaleLowerCase("tr-TR");
    if (n.length < 2) return [];
    return (knownLiked() ?? []).filter((t) => `${t.name} ${t.artists.map((a) => a.name).join(" ")}`.toLocaleLowerCase("tr-TR").includes(n)).slice(0, 5);
  }, [query, res]);
  // Kitaplığında eşleşen listeler
  const libMatches = useMemo(() => {
    if (!query) return [];
    const n = query.toLocaleLowerCase("tr-TR");
    return lib.filter((p) => p.name.toLocaleLowerCase("tr-TR").includes(n)).slice(0, 6);
  }, [query, lib]);

  const playTrack = (t: Track) => {
    remember({ uri: t.uri, name: t.name, sub: `${t.artists.map((a) => a.name).join(", ")}`, img: bestImage(t.album?.images) });
    playSpotify({ uris: res.tracks.map((x) => x.uri), startUri: t.uri, radio: t });
  };

  if (!query) {
    return (
      <div class="page">
        <h1 class="page-title">ARA</h1>
        {opened.length ? (
          <section class="shelf">
            <header class="shelf-head">
              <h2 class="keep">Son baktıkların</h2>
              <button class="link" onClick={() => setSetting("recentOpened", [])}>
                Temizle
              </button>
            </header>
            <div class="grid hits">
              {opened.map((o) => (
                <Hit key={o.uri} uri={o.uri} title={o.name} sub={o.sub} img={o.img} onForget={() => setSetting("recentOpened", opened.filter((x) => x.uri !== o.uri))} />
              ))}
            </div>
          </section>
        ) : null}
        {recent.length ? (
          <>
            <h2 class="sub-title">SON ARAMALAR</h2>
            <div class="chips">
              {recent.map((r) => (
                <span key={r} class="chip chip-x">
                  <button onClick={() => go({ page: "search", q: r })}>{r}</button>
                  <button title="Bu aramayı sil" onClick={() => setSetting("recentSearches", recent.filter((x) => x !== r))}>
                    <Icon name="close" size={10} />
                  </button>
                </span>
              ))}
              <button class="chip dim" onClick={() => setSetting("recentSearches", [])}>
                TEMİZLE
              </button>
            </div>
          </>
        ) : null}
        <h2 class="sub-title">HEPSİNE GÖZ AT</h2>
        <div class="browse">
          {BROWSE.map(([name, color]) => (
            <button key={name} class="browse-tile" style={{ background: color }} onClick={() => go({ page: "search", q: name, tab: "playlist" })}>
              {name}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const top = res.artists[0] && res.artists[0].name.toLocaleLowerCase("tr-TR") === query.toLocaleLowerCase("tr-TR") ? res.artists[0] : null;
  // Aranan bir sanatçı değilse en iyi sonuç ilk şarkıdır
  const topTrack = top ? null : res.tracks[0];
  const More = ({ type }: { type: SpTab }) =>
    res.more[type] && tab !== "all" ? (
      <button class="btn more" disabled={moreBusy} onClick={() => loadMore(type)}>
        {moreBusy ? "YÜKLENİYOR…" : "DAHA FAZLA"}
      </button>
    ) : null;

  // Yalnız açık sekmenin sonuçları sayılır: diğer sekmeden kalanlar "sonuç yok"u gizlemesin.
  const found = tab === "all" ? res.tracks.length + res.artists.length + res.albums.length + res.playlists.length + res.shows.length + res.episodes.length + res.users.length : (res[`${tab}s`] as unknown[]).length;
  const pickTab = (id: Tab) => {
    if (id === tab) return;
    setTab(id);
    setLoading(true); // yeni sekme yüklenene kadar "sonuç yok" yanıp sönmesin
  };

  return (
    <div class="page">
      <div class="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} class={`tab ${tab === id ? "on" : ""}`} onClick={() => pickTab(id)}>
            {sentence(label)}
          </button>
        ))}
      </div>
      {err ? <ErrorBox error={err} retry={() => setRetry((n) => n + 1)} /> : null}
      {loading && !found ? <Skeleton rows={6} /> : null}

      {tab === "all" && libMatches.length ? (
        <section class="shelf">
          <header class="shelf-head">
            <h2>KİTAPLIĞINDA</h2>
          </header>
          <div class="grid">
            {libMatches.map((p) => (
              <Hit key={p.id} uri={p.uri} img={bestImage(p.images)} title={p.name} sub="Çalma listesi" />
            ))}
          </div>
        </section>
      ) : null}

      {tab === "all" && top ? (
        <div class="top-result panel-inset" onClick={() => openHit({ uri: top.uri, name: top.name, sub: "Sanatçı", img: bestImage(top.images) })}>
          <img src={bestImage(top.images)} alt="" />
          <div>
            <div class="dim">EN İYİ SONUÇ · SANATÇI</div>
            <div class="top-name">{top.name}</div>
          </div>
          <button
            class="btn primary"
            onClick={(e) => {
              e.stopPropagation();
              playSpotify({ contextUri: top.uri });
            }}
          >
            ▶ Çal
          </button>
        </div>
      ) : null}

      {tab === "all" && topTrack ? (
        <div class="top-result sq panel-inset" onClick={() => topTrack.album && go({ page: "album", id: topTrack.album.id })} onContextMenu={(e) => openMenu(e, trackMenuItems([trackTarget(topTrack)], { play: () => playSpotify({ uris: [topTrack.uri], radio: topTrack }) }))}>
          <img src={bestImage(topTrack.album?.images)} alt="" />
          <div>
            <div class="dim">EN İYİ SONUÇ · ŞARKI</div>
            <div class="top-name">{topTrack.name}</div>
            <div class="dim">{topTrack.artists.map((a) => a.name).join(", ")}</div>
          </div>
          <button
            class="btn primary"
            onClick={(e) => {
              e.stopPropagation();
              playTrack(topTrack);
            }}
          >
            ▶ Çal
          </button>
        </div>
      ) : null}

      {(tab === "all" || tab === "track") && res.tracks.length ? (
        <section>
          <h2 class="sub-title">ŞARKILAR</h2>
          <TrackList tracks={tab === "all" ? res.tracks.slice(0, 6) : res.tracks} onPlay={playTrack} />
          <More type="track" />
        </section>
      ) : null}

      {tab === "all" && likedMatches.length ? (
        <section>
          <h2 class="sub-title keep">Beğendiklerinden</h2>
          <TrackList tracks={likedMatches} onPlay={(t) => playSpotify({ uris: likedMatches.map((x) => x.uri), startUri: t.uri, radio: t })} />
        </section>
      ) : null}

      {(tab === "all" || tab === "artist") && res.artists.length ? (
        <section class="shelf">
          <header class="shelf-head">
            <h2>SANATÇILAR</h2>
          </header>
          <div class="grid">
            {res.artists.map((a) => (
              <Hit key={a.id} uri={a.uri} img={bestImage(a.images)} title={a.name} sub="Sanatçı" />
            ))}
          </div>
          <More type="artist" />
        </section>
      ) : null}

      {(tab === "all" || tab === "album") && res.albums.length ? (
        <section class="shelf">
          <header class="shelf-head">
            <h2>ALBÜMLER</h2>
          </header>
          <div class="grid">
            {res.albums.map((a) => (
              <Hit key={a.id} uri={a.uri} img={bestImage(a.images)} title={a.name} sub={`${year(a.release_date)} · ${a.artists?.map((x) => x.name).join(", ") ?? ""}`} />
            ))}
          </div>
          <More type="album" />
        </section>
      ) : null}

      {(tab === "all" || tab === "playlist") && res.playlists.length ? (
        <section class="shelf">
          <header class="shelf-head">
            <h2>LİSTELER</h2>
          </header>
          <div class="grid">
            {res.playlists.map((p) => (
              <Hit key={p.id} uri={p.uri} img={bestImage(p.images)} title={p.name} sub={p.owner.display_name ?? ""} />
            ))}
          </div>
          <More type="playlist" />
        </section>
      ) : null}

      {(tab === "all" || tab === "show") && res.shows.length ? (
        <section class="shelf">
          <header class="shelf-head">
            <h2>PODCAST'LER</h2>
          </header>
          <div class="grid">
            {res.shows.map((s) => (
              <Hit key={s.id} uri={s.uri} img={bestImage(s.images)} title={s.name} sub={s.publisher ?? ""} />
            ))}
          </div>
          <More type="show" />
        </section>
      ) : null}

      {(tab === "all" || tab === "episode") && res.episodes.length ? (
        <section>
          <h2 class="sub-title keep">Podcast bölümleri</h2>
          {(tab === "all" ? res.episodes.slice(0, 3) : res.episodes).map((e) => (
            <EpisodeRow key={e.uri} e={e} show onPlay={() => playSpotify({ uris: [e.uri] })} />
          ))}
          <More type="episode" />
        </section>
      ) : null}

      {(tab === "all" || tab === "user") && res.users.length ? (
        <section class="shelf">
          <header class="shelf-head">
            <h2>PROFİLLER</h2>
          </header>
          <div class="grid">
            {(tab === "all" ? res.users.slice(0, 10) : res.users).map((u) => (
              <Card key={u.id} round img={u.image} title={u.name} sub={u.sub} onOpen={() => go({ page: "user", id: u.id, name: u.name })} />
            ))}
          </div>
        </section>
      ) : null}

      {tab === "user" && !loading && !err ? (
        <p class="dim search-note">
          Spotify kullanıcı aramaya izin vermiyor. Burada Naphian kullanıcıları, kitaplığındaki ve aramada çıkan listelerin sahipleri görünür. Bulamadığın bir profil için Spotify'daki profil bağlantısını (open.spotify.com/user/…) arama kutusuna yapıştır.
        </p>
      ) : null}

      {!loading && !err && !found ? (
        <Empty icon="search" title="SONUÇ YOK">
          "{query}" için bir şey bulunamadı.
        </Empty>
      ) : null}
    </div>
  );
}
