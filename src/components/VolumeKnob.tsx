import { useState } from "preact/hooks";
import { setVolume } from "../lib/player";
import { startKnobDrag } from "../lib/knobDrag";

const TICKS_STD = 25;
const START = -135;
const SWEEP = 270;

/**
 * Hi-Fi Raf: büyük döner ses düğmesi. Sürükle (yukarı/sağa = artır), tekerlekle çevir,
 * tek tıkla sessize al / geri aç. Etrafındaki halkada sesle orantılı turuncu çentikler yanar.
 */
export function VolumeKnob({ vol, size = 104, ring = false }: { vol: number; size?: number; ring?: boolean }) {
  const [before, setBefore] = useState(70);
    const c = size / 2;
  const TICKS = ring ? 31 : TICKS_STD;
  const lit = Math.round((vol / 100) * (TICKS - 1));
  const angle = START + (SWEEP * vol) / 100;
  const ticks = Array.from({ length: TICKS }, (_, i) => {
    const a = ((START + (SWEEP * i) / (TICKS - 1)) * Math.PI) / 180;
    const r1 = c - 3;
    const r2 = c - (ring ? (i % 5 === 0 ? 13 : 9) : i % 6 === 0 ? 10 : 7);
    return (
      <line
        key={i}
        x1={c + r1 * Math.sin(a)}
        y1={c - r1 * Math.cos(a)}
        x2={c + r2 * Math.sin(a)}
        y2={c - r2 * Math.cos(a)}
        class={i <= lit && vol > 0 ? "on" : ""}
      />
    );
  });
  const toggleMute = () => {
    if (vol) {
      setBefore(vol);
      setVolume(0);
    } else setVolume(before || 50);
  };
  return (
    <div class={`vknob-wrap ${ring ? "ring" : ""}`} style={ring ? { "--vk": `${size}px` } : undefined}>
      {ring ? null : <span class="vk-cap">VOLUME</span>}
      <div
        class="vknob"
        role="slider"
        aria-label="Ses"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={vol}
        tabIndex={0}
        title={`Ses ${vol} · sürükle ya da tekerlekle çevir, tıkla: ${vol ? "sessiz" : "sesi aç"}`}
        onWheel={(e) => {
          e.preventDefault();
          setVolume(Math.max(0, Math.min(100, vol + (e.deltaY < 0 ? 3 : -3))));
        }}
        onKeyDown={(e) => {
          // Boşluk her yerde çal/duraklat: burada sessize almaz (ikisi birden olmasın). Ctrl+ok genel kısayol.
          if (e.ctrlKey || e.metaKey) return;
          if (e.key === "ArrowRight" || e.key === "ArrowUp") (e.preventDefault(), setVolume(Math.min(100, vol + 5)));
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") (e.preventDefault(), setVolume(Math.max(0, vol - 5)));
          if (e.key === "Enter") toggleMute();
        }}
        onPointerDown={(e) => startKnobDrag(e, vol, toggleMute)}
      >
        <svg class="vk-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          {ticks}
        </svg>
        <div class="vk-body">
          <span class="vk-mark" style={{ transform: `rotate(${angle}deg)` }} />
        </div>
      </div>
      <span class="vk-min">MIN</span>
      <span class="vk-max">MAX</span>
      {ring ? (
        <div class={`vk-pct ${vol ? "" : "mute"}`} aria-hidden="true">
          {vol ? (
            <>
              {vol}
              <small>%</small>
            </>
          ) : (
            "SESSİZ"
          )}
        </div>
      ) : (
        <div class={`vk-vfd ${vol ? "" : "mute"}`}>
          <b>{vol ? String(vol).padStart(2, "0") : "--"}</b>
          <small>{vol ? "%" : "SESSİZ"}</small>
        </div>
      )}
    </div>
  );
}
