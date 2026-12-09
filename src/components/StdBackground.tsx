// Standart görünümün özel arka planı ve renkleri (Spicetify tarzı). Arka plan .app'in en altında
// durur; paneller yarı saydam olur ve istenirse arkalarını buzlu cam gibi bulanıklaştırır.
// Okunabilirlik ayarları (bölge bölge opaklık, yazı gölgesi, yazı parlaklığı, otomatik kontrast)
// kök öğeye CSS değişkeni olarak yazılır; standart.css bütün paneller, menüler ve pencereler için okur.
import { useEffect, useState } from "preact/hooks";
import { useStore } from "../lib/store";
import { settings } from "../lib/settings";
import { useNow } from "../lib/player";
import { bgLuma, coverColor, inkFor, loadStdBg, stdBgFile } from "../lib/stdBg";

/** Kapaktan renk alınamazsa ve varsayılan vurgu */
const SPOTIFY_GREEN = "#1ed760";
const VARS = ["--std-accent", "--std-accent-ink", "--std-panel-a", "--std-side-a", "--std-deck-a", "--std-pop-a", "--std-shadow"];

/** Parlak arka planda eklenecek karartma: orta parlaklıktan sonra yavaşça artar. */
function autoDim(luma: number | null) {
  if (luma === null) return 0;
  return Math.max(0, Math.min(0.5, (luma - 0.28) * 1.1));
}

export function StdBackground() {
  const st = useStore(settings, (s) => ({
    bg: s.stdBg,
    blur: s.stdBgBlur,
    dim: s.stdBgDim,
    alpha: s.stdPanelAlpha,
    side: s.stdSideAlpha,
    deck: s.stdDeckAlpha,
    pop: s.stdPopAlpha,
    shadow: s.stdTextShadow,
    bright: s.stdTextBright,
    auto: s.stdAutoContrast,
    glass: s.stdGlass,
    accent: s.stdAccent,
    eco: s.perf === "eco",
  }));
  const file = useStore(stdBgFile, (s) => s.file);
  const cover = useNow().item?.cover ?? "";
  const [coverAcc, setCoverAcc] = useState<string | null>(null);
  const [luma, setLuma] = useState<number | null>(null);

  useEffect(() => {
    loadStdBg();
  }, []);

  useEffect(() => {
    if (st.accent !== "cover" || !cover) return setCoverAcc(null);
    let live = true;
    coverColor(cover).then((c) => live && setCoverAcc(c));
    return () => {
      live = false;
    };
  }, [st.accent, cover]);

  const src = st.bg === "cover" ? cover : st.bg === "image" ? file?.url ?? "" : "";
  const kind = st.bg === "image" && file?.kind === "video" ? "video" : "image";
  const on = !!src;
  const accent = st.accent === "cover" ? coverAcc ?? SPOTIFY_GREEN : st.accent || SPOTIFY_GREEN;

  useEffect(() => {
    if (!on || !st.auto) return setLuma(null);
    let live = true;
    bgLuma(src, kind).then((l) => live && setLuma(l));
    return () => {
      live = false;
    };
  }, [src, kind, on, st.auto]);

  // Renkler ve okunabilirlik değerleri köke yazılır: menüler, pencereler, tuşlar da aynı ayarı kullanır.
  // --accent'ı doğrudan yazmayız: tema/palet değişince applyVars onu siler. standart.css okur.
  useEffect(() => {
    const root = document.documentElement;
    const set = (k: string, v: string) => root.style.setProperty(k, v);
    set("--std-accent", accent);
    set("--std-accent-ink", inkFor(accent));
    set("--std-panel-a", String(on ? st.alpha / 100 : 1));
    set("--std-side-a", String(on ? st.side / 100 : 1));
    set("--std-deck-a", String(on ? st.deck / 100 : 1));
    set("--std-pop-a", String(on ? st.pop / 100 : 1));
    set("--std-shadow", String(on ? st.shadow / 100 : 0));
    root.classList.toggle("std-bg", on);
    root.classList.toggle("std-glass", on && st.glass && !st.eco);
    root.classList.toggle("std-bright", on && st.bright);
    root.classList.toggle("std-shadow", on && st.shadow > 0);
    return () => {
      for (const k of VARS) root.style.removeProperty(k);
      root.classList.remove("std-bg", "std-glass", "std-bright", "std-shadow");
    };
  }, [accent, on, st.alpha, st.side, st.deck, st.pop, st.shadow, st.bright, st.glass, st.eco]);

  if (!on) return null;
  const blur = st.blur;
  const media = { filter: blur ? `blur(${blur}px)` : undefined, transform: blur ? `scale(${1 + Math.min(blur, 40) / 160})` : undefined };
  // kullanıcının karartması ile otomatik karartma üst üste: 1 - (1-a)(1-b)
  const dim = 1 - (1 - st.dim / 100) * (1 - (st.auto ? autoDim(luma) : 0));
  return (
    <div class="std-backdrop" aria-hidden="true">
      {kind === "video" ? (
        <video key={src} class="std-bg-media" src={src} style={media} autoplay muted loop playsInline />
      ) : (
        <img key={src} class="std-bg-media" src={src} style={media} alt="" draggable={false} />
      )}
      <div class="std-bg-dim" style={{ background: `rgba(0,0,0,${dim.toFixed(3)})` }} />
    </div>
  );
}
