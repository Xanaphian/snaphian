// Otomatik güncelleme: açılıştan kısa süre sonra ve 6 saatte bir GitHub sürümlerine bakar.
// Yeni sürüm varsa arka planda indirir, hazır olunca "Yeniden başlat" düğmeli bir bildirim gösterir.
import { isTauri } from "./tauri";
import { toast } from "./ui";

const FIRST_CHECK_MS = 15_000;
const EVERY_MS = 6 * 60 * 60 * 1000;
let busy = false;
let ready: string | null = null;

async function installNow(u: { install: () => Promise<void> }) {
  try {
    await u.install();
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  } catch (e) {
    console.warn("güncelleme kurulamadı", e);
    toast("GÜNCELLEME KURULAMADI, SONRA TEKRAR DENENECEK", "error");
  }
}

export async function checkForUpdate(manual = false): Promise<"none" | "ready" | "error"> {
  if (!isTauri || busy) return "none";
  if (ready) {
    if (manual) toast(`NAPHIAN ${ready} HAZIR, YENİDEN BAŞLATINCA KURULUR`, "info");
    return "ready";
  }
  busy = true;
  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const u = await check();
    if (!u) return "none";
    await u.download();
    ready = u.version;
    toast(`NAPHIAN ${u.version} İNDİRİLDİ`, "ok", { label: "YENİDEN BAŞLAT", run: () => installNow(u) }, 20_000);
    return "ready";
  } catch (e) {
    console.warn("güncelleme denetimi başarısız", e);
    return "error";
  } finally {
    busy = false;
  }
}

export function startAutoUpdate() {
  if (!isTauri) return;
  window.setTimeout(() => checkForUpdate(), FIRST_CHECK_MS);
  window.setInterval(() => checkForUpdate(), EVERY_MS);
}
