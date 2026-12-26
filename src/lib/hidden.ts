// Gizlenen şarkı ve sanatçılar (Spotify'daki "Bu şarkıyı gizle" gibi). Gizlenenler sırada
// gelince atlanır (hiddenSkip.ts), önerilen sıraya ve kurulan karışımlara hiç girmez.
// Kullanıcı gizli bir şarkıyı kendisi açarsa o sefer çalar.
import { isExplicit } from "./explicit";
import { settings, setSetting } from "./settings";
import { toast } from "./ui";

export interface HiddenTrack {
  uri: string;
  name: string;
  artist: string;
  /** Süreli gizleme: bu ana kadar (ms); yoksa süresiz */
  until?: number;
}
export interface HiddenArtist {
  /** Bazen bilinmez (ses motoru şarkıyı sanatçı kimliği olmadan verebilir); o zaman ad kullanılır */
  uri?: string;
  name: string;
}

/** Kullanıcının kendi açtığı şarkı: gizli olsa da çalar (başka bir şey açılana kadar). */
let allowed = "";

interface Playable {
  uri: string;
  explicit?: boolean;
  artists: { name: string; uri?: string }[];
}

const norm = (s: string) => s.trim().toLocaleLowerCase("tr-TR");
const sameArtist = (a: { uri?: string; name: string }, b: { uri?: string; name: string }) => (a.uri && b.uri ? a.uri === b.uri : norm(a.name) === norm(b.name));

export const isTrackHidden = (uri: string) => settings.get().hiddenTracks.some((t) => t.uri === uri && !(t.until && t.until < Date.now()));
export const isArtistHidden = (a: { uri?: string; name: string }) => settings.get().hiddenArtists.some((h) => sameArtist(h, a));

/** "Müstehcen şarkıları çalma" açıkken E işaretli mi? */
export const isBlocked = (t: { uri: string; explicit?: boolean }) => settings.get().noExplicit && (t.explicit ?? isExplicit(t.uri)) === true;

/** Şarkı gizli mi: kendisi ya da ana sanatçısı gizlenmişse ya da müstehcen şarkılar kapalıysa. Konuk sanatçı sayılmaz. */
export function isHidden(t: Playable): boolean {
  if (isBlocked(t)) return true;
  const { hiddenTracks, hiddenArtists } = settings.get();
  if (!hiddenTracks.length && !hiddenArtists.length) return false;
  return isTrackHidden(t.uri) || (!!t.artists[0]?.name && isArtistHidden(t.artists[0]));
}

/** Gizler; `days` verilirse o kadar gün sonra kendiliğinden geri gelir. */
export function hideTrack(t: HiddenTrack, days = 0) {
  if (isTrackHidden(t.uri)) return;
  allowed = ""; // kendi açtığı şarkıyı şimdi gizlediyse o da atlanır
  setSetting("hiddenTracks", [
    { uri: t.uri, name: t.name, artist: t.artist, ...(days ? { until: Date.now() + days * 86400_000 } : {}) },
    ...settings.get().hiddenTracks.filter((x) => x.uri !== t.uri && !(x.until && x.until < Date.now())),
  ]);
  toast(days ? `ŞARKI ${days} GÜN ATLANACAK` : "ŞARKI GİZLENDİ, SIRADA GELİNCE ATLANACAK", "ok", { label: "GERİ AL", run: () => showTrack(t.uri) });
}
export const showTrack = (uri: string) => setSetting("hiddenTracks", settings.get().hiddenTracks.filter((t) => t.uri !== uri));

export function hideArtist(a: HiddenArtist) {
  if (isArtistHidden(a)) return;
  allowed = "";
  setSetting("hiddenArtists", [{ uri: a.uri, name: a.name }, ...settings.get().hiddenArtists]);
  toast(`"${a.name.toLocaleUpperCase("tr-TR")}" GİZLENDİ, ŞARKILARI ATLANACAK`, "ok", { label: "GERİ AL", run: () => showArtist(a) });
}
export const showArtist = (a: HiddenArtist) => setSetting("hiddenArtists", settings.get().hiddenArtists.filter((h) => !sameArtist(h, a)));

export const allowHidden = (uri?: string) => {
  allowed = uri ?? "";
};
/** Gizli ama kullanıcı kendisi açtı. Müstehcen diye kapatılan şarkı elle açılınca da çalmaz. */
export const hiddenAllowed = (uri: string) => allowed === uri && !isBlocked({ uri });
