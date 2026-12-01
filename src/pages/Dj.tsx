// DJ görünümü: iki çeneli, mikserli, pedli bir kontrolcü. Ortadaki ekranda uygulamanın kendi
// ekranları (açılış, çalan şarkı, listeler, arama) görünür. Tek, sabit bir görünüm: tarz yok.
//
// Sol deck çalan şarkıyı sürer (çene = ileri/geri sarma, CUE = başa dön, PLAY = çal/duraklat,
// pedler = ses efektleri, TEMPO = şarkıda konum). Sağ deck ekranı sürer (çene = listede gez,
// orta göbek = seç, CUE/PLAY = önceki/sonraki şarkı, pedler = şarkının 8 noktasına atla).
// Mikser: 1. kanal = ses, 2. kanal = efektin etkisi, crossfader = sola/sağa çekince önceki/sonraki.
import { useEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { useStore } from "../lib/store";
import { cycleRepeat, next, player, playSpotify, positionNow, prev, seek, setLiked, setVolume, toggleShuffle, togglePlay, useNow } from "../lib/player";
import { go, ui } from "../lib/ui";
import { enterMini } from "../lib/window";
import { djfx, resetDj, setDj, DJ_NEUTRAL, type DjParams } from "../lib/djfx";
import { soloist } from "../lib/soloist";
import { settings, setSetting, type FxMode } from "../lib/settings";
import { library } from "../lib/library";
import { kaset, playKaset, coverSrc, setFx, setFx16d } from "../lib/kaset";
import { bestImage, sp } from "../lib/spotify";
import { fmtTime } from "../lib/format";
import { Spectrum } from "../components/Visualizer";
import { useTicker } from "../components/Hifi";
import { Icon } from "../components/Icon";
import { FX_LIST } from "./WheelExtras";
import type { Track } from "../lib/types";
import body from "../assets/dj/body.webp";
import capCh from "../assets/dj/cap-ch.webp";
import capTempo from "../assets/dj/cap-tempo.webp";
import capXf from "../assets/dj/cap-xf.webp";

// Tasarım boyu (görsel 2440×1344'ün yarısı); her şey bu ölçüde yerleşir, sonra pencereye sığdırılır.
const W = 1220,
  H = 672;
const JOG = { l: { x: 220, y: 350 }, r: { x: 1000, y: 350 }, r1: 125, cap: 57 };
const PAD_X = { l: [144, 195, 248, 300], r: [920, 972, 1024, 1076] };
const PAD_Y = [574, 625];
const PAD_FX: { fx?: FxMode; d16?: boolean; label: string }[] = [
  { fx: "plak", label: "PLAK" },
  { fx: "kaset", label: "KASET" },
  { fx: "radyo", label: "RADYO" },
  { fx: "salon", label: "SALON" },
  { fx: "bas", label: "BAS+" },
  { fx: "lofi", label: "LO-FI" },
  { d16: true, label: "16D" },
  { fx: "off", label: "EFEKT KAPALI" },
];
type PadMode = "cue" | "fx" | "beat" | "jump";
const PAD_MODES: { id: PadMode; label: string }[] = [
  { id: "cue", label: "HOT CUE" },
  { id: "fx", label: "EFEKT" },
  { id: "beat", label: "BEAT FX" },
  { id: "jump", label: "ATLA" },
];
// BEAT FX pedleri: basılınca açılır, yeniden basınca kapanır
const BEAT_PADS: { label: string; p: Partial<DjParams> }[] = [
  { label: "YANKI 1/8", p: { echo: 0.55, echoMs: 125 } },
  { label: "YANKI 1/4", p: { echo: 0.55, echoMs: 250 } },
  { label: "YANKI 1/2", p: { echo: 0.55, echoMs: 500 } },
  { label: "FLANGER", p: { flanger: 0.7 } },
  { label: "BİT EZİCİ", p: { crush: 0.6 } },
  { label: "BOĞUK (LPF)", p: { filter: -0.65 } },
  { label: "İNCE (HPF)", p: { filter: 0.6 } },
  { label: "BAS KES", p: { lo: -30 } },
];
const CUE_KEY = "naphian.djCues";
function readCues(): Record<string, (number | null)[]> {
  try {
    return JSON.parse(localStorage.getItem(CUE_KEY) || "{}");
  } catch {
    return {};
  }
}
function writeCues(c: Record<string, (number | null)[]>) {
  try {
    // en çok 200 şarkının işaretleri kalsın
    const keys = Object.keys(c);
    for (const k of keys.slice(0, Math.max(0, keys.length - 200))) delete c[k];
    localStorage.setItem(CUE_KEY, JSON.stringify(c));
  } catch {}
}
const dbV = (db: number) => (db + 30) / 39; // -30..+9 dB → 0..1 (0 dB ≈ orta)
const vDb = (v: number) => {
  const db = v * 39 - 30;
  return Math.abs(db) < 1.2 ? 0 : Math.round(db * 2) / 2;
};
const dbShow = (v: number) => {
  const db = vDb(v);
  return db <= -29 ? "KESİK" : `${db > 0 ? "+" : ""}${db} dB`;
};
const snap = (f: number) => (Math.abs(f) < 0.04 ? 0 : f);
const filterLabel = (v: number) => {
  const f = snap(v * 2 - 1);
  return f === 0 ? "KAPALI" : f < 0 ? `BOĞUK %${Math.round(-f * 100)}` : `İNCE %${Math.round(f * 100)}`;
};

type Scr =
  | { k: "now" }
  | { k: "menu" }
  | { k: "lists" }
  | { k: "pl"; id: string; uri: string; name: string }
  | { k: "liked" }
  | { k: "tapes" }
  | { k: "tape"; id: string | null; name: string }
  | { k: "search" }
  | { k: "fx" }
  | { k: "mixer" }
  | { k: "ui" };

interface Row {
  key: string;
  label: string;
  sub?: string;
  img?: string;
  on?: boolean;
  more?: boolean;
  run: () => void;
}

const osdBus = { set: (_t: string) => {} };
const osd = (t: string) => osdBus.set(t);

function useFit() {
  const calc = () => Math.max(0.4, Math.min((window.innerWidth - 16) / W, (window.innerHeight - 48) / H));
  const [s, setS] = useState(calc);
  useEffect(() => {
    const f = () => setS(calc());
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  return s;
}

/** Bir öğenin ortasına göre imlecin açısı (derece). */
function angleOf(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect();
  return (Math.atan2(y - (r.top + r.height / 2), x - (r.left + r.width / 2)) * 180) / Math.PI;
}

function Jog({ side, spin, cover, onTurn, onEnd, onCap, onWheel, title }: { side: "l" | "r"; spin: boolean; cover?: string; onTurn: (deltaDeg: number, total: number) => void; onEnd?: (total: number) => void; onCap?: () => void; onWheel?: (dir: number) => void; title: string }) {
  const [drag, setDrag] = useState(0);
  const [touch, setTouch] = useState(false);
  const c = JOG[side];
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    if ((e.target as HTMLElement).closest(".dj-cap") && onCap) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    let last = angleOf(el, e.clientX, e.clientY);
    let total = 0;
    setTouch(true);
    const move = (ev: PointerEvent) => {
      const a = angleOf(el, ev.clientX, ev.clientY);
      let d = a - last;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      last = a;
      total += d;
      setDrag((v) => v + d);
      onTurn(d, total);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      setTouch(false);
      onEnd?.(total);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  return (
    <div
      class={`dj-jog ${touch ? "touch" : ""}`}
      style={{ left: `${c.x - JOG.r1}px`, top: `${c.y - JOG.r1}px`, width: `${JOG.r1 * 2}px`, height: `${JOG.r1 * 2}px` }}
      onPointerDown={down}
      onWheel={(e) => {
        if (!onWheel) return;
        e.preventDefault();
        onWheel(e.deltaY > 0 ? 1 : -1);
        setDrag((v) => v + (e.deltaY > 0 ? 12 : -12));
      }}
      title={title}
    >
      <div class="dj-plat" style={{ transform: `rotate(${drag}deg)` }}>
        <div class={`dj-plat-in ${spin && !touch ? "spin" : ""}`}>
          <span class="dj-mark" />
          <button
            class="dj-cap"
            style={{ width: `${JOG.cap * 2}px`, height: `${JOG.cap * 2}px` }}
            onClick={(e) => {
              e.stopPropagation();
              onCap?.();
            }}
            tabIndex={-1}
          >
            {cover ? <img src={cover} alt="" draggable={false} /> : <span class="dj-cap-empty" />}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Dikey ya da yatay sürgü: kapağı görselden kesilmiş parça. */
function Fader({ x, y, len, horiz, value, cap, capW, capH, onChange, onEnd, title }: { x: number; y: number; len: number; horiz?: boolean; value: number; cap: string; capW: number; capH: number; onChange: (v: number) => void; onEnd?: (v: number) => void; title: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const valAt = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const v = horiz ? (e.clientX - r.left) / r.width : 1 - (e.clientY - r.top) / r.height;
    return Math.max(0, Math.min(1, v));
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let v = valAt(e);
    onChange(v);
    const move = (ev: PointerEvent) => onChange((v = valAt(ev)));
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      onEnd?.(v);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  const box = horiz ? { left: x, top: y - capH / 2, width: len, height: capH } : { left: x - capW / 2, top: y, width: capW, height: len };
  const pos = horiz ? { left: `${value * 100}%`, top: "50%" } : { top: `${(1 - value) * 100}%`, left: "50%" };
  return (
    <div class="dj-fader" style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }} onPointerDown={down} title={title}>
      <div class="dj-fader-track" ref={ref}>
        <img class="dj-fcap" src={cap} alt="" draggable={false} style={{ ...pos, width: `${capW}px`, height: `${capH}px` }} />
      </div>
    </div>
  );
}

function Btn({ x, y, r, w, h, cls = "", title, on, onClick, onContext }: { x: number; y: number; r?: number; w?: number; h?: number; cls?: string; title: string; on?: boolean; onClick: () => void; onContext?: () => void }) {
  const ww = r ? r * 2 : w!,
    hh = r ? r * 2 : h!;
  return (
    <button
      class={`dj-btn ${r ? "round" : ""} ${on ? "on" : ""} ${cls}`}
      style={{ left: `${x - ww / 2}px`, top: `${y - hh / 2}px`, width: `${ww}px`, height: `${hh}px` }}
      title={title}
      aria-label={title}
      onClick={onClick}
      onContextMenu={(e) => {
        if (!onContext) return;
        e.preventDefault();
        onContext();
      }}
      tabIndex={-1}
    />
  );
}

/**
 * Döner düğme: görseldeki düğmenin kendisi (aynı görselden kesilip) döndürülür.
 * Yukarı/aşağı sürükle ya da tekerlekle çevir; çift tıklayınca orta/başlangıç değerine döner.
 */
function Knob({ x, y, r, label, value, onChange, show, center, steps }: { x: number; y: number; r: number; label: string; value: number; onChange: (v: number) => void; show?: (v: number) => string; center?: boolean; steps?: number }) {
  const v = Math.max(0, Math.min(1, value));
  const q = (n: number) => {
    n = Math.max(0, Math.min(1, n));
    return steps ? Math.round(n * steps) / steps : n;
  };
  const say = (n: number) => osd(`${label}: ${show ? show(n) : `%${Math.round(n * 100)}`}`);
  const set = (n: number) => {
    n = q(n);
    onChange(n);
    say(n);
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const y0 = e.clientY,
      v0 = v;
    let last = v;
    const move = (ev: PointerEvent) => {
      const n = q(v0 + (y0 - ev.clientY) / 160);
      if (n === last) return;
      last = n;
      onChange(n);
      say(n);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  return (
    <div
      class="dj-knob"
      role="slider"
      aria-label={label}
      aria-valuenow={Math.round(v * 100)}
      title={`${label}: ${show ? show(v) : `%${Math.round(v * 100)}`} · sürükle ya da tekerlekle çevir, çift tık: sıfırla`}
      style={{ left: `${x - r}px`, top: `${y - r}px`, width: `${r * 2}px`, height: `${r * 2}px`, backgroundImage: `url(${body})`, backgroundSize: `${W}px ${H}px`, backgroundPosition: `${-(x - r)}px ${-(y - r)}px`, transform: `rotate(${(v - (center ? 0.5 : 0.5)) * 270}deg)` }}
      onPointerDown={down}
      onWheel={(e) => {
        e.preventDefault();
        set(v + (e.deltaY < 0 ? 1 : -1) * (steps ? 1 / steps : 0.04));
      }}
      onDblClick={() => set(center ? 0.5 : 0)}
    />
  );
}

export function DjView() {
  const scale = useFit();
  const now = useNow();
  const vol = useStore(settings, (s) => s.volume);
  const fx = useStore(settings, (s) => ({ mode: s.fxMode, amount: s.fxAmount, d16: s.fx16d }));
  const shuffle = useStore(soloist, (s) => s.shuffle);
  const dj = useStore(djfx, (s) => s);
  const motion = useStore(settings, (s) => s.motion && s.perf !== "eco");
  const [booting, setBooting] = useState(true);
  const [stack, setStack] = useState<Scr[]>([{ k: "now" }]);
  const [sel, setSel] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [msg, setMsg] = useState("");
  const [scrub, setScrub] = useState<number | null>(null);
  const [xf, setXf] = useState(0.5);
  const pos = useTicker(() => positionNow(), 250);
  const scr = stack[stack.length - 1];
  const dur = now.durationMs || 0;
  const shownPos = scrub ?? pos;

  useEffect(() => {
    document.documentElement.classList.add("dj-mode");
    const t = setTimeout(() => setBooting(false), motion ? 2200 : 300);
    return () => {
      clearTimeout(t);
      document.documentElement.classList.remove("dj-mode");
    };
  }, []);

  // ekranda kısa bilgi (efekt adı, ses düzeyi…)
  useEffect(() => {
    let t = 0;
    osdBus.set = (s) => {
      setMsg(s);
      clearTimeout(t);
      t = window.setTimeout(() => setMsg(""), 1300);
    };
    return () => clearTimeout(t);
  }, []);

  const push = (s: Scr) => {
    setStack((st) => [...st, s]);
    setSel(0);
  };
  const back = () => {
    setStack((st) => (st.length > 1 ? st.slice(0, -1) : [{ k: "menu" }]));
    setSel(0);
  };
  const home = () => {
    setStack([{ k: "menu" }]);
    setSel(0);
  };
  const showNow = () => {
    setStack([{ k: "now" }]);
    setSel(0);
  };

  // ---- ekranın satırları ----
  const lib = useStore(library, (s) => ({ playlists: s.playlists, me: s.me }));
  const tapes = useStore(kaset, (s) => s.library);
  const [q, setQ] = useState("");
  useEffect(() => {
    let dead = false;
    const set = (r: Row[]) => !dead && setRows(r);
    const trackRows = (ts: Track[], play: (t: Track) => void): Row[] =>
      ts.filter(Boolean).map((t) => ({ key: t.uri, label: t.name, sub: t.artists.map((a) => a.name).join(", "), img: bestImage(t.album?.images, 64), on: now.item?.uri === t.uri, run: () => (play(t), showNow()) }));
    switch (scr.k) {
      case "now":
        set([]);
        break;
      case "menu":
        set([
          { key: "now", label: "Şimdi çalıyor", sub: now.item?.name, more: true, run: showNow },
          { key: "lists", label: "Çalma listeleri", sub: `${lib.playlists.length} liste`, more: true, run: () => push({ k: "lists" }) },
          { key: "liked", label: "Beğenilen şarkılar", more: true, run: () => push({ k: "liked" }) },
          { key: "tapes", label: "Kasetler", sub: `${tapes.tracks.length} şarkı`, more: true, run: () => push({ k: "tapes" }) },
          { key: "search", label: "Ara", more: true, run: () => push({ k: "search" }) },
          { key: "fx", label: "Ses efekti", sub: fx.mode === "off" ? "Kapalı" : FX_LIST.find((f) => f.id === fx.mode)?.label, more: true, run: () => push({ k: "fx" }) },
          { key: "mixer", label: "DJ mikseri", sub: "EQ, filtre, yankı, flanger, bit ezici", more: true, run: () => push({ k: "mixer" }) },
          { key: "ui", label: "Arayüz", sub: "DJ", more: true, run: () => push({ k: "ui" }) },
        ]);
        break;
      case "lists":
        set(lib.playlists.map((p) => ({ key: p.id, label: p.name, sub: p.owner.display_name ?? "Çalma listesi", img: bestImage(p.images, 64), more: true, run: () => push({ k: "pl", id: p.id, uri: p.uri, name: p.name }) })));
        break;
      case "pl": {
        set([{ key: "load", label: "Yükleniyor…", run: () => {} }]);
        const s = scr;
        sp.playlistItems(s.id, 0, 100)
          .then((pg) => set([{ key: "all", label: "Listeyi çal", sub: s.name, run: () => (playSpotify({ contextUri: s.uri }), showNow()) }, ...trackRows(pg.items, (t) => playSpotify({ contextUri: s.uri, startUri: t.uri }))]))
          .catch(() => set([{ key: "err", label: "Liste açılamadı", run: back }]));
        break;
      }
      case "liked": {
        set([{ key: "load", label: "Yükleniyor…", run: () => {} }]);
        Promise.all([sp.savedTracks(0, 50), sp.savedTracks(50, 50).catch(() => null)])
          .then(([a, b]) => {
            const ts = [...a.items, ...(b?.items ?? [])].filter(Boolean);
            const me = library.get().me;
            set(trackRows(ts, (t) => (me ? playSpotify({ contextUri: `spotify:user:${me.id}:collection`, startUri: t.uri }) : playSpotify({ uris: ts.map((x) => x.uri), startUri: t.uri }))));
          })
          .catch(() => set([{ key: "err", label: "Beğenilenler açılamadı", run: back }]));
        break;
      }
      case "tapes":
        set([
          { key: "all", label: "Tüm kasetler", sub: `${tapes.tracks.length} şarkı`, more: true, run: () => push({ k: "tape", id: null, name: "Tüm kasetler" }) },
          ...tapes.tapes.map((t) => ({ key: t.id, label: t.name, sub: `${t.track_ids.length} şarkı`, more: true, run: () => push({ k: "tape", id: t.id, name: t.name }) })),
        ]);
        break;
      case "tape": {
        const ids = scr.id ? (tapes.tapes.find((t) => t.id === (scr as { id: string }).id)?.track_ids ?? []) : tapes.tracks.map((t) => t.id);
        const byId = new Map(tapes.tracks.map((t) => [t.id, t]));
        const tapeId = scr.id;
        set(
          ids
            .map((id) => byId.get(id))
            .filter((t): t is NonNullable<typeof t> => !!t)
            .map((t) => ({ key: t.id, label: t.title, sub: t.artist, img: coverSrc(t), on: now.item?.uri === `kaset:${t.id}`, run: () => (playKaset(ids, t.id, tapeId), showNow()) })),
        );
        break;
      }
      case "search": {
        const qq = q.trim();
        if (!qq) {
          set([]);
          break;
        }
        const t = setTimeout(() => {
          sp.search(qq, ["track"], 0, 20)
            .then((r) => set(trackRows(r.tracks?.items ?? [], (x) => playSpotify({ uris: [x.uri], radio: x }))))
            .catch(() => set([{ key: "err", label: "Arama yapılamadı", run: () => {} }]));
        }, 350);
        return () => ((dead = true), clearTimeout(t));
      }
      case "fx":
        set([
          ...FX_LIST.map((f) => ({ key: f.id, label: f.label, sub: f.sub, on: fx.mode === f.id, run: () => (setFx(f.id), osd(`EFEKT: ${f.label.toLocaleUpperCase("tr-TR")}`)) })),
          { key: "d16", label: "16D", sub: "Ses kafanın etrafında döner", on: fx.d16, run: () => setFx16d(!settings.get().fx16d) },
        ]);
        break;
      case "mixer": {
        const d = djfx.get();
        const db = (v: number) => (v <= -29 ? "KESİK" : `${v > 0 ? "+" : ""}${v} dB`);
        set([
          { key: "lo", label: "Bas", sub: db(d.lo), on: d.lo !== 0, run: () => setDj({ lo: 0 }) },
          { key: "mid", label: "Orta", sub: db(d.mid), on: d.mid !== 0, run: () => setDj({ mid: 0 }) },
          { key: "hi", label: "Tiz", sub: db(d.hi), on: d.hi !== 0, run: () => setDj({ hi: 0 }) },
          { key: "f", label: "Renk filtresi", sub: filterLabel((d.filter + 1) / 2), on: d.filter !== 0, run: () => setDj({ filter: 0 }) },
          { key: "e", label: "Yankı", sub: d.echo ? `%${Math.round(d.echo * 100)} · ${Math.round(d.echoMs)} ms` : "Kapalı", on: d.echo > 0, run: () => setDj({ echo: d.echo ? 0 : 0.5 }) },
          { key: "fl", label: "Flanger", sub: d.flanger ? `%${Math.round(d.flanger * 100)}` : "Kapalı", on: d.flanger > 0, run: () => setDj({ flanger: d.flanger ? 0 : 0.6 }) },
          { key: "c", label: "Bit ezici", sub: d.crush ? `%${Math.round(d.crush * 100)}` : "Kapalı", on: d.crush > 0, run: () => setDj({ crush: d.crush ? 0 : 0.5 }) },
          { key: "fx", label: "Ses efekti", sub: `${FX_LIST.find((f) => f.id === fx.mode)?.label} · %${Math.round(fx.amount * 100)}`, more: true, run: () => push({ k: "fx" }) },
          { key: "reset", label: "Mikseri sıfırla", sub: "Hepsi nötre döner", run: () => (resetDj(), osd("MİKSER SIFIRLANDI")) },
        ]);
        break;
      }
      case "ui":
        set([
          { key: "dj", label: "DJ", sub: "Bu görünüm", on: true, run: () => {} },
          { key: "wheel", label: "Çark (MP3)", sub: "Çarkla sürülen taşınabilir çalar", run: () => setSetting("wheelMode", true) },
          { key: "normal", label: "Normal görünüm", sub: "Listeler, raf ve ayarlar", run: () => setSetting("djMode", false) },
        ]);
        break;
    }
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scr, q, lib.playlists, tapes, fx.mode, fx.amount, fx.d16, now.item?.uri, scr.k === "mixer" ? dj : null]);

  useEffect(() => setSel((s) => Math.min(s, Math.max(0, rows.length - 1))), [rows.length]);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector(".dj-row.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel, rows]);

  const move = (d: number) => {
    if (scr.k === "now") return;
    setSel((s) => Math.max(0, Math.min(rows.length - 1, s + d)));
  };
  const choose = () => {
    if (booting) return;
    if (scr.k === "now") return home();
    rows[sel]?.run();
  };

  // klavye: oklar listede gezer, Enter seçer, Esc/Backspace geri
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA";
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "ArrowDown") (e.preventDefault(), move(1));
      else if (e.key === "ArrowUp") (e.preventDefault(), move(-1));
      else if (e.key === "Enter") (e.preventDefault(), choose());
      else if (e.key === "Escape" || (e.key === "Backspace" && !typing)) (e.preventDefault(), (t as HTMLInputElement).blur?.(), back());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---- deck ve mikser durumları ----
  const repeat = useStore(soloist, (s) => s.repeat);
  const sleepOn = useStore(player, (s) => s.sleepAt !== null || s.sleepEndOfTrack);
  const liked = useStore(player, (s) => !!(now.item && s.liked[now.item.uri]));
  const [jogSec, setJogSec] = useState(12);
  const [listStep, setListStep] = useState(24);
  const [padMode, setPadMode] = useState<{ l: PadMode; r: PadMode }>({ l: "fx", r: "cue" });
  const [cues, setCues] = useState(readCues);
  const [unmute, setUnmute] = useState(0);
  const muted = vol === 0 && unmute > 0;
  const beatStash = useRef<Partial<DjParams> | null>(null);
  const beatOn = dj.echo > 0 || dj.flanger > 0 || dj.crush > 0;
  const fxIndex = Math.max(0, FX_LIST.findIndex((f) => f.id === fx.mode));
  // DJ görünümünden çıkınca mikser nötre dönsün (normal görünümde ses değişmiş kalmasın)
  useEffect(() => () => resetDj(), []);

  const setMode = (d: "l" | "r", m: PadMode) => {
    setPadMode((p) => ({ ...p, [d]: m }));
    osd(`${d === "l" ? "SOL" : "SAĞ"} PEDLER: ${PAD_MODES.find((x) => x.id === m)!.label}`);
  };
  const jump = (sc: Scr) => {
    setStack([{ k: "menu" }, sc]);
    setSel(0);
  };
  const nudge = (sec: number) => {
    if (!dur) return;
    seek(Math.max(0, Math.min(dur - 500, positionNow() + sec * 1000)));
    osd(`${sec > 0 ? "+" : "−"}${Math.abs(sec)} SN`);
  };
  const toggleLike = () => {
    const uri = now.item?.uri;
    if (!uri?.startsWith("spotify:")) return osd("KASET ŞARKISI BEĞENİLEMEZ");
    setLiked([uri], !liked);
    osd(liked ? "BEĞENİ KALDIRILDI" : "BEĞENİLDİ ♥");
  };
  const repeatNext = () => {
    cycleRepeat();
    setTimeout(() => {
      const r = soloist.get().repeat;
      osd(r === "off" ? "TEKRAR KAPALI" : r === "track" ? "ŞARKIYI TEKRARLA" : "LİSTEYİ TEKRARLA");
    }, 150);
  };
  const toggleMute = () => {
    if (vol > 0) {
      setUnmute(vol);
      setVolume(0);
      osd("SES KAPALI");
    } else {
      setVolume(unmute || 60);
      setUnmute(0);
      osd("SES AÇIK");
    }
  };
  const allOff = () => {
    resetDj();
    setFx("off");
    if (settings.get().fx16d) setFx16d(false);
    osd("BÜTÜN EFEKTLER KAPALI");
  };
  const pickFx = (i: number) => {
    const f = FX_LIST[i];
    setFx(f.id);
    osd(`EFEKT: ${f.label.toLocaleUpperCase("tr-TR")}`);
  };
  const toggleDj = (k: "echo" | "flanger" | "crush", on: number) => {
    const v = djfx.get()[k] > 0 ? 0 : on;
    setDj({ [k]: v });
    osd(`${k === "echo" ? "YANKI" : k === "flanger" ? "FLANGER" : "BİT EZİCİ"} ${v ? "AÇIK" : "KAPALI"}`);
  };
  const kill = (k: "lo" | "mid" | "hi") => {
    const on = djfx.get()[k] > -29;
    setDj({ [k]: on ? -30 : 0 });
    osd(`${k === "lo" ? "BAS" : k === "mid" ? "ORTA" : "TİZ"} ${on ? "KESİK" : "AÇIK"}`);
  };
  const toggleBeat = () => {
    const p = djfx.get();
    if (p.echo > 0 || p.flanger > 0 || p.crush > 0) {
      beatStash.current = { echo: p.echo, flanger: p.flanger, crush: p.crush };
      setDj({ echo: 0, flanger: 0, crush: 0 });
      osd("BEAT FX KAPALI");
    } else {
      setDj(beatStash.current ?? { echo: 0.5 });
      osd("BEAT FX AÇIK");
    }
  };
  const uri = now.item?.uri ?? "";
  const padInfo = (mode: PadMode, n: number): { on: boolean; title: string; run: () => void; clear?: () => void } => {
    switch (mode) {
      case "fx": {
        const p = PAD_FX[n];
        const on = p.d16 ? fx.d16 : p.fx === "off" ? false : fx.mode === p.fx;
        return {
          on,
          title: p.label,
          run: () => {
            if (p.d16) {
              setFx16d(!settings.get().fx16d);
              osd(settings.get().fx16d ? "16D AÇIK" : "16D KAPALI");
            } else {
              const m = on ? "off" : p.fx!;
              setFx(m);
              osd(m === "off" ? "EFEKT KAPALI" : `EFEKT: ${p.label}`);
            }
          },
        };
      }
      case "beat": {
        const b = BEAT_PADS[n];
        const cur = djfx.get();
        const on = (Object.keys(b.p) as (keyof DjParams)[]).every((k) => k === "echoMs" || cur[k] === b.p[k]) && (b.p.echoMs === undefined || cur.echoMs === b.p.echoMs);
        void dj; // her değişimde yeniden çizilsin
        return {
          on,
          title: b.label,
          run: () => {
            if (on) {
              const off: Partial<DjParams> = {};
              for (const k of Object.keys(b.p) as (keyof DjParams)[]) if (k !== "echoMs") (off as Record<string, number>)[k] = DJ_NEUTRAL[k];
              setDj(off);
              osd(`${b.label} KAPALI`);
            } else {
              setDj(b.p);
              osd(b.label);
            }
          },
        };
      }
      case "jump":
        return {
          on: dur > 0 && pct >= n / 8 && pct < (n + 1) / 8,
          title: `şarkının ${n}/8 noktasına atla`,
          run: () => dur && (seek((dur * n) / 8), osd(`ATLA ${n + 1} · ${fmtTime((dur * n) / 8)}`)),
        };
      case "cue": {
        const at = cues[uri]?.[n] ?? null;
        const save = (v: number | null) => {
          const c = { ...readCues() };
          const arr = [...(c[uri] ?? Array(8).fill(null))];
          arr[n] = v;
          if (arr.every((x) => x === null)) delete c[uri];
          else {
            delete c[uri];
            c[uri] = arr;
          }
          writeCues(c);
          setCues(c);
        };
        return {
          on: at !== null,
          title: at !== null ? `${fmtTime(at)} noktasına atla (sağ tık: sil)` : "boş: basınca şu anki yeri kaydeder",
          run: () => {
            if (!uri) return osd("ÇALAN ŞARKI YOK");
            if (at !== null) {
              seek(at);
              osd(`HOT CUE ${n + 1} · ${fmtTime(at)}`);
            } else {
              const p = positionNow();
              save(p);
              osd(`HOT CUE ${n + 1} KAYDEDİLDİ · ${fmtTime(p)}`);
            }
          },
          clear: () => {
            if (at === null) return;
            save(null);
            osd(`HOT CUE ${n + 1} SİLİNDİ`);
          },
        };
      }
    }
  };

  // ---- sol çene: sarma ----
  const scrubFrom = useRef(0);
  const lastSeek = useRef(0);
  const turnL = (_d: number, total: number) => {
    if (!dur) return;
    if (scrub === null) scrubFrom.current = positionNow();
    const target = Math.max(0, Math.min(dur - 500, scrubFrom.current + (total / 360) * jogSec * 1000));
    setScrub(target);
    osd(`${total >= 0 ? "▶▶" : "◀◀"} ${fmtTime(target)}`);
    const t = performance.now();
    if (t - lastSeek.current > 300) {
      lastSeek.current = t;
      seek(target);
    }
  };
  const endL = (total: number) => {
    if (!dur || !total) return setScrub(null);
    const target = Math.max(0, Math.min(dur - 500, scrubFrom.current + (total / 360) * jogSec * 1000));
    seek(target);
    setTimeout(() => setScrub(null), 250);
  };
  // ---- sağ çene: listede gez ----
  const acc = useRef(0);
  const turnR = (d: number) => {
    acc.current += d;
    while (Math.abs(acc.current) >= listStep) {
      const dir = Math.sign(acc.current);
      acc.current -= dir * listStep;
      if (scr.k === "now") {
        setVolume(settings.get().volume + dir * 2);
        osd(`SES ${Math.round(settings.get().volume)}`);
      } else move(dir);
    }
  };

  const cover = now.item?.cover;
  const pct = dur ? Math.min(1, shownPos / dur) : 0;
  const fxLabel = fx.mode === "off" ? (fx.d16 ? "16D" : "") : `${FX_LIST.find((f) => f.id === fx.mode)?.label ?? ""}${fx.d16 ? " · 16D" : ""}`;

  return (
    <div class="dj-app">
      <div class="dj-top">
        <span class="dj-brand">NAPHIAN · DJ</span>
        <button class="dj-tkey" onClick={() => setSetting("wheelMode", true)} title="Çark (MP3) görünümüne geç">
          <Icon name="disc" size={13} /> Çark
        </button>
        <button class="dj-tkey" onClick={() => setSetting("djMode", false)} title="Normal görünüme dön">
          <Icon name="panel" size={13} /> Normal
        </button>
      </div>
      <div class="dj-stage" style={{ width: `${W * scale}px`, height: `${H * scale}px` }}>
        <div class="dj-dev" style={{ width: `${W}px`, height: `${H}px`, transform: `scale(${scale})` }}>
          <img class="dj-body" src={body} alt="" draggable={false} />

          {/* ---- ekran ---- */}
          <div class="dj-screen">
            {booting ? (
              <Boot />
            ) : (
              <>
                <div class="dj-sh">
                  {scr.k !== "now" ? (
                    <button class="dj-back" onClick={back} title="Geri">
                      <Icon name="back" size={11} />
                    </button>
                  ) : null}
                  <span class="dj-sh-t">{title(scr)}</span>
                  <span class="dj-sh-r">
                    {fxLabel ? <em>{fxLabel}</em> : null}
                    <span>{now.playing ? "▶" : "❚❚"}</span>
                    <span>SES {vol}</span>
                  </span>
                </div>
                {scr.k === "now" ? (
                  <NowScreen now={now} pos={shownPos} dur={dur} onMenu={home} />
                ) : (
                  <div class="dj-list" ref={listRef}>
                    {scr.k === "search" ? <input class="dj-q" placeholder="Şarkı ara…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} autoFocus /> : null}
                    {rows.length === 0 && scr.k !== "search" ? <div class="dj-empty">Burada bir şey yok</div> : null}
                    {rows.map((r, i) => (
                      <button key={r.key} class={`dj-row ${i === sel ? "sel" : ""} ${r.on ? "on" : ""}`} onClick={() => (setSel(i), r.run())} onMouseEnter={() => setSel(i)} tabIndex={-1}>
                        {r.img !== undefined ? <span class="dj-ri">{r.img ? <img src={r.img} alt="" /> : null}</span> : null}
                        <span class="dj-rt">
                          <b>{r.label}</b>
                          {r.sub ? <small>{r.sub}</small> : null}
                        </span>
                        {r.on ? <span class="dj-dot" /> : r.more ? <span class="dj-more">›</span> : null}
                      </button>
                    ))}
                  </div>
                )}
                {!booting && msg ? <div class="dj-osd">{msg}</div> : null}
              </>
            )}
            <span class="dj-glass" />
          </div>

          {/* ---- çeneler ---- */}
          <Jog side="l" spin={now.playing && motion} cover={cover} onTurn={turnL} onEnd={endL} onCap={togglePlay} onWheel={(d) => (seek(Math.max(0, positionNow() + d * 5000)), osd(d > 0 ? "+5 sn" : "−5 sn"))} title="Sol çene: çevirerek şarkıda ileri/geri sar · göbek: çal/duraklat" />
          <Jog side="r" spin={now.playing && motion} cover={cover} onTurn={turnR} onCap={choose} onWheel={(d) => turnR(d * listStep)} title="Sağ çene: ekranda gez (çalan ekranda: ses) · göbek: seç" />

          {/* ---- iki deck: CUE/PLAY, pedler, sürgüler ---- */}
          <Btn x={62} y={549} r={27} cls="cue" title="CUE: şarkının başına dön" onClick={() => (seek(0), osd("CUE · BAŞA"))} />
          <Btn x={62} y={622} r={27} cls="play" on={now.playing} title="PLAY: çal / duraklat" onClick={togglePlay} />
          <Btn x={838} y={549} r={27} cls="cue" title="CUE: önceki şarkı" onClick={() => (prev(), osd("◀◀ ÖNCEKİ"))} />
          <Btn x={838} y={622} r={27} cls="play" on={now.playing} title="PLAY: sonraki şarkı" onClick={() => (next(), osd("SONRAKİ ▶▶"))} />
          {(["l", "r"] as const).map((d) => (
            <>
              {PAD_MODES.map((m, i) => (
                <Btn key={`${d}m${i}`} x={PAD_X[d][i]} y={531} w={42} h={13} cls={`pmode m${i}`} on={padMode[d] === m.id} title={`Ped modu: ${m.label}`} onClick={() => setMode(d, m.id)} />
              ))}
              {[0, 1, 2, 3, 4, 5, 6, 7].map((n) => {
                const pad = padInfo(padMode[d], n);
                return (
                  <Btn
                    key={`${d}p${n}`}
                    x={PAD_X[d][n % 4]}
                    y={PAD_Y[n < 4 ? 0 : 1]}
                    w={44}
                    h={44}
                    cls={`pad p${n}`}
                    on={pad.on}
                    title={`${PAD_MODES.find((m) => m.id === padMode[d])!.label} ${n + 1}: ${pad.title}`}
                    onClick={pad.run}
                    onContext={pad.clear}
                  />
                );
              })}
            </>
          ))}
          <Fader x={398} y={462} len={171} value={pct} cap={capTempo} capW={28.5} capH={32.5} title="Şarkıda konum: sürükleyerek atla" onChange={(v) => dur && (setScrub(v * dur), osd(fmtTime(v * dur)))} onEnd={(v) => (dur && seek(v * dur), setTimeout(() => setScrub(null), 250))} />
          <Fader
            x={1173.5}
            y={462}
            len={171}
            value={rows.length > 1 && scr.k !== "now" ? 1 - sel / (rows.length - 1) : vol / 100}
            cap={capTempo}
            capW={28.5}
            capH={32.5}
            title="Listede hızlı gez (çalan ekranda: ses)"
            onChange={(v) => {
              if (scr.k === "now" || rows.length < 2) {
                setVolume(Math.round(v * 100));
                osd(`SES ${Math.round(v * 100)}`);
              } else setSel(Math.round((1 - v) * (rows.length - 1)));
            }}
          />
          {/* tempo okları: ince ayar (2 sn) */}
          {[399, 1175].map((x) => (
            <>
              <Btn key={`up${x}`} x={x} y={390} r={9} title="İleri 2 sn" onClick={() => nudge(2)} />
              <Btn key={`dn${x}`} x={x} y={425} r={9} title="Geri 2 sn" onClick={() => nudge(-2)} />
            </>
          ))}

          {/* ---- deck üstü ---- */}
          <Btn x={42} y={163} r={14} cls="amber" title="Menü" onClick={home} />
          <Btn x={86} y={163} r={14} cls="amber" title="Geri" onClick={back} />
          <Btn x={820} y={163} r={14} cls="amber" title="Çalan şarkı ekranı" onClick={showNow} />
          <Btn x={862} y={163} r={14} cls="amber" title="Ara" onClick={() => (setStack([{ k: "menu" }, { k: "search" }]), setSel(0))} />
          <Btn x={131} y={163} r={10} cls="ring" on={liked} title="Şarkıyı beğen / beğenmekten vazgeç" onClick={toggleLike} />
          <Btn x={909} y={163} r={10} cls="ring" on={liked} title="Şarkıyı beğen / beğenmekten vazgeç" onClick={toggleLike} />
          <Btn x={295} y={163} r={9} title="Geri 10 sn" onClick={() => nudge(-10)} />
          <Btn x={325} y={163} r={9} title="İleri 10 sn" onClick={() => nudge(10)} />
          <Btn x={355} y={163} r={9} title="İleri 30 sn" onClick={() => nudge(30)} />
          <Btn x={1071} y={163} r={9} on={shuffle} title="Karışık çal" onClick={() => (toggleShuffle(), osd(soloist.get().shuffle ? "KARIŞIK KAPALI" : "KARIŞIK AÇIK"))} />
          <Btn x={1101} y={163} r={9} on={repeat !== "off"} title="Tekrar: kapalı / liste / şarkı" onClick={repeatNext} />
          <Btn x={1132} y={163} r={9} on={sleepOn} title="Uyku zamanlayıcısı" onClick={() => ui.set({ dialog: { kind: "sleep" } })} />
          <Btn x={1134} y={91} w={28} h={26} title="Mini oynatıcı" onClick={() => enterMini()} />
          <Btn x={1180} y={99} r={11} title="Ayarlar (normal görünümde açılır)" onClick={() => (setSetting("djMode", false), go({ page: "settings", tab: "gorunum" }))} />
          <Btn x={42} y={214} w={20} h={12} cls="orange" title="Beğenilen şarkılar" onClick={() => jump({ k: "liked" })} />
          <Btn x={83} y={214} w={20} h={12} cls="orange" title="Çalma listeleri" onClick={() => jump({ k: "lists" })} />
          <Btn x={819} y={214} w={20} h={12} cls="orange" title="Kasetler" onClick={() => jump({ k: "tapes" })} />
          <Btn x={860} y={214} w={20} h={12} cls="orange" title="Ses efekti listesi" onClick={() => jump({ k: "fx" })} />
          <Btn x={402} y={214} w={20} h={12} cls="cyan" title="DJ mikseri ekranı (tüm ayarlar)" onClick={() => jump({ k: "mixer" })} />
          <Btn x={1179} y={214} w={20} h={12} cls="cyan" title="Arayüz seç" onClick={() => jump({ k: "ui" })} />
          <Btn x={42} y={255} r={11} on={muted} title="Sesi kapat / aç" onClick={toggleMute} />
          <Btn x={819} y={255} r={11} on={muted} title="Sesi kapat / aç" onClick={toggleMute} />
          <Btn x={42} y={316} w={20} h={12} cls="red" title="Bütün efektleri kapat" onClick={allOff} />
          <Btn x={819} y={316} w={20} h={12} cls="red" title="Bütün efektleri kapat" onClick={allOff} />
          <Btn x={390} y={300} w={14} h={14} cls="cyan" on={padMode.l === "cue"} title="Sol pedler: HOT CUE" onClick={() => setMode("l", "cue")} />
          <Btn x={413} y={300} w={14} h={14} cls="amber" on={padMode.l === "fx"} title="Sol pedler: EFEKT" onClick={() => setMode("l", "fx")} />
          <Btn x={1167} y={300} w={14} h={14} cls="cyan" on={padMode.r === "cue"} title="Sağ pedler: HOT CUE" onClick={() => setMode("r", "cue")} />
          <Btn x={1190} y={300} w={14} h={14} cls="amber" on={padMode.r === "fx"} title="Sağ pedler: EFEKT" onClick={() => setMode("r", "fx")} />
          <Btn x={40} y={415} w={26} h={14} title="Önceki şarkı" onClick={() => (prev(), osd("◀◀ ÖNCEKİ"))} />
          <Btn x={50} y={455} w={26} h={14} title="Sonraki şarkı" onClick={() => (next(), osd("SONRAKİ ▶▶"))} />
          <Btn x={816} y={415} w={26} h={14} title="Önceki şarkı" onClick={() => (prev(), osd("◀◀ ÖNCEKİ"))} />
          <Btn x={826} y={455} w={26} h={14} title="Sonraki şarkı" onClick={() => (next(), osd("SONRAKİ ▶▶"))} />
          <Knob x={139} y={102} r={13} label="YANKI" value={dj.echo} onChange={(v) => setDj({ echo: v })} />
          <Knob x={194} y={102} r={13} label="FLANGER" value={dj.flanger} onChange={(v) => setDj({ flanger: v })} />
          <Knob x={246} y={102} r={13} label="BİT EZİCİ" value={dj.crush} onChange={(v) => setDj({ crush: v })} />
          <Knob x={301} y={102} r={13} label="FİLTRE" value={(dj.filter + 1) / 2} center onChange={(v) => setDj({ filter: snap(v * 2 - 1) })} show={filterLabel} />
          <Knob x={404} y={164} r={12} label="SES" value={vol / 100} onChange={(v) => setVolume(v * 100)} show={(v) => `${Math.round(v * 100)}`} />
          <Knob x={374} y={247} r={12} label="ÇENE HASSASİYETİ" value={(jogSec - 4) / 26} onChange={(v) => setJogSec(Math.round(4 + v * 26))} show={(v) => `TUR ${Math.round(4 + v * 26)} SN`} />
          <Knob x={919} y={100} r={13} label="BAS" value={dbV(dj.lo)} center onChange={(v) => setDj({ lo: vDb(v) })} show={dbShow} />
          <Knob x={974} y={100} r={13} label="ORTA" value={dbV(dj.mid)} center onChange={(v) => setDj({ mid: vDb(v) })} show={dbShow} />
          <Knob x={1026} y={100} r={13} label="TİZ" value={dbV(dj.hi)} center onChange={(v) => setDj({ hi: vDb(v) })} show={dbShow} />
          <Knob x={1180} y={163} r={12} label="SES" value={vol / 100} onChange={(v) => setVolume(v * 100)} show={(v) => `${Math.round(v * 100)}`} />
          <Knob x={1150} y={247} r={12} label="LİSTE HIZI" value={(40 - listStep) / 30} onChange={(v) => setListStep(Math.round(40 - v * 30))} show={(v) => (v > 0.66 ? "HIZLI" : v > 0.33 ? "ORTA" : "YAVAŞ")} />

          {/* ---- mikser ---- */}
          <Knob x={546} y={232} r={12} label="SES" value={vol / 100} onChange={(v) => setVolume(v * 100)} show={(v) => `${Math.round(v * 100)}`} />
          <Knob x={610} y={232} r={13} label="MASTER" value={vol / 100} onChange={(v) => setVolume(v * 100)} show={(v) => `${Math.round(v * 100)}`} />
          <Knob x={672} y={232} r={12} label="YANKI SÜRESİ" value={(dj.echoMs - 60) / 1440} onChange={(v) => setDj({ echoMs: Math.round(60 + v * 1440) })} show={(v) => `${Math.round(60 + v * 1440)} ms`} />
          {[546, 673].map((x) => (
            <>
              <Knob key={`h${x}`} x={x} y={274} r={14} label="TİZ" value={dbV(dj.hi)} center onChange={(v) => setDj({ hi: vDb(v) })} show={dbShow} />
              <Knob key={`m${x}`} x={x} y={320} r={14} label="ORTA" value={dbV(dj.mid)} center onChange={(v) => setDj({ mid: vDb(v) })} show={dbShow} />
              <Knob key={`l${x}`} x={x} y={362} r={14} label="BAS" value={dbV(dj.lo)} center onChange={(v) => setDj({ lo: vDb(v) })} show={dbShow} />
              <Knob key={`c${x}`} x={x} y={410} r={17} label="RENK FİLTRESİ" value={(dj.filter + 1) / 2} center onChange={(v) => setDj({ filter: snap(v * 2 - 1) })} show={filterLabel} />
            </>
          ))}
          <Btn x={471} y={234} w={28} h={12} on={repeat !== "off"} title="Tekrar: kapalı / liste / şarkı" onClick={repeatNext} />
          <Knob x={471} y={274} r={12} label="SES EFEKTİ" value={fxIndex / (FX_LIST.length - 1)} steps={FX_LIST.length - 1} onChange={(v) => pickFx(Math.round(v * (FX_LIST.length - 1)))} show={(v) => FX_LIST[Math.round(v * (FX_LIST.length - 1))].label.toLocaleUpperCase("tr-TR")} />
          <Knob x={471} y={320} r={12} label="EFEKT ETKİSİ" value={fx.amount} onChange={(v) => setFx(settings.get().fxMode, v)} show={(v) => `%${Math.round(v * 100)}`} />
          <Btn x={456} y={397} w={18} h={12} cls="cyan" on={dj.echo > 0} title="Yankı aç/kapa" onClick={() => toggleDj("echo", 0.5)} />
          <Btn x={485} y={397} w={18} h={12} cls="cyan" on={dj.flanger > 0} title="Flanger aç/kapa" onClick={() => toggleDj("flanger", 0.6)} />
          <Btn x={456} y={426} w={18} h={12} cls="cyan" on={dj.crush > 0} title="Bit ezici aç/kapa" onClick={() => toggleDj("crush", 0.5)} />
          <Btn x={485} y={426} w={18} h={12} cls="cyan" on={fx.d16} title="16D aç/kapa" onClick={() => (setFx16d(!settings.get().fx16d), osd(settings.get().fx16d ? "16D AÇIK" : "16D KAPALI"))} />
          <Knob x={471} y={467} r={12} label="BİT EZİCİ" value={dj.crush} onChange={(v) => setDj({ crush: v })} />
          <Knob x={471} y={527} r={12} label="FLANGER" value={dj.flanger} onChange={(v) => setDj({ flanger: v })} />
          <Knob x={471} y={572} r={12} label="YANKI" value={dj.echo} onChange={(v) => setDj({ echo: v })} />
          <Btn x={546} y={451} w={28} h={14} cls="orange" on={dj.lo <= -29} title="Bas kesici (kill)" onClick={() => kill("lo")} />
          <Btn x={602} y={451} w={18} h={12} cls="orange" on={dj.mid <= -29} title="Orta kesici (kill)" onClick={() => kill("mid")} />
          <Btn x={625} y={451} w={18} h={12} cls="orange" on={dj.hi <= -29} title="Tiz kesici (kill)" onClick={() => kill("hi")} />
          <Btn x={673} y={451} w={28} h={14} cls="orange" title="Mikseri sıfırla (EQ, filtre, yankı…)" onClick={() => (resetDj(), osd("MİKSER SIFIRLANDI"))} />
          <Fader x={546} y={490} len={90} value={vol / 100} cap={capCh} capW={32} capH={14.5} title="1. kanal: ses" onChange={(v) => (setVolume(v * 100), osd(`SES ${Math.round(v * 100)}`))} />
          <Fader
            x={673.5}
            y={490}
            len={90}
            value={fx.mode === "off" ? 0 : fx.amount}
            cap={capCh}
            capW={32}
            capH={14.5}
            title="2. kanal: ses efektinin etkisi"
            onChange={(v) => {
              const m = settings.get().fxMode;
              if (v < 0.04) {
                if (m !== "off") setFx("off");
                osd("EFEKT KAPALI");
                return;
              }
              setFx(m === "off" ? "plak" : m, v);
              osd(`ETKİ %${Math.round(v * 100)}`);
            }}
          />
          <Fader
            x={563.5}
            y={628.5}
            len={92.5}
            horiz
            value={xf}
            cap={capXf}
            capW={17}
            capH={36.5}
            title="Crossfader: sola çek = önceki şarkı, sağa çek = sonraki şarkı"
            onChange={(v) => {
              setXf(v);
              if (v < 0.12) osd("◀◀ ÖNCEKİ");
              else if (v > 0.88) osd("SONRAKİ ▶▶");
            }}
            onEnd={(v) => {
              if (v < 0.12) prev();
              else if (v > 0.88) next();
              setXf(0.5);
            }}
          />
          {/* BEAT FX sütunu */}
          <Knob x={747} y={231} r={12} label="YANKI SÜRESİ" value={(dj.echoMs - 60) / 1440} onChange={(v) => setDj({ echoMs: Math.round(60 + v * 1440) })} show={(v) => `${Math.round(60 + v * 1440)} ms`} />
          <Btn x={736} y={282} w={18} h={10} cls="orange" title="Yankı süresi ÷2" onClick={() => (setDj({ echoMs: djfx.get().echoMs / 2 }), osd(`YANKI ${Math.round(djfx.get().echoMs)} ms`))} />
          <Btn x={760} y={282} w={18} h={10} cls="orange" title="Yankı süresi ×2" onClick={() => (setDj({ echoMs: djfx.get().echoMs * 2 }), osd(`YANKI ${Math.round(djfx.get().echoMs)} ms`))} />
          <Knob x={747} y={320} r={12} label="YANKI" value={dj.echo} onChange={(v) => setDj({ echo: v })} />
          <Knob x={747} y={365} r={13} label="FLANGER" value={dj.flanger} onChange={(v) => setDj({ flanger: v })} />
          <Btn x={736} y={395} w={20} h={10} title="Önceki ses efekti" onClick={() => pickFx((fxIndex + FX_LIST.length - 1) % FX_LIST.length)} />
          <Btn x={760} y={395} w={20} h={10} title="Sonraki ses efekti" onClick={() => pickFx((fxIndex + 1) % FX_LIST.length)} />
          <Knob x={747} y={430} r={12} label="EFEKT ETKİSİ" value={fx.amount} onChange={(v) => setFx(settings.get().fxMode, v)} show={(v) => `%${Math.round(v * 100)}`} />
          <Knob x={747} y={477} r={13} label="BİT EZİCİ" value={dj.crush} onChange={(v) => setDj({ crush: v })} />
          <Knob x={747} y={525} r={12} label="RENK FİLTRESİ" value={(dj.filter + 1) / 2} center onChange={(v) => setDj({ filter: snap(v * 2 - 1) })} show={filterLabel} />
          <Btn x={747} y={571} r={13} cls="blue" on={beatOn} title="BEAT FX aç/kapa (yankı, flanger, bit ezici)" onClick={toggleBeat} />
          {/* VU ışıkları müziğe göre */}
          <div class="dj-vu" style={{ left: "581px", top: "268px", width: "58px", height: "120px" }}>
            {now.playing ? <Spectrum bars={2} height={120} segs={10} class="dj-vu-c" /> : null}
          </div>
          <div class="dj-vu" style={{ left: "581px", top: "478px", width: "58px", height: "96px" }}>
            {now.playing ? <Spectrum bars={2} height={96} segs={8} class="dj-vu-c" /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function title(s: Scr): string {
  switch (s.k) {
    case "now":
      return "ŞİMDİ ÇALIYOR";
    case "menu":
      return "NAPHIAN";
    case "lists":
      return "ÇALMA LİSTELERİ";
    case "pl":
      return s.name.toLocaleUpperCase("tr-TR");
    case "liked":
      return "BEĞENİLENLER";
    case "tapes":
      return "KASETLER";
    case "tape":
      return s.name.toLocaleUpperCase("tr-TR");
    case "search":
      return "ARA";
    case "fx":
      return "SES EFEKTİ";
    case "mixer":
      return "DJ MİKSERİ";
    case "ui":
      return "ARAYÜZ";
  }
}

function Boot() {
  const lines = ["NAPHIAN DJ-2 · ÖZ DENETİM", "DECK A ........... TAMAM", "DECK B ........... TAMAM", "MİKSER ........... TAMAM", "SES MOTORU ....... TAMAM"];
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((v) => v + 1), 300);
    return () => clearInterval(t);
  }, []);
  return (
    <div class="dj-boot">
      <span class="dj-boot-logo">NAPHIAN</span>
      <div class="dj-boot-lines">
        {lines.slice(0, n).map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
      <div class="dj-boot-bar">
        <i style={{ width: `${Math.min(100, (n / lines.length) * 100)}%` }} />
      </div>
    </div>
  );
}

function NowScreen({ now, pos, dur, onMenu }: { now: ReturnType<typeof useNow>; pos: number; dur: number; onMenu: () => void }): ComponentChildren {
  const it = now.item;
  if (!it)
    return (
      <div class="dj-now empty" onClick={onMenu}>
        <b>Çalan bir şey yok</b>
        <small>Sağ çenenin göbeğine bas ya da buraya tıkla: listeler, kasetler, arama</small>
      </div>
    );
  const pct = dur ? Math.min(100, (pos / dur) * 100) : 0;
  return (
    <div class="dj-now">
      <div class="dj-now-top">
        <div class="dj-art">{it.cover ? <img src={it.cover} alt="" /> : <Icon name="disc" size={36} />}</div>
        <div class="dj-meta">
          <small>{now.source === "kaset" ? "KASET" : "SPOTIFY"}</small>
          <b>{it.name}</b>
          <span>{it.artists.map((a) => a.name).join(", ")}</span>
          {it.album?.name ? <em>{it.album.name}</em> : null}
        </div>
      </div>
      <div class="dj-wave">
        <Spectrum bars={40} height={34} segs={8} class="dj-spec" />
      </div>
      <div class="dj-prog" onClick={(e) => {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        if (dur) seek(((e.clientX - r.left) / r.width) * dur);
      }}>
        <i style={{ width: `${pct}%` }} />
        <span class="dj-ph" style={{ left: `${pct}%` }} />
      </div>
      <div class="dj-times">
        <span>{fmtTime(pos)}</span>
        <span>−{fmtTime(Math.max(0, dur - pos))}</span>
      </div>
    </div>
  );
}
