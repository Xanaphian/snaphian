// Gizli oturum (Spotify'daki "Private session"): açıkken çalan şarkı Discord'da ve eşlikte görünmez,
// Naphian'ın dinleme geçmişine ve yıl özetine yazılmaz. Uygulama kapanınca ya da 6 saat sonra biter.
import { createStore } from "./store";
import { toast } from "./ui";

const HOURS = 6;
export const privacy = createStore<{ on: boolean }>({ on: false });
export const isPrivate = () => privacy.get().on;

let timer: number | undefined;
export function togglePrivate() {
  const on = !privacy.get().on;
  clearTimeout(timer);
  privacy.set({ on });
  if (on) timer = window.setTimeout(() => privacy.get().on && togglePrivate(), HOURS * 3600_000);
  toast(on ? "GİZLİ OTURUM AÇIK: DİNLEDİKLERİN BURADA KAYDEDİLMİYOR" : "GİZLİ OTURUM KAPANDI", on ? "ok" : "info");
}
