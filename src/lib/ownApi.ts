// Kurulu uygulamalarda bir kez: ortak Spotify bağlantısını kullananlara kendi API'lerini
// (Client ID) bağlamalarını öner. Spotify geliştirme modunda kotayı geliştirici hesabı başına
// sayıyor; ortak bağlantıda bir kişinin yoğun kullanımı herkesi saatlerce kilitleyebiliyor.
import { invoke, isTauri } from "./tauri";
import { settings } from "./settings";
import { ui } from "./ui";

let shown = false;
export async function maybeAskOwnApi() {
  if (shown || !isTauri) return;
  const s = settings.get();
  if (!s.setupDone || s.ownApiAsked) return;
  const st = await invoke<{ builtin?: boolean; logged_in: boolean }>("auth_status").catch(() => null);
  // Zaten kendi API'ni kullanıyorsa ya da hiç giriş yapmamışsa sorma
  if (!st?.builtin || !st.logged_in) return;
  const u = ui.get();
  if (u.dialog || u.palette || u.view === "mini" || u.route.page === "setup") return;
  shown = true;
  ui.set({ dialog: { kind: "ownApi" } });
}
