// Sayfa gezintisi, bildirimler ve diyaloglar.
import { createStore } from "./store";
import { setSetting, type Settings } from "./settings";

export type Route =
  | { page: "home" }
  | { page: "search"; q?: string; tab?: string }
  | { page: "library"; tab?: string }
  | { page: "liked" }
  | { page: "playlist"; id: string }
  | { page: "album"; id: string }
  | { page: "artist"; id: string }
  | { page: "discography"; id: string; name?: string; tab?: "all" | "album" | "single" | "compilation" }
  | { page: "show"; id: string }
  | { page: "episodes"; tab?: string }
  | { page: "news" }
  | { page: "recent" }
  | { page: "queue" }
  | { page: "lyrics" }
  | { page: "kaset"; tape?: string }
  | { page: "stats" }
  | { page: "mix"; id: string }
  | { page: "recap" }
  | { page: "profile" }
  | { page: "user"; id: string; name?: string }
  | { page: "settings"; tab?: string }
  | { page: "setup" };

export interface Toast {
  id: number;
  text: string;
  kind: "info" | "error" | "ok";
  action?: { label: string; run: () => void };
}

interface UiState {
  route: Route;
  back: Route[];
  forward: Route[];
  toasts: Toast[];
  palette: boolean;
  /** sağ üstteki hızlı ayarlar paneli */
  quick: boolean;
  /** app: normal görünüm, deck: tam ekran hi-fi, mini: küçük pencere */
  view: "app" | "deck" | "mini" | "listen";
  dialog: null | { kind: "addToPlaylist"; uris: string[] } | { kind: "newPlaylist"; uris?: string[]; name?: string } | { kind: "editPlaylist"; id: string } | { kind: "sleep" } | { kind: "eq" } | { kind: "hidden" } | { kind: "keys" } | { kind: "lyricShare" } | { kind: "shareCard"; uri: string } | { kind: "mixMaker"; from?: string } | { kind: "listImport" } | { kind: "coverMaker"; id: string } | { kind: "about" } | { kind: "patchNotes" } | { kind: "autostart" } | { kind: "ownApi" } | { kind: "confirm"; text: string; ok: string; danger?: boolean; done: (v: boolean) => void } | { kind: "prompt"; title: string; value: string; done: (v: string | null) => void };
  menu: null | { x: number; y: number; items: MenuItem[] };
  scrollMemory: Record<string, number>;
}

export interface MenuItem {
  label: string;
  run?: () => void;
  danger?: boolean;
  disabled?: boolean;
  sep?: boolean;
  /** Tıklayınca menü kapanmaz (alt menü açan satırlar). */
  stay?: boolean;
  /** Etiket olduğu gibi gösterilir (cümle düzenine çevrilmez; aygıt adları gibi). */
  raw?: boolean;
  /** Satır yerine sağa sola çekilen kaydırma çubuğu (menü kapanmaz). Değer ayarlardan canlı okunur. */
  slider?: MenuSlider;
  /** Soldaki simge (Icon adı). */
  icon?: string;
  /** Menü açıkken bu tuş satırı çalıştırır ("p", "alt+a"); sağda kısayol olarak görünür. */
  key?: string;
  /** Alt menü: üstüne gelince yanda açılır. */
  sub?: MenuItem[];
}

export interface MenuSlider {
  /** Ayarlardan güncel değeri seçer (çubuk sürüklerken de güncel kalsın diye). */
  select: (s: Settings) => number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  /** Sağda gösterilen değer yazısı */
  format: (v: number) => string;
  /** Çubuk soluk ve kullanılamaz olsun mu */
  disabledWhen?: (s: Settings) => boolean;
  hint?: string;
}

export const ui = createStore<UiState>({
  route: { page: "home" },
  back: [],
  forward: [],
  toasts: [],
  palette: false,
  quick: false,
  view: "app",
  dialog: null,
  menu: null,
  scrollMemory: {},
});

export const routeKey = (r: Route) => JSON.stringify(r);

const persistable = (r: Route) => !["setup", "search"].includes(r.page);

export function go(route: Route) {
  const cur = ui.get().route;
  if (routeKey(cur) === routeKey(route)) return;
  rememberScroll();
  ui.set((s) => {
    // Yeni açılan sayfa baştan başlar; kaydırma yalnız geri/ileri gidince geri yüklenir.
    const scrollMemory = { ...s.scrollMemory };
    delete scrollMemory[routeKey(route)];
    return { route, back: [...s.back.slice(-50), cur], forward: [], scrollMemory };
  });
  if (persistable(route)) setSetting("lastRoute", routeKey(route));
}

export function replaceRoute(route: Route) {
  ui.set({ route });
}

export function goBack() {
  const s = ui.get();
  const prev = s.back[s.back.length - 1];
  if (!prev) return;
  rememberScroll();
  ui.set({ route: prev, back: s.back.slice(0, -1), forward: [s.route, ...s.forward] });
  if (persistable(prev)) setSetting("lastRoute", routeKey(prev));
}

/** Alttaki SÖZ ve SIRA gibi düğmeler: sayfayı açar, sayfa zaten açıksa geldiğin yere döner. */
export function togglePage(route: Route) {
  if (ui.get().route.page !== route.page) go(route);
  else if (ui.get().back.length) goBack();
  else go({ page: "home" });
}

export function goForward() {
  const s = ui.get();
  const next = s.forward[0];
  if (!next) return;
  rememberScroll();
  ui.set({ route: next, forward: s.forward.slice(1), back: [...s.back, s.route] });
  if (persistable(next)) setSetting("lastRoute", routeKey(next));
}

function rememberScroll() {
  const el = document.querySelector(".main-scroll");
  if (!el) return;
  const key = routeKey(ui.get().route);
  ui.set((s) => ({ scrollMemory: { ...s.scrollMemory, [key]: el.scrollTop } }));
}

let toastId = 0;
export function toast(text: string, kind: Toast["kind"] = "info", action?: Toast["action"], ms = 4200) {
  const id = ++toastId;
  ui.set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind, action }] }));
  window.setTimeout(() => ui.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), action ? ms + 3000 : ms);
}

export function errText(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) return String((e as any).message);
  return String(e);
}

export function toastError(e: unknown, prefix = "") {
  toast((prefix ? prefix + ": " : "") + errText(e).toLocaleUpperCase("tr-TR").slice(0, 160), "error");
}

export function openMenu(e: MouseEvent, items: MenuItem[]) {
  e.preventDefault();
  e.stopPropagation();
  ui.set({ menu: { x: e.clientX, y: e.clientY, items } });
}

export function closeMenu() {
  ui.set({ menu: null });
}

/** Uygulama içi onay penceresi (tarayıcının confirm()'i yerine). */
/**
 * Açılınca odaklansın: ref olarak verilir. (autofocus özelliğini tarayıcı bir sayfada yalnız ilk
 * seferinde uyguluyor; ikinci açılan pencerede yazı kutusu odaklanmıyordu.)
 */
export const focusOnMount = (el: HTMLElement | null) => el?.focus();

export function askConfirm(text: string, ok = "TAMAM", danger = false): Promise<boolean> {
  return new Promise((resolve) => ui.set({ dialog: { kind: "confirm", text, ok, danger, done: resolve } }));
}

/** Uygulama içi metin sorusu (prompt() yerine). Vazgeçilirse null. */
export function askText(title: string, value = ""): Promise<string | null> {
  return new Promise((resolve) => ui.set({ dialog: { kind: "prompt", title, value, done: resolve } }));
}

/**
 * Sohbetten bir Spotify kullanıcısının profilini uygulamanın içinde aç. Çark görünümü bu isteği
 * dinleyip kendi ekranında açar; diğer görünümler kullanıcı sayfasına gider.
 */
export const userOpen = createStore<{ req: { id: string; name: string; n: number } | null }>({ req: null });
let userOpenN = 0;
export function openUserProfile(id: string, name: string, inWheel: boolean) {
  if (inWheel) userOpen.set({ req: { id, name, n: ++userOpenN } });
  else go({ page: "user", id, name });
}
