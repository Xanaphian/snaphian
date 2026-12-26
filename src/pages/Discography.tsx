// Sanatçının bütün albümleri ve teklileri (Spotify'daki "Diskografi"): süz, sırala, içinde ara.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Card, Empty, ErrorBox, SkeletonGrid, useRetryOnline } from "../components/common";
import { plural, year } from "../lib/format";
import { playSpotify } from "../lib/player";
import { bestImage, recentRequests, sp } from "../lib/spotify";
import type { AlbumRef } from "../lib/types";
import { go } from "../lib/ui";

export type DiscoTab = "all" | "album" | "single" | "compilation";
const TABS: [DiscoTab, string][] = [
  ["all", "Hepsi"],
  ["album", "Albümler"],
  ["single", "Tekliler ve EP'ler"],
  ["compilation", "Yer aldıkları"],
];
const GROUPS: Record<DiscoTab, string> = { all: "album,single", album: "album", single: "single", compilation: "compilation,appears_on" };
type Sort = "new" | "old" | "name";

export function DiscographyPage({ id, name, tab: first }: { id: string; name?: string; tab?: DiscoTab }) {
  const [tab, setTab] = useState<DiscoTab>(first ?? "all");
  const [sort, setSort] = useState<Sort>("new");
  const [q, setQ] = useState("");
  const [list, setList] = useState<AlbumRef[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [artist, setArtist] = useState(name ?? "");
  const seq = useRef(0);
  /** Spotify'dan şu ana kadar istenen kayıt sayısı (tekrarlar listeden atıldığı için list.length olmaz). */
  const got = useRef(0);

  const load = async (more = false) => {
    const mine = ++seq.current;
    setBusy(true);
    setError(null);
    if (!more) (setList(null), (got.current = 0));
    try {
      const r = await sp.artistAlbums(id, GROUPS[tab], got.current);
      if (mine !== seq.current) return;
      got.current += r.items.length;
      setTotal(r.items.length ? r.total : got.current);
      setList((old) => {
        const all = [...(more ? old ?? [] : []), ...r.items.filter((a): a is AlbumRef => !!a)];
        const seen = new Set<string>();
        return all.filter((a) => !seen.has(a.id) && seen.add(a.id));
      });
    } catch (e) {
      if (mine === seq.current) setError(e);
    }
    if (mine === seq.current) setBusy(false);
  };
  useEffect(() => {
    void load();
    return () => void seq.current++;
  }, [id, tab]);
  useRetryOnline(!!error, () => load(!!list));
  useEffect(() => {
    if (!name) sp.artist(id).then((a) => setArtist(a.name), () => {});
  }, [id]);

  const shown = useMemo(() => {
    const n = q.trim().toLocaleLowerCase("tr-TR");
    const at = (a: AlbumRef) => a.release_date ?? ""; // "1998" ya da "1998-05-01"
    return (list ?? [])
      .filter((a) => !n || a.name.toLocaleLowerCase("tr-TR").includes(n))
      .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name, "tr") : sort === "old" ? at(a).localeCompare(at(b)) : at(b).localeCompare(at(a))));
  }, [list, q, sort]);
  const rest = list ? total - got.current : 0;
  // Sıralama bütün albümleri görsün diye kalanlar kendiliğinden gelir; Spotify yoğunsa düğme kalır
  useEffect(() => {
    if (rest > 0 && !busy && !error && recentRequests(10 * 60_000) < 100) void load(true);
  }, [list, busy]);

  return (
    <div class="page">
      <h1 class="page-title keep">
        <button class="disco-artist" title="Sanatçı sayfasına dön" onClick={() => go({ page: "artist", id })}>
          {artist || "Sanatçı"}
        </button>
      </h1>
      <div class="tabs ep-tabs">
        {TABS.map(([k, l]) => (
          <button key={k} class={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
        <span class="disco-tools">
          <input class="input sm" placeholder="Diskografide ara…" aria-label="Diskografide ara" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
          <select class="input sm" aria-label="Sırala" value={sort} onChange={(e) => setSort((e.target as HTMLSelectElement).value as Sort)}>
            <option value="new">Yeniden eskiye</option>
            <option value="old">Eskiden yeniye</option>
            <option value="name">Ada göre</option>
          </select>
        </span>
      </div>
      {error && !list ? <ErrorBox error={error} retry={() => load()} /> : null}
      {!list && !error ? <SkeletonGrid /> : null}
      {list && !shown.length ? <Empty title={q ? "Eşleşen albüm yok" : "Burada bir şey yok"} /> : null}
      <div class="grid wrap">
        {shown.map((a) => (
          <Card key={a.id} uri={a.uri} img={bestImage(a.images)} title={a.name} sub={[year(a.release_date), a.album_type === "single" ? "Tekli" : a.album_type === "compilation" ? "Derleme" : "Albüm", a.total_tracks ? plural(a.total_tracks, "şarkı") : ""].filter(Boolean).join(" · ")} onOpen={() => go({ page: "album", id: a.id })} onPlay={() => playSpotify({ contextUri: a.uri })} />
        ))}
      </div>
      {list && rest > 0 ? (
        <div class="pad">
          {error ? <p class="dim">Devamı yüklenemedi.</p> : null}
          <button class="btn" disabled={busy} onClick={() => load(true)}>
            {busy ? "Yükleniyor…" : `Devamını yükle (${rest} kaldı)`}
          </button>
        </div>
      ) : null}
    </div>
  );
}
