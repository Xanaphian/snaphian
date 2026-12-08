// Eşlik çubuğu: birine eşlik ederken üstte görünür ("Ayrıl" ile biter). Sana eşlik eden
// varsa küçük bir sayaç gösterir.
import { useStore } from "../lib/store";
import { esle, stopFollowing } from "../lib/esle";

export function EsleBar() {
  const e = useStore(esle, (x) => ({ f: x.following, n: x.followers }));
  if (e.f) {
    const who = e.f.name || "Arkadaşın";
    return (
      <div class="esle-bar" role="status">
        {e.f.track?.image ? <img src={e.f.track.image} alt="" /> : null}
        <span>
          <b>{who}</b> ile eşlik ediyorsun
          {!e.f.online ? " · şu an dinlemiyor" : e.f.track ? ` · ${e.f.track.name}${e.f.track.artist ? " — " + e.f.track.artist : ""}` : ""}
        </span>
        <button onClick={() => stopFollowing()}>Ayrıl</button>
      </div>
    );
  }
  if (e.n > 0) {
    return (
      <div class="esle-bar small" role="status" title="Discord'daki Eşlik et düğmesiyle sana katılanlar">
        <span>{e.n === 1 ? "1 kişi sana eşlik ediyor" : `${e.n} kişi sana eşlik ediyor`}</span>
      </div>
    );
  }
  return null;
}
