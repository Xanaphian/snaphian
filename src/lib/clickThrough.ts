// Çark görünümü: pencere saydam. İmleç boş (saydam) bir yerdeyken pencere fareyi yok
// sayar; tıklama arkadaki pencereye gider ve o öne gelir. İmleç cihazın ya da bir
// pencerenin üstüne gelince fare yeniden uygulamaya döner. Pencere fareyi yok sayarken
// web sayfası fare olayı almadığı için imleç konumu kısa aralıklarla sorulur.
import { isTauri } from "./tauri";
import { ui } from "./ui";
import { KNOB_DRAG_CLASS } from "./knobDrag";

/** Bu öğeler saydam zemindir: üstlerindeki tıklama arkaya geçer. */
const EMPTY = ".wheel-app, .wh-stage, .wh-rig, .wh-top, .wh-top-r, .wmp-root, .wmp, .dj-app, .dj-stage, .dj-dev, .dj-top";

/** DJ gövde görselinin dolu kısımları (2440×1344 görsel üzerinde): gövde ve ekran kulesi.
 *  Görselin geri kalanı saydam; orada tıklama arkaya geçer. */
const DJ_W = 2440;
const DJ_H = 1344;
const DJ_SOLID = [
  [11, 124, DJ_W - 12, DJ_H - 9],
  [865, 5, 1567, 300],
];

function djBodySolid(el: Element, x: number, y: number): boolean {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  const u = ((x - r.left) / r.width) * DJ_W;
  const v = ((y - r.top) / r.height) * DJ_H;
  return DJ_SOLID.some(([l, t, rr, b]) => u >= l && u <= rr && v >= t && v <= b);
}

function isEmpty(el: Element | null, x: number, y: number): boolean {
  if (!el || el === document.documentElement || el === document.body) return true;
  if (el.classList.contains("dj-body")) return !djBodySolid(el, x, y);
  if (el.parentElement === document.body) return true; // uygulama kökü
  return el.matches(EMPTY);
}

export function startClickThrough(): () => void {
  if (!isTauri) return () => {};
  let stopped = false;
  let timer = 0;
  let cleanup: (() => void) | null = null;

  (async () => {
    const { getCurrentWindow, cursorPosition } = await import("@tauri-apps/api/window");
    const win = getCurrentWindow();
    let pos = await win.innerPosition();
    let sf = await win.scaleFactor();
    let ignoring = false;
    // Uygulamanın kendi komutu: pencereyi öne getirmeden yalnız fare geçirgenliğini değiştirir
    // (setIgnoreCursorEvents her değişimde pencereyi gösterip arka plandayken öne fırlatıyordu).
    const { invoke } = await import("./tauri");
    let lastSent = 0;
    const set = (v: boolean, force = false) => {
      if (v === ignoring && !force) return;
      ignoring = v;
      lastSent = Date.now();
      invoke("window_click_through", { ignore: v }).catch(() => {});
    };
    const unMove = await win.onMoved(async () => {
      pos = await win.innerPosition();
    });
    const unScale = await win.onScaleChanged(({ payload }) => {
      sf = payload.scaleFactor;
    });
    cleanup = () => {
      unMove();
      unScale();
      set(false, true);
    };
    if (stopped) return cleanup();

    const tick = async () => {
      if (stopped) return;
      try {
        const c = await cursorPosition();
        // Fiziksel pikselden sayfa (CSS) pikseline: Windows ölçeği × uygulamanın "Arayüz boyutu"
        // yakınlaştırması (webview setZoom). Yalnız Windows ölçeğine bölünürse arayüz %100 değilken
        // imleç konumu kayar; cihazın üstündeki tıklamalar boş alana düşüp arkaya geçer.
        const k = window.devicePixelRatio || sf;
        const x = (c.x - pos.x) / k;
        const y = (c.y - pos.y) / k;
        if (x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight) {
          const u = ui.get();
          const busy = !!(u.dialog || u.menu || u.quick || u.palette) || document.body.classList.contains("q-dragging") || document.body.classList.contains(KNOB_DRAG_CLASS);
          const want = !busy && isEmpty(document.elementFromPoint(x, y), x, y);
          // pencere stilini başka bir işlem sıfırlamış olabilir: arada bir yeniden yaz
          set(want, Date.now() - lastSent > 1500);
        }
      } catch {
        /* bir sonraki turda yeniden dener */
      }
      timer = window.setTimeout(tick, 50);
    };
    tick();
  })().catch(() => {});

  return () => {
    stopped = true;
    clearTimeout(timer);
    cleanup?.();
  };
}

/** Pencereyi sürükleyerek taşı (cihazın gövdesinden tutunca). */
export function dragWindow(e: PointerEvent) {
  if (!isTauri || e.button !== 0) return;
  e.preventDefault();
  import("@tauri-apps/api/window")
    .then(({ getCurrentWindow }) => getCurrentWindow().startDragging())
    .catch(() => {});
}
