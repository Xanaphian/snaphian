import { useEffect, useRef } from "preact/hooks";
import { getAnalyser, pcmLive } from "../lib/kaset";
import { player } from "../lib/player";
import { soloist } from "../lib/soloist";
import { kaset } from "../lib/kaset";
import { settings } from "../lib/settings";

// Ortak "enerji" değeri: animasyonlu temalar ve VU ibreleri bunu okur.
export const energy = { level: 0, bass: 0, bands: new Float32Array(32), real: false };

let rafStarted = false;

/**
 * Performans modunun gerçek etkileri tek yerde:
 * - fps: pencere öndeyken göstergelerin saniyedeki kare sayısı (0 = ekranın yenileme hızı)
 * - bgFps: pencere arkadayken (odak başkasında) kare sayısı
 * - dpr: tuvallerin çizim çözünürlüğü üst sınırı (keskinlik / GPU yükü)
 */
export function perfProfile(): { fps: number; bgFps: number; dpr: number } {
  const p = settings.get().perf;
  if (p === "eco") return { fps: 15, bgFps: 4, dpr: 1 };
  if (p === "full") return { fps: 0, bgFps: 30, dpr: 3 };
  return { fps: 30, bgFps: 8, dpr: 1.5 };
}

/** Ayara ve pencerenin odağına göre iki kare arasında beklenecek en kısa süre (ms). */
export function frameGap(): number {
  const pr = perfProfile();
  const fps = document.hasFocus() ? pr.fps : pr.bgFps;
  return fps > 0 ? 1000 / fps - 2 : 0;
}

/** Çalma çubuğu ve süre yazısının yenilenme aralığı (ms). */
export function posTickMs(perf: string): number {
  return perf === "eco" ? 1000 : perf === "full" ? 100 : 250;
}

/** Tuval çizim çözünürlüğü: ekranınki, moda göre sınırlanmış. */
export function canvasDpr(): number {
  return Math.min(perfProfile().dpr, window.devicePixelRatio || 1);
}

/** Ses yoksa ve çubuklar sönmüşse çizim gereksiz. */
export function idle(): boolean {
  return energy.level < 0.002;
}

/**
 * Tema renklerini her karede getComputedStyle ile okumak pahalı:
 * renkleri önbelleğe al, tema değişince (html özniteliği/sınıfı) yenile.
 */
const colorCache = new Map<string, string>();
let colorObserver: MutationObserver | null = null;
let themeGen = 0;
export function themeColor(name: string, fallback: string): string {
  if (!colorObserver) {
    colorObserver = new MutationObserver(() => {
      colorCache.clear();
      themeGen++;
    });
    colorObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-rack-pal", "class", "style"] });
  }
  let v = colorCache.get(name);
  if (v === undefined) {
    v = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
    colorCache.set(name, v);
  }
  return v;
}
let fftBuf: Uint8Array<ArrayBuffer> | null = null;

/**
 * Kaset çalarken ve Spotify librespot motoruyla çalarken gerçek ses analizi
 * kullanılır (ses Naphian'dan geçer). Soloist motorunda Spotify sesi ayrı bir
 * süreçte çaldığı için ona erişim yok; o zaman tempoya benzeyen yumuşak bir
 * sahte hareket üretilir (ekranda "SİMÜLE" olarak belirtilir).
 */
let lastTick = 0;
function tick(t: number) {
  // Analiz de göstergelerle aynı hızda: Tasarruf'ta saniyede 15 kez yeter.
  if (t - lastTick < frameGap()) {
    requestAnimationFrame(tick);
    return;
  }
  lastTick = t;
  const src = player.get().source;
  const playing = src === "kaset" ? kaset.get().playing : soloist.get().status === "playing";
  const an = src === "kaset" || pcmLive() ? getAnalyser() : null;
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
  // Çalmıyorsa ve her şey söndüyse kare kare dönme: yarım saniyede bir bak.
  if (!playing && energy.level < 0.002) {
    energy.level = 0;
    setTimeout(() => requestAnimationFrame(tick), 500);
  } else requestAnimationFrame(tick);
}

export function startEnergyLoop() {
  if (rafStarted) return;
  rafStarted = true;
  requestAnimationFrame(tick);
}

/** VFD tarzı çubuk spektrum. */
export function Spectrum({ bars = 24, height = 36, segs = 10, peaks = false, class: cls = "" }: { bars?: number; height?: number; segs?: number; peaks?: boolean; class?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    startEnergyLoop();
    let raf = 0;
    const peak = new Float32Array(bars);
    const hold = new Float32Array(bars);
    let last = 0;
    let settled = false;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      if (!c || document.hidden) return;
      if (t - last < frameGap()) return;
      last = t;
      // Sessizken bir kez boş çiz, sonra dur (tepe çizgileri de inene kadar devam).
      const quiet = idle() && !peak.some((p) => p > 0);
      if (quiet && settled) return;
      settled = quiet;
      const dpr = canvasDpr();
      const w = c.clientWidth * dpr,
        h = c.clientHeight * dpr;
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const g = c.getContext("2d")!;
      g.clearRect(0, 0, w, h);
      const color = themeColor("--vfd", "#ffb54a");
      const dim = themeColor("--vfd-dim", "#5a3a14");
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
        if (peaks) {
          // Tepe noktası bir süre asılı kalır, sonra yavaşça düşer.
          if (lit >= peak[i]) {
            peak[i] = lit;
            hold[i] = 40;
          } else if (hold[i] > 0) hold[i]--;
          else peak[i] = Math.max(0, peak[i] - 0.25);
          const p = Math.ceil(peak[i]);
          if (p > 0 && p <= segs) {
            g.globalAlpha = 1;
            g.fillStyle = color;
            g.fillRect(i * bw + 1 * dpr, h - p * sh + 1 * dpr, bw - 2 * dpr, Math.max(1, sh * 0.35));
          }
        }
      }
      g.globalAlpha = 1;
    };
    const onTheme = new MutationObserver(() => (settled = false));
    onTheme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-rack-pal", "class", "style"] });
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      onTheme.disconnect();
    };
  }, [bars, segs, peaks]);
  return <canvas ref={ref} class={`spectrum ${cls}`} style={{ height: `${height}px` }} />;
}

/** İki analog VU ibresi (sol/sağ). */
export function VuMeters({ big = false, class: cls = "" }: { big?: boolean; class?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    startEnergyLoop();
    let raf = 0;
    const needle = [0, 0];
    let gen = -1;
    let last = 0;
    let settled = false;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      if (!c || document.hidden) return;
      if (t - last < frameGap()) return;
      last = t;
      // İbreler sıfırda durduysa yeniden çizme
      const quiet = idle() && needle[0] < 0.002 && needle[1] < 0.002;
      if (quiet && settled && gen === themeGen && c.width === Math.round(c.clientWidth * canvasDpr())) return;
      settled = quiet;
      gen = themeGen;
      const dpr = canvasDpr();
      const w = c.clientWidth * dpr,
        h = c.clientHeight * dpr;
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      if (w < 40 || h < 20) return; // gizli ya da çok küçük
      const g = c.getContext("2d")!;
      const face = themeColor("--vu-face", "#f3dca2");
      const ink = themeColor("--vu-ink", "#2a1a0c");
      const red = themeColor("--vu-red", "#c0392b");
      g.clearRect(0, 0, w, h);
      const gap = (big ? 14 : 4) * dpr;
      const mw = w / 2 - gap;
      for (let m = 0; m < 2; m++) {
        const x0 = m * (w / 2) + gap / 2;
        // Arkadan aydınlatılmış kadran: ortası parlak, kenarları koyu
        const grad = g.createRadialGradient(x0 + mw / 2, h * 0.9, 2, x0 + mw / 2, h * 0.6, Math.max(3, mw * 0.8));
        grad.addColorStop(0, face);
        grad.addColorStop(1, shade(face, big ? 0.72 : 0.85));
        g.fillStyle = grad;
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
        const labels = ["-20", "-10", "-7", "-5", "-3", "0", "+3"];
        for (let k = 0; k <= 6; k++) {
          const a = Math.PI * (1.22 + (0.56 * k) / 6);
          g.strokeStyle = k >= 5 ? red : ink;
          g.lineWidth = 1 * dpr;
          g.beginPath();
          g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          g.lineTo(cx + Math.cos(a) * (r - (big ? 9 : 5) * dpr), cy + Math.sin(a) * (r - (big ? 9 : 5) * dpr));
          g.stroke();
          if (big) {
            g.fillStyle = k >= 5 ? red : ink;
            g.font = `${10 * dpr}px "VT323", monospace`;
            g.textAlign = "center";
            g.fillText(labels[k], cx + Math.cos(a) * (r - 20 * dpr), cy + Math.sin(a) * (r - 20 * dpr) + 3 * dpr);
            g.textAlign = "start";
          }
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
        // ibre mili
        g.fillStyle = ink;
        g.beginPath();
        g.arc(cx, h, (big ? 10 : 5) * dpr, Math.PI, 0);
        g.fill();
        g.font = `${(big ? 13 : 8) * dpr}px ${big ? '"VT323", ' : ""}monospace`;
        g.fillText(m === 0 ? "L" : "R", x0 + 4 * dpr, h - 4 * dpr);
        g.fillText("VU", x0 + mw - (big ? 22 : 16) * dpr, h - 4 * dpr);
        if (big) {
          // Tepe lambası: ibre kırmızı bölgeye girince yanar
          const hot = needle[m] > 0.86;
          g.fillStyle = hot ? red : shade(face, 0.6);
          g.beginPath();
          g.arc(x0 + mw - 12 * dpr, 12 * dpr, 4 * dpr, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = ink;
          g.font = `${9 * dpr}px "VT323", monospace`;
          g.fillText("PEAK", x0 + mw - 40 * dpr, 15 * dpr);
          g.fillText("NAPHIAN", x0 + 8 * dpr, 15 * dpr);
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} class={`vu ${big ? "vu-big" : ""} ${cls}`} title={energy.real ? "Gerçek ses seviyesi" : "Temsili: efekt kapalıyken Soloist sesi doğrudan hoparlöre gider"} />;
}

/** #rrggbb rengini koyulaştır (k<1). Başka biçimler olduğu gibi döner. */
function shade(c: string, k: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (!m) return c;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.round(Math.max(0, Math.min(255, v * k))).toString(16).padStart(2, "0");
  return `#${ch(n >> 16)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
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
      // Hareket kapalıysa 4 fps; değilse moda ve pencerenin odağına göre.
      const slow = !settings.get().motion;
      if (t - last < (slow ? 250 : frameGap())) return;
      const dt = Math.min(slow ? 250 : 64, t - last);
      last = t;
      const dpr = Math.min(1.5, canvasDpr());
      const w = Math.floor(c.clientWidth * dpr),
        h = Math.floor(c.clientHeight * dpr);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const g = c.getContext("2d")!;
      g.clearRect(0, 0, w, h);
      const colors = [themeColor("--wave1", ""), themeColor("--wave2", ""), themeColor("--wave3", "")];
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
