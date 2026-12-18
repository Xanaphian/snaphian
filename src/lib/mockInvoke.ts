// Tarayıcı önizlemesinde Rust komutlarının sahte karşılıkları.
import { mockKaset, mockStats } from "./mock";

const store: Record<string, unknown> = {};
let mockApiSlot: unknown = 1;

export async function mockInvoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  const params = new URLSearchParams(location.search);
  const setup = params.has("setup");
  const easy = params.has("easy");
  switch (cmd) {
    case "settings_get":
      return { setupDone: !setup, theme: params.get("theme") ?? "hifi", rackPalette: params.get("pal") ?? "raf", rackCustom: params.get("custom") ? JSON.parse(params.get("custom")!) : null, ...(params.get("route") ? { lastRoute: params.get("route") } : {}), hifiTried: true, ...(params.has("wheel") ? { wheelMode: true } : {}), ...(params.has("dj") ? { djMode: true, wheelMode: false } : {}), ...(params.has("std") ? { standardMode: true, wheelMode: false } : {}), ...(params.get("stdbg") ? { stdBg: params.get("stdbg") } : {}), ...(params.get("acc") ? { stdAccent: params.get("acc") } : {}), ...(params.get("skin") ? { wheelFinish: params.get("skin") } : {}), ...(params.get("col") ? { wheelColor: params.get("col") } : {}), ...(params.get("wtarz") ? { wheelTarz: params.get("wtarz") } : {}), ...(params.get("zoom") ? { wheelScale: +params.get("zoom")! } : {}), ...store };
    case "settings_set":
      Object.assign(store, (args as any)?.patch ?? {});
      return store;
    case "auth_status":
      return { client_id: setup && !easy ? null : "0123456789abcdef0123456789abcdef", logged_in: !setup, redirect_uri: "http://127.0.0.1:5589/callback", scope_ok: true, builtin: easy, api_slot: easy ? Number(mockApiSlot ?? 1) : null, api_slots: easy ? 2 : 0 };
    case "yt_status":
      return { logged_in: params.has("yt"), channel: params.has("yt") ? "Kadir" : null, builtin: true, client_id: null };
    case "yt_playlists":
      return [
        { id: "LL", title: "Beğenilenler", count: 0, thumb: null, url: "https://www.youtube.com/playlist?list=LL" },
        { id: "PL1", title: "Yolda dinlemelik", count: 42, thumb: null, url: "https://www.youtube.com/playlist?list=PL1" },
        { id: "PL2", title: "Türkçe rock", count: 118, thumb: null, url: "https://www.youtube.com/playlist?list=PL2" },
      ];
    case "auth_use_api":
      mockApiSlot = (args as any)?.slot;
      return { client_id: "0123456789abcdef0123456789abcdef", logged_in: false, redirect_uri: "http://127.0.0.1:5589/callback", scope_ok: true, builtin: true, api_slot: mockApiSlot, api_slots: 2 };
    case "librespot_status":
      return { running: !setup, port: 40124, has_credentials: !setup, folder: "C:\\Users\\Enes\\AppData\\Roaming\\com.dalga.player\\librespot" };
    case "spotify_stats":
      return mockStats(String((args as any)?.op), (args as any)?.variables);
    case "librespot_log_tail":
      return "librespot motoru açıldı | Spotify'a bağlandı";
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
      return { ...mockKaset };
    case "kaset_save_tapes":
      mockKaset.tapes = (args as any).tapes;
      return { ...mockKaset };
    case "kaset_remove": {
      const ids: string[] = (args as any).ids;
      mockKaset.tracks = mockKaset.tracks.filter((t) => !ids.includes(t.id));
      mockKaset.tapes = mockKaset.tapes.map((t) => ({ ...t, track_ids: t.track_ids.filter((i) => !ids.includes(i)) }));
      return { ...mockKaset };
    }
    case "app_info":
      return { version: "0.1.0", platform: "windows", logs: "", data: "C:\\Users\\Enes\\AppData\\Roaming\\com.dalga.player" };
    case "autostart_get":
    case "autostart_set":
      return { supported: true, enabled: (args?.on as boolean | undefined) ?? false };
    case "soloist_log_tail":
      return "soloist started | waiting for Spotify Connect session";
    default:
      return null;
  }
}
