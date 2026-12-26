// Beğenilen şarkıların hepsi: sanatçı sayfasındaki "Beğendiklerin" ve Çark için. On dakika saklanır.
import { sp } from "./spotify";
import { likesChanged } from "./player";
import { onAccountSwitch } from "./library";
import type { Track } from "./types";

let all: { at: number; p: Promise<Track[]>; done?: Track[] } | null = null;
onAccountSwitch(() => (all = null));
// beğeni değiştiyse (kalp, sağ tık, Ctrl+S) saklanan liste eskidir
const valid = () => !!all && Date.now() - all.at < 10 * 60_000 && likesChanged() <= all.at;

export function allLiked(): Promise<Track[]> {
  if (all && valid()) return all.p;
  const p = (async () => {
    const out: Track[] = [];
    let off: number | null = 0;
    while (off !== null && out.length < 10000) {
      const pg = await sp.savedTracks(off, 50);
      out.push(...pg.items.filter(Boolean));
      const n: number = pg.next ? Number(new URL(pg.next).searchParams.get("offset")) : NaN;
      off = Number.isFinite(n) && n > off && pg.items.length ? n : null;
    }
    return out;
  })();
  const mine = (all = { at: Date.now(), p } as NonNullable<typeof all>);
  p.then(
    (t) => (mine.done = t),
    () => all === mine && (all = null),
  );
  return p;
}

/** İstek atmadan: liste daha önce okunduysa o, yoksa null. */
export const knownLiked = (): Track[] | null => (all && valid() ? all.done ?? null : null);

/** Beğenilen Şarkılar sayfası listeyi zaten okudu: ikinci kez istenmesin. */
export function keepLiked(tracks: Track[], at: number) {
  all = { at, p: Promise.resolve(tracks), done: tracks };
}
