// DJ görünümünün B deck'i: çalan şarkının (A) üstüne ikinci bir şarkı çalarak remiks yapar.
// B her zaman bir kaset şarkısıdır (bilgisayardaki dosya ya da YouTube'dan Kasetler'e inen şarkı);
// Spotify akışı ikinci kez çalınamaz. B, DJ mikserinin girişine bağlanır: EQ, filtre, yankı ve
// hazır karışımlar ikisine birden uygulanır. Crossfader remiks modunda A ↔ B karışımını yapar.
import { createStore } from "./store";
import { coverSrc, kaset, mixInput, setKasetExtraLive, type KasetTrack } from "./kaset";
import { fileSrc } from "./tauri";
import { positionNow, setVolume } from "./player";
import { settings } from "./settings";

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
}

export const deckB = createStore<DeckB>({ on: false, track: null, playing: false, posMs: 0, durMs: 0, rate: 1, mix: 0.5, bassCut: false, baseVol: settings.get().volume, bpmA: null, bpmB: null, link: null, busy: "" });

let audio: HTMLAudioElement | null = null;
let gain: GainNode | null = null;
let low: BiquadFilterNode | null = null;
let ready: Promise<void> | null = null;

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
    src.connect(low).connect(gain).connect(input);
    setKasetExtraLive(() => deckB.get().playing);
    applyLevels();
  })();
  return ready;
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
  applyLevels();
}

export async function loadB(t: KasetTrack, play = true) {
  await graph();
  const a = el();
  a.src = fileSrc(t.path);
  a.playbackRate = deckB.get().rate;
  deckB.set({ track: t, posMs: 0, durMs: t.duration_ms, bpmB: null, link: null });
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
  relink();
}

export function setMix(m: number) {
  deckB.set({ mix: Math.max(0, Math.min(1, m)) });
  applyLevels();
}

/** Remiks açıkken ses düğmesi A'nın değil ikisinin ortak düzeyini ayarlar. */
export function setBaseVol(v: number) {
  deckB.set({ baseVol: Math.max(0, Math.min(100, Math.round(v))) });
  applyLevels();
}

export function setBassCut(on: boolean) {
  deckB.set({ bassCut: on });
  applyLevels();
}

let fadeRaf = 0;
/** Karışımı birkaç saniyede öbür tarafa kaydır (otomatik geçiş). */
export function autoFade(sec = 8) {
  cancelAnimationFrame(fadeRaf);
  const from = deckB.get().mix;
  const to = from < 0.5 ? 1 : 0;
  const t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / (sec * 1000));
    setMix(from + (to - from) * (0.5 - Math.cos(k * Math.PI) / 2));
    if (k < 1) fadeRaf = requestAnimationFrame(step);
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

/** DJ görünümünden çıkınca: B'yi durdur, ses düzeyini geri ver. */
export function closeB() {
  cancelAnimationFrame(fadeRaf);
  pauseB();
  if (deckB.get().on) setVolume(deckB.get().baseVol);
  deckB.set({ on: false, playing: false });
}

export const coverB = () => {
  const t = deckB.get().track;
  return t ? coverSrc(t) : null;
};

// ---- bpm ölçümü ----

const bpmCache = new Map<string, number | null>();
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
    const a = kaset.get().current;
    const [ba, bb] = await Promise.all([a ? measureBpm(a) : Promise.resolve(null), measureBpm(b)]);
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
