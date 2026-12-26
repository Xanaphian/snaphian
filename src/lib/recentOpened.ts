// Aramadan açılan son sonuçlar ("Son baktıkların"): Ara sayfası ve Çark aynı listeyi kullanır.
import { settings, setSetting, type Settings } from "./settings";

export type Opened = Settings["recentOpened"][number];
const KINDS: Record<string, string> = { track: "Şarkı", artist: "Sanatçı", album: "Albüm", playlist: "Liste", show: "Podcast" };
export const kindOf = (uri: string) => uri.split(":")[1];

/** Açılan sonucu "Son baktıkların"ın başına koyar. */
export function remember(o: Opened) {
  const kind = KINDS[kindOf(o.uri)] ?? "";
  // Kart karışık listede duracağı için türü de yazılır
  const sub = !o.sub ? kind : /^(Şarkı|Sanatçı|Albüm|Liste|Podcast|Çalma listesi)( ·|$)/.test(o.sub) ? o.sub : `${kind} · ${o.sub}`;
  setSetting("recentOpened", [{ ...o, sub }, ...settings.get().recentOpened.filter((x) => x.uri !== o.uri)].slice(0, 14));
}
