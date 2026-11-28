// Tarayıcı önizlemesinde Rust komutlarının sahte karşılıkları.
import { mockKaset } from "./mock";

const store: Record<string, unknown> = {};

export async function mockInvoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  const params = new URLSearchParams(location.search);
  const setup = params.has("setup");
  const easy = params.has("easy");
  switch (cmd) {
    case "settings_get":
      return { setupDone: !setup, theme: params.get("theme") ?? "hifi", rackPalette: params.get("pal") ?? "raf", rackCustom: params.get("custom") ? JSON.parse(params.get("custom")!) : null, ...(params.get("route") ? { lastRoute: params.get("route") } : {}), hifiTried: true, ...(params.has("wheel") ? { wheelMode: true } : {}), ...(params.get("skin") ? { wheelFinish: params.get("skin") } : {}), ...(params.get("col") ? { wheelColor: params.get("col") } : {}), ...(params.get("zoom") ? { wheelScale: +params.get("zoom")! } : {}), ...store };
    case "settings_set":
      Object.assign(store, (args as any)?.patch ?? {});
      return store;
    case "auth_status":
      return { client_id: setup && !easy ? null : "0123456789abcdef0123456789abcdef", logged_in: !setup, redirect_uri: "http://127.0.0.1:5589/callback", scope_ok: true, builtin: easy };
    case "apo_status":
      return { supported: true, installed: true, cable: false, config_dir: null, download_page: "https://sourceforge.net/projects/equalizerapo/" };
    case "apo_apply":
    case "apo_install":
      return null;
    case "apo_take_pending":
      return false;
    case "cable_install":
    case "apo_open_configurator":
    case "open_windows_panel":
      return null;
    case "cable_route":
      return { app_output: true, listen: true, errors: [] };
    case "cable_check":
      return { cable: true, apo_on_cable: false, on_cable: false };
    case "audio_restart":
      return null;
    case "soloist_status":
      return {
        supported: true,
        installed: !setup,
        version: setup ? null : "soloist 1.4.2 (2026-11-20)",
        installed_at: 1764000000,
        has_key: !setup || easy,
        builtin_key: easy,
        running: !setup,
        port: 40123,
        downloads_page: "https://developer.spotify.com/documentation/soloist/reference/downloads-and-updates",
        key_page: "https://developer.spotify.com/dashboard/soloist",
        folder: "C:\\Users\\Enes\\AppData\\Roaming\\com.dalga.player\\soloist",
      };
    case "kaset_list":
      return mockKaset;
    case "app_info":
      return { version: "0.1.0", platform: "windows", logs: "", data: "C:\\Users\\Enes\\AppData\\Roaming\\com.dalga.player" };
    case "soloist_log_tail":
      return "soloist started | waiting for Spotify Connect session";
    default:
      return null;
  }
}
