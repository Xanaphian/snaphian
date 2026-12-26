// Çalma listesi klasörleri. Spotify klasörleri uygulamalara vermiyor; bunlar Naphian'da tutulur,
// Spotify hesabındaki listelere dokunmaz. Bir liste en çok bir klasörde durur.
import { settings, setSetting } from "./settings";
import { askConfirm, askText, toast, type MenuItem } from "./ui";
import type { Playlist } from "./types";

export interface ListFolder {
  id: string;
  name: string;
  open: boolean;
  ids: string[];
}

const all = () => settings.get().listFolders;
const save = (f: ListFolder[]) => setSetting("listFolders", f);

export const folderOf = (plId: string) => all().find((f) => f.ids.includes(plId));

export function moveToFolder(plId: string, folderId: string | null) {
  if ((folderOf(plId)?.id ?? null) === folderId) return; // zaten orada
  save(all().map((f) => ({ ...f, ids: f.id === folderId ? [plId, ...f.ids.filter((x) => x !== plId)] : f.ids.filter((x) => x !== plId) })));
}

export async function newFolder(plId?: string) {
  const name = (await askText("Klasörün adı", "Yeni klasör"))?.trim();
  if (!name) return;
  const f: ListFolder = { id: `f${Date.now().toString(36)}`, name: name.slice(0, 60), open: true, ids: [] };
  save([f, ...all()]);
  if (plId) moveToFolder(plId, f.id);
}

export async function renameFolder(f: ListFolder) {
  const name = (await askText("Klasörün adı", f.name))?.trim();
  if (name) save(all().map((x) => (x.id === f.id ? { ...x, name: name.slice(0, 60) } : x)));
}

export async function deleteFolder(f: ListFolder) {
  if (f.ids.length && !(await askConfirm(`"${f.name.toLocaleUpperCase("tr-TR")}" KLASÖRÜ SİLİNSİN Mİ? İÇİNDEKİ LİSTELER SİLİNMEZ.`, "SİL", true))) return;
  save(all().filter((x) => x.id !== f.id));
}

export const toggleFolder = (id: string) => save(all().map((f) => (f.id === id ? { ...f, open: !f.open } : f)));

export const folderMenu = (f: ListFolder): MenuItem[] => [
  { label: f.open ? "KAPAT" : "AÇ", icon: "folder", run: () => toggleFolder(f.id) },
  { label: "ADINI DEĞİŞTİR", icon: "settings", run: () => renameFolder(f) },
  { label: "KLASÖRÜ SİL", icon: "close", danger: true, run: () => deleteFolder(f) },
];

/** "Klasöre taşı" alt menüsü. */
export function moveToFolderMenu(plId: string): MenuItem {
  const cur = folderOf(plId);
  return {
    label: "KLASÖRE TAŞI",
    icon: "folder",
    sub: [
      { label: "YENİ KLASÖR", icon: "plus", run: () => newFolder(plId) },
      ...(cur ? [{ label: "KLASÖRDEN ÇIKAR", icon: "close", run: () => moveToFolder(plId, null) }] : []),
      ...(all().length ? [{ label: "", sep: true } as MenuItem] : []),
      ...all().map((f): MenuItem => ({ label: f.name, raw: true, icon: f.id === cur?.id ? "check" : "folder", run: () => moveToFolder(plId, f.id) })),
    ],
  };
}

// ---- Sabitleme (Çark ile ortak: wheelPins) ----

export function togglePin(plId: string) {
  const cur = settings.get().wheelPins ?? [];
  const on = cur.includes(plId);
  setSetting("wheelPins", on ? cur.filter((x) => x !== plId) : [plId, ...cur]);
  toast(on ? "SABİTLEME KALDIRILDI" : "SABİTLENDİ", "ok");
}

/**
 * Listeleri sabitlenenler, klasörler ve kalanlar olarak ayırır (sabitlenen liste klasöründe de durur).
 * `keep`: sabitlenenler ve klasör içleri de `lists` sırasında kalır (A→Z gibi bir sıralama seçiliyken).
 */
export function groupLists(lists: Playlist[], pins: string[], folders: ListFolder[], keep = false) {
  const byId = new Map(lists.map((p) => [p.id, p]));
  const pick = (ids: string[]) => (keep ? lists.filter((p) => ids.includes(p.id)) : ids.map((id) => byId.get(id)).filter((p): p is Playlist => !!p));
  const inFolder = new Set(folders.flatMap((f) => f.ids));
  return {
    pinned: pick(pins),
    folders: folders.map((f) => ({ f, lists: pick(f.ids) })),
    rest: lists.filter((p) => !inFolder.has(p.id) && !pins.includes(p.id)),
  };
}
