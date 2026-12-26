// Başka bir Spotify kullanıcısının profili (sohbetteki profil kartından ya da aramadaki Profiller'den açılır): fotoğraf, ad,
// takipçi sayısı ve herkese açık çalma listeleri. Tarayıcıya çıkmadan uygulamanın içinde.
import { bestImage } from "../lib/spotify";
import { profileInfo, profilePlaylists } from "../lib/profiles";
import { Card, Empty, ErrorBox, Shelf, Skeleton, useAsync } from "../components/common";
import { Header } from "./Collections";
import { go } from "../lib/ui";
import { playSpotify } from "../lib/player";
import { openUrl } from "../lib/tauri";

export function UserPage({ id, name }: { id: string; name?: string }) {
  const user = useAsync(() => profileInfo(id, name).catch(() => null), [id]);
  // Spotify başka kullanıcıların listelerini artık vermiyorsa bulunabilenler gelir (partial)
  const lists = useAsync(() => profilePlaylists(id, name), [id]);
  const u = user.data;
  const title = u?.name || name || id;
  const all = lists.data?.items ?? [];
  const pls = all.filter((p) => p.owner?.id === id);
  const followed = all.filter((p) => p.owner?.id !== id);
  const meta = [lists.data ? `${pls.length} çalma listesi` : null, u?.followers !== undefined ? `${u.followers} takipçi` : null].filter(Boolean).join(" · ");
  return (
    <div class="page profile">
      <Header plain img={u?.image} round kind="PROFİL" title={title} meta={meta}>
        <button class="btn" onClick={() => openUrl(`https://open.spotify.com/user/${encodeURIComponent(id)}`)} title="Profili Spotify'da (tarayıcıda) aç">
          Spotify'da aç
        </button>
      </Header>
      {lists.loading ? <Skeleton /> : null}
      {lists.error ? <ErrorBox error={lists.error} retry={lists.reload} /> : null}
      {lists.data && !pls.length && !followed.length ? (
        <Empty icon="list" title={lists.data.partial ? "Çalma listesi bulunamadı" : "Herkese açık çalma listesi yok"}>
          {lists.data.partial
            ? "Spotify başka kullanıcıların listelerini uygulamalara artık vermiyor. Listelerini görmek için profili Spotify'da aç."
            : "Bu kullanıcının profilinde gösterilen bir çalma listesi bulunmuyor."}
        </Empty>
      ) : null}
      {lists.data?.partial && all.length ? (
        <p class="dim search-note">Spotify başka kullanıcıların tüm listelerini uygulamalara artık vermiyor. Burada kitaplığında ve Spotify aramasında bulunan listeleri görüyorsun; hepsi için profili Spotify'da aç.</p>
      ) : null}
      {pls.length ? (
        <Shelf title="Çalma listeleri" count={pls.length}>
          {pls.map((p) => (
            <Card key={p.id} uri={p.uri} img={bestImage(p.images)} title={p.name} sub="Çalma listesi" onOpen={() => go({ page: "playlist", id: p.id })} onPlay={() => playSpotify({ contextUri: p.uri })} />
          ))}
        </Shelf>
      ) : null}
      {followed.length ? (
        <Shelf title="Takip ettiği listeler" count={followed.length}>
          {followed.map((p) => (
            <Card key={p.id} uri={p.uri} img={bestImage(p.images)} title={p.name} sub={p.owner?.display_name ?? "Çalma listesi"} onOpen={() => go({ page: "playlist", id: p.id })} onPlay={() => playSpotify({ contextUri: p.uri })} />
          ))}
        </Shelf>
      ) : null}
    </div>
  );
}
