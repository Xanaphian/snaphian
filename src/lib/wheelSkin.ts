// Çark cihaz kaplamaları: fırçalanmış metal ve parlak cila, her biri birçok renkte.
// Renkten gövde, çark, orta tuş ve yazı tonları türetilir (CSS değişkeni olarak).
import { deriveRack, luma, mix } from "./rackPalette";

export type WheelFinish = "plain" | "alu" | "gloss";

export const WHEEL_FINISHES: { id: WheelFinish; name: string }[] = [
  { id: "alu", name: "Fırçalanmış metal" },
  { id: "gloss", name: "Parlak cila" },
  { id: "plain", name: "Sade (paletten)" },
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

/** Kırmızı/turuncu ağırlıklı mı (vurgu rengi karşıtı seçilsin diye) */
const warm = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return r > b + 30 && r >= g;
};

/** Renk kimliği ya da kullanıcının seçtiği "#rrggbb" ton: gövde, ekran yazısı ve vurgu. */
export function wheelColorOf(colorId: string): { id: string; name: string; hex: string; vfd: string; acc: string } {
  if (/^#[0-9a-f]{6}$/i.test(colorId)) {
    const hex = colorId.toLowerCase();
    return { id: hex, name: "Özel renk", hex, vfd: mix(mix(hex, W, 0.72), "#d6e6ff", 0.35), acc: warm(hex) ? "#3d7bff" : "#ff7a2f" };
  }
  return WHEEL_COLORS.find((c) => c.id === colorId) ?? WHEEL_COLORS[0];
}
const isLight = (c: string) => luma(c) > 0.3;

/** Kaplamanın CSS değişkenleri (cihaz elemanına satır içi yazılır). */
export function skinVars(finish: WheelFinish, colorId: string): Record<string, string> {
  if (finish === "plain") return {};
  const base = wheelColorOf(colorId).hex;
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
  return `linear-gradient(180deg, ${mix(hex, W, 0.45)}, ${hex} 45%, ${mix(hex, K, 0.16)})`;
}

/** Kaplama açıkken çarkın bütün renkleri (ekran, yan pencereler, vurgu) kaplamadan gelir;
 *  temada seçilen raf paleti çarkı etkilemez. "Sade" seçiliyse boş döner, palet geçerli olur. */
export function skinRackVars(finish: WheelFinish, colorId: string): Record<string, string> {
  if (finish === "plain") return {};
  const c = wheelColorOf(colorId);
  const v = deriveRack({ face: c.hex, vfd: c.vfd, acc: c.acc, key: mix(c.hex, W, 0.55) });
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
