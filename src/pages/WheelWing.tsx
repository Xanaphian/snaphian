// Çark: yan pencerelerin kapalıyken kendisi; içerik değil, nesnenin biçimi (?shape=1..10 önizleme).
// Her biçim cihaza takılı ayrı bir parça gibi durur ve renklerini kaplamadan alır.
import { Cover } from "../components/common";
import { useTicker } from "../components/Hifi";
import { positionNow, useNow } from "../lib/player";

export interface WingData {
  /** PL: ilk kapak; JAM: çalan şarkının kapağı */
  cover?: string;
  /** PL: "37 liste"; JAM: şarkı adı */
  sub: string;
  /** PL: liste sayısı */
  count?: number;
}

export const WING_SHAPES = ["Tutamak", "Çekmece", "Plak", "Ayraç", "Kaset", "Işıklı tüp", "Yüzgeç", "Hoparlör", "Kızak", "Bilet"];

export function WingShape({ v, side, d, onOpen }: { v: number; side: "l" | "r"; d: WingData; onOpen: () => void }) {
  const now = useNow();
  useTicker(positionNow, 1000);
  const t = side === "l" ? "PL" : "JAM";
  const play = side === "r" && now.playing;
  const pct = side === "r" && now.durationMs ? Math.min(100, (positionNow() / now.durationMs) * 100) : 0;
  const vt = (s: string) => (
    <span class="ws-vt">
      {s.split("").map((ch, i) => (
        <i key={i}>{ch}</i>
      ))}
    </span>
  );
  const led = <span class={`ws-led ${play ? "on" : ""}`} />;
  let body;
  switch (v) {
    case 1: // tutamak: yana vidalı metal kulp
      body = (
        <span class="ws-bar">
          <span class="ws-foot a" />
          {vt(t)}
          <span class="ws-foot b" />
        </span>
      );
      break;
    case 2: // çekmece: cihazın arkasından çıkan ince tepsi
      body = (
        <span class="ws-tray">
          <span class="ws-notch" />
          <b>{t}</b>
          <small>{side === "l" ? d.count : play ? "▶" : "❚❚"}</small>
        </span>
      );
      break;
    case 3: // plak: cihazdan taşan disk
      body = (
        <span class={`ws-disc ${play ? "spin" : ""}`}>
          <span class="ws-label">{d.cover ? <Cover src={d.cover} size={40} label="" /> : <b>{t}</b>}</span>
        </span>
      );
      break;
    case 4: // ayraç: klasör ayracı gibi küçük sekme
      body = (
        <span class="ws-tab">
          {vt(t)}
          {led}
        </span>
      );
      break;
    case 5: // kaset: yana takılı kaset kabı
      body = (
        <span class="ws-cas">
          <span class="ws-cas-lbl">
            <b>{t}</b>
            <small>{d.sub}</small>
          </span>
          <span class="ws-cas-win">
            <span class={`ws-reel ${play ? "spin" : ""}`} />
            <span class={`ws-reel ${play ? "spin" : ""}`} />
          </span>
        </span>
      );
      break;
    case 6: // ışıklı tüp: dikey cam kapsül
      body = (
        <span class="ws-tube">
          {vt(t)}
          <span class="ws-tube-bar">
            <u style={{ height: `${side === "l" ? 100 : pct}%` }} />
          </span>
        </span>
      );
      break;
    case 7: // yüzgeç: dışa doğru incelen delikli kanat
      body = (
        <span class="ws-fin">
          <span class="ws-holes" />
          <b>{t}</b>
        </span>
      );
      break;
    case 8: // hoparlör: yuvarlak ızgara
      body = (
        <span class="ws-spk-w">
          <span class={`ws-spk ${play ? "on" : ""}`}>
            <span class="ws-cone" />
          </span>
          <b>{t}</b>
        </span>
      );
      break;
    case 9: // kızak: ray ve sürgü
      body = (
        <span class="ws-rail">
          <span class="ws-slot" />
          <span class="ws-thumb">
            <b>{t}</b>
          </span>
        </span>
      );
      break;
    default: // bilet: delikli kenarlı koçan
      body = (
        <span class="ws-tk">
          <span class="ws-tk-main">
            <small>{side === "l" ? "LİSTE" : "ŞİMDİ"}</small>
            <b>{t}</b>
            <small class="ws-tk-sub">{side === "l" ? d.count : d.sub}</small>
          </span>
          <span class="ws-tk-stub">{vt(side === "l" ? "AÇ" : play ? "ÇAL" : "DUR")}</span>
        </span>
      );
  }
  return (
    <button class={`ws-btn ws${v} ws-${side}`} onClick={onOpen} title={side === "l" ? "Çalma listelerini aç" : "Çalan şarkı ve sırayı aç"}>
      {body}
    </button>
  );
}
