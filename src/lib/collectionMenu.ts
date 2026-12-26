// Kapaklara (albüm, liste, sanatçı, podcast) sağ tık menüsü: ana sayfa, arama, kitaplık ve profilde aynı.
import { idFromUri, openLink, sp } from "./spotify";
import { isOwn, library } from "./library";
import { addToSpotifyQueue, player, playSpotify, refreshLiked, setLiked } from "./player";
import { moveToFolderMenu, togglePin } from "./folders";
import { hideArtist, isArtistHidden, showArtist } from "./hidden";
import { playlistOps } from "./playlistOps";
import { setSetting, settings } from "./settings";
import { go, openMenu, toast, toastError, ui, type MenuItem, type Route } from "./ui";

/** Uzun listelerde istek sınırı için en çok bu kadar şarkı alınır. */
const MAX_URIS = 500;
async function uris(type: string, id: string): Promise<string[]> {
  if (type === "album") return (await sp.album(id)).tracks.map((t) => t.uri);
  const out: string[] = [];
  for (let off = 0; off < MAX_URIS; off += 100) {
    const p = await sp.playlistItems(id, off);
    out.push(...p.items.map((t) => t.uri));
    if (!p.next) return out;
  }
  toast(`LİSTE ÇOK UZUN: İLK ${out.length} ŞARKI ALINDI`, "info");
  return out;
}
const withUris = (type: string, id: string, run: (u: string[]) => void) => uris(type, id).then((u) => (u.length ? run(u) : toast("BURADA ŞARKI YOK", "info")), toastError);

export const shareItem = (uri: string): MenuItem => ({ label: "GÖRSEL OLARAK PAYLAŞ", icon: "image", run: () => ui.set({ dialog: { kind: "shareCard", uri } }) });

/** Çocuk şarkıları, uyku sesleri gibi listeler dinlenince karışımları bozmasın. */
export function tasteItem(uri: string): MenuItem {
  const off = settings.get().noTaste.includes(uri);
  return {
    label: off ? "KARIŞIMLARIMA YENİDEN KAT" : "KARIŞIMLARIMA KATMA",
    icon: "spark",
    run: () => {
      const rest = settings.get().noTaste.filter((u) => u !== uri);
      setSetting("noTaste", off ? rest : [...rest, uri]);
      toast(off ? "BURADAN ÇALDIKLARIN KARIŞIMLARINA YENİDEN KATILACAK" : "BURADAN ÇALDIKLARIN KARIŞIMLARINA KATILMAYACAK", "ok");
    },
  };
}

function items(uri: string, name: string): MenuItem[] {
  const type = uri.split(":")[1];
  const id = idFromUri(uri);
  const pl = type === "playlist" ? library.get().playlists.find((p) => p.id === id) : undefined;
  const mine = !!pl && isOwn(pl); // şarkılarını okuyabildiğimiz (ortak listeler dahil)
  const owner = !!pl && pl.owner.id === library.get().me?.id;
  const saved = player.get().liked[uri] ?? !!pl;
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
    ...(owner ? [] : [{ label: saved ? "KİTAPLIKTAN ÇIKAR" : type === "artist" ? "TAKİP ET" : "KİTAPLIĞA EKLE", icon: saved ? "heart" : "heartOutline", run: () => setLiked([uri], !saved) }]),
    ...(pl ? [{ label: (settings.get().wheelPins ?? []).includes(id) ? "SABİTLEMEYİ KALDIR" : "SABİTLE", icon: "pin", run: () => togglePin(id) }, moveToFolderMenu(id)] : []),
    ...(owner ? [{ label: "DÜZENLE", icon: "settings", run: () => ui.set({ dialog: { kind: "editPlaylist", id } }) }, ...playlistOps(pl!)] : []),
    ...(type === "playlist" || type === "album" ? [tasteItem(uri)] : []),
    ...(type === "artist" ? [isArtistHidden(artist) ? { label: "GİZLEMEYİ KALDIR", icon: "hide", run: () => showArtist(artist) } : { label: "SANATÇIYI GİZLE", icon: "hide", run: () => hideArtist(artist) }] : []),
    { label: "BAĞLANTIYI KOPYALA", icon: "share", run: () => navigator.clipboard.writeText(openLink(uri)).then(() => toast("KOPYALANDI", "ok"), toastError) },
    shareItem(uri),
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
