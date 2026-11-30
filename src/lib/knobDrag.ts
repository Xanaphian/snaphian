// Döner ses düğmesi sürüklemesi (Hi-Fi Raf, Çark, Deck).
// Basılı tutup çevirmeye başlayınca imleç düğmenin üstünde kilitlenir (Pointer Lock):
// imleç gizlenir ve yerinde durur, ses yalnız fare hareketinden ayarlanır. Böylece imleç
// düğmeden, pencereden ya da çark görünümünün saydam alanına kaçıp sürüklemeyi koparmaz.
// Kilit alınamazsa imleç serbest kalır ama sürükleme yine belge düzeyinde sürer.
import { setVolume } from "./player";

const clamp = (v: number) => Math.round(Math.max(0, Math.min(100, v)));
/** Çark görünümünün saydam alan geçirgenliği bu sınıf varken kapalı kalır (clickThrough.ts). */
export const KNOB_DRAG_CLASS = "knob-dragging";

/** pointerdown'dan çağır. Kısa tık (hareketsiz bırakış) onTap'i çağırır. */
export function startKnobDrag(e: PointerEvent, vol: number, onTap: () => void) {
  if (e.button !== 0) return;
  // Yazı seçimi başlamasın. Odak bilerek verilmez: koddan verilen odak Chromium'da
  // :focus-visible sayılıyor ve düğmenin etrafında beyaz halka kalıyordu.
  e.preventDefault();
  const el = e.currentTarget as HTMLElement;
  try {
    el.setPointerCapture(e.pointerId);
  } catch {
    /* kilit ya da belge dinleyicileri yeter */
  }
  document.body.classList.add(KNOB_DRAG_CLASS);

  let acc = 0; // sağa/yukarı = artı, piksel
  let moved = false;
  let wantLock = false;
  // kilitsizken son imleç konumu; kilit açılıp kapanınca sıfırlanır (konum sıçramasın)
  let last: { x: number; y: number } | null = { x: e.clientX, y: e.clientY };
  const locked = () => document.pointerLockElement === el;

  const lock = () => {
    wantLock = true;
    try {
      const p = el.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch {
      /* desteklenmiyor: serbest imleçle devam */
    }
  };
  const onLockChange = () => {
    last = null;
    // kilit dışarıdan bırakıldı (Esc, pencere değişti): sürüklemeyi bitir
    if (wantLock && !locked() && !document.pointerLockElement) end();
  };
  const move = (ev: PointerEvent) => {
    let dx: number;
    let dy: number;
    if (locked()) {
      dx = ev.movementX;
      dy = ev.movementY;
      // Chromium kilidin ilk olayında arada bir dev bir sıçrama yollar: yok say
      if (Math.abs(dx) > 150 || Math.abs(dy) > 150) return;
    } else {
      if (!last) {
        last = { x: ev.clientX, y: ev.clientY };
        return;
      }
      dx = ev.clientX - last.x;
      dy = ev.clientY - last.y;
      last = { x: ev.clientX, y: ev.clientY };
    }
    acc += dx - dy;
    if (!moved && Math.abs(acc) > 3) {
      moved = true;
      lock(); // yalnız gerçekten çevirirken kilitle: kısa tıkta imleç yanıp sönmesin
    }
    if (moved) setVolume(clamp(vol + acc * 0.6));
  };
  const up = (ev: PointerEvent) => {
    if (ev.button !== 0) return;
    if (!moved) onTap();
    end();
  };
  let done = false;
  function end() {
    if (done) return;
    done = true;
    document.removeEventListener("pointermove", move, true);
    document.removeEventListener("pointerup", up, true);
    document.removeEventListener("pointercancel", end, true);
    document.removeEventListener("pointerlockchange", onLockChange);
    window.removeEventListener("blur", end);
    document.body.classList.remove(KNOB_DRAG_CLASS);
    if (locked()) document.exitPointerLock();
    try {
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    } catch {
      /* zaten bırakılmış */
    }
  }
  // Belge düzeyinde dinle: kilit alınınca yakalama (pointer capture) düşer, olaylar yine gelir.
  document.addEventListener("pointermove", move, true);
  document.addEventListener("pointerup", up, true);
  document.addEventListener("pointercancel", end, true);
  document.addEventListener("pointerlockchange", onLockChange);
  window.addEventListener("blur", end);
}
