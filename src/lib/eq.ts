// Ekolayzer: 6 bant ve hazır ayarlar (Spotify'ın uygulamasındaki bantlar).
// Kaset ve librespot için WebAudio zinciri burada; Soloist için aynı süzgeçler yardımcı süreçte
// (src-tauri/src/fxdsp.rs, Eq) çalışır. İkisi birlikte değiştirilmeli.
import { settings, setSetting } from "./settings";

export const EQ_BANDS = [60, 150, 400, 1000, 2400, 15000] as const;
export const EQ_LABELS = ["60 Hz", "150 Hz", "400 Hz", "1 kHz", "2.4 kHz", "15 kHz"] as const;
export const EQ_MAX = 12;
/** Süzgeçlerin köşe frekansları: uçlar raf (shelf), aradakiler çan. */
const SHELF_LO = 100;
const SHELF_HI = 8000;
const PEAK_Q = 0.9;

export const EQ_PRESETS: [string, string, number[]][] = [
  ["duz", "Düz", [0, 0, 0, 0, 0, 0]],
  ["bas", "Bas güçlü", [7, 5, 1, 0, 0, 0]],
  ["basaz", "Bas az", [-7, -5, -1, 0, 0, 0]],
  ["tiz", "Tiz güçlü", [0, 0, 0, 1, 4, 7]],
  ["vokal", "Vokal", [-3, -1, 2, 5, 4, 0]],
  ["akustik", "Akustik", [4, 3, 1, 1, 3, 3]],
  ["rock", "Rock", [5, 3, -1, 1, 3, 5]],
  ["pop", "Pop", [-1, 2, 4, 4, 1, -1]],
  ["hiphop", "Hip-hop", [6, 4, 0, -1, 1, 3]],
  ["elektro", "Elektronik", [6, 4, 0, -2, 2, 5]],
  ["klasik", "Klasik", [4, 3, 0, 0, 2, 4]],
  ["gece", "Kısık ses", [6, 4, 0, 0, 2, 5]],
];

export const clampBands = (b: unknown): number[] => EQ_BANDS.map((_, i) => Math.max(-EQ_MAX, Math.min(EQ_MAX, Number((b as number[] | undefined)?.[i]) || 0)));

/** Ekolayzer sesi değiştiriyor mu (açık ve en az bir bant sıfırdan farklı). */
export const eqActive = () => settings.get().eqOn && settings.get().eqBands.some((v) => v !== 0);
/** Uygulanacak kazançlar: kapalıyken hepsi 0. */
export const eqArray = () => (settings.get().eqOn ? clampBands(settings.get().eqBands) : EQ_BANDS.map(() => 0));

/** Ses yolunda ekolayzer aşaması gerekli mi (bantlar ya da mono). */
export const eqNeeded = () => eqActive() || settings.get().mono;
/** Ses yoluna giden değerler: 6 bant, sonra mono 0/1. */
export const eqParams = () => [...eqArray(), settings.get().mono ? 1 : 0];

export const presetOf = (b: number[]) => EQ_PRESETS.find(([, , v]) => v.every((x, i) => x === b[i]))?.[0] ?? "";

export function setEqBands(bands: number[]) {
  setSetting("eqBands", clampBands(bands));
  if (!settings.get().eqOn) setSetting("eqOn", true);
}

/** Yükseltilen bantlar sesi patlatmasın diye en yüksek artış kadar kısılır. */
const preamp = (bands: number[]) => 10 ** (-Math.max(0, ...bands) / 20);

const filterSpec = (i: number): { type: BiquadFilterType; freq: number; q: number } =>
  i === 0 ? { type: "lowshelf", freq: SHELF_LO, q: 0 } : i === EQ_BANDS.length - 1 ? { type: "highshelf", freq: SHELF_HI, q: 0 } : { type: "peaking", freq: EQ_BANDS[i], q: PEAK_Q };

export interface EqChain {
  input: AudioNode;
  output: AudioNode;
  /** p: 6 bant, sonra mono 0/1 (eqParams). instant: çevrimdışı kayıtta (süzülmeden, ilk örnekten itibaren) */
  set: (p: number[], instant?: boolean) => void;
}

export function createEqChain(ctx: BaseAudioContext): EqChain {
  const pre = ctx.createGain();
  // "explicit" + tek kanal: tarayıcı sol ve sağı ortalar, sonraki düğümler iki kulağa da aynısını verir
  pre.channelCountMode = "explicit";
  pre.channelCount = 2;
  const fs = EQ_BANDS.map((_, i) => {
    const s = filterSpec(i);
    const f = ctx.createBiquadFilter();
    f.type = s.type;
    f.frequency.value = s.freq;
    if (s.q) f.Q.value = s.q;
    return f;
  });
  fs.reduce<AudioNode>((a, f) => (a.connect(f), f), pre);
  return {
    input: pre,
    output: fs[fs.length - 1],
    set(p, instant) {
      const t = ctx.currentTime;
      const bands = p.slice(0, EQ_BANDS.length);
      const ch = p[EQ_BANDS.length] ? 1 : 2;
      if (pre.channelCount !== ch) pre.channelCount = ch;
      if (instant) {
        pre.gain.value = preamp(bands);
        fs.forEach((f, i) => (f.gain.value = bands[i] ?? 0));
        return;
      }
      pre.gain.setTargetAtTime(preamp(bands), t, 0.03);
      fs.forEach((f, i) => f.gain.setTargetAtTime(bands[i] ?? 0, t, 0.03));
    },
  };
}

/** Eğri çizimi için: verilen frekanslarda toplam kazanç (dB). RBJ süzgeçlerinin genlik yanıtı. */
export function eqCurve(bands: number[], freqs: number[], sr = 48000): number[] {
  const co = bands.map((g, i) => {
    const s = filterSpec(i);
    const w = (2 * Math.PI * s.freq) / sr;
    const A = 10 ** (g / 40);
    const al = Math.sin(w) / (2 * (s.q || Math.SQRT1_2));
    const c = Math.cos(w);
    if (s.type === "peaking") return [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A];
    const k = 2 * Math.sqrt(A) * al;
    const m = s.type === "lowshelf" ? 1 : -1;
    return [
      A * (A + 1 - m * (A - 1) * c + k),
      m * 2 * A * (A - 1 - m * (A + 1) * c),
      A * (A + 1 - m * (A - 1) * c - k),
      A + 1 + m * (A - 1) * c + k,
      m * -2 * (A - 1 + m * (A + 1) * c),
      A + 1 + m * (A - 1) * c - k,
    ];
  });
  return freqs.map((f) => {
    const w = (2 * Math.PI * f) / sr;
    const [c1, s1, c2, s2] = [Math.cos(w), Math.sin(w), Math.cos(2 * w), Math.sin(2 * w)];
    return co.reduce((db, [b0, b1, b2, a0, a1, a2]) => {
      const n = (b0 + b1 * c1 + b2 * c2) ** 2 + (b1 * s1 + b2 * s2) ** 2;
      const d = (a0 + a1 * c1 + a2 * c2) ** 2 + (a1 * s1 + a2 * s2) ** 2;
      return db + 10 * Math.log10(n / d);
    }, 0);
  });
}
