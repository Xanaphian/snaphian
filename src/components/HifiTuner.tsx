import { useEffect, useState } from "preact/hooks";
import { Cover, Marquee } from "./common";
import { Spectrum } from "./Visualizer";
import { InfoLcd } from "./InfoLcd";
import { positionNow, useNow } from "../lib/player";
import { fmtTime } from "../lib/format";
import { useStore } from "../lib/store";
import { soloist } from "../lib/soloist";
import { ui } from "../lib/ui";

/** Hi-Fi Raf temasında üstteki tuner ünitesi: kapak, VFD ekran, spektrum ve şarkı bilgi LCD'si. */
export function HifiTuner() {
  const now = useNow();
  const upcoming = useStore(soloist, (s) => s.upcoming.length);
  const [pos, setPos] = useState(0);
  useEffect(() => {
    const tick = () => setPos(positionNow());
    tick();
    const t = setInterval(tick, now.playing ? 500 : 2000);
    return () => clearInterval(t);
  }, [now.playing, now.item?.uri]);
  const item = now.item;
  const dur = now.durationMs || 0;
  const segs = 40;
  const lit = dur ? Math.round(Math.min(1, pos / dur) * segs) : 0;
  const src = now.source === "kaset" ? "KASET · YEREL" : "SPOTIFY CONNECT";
  return (
    <section class="hifi-tuner unit" aria-label="Şimdi çalıyor">
      <button class="ht-art" onClick={() => ui.set({ view: "deck" })} title="Hi-Fi görünümü (Ctrl+D)">
        <Cover src={item?.cover} size={128} label={item?.name ?? "N"} />
      </button>
      <div class="ht-vfd vfd-glass">
        <div class="ht-top">
          <span>{item ? (now.playing ? "NOW PLAYING" : "PAUSE") : "STANDBY"}</span>
          <span>{src}</span>
          {upcoming ? <span>SIRADA {upcoming}</span> : null}
        </div>
        {item ? <Marquee text={item.name.toLocaleUpperCase("tr-TR")} class="ht-title" /> : <div class="ht-title">NAPHIAN</div>}
        <div class="ht-artist">{item ? item.artists.map((a) => a.name).join(", ").toLocaleUpperCase("tr-TR") : "BİR ŞARKI SEÇ"}</div>
        <div class="ht-bottom">
          <span class="ht-time">
            {fmtTime(pos)} / {fmtTime(dur)}
          </span>
          <span class="ht-seg" aria-hidden="true">
            {Array.from({ length: segs }, (_, k) => (
              <i key={k} class={k < lit ? "on" : ""} />
            ))}
          </span>
          <span class="ht-stereo">STEREO</span>
        </div>
        <Spectrum bars={26} height={40} segs={10} class="ht-spec" />
      </div>
      <div class="ht-amp">
        <div class="ht-brand">
          NAPHIAN<small>STEREO TUNER-AMP NX-500</small>
        </div>
        <InfoLcd item={item} source={now.source} />
      </div>
    </section>
  );
}
