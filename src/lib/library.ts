// Kullanıcı profili ve çalma listeleri (sol panel ve "listeye ekle" için).
import { createStore } from "./store";
import { clearApiCache, forgetRecent, net, sp } from "./spotify";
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

/** Hesap değişince (çıkış ya da başka hesapla giriş) o hesaba ait saklanan bilgiler burada unutulur. */
const onSwitch: (() => void)[] = [];
export const onAccountSwitch = (forget: () => void) => void onSwitch.push(forget);
/** Belleği doldurmuş olan hesap */
let owner: string | null = null;
function forgetAccount() {
  owner = null;
  clearApiCache();
  forgetRecent();
  onSwitch.forEach((f) => f());
}

/** Çıkış yapıldı: eski hesabın listeleri, beğenileri ve önbelleği kalmasın. */
export function signedOut() {
  loadSeq++; // yolda olan yükleme eski hesabı geri yazmasın
  loading = null;
  forgetAccount();
  library.set((s) => ({ me: null, playlists: [], error: null, savedRev: s.savedRev + 1 }));
}
/** Giriş yapıldı: kitaplık yeni oturumla baştan yüklensin. */
export function signedIn() {
  clearApiCache();
  return loadLibrary(true);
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
      if (seq === loadSeq) {
        const other = !!owner && owner !== me.id;
        if (other) forgetAccount();
        owner = me.id;
        library.set((s) => ({ me, playlists, loaded: true, error: null, savedRev: s.savedRev + (other ? 1 : 0) }));
      }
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

// İnternet yokken yüklenemediyse bağlantı dönünce kendiliğinden yüklensin
let seenBack = 0;
net.sub(() => {
  const { back } = net.get();
  if (back === seenBack) return;
  seenBack = back;
  if (library.get().error) loadLibrary(true);
});

export function ownPlaylists(): Playlist[] {
  const me = library.get().me;
  return library.get().playlists.filter((p) => p.owner.id === me?.id || p.collaborative);
}

export function isOwn(p: Playlist | undefined | null): boolean {
  const me = library.get().me;
  return !!p && (p.owner.id === me?.id || !!p.collaborative);
}
