// AKILLI REMİKS: tek tuşla iki şarkıyı da ayarlar.
// A (çalan şarkı) ölçülür: kasetse dosyadan, Spotify'sa birkaç saniye dinlenerek. Kasetlerdeki
// şarkıların temposu, vuruş yeri ve tonu çıkarılır (sonuç saklanır, ikinci basışta hızlıdır),
// A'ya en uyan şarkı B'ye yüklenir. Sonra B'nin hızı A'ya eşitlenir, ton korunur, bası kesilir,
// vuruşları A'nın vuruşlarına hizalanır ve karışım yavaşça ortaya getirilir.
// Hiçbir şey çalmıyorsa A da kasetlerden seçilip başlatılır.
import { createStore } from "./store";
import { getAnalyser, kaset, playKaset, type KasetTrack } from "./kaset";
import { fileSrc } from "./tauri";
import { player, positionNow } from "./player";
import { soloist } from "./soloist";
import { closeB, deckB, deckCloses, loadB, pauseB, playB, primeBpm, resetFxB, seekB, setBassCut, setFade, setFxB, setKeyLock, setLoop, setMix, setRateB } from "./deckB";

export interface Analysis {
  bpm: number | null;
  /** İlk vuruşun yeri (saniye, vuruş aralığına göre). */
  phase: number;
  /** Ton: 0 = Do … 11 = Si. */
  key: number | null;
  minor: boolean;
  /** Ortalama yükseklik (0..1). */
  rms: number;
}

export interface SmartResult {
  a: string;
  b: string;
  score: number;
}

export const smart = createStore<{ busy: boolean; last: SmartResult | null }>({ busy: false, last: null });

const CACHE_KEY = "dalga.rmxAnalysis.v1";
let cache: Record<string, Analysis> | null = null;
function store(): Record<string, Analysis> {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}") ?? {};
  } catch {
    cache = {};
  }
  return cache!;
}
/** Eski sürümler okunamayan dosyayı da boş ölçümle kalıcı yazıyordu: onlar yeniden ölçülür. */
const measured = (a: Analysis | undefined) => !!a && (a.bpm !== null || a.key !== null || a.rms > 0);
function remember(id: string, a: Analysis) {
  const c = store();
  c[id] = a;
  // çok büyümesin: en eski kayıtlar atılır
  const ids = Object.keys(c);
  if (ids.length > 3000) for (const k of ids.slice(0, ids.length - 3000)) delete c[k];
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch {
    /* dolu */
  }
}

// ---- ton ----

const NAMES = ["Do", "Do#", "Re", "Re#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"];
// Krumhansl-Schmuckler ton profilleri
const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function corr(x: number[], y: number[]) {
  const mx = x.reduce((s, v) => s + v, 0) / 12;
  const my = y.reduce((s, v) => s + v, 0) / 12;
  let n = 0,
    dx = 0,
    dy = 0;
  for (let i = 0; i < 12; i++) {
    n += (x[i] - mx) * (y[i] - my);
    dx += (x[i] - mx) ** 2;
    dy += (y[i] - my) ** 2;
  }
  return dx && dy ? n / Math.sqrt(dx * dy) : 0;
}

/** 12 perdelik renk dağılımından tonu bulur. */
export function keyFromChroma(ch: number[]): { key: number | null; minor: boolean } {
  if (!ch.some((v) => v > 0)) return { key: null, minor: false };
  let best = -2,
    key = 0,
    minor = false;
  for (let k = 0; k < 12; k++) {
    const rot = ch.map((_, i) => ch[(i + k) % 12]);
    const a = corr(rot, MAJ);
    const b = corr(rot, MIN);
    if (a > best) (best = a), (key = k), (minor = false);
    if (b > best) (best = b), (key = k), (minor = true);
  }
  return { key, minor };
}

/** Camelot çarkındaki yer (1..12, A = minör, B = majör). */
export const camelot = (key: number, minor: boolean) => (((key * 7) % 12) + (minor ? 4 : 7)) % 12 + 1;
export const keyLabel = (a: Pick<Analysis, "key" | "minor">) => (a.key == null ? "?" : `${NAMES[a.key]} ${a.minor ? "minör" : "majör"} · ${camelot(a.key, a.minor)}${a.minor ? "A" : "B"}`);

/** İki tonun uyumu (0..1): Camelot çarkında aynı yer ya da komşu en iyisi. */
export function keyMatch(a: Analysis, b: Analysis): number {
  if (a.key == null || b.key == null) return 0.5;
  const ca = camelot(a.key, a.minor);
  const cb = camelot(b.key, b.minor);
  const d = Math.min((ca - cb + 12) % 12, (cb - ca + 12) % 12);
  if (a.minor === b.minor) return d === 0 ? 1 : d === 1 ? 0.85 : d === 2 ? 0.45 : 0.1;
  return d === 0 ? 0.8 : 0.15;
}

/** B'nin hızı A'ya nasıl eşitlenir (yarım/çift tempo dahil): oran ve ne kadar uyduğu. */
export function tempoMatch(ba: number | null, bb: number | null): { rate: number; score: number } | null {
  if (!ba || !bb) return null;
  const cands = [ba / bb, (ba * 2) / bb, ba / (bb * 2)].filter((r) => r >= 0.85 && r <= 1.15);
  if (!cands.length) return null;
  const rate = cands.sort((p, q) => Math.abs(p - 1) - Math.abs(q - 1))[0];
  return { rate, score: Math.max(0, 1 - Math.abs(rate - 1) / 0.1) };
}

// ---- ölçüm ----

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang),
      wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1,
        ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k,
          b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** Vuruş zarfından tempo ve ilk vuruşun yeri (zarf saniyede `fps` örnek). */
export function beatFromEnvelope(env: Float32Array, fps: number): { bpm: number | null; phase: number } {
  const n = env.length;
  let best = 0,
    bpm = 0;
  for (let b = 70; b <= 180; b += 0.5) {
    const lag = (60 / b) * fps;
    const l0 = Math.floor(lag),
      fr = lag - l0;
    let s = 0;
    for (let i = 0; i + l0 + 1 < n; i++) s += env[i] * (env[i + l0] * (1 - fr) + env[i + l0 + 1] * fr);
    s *= b >= 88 && b <= 150 ? 1.08 : 1;
    if (s > best) (best = s), (bpm = b);
  }
  if (!best) return { bpm: null, phase: 0 };
  // ince ayar: kaba tempo çevresinde vuruş tarağını en iyi oturtan tempo ve yer
  // (1 BPM hata bir dakikada yarım vuruş kayma demek, hizalama için ince ayar şart)
  let bestO = 0,
    bestS = -1,
    bestBpm = bpm;
  for (let b = bpm - 1; b <= bpm + 1.0001; b += 0.02) {
    const period = (60 / b) * fps;
    for (let o = 0; o < period; o += 0.5) {
      let s = 0,
        c = 0;
      for (let p = o; p < n - 1; p += period, c++) {
        const i = Math.floor(p),
          f = p - i;
        s += env[i] * (1 - f) + env[i + 1] * f;
      }
      s /= c || 1;
      if (s > bestS) (bestS = s), (bestO = o), (bestBpm = b);
    }
  }
  return { bpm: Math.round(bestBpm * 100) / 100, phase: bestO / fps };
}

/** Kaset dosyasını çözüp temposunu, vuruş yerini ve tonunu çıkarır (sonuç saklanır). */
export async function analyzeTrack(t: KasetTrack): Promise<Analysis> {
  const hit = store()[t.id];
  if (hit && measured(hit)) return hit;
  const raw = await (await fetch(fileSrc(t.path))).arrayBuffer();
  const sr = 22050;
  const dec = await new OfflineAudioContext(1, 1, sr).decodeAudioData(raw);
  const len = Math.min(dec.duration, 60);
  const start = Math.max(0, dec.duration / 2 - len / 2);
  // vuruş: basın enerji artışları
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
  const beat = beatFromEnvelope(env, sr / hop);
  // ton: aynı bölümün 12 perdeye dağılımı
  const chans = Array.from({ length: dec.numberOfChannels }, (_, c) => dec.getChannelData(c));
  const N = 4096;
  const s0 = Math.floor(start * sr);
  const s1 = Math.min(chans[0].length, s0 + Math.floor(len * sr));
  const chroma = new Array(12).fill(0);
  const re = new Float64Array(N),
    im = new Float64Array(N);
  const binPc: number[] = [];
  for (let k = 0; k < N / 2; k++) {
    const f = (k * sr) / N;
    binPc[k] = f < 60 || f > 2100 ? -1 : (Math.round(12 * Math.log2(f / 440)) + 9 + 1200) % 12;
  }
  let rmsSum = 0,
    rmsN = 0;
  for (let p = s0; p + N <= s1; p += N) {
    for (let i = 0; i < N; i++) {
      let v = 0;
      for (const ch of chans) v += ch[p + i];
      v /= chans.length;
      rmsSum += v * v;
      re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
      im[i] = 0;
    }
    rmsN += N;
    fft(re, im);
    for (let k = 1; k < N / 2; k++) if (binPc[k] >= 0) chroma[binPc[k]] += Math.sqrt(re[k] * re[k] + im[k] * im[k]);
  }
  const key = keyFromChroma(chroma);
  // vuruş yeri dosyanın başına göre
  const period = beat.bpm ? 60 / beat.bpm : 0;
  const phase = period ? (((start + beat.phase) % period) + period) % period : 0;
  const out: Analysis = { bpm: beat.bpm, phase, ...key, rms: rmsN ? Math.sqrt(rmsSum / rmsN) : 0 };
  remember(t.id, out);
  return out;
}

/** Spotify'dan çalan A'yı birkaç saniye dinleyip tempo, vuruş yeri ve ton tahmin eder. */
export async function listenA(sec = 8): Promise<Analysis | null> {
  const an = getAnalyser();
  if (!an) return null;
  const sr = an.context.sampleRate;
  const fbins = an.frequencyBinCount;
  const spec = new Float32Array(fbins);
  const lowTop = Math.max(2, Math.round((180 * an.fftSize) / sr));
  const samples: { pos: number; e: number }[] = [];
  const chroma = new Array(12).fill(0);
  const binPc: number[] = [];
  for (let k = 0; k < fbins; k++) {
    const f = (k * sr) / an.fftSize;
    binPc[k] = f < 200 || f > 2500 ? -1 : (Math.round(12 * Math.log2(f / 440)) + 9 + 1200) % 12;
  }
  let prevLow: Float32Array | null = null;
  await new Promise<void>((done) => {
    const t0 = performance.now();
    const id = window.setInterval(() => {
      an.getFloatFrequencyData(spec);
      const lin = new Float32Array(lowTop);
      let flux = 0;
      for (let k = 0; k < lowTop; k++) {
        lin[k] = Math.pow(10, spec[k] / 20);
        if (prevLow) flux += Math.max(0, lin[k] - prevLow[k]);
      }
      prevLow = lin;
      for (let k = lowTop; k < fbins; k++) if (binPc[k] >= 0) chroma[binPc[k]] += Math.pow(10, spec[k] / 20);
      samples.push({ pos: positionNow() / 1000, e: flux });
      if (performance.now() - t0 > sec * 1000) {
        clearInterval(id);
        done();
      }
    }, 10);
  });
  if (samples.length < 100 || !samples.some((s) => s.e > 0)) return null;
  // şarkı saniyesine göre eşit aralıklı zarf (100 örnek/sn)
  const fps = 100;
  const p0 = samples[0].pos;
  const n = Math.floor((samples[samples.length - 1].pos - p0) * fps);
  if (n < 200) return null;
  const env = new Float32Array(n);
  for (const s of samples) {
    const i = Math.round((s.pos - p0) * fps);
    if (i >= 0 && i < n) env[i] = Math.max(env[i], s.e);
  }
  const beat = beatFromEnvelope(env, fps);
  if (!beat.bpm) return null;
  const period = 60 / beat.bpm;
  return { bpm: beat.bpm, phase: (((p0 + beat.phase) % period) + period) % period, ...keyFromChroma(chroma), rms: 0 };
}

// ---- seçim ve kurulum ----

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

const spotifyPlaying = () => {
  const st = soloist.get().status;
  return st === "playing" || st === "buffering";
};

/** A'nın şimdiki vuruşuna göre B'nin nereden çalması gerektiği (ms). */
function alignedB(a: Analysis, b: Analysis, rate: number): number {
  const pa = 60 / a.bpm!;
  const pb = 60 / b.bpm!;
  const posA = positionNow() / 1000;
  // A'nın bir sonraki vuruşuna kalan süre
  const dt = pa - ((((posA - a.phase) % pa) + pa) % pa);
  // B o anda bir vuruşta olsun
  const k = Math.ceil((dt * rate - b.phase) / pb);
  return (b.phase + k * pb - dt * rate) * 1000;
}

let rampRaf = 0;
function rampMix(to: number, sec: number) {
  cancelAnimationFrame(rampRaf);
  const from = deckB.get().mix;
  let set = from;
  const at = deckCloses();
  const t0 = performance.now();
  const step = () => {
    // crossfader bu arada elle oynatıldıysa (ya da DJ kapandıysa) karışma
    if (deckB.get().mix !== set || at !== deckCloses()) return;
    const k = Math.min(1, (performance.now() - t0) / (sec * 1000));
    setMix((set = from + (to - from) * (0.5 - Math.cos(k * Math.PI) / 2)));
    if (k < 1) rampRaf = requestAnimationFrame(step);
  };
  rampRaf = requestAnimationFrame(step);
}

const busy = (s: string) => deckB.set({ busy: s });

/**
 * Tek tuşla remiks: A'yı ölç, kasetlerden en uyan B'yi seç, hız/ton/bas/vuruş ayarla, karıştır.
 * Dönen yazı ekranda gösterilir.
 */
export async function smartRemix(): Promise<string> {
  if (smart.get().busy) return "AKILLI REMİKS ZATEN ÇALIŞIYOR";
  const tracks = kaset.get().library.tracks;
  if (tracks.length < 2) return "KASETLERDE EN AZ 2 ŞARKI OLMALI · GETİR İLE İNDİR";
  smart.set({ busy: true });
  // Ölçüm uzun sürebilir: bu arada DJ görünümünden çıkıldıysa B arkadan çalmaya başlamasın
  const at = deckCloses();
  const left = () => at !== deckCloses();
  const LEFT = "AKILLI REMİKS BIRAKILDI";
  try {
    cancelAnimationFrame(rampRaf);
    // B dinlemeyi bozmasın: eskisini durdur
    pauseB();
    setLoop(null);
    const kasetA = player.get().source === "kaset" ? kaset.get().current : null;
    let aTrack: KasetTrack | null = kasetA && kaset.get().playing ? kasetA : null;
    let a: Analysis | null = null;
    if (aTrack) {
      busy("A ÖLÇÜLÜYOR");
      a = await analyzeTrack(aTrack).catch(() => null);
    } else if (spotifyPlaying()) {
      busy("A DİNLENİYOR…");
      a = await listenA().catch(() => null);
    } else {
      // hiçbir şey çalmıyor: A'yı da biz seçelim (önceden ölçülmüş, temposu belli olanlardan)
      const known = tracks.filter((t) => store()[t.id]?.bpm);
      const pool = known.length >= 2 ? known : tracks;
      aTrack = pool[Math.floor(Math.random() * pool.length)];
      busy("A ÖLÇÜLÜYOR");
      a = await analyzeTrack(aTrack).catch(() => null);
      if (left()) return LEFT;
      playKaset(
        tracks.map((t) => t.id),
        aTrack.id,
      );
      await sleep(400);
    }

    // adaylar: önce ölçülmüşler, sonra ölçülmemişlerden en fazla 16 tane (her basışta başkaları)
    const currentB = deckB.get().track?.id;
    const others = tracks.filter((t) => t.id !== aTrack?.id && t.id !== currentB);
    const pool = others.length ? others : tracks.filter((t) => t.id !== aTrack?.id);
    const cached = pool.filter((t) => measured(store()[t.id]));
    const fresh = pool.filter((t) => !measured(store()[t.id])).sort(() => Math.random() - 0.5).slice(0, 16);
    let done = 0;
    for (const t of fresh) {
      if (left()) return LEFT;
      busy(`KASETLER ÖLÇÜLÜYOR ${++done}/${fresh.length}`);
      await analyzeTrack(t).catch(() => {}); // okunamayan dosya (takılı olmayan disk) bu seferlik atlanır
    }
    const scored = [...cached, ...fresh.filter((t) => measured(store()[t.id]))]
      .map((t) => {
        const b = store()[t.id];
        const tm = a ? tempoMatch(a.bpm, b.bpm) : null;
        const km = a ? keyMatch(a, b) : 0.5;
        const en = a?.rms && b.rms ? 1 - Math.min(1, Math.abs(Math.log(a.rms / b.rms)) / 1.5) : 0.5;
        // temposu tutmayan en sona düşer
        const score = (tm ? 0.55 * tm.score : a?.bpm ? -1 : 0) + 0.35 * km + 0.1 * en;
        return { t, b, tm, score: score + Math.random() * 0.04 };
      })
      .sort((p, q) => q.score - p.score);
    const pick = scored[0];
    if (!pick) return "UYGUN ŞARKI BULUNAMADI";

    if (left()) return LEFT;

    // B'yi kur
    busy("B AYARLANIYOR");
    if (pick.b.bpm) primeBpm(pick.t.id, pick.b.bpm);
    await loadB(pick.t, false);
    if (left()) return (closeB(), LEFT);
    resetFxB();
    setKeyLock(true);
    setRateB(pick.tm?.rate ?? 1);
    setBassCut(true);
    setFxB({ eqMid: -3 });
    setFade({ fadeStyle: "bas", fadeSec: 16 });
    setMix(0);
    const canAlign = !!(a?.bpm && pick.b.bpm && pick.tm);
    const target = canAlign ? alignedB(a!, pick.b, pick.tm!.rate) : 0;
    seekB(Math.max(0, target));
    await playB();
    if (left()) return (closeB(), LEFT);
    if (canAlign) {
      // çalmaya başlarken gecikme olur: oturduktan sonra vuruşu yeniden hizala (B henüz sessiz)
      await sleep(350);
      seekB(Math.max(0, alignedB(a!, pick.b, pick.tm!.rate)));
    }
    if (left()) return LEFT;
    rampMix(0.5, 6);

    const score = Math.round(Math.max(0, Math.min(1, pick.score)) * 100);
    const aName = aTrack?.title ?? "Spotify";
    smart.set({
      last: {
        a: a ? `${aName} · ${a.bpm ? `${Math.round(a.bpm)} BPM` : "tempo ?"} · ${keyLabel(a)}` : `${aName} · ölçülemedi`,
        b: `${pick.t.title} · ${pick.b.bpm ? `${Math.round(pick.b.bpm * (pick.tm?.rate ?? 1))} BPM` : "tempo ?"} · ${keyLabel(pick.b)}`,
        score,
      },
    });
    if (!a) return `AKILLI REMİKS · B: ${pick.t.title.toLocaleUpperCase("tr-TR")} · A ÖLÇÜLEMEDİ, VURUŞU EL İLE HİZALA`;
    return `AKILLI REMİKS · B: ${pick.t.title.toLocaleUpperCase("tr-TR")} · UYUM %${score}`;
  } finally {
    busy("");
    smart.set({ busy: false });
  }
}
