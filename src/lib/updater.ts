// Otomatik güncelleme: açılıştan kısa süre sonra, 10 dakikada bir ve pencereye dönünce GitHub sürümlerine bakar.
// Yeni sürüm varsa arka planda indirir. Durum `updates` deposunda tutulur; üst çubuktaki
// "Güncelle" düğmesi bunu gösterir, tıklanınca kurar ve uygulamayı yeniden başlatır.
import { isTauri } from "./tauri";
import { toast } from "./ui";
import { createStore } from "./store";
import { invoke, listen } from "./tauri";
import { settings } from "./settings";

const FIRST_CHECK_MS = 15_000;
const EVERY_MS = 10 * 60 * 1000;
const FOCUS_GAP_MS = 2 * 60 * 1000;
/** İndirme bu kadar süre hiç ilerlemezse bırakılır, sonraki denetimde yeniden denenir. */
const STALL_MS = 90_000;
let lastCheck = 0;

export type UpdatePhase = "idle" | "downloading" | "ready" | "installing" | "error";
export const updates = createStore<{ phase: UpdatePhase; version: string; pct: number | null }>({ phase: "idle", version: "", pct: null });

// Tarayıcı önizlemesinde düğmeyi görmek için: ?update
if (!isTauri && typeof location !== "undefined" && new URLSearchParams(location.search).has("update")) {
  updates.set({ phase: "ready", version: "9.9.9" });
}

let busy = false;
/** İndirilmiş, kurulmayı bekleyen sürüm. */
let pending: { version: string; install: () => Promise<void> } | null = null;

/** Hazır güncellemeyi kurar ve Naphian'ı yeniden başlatır. */
export async function installUpdate() {
  if (updates.get().phase === "installing") return;
  const u = pending;
  if (!u) {
    if (updates.get().phase !== "downloading") void checkForUpdate(true);
    return;
  }
  updates.set({ phase: "installing" });
  try {
    // Kurulumdan önce oturumun yedeğini al ve motoru kendimiz kapat: yeni sürüm açılınca
    // kayıtlı oturumla doğrudan bağlansın, cihazı Spotify'dan yeniden seçmek gerekmesin.
    try {
      // çalan şarkının saniyesi: yeni sürüm açılınca buradan sürer
      (await import("./player")).saveResume();
      const { soloist, stopSoloist } = await import("./soloist");
      const wasLoggedIn = soloist.get().loggedIn;
      // Önce motoru kapat, sonra yedekle: çalışırken kilitli tuttuğu dosyalar da yedeğe girsin.
      await stopSoloist();
      if (wasLoggedIn && settings.get().engine === "soloist") await invoke("soloist_save_session").catch(() => {});
      // Yeni sürüm açılınca oturum gecikirse yedeği beklemeden geri koysun.
      try {
        localStorage.setItem("naphian.updatedAt", String(Date.now()));
      } catch {}
    } catch {
      /* motor yoksa sorun değil */
    }
    await u.install();
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  } catch (e) {
    console.warn("güncelleme kurulamadı", e);
    updates.set({ phase: "ready" });
    toast("GÜNCELLEME KURULAMADI, TEKRAR DENE", "error");
    // Kurulum için kapattığımız ses motorunu geri aç; yoksa müzik yeniden başlatana kadar çalmaz.
    import("./soloist").then((m) => m.ensureSoloist()).catch(() => {});
  }
}

export async function checkForUpdate(manual = false): Promise<"none" | "ready" | "error"> {
  if (!isTauri) return "none";
  if (busy) {
    if (manual) toast(updates.get().phase === "downloading" ? "GÜNCELLEME İNDİRİLİYOR, BİTİNCE DÜĞMESİ ÇIKACAK" : "GÜNCELLEMELERE BAKILIYOR", "info");
    return "none";
  }
  if (pending && manual) {
    toast(`NAPHIAN ${updates.get().version} HAZIR, SAĞ ÜSTTEKİ GÜNCELLE DÜĞMESİNE BAS`, "info");
    return "ready";
  }
  busy = true;
  lastCheck = Date.now();
  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const u = await check({ timeout: 30_000 });
    // Hazır bekleyen sürümden daha yenisi çıkmadıysa bir şey yapma
    if (pending && (!u || u.version === updates.get().version)) return "ready";
    if (!u) {
      if (manual) toast("NAPHIAN GÜNCEL", "ok");
      return "none";
    }
    updates.set({ phase: "downloading", version: u.version, pct: 0 });
    let total = 0;
    let got = 0;
    // Bağlantı donarsa indirme sonsuza kadar beklemesin: yoksa Naphian yeniden açılana kadar güncelleme aranmazdı
    let moved = Date.now();
    let watch: number | undefined;
    const stalled = new Promise<never>((_, no) => {
      watch = window.setInterval(() => Date.now() - moved > STALL_MS && no(new Error("indirme durdu")), 5000);
    });
    const down = u.download((ev) => {
      moved = Date.now();
      if (ev.event === "Started") total = ev.data.contentLength ?? 0;
      else if (ev.event === "Progress") {
        got += ev.data.chunkLength;
        if (total) updates.set({ pct: Math.min(99, Math.round((got / total) * 100)) });
      }
    });
    await Promise.race([down, stalled]).finally(() => clearInterval(watch));
    pending = u;
    updates.set({ phase: "ready", pct: null });
    invoke("tray_set_update", { version: u.version }).catch(() => {});
    // Bildirim artık kalıcı şeritte (UpdateBanner): kapanana kadar ekranda durur.
    return "ready";
  } catch (e) {
    console.warn("güncelleme denetimi başarısız", e);
    // Daha yenisi inemediyse önceden inen sürüm hâlâ kurulabilir: düğme kaybolmasın
    if (updates.get().phase === "downloading") updates.set(pending ? { phase: "ready", version: pending.version, pct: null } : { phase: "idle", pct: null });
    if (manual) toast("GÜNCELLEME DENETLENEMEDİ, İNTERNETİ KONTROL ET", "error");
    return "error";
  } finally {
    busy = false;
  }
}

export function startAutoUpdate() {
  if (!isTauri) return;
  // Sağ alttaki simgenin menüsünden "Güncelle"
  listen("tray-update", () => (pending ? void installUpdate() : void checkForUpdate(true)));
  window.setTimeout(() => checkForUpdate(), FIRST_CHECK_MS);
  window.setInterval(() => checkForUpdate(), EVERY_MS);
  // Pencereye dönünce de bak: arka planda kalırken çıkan sürüm hemen görünsün
  const onBack = () => {
    if (document.visibilityState === "visible" && Date.now() - lastCheck > FOCUS_GAP_MS) void checkForUpdate();
  };
  window.addEventListener("focus", onBack);
  document.addEventListener("visibilitychange", onBack);
}
