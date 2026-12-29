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

/**
 * Kapağın yanındaki söz sütunu. Çalan satır dikeyde ortaya kayar; geçenler yukarıda, gelenler aşağıda
 * söner. Sütun tutulup kapağın öbür yanına sürüklenebilir (bırakınca yer değiştirir); bir satıra
 * sürüklemeden tıklanırsa şarkı o satırın başına atlar.
 */
export function LyricColumn({ lines, idx, side, onSide }: { lines: LyricLine[]; idx: number; side: "left" | "right"; onSide: (s: "left" | "right") => void }) {
  const box = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x0: number; dx: number } | null>(null);
  const focus = Math.max(0, idx);

  // Çalan satırı ortala. Satır yükseklikleri (sarma, büyüme) farklı olduğu için ölçülür.
  const place = () => {
    const b = box.current;
    const tr = track.current;
    const f = tr?.querySelector<HTMLElement>(`[data-i="${focus}"]`);
    if (!b || !tr || !f) return;
    const y = b.clientHeight / 2 - (f.offsetTop + f.offsetHeight / 2);
    tr.style.transform = `translateY(${Math.round(y)}px)`;
  };
  useLayoutEffect(place, [focus, lines, side]);
  useEffect(() => {
    const ro = new ResizeObserver(place);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [focus, lines, side]);

  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ x0: e.clientX, dx: 0 });
  };
  const move = (e: PointerEvent) => drag && setDrag({ ...drag, dx: e.clientX - drag.x0 });
  const up = (e: PointerEvent) => {
    if (!drag) return;
    setDrag(null);
    // Kıpırdamadan bırakıldıysa tıklamadır: altındaki satıra atla. İşaretçi kutuya bağlı olduğundan
    // hedef satır konumdan bulunur.
    if (Math.abs(e.clientX - drag.x0) < 6) {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(".lsn-l");
      const line = el && box.current?.contains(el) ? lines[Number(el.dataset.i)] : undefined;
      if (line) seek(line.ms);
      return;
    }
    // Ekranın ortasını geçtiyse öbür yana geç
    const mid = window.innerWidth / 2;
    if (side === "right" && e.clientX < mid && drag.dx < -40) onSide("left");
    else if (side === "left" && e.clientX > mid && drag.dx > 40) onSide("right");
  };

  return (
    <div
      class={`lsn-lyr ${drag ? "dragging" : ""}`}
      ref={box}
      style={drag ? { transform: `translateX(${drag.dx}px)` } : undefined}
      title="Satıra tıkla, oraya atla · sürükle, sözleri kapağın öbür yanına taşı"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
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
