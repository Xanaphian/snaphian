// DJ görünümü: iki çeneli, mikserli, pedli bir kontrolcü. Ortadaki ekranda uygulamanın kendi
// ekranları (çalan şarkı, kitaplık, arama, efektler, mikser) görünür. Tek, sabit bir görünüm.
//
// Her kontrolün tek bir işi var (aynı işi yapan iki tuş yok). Kabaca:
// SOL DECK   çalma: çene sarar, CUE başa, PLAY çal, döngüler, fren, hafızalar, hazır karışımlar
// SAĞ DECK   ekran ve şarkı seçimi: çene ekranda gezer, CUE/PLAY önceki/sonraki, kayıt (indir),
//            varsayılan, tap tempo, yankı dondurma, hazır karışımlar
// MİKSER     kazanç, EQ ve kesiciler, filtre/rezonans, sürüş, oda, genişlik, gate, flanger, yankı,
//            ses efekti seçimi; crossfader balans
import { useEffect, useRef, useState } from "preact/hooks";
import { useStore } from "../lib/store";
import { cycleRepeat, next, player, positionNow, prev, seek, setLiked, setVolume, startRadio, toggleShuffle, togglePlay, useNow } from "../lib/player";
import { go, toast, ui } from "../lib/ui";
import { enterMini } from "../lib/window";
import { DJ_NEUTRAL, MACROS, djfx, resetDj, setDj, setMacro, type DjParams } from "../lib/djfx";
import { soloist } from "../lib/soloist";
import { settings, setSetting, type FxMode } from "../lib/settings";
import { importSearch, kaset, setFx, setFx16d } from "../lib/kaset";
import { closeB, deckB, mixGains, setBaseVol, setBassCut, setMix, setRateB } from "../lib/deckB";
import { idFromUri } from "../lib/spotify";
import { fmtTime } from "../lib/format";
import { Spectrum } from "../components/Visualizer";
import { useTicker } from "../components/Hifi";
import { Icon } from "../components/Icon";
import { FX_LIST } from "./WheelExtras";
import type { Track } from "../lib/types";
import { Btn, Fader, H, Jog, Knob, W, djUi, osd, setExplain, useOsd } from "./dj/parts";
import { Screen, TABS, type LibPlace, type Row, type Tab } from "./dj/Screen";
import body from "../assets/dj/body.webp";
import capCh from "../assets/dj/cap-ch.webp";
import capTempo from "../assets/dj/cap-tempo.webp";
import capXf from "../assets/dj/cap-xf.webp";
import { dragWindow, startClickThrough } from "../lib/clickThrough";
import { invoke, isTauri } from "../lib/tauri";
import { revState, startRev, startRevTracking, stopRev, stopRevTracking } from "../lib/reverse";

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
  { fx: "off", label: "EFEKTSİZ" },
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
  { label: "YANKI 1/4", p: { echo: 0.55, echoMs: 250 } },
  { label: "YANKI 1/2", p: { echo: 0.55, echoMs: 500 } },
  { label: "FLANGER", p: { flanger: 0.7 } },
  { label: "BİT EZİCİ", p: { crush: 0.6 } },
  { label: "GATE 1/8", p: { gate: 0.85, gateMs: 125 } },
  { label: "BOĞUK", p: { filter: -0.65 } },
  { label: "İNCE", p: { filter: 0.6 } },
  { label: "BAS KES", p: { lo: -30 } },
];
const CUE_KEY = "naphian.djCues";
const MEM_KEY = "naphian.djMem";
function readJson<T>(key: string, def: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? def;
  } catch {
    return def;
  }
}
function writeJson(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {}
}
const pctS = (v: number) => `%${Math.round(v * 100)}`;
const dbV = (db: number) => (db + 30) / 39; // -30..+9 dB → 0..1
const vDb = (v: number) => {
  const db = v * 39 - 30;
  return Math.abs(db) < 1.2 ? 0 : Math.round(db * 2) / 2;
};
const dbShow = (v: number) => {
  const db = vDb(v);
  return db <= -29 ? "KESİK" : `${db > 0 ? "+" : ""}${db} dB`;
};
const snap = (f: number) => (Math.abs(f) < 0.04 ? 0 : f);
const filterShow = (v: number) => {
  const f = snap(v * 2 - 1);
  return f === 0 ? "KAPALI" : f < 0 ? `BOĞUK %${Math.round(-f * 100)}` : `İNCE %${Math.round(f * 100)}`;
};
const DEF_JOG = 12,
  DEF_STEP = 24;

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

export function DjView() {
  const scale = useFit();
  const now = useNow();
  const settingsVol = useStore(settings, (s) => s.volume);
  const rmx = useStore(deckB, (s) => ({ on: s.on, mix: s.mix, base: s.baseVol, has: !!s.track }));
  // remiks açıkken ses düğmeleri iki şarkının ortak düzeyini ayarlar
  const vol = rmx.on ? rmx.base : settingsVol;
  const setVol = (v: number) => (deckB.get().on ? setBaseVol(v) : setVolume(v));
  const fx = useStore(settings, (s) => ({ mode: s.fxMode, amount: s.fxAmount, d16: s.fx16d }));
  // kaset çalarken karışık ve tekrar kasetin kendi ayarlarıdır
  const isK = now.source === "kaset";
  const spMode = useStore(soloist, (s) => ({ shuffle: s.shuffle, repeat: s.repeat as string }));
  const kMode = useStore(settings, (s) => ({ shuffle: s.kasetShuffle, repeat: s.kasetRepeat === "all" ? "context" : s.kasetRepeat === "one" ? "track" : "off" }));
  const { shuffle, repeat } = isK ? kMode : spMode;
  const sleepOn = useStore(player, (s) => s.sleepAt !== null || s.sleepEndOfTrack);
  const liked = useStore(player, (s) => !!(now.item && s.liked[now.item.uri]));
  const dj = useStore(djfx, (s) => s);
  const explain = useStore(djUi, (s) => s.explain);
  const motion = useStore(settings, (s) => s.motion && s.perf !== "eco");
  const msg = useOsd();
  const [booting, setBooting] = useState(true);
  const [tab, setTabRaw] = useState<Tab>("now");
  const [place, setPlaceRaw] = useState<LibPlace>({ k: "home" });
  const [sel, setSel] = useState(0);
  const [big, setBig] = useState(false);
  const rows = useRef<Row[]>([]);
  const [scrub, setScrub] = useState<number | null>(null);
  const [jogSec, setJogSec] = useState(DEF_JOG);
  const [listStep, setListStep] = useState(DEF_STEP);
  const [padMode, setPadMode] = useState<{ l: PadMode; r: PadMode }>({ l: "fx", r: "cue" });
  const [cues, setCues] = useState(() => readJson<Record<string, (number | null)[]>>(CUE_KEY, {}));
  const [mem, setMem] = useState(() => readJson<(null | { dj: typeof dj; fx: FxMode; amount: number; d16: boolean })[]>(MEM_KEY, [null, null]));
  const [loop, setLoop] = useState<{ start: number; len: number } | null>(null);
  const [unmute, setUnmute] = useState(0);
  const [busy, setBusy] = useState("");
  const freeze = useRef<Partial<DjParams> | null>(null);
  const taps = useRef<number[]>([]);
  const beatStash = useRef<Partial<DjParams> | null>(null);
  const pos = useTicker(() => positionNow(), 250);
  const dur = now.durationMs || 0;
  const rev = useStore(revState, (s) => s);
  const shownPos = rev.posMs ?? scrub ?? pos;
  const pct = dur ? Math.min(1, shownPos / dur) : 0;
  const uri = now.item?.uri ?? "";
  const fxIndex = Math.max(0, FX_LIST.findIndex((f) => f.id === fx.mode));

  const setTab = (t: Tab) => {
    setTabRaw(t);
    setSel(0);
  };
  const setPlace = (p: LibPlace) => {
    setPlaceRaw(p);
    setSel(0);
  };

  useEffect(() => {
    document.documentElement.classList.add("dj-mode");
    const t = setTimeout(() => setBooting(false), motion ? 2200 : 300);
    return () => {
      clearTimeout(t);
      document.documentElement.classList.remove("dj-mode");
      // DJ görünümünden çıkınca mikser nötre dönsün (normal görünümde ses değişmiş kalmasın)
      resetDj();
      closeB();
    };
  }, []);

  // GERİ ÇAL: çalan ses tampona yazılsın (basılı tutunca oradan tersine çalınır)
  useEffect(() => {
    startRevTracking();
    return stopRevTracking;
  }, []);
  const revDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const why = startRev();
    if (why) osd(why);
    else osd("◀ GERİ ÇALIYOR");
  };
  const revUp = () => {
    if (!revState.get().on) return;
    stopRev();
    osd("▶ İLERİ");
  };

  // döngü: sona gelince başına dön
  useEffect(() => {
    if (!loop) return;
    const t = setInterval(() => {
      const p = positionNow();
      if (p >= loop.start + loop.len || p < loop.start - 1500) seek(loop.start);
    }, 40);
    return () => clearInterval(t);
  }, [loop]);
  useEffect(() => setLoop(null), [uri]);

  // ---- ekran gezintisi ----
  const listTab = tab === "lib" || tab === "search" || tab === "remix";
  const move = (d: number) => {
    if (listTab) setSel((s) => Math.max(0, Math.min(rows.current.length - 1, s + d)));
    else {
      const i = TABS.findIndex((t) => t.id === tab);
      setTab(TABS[(i + d + TABS.length) % TABS.length].id);
    }
  };
  const choose = () => {
    if (booting) return;
    if (listTab) rows.current[sel]?.run();
    else setTab(tab === "now" ? "lib" : "now");
  };
  const back = () => {
    if (tab === "lib" && place.k !== "home") setPlace(place.k === "tape" ? { k: "tapes" } : { k: "home" });
    else setTab("now");
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" && (t as HTMLInputElement).type !== "range";
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // açık pencere, menü ya da komut paleti kendi tuşlarını kullansın
      const u = ui.get();
      if (u.dialog || u.palette || u.menu || e.defaultPrevented) return;
      if (e.key === "ArrowDown") (e.preventDefault(), move(1));
      else if (e.key === "ArrowUp") (e.preventDefault(), move(-1));
      else if (e.key === "Enter") (e.preventDefault(), choose());
      else if (e.key === "Escape" || (e.key === "Backspace" && !typing)) (e.preventDefault(), (t as HTMLInputElement).blur?.(), back());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---- sol çene: sarma ----
  const scrubFrom = useRef(0);
  const lastSeek = useRef(0);
  const target = (total: number) => Math.max(0, Math.min(dur - 500, scrubFrom.current + (total / 360) * jogSec * 1000));
  // Çene çevrilirken şarkı sessizce eli izler (sürekli sarma); bırakınca o yerden sürer.
  const scratching = useRef(false);
  const turnL = (_d: number, total: number) => {
    if (!dur) return;
    if (!scratching.current) {
      scratching.current = true;
      scrubFrom.current = positionNow();
    }
    const t = target(total);
    setScrub(t);
    osd(`${total >= 0 ? "▶▶" : "◀◀"} ${fmtTime(t)}`);
    const n = performance.now();
    if (n - lastSeek.current > 250) {
      lastSeek.current = n;
      seek(t);
    }
  };
  const endL = (total: number) => {
    if (!scratching.current) return setScrub(null);
    scratching.current = false;
    if (!dur || !total) return setScrub(null);
    seek(target(total));
    setTimeout(() => setScrub(null), 250);
  };
  /** Fare tekerleği: her tıkta 1,5 sn sar. */
  const wheelL = (d: number) => {
    if (!dur) return;
    const to = Math.max(0, Math.min(dur - 500, positionNow() + d * 1500));
    seek(to);
    osd(`${d > 0 ? "▶▶" : "◀◀"} ${fmtTime(to)}`);
  };
  // arka plan yok: saydam yerlerdeki tıklama arkadaki pencereye geçer (Çark görünümündeki gibi)
  useEffect(() => {
    // Windows'un pencere kenarlığı ve gölgesi de kalksın (saydam çizgiler), Çark'taki gibi
    if (isTauri) invoke("window_bare", { bare: true }).catch(() => {});
    const stop = startClickThrough();
    return () => {
      stop();
      if (isTauri) invoke("window_bare", { bare: false }).catch(() => {});
    };
  }, []);
  // ---- sağ çene: ekranda gez ----
  const acc = useRef(0);
  const turnR = (d: number) => {
    acc.current += d;
    while (Math.abs(acc.current) >= listStep) {
      const dir = Math.sign(acc.current);
      acc.current -= dir * listStep;
      move(dir);
    }
  };

  // ---- işler ----
  const nudge = (sec: number) => {
    if (!dur) return;
    seek(Math.max(0, Math.min(dur - 500, positionNow() + sec * 1000)));
    osd(`${sec > 0 ? "+" : "−"}${Math.abs(sec)} SN`);
  };
  const toggleLoop = (len: number) => {
    if (loop?.len === len * 1000) {
      setLoop(null);
      return osd("DÖNGÜ KAPALI");
    }
    if (!dur) return;
    // şarkının sonuna taşan döngü başa hiç dönmez, şarkı biterdi: sığacak kadar geri al
    setLoop({ start: Math.max(0, Math.min(positionNow(), dur - len * 1000 - 400)), len: len * 1000 });
    osd(`DÖNGÜ ${len} SN`);
  };
  const toggleLike = () => {
    if (!uri.startsWith("spotify:")) return osd("KASET ŞARKISI BEĞENİLEMEZ");
    setLiked([uri], !liked);
    osd(liked ? "BEĞENİ KALDIRILDI" : "BEĞENİLDİ ♥");
  };
  const radio = () => {
    const it = now.item;
    if (!it || !it.uri.startsWith("spotify:track:")) return osd("RADYO YALNIZ SPOTIFY ŞARKISIYLA");
    const t: Track = { id: idFromUri(it.uri), uri: it.uri, name: it.name, artists: it.artists.map((a) => ({ id: a.uri ? idFromUri(a.uri) : "", name: a.name, uri: a.uri ?? "" })), duration_ms: it.durationMs, type: "track" };
    startRadio(t);
    osd("RADYO: BENZER ŞARKILAR");
  };
  const repeatNext = () => {
    // kapalı → liste → şarkı → kapalı
    osd(repeat === "off" ? "LİSTEYİ TEKRARLA" : repeat === "context" ? "ŞARKIYI TEKRARLA" : "TEKRAR KAPALI");
    cycleRepeat();
  };
  const toggleMute = () => {
    if (vol > 0) {
      setUnmute(vol);
      setVol(0);
      osd("SES KAPALI");
    } else {
      setVol(unmute || 60);
      setUnmute(0);
      osd("SES AÇIK");
    }
  };
  const braking = useRef(false);
  const brake = () => {
    if (braking.current) return; // fren sürerken yeniden basınca kısılmış ses "asıl ses" sanılmasın
    if (!now.playing) return togglePlay();
    braking.current = true;
    const v0 = settings.get().volume;
    const t0 = performance.now();
    osd("FREN");
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 1100);
      setVolume(Math.round(v0 * (1 - k) * (1 - k)));
      if (k < 1) requestAnimationFrame(step);
      else {
        togglePlay();
        setTimeout(() => {
          setVolume(v0);
          braking.current = false;
        }, 350);
      }
    };
    requestAnimationFrame(step);
  };
  const setMode = (d: "l" | "r", m: PadMode) => {
    setPadMode((p) => ({ ...p, [d]: m }));
    osd(`${d === "l" ? "SOL" : "SAĞ"} PEDLER: ${PAD_MODES.find((x) => x.id === m)!.label}`);
  };
  const cycleMode = (d: "l" | "r", dir: number) => {
    const i = PAD_MODES.findIndex((m) => m.id === padMode[d]);
    setMode(d, PAD_MODES[(i + dir + PAD_MODES.length) % PAD_MODES.length].id);
  };
  const pickFx = (i: number) => {
    const f = FX_LIST[i];
    setFx(f.id);
    osd(`EFEKT: ${f.label.toLocaleUpperCase("tr-TR")}`);
  };
  const toggleDj = (k: "echo" | "flanger" | "crush" | "reverb" | "gate", on: number, name: string) => {
    const v = djfx.get().p[k] > 0 ? 0 : on;
    setDj({ [k]: v });
    osd(`${name} ${v ? "AÇIK" : "KAPALI"}`);
  };
  const kill = (k: "lo" | "mid" | "hi") => {
    const on = djfx.get().p[k] > -29;
    setDj({ [k]: on ? -30 : 0 });
    osd(`${k === "lo" ? "BAS" : k === "mid" ? "ORTA" : "TİZ"} ${on ? "KESİK" : "AÇIK"}`);
  };
  const toggleBeat = () => {
    const p = djfx.get().p;
    if (p.echo > 0 || p.flanger > 0 || p.crush > 0 || p.gate > 0) {
      beatStash.current = { echo: p.echo, flanger: p.flanger, crush: p.crush, gate: p.gate };
      setDj({ echo: 0, flanger: 0, crush: 0, gate: 0 });
      osd("BEAT FX KAPALI");
    } else {
      setDj(beatStash.current ?? { echo: 0.5 });
      osd("BEAT FX AÇIK");
    }
  };
  const memory = (i: number) => {
    const m = mem[i];
    if (m) {
      djfx.set({ p: { ...m.dj.p }, macro: { ...m.dj.macro } });
      setFx(m.fx, m.amount);
      if (settings.get().fx16d !== m.d16) setFx16d(m.d16);
      osd(`HAFIZA ${i + 1} GERİ GELDİ`);
    } else {
      const s = settings.get();
      const nm = [...mem];
      nm[i] = { dj: djfx.get(), fx: s.fxMode, amount: s.fxAmount, d16: s.fx16d };
      setMem(nm);
      writeJson(MEM_KEY, nm);
      osd(`HAFIZA ${i + 1} KAYDEDİLDİ`);
    }
  };
  const clearMemory = (i: number) => {
    const nm = [...mem];
    nm[i] = null;
    setMem(nm);
    writeJson(MEM_KEY, nm);
    osd(`HAFIZA ${i + 1} SİLİNDİ`);
  };
  const surprise = () => {
    const pool = [...MACROS].sort(() => Math.random() - 0.5);
    const pick = pool.slice(0, 1 + Math.floor(Math.random() * 2));
    const macro: Record<string, number> = {};
    for (const m of pick) macro[m.id] = 0.55 + Math.random() * 0.45;
    djfx.set({ macro });
    osd(`SÜRPRİZ: ${pick.map((m) => m.label).join(" + ")}`);
  };
  const tap = () => {
    const t = performance.now();
    taps.current = [...taps.current.filter((x) => t - x < 2500), t].slice(-6);
    if (taps.current.length < 2) return osd("TAP: TEMPOYA GÖRE BAS");
    const gaps = taps.current.slice(1).map((x, i) => x - taps.current[i]);
    const beat = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    setDj({ echoMs: Math.round(beat / 2), gateMs: Math.round(beat / 4) });
    osd(`TEMPO ${Math.round(60000 / beat)} BPM · YANKI 1/8 · GATE 1/16`);
  };
  const toggleFreeze = () => {
    if (freeze.current) {
      setDj(freeze.current);
      freeze.current = null;
      osd("YANKI DONDURMA KAPALI");
    } else {
      const p = djfx.get().p;
      freeze.current = { echo: p.echo, echoFb: p.echoFb };
      setDj({ echo: 0.85, echoFb: 1 });
      osd("YANKI DONDURULDU");
    }
  };
  const defaults = () => {
    resetDj();
    setFx("off");
    if (settings.get().fx16d) setFx16d(false);
    setLoop(null);
    freeze.current = null;
    setPadMode({ l: "fx", r: "cue" });
    setJogSec(DEF_JOG);
    setListStep(DEF_STEP);
    setMix(0.5);
    setRateB(1);
    setBassCut(false);
    osd("HER ŞEY VARSAYILANA DÖNDÜ");
  };
  const download = async () => {
    if (busy) return;
    const stage = (st: string, p: number) => setBusy(st === "mp3" ? `MP3 %${Math.round(p * 100)}` : st.toLocaleUpperCase("tr-TR"));
    try {
      const { renderCurrentKaset, renderKaset } = await import("../lib/djRender");
      let path: string | null;
      const B = deckB.get();
      const remix = B.on && B.track && B.link ? { track: B.track, link: B.link, rate: B.rate, gainA: mixGains(B.mix).a, gainB: mixGains(B.mix).b, bassCut: B.bassCut } : undefined;
      if (now.source === "kaset" && kaset.get().current) {
        path = remix ? await renderKaset(kaset.get().current!, stage, remix) : await renderCurrentKaset(stage);
      } else {
        // Spotify akışı kopya korumalı (DRM), kaydedilemez. Aynı şarkıyı adıyla YouTube'da bulup
        // Kasetler'e indiriyoruz; efektli hali o dosyadan işleniyor.
        const it = now.item;
        if (!it) return osd("ÇALAN ŞARKI YOK");
        const q = `${it.artists.map((a) => a.name).join(", ")} - ${it.name}`;
        setBusy("YOUTUBE'DA ARANIYOR");
        osd("YOUTUBE'DAN KASETE İNDİRİLİYOR");
        const t = await importSearch(q);
        if (!t) throw new Error("YouTube'da bu şarkı bulunamadı");
        toast(`"${t.title}" Kasetler'e eklendi. Şimdi efektli hali kaydediliyor.`, "info", undefined, 5000);
        path = await renderKaset(t, stage, remix);
      }
      if (path) toast(`Kaydedildi: ${path}`, "ok", undefined, 6000);
    } catch (e) {
      toast(`Kaydedilemedi: ${e}`, "error");
    } finally {
      setBusy("");
    }
  };
  const padInfo = (mode: PadMode, n: number): { on: boolean; title: string; run: () => void; clear?: () => void } => {
    switch (mode) {
      case "fx": {
        const p = PAD_FX[n];
        const on = p.d16 ? fx.d16 : p.fx === "off" ? fx.mode === "off" && !fx.d16 : fx.mode === p.fx;
        return {
          on,
          title: p.label,
          run: () => {
            if (p.d16) {
              setFx16d(!settings.get().fx16d);
              osd(settings.get().fx16d ? "16D AÇIK" : "16D KAPALI");
            } else if (p.fx === "off") {
              setFx("off");
              if (settings.get().fx16d) setFx16d(false);
              osd("EFEKTSİZ");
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
        const cur = dj.p;
        const on = (Object.keys(b.p) as (keyof DjParams)[]).every((k) => cur[k] === b.p[k]);
        return {
          on,
          title: b.label,
          run: () => {
            if (on) {
              const off: Partial<DjParams> = {};
              for (const k of Object.keys(b.p) as (keyof DjParams)[]) if (k !== "echoMs" && k !== "gateMs") (off as Record<string, number>)[k] = DJ_NEUTRAL[k];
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
          const c = { ...readJson<Record<string, (number | null)[]>>(CUE_KEY, {}) };
          const arr = [...(c[uri] ?? Array(8).fill(null))];
          arr[n] = v;
          delete c[uri];
          if (arr.some((x) => x !== null)) c[uri] = arr;
          const keys = Object.keys(c);
          for (const k of keys.slice(0, Math.max(0, keys.length - 200))) delete c[k];
          writeJson(CUE_KEY, c);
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
  const macroKnob = (id: string, x: number, y: number, r: number, tipSide?: "below" | "above" | "left" | "right") => {
    const m = MACROS.find((k) => k.id === id)!;
    return <Knob x={x} y={y} r={r} label={m.label} value={dj.macro[id] ?? 0} onChange={(v) => setMacro(id, v)} show={(v) => (v < 0.01 ? "KAPALI" : pctS(v))} tipSide={tipSide} />;
  };
  const p = dj.p;

  return (
    <div class={`dj-app ${explain ? "explain" : ""} ${rev.on ? "reversing" : ""}`}>
      <div class="dj-stage" style={{ width: `${W * scale}px`, height: `${H * scale}px` }}>
        <div class="dj-dev" style={{ width: `${W}px`, height: `${H}px`, transform: `scale(${scale})` }}>
          <img class="dj-body" src={body} alt="" draggable={false} onPointerDown={dragWindow} title="Sürükleyerek pencereyi taşı" />
          {/* üst tuşlar: ekran kulesinin iki yanında, cihazın üstündeki boşlukta */}
          <div class="dj-top dj-top-l" onPointerDown={(e) => e.target === e.currentTarget && dragWindow(e)}>
            <button class={`dj-tkey ${explain ? "on" : ""}`} onClick={() => setExplain(!explain)} title="Her tuşun altında ne işe yaradığını yaz">
              <Icon name="lyrics" size={13} /> Açıklama {explain ? "açık" : ""}
            </button>
            <button class="dj-tkey" onClick={defaults} title="Bütün efektleri ve ayarları ilk haline döndür">
              <Icon name="refresh" size={13} /> Varsayılan
            </button>
            <button class="dj-tkey" onClick={download} title="Çalan şarkıyı şu anki efektleriyle MP3 olarak kaydet (Spotify şarkısı önce YouTube üzerinden Kasetlere iner)">
              <Icon name="folder" size={13} /> {busy || "İndir"}
            </button>
            <button class={`dj-tkey ${rmx.on ? "on" : ""}`} onClick={() => setTab("remix")} title="Remiks: çalan şarkının üstüne ikinci bir şarkı çal (B deck)">
              <Icon name="shuffle" size={13} /> Remiks
            </button>
              </div>
          <div class="dj-top dj-top-r" onPointerDown={(e) => e.target === e.currentTarget && dragWindow(e)}>
            <span class="dj-brand">NAPHIAN · DJ</span>
            <button class="dj-tkey" onClick={() => setSetting("wheelMode", true)} title="Çark (MP3) görünümüne geç">
              <Icon name="disc" size={13} /> Çark
            </button>
            <button class="dj-tkey" onClick={() => setSetting("djMode", false)} title="Normal görünüme dön">
              <Icon name="panel" size={13} /> Normal
            </button>
          </div>

          {/* VU ışıkları müziğe göre */}
          <div class="dj-vu" style={{ left: "581px", top: "268px", width: "58px", height: "120px" }}>
            {now.playing ? <Spectrum bars={2} height={120} segs={10} class="dj-vu-c" /> : null}
          </div>
          <div class="dj-vu" style={{ left: "581px", top: "478px", width: "58px", height: "96px" }}>
            {now.playing ? <Spectrum bars={2} height={96} segs={8} class="dj-vu-c" /> : null}
          </div>

          {/* ================= SOL DECK: çalma ================= */}
          <Jog side="l" spin={(now.playing || rev.on) && motion} cover={now.item?.cover} onTurn={turnL} onEnd={endL} onCap={togglePlay} onWheel={wheelL} title="Sol çene: elle çevir, şarkı ileri-geri sarılır · bırakınca oradan sürer · göbek: çal/duraklat" tip="SAR · göbek: ÇAL" />
          <Btn x={62} y={549} r={27} cls="cue" title="CUE: şarkının başına dön" tip="BAŞA DÖN" tipSide="inside" onClick={() => (seek(0), osd("CUE · BAŞA"))} />
          <Btn x={62} y={622} r={27} cls="play" on={now.playing} title="PLAY: çal / duraklat" tip="ÇAL/DUR" tipSide="inside" onClick={togglePlay} />
          <Fader x={398} y={462} len={171} value={pct} cap={capTempo} capW={28.5} capH={32.5} title="Şarkıda konum: sürükleyerek atla" tip="KONUM" tipSide="left" onChange={(v) => dur && (setScrub(v * dur), osd(fmtTime(v * dur)))} onEnd={(v) => (dur && seek(v * dur), setTimeout(() => setScrub(null), 250))} />
          <button
            class={`dj-rev ${rev.on ? "on" : ""}`}
            style={{ left: "186px", top: "154px", width: "62px", height: "18px" }}
            title="GERİ ÇAL: basılı tuttuğun sürece şarkı tersine çalar (plağı geri çevirmek gibi) · bırakınca oradan ileri sürer"
            aria-label="Geri çal (basılı tut)"
            onPointerDown={revDown}
            onPointerUp={revUp}
            onPointerCancel={revUp}
            onLostPointerCapture={revUp}
            onContextMenu={(e) => e.preventDefault()}
            tabIndex={-1}
          >
            <span class="dj-rev-led" />◀ GERİ
          </button>
          {explain ? (
            <span class="dj-tip dj-tip-below" style={{ left: "217px", top: "174px" }}>
              BASILI TUT: TERSİNE ÇAL
            </span>
          ) : null}
          <Btn x={399} y={390} r={9} title="İleri 2 sn" tip="+2 SN" tipSide="left" onClick={() => nudge(2)} />
          <Btn x={399} y={425} r={9} title="Geri 2 sn" tip="−2 SN" tipSide="left" onClick={() => nudge(-2)} />
          {macroKnob("uzak", 139, 102, 13)}
          {macroKnob("yukselis", 194, 102, 13)}
          {macroKnob("sualti", 246, 102, 13)}
          {macroKnob("telefon", 301, 102, 13)}
          {macroKnob("ruya", 404, 164, 12, "left")}
          <Knob x={374} y={247} r={12} label="ÇENE HIZI" value={(jogSec - 4) / 26} def={(DEF_JOG - 4) / 26} onChange={(v) => setJogSec(Math.round(4 + v * 26))} show={(v) => `1 TUR = ${Math.round(4 + v * 26)} SN`} tipSide="left" />
          <Btn x={42} y={163} r={14} cls="amber" title="Kitaplık" tip="KİTAPLIK" onClick={() => setTab("lib")} />
          <Btn x={86} y={163} r={14} cls="amber" title="Ekranda geri" tip="GERİ" onClick={back} />
          <Btn x={131} y={163} r={10} cls="ring" on={liked} title="Şarkıyı beğen / beğenmekten vazgeç" tip="BEĞEN" onClick={toggleLike} />
          <Btn x={295} y={163} r={9} on={loop?.len === 2000} title="2 saniyelik döngü (yeniden bas: kapat)" tip="DÖNGÜ 2" onClick={() => toggleLoop(2)} />
          <Btn x={325} y={163} r={9} on={loop?.len === 4000} title="4 saniyelik döngü (yeniden bas: kapat)" tip="DÖNGÜ 4" onClick={() => toggleLoop(4)} />
          <Btn x={355} y={163} r={9} on={loop?.len === 8000} title="8 saniyelik döngü (yeniden bas: kapat)" tip="DÖNGÜ 8" onClick={() => toggleLoop(8)} />
          <Btn x={42} y={214} w={20} h={12} cls="orange" on={!!mem[0]} title="Hafıza 1: boşsa şu anki efektleri kaydeder, doluysa geri getirir (sağ tık: sil)" tip="HAFIZA 1" onClick={() => memory(0)} onContext={() => clearMemory(0)} />
          <Btn x={83} y={214} w={20} h={12} cls="orange" on={!!mem[1]} title="Hafıza 2: boşsa şu anki efektleri kaydeder, doluysa geri getirir (sağ tık: sil)" tip="HAFIZA 2" onClick={() => memory(1)} onContext={() => clearMemory(1)} />
          <Btn x={402} y={214} w={20} h={12} cls="cyan" on={explain} title="Açıklayıcı mod: tuşların altında ne işe yaradıkları yazar" tip="AÇIKLAMA" tipSide="left" onClick={() => setExplain(!explain)} />
          <Btn x={42} y={255} r={11} on={vol === 0} title="Sesi kapat / aç" tip="SESSİZ" onClick={toggleMute} />
          <Btn x={42} y={316} w={20} h={12} cls="red" title="Fren: plak gibi yavaşça durdur" tip="FREN" onClick={brake} />
          <Btn x={390} y={300} w={14} h={14} cls="cyan" on={p.gate > 0} title="Gate: sesi tempoda kesik kesik yapar" tip="GATE" tipSide="above" onClick={() => toggleDj("gate", 0.8, "GATE")} />
          <Btn x={413} y={300} w={14} h={14} cls="amber" title="Sürpriz: rastgele bir hazır karışım dene" tip="SÜRPRİZ" tipSide="right" onClick={surprise} />
          <Btn x={40} y={415} w={26} h={14} title="Sol pedler: önceki mod" tip="◀ MOD" tipSide="right" onClick={() => cycleMode("l", -1)} />
          <Btn x={50} y={455} w={26} h={14} title="Sol pedler: sonraki mod" tip="MOD ▶" tipSide="right" onClick={() => cycleMode("l", 1)} />

          {/* ================= SAĞ DECK: ekran ve şarkı ================= */}
          <Jog side="r" spin={now.playing && motion} cover={now.item?.cover} onTurn={turnR} onCap={choose} onWheel={(d) => turnR(d * listStep)} title="Sağ çene: ekranda gez (listede satır, diğer sekmelerde sekme) · göbek: seç" tip="EKRANDA GEZ · göbek: SEÇ" />
          <Btn x={838} y={549} r={27} cls="cue" title="CUE: önceki şarkı" tip="ÖNCEKİ" tipSide="inside" onClick={() => (prev(), osd("◀◀ ÖNCEKİ"))} />
          <Btn x={838} y={622} r={27} cls="play" title="PLAY: sonraki şarkı" tip="SONRAKİ" tipSide="inside" onClick={() => (next(), osd("SONRAKİ ▶▶"))} />
          <Fader
            x={1173.5}
            y={462}
            len={171}
            value={rows.current.length > 1 && listTab ? 1 - sel / (rows.current.length - 1) : 1}
            cap={capTempo}
            capW={28.5}
            capH={32.5}
            title="Listede hızlı gez"
            tip="LİSTE"
            tipSide="left"
            onChange={(v) => listTab && rows.current.length > 1 && setSel(Math.round((1 - v) * (rows.current.length - 1)))}
          />
          <Btn x={1175} y={390} r={9} title="İleri 10 sn" tip="+10 SN" tipSide="left" onClick={() => nudge(10)} />
          <Btn x={1175} y={425} r={9} title="Geri 10 sn" tip="−10 SN" tipSide="left" onClick={() => nudge(-10)} />
          {macroKnob("stadyum", 919, 100, 13)}
          {macroKnob("robot", 974, 100, 13)}
          {macroKnob("bas", 1026, 100, 13)}
          {macroKnob("uzay", 1180, 163, 12, "left")}
          <Knob x={1150} y={247} r={12} label="LİSTE HIZI" value={(40 - listStep) / 30} def={(40 - DEF_STEP) / 30} onChange={(v) => setListStep(Math.round(40 - v * 30))} show={(v) => (v > 0.66 ? "HIZLI" : v > 0.33 ? "ORTA" : "YAVAŞ")} tipSide="left" />
          <Btn x={820} y={163} r={14} cls="amber" title="Çalan şarkı ekranı" tip="ÇALIYOR" onClick={() => setTab("now")} />
          <Btn x={862} y={163} r={14} cls="amber" title="Ara" tip="ARA" onClick={() => setTab("search")} />
          <Btn x={909} y={163} r={10} cls="ring" title="Radyo: bu şarkıya benzer şarkılarla sıra kur" tip="RADYO" onClick={radio} />
          <Btn x={1071} y={163} r={9} on={shuffle} title="Karışık çal" tip="KARIŞIK" onClick={() => (osd(shuffle ? "KARIŞIK KAPALI" : "KARIŞIK AÇIK"), toggleShuffle())} />
          <Btn x={1101} y={163} r={9} on={repeat !== "off"} title="Tekrar: kapalı / liste / şarkı" tip="TEKRAR" onClick={repeatNext} />
          <Btn x={1132} y={163} r={9} on={sleepOn} title="Uyku zamanlayıcısı" tip="UYKU" onClick={() => ui.set({ dialog: { kind: "sleep" } })} />
          <Btn x={1134} y={91} w={28} h={26} title="Mini oynatıcı" tip="MİNİ" tipSide="left" onClick={() => enterMini()} />
          <Btn x={1180} y={99} r={11} title="Ayarlar (normal görünümde açılır)" tip="AYARLAR" onClick={() => (setSetting("djMode", false), go({ page: "settings", tab: "gorunum" }))} />
          <Btn x={819} y={214} w={20} h={12} cls="orange" on={tab === "fx"} title="Efekt sekmesi" tip="EFEKTLER" onClick={() => setTab("fx")} />
          <Btn x={860} y={214} w={20} h={12} cls="orange" on={tab === "mix"} title="Mikser sekmesi" tip="MİKSER" onClick={() => setTab("mix")} />
          <Btn x={1179} y={214} w={20} h={12} cls="cyan" on={big} title="Ekranı büyüt / küçült" tip="BÜYÜT" tipSide="left" onClick={() => setBig(!big)} />
          <Btn x={819} y={255} r={11} on={!!busy} title="Bu haliyle indir: çalan şarkıyı efektleriyle MP3 kaydet (Spotify şarkısı önce YouTube üzerinden Kasetlere iner)" tip="İNDİR" onClick={download} />
          <Btn x={819} y={316} w={20} h={12} cls="red" title="Varsayılan: bütün efektleri ve ayarları ilk haline döndür" tip="VARSAYILAN" onClick={defaults} />
          <Btn x={1167} y={300} w={14} h={14} cls="cyan" on={!!freeze.current} title="Yankıyı dondur: son duyulanı sonsuz yankıda tut" tip="DONDUR" tipSide="above" onClick={toggleFreeze} />
          <Btn x={1190} y={300} w={14} h={14} cls="amber" title="Tap tempo: şarkının vuruşuna göre birkaç kez bas; yankı ve gate tempoya oturur" tip="TAP" tipSide="right" onClick={tap} />
          <Btn x={816} y={415} w={26} h={14} title="Sağ pedler: önceki mod" tip="◀ MOD" tipSide="right" onClick={() => cycleMode("r", -1)} />
          <Btn x={826} y={455} w={26} h={14} title="Sağ pedler: sonraki mod" tip="MOD ▶" tipSide="right" onClick={() => cycleMode("r", 1)} />

          {/* ================= pedler (iki deck) ================= */}
          {(["l", "r"] as const).map((d) => (
            <>
              {PAD_MODES.map((m, i) => (
                <Btn key={`${d}m${i}`} x={PAD_X[d][i]} y={531} w={42} h={13} cls={`pmode m${i}`} on={padMode[d] === m.id} title={`Ped modu: ${m.label}`} tip={m.label} tipSide="above" onClick={() => setMode(d, m.id)} />
              ))}
              {[0, 1, 2, 3, 4, 5, 6, 7].map((n) => {
                const pad = padInfo(padMode[d], n);
                return <Btn key={`${d}p${n}`} x={PAD_X[d][n % 4]} y={PAD_Y[n < 4 ? 0 : 1]} w={44} h={44} cls={`pad p${n}`} on={pad.on} title={`${PAD_MODES.find((m) => m.id === padMode[d])!.label} ${n + 1}: ${pad.title}`} tip={padMode[d] === "cue" ? (pad.on ? "CUE " + (n + 1) : "boş") : padMode[d] === "jump" ? `${n}/8` : pad.title} tipSide="inside" onClick={pad.run} onContext={pad.clear} />;
              })}
            </>
          ))}

          {/* ================= MİKSER ================= */}
          <Btn x={471} y={234} w={28} h={12} on={fx.d16} title="16D: ses kafanın etrafında döner" tip="16D" onClick={() => (setFx16d(!settings.get().fx16d), osd(settings.get().fx16d ? "16D AÇIK" : "16D KAPALI"))} />
          <Knob x={546} y={232} r={12} label="KAZANÇ" value={(p.gain + 12) / 24} def={0.5} onChange={(v) => setDj({ gain: Math.abs(v - 0.5) < 0.02 ? 0 : Math.round((v * 24 - 12) * 2) / 2 })} show={(v) => `${v * 24 - 12 > 0 ? "+" : ""}${(Math.round((v * 24 - 12) * 2) / 2).toFixed(1)} dB`} tipSide="above" />
          <Knob x={610} y={232} r={13} label="ODA BOYU" value={p.room} def={DJ_NEUTRAL.room} onChange={(v) => setDj({ room: v })} tipSide="above" />
          <Knob x={672} y={232} r={12} label="EFEKT ETKİSİ" value={fx.amount} def={0.55} onChange={(v) => setFx(settings.get().fxMode, v)} tipSide="above" />
          <Knob x={546} y={274} r={14} label="TİZ" value={dbV(p.hi)} def={dbV(0)} onChange={(v) => setDj({ hi: vDb(v) })} show={dbShow} />
          <Knob x={546} y={320} r={14} label="ORTA" value={dbV(p.mid)} def={dbV(0)} onChange={(v) => setDj({ mid: vDb(v) })} show={dbShow} />
          <Knob x={546} y={362} r={14} label="BAS" value={dbV(p.lo)} def={dbV(0)} onChange={(v) => setDj({ lo: vDb(v) })} show={dbShow} />
          <Knob x={546} y={410} r={17} label="FİLTRE" value={(p.filter + 1) / 2} def={0.5} onChange={(v) => setDj({ filter: snap(v * 2 - 1) })} show={filterShow} />
          <Knob x={673} y={274} r={14} label="SÜRÜŞ" value={p.drive} onChange={(v) => setDj({ drive: v })} />
          <Knob x={673} y={320} r={14} label="ODA" value={p.reverb} onChange={(v) => setDj({ reverb: v })} />
          <Knob x={673} y={362} r={14} label="GENİŞLİK" value={p.width / 2} def={0.5} onChange={(v) => setDj({ width: Math.abs(v - 0.5) < 0.02 ? 1 : v * 2 })} show={(v) => (v < 0.02 ? "MONO" : pctS(v * 2))} />
          <Knob x={673} y={410} r={17} label="REZONANS" value={p.res} def={DJ_NEUTRAL.res} onChange={(v) => setDj({ res: v })} />
          <Knob x={471} y={274} r={12} label="SES EFEKTİ" value={fxIndex / (FX_LIST.length - 1)} def={0} steps={FX_LIST.length - 1} onChange={(v) => pickFx(Math.round(v * (FX_LIST.length - 1)))} show={(v) => FX_LIST[Math.round(v * (FX_LIST.length - 1))].label.toLocaleUpperCase("tr-TR")} tipSide="left" />
          <Knob x={471} y={320} r={12} label="GATE" value={p.gate} onChange={(v) => setDj({ gate: v })} tipSide="left" />
          <Knob x={471} y={467} r={12} label="GATE ADIMI" value={(p.gateMs - 40) / 960} def={(DJ_NEUTRAL.gateMs - 40) / 960} onChange={(v) => setDj({ gateMs: Math.round(40 + v * 960) })} show={(v) => `${Math.round(40 + v * 960)} ms`} tipSide="left" />
          <Knob x={471} y={527} r={12} label="FLANGER HIZI" value={p.flRate} def={DJ_NEUTRAL.flRate} onChange={(v) => setDj({ flRate: v })} show={(v) => `${(0.05 + v * 2.5).toFixed(2)} Hz`} tipSide="left" />
          <Knob x={471} y={572} r={12} label="YANKI TEKRARI" value={p.echoFb} def={DJ_NEUTRAL.echoFb} onChange={(v) => setDj({ echoFb: v })} tipSide="left" />
          <Btn x={456} y={397} w={18} h={12} cls="cyan" on={p.echo > 0} title="Yankı aç/kapa" tip="YANKI" tipSide="above" onClick={() => toggleDj("echo", 0.5, "YANKI")} />
          <Btn x={485} y={397} w={18} h={12} cls="cyan" on={p.flanger > 0} title="Flanger aç/kapa" tip="FLANGER" tipSide="above" onClick={() => toggleDj("flanger", 0.6, "FLANGER")} />
          <Btn x={456} y={426} w={18} h={12} cls="cyan" on={p.crush > 0} title="Bit ezici aç/kapa" tip="BİT EZ." onClick={() => toggleDj("crush", 0.5, "BİT EZİCİ")} />
          <Btn x={485} y={426} w={18} h={12} cls="cyan" on={p.reverb > 0} title="Oda aç/kapa" tip="ODA" onClick={() => toggleDj("reverb", 0.45, "ODA")} />
          <Btn x={546} y={451} w={28} h={14} cls="orange" on={p.lo <= -29} title="Bas kesici (kill)" tip="BAS KES" onClick={() => kill("lo")} />
          <Btn x={602} y={451} w={18} h={12} cls="orange" on={p.mid <= -29} title="Orta kesici (kill)" tip="ORTA" onClick={() => kill("mid")} />
          <Btn x={625} y={451} w={18} h={12} cls="orange" on={p.hi <= -29} title="Tiz kesici (kill)" tip="TİZ" onClick={() => kill("hi")} />
          <Btn x={673} y={451} w={28} h={14} cls="orange" title="EQ, filtre ve kazancı sıfırla" tip="EQ SIFIRLA" onClick={() => (setDj({ lo: 0, mid: 0, hi: 0, filter: 0, res: DJ_NEUTRAL.res, gain: 0 }), osd("EQ SIFIRLANDI"))} />
          <Fader x={546} y={490} len={90} value={vol / 100} cap={capCh} capW={32} capH={14.5} title="1. kanal: ses" tip="SES" tipSide="left" onChange={(v) => (setVol(v * 100), osd(`SES ${Math.round(v * 100)}`))} />
          <Fader x={673.5} y={490} len={90} value={p.echo} cap={capCh} capW={32} capH={14.5} title="2. kanal: yankı miktarı" tip="YANKI" tipSide="right" onChange={(v) => (setDj({ echo: v < 0.03 ? 0 : v }), osd(`YANKI ${pctS(v)}`))} />
          <Fader x={563.5} y={628.5} len={92.5} horiz value={rmx.on ? rmx.mix : (p.pan + 1) / 2} cap={capXf} capW={17} capH={36.5} title={rmx.on ? "Crossfader (remiks): solda yalnız A, sağda yalnız B, ortada ikisi" : "Crossfader: balans (sol hoparlör ↔ sağ hoparlör) · ortada ikisi eşit"} tip={rmx.on ? "A ↔ B" : "BALANS"} onChange={(v) => {
            if (deckB.get().on) {
              const m = Math.abs(v - 0.5) < 0.04 ? 0.5 : v;
              setMix(m);
              return osd(m < 0.03 ? "YALNIZ A" : m > 0.97 ? "YALNIZ B" : m === 0.5 ? "A + B" : m < 0.5 ? `A ↔ B · A AĞIR` : `A ↔ B · B AĞIR`);
            } const b = Math.abs(v - 0.5) < 0.05 ? 0 : v * 2 - 1; setDj({ pan: b }); osd(b === 0 ? "BALANS: ORTA" : b < 0 ? `BALANS: SOL ${pctS(-b)}` : `BALANS: SAĞ ${pctS(b)}`); }} />
          {/* BEAT FX sütunu */}
          <Knob x={747} y={231} r={12} label="YANKI SÜRESİ" value={(p.echoMs - 60) / 1440} def={(DJ_NEUTRAL.echoMs - 60) / 1440} onChange={(v) => setDj({ echoMs: Math.round(60 + v * 1440) })} show={(v) => `${Math.round(60 + v * 1440)} ms`} tipSide="right" />
          <Btn x={736} y={282} w={18} h={10} cls="orange" title="Yankı süresi ÷2" tip="YARI" tipSide="above" onClick={() => (setDj({ echoMs: djfx.get().p.echoMs / 2 }), osd(`YANKI ${Math.round(djfx.get().p.echoMs)} ms`))} />
          <Btn x={760} y={282} w={18} h={10} cls="orange" title="Yankı süresi ×2" tip="2 KAT" tipSide="above" onClick={() => (setDj({ echoMs: djfx.get().p.echoMs * 2 }), osd(`YANKI ${Math.round(djfx.get().p.echoMs)} ms`))} />
          <Knob x={747} y={320} r={12} label="FLANGER" value={p.flanger} onChange={(v) => setDj({ flanger: v })} tipSide="right" />
          <Knob x={747} y={365} r={13} label="BİT EZİCİ" value={p.crush} onChange={(v) => setDj({ crush: v })} tipSide="right" />
          <Btn x={736} y={395} w={20} h={10} title="Önceki ses efekti" tip="◀ EF" tipSide="below" onClick={() => pickFx((fxIndex + FX_LIST.length - 1) % FX_LIST.length)} />
          <Btn x={760} y={395} w={20} h={10} title="Sonraki ses efekti" tip="EF ▶" tipSide="below" onClick={() => pickFx((fxIndex + 1) % FX_LIST.length)} />
          {macroKnob("bozuk", 747, 430, 12, "right")}
          {macroKnob("disko", 747, 477, 13, "right")}
          {macroKnob("yeralti", 747, 525, 12, "right")}
          <Btn x={747} y={571} r={13} cls="blue" on={p.echo > 0 || p.flanger > 0 || p.crush > 0 || p.gate > 0} title="BEAT FX aç/kapa (yankı, flanger, bit ezici, gate)" tip="BEAT FX" tipSide="right" onClick={toggleBeat} />

          {/* ---- ekran (en üstte: büyütülünce mikserin üstüne açılır) ---- */}
          <div class={`dj-screen ${big ? "big" : ""}`}>
            <Screen tab={tab} setTab={setTab} place={place} setPlace={setPlace} sel={sel} setSel={setSel} rowsOut={(r) => (rows.current = r)} big={big} setBig={setBig} pos={shownPos} dur={dur} booting={booting} />
            {!booting && msg ? <div class="dj-osd">{msg}</div> : null}
            <span class="dj-glass" />
          </div>
        </div>
      </div>
    </div>
  );
}
