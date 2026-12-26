// Çark görünümünden açılan mini oynatıcı: çaların kaplamasını (renk, metal ya da cila) taşır.
// Pencere saydam; yalnızca küçük cihaz görünür. 10 tasarım (?mp=1..10 önizleme, ayar: wheelMiniStyle).
import { useEffect, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { Icon } from "../components/Icon";
import { Cover, Marquee } from "../components/common";
import { useTicker } from "../components/Hifi";
import { useStore } from "../lib/store";
import { next, player, positionNow, prev, setLiked, setVolume, togglePlay, useNow } from "../lib/player";
import { settings } from "../lib/settings";
import { fmtTime } from "../lib/format";
import { exitMini, setPinned } from "../lib/window";
import { LyricRoll } from "../components/FlowLyrics";
import { applySkinToPage, skinRackVars, skinVars } from "../lib/wheelSkin";
import { dragWindow, startClickThrough } from "../lib/clickThrough";
import { invoke, isTauri } from "../lib/tauri";

export const WHEEL_MINI_STYLES = ["Yatay çalar", "İnce şerit", "Kart", "Disk", "Kapsül", "Küçük kare", "Büyük ekran", "Kumanda", "İki parça", "Yalın cam"];

const PREVIEW = Number(new URLSearchParams(location.search).get("mp") || 0);

export function WheelMiniPlayer() {
  const skin = useStore(settings, (s) => ({ finish: s.wheelFinish ?? "alu", color: s.wheelColor ?? "gumus", tarz: s.wheelTarz ?? "", style: s.wheelMiniStyle ?? 1, vol: s.volume, body: s.wheelBody ?? "yeni" }));
  const v = PREVIEW || skin.style;
  const now = useNow();
  const pos = useTicker(positionNow, 250);
  const [pinned, setPin] = useState(true);
  // Sözler açıkken sanatçı adının yerinde (şarkı adıyla süre arasında) önceki, çalan ve sonraki satır kayar.
  const [lyrOpen, setLyrOpen] = useState(false);
  const toggleLyr = () => setLyrOpen(!lyrOpen);
  const dur = now.durationMs || 0;
  const pct = dur ? Math.min(100, (pos / dur) * 100) : 0;
  const it = now.item;
  const liked = useStore(player, (s) => (it ? s.liked[it.uri] : false));

  useEffect(() => applySkinToPage(skin.finish, skin.color, skin.tarz), [skin.finish, skin.color, skin.tarz]);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("wheel-mode");
    const shadow = (on: boolean) =>
      // Gölge açık/kapalı; kapalıyken Windows'un kenarlık, köşe ve cam zemini de kalkar
      isTauri && invoke("window_bare", { bare: !on }).catch(() => {});
    shadow(false);
    const stop = startClickThrough();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") exitMini();
      else if (e.key === " ") {
        e.preventDefault();
        if (!e.repeat) togglePlay();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      stop();
      // büyük pencereye çarkla dönülür; o da sınıfı yeniden ekler
      root.classList.remove("wheel-mode");
      shadow(true);
    };
  }, []);

  const vol = (e: WheelEvent) => {
    e.preventDefault();
    setVolume((skin.vol ?? 70) + (e.deltaY < 0 ? 4 : -4));
  };
  const pin = () => {
    setPin(!pinned);
    setPinned(!pinned);
  };

  // ortak parçalar
  const title = it ? <Marquee text={it.name} class="wmp-title" /> : <div class="wmp-title">NAPHIAN</div>;
  const lyricLine = lyrOpen && it ? <LyricRoll class="wmp-roll" /> : null;
  const artist = lyricLine ?? <div class="wmp-artist">{it?.artists.map((a) => a.name).join(", ") ?? "Bir şarkı seç"}</div>;
  const bar = (
    <div class="wmp-bar">
      <span style={{ width: `${pct}%` }} />
    </div>
  );
  const times = (
    <div class="wmp-times">
      <span>{fmtTime(pos)}</span>
      <span>-{fmtTime(Math.max(0, dur - pos))}</span>
    </div>
  );
  const cover = (size: number, cls = "") => (
    <span class={`wmp-cover ${cls}`}>
      <Cover src={it?.cover} size={size} label={it?.name ?? ""} />
    </span>
  );
  const playIc = <Icon name={now.playing ? "pause" : "play"} size={14} />;
  /** tıklanabilir çark: üst = büyük pencere, sol/sağ = önceki/sonraki, alt = çal/duraklat, orta = çal/duraklat */
  const wheel = (size: number, center?: ComponentChildren, cls = "") => (
    <div class={`wmp-wheel ${cls}`} style={{ width: `${size}px`, height: `${size}px`, "--wz": `${Math.max(6, Math.round(size * 0.066))}px` }} onWheel={vol} title="Kaydır: ses">
      <button class="wmp-z t" onClick={exitMini} title="Büyük pencere (Esc)">
        MENÜ
      </button>
      <button class="wmp-z l" onClick={prev} title="Önceki">
        <Icon name="prev" size={size < 90 ? 8 : 11} />
      </button>
      <button class="wmp-z r" onClick={next} title="Sonraki">
        <Icon name="next" size={size < 90 ? 8 : 11} />
      </button>
      <button class="wmp-z b" onClick={togglePlay} title="Çal / Duraklat">
        <Icon name="play" size={8} />
        <Icon name="pause" size={8} />
      </button>
      <button class="wmp-c" onClick={togglePlay} title="Çal / Duraklat">
        {center}
      </button>
    </div>
  );
  const key = (ic: string, run: () => void, t: string, cls = "") => (
    <button class={`wmp-key ${cls}`} onClick={run} title={t}>
      <Icon name={ic} size={13} />
    </button>
  );
  const keys = (
    <div class="wmp-keys">
      {key("prev", prev, "Önceki")}
      <button class="wmp-key main" onClick={togglePlay} title="Çal / Duraklat">
        {playIc}
      </button>
      {key("next", next, "Sonraki")}
    </div>
  );
  const tools = (
    <div class="wmp-tools">
      {now.source === "spotify" && it ? (
        <button class={`wmp-tool ${liked ? "on" : ""}`} aria-pressed={!!liked} onClick={() => setLiked([it.uri], !liked)} title={liked ? "Beğenilenlerden çıkar" : "Beğen"}>
          <Icon name={liked ? "heart" : "heartOutline"} size={12} />
        </button>
      ) : null}
      <button class={`wmp-tool ${pinned ? "on" : ""}`} onClick={pin} title={pinned ? "Üstte tutmayı kapat" : "Her zaman üstte"}>
        <Icon name="pin" size={12} />
      </button>
      <button class={`wmp-tool ${lyrOpen ? "on" : ""}`} aria-pressed={lyrOpen} onClick={toggleLyr} title={lyrOpen ? "Sözleri kapat" : "Sözler"}>
        <Icon name="lyrics" size={12} />
      </button>
      <button class="wmp-tool" onClick={exitMini} title="Büyük pencereye dön (Esc)">
        <Icon name="expand" size={12} />
      </button>
    </div>
  );
  const drag = (e: PointerEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest("button, .wmp-wheel, input, .mly")) return;
    dragWindow(e);
  };

  let body;
  switch (v) {
    case 2: // ince şerit: küçük çark + tek satır ekran
      body = (
        <div class="wmp-dev">
          {wheel(64, playIc)}
          <div class="wmp-screen">
            <div class="wmp-row">
              {title}
              <span class="wmp-t2">{fmtTime(pos)}</span>
            </div>
            {artist}
            {bar}
          </div>
          {tools}
        </div>
      );
      break;
    case 3: // kart: kapak camda, yanda metal tuşlar
      body = (
        <div class="wmp-dev">
          <div class="wmp-screen">{cover(112)}</div>
          <div class="wmp-side">
            {title}
            {artist}
            {bar}
            {times}
            <div class="wmp-row">
              {keys}
              {tools}
            </div>
          </div>
        </div>
      );
      break;
    case 4: // disk: çarkın ortası kapak, dönen plak gibi
      body = (
        <>
          <div class="wmp-dev">{wheel(156, <span class={`wmp-disc ${now.playing ? "rot" : ""}`}>{cover(70)}</span>)}</div>
          <div class="wmp-tag">
            {title}
            {artist}
            {bar}
            <div class="wmp-row">
              {times}
              {tools}
            </div>
          </div>
        </>
      );
      break;
    case 5: // kapsül
      body = (
        <div class="wmp-dev">
          <span class={`wmp-round ${now.playing ? "rot" : ""}`}>{cover(68)}</span>
          <div class="wmp-screen">
            {title}
            {artist}
            {bar}
          </div>
          {keys}
          {tools}
        </div>
      );
      break;
    case 6: // küçük kare: üstte ekran şeridi, altta çark
      body = (
        <div class="wmp-dev">
          <div class="wmp-screen">
            {title}
            {lyricLine}
            {bar}
          </div>
          {wheel(96, playIc)}
        </div>
      );
      break;
    case 7: // büyük ekran: ince metal çerçeve, cam dolu
      body = (
        <div class="wmp-dev">
          <div class="wmp-screen">
            {it?.cover ? <img class="wmp-blur" src={it.cover} alt="" /> : null}
            {cover(104)}
            <div class="wmp-side">
              {title}
              {artist}
              <div class="wmp-grow" />
              {bar}
              {times}
              <div class="wmp-row">
                {keys}
                {tools}
              </div>
            </div>
          </div>
        </div>
      );
      break;
    case 8: // kumanda: ekran şeridi ve beş yuvarlak tuş
      body = (
        <div class="wmp-dev">
          <div class="wmp-screen">
            <div class="wmp-row">
              {title}
              <span class="wmp-t2">
                {fmtTime(pos)} / {fmtTime(dur)}
              </span>
            </div>
            {lyricLine}
            {bar}
          </div>
          <div class="wmp-row wmp-pad">
            {key("pin", pin, pinned ? "Üstte tutmayı kapat" : "Her zaman üstte", pinned ? "on" : "")}
            {key("prev", prev, "Önceki")}
            <button class="wmp-key main" onClick={togglePlay} title="Çal / Duraklat">
              {playIc}
            </button>
            {key("next", next, "Sonraki")}
            {key("expand", exitMini, "Büyük pencere (Esc)")}
          </div>
        </div>
      );
      break;
    case 9: // iki parça: çark diski ve ayrı ekran levhası, menteşeyle bağlı
      body = (
        <>
          <div class="wmp-dev a">{wheel(138, playIc)}</div>
          <span class="wmp-hinge" />
          <div class="wmp-dev b">
            <div class="wmp-screen">
              {cover(78)}
              <div class="wmp-side">
                {title}
                {artist}
                <div class="wmp-grow" />
                {bar}
                {times}
              </div>
            </div>
            {tools}
          </div>
        </>
      );
      break;
    case 10: // yalın cam: yalnızca ekran, ince kaplama kenarı
      body = (
        <div class="wmp-dev">
          <div class="wmp-screen">
            {cover(84)}
            <div class="wmp-side">
              {title}
              {artist}
              <div class="wmp-grow" />
              <div class="wmp-row">
                <button class="wmp-ic" onClick={prev} title="Önceki">
                  <Icon name="prev" size={12} />
                </button>
                <button class="wmp-ic" onClick={togglePlay} title="Çal / Duraklat">
                  {playIc}
                </button>
                <button class="wmp-ic" onClick={next} title="Sonraki">
                  <Icon name="next" size={12} />
                </button>
                {bar}
                <span class="wmp-t2">{fmtTime(pos)}</span>
                {tools}
              </div>
            </div>
          </div>
        </div>
      );
      break;
    case 1:
    default: // yatay çalar: solda ekran, sağda çark
      body = (
        <div class="wmp-dev">
          <div class="wmp-screen">
            {cover(92)}
            <div class="wmp-side">
              {title}
              {artist}
              <div class="wmp-grow" />
              {bar}
              {times}
            </div>
          </div>
          {wheel(128, playIc)}
          {tools}
        </div>
      );
  }

  return (
    <div class="wmp-root">
      <div
        class={`wmp wmp${v} ${lyricLine ? "lyr" : ""} ${skin.finish !== "plain" ? `skinned fin-${skin.finish}` : "fin-plain"} ${skin.body === "yeni" && skin.finish !== "plain" && !skin.tarz && v === 1 ? "body-foto" : ""}`}
        style={{ ...skinRackVars(skin.finish, skin.color, skin.tarz), ...skinVars(skin.finish, skin.color) }}
        onPointerDown={drag}
      >
        {body}
      </div>
    </div>
  );
}
