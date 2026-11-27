// Hi-fi parçaları: döner düğme, bant sayacı, pikap, büyük kaset, LED'li tuş.
import { useEffect, useRef, useState } from "preact/hooks";
import { Cover } from "./common";

/** Döner düğme. Sürükle (yukarı/aşağı), tekerlek ya da ok tuşlarıyla çevrilir. value 0..1 */
export function Knob({
  value,
  onChange,
  label,
  display,
  size = 64,
  disabled = false,
  title,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  display?: string;
  size?: number;
  disabled?: boolean;
  title?: string;
}) {
  const start = useRef<{ y: number; v: number } | null>(null);
  const set = (v: number) => !disabled && onChange(Math.max(0, Math.min(1, v)));
  const angle = -135 + value * 270;
  const ticks = Array.from({ length: 11 }, (_, i) => -135 + i * 27);
  return (
    <div class={`knob ${disabled ? "off" : ""}`} title={title}>
      <div
        class="knob-dial"
        style={{ width: `${size}px`, height: `${size}px` }}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
        onPointerDown={(e) => {
          if (disabled) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          start.current = { y: e.clientY, v: value };
        }}
        onPointerMove={(e) => {
          if (!start.current) return;
          set(start.current.v + (start.current.y - e.clientY) / 160);
        }}
        onPointerUp={() => (start.current = null)}
        onPointerCancel={() => (start.current = null)}
        onWheel={(e) => {
          e.preventDefault();
          set(value + (e.deltaY < 0 ? 0.05 : -0.05));
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowRight") {
            e.preventDefault();
            e.stopPropagation();
            set(value + 0.05);
          } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
            e.preventDefault();
            e.stopPropagation();
            set(value - 0.05);
          }
        }}
      >
        <svg viewBox="0 0 100 100" aria-hidden="true">
          {ticks.map((a, i) => (
            <line
              key={i}
              x1="50"
              y1="3"
              x2="50"
              y2={i % 5 === 0 ? "11" : "8"}
              class={`knob-tick ${a <= angle + 0.1 ? "lit" : ""}`}
              transform={`rotate(${a} 50 50)`}
            />
          ))}
        </svg>
        <div class="knob-cap" style={{ transform: `rotate(${angle}deg)` }}>
          <span class="knob-mark" />
        </div>
      </div>
      <div class="knob-label">{label}</div>
      {display !== undefined ? <div class="knob-val lcd">{display}</div> : null}
    </div>
  );
}

/** Mekanik bant sayacı: rakamlar tambur gibi döner. */
export function TapeCounter({ value, digits = 4 }: { value: number; digits?: number }) {
  const v = Math.max(0, Math.floor(value)) % Math.pow(10, digits);
  const str = String(v).padStart(digits, "0");
  return (
    <div class="counter" aria-label={`Sayaç ${str}`}>
      {str.split("").map((d, i) => (
        <span class="counter-digit" key={i}>
          <span class="counter-strip" style={{ transform: `translateY(${-Number(d) * 10}%)` }}>
            {"0123456789".split("").map((n) => (
              <span key={n}>{n}</span>
            ))}
          </span>
        </span>
      ))}
    </div>
  );
}

/** Pikap: plak döner, kol çalarken plağın üstüne iner. Ortadaki etiket kapak resmidir. */
export function Turntable({ cover, playing, label }: { cover?: string; playing: boolean; label: string }) {
  return (
    <div class={`turntable ${playing ? "on" : ""}`} aria-hidden="true">
      <div class="tt-plinth">
        <div class="tt-platter">
          <div class="tt-record">
            <div class="tt-label">
              <Cover src={cover} size="100%" round label={label} />
            </div>
            <span class="tt-spindle" />
          </div>
        </div>
        <div class="tt-arm">
          <span class="tt-arm-base" />
          <span class="tt-arm-rod" />
          <span class="tt-arm-head" />
        </div>
        <span class="tt-led" />
        <span class="tt-speed">33⅓</span>
      </div>
    </div>
  );
}

/** Büyük kaset: makaralardaki bant miktarı ilerlemeye göre değişir. */
export function BigCassette({ title, sub, progress, playing, color }: { title: string; sub?: string; progress: number; playing: boolean; color?: string }) {
  const p = Math.max(0, Math.min(1, progress || 0));
  // Bant yarıçapı: sol makara boşalır, sağ makara dolar.
  const left = 30 + (1 - p) * 26;
  const right = 30 + p * 26;
  return (
    <div class={`big-cassette ${playing ? "on" : ""}`} style={{ "--tape": color ?? "var(--accent)" } as any} aria-hidden="true">
      <div class="bc-label">
        <div class="bc-stripe" />
        <div class="bc-title">{title}</div>
        {sub ? <div class="bc-sub">{sub}</div> : null}
        <div class="bc-side">A</div>
      </div>
      <div class="bc-window">
        <div class="bc-reel-slot">
          <span class="bc-tape" style={{ width: `${left}%`, height: `${left}%` }} />
          <span class="bc-reel" />
        </div>
        <div class="bc-reel-slot">
          <span class="bc-tape" style={{ width: `${right}%`, height: `${right}%` }} />
          <span class="bc-reel" />
        </div>
      </div>
      <div class="bc-bottom">
        <span class="bc-hole" />
        <span class="bc-hole" />
        <span class="bc-hole sq" />
        <span class="bc-hole sq" />
      </div>
    </div>
  );
}

/** Üstünde LED olan basmalı tuş. */
export function LedButton({ on, label, onClick, title, disabled }: { on: boolean; label: string; onClick: () => void; title?: string; disabled?: boolean }) {
  return (
    <button class={`led-btn ${on ? "on" : ""}`} onClick={onClick} title={title} disabled={disabled}>
      <span class="led" />
      <span>{label}</span>
    </button>
  );
}

/** Saniyede birkaç kez yenilenen konum (çok sık render etmemek için). */
export function useTicker(fn: () => number, ms = 250): number {
  const [v, setV] = useState(fn);
  useEffect(() => {
    const t = setInterval(() => setV(fn()), ms);
    return () => clearInterval(t);
  }, []);
  return v;
}
