// Listeye ekleme: önce listede zaten var mı bakılır (Spotify'ın "Zaten eklendi" uyarısı gibi).
// Zaten olanlar eklenmez; istenirse bildirimdeki düğmeyle yine de eklenir.
import { clearApiCache, recentRequests, sp } from "./spotify";
import { library, loadLibrary, noteListEdit } from "./library";
import { logLine } from "./tauri";
import { toast, toastError } from "./ui";

/** Bundan uzun listede denetim çok istek ister: sormadan eklenir. */
const MAX_CHECK = 1000;

/** Okunan listelerin içeriği: liste değişmedikçe (snapshot) 5 dakika yeniden sorulmaz; telefonda eklenen şarkı da kaçmasın. */
const KEEP = 5 * 60_000;
const known = new Map<string, { snap: string; at: number; uris: Set<string> }>();
const fresh = (id: string) => {
  const k = known.get(id);
  return k && k.snap === snapOf(id) && Date.now() - k.at < KEEP ? k.uris : undefined;
};
const snapOf = (id: string) => library.get().playlists.find((p) => p.id === id)?.snapshot_id ?? "";
/** Bilinen içerik: şarkıların hepsi bu listede mi? Liste okunmadıysa undefined. */
export function inList(id: string, uris: string[]): boolean | undefined {
  const have = fresh(id);
  return have && uris.every((u) => have.has(u));
}
/** Ekle penceresi açılınca en üstteki kısa listeler sessizce okunur ki "zaten ekli" işareti görünsün. */
export async function peekLists(ids: string[], onRead: () => void, alive: () => boolean) {
  const short = ids.filter((id) => inList(id, []) === undefined && (library.get().playlists.find((p) => p.id === id)?.total ?? 999) <= 100);
  for (const id of short.slice(0, 8)) {
    if (!alive() || recentRequests(10 * 60_000) > 80) return;
    if (await urisIn(id)) onRead();
  }
}

async function urisIn(id: string): Promise<Set<string> | null> {
  const snap = snapOf(id);
  const old = fresh(id);
  if (old) return old;
  const total = library.get().playlists.find((p) => p.id === id)?.total ?? 0;
  if (total > MAX_CHECK || recentRequests(10 * 60_000) > 150) return null;
  const have = new Set<string>();
  try {
    for (let off = 0; off < MAX_CHECK; ) {
      const p = await sp.playlistItems(id, off);
      p.items.forEach((t) => have.add(t.uri));
      if (!p.next) break;
      // Boş gelen satırlar (silinmiş şarkı) sayılmaz: sonraki sayfa Spotify'ın verdiği adresten
      const next = Number(new URL(p.next).searchParams.get("offset"));
      if (!(next > off)) break;
      off = next;
    }
    if (snap) known.set(id, { snap, at: Date.now(), uris: have });
    return have;
  } catch (e) {
    logLine(`playlist check failed: ${e}`);
    return null;
  }
}

/** Bizim yaptığımız değişiklik, kitaplık yenilenene kadar bilinen içeriğe işlenir. */
function noted(id: string, uris: string[], added: boolean) {
  const k = known.get(id);
  if (!k) return;
  uris.forEach((u) => (added ? k.uris.add(u) : k.uris.delete(u)));
}

/** Şarkıları listeden çıkarır (Ekle penceresindeki işaret). */
export async function dropFromList(id: string, uris: string[]) {
  await sp.removeFromPlaylist(id, uris.map((uri) => ({ uri })));
  noted(id, uris, false);
  noteListEdit(id);
  clearApiCache(`/playlists/${id}`);
  loadLibrary(true);
}

const upper = (s: string) => s.toLocaleUpperCase("tr-TR");

async function put(id: string, name: string, uris: string[], note = "", again?: string[]) {
  try {
    await sp.addToPlaylist(id, uris);
    noted(id, uris, true);
  } finally {
    // 100'den uzun seçim parça parça eklenir: yarıda kalsa da eklenenler görünsün, yeniden denenince ikilenmesin
    clearApiCache(`/playlists/${id}`);
    noteListEdit(id); // liste ekranda açıksa yeni şarkılar görünsün
    loadLibrary(true); // kitaplıktaki şarkı sayısı ve kapak tazelensin
  }
  toast(`${uris.length > 1 ? uris.length + " ŞARKI " : ""}"${upper(name)}" LİSTESİNE EKLENDİ${note}`, "ok", again?.length ? { label: "ONLARI DA EKLE", run: () => force(id, name, again) } : undefined);
}
const force = (id: string, name: string, uris: string[]) => put(id, name, uris).catch(toastError);

/** Şarkıları listeye ekler. Hata olursa bildirir ve false döner. */
export async function addToList(id: string, name: string, uris: string[]): Promise<boolean> {
  try {
    const have = await urisIn(id);
    const add = have ? uris.filter((u) => !have.has(u)) : uris;
    const dup = have ? uris.filter((u) => have.has(u)) : [];
    if (!add.length) {
      toast(uris.length > 1 ? `ŞARKILARIN HEPSİ ZATEN "${upper(name)}" LİSTESİNDE` : `BU ŞARKI ZATEN "${upper(name)}" LİSTESİNDE`, "info", { label: "YİNE DE EKLE", run: () => force(id, name, uris) });
      return true;
    }
    await put(id, name, add, dup.length ? `, ${dup.length} ŞARKI ZATEN VARDI` : "", dup);
    return true;
  } catch (e) {
    toastError(e);
    return false;
  }
}
