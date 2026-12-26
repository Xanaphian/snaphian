// Şarkı sağ tık menüsü (Spotify'daki gibi): şarkı listeleri ile alttaki "şimdi çalıyor" kartı
// aynı menüyü kullanır. Menü açıkken sağdaki harfe basmak satırı çalıştırır.
import type { Track } from "./types";
import type { NowItem } from "./soloist";
import { player, setLiked, addToSpotifyQueue, hasOwnQueue, playNext, trackNowItem, startRadio, playUri, setSleep, SLEEP_MINUTES, sleepEndLabel } from "./player";
import { idFromUri, openLink, sp } from "./spotify";
import { library, loadLibrary, ownPlaylists } from "./library";
import { addToList } from "./playlistAdd";
import { hideArtist, hideTrack, isArtistHidden, isTrackHidden, showArtist, showTrack } from "./hidden";
import { epDone, markEpisode } from "./episodes";
import { tasteItem } from "./taste";
import { openUrl } from "./tauri";
import { go, toast, ui, type MenuItem } from "./ui";

export interface TrackMenuTarget {
  uri: string;
  type: string;
  name: string;
  artists: { id: string; name: string }[];
  albumId?: string;
  showId?: string;
  /** Bölüm dinlendi mi (yalnız bölümlerde) */
  done?: boolean;
  /** Önerilen sıra için tam şarkı bilgisi; yoksa uri'den çekilir. */
  track?: Track;
}

export interface TrackMenuOpts {
  play: () => void;
  onRemove?: () => void;
}

const copyLink = (uri: string) => navigator.clipboard.writeText(openLink(uri)).then(() => toast("BAĞLANTI KOPYALANDI", "ok"));

const radioFor = (t: TrackMenuTarget) => {
  if (t.track) return startRadio(t.track);
  toast("ÖNERİLEN SIRA KURULUYOR…", "info");
  return sp
    .track(idFromUri(t.uri))
    .then((tr) => (tr ? startRadio(tr) : toast("ŞARKI BİLGİSİ ALINAMADI", "error")))
    .catch(() => toast("ŞARKI BİLGİSİ ALINAMADI", "error"));
};

/** Bıkılan şarkıya ara verme süresi (Spotify'daki "ertele" gibi) */
const SNOOZE_DAYS = 30;

/** "Gizle" satırları: şarkıyı ya da ana sanatçısını bir daha çalma (geri alınabilir). */
export function hideItems(t: { uri: string; name: string; artists: { name: string; uri?: string }[] }): MenuItem[] {
  if (!t.uri.startsWith("spotify:track:")) return [];
  const a = t.artists[0];
  const off = isTrackHidden(t.uri);
  const song = { uri: t.uri, name: t.name, artist: t.artists.map((x) => x.name).join(", ") };
  const aOff = !!a && isArtistHidden(a);
  return [
    off
      ? { label: "ŞARKININ GİZLEMESİNİ KALDIR", icon: "hide", run: () => showTrack(t.uri) }
      : { label: "BU ŞARKIYI GİZLE", icon: "hide", run: () => hideTrack(song) },
    ...(off ? [] : [{ label: `${SNOOZE_DAYS} gün gizle`, raw: true, icon: "moon", run: () => hideTrack(song, SNOOZE_DAYS) }]),
    ...(a?.name ? [aOff ? { label: "SANATÇININ GİZLEMESİNİ KALDIR", icon: "hide", run: () => showArtist(a) } : { label: `Sanatçıyı gizle: ${a.name}`, raw: true, icon: "hide", run: () => hideArtist(a) }] : []),
  ];
}

/** "Çalma listesine ekle" alt menüsü: yeni liste, arama ve kendi listelerin. */
function playlistSub(uris: string[]): MenuItem[] {
  if (!library.get().playlists.length) loadLibrary().catch(() => {});
  const own = ownPlaylists();
  return [
    { label: "LİSTE ARA…", icon: "search", run: () => ui.set({ dialog: { kind: "addToPlaylist", uris } }) },
    { label: "YENİ ÇALMA LİSTESİ", icon: "plus", run: () => ui.set({ dialog: { kind: "newPlaylist", uris } }) },
    ...(own.length ? [{ label: "", sep: true } as MenuItem] : []),
    ...own.map((p): MenuItem => ({ label: p.name, raw: true, run: () => addToList(p.id, p.name, uris) })),
  ];
}

function sleepSub(): MenuItem[] {
  const { sleepAt, sleepEndOfTrack } = player.get();
  const out: MenuItem[] = SLEEP_MINUTES.map((m) => ({ label: `${m} DAKİKA`, run: () => setSleep(m) }));
  out.push({ label: sleepEndLabel(), run: () => setSleep("end") });
  if (sleepAt || sleepEndOfTrack) out.push({ label: "", sep: true }, { label: "ZAMANLAYICIYI KAPAT", run: () => setSleep(null) });
  return out;
}

export function trackMenuItems(list: TrackMenuTarget[], { play, onRemove }: TrackMenuOpts): MenuItem[] {
  const uris = list.map((t) => t.uri);
  const one = list.length === 1 ? list[0] : null;
  const liked = player.get().liked;
  const allLiked = list.every((t) => liked[t.uri]);
  const ep = one?.type === "episode";
  const items: MenuItem[] = [
    { label: one ? "ÇAL" : `${list.length} ŞARKIYI ÇAL`, icon: "play", run: play },
    { label: "ÇALMA LİSTESİNE EKLE", icon: "plus", key: "p", sub: playlistSub(uris) },
    allLiked
      ? { label: ep ? "Kaydedilen bölümlerden çıkar" : "Beğenilen Şarkılar'dan kaldır", raw: true, icon: "heart", key: "l", run: () => setLiked(uris, false) }
      : { label: ep ? "Bölümü kaydet" : "Beğenilen Şarkılar'a kaydet", raw: true, icon: "heartOutline", key: "l", run: () => setLiked(uris, true) },
    { label: "SIRAYA EKLE", icon: "queue", key: "q", run: () => addToSpotifyQueue(uris) },
    ...(hasOwnQueue() && list.every((t) => t.track) ? [{ label: "HEMEN SONRA ÇAL", icon: "next", run: () => void playNext(list.map((t) => trackNowItem(t.track!))) }] : []),
    ...(ep && one.done !== undefined ? [{ label: one.done ? "DİNLENMEDİ OLARAK İŞARETLE" : "DİNLENDİ OLARAK İŞARETLE", icon: "check" as const, run: () => markEpisode(one.uri, !one.done) }] : []),
    { label: "UYKU ZAMANLAYICI", icon: "moon", sub: sleepSub() },
  ];
  if (one) {
    const nav: MenuItem[] = [];
    if (one.type === "track") nav.push({ label: "ŞARKI RADYOSUNA GİT", icon: "radio", key: "r", run: () => radioFor(one) });
    if (one.type === "track" && one.artists.length === 1)
      nav.push({ label: "SANATÇIYA GİT", key: "alt+a", run: () => go({ page: "artist", id: one.artists[0].id }) });
    else if (one.type === "track" && one.artists.length > 1)
      nav.push({
        label: "SANATÇIYA GİT",
        key: "alt+a",
        sub: one.artists.map((a) => ({ label: a.name, raw: true, run: () => go({ page: "artist", id: a.id }) })),
      });
    if (one.type === "track" && one.albumId) nav.push({ label: "ALBÜME GİT", key: "a", run: () => go({ page: "album", id: one.albumId! }) });
    if (ep && one.showId) nav.push({ label: "PODCAST'E GİT", key: "a", run: () => go({ page: "show", id: one.showId! }) });
    if (nav.length) items.push({ label: "", sep: true }, ...nav);
    const hide = hideItems({ uri: one.uri, name: one.name, artists: one.artists.map((a) => ({ name: a.name, uri: a.id ? `spotify:artist:${a.id}` : undefined })) });
    if (hide.length) items.push({ label: "", sep: true }, ...hide, tasteItem(one.uri));
    items.push(
      { label: "", sep: true },
      {
        label: "PAYLAŞ",
        icon: "share",
        key: "s",
        sub: [
          { label: ep ? "BÖLÜM BAĞLANTISINI KOPYALA" : "ŞARKI BAĞLANTISINI KOPYALA", icon: "pin", run: () => copyLink(one.uri) },
          { label: "GÖRSEL OLARAK PAYLAŞ", icon: "image", run: () => ui.set({ dialog: { kind: "shareCard", uri: one.uri } }) },
          { label: "SPOTIFY'DA AÇ", icon: "external", run: () => openUrl(openLink(one.uri)) },
        ],
      },
    );
  }
  if (onRemove) {
    items.push({ label: "", sep: true });
    items.push({ label: list.length > 1 ? `${list.length} ŞARKIYI LİSTEDEN KALDIR` : "LİSTEDEN KALDIR", icon: "close", danger: true, run: onRemove });
  }
  return items;
}

export const trackTarget = (t: Track): TrackMenuTarget => ({
  uri: t.uri,
  type: t.type,
  name: t.name,
  artists: t.artists.filter((a) => a.id).map((a) => ({ id: a.id!, name: a.name })),
  albumId: t.album?.id || undefined,
  showId: t.type === "episode" ? t.show?.id || undefined : undefined,
  done: t.type === "episode" ? epDone(t) : undefined,
  track: t.type === "track" ? t : undefined,
});

/** Çalan şarkı (Soloist'in verdiği kısa bilgi) için menü. Spotify dışı öğede (kaset) menü yok. */
export function nowItemMenuItems(it: NowItem): MenuItem[] | null {
  if (!it.uri.startsWith("spotify:")) return null;
  const type = it.uri.startsWith("spotify:episode:") ? "episode" : it.uri.startsWith("spotify:track:") ? "track" : it.type;
  const al = it.album?.uri;
  return trackMenuItems(
    [
      {
        uri: it.uri,
        type,
        name: it.name,
        artists: it.artists.filter((a) => a.uri?.startsWith("spotify:artist:")).map((a) => ({ id: idFromUri(a.uri!), name: a.name })),
        albumId: al?.startsWith("spotify:album:") ? idFromUri(al) : undefined,
        showId: al?.startsWith("spotify:show:") ? idFromUri(al) : undefined,
      },
    ],
    { play: () => playUri(it.uri) },
  );
}
