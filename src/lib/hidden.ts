// Gizlenen şarkı ve sanatçılar (Spotify'daki "Bu şarkıyı gizle" gibi). Gizlenenler sırada
// gelince atlanır (hiddenSkip.ts), önerilen sıraya ve kurulan karışımlara hiç girmez.
// Kullanıcı gizli bir şarkıyı kendisi açarsa o sefer çalar.
import { settings, setSetting } from "./settings";
import { toast } from "./ui";

export interface HiddenTrack {
  uri: string;
  name: string;
  artist: string;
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
  artists: { name: string; uri?: string }[];
}

const norm = (s: string) => s.trim().toLocaleLowerCase("tr-TR");
const sameArtist = (a: { uri?: string; name: string }, b: { uri?: string; name: string }) => (a.uri && b.uri ? a.uri === b.uri : norm(a.name) === norm(b.name));

export const isTrackHidden = (uri: string) => settings.get().hiddenTracks.some((t) => t.uri === uri);
export const isArtistHidden = (a: { uri?: string; name: string }) => settings.get().hiddenArtists.some((h) => sameArtist(h, a));

/** Şarkı gizli mi: kendisi ya da ana sanatçısı gizlenmişse. Konuk sanatçı sayılmaz. */
export function isHidden(t: Playable): boolean {
  const { hiddenTracks, hiddenArtists } = settings.get();
  if (!hiddenTracks.length && !hiddenArtists.length) return false;
  return isTrackHidden(t.uri) || (!!t.artists[0]?.name && isArtistHidden(t.artists[0]));
}

export function hideTrack(t: HiddenTrack) {
  if (isTrackHidden(t.uri)) return;
  allowed = ""; // kendi açtığı şarkıyı şimdi gizlediyse o da atlanır
  setSetting("hiddenTracks", [{ uri: t.uri, name: t.name, artist: t.artist }, ...settings.get().hiddenTracks]);
  toast("ŞARKI GİZLENDİ, SIRADA GELİNCE ATLANACAK", "ok", { label: "GERİ AL", run: () => showTrack(t.uri) });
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
export const hiddenAllowed = (uri: string) => allowed === uri;
