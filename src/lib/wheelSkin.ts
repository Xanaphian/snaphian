// Çark cihaz kaplamaları: fırçalanmış metal ve parlak cila, her biri birçok renkte.
// Renkten gövde, çark, orta tuş ve yazı tonları türetilir (CSS değişkeni olarak).
import { deriveRack, luma, mix } from "./rackPalette";

export type WheelFinish = "plain" | "alu" | "gloss" | "mat" | "karbon" | "buzlu" | "ahsap";

export const WHEEL_FINISHES: { id: WheelFinish; name: string }[] = [
  { id: "alu", name: "Fırçalanmış metal" },
  { id: "gloss", name: "Parlak cila" },
  { id: "mat", name: "Mat (yumuşak dokulu)" },
  { id: "karbon", name: "Karbon fiber" },
  { id: "buzlu", name: "Buzlu cam" },
  { id: "ahsap", name: "Ahşap kaplama" },
];

/** hex: gövde, vfd: ekran yazısı, acc: vurgu (ses düğmesi çizgisi, seçili tuşlar) */
export const WHEEL_COLORS: { id: string; name: string; hex: string; vfd: string; acc: string }[] = [
  { id: "gumus", name: "Gümüş", hex: "#cfd2d6", vfd: "#d6e6ff", acc: "#ff7a2f" },
  { id: "grafit", name: "Uzay grisi", hex: "#5f636a", vfd: "#e8ebef", acc: "#ff7a2f" },
  { id: "siyah", name: "Siyah", hex: "#141518", vfd: "#f0f0f0", acc: "#ff5a4f" },
  { id: "beyaz", name: "Beyaz", hex: "#eeede9", vfd: "#d4e4ff", acc: "#3d7bff" },
  { id: "altin", name: "Altın", hex: "#d9c391", vfd: "#ffe2a0", acc: "#d39a35" },
  { id: "gul", name: "Gül altın", hex: "#e2b4a5", vfd: "#ffd3c6", acc: "#e0705a" },
  { id: "mavi", name: "Mavi", hex: "#3f73ad", vfd: "#bfe0ff", acc: "#ff8a3d" },
  { id: "lacivert", name: "Gece mavisi", hex: "#1f2d4d", vfd: "#a9c8ff", acc: "#5d8dff" },
  { id: "kirmizi", name: "Kırmızı", hex: "#b4262e", vfd: "#ffc9c4", acc: "#ff5a5f" },
  { id: "yesil", name: "Yeşil", hex: "#3f7d57", vfd: "#c3f2d4", acc: "#5fd38b" },
  { id: "mor", name: "Mor", hex: "#6b4da0", vfd: "#dccbff", acc: "#b48cff" },
  { id: "turuncu", name: "Turuncu", hex: "#e2772d", vfd: "#ffdcbc", acc: "#ff8a3d" },
];

const W = "#ffffff",
  K = "#000000";

/** "#rrggbb" → [ton 0..360, doygunluk 0..1, açıklık 0..1] */
const hsl = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
};
const hslHex = (h: number, s: number, l: number) => {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return "#" + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("");
};

/** Renk kimliği ya da kullanıcının seçtiği "#rrggbb" ton: gövde, ekran yazısı ve vurgu. */
export function wheelColorOf(colorId: string): { id: string; name: string; hex: string; vfd: string; acc: string } {
  if (/^#[0-9a-f]{6}$/i.test(colorId)) {
    const hex = colorId.toLowerCase();
    // ekran yazısı ve vurgu seçilen rengin tonundan: koyu camda okunacak kadar açık
    const [h, sat] = hsl(hex);
    if (sat < 0.12) return { id: hex, name: "Özel renk", hex, vfd: mix(mix(hex, W, 0.85), "#d6e6ff", 0.3), acc: "#ff7a2f" };
    return { id: hex, name: "Özel renk", hex, vfd: hslHex(h, Math.min(0.9, 0.45 + sat * 0.5), 0.8), acc: hslHex(h, Math.max(0.7, sat), 0.6) };
  }
  return WHEEL_COLORS.find((c) => c.id === colorId) ?? WHEEL_COLORS[0];
}
const isLight = (c: string) => luma(c) > 0.3;

/** Kaplamanın CSS değişkenleri (cihaz elemanına satır içi yazılır). */
/** Kaplamanın gövde rengi: karbon ve ahşap seçilen rengi koyu malzemeye karıştırır. */
export function bodyOf(finish: WheelFinish, hex: string): string {
  if (finish === "karbon") return mix(hex, "#16171a", 0.78);
  if (finish === "ahsap") return mix(hex, "#5b3a20", 0.72);
  return hex;
}

export function skinVars(finish: WheelFinish, colorId: string): Record<string, string> {
  if (finish === "plain") return {};
  const base = bodyOf(finish, wheelColorOf(colorId).hex);
  const light = isLight(base);
  const alu = finish === "alu";
  // ahşap gövdede fırçalanmış metal çark (eski hi-fi cihazları gibi)
  const wheel = finish === "ahsap" ? "#c9ccd1" : alu ? mix(base, W, light ? 0.55 : 0.62) : finish === "mat" ? (light ? mix(base, K, 0.1) : mix(base, K, 0.35)) : light ? mix(base, K, 0.06) : mix(base, K, 0.25);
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
    // tutamak yazısı: tutamağın orta tonuna göre en yüksek karşıtlığı veren renk
    ...(() => {
      const hl = luma(alu ? mix(base, W, 0.3) : base) > 0.18;
      return { "--sk-hink": hl ? mix(base, K, 0.84) : "#f4f5f7", "--sk-hink-sh": hl ? "rgba(255, 255, 255, 0.55)" : "rgba(0, 0, 0, 0.8)" };
    })(),
    "--sk-c1": mix(base, W, 0.82),
    "--sk-c2": mix(base, W, 0.4),
    "--sk-c3": mix(base, K, 0.08),
    "--sk-pct": light ? "color-mix(in srgb, var(--accent) 70%, black)" : "var(--accent)",
  };
}

/** Seçicideki renk noktası için küçük önizleme arka planı */
export function swatchBg(finish: WheelFinish, hex: string): string {
  if (finish === "gloss") return `linear-gradient(150deg, rgba(255,255,255,.35) 0 30%, transparent 31%), linear-gradient(180deg, ${mix(hex, W, 0.1)}, ${mix(hex, K, 0.45)})`;
  if (finish === "mat") return `linear-gradient(180deg, ${mix(hex, W, 0.08)}, ${mix(hex, K, 0.12)})`;
  if (finish === "karbon") {
    const b = bodyOf("karbon", hex);
    return `repeating-linear-gradient(45deg, rgba(255,255,255,.12) 0 2px, transparent 2px 4px), repeating-linear-gradient(-45deg, rgba(0,0,0,.4) 0 2px, transparent 2px 4px), linear-gradient(180deg, ${mix(b, W, 0.12)}, ${b})`;
  }
  if (finish === "buzlu") return `linear-gradient(150deg, rgba(255,255,255,.45), rgba(255,255,255,.08) 55%), ${mix(hex, W, 0.35)}`;
  if (finish === "ahsap") {
    const b = bodyOf("ahsap", hex);
    return `repeating-linear-gradient(92deg, rgba(0,0,0,.18) 0 1px, transparent 1px 4px, rgba(255,255,255,.06) 4px 5px, transparent 5px 9px), linear-gradient(180deg, ${mix(b, W, 0.15)}, ${mix(b, K, 0.2)})`;
  }
  return `linear-gradient(180deg, ${mix(hex, W, 0.45)}, ${hex} 45%, ${mix(hex, K, 0.16)})`;
}

/** Kaplama açıkken çarkın bütün renkleri (ekran, yan pencereler, vurgu) kaplamadan gelir;
 *  temada seçilen raf paleti çarkı etkilemez. "Sade" seçiliyse boş döner, palet geçerli olur. */
export function skinRackVars(finish: WheelFinish, colorId: string): Record<string, string> {
  if (finish === "plain") return {};
  const c = wheelColorOf(colorId);
  const v = deriveRack({ face: bodyOf(finish, c.hex), vfd: c.vfd, acc: c.acc, key: mix(c.hex, W, 0.55) });
  // ekranın zemini: gövde renginden bir iz taşıyan koyu cam
  v["vfd-bg"] = mix(mix(c.hex, c.vfd, 0.25), K, 0.9);
  v.bg = mix(c.hex, K, 0.8);
  const o: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) o["--" + k] = val;
  return o;
}

/** Kaplamadan türeyen değişkenler; paletten türetilenleri yeniden bağlar (tema ne olursa olsun). */
const DERIVED = `--text: var(--ink); --text-hi: var(--ink-hi); --text-2: var(--ink-2); --text-dim: var(--ink-dim);
--panel: var(--alu-2); --panel-2: var(--well); --panel-3: color-mix(in srgb, var(--alu-1) 40%, var(--alu-2));
--surface-hi: var(--alu-2); --edge: color-mix(in srgb, var(--bg) 70%, #000);
--metal-ring: color-mix(in srgb, var(--alu-3) 45%, #000); --metal-shine: color-mix(in srgb, var(--metal-hi), #fff 25%);
--well-in: color-mix(in srgb, var(--well) 80%, #000); --knob-ink: var(--wink);
--acc-shine: color-mix(in srgb, var(--acc-hi), #fff 50%); --vfd-glow2: color-mix(in srgb, var(--vfd-sub) 50%, transparent);
--key: color-mix(in srgb, var(--key-hi), var(--key-lo)); --ok: var(--vfd); --sel: color-mix(in srgb, var(--vfd) 12%, transparent);
--alu: repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.035) 0 1px, transparent 1px 3px), linear-gradient(180deg, var(--alu-1), var(--alu-2) 38%, var(--alu-3));`;

/** Çark açıkken kaplamayı bütün sayfaya (açılır pencereler, menüler, ayarlar) yayar.
 *  Paletin <html> üstüne satır içi yazdığı değerleri ezmek için !important kullanır. */
export function applySkinToPage(finish: WheelFinish, colorId: string): () => void {
  const root = document.documentElement;
  const vars = skinRackVars(finish, colorId);
  let el = document.getElementById("wheel-skin") as HTMLStyleElement | null;
  if (!Object.keys(vars).length) {
    el?.remove();
    root.classList.remove("wsk");
    return () => {};
  }
  if (!el) {
    el = document.createElement("style");
    el.id = "wheel-skin";
    document.head.appendChild(el);
  }
  const raw = Object.entries(vars)
    .map(([k, v]) => `${k}: ${v} !important;`)
    .join(" ");
  el.textContent = `html.wheel-mode.wsk { ${raw} ${DERIVED} }`;
  root.classList.add("wsk");
  return () => {
    document.getElementById("wheel-skin")?.remove();
    root.classList.remove("wsk");
  };
}
