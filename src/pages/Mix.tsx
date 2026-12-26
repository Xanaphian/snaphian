// "Sana özel" karışımlarının sayfası (Haftalık keşif, Günün karışımı, günün saatine göre karışım,
// Yeni çıkanlar) ve ana sayfadaki kartları. Listeler lib/discover.ts'te kurulur.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Artist, Track } from "../lib/types";
import { Card, ErrorBox, Skeleton, useRetryOnline } from "../components/common";
import { TrackList } from "../components/TrackList";
import { Icon } from "../components/Icon";
import { Header } from "./Collections";
import { MIXES, loadMix, mixById, mixCover, moreMixes, type MixId } from "../lib/discover";
import { addToSpotifyQueue, playSpotify } from "../lib/player";
import { fmtTotal, plural } from "../lib/format";
import { topFamilies } from "../lib/genres";
import { sp } from "../lib/spotify";
import { isHidden } from "../lib/hidden";
import { settings } from "../lib/settings";
import { useStore } from "../lib/store";
import { go, toast, toastError, ui } from "../lib/ui";

const playAll = (tracks: Track[], start?: Track) => playSpotify({ uris: tracks.map((t) => t.uri), startUri: (start ?? tracks[0])?.uri });

export async function playMix(id: MixId) {
  toast(`${mixById(id).title().toLocaleUpperCase("tr-TR")} HAZIRLANIYOR…`, "info");
  try {
    await playAll(await loadMix(id));
  } catch (e) {
    toastError(e);
  }
}

/** Ana sayfadaki sıra. Karta basmadan hiçbir istek atılmaz. */
export function ForYou() {
  return (
    <section class="shelf foryou">
      <header class="shelf-head">
        <h2 class="keep">Sana özel</h2>
        <button class="link" onClick={() => go({ page: "recap" })}>
          Yıl özetin
        </button>
      </header>
      <div class="grid">
        {MIXES.map((m) => (
          <Card key={m.id} img={mixCover(m)} title={m.title()} sub={m.sub} onOpen={() => go({ page: "mix", id: m.id })} onPlay={() => playMix(m.id)} />
        ))}
      </div>
    </section>
  );
}

/** İkinci sıra: tekrar listeleri, tür ve yıl karışımları (ana sayfanın zaten aldığı bilgiden seçilir). */
export function MoreMixes({ artists, tracks }: { artists: Artist[]; tracks: Track[] }) {
  const list = useMemo(() => moreMixes(artists, tracks), [artists, tracks]);
  return (
    <section class="shelf foryou open">
      <header class="shelf-head">
        <h2 class="keep">Karışımların</h2>
        <button class="link" onClick={() => ui.set({ dialog: { kind: "mixMaker" } })}>
          Karışım kur
        </button>
      </header>
      <div class="grid">
        {list.map((m) => (
          <Card key={m.id} img={mixCover(m)} title={m.title()} sub={m.sub} onOpen={() => go({ page: "mix", id: m.id })} onPlay={() => playMix(m.id)} />
        ))}
      </div>
    </section>
  );
}

/** Haftalık keşfin üstündeki tür düğmeleri: çok dinlediğin en fazla 5 tür. */
function WeeklyGenres({ id }: { id: string }) {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    sp.topArtists("medium_term").then((p) => setList(topFamilies(p.items, 5)), () => {});
  }, []);
  if (!list.length) return null;
  const cur = id.slice(7);
  return (
    <div class="tabs ep-tabs">
      {["", ...list].map((g) => (
        <button key={g} class={`tab ${cur === g ? "on" : ""}`} onClick={() => go({ page: "mix", id: g ? `weekly:${g}` : "weekly" })}>
          {g || "Hepsi"}
        </button>
      ))}
    </div>
  );
}

export function MixPage({ id }: { id: string }) {
  const m = useMemo(() => mixById(id), [id]);
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const load = async (fresh = false) => {
    const n = ++seq.current;
    setErr(null);
    setBusy(true);
    try {
      const list = await loadMix(m.id, fresh);
      if (n === seq.current) setTracks(list);
    } catch (e) {
      if (n !== seq.current) return;
      if (fresh) toastError(e);
      else setErr(e);
    } finally {
      if (n === seq.current) setBusy(false);
    }
  };
  useEffect(() => {
    setTracks(null);
    load();
    return () => void seq.current++;
  }, [m.id]);
  useRetryOnline(!!err, load);
  // Buradan gizlenen şarkı listeden de düşsün
  useStore(settings, (s) => [s.hiddenTracks, s.hiddenArtists, s.noExplicit]);
  const list = (tracks ?? []).filter((t) => !isHidden(t));
  const total = list.reduce((s, t) => s + t.duration_ms, 0);
  return (
    <div class="page">
      <Header img={mixCover(m)} kind="SANA ÖZEL" title={m.title()} desc={m.sub} meta={`${m.note}${list.length ? ` · ${plural(list.length, "şarkı")} · ${fmtTotal(total)}` : ""}`}>
        <button class="btn primary big" disabled={!list.length} onClick={() => playAll(list)}>
          <Icon name="play" /> Çal
        </button>
        <button
          class="btn"
          disabled={!list.length}
          title="Bu şarkılarla kendi listeni oluştur"
          onClick={() => ui.set({ dialog: { kind: "newPlaylist", uris: list.map((t) => t.uri), name: `${m.title()} · ${new Date().toLocaleDateString("tr-TR", { day: "numeric", month: "long" })}` } })}
        >
          <Icon name="plus" /> Liste olarak kaydet
        </button>
        <button class="icon-btn" disabled={!list.length} title="Hepsini sıraya ekle" onClick={() => addToSpotifyQueue(list.map((t) => t.uri))}>
          <Icon name="queue" />
        </button>
        {id.startsWith("custom:") ? (
          <button class="icon-btn" title="Seçimleri değiştir" onClick={() => ui.set({ dialog: { kind: "mixMaker", from: id } })}>
            <Icon name="settings" />
          </button>
        ) : null}
        <button class="icon-btn" disabled={busy} title="Başka şarkılarla yeniden kur" onClick={() => load(true)}>
          <Icon name="refresh" />
        </button>
      </Header>
      {id.startsWith("weekly") ? <WeeklyGenres id={id} /> : null}
      {err ? <ErrorBox error={err} retry={() => load()} /> : null}
      {!tracks && !err ? <Skeleton /> : null}
      {tracks ? <TrackList tracks={list} onPlay={(t) => playAll(list, t)} /> : null}
    </div>
  );
}
