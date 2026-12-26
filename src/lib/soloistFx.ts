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
import { djActive, djArray, djfx, revBus } from "./djfx";
import { eqNeeded, eqParams } from "./eq";

let ws: WebSocket | null = null;
let active = false;
let busy = false;
/** Yakalama bu Soloist çalıştırmasında açılamadıysa tekrar deneme (efekt ya da motor değişene kadar). */
let failedFor: string | null = null;
let failedAt = 0;
/** Bırakılan yakalama bu kadar sonra yeniden denenir (uygulamayı yeniden açmak gerekmesin). */
const FAIL_RETRY = 10 * 60_000;
let warned = false;
/** Yardımcı sürece en son bildirilen efekt ("mod:miktar"). */
let sentFx = "";
/** Yardımcı sürece en son bildirilen DJ mikseri. */
let sentDj = "";
/** Yardımcı sürece en son bildirilen ekolayzer. */
let sentEq = "";
/** Son duyulur ses parçasının zamanı; Soloist çalarken uzun süre sessizlik gelirse yakalama bozuk demektir. */
let lastLoud = 0;
let playingSince = 0;
/** Yakalamanın sessizce yeniden açıldığı son zaman. Bundan sonra uzun süre sorunsuz
 * çaldıysa bir sonraki bozulmada yine yeniden açılır; kısa sürede yine bozulursa bırakılır. */
let retriedAt = 0;
/** Yeniden açtıktan sonra bu süre içinde yine bozulursa yakalama gerçekten çalışmıyordur. */
const RETRY_WINDOW = 5 * 60_000;
let watchdog: ReturnType<typeof setInterval> | null = null;

/** Yakalanan seste ses var mı. Eşik çok düşük tutulur: Soloist'in ölçeri (kısık düzeyde
 * 1e-7) şarkıların sessize yakın yerlerinde (parça sonu, sakin giriş) de "ses var" der;
 * eşik yüksek olursa bu anlar "yakalama bozuk" sanılır. Bozuk yakalama tam sıfır verir. */
function loud(buf: ArrayBuffer): boolean {
  const a = new Float32Array(buf);
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]) > 1e-6) return true;
  return false;
}

function fail(key: string, why: string) {
  failedFor = key;
  failedAt = performance.now();
  logLine(`fx: Soloist sesi yakalanamadı: ${why}`);
  if (!warned) {
    warned = true;
    const msg = settings.get().fxMode !== "off" || settings.get().fx16d || eqNeeded() ? "Efekt Soloist sesine uygulanamadı" : "Spotify sesi seçilen çıkışa yönlendirilemedi";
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
  return isTauri && engineName() === "soloist" && (fxMode !== "off" || fx16d || eqNeeded() || !!outputDevice || djActive() || revBus.get().hold) && s.connected && s.loggedIn && s.port != null;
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
    sentEq = eqParams().join(" ");
    invoke("fx_capture_eq", { p: eqParams() }).catch(() => {});
    invoke("fx_capture_rev", { cmd: `arm ${revBus.get().arm ? 1 : 0}` }).catch(() => {});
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
    // Güvenlik: Soloist çalıyor ama yakalanan ses sessizse yakalama bozuk olabilir.
    // Soloist "çalıyor" dese de şarkıyı yüklerken bir süre gerçekten sessizdir; bunu
    // bozukluk sanmamak için Soloist'in Windows ses ölçerine bakılır: Soloist ses
    // verdiği hâlde yakalama sessizse önce yakalama bir kez yeniden açılır, yine
    // olmazsa bırakılır (Soloist kendi sesine döner, kullanıcı sessiz kalmaz).
    if (watchdog) clearInterval(watchdog);
    let checking = false;
    watchdog = setInterval(async () => {
      if (ws !== sock || checking) return;
      const now = performance.now();
      if (soloist.get().status !== "playing") {
        playingSince = 0;
        return;
      }
      if (!playingSince) playingSince = now;
      const silent = Math.min(now - playingSince, now - lastLoud);
      if (silent < 3000) return;
      checking = true;
      const meter = await invoke<number | null>("fx_capture_meter").catch(() => null);
      checking = false;
      if (ws !== sock || performance.now() - lastLoud < 3000) return;
      // Ölçer okunamıyorsa eski kural (biraz daha sabırlı); okunuyorsa Soloist 3 sn'dir
      // ses verirken hiç ses gelmemiş olmalı. Ölçer sessizse Soloist yükleniyordur: bekle.
      const broken = meter == null ? silent > 10000 : meter > 3000 || silent > 30000;
      if (!broken) return;
      const why = `Soloist çalıyor ama yakalanan ses sessiz (${Math.round(silent / 1000)} sn, ölçer ${meter == null ? "yok" : `${Math.round(meter / 1000)} sn`})`;
      stop();
      if (performance.now() - retriedAt > RETRY_WINDOW) {
        retriedAt = performance.now();
        logLine(`fx: ${why}; yakalama yeniden açılıyor`);
        // Durdurma komutu yeni yakalamadan önce işlensin.
        setTimeout(sync, 500);
        return;
      }
      fail(key, why);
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

/** Soloist sesi şu an yakalanıp yardımcı süreçte çalınıyor mu. */
export const soloistCapturing = () => active;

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
    if ((settings.get().fxMode === "off" && !settings.get().fx16d && !eqNeeded() && !settings.get().outputDevice && !djActive() && !revBus.get().hold) || engineName() !== "soloist") failedFor = null;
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
    const eq = eqParams();
    if (eq.join(" ") !== sentEq) {
      sentEq = eq.join(" ");
      invoke("fx_capture_eq", { p: eq }).catch(() => {});
    }
    return;
  }
  if (failedFor === wantKey() && performance.now() - failedAt < FAIL_RETRY) return;
  if (failedFor) logLine("fx: yakalama yeniden deneniyor");
  failedFor = null;
  start();
}

export function initSoloistFx() {
  if (!isTauri) return;
  settings.sub(sync);
  soloist.sub(sync);
  djfx.sub(sync);
  revBus.sub(sync);
  sync();
}
