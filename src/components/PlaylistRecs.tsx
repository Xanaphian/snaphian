// Kendi listenin altındaki "Önerilenler" (Spotify'daki gibi): listedeki şarkılara yakın, listede
// olmayan şarkılar. Spotify'a istek gerektirdiği için yalnız düğmeye basınca kurulur.
import { useState } from "preact/hooks";
import type { Track } from "../lib/types";
import { bestImage, clearApiCache, recentRequests, sp } from "../lib/spotify";
import { loadLibrary, noteListEdit } from "../lib/library";
import { buildRadio } from "../lib/radio";
import { playSpotify } from "../lib/player";
import { toastError } from "../lib/ui";
import { fmtTime } from "../lib/format";
import { Cover } from "./common";
import { Icon } from "./Icon";

const SHOW = 10;

export function PlaylistRecs({ id, tracks, onAdded }: { id: string; tracks: Track[]; onAdded: (t: Track) => void }) {
  const [recs, setRecs] = useState<Track[]>([]);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const seeds = tracks.filter((t) => t.type === "track" && t.artists[0]?.id);
  if (!seeds.length) return null;

  const find = async () => {
    if (recentRequests(10 * 60_000) > 150) return setNote("Spotify şu an yoğun, birkaç dakika sonra yeniden dene.");
    setBusy(true);
    setNote("");
    try {
      // Listenin iki ayrı köşesinden: tek bir şarkının havasında kalmasın
      const a = seeds[Math.floor(Math.random() * seeds.length)];
      const others = seeds.filter((t) => t.artists[0].id !== a.artists[0].id);
      const b = others[Math.floor(Math.random() * others.length)];
      const have = new Set([...tracks, ...recs].map((t) => t.uri));
      const lists = await Promise.all([a, b].filter(Boolean).map((s) => buildRadio(s, 25).catch(() => [] as Track[])));
      const out: Track[] = [];
      for (let i = 0; out.length < SHOW && lists.some((l) => i < l.length); i++)
        for (const l of lists) {
          const t = l[i];
          if (t && !have.has(t.uri) && out.length < SHOW) (have.add(t.uri), out.push(t));
        }
      setRecs(out);
      if (!out.length) setNote("Bu listeye yakın yeni şarkı bulunamadı.");
    } finally {
      setBusy(false);
    }
  };
  const add = async (t: Track) => {
    setAdding(t.uri);
    try {
      await sp.addToPlaylist(id, [t.uri]);
      clearApiCache(`/playlists/${id}`);
      setRecs((r) => r.filter((x) => x.uri !== t.uri));
      noteListEdit(id);
      onAdded(t);
      loadLibrary(true); // soldaki şarkı sayısı ve kapak
    } catch (e) {
      toastError(e);
    }
    setAdding(null);
  };

  return (
    <section class="recs">
      <header class="recs-head">
        <div>
          <h2 class="keep">Önerilenler</h2>
          <p class="dim">Bu listedeki şarkılara göre</p>
        </div>
        <button class="btn" disabled={busy} onClick={find}>
          <Icon name={recs.length ? "refresh" : "spark"} /> {busy ? "Aranıyor…" : recs.length ? "Yenile" : "Şarkı öner"}
        </button>
      </header>
      {note ? <p class="dim">{note}</p> : null}
      {recs.map((t) => (
        <div class="recs-row" key={t.uri}>
          <button class="recs-play" title="Dinle" onClick={() => playSpotify({ uris: recs.map((x) => x.uri), startUri: t.uri })}>
            <Cover src={bestImage(t.album?.images, 64)} size={40} label={t.name} />
            <Icon name="play" size={14} />
          </button>
          <span class="tt">
            <span class="t-name">{t.name}</span>
            <span class="t-artist">{t.artists.map((a) => a.name).join(", ")}</span>
          </span>
          <span class="recs-dur">{fmtTime(t.duration_ms)}</span>
          <button class="btn sm" disabled={adding === t.uri} onClick={() => add(t)}>
            Ekle
          </button>
        </div>
      ))}
    </section>
  );
}
