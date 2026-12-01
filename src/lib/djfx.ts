// DJ mikseri: 3 bantlı EQ, renk filtresi, yankı, flanger, bit ezici. Efektlerden (Plak, Salon…)
// sonra ayrı bir aşamadır ve yalnız DJ görünümünden sürülür; görünümden çıkınca nötre döner.
// Kaset ve librespot sesi tarayıcıda (aşağıdaki Web Audio zinciri), Soloist sesi Rust'taki
// yardımcı süreçte işlenir (src-tauri/src/fxdsp.rs > DjFx). İkisi aynı ölçüleri kullanır.
import { createStore } from "./store";

export interface DjParams {
  /** dB: -30 (kesik) … +9 */
  lo: number;
  mid: number;
  hi: number;
  /** -1..1: eksi alçak geçiren (boğuklaşır), artı yüksek geçiren (incelir), 0 kapalı */
  filter: number;
  /** yankı miktarı 0..1 */
  echo: number;
  /** yankı süresi (ms) */
  echoMs: number;
  /** flanger 0..1 */
  flanger: number;
  /** bit ezici 0..1 */
  crush: number;
}

export const DJ_NEUTRAL: DjParams = { lo: 0, mid: 0, hi: 0, filter: 0, echo: 0, echoMs: 375, flanger: 0, crush: 0 };
export const djfx = createStore<DjParams>({ ...DJ_NEUTRAL });

export const djArray = (p: DjParams) => [p.lo, p.mid, p.hi, p.filter, p.echo, p.echoMs, p.flanger, p.crush];
export function djActive(p: DjParams = djfx.get()): boolean {
  return Math.abs(p.lo) > 0.05 || Math.abs(p.mid) > 0.05 || Math.abs(p.hi) > 0.05 || Math.abs(p.filter) > 0.02 || p.echo > 0.005 || p.flanger > 0.005 || p.crush > 0.005;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export function setDj(patch: Partial<DjParams>) {
  const p = { ...djfx.get(), ...patch };
  p.lo = clamp(p.lo, -30, 9);
  p.mid = clamp(p.mid, -30, 9);
  p.hi = clamp(p.hi, -30, 9);
  p.filter = clamp(p.filter, -1, 1);
  p.echo = clamp(p.echo, 0, 1);
  p.echoMs = clamp(p.echoMs, 60, 2000);
  p.flanger = clamp(p.flanger, 0, 1);
  p.crush = clamp(p.crush, 0, 1);
  djfx.set(p);
}
export const resetDj = () => djfx.set({ ...DJ_NEUTRAL });

/** Filtre düğmesinin frekansı (Rust'taki dj_filter_freq ile aynı). */
export function filterFreq(f: number): { lp: boolean; hz: number } {
  return f < 0 ? { lp: true, hz: 20000 * Math.pow(180 / 20000, -f) } : { lp: false, hz: 20 * Math.pow(6000 / 20, f) };
}

/** Web Audio zinciri: girişten çıkışa; nötrde ses değişmez. */
export function createDjChain(ctx: AudioContext): { input: AudioNode; output: AudioNode } {
  const nyq = ctx.sampleRate / 2;
  const input = ctx.createGain();
  const output = ctx.createGain();
  const lo = ctx.createBiquadFilter();
  lo.type = "lowshelf";
  lo.frequency.value = 250;
  const mid = ctx.createBiquadFilter();
  mid.type = "peaking";
  mid.frequency.value = 1000;
  mid.Q.value = 0.8;
  const hi = ctx.createBiquadFilter();
  hi.type = "highshelf";
  hi.frequency.value = 4000;
  const filt = ctx.createBiquadFilter();
  filt.type = "lowpass";
  filt.frequency.value = nyq;
  filt.Q.value = 0.707;
  input.connect(lo).connect(mid).connect(hi).connect(filt);

  // bit ezici: basamaklı dalga şekillendirici, kuru/ıslak
  const crushIn = ctx.createGain();
  filt.connect(crushIn);
  const shaper = ctx.createWaveShaper();
  const crushDry = ctx.createGain();
  const crushWet = ctx.createGain();
  crushWet.gain.value = 0;
  const afterCrush = ctx.createGain();
  crushIn.connect(crushDry).connect(afterCrush);
  crushIn.connect(shaper).connect(crushWet).connect(afterCrush);
  let curveFor = -1;

  // flanger: kısa, salınan gecikme + geri besleme
  const flDelay = ctx.createDelay(0.05);
  flDelay.delayTime.value = 0.0034;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.22;
  const lfoAmt = ctx.createGain();
  lfoAmt.gain.value = 0.0026;
  lfo.connect(lfoAmt).connect(flDelay.delayTime);
  lfo.start();
  const flFb = ctx.createGain();
  flFb.gain.value = 0;
  const flDry = ctx.createGain();
  const flWet = ctx.createGain();
  flWet.gain.value = 0;
  const afterFl = ctx.createGain();
  afterCrush.connect(flDry).connect(afterFl);
  afterCrush.connect(flDelay);
  flDelay.connect(flFb).connect(flDelay);
  flDelay.connect(flWet).connect(afterFl);

  // yankı: kuru her zaman geçer, gecikme kolu ıslak düzeyle karışır
  const echoDelay = ctx.createDelay(2.1);
  echoDelay.delayTime.value = 0.375;
  const echoFb = ctx.createGain();
  echoFb.gain.value = 0;
  const echoSend = ctx.createGain();
  echoSend.gain.value = 0;
  const echoWet = ctx.createGain();
  echoWet.gain.value = 0;
  afterFl.connect(output);
  afterFl.connect(echoSend).connect(echoDelay);
  echoDelay.connect(echoFb).connect(echoDelay);
  echoDelay.connect(echoWet).connect(output);

  const apply = () => {
    const p = djfx.get();
    const t = ctx.currentTime;
    const ramp = (a: AudioParam, v: number) => a.setTargetAtTime(v, t, 0.02);
    ramp(lo.gain, p.lo);
    ramp(mid.gain, p.mid);
    ramp(hi.gain, p.hi);
    if (Math.abs(p.filter) > 0.02) {
      const { lp, hz } = filterFreq(p.filter);
      const type = lp ? "lowpass" : "highpass";
      if (filt.type !== type) filt.type = type;
      ramp(filt.frequency, hz);
      ramp(filt.Q, 0.8 + 0.9 * Math.abs(p.filter));
    } else {
      if (filt.type !== "lowpass") filt.type = "lowpass";
      ramp(filt.frequency, nyq);
      ramp(filt.Q, 0.707);
    }
    // bit ezici
    const c = Math.round(p.crush * 40) / 40;
    if (c !== curveFor) {
      curveFor = c;
      const levels = Math.pow(2, 15 - 11 * c);
      const n = 4096;
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * 2 - 1;
        curve[i] = Math.round(x * levels) / levels;
      }
      shaper.curve = curve;
    }
    ramp(crushWet.gain, p.crush);
    ramp(crushDry.gain, 1 - p.crush);
    // flanger
    ramp(flWet.gain, 0.7 * p.flanger);
    ramp(flDry.gain, 1 - 0.35 * p.flanger);
    ramp(flFb.gain, 0.55 * p.flanger);
    // yankı
    const on = p.echo > 0.005;
    echoDelay.delayTime.setTargetAtTime(p.echoMs / 1000, t, 0.08);
    ramp(echoSend.gain, on ? 1 : 0);
    ramp(echoFb.gain, on ? 0.3 + 0.45 * p.echo : 0);
    ramp(echoWet.gain, on ? 0.15 + 0.6 * p.echo : 0);
  };
  apply();
  djfx.sub(apply);
  return { input, output };
}
