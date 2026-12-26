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
  /** Kaydedilen albüm, sanatçı ya da podcast değiştikçe artar (kitaplık sekmeleri yeniden yüklensin) */
  savedRev: number;
}

export const library = createStore<LibState>({ me: null, playlists: [], loaded: false, error: null, savedRev: 0 });

/** Şarkıları değişen listeler ve değişme zamanı: açık liste ekranları buna bakıp tazelenir. */
export const listEdits = createStore<Record<string, number>>({});
export const noteListEdit = (id: string) => listEdits.set({ [id]: Date.now() });

/** Kitaplığa bir şey eklendi ya da çıkarıldı: ilgili bölüm yeniden yüklensin (şarkı beğenileri ayrı tutulur). */
export function libraryEdited(uris: string[]) {
  if (uris.some((u) => u.startsWith("spotify:playlist:"))) loadLibrary(true);
  if (uris.some((u) => /^spotify:(album|artist|show):/.test(u))) library.set((s) => ({ savedRev: s.savedRev + 1 }));
}

let loading: Promise<void> | null = null;
/** Art arda istenen yüklemelerden yalnız sonuncusu yazar (geç gelen eski yanıt yeni listeyi ezmesin). */
let loadSeq = 0;

export function loadLibrary(force = false): Promise<void> {
  if (loading && !force) return loading;
  if (force) clearApiCache("/me/playlists");
  const seq = ++loadSeq;
  const run = (async () => {
    try {
      const [me, playlists] = await Promise.all([sp.me(), sp.allMyPlaylists()]);
      if (seq === loadSeq) library.set({ me, playlists, loaded: true, error: null });
    } catch (e) {
      logLine(`library load failed: ${e}`);
      if (seq === loadSeq) library.set({ loaded: true, error: String((e as any)?.message ?? e) });
    } finally {
      if (seq === loadSeq) loading = null;
    }
  })();
  loading = run;
  return run;
}

export function ownPlaylists(): Playlist[] {
  const me = library.get().me;
  return library.get().playlists.filter((p) => p.owner.id === me?.id || p.collaborative);
}

export function isOwn(p: Playlist | undefined | null): boolean {
  const me = library.get().me;
  return !!p && (p.owner.id === me?.id || !!p.collaborative);
}
