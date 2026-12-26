// Ana sayfadaki zil ve saat: Yenilikler (sevdiğin sanatçıların yeni çıkanları, podcastlerin yeni
// bölümleri) ve Son dinlediklerin (gün gün dinleme geçmişi).
import { useEffect, useMemo, useState } from "preact/hooks";
import type { AlbumRef, Track } from "../lib/types";
import { Card, Cover, Empty, ErrorBox, Skeleton, SkeletonGrid, useRetryOnline } from "../components/common";
import { Icon } from "../components/Icon";
import { EpisodeRow } from "./Episodes";
import { QueueTabs } from "./Misc";
import { latestReleases } from "../lib/discover";
import { newEpisodes } from "../lib/episodes";
import { clearHistory, history, type Play } from "../lib/history";
import { kaset, playKaset } from "../lib/kaset";
import { onAccountSwitch } from "../lib/library";
import { playSpotify, refreshLiked } from "../lib/player";
import { bestImage, idFromUri, sp } from "../lib/spotify";
import { useStore } from "../lib/store";
import { trackMenuItems } from "../lib/trackMenu";
import { askConfirm, go, openMenu, toast } from "../lib/ui";

// ---------------- Yenilikler ----------------

const NEWS = [
  ["music", "Müzik"],
  ["podcast", "Podcastler"],
] as const;
type NewsTab = (typeof NEWS)[number][0];
/** Yeni çıkanlar sanatçı başına bir istek ister: yarım saat saklanır. */
let relCache: { at: number; list: { a: AlbumRef; at: number }[] } | null = null;
onAccountSwitch(() => (relCache = null));

export function NewsPage() {
  const [tab, setTab] = useState<NewsTab>("music");
  const [rel, setRel] = useState(relCache?.list ?? null);
  const [eps, setEps] = useState<Track[] | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useRetryOnline(!!err, () => load(tab, true));
  const load = (t: NewsTab, force = false) => {
    setErr(null);
    if (t === "podcast")
      newEpisodes(force).then((l) => {
        setEps(l);
        refreshLiked(l.map((e) => e.uri));
      }, setErr);
    else if (!force && relCache && Date.now() - relCache.at < 30 * 60_000) setRel(relCache.list);
    else
      latestReleases().then((list) => {
        relCache = { at: Date.now(), list };
        setRel(list);
      }, setErr);
  };
  useEffect(() => load(tab), [tab]);
  const now = Date.now();
  const groups = (
    [
      ["Bu hafta", 0, 7],
      ["Bu ay", 7, 31],
      ["Daha önce", 31, Infinity],
    ] as const
  ).map(([name, from, to]) => ({ name, items: (rel ?? []).filter((r) => (now - r.at) / 86400_000 >= (from || -Infinity) && (now - r.at) / 86400_000 < to) }));
  return (
    <div class="page">
      <div class="row between">
        <h1 class="page-title">YENİLİKLER</h1>
        <button class="icon-btn" title="Yenile" onClick={() => load(tab, true)}>
          <Icon name="refresh" />
        </button>
      </div>
      <p class="note news-note">Takip ettiğin ve çok dinlediğin sanatçıların, takip ettiğin podcastlerin yeni çıkanları.</p>
      <div class="tabs ep-tabs">
        {NEWS.map(([k, l]) => (
          <button key={k} class={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      {err ? <ErrorBox error={err} retry={() => load(tab, true)} /> : null}
      {tab === "music" ? (
        !rel ? (
          err ? null : <SkeletonGrid />
        ) : !rel.length ? (
          <Empty icon="bell" title="YENİ ÇIKAN YOK">Son 4 ayda sevdiğin sanatçılardan yeni albüm ya da tekli çıkmamış.</Empty>
        ) : (
          groups
            .filter((g) => g.items.length)
            .map((g) => (
              <section class="shelf" key={g.name}>
                <header class="shelf-head">
                  <h2 class="keep">{g.name}</h2>
                </header>
                <div class="grid wrap">
                  {g.items.map(({ a, at }) => (
                    <Card
                      key={a.id}
                      uri={a.uri}
                      img={bestImage(a.images)}
                      title={a.name}
                      sub={`${new Date(at).toLocaleDateString("tr-TR", { day: "numeric", month: "short" })} · ${a.album_type === "single" ? "Tekli" : "Albüm"} · ${a.artists?.map((x) => x.name).join(", ") ?? ""}`}
                      onOpen={() => go({ page: "album", id: a.id })}
                      onPlay={() => playSpotify({ contextUri: a.uri })}
                    />
                  ))}
                </div>
              </section>
            ))
        )
      ) : !eps ? (
        err ? null : <Skeleton />
      ) : !eps.length ? (
        <Empty icon="podcast" title="YENİ BÖLÜM YOK">Takip ettiğin podcastlerin son bölümleri burada görünür.</Empty>
      ) : (
        <div class="episodes">
          {eps.map((e) => (
            <EpisodeRow key={e.uri} e={e} show onPlay={() => playSpotify({ uris: eps.map((x) => x.uri), startUri: e.uri, positionMs: e.fully_played ? 0 : e.resume_ms })} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Son dinlediklerin ----------------

interface Heard {
  uri: string;
  name: string;
  artist: string;
  cover?: string;
  at: number;
  /** Art arda kaç kez */
  n: number;
  track?: Track;
}

const dayTitle = (t: number) => {
  const d = new Date(t);
  const diff = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400_000);
  if (diff === 0) return "Bugün";
  if (diff === 1) return "Dün";
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" });
};

/** Naphian'ın kaydı ile Spotify'ın son 50 dinlemesini (telefon, başka cihaz) birleştirir. */
function mergeHeard(local: Play[], remote: { track: Track; played_at: string }[]): Heard[] {
  const out: Heard[] = local.map((p) => ({ uri: p.uri, name: p.name, artist: p.artist, cover: p.cover, at: p.at, n: 1 }));
  for (const r of remote) {
    const at = Date.parse(r.played_at);
    // Aynı dinleme iki kayıtta da var: saatler birkaç dakika kayabilir
    const same = out.find((x) => x.uri === r.track.uri && Math.abs(x.at - at) < 10 * 60_000);
    if (same) same.track = r.track;
    else if (at) out.push({ uri: r.track.uri, name: r.track.name, artist: r.track.artists.map((a) => a.name).join(", "), cover: bestImage(r.track.album?.images ?? r.track.images, 64), at, n: 1, track: r.track });
  }
  out.sort((a, b) => b.at - a.at);
  const list: Heard[] = [];
  for (const x of out) {
    const last = list[list.length - 1];
    if (last && last.uri === x.uri && new Date(last.at).toDateString() === new Date(x.at).toDateString()) last.n++;
    else list.push(x);
  }
  return list;
}

const STEP = 100;

export function RecentPage() {
  const [ver, setVer] = useState(0);
  const local = useMemo(() => history(), [ver]);
  const [remote, setRemote] = useState<{ track: Track; played_at: string }[]>([]);
  const [filter, setFilter] = useState("");
  const [max, setMax] = useState(STEP);
  const kTracks = useStore(kaset, (s) => s.library.tracks);
  useEffect(() => {
    sp.recentlyPlayed(60_000).then(setRemote, () => {});
  }, [ver]);
  const all = useMemo(() => mergeHeard(local, remote), [local, remote]);
  const n = filter.trim().toLocaleLowerCase("tr-TR");
  const list = n ? all.filter((x) => `${x.name} ${x.artist}`.toLocaleLowerCase("tr-TR").includes(n)) : all;
  const shown = list.slice(0, max);
  const play = (x: Heard) => {
    if (x.uri.startsWith("kaset:")) {
      const id = x.uri.slice(6);
      return kTracks.some((t) => t.id === id) ? playKaset(kTracks.map((t) => t.id), id) : toast("BU KASET ARTIK YOK", "info");
    }
    playSpotify({ uris: [...new Set(list.filter((y) => y.uri.startsWith("spotify:")).map((y) => y.uri))], startUri: x.uri });
  };
  const menu = (e: MouseEvent, x: Heard) => {
    if (!x.uri.startsWith("spotify:")) return;
    const target = { uri: x.uri, type: x.uri.split(":")[1], name: x.name, artists: (x.track?.artists ?? []).filter((a) => a.id).map((a) => ({ id: a.id, name: a.name })), albumId: x.track?.album?.id, track: x.track };
    openMenu(e, trackMenuItems([target], { play: () => play(x) }));
  };
  const openSong = async (x: Heard) => {
    const id = x.track?.album?.id ?? (await sp.track(idFromUri(x.uri)).catch(() => null))?.album?.id;
    if (id) go({ page: "album", id });
  };
  const clear = async () => {
    if (!(await askConfirm("Naphian'daki dinleme geçmişi silinsin mi? Yıl özetin ve Spotify'daki geçmişin silinmez.", "SİL", true))) return;
    clearHistory();
    setVer((v) => v + 1);
    toast("DİNLEME GEÇMİŞİ SİLİNDİ", "ok");
  };
  let day = "";
  return (
    <div class="page">
      <div class="row between">
        <h1 class="page-title">SON DİNLEDİKLERİN</h1>
        <div class="row gap">
          <input class="input sm" placeholder="Geçmişte ara…" value={filter} onInput={(e) => (setFilter((e.target as HTMLInputElement).value), setMax(STEP))} />
          {local.length ? (
            <button class="icon-btn" title="Dinleme geçmişini sil" onClick={clear}>
              <Icon name="trash" />
            </button>
          ) : null}
        </div>
      </div>
      <QueueTabs on="recent" />
      {!list.length ? (
        <Empty icon="clock" title={n ? "EŞLEŞEN ŞARKI YOK" : "HENÜZ GEÇMİŞ YOK"}>
          {n ? "Başka bir ad dene." : "Dinlediğin şarkılar burada gün gün sıralanır."}
        </Empty>
      ) : null}
      <div class="heard">
        {shown.map((x) => {
          const t = dayTitle(x.at);
          const head = t !== day;
          day = t;
          return (
            <>
              {head ? <h2 class="sub-title keep">{t}</h2> : null}
              <div class="q-row playable" key={`${x.uri}:${x.at}`} onDblClick={() => play(x)} onContextMenu={(e) => menu(e, x)}>
                <Cover src={x.cover} size={40} label={x.name} />
                <div class="tt">
                  {x.uri.startsWith("spotify:track:") ? (
                    <button class="q-link t-name" title="Albümüne git" onClick={() => openSong(x)}>
                      {x.name}
                    </button>
                  ) : (
                    <span class="t-name">{x.name}</span>
                  )}
                  <span class="t-artist">{x.artist}</span>
                </div>
                {x.n > 1 ? <span class="badge src">{x.n} KEZ</span> : null}
                <span class="lcd">{new Date(x.at).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</span>
                <button class="icon-btn" title="Çal" onClick={() => play(x)}>
                  <Icon name="play" size={14} />
                </button>
              </div>
            </>
          );
        })}
      </div>
      {list.length > max ? (
        <button class="btn more" onClick={() => setMax(max + STEP)}>
          DAHA ESKİLER
        </button>
      ) : null}
    </div>
  );
}
