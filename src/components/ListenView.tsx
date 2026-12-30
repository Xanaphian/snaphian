// Standart görünüm: tam ekran, sade dinleme modu. Arkada çalan şarkının kapağı büyütülüp
// bulanıklaştırılır; önde büyük kapak, şarkı adı, sanatçı, düğmeler ve ilerleme çubuğu durur.
// Sıra düğmesi sağdan kayan bir panelde sıra sayfasını açar. Esc ya da F11 ile çıkılır.
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "./Icon";
import { Cover } from "./common";
import { SeekBar } from "./Layout";
import { useStore } from "../lib/store";
import { ui } from "../lib/ui";
import { setSetting, settings } from "../lib/settings";
import { soloist } from "../lib/soloist";
import { cycleRepeat, next, player, prev, refreshLiked, setLiked, togglePlay, useNow } from "../lib/player";
import { pressShuffle } from "../lib/smartMix";
import { setListenFullscreen } from "../lib/window";
import { QueuePage } from "../pages/Misc";
import { useLyricSync } from "./FlowLyrics";
import { LyricColumn, useCoverAccent, useLoudness, useNowLyrics, useSideGlide } from "./ListenLyrics";

const IDLE_MS = 3000;

export function ListenView() {
  const now = useNow();
  const sol = useStore(soloist, (s) => ({ shuffle: s.shuffle, repeat: s.repeat }));
  const kSet = useStore(settings, (s) => ({ shuffle: s.kasetShuffle, repeat: s.kasetRepeat }));
  const eco = useStore(settings, (s) => s.perf === "eco");
  const lyrOn = useStore(settings, (s) => s.listenLyrics);
  const lyrSide = useStore(settings, (s) => s.listenLyricsSide);
  const liked = useStore(player, (s) => (now.item ? !!s.liked[now.item.uri] : false));
  const [queue, setQueue] = useState(false);
  const queueRef = useRef(false);
  queueRef.current = queue;
  const [idle, setIdle] = useState(false);
  const idleT = useRef<number | undefined>(undefined);
  const isK = now.source === "kaset";
  const mix = useStore(settings, (s) => s.smartMix) && !isK;
  const shuffle = isK ? kSet.shuffle : sol.shuffle;
  const repeat = isK ? (kSet.repeat === "all" ? "context" : kSet.repeat === "one" ? "track" : "off") : sol.repeat;
  const close = () => ui.set({ view: "app" });

  // Pencere tam ekran olsun; çıkınca eski haline dönsün.
  useEffect(() => {
    setListenFullscreen(true);
    return () => void setListenFullscreen(false);
  }, []);

  useEffect(() => {
    if (now.item?.uri.startsWith("spotify:")) refreshLiked([now.item.uri]);
  }, [now.item?.uri]);

  // Esc: önce sıra panelini, sonra dinleme modunu kapatır. Açılır pencere varken karışmaz.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || ui.get().dialog || ui.get().palette || ui.get().menu) return;
      e.preventDefault();
      if (queueRef.current) setQueue(false);
      else close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Fare bir süre kıpırdamazsa imleç ve üst köşedeki düğmeler gizlenir.
  const wake = () => {
    setIdle(false);
    clearTimeout(idleT.current);
    idleT.current = window.setTimeout(() => setIdle(true), IDLE_MS);
  };
  useEffect(() => {
    wake();
    return () => clearTimeout(idleT.current);
  }, []);

  const cover = now.item?.cover ?? "";
  const artists = now.item?.artists.map((a) => a.name).join(", ") ?? "";

  // Sözler: zamanlı söz varsa kapak ortaya geçer, satırlar iki yanına düşer.
  const lyr = useNowLyrics();
  const lines = lyrOn ? lyr?.synced : undefined;
  const hasLyr = !!lines?.length;
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const idx = useLyricSync(hasLyr ? lines : null, stage, now.durationMs);
  const acc = useCoverAccent(cover);
  useLoudness(root, hasLyr && now.playing);
  const markSides = useSideGlide(stage, lyrSide);
  const setSide = (v: "left" | "right") => {
    markSides();
    setSetting("listenLyricsSide", v);
  };

  return (
    <div
      ref={root}
      class={`listen ${idle && !queue ? "idle" : ""} ${queue ? "with-queue" : ""} ${eco ? "eco" : ""} ${hasLyr ? `with-lyrics lyr-${lyrSide}` : ""}`}
      style={{ "--lsn-acc": acc }}
      role="dialog"
      aria-label="Dinleme modu"
      onPointerMove={wake}
      onPointerDown={wake}
      onWheel={wake}
    >
      <div class="lsn-bg" aria-hidden="true">
        {cover ? <img key={cover} src={cover} alt="" draggable={false} /> : null}
      </div>
      <div class="lsn-shade" aria-hidden="true" />

      <div class="lsn-top">
        <button
          class={`lsn-icon ${lyrOn ? "on" : ""}`}
          onClick={() => setSetting("listenLyrics", !lyrOn)}
          title={lyrOn ? "Sözleri gizle" : "Sözleri göster"}
        >
          <Icon name="lyrics" size={17} />
        </button>
        {hasLyr ? (
          <button
            class="lsn-icon"
            onClick={() => setSide(lyrSide === "left" ? "right" : "left")}
            title={lyrSide === "left" ? "Sözleri sağa al" : "Sözleri sola al"}
          >
            <Icon name={lyrSide === "left" ? "forward" : "back"} size={15} />
          </button>
        ) : null}
        <button class="lsn-icon" onClick={close} title="Dinleme modundan çık (Esc)">
          <Icon name="close" size={18} />
        </button>
      </div>

      <div class="lsn-stage" ref={stage}>
        <div class="lsn-col">
          <div class="lsn-cover">
            <Cover src={cover} size="100%" label={now.item?.name ?? ""} />
          </div>
          <div class="lsn-text">
            <div class="lsn-title" title={now.item?.name ?? ""}>{now.item?.name ?? "Bir şarkı seç"}</div>
            <div class="lsn-artist" title={artists}>{artists}</div>
          </div>
          <div class="lsn-controls">
            <div class="lsn-side">
              {now.item ? (
                <button
                  class={`lsn-btn like ${liked ? "on" : ""}`}
                  title={liked ? "Beğenilenlerden çıkar (Ctrl+S)" : "Beğenilenlere ekle (Ctrl+S)"}
                  onClick={() => setLiked([now.item!.uri], !liked)}
                >
                  <Icon name={liked ? "heart" : "heartOutline"} size={15} />
                </button>
              ) : null}
              <button class={`lsn-btn ${shuffle || mix ? "lit" : ""}`} onClick={pressShuffle} title={mix ? "Akıllı Mix'i kapat" : shuffle ? "Karıştırmayı kapat" : "Karıştır"}>
                <Icon name={mix ? "mixSmart" : "shuffle"} size={15} />
              </button>
            </div>
            <div class="lsn-mid">
              <button class="lsn-btn" onClick={prev} title="Önceki (Ctrl+←)">
                <Icon name="prev" size={16} />
              </button>
              <button class="lsn-btn play" onClick={togglePlay} title={now.playing ? "Duraklat (Boşluk)" : "Çal (Boşluk)"}>
                <Icon name={now.playing ? "pause" : "play"} size={18} />
              </button>
              <button class="lsn-btn" onClick={next} title="Sonraki (Ctrl+→)">
                <Icon name="next" size={16} />
              </button>
            </div>
            <div class="lsn-side end">
              <button class={`lsn-btn ${repeat !== "off" ? "lit" : ""}`} onClick={cycleRepeat} title={repeat === "track" ? "Tekrar: şarkı" : repeat === "context" ? "Tekrar: liste" : "Tekrarla"}>
                <Icon name={repeat === "track" ? "repeatOne" : "repeat"} size={15} />
              </button>
              <button class={`lsn-btn ${queue ? "lit" : ""}`} onClick={() => setQueue(!queue)} title="Sıra">
                <Icon name="queue" size={15} />
              </button>
            </div>
          </div>
          <div class="lsn-seek">
            <SeekBar durationMs={now.durationMs} />
          </div>
        </div>
        {hasLyr ? <LyricColumn lines={lines!} idx={idx} side={lyrSide} onSide={setSide} /> : null}
      </div>

      {queue ? (
        <aside class="lsn-queue" aria-label="Sıra">
          <button class="lsn-icon lsn-queue-close" onClick={() => setQueue(false)} title="Sırayı kapat">
            <Icon name="close" size={16} />
          </button>
          <div class="lsn-queue-scroll">
            <QueuePage tabs={false} />
          </div>
        </aside>
      ) : null}
    </div>
  );
}
