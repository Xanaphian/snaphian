import { useEffect, useRef } from "preact/hooks";
import { getAnalyser } from "../lib/kaset";
import { player } from "../lib/player";
import { soloist } from "../lib/soloist";
import { kaset } from "../lib/kaset";
import { settings } from "../lib/settings";

// Ortak "enerji" değeri: animasyonlu temalar ve VU ibreleri bunu okur.
export const energy = { level: 0, bass: 0, bands: new Float32Array(32), real: false };

let rafStarted = false;
let fftBuf: Uint8Array<ArrayBuffer> | null = null;

/**
 * Kaset çalarken gerçek ses analizi kullanılır. Spotify sesi ayrı bir süreçte
 * (Soloist) çaldığı için ona erişim yok; o zaman tempoya benzeyen yumuşak bir
 * sahte hareket üretilir (ekranda "SİMÜLE" olarak belirtilir).
 */
function tick(t: number) {
  const src = player.get().source;
  const playing = src === "kaset" ? kaset.get().playing : soloist.get().status === "playing";
  const an = src === "kaset" ? getAnalyser() : null;
  const bands = energy.bands;
  if (an && playing) {
    if (!fftBuf || fftBuf.length !== an.frequencyBinCount) fftBuf = new Uint8Array(new ArrayBuffer(an.frequencyBinCount));
    an.getByteFrequencyData(fftBuf);
    const n = fftBuf.length;
    // Logaritmik bantlar
    for (let b = 0; b < bands.length; b++) {
      const lo = Math.floor(Math.pow(n, b / bands.length));
      const hi = Math.max(lo + 1, Math.floor(Math.pow(n, (b + 1) / bands.length)));
      let sum = 0;
      for (let k = lo; k < hi && k < n; k++) sum += fftBuf[k];
      const v = sum / (hi - lo) / 255;
      bands[b] = bands[b] * 0.55 + v * 0.45;
    }
    energy.real = true;
  } else if (playing) {
    const beat = Math.pow(Math.max(0, Math.sin(t / 1000 * Math.PI * 2 * 1.9)), 6);
    for (let b = 0; b < bands.length; b++) {
      const wave = 0.35 + 0.25 * Math.sin(t / 380 + b * 0.7) * Math.sin(t / 910 + b * 0.31) + 0.15 * Math.sin(t / 170 + b * 1.7);
      const v = Math.max(0.02, Math.min(1, wave * (1 - b / 48) + (b < 6 ? beat * 0.5 : beat * 0.15)));
      bands[b] = bands[b] * 0.8 + v * 0.2;
    }
    energy.real = false;
  } else {
    for (let b = 0; b < bands.length; b++) bands[b] *= 0.9;
  }
  let sum = 0;
  for (let b = 0; b < bands.length; b++) sum += bands[b];
  energy.level = sum / bands.length;
  energy.bass = (bands[0] + bands[1] + bands[2] + bands[3]) / 4;
  requestAnimationFrame(tick);
}

export function startEnergyLoop() {
  if (rafStarted) return;
  rafStarted = true;
  requestAnimationFrame(tick);
}

/** VFD tarzı çubuk spektrum. */
export function Spectrum({ bars = 24, height = 36 }: { bars?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    startEnergyLoop();
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      if (!c || document.hidden) return;
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth * dpr,
        h = c.clientHeight * dpr;
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const g = c.getContext("2d")!;
      g.clearRect(0, 0, w, h);
      const color = getComputedStyle(c).getPropertyValue("--vfd").trim() || "#ffb54a";
      const dim = getComputedStyle(c).getPropertyValue("--vfd-dim").trim() || "#5a3a14";
      const segs = 10;
      const bw = w / bars;
      const sh = h / segs;
      for (let i = 0; i < bars; i++) {
        const v = energy.bands[Math.floor((i / bars) * energy.bands.length)] ?? 0;
        const lit = Math.round(Math.min(1, v * 1.25) * segs);
        for (let s = 0; s < segs; s++) {
          g.fillStyle = s < lit ? color : dim;
          g.globalAlpha = s < lit ? 1 : 0.35;
          g.fillRect(i * bw + 1 * dpr, h - (s + 1) * sh + 1 * dpr, bw - 2 * dpr, sh - 2 * dpr);
        }
      }
      g.globalAlpha = 1;
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [bars]);
  return <canvas ref={ref} class="spectrum" style={{ height: `${height}px` }} />;
}

/** İki analog VU ibresi (sol/sağ). */
export function VuMeters() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    startEnergyLoop();
    let raf = 0;
    const needle = [0, 0];
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      if (!c || document.hidden) return;
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth * dpr,
        h = c.clientHeight * dpr;
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const g = c.getContext("2d")!;
      const cs = getComputedStyle(c);
      const face = cs.getPropertyValue("--vu-face").trim() || "#f3dca2";
      const ink = cs.getPropertyValue("--vu-ink").trim() || "#2a1a0c";
      const red = cs.getPropertyValue("--vu-red").trim() || "#c0392b";
      g.clearRect(0, 0, w, h);
      const mw = w / 2 - 4 * dpr;
      for (let m = 0; m < 2; m++) {
        const x0 = m * (w / 2) + 2 * dpr;
        g.fillStyle = face;
        g.fillRect(x0, 0, mw, h);
        const cx = x0 + mw / 2,
          cy = h * 1.05,
          r = h * 0.85;
        g.strokeStyle = ink;
        g.lineWidth = 1 * dpr;
        g.beginPath();
        g.arc(cx, cy, r, Math.PI * 1.22, Math.PI * 1.78);
        g.stroke();
        g.strokeStyle = red;
        g.lineWidth = 2 * dpr;
        g.beginPath();
        g.arc(cx, cy, r, Math.PI * 1.66, Math.PI * 1.78);
        g.stroke();
        for (let k = 0; k <= 6; k++) {
          const a = Math.PI * (1.22 + (0.56 * k) / 6);
          g.strokeStyle = k >= 5 ? red : ink;
          g.lineWidth = 1 * dpr;
          g.beginPath();
          g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          g.lineTo(cx + Math.cos(a) * (r - 5 * dpr), cy + Math.sin(a) * (r - 5 * dpr));
          g.stroke();
        }
        const src = m === 0 ? energy.level * 1.1 + energy.bass * 0.4 : energy.level * 1.05 + energy.bands[6] * 0.4;
        const target = Math.min(1.05, src);
        needle[m] += (target - needle[m]) * (target > needle[m] ? 0.35 : 0.08);
        const a = Math.PI * (1.22 + 0.56 * Math.min(1.04, needle[m]));
        g.strokeStyle = ink;
        g.lineWidth = 1.5 * dpr;
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(a) * r * 1.02, cy + Math.sin(a) * r * 1.02);
        g.stroke();
        g.fillStyle = ink;
        g.font = `${8 * dpr}px monospace`;
        g.fillText(m === 0 ? "L" : "R", x0 + 4 * dpr, h - 4 * dpr);
        g.fillText("VU", x0 + mw - 16 * dpr, h - 4 * dpr);
      }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} class="vu" title={energy.real ? "Gerçek ses seviyesi" : "Spotify sesi ayrı süreçte çaldığı için temsili"} />;
}

/** Animasyonlu tema arka planı: "Dalga" — müzikle kabaran ses dalgaları. */
export function WaveBackground() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    startEnergyLoop();
    let raf = 0;
    let last = 0;
    let phase = 0;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      if (!c || document.hidden) return;
      // Hareket kapalıysa ya da pencere arkadaysa 4 fps'e düş.
      const slow = !settings.get().motion || !document.hasFocus();
      if (slow && t - last < 250) return;
      const dt = Math.min(64, t - last);
      last = t;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const w = Math.floor(c.clientWidth * dpr),
        h = Math.floor(c.clientHeight * dpr);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const g = c.getContext("2d")!;
      g.clearRect(0, 0, w, h);
      const cs = getComputedStyle(c);
      const colors = [cs.getPropertyValue("--wave1").trim(), cs.getPropertyValue("--wave2").trim(), cs.getPropertyValue("--wave3").trim()];
      phase += (dt / 1000) * (0.4 + energy.level * 1.8);
      for (let L = 0; L < 3; L++) {
        const amp = h * (0.05 + 0.03 * L) * (0.6 + energy.bass * 1.6);
        const base = h * (0.62 + L * 0.09);
        g.beginPath();
        g.moveTo(0, h);
        for (let x = 0; x <= w; x += 6 * dpr) {
          const k = x / w;
          const y =
            base +
            Math.sin(k * Math.PI * (2 + L) + phase * (1 + L * 0.3)) * amp +
            Math.sin(k * Math.PI * 7 - phase * 1.7) * amp * 0.25 * (energy.bands[8 + L * 4] ?? 0);
          g.lineTo(x, y);
        }
        g.lineTo(w, h);
        g.closePath();
        g.fillStyle = colors[L] || "rgba(255,160,60,.08)";
        g.fill();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} class="wave-bg" aria-hidden="true" />;
}
