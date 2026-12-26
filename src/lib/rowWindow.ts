// Uzun şarkı listeleri: yalnız ekranda görünen satırlar ve biraz fazlası çizilir, kalanların yeri
// boşlukla tutulur. Binlerce satır sayfada durunca her tıklama ve her kaydırma hepsini yeniden işletir.
import type { RefObject } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

/** Bundan kısa listeler eskisi gibi baştan sona çizilir. */
const MIN = 120;
/** Görünen satırların üstünde ve altında hazır tutulan satır sayısı. */
const OVER = 30;
/** Satır yüksekliği ölçülene kadarki tahmin (hemen ardından ölçülür, ekrana yansımaz). */
const GUESS = 56;

export interface RowWindow {
  from: number;
  to: number;
  /** Çizilmeyen satırların yerini tutan boşluklar (px) */
  top: number;
  bottom: number;
}

const rowsOf = (box: HTMLElement) => box.querySelectorAll<HTMLElement>(":scope > .tl-row");

/** Sayfanın CSS ölçeği (yalnız tarayıcı önizlemesinde 1'den farklı). */
const zoomOf = (el: HTMLElement) => (el as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1;

/** Art arda iki satır arasındaki uzaklık. Çalan satır bazı tarzlarda uzayabilir: en küçüğü alınır. */
function pitchOf(rows: NodeListOf<HTMLElement>): number {
  let min = Infinity;
  for (let i = 1; i < Math.min(rows.length, 6); i++) min = Math.min(min, rows[i].getBoundingClientRect().top - rows[i - 1].getBoundingClientRect().top);
  return isFinite(min) ? min : 0;
}

/**
 * `box` içindeki `.tl-row` satırlarından hangilerinin çizileceği. Üst boşluk yalnız `from > 0` iken
 * konur; `from` hep 5'in katının bir fazlasıdır, böylece boşlukla birlikte satırların sırası
 * (Örgü tarzındaki 5'li renk düzeni) değişmez.
 */
export function useRowWindow(box: RefObject<HTMLElement | null>, count: number): RowWindow {
  const on = count > MIN;
  const [win, setWin] = useState({ from: 0, to: 2 * OVER, pitch: GUESS });
  // Liste kısaldıysa eski aralık dışarıda kalabilir; boyanmadan önce aşağıda yeniden hesaplanır
  const from = on && win.from < count ? win.from : 0;
  const to = on ? Math.min(count, Math.max(win.to, from + 2 * OVER)) : count;
  const cur = useRef({ from, to, pitch: win.pitch, count, on });
  cur.current = { from, to, pitch: win.pitch, count, on };

  const update = useRef(() => {
    const c = cur.current;
    const el = box.current;
    if (!c.on || !el) return;
    const rows = rowsOf(el);
    const z = zoomOf(el);
    const px = pitchOf(rows);
    if (!px) return; // gizli
    const pitch = px / z;
    const y0 = rows[0].getBoundingClientRect().top - c.from * c.pitch * z;
    const a = Math.max(0, Math.min(c.count - 1, Math.floor(-y0 / px)));
    const b = Math.max(a + 1, Math.min(c.count, Math.ceil((window.innerHeight - y0) / px)));
    const same = Math.abs(pitch - c.pitch) < 0.05;
    // Kenara yarım pay kalana kadar aynı satırlar kalsın: her kaydırma adımında yeniden çizilmez
    if (same && c.from <= Math.max(0, a - OVER / 2) && c.to >= Math.min(c.count, b + OVER / 2)) return;
    const start = a - OVER;
    setWin({ from: start > 0 ? Math.floor(start / 5) * 5 + 1 : 0, to: b + OVER, pitch: same ? c.pitch : pitch });
  }).current;

  useLayoutEffect(update, [count, on, win]);
  useEffect(() => {
    if (!on) return;
    const el = box.current;
    // Kaydırma olayı kabarcıklanmaz ama yakalanır: liste hangi kutunun içinde kayarsa kaysın duyulur
    window.addEventListener("scroll", update, { capture: true, passive: true });
    window.addEventListener("resize", update);
    // Satır boyu (tarz, ölçek) ya da üstteki bölümler değişince
    const ro = new ResizeObserver(update);
    if (el) ro.observe(el);
    if (el?.parentElement) ro.observe(el.parentElement);
    return () => {
      window.removeEventListener("scroll", update, { capture: true });
      window.removeEventListener("resize", update);
      ro.disconnect();
    };
  }, [on]);

  return { from, to, top: from * win.pitch, bottom: (count - to) * win.pitch };
}

/** Satır çizilmemiş olsa da görünür yere kaydırır (klavyeyle gezinme). */
export function showRow(box: HTMLElement, w: RowWindow, i: number) {
  const row = box.querySelector<HTMLElement>(`:scope > [data-row="${i}"]`);
  if (row) return row.scrollIntoView({ block: "nearest" });
  // Önce hesaplanan yerine git; satır çizilince tam yerine otur
  const first = rowsOf(box)[0];
  let s: HTMLElement | null = box;
  while (s && !(s.scrollHeight > s.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
  if (!first || !s) return;
  const px = pitchOf(rowsOf(box));
  // Üstte kaldıysa üst kenara, altta kaldıysa alt kenara (scrollIntoView "nearest" gibi)
  const d = first.getBoundingClientRect().top + (i - w.from) * px - s.getBoundingClientRect().top;
  s.scrollTop += (d < 0 ? d : d + px) / zoomOf(box) - (d < 0 ? 0 : s.clientHeight);
  requestAnimationFrame(() => requestAnimationFrame(() => box.querySelector(`:scope > [data-row="${i}"]`)?.scrollIntoView({ block: "nearest" })));
}
