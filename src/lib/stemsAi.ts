// Parçalar, yapay zekâ ile: Logic Pro'nun Stem Splitter'ı gibi şarkıyı bir sinir ağıyla
// vokal / davul / bas / diğer olarak ayırır. Model HT-Demucs (Meta, MIT lisanslı), ONNX hali
// (StemSplitio/htdemucs-onnx); ilk kullanımda bir kez indirilir (~166 MB) ve bilgisayarda çalışır
// (ekran kartı varsa WebGPU, yoksa işlemci). Ayırma şarkı başına bir kez yapılır, parçalar önbellekte
// saklanır; sonra seçili parçaların karışımı çalınır (kapatılan parça hiç duyulmaz).
// Spotify şarkıları kopya korumalıdır: aynı şarkı adıyla YouTube'dan Kasetler'e indirilir, o ayrılır.
import type * as Ort from "onnxruntime-web/webgpu";
// wasm dosyası açıkça verilir (Vite paketlerken yolu kaybolmasın)
import ortWasm from "../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url";
import { createStore } from "./store";
import { fileSrc, invoke, isTauri, logLine } from "./tauri";
import { importSearch, kaset, playKaset, seekKaset, swapKasetSrc, type KasetTrack } from "./kaset";
import { STEMS, setStems, stems } from "./stems";
import { player, positionNow } from "./player";
import { soloist } from "./soloist";
import { toast } from "./ui";
import { listen } from "@tauri-apps/api/event";

const SR = 44100;
/** Modelin bir seferde işlediği uzunluk (7,8 sn). */
const SEG = 343980;
/** Parçalar arası örtüşme (yumuşak geçiş). */
const OV = Math.floor(SEG / 4);
const STEP = SEG - OV;
/** Modelin çıkış sırası: drums, bass, other, vocals → bizim bitlerimiz (1 vokal, 2 davul, 4 bas, 8 diğer). */
const OUT_BITS = [2, 4, 8, 1];

export interface AiState {
  /** idle: bir şey yok; model: model iniyor; work: ayrılıyor; ready: çalan şarkı ayrıldı; error */
  status: "idle" | "download" | "model" | "work" | "ready" | "error";
  /** 0..100 */
  pct: number;
  trackId: string | null;
  msg: string;
}

export const ai = createStore<AiState>({ status: "idle", pct: 0, trackId: null, msg: "" });

/** Çalan şarkının parçaları (16 bit, ara katmanlı stereo), bitlere göre. */
let cur: { id: string; frames: number; parts: Map<number, Int16Array> } | null = null;
let blobUrl: string | null = null;
let session: Ort.InferenceSession | null = null;
let ortP: Promise<typeof Ort> | null = null;
/** onnxruntime yalnız Parçalar ilk kullanılınca yüklenir (uygulama açılışını yavaşlatmasın). */
const ortLib = () =>
  (ortP ??= import("onnxruntime-web/webgpu").then((ort) => {
    ort.env.wasm.wasmPaths = { wasm: ortWasm };
    return ort;
  }));
export const loadOrt = ortLib;
let running: Promise<void> | null = null;
/** Son başarısız işin anahtarı: aynı şarkı için kendiliğinden tekrar denenmez (sonsuz döngü RAM'i şişiriyordu). */
let failedKey = "";
/** Model bu bilgisayarda açılamadıysa (desteklenmeyen işlem) bu oturumda bir daha denenmez. */
let modelBroken = "";

/** Modeli bellekten at: ekran kartı ve işlemci belleği (yüzlerce MB) geri verilsin. */
async function releaseSession() {
  const s = session;
  session = null;
  if (s) await s.release().catch(() => {});
}

/** Parçalar kapatıldığında çalan şarkının ayrılmış seslerini de bellekten at (diskte duruyorlar). */
function dropCur() {
  cur = null;
  if (blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl = null;
}

// ---- model ----

async function getSession(): Promise<Ort.InferenceSession> {
  if (session) return session;
  if (modelBroken) throw new Error(modelBroken);
  try {
    return await openSession();
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    if (/Can't create a session/i.test(m)) modelBroken = "Yapay zekâ modeli bu bilgisayarda açılamadı";
    throw e;
  }
}

async function openSession(): Promise<Ort.InferenceSession> {
  const ort = await ortLib();
  ai.set({ status: "model", pct: 0, msg: "Yapay zekâ modeli hazırlanıyor" });
  const un = await listen<{ stage: string; pct: number | null }>("kaset-stage", (e) => {
    if (e.payload.stage === "model") ai.set({ status: "model", pct: Math.round(e.payload.pct ?? 0), msg: "Yapay zekâ modeli indiriliyor (bir kez, ~166 MB)" });
  });
  let path: string;
  try {
    path = await invoke<string>("stems_model");
  } finally {
    un();
  }
  ai.set({ status: "model", pct: 100, msg: "Yapay zekâ modeli yükleniyor" });
  const buf = await (await fetch(fileSrc(path))).arrayBuffer();
  ort.env.wasm.numThreads = 1;
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  const adapter = gpu ? await gpu.requestAdapter().catch(() => null) : null;
  if (adapter) {
    try {
      session = await ort.InferenceSession.create(buf, { executionProviders: ["webgpu"], graphOptimizationLevel: "all" });
      logLine("parçalar: model ekran kartında (WebGPU) açıldı");
      return session;
    } catch (e) {
      logLine(`parçalar: WebGPU açılamadı (${e}), işlemci kullanılıyor`);
    }
  }
  // işlemcide çalışırken arayüz donmasın: hesap ayrı bir işçide
  if (!adapter) ort.env.wasm.proxy = true;
  session = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
  logLine("parçalar: model işlemcide açıldı");
  return session;
}

// ---- dosyalar ----

let dirP: Promise<string> | null = null;
const dir = () => (dirP ??= invoke<string>("stems_dir"));
const sep = () => (navigator.userAgent.includes("Windows") ? "\\" : "/");
const partPath = async (id: string, bit: number) => `${await dir()}${sep()}${id.replace(/[^A-Za-z0-9_-]/g, "_")}.${STEMS.find((s) => s.bit === bit)!.id}.wav`;

function wav(pcm: Int16Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + pcm.byteLength);
  const v = new DataView(out.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + pcm.byteLength, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, SR, true);
  v.setUint32(28, SR * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, pcm.byteLength, true);
  out.set(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), 44);
  return out;
}

async function saveParts(id: string, parts: Map<number, Int16Array>) {
  const { invoke: rawInvoke } = await import("@tauri-apps/api/core");
  for (const [bit, pcm] of parts) {
    const p = await partPath(id, bit);
    await rawInvoke("save_bytes", wav(pcm), { headers: { "x-path": encodeURIComponent(p) } });
  }
}

async function loadParts(id: string): Promise<Map<number, Int16Array> | null> {
  const parts = new Map<number, Int16Array>();
  for (const s of STEMS) {
    try {
      const r = await fetch(fileSrc(await partPath(id, s.bit)));
      if (!r.ok) return null;
      const b = await r.arrayBuffer();
      if (b.byteLength < 44) return null;
      parts.set(s.bit, new Int16Array(b.slice(44)));
    } catch {
      return null;
    }
  }
  return parts;
}

// ---- ayırma ----

async function decode(t: KasetTrack): Promise<[Float32Array, Float32Array]> {
  const raw = await (await fetch(fileSrc(t.path))).arrayBuffer();
  const buf = await new OfflineAudioContext(2, 1, SR).decodeAudioData(raw);
  const l = buf.getChannelData(0);
  const r = buf.numberOfChannels > 1 ? buf.getChannelData(1) : l;
  return [l, r];
}

async function separate(t: KasetTrack): Promise<Map<number, Int16Array>> {
  const sess = await getSession();
  ai.set({ status: "work", pct: 0, trackId: t.id, msg: "Parçalara ayrılıyor" });
  const [L, R] = await decode(t);
  return splitBuffers(await ortLib(), sess, L, R, (pct) => ai.set({ pct }));
}

/** Model 7,8 sn'lik parçalarla çalışır; parçalar örtüşerek işlenir ve yumuşak geçişle birleştirilir. */
export async function splitBuffers(ort: typeof Ort, sess: Ort.InferenceSession, L: Float32Array, R: Float32Array, onPct: (pct: number) => void): Promise<Map<number, Int16Array>> {
  const n = L.length;
  const parts = new Map<number, Int16Array>(OUT_BITS.map((b) => [b, new Int16Array(n * 2)]));
  const outs = OUT_BITS.map((b) => parts.get(b)!);
  // önceki parçanın örtüşen kuyruğu: [stem][kanal][OV]
  let tail: Float32Array | null = null;
  const chunks = Math.max(1, Math.ceil((n - OV) / STEP));
  const put = (o: Int16Array, i: number, v: number) => (o[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32767))));
  for (let c = 0; c < chunks; c++) {
    const start = c * STEP;
    const len = Math.min(SEG, n - start);
    // her seferinde yeni dizi: işçi iş parçacığına aktarılınca eskisi kullanılamaz
    const input = new Float32Array(2 * SEG);
    input.set(L.subarray(start, start + len), 0);
    input.set(R.subarray(start, start + len), SEG);
    const res = await sess.run({ mix: new ort.Tensor("float32", input, [1, 2, SEG]) });
    const y = (res.stems ?? Object.values(res)[0]).data as Float32Array; // [1,4,2,SEG]
    const last = c === chunks - 1;
    const nextTail = new Float32Array(4 * 2 * OV);
    for (let s = 0; s < 4; s++) {
      const o = outs[s];
      for (let ch = 0; ch < 2; ch++) {
        const base = (s * 2 + ch) * SEG;
        const tb = (s * 2 + ch) * OV;
        for (let j = 0; j < len; j++) {
          let v = y[base + j];
          if (tail && j < OV) {
            const r = (j + 0.5) / OV;
            v = tail[tb + j] * (1 - r) + v * r;
          }
          if (!last && j >= STEP) nextTail[tb + j - STEP] = v;
          else put(o, (start + j) * 2 + ch, v);
        }
      }
    }
    tail = last ? null : nextTail;
    onPct(Math.round(((c + 1) / chunks) * 100));
  }
  return parts;
}

// ---- çalma ----

function mixUrl(): string | null {
  if (!cur) return null;
  const off = stems.get().off;
  if (!off) return null;
  const out = new Int16Array(cur.frames * 2);
  for (const [bit, p] of cur.parts) {
    if (off & bit) continue;
    for (let i = 0; i < out.length; i++) {
      const v = out[i] + p[i];
      out[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
    }
  }
  if (blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl = URL.createObjectURL(new Blob([wav(out)], { type: "audio/wav" }));
  return blobUrl;
}

function apply() {
  const t = kaset.get().current;
  if (!t || player.get().source !== "kaset") return;
  if (!stems.get().off) {
    swapKasetSrc(null);
    return;
  }
  if (cur?.id === t.id) swapKasetSrc(mixUrl());
}

/** Çalan kaset için parçaları hazırla (önbellekte yoksa ayır), sonra seçimi uygula. */
async function prepare(t: KasetTrack) {
  if (cur?.id === t.id) return apply();
  let parts = await loadParts(t.id);
  if (!parts) {
    parts = await separate(t);
    saveParts(t.id, parts).catch((e) => logLine(`parçalar: kaydedilemedi: ${e}`));
  }
  const frames = parts.get(1)!.length / 2;
  cur = { id: t.id, frames, parts };
  ai.set({ status: "ready", pct: 100, trackId: t.id, msg: "" });
  toast("Parçalar hazır", "ok");
  // ayırma sürerken şarkı değiştiyse bu sonucu çalma
  if (kaset.get().current?.id === t.id) apply();
}

/** Spotify'dan çalan şarkıyı Kasetler'e indirip aynı yerden kaset olarak sürdür. */
async function fromSpotify() {
  const it = soloist.get().item;
  if (!it) return;
  const pos = positionNow();
  ai.set({ status: "download", pct: 0, msg: "Spotify şarkısı korumalı; YouTube'dan Kasetler'e indiriliyor" });
  const t = await importSearch(`${it.artists.map((a) => a.name).join(", ")} - ${it.name}`);
  if (!t) throw new Error("Şarkı YouTube'da bulunamadı");
  await prepareFor(t);
  playKaset([t.id], t.id);
  setTimeout(() => seekKaset(pos), 800);
}

async function prepareFor(t: KasetTrack) {
  if (cur?.id === t.id) return;
  let parts = await loadParts(t.id);
  if (!parts) {
    parts = await separate(t);
    saveParts(t.id, parts).catch((e) => logLine(`parçalar: kaydedilemedi: ${e}`));
  }
  cur = { id: t.id, frames: parts.get(1)!.length / 2, parts };
  ai.set({ status: "ready", pct: 100, trackId: t.id, msg: "" });
}

function run(key: string, job: () => Promise<void>) {
  if (running) return;
  running = job()
    .catch((e) => {
      logLine(`parçalar: ${e}`);
      failedKey = key;
      ai.set({ status: "error", msg: String((e as Error)?.message ?? e) });
      toast(`Parçalara ayrılamadı: ${(e as Error)?.message ?? e}`, "error", undefined, 7000);
      // seçimi geri al: şarkı normal çalsın, arka planda tekrar tekrar denenmesin
      setStems(0);
    })
    .finally(async () => {
      // model yalnız ayırma sırasında bellekte dursun
      await releaseSession();
      running = null;
      // beklerken şarkı ya da seçim değiştiyse yeniden bak
      sync();
    });
}

function sync() {
  if (!isTauri) return;
  const off = stems.get().off;
  const src = player.get().source;
  const t = kaset.get().current;
  if (!off) {
    if (src === "kaset" && t) swapKasetSrc(null);
    if (!running) dropCur();
    return;
  }
  if (running) return;
  if (src === "kaset" && t) {
    if (cur?.id === t.id) apply();
    else {
      const key = `kaset:${t.id}`;
      if (key === failedKey) return;
      if (modelBroken) {
        failedKey = key;
        toast(`Parçalara ayrılamadı: ${modelBroken}`, "error", undefined, 7000);
        setStems(0);
        return;
      }
      toast("Parçalara ayrılıyor; ilk seferde yapay zekâ modeli iner, biraz sürebilir", "info", undefined, 5000);
      run(key, () => prepare(t));
    }
  } else if (src === "spotify" && soloist.get().item) {
    const key = `spotify:${soloist.get().item!.uri}`;
    if (key === failedKey) return;
    if (modelBroken) {
      failedKey = key;
      toast(`Parçalara ayrılamadı: ${modelBroken}`, "error", undefined, 7000);
      setStems(0);
      return;
    }
    toast("Spotify şarkısı korumalı: YouTube'dan Kasetler'e indirilip ayrılacak", "info", undefined, 6000);
    run(key, fromSpotify);
  }
}

let lastKey = "";
let lastOff = 0;
export function initStemsAi() {
  if (!isTauri) return;
  const check = () => {
    const o = stems.get().off;
    // kullanıcı parçaları yeniden seçtiyse bir kez daha denemeye izin ver
    if (o && !lastOff) failedKey = "";
    lastOff = o;
    const k = `${stems.get().off}|${player.get().source}|${kaset.get().current?.id ?? ""}|${player.get().source === "spotify" ? soloist.get().item?.uri ?? "" : ""}`;
    if (k === lastKey) return;
    lastKey = k;
    sync();
  };
  stems.sub(check);
  kaset.sub(check);
  player.sub(check);
  soloist.sub(check);
}

/** Menülerde gösterilecek kısa durum (boşsa gösterme). */
export function aiLabel(s: AiState = ai.get()): string {
  if (s.status === "download") return "Kasetler'e indiriliyor…";
  if (s.status === "model") return s.pct > 0 && s.pct < 100 ? `Model iniyor %${s.pct}` : "Model hazırlanıyor…";
  if (s.status === "work") return `Ayrılıyor %${s.pct}`;
  if (s.status === "error") return `Hata: ${s.msg}`;
  return "";
}
