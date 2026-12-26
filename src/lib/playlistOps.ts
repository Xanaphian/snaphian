// Kendi listelerin için işler: sil (geri alınabilir) ve kopyasını oluştur.
import { findDuplicates } from "./duplicates";
import { library, loadLibrary, noteListEdit } from "./library";
import { coverItems } from "./playlistCover";
import { clearApiCache, sp } from "./spotify";
import type { Playlist, Track } from "./types";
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

async function allItems(id: string): Promise<Track[]> {
  toast("ŞARKILAR OKUNUYOR…", "info");
  const out: Track[] = [];
  for (let off = 0; off < 10000; off += 100) {
    const pg = await sp.playlistItems(id, off, 100);
    out.push(...pg.items);
    if (!pg.next) break;
  }
  return out;
}

/** Listede birden çok kez duran şarkıları çıkarır; her şarkının ilk geçtiği yer kalır. */
export async function removeDuplicates(p: Playlist) {
  clearApiCache(`/playlists/${p.id}`); // sıra numaraları güncel listeden gelsin
  let items: Track[];
  try {
    items = await allItems(p.id);
  } catch (e) {
    return toastError(e);
  }
  const drop = new Set(findDuplicates(items));
  if (!drop.size) return toast("BU LİSTEDE TEKRAR EDEN ŞARKI YOK", "ok");
  const names = [...new Set([...drop].map((i) => items[i].name))];
  if (!(await askConfirm(`${drop.size} tekrar bulundu: ${names.slice(0, 4).join(", ")}${names.length > 4 ? "…" : ""}. Çıkarılsın mı? Her şarkının ilk eklendiği yer kalır.`, "ÇIKAR"))) return;
  const uris = [...new Set([...drop].map((i) => items[i].uri))];
  // Spotify bir şarkıyı silince listedeki bütün kopyaları gider: kalacak olan eski yerine geri konur
  let gone = 0;
  const back: { uri: string; pos: number }[] = [];
  items.forEach((t, i) => {
    if (drop.has(i)) gone++;
    else if (uris.includes(t.uri)) back.push({ uri: t.uri, pos: (t.pos ?? i) - gone });
  });
  const putBack = async () => {
    try {
      while (back.length) {
        await sp.addToPlaylist(p.id, [back[0].uri], back[0].pos);
        back.shift();
      }
      toast(`${drop.size} TEKRAR ÇIKARILDI`, "ok");
    } catch {
      // Yarıda kaldı (bağlantı koptu): kalan şarkılar kaybolmasın
      toast(`${back.length} ŞARKI YERİNE KONAMADI`, "error", { label: "TEKRAR DENE", run: () => void putBack() }, 120_000);
    }
    clearApiCache(`/playlists/${p.id}`);
    noteListEdit(p.id);
    loadLibrary(true);
  };
  try {
    await sp.removeFromPlaylist(p.id, uris.map((uri) => ({ uri })));
  } catch (e) {
    return toastError(e);
  }
  await putBack();
}

export async function copyPlaylist(p: Playlist) {
  try {
    const uris = (await allItems(p.id)).map((t) => t.uri);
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
  { label: "TEKRARLARI ÇIKAR", icon: "check", run: () => void removeDuplicates(p) },
  { label: "LİSTEYİ SİL", icon: "trash", danger: true, run: () => void deletePlaylist(p) },
];
