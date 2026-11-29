// Soloist ile çalan Spotify şarkılarında efekt ve gerçek görselleştirici.
// Soloist sesi kendisi hoparlöre verir. Efekt açıkken Rust tarafı Soloist'in
// sesini Windows'un uygulama sesi yakalama özelliğiyle alır, Soloist'i duyulmayacak
// kadar kısar ve sesi bir WebSocket'ten buraya yollar (librespot ile aynı biçim:
// 44,1 kHz stereo f32). Ses buradan kasetlerin yoluna (efekt, görselleştirici) girer.
// Efekt kapanınca yakalama durur, Soloist kendi sesine döner.
import { invoke, isTauri, logLine } from "./tauri";
import { settings } from "./settings";
import { engineName, soloist } from "./soloist";
import { pushPcm, setPcmLive } from "./kaset";
import { toast } from "./ui";

let ws: WebSocket | null = null;
let active = false;
let busy = false;
/** Yakalama bu Soloist çalıştırmasında açılamadıysa tekrar deneme (efekt ya da motor değişene kadar). */
let failedFor: string | null = null;
let warned = false;
/** Son duyulur ses parçasının zamanı; Soloist çalarken uzun süre sessizlik gelirse yakalama bozuk demektir. */
let lastLoud = 0;
let playingSince = 0;
let watchdog: ReturnType<typeof setInterval> | null = null;

function loud(buf: ArrayBuffer): boolean {
  const a = new Float32Array(buf);
  for (let i = 0; i < a.length; i += 7) if (Math.abs(a[i]) > 1e-4) return true;
  return false;
}

function fail(key: string, why: string) {
  failedFor = key;
  logLine(`fx: Soloist sesi yakalanamadı: ${why}`);
  if (!warned) {
    warned = true;
    toast("Efekt Soloist sesine uygulanamadı; şarkı normal çalmaya devam ediyor. Ayrıntı günlükte.", "error", undefined, 7000);
  }
}

const wantKey = () => {
  const s = soloist.get();
  return `${s.port}`;
};

function wanted(): boolean {
  const s = soloist.get();
  return isTauri && engineName() === "soloist" && settings.get().fxMode !== "off" && s.connected && s.loggedIn && s.port != null;
}

async function start() {
  busy = true;
  const key = wantKey();
  try {
    const port = await invoke<number>("fx_capture_start");
    if (!wanted()) {
      await invoke("fx_capture_stop").catch(() => {});
      return;
    }
    active = true;
    const sock = new WebSocket(`ws://127.0.0.1:${port}`);
    sock.binaryType = "arraybuffer";
    ws = sock;
    lastLoud = performance.now();
    playingSince = 0;
    sock.onmessage = (m) => {
      if (ws !== sock || !(m.data instanceof ArrayBuffer)) return;
      if (loud(m.data)) lastLoud = performance.now();
      pushPcm(m.data);
    };
    // Güvenlik: Soloist 6 saniyedir çalıyor ama hiç ses gelmiyorsa yakalamayı bırak
    // (Soloist kendi sesine döner, kullanıcı sessiz kalmaz).
    if (watchdog) clearInterval(watchdog);
    watchdog = setInterval(() => {
      if (ws !== sock) return;
      const now = performance.now();
      if (soloist.get().status !== "playing") {
        playingSince = 0;
        return;
      }
      if (!playingSince) playingSince = now;
      if (now - playingSince > 6000 && now - lastLoud > 6000) {
        stop();
        fail(key, "Soloist çalıyor ama yakalanan ses sessiz");
      }
    }, 1000);
    sock.onclose = () => {
      if (ws !== sock) return;
      // Yakalama beklenmedik biçimde durdu (Soloist yeniden başladı vb.): bir sonraki değişiklikte yeniden açılır.
      ws = null;
      active = false;
      setPcmLive(false);
      setTimeout(sync, 1500);
    };
  } catch (e) {
    fail(key, String(e));
  } finally {
    busy = false;
  }
}

function stop() {
  active = false;
  if (watchdog) clearInterval(watchdog);
  watchdog = null;
  if (ws) {
    const sock = ws;
    ws = null;
    sock.onclose = null;
    sock.close();
  }
  setPcmLive(false);
  if (isTauri) invoke("fx_capture_stop").catch(() => {});
}

function sync() {
  if (busy) {
    setTimeout(sync, 300);
    return;
  }
  const want = wanted();
  if (!want) {
    if (settings.get().fxMode === "off" || engineName() !== "soloist") failedFor = null;
    if (active || ws) stop();
    return;
  }
  if (active) return;
  if (failedFor === wantKey()) return;
  start();
}

export function initSoloistFx() {
  if (!isTauri) return;
  settings.sub(sync);
  soloist.sub(sync);
  sync();
}
