// Pencere boyutu: mini oynatıcı (küçük, her zaman üstte) ve geri dönüş.
import { isTauri, logLine } from "./tauri";
import { settings } from "./settings";
import { ui } from "./ui";

const MINI = { w: 480, h: 176 };
const NORMAL_MIN = { w: 940, h: 600 };
/** Mini'ye geçiş ve dönüş sırayla işler: hızlı basınca biri ötekinin yarısında başlayıp pencereyi küçük bırakmasın. */
let sizeJob: Promise<void> = Promise.resolve();
let before: { w: number; h: number; maximized: boolean } | null = null;

async function win() {
  const m = await import("@tauri-apps/api/window");
  return { w: m.getCurrentWindow(), LogicalSize: m.LogicalSize };
}

export async function enterMini() {
  if (ui.get().view === "mini") return;
  ui.set({ view: "mini", palette: false, dialog: null, menu: null });
  if (!isTauri) return;
  await (sizeJob = sizeJob.then(shrink));
}
async function shrink() {
  try {
    await setListenFullscreen(false); // tam ekran dinleme modundan geçildiyse önce o kapansın (boy doğru ölçülsün)
    const { w, LogicalSize } = await win();
    const maximized = await w.isMaximized();
    if (maximized) await w.unmaximize();
    const f = await w.scaleFactor();
    const s = (await w.innerSize()).toLogical(f);
    before = { w: Math.round(s.width), h: Math.round(s.height), maximized };
    // Arayüz %110-120 büyütülmüşse içerik de büyür: pencere aynı oranda büyüsün, büyütme düğmesi dışarıda kalmasın
    const k = settings.get().uiScale || 1;
    await w.setMinSize(new LogicalSize(Math.round((MINI.w - 20) * k), Math.round(MINI.h * k)));
    await w.setSize(new LogicalSize(Math.round(MINI.w * k), Math.round(MINI.h * k)));
    await w.setAlwaysOnTop(true);
  } catch (e) {
    logLine(`mini mode failed: ${e}`);
  }
}

export async function exitMini() {
  if (ui.get().view !== "mini") return;
  ui.set({ view: "app" });
  if (!isTauri) return;
  await (sizeJob = sizeJob.then(grow));
}
async function grow() {
  try {
    const { w, LogicalSize } = await win();
    await w.setAlwaysOnTop(false);
    await w.setMinSize(new LogicalSize(NORMAL_MIN.w, NORMAL_MIN.h));
    const b = before ?? { w: 1280, h: 800, maximized: false };
    await w.setSize(new LogicalSize(Math.max(NORMAL_MIN.w, b.w), Math.max(NORMAL_MIN.h, b.h)));
    if (b.maximized) await w.maximize();
  } catch (e) {
    logLine(`mini exit failed: ${e}`);
  }
}

export async function setPinned(on: boolean) {
  if (!isTauri) return;
  try {
    const { w } = await win();
    await w.setAlwaysOnTop(on);
  } catch (e) {
    logLine(`pin failed: ${e}`);
  }
}

/** Dinleme modu: pencereyi tam ekran yap; çıkınca yalnız biz açtıysak eski haline döndür. */
let fsByUs = false;
/** Aç/kapat istekleri sırayla işler: biri sürerken gelen öteki onun bitmesini bekler. */
let fsJob: Promise<void> = Promise.resolve();
export function setListenFullscreen(on: boolean): Promise<void> {
  if (!isTauri) return Promise.resolve();
  return (fsJob = fsJob.then(() => applyFullscreen(on)));
}
async function applyFullscreen(on: boolean) {
  try {
    const { w } = await win();
    if (on) {
      if (await w.isFullscreen()) return;
      await w.setFullscreen(true);
      fsByUs = true;
    } else if (fsByUs) {
      fsByUs = false;
      await w.setFullscreen(false);
    }
  } catch (e) {
    logLine(`fullscreen failed: ${e}`);
  }
}
