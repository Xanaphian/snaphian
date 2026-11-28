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

export const WING_SHAPES = ["Tutamak", "Çekmece", "Plak", "Ayraç", "Kaset", "Işıklı tüp", "Yüzgeç", "Hoparlör", "Kızak", "Bilet", "Çakıl", "Kıl çizgi", "Yarım ay", "Hap", "Kama", "Damla", "Halka", "Panjur", "Buzlu cam", "Sayfalar", "Üç ışık", "Kulak", "Anten", "Mühür", "Kumaş etiket", "Yalın harfler", "Petek", "Dalga", "D tutamak", "Polaroid"];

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
        <span class={`ws-disc ${play ? "rot" : ""}`}>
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
            <span class={`ws-reel ${play ? "rot" : ""}`} />
            <span class={`ws-reel ${play ? "rot" : ""}`} />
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
    case 11: // çakıl: tek parlak yuvarlak düğme
      body = (
        <span class="ws-peb">
          <span class="ws-peb-b">{led}</span>
          <b>{t}</b>
        </span>
      );
      break;
    case 12: // kıl çizgi: ince vurgu çizgisi ve harfler
      body = (
        <span class="ws-hair">
          <span class="ws-hair-l" />
          {vt(t)}
        </span>
      );
      break;
    case 13: // yarım ay: cihazın kenarından doğan yarım daire
      body = (
        <span class="ws-moon">
          <b>{t}</b>
        </span>
      );
      break;
    case 14: // hap: yatay etiket
      body = (
        <span class="ws-pill">
          {led}
          <b>{t}</b>
        </span>
      );
      break;
    case 15: // ok ucu: dışa bakan küçük kama
      body = (
        <span class="ws-wedge">
          <b>{t}</b>
        </span>
      );
      break;
    case 16: // damla
      body = (
        <span class="ws-drop">
          <b>{t}</b>
        </span>
      );
      break;
    case 17: // halka: ince metal yüzük
      body = (
        <span class="ws-ring">
          <b>{t}</b>
        </span>
      );
      break;
    case 18: // panjur: basamaklı üç ince çıta
      body = (
        <span class="ws-slats">
          <i />
          <i />
          <i />
          <b>{t}</b>
        </span>
      );
      break;
    case 19: // buzlu cam levha
      body = (
        <span class="ws-glass">
          {vt(t)}
          {led}
        </span>
      );
      break;
    case 20: // sayfalar: arkadan taşan üst üste ince kartlar
      body = (
        <span class="ws-pages">
          <i />
          <i />
          <span class="ws-page">
            <b>{t}</b>
          </span>
        </span>
      );
      break;
    case 21: // üç nokta: dikey ışık dizisi
      body = (
        <span class="ws-dots">
          <i class={play ? "on" : ""} />
          <i class={play ? "on" : ""} />
          <i class={play ? "on" : ""} />
          <b>{t}</b>
        </span>
      );
      break;
    case 22: // kulak: üst köşede yuvarlak lob
      body = (
        <span class="ws-ear">
          <b>{t}</b>
        </span>
      );
      break;
    case 23: // anten: ince çubuk, uçta top
      body = (
        <span class="ws-ant">
          <span class="ws-ant-rod" />
          <span class={`ws-ant-tip ${play ? "on" : ""}`} />
          <b>{t}</b>
        </span>
      );
      break;
    case 24: // mühür: çevresinde yazı dönen yuvarlak damga
      body = (
        <span class={`ws-seal ${play ? "rot" : ""}`}>
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <defs>
              <path id={`wsc-${side}`} d="M50,50 m-36,0 a36,36 0 1,1 72,0 a36,36 0 1,1 -72,0" />
            </defs>
            <text>
              <textPath href={`#wsc-${side}`}>{side === "l" ? "ÇALMA LİSTELERİ · NAPHIAN · " : "ŞİMDİ ÇALIYOR · NAPHIAN · "}</textPath>
            </text>
          </svg>
          <b>{t}</b>
        </span>
      );
      break;
    case 25: // kumaş etiket: dikişli
      body = (
        <span class="ws-cloth">
          {vt(t)}
        </span>
      );
      break;
    case 26: // sadece kazınmış harfler ve ince çizgi
      body = (
        <span class="ws-bare">
          {vt(t)}
          <span class="ws-bare-l" />
        </span>
      );
      break;
    case 27: // petek: altıgen düğme
      body = (
        <span class="ws-hex">
          <b>{t}</b>
        </span>
      );
      break;
    case 28: // dalga: ince kapsülde ses çizgisi
      body = (
        <span class={`ws-wave ${play ? "on" : ""}`}>
          <svg viewBox="0 0 24 120" aria-hidden="true">
            <path d="M12 4 C 4 14, 20 22, 12 32 S 4 50, 12 60 S 20 78, 12 88 S 4 106, 12 116" />
          </svg>
          <b>{t}</b>
        </span>
      );
      break;
    case 29: // D tutamak: düz yüzü cihaza yapışık
      body = (
        <span class="ws-d">
          <span class="ws-d-top">{side === "l" ? <small>{d.count ?? ""}</small> : <span class={`ws-d-lamp ${play ? "on" : ""}`} />}</span>
          <span class="ws-d-name">{side === "l" ? "Playlists" : "On Air"}</span>
          <span class="ws-d-grip">
            <i />
            <i />
            <i />
          </span>
        </span>
      );
      break;
    case 30: // polaroid: arkaya sıkıştırılmış fotoğraf
      body = (
        <span class="ws-pol">
          <span class="ws-pol-img">{d.cover ? <Cover src={d.cover} size={64} label="" /> : null}</span>
          <b>{t}</b>
        </span>
      );
      break;
    case 10:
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
