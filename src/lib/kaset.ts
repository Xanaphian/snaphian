// Kaset çalar: bilgisayardaki ses dosyalarını WebView içinde çalar.
// Ses yolu: <audio> → AudioWorklet (efektler) → Analyser (görselleştirici) → hoparlör
import { createStore } from "./store";
import { createDjChain } from "./djfx";
import { createEqChain, eqNeeded, eqParams, type EqChain } from "./eq";
import { fileSrc, invoke, isTauri, logLine } from "./tauri";
import { settings, setSetting, type FxMode } from "./settings";
import { createTempoRoom, type TempoRoom } from "./tempo";
import fxUrl from "./fx-worklet.js?url";
import pcmUrl from "./pcm-worklet.js?url";
import revUrl from "./rev-worklet.js?url";

export interface KasetTrack {
  id: string;
  path: string;
  title: string;
  artist: string;
  album: string;
  duration_ms: number;
  cover: string | null;
  added_at: number;
}

export interface Tape {
  id: string;
  name: string;
  track_ids: string[];
  color?: string | null;
  /** YouTube oynatma listesinden geldiyse listenin bağlantısı. */
  source?: string | null;
}

export interface KasetLibrary {
  tracks: KasetTrack[];
  tapes: Tape[];
}

interface KasetState {
  library: KasetLibrary;
  loaded: boolean;
  queue: string[]; // çalma sırası (id)
  index: number;
  playing: boolean;
  current: KasetTrack | null;
  positionMs: number;
  durationMs: number;
  tapeId: string | null;
  error: string | null;
}

export const kaset = createStore<KasetState>({
  library: { tracks: [], tapes: [] },
  loaded: false,
  queue: [],
  index: -1,
  playing: false,
  current: null,
  positionMs: 0,
  durationMs: 0,
  tapeId: null,
  error: null,
});

export const coverSrc = (t: KasetTrack | null | undefined) => (t?.cover ? fileSrc(t.cover) : undefined);

export async function loadKaset() {
  try {
    const lib = await invoke<KasetLibrary>("kaset_list");
    kaset.set({ library: lib, loaded: true });
  } catch (e) {
    kaset.set({ loaded: true, error: String(e) });
  }
}

export async function importPaths(paths: string[]) {
  const r = await invoke<{ added: KasetTrack[]; skipped: string[]; library: KasetLibrary }>("kaset_import", { paths });
  kaset.set({ library: r.library });
  return r;
}

export async function importUrl(url: string) {
  const r = await invoke<{ added: KasetTrack[]; skipped: string[]; library: KasetLibrary }>("kaset_import_url", { url });
  kaset.set({ library: r.library });
  return r;
}

export interface PlaylistResult {
  library: KasetLibrary;
  tape_id: string;
  name: string;
  total: number;
  added: number;
  failed: string[];
  cancelled: boolean;
}

/** YouTube oynatma listesindeki bütün şarkıları indirip bir kasete koyar (tapeId verilirse o kaseti günceller). */
export async function importPlaylist(url: string, tapeId: string | null = null, color: string | null = null, account = false): Promise<PlaylistResult> {
  const r = await invoke<PlaylistResult>("kaset_import_playlist", { url, tapeId, color, account });
  kaset.set({ library: r.library });
  return r;
}

export async function cancelPlaylist() {
  await invoke("kaset_playlist_cancel");
}

/** Adıyla YouTube'da arar (ilk sonuç), MP3 olarak indirip Kasetler'e ekler; eklenen (ya da zaten olan) şarkıyı döndürür. */
export async function importSearch(query: string): Promise<KasetTrack | null> {
  const r = await invoke<{ added: KasetTrack[]; skipped: string[]; library: KasetLibrary }>("kaset_import_search", { query });
  kaset.set({ library: r.library });
  return r.added[0] ?? r.library.tracks.find((t) => r.skipped.includes(t.path)) ?? null;
}

export async function removeTracks(ids: string[]) {
  if (kaset.get().current && ids.includes(kaset.get().current!.id)) stopKaset();
  const lib = await invoke<KasetLibrary>("kaset_remove", { ids });
  kaset.set((s) => {
    // Çalan şarkının önünden silinenler kadar sıra numarası da geri kayar (yoksa sonraki/önceki yanlış şarkıya gider).
    const gone = s.index > 0 ? s.queue.slice(0, s.index).filter((q) => ids.includes(q)).length : 0;
    return { library: lib, queue: s.queue.filter((q) => !ids.includes(q)), index: s.index - gone };
  });
}

/** Diskte artık bulunmayan dosyaları kitaplıktan ve sıradan çıkar; kaç dosya çıktığını döndürür. */
export async function pruneMissing(): Promise<number> {
  const r = await invoke<{ library: KasetLibrary; removed: number }>("kaset_prune");
  kaset.set((s) => {
    const known = new Set(r.library.tracks.map((t) => t.id));
    const gone = s.index > 0 ? s.queue.slice(0, s.index).filter((q) => !known.has(q)).length : 0;
    // Çalan şarkının kendisi de gittiyse "sonraki" bir şarkı atlamasın
    const self = s.index >= 0 && s.index < s.queue.length && !known.has(s.queue[s.index]) ? 1 : 0;
    return { library: r.library, queue: s.queue.filter((q) => known.has(q)), index: s.index - gone - self };
  });
  return r.removed;
}

export async function editTrack(id: string, title: string, artist: string, album: string) {
  const lib = await invoke<KasetLibrary>("kaset_edit", { id, title, artist, album });
  kaset.set((s) => ({ library: lib, current: s.current?.id === id ? lib.tracks.find((t) => t.id === id) ?? s.current : s.current }));
}

export async function saveTapes(tapes: Tape[]) {
  const lib = await invoke<KasetLibrary>("kaset_save_tapes", { tapes });
  kaset.set({ library: lib });
}

// ---- Ses motoru ----

let audio: HTMLAudioElement | null = null;
let ctx: AudioContext | null = null;
let fxNode: AudioWorkletNode | null = null;
let analyser: AnalyserNode | null = null;
let graphReady: Promise<void> | null = null;
let onStartHook: (() => void) | null = null;
/** Art arda açılamayan dosya sayısı. */
let failStreak = 0;
/** Her yüklemede artar: hızlı geçişte eski "çal" isteğinin sonucu yok sayılır. */
let loadSeq = 0;

/** Kaset çalmaya başlayınca Spotify'ı durdurmak için. */
export function setKasetStartHook(fn: () => void) {
  onStartHook = fn;
}

let onEndHook: (() => boolean) | null = null;
/** Şarkı kendiliğinden bitince sorulur; true dönerse çalma burada durur (uyku zamanlayıcısı). */
export function setKasetEndHook(fn: () => boolean) {
  onEndHook = fn;
}

function el(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "auto";
  audio.crossOrigin = "anonymous";
  audio.addEventListener("timeupdate", () => kaset.set({ positionMs: (audio!.currentTime || 0) * 1000 }));
  audio.addEventListener("durationchange", () => {
    const d = audio!.duration;
    if (isFinite(d)) kaset.set({ durationMs: d * 1000 });
  });
  audio.addEventListener("play", () => {
    kaset.set({ playing: true });
    scheduleSleep(false);
  });
  audio.addEventListener("pause", () => {
    kaset.set({ playing: false });
    scheduleSleep(true);
  });
  audio.addEventListener("ended", () => onEnded());
  audio.addEventListener("playing", () => (failStreak = 0));
  audio.addEventListener("error", () => {
    const cur = kaset.get().current;
    if (!cur) return; // durdurulurken kaynak boşaltıldı
    kaset.set({ playing: false, error: `ÇALINAMADI: ${cur.title}` });
    logLine(`kaset error ${audio?.error?.code} ${cur.path}`);
    failStreak++;
    const seq = loadSeq;
    // Bozuk dosyada takılma: birkaç saniye sonra sıradakine geç. Art arda hepsi açılmıyorsa
    // (ör. disk takılı değil) sırayı sonsuza kadar dolaşma.
    if (failStreak >= Math.min(5, kaset.get().queue.length)) return;
    window.setTimeout(() => {
      // Bu arada başka bir şey açıldıysa (ör. Spotify şarkısı) üstüne kaset başlatma
      if (seq === loadSeq && kaset.get().current?.id === cur.id && !kaset.get().playing) nextKaset(true);
    }, 2500);
  });
  audio.volume = settings.get().volume / 100;
  setElRate(audio);
  return audio;
}

// ---- Slowed + Reverb / Speed Up ----
let kasetRate = 1;
let pcmRate = 1;
let roomAmt = 0;
let room: TempoRoom | null = null;

/** Hız plak gibi değişir: perde de hızla birlikte iner ya da çıkar. */
function setElRate(a: HTMLAudioElement) {
  a.preservesPitch = false;
  a.defaultPlaybackRate = kasetRate; // yeni şarkı yüklenince hız buna döner
  a.playbackRate = kasetRate;
}

/** Çalan kasetin hızı (1 = normal). */
export const kasetSpeed = () => kasetRate;

/** Kasetin ve librespot sesinin hızı ile oda (reverb) miktarı. tempoApply.ts çağırır. */
export function setTempoAudio(kasetR: number, pcmR: number, reverb: number) {
  if (kasetR !== kasetRate) {
    kasetRate = kasetR;
    if (audio) setElRate(audio);
  }
  if (pcmR !== pcmRate) {
    pcmRate = pcmR;
    pcmNode?.port.postMessage({ speed: pcmR });
  }
  if (reverb !== roomAmt) {
    roomAmt = reverb;
    room?.set(reverb);
  }
}

let srcNode: MediaElementAudioSourceNode | null = null;
let bus: GainNode | null = null;
/** Librespot'un Spotify sesi (WebSocket'ten gelen PCM) ve onun ses düzeyi. */
let pcmNode: AudioWorkletNode | null = null;
let pcmGain: GainNode | null = null;
/** Son birkaç saniyede librespot'tan ses geldi mi (motor uyumasın, görselleştirici gerçek sesi göstersin). */
let pcmLiveUntil = 0;
/** Soloist sesi (efekt yardımcı süreçte, hoparlöre oradan gider): yalnız görselleştirici için. */
let vizNode: AudioWorkletNode | null = null;
let vizAnalyser: AnalyserNode | null = null;
let vizLiveUntil = 0;
let pcmVolume = settings.get().volume / 100;
let wiredFx: boolean | null = null;
let djIn: AudioNode | null = null;
/** Kasetten başka bir kaynak (DJ'nin B deck'i) çalarken ses motoru uyumasın. */
let extraLive: () => boolean = () => false;
export function setKasetExtraLive(fn: () => boolean) {
  extraLive = fn;
}
/** DJ'nin B deck'i için: ses motorunu kurar, DJ mikserinin girişini döndürür (efekt ve EQ ikisine birden uygulanır). */
export async function mixInput(): Promise<{ ctx: AudioContext; input: AudioNode }> {
  await ensureGraph();
  if (ctx!.state === "suspended") await ctx!.resume().catch(() => {});
  return { ctx: ctx!, input: djIn! };
}
let sleepTimer: number | undefined;
let revNode: AudioWorkletNode | null = null;
/** Ekolayzer yalnız açıkken yola girer; kapalıyken ses hiçbir süzgeçten geçmez. */
let eqChain: EqChain | null = null;
/** Ekolayzerden sonraki düğüm (GERİ ÇAL ya da DJ mikseri). */
let afterEq: AudioNode | null = null;
let eqWired = false;
let eqOffTimer: number | undefined;
let revState: { arm: boolean } = { arm: false };
/** GERİ ÇAL düğümüne ileti (ses motoru henüz kurulmadıysa kayıt durumu saklanır). */
export function revMessage(m: { arm?: boolean; clear?: boolean; rev?: boolean; maxBackMs?: number; settleMs?: number }) {
  if (m.arm !== undefined) revState = { arm: m.arm };
  revNode?.port.postMessage(m);
}

/**
 * Ses yolu. Efekt kapalıyken dosya doğrudan hoparlöre gider (efekt işlemcisi
 * hiç çalışmaz, ses olduğu gibi kalır). Efekt açıkken araya AudioWorklet girer.
 * Analyser yalnız ölçüm yapar, sesi değiştirmez.
 */
async function ensureGraph() {
  if (graphReady) return graphReady;
  graphReady = (async () => {
    const a = el();
    // Örnekleme hızı verilmez: Windows'un çıkış aygıtıyla aynı olur, fazladan dönüştürme yapılmaz.
    ctx = new AudioContext({ latencyHint: "playback" });
    if (sinkId) applySink();
    srcNode = ctx.createMediaElementSource(a);
    bus = ctx.createGain();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.72;
    // DJ mikseri (EQ, filtre, yankı…): nötrde sesi değiştirmez
    const dj = createDjChain(ctx);
    djIn = dj.input;
    // GERİ ÇAL (DJ): kayıt kapalıyken sesi olduğu gibi geçirir. B deck mikserin girişine
    // doğrudan bağlandığı için yalnız çalan şarkı geri akar.
    try {
      await ctx.audioWorklet.addModule(revUrl);
      revNode = new AudioWorkletNode(ctx, "dalga-rev", { outputChannelCount: [2] });
      revNode.port.postMessage(revState);
      afterEq = revNode;
      revNode.connect(dj.input);
    } catch (e) {
      logLine(`rev worklet failed: ${e}`);
      afterEq = dj.input;
    }
    // Slowed / Speed Up odası: kapalıyken ses olduğu gibi geçer
    room = createTempoRoom(ctx);
    room.output.connect(afterEq);
    afterEq = room.input;
    room.set(roomAmt);
    bus.connect(afterEq);
    applyEq();
    dj.output.connect(analyser);
    analyser.connect(ctx.destination);
    try {
      await ctx.audioWorklet.addModule(fxUrl);
      fxNode = new AudioWorkletNode(ctx, "dalga-fx", { outputChannelCount: [2] });
      fxNode.port.postMessage({ mode: settings.get().fxMode, amount: settings.get().fxAmount, d16: settings.get().fx16d });
    } catch (e) {
      logLine(`fx worklet failed: ${e}`);
    }
    try {
      await ctx.audioWorklet.addModule(pcmUrl);
      pcmNode = new AudioWorkletNode(ctx, "dalga-pcm", { numberOfInputs: 0, outputChannelCount: [2] });
      pcmNode.port.postMessage({ speed: pcmRate });
      pcmGain = ctx.createGain();
      pcmGain.gain.value = pcmVolume;
      pcmNode.connect(pcmGain);
      // Görselleştirici kolu: hoparlöre bağlanmaz (analyser kendiliğinden işlenir).
      vizNode = new AudioWorkletNode(ctx, "dalga-pcm", { numberOfInputs: 0, outputChannelCount: [2] });
      vizAnalyser = ctx.createAnalyser();
      vizAnalyser.fftSize = 1024;
      vizAnalyser.smoothingTimeConstant = 0.72;
      vizNode.connect(vizAnalyser);
    } catch (e) {
      logLine(`pcm worklet failed: ${e}`);
    }
    wire(needFx());
    // Spotify çalmayı telefondan başlatınca tarayıcı motoru sesi kullanıcı dokunuşu olmadan
    // açmayabilir: ilk tıklamada ses motorunu uyandır.
    const wake = () => {
      if (ctx?.state === "suspended" && (pcmLive() || kaset.get().playing || extraLive())) ctx.resume().catch(() => {});
    };
    window.addEventListener("pointerdown", wake, true);
    window.addEventListener("keydown", wake, true);
  })();
  return graphReady;
}

/** Ekolayzeri ayarlara göre yola sok, ayarla ya da çıkar. */
function applyEq() {
  if (!ctx || !bus || !afterEq) return;
  const on = eqNeeded();
  if (!on && !eqWired) return;
  eqChain ??= createEqChain(ctx);
  clearTimeout(eqOffTimer);
  if (on && !eqWired) {
    bus.disconnect();
    bus.connect(eqChain.input);
    eqChain.output.connect(afterEq);
    eqWired = true;
  }
  eqChain.set(eqParams());
  // Kapanınca önce düzleşsin, sonra yoldan çıksın (tık sesi olmasın)
  if (!on)
    eqOffTimer = window.setTimeout(() => {
      bus!.disconnect();
      eqChain!.output.disconnect();
      bus!.connect(afterEq!);
      eqWired = false;
    }, 400);
}
let lastEq = "";
settings.sub(() => {
  const k = eqParams().join();
  if (k === lastEq) return;
  lastEq = k;
  applyEq();
});

/** Efekt yolu gerekli mi: efekt ya da 16D açıksa. */
const needFx = () => settings.get().fxMode !== "off" || settings.get().fx16d;

/** Kaynağı efektli ya da efektsiz yola bağla. */
function wire(fx: boolean) {
  if (!ctx || !srcNode || !bus) return;
  const useFx = fx && !!fxNode;
  if (wiredFx === useFx) return;
  const apply = (useFx: boolean) => {
    srcNode!.disconnect();
    pcmGain?.disconnect();
    fxNode?.disconnect();
    // Kaset ve Spotify (librespot) aynı yoldan geçer: efekt → analyser → hoparlör.
    const target: AudioNode = useFx ? fxNode! : bus!;
    srcNode!.connect(target);
    pcmGain?.connect(target);
    if (useFx) fxNode!.connect(bus!);
    wiredFx = useFx;
  };
  if (wiredFx === null || (!kaset.get().playing && !pcmLive())) {
    apply(useFx);
    return;
  }
  // Çalarken tık sesi olmasın: kısa kıs, bağla, aç.
  const now = ctx.currentTime;
  bus.gain.cancelScheduledValues(now);
  bus.gain.setValueAtTime(bus.gain.value, now);
  bus.gain.linearRampToValueAtTime(0, now + 0.03);
  window.setTimeout(() => {
    apply(needFx() && !!fxNode); // bu arada efekt yeniden değişmiş olabilir
    const t = ctx!.currentTime;
    bus!.gain.setValueAtTime(0, t);
    bus!.gain.linearRampToValueAtTime(1, t + 0.04);
  }, 35);
}

/** Duraklatılınca ses motorunu bir süre sonra uyut (boşta işlemci harcamasın). */
function scheduleSleep(paused: boolean) {
  clearTimeout(sleepTimer);
  if (!ctx) return;
  if (!paused) {
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return;
  }
  sleepTimer = window.setTimeout(() => {
    if (ctx && !kaset.get().playing && !pcmLive() && !extraLive() && ctx.state === "running") ctx.suspend().catch(() => {});
  }, 4000);
}

// ---- Librespot sesi ----

export function pcmLive(): boolean {
  const now = performance.now();
  return now < pcmLiveUntil || now < vizLiveUntil;
}

/** Soloist'in efektli sesinin bir kopyası (44,1 kHz stereo Float32): yalnız görselleştirici. */
export function pushVizPcm(buf: ArrayBuffer) {
  const wasLive = pcmLive();
  vizLiveUntil = performance.now() + 3000;
  if (!vizNode) {
    if (!pcmStarting) {
      pcmStarting = true;
      ensureGraph().finally(() => (pcmStarting = false));
    }
    return;
  }
  if (!wasLive) scheduleSleep(false);
  else if (ctx?.state === "suspended") ctx.resume().catch(() => {});
  const pcm = new Float32Array(buf);
  vizNode.port.postMessage({ pcm }, [pcm.buffer]);
}

export function stopVizPcm() {
  vizLiveUntil = 0;
  vizNode?.port.postMessage({ flush: true });
  scheduleSleep(!kaset.get().playing);
}

let pcmStarting = false;
/** Librespot'tan gelen bir ses parçası (44,1 kHz stereo Float32, iç içe). */
export function pushPcm(buf: ArrayBuffer) {
  const wasLive = pcmLive();
  pcmLiveUntil = performance.now() + 3000;
  if (!pcmNode) {
    if (!pcmStarting) {
      pcmStarting = true;
      ensureGraph().finally(() => (pcmStarting = false));
    }
    return;
  }
  if (!wasLive) scheduleSleep(false);
  else if (ctx?.state === "suspended") ctx.resume().catch(() => {});
  const pcm = new Float32Array(buf);
  pcmNode.port.postMessage({ pcm }, [pcm.buffer]);
}

/** Bekleyen sesi at (duraklatma, sarma, şarkı değişimi). */
export function flushPcm() {
  pcmNode?.port.postMessage({ flush: true });
  // Duraklatıldıysa ses gelmez olur: motor birkaç saniye sonra uyusun.
  if (!kaset.get().playing) scheduleSleep(true);
}

/** Motor kapandı ya da bağlantı koptu. */
export function setPcmLive(on: boolean) {
  if (on) return;
  pcmLiveUntil = 0;
  flushPcm();
  scheduleSleep(!kaset.get().playing);
}

/** Spotify (librespot) ses düzeyi: düğme anında duyulsun diye motorda değil burada uygulanır. */
export function setPcmVolume(v: number) {
  pcmVolume = Math.max(0, Math.min(1, v / 100));
  if (pcmGain && ctx) pcmGain.gain.setTargetAtTime(pcmVolume, ctx.currentTime, 0.015);
}

/** Ses çıkış aygıtı (tarayıcı motorunun kimliği); "" = sistemin varsayılanı (Windows'ta varsayılan değişince onu izler). */
let sinkId = "";

function applySink() {
  const c = ctx as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
  if (!c?.setSinkId) return;
  const id = sinkId;
  c.setSinkId(id).catch((e) => {
    logLine(`output: setSinkId(${id || "default"}) failed: ${e}`);
    if (id && sinkId === id) {
      sinkId = "";
      c.setSinkId!("").catch(() => {});
    }
  });
}

/** Kaset ve librespot sesinin gideceği aygıt. */
export function setKasetSink(id: string) {
  if (id === sinkId) return;
  sinkId = id;
  applySink();
}

export function getAnalyser(): AnalyserNode | null {
  if (vizAnalyser && performance.now() < vizLiveUntil && !kaset.get().playing) return vizAnalyser;
  return analyser;
}

export function setFx(mode: FxMode, amount = settings.get().fxAmount) {
  setSetting("fxMode", mode);
  setSetting("fxAmount", amount);
  fxNode?.port.postMessage({ mode, amount });
  wire(needFx());
}

/** 16D'yi aç/kapat (seçili efektin üstüne). */
export function setFx16d(on: boolean) {
  setSetting("fx16d", on);
  fxNode?.port.postMessage({ d16: on });
  wire(needFx());
}

export function setKasetVolume(v: number) {
  el().volume = Math.max(0, Math.min(1, v / 100));
}

function trackById(id: string) {
  return kaset.get().library.tracks.find((t) => t.id === id) ?? null;
}

async function loadAndPlay(index: number) {
  const s = kaset.get();
  const id = s.queue[index];
  const t = id ? trackById(id) : null;
  if (!t) {
    stopKaset();
    return;
  }
  onStartHook?.();
  const a = el();
  const seq = ++loadSeq;
  kaset.set({ index, current: t, positionMs: 0, durationMs: t.duration_ms, error: null });
  a.src = isTauri ? fileSrc(t.path) : "";
  if (!isTauri) {
    kaset.set({ playing: true });
    return;
  }
  try {
    await ensureGraph();
    if (ctx?.state === "suspended") await ctx.resume();
    if (seq !== loadSeq) return; // hazırlanırken duraklatıldı ya da başka şarkı açıldı
    await a.play();
  } catch (e) {
    // Hızlı ileri/geri: önceki istek yarıda kesilir, bu bir hata değil. Dosya hatasını "error" olayı bildirir.
    if (seq !== loadSeq || (e as { name?: string })?.name === "AbortError" || a.error) return;
    kaset.set({ playing: false, error: String(e) });
  }
}

function shuffled(ids: string[]): string[] {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Çalınan listenin karıştırılmamış sırası (Karışık kapatılınca geri dönmek için). */
let order: string[] = [];

/** Karışık çalmayı aç/kapat. Çalan sıraya hemen uygulanır: açınca sıradakiler karışır, kapatınca liste sırasına döner. */
export function setKasetShuffle(on: boolean) {
  setSetting("kasetShuffle", on);
  const { queue, index } = kaset.get();
  const cur = queue[index];
  if (!cur) return;
  if (on) {
    kaset.set({ queue: [...queue.slice(0, index + 1), ...shuffled(queue.slice(index + 1))] });
    return;
  }
  const has = new Set(queue);
  const list = order.filter((id) => has.has(id));
  const at = list.indexOf(cur);
  if (at < 0) return;
  // Sonradan elle eklenenler çalan şarkının hemen ardında kalır
  const extra = queue.slice(index + 1).filter((id) => !list.includes(id));
  kaset.set({ queue: [...list.slice(0, at + 1), ...extra, ...list.slice(at + 1)], index: at });
}

/** Bir kaset listesini (ya da tüm kitaplığı) verilen şarkıdan başlat. */
export function playKaset(ids: string[], startId?: string, tapeId: string | null = null) {
  if (ids.length === 0) return;
  order = [...ids];
  let queue = [...ids];
  let start = startId ? Math.max(0, queue.indexOf(startId)) : 0;
  if (settings.get().kasetShuffle) {
    const first = queue[start];
    queue = [first, ...shuffled(queue.filter((_, i) => i !== start))];
    start = 0;
  }
  kaset.set({ queue, tapeId });
  loadAndPlay(start);
}

export function toggleKaset() {
  const a = el();
  if (!kaset.get().current) {
    // Henüz çalmadan sıraya eklenmiş şarkılar varsa onlardan başla
    if (kaset.get().queue.length) return void loadAndPlay(0);
    const ids = kaset.get().library.tracks.map((t) => t.id);
    if (ids.length) playKaset(ids);
    return;
  }
  if (a.paused) {
    onStartHook?.();
    // Ses motoru hazırlanırken duraklatılır, durdurulur ya da başka şarkı açılırsa bu istek düşer
    const seq = ++loadSeq;
    ensureGraph().then(() => ctx?.resume()).then(() => (seq === loadSeq ? a.play() : undefined)).catch(() => {});
  } else pauseKaset();
}

export function pauseKaset() {
  loadSeq++;
  audio?.pause();
}

export function stopKaset() {
  loadSeq++; // hazırlanmakta olan şarkı durdurulduktan sonra başlamasın
  if (audio) {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }
  kaset.set({ playing: false, current: null, index: -1, positionMs: 0 });
}

export function seekKaset(ms: number) {
  const a = el();
  if (isFinite(a.duration)) a.currentTime = Math.max(0, Math.min(a.duration - 0.2, ms / 1000));
  kaset.set({ positionMs: ms });
}

function onEnded() {
  // "Şarkı bitince dur": tek şarkı tekrarında şarkı değişmediği için başka türlü durmuyordu
  if (onEndHook?.()) {
    kaset.set({ playing: false });
    return;
  }
  const rep = settings.get().kasetRepeat;
  if (rep === "one") {
    seekKaset(0);
    audio?.play().catch(() => {});
    return;
  }
  nextKaset(true);
}

export function nextKaset(auto = false) {
  const s = kaset.get();
  let i = s.index + 1;
  if (i >= s.queue.length) {
    if (settings.get().kasetRepeat === "all" || !auto) i = 0;
    else {
      audio?.pause();
      kaset.set({ playing: false });
      return;
    }
  }
  loadAndPlay(i);
}

export function prevKaset() {
  const s = kaset.get();
  if ((audio?.currentTime ?? 0) > 3) {
    seekKaset(0);
    return;
  }
  loadAndPlay(Math.max(0, s.index - 1));
}

export function enqueueKaset(ids: string[], next = false) {
  kaset.set((s) => {
    if (s.index < 0) return { queue: [...s.queue, ...ids] };
    const q = [...s.queue];
    if (next) q.splice(s.index + 1, 0, ...ids);
    else q.push(...ids);
    return { queue: q };
  });
}

/** Sıradaki bir şarkıyı başka bir yere taşı (sıra içindeki mutlak konumlar). */
export function moveKaset(from: number, to: number) {
  kaset.set((s) => {
    if (from === to || from < 0 || to < 0 || from >= s.queue.length || to >= s.queue.length) return {};
    const q = [...s.queue];
    const [x] = q.splice(from, 1);
    q.splice(to, 0, x);
    let idx = s.index;
    if (from === idx) idx = to;
    else if (from < idx && to >= idx) idx--;
    else if (from > idx && to <= idx) idx++;
    return { queue: q, index: idx };
  });
}

/** Çalan şarkıdan sonrasını verilen düzene koyar (karıştır, seçilenleri başa al). */
export function setKasetUpcoming(ids: string[]) {
  kaset.set((s) => ({ queue: [...s.queue.slice(0, s.index + 1), ...ids] }));
}

/** Sıradan şarkı çıkar (çalan şarkı çıkmaz). */
export function removeFromKasetQueue(indexes: number[]) {
  kaset.set((s) => {
    const drop = new Set(indexes.filter((i) => i !== s.index));
    if (!drop.size) return {};
    return { queue: s.queue.filter((_, i) => !drop.has(i)), index: s.index - [...drop].filter((i) => i < s.index).length };
  });
}

/** Sıradaki bir şarkıya atla. */
export function jumpKaset(index: number) {
  if (index >= 0 && index < kaset.get().queue.length) loadAndPlay(index);
}
