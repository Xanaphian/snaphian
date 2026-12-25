// DJ görünümünün yapı taşları: çene, sürgü, tuş, döner düğme. Hepsi tasarım koordinatında
// (1220×672) yerleşir. Açıklayıcı mod açıkken her birinin altında ne işe yaradığı yazar.
import { useEffect, useRef, useState } from "preact/hooks";
import { createStore, useStore } from "../../lib/store";
import body from "../../assets/dj/body.webp";

export type Side = "below" | "above" | "left" | "right" | "inside";
export const W = 1220,
  H = 672;
export const JOG = { l: { x: 220, y: 350 }, r: { x: 1000, y: 350 }, r1: 125, cap: 57 };

const EXPLAIN_KEY = "naphian.djExplain";
function readExplain() {
  try {
    return localStorage.getItem(EXPLAIN_KEY) === "1";
  } catch {
    return false;
  }
}
/** Açıklayıcı mod: tuşların altında ne işe yaradıkları yazar. */
export const djUi = createStore<{ explain: boolean }>({ explain: readExplain() });
export function setExplain(on: boolean) {
  djUi.set({ explain: on });
  try {
    localStorage.setItem(EXPLAIN_KEY, on ? "1" : "0");
  } catch {}
}

const osdBus = { set: (_t: string) => {} };
export const osd = (t: string) => osdBus.set(t);
export function useOsd(): string {
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let t = 0;
    osdBus.set = (s) => {
      setMsg(s);
      clearTimeout(t);
      t = window.setTimeout(() => setMsg(""), 1400);
    };
    return () => clearTimeout(t);
  }, []);
  return msg;
}

/** Açıklama etiketi: kontrolün altında (ya da istenen yerde). */
function Tip({ x, y, text, side = "below" }: { x: number; y: number; text?: string; side?: Side }) {
  const on = useStore(djUi, (s) => s.explain);
  if (!on || !text) return null;
  return (
    <span class={`dj-tip dj-tip-${side}`} style={{ left: `${x}px`, top: `${y}px` }}>
      {text}
    </span>
  );
}

/** Bir öğenin ortasına göre imlecin açısı (derece). */
function angleOf(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect();
  return (Math.atan2(y - (r.top + r.height / 2), x - (r.left + r.width / 2)) * 180) / Math.PI;
}

export function Jog({ side, spin, cover, onTurn, onEnd, onCap, onWheel, title, tip }: { side: "l" | "r"; spin: boolean; cover?: string; onTurn: (deltaDeg: number, total: number) => void; onEnd?: (total: number) => void; onCap?: () => void; onWheel?: (dir: number) => void; title: string; tip?: string }) {
  const [drag, setDrag] = useState(0);
  const [touch, setTouch] = useState(false);
  const c = JOG[side];
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    if ((e.target as HTMLElement).closest(".dj-cap") && onCap) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    let last = angleOf(el, e.clientX, e.clientY);
    let total = 0;
    setTouch(true);
    const move = (ev: PointerEvent) => {
      const a = angleOf(el, ev.clientX, ev.clientY);
      let d = a - last;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      last = a;
      total += d;
      setDrag((v) => v + d);
      onTurn(d, total);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      setTouch(false);
      onEnd?.(total);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  return (
    <>
      <div
        class={`dj-jog dj-jog-${side} ${touch ? "touch" : ""}`}
        style={{ left: `${c.x - JOG.r1}px`, top: `${c.y - JOG.r1}px`, width: `${JOG.r1 * 2}px`, height: `${JOG.r1 * 2}px` }}
        onPointerDown={down}
        onWheel={(e) => {
          if (!onWheel) return;
          e.preventDefault();
          onWheel(e.deltaY > 0 ? 1 : -1);
          setDrag((v) => v + (e.deltaY > 0 ? 12 : -12));
        }}
        title={title}
      >
        <div class="dj-plat" style={{ transform: `rotate(${drag}deg)` }}>
          <div class={`dj-plat-in ${spin && !touch ? "spin" : ""}`}>
            <span class="dj-mark" />
            <button
              class="dj-cap"
              style={{ width: `${JOG.cap * 2}px`, height: `${JOG.cap * 2}px` }}
              onClick={(e) => {
                e.stopPropagation();
                onCap?.();
              }}
              tabIndex={-1}
            >
              {cover ? <img src={cover} alt="" draggable={false} /> : <span class="dj-cap-empty" />}
            </button>
          </div>
        </div>
      </div>
      <Tip x={c.x} y={c.y + JOG.cap + 8} text={tip} />
    </>
  );
}

/** Dikey ya da yatay sürgü: kapağı görselden kesilmiş parça. */
export function Fader({ x, y, len, horiz, value, cap, capW, capH, onChange, onEnd, title, tip, tipSide }: { x: number; y: number; len: number; horiz?: boolean; value: number; cap: string; capW: number; capH: number; onChange: (v: number) => void; onEnd?: (v: number) => void; title: string; tip?: string; tipSide?: Side }) {
  const ref = useRef<HTMLDivElement>(null);
  const valAt = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const v = horiz ? (e.clientX - r.left) / r.width : 1 - (e.clientY - r.top) / r.height;
    return Math.max(0, Math.min(1, v));
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let v = valAt(e);
    onChange(v);
    const move = (ev: PointerEvent) => onChange((v = valAt(ev)));
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      onEnd?.(v);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  const box = horiz ? { left: x, top: y - capH / 2, width: len, height: capH } : { left: x - capW / 2, top: y, width: capW, height: len };
  const pos = horiz ? { left: `${value * 100}%`, top: "50%" } : { top: `${(1 - value) * 100}%`, left: "50%" };
  const tp = horiz ? { x: x + len / 2, y: y + capH / 2 + 2 } : tipSide === "left" ? { x: x - capW / 2 - 3, y: y + len / 2 } : tipSide === "right" ? { x: x + capW / 2 + 3, y: y + len / 2 } : { x, y: y + len + 4 };
  return (
    <>
      <div class="dj-fader" style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }} onPointerDown={down} title={title}>
        <div class="dj-fader-track" ref={ref}>
          <img class="dj-fcap" src={cap} alt="" draggable={false} style={{ ...pos, width: `${capW}px`, height: `${capH}px` }} />
        </div>
      </div>
      <Tip x={tp.x} y={tp.y} text={tip} side={horiz ? "below" : tipSide ?? "below"} />
    </>
  );
}

export function Btn({ x, y, r, w, h, cls = "", title, tip, tipSide, on, onClick, onContext }: { x: number; y: number; r?: number; w?: number; h?: number; cls?: string; title: string; tip?: string; tipSide?: Side; on?: boolean; onClick: () => void; onContext?: () => void }) {
  const ww = r ? r * 2 : w!,
    hh = r ? r * 2 : h!;
  const tp = tipSide === "inside" ? { x, y } : tipSide === "above" ? { x, y: y - hh / 2 - 2 } : tipSide === "left" ? { x: x - ww / 2 - 3, y } : tipSide === "right" ? { x: x + ww / 2 + 3, y } : { x, y: y + hh / 2 + 2 };
  return (
    <>
      <button
        class={`dj-btn ${r ? "round" : ""} ${on ? "on" : ""} ${cls}`}
        style={{ left: `${x - ww / 2}px`, top: `${y - hh / 2}px`, width: `${ww}px`, height: `${hh}px` }}
        title={title}
        aria-label={title}
        onClick={onClick}
        onContextMenu={(e) => {
          if (!onContext) return;
          e.preventDefault();
          onContext();
        }}
        tabIndex={-1}
      />
      <Tip x={tp.x} y={tp.y} text={tip} side={tipSide} />
    </>
  );
}

/**
 * Döner düğme: görseldeki düğmenin kendisi (aynı görselden kesilip) döndürülür.
 * Yukarı/aşağı sürükle ya da tekerlekle çevir; çift tıklayınca başlangıç değerine döner.
 */
export function Knob({ x, y, r, label, value, onChange, show, def = 0, steps, tipSide }: { x: number; y: number; r: number; label: string; value: number; onChange: (v: number) => void; show?: (v: number) => string; def?: number; steps?: number; tipSide?: Side }) {
  const v = Math.max(0, Math.min(1, value));
  const q = (n: number) => {
    n = Math.max(0, Math.min(1, n));
    return steps ? Math.round(n * steps) / steps : n;
  };
  const say = (n: number) => osd(`${label}: ${show ? show(n) : `%${Math.round(n * 100)}`}`);
  const set = (n: number) => {
    n = q(n);
    onChange(n);
    say(n);
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const y0 = e.clientY,
      v0 = v;
    let last = v;
    const move = (ev: PointerEvent) => {
      const n = q(v0 + (y0 - ev.clientY) / 160);
      if (n === last) return;
      last = n;
      onChange(n);
      say(n);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  const tp = tipSide === "above" ? { x, y: y - r - 3 } : tipSide === "left" ? { x: x - r - 3, y } : tipSide === "right" ? { x: x + r + 3, y } : { x, y: y + r + 2 };
  return (
    <>
      <div
        class={`dj-knob ${Math.abs(v - def) > 0.01 ? "moved" : ""}`}
        role="slider"
        aria-label={label}
        aria-valuenow={Math.round(v * 100)}
        title={`${label}: ${show ? show(v) : `%${Math.round(v * 100)}`} · yukarı/aşağı sürükle ya da tekerlekle çevir · çift tık: sıfırla`}
        style={{ left: `${x - r}px`, top: `${y - r}px`, width: `${r * 2}px`, height: `${r * 2}px`, backgroundImage: `url(${body})`, backgroundSize: `${W}px ${H}px`, backgroundPosition: `${-(x - r)}px ${-(y - r)}px`, transform: `rotate(${(v - 0.5) * 270}deg)` }}
        onPointerDown={down}
        onWheel={(e) => {
          e.preventDefault();
          set(v + (e.deltaY < 0 ? 1 : -1) * (steps ? 1 / steps : 0.04));
        }}
        onDblClick={() => set(def)}
      />
      <Tip x={tp.x} y={tp.y} text={label} side={tipSide} />
    </>
  );
}
