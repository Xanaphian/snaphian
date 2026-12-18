// İsteğe bağlı YouTube / YouTube Music hesabı: Ayarlar > Bağlantılar'dan açılır (varsayılan kapalı).
// Bağlanınca Kasetçalar'da hesabın oynatma listeleri ve Beğenilenler görünür; seçilen liste
// mevcut playlist indirmesiyle MP3 olarak kendi kasetine iner (özel listeler dahil).
import { createStore } from "./store";
import { invoke } from "./tauri";
import { settings } from "./settings";

export interface YtStatus {
  logged_in: boolean;
  channel: string | null;
  /** Derlemeye gömülü Google kaydı var mı (yoksa kullanıcı kendi Client ID'sini girer) */
  builtin: boolean;
  client_id: string | null;
}

export interface YtPlaylist {
  id: string;
  title: string;
  count: number;
  thumb: string | null;
  url: string;
}

export const ytAccount = createStore<{ status: YtStatus | null; busy: boolean }>({ status: null, busy: false });

const ERRORS: Record<string, string> = {
  yt_client_missing: "Önce Google Client ID'sini gir.",
  yt_client_invalid: "Client ID …apps.googleusercontent.com ile bitmeli.",
  yt_not_logged_in: "YouTube hesabı bağlı değil.",
  yt_session_expired: "YouTube oturumunun süresi dolmuş. Yeniden bağlan.",
  yt_quota: "YouTube bugünlük istek sınırına ulaşıldı. Yarın yeniden dene.",
  yt_playlist_not_found: "Bu liste bulunamadı ya da bu hesaba ait değil.",
  yt_no_refresh: "Google kalıcı izin vermedi. Hesap izinlerinden Naphian'ı kaldırıp yeniden bağlan.",
  login_timeout: "Giriş 5 dakika içinde tamamlanmadı.",
  login_cancelled: "Giriş iptal edildi.",
  login_denied: "Google izin vermedi.",
  network: "Bağlantı kurulamadı. İnternetini kontrol et.",
};

export function ytErrorText(e: unknown) {
  const s = String(e);
  for (const [k, v] of Object.entries(ERRORS)) if (s.startsWith(k)) return v;
  if (s.startsWith("token_error:")) return `Google girişi reddetti: ${s.slice(12).trim().slice(0, 160)}`;
  return s.slice(0, 200);
}

/** Ayar açık ve hesap bağlı mı? (Kapalıyken hiçbir yerde YouTube hesabı kullanılmaz.) */
export function ytReady() {
  return settings.get().ytAccount && !!ytAccount.get().status?.logged_in;
}

export async function loadYtStatus() {
  try {
    ytAccount.set({ status: await invoke<YtStatus>("yt_status") });
  } catch {
    /* eski sürüm ya da komut yok */
  }
}

export async function ytLogin() {
  ytAccount.set({ busy: true });
  try {
    ytAccount.set({ status: await invoke<YtStatus>("yt_login") });
  } finally {
    ytAccount.set({ busy: false });
  }
}

export async function ytCancel() {
  await invoke("yt_cancel").catch(() => {});
}

export async function ytLogout() {
  ytAccount.set({ status: await invoke<YtStatus>("yt_logout") });
}

export async function ytSetClient(clientId: string, clientSecret: string) {
  ytAccount.set({ status: await invoke<YtStatus>("yt_set_client", { clientId, clientSecret }) });
}

export async function ytPlaylists(): Promise<YtPlaylist[]> {
  return invoke<YtPlaylist[]>("yt_playlists");
}
