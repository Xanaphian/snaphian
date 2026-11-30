// Ortak Spotify bağlantısı kaldırıldı: Spotify geliştirme modunda kotayı geliştirici hesabı
// başına sayıyor, ortak bağlantıda bir kişinin yoğun kullanımı herkesi saatlerce kilitliyordu.
// Spotify'a bağlı olmayan (ya da eski ortak oturumu silinmiş) herkese açılışta kendi API'sini
// (Client ID) bağlatan pencere gösterilir.
import { invoke, isTauri, logLine } from "./tauri";
import { settings } from "./settings";
import { ui } from "./ui";

let shown = false;
export async function maybeAskOwnApi(tries = 20) {
  if (shown || !isTauri) return;
  const s = settings.get();
  const st = await invoke<{ client_id?: string | null; logged_in?: boolean }>("auth_status").catch(() => null);
  if (!st) return logLine("ownApi: skip, no auth status");
  // Kendi API'siyle girişliyse sorma
  if (st.client_id && st.logged_in) return;
  // Kurulumu hiç bitirmemişse kurulum sihirbazı zaten sorar
  if (!s.setupDone && !st.client_id) return logLine("ownApi: skip, setup pending");
  const u = ui.get();
  if (u.dialog || u.palette || u.view === "mini" || u.route.page === "setup") {
    // Başka bir pencere açıksa (ör. açılışta başlat sorusu) kapanınca yeniden dene
    if (tries > 0) window.setTimeout(() => maybeAskOwnApi(tries - 1), 3000);
    else logLine("ownApi: skip, another window stayed open");
    return;
  }
  shown = true;
  logLine("ownApi: showing connect dialog");
  ui.set({ dialog: { kind: "ownApi" } });
}
