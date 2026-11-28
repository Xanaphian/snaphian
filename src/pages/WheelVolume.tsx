// Çark: ses kontrolü seçenekleri (?vol=1..5 önizleme). 0 = Hi-Fi Raf döner düğmesi.
import { useRef } from "preact/hooks";
import { VolumeKnob } from "../components/VolumeKnob";
import { Icon } from "../components/Icon";
import { setVolume } from "../lib/player";

const clamp = (v: number) => Math.round(Math.max(0, Math.min(100, v)));

/** Sürükleyerek ses ayarı: yatay (x) ya da dikey (y) */
function useDrag(vol: number, axis: "x" | "y", el: () => HTMLElement | null, absolute: boolean) {
  const st = useRef<{ y: number; x: number; v: number } | null>(null);
  const fromPoint = (e: PointerEvent) => {
    const r = el()?.getBoundingClientRect();
    if (!r) return vol;
    return axis === "x" ? ((e.clientX - r.left) / r.width) * 100 : ((r.bottom - e.clientY) / r.height) * 100;
  };
  return (e: PointerEvent) => {
    const t = e.currentTarget as HTMLElement;
    t.setPointerCapture(e.pointerId);
    st.current = { x: e.clientX, y: e.clientY, v: vol };
    if (absolute) setVolume(clamp(fromPoint(e)));
    const move = (ev: PointerEvent) => {
      const s = st.current;
      if (!s) return;
      if (absolute) setVolume(clamp(fromPoint(ev)));
      else setVolume(clamp(s.v + (axis === "y" ? s.y - ev.clientY : ev.clientX - s.x) * 0.7));
    };
    const up = () => {
      st.current = null;
      t.removeEventListener("pointermove", move);
      t.removeEventListener("pointerup", up);
    };
    t.addEventListener("pointermove", move);
    t.addEventListener("pointerup", up);
  };
}

const onWheel = (vol: number) => (e: WheelEvent) => {
  e.preventDefault();
  e.stopPropagation();
  setVolume(clamp(vol + (e.deltaY < 0 ? 3 : -3)));
};

export function WheelVolume({ v, vol }: { v: number; vol: number }) {
  const bar = useRef<HTMLDivElement>(null);
  const dragBar = useDrag(vol, "x", () => bar.current, true);
  const dragThumb = useDrag(vol, "y", () => null, false);

  switch (v) {
    case 1: // Küçük, renksiz döner düğme
      return (
        <div class="wh-volrow wv1">
          <VolumeKnob vol={vol} size={50} ring />
        </div>
      );
    case 2: // İnce çubuk
      return (
        <div class="wh-volrow wv2" onWheel={onWheel(vol)}>
          <button class="wv-ic" onClick={() => setVolume(clamp(vol - 5))} title="Sesi kıs">
            <Icon name="minus" size={10} />
          </button>
          <div class="wv-track" ref={bar} onPointerDown={dragBar} role="slider" aria-label="Ses" aria-valuenow={vol} title={`Ses ${vol}`}>
            <span class="wv-fill" style={{ width: `${vol}%` }} />
            <span class="wv-dot" style={{ left: `${vol}%` }} />
          </div>
          <button class="wv-ic" onClick={() => setVolume(clamp(vol + 5))} title="Sesi aç">
            <Icon name="plus" size={10} />
          </button>
        </div>
      );
    case 3: // Gövdenin yanında tırtıllı teker
      return (
        <div class="wv3-side" onWheel={onWheel(vol)}>
          <span class="wv3-pm">+</span>
          <div class="wv3-thumb" onPointerDown={dragThumb} role="slider" aria-label="Ses" aria-valuenow={vol} title={`Ses ${vol} · yukarı/aşağı sürükle`} style={{ backgroundPositionY: `${-vol * 1.6}px` }} />
          <span class="wv3-pm">−</span>
          <span class="wv3-n">{vol}</span>
        </div>
      );
    case 4: {
      // Nokta sırası
      const dots = 12;
      const lit = Math.round((vol / 100) * dots);
      return (
        <div class="wh-volrow wv4" onWheel={onWheel(vol)} title={`Ses ${vol}`}>
          <Icon name={vol ? "volume" : "mute"} size={12} />
          <div class="wv4-dots">
            {Array.from({ length: dots }, (_, i) => (
              <button key={i} class={i < lit ? "on" : ""} onClick={() => setVolume(clamp(((i + 1) / dots) * 100))} aria-label={`Ses ${Math.round(((i + 1) / dots) * 100)}`} />
            ))}
          </div>
        </div>
      );
    }
    case 5: // Sadece rakam: tekerlekle çevir, sürükle
      return (
        <div class="wh-volrow wv5" onWheel={onWheel(vol)}>
          <div class="wv5-box" onPointerDown={dragThumb} title="Ses · yukarı/aşağı sürükle ya da tekerlekle çevir" role="slider" aria-label="Ses" aria-valuenow={vol}>
            <Icon name={vol ? "volume" : "mute"} size={11} />
            <span>{String(vol).padStart(2, "0")}</span>
            <i style={{ width: `${vol}%` }} />
          </div>
        </div>
      );
    default:
      return (
        <div class="wh-volrow">
          <VolumeKnob vol={vol} size={78} ring />
        </div>
      );
  }
}
