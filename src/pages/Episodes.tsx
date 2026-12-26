// Podcast bölümleri: kaydettiklerin ve takip ettiğin podcastlerin yeni bölümleri.
import { useEffect, useState } from "preact/hooks";
import type { Track } from "../lib/types";
import { Cover, Empty, ErrorBox, Skeleton, useRetryOnline } from "../components/common";
import { Icon } from "../components/Icon";
import { epDone, epPercent, epStart, epText, markEpisode, newEpisodes, savedEpisodes } from "../lib/episodes";
import { fmtDate, fmtTotal } from "../lib/format";
import { addToSpotifyQueue, player, playSpotify, refreshLiked, setLiked } from "../lib/player";
import { bestImage } from "../lib/spotify";
import { settings } from "../lib/settings";
import { useStore } from "../lib/store";
import { trackMenuItems, trackTarget } from "../lib/trackMenu";
import { go, openMenu } from "../lib/ui";

/** Bir bölüm satırı: kaydet, sıraya ekle, çal. `show`: podcastin adını da göster. */
export function EpisodeRow({ e, onPlay, show }: { e: Track; onPlay: () => void; show?: boolean }) {
  const liked = useStore(player, (s) => !!s.liked[e.uri]);
  useStore(settings, (s) => s.epMarks[e.uri]);
  const done = epDone(e);
  const pct = epPercent(e);
  return (
    <div class="episode" onContextMenu={(ev) => openMenu(ev, trackMenuItems([trackTarget(e)], { play: onPlay }))}>
      <Cover src={bestImage(e.images, 100)} size={72} label={e.name} />
      <div class="ep-body">
        <div class="ep-title">{e.name}</div>
        {show && e.show ? (
          <button class="ep-show" onClick={() => go({ page: "show", id: e.show!.id })}>
            {e.show.name}
          </button>
        ) : null}
        <div class="ep-desc">{epText(e)}</div>
        <div class="ep-meta">
          {fmtDate(e.release_date)} · {fmtTotal(e.duration_ms)}
          {done ? " · DİNLENDİ" : pct ? ` · ${fmtTotal(e.duration_ms - e.resume_ms!)} kaldı` : ""}
        </div>
        {pct && !done ? (
          <div class="ep-progress">
            <div style={{ width: `${pct}%` }} />
          </div>
        ) : null}
      </div>
      <button class={`icon-btn like ${liked ? "on" : ""}`} aria-pressed={liked} title={liked ? "Kaydedilen bölümlerden çıkar" : "Bölümü kaydet"} onClick={() => setLiked([e.uri], !liked)}>
        <Icon name={liked ? "heart" : "heartOutline"} />
      </button>
      <button class={`icon-btn ${done ? "lit" : ""}`} aria-pressed={done} title={done ? "Dinlenmedi olarak işaretle" : "Dinlendi olarak işaretle"} onClick={() => markEpisode(e.uri, !done)}>
        <Icon name="check" />
      </button>
      <button class="icon-btn" title="Sıraya ekle" onClick={() => addToSpotifyQueue([e.uri])}>
        <Icon name="queue" />
      </button>
      <button class="key" title="Çal" onClick={onPlay}>
        <Icon name="play" />
      </button>
    </div>
  );
}

const TABS = [
  ["saved", "Kaydedilenler"],
  ["new", "Yeni bölümler"],
] as const;
type Tab = (typeof TABS)[number][0];

export function EpisodesPage({ tab: start }: { tab?: string }) {
  const [tab, setTab] = useState<Tab>(start === "new" ? "new" : "saved");
  useEffect(() => setTab(start === "new" ? "new" : "saved"), [start]);
  const [items, setItems] = useState<Partial<Record<Tab, Track[]>>>({});
  const [err, setErr] = useState<unknown>(null);
  const [filter, setFilter] = useState("");
  const [left, setLeft] = useState(false);
  const likedMap = useStore(player, (s) => s.liked);
  useStore(settings, (s) => s.epMarks);

  useRetryOnline(!!err, () => load(tab, true));
  const load = (t: Tab, force = false) => {
    setErr(null);
    (t === "saved" ? savedEpisodes(force) : newEpisodes(force)).then(
      (list) => {
        // Kaydedilenler listesindeki her bölüm kayıtlıdır: ayrıca sorulmasın
        if (t === "saved") player.set((s) => ({ liked: { ...Object.fromEntries(list.map((e) => [e.uri, true])), ...s.liked } }));
        else refreshLiked(list.map((e) => e.uri));
        setItems((m) => ({ ...m, [t]: list }));
      },
      (e) => setErr(e),
    );
  };
  useEffect(() => load(tab), [tab]);

  const all = items[tab];
  const n = filter.trim().toLocaleLowerCase("tr-TR");
  // Buradan çıkarılan bölüm listeden düşer; "geri al" denirse yerine gelir
  const kept = (all ?? []).filter((e) => tab !== "saved" || likedMap[e.uri] !== false);
  const list = kept.filter((e) => (!left || !epDone(e)) && (!n || `${e.name} ${e.show?.name ?? ""}`.toLocaleLowerCase("tr-TR").includes(n)));
  const uris = list.map((e) => e.uri);
  const play = (e: Track) => playSpotify({ uris, startUri: e.uri, positionMs: epStart(e) });
  return (
    <div class="page">
      <div class="row between">
        <h1 class="page-title">BÖLÜMLERİN</h1>
        <button class="icon-btn" title="Yenile" onClick={() => load(tab, true)}>
          <Icon name="refresh" />
        </button>
      </div>
      <div class="tabs ep-tabs">
        {TABS.map(([k, l]) => (
          <button key={k} class={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
        <button class={`tab ${left ? "on" : ""}`} aria-pressed={left} onClick={() => setLeft(!left)}>
          Dinlediklerimi gizle
        </button>
        <span class="grow" />
        <input class="input sm" placeholder="Bölüm ara…" value={filter} onInput={(e) => setFilter((e.target as HTMLInputElement).value)} />
      </div>
      {err ? (
        <ErrorBox error={err} retry={() => load(tab, true)} />
      ) : !all ? (
        <Skeleton />
      ) : !kept.length ? (
        tab === "saved" ? (
          <Empty title="KAYDEDİLMİŞ BÖLÜM YOK">Bir podcast bölümünün yanındaki kalbe bas, burada birikir.</Empty>
        ) : (
          <Empty title="YENİ BÖLÜM YOK">Takip ettiğin podcastlerin son bölümleri burada görünür.</Empty>
        )
      ) : (
        <div class="episodes">
          {!list.length ? <div class="dim pad">{n ? "Eşleşen bölüm yok." : "Buradaki bölümlerin hepsini dinledin."}</div> : null}
          {list.map((e) => (
            <EpisodeRow key={e.uri} e={e} show onPlay={() => play(e)} />
          ))}
        </div>
      )}
    </div>
  );
}
