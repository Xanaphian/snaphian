// Standart görünümün özel arka planı (Spicetify tarzı): kullanıcının seçtiği resim, GIF ya da
// kısa video. Dosya büyük olabileceği için settings.json'a değil tarayıcının IndexedDB'sine yazılır;
// ayarlarda yalnız seçim (stdBg) ve görünüm değerleri tutulur.
import { createStore } from "./store";

const DB = "naphian-std-bg";
const STORE = "files";
const KEY = "bg";
/** Bir arka plan dosyası için üst sınır (GIF ve kısa videolar sığsın, diski şişirmesin). */
export const MAX_BG_BYTES = 60 * 1024 * 1024;

export interface BgFile {
  url: string;
  kind: "image" | "video";
  name: string;
}

/** Yüklü arka plan dosyası (yoksa null). Uygulama açılınca bir kez IndexedDB'den okunur. */
export const stdBgFile = createStore<{ file: BgFile | null; loaded: boolean }>({ file: null, loaded: false });

function openDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((res, rej) => {
      const t = db.transaction(STORE, mode);
      const r = run(t.objectStore(STORE));
      t.oncomplete = () => res(r.result as T);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  } finally {
    db.close();
  }
}

function setFile(blob: Blob | null, name = "") {
  const old = stdBgFile.get().file;
  if (old) URL.revokeObjectURL(old.url);
  stdBgFile.set({
    loaded: true,
    file: blob ? { url: URL.createObjectURL(blob), kind: blob.type.startsWith("video/") ? "video" : "image", name } : null,
  });
}

/** Kayıtlı arka planı yükle (bir kez). */
export async function loadStdBg() {
  if (stdBgFile.get().loaded) return;
  try {
    const v = await tx<{ blob: Blob; name: string } | undefined>("readonly", (s) => s.get(KEY));
    setFile(v?.blob ?? null, v?.name ?? "");
  } catch {
    stdBgFile.set({ file: null, loaded: true });
  }
}

/** Dosya seçtir ve arka plan olarak kaydet. İptalde false; uygun değilse hata fırlatır. */
export async function pickStdBg(): Promise<boolean> {
  const file = await new Promise<File | null>((res) => {
    const i = document.createElement("input");
    i.type = "file";
    i.accept = "image/*,video/mp4,video/webm";
    i.onchange = () => res(i.files?.[0] ?? null);
    // iptal edilince change gelmez; odak geri gelince boş say
    window.addEventListener("focus", () => setTimeout(() => !i.files?.length && res(null), 400), { once: true });
    i.click();
  });
  if (!file) return false;
  if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) throw new Error("type");
  if (file.size > MAX_BG_BYTES) throw new Error("size");
  await tx("readwrite", (s) => s.put({ blob: file, name: file.name }, KEY));
  setFile(file, file.name);
  return true;
}

/** Kayıtlı arka plan dosyasını sil. */
export async function clearStdBg() {
  try {
    await tx("readwrite", (s) => s.delete(KEY));
  } catch {
    /* yok say */
  }
  setFile(null);
}

const colorCache = new Map<string, string>();

/**
 * Kapağın baskın, canlı rengini bul (Spicetify'ın kapaktan renk alması gibi). Görsel CORS
 * izni vermezse ya da renk çok soluksa null.
 */
export function coverColor(src: string): Promise<string | null> {
  if (colorCache.has(src)) return Promise.resolve(colorCache.get(src)!);
  return new Promise((res) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const n = 24;
        const c = document.createElement("canvas");
        c.width = c.height = n;
        const g = c.getContext("2d", { willReadFrequently: true })!;
        g.drawImage(img, 0, 0, n, n);
        const d = g.getImageData(0, 0, n, n).data;
        // doygun ve ne çok karanlık ne çok açık pikselleri, doygunlukla ağırlıklandırarak topla
        let r = 0, gg = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const [pr, pg, pb] = [d[i], d[i + 1], d[i + 2]];
          const mx = Math.max(pr, pg, pb), mn = Math.min(pr, pg, pb);
          const l = (mx + mn) / 510;
          const sat = mx === mn ? 0 : (mx - mn) / (255 - Math.abs(mx + mn - 255));
          if (l < 0.15 || l > 0.9) continue;
          const k = sat * sat + 0.02;
          r += pr * k; gg += pg * k; b += pb * k; w += k;
        }
        if (!w) return res(null);
        const hex = liven([r / w, gg / w, b / w]);
        colorCache.set(src, hex);
        res(hex);
      } catch {
        res(null);
      }
    };
    img.onerror = () => res(null);
    img.src = src;
  });
}

/** Rengi koyu arka planda okunacak kadar canlı ve açık yap. */
function liven([r, g, b]: number[]): string {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let h = 0;
  const d = mx - mn;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = Math.max(0.55, Math.min(1, d / (1 - Math.abs(mx + mn - 1) || 1)));
  const l = 0.6;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [a, bb, cc] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${to(a)}${to(bb)}${to(cc)}`;
}

/** #rrggbb üzerine yazılacak yazı rengi (siyah ya da beyaz). */
export function inkFor(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#000000" : "#ffffff";
}

const lumaCache = new Map<string, number>();

/** Arka planın ortalama parlaklığı (0..1). Okunamıyorsa null. Video için ilk kare kullanılır. */
export function bgLuma(src: string, kind: "image" | "video"): Promise<number | null> {
  if (lumaCache.has(src)) return Promise.resolve(lumaCache.get(src)!);
  const measure = (el: CanvasImageSource) => {
    const n = 32;
    const c = document.createElement("canvas");
    c.width = c.height = n;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(el, 0, 0, n, n);
    const d = g.getImageData(0, 0, n, n).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    const l = sum / (n * n);
    lumaCache.set(src, l);
    return l;
  };
  return new Promise((res) => {
    const done = (fn: () => number) => {
      try {
        res(fn());
      } catch {
        res(null);
      }
    };
    if (kind === "video") {
      const v = document.createElement("video");
      v.muted = true;
      v.preload = "auto";
      v.onloadeddata = () => done(() => measure(v));
      v.onerror = () => res(null);
      v.src = src;
      return;
    }
    const img = new Image();
    if (!src.startsWith("blob:") && !src.startsWith("data:")) img.crossOrigin = "anonymous";
    img.onload = () => done(() => measure(img));
    img.onerror = () => res(null);
    img.src = src;
  });
}
