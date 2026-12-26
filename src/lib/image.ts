// Paylaşılacak görsellerin ortak işleri: resim yükleme, bilgisayara kaydetme, panoya kopyalama.
import { isTauri } from "./tauri";

export const loadImg = (src?: string) =>
  new Promise<HTMLImageElement | null>((res) => {
    if (!src) return res(null);
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });

/** Kullanıcının seçtiği yere yazar; vazgeçerse false. */
export async function saveImage(blob: Blob, name: string): Promise<boolean> {
  if (!isTauri) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  }
  const { save } = await import("@tauri-apps/plugin-dialog");
  const path = await save({ defaultPath: name, filters: [{ name: "PNG", extensions: ["png"] }] });
  if (!path) return false;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("save_bytes", new Uint8Array(await blob.arrayBuffer()), { headers: { "x-path": encodeURIComponent(path) } });
  return true;
}

export const copyImage = (make: Promise<Blob>) => navigator.clipboard.write([new ClipboardItem({ "image/png": make })]);
