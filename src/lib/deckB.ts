// DJ görünümünün B deck'i: çalan şarkının (A) üstüne ikinci bir şarkı çalarak remiks yapar.
// B her zaman bir kaset şarkısıdır (bilgisayardaki dosya ya da YouTube'dan Kasetler'e inen şarkı);
// Spotify akışı ikinci kez çalınamaz. B, DJ mikserinin girişine bağlanır: EQ, filtre, yankı ve
// hazır karışımlar ikisine birden uygulanır. Crossfader remiks modunda A ↔ B karışımını yapar.
import { createStore } from "./store";
import { coverSrc, kaset, mixInput, setKasetExtraLive, type KasetTrack } from "./kaset";
import { fileSrc } from "./tauri";
import { player, positionNow, setVolume } from "./player";
import { REMIX_VOL_KEY, settings } from "./settings";

export interface DeckB {
  /** Remiks modu açık mı (crossfader A ↔ B karışımını yapar). */
  on: boolean;
  track: KasetTrack | null;
  playing: boolean;
  posMs: number;
  durMs: number;
  /** Çalma hızı (0.85..1.15); plak gibi perde de değişir. */
  rate: number;
  /** A ↔ B karışımı: 0 yalnız A, 0.5 ikisi tam, 1 yalnız B. */
  mix: number;
  /** B'nin basını kes (iki bas üst üste binmesin). */
  bassCut: boolean;
  /** Remiks açılmadan önceki ses düzeyi: A'nın düzeyi buna göre hesaplanır. */
  baseVol: number;
  /** Bpm ölçümleri (bilinmiyorsa null). */
  bpmA: number | null;
  bpmB: number | null;
  /** Remiksi indirirken B'nin A'ya göre yeri: A'nın `aMs` anında B `bMs` noktasındaydı. */
  link: { aMs: number; bMs: number } | null;
  busy: string;
  /** B'nin sesi: 0 normal, 1 vokalsiz (karaoke), 2 vokal öne. */
  voice: 0 | 1 | 2;
  /** B EQ (dB, -24 kesik .. +6). */
  eqLow: number;
  eqMid: number;
  eqHigh: number;
  /** Tek düğmeli filtre: -1 alçak geçiren (boğuk) .. 0 kapalı .. 1 yüksek geçiren (ince). */
  filter: number;
  /** Vuruşa bağlı yankı ve hol (0..1). */
  echo: number;
  echoBeat: number;
  reverb: number;
  /** Ton koru: hız değişince perde değişmesin. */
  keyLock: boolean;
  /** Döngü (vuruş sayısı) ya da kapalı. */
  loop: { beats: number; startMs: number } | null;
  /** 4 anlık işaret (ms) — boşsa basınca konur, doluysa oraya atlar. */
  cues: (number | null)[];
  /** Otomatik geçiş biçimi ve süresi. */
  fadeStyle: FadeStyle;
  fadeSec: number;
}

export type FadeStyle = "yumusak" | "filtre" | "yanki" | "kes" | "bas";

export const deckB = createStore<DeckB>({ on: false, track: null, playing: false, posMs: 0, durMs: 0, rate: 1, mix: 0.5, bassCut: false, baseVol: settings.get().volume, bpmA: null, bpmB: null, link: null, busy: "", voice: 0, eqLow: 0, eqMid: 0, eqHigh: 0, filter: 0, echo: 0, echoBeat: 0.75, reverb: 0, keyLock: false, loop: null, cues: [null, null, null, null], fadeStyle: "yumusak", fadeSec: 8 });

let audio: HTMLAudioElement | null = null;
let gain: GainNode | null = null;
let low: BiquadFilterNode | null = null;
let ready: Promise<void> | null = null;
/** B'nin ses zinciri (karaoke, EQ, filtre, yankı, hol). */
let fx: {
  ctx: AudioContext;
  dry: GainNode;
  kar: GainNode;
  voc: GainNode;
  eq: BiquadFilterNode[];
  filt: BiquadFilterNode;
  echoD: DelayNode;
  echoFb: GainNode;
  echoW: GainNode;
  revW: GainNode;
  out: AudioNode;
} | null = null;

/** Karışıma göre iki kanalın düzeyi (DJ mikserlerindeki gibi: ortada ikisi de tam). */
export const mixGains = (m: number) => ({ a: Math.min(1, 2 * (1 - m)), b: Math.min(1, 2 * m) });

function el() {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "auto";
  audio.crossOrigin = "anonymous";
  (audio as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = false;
  audio.addEventListener("timeupdate", () => deckB.set({ posMs: audio!.currentTime * 1000 }));
  audio.addEventListener("durationchange", () => isFinite(audio!.duration) && deckB.set({ durMs: audio!.duration * 1000 }));
  audio.addEventListener("play", () => deckB.set({ playing: true }));
  audio.addEventListener("pause", () => deckB.set({ playing: false }));
  audio.addEventListener("ended", () => deckB.set({ playing: false }));
  return audio;
}

async function graph() {
  if (ready) return ready;
  ready = (async () => {
    const { ctx, input } = await mixInput();
    const src = ctx.createMediaElementSource(el());
    low = ctx.createBiquadFilter();
    low.type = "highpass";
    low.frequency.value = 20;
    gain = ctx.createGain();
    src.connect(low);
    const head = buildFx(ctx, low);
    head.connect(gain).connect(input);
    setKasetExtraLive(() => deckB.get().playing);
    applyLevels();
  })();
  return ready;
}

/** B'nin ses zinciri: ses (normal / vokalsiz / vokal öne) → EQ → filtre → kuru + yankı + hol. */
function buildFx(ctx: AudioContext, from: AudioNode): AudioNode {
  // Vokalsiz: ortadaki ses (vokal) L−R ile silinir; bas ve davul ortada olduğu için alt
  // frekanslar ayrıca geri eklenir. Vokal öne: ortanın konuşma bandı öne çıkarılır.
  const split = ctx.createChannelSplitter(2);
  from.connect(split);
  const side = ctx.createGain();
  const inv = ctx.createGain();
  inv.gain.value = -1;
  split.connect(side, 0);
  split.connect(inv, 1).connect(side);
  const mid = ctx.createGain();
  mid.gain.value = 0.5;
  split.connect(mid, 0);
  split.connect(mid, 1);
  const lowKeep = ctx.createBiquadFilter();
  lowKeep.type = "lowpass";
  lowKeep.frequency.value = 160;
  mid.connect(lowKeep);
  const kar = ctx.createGain();
  kar.gain.value = 0;
  const sideG = ctx.createGain();
  sideG.gain.value = 0.8;
  side.connect(sideG).connect(kar);
  lowKeep.connect(kar);
  const vHp = ctx.createBiquadFilter();
  vHp.type = "highpass";
  vHp.frequency.value = 180;
  const vLp = ctx.createBiquadFilter();
  vLp.type = "lowpass";
  vLp.frequency.value = 6000;
  const vPk = ctx.createBiquadFilter();
  vPk.type = "peaking";
  vPk.frequency.value = 2500;
  vPk.gain.value = 4;
  const voc = ctx.createGain();
  voc.gain.value = 0;
  // ortadan yanları çıkar: vokal öne çıkar, yanlardaki enstrümanlar azalır
  const sideCut = ctx.createGain();
  sideCut.gain.value = -0.6;
  side.connect(sideCut);
  const vocMix = ctx.createGain();
  mid.connect(vocMix);
  sideCut.connect(vocMix);
  vocMix.connect(vHp).connect(vLp).connect(vPk).connect(voc);
  const dry = ctx.createGain();
  from.connect(dry);
  const sum = ctx.createGain();
  dry.connect(sum);
  kar.connect(sum);
  voc.connect(sum);
  // EQ
  const eq = (["lowshelf", "peaking", "highshelf"] as BiquadFilterType[]).map((type, i) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = [180, 1000, 4500][i];
    if (type === "peaking") f.Q.value = 0.8;
    return f;
  });
  sum.connect(eq[0]).connect(eq[1]).connect(eq[2]);
  const filt = ctx.createBiquadFilter();
  filt.type = "lowpass";
  filt.frequency.value = 22000;
  filt.Q.value = 1.2;
  eq[2].connect(filt);
  const out = ctx.createGain();
  filt.connect(out);
  // yankı (vuruşa bağlı), geri beslemede boğulur
  const echoD = ctx.createDelay(3);
  const echoFb = ctx.createGain();
  const echoLp = ctx.createBiquadFilter();
  echoLp.type = "lowpass";
  echoLp.frequency.value = 3500;
  const echoW = ctx.createGain();
  echoW.gain.value = 0;
  filt.connect(echoD);
  echoD.connect(echoLp).connect(echoFb).connect(echoD);
  echoLp.connect(echoW).connect(out);
  // hol: yapay oda yanıtı (2,8 sn sönen gürültü)
  const conv = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 2.8);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  conv.buffer = ir;
  const revW = ctx.createGain();
  revW.gain.value = 0;
  filt.connect(conv).connect(revW).connect(out);
  fx = { ctx, dry, kar, voc, eq, filt, echoD, echoFb, echoW, revW, out };
  applyFx();
  return out;
}

const beatSec = () => 60 / ((deckB.get().bpmB ?? 120) * deckB.get().rate);

function applyFx() {
  if (!fx) return;
  const s = deckB.get();
  const t = fx.ctx.currentTime;
  const to = (p: AudioParam, v: number, k = 0.04) => p.setTargetAtTime(v, t, k);
  to(fx.dry.gain, s.voice === 0 ? 1 : 0);
  to(fx.kar.gain, s.voice === 1 ? 1.2 : 0);
  to(fx.voc.gain, s.voice === 2 ? 1.4 : 0);
  [s.eqLow, s.eqMid, s.eqHigh].forEach((g, i) => to(fx!.eq[i].gain, g));
  const f = s.filter;
  if (Math.abs(f) < 0.02) {
    fx.filt.type = "lowpass";
    to(fx.filt.frequency, 22000, 0.02);
  } else if (f < 0) {
    fx.filt.type = "lowpass";
    to(fx.filt.frequency, 20000 * Math.pow(250 / 20000, -f), 0.02);
  } else {
    fx.filt.type = "highpass";
    to(fx.filt.frequency, 20 * Math.pow(6000 / 20, f), 0.02);
  }
  to(fx.echoD.delayTime, Math.min(2.9, beatSec() * s.echoBeat), 0.05);
  to(fx.echoFb.gain, s.echo * 0.6);
  to(fx.echoW.gain, s.echo * 0.8);
  to(fx.revW.gain, s.reverb * 0.6);
}

export function setFxB(p: Partial<Pick<DeckB, "voice" | "eqLow" | "eqMid" | "eqHigh" | "filter" | "echo" | "echoBeat" | "reverb">>) {
  deckB.set(p);
  applyFx();
}

/** B'nin bütün ses ayarlarını sıfırla. */
export function resetFxB() {
  setFxB({ voice: 0, eqLow: 0, eqMid: 0, eqHigh: 0, filter: 0, echo: 0, echoBeat: 0.75, reverb: 0 });
}

export function setKeyLock(on: boolean) {
  deckB.set({ keyLock: on });
  if (audio) (audio as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = on;
}

// ---- döngü ----

let loopRaf = 0;
function loopTick() {
  const l = deckB.get().loop;
  if (!l || !audio) return;
  const len = beatSec() * l.beats;
  const start = l.startMs / 1000;
  if (audio.currentTime >= start + len || audio.currentTime < start - 0.05) audio.currentTime = start + ((audio.currentTime - start) % len + len) % len;
  loopRaf = requestAnimationFrame(loopTick);
}

/** B'yi şu andan başlayarak `beats` vuruşluk döngüye al (aynı düğmeye yine basınca çıkar). */
export function setLoop(beats: number | null) {
  cancelAnimationFrame(loopRaf);
  const cur = deckB.get().loop;
  if (beats == null || !audio || (cur && cur.beats === beats)) {
    deckB.set({ loop: null });
    return null;
  }
  // döngü değişince başlangıç aynı kalsın (2 → 4 vuruş gibi)
  deckB.set({ loop: { beats, startMs: cur ? cur.startMs : audio.currentTime * 1000 } });
  loopRaf = requestAnimationFrame(loopTick);
  return beats;
}

// ---- anlık işaretler ----

/** Boş işarete basınca şimdiki yeri kaydeder, doluysa oraya atlar. `clear` işareti siler. */
export function hitCue(i: number, clear = false) {
  const cues = [...deckB.get().cues];
  if (clear) cues[i] = null;
  else if (cues[i] == null) cues[i] = audio ? audio.currentTime * 1000 : 0;
  else {
    seekB(cues[i]!);
    if (!deckB.get().playing) void playB();
  }
  deckB.set({ cues });
  return cues[i];
}

// ---- fren ----

/** Plak freni: B 1 saniyede yavaşlayıp durur. */
export function brakeB(sec = 1) {
  if (!audio || audio.paused) return;
  const a = audio;
  const src = a.src;
  const r0 = deckB.get().rate;
  const lock = deckB.get().keyLock;
  (a as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = false;
  const release = () => {
    a.playbackRate = r0;
    (a as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = lock;
  };
  const t0 = performance.now();
  const step = () => {
    // fren sürerken B'ye başka şarkı kondu: yenisini yavaşlatma
    if (a.src !== src) return;
    // fren bitmeden durduruldu: hız eski yerine dönsün, yeniden başlatılınca yavaşlayıp durmasın
    if (a.paused) return release();
    const k = Math.min(1, (performance.now() - t0) / (sec * 1000));
    a.playbackRate = Math.max(0.0625, r0 * (1 - k * k));
    if (k < 1) requestAnimationFrame(step);
    else {
      a.pause();
      release();
    }
  };
  requestAnimationFrame(step);
}

// ---- efekt sesleri ----

export type Pad = "korna" | "siren" | "lazer" | "alkis" | "bom" | "rewind";

/** Mikserin girişine kısa bir efekt sesi çal (sentezlenir, dosya gerekmez). */
export async function playPad(p: Pad) {
  const { ctx, input } = await mixInput();
  const t = ctx.currentTime + 0.01;
  const out = ctx.createGain();
  out.connect(input);
  const vol = (deckB.get().baseVol / 100) * 0.5;
  const osc = (type: OscillatorType, f: number, a: number, b: number) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, a);
    o.connect(out);
    o.start(a);
    o.stop(b);
    return o;
  };
  const env = (a: number, d: number, peak = vol) => {
    out.gain.setValueAtTime(0, a);
    out.gain.linearRampToValueAtTime(peak, a + 0.01);
    out.gain.setTargetAtTime(0, a + d, d * 0.25);
  };
  const noise = (dur: number) => {
    const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const n = ctx.createBufferSource();
    n.buffer = b;
    return n;
  };
  if (p === "korna") {
    // hava kornası: üç sert testere dişi, kesik kesik
    for (let k = 0; k < 3; k++) {
      const a = t + k * 0.28;
      for (const f of [466, 554, 698]) osc("sawtooth", f, a, a + (k === 2 ? 0.6 : 0.22));
    }
    out.gain.setValueAtTime(vol * 0.35, t);
    out.gain.setTargetAtTime(0, t + 1.05, 0.08);
  } else if (p === "siren") {
    const o = osc("square", 600, t, t + 2.2);
    for (let k = 0; k < 4; k++) {
      o.frequency.linearRampToValueAtTime(1300, t + k * 0.5 + 0.25);
      o.frequency.linearRampToValueAtTime(600, t + k * 0.5 + 0.5);
    }
    out.gain.setValueAtTime(vol * 0.25, t);
    out.gain.setTargetAtTime(0, t + 2, 0.06);
  } else if (p === "lazer") {
    for (let k = 0; k < 3; k++) {
      const o = osc("sawtooth", 2400, t + k * 0.12, t + k * 0.12 + 0.18);
      o.frequency.exponentialRampToValueAtTime(140, t + k * 0.12 + 0.18);
    }
    out.gain.setValueAtTime(vol * 0.35, t);
    out.gain.setTargetAtTime(0, t + 0.5, 0.05);
  } else if (p === "alkis") {
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1500;
    bp.Q.value = 0.8;
    bp.connect(out);
    for (let k = 0; k < 4; k++) {
      const n = noise(0.12);
      const g = ctx.createGain();
      n.connect(g).connect(bp);
      const a = t + k * beatSec() * 0.5;
      g.gain.setValueAtTime(1, a);
      g.gain.setTargetAtTime(0, a + 0.01, 0.03);
      n.start(a);
    }
    out.gain.setValueAtTime(vol * 1.2, t);
  } else if (p === "bom") {
    const o = osc("sine", 120, t, t + 1.2);
    o.frequency.exponentialRampToValueAtTime(35, t + 1);
    env(t, 0.5, vol * 1.4);
  } else {
    // geri sarma: aşağı inen hızlı süpürme + hışırtı
    const o = osc("sawtooth", 900, t, t + 0.7);
    o.frequency.exponentialRampToValueAtTime(60, t + 0.7);
    env(t, 0.5, vol * 0.3);
  }
  setTimeout(() => out.disconnect(), 3500);
}

/**
 * Remiks A'nın düzeyini ses ayarı üzerinden kısar. Uygulama remiks açıkken kapanırsa kısık düzey
 * kalıcı olmasın diye asıl düzey ayrıca saklanır; loadSettings açılışta geri koyar.
 */
function keepBaseVol() {
  try {
    if (deckB.get().on) localStorage.setItem(REMIX_VOL_KEY, String(deckB.get().baseVol));
    else localStorage.removeItem(REMIX_VOL_KEY);
  } catch {}
}

function applyLevels() {
  const s = deckB.get();
  const g = mixGains(s.on ? s.mix : 0.5);
  if (gain) gain.gain.setTargetAtTime((s.baseVol / 100) * g.b, gain.context.currentTime, 0.03);
  if (low) low.frequency.setTargetAtTime(s.bassCut ? 220 : 20, low.context.currentTime, 0.05);
  if (s.on) setVolume(Math.round(s.baseVol * g.a));
}

/** B'nin A'ya göre yerini kaydet (indirirken iki şarkı aynı yerden üst üste gelsin). */
function relink() {
  if (!audio || !deckB.get().track) return;
  deckB.set({ link: { aMs: positionNow(), bMs: audio.currentTime * 1000 } });
}

export async function setRemix(on: boolean) {
  const s = deckB.get();
  if (on === s.on) return;
  if (on) deckB.set({ on: true, baseVol: settings.get().volume || 60 });
  else {
    setVolume(s.baseVol);
    deckB.set({ on: false });
  }
  keepBaseVol();
  applyLevels();
}

export async function loadB(t: KasetTrack, play = true) {
  await graph();
  const a = el();
  a.src = fileSrc(t.path);
  a.playbackRate = deckB.get().rate;
  cancelAnimationFrame(loopRaf);
  (a as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = deckB.get().keyLock;
  deckB.set({ track: t, posMs: 0, durMs: t.duration_ms, bpmB: null, link: null, loop: null, cues: [null, null, null, null] });
  // tempo arkada ölçülsün: döngü ve yankı vuruşa otursun
  measureBpm(t)
    .then((bpm) => deckB.get().track?.id === t.id && (deckB.set({ bpmB: bpm }), applyFx()))
    .catch(() => {});
  if (!deckB.get().on) await setRemix(true);
  if (play) await playB();
}

export async function playB() {
  if (!deckB.get().track) return;
  await graph();
  await el().play().catch(() => {});
  relink();
}

export function pauseB() {
  audio?.pause();
}

export function toggleB() {
  if (deckB.get().playing) pauseB();
  else void playB();
}

export function seekB(ms: number) {
  if (!audio || !deckB.get().track) return;
  audio.currentTime = Math.max(0, ms / 1000);
  deckB.set({ posMs: ms });
  relink();
}

export function nudgeB(ms: number) {
  if (!audio) return;
  seekB(audio.currentTime * 1000 + ms);
}

export function setRateB(r: number) {
  const rate = Math.max(0.85, Math.min(1.15, Math.round(r * 1000) / 1000));
  deckB.set({ rate });
  if (audio) audio.playbackRate = rate;
  applyFx();
  relink();
}

export function setMix(m: number) {
  deckB.set({ mix: Math.max(0, Math.min(1, m)) });
  applyLevels();
}

/** Remiks açıkken ses düğmesi A'nın değil ikisinin ortak düzeyini ayarlar. */
export function setBaseVol(v: number) {
  deckB.set({ baseVol: Math.max(0, Math.min(100, Math.round(v))) });
  keepBaseVol();
  applyLevels();
}

export function setBassCut(on: boolean) {
  deckB.set({ bassCut: on });
  applyLevels();
}

let fadeRaf = 0;
let echoTimer: number | undefined;
/** Süren geçişten önceki ayarlar: geçiş bitmeden yenisi başlarsa ya da yarıda kesilirse bunlara dönülür. */
let fadeKeep: Partial<Pick<DeckB, "filter" | "echo" | "bassCut">> | null = null;
function endFade() {
  cancelAnimationFrame(fadeRaf);
  clearTimeout(echoTimer);
  if (!fadeKeep) return;
  const { bassCut, ...fx } = fadeKeep;
  fadeKeep = null;
  setFxB(fx);
  if (bassCut !== undefined) setBassCut(bassCut);
}
export const FADE_STYLES: { id: FadeStyle; label: string; tip: string }[] = [
  { id: "yumusak", label: "YUMUŞAK", tip: "İki şarkı yavaşça yer değiştirir" },
  { id: "filtre", label: "FİLTRELİ", tip: "B ince bir filtreyle girer / çıkar" },
  { id: "yanki", label: "YANKILI", tip: "B çıkarken yankıyla söner" },
  { id: "bas", label: "BAS TAKASI", tip: "B basız girer, yarıda bas el değiştirir" },
  { id: "kes", label: "KESME", tip: "Vuruşta anında geçiş" },
];

export function setFade(p: { fadeStyle?: FadeStyle; fadeSec?: number }) {
  deckB.set(p);
}

/** Karışımı seçili biçimde öbür tarafa kaydır (otomatik geçiş). */
export function autoFade(sec = deckB.get().fadeSec) {
  endFade();
  const s0 = deckB.get();
  const from = s0.mix;
  const to = from < 0.5 ? 1 : 0;
  const style = s0.fadeStyle;
  if (style === "kes") {
    setMix(to);
    return to;
  }
  const keep = { filter: s0.filter, echo: s0.echo, bassCut: s0.bassCut };
  // yalnız bu biçimin değiştirdiği ayar: geçiş sürerken elle yapılan diğer değişiklikler kalsın
  fadeKeep = style === "filtre" ? { filter: keep.filter } : style === "yanki" ? { echo: keep.echo } : style === "bas" ? { bassCut: keep.bassCut } : null;
  const toB = to === 1;
  const t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / (sec * 1000));
    const e = 0.5 - Math.cos(k * Math.PI) / 2;
    setMix(from + (to - from) * e);
    if (style === "filtre") setFxB({ filter: toB ? 0.85 * (1 - e) : 0.85 * e });
    if (style === "yanki" && !toB) setFxB({ echo: Math.min(0.85, keep.echo + e * 1.5) });
    if (style === "bas") setBassCut(toB ? e < 0.5 : e >= 0.5);
    if (k < 1) fadeRaf = requestAnimationFrame(step);
    else {
      if (style === "filtre") setFxB({ filter: toB ? 0 : keep.filter });
      if (style === "yanki") echoTimer = window.setTimeout(endFade, 2500);
      else fadeKeep = null;
      if (style === "bas") setBassCut(toB ? false : keep.bassCut);
    }
  };
  fadeRaf = requestAnimationFrame(step);
  return to;
}

/** İkisini aynı anda baştan başlat. */
export async function restartBoth(seekA: (ms: number) => void) {
  seekA(0);
  seekB(0);
  await playB();
  deckB.set({ link: { aMs: 0, bMs: 0 } });
}

/** DJ görünümü kaç kez kapandı: uzun süren hazırlıklar arada kapanınca vazgeçsin. */
let closes = 0;
export const deckCloses = () => closes;

/** DJ görünümünden çıkınca: B'yi durdur, ses düzeyini geri ver. */
export function closeB() {
  closes++;
  endFade();
  cancelAnimationFrame(loopRaf);
  deckB.set({ loop: null });
  pauseB();
  if (deckB.get().on) setVolume(deckB.get().baseVol);
  deckB.set({ on: false, playing: false });
  keepBaseVol();
}

export const coverB = () => {
  const t = deckB.get().track;
  return t ? coverSrc(t) : null;
};

// ---- bpm ölçümü ----

const bpmCache = new Map<string, number | null>();
/** Başka yerde ölçülmüş tempoyu kaydet (aynı dosya ikinci kez çözülmesin). */
export function primeBpm(id: string, bpm: number | null) {
  bpmCache.set(id, bpm);
}
/** Kaset dosyasının temposunu tahmin eder (vuruş enerjisinin öz ilintisi). Bulamazsa null. */
export async function measureBpm(t: KasetTrack): Promise<number | null> {
  if (bpmCache.has(t.id)) return bpmCache.get(t.id)!;
  const raw = await (await fetch(fileSrc(t.path))).arrayBuffer();
  const sr = 22050;
  const dec = await new OfflineAudioContext(1, 1, sr).decodeAudioData(raw);
  // ortadan en çok 60 saniye: girişler ve bitişler temposuz olabilir
  const len = Math.min(dec.duration, 60);
  const start = Math.max(0, dec.duration / 2 - len / 2);
  const off = new OfflineAudioContext(1, Math.ceil(len * sr), sr);
  const src = off.createBufferSource();
  src.buffer = dec;
  const lp = off.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 180;
  src.connect(lp).connect(off.destination);
  src.start(0, start, len);
  const x = (await off.startRendering()).getChannelData(0);
  const hop = 256;
  const n = Math.floor(x.length / hop);
  const env = new Float32Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = 0; j < hop; j++) e += x[i * hop + j] * x[i * hop + j];
    e = Math.sqrt(e / hop);
    env[i] = Math.max(0, e - prev);
    prev = e;
  }
  const fps = sr / hop;
  let best = 0,
    bestLag = 0;
  for (let bpm = 70; bpm <= 180; bpm += 0.5) {
    const lag = (60 / bpm) * fps;
    const l0 = Math.floor(lag),
      fr = lag - l0;
    let s = 0;
    for (let i = 0; i + l0 + 1 < n; i++) s += env[i] * (env[i + l0] * (1 - fr) + env[i + l0 + 1] * fr);
    // yarı/iki katı karışmasın diye 90..150 aralığına hafif öncelik
    s *= bpm >= 88 && bpm <= 150 ? 1.08 : 1;
    if (s > best) {
      best = s;
      bestLag = bpm;
    }
  }
  const out = best > 0 ? bestLag : null;
  bpmCache.set(t.id, out);
  return out;
}

/** İki şarkının temposunu ölçüp B'nin hızını A'ya eşitler. A kaset değilse yalnız B ölçülür. */
export async function syncTempo(): Promise<string> {
  const b = deckB.get().track;
  if (!b) return "ÖNCE B'YE ŞARKI YÜKLE";
  deckB.set({ busy: "TEMPO ÖLÇÜLÜYOR" });
  try {
    // Spotify çalarken en son çalınmış kasetin temposuna eşlenmesin
    const a = player.get().source === "kaset" ? kaset.get().current : null;
    const [ba, bb] = await Promise.all([a ? measureBpm(a) : Promise.resolve(null), measureBpm(b)]);
    if (deckB.get().track?.id !== b.id) return "B DEĞİŞTİ, YENİDEN DENE";
    deckB.set({ bpmA: ba, bpmB: bb });
    if (!bb) return "B'NİN TEMPOSU BULUNAMADI";
    if (!ba) return `B ${Math.round(bb)} BPM · A SPOTIFY'DAN, TEMPOSU ÖLÇÜLEMEZ`;
    // yarım/çift tempo eşleşmesini de dene, en az değişeni seç
    const cands = [ba / bb, (ba * 2) / bb, ba / (bb * 2)].filter((r) => r >= 0.85 && r <= 1.15);
    if (!cands.length) return `A ${Math.round(ba)} · B ${Math.round(bb)} BPM · FARK ÇOK BÜYÜK`;
    const r = cands.sort((p, q) => Math.abs(p - 1) - Math.abs(q - 1))[0];
    setRateB(r);
    return `TEMPO EŞLENDİ · A ${Math.round(ba)} · B ${Math.round(bb)} → %${Math.round(r * 100)}`;
  } finally {
    deckB.set({ busy: "" });
  }
}
