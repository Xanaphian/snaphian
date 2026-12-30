import { useEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { Icon } from "./Icon";
import { Cover, Marquee } from "./common";
import { VolumeKnob } from "./VolumeKnob";
import { cycleRepeat, next, positionNow, prev, seek, seekBy, setLiked, togglePlay, useNow } from "../lib/player";
import { pressShuffle } from "../lib/smartMix";
import { fmtTime } from "../lib/format";
import { useStore } from "../lib/store";
import { settings, setSetting } from "../lib/settings";
import { openMenu, ui } from "../lib/ui";
import { jumpToPlaying } from "../lib/jump";
import { nowItemMenuItems } from "../lib/trackMenu";
import { posTickMs } from "./Visualizer";

const SEGS = 64;
export const DECK_H = 196;

/** VFD içindeki parçalı ilerleme çubuğu: tıkla ya da sürükle. */
function SegSeek({ durationMs }: { durationMs: number }) {
  const [pos, setPos] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const perf = useStore(settings, (s) => s.perf);
  useEffect(() => {
    const t = setInterval(() => setPos(positionNow()), posTickMs(perf));
    return () => clearInterval(t);
  }, [perf]);
  const shown = drag ?? pos;
  const frac = durationMs ? Math.min(1, shown / durationMs) : 0;
  const lit = Math.round(frac * SEGS);
  const at = (e: PointerEvent) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * durationMs;
  };
  return (
    <div class="hd-seek">
      <span class="hd-t">{fmtTime(shown)}</span>
      <div
        class="hd-seg"
        ref={bar}
        role="slider"
        aria-label="Konum"
        aria-valuemin={0}
        aria-valuemax={durationMs}
        aria-valuenow={shown}
        onPointerDown={(e) => {
          if (!durationMs || e.button !== 0) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          setDrag(at(e));
        }}
        onPointerMove={(e) => drag !== null && setDrag(at(e))}
        onPointerUp={(e) => {
          if (drag === null) return;
          const v = at(e);
          seek(v);
          setPos(v);
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
        onLostPointerCapture={() => setDrag(null)}
      >
        {Array.from({ length: SEGS }, (_, k) => (
          <i key={k} class={k < lit ? "on" : ""} />
        ))}
      </div>
      <span class="hd-t">{fmtTime(durationMs)}</span>
    </div>
  );
}

/** Üst kenar: sürükleyerek deck yüksekliğini (ölçeğini) ayarla, çift tıkla eski haline. */
function DeckResizer() {
  const start = (e: PointerEvent) => {
    e.preventDefault();
    const y0 = e.clientY;
    const s0 = settings.get().deckScale || 1;
    let cur = s0;
    const app = document.querySelector(".app") as HTMLElement | null;
    const move = (ev: PointerEvent) => {
      cur = Math.max(0.7, Math.min(1.35, s0 + (y0 - ev.clientY) / DECK_H));
      app?.style.setProperty("--deck-z", String(cur));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setSetting("deckScale", Math.round(cur * 100) / 100);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  return <div class="hd-resizer" onPointerDown={start} onDblClick={() => setSetting("deckScale", 1)} title="Sürükleyerek deck'i büyüt / küçült, çift tıklayınca eski haline döner" />;
}

interface Props {
  shuffle: boolean;
  repeat: string;
  liked: boolean;
  isK: boolean;
  /** Podcast bölümü çalıyor: karıştır ve tekrar yerine 15 saniye geri / ileri */
  episode: boolean;
  mix: boolean;
  onShuffleMenu: (e: MouseEvent) => void;
  tools: ComponentChildren[];
}

/** Hi-Fi Raf: üstteki tuner ile alttaki çubuğu tek, simetrik bir kaset deck'te birleştirir. */
export function HifiDeck({ shuffle, repeat, liked, isK, episode, mix, onShuffleMenu, tools }: Props) {
  const now = useNow();
  const vol = useStore(settings, (s) => s.volume);
  const item = now.item;
  const artists = item ? item.artists.map((a) => a.name).join(", ") : "";
  const up = (s: string) => s.toLocaleUpperCase("tr-TR");
  return (
    <footer class="deck hdeck" aria-label="Oynatıcı">
      <DeckResizer />
      <div class="hd-in">
      <div class="hd-brand" aria-hidden="true">
        NAPHIAN<small>STEREO TUNER-AMP NX-500</small>
      </div>
      <div class="hd-grid">
        <div class="hd-end">
          <div
            class="hd-art"
            onContextMenu={(e) => {
              const items = !isK && item ? nowItemMenuItems(item) : null;
              if (items) openMenu(e, [{ label: "ÇALAN ŞARKIYA GİT", icon: "queue", run: jumpToPlaying }, ...items.slice(1)]);
            }}
          >
            <button class="hd-cover" onClick={() => ui.set({ view: "deck" })} title="Hi-Fi görünümü (Ctrl+D)">
              <Cover src={item?.cover} size={128} label={item?.name ?? "N"} />
            </button>
            {item && !isK ? (
              <button class={`hd-like ${liked ? "on" : ""}`} title={liked ? "Beğenilenlerden çıkar (Ctrl+S)" : "Beğenilenlere ekle (Ctrl+S)"} onClick={() => setLiked([item.uri], !liked)}>
                <Icon name={liked ? "heart" : "heartOutline"} size={14} />
              </button>
            ) : null}
            {item?.uri.startsWith("spotify:track:") && !isK ? (
              <button class="hd-like hd-add" title="Çalma listesine ekle" onClick={() => ui.set({ dialog: { kind: "addToPlaylist", uris: [item.uri] } })}>
                <Icon name="plus" size={14} />
              </button>
            ) : null}
          </div>
        </div>
        <div class="hd-tools l">{tools.slice(0, 3)}</div>
        <div class="hd-center">
          <div class="hd-vfd vfd-glass">
            {item ? <Marquee text={up(item.name)} class="hd-title" /> : <div class="hd-title">NAPHIAN</div>}
            <div class="hd-artist">{item ? up(artists) : "BİR ŞARKI SEÇ"}</div>
            <SegSeek durationMs={now.durationMs || 0} />
          </div>
          <div class="hd-keys">
            {episode ? (
              <button class="hd-key" onClick={() => seekBy(-15000)} title="15 saniye geri (Shift+←)">
                <Icon name="back15" size={17} />
                <span>15 SN</span>
              </button>
            ) : (
              <button class={`hd-key ${shuffle || mix ? "lit" : ""}`} onClick={pressShuffle} onContextMenu={onShuffleMenu} title={`${mix ? "Akıllı Mix'i kapat" : shuffle ? "Karıştırmayı kapat" : "Karıştır"} (Ctrl+Shift+S) · sağ tık: Akıllı Mix${mix ? " açık" : ""}`}>
                <Icon name={mix ? "mixSmart" : "shuffle"} size={15} />
                <span>{mix ? "AKILLI" : "KARIŞIK"}</span>
              </button>
            )}
            <button class="hd-key" onClick={prev} title="Önceki (Ctrl+←)">
              <Icon name="prev" size={15} />
              <span>GERİ</span>
            </button>
            <button class="hd-key play" onClick={togglePlay} title={now.playing ? "Duraklat (Boşluk)" : "Çal (Boşluk)"}>
              <Icon name={now.playing ? "pause" : "play"} size={15} />
              <span>{now.playing ? "DURAKLAT" : "ÇAL"}</span>
            </button>
            <button class="hd-key" onClick={next} title="Sonraki (Ctrl+→)">
              <Icon name="next" size={15} />
              <span>İLERİ</span>
            </button>
            {episode ? (
              <button class="hd-key" onClick={() => seekBy(15000)} title="15 saniye ileri (Shift+→)">
                <Icon name="fwd15" size={17} />
                <span>15 SN</span>
              </button>
            ) : (
              <button class={`hd-key ${repeat !== "off" ? "lit" : ""}`} onClick={cycleRepeat} title={repeat === "track" ? "Tekrar: şarkı" : repeat === "context" ? "Tekrar: liste" : "Tekrarla"}>
                <Icon name={repeat === "track" ? "repeatOne" : "repeat"} size={15} />
                <span>{repeat === "track" ? "TEKRAR 1" : "TEKRAR"}</span>
              </button>
            )}
          </div>
        </div>
        <div class="hd-tools r">{tools.slice(3, 6)}</div>
        <div class="hd-end">
          <VolumeKnob vol={vol} size={128} ring />
        </div>
      </div>
      </div>
    </footer>
  );
}
