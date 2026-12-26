// Kendi listelerin için işler: sil (geri alınabilir) ve kopyasını oluştur.
import { library, loadLibrary } from "./library";
import { coverItems } from "./playlistCover";
import { sp } from "./spotify";
import type { Playlist } from "./types";
import { askConfirm, go, toast, toastError, ui, type MenuItem } from "./ui";

/** Spotify'da liste silmek, listeyi kitaplıktan çıkarmaktır: yeniden eklenince geri gelir. */
export async function deletePlaylist(p: Playlist) {
  if (!(await askConfirm(`"${p.name}" silinsin mi?`, "SİL", true))) return;
  try {
    await sp.libraryRemove([p.uri]);
  } catch (e) {
    return toastError(e);
  }
  library.set((s) => ({ playlists: s.playlists.filter((x) => x.id !== p.id) }));
  const r = ui.get().route;
  if (r.page === "playlist" && r.id === p.id) go({ page: "library" });
  toast("LİSTE SİLİNDİ", "ok", {
    label: "GERİ AL",
    run: () => void sp.librarySave([p.uri]).then(() => (loadLibrary(true), toast("LİSTE GERİ GELDİ", "ok")), toastError),
  });
}

export async function copyPlaylist(p: Playlist) {
  toast("ŞARKILAR OKUNUYOR…", "info");
  try {
    const uris: string[] = [];
    for (let off = 0; off < 10000; off += 100) {
      const pg = await sp.playlistItems(p.id, off, 100);
      uris.push(...pg.items.map((t) => t.uri));
      if (!pg.next) break;
    }
    // Bilgisayardaki dosyalar (spotify:local) Spotify'dan eklenemez
    const ok = uris.filter((u) => /^spotify:(track|episode):/.test(u));
    if (!ok.length) return toast("BU LİSTEDE ŞARKI YOK", "info");
    ui.set({ dialog: { kind: "newPlaylist", uris: ok, name: `${p.name} (kopya)`.slice(0, 100) } });
  } catch (e) {
    toastError(e);
  }
}

export const playlistOps = (p: Playlist): MenuItem[] => [
  { label: "KAPAĞI DEĞİŞTİR", icon: "image", sub: coverItems(p.id) },
  { label: "KOPYASINI OLUŞTUR", icon: "plus", run: () => void copyPlaylist(p) },
  { label: "LİSTEYİ SİL", icon: "trash", danger: true, run: () => void deletePlaylist(p) },
];
