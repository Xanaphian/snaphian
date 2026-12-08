// Standart görünümün özel arka planı ve renkleri (Spicetify tarzı). Arka plan .app'in en altında
// durur; paneller yarı saydam olur ve istenirse arkalarını buzlu cam gibi bulanıklaştırır.
import { useEffect, useState } from "preact/hooks";
import { useStore } from "../lib/store";
import { settings } from "../lib/settings";
import { useNow } from "../lib/player";
import { coverColor, inkFor, loadStdBg, stdBgFile } from "../lib/stdBg";

/** Kapaktan renk alınamazsa ve varsayılan vurgu */
const SPOTIFY_GREEN = "#1ed760";

export function StdBackground() {
  const st = useStore(settings, (s) => ({ bg: s.stdBg, blur: s.stdBgBlur, dim: s.stdBgDim, alpha: s.stdPanelAlpha, glass: s.stdGlass, accent: s.stdAccent, eco: s.perf === "eco" }));
  const file = useStore(stdBgFile, (s) => s.file);
  const cover = useNow().item?.cover ?? "";
  const [coverAcc, setCoverAcc] = useState<string | null>(null);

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
  const on = !!src;
  const accent = st.accent === "cover" ? coverAcc ?? SPOTIFY_GREEN : st.accent || SPOTIFY_GREEN;

  // Renkler ve panel saydamlığı köke yazılır: menüler, kaydırıcılar, tuşlar da aynı vurguyu kullanır.
  useEffect(() => {
    const root = document.documentElement;
    // --accent'ı doğrudan yazmayız: tema/palet değişince applyVars onu siler. standart.css okur.
    root.style.setProperty("--std-accent", accent);
    root.style.setProperty("--std-accent-ink", inkFor(accent));
    root.style.setProperty("--std-panel-a", String(on ? st.alpha / 100 : 1));
    root.classList.toggle("std-bg", on);
    root.classList.toggle("std-glass", on && st.glass && !st.eco);
    return () => {
      for (const k of ["--std-accent", "--std-accent-ink", "--std-panel-a"]) root.style.removeProperty(k);
      root.classList.remove("std-bg", "std-glass");
    };
  }, [accent, on, st.alpha, st.glass, st.eco]);

  if (!on) return null;
  const blur = st.blur;
  const media = { filter: blur ? `blur(${blur}px)` : undefined, transform: blur ? `scale(${1 + Math.min(blur, 40) / 160})` : undefined };
  return (
    <div class="std-backdrop" aria-hidden="true">
      {st.bg === "image" && file?.kind === "video" ? (
        <video key={src} class="std-bg-media" src={src} style={media} autoplay muted loop playsInline />
      ) : (
        <img key={src} class="std-bg-media" src={src} style={media} alt="" draggable={false} />
      )}
      <div class="std-bg-dim" style={{ background: `rgba(0,0,0,${st.dim / 100})` }} />
    </div>
  );
}
