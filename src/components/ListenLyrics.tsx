// Dinleme modunda kapağın iki yanında akan sözler. Satırlar sırayla sola ve sağa düşer (düet gibi):
// çalan satır kendi tarafında büyür, söylenen harfte parlayıp hafifçe kalkarak dolar ve şarkının sesine göre titrer; öbür taraf
// sıradaki satırı soluk gösterir. Renk kapaktan alınır.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { RefObject } from "preact";
import { getLyrics, type LyricLine, type Lyrics } from "../lib/lyrics";
import { seek, useNow } from "../lib/player";
import { settings } from "../lib/settings";
import { coverColor } from "../lib/stdBg";
import { LyricWords } from "./FlowLyrics";
import { energy, startEnergyLoop } from "./Visualizer";

/** Çalan şarkının sözleri: undefined = aranıyor, null = yok. */
export function useNowLyrics(): Lyrics | null | undefined {
  const now = useNow();
  const [lyr, setLyr] = useState<Lyrics | null | undefined>(undefined);
  useEffect(() => {
    setLyr(undefined);
    if (!now.item) return;
    let alive = true;
    getLyrics(now.item.name, now.item.artists[0]?.name ?? "", now.item.album?.name ?? "", now.item.durationMs).then((l) => alive && setLyr(l));
    return () => {
      alive = false;
    };
  }, [now.item?.uri, now.item?.name, now.item?.artists[0]?.name]);
  return lyr;
}

/** Kapağın canlı rengi (koyu zeminde okunur); bulunamazsa beyaz. */
export function useCoverAccent(cover: string): string {
  const [acc, setAcc] = useState("#ffffff");
  useEffect(() => {
    if (!cover) return setAcc("#ffffff");
    let alive = true;
    coverColor(cover).then((c) => alive && setAcc(c ?? "#ffffff"));
    return () => {
      alive = false;
    };
  }, [cover]);
  return acc;
}

const moving = () => settings.get().motion && settings.get().perf !== "eco";

/**
 * Ses seviyesini CSS değişkenlerine yazar: --lv (0..1, şarkının kendi en yükseğine göre),
 * --kick (bas vuruşu, çabuk söner), --jx/--jy (vuruşta küçük sarsıntı, px).
 * Her karede bileşen yeniden çizilmez; değerler doğrudan öğenin stiline gider.
 */
export function useLoudness(el: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const box = el.current;
    if (!box || !on) return;
    startEnergyLoop();
    let raf = 0;
    let timer: number | undefined;
    let last = 0;
    let peak = 0.15;
    let lv = 0;
    let bassAvg = 0;
    let kick = 0;
    const put = (k: string, v: number) => box.style.setProperty(k, v.toFixed(3));
    const tick = (t: number) => {
      if (!moving()) {
        // hareket kapalıyken sabit dur; ayar yeniden açılırsa devam et
        put("--lv", 0);
        put("--kick", 0);
        put("--jx", 0);
        put("--jy", 0);
        timer = window.setTimeout(() => tick(performance.now()), 1000);
        return;
      }
      raf = requestAnimationFrame(tick);
      if (t - last < (settings.get().perf === "full" ? 0 : 31)) return;
      last = t;
      const level = energy.level;
      const bass = energy.bass;
      // Şarkının en yükseğini izle: sessiz kayıtlar da yüksek kayıtlar da aynı ölçekte oynasın
      peak = Math.max(level, peak * 0.996, 0.06);
      const target = Math.min(1, Math.pow(level / peak, 1.6));
      lv += (target - lv) * (target > lv ? 0.55 : 0.18);
      bassAvg = bassAvg * 0.92 + bass * 0.08;
      kick = Math.max(Math.min(1, Math.max(0, bass - bassAvg) * 7), kick * 0.8);
      put("--lv", lv);
      put("--kick", kick);
      put("--jx", (Math.random() - 0.5) * 2 * kick);
      put("--jy", (Math.random() - 0.5) * 2 * kick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      ["--lv", "--kick", "--jx", "--jy"].forEach((k) => box.style.removeProperty(k));
    };
  }, [on]);
}

const GLIDE = { duration: 650, easing: "cubic-bezier(0.3, 0.7, 0.15, 1)" };

/** Öğeyi `dx` px uzaktan şimdiki yerine kaydırır. `translate` kullanılır: sesle oynayan `transform` bozulmaz. */
function glide(el: HTMLElement, dx: number) {
  if (Math.abs(dx) < 1 || !settings.get().motion) return;
  el.animate([{ translate: `${dx}px 0` }, { translate: "0 0" }], { ...GLIDE, id: "lsn-glide" });
}
const stopGlide = (el: HTMLElement) => el.getAnimations().forEach((a) => a.id === "lsn-glide" && a.cancel());

/**
 * Sözler ile kapak yer değiştirirken ikisi de ışınlanmadan kayar. Dönen işlev, taraf değişmeden hemen önce
 * çağrılır ve öğelerin ekrandaki yerini saklar; yeni düzen çizilince her öğe eski yerinden yenisine akar.
 * Hizalama da sağdan sola döndüğü için görünen kelimeler sütunun içinde ayrıca kaydırılır.
 */
export function useSideGlide(stage: RefObject<HTMLElement | null>, side: "left" | "right"): () => void {
  const from = useRef<{ el: HTMLElement; x: number; col: boolean }[] | null>(null);
  const parts = () => {
    const col = stage.current?.querySelector<HTMLElement>(".lsn-col");
    const lyr = stage.current?.querySelector<HTMLElement>(".lsn-lyr");
    return col && lyr ? { col, lyr } : null;
  };
  useLayoutEffect(() => {
    const old = from.current;
    from.current = null;
    const p = parts();
    if (!old || !p) return;
    old.forEach((o) => stopGlide(o.el));
    // Önce hepsi ölçülür, sonra oynatılır
    const base = p.lyr.getBoundingClientRect().left;
    const moves = old.map((o) => {
      const line = o.col ? null : o.el.closest<HTMLElement>(".lsn-l");
      const scale = line ? line.getBoundingClientRect().width / line.offsetWidth || 1 : 1;
      return (o.x - (o.el.getBoundingClientRect().left - (o.col ? 0 : base))) / scale;
    });
    old.forEach((o, i) => glide(o.el, moves[i]));
  }, [side]);
  return () => {
    const p = parts();
    if (!p) return;
    const box = p.lyr.getBoundingClientRect();
    from.current = [p.col, p.lyr].map((el) => ({ el, x: el.getBoundingClientRect().left, col: true }));
    p.lyr.querySelectorAll<HTMLElement>(".lsn-l").forEach((line) => {
      const r = line.getBoundingClientRect();
      if (r.bottom < box.top || r.top > box.bottom) return;
      line.querySelectorAll<HTMLElement>(".kw").forEach((el) => from.current!.push({ el, x: el.getBoundingClientRect().left - box.left, col: false }));
    });
  };
}

/** Tekerlekle gezinirken son hareketten bu kadar sonra çalan satıra dönülür. */
const BROWSE_MS = 4000;

/**
 * Kapağın yanındaki söz sütunu. Çalan satır dikeyde ortaya kayar; geçenler yukarıda, gelenler aşağıda
 * söner. Tekerlekle sözlerde gezilir, bir süre dokunulmazsa çalan satıra geri dönülür. Sütun tutulup kapağın öbür yanına sürüklenebilir (bırakınca yer değiştirir); bir satıra
 * sürüklemeden tıklanırsa şarkı o satırın başına atlar.
 */
export function LyricColumn({ lines, idx, side, onSide }: { lines: LyricLine[]; idx: number; side: "left" | "right"; onSide: (s: "left" | "right") => void }) {
  const box = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x0: number; base: number; dx: number } | null>(null);
  const [browse, setBrowse] = useState(false);
  const scrollY = useRef<number | null>(null); // gezinirken şeridin yeri; null: çalan satır izlenir
  const browseT = useRef<number | undefined>(undefined);
  const focus = Math.max(0, idx);

  // Çalan satırı ortala. Satır yükseklikleri (sarma, büyüme) farklı olduğu için ölçülür.
  const place = () => {
    if (scrollY.current !== null) return;
    const b = box.current;
    const tr = track.current;
    const f = tr?.querySelector<HTMLElement>(`[data-i="${focus}"]`);
    if (!b || !tr || !f) return;
    const y = b.clientHeight / 2 - (f.offsetTop + f.offsetHeight / 2);
    tr.style.transform = `translateY(${Math.round(y)}px)`;
  };
  const follow = () => {
    clearTimeout(browseT.current);
    scrollY.current = null;
    setBrowse(false);
  };
  useLayoutEffect(place, [focus, lines, side, browse]);
  // Şarkı değişince gezinme biter
  useEffect(() => follow, [lines]);

  const wheel = (e: WheelEvent) => {
    const b = box.current;
    const tr = track.current;
    const first = tr?.firstElementChild as HTMLElement | null | undefined;
    const last = tr?.lastElementChild as HTMLElement | null | undefined;
    if (!b || !tr || !first || !last || !e.deltaY || e.ctrlKey) return;
    const step = e.deltaMode === 1 ? e.deltaY * 34 : e.deltaMode === 2 ? e.deltaY * b.clientHeight : e.deltaY;
    const at = scrollY.current ?? (parseFloat(tr.style.transform.slice("translateY(".length)) || 0);
    const center = (l: HTMLElement) => b.clientHeight / 2 - (l.offsetTop + l.offsetHeight / 2);
    scrollY.current = Math.max(center(last), Math.min(center(first), at - step));
    tr.style.transform = `translateY(${Math.round(scrollY.current)}px)`;
    setBrowse(true);
    clearTimeout(browseT.current);
    browseT.current = window.setTimeout(follow, BROWSE_MS);
  };
  useEffect(() => {
    const ro = new ResizeObserver(place);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [focus, lines, side]);

  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const b = e.currentTarget as HTMLElement;
    b.setPointerCapture(e.pointerId);
    // Hâlâ kayarken tutulduysa olduğu yerden sürüklenir
    const base = parseFloat(getComputedStyle(b).translate) || 0;
    stopGlide(b);
    setDrag({ x0: e.clientX, base, dx: base });
  };
  const move = (e: PointerEvent) => drag && setDrag({ ...drag, dx: drag.base + e.clientX - drag.x0 });
  /** Sütunu bırakıldığı yerden kendi yerine kaydırır. */
  const release = () => {
    if (drag && box.current) glide(box.current, drag.dx);
    setDrag(null);
  };
  const up = (e: PointerEvent) => {
    if (!drag) return;
    const moved = e.clientX - drag.x0;
    // Kıpırdamadan bırakıldıysa tıklamadır: altındaki satıra atla. İşaretçi kutuya bağlı olduğundan
    // hedef satır konumdan bulunur.
    if (Math.abs(moved) < 6) {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(".lsn-l");
      const line = el && box.current?.contains(el) ? lines[Number(el.dataset.i)] : undefined;
      release();
      if (line) {
        seek(line.ms);
        follow();
      }
      return;
    }
    // Ekranın ortasını geçtiyse öbür yana geç
    const mid = window.innerWidth / 2;
    const to = side === "right" && e.clientX < mid && moved < -40 ? "left" : side === "left" && e.clientX > mid && moved > 40 ? "right" : null;
    if (!to) return release();
    onSide(to); // şimdiki yeri ölçer; sürükleme kayması ondan sonra kalkar
    setDrag(null);
  };

  return (
    <div
      class={`lsn-lyr ${drag ? "dragging" : ""} ${browse ? "browsing" : ""}`}
      ref={box}
      style={drag ? { transform: `translateX(${drag.dx}px)` } : undefined}
      title="Satıra tıkla, oraya atla · tekerlekle gezin · sürükle, sözleri kapağın öbür yanına taşı"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={release}
      onWheel={wheel}
    >
      <div class="lsn-lyr-track" ref={track}>
        {lines.map((l, i) => (
          <div key={i} data-i={i} class={`lsn-l ${i === idx ? "cur" : i === idx + 1 ? "next" : i < focus ? "past" : "later"}`}>
            <LyricWords text={l.text} letters={Math.abs(i - focus) <= 1} />
          </div>
        ))}
      </div>
    </div>
  );
}
