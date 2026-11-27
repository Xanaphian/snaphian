// Kaset çalar: bilgisayardaki ses dosyalarını WebView içinde çalar.
// Ses yolu: <audio> → AudioWorklet (efektler) → Analyser (görselleştirici) → hoparlör
import { createStore } from "./store";
import { fileSrc, invoke, isTauri, logLine } from "./tauri";
import { settings, setSetting, type FxMode } from "./settings";
import fxUrl from "./fx-worklet.js?url";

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

export async function removeTracks(ids: string[]) {
  if (kaset.get().current && ids.includes(kaset.get().current!.id)) stopKaset();
  const lib = await invoke<KasetLibrary>("kaset_remove", { ids });
  kaset.set((s) => ({ library: lib, queue: s.queue.filter((q) => !ids.includes(q)) }));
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

/** Kaset çalmaya başlayınca Spotify'ı durdurmak için. */
export function setKasetStartHook(fn: () => void) {
  onStartHook = fn;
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
  audio.addEventListener("play", () => kaset.set({ playing: true }));
  audio.addEventListener("pause", () => kaset.set({ playing: false }));
  audio.addEventListener("ended", () => onEnded());
  audio.addEventListener("error", () => {
    const cur = kaset.get().current;
    kaset.set({ playing: false, error: `ÇALINAMADI: ${cur?.title ?? ""}` });
    logLine(`kaset error ${audio?.error?.code} ${cur?.path}`);
    // Bozuk dosyada takılma: birkaç saniye sonra sıradakine geç.
    window.setTimeout(() => {
      if (kaset.get().current?.id === cur?.id && !kaset.get().playing) nextKaset(true);
    }, 2500);
  });
  audio.volume = settings.get().volume / 100;
  return audio;
}

async function ensureGraph() {
  if (graphReady) return graphReady;
  graphReady = (async () => {
    const a = el();
    ctx = new AudioContext({ latencyHint: "playback" });
    const src = ctx.createMediaElementSource(a);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.72;
    try {
      await ctx.audioWorklet.addModule(fxUrl);
      fxNode = new AudioWorkletNode(ctx, "dalga-fx", { outputChannelCount: [2] });
      fxNode.port.postMessage({ mode: settings.get().fxMode, amount: settings.get().fxAmount });
      src.connect(fxNode).connect(analyser);
    } catch (e) {
      logLine(`fx worklet failed: ${e}`);
      src.connect(analyser);
    }
    analyser.connect(ctx.destination);
  })();
  return graphReady;
}

export function getAnalyser(): AnalyserNode | null {
  return analyser;
}

export function setFx(mode: FxMode, amount = settings.get().fxAmount) {
  setSetting("fxMode", mode);
  setSetting("fxAmount", amount);
  fxNode?.port.postMessage({ mode, amount });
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
  kaset.set({ index, current: t, positionMs: 0, durationMs: t.duration_ms, error: null });
  a.src = isTauri ? fileSrc(t.path) : "";
  if (!isTauri) {
    kaset.set({ playing: true });
    return;
  }
  try {
    await ensureGraph();
    if (ctx?.state === "suspended") await ctx.resume();
    await a.play();
  } catch (e) {
    kaset.set({ playing: false, error: String(e) });
  }
}

/** Bir kaset listesini (ya da tüm kitaplığı) verilen şarkıdan başlat. */
export function playKaset(ids: string[], startId?: string, tapeId: string | null = null) {
  if (ids.length === 0) return;
  let queue = [...ids];
  let start = startId ? Math.max(0, queue.indexOf(startId)) : 0;
  if (settings.get().kasetShuffle) {
    const first = queue[start];
    const rest = queue.filter((_, i) => i !== start).sort(() => Math.random() - 0.5);
    queue = [first, ...rest];
    start = 0;
  }
  kaset.set({ queue, tapeId });
  loadAndPlay(start);
}

export function toggleKaset() {
  const a = el();
  if (!kaset.get().current) {
    const ids = kaset.get().library.tracks.map((t) => t.id);
    if (ids.length) playKaset(ids);
    return;
  }
  if (a.paused) {
    onStartHook?.();
    ensureGraph().then(() => ctx?.resume()).then(() => a.play()).catch(() => {});
  } else a.pause();
}

export function pauseKaset() {
  audio?.pause();
}

export function stopKaset() {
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
