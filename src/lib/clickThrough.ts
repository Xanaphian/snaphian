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
    // Sürükleme, köşeden büyütme, düğme çevirme, sıra taşıma ya da açık bir menü varken saydam
    // alan geçirgenliği açılmaz: imleç saydam alana kayınca fare bırakma olayı arkadaki pencereye
    // gidip sürükleme yarım kalıyordu.
    let pressed = false;
    const busy = () => {
      const u = ui.get();
      const c = document.body.classList;
      return pressed || !!(u.dialog || u.menu || u.quick || u.palette) || c.contains("q-dragging") || c.contains("wh-resizing") || c.contains(KNOB_DRAG_CLASS);
    };
    // Pencere fareyi yok saymıyorken web sayfası imleci kendisi görür: karar doğrudan olaydan
    // verilir (konum hesabı gerekmez, hep doğrudur). Sorgulama yalnız yedek olarak çalışır.
    let lastEvent = 0;
    const onPointer = (e: PointerEvent) => {
      pressed = e.buttons !== 0;
      lastEvent = Date.now();
      set(!busy() && isEmpty(document.elementFromPoint(e.clientX, e.clientY), e.clientX, e.clientY));
    };
    const onUp = (e: PointerEvent) => {
      pressed = e.buttons !== 0;
    };
    const onBlur = () => {
      pressed = false;
    };
    window.addEventListener("pointermove", onPointer, true);
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    window.addEventListener("blur", onBlur);
    cleanup = () => {
      window.removeEventListener("pointermove", onPointer, true);
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      window.removeEventListener("blur", onBlur);
      set(false, true);
    };
    if (stopped) return cleanup();

    const tick = async () => {
      if (stopped) return;
      try {
        // Pencere konumu ve boyu her turda yeniden sorulur. Önceden konum yalnız "taşındı"
        // olayında güncelleniyordu; olay kaçınca ya da geç gelince (uyku, ekran değişimi,
        // sürükleme sırasında) hesaplanan imleç konumu kayıyor, cihazın kenarları (tutup taşıma
        // yeri, köşedeki büyütme tutamakları) boş alan sanılıp tıklamalar arkadaki pencereye
        // geçiyordu: pencere taşınamıyor, büyütülüp küçültülemiyordu.
        const [c, pos, size] = await Promise.all([cursorPosition(), win.innerPosition(), win.innerSize()]);
        if (stopped) return;
        // Fiziksel pikselden sayfa (CSS) pikseline: Windows ölçeği × "Arayüz boyutu" yakınlaştırması.
        // Pencerenin fiziksel genişliğinin sayfa genişliğine oranı ikisini birden ve hep güncel verir.
        const k = size.width > 0 && window.innerWidth > 0 ? size.width / window.innerWidth : window.devicePixelRatio || 1;
        const x = (c.x - pos.x) / k;
        const y = (c.y - pos.y) / k;
        const inside = x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight;
        // Sayfa az önce kendi fare olayını aldıysa karar onundur; sorgu sonucu ondan eski olabilir.
        if (inside && Date.now() - lastEvent > 150) {
          const want = !busy() && isEmpty(document.elementFromPoint(x, y), x, y);
          // pencere stilini başka bir işlem sıfırlamış olabilir: arada bir yeniden yaz
          set(want, Date.now() - lastSent > 1500);
        }
      } catch {
        /* bir sonraki turda yeniden dener */
      }
      if (!stopped) timer = window.setTimeout(tick, 50);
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
