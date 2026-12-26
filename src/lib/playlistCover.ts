// Çalma listesi kapağı: dosya seç, kare kırp, Spotify'ın 256 KB sınırına sığacak JPEG'e çevir, yükle.
import { sp } from "./spotify";
import { library, loadLibrary } from "./library";
import { toast, ui, type MenuItem } from "./ui";

const LIMIT = 256 * 1024;

function pickFile(): Promise<File | null> {
  return new Promise((res) => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "image/jpeg,image/png,image/webp,image/gif";
    inp.onchange = () => res(inp.files?.[0] ?? null);
    inp.addEventListener("cancel", () => res(null));
    inp.click();
  });
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      res(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      rej(new Error("img"));
    };
    img.src = url;
  });
}

/** Ortadan kare kırpar; sığana kadar boyutu ve kaliteyi düşürür. data: önekli JPEG döner. */
function toJpeg(img: HTMLImageElement): string {
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = (img.naturalWidth - side) / 2;
  const sy = (img.naturalHeight - side) / 2;
  for (const size of [640, 512, 400, 300]) {
    const c = document.createElement("canvas");
    c.width = c.height = Math.min(size, side);
    c.getContext("2d")!.drawImage(img, sx, sy, side, side, 0, 0, c.width, c.height);
    for (const q of [0.9, 0.8, 0.7, 0.6, 0.5]) {
      const d = c.toDataURL("image/jpeg", q);
      if (d.length - d.indexOf(",") - 1 <= LIMIT) return d;
    }
  }
  throw new Error("too_big");
}

export async function changePlaylistCover(id: string): Promise<void> {
  const file = await pickFile();
  if (!file) return;
  let data: string;
  try {
    data = toJpeg(await loadImage(file));
  } catch {
    toast("Bu resim kullanılamadı, başka bir resim dene.", "info");
    return;
  }
  await uploadCover(id, data);
}

/** `data`: önekli JPEG (data:image/jpeg;base64,…). Yüklenemezse nedenini söyler ve false döner. */
export async function uploadCover(id: string, data: string): Promise<boolean> {
  // önce burada göster; Spotify yeni kapağı birkaç saniyede işler
  library.set((s) => ({ playlists: s.playlists.map((p) => (p.id === id ? { ...p, images: [{ url: data }] } : p)) }));
  try {
    await sp.uploadPlaylistCover(id, data.slice(data.indexOf(",") + 1));
    toast("Kapak değişti.");
    setTimeout(() => loadLibrary(true), 6000);
    return true;
  } catch (e) {
    const st = (e as { status?: number }).status;
    toast(st === 401 || st === 403 ? "Spotify izin vermedi. Ayarlar'dan çıkış yapıp tekrar giriş yapmayı dene." : "Kapak yüklenemedi.", "info");
    loadLibrary(true);
    return false;
  }
}

/** "Kapağı değiştir" seçenekleri: bilgisayardan resim ya da burada yapılan kapak. */
export const coverItems = (id: string): MenuItem[] => [
  { label: "RESİM SEÇ", icon: "image", run: () => void changePlaylistCover(id) },
  { label: "KAPAK YAP", icon: "spark", run: () => ui.set({ dialog: { kind: "coverMaker", id } }) },
];

/** Profil fotoğrafı için: dosya seç, ortadan kare kırp, küçük bir JPEG (data:) döndür. İptalde null. */
export async function pickSquarePhoto(side = 256): Promise<string | null> {
  const file = await pickFile();
  if (!file) return null;
  const img = await loadImage(file);
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  const c = document.createElement("canvas");
  c.width = c.height = Math.min(side, s);
  c.getContext("2d")!.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}
