// Slowed + Reverb ve Speed Up: ses efektlerinden (Plak, Salon…) bağımsız iki tuş.
// Yalnız kasetlerde çalışır. Seçim kalıcıdır; sonraki kasetler de kendiliğinden öyle çalar. Hız plak gibi değişir:
// yavaşlayınca ses kalınlaşır, hızlanınca incelir. Sese uygulanması tempoApply.ts'de.
import { createStore } from "./store";
import type { TempoMode } from "./settings";

export const TEMPO: Record<TempoMode, { label: string; rate: number; reverb: number }> = {
  off: { label: "Normal", rate: 1, reverb: 0 },
  slowrev: { label: "Slowed + Reverb", rate: 0.85, reverb: 0.55 },
  fast: { label: "Speed Up", rate: 1.2, reverb: 0 },
  fastrev: { label: "Speed Up + Reverb", rate: 1.2, reverb: 0.4 },
};

/** Speed Up tuşunun seçenekleri. */
export const SPEED_OPTS: [TempoMode, string][] = [
  ["fastrev", "Speed Up + Reverb"],
  ["fast", "Speed Up"],
  ["off", "Normal"],
];

/** Şu an gerçekten uygulanan hız ve oda (remikste normaldir). */
export const tempoLive = createStore<{ rate: number; reverb: number }>({ rate: 1, reverb: 0 });

export const isFast = (m: TempoMode) => m === "fast" || m === "fastrev";
/** Speed Up tuşuna basınca sıradaki seçenek: Speed Up + Reverb → Speed Up → Normal. */
export const nextFast = (m: TempoMode): TempoMode => (m === "fastrev" ? "fast" : m === "fast" ? "off" : "fastrev");

export interface TempoRoom {
  input: AudioNode;
  output: AudioNode;
  set: (amount: number, now?: boolean) => void;
}

/** Oda (reverb): kapalıyken evrişim yolda değildir, ses olduğu gibi geçer. */
export function createTempoRoom(ctx: BaseAudioContext): TempoRoom {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const dry = ctx.createGain();
  input.connect(dry).connect(output);
  let conv: ConvolverNode | null = null;
  let wet: GainNode | null = null;
  let wired = false;
  let offTimer: ReturnType<typeof setTimeout> | undefined;
  const build = () => {
    // 2,6 sn'lik sönen gürtültü; tizler daha çabuk söner, ilk 18 ms boş (vokal önde kalsın)
    const sr = ctx.sampleRate;
    const n = Math.floor(sr * 2.6);
    const gap = Math.floor(sr * 0.018);
    const buf = ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = gap; i < n; i++) {
        const t = i / n;
        const k = 0.5 - 0.38 * t;
        lp += k * (Math.random() * 2 - 1 - lp);
        d[i] = lp * Math.pow(1 - t, 3);
      }
    }
    conv = ctx.createConvolver(); // düzeyi kendisi eşitler (normalize)
    conv.buffer = buf;
    wet = ctx.createGain();
    wet.gain.value = 0;
    conv.connect(wet);
  };
  const to = (p: AudioParam, v: number, now: boolean) => (now ? p.setValueAtTime(v, ctx.currentTime) : p.setTargetAtTime(v, ctx.currentTime, 0.06));
  return {
    input,
    output,
    set(amount, now = false) {
      clearTimeout(offTimer);
      if (amount <= 0 && !wired) return;
      if (!conv) build();
      if (!wired) {
        input.connect(conv!);
        wet!.connect(output);
        wired = true;
      }
      to(wet!.gain, amount, now);
      to(dry.gain, 1 - amount * 0.35, now);
      if (amount <= 0)
        offTimer = setTimeout(() => {
          input.disconnect(conv!);
          wet!.disconnect();
          dry.gain.cancelScheduledValues(ctx.currentTime);
          dry.gain.value = 1;
          wired = false;
        }, 600);
    },
  };
}
