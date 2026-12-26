// Şarkıları kopyala yapıştır (Spotify'ın masaüstü uygulamasındaki gibi): Ctrl + C seçili şarkıların
// bağlantılarını alır, kendi listendeyken Ctrl + V onları listeye ekler.
import { openLink, parseLink } from "./spotify";
import { toast, toastError } from "./ui";

export function copySongs(uris: string[]) {
  const links = uris.filter((u) => /^spotify:(track|episode):/.test(u)).map(openLink);
  if (!links.length) return;
  navigator.clipboard.writeText(links.join("\n")).then(() => toast(links.length > 1 ? `${links.length} ŞARKI KOPYALANDI` : "ŞARKI KOPYALANDI", "ok"), toastError);
}

/** Metindeki şarkı ve bölüm bağlantıları (her satırda ya da boşlukla ayrılmış). */
export const songsIn = (text: string): string[] =>
  text
    .split(/\s+/)
    .map(parseLink)
    .flatMap((l) => (l && (l.type === "track" || l.type === "episode") ? [`spotify:${l.type}:${l.id}`] : []));
