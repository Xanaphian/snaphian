// Pencere boyutu: mini oynatıcı (küçük, her zaman üstte) ve geri dönüş.
import { isTauri, logLine } from "./tauri";
import { ui } from "./ui";

const MINI = { w: 480, h: 176 };
const NORMAL_MIN = { w: 940, h: 600 };
/** Mini oynatıcıda sözler açılınca pencerenin altına eklenen yükseklik */
export const MINI_LYRICS_H = 240;
let before: { w: number; h: number; maximized: boolean } | null = null;

async function win() {
  const m = await import("@tauri-apps/api/window");
  return { w: m.getCurrentWindow(), LogicalSize: m.LogicalSize };
}

export async function enterMini() {
  if (ui.get().view === "mini") return;
  ui.set({ view: "mini", palette: false, dialog: null, menu: null });
  if (!isTauri) return;
  try {
    const { w, LogicalSize } = await win();
    const maximized = await w.isMaximized();
    if (maximized) await w.unmaximize();
    const f = await w.scaleFactor();
    const s = (await w.innerSize()).toLogical(f);
    before = { w: Math.round(s.width), h: Math.round(s.height), maximized };
    await w.setMinSize(new LogicalSize(MINI.w - 80, MINI.h));
    await w.setSize(new LogicalSize(MINI.w, MINI.h));
    await w.setAlwaysOnTop(true);
  } catch (e) {
    logLine(`mini mode failed: ${e}`);
  }
}

export async function exitMini() {
  if (ui.get().view !== "mini") return;
  ui.set({ view: "app" });
  if (!isTauri) return;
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

/** Mini oynatıcıda sözler açılıp kapanınca pencere aşağı doğru büyür ya da eski boyuna döner. */
export async function setMiniLyrics(on: boolean) {
  if (!isTauri || ui.get().view !== "mini") return;
  try {
    const { w, LogicalSize } = await win();
    const f = await w.scaleFactor();
    const s = (await w.innerSize()).toLogical(f);
    const h = on ? s.height + MINI_LYRICS_H : Math.max(MINI.h, s.height - MINI_LYRICS_H);
    await w.setSize(new LogicalSize(Math.round(s.width), Math.round(h)));
  } catch (e) {
    logLine(`mini lyrics resize failed: ${e}`);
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
