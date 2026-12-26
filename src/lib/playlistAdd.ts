// Listeye ekleme: önce listede zaten var mı bakılır (Spotify'ın "Zaten eklendi" uyarısı gibi).
// Zaten olanlar eklenmez; istenirse bildirimdeki düğmeyle yine de eklenir.
import { clearApiCache, recentRequests, sp } from "./spotify";
import { library, loadLibrary, noteListEdit } from "./library";
import { logLine } from "./tauri";
import { toast, toastError } from "./ui";

/** Bundan uzun listede denetim çok istek ister: sormadan eklenir. */
const MAX_CHECK = 1000;

async function urisIn(id: string): Promise<Set<string> | null> {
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
    return have;
  } catch (e) {
    logLine(`playlist check failed: ${e}`);
    return null;
  }
}

const upper = (s: string) => s.toLocaleUpperCase("tr-TR");

async function put(id: string, name: string, uris: string[], note = "", again?: string[]) {
  try {
    await sp.addToPlaylist(id, uris);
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
    const fresh = have ? uris.filter((u) => !have.has(u)) : uris;
    const dup = have ? uris.filter((u) => have.has(u)) : [];
    if (!fresh.length) {
      toast(uris.length > 1 ? `ŞARKILARIN HEPSİ ZATEN "${upper(name)}" LİSTESİNDE` : `BU ŞARKI ZATEN "${upper(name)}" LİSTESİNDE`, "info", { label: "YİNE DE EKLE", run: () => force(id, name, uris) });
      return true;
    }
    await put(id, name, fresh, dup.length ? `, ${dup.length} ŞARKI ZATEN VARDI` : "", dup);
    return true;
  } catch (e) {
    toastError(e);
    return false;
  }
}
