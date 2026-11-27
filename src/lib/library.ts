// Kullanıcı profili ve çalma listeleri (sol panel ve "listeye ekle" için).
import { createStore } from "./store";
import { clearApiCache, sp } from "./spotify";
import type { Playlist, User } from "./types";
import { logLine } from "./tauri";

interface LibState {
  me: User | null;
  playlists: Playlist[];
  loaded: boolean;
  error: string | null;
}

export const library = createStore<LibState>({ me: null, playlists: [], loaded: false, error: null });

let loading: Promise<void> | null = null;

export function loadLibrary(force = false): Promise<void> {
  if (loading && !force) return loading;
  if (force) clearApiCache("/me/playlists");
  loading = (async () => {
    try {
      const [me, playlists] = await Promise.all([sp.me(), sp.allMyPlaylists()]);
      library.set({ me, playlists, loaded: true, error: null });
    } catch (e) {
      logLine(`library load failed: ${e}`);
      library.set({ loaded: true, error: String((e as any)?.message ?? e) });
    } finally {
      loading = null;
    }
  })();
  return loading;
}

export function ownPlaylists(): Playlist[] {
  const me = library.get().me;
  return library.get().playlists.filter((p) => p.owner.id === me?.id || p.collaborative);
}

export function isOwn(p: Playlist | undefined | null): boolean {
  const me = library.get().me;
  return !!p && (p.owner.id === me?.id || !!p.collaborative);
}
