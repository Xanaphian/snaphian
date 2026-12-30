// DJ görünümünde "bu haliyle indir": çalan kaset şarkısını (bilgisayardaki dosya) seçili ses efekti
// ve DJ mikseri ayarlarıyla baştan sona işler, MP3'e çevirir ve kullanıcının seçtiği yere kaydeder.
// İşleme gerçek zamanlı değildir (OfflineAudioContext): 4 dakikalık şarkı birkaç saniyede biter.
// Spotify şarkıları kopya korumalı (DRM) ve Spotify kuralları kaydetmeye izin vermediği için
// indirilmez; yalnız kendi dosyaların.
import { Mp3Encoder } from "@breezystack/lamejs";
import { fileSrc, isTauri } from "./tauri";
import { kaset, type KasetTrack } from "./kaset";
import { settings } from "./settings";
import { createDjChain } from "./djfx";
import { createEqChain, eqActive, eqArray } from "./eq";
import { createTempoRoom, tempoLive } from "./tempo";
import fxUrl from "./fx-worklet.js?url";

export type RenderProgress = (stage: "okunuyor" | "işleniyor" | "mp3" | "kaydediliyor", pct: number) => void;

function encodeMp3(buf: AudioBuffer, onPct: (p: number) => void): Uint8Array {
  const sr = buf.sampleRate;
  const enc = new Mp3Encoder(2, sr, 256);
  const L = buf.getChannelData(0);
  const R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  const block = 1152 * 8;
  const parts: Uint8Array[] = [];
  const toI16 = (src: Float32Array, a: number, b: number) => {
    const out = new Int16Array(b - a);
    for (let i = a; i < b; i++) {
      const v = Math.max(-1, Math.min(1, src[i]));
      out[i - a] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    return out;
  };
  for (let i = 0; i < L.length; i += block) {
    const e = Math.min(L.length, i + block);
    const mp3 = enc.encodeBuffer(toI16(L, i, e), toI16(R, i, e));
    if (mp3.length) parts.push(new Uint8Array(mp3));
    if ((i / block) % 40 === 0) onPct(i / L.length);
  }
  const end = enc.flush();
  if (end.length) parts.push(new Uint8Array(end));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "naphian";

/** Çalan kaset şarkısını efektleriyle işleyip MP3 olarak kaydeder. Kaydedilen yolu döndürür (iptalde null). */
export async function renderCurrentKaset(onStage: RenderProgress): Promise<string | null> {
  const t = kaset.get().current;
  if (!t) throw new Error("Çalan kaset şarkısı yok");
  return renderKaset(t, onStage);
}

/** Remikste B deck: hangi şarkı, A'ya göre nerede, hangi hızda ve düzeyde. */
export interface RemixB {
  track: KasetTrack;
  /** A'nın `aMs` anında B `bMs` noktasındaydı. */
  link: { aMs: number; bMs: number };
  rate: number;
  gainA: number;
  gainB: number;
  bassCut: boolean;
}

/** Verilen kaset şarkısını şu anki efektlerle işleyip MP3 olarak kaydeder; `b` verilirse üstüne B deck'i karıştırır. */
export async function renderKaset(t: KasetTrack, onStage: RenderProgress, b?: RemixB): Promise<string | null> {
  let target: string | null = null;
  if (isTauri) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    target = await save({ title: "Bu haliyle kaydet", defaultPath: `${safeName(b ? `${t.title} x ${b.track.title}` : `${t.artist} - ${t.title}`)} (${b ? "Remiks" : "DJ"}).mp3`, filters: [{ name: "MP3", extensions: ["mp3"] }] });
    if (!target) return null;
    if (!/\.mp3$/i.test(target)) target += ".mp3";
  }
  onStage("okunuyor", 0);
  const raw = await (await fetch(fileSrc(t.path))).arrayBuffer();
  const sr = 44100;
  const tmp = new OfflineAudioContext(2, 1, sr);
  const decoded = await tmp.decodeAudioData(raw);
  // B deck: A'nın zaman çizgisinde B'nin başladığı an (eksi ise B ortasından girer)
  let decB: AudioBuffer | null = null;
  let t0 = 0;
  if (b) {
    decB = await tmp.decodeAudioData(await (await fetch(fileSrc(b.track.path))).arrayBuffer());
    t0 = b.link.aMs / 1000 - b.link.bMs / 1000 / b.rate;
  }
  // yankı ve oda kuyruğu kesilmesin
  const tail = 3;
  // Slowed / Speed Up (remikste kapalıdır)
  const { rate, reverb } = b ? { rate: 1, reverb: 0 } : tempoLive.get();
  const total = Math.max(decoded.duration / rate, decB ? t0 + decB.duration / b!.rate : 0);
  const ctx = new OfflineAudioContext(2, Math.ceil((total + tail) * sr), sr);
  const srcA = ctx.createBufferSource();
  srcA.buffer = decoded;
  srcA.playbackRate.value = rate;
  const src = ctx.createGain();
  src.gain.value = b ? b.gainA : 1;
  srcA.connect(src);
  const { fxMode, fxAmount, fx16d, volume } = settings.get();
  let head: AudioNode = src;
  if (fxMode !== "off" || fx16d) {
    await ctx.audioWorklet.addModule(fxUrl);
    const fx = new AudioWorkletNode(ctx, "dalga-fx", { outputChannelCount: [2] });
    fx.port.postMessage({ mode: fxMode, amount: fxAmount, d16: fx16d });
    // mesaj işlenene kadar çok kısa bir an
    await new Promise((r) => setTimeout(r, 30));
    src.connect(fx);
    head = fx;
  }
  // canlıdaki sıra: efekt → ekolayzer → oda (Slowed / Speed Up) → DJ mikseri
  if (eqActive()) {
    const eq = createEqChain(ctx);
    eq.set(eqArray(), true);
    head.connect(eq.input);
    head = eq.output;
  }
  if (reverb) {
    const room = createTempoRoom(ctx);
    room.set(reverb, true);
    head.connect(room.input);
    head = room.output;
  }
  const dj = createDjChain(ctx, { live: false });
  head.connect(dj.input);
  if (b && decB) {
    // canlıdaki gibi: B ses efektine (plak, kaset…) girmez, DJ mikserine doğrudan girer
    const sb = ctx.createBufferSource();
    sb.buffer = decB;
    sb.playbackRate.value = b.rate;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = b.bassCut ? 220 : 20;
    const gb = ctx.createGain();
    gb.gain.value = b.gainB;
    sb.connect(hp).connect(gb).connect(dj.input);
    if (t0 >= 0) sb.start(t0);
    else sb.start(0, -t0 * b.rate);
  }
  const vol = ctx.createGain();
  // ses düğmesi kaydı etkilemez; yalnız taşmaya karşı küçük pay
  vol.gain.value = 0.98;
  void volume;
  dj.output.connect(vol).connect(ctx.destination);
  srcA.start(0);
  onStage("işleniyor", 0);
  const out = await ctx.startRendering();
  dj.dispose();
  onStage("mp3", 0);
  await new Promise((r) => setTimeout(r, 0));
  const mp3 = encodeMp3(out, (p) => onStage("mp3", p));
  onStage("kaydediliyor", 1);
  if (!isTauri) {
    const url = URL.createObjectURL(new Blob([mp3 as BlobPart], { type: "audio/mpeg" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName(`${t.artist} - ${t.title}`)} (DJ).mp3`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return a.download;
  }
  const { invoke: rawInvoke } = await import("@tauri-apps/api/core");
  await rawInvoke("save_bytes", mp3, { headers: { "x-path": encodeURIComponent(target!) } });
  return target;
}
