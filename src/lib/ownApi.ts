// Kurulu uygulamalarda: ortak Spotify bağlantısını kullanan herkese her açılışta kendi
// API'lerini (Client ID) bağlamaları gerektiğini anlat. Spotify geliştirme modunda kotayı
// geliştirici hesabı başına sayıyor; ortak bağlantıda bir kişinin yoğun kullanımı herkesi
// saatlerce kilitleyebiliyor. Varsayılan: herkes kendi kotasında. Yalnız "Premium'um yok" diyen
// ortak bağlantıda kalır.
import { invoke, isTauri } from "./tauri";
import { settings } from "./settings";
import { ui } from "./ui";

let shown = false;
export async function maybeAskOwnApi(tries = 20) {
  if (shown || !isTauri) return;
  const s = settings.get();
  if (!s.setupDone || s.sharedByChoice) return;
  const st = await invoke<{ builtin?: boolean }>("auth_status").catch(() => null);
  // Zaten kendi API'ni kullanıyorsa sorma
  if (!st?.builtin) return;
  const u = ui.get();
  if (u.dialog || u.palette || u.view === "mini" || u.route.page === "setup") {
    // Başka bir pencere açıksa (ör. açılışta başlat sorusu) kapanınca yeniden dene
    if (tries > 0) window.setTimeout(() => maybeAskOwnApi(tries - 1), 3000);
    return;
  }
  shown = true;
  ui.set({ dialog: { kind: "ownApi" } });
}
