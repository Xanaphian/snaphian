// Çark: ses düğmesi tasarımları (?vol=1..10 önizleme). 0 = Hi-Fi Raf döner düğmesi.
import { useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { VolumeKnob } from "../components/VolumeKnob";
import { setVolume } from "../lib/player";

const clamp = (v: number) => Math.round(Math.max(0, Math.min(100, v)));
const START = -135;
const SWEEP = 270;
const ang = (v: number) => START + (SWEEP * v) / 100;
const pt = (r: number, a: number): [number, number] => [50 + r * Math.sin((a * Math.PI) / 180), 50 - r * Math.cos((a * Math.PI) / 180)];
function arc(r: number, a0: number, a1: number) {
  if (a1 - a0 < 0.5) a1 = a0 + 0.5;
  const [x0, y0] = pt(r, a0);
  const [x1, y1] = pt(r, a1);
  return `M ${x0} ${y0} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}

/** Sürükle (yukarı/sağa = artır), tekerlekle çevir, tıkla = sessiz/geri aç */
function Knob({ vol, size, cls, children, label = true }: { vol: number; size: number; cls: string; children: ComponentChildren; label?: boolean }) {
  const [before, setBefore] = useState(70);
  const drag = useRef<{ x: number; y: number; v: number; moved: boolean } | null>(null);
  const toggle = () => {
    if (vol) {
      setBefore(vol);
      setVolume(0);
    } else setVolume(before || 50);
  };
  return (
    <div class="wk-wrap">
      <div
        class={`wk ${cls}`}
        style={{ width: `${size}px`, height: `${size}px`, "--rot": `${ang(vol)}deg` }}
        role="slider"
        aria-label="Ses"
        aria-valuenow={vol}
        tabIndex={0}
        title={`Ses ${vol} · sürükle ya da tekerlekle çevir, tıkla: ${vol ? "sessiz" : "sesi aç"}`}
        onWheel={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setVolume(clamp(vol + (e.deltaY < 0 ? 3 : -3)));
        }}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey) return;
          if (e.key === "ArrowRight" || e.key === "ArrowUp") (e.preventDefault(), e.stopPropagation(), setVolume(clamp(vol + 5)));
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") (e.preventDefault(), e.stopPropagation(), setVolume(clamp(vol - 5)));
        }}
        onPointerDown={(e) => {
          const el = e.currentTarget as HTMLElement;
          el.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, v: vol, moved: false };
          const move = (ev: PointerEvent) => {
            const d = drag.current;
            if (!d) return;
            const delta = ev.clientX - d.x - (ev.clientY - d.y);
            if (Math.abs(delta) > 3) d.moved = true;
            if (d.moved) setVolume(clamp(d.v + delta * 0.6));
          };
          const end = () => {
            el.removeEventListener("pointermove", move);
            el.removeEventListener("pointerup", up);
            el.removeEventListener("pointercancel", end);
            el.removeEventListener("lostpointercapture", end);
            drag.current = null;
          };
          const up = () => {
            if (drag.current && !drag.current.moved) toggle();
            end();
          };
          el.addEventListener("pointermove", move);
          el.addEventListener("pointerup", up);
          el.addEventListener("pointercancel", end);
          el.addEventListener("lostpointercapture", end);
        }}
      >
        {children}
      </div>
      {label ? <span class="wk-pct">{vol}%</span> : null}
    </div>
  );
}

function Ticks({ n, r1, r2, vol, cls = "" }: { n: number; r1: number; r2: number; vol: number; cls?: string }) {
  const lit = Math.round((vol / 100) * (n - 1));
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const a = START + (SWEEP * i) / (n - 1);
        const [x1, y1] = pt(r1, a);
        const [x2, y2] = pt(r2, a);
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} class={`wk-t ${cls} ${i <= lit && vol > 0 ? "on" : ""}`} />;
      })}
    </>
  );
}

/** Metal düğme gövdesi (çapı yüzde) */
const Body = ({ d, cls = "" }: { d: number; cls?: string }) => <span class={`wk-body ${cls}`} style={{ width: `${d}%`, height: `${d}%` }} />;

export function WheelVolume({ v, vol }: { v: number; vol: number }) {
  const a = ang(vol);
  let el: ComponentChildren;
  switch (v) {
    case 1: // Renk uyumlu LED halka
      el = (
        <Knob vol={vol} size={74} cls="k1">
          <svg viewBox="0 0 100 100">
            <Ticks n={31} r1={48} r2={41} vol={vol} />
          </svg>
          <Body d={62} />
        </Knob>
      );
      break;
    case 2: // Gövdeye gömülü, ince yay
      el = (
        <Knob vol={vol} size={74} cls="k2">
          <svg viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="47" class="wk-well" />
            <path d={arc(42, START, START + SWEEP)} class="wk-track" />
            <path d={arc(42, START, a)} class="wk-fill" />
          </svg>
          <Body d={64} />
        </Knob>
      );
      break;
    case 3: // Kalın yay, gövde renginde kapak
      el = (
        <Knob vol={vol} size={74} cls="k3">
          <svg viewBox="0 0 100 100">
            <path d={arc(44, START, START + SWEEP)} class="wk-track" />
            <path d={arc(44, START, a)} class="wk-fill" />
          </svg>
          <Body d={60} cls="cap" />
        </Knob>
      );
      break;
    case 4: {
      // Nokta halka
      const n = 17;
      const lit = Math.round((vol / 100) * (n - 1));
      el = (
        <Knob vol={vol} size={74} cls="k4">
          <svg viewBox="0 0 100 100">
            {Array.from({ length: n }, (_, i) => {
              const [x, y] = pt(45, START + (SWEEP * i) / (n - 1));
              return <circle key={i} cx={x} cy={y} r={2.6} class={`wk-dot ${i <= lit && vol > 0 ? "on" : ""}`} />;
            })}
          </svg>
          <Body d={66} />
        </Knob>
      );
      break;
    }
    case 5: // Tırtıllı kenar, halkasız
      el = (
        <Knob vol={vol} size={66} cls="k5">
          <Body d={100} cls="knurl" />
          <Body d={72} />
        </Knob>
      );
      break;
    case 6: // VFD halka
      el = (
        <Knob vol={vol} size={76} cls="k6">
          <svg viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="49" class="wk-vfdbg" />
            {Array.from({ length: 24 }, (_, i) => {
              const s = START + (SWEEP * i) / 24 + 1.5;
              const e = START + (SWEEP * (i + 1)) / 24 - 1.5;
              return <path key={i} d={arc(43, s, e)} class={`wk-seg ${(i + 0.5) / 24 <= vol / 100 ? "on" : ""}`} />;
            })}
          </svg>
          <Body d={64} />
        </Knob>
      );
      break;
    case 7: // Krom halka, renkli kapak
      el = (
        <Knob vol={vol} size={74} cls="k7">
          <svg viewBox="0 0 100 100">
            <path d={arc(47, START, a)} class="wk-fill thin" />
          </svg>
          <Body d={84} cls="chrome" />
          <Body d={64} cls="tint" />
        </Knob>
      );
      break;
    case 8: // Düz, çarkla aynı renk
      el = (
        <Knob vol={vol} size={70} cls="k8">
          <svg viewBox="0 0 100 100">
            <path d={arc(46, START, START + SWEEP)} class="wk-track thin" />
            <path d={arc(46, START, a)} class="wk-fill thin" />
          </svg>
          <Body d={74} cls="flat" />
        </Knob>
      );
      break;
    case 9: // Rakamlı kadran
      el = (
        <Knob vol={vol} size={80} cls="k9">
          <svg viewBox="0 0 100 100">
            {Array.from({ length: 11 }, (_, i) => {
              const [x, y] = pt(43, START + (SWEEP * i) / 10);
              return (
                <text key={i} x={x} y={y} class={`wk-num ${i * 10 <= vol && vol > 0 ? "on" : ""}`}>
                  {i}
                </text>
              );
            })}
          </svg>
          <Body d={58} />
        </Knob>
      );
      break;
    case 10: // Küçük düğme + ekran
      return (
        <div class="wh-volrow wv10">
          <Knob vol={vol} size={48} cls="k10" label={false}>
            <svg viewBox="0 0 100 100">
              <Ticks n={21} r1={48} r2={40} vol={vol} />
            </svg>
            <Body d={66} />
          </Knob>
          <div class="wk-lcd">
            <span>SES</span>
            <b>{String(vol).padStart(2, "0")}</b>
            <i>
              <u style={{ width: `${vol}%` }} />
            </i>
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
  return <div class="wh-volrow wk-row">{el}</div>;
}
