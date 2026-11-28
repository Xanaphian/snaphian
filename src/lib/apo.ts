// Spotify şarkıları için sistem EQ'su (Equalizer APO, yalnız Windows, isteğe bağlı).
// Spotify sesi Naphian'dan geçmez; bu yüzden efektin EQ kısmı Equalizer APO'ya
// ayar dosyası olarak yazılır. Kasetler çalarken, efekt kapalıyken ya da ayar
// kapalıyken dosya boşaltılır (kasetlerde efekt zaten Naphian'ın içinde çalışır).
import { createStore } from "./store";
import { invoke, isTauri, listen, logLine } from "./tauri";
import { settings, setSetting, type FxMode } from "./settings";
import { player } from "./player";
import { ensureSoloist, soloist, stopSoloist } from "./soloist";

export interface ApoStatus {
  supported: boolean;
  installed: boolean;
  cable: boolean;
  config_dir: string | null;
  download_page: string;
}

/** "Yalnız şarkı" yolunun gerçek durumu (Windows'tan okunur). */
export interface CableCheck {
  cable: boolean;
  apo_on_cable: boolean;
  /** Spotify motorunun sesi kablodan mı çıkıyor? null: şu an ses oturumu yok */
  on_cable: boolean | null;
}

type InstallPhase = "idle" | "downloading" | "waiting" | "done" | "error";
type CablePhase = "idle" | "downloading" | "waiting" | "error";
export const apo = createStore<{ status: ApoStatus | null; active: boolean; error: string | null; phase: InstallPhase; pct: number; installError: string | null; cablePhase: CablePhase; cableError: string | null; wiz: string | null; wizBusy: boolean; wizError: string | null; wizWaiting: boolean; route: RouteResult | null; check: CableCheck | null }>({
  status: null,
  active: false,
  error: null,
  phase: "idle",
  pct: 0,
  installError: null,
  cablePhase: "idle",
  cableError: null,
  wiz: null,
  wizBusy: false,
  wizError: null,
  route: null,
  check: null,
  wizWaiting: false,
});

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Efektin Equalizer APO karşılığı. Çıtırtı, titreme, yankı gibi parçalar EQ ile yapılamaz. */
export function apoConfig(mode: FxMode, a: number, cableOnly = false): string | null {
  const f: string[] = [];
  const hp = (hz: number) => f.push(`Filter: ON HP Fc ${Math.round(hz)} Hz`);
  const hpq = (hz: number, q: number) => f.push(`Filter: ON HPQ Fc ${Math.round(hz)} Hz Q ${q}`);
  const lpq = (hz: number, q: number) => f.push(`Filter: ON LPQ Fc ${Math.round(hz)} Hz Q ${q}`);
  const pk = (hz: number, g: number, q: number) => f.push(`Filter: ON PK Fc ${Math.round(hz)} Hz Gain ${r1(g)} dB Q ${q}`);
  const ls = (hz: number, g: number) => f.push(`Filter: ON LS Fc ${Math.round(hz)} Hz Gain ${r1(g)} dB`);
  const hs = (hz: number, g: number) => f.push(`Filter: ON HS Fc ${Math.round(hz)} Hz Gain ${r1(g)} dB`);
  let boost = 0; // en büyük yükseltme: bozulmasın diye önce bu kadar kısılır
  let level = 0; // süzgeçlerin götürdüğü ses için telafi
  switch (mode) {
    case "plak":
      hp(35); lpq(12500 - 6000 * a, 0.7); pk(180, 1.5 + 2 * a, 0.9); hs(9000, -2 * a);
      boost = 1.5 + 2 * a;
      break;
    case "kaset":
      hp(45); lpq(11000 - 5000 * a, 0.6); pk(120, 2 + 2 * a, 0.8); pk(3000, 1 + a, 1);
      boost = 2 + 2 * a;
      break;
    case "radyo":
      hpq(320 + 200 * a, 0.8); lpq(3600 - 900 * a, 0.9); pk(1600, 4 + 3 * a, 1.2);
      boost = 4 + 3 * a; level = 4;
      break;
    case "salon":
      hp(60); pk(250, 1.5 + 1.5 * a, 0.8); hs(6000, -2 - 3 * a);
      boost = 1.5 + 1.5 * a;
      break;
    case "bas":
      ls(95, 4 + 8 * a); pk(55, 2 + 4 * a, 1); pk(350, -1 - 2 * a, 1);
      boost = 4 + 8 * a + 1;
      break;
    case "lofi":
      hp(90); lpq(5200 - 2200 * a, 0.7); pk(900, 2, 0.8);
      boost = 2; level = 2;
      break;
    default:
      return null;
  }
  const pre = r1(-boost + Math.min(level, boost));
  const head = `# Naphian tarafından yazıldı: ${mode} %${Math.round(a * 100)}. Naphian kapanınca boşaltılır.`;
  // Sanal kablo modunda yalnız VB-CABLE'da çalış; hoparlör (Discord vb.) temiz kalır.
  const lines = cableOnly ? [head, "Device: CABLE Input", `Preamp: ${pre} dB`, ...f, "Device: all", ""] : [head, `Preamp: ${pre} dB`, ...f, ""];
  return lines.join("\r\n");
}

export async function refreshApo(): Promise<ApoStatus | null> {
  try {
    const status = await invoke<ApoStatus>("apo_status");
    apo.set({ status });
    return status;
  } catch {
    return null;
  }
}

let last: string | null | undefined;
let timer: number | undefined;

function sync() {
  if (timer !== undefined) return;
  timer = window.setTimeout(async () => {
    timer = undefined;
    const s = settings.get();
    const st = soloist.get().status;
    // Yalnız Spotify bu bilgisayarda çalarken: duraklayınca diğer uygulamaların sesi etkilenmesin.
    const spotifyHere = player.get().source !== "kaset" && (st === "playing" || st === "buffering");
    const want = s.apoEq && spotifyHere && apo.get().status?.installed ? apoConfig(s.fxMode, s.fxAmount, s.apoCable && !!apo.get().status?.cable) : null;
    if (want === last) return;
    try {
      await invoke("apo_apply", { text: want });
      last = want;
      apo.set({ active: !!want, error: null });
    } catch (e) {
      logLine(`apo: ${e}`);
      apo.set({ active: false, error: String(e) });
    }
  }, 250);
}

export async function initApo() {
  if (!isTauri) return;
  const st = await refreshApo();
  if (!st?.supported) return;
  // Önceki oturum çökerek kapandıysa kalan ayarı temizle, sonra güncel olanı yaz.
  last = undefined;
  settings.sub(sync);
  player.sub(sync);
  soloist.sub(sync);
  sync();
  // Sanal kablo modu açıksa Soloist her başladığında yönlendirmeyi tazele.
  let checkedPort: number | null = null;
  let lastPort: number | null = null;
  soloist.sub(() => {
    const port = soloist.get().port ?? null;
    if (port && port !== lastPort) {
      lastPort = port;
      checkedPort = null;
      if (settings.get().apoCable && apo.get().status?.cable) routeCable(true).then((route) => apo.set({ route }));
    }
    // Şarkı çalmaya başlayınca yolu bir kez denetle: sorun varsa düğme "Düzelt" olur.
    const st = soloist.get().status;
    if (port && checkedPort !== port && st === "playing" && settings.get().apoCable && !apo.get().wizBusy) {
      checkedPort = port;
      window.setTimeout(() => checkCable(), 2500);
    }
  });
  // Naphian kurulurken "Equalizer APO da kurulsun" denildiyse şimdi başlat.
  if (!st.installed && (await invoke<boolean>("apo_take_pending").catch(() => false))) {
    const { toast } = await import("./ui");
    toast("Equalizer APO kuruluyor: Windows izin isterse Evet de, sonra hoparlörünü işaretle.", "info", undefined, 12000);
    installApo();
  }
}

/** Ayarı aç/kapa: açarken APO yoksa false döner. */
export async function setApoEq(on: boolean) {
  const st = on ? await refreshApo() : apo.get().status;
  setSetting("apoEq", on && !!st?.installed);
  if (on && st?.installed) last = undefined;
  sync();
  return !on || !!st?.installed;
}

let pollTimer: number | undefined;

/**
 * Tek tıkla kurulum: resmi kurulum dosyası indirilir, doğrulanır ve açılır.
 * Windows yönetici onayı ister; kullanıcı son adımda hoparlörünü işaretler.
 * Kurulum bitince kendiliğinden algılanır ve ayar açılır.
 */
export async function installApo() {
  if (!isTauri || apo.get().phase === "downloading") return;
  apo.set({ phase: "downloading", pct: 0, installError: null });
  const un = await listen<{ received: number; total: number | null }>("apo-download", (p) => {
    if (p.total) apo.set({ pct: Math.round((p.received / p.total) * 100) });
  });
  try {
    await invoke("apo_install");
    apo.set({ phase: "waiting" });
    clearInterval(pollTimer);
    const started = Date.now();
    pollTimer = window.setInterval(async () => {
      const st = await refreshApo();
      if (st?.installed) {
        clearInterval(pollTimer);
        apo.set({ phase: "done" });
        await setApoEq(true);
        if (settings.get().fxMode === "off") setSetting("fxMode", "bas");
      } else if (Date.now() - started > 15 * 60_000) {
        clearInterval(pollTimer);
        apo.set({ phase: "idle" });
      }
    }, 3000);
  } catch (e) {
    logLine(`apo install: ${e}`);
    apo.set({ phase: "error", installError: String(e) });
  } finally {
    un();
  }
}

let cableTimer: number | undefined;

/** VB-CABLE: resmi paket indirilir, kurulum programının imzası doğrulanır ve açılır. */
export async function installCable() {
  if (apo.get().cablePhase === "downloading") return;
  apo.set({ cablePhase: "downloading", cableError: null });
  try {
    await invoke("cable_install");
    apo.set({ cablePhase: "waiting" });
    clearInterval(cableTimer);
    const started = Date.now();
    cableTimer = window.setInterval(async () => {
      const st = await refreshApo();
      if (st?.cable) {
        clearInterval(cableTimer);
        apo.set({ cablePhase: "idle" });
        setSetting("apoCable", true);
        sync();
      } else if (Date.now() - started > 15 * 60_000) {
        clearInterval(cableTimer);
        apo.set({ cablePhase: "idle" });
      }
    }, 3000);
  } catch (e) {
    logLine(`cable install: ${e}`);
    apo.set({ cablePhase: "error", cableError: String(e) });
  }
}

export const openConfigurator = () => invoke("apo_open_configurator");
export const openWindowsPanel = (which: "apps-volume" | "recording") => invoke("open_windows_panel", { which });

export interface RouteResult {
  app_output: boolean;
  listen: boolean;
  errors: string[];
}

/** Soloist'i sanal kabloya yönlendir, kablonun sesini hoparlöre aktar (ya da geri al). */
export async function routeCable(on: boolean): Promise<RouteResult> {
  try {
    const r = await invoke<RouteResult>("cable_route", { on });
    if (r.errors.length) logLine(`cable route: ${r.errors.join("; ")}`);
    return r;
  } catch (e) {
    return { app_output: false, listen: false, errors: [String(e)] };
  }
}

export async function setApoCable(on: boolean) {
  setSetting("apoCable", on);
  last = undefined;
  sync();
  const r = await routeCable(on);
  apo.set({ route: r });
}

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
async function waitFor(ok: (st: ApoStatus) => boolean, minutes = 15) {
  const end = Date.now() + minutes * 60_000;
  while (Date.now() < end) {
    const st = await refreshApo();
    if (st && ok(st)) return true;
    await sleep(3000);
  }
  return false;
}

export async function checkCable(): Promise<CableCheck | null> {
  try {
    const check = await invoke<CableCheck>("cable_check");
    apo.set({ check });
    if (check.on_cable === false || !check.apo_on_cable) logLine(`cable check: ${JSON.stringify(check)}`);
    return check;
  } catch (e) {
    logLine(`cable check: ${e}`);
    return null;
  }
}

/** Denetim bir sorun buldu mu? (Yalnız şarkı modu açıkken.) */
export function musicOnlyBroken(c: CableCheck | null) {
  return !!c && (!c.cable || !c.apo_on_cable || c.on_cable === false);
}

let cancelled = false;
/** Bekleyen "Düzelt" adımından vazgeç. */
export function cancelMusicOnly() {
  cancelled = true;
}
/** Aygıt seçici penceresini yeniden aç (kapandıysa ya da arkada kaldıysa). */
export const reopenSelector = () => openConfigurator().catch((e) => apo.set({ wizError: String(e) }));

async function waitCheck(ok: (c: CableCheck) => boolean, minutes = 10) {
  const end = Date.now() + minutes * 60_000;
  while (Date.now() < end && !cancelled) {
    const c = await checkCable();
    if (c && ok(c)) return true;
    await sleep(3000);
  }
  return false;
}

/** Spotify motorunu yeniden aç: yeni ses yolunu ancak sesi yeniden açınca kullanır. */
async function restartEngine() {
  await stopSoloist();
  await sleep(800);
  await ensureSoloist().catch(() => {});
  await sleep(1500);
  apo.set({ route: await routeCable(true) });
}

/**
 * Tek tuş: efekt yalnız şarkıda. Eksik olanı kurar (sanal kablo, Equalizer APO),
 * APO'nun kabloya bağlı olduğunu Windows'tan okuyup doğrular, ses hizmetini
 * yeniden başlatır (bilgisayarı yeniden başlatmaya gerek kalmasın), Spotify'ı kabloya
 * yönlendirip motoru yeniden açar ve sesin gerçekten kablodan çıktığını denetler.
 * "Düzelt" de aynı işi yapar: zaten tamam olan adımlar atlanır.
 */
export async function setupMusicOnly() {
  if (apo.get().wizBusy) return;
  const say = (wiz: string) => apo.set({ wiz });
  cancelled = false;
  apo.set({ wizBusy: true, wizError: null, route: null });
  try {
    let st = await refreshApo();
    if (!st?.supported) throw new Error("yalnız Windows");
    if (!st.cable) {
      say("Sanal kablo kuruluyor. Windows izin isterse Evet de, sonra \"Install Driver\"a bas.");
      await installCable();
      if (apo.get().cablePhase === "error") throw new Error(apo.get().cableError ?? "sanal kablo kurulamadı");
      if (!(await waitFor((x) => x.cable))) throw new Error("sanal kablo bulunamadı");
    }
    st = (await refreshApo()) ?? st;
    if (!st.installed) {
      say("Equalizer APO kuruluyor. Son adımdaki listede \"CABLE Input\"u işaretle, Tamam de.");
      await installApo();
      if (apo.get().phase === "error") throw new Error(apo.get().installError ?? "Equalizer APO kurulamadı");
      if (!(await waitFor((x) => x.installed))) throw new Error("Equalizer APO bulunamadı");
    }
    let c = await checkCable();
    let audioRestarted = false;
    const needLink = !!c && !c.apo_on_cable;
    if (needLink) {
      // Asıl sorun genelde bu: APO yalnız hoparlöre bağlı, kabloya değil.
      await openConfigurator().catch((e) => {
        throw new Error(`Equalizer APO'nun aygıt listesi açılamadı (${e})`);
      });
      say("Açılan \"Device Selector\" penceresinde \"CABLE Input\"u işaretle (hoparlörün işaretli kalabilir), Tamam de. Yeniden başlat diye sorarsa Hayır de, ben hallederim.");
      apo.set({ wizWaiting: true });
      const ok = await waitCheck((x) => x.apo_on_cable, 3);
      apo.set({ wizWaiting: false });
      if (cancelled) throw new Error("vazgeçildi");
      if (!ok) throw new Error("\"CABLE Input\" işaretlenmiş görünmüyor. Pencere açılmadıysa ya da işaretlediysen tekrar dene");
    }
    if (needLink) {
      say("Ses hizmeti yeniden başlatılıyor (bilgisayarı yeniden başlatmana gerek yok). Windows izin isterse Evet de.");
      await invoke("audio_restart").catch((e) => {
        throw new Error(`${e}. Bilgisayarı bir kez yeniden başlatman yeter`);
      });
      audioRestarted = true;
      await sleep(2000);
    }
    say("Spotify kabloya yönlendiriliyor…");
    setSetting("apoEq", true);
    if (settings.get().fxMode === "off") setSetting("fxMode", "bas");
    await setApoCable(true);
    c = await checkCable();
    if (audioRestarted || c?.on_cable === false) {
      say("Spotify motoru yeniden açılıyor…");
      await restartEngine();
      c = await checkCable();
    }
    const r = apo.get().route;
    if (r && r.errors.length) {
      say("Neredeyse hazır: aşağıdaki adımları elle bir kez yap.");
    } else if (c?.on_cable === false) {
      say("Spotify hâlâ kabloya gitmiyor. Aşağıdaki \"Elle\" adımını bir kez yap.");
      apo.set({ route: { app_output: false, listen: r?.listen ?? true, errors: ["Spotify kabloya geçmedi"] } });
    } else {
      say(audioRestarted ? "Hazır. Şarkıyı yeniden başlat; efekt yalnız şarkıda duyulur." : "Hazır. Efekt yalnız şarkıda duyulur, diğer tüm sesler temiz kalır.");
    }
  } catch (e) {
    const msg = String(e instanceof Error ? e.message : e);
    apo.set({ wizError: msg === "vazgeçildi" ? null : msg, wiz: null });
    if (msg !== "vazgeçildi") {
      const { toastError } = await import("./ui");
      toastError(`Düzeltilemedi: ${msg}`);
    }
  } finally {
    apo.set({ wizBusy: false, wizWaiting: false });
  }
}
