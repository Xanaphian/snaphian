// Tam ekran hi-fi görünümü ve mini oynatıcı.
import { useEffect, useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import { Cover, Marquee } from "../components/common";
import { Spectrum, VuMeters, energy } from "../components/Visualizer";
import { BigCassette, Knob, LedButton, TapeCounter, Turntable, useTicker } from "../components/Hifi";
import { useStore } from "../lib/store";
import { ui } from "../lib/ui";
import { cycleRepeat, next, player, positionNow, prev, seek, setLiked, setVolume, togglePlay, useNow } from "../lib/player";
import { pressShuffle } from "../lib/smartMix";
import { soloist } from "../lib/soloist";
import { kaset, setFx } from "../lib/kaset";
import { settings, type FxMode } from "../lib/settings";
import { fmtTime, upper } from "../lib/format";
import { getLyrics, lineIndex, type Lyrics } from "../lib/lyrics";
import { enterMini, exitMini, setPinned } from "../lib/window";
import { LyricRoll } from "../components/FlowLyrics";
import { isFast } from "../lib/tempo";
import { pressSlowed, pressSpeedUp } from "../lib/tempoApply";

const FX_MODES: { id: FxMode; label: string }[] = [
  { id: "off", label: "DÜZ" },
  { id: "plak", label: "PLAK" },
  { id: "kaset", label: "KASET" },
  { id: "radyo", label: "RADYO" },
  { id: "salon", label: "SALON" },
  { id: "bas", label: "BAS+" },
  { id: "lofi", label: "LO-FI" },
  { id: "gramofon", label: "GRAMO" },
  { id: "konser", label: "KONSER" },
  { id: "telefon", label: "TELEFON" },
  { id: "sualti", label: "SU ALTI" },
  { id: "oyun", label: "8-BIT" },
  { id: "eko", label: "EKO" },
  { id: "uzay", label: "UZAY" },
  { id: "robot", label: "ROBOT" },
  { id: "megafon", label: "MEGAFON" },
  { id: "ruya", label: "RÜYA" },
];

/** Çalan şarkının o anki söz satırı (yoksa boş). */
export function useLyricLine(on = true): string {
  const now = useNow();
  const [lyr, setLyr] = useState<Lyrics | null>(null);
  const [line, setLine] = useState("");
  useEffect(() => {
    setLyr(null);
    setLine("");
    if (!now.item || !on) return;
    let alive = true;
    getLyrics(now.item.name, now.item.artists[0]?.name ?? "", now.item.album?.name ?? "", now.item.durationMs).then((l) => alive && setLyr(l));
    return () => {
      alive = false;
    };
  }, [now.item?.uri, now.item?.name, now.item?.artists[0]?.name, on]);
  useEffect(() => {
    const lines = lyr?.synced;
    if (!lines?.length) return;
    const t = setInterval(() => {
      const i = lineIndex(lines, positionNow());
      setLine(i >= 0 ? lines[i].text || "♪" : "");
    }, 250);
    return () => clearInterval(t);
  }, [lyr]);
  return line;
}

function useDeckState() {
  const now = useNow();
  const sol = useStore(soloist, (s) => ({ shuffle: s.shuffle, repeat: s.repeat, status: s.status, ctx: s.contextName, phase: s.phase }));
  const k = useStore(kaset, (s) => ({ index: s.index, queue: s.queue.length, tapeId: s.tapeId, tapes: s.library.tapes }));
  const set = useStore(settings, (s) => ({ shuffle: s.kasetShuffle, repeat: s.kasetRepeat, fx: s.fxMode, amount: s.fxAmount, volume: s.volume, mix: s.smartMix, lsFx: true }));
  const sleep = useStore(player, (s) => s.sleepAt !== null || s.sleepEndOfTrack);
  const liked = useStore(player, (s) => (now.item ? !!s.liked[now.item.uri] : false));
  const isK = now.source === "kaset";
  return {
    now,
    isK,
    sleep,
    liked,
    set,
    k,
    sol,
    mix: set.mix && !isK,
    shuffle: isK ? set.shuffle : sol.shuffle,
    repeat: isK ? (set.repeat === "all" ? "context" : set.repeat === "one" ? "track" : "off") : sol.repeat,
    buffering: !isK && sol.status === "buffering",
  };
}

/** Bant konumu çubuğu (tıkla ya da sürükle). */
function TapePosition({ durationMs }: { durationMs: number }) {
  const pos = useTicker(positionNow, 250);
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? pos;
  const pct = durationMs ? Math.min(100, (shown / durationMs) * 100) : 0;
  const at = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * durationMs;
  };
  return (
    <div
      class="tape-pos"
      role="slider"
      aria-label="Konum"
      aria-valuemin={0}
      aria-valuemax={durationMs}
      aria-valuenow={shown}
      onPointerDown={(e) => {
        if (!durationMs) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setDrag(at(e));
      }}
      onPointerMove={(e) => drag !== null && setDrag(at(e))}
      onPointerUp={(e) => {
        if (drag === null) return;
        seek(at(e));
        setDrag(null);
      }}
      onPointerCancel={() => setDrag(null)}
      onLostPointerCapture={() => setDrag(null)}
    >
      <div class="tape-scale">
        {Array.from({ length: 21 }, (_, i) => (
          <span key={i} class={i % 5 === 0 ? "major" : ""} />
        ))}
      </div>
      <div class="tape-fill" style={{ width: `${pct}%` }} />
      <div class="tape-head" style={{ left: `${pct}%` }} />
    </div>
  );
}

export function DeckView() {
  const tempo = useStore(settings, (s) => s.tempo);
  const d = useDeckState();
  const { now, isK } = d;
  const pos = useTicker(positionNow, 200);
  const lyric = useLyricLine();
  const tapeColor = d.k.tapes.find((t) => t.id === d.k.tapeId)?.color ?? undefined;
  const artists = now.item?.artists.map((a) => a.name).join(", ") ?? "";
  const close = () => ui.set({ view: "app" });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // açık pencere, menü ya da komut paleti varken Esc önce onu kapatır
      if (e.key === "Escape" && !e.defaultPrevented && !ui.get().dialog && !ui.get().palette && !ui.get().menu) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const flags: [string, boolean][] = [
    ["SPOTIFY", !isK && !!now.item],
    ["KASET", isK],
    ["▶ ÇAL", now.playing],
    ["‖ DUR", !!now.item && !now.playing],
    ["KARIŞIK", d.shuffle],
    [d.repeat === "track" ? "TEKRAR 1" : "TEKRAR", d.repeat !== "off"],
    [`FX ${FX_MODES.find((f) => f.id === d.set.fx)?.label ?? ""}`, d.set.fx !== "off"],
    ["UYKU", d.sleep],
    [energy.real ? "CANLI" : "SİMÜLE", now.playing],
  ];

  return (
    <div class="hifi" role="dialog" aria-label="Hi-Fi görünümü">
      <div class="hifi-rack">
        {/* 1. ünite: ekran */}
        <section class="unit unit-display">
          <span class="screw tl" />
          <span class="screw tr" />
          <span class="screw bl" />
          <span class="screw br" />
          <div class="unit-brand">
            <span class="brand-word">NAPHIAN</span>
            <span class="unit-model">DX-1 STEREO</span>
            <span class="unit-power">
              <span class="led on" /> GÜÇ
            </span>
          </div>
          <div class="vfd-wide">
            <div class="vfd-flags">
              {flags.map(([l, on]) => (
                <span key={l} class={on ? "on" : ""}>
                  {l}
                </span>
              ))}
            </div>
            <div class="vfd-main">
              <div class="vfd-track">
                <span class="vfd-cap">PARÇA</span>
                <span class="lcd">{isK ? String(d.k.index + 1).padStart(2, "0") : "--"}</span>
              </div>
              <div class="vfd-title-wrap">
                {now.item ? <Marquee text={now.item.name} class="vfd-title" /> : <div class="vfd-title">{d.sol.phase === "ready" ? "ÇALMAYA HAZIR" : "BİR ŞARKI SEÇ"}</div>}
                <div class="vfd-sub">
                  {artists}
                  {now.item?.album?.name ? ` · ${now.item.album.name}` : ""}
                  {!isK && d.sol.ctx ? ` · ${upper(d.sol.ctx)}` : ""}
                </div>
              </div>
              <div class="vfd-time">
                <span class="vfd-cap">SÜRE</span>
                <span class="lcd big">{fmtTime(pos)}</span>
                <span class="vfd-cap">/ {fmtTime(now.durationMs)}</span>
              </div>
            </div>
            <div class="vfd-lyric">{lyric ? `♪ ${lyric}` : " "}</div>
          </div>
          <div class="unit-side">
            <button class="icon-btn" title="Mini oynatıcı" onClick={enterMini}>
              <Icon name="mini" />
            </button>
            <button class="icon-btn" title="Kapat (Esc)" onClick={close}>
              <Icon name="close" />
            </button>
          </div>
        </section>

        {/* 2. ünite: kaynak + ölçüler */}
        <section class="unit unit-meters">
          <span class="screw tl" />
          <span class="screw tr" />
          <span class="screw bl" />
          <span class="screw br" />
          <div class="meter-source">
            {isK ? (
              <BigCassette
                title={now.item?.name ?? "BOŞ KASET"}
                sub={artists}
                progress={now.durationMs ? pos / now.durationMs : 0}
                playing={now.playing}
                color={tapeColor}
              />
            ) : (
              <Turntable cover={now.item?.cover} playing={now.playing} label={now.item?.name ?? ""} />
            )}
          </div>
          <div class="meter-vu">
            <VuMeters big />
            <div class="meter-caption">
              <span>SEVİYE</span>
              <span class="dim">{energy.real ? "GERÇEK SES" : isK ? "" : "SPOTIFY SESİ AYRI ÇALAR, TEMSİLİ"}</span>
            </div>
          </div>
          <div class="meter-spec">
            <div class="spec-frame">
              <Spectrum bars={28} height={150} segs={16} peaks class="spec-big" />
              <div class="spec-scale">
                {["60", "250", "1K", "4K", "16K"].map((f) => (
                  <span key={f}>{f}</span>
                ))}
              </div>
            </div>
            <div class="meter-caption">
              <span>SPEKTRUM</span>
              <span class="counter-wrap">
                SAYAÇ <TapeCounter value={pos / 1000} />
              </span>
            </div>
          </div>
        </section>

        {/* 3. ünite: taşıma ve düğmeler */}
        <section class="unit unit-transport">
          <span class="screw tl" />
          <span class="screw tr" />
          <span class="screw bl" />
          <span class="screw br" />
          <div class="transport-col">
            <TapePosition durationMs={now.durationMs} />
            <div class="piano">
              <button class={`pkey ${d.shuffle || d.mix ? "lit" : ""}`} onClick={pressShuffle} title={d.mix ? "Akıllı Mix'i kapat" : d.shuffle ? "Karıştırmayı kapat" : "Karıştır"}>
                <Icon name={d.mix ? "mixSmart" : "shuffle"} />
                <span>{d.mix ? "AKILLI" : "KARIŞIK"}</span>
              </button>
              <button class="pkey" onClick={prev} title="Önceki">
                <Icon name="prev" />
                <span>GERİ</span>
              </button>
              <button class={`pkey main ${now.playing ? "down" : ""}`} onClick={togglePlay} title="Çal / Duraklat">
                <Icon name={now.playing ? "pause" : "play"} size={22} />
                <span>{now.playing ? "DURAKLAT" : "ÇAL"}</span>
              </button>
              <button class="pkey" onClick={next} title="Sonraki">
                <Icon name="next" />
                <span>İLERİ</span>
              </button>
              <button class={`pkey ${d.repeat !== "off" ? "lit" : ""}`} onClick={cycleRepeat} title="Tekrar">
                <Icon name={d.repeat === "track" ? "repeatOne" : "repeat"} />
                <span>TEKRAR</span>
              </button>
              {now.item ? (
                <button class={`pkey ${d.liked ? "lit" : ""}`} onClick={() => setLiked([now.item!.uri], !d.liked)} title="Beğen">
                  <Icon name={d.liked ? "heart" : "heartOutline"} />
                  <span>BEĞEN</span>
                </button>
              ) : null}
            </div>
          </div>
          <div class="fx-col">
            <div class="fx-title">
              {isK || d.set.lsFx ? "SES EFEKTİ" : "KASET EFEKTİ"}{!isK && !d.set.lsFx ? <span class="dim"> · Spotify için Ayarlar &gt; Ses motoru &gt; Librespot</span> : null}
            </div>
            <div class="fx-grid">
              {FX_MODES.map((f) => (
                <LedButton key={f.id} on={d.set.fx === f.id} label={f.label} onClick={() => setFx(f.id)} />
              ))}
              <LedButton on={tempo === "slowrev"} label="SLOWED" onClick={pressSlowed} title="Slowed + Reverb (yalnız kasetlerde)" />
              <LedButton on={isFast(tempo)} label={tempo === "fastrev" ? "SPEED+REV" : "SPEED UP"} onClick={pressSpeedUp} title="Bastıkça: Speed Up + Reverb, Speed Up, Normal (yalnız kasetlerde)" />
            </div>
          </div>
          <div class="knobs">
            <Knob label="ETKİ" value={d.set.amount} display={`${Math.round(d.set.amount * 100)}`} onChange={(v) => setFx(d.set.fx, Math.round(v * 20) / 20)} disabled={d.set.fx === "off"} title="Efektin miktarı" />
            <Knob label="SES" value={d.set.volume / 100} display={String(d.set.volume).padStart(2, "0")} onChange={(v) => setVolume(v * 100)} size={84} title="Ses düzeyi" />
          </div>
        </section>
      </div>
    </div>
  );
}

/** Küçük, her zaman üstte duran oynatıcı. */
export function MiniPlayer() {
  const d = useDeckState();
  const { now } = d;
  const pos = useTicker(positionNow, 250);
  const [pinned, setPin] = useState(true);
  // Sözler açıkken sanatçı adının yerinde (şarkı adıyla süre arasında) önceki, çalan ve sonraki satır kayar.
  const [lyrOpen, setLyrOpen] = useState(false);
  const toggleLyr = () => setLyrOpen(!lyrOpen);
  const pct = now.durationMs ? Math.min(100, (pos / now.durationMs) * 100) : 0;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") exitMini();
      else if (e.key === " ") {
        e.preventDefault();
        if (!e.repeat) togglePlay();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div class={`mini ${lyrOpen && now.item ? "lyr" : ""}`} data-tauri-drag-region>
      <Cover src={now.item?.cover} size={112} label={now.item?.name ?? ""} />
      <div class="mini-body">
        <div class="mini-vfd">
          {now.item ? <Marquee text={now.item.name} class="mini-title" /> : <div class="mini-title">NAPHIAN</div>}
          {lyrOpen && now.item ? (
            <LyricRoll class="mini-roll" />
          ) : (
            <div class="mini-sub">{now.item?.artists.map((a) => a.name).join(", ") ?? "BİR ŞARKI SEÇ"}</div>
          )}
          <div class="mini-time">
            <span>{fmtTime(pos)}</span>
            <span class="mini-bar">
              <span style={{ width: `${pct}%` }} />
            </span>
            <span>{fmtTime(now.durationMs)}</span>
          </div>
        </div>
        <div class="mini-row">
          <button class="key small" onClick={prev} title="Önceki">
            <Icon name="prev" />
          </button>
          <button class="key big" onClick={togglePlay} title="Çal / Duraklat">
            <Icon name={now.playing ? "pause" : "play"} size={18} />
          </button>
          <button class="key small" onClick={next} title="Sonraki">
            <Icon name="next" />
          </button>
          <Spectrum bars={14} height={28} segs={7} class="mini-spec" />
          {now.item ? (
            <button class={`icon-btn ${d.liked ? "lit" : ""}`} title={d.liked ? "Beğenilenlerden çıkar" : "Beğen"} onClick={() => setLiked([now.item!.uri], !d.liked)}>
              <Icon name={d.liked ? "heart" : "heartOutline"} />
            </button>
          ) : null}
          <button
            class={`icon-btn ${pinned ? "lit" : ""}`}
            title={pinned ? "Üstte tutmayı kapat" : "Her zaman üstte"}
            onClick={() => {
              setPin(!pinned);
              setPinned(!pinned);
            }}
          >
            <Icon name="pin" />
          </button>
          <button class={`icon-btn ${lyrOpen ? "lit" : ""}`} aria-pressed={lyrOpen} title={lyrOpen ? "Sözleri kapat" : "Sözler"} onClick={toggleLyr}>
            <Icon name="lyrics" />
          </button>
          <button class="icon-btn" title="Büyük pencereye dön (Esc)" onClick={exitMini}>
            <Icon name="expand" />
          </button>
        </div>
      </div>
    </div>
  );
}
