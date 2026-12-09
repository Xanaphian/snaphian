// Başka bir Spotify kullanıcısının profili (sohbetteki profil kartından açılır): fotoğraf, ad,
// takipçi sayısı ve herkese açık çalma listeleri. Tarayıcıya çıkmadan uygulamanın içinde.
import { bestImage, sp } from "../lib/spotify";
import { Card, Empty, ErrorBox, Shelf, Skeleton, useAsync } from "../components/common";
import { Header } from "./Collections";
import { go } from "../lib/ui";
import { playSpotify } from "../lib/player";
import { openUrl } from "../lib/tauri";
import type { Playlist } from "../lib/types";

export function UserPage({ id, name }: { id: string; name?: string }) {
  const user = useAsync(() => sp.user(id).catch(() => null), [id]);
  const lists = useAsync(async () => {
    const out: Playlist[] = [];
    let offset = 0;
    // en çok 200 liste (4 sayfa)
    for (let i = 0; i < 4; i++) {
      const pg = await sp.userPlaylists(id, offset);
      out.push(...pg.items.filter(Boolean));
      if (!pg.next) break;
      offset += 50;
    }
    return out;
  }, [id]);
  const u = user.data;
  const title = u?.display_name || name || id;
  const pls = (lists.data ?? []).filter((p) => p.owner?.id === id);
  const followed = (lists.data ?? []).filter((p) => p.owner?.id !== id);
  const meta = [lists.data ? `${pls.length} çalma listesi` : null, u?.followers?.total !== undefined ? `${u.followers.total} takipçi` : null].filter(Boolean).join(" · ");
  return (
    <div class="page profile">
      <Header plain img={bestImage(u?.images, 300)} round kind="PROFİL" title={title} meta={meta}>
        <button class="btn" onClick={() => openUrl(`https://open.spotify.com/user/${encodeURIComponent(id)}`)} title="Profili Spotify'da (tarayıcıda) aç">
          Spotify'da aç
        </button>
      </Header>
      {lists.loading ? <Skeleton /> : null}
      {lists.error ? <ErrorBox error={lists.error} retry={lists.reload} /> : null}
      {lists.data && !pls.length && !followed.length ? (
        <Empty icon="list" title="Herkese açık çalma listesi yok">
          Bu kullanıcının profilinde gösterilen bir çalma listesi bulunmuyor.
        </Empty>
      ) : null}
      {pls.length ? (
        <Shelf title="Çalma listeleri" count={pls.length}>
          {pls.map((p) => (
            <Card key={p.id} img={bestImage(p.images)} title={p.name} sub="Çalma listesi" onOpen={() => go({ page: "playlist", id: p.id })} onPlay={() => playSpotify({ contextUri: p.uri })} />
          ))}
        </Shelf>
      ) : null}
      {followed.length ? (
        <Shelf title="Takip ettiği listeler" count={followed.length}>
          {followed.map((p) => (
            <Card key={p.id} img={bestImage(p.images)} title={p.name} sub={p.owner?.display_name ?? "Çalma listesi"} onOpen={() => go({ page: "playlist", id: p.id })} onPlay={() => playSpotify({ contextUri: p.uri })} />
          ))}
        </Shelf>
      ) : null}
    </div>
  );
}
