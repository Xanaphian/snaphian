// Çark cihaz kaplamaları: fırçalanmış metal ve parlak cila, her biri birçok renkte.
// Renkten gövde, çark, orta tuş ve yazı tonları türetilir (CSS değişkeni olarak).
import { luma, mix } from "./rackPalette";

export type WheelFinish = "plain" | "alu" | "gloss";

export const WHEEL_FINISHES: { id: WheelFinish; name: string }[] = [
  { id: "alu", name: "Fırçalanmış metal" },
  { id: "gloss", name: "Parlak cila" },
  { id: "plain", name: "Sade (paletten)" },
];

export const WHEEL_COLORS: { id: string; name: string; hex: string }[] = [
  { id: "gumus", name: "Gümüş", hex: "#cfd2d6" },
  { id: "grafit", name: "Uzay grisi", hex: "#5f636a" },
  { id: "siyah", name: "Siyah", hex: "#141518" },
  { id: "beyaz", name: "Beyaz", hex: "#eeede9" },
  { id: "altin", name: "Altın", hex: "#d9c391" },
  { id: "gul", name: "Gül altın", hex: "#e2b4a5" },
  { id: "mavi", name: "Mavi", hex: "#3f73ad" },
  { id: "lacivert", name: "Gece mavisi", hex: "#1f2d4d" },
  { id: "kirmizi", name: "Kırmızı", hex: "#b4262e" },
  { id: "yesil", name: "Yeşil", hex: "#3f7d57" },
  { id: "mor", name: "Mor", hex: "#6b4da0" },
  { id: "turuncu", name: "Turuncu", hex: "#e2772d" },
];

const W = "#ffffff",
  K = "#000000";
const isLight = (c: string) => luma(c) > 0.3;

/** Kaplamanın CSS değişkenleri (cihaz elemanına satır içi yazılır). */
export function skinVars(finish: WheelFinish, colorId: string): Record<string, string> {
  if (finish === "plain") return {};
  const base = (WHEEL_COLORS.find((c) => c.id === colorId) ?? WHEEL_COLORS[0]).hex;
  const light = isLight(base);
  const alu = finish === "alu";
  const wheel = alu ? mix(base, W, light ? 0.55 : 0.62) : light ? mix(base, K, 0.06) : mix(base, K, 0.25);
  const wl = isLight(wheel);
  return {
    "--sk": base,
    "--sk-hi": alu ? mix(base, W, 0.45) : mix(base, W, light ? 0.35 : 0.1),
    "--sk-lo": alu ? mix(base, K, 0.16) : mix(base, K, light ? 0.12 : 0.55),
    "--sk-edge": mix(base, K, alu ? 0.35 : 0.5),
    "--sk-wheel": wheel,
    "--sk-wheel-lo": alu ? mix(wheel, K, 0.07) : light ? mix(wheel, K, 0.14) : mix(wheel, K, 0.35),
    "--sk-wlabel": wl ? mix(wheel, K, 0.55) : mix(wheel, W, 0.78),
    "--sk-ink": light ? mix(base, K, 0.8) : mix(base, W, 0.9),
    "--sk-c1": mix(base, W, 0.82),
    "--sk-c2": mix(base, W, 0.4),
    "--sk-c3": mix(base, K, 0.08),
    "--sk-pct": light ? "color-mix(in srgb, var(--accent) 70%, black)" : "var(--accent)",
  };
}

/** Seçicideki renk noktası için küçük önizleme arka planı */
export function swatchBg(finish: WheelFinish, hex: string): string {
  if (finish === "gloss") return `linear-gradient(150deg, rgba(255,255,255,.35) 0 30%, transparent 31%), linear-gradient(180deg, ${mix(hex, W, 0.1)}, ${mix(hex, K, 0.45)})`;
  return `linear-gradient(180deg, ${mix(hex, W, 0.45)}, ${hex} 45%, ${mix(hex, K, 0.16)})`;
}
