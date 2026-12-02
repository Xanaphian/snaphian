// DJ çenesiyle scratch: çene elle çevrilirken ses eli izler ("vıcı vıcı"), ileri-geri sarılır.
// Kaset şarkısında gerçek ses çalınır: dosya bir kez düşük çözünürlükte (22 kHz) belleğe açılır,
// el hangi yöndeyse oradan, hangi hızdaysa o hızda okunur (geriye de); bırakınca şarkı orada sürer.
// Spotify akışı kopya korumalı olduğu için okunamaz: el hızına göre bir sarma/scratch sesi
// sentezlenir, şarkı bırakılan yere atlar.
import { kaset, mixInput, setKasetMuted } from "./kaset";
import { fileSrc, isTauri } from "./tauri";

const SR = 22050;
let buf: { id: string; l: Float32Array; r: Float32Array } | null = null;
let loading: Promise<void> | null = null;

let node: ScriptProcessorNode | null = null;
let out: GainNode | null = null;
/** Okuma yeri (örnek) ve elin istediği yer. */
let pos = 0;
let want = 0;
let active = false;
let kasetMode = false;
/** Spotify için sentez: el hızı (sn/sn) ve gürültü durumu. */
let speed = 0;
let lastT = 0;
let lastWant = 0;
let ph = 0;
let lp = 0;

/** Çalan kasetin sesini belleğe aç (bir kez; şarkı değişince eskisi bırakılır). */
export function prepareScratch() {
  const t = kaset.get().current;
  if (!t || !isTauri) return;
  if (buf?.id === t.id || loading) return;
  buf = null;
  loading = (async () => {
    try {
      const raw = await (await fetch(fileSrc(t.path))).arrayBuffer();
      const d = await new OfflineAudioContext(2, 1, SR).decodeAudioData(raw);
      if (kaset.get().current?.id !== t.id) return;
      buf = { id: t.id, l: d.getChannelData(0), r: d.numberOfChannels > 1 ? d.getChannelData(1) : d.getChannelData(0) };
    } catch {
      buf = null;
    } finally {
      loading = null;
    }
  })();
}

/** DJ görünümünden çıkınca belleği bırak. */
export function releaseScratch() {
  buf = null;
  stopNode();
}

function stopNode() {
  if (node) {
    node.onaudioprocess = null;
    node.disconnect();
    node = null;
  }
  out?.disconnect();
  out = null;
}

async function ensureNode() {
  if (node) return;
  const { ctx, input } = await mixInput();
  out = ctx.createGain();
  out.gain.value = 1;
  out.connect(input);
  node = ctx.createScriptProcessor(512, 0, 2);
  node.onaudioprocess = (e) => {
    const L = e.outputBuffer.getChannelData(0);
    const R = e.outputBuffer.getChannelData(1);
    const n = L.length;
    if (kasetMode && buf) {
      // eli yumuşakça izle (plak ataleti): blok içinde doğrusal
      const target = pos + (want - pos) * 0.5;
      const step = (target - pos) / n;
      const len = buf.l.length - 2;
      for (let i = 0; i < n; i++) {
        const p = Math.max(0, Math.min(len, pos + step * i));
        const k = p | 0;
        const f = p - k;
        L[i] = buf.l[k] + (buf.l[k + 1] - buf.l[k]) * f;
        R[i] = buf.r[k] + (buf.r[k + 1] - buf.r[k]) * f;
      }
      pos = target;
    } else {
      // sentez: hıza göre perdesi değişen hışırtılı testere dişi ("vıııı")
      const v = Math.min(6, Math.abs(speed));
      const amp = active ? Math.min(0.35, v * 0.12) : 0;
      const f = 80 + v * 260;
      const sr = e.outputBuffer.sampleRate;
      for (let i = 0; i < n; i++) {
        ph += f / sr;
        if (ph >= 1) ph -= 1;
        const saw = ph * 2 - 1;
        const noise = Math.random() * 2 - 1;
        lp += (saw * 0.6 + noise * 0.4 - lp) * Math.min(1, 0.05 + v * 0.08);
        L[i] = R[i] = lp * amp;
      }
      speed *= 0.85;
    }
  };
  node.connect(out);
}

/** El çeneye dokundu. `ms` şarkının şu anki yeri. */
export async function scratchStart(ms: number) {
  active = true;
  kasetMode = !!buf && kaset.get().current?.id === buf.id;
  pos = want = (ms / 1000) * SR;
  lastWant = ms;
  lastT = performance.now();
  speed = 0;
  if (kasetMode) setKasetMuted(true);
  await ensureNode();
}

/** El çeneyi çeviriyor: şarkının istenen yeri (ms). */
export function scratchTo(ms: number) {
  if (!active) return;
  want = (ms / 1000) * SR;
  const t = performance.now();
  const dt = Math.max(1, t - lastT);
  speed = speed * 0.5 + ((ms - lastWant) / dt) * 0.5;
  lastT = t;
  lastWant = ms;
}

/** El bıraktı: şarkı kaldığı yerden sürer. */
export function scratchEnd() {
  active = false;
  if (kasetMode) setKasetMuted(false);
  // kısa bir an sonra kapat (son blok çalınsın)
  setTimeout(() => {
    if (!active) stopNode();
  }, 120);
}

/** Fare tekerleği: kısa bir sarma sesi. */
export async function scratchFlick(fromMs: number, toMs: number) {
  if (active) return;
  await scratchStart(fromMs);
  const steps = 8;
  for (let i = 1; i <= steps; i++) setTimeout(() => scratchTo(fromMs + ((toMs - fromMs) * i) / steps), i * 15);
  setTimeout(scratchEnd, steps * 15 + 40);
}
