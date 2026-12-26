import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { bestImage, rateLimitedFor, sp, type SpotifyError } from "../lib/spotify";
import type { AlbumRef, Artist, Playlist, Show, Track } from "../lib/types";
import { Card, Empty, ErrorBox, Skeleton, useRetryOnline } from "../components/common";
import { TrackList } from "../components/TrackList";
import { go, openMenu } from "../lib/ui";
import { trackMenuItems, trackTarget } from "../lib/trackMenu";
import { Icon } from "../components/Icon";
import { playSpotify } from "../lib/player";
import { useStore } from "../lib/store";
import { library } from "../lib/library";
import { settings, setSetting } from "../lib/settings";
import { sentence, year } from "../lib/format";
import { searchProfiles, type ProfileHit } from "../lib/profiles";

type Tab = "all" | "track" | "artist" | "album" | "playlist" | "show" | "user";
type SpTab = Exclude<Tab, "all" | "user">;
const TABS: [Tab, string][] = [
  ["all", "TÜMÜ"],
  ["track", "ŞARKILAR"],
  ["artist", "SANATÇILAR"],
  ["album", "ALBÜMLER"],
  ["playlist", "LİSTELER"],
  ["show", "PODCAST"],
  ["user", "PROFİLLER"],
];

interface Results {
  tracks: Track[];
  artists: Artist[];
  albums: AlbumRef[];
  playlists: Playlist[];
  shows: Show[];
  users: ProfileHit[];
  more: Record<string, boolean>;
}

function saveRecent(q: string) {
  if (q.length < 2) return;
  const cur = settings.get().recentSearches;
  if (cur[0] === q) return;
  setSetting("recentSearches", [q, ...cur.filter((x) => x.toLocaleLowerCase("tr-TR") !== q.toLocaleLowerCase("tr-TR"))].slice(0, 10));
}

const empty = (): Results => ({ tracks: [], artists: [], albums: [], playlists: [], shows: [], users: [], more: {} });

/** Aramaya başlamadan: türlere göz at (Spotify'daki "Hepsine göz at"). Basınca o türün listeleri aranır. */
const BROWSE: [string, string][] = [
  ["Türkçe Pop", "#e0457b"],
  ["Türkçe Rap", "#ba5d07"],
  ["Türk Rock", "#8d3b2f"],
  ["Arabesk", "#7358ff"],
  ["Türkü", "#1e7a5f"],
  ["90'lar Türkçe", "#c0392b"],
  ["Pop", "#148a08"],
  ["Hip-Hop", "#b5521b"],
  ["Rock", "#a3262a"],
  ["Elektronik", "#1f5fbf"],
  ["R&B", "#7d3fa8"],
  ["Metal", "#4a4f5c"],
  ["Caz", "#8a6a1f"],
  ["Klasik", "#5a4a7a"],
  ["Lo-fi", "#476e8c"],
  ["K-pop", "#d13b8a"],
  ["Latin", "#c4441c"],
  ["Odaklanma", "#3b6e63"],
  ["Spor", "#5b6b12"],
  ["Uyku", "#263a78"],
  ["Parti", "#9b2fae"],
  ["Yolculuk", "#2b7a9b"],
  ["Oyun", "#5a35c8"],
  ["Akustik", "#8c5a3c"],
];

export function SearchPage({ q, start }: { q?: string; start?: string }) {
  const query = (q ?? "").trim();
  const [tab, setTab] = useState<Tab>((start as Tab) ?? "all");
  // Türe basınca aynı sayfa yeni sekmeyle açılır
  useEffect(() => setTab((start as Tab) ?? "all"), [start]);
  const [res, setRes] = useState<Results>(empty());
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const recent = useStore(settings, (s) => s.recentSearches);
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
        const types = tab === "all" ? ["track", "artist", "album", "playlist", "show"] : [tab];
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
          more: {
            track: !!r.tracks?.next,
            artist: !!r.artists?.next,
            album: !!r.albums?.next,
            playlist: !!r.playlists?.next,
            show: !!r.shows?.next,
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

  // Kitaplığında eşleşen listeler
  const libMatches = useMemo(() => {
    if (!query) return [];
    const n = query.toLocaleLowerCase("tr-TR");
    return lib.filter((p) => p.name.toLocaleLowerCase("tr-TR").includes(n)).slice(0, 6);
  }, [query, lib]);

  if (!query) {
    return (
      <div class="page">
        <h1 class="page-title">ARA</h1>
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
  const found = tab === "all" ? res.tracks.length + res.artists.length + res.albums.length + res.playlists.length + res.shows.length + res.users.length : (res[`${tab}s`] as unknown[]).length;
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
              <Card key={p.id} uri={p.uri} img={bestImage(p.images)} title={p.name} sub="Çalma listesi" onOpen={() => go({ page: "playlist", id: p.id })} onPlay={() => playSpotify({ contextUri: p.uri })} />
            ))}
          </div>
        </section>
      ) : null}

      {tab === "all" && top ? (
        <div class="top-result panel-inset" onClick={() => go({ page: "artist", id: top.id })}>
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
              playSpotify({ uris: res.tracks.map((x) => x.uri), startUri: topTrack.uri, radio: topTrack });
            }}
          >
            ▶ Çal
          </button>
        </div>
      ) : null}

      {(tab === "all" || tab === "track") && res.tracks.length ? (
        <section>
          <h2 class="sub-title">ŞARKILAR</h2>
          <TrackList tracks={tab === "all" ? res.tracks.slice(0, 6) : res.tracks} onPlay={(t) => playSpotify({ uris: res.tracks.map((x) => x.uri), startUri: t.uri, radio: t })} />
          <More type="track" />
        </section>
      ) : null}

      {(tab === "all" || tab === "artist") && res.artists.length ? (
        <section class="shelf">
          <header class="shelf-head">
            <h2>SANATÇILAR</h2>
          </header>
          <div class="grid">
            {res.artists.map((a) => (
              <Card key={a.id} uri={a.uri} round img={bestImage(a.images)} title={a.name} sub="Sanatçı" onOpen={() => go({ page: "artist", id: a.id })} onPlay={() => playSpotify({ contextUri: a.uri })} />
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
              <Card
                key={a.id} uri={a.uri}
                img={bestImage(a.images)}
                title={a.name}
                sub={`${year(a.release_date)} · ${a.artists?.map((x) => x.name).join(", ") ?? ""}`}
                onOpen={() => go({ page: "album", id: a.id })}
                onPlay={() => playSpotify({ contextUri: a.uri })}
              />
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
              <Card key={p.id} uri={p.uri} img={bestImage(p.images)} title={p.name} sub={p.owner.display_name ?? ""} onOpen={() => go({ page: "playlist", id: p.id })} onPlay={() => playSpotify({ contextUri: p.uri })} />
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
              <Card key={s.id} uri={s.uri} img={bestImage(s.images)} title={s.name} sub={s.publisher ?? ""} onOpen={() => go({ page: "show", id: s.id })} />
            ))}
          </div>
          <More type="show" />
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
