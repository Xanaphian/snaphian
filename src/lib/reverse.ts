// DJ görünümünün GERİ ÇAL tuşu: basılı tutulduğu sürece şarkı tersine, kesintisiz çalar
// (plağı elle geri çevirmek gibi; saniye saniye atlamaz). Ses işi iki yerde yapılır:
// kaset ve librespot sesi tarayıcıda (rev-worklet.js), Soloist sesi Rust'taki yardımcı
// süreçte (fxdsp.rs > Rev). Bu dosya ikisine de aynı komutları verir, tamponun ne kadar
// geçmiş tuttuğunu izler ve bırakınca kaynağı geri dönülen yere sarar.
import { createStore } from "./store";
import { revBus } from "./djfx";
import { kaset, revMessage } from "./kaset";
import { invoke, isTauri } from "./tauri";
import { player, positionNow, seek, speedNow } from "./player";
import { engineName, soloist } from "./soloist";
import { soloistCapturing } from "./soloistFx";

/** Tampon 30 sn tutar; biraz pay bırak. */
const HIST_MS = 29000;
/** Hızlanma süresi (worklet ve Rust ile aynı). */
const RAMP_MS = 60;

export const revState = createStore<{ on: boolean; posMs: number | null }>({ on: false, posMs: null });

type Msg = { arm?: boolean; clear?: boolean; rev?: boolean; maxBackMs?: number; settleMs?: number };
function send(m: Msg) {
  revMessage(m);
  if (!isTauri) return;
  const cmd = m.arm !== undefined ? `arm ${m.arm ? 1 : 0}` : m.clear ? "clear" : m.rev ? `on ${Math.round(m.maxBackMs ?? 0)}` : `off ${Math.round(m.settleMs ?? 0)}`;
  invoke("fx_capture_rev", { cmd }).catch(() => {});
}

const isKaset = () => player.get().source === "kaset" && !!kaset.get().current;
const playing = () => (isKaset() ? kaset.get().playing : soloist.get().status === "playing");
const trackKey = () => (isKaset() ? `k:${kaset.get().current?.id}` : `s:${soloist.get().item?.uri ?? ""}`);
/** Sarma komutundan sonra yeni yerin sesi kaç ms'de gelir (tahmin). */
const seekLatency = () => (isKaset() ? 50 : engineName() === "librespot" ? 350 : 300);

let timer: ReturnType<typeof setInterval> | null = null;
let histMs = 0;
let lastPos = 0;
let lastAt = 0;
let lastKey = "";
let armed = false;
/** Kendi sarmamızdan sonra bir süre "biri sardı" sanma. */
let ignoreUntil = 0;
let busyUntil = 0;
/** maxBack: tampondaki süre (ms); şarkıdaki karşılığı hızla (rate) çarpılır. */
let press: { p0: number; maxBack: number; t0: number; rate: number } | null = null;
let raf = 0;

function clear() {
  histMs = 0;
  send({ clear: true });
}
function setArm(on: boolean) {
  if (on === armed) return;
  armed = on;
  revBus.set({ arm: on });
  send({ arm: on });
}

function tick() {
  if (press || performance.now() < busyUntil) return;
  const t = performance.now();
  const pos = positionNow();
  const key = trackKey();
  const pl = playing();
  if (key !== lastKey) {
    lastKey = key;
    clear();
  } else if (pl && armed && t > ignoreUntil) {
    const dt = t - lastAt;
    // Konum beklenenden çok farklı: biri sardı, tampondaki geçmiş artık bu yerin geçmişi değil.
    if (Math.abs(pos - (lastPos + dt * speedNow())) > 900) clear();
    else histMs = Math.min(HIST_MS, histMs + dt);
  }
  setArm(pl);
  lastPos = pos;
  lastAt = t;
}

/** DJ görünümü açılınca: çalan sesi tampona yazmaya başla. */
export function startRevTracking() {
  revBus.set({ hold: true });
  lastKey = "";
  lastAt = performance.now();
  lastPos = positionNow();
  tick();
  timer = setInterval(tick, 100);
}

export function stopRevTracking() {
  if (press) stopRev();
  if (timer) clearInterval(timer);
  timer = null;
  setArm(false);
  clear();
  revBus.set({ hold: false, arm: false });
}

/** Basılı tutulan süreye göre ne kadar geri gidildi (ms). */
function backAt(heldMs: number, maxBack: number) {
  const b = heldMs < RAMP_MS ? (heldMs * heldMs) / (2 * RAMP_MS) : heldMs - RAMP_MS / 2;
  return Math.min(maxBack, b);
}

/** Tuşa basıldı. Geri çalınamıyorsa nedenini döndürür. */
export function startRev(): string | null {
  if (press || performance.now() < busyUntil) return null;
  if (!playing()) return "ÖNCE ŞARKIYI ÇAL";
  if (isTauri && !isKaset() && engineName() === "soloist" && !soloistCapturing()) return "GERİ ÇAL HAZIRLANIYOR, BİRAZDAN DENE";
  tick();
  const p0 = positionNow();
  const rate = speedNow();
  const maxBack = Math.min(p0 / rate, histMs);
  if (maxBack < 250) return "GERİ ÇALACAK SES YOK (ŞARKI YENİ BAŞLADI)";
  press = { p0, maxBack, t0: performance.now(), rate };
  send({ rev: true, maxBackMs: maxBack });
  revState.set({ on: true, posMs: p0 });
  const step = () => {
    if (!press) return;
    revState.set({ posMs: press.p0 - backAt(performance.now() - press.t0, press.maxBack) * press.rate });
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return null;
}

/** Tuş bırakıldı: geri dönülen yerden ileri çal. */
export function stopRev() {
  if (!press) return;
  cancelAnimationFrame(raf);
  const { p0, maxBack, t0, rate } = press;
  press = null;
  const back = backAt(performance.now() - t0, maxBack);
  const lat = seekLatency();
  const settle = Math.max(2 * RAMP_MS, lat);
  // Bırakınca okuma başı 2×RAMP içinde ileri döner (net yer değişmez), köprüde tampondan
  // ileri çalar; köprü bitince canlı ses tam o yerden gelsin diye kaynak şimdi sarılır.
  const target = Math.max(0, p0 + (lat - back - 2 * RAMP_MS) * rate);
  send({ rev: false, settleMs: settle });
  seek(target);
  histMs = Math.max(0, histMs - back);
  busyUntil = performance.now() + settle + 50;
  ignoreUntil = busyUntil + 1200;
  lastPos = target;
  lastAt = performance.now();
  revState.set({ on: false, posMs: p0 - back * rate });
  setTimeout(() => {
    lastPos = positionNow();
    lastAt = performance.now();
    revState.set({ posMs: null });
  }, settle + 50);
}
