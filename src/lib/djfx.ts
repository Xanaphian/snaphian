// DJ mikseri: kazanç, 3 bantlı EQ, rezonanslı renk filtresi, sürüş, bit ezici, flanger, gate,
// yankı, oda, stereo genişlik ve balans. Efektlerden (Plak, Salon…) sonra ayrı bir aşamadır ve
// yalnız DJ görünümünden sürülür; görünümden çıkınca nötre döner.
// Kaset ve librespot sesi tarayıcıda (aşağıdaki Web Audio zinciri), Soloist sesi Rust'taki
// yardımcı süreçte işlenir (src-tauri/src/fxdsp.rs > DjFx). İkisi aynı ölçüleri ve sırayı kullanır:
// kazanç → EQ → filtre → sürüş → bit ezici → flanger → gate → yankı → oda → genişlik → balans.
import { createStore } from "./store";

export interface DjParams {
  /** dB: -30 (kesik) … +9 */
  lo: number;
  mid: number;
  hi: number;
  /** -1..1: eksi alçak geçiren (boğuklaşır), artı yüksek geçiren (incelir), 0 kapalı */
  filter: number;
  /** filtre rezonansı 0..1 */
  res: number;
  /** yankı miktarı 0..1 */
  echo: number;
  /** yankı süresi (ms) */
  echoMs: number;
  /** yankı geri beslemesi 0..1 (kaç kez tekrarlar) */
  echoFb: number;
  /** flanger 0..1 */
  flanger: number;
  /** flanger hızı 0..1 */
  flRate: number;
  /** bit ezici 0..1 */
  crush: number;
  /** gate (kesik kesik) 0..1 */
  gate: number;
  /** gate adımı (ms) */
  gateMs: number;
  /** stereo genişlik 0 (mono) … 1 (olduğu gibi) … 2 (geniş) */
  width: number;
  /** kazanç (dB) -12..+12 */
  gain: number;
  /** sürüş (sıcak bozulma) 0..1 */
  drive: number;
  /** oda (yankılanma) 0..1 */
  reverb: number;
  /** oda büyüklüğü 0..1 */
  room: number;
  /** balans -1 (sol) … 1 (sağ) */
  pan: number;
}

export type DjKey = keyof DjParams;
export const DJ_KEYS: DjKey[] = ["lo", "mid", "hi", "filter", "res", "echo", "echoMs", "echoFb", "flanger", "flRate", "crush", "gate", "gateMs", "width", "gain", "drive", "reverb", "room", "pan"];
export const DJ_NEUTRAL: DjParams = { lo: 0, mid: 0, hi: 0, filter: 0, res: 0.3, echo: 0, echoMs: 375, echoFb: 0.5, flanger: 0, flRate: 0.3, crush: 0, gate: 0, gateMs: 250, width: 1, gain: 0, drive: 0, reverb: 0, room: 0.5, pan: 0 };
const RANGE: Record<DjKey, [number, number]> = {
  lo: [-30, 9],
  mid: [-30, 9],
  hi: [-30, 9],
  filter: [-1, 1],
  res: [0, 1],
  echo: [0, 1],
  echoMs: [60, 2000],
  echoFb: [0, 1],
  flanger: [0, 1],
  flRate: [0, 1],
  crush: [0, 1],
  gate: [0, 1],
  gateMs: [40, 1000],
  width: [0, 2],
  gain: [-12, 12],
  drive: [0, 1],
  reverb: [0, 1],
  room: [0, 1],
  pan: [-1, 1],
};
export const djRange = (k: DjKey) => RANGE[k];

/** Hazır karışımlar: döner düğme 0 → hiç, 1 → tam. Birkaç ayarı birlikte o yöne çeker. */
export const MACROS: { id: string; label: string; desc: string; t: Partial<DjParams> }[] = [
  { id: "uzak", label: "UZAKLAŞ", desc: "Şarkı yan odaya gider", t: { filter: -0.55, reverb: 0.6, room: 0.8, echo: 0.25 } },
  { id: "yukselis", label: "YÜKSELİŞ", desc: "Patlama öncesi gerilim", t: { filter: 0.6, res: 0.75, gate: 0.8, gateMs: 125, echo: 0.3, echoMs: 250 } },
  { id: "sualti", label: "SU ALTI", desc: "Boğuk, dalgalı", t: { filter: -0.82, res: 0.55, reverb: 0.5, flanger: 0.35, flRate: 0.08 } },
  { id: "telefon", label: "TELEFON", desc: "Eski telefon hoparlörü", t: { filter: 0.55, res: 0.45, drive: 0.5, width: 0, hi: -12 } },
  { id: "ruya", label: "RÜYA", desc: "Uzun yankı, geniş oda", t: { reverb: 0.7, room: 1, echo: 0.45, echoMs: 600, echoFb: 0.6, width: 1.6 } },
  { id: "stadyum", label: "STADYUM", desc: "Büyük salon, geniş ses", t: { reverb: 0.55, room: 0.9, width: 1.8, lo: 3 } },
  { id: "robot", label: "ROBOT", desc: "Metalik, kırık ses", t: { crush: 0.55, flanger: 0.7, flRate: 0.85, gate: 0.4, gateMs: 90 } },
  { id: "bas", label: "BAS GÜCÜ", desc: "Dolgun, sıcak bas", t: { lo: 8, drive: 0.35, gain: 2 } },
  { id: "uzay", label: "UZAY", desc: "Yavaş dönen, yankılı", t: { flanger: 0.5, flRate: 0.05, echo: 0.5, echoMs: 750, echoFb: 0.65, reverb: 0.4 } },
  { id: "bozuk", label: "BOZUK KASET", desc: "Yıpranmış bant, dalgalı", t: { crush: 0.3, flanger: 0.25, flRate: 0.6, drive: 0.3, filter: -0.3 } },
  { id: "disko", label: "DİSKO", desc: "Kesik kesik, parlak", t: { gate: 0.6, gateMs: 250, hi: 4, reverb: 0.2 } },
  { id: "yeralti", label: "YERALTI", desc: "Karanlık kulüp, kalın bas", t: { lo: 6, hi: -10, drive: 0.5, reverb: 0.3, room: 0.3 } },
];

interface DjState {
  /** elle ayarlananlar */
  p: DjParams;
  /** hazır karışımların miktarı (0..1) */
  macro: Record<string, number>;
}
export const djfx = createStore<DjState>({ p: { ...DJ_NEUTRAL }, macro: {} });

/** GERİ ÇAL (reverse.ts): DJ görünümü açıkken Soloist sesi yakalansın (geri çalma Rust'taki
 * yardımcı süreçte yapılır), arm: şu an çalan ses geri çalma tamponuna yazılıyor mu. */
export const revBus = createStore<{ hold: boolean; arm: boolean }>({ hold: false, arm: false });

const clamp = (v: number, [a, b]: [number, number]) => Math.max(a, Math.min(b, v));

/** Sese giden son ayar: elle ayarlananlar + hazır karışımlar. */
export function djEffective(s: DjState = djfx.get()): DjParams {
  const e = { ...s.p };
  for (const m of MACROS) {
    const a = s.macro[m.id] ?? 0;
    if (a <= 0) continue;
    for (const k of Object.keys(m.t) as DjKey[]) e[k] = e[k] + (m.t[k]! - e[k]) * a;
  }
  for (const k of DJ_KEYS) e[k] = clamp(e[k], RANGE[k]);
  return e;
}

export const djArray = (p: DjParams = djEffective()) => DJ_KEYS.map((k) => Math.round(p[k] * 1000) / 1000);
export function djActive(p: DjParams = djEffective()): boolean {
  return DJ_KEYS.some((k) => {
    if (k === "res" || k === "echoMs" || k === "echoFb" || k === "flRate" || k === "gateMs" || k === "room") return false;
    return Math.abs(p[k] - DJ_NEUTRAL[k]) > (k === "lo" || k === "mid" || k === "hi" || k === "gain" ? 0.05 : 0.005);
  });
}

export function setDj(patch: Partial<DjParams>) {
  const p = { ...djfx.get().p, ...patch };
  for (const k of DJ_KEYS) p[k] = clamp(p[k], RANGE[k]);
  djfx.set({ p });
}
export function setMacro(id: string, v: number) {
  djfx.set({ macro: { ...djfx.get().macro, [id]: Math.max(0, Math.min(1, v)) } });
}
export const resetDj = () => djfx.set({ p: { ...DJ_NEUTRAL }, macro: {} });

/** Filtre düğmesinin frekansı (Rust'taki dj_filter_freq ile aynı). */
export function filterFreq(f: number): { lp: boolean; hz: number } {
  return f < 0 ? { lp: true, hz: 20000 * Math.pow(180 / 20000, -f) } : { lp: false, hz: 20 * Math.pow(6000 / 20, f) };
}
export const filterQ = (res: number) => 0.7 + res * 8;
export const echoFeedback = (fb: number) => 0.15 + 0.75 * fb;
export const flangerHz = (r: number) => 0.05 + r * 2.5;
export const reverbMix = (r: number) => ({ wet: r * 0.6, dry: 1 - r * 0.3 });

/** Web Audio zinciri: girişten çıkışa; nötrde ses değişmez. */
export function createDjChain(ctx: BaseAudioContext, opts: { live?: boolean } = {}): { input: AudioNode; output: AudioNode; dispose: () => void } {
  const nyq = ctx.sampleRate / 2;
  const g = () => ctx.createGain();
  const input = g();
  // Tek kanallı dosya da iki kanala yayılsın: yoksa genişlik matrisinin sağ girişi boş kalır, ses yalnız soldan çıkar
  input.channelCount = 2;
  input.channelCountMode = "explicit";
  const output = g();
  const gain = g();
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
  input.connect(gain).connect(lo).connect(mid).connect(hi).connect(filt);

  // sürüş: tanh şekillendirici (kapalıyken eğri yok = olduğu gibi)
  const drive = ctx.createWaveShaper();
  drive.oversample = "2x";
  filt.connect(drive);
  let driveFor = -1;

  // bit ezici: basamaklı dalga şekillendirici, kuru/ıslak
  const shaper = ctx.createWaveShaper();
  const crushDry = g();
  const crushWet = g();
  crushWet.gain.value = 0;
  const afterCrush = g();
  drive.connect(crushDry).connect(afterCrush);
  drive.connect(shaper).connect(crushWet).connect(afterCrush);
  let curveFor = -1;

  // flanger: kısa, salınan gecikme + geri besleme
  const flDelay = ctx.createDelay(0.05);
  flDelay.delayTime.value = 0.0034;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = flangerHz(DJ_NEUTRAL.flRate);
  const lfoAmt = g();
  lfoAmt.gain.value = 0.0026;
  lfo.connect(lfoAmt).connect(flDelay.delayTime);
  lfo.start();
  const flFb = g();
  flFb.gain.value = 0;
  const flDry = g();
  const flWet = g();
  flWet.gain.value = 0;
  const afterFl = g();
  afterCrush.connect(flDry).connect(afterFl);
  afterCrush.connect(flDelay);
  flDelay.connect(flFb).connect(flDelay);
  flDelay.connect(flWet).connect(afterFl);

  // gate: kare dalga ses düzeyini açıp kapatır (yumuşatılmış, tık yapmaz)
  const gateAmp = g();
  afterFl.connect(gateAmp);
  const gateOsc = ctx.createOscillator();
  gateOsc.type = "square";
  gateOsc.frequency.value = 4;
  const gateSmooth = ctx.createBiquadFilter();
  gateSmooth.type = "lowpass";
  gateSmooth.frequency.value = 120;
  const gateDepth = g();
  gateDepth.gain.value = 0;
  gateOsc.connect(gateSmooth).connect(gateDepth).connect(gateAmp.gain);
  gateOsc.start();

  // yankı: kuru her zaman geçer, gecikme kolu ıslak düzeyle karışır
  const afterEcho = g();
  const echoDelay = ctx.createDelay(2.1);
  echoDelay.delayTime.value = 0.375;
  const echoFb = g();
  echoFb.gain.value = 0;
  const echoSend = g();
  echoSend.gain.value = 0;
  const echoWet = g();
  echoWet.gain.value = 0;
  gateAmp.connect(afterEcho);
  gateAmp.connect(echoSend).connect(echoDelay);
  echoDelay.connect(echoFb).connect(echoDelay);
  echoDelay.connect(echoWet).connect(afterEcho);

  // oda: üretilmiş darbe tepkisiyle evrişim
  const revDry = g();
  const revWet = g();
  revWet.gain.value = 0;
  const conv = ctx.createConvolver();
  const afterRev = g();
  afterEcho.connect(revDry).connect(afterRev);
  afterEcho.connect(conv).connect(revWet).connect(afterRev);
  let roomFor = -1;
  const makeIr = (room: number) => {
    const secs = 0.6 + room * 3.4;
    const n = Math.floor(ctx.sampleRate * secs);
    const buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        lp = lp * 0.35 + (Math.random() * 2 - 1) * 0.65;
        d[i] = lp * Math.pow(1 - t, 2.2 + (1 - room) * 2) * 0.5;
      }
    }
    conv.buffer = buf;
  };

  // stereo genişlik: orta/yan matrisi
  const split = ctx.createChannelSplitter(2);
  const merge = ctx.createChannelMerger(2);
  const ll = g(),
    lr = g(),
    rl = g(),
    rr = g();
  afterRev.connect(split);
  split.connect(ll, 0).connect(merge, 0, 0);
  split.connect(rl, 1).connect(merge, 0, 0);
  split.connect(lr, 0).connect(merge, 0, 1);
  split.connect(rr, 1).connect(merge, 0, 1);
  const pan = ctx.createStereoPanner();
  merge.connect(pan).connect(output);

  const apply = () => {
    const p = djEffective();
    const t = ctx.currentTime;
    const ramp = (a: AudioParam, v: number) => (opts.live === false ? a.setValueAtTime(v, t) : a.setTargetAtTime(v, t, 0.02));
    ramp(gain.gain, Math.pow(10, p.gain / 20));
    ramp(lo.gain, p.lo);
    ramp(mid.gain, p.mid);
    ramp(hi.gain, p.hi);
    if (Math.abs(p.filter) > 0.02) {
      const { lp, hz } = filterFreq(p.filter);
      const type = lp ? "lowpass" : "highpass";
      if (filt.type !== type) filt.type = type;
      ramp(filt.frequency, hz);
      ramp(filt.Q, filterQ(p.res));
    } else {
      if (filt.type !== "lowpass") filt.type = "lowpass";
      ramp(filt.frequency, nyq);
      ramp(filt.Q, 0.707);
    }
    const d = Math.round(p.drive * 40) / 40;
    if (d !== driveFor) {
      driveFor = d;
      if (d <= 0) drive.curve = null;
      else {
        const k = 1 + d * 9;
        const n = 2048;
        const c = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const x = (i / (n - 1)) * 2 - 1;
          c[i] = Math.tanh(x * k) / Math.tanh(k);
        }
        drive.curve = c;
      }
    }
    const cr = Math.round(p.crush * 40) / 40;
    if (cr !== curveFor) {
      curveFor = cr;
      const levels = Math.pow(2, 15 - 11 * cr);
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
    ramp(flWet.gain, 0.7 * p.flanger);
    ramp(flDry.gain, 1 - 0.35 * p.flanger);
    ramp(flFb.gain, 0.55 * p.flanger);
    ramp(lfo.frequency, flangerHz(p.flRate));
    // gate: kare dalga -1..1 → kazanç 1-gate … 1
    ramp(gateOsc.frequency, 1000 / (2 * p.gateMs));
    ramp(gateDepth.gain, p.gate / 2);
    ramp(gateAmp.gain, 1 - p.gate / 2);
    const on = p.echo > 0.005;
    echoDelay.delayTime.setTargetAtTime(p.echoMs / 1000, t, 0.08);
    ramp(echoSend.gain, on ? 1 : 0);
    ramp(echoFb.gain, on ? echoFeedback(p.echoFb) : 0);
    ramp(echoWet.gain, on ? 0.15 + 0.6 * p.echo : 0);
    const room = Math.round(p.room * 10) / 10;
    if (p.reverb > 0.005 && room !== roomFor) {
      roomFor = room;
      makeIr(room);
    }
    const rm = reverbMix(p.reverb);
    ramp(revWet.gain, rm.wet);
    ramp(revDry.gain, rm.dry);
    const w = p.width;
    ramp(ll.gain, (1 + w) / 2);
    ramp(rr.gain, (1 + w) / 2);
    ramp(lr.gain, (1 - w) / 2);
    ramp(rl.gain, (1 - w) / 2);
    ramp(pan.pan, p.pan);
  };
  apply();
  const off = opts.live === false ? () => {} : djfx.sub(apply);
  return {
    input,
    output,
    dispose: () => {
      (off as (() => void) | undefined)?.();
      try {
        lfo.stop();
        gateOsc.stop();
      } catch {}
    },
  };
}
