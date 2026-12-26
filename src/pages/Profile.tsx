// Profil sayfası: sağ üstteki profil fotoğrafından açılır.
import { useState } from "preact/hooks";
import { bestImage, sp } from "../lib/spotify";
import { Card, Empty, ErrorBox, Shelf, Skeleton, useAsync } from "../components/common";
import { TrackList } from "../components/TrackList";
import { Header } from "./Collections";
import { go } from "../lib/ui";
import { playSpotify } from "../lib/player";
import { useStore } from "../lib/store";
import { library } from "../lib/library";
import { history } from "../lib/history";

const RANGES = [
  ["short_term", "Son 4 hafta"],
  ["medium_term", "Son 6 ay"],
  ["long_term", "Tüm zamanlar"],
] as const;

export function ProfilePage() {
  const lib = useStore(library, (s) => ({ me: s.me, playlists: s.playlists }));
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("short_term");
  const me = lib.me;
  // /me cevabında takipçi sayısı gelirse göster (Spotify geliştirici modunda gelmeyebilir).
  const extra = useAsync(() => sp.me().then((m: any) => ({ followers: m?.followers?.total as number | undefined, product: m?.product as string | undefined })).catch(() => ({ followers: undefined, product: undefined })), []);
  const top = useAsync(async () => {
    const [a, t] = await Promise.allSettled([sp.topArtists(range), sp.topTracks(range)]);
    // İkisi de alınamadıysa "yeterli dinleme yok" değil, hata göster
    if (a.status === "rejected" && t.status === "rejected") throw a.reason;
    const items = (r: PromiseSettledResult<{ items: any[] }>) => ({ items: r.status === "fulfilled" ? r.value.items : [] });
    return [items(a), items(t)];
  }, [range]);
  const recent = useAsync(() => sp.recentlyPlayed().catch(() => []), []);
  if (!me) return <Skeleton />;
  const mine = lib.playlists.filter((p) => p.owner.id === me.id);
  const publicLists = mine.filter((p: any) => p.public !== false);
  const localMin = Math.round(history().reduce((s, p) => s + p.ms, 0) / 60000);
  const meta = [
    `${mine.length} çalma listesi`,
    extra.data?.followers !== undefined ? `${extra.data.followers} takipçi` : null,
    localMin ? `Naphian'da ${localMin} dk dinledin` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const [artists, tracks] = top.data ?? [{ items: [] }, { items: [] }];
  const seen = new Set<string>();
  const recentTracks = (recent.data ?? []).map((r: any) => r.track).filter((t: any) => t && !seen.has(t.uri) && seen.add(t.uri)).slice(0, 10);
  return (
    <div class="page profile">
      <Header plain img={bestImage(me.images, 300)} round kind="PROFİL" title={me.display_name ?? me.id} meta={meta}>
        <button class="btn" onClick={() => go({ page: "stats" })}>
          İstatistikler
        </button>
        <button class="btn" onClick={() => go({ page: "settings", tab: "hesap" })}>
          Hesap ayarları
        </button>
      </Header>

      <div class="seg prof-range" role="radiogroup">
        {RANGES.map(([v, l]) => (
          <button key={v} role="radio" aria-checked={range === v} class={range === v ? "on" : ""} onClick={() => setRange(v)}>
            {l}
          </button>
        ))}
      </div>

      {top.error ? <ErrorBox error={top.error} retry={top.reload} /> : null}
      {artists.items.length ? (
        <Shelf title="En çok dinlediğin sanatçılar" count={artists.items.length}>
          {artists.items.slice(0, 12).map((a: any) => (
            <Card key={a.id} uri={a.uri} round img={bestImage(a.images)} title={a.name} sub="Sanatçı" onOpen={() => go({ page: "artist", id: a.id })} onPlay={() => playSpotify({ contextUri: a.uri })} />
          ))}
        </Shelf>
      ) : null}
      {tracks.items.length ? (
        <section class="shelf">
          <div class="shelf-head">
            <h2>En çok dinlediğin şarkılar</h2>
          </div>
          <TrackList tracks={tracks.items.slice(0, 10)} numbered showAlbum onPlay={(t) => playSpotify({ uris: tracks.items.map((x: any) => x.uri), startUri: t.uri, radio: t })} />
        </section>
      ) : null}
      {!top.loading && !top.error && !artists.items.length && !tracks.items.length ? <Empty title="Henüz yeterli dinleme yok">Spotify'da biraz daha dinledikçe burada en sevdiklerin çıkacak.</Empty> : null}

      {publicLists.length ? (
        <Shelf title="Çalma listelerin" count={publicLists.length}>
          {publicLists.map((p) => (
            <Card key={p.id} uri={p.uri} img={bestImage(p.images)} title={p.name} sub="Çalma listesi" onOpen={() => go({ page: "playlist", id: p.id })} onPlay={() => playSpotify({ contextUri: p.uri })} />
          ))}
        </Shelf>
      ) : null}

      {recentTracks.length ? (
        <section class="shelf">
          <div class="shelf-head">
            <h2>Son dinlediklerin</h2>
          </div>
          <TrackList tracks={recentTracks} showAlbum onPlay={(t) => playSpotify({ uris: recentTracks.map((x: any) => x.uri), startUri: t.uri, radio: t })} />
        </section>
      ) : null}
    </div>
  );
}
