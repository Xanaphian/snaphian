// Kapaklara (albüm, liste, sanatçı, podcast) sağ tık menüsü: ana sayfa, arama, kitaplık ve profilde aynı.
import { idFromUri, openLink, sp } from "./spotify";
import { isOwn, library, loadLibrary } from "./library";
import { addToSpotifyQueue, player, playSpotify, refreshLiked, setLiked } from "./player";
import { moveToFolderMenu, togglePin } from "./folders";
import { hideArtist, isArtistHidden, showArtist } from "./hidden";
import { playlistOps } from "./playlistOps";
import { settings } from "./settings";
import { go, openMenu, toast, toastError, ui, type MenuItem, type Route } from "./ui";

const uris = async (type: string, id: string) => (type === "album" ? (await sp.album(id)).tracks : (await sp.playlistItems(id, 0)).items).map((t) => t.uri);
const withUris = (type: string, id: string, run: (u: string[]) => void) => uris(type, id).then((u) => (u.length ? run(u) : toast("BURADA ŞARKI YOK", "info")), toastError);

function items(uri: string, name: string): MenuItem[] {
  const type = uri.split(":")[1];
  const id = idFromUri(uri);
  const pl = type === "playlist" ? library.get().playlists.find((p) => p.id === id) : undefined;
  const mine = !!pl && isOwn(pl);
  const saved = player.get().liked[uri] ?? !!pl;
  const save = async (v: boolean) => {
    if ((await setLiked([uri], v)) && type === "playlist") loadLibrary(true);
  };
  const artist = { uri, name };
  return [
    { label: "ÇAL", icon: "play", run: () => playSpotify({ contextUri: uri }) },
    { label: "AÇ", run: () => go({ page: type, id } as Route) },
    ...(type === "album" || mine
      ? [
          { label: "SIRAYA EKLE", icon: "queue", run: () => withUris(type, id, addToSpotifyQueue) },
          { label: "ÇALMA LİSTESİNE EKLE…", icon: "plus", run: () => withUris(type, id, (u) => ui.set({ dialog: { kind: "addToPlaylist", uris: u } })) },
        ]
      : []),
    { label: "", sep: true },
    ...(mine ? [] : [{ label: saved ? "KİTAPLIKTAN ÇIKAR" : type === "artist" ? "TAKİP ET" : "KİTAPLIĞA EKLE", icon: saved ? "heart" : "heartOutline", run: () => save(!saved) }]),
    ...(pl ? [{ label: (settings.get().wheelPins ?? []).includes(id) ? "SABİTLEMEYİ KALDIR" : "SABİTLE", icon: "pin", run: () => togglePin(id) }, moveToFolderMenu(id)] : []),
    ...(mine ? [{ label: "DÜZENLE", icon: "settings", run: () => ui.set({ dialog: { kind: "editPlaylist", id } }) }, ...(pl!.owner.id === library.get().me?.id ? playlistOps(pl!) : [])] : []),
    ...(type === "artist" ? [isArtistHidden(artist) ? { label: "GİZLEMEYİ KALDIR", icon: "hide", run: () => showArtist(artist) } : { label: "SANATÇIYI GİZLE", icon: "hide", run: () => hideArtist(artist) }] : []),
    { label: "BAĞLANTIYI KOPYALA", icon: "share", run: () => navigator.clipboard.writeText(openLink(uri)).then(() => toast("KOPYALANDI", "ok"), toastError) },
  ];
}

export function openCollectionMenu(e: MouseEvent, uri: string, name: string) {
  openMenu(e, items(uri, name));
  if (uri in player.get().liked) return;
  // Kitaplıkta mı bilinmiyordu: öğrenince menü açıksa satırı düzelt
  const menu = ui.get().menu;
  refreshLiked([uri]).then(() => {
    if (menu && ui.get().menu === menu && uri in player.get().liked) ui.set({ menu: { ...menu, items: items(uri, name) } });
  });
}
