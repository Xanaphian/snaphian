// Kurulu uygulamalarda: ortak Spotify bağlantısını kullanan herkese her açılışta kendi
// API'lerini (Client ID) bağlamaları gerektiğini anlat. Spotify geliştirme modunda kotayı
// geliştirici hesabı başına sayıyor; ortak bağlantıda bir kişinin yoğun kullanımı herkesi
// saatlerce kilitleyebiliyor. Varsayılan: herkes kendi kotasında. Yalnız "Premium'um yok" diyen
// ortak bağlantıda kalır.
import { invoke, isTauri, logLine } from "./tauri";
import { settings } from "./settings";
import { ui } from "./ui";

let shown = false;
export async function maybeAskOwnApi(tries = 20) {
  if (shown || !isTauri) return;
  const s = settings.get();
  // setupDone'a bakma: kurulum sihirbazından önce giriş yapmış eski kullanıcılarda false kalıyor.
  if (s.sharedByChoice) return logLine("ownApi: skip, shared by choice");
  const st = await invoke<{ builtin?: boolean; logged_in?: boolean }>("auth_status").catch(() => null);
  // Zaten kendi API'ni kullanıyorsa sorma. Hiç giriş yapmamış ve kurulumu bitirmemişse kurulum zaten soracak.
  if (!st?.builtin) return logLine(`ownApi: skip, ${st ? "own api" : "no auth status"}`);
  if (!st.logged_in && !s.setupDone) return logLine("ownApi: skip, setup pending");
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
