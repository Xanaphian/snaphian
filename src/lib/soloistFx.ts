// Soloist ile çalan Spotify şarkılarında efekt ve gerçek görselleştirici.
// Efekt açıkken Rust'taki yardımcı süreç Soloist'in sesini Windows'un uygulama sesi
// yakalama özelliğiyle alır, Soloist'i duyulmayacak kadar kısar, efekti uygular ve
// sesi doğrudan hoparlöre çalar (Retrofy'nin yolu: ses WebView'den geçmez). Çalınan
// sesin bir kopyası WebSocket'ten buraya gelir, yalnız görselleştirici için.
// Efekt kapanınca yakalama durur, Soloist kendi sesine döner. Bir çıkış aygıtı seçiliyse
// (output.ts) efekt kapalıyken de yakalama sürer: yardımcı süreç sesi o aygıta çalar.
import { invoke, isTauri, logLine } from "./tauri";
import { settings } from "./settings";
import { engineName, soloist } from "./soloist";
import { pushVizPcm, stopVizPcm } from "./kaset";
import { toast } from "./ui";
import { djActive, djArray, djfx } from "./djfx";
import { stems } from "./stems";

let ws: WebSocket | null = null;
let active = false;
let busy = false;
/** Yakalama bu Soloist çalıştırmasında açılamadıysa tekrar deneme (efekt ya da motor değişene kadar). */
let failedFor: string | null = null;
let warned = false;
/** Yardımcı sürece en son bildirilen efekt ("mod:miktar"). */
let sentFx = "";
/** Yardımcı sürece en son bildirilen DJ mikseri. */
let sentDj = "";
/** Yardımcı sürece en son bildirilen kapalı parçalar. */
let sentStems = -1;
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
    const msg = settings.get().fxMode !== "off" || settings.get().fx16d ? "Efekt Soloist sesine uygulanamadı" : "Spotify sesi seçilen çıkışa yönlendirilemedi";
    toast(`${msg}; şarkı varsayılan çıkışta normal çalmaya devam ediyor. Ayrıntı günlükte.`, "error", undefined, 7000);
  }
}

const wantKey = () => {
  const s = soloist.get();
  return `${s.port}`;
};

function wanted(): boolean {
  const s = soloist.get();
  const { fxMode, outputDevice, fx16d } = settings.get();
  return isTauri && engineName() === "soloist" && (fxMode !== "off" || fx16d || !!outputDevice || djActive() || stems.get().off !== 0) && s.connected && s.loggedIn && s.port != null;
}

async function start() {
  busy = true;
  const key = wantKey();
  try {
    const { fxMode, fxAmount, outputDevice, fx16d } = settings.get();
    const port = await invoke<number>("fx_capture_start", { mode: fxMode, amount: fxAmount, device: outputDevice, d16: fx16d });
    sentFx = `${fxMode}:${fxAmount}:${fx16d}`;
    sentDj = djArray().join(" ");
    invoke("fx_capture_dj", { p: djArray() }).catch(() => {});
    sentStems = stems.get().off;
    invoke("fx_capture_stems", { off: sentStems }).catch(() => {});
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
      pushVizPcm(m.data);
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
      stopVizPcm();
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
  stopVizPcm();
  if (isTauri) invoke("fx_capture_stop").catch(() => {});
}

function sync() {
  if (busy) {
    setTimeout(sync, 300);
    return;
  }
  const want = wanted();
  if (!want) {
    if ((settings.get().fxMode === "off" && !settings.get().fx16d && !settings.get().outputDevice && !djActive() && !stems.get().off) || engineName() !== "soloist") failedFor = null;
    if (active || ws) stop();
    return;
  }
  if (active) {
    // Efekt değişti: ses yardımcı süreçte işlendiği için ona bildir.
    const { fxMode, fxAmount, fx16d } = settings.get();
    const k = `${fxMode}:${fxAmount}:${fx16d}`;
    if (k !== sentFx) {
      sentFx = k;
      invoke("fx_capture_set", { mode: fxMode, amount: fxAmount }).catch(() => {});
      invoke("fx_capture_d16", { on: fx16d }).catch(() => {});
    }
    const dj = djArray();
    if (dj.join(" ") !== sentDj) {
      sentDj = dj.join(" ");
      invoke("fx_capture_dj", { p: dj }).catch(() => {});
    }
    if (stems.get().off !== sentStems) {
      sentStems = stems.get().off;
      invoke("fx_capture_stems", { off: sentStems }).catch(() => {});
    }
    return;
  }
  if (failedFor === wantKey()) return;
  start();
}

export function initSoloistFx() {
  if (!isTauri) return;
  settings.sub(sync);
  soloist.sub(sync);
  djfx.sub(sync);
  stems.sub(sync);
  sync();
}
