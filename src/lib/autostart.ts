// Windows açılınca Naphian başlasın mı (Başlangıç uygulamaları). Asıl durum Windows kayıt
// defterindedir; kullanıcı Windows'tan da kapatabildiği için her seferinde oradan okunur.
import { invoke, isTauri } from "./tauri";
import { settings, setSetting } from "./settings";
import { toast, toastError, ui } from "./ui";

export interface AutostartInfo {
  supported: boolean;
  enabled: boolean;
}

export async function getAutostart(): Promise<AutostartInfo> {
  try {
    return (await invoke<AutostartInfo>("autostart_get")) ?? { supported: false, enabled: false };
  } catch {
    return { supported: false, enabled: false };
  }
}

export async function setAutostart(on: boolean, quiet = false): Promise<AutostartInfo | null> {
  setSetting("autostartAsked", true);
  try {
    const r = await invoke<AutostartInfo>("autostart_set", { on });
    if (!quiet) toast(on ? "BİLGİSAYAR AÇILINCA BAŞLAYACAK" : "AÇILIŞTA BAŞLAMA KAPATILDI");
    return r;
  } catch (e) {
    toastError(e, "BAŞLANGIÇ AYARI");
    return null;
  }
}

/**
 * İlk açılışta bir kez sor (kurulum ekranı bittikten sonra). Daha önce açılmışsa
 * ya da Windows dışındaysa sormadan işaretle.
 */
let settled = false;
export async function maybeAskAutostart() {
  if (settled || !isTauri || settings.get().autostartAsked) return;
  const info = await getAutostart();
  if (!info.supported || info.enabled) {
    settled = true;
    if (info.supported) setSetting("autostartAsked", true);
    return;
  }
  // Başka bir pencere açıksa onu bozma; sayfa değişince yeniden denenir.
  const u = ui.get();
  if (settled || u.dialog || u.palette || u.view === "mini" || u.route.page === "setup") return;
  settled = true;
  setSetting("autostartAsked", true);
  ui.set({ dialog: { kind: "autostart" } });
}
