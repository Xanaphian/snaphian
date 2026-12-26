// Hi-Fi Raf renk paletleri. Her palet birkaç "tohum" renkten türetilir (panel, ekran,
// vurgu tuşu, tuşlar); gerekirse tek tek değişkenler elle ezilir. "Kendi rengin" de aynı
// türetmeyi kullanır. Sonuç :root üzerine CSS değişkeni olarak yazılır.

export interface RackSeeds {
  /** ön panel (fırçalanmış metal) */
  face: string;
  /** VFD ekran yazısı */
  vfd: string;
  /** vurgu tuşu (ÇAL, seçili sekme) */
  acc: string;
  /** diğer tuşlar */
  key: string;
}

export interface RackPalette {
  id: string;
  name: string;
  hint: string;
  seeds: RackSeeds;
  /** türetmeden sonra elle ezilen değişkenler (anahtar "--" olmadan) */
  over?: Record<string, string>;
}

type RGB = [number, number, number];

function parse(hex: string): RGB {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [128, 128, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function hex([r, g, b]: RGB): string {
  return "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
}
/** a'dan b'ye t kadar karıştır (0 = a, 1 = b) */
export function mix(a: string, b: string, t: number): string {
  const x = parse(a),
    y = parse(b);
  return hex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}
function rgba(c: string, a: number): string {
  const [r, g, b] = parse(c);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
/** algısal parlaklık 0..1 */
export function luma(c: string): number {
  const [r, g, b] = parse(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const light = (c: string) => luma(c) > 0.32;
/** WCAG karşıtlık oranı (1..21) */
export const contrast = (a: string, b: string) => {
  const x = luma(a), y = luma(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** Rengi, verilen zeminlerin hepsinde `min` karşıtlığa ulaşana kadar siyaha ya da beyaza çeker. */
export const readable = (c: string, to: string, on: string[], min: number) => {
  const worst = (x: string) => Math.min(...on.map((b) => contrast(x, b)));
  for (let k = 0; k < 1; k += 0.1) {
    const x = mix(c, to, k);
    if (worst(x) >= min) return x;
  }
  return to;
};

/** Tohumlardan bütün raf değişkenlerini üretir. */
export function deriveRack(s: RackSeeds): Record<string, string> {
  const F = s.face;
  const faceLight = light(F);
  const W = "#ffffff",
    K = "#000000";
  // metal yüzün parlak/gölge tonları
  const v: Record<string, string> = {
    "alu-1": mix(F, W, faceLight ? 0.22 : 0.16),
    "alu-2": F,
    "alu-3": mix(F, K, faceLight ? 0.14 : 0.22),
    "metal-hi": mix(F, W, faceLight ? 0.5 : 0.3),
    "metal-lo": mix(F, K, faceLight ? 0.55 : 0.42),
    bg: mix(F, K, 0.86),
    // içe gömülü koyu bölmeler: panelin renginden bir iz taşır
    well: mix(F, K, faceLight ? 0.86 : 0.74),
    "well-2": mix(F, K, faceLight ? 0.82 : 0.68),
    "mod-1": mix(F, K, faceLight ? 0.66 : 0.5),
    "mod-2": mix(F, K, faceLight ? 0.73 : 0.6),
    // tuşlar
    "key-hi": mix(s.key, W, light(s.key) ? 0.45 : 0.18),
    "key-lo": s.key,
    "key-sh": mix(s.key, K, 0.38),
    "key-text": light(s.key) ? mix(s.key, K, 0.86) : mix(s.key, W, 0.88),
    // vurgu tuşu
    "acc-hi": mix(s.acc, W, 0.32),
    "acc-lo": mix(s.acc, K, 0.1),
    "acc-deep": mix(s.acc, K, 0.52),
    "acc-led": s.acc,
    accent: mix(s.acc, W, 0.12),
    "accent-ink": light(s.acc) ? mix(s.acc, K, 0.85) : "#ffffff",
    // VFD
    vfd: s.vfd,
    "vfd-dim": mix(s.vfd, K, 0.74),
    "vfd-bg": mix(mix(s.vfd, F, 0.4), K, 0.93),
    "vfd-glow": rgba(s.vfd, 0.55),
    "vfd-sub": mix(s.vfd, K, 0.33),
    // arkadan aydınlatmalı LCD (şarkı bilgisi)
    "lcd-1": mix(s.vfd, W, 0.28),
    "lcd-2": mix(s.vfd, K, 0.12),
    "lcd-ink": mix(s.vfd, K, 0.86),
    "vu-face": mix(s.acc, W, 0.8),
    "vu-ink": mix(s.acc, K, 0.85),
    // panel üstündeki yazılar: açık panelde koyu mürekkep
    ink: faceLight ? mix(F, K, 0.84) : mix(F, W, 0.86),
    "ink-hi": faceLight ? mix(F, K, 0.92) : mix(F, W, 0.94),
    "ink-2": faceLight ? mix(F, K, 0.72) : mix(F, W, 0.72),
    "ink-dim": faceLight ? mix(F, K, 0.56) : mix(F, W, 0.46),
    "face-vfd": faceLight ? mix(s.acc, K, 0.3) : s.vfd,
    "face-hot": faceLight ? mix(s.acc, K, 0.22) : mix(s.acc, W, 0.12),
    "face-hot-glow": faceLight ? "none" : `0 0 6px ${s.acc}, 0 0 14px ${mix(s.acc, K, 0.5)}`,
    emboss: faceLight ? "rgba(255, 255, 255, 0.55)" : "#000000",
    // koyu bölmelerin içindeki yazılar
    wink: mix(F, W, 0.86),
    "wink-hi": mix(F, W, 0.94),
    "wink-2": mix(F, W, 0.74),
    "wink-dim": mix(F, W, 0.5),
  };
  // orta ton panellerde (bakır, titanyum) soluk yazılar panele karışmasın
  const to = faceLight ? K : W, metal = [v["alu-1"], v["alu-2"]];
  v["ink-2"] = readable(v["ink-2"], to, metal, 3.8);
  v["ink-dim"] = readable(v["ink-dim"], to, metal, 3);
  return v;
}

export const RACK_PALETTES: RackPalette[] = [
  {
    id: "raf",
    name: "Gümüş Raf",
    hint: "Orijinal: fırçalanmış alüminyum, turkuaz VFD, turuncu tuşlar",
    seeds: { face: "#2d2f33", vfd: "#5ff5d6", acc: "#ff8a2a", key: "#b9bdc2" },
    // birebir eski değerler
    over: {
      bg: "#0d0d0e", "alu-1": "#4a4d52", "alu-3": "#232528", "metal-hi": "#6a6e74", "metal-lo": "#2a2c30",
      well: "#151618", "well-2": "#1b1c1f", "mod-1": "#2c2e32", "mod-2": "#222326",
      "key-hi": "#e9ebee", "key-sh": "#8a8e93", "key-text": "#1d1f22",
      "acc-hi": "#ffb066", "acc-lo": "#e0731a", "acc-deep": "#9a4300", accent: "#ff9a3c", "accent-ink": "#2b1300",
      "vfd-dim": "#164a3f", "vfd-bg": "#06120f", "vfd-glow": "rgba(47, 224, 184, 0.55)", "vfd-sub": "#3fae98",
      "lcd-1": "#a9c25c", "lcd-2": "#8fae3e", "lcd-ink": "#1d2a0a", "vu-face": "#f5e7b8", "vu-ink": "#2c2a24",
      ink: "#e3e6e9", "ink-hi": "#eef0f2", "ink-2": "#c9ccd0", "ink-dim": "#8d949b",
      "face-hot": "#ffb070", "face-hot-glow": "0 0 6px #ff8a2a, 0 0 14px #c25a00",
      wink: "#e3e6e9", "wink-hi": "#eef0f2", "wink-2": "#c9ccd0", "wink-dim": "#8d949b",
    },
  },
  {
    id: "gumus-acik",
    name: "70'ler Gümüş",
    hint: "Açık saten alüminyum panel, buz mavisi VFD, siyah tuşlar, turuncu ÇAL",
    seeds: { face: "#bfc3c8", vfd: "#7fe8ff", acc: "#ff7a1f", key: "#2b2d31" },
    over: { "lcd-1": "#a9c25c", "lcd-2": "#8fae3e", "lcd-ink": "#1d2a0a" },
  },
  {
    id: "sampanya",
    name: "Şampanya",
    hint: "90'lar şampanya altın panel, sıcak amber VFD, altın tuşlar",
    seeds: { face: "#c9b48c", vfd: "#ffc35c", acc: "#d9482b", key: "#e8d9b3" },
    over: { "lcd-1": "#ffd98c", "lcd-2": "#e8b45a", "lcd-ink": "#2b1b04" },
  },
  {
    id: "beyaz",
    name: "Beyaz Stüdyo",
    hint: "Kar beyazı panel, mavi VFD, kırmızı kayıt tuşu",
    seeds: { face: "#dfe1e4", vfd: "#56c8ff", acc: "#e5372a", key: "#f3f4f6" },
  },
  {
    id: "siyah",
    name: "Gece Amber",
    hint: "80'ler mat siyah panel, kehribar VFD, siyah tuşlar",
    seeds: { face: "#1f1f22", vfd: "#ffb347", acc: "#ff6a2a", key: "#323236" },
    over: { "lcd-1": "#ffc25a", "lcd-2": "#e8952a", "lcd-ink": "#2a1400" },
  },
  {
    id: "lacivert",
    name: "Lacivert",
    hint: "Lacivert eloksal panel, buz VFD, kehribar ÇAL tuşu",
    seeds: { face: "#26334f", vfd: "#a6ecff", acc: "#ffb02e", key: "#c7d0dc" },
  },
  {
    id: "kirmizi",
    name: "Kırmızı LED",
    hint: "Mat siyah panel, kırmızı LED ekran, kırmızı tuşlar",
    seeds: { face: "#211d1e", vfd: "#ff3b30", acc: "#e8261c", key: "#d2cdcd" },
  },
  {
    id: "okyanus",
    name: "Okyanus",
    hint: "Petrol mavisi panel, turkuaz VFD, mercan ÇAL tuşu",
    seeds: { face: "#1f3c44", vfd: "#5cffe0", acc: "#ff7357", key: "#c6d7d9" },
  },
  {
    id: "fosfor",
    name: "Telsiz",
    hint: "Askeri yeşil panel, fosfor ekran, sarı tuşlar",
    seeds: { face: "#3a4230", vfd: "#7dff6a", acc: "#f2d43a", key: "#c9ccb4" },
  },
  {
    id: "synth",
    name: "Synthwave",
    hint: "Mor eloksal panel, pembe neon ekran, camgöbeği tuşlar",
    seeds: { face: "#30244a", vfd: "#ff6bd6", acc: "#33dcff", key: "#c6bce0" },
  },
  {
    id: "titanyum",
    name: "Titanyum",
    hint: "Grafit panel, beyaz VFD, elektrik mavisi tuşlar",
    seeds: { face: "#2f3236", vfd: "#eef6ff", acc: "#3f86ff", key: "#c3c8ce" },
    over: { "lcd-1": "#d6e4f2", "lcd-2": "#a9bdd3", "lcd-ink": "#0b1624" },
  },
  {
    id: "bakir",
    name: "Bakır",
    hint: "Fırçalanmış bakır panel, turkuaz VFD, krem tuşlar",
    seeds: { face: "#7b4a33", vfd: "#62f0d2", acc: "#ff9a3c", key: "#eadbc6" },
  },
  {
    id: "ceviz",
    name: "Ceviz ve Pirinç",
    hint: "Ceviz panel, sıcak amber ekran, pirinç tuşlar",
    seeds: { face: "#4a3020", vfd: "#ffc061", acc: "#e8742a", key: "#d4a855" },
  },
  {
    id: "kum",
    name: "Kum",
    hint: "Açık kum rengi panel, yeşil VFD, kiremit ÇAL tuşu",
    seeds: { face: "#cfc2a6", vfd: "#7cf0a8", acc: "#d65a2e", key: "#efe6d2" },
  },
];

export const CUSTOM_ID = "ozel";
export const DEFAULT_CUSTOM: RackSeeds = { face: "#3a3f4a", vfd: "#ffd166", acc: "#ef476f", key: "#d8dde3" };

export function paletteVars(id: string, custom?: RackSeeds | null): Record<string, string> {
  if (id === CUSTOM_ID) return deriveRack({ ...DEFAULT_CUSTOM, ...(custom ?? {}) });
  const p = RACK_PALETTES.find((x) => x.id === id) ?? RACK_PALETTES[0];
  return { ...deriveRack(p.seeds), ...(p.over ?? {}) };
}

/** Değişkenleri bir öğeye (genelde <html>) inline yazar. */
export function applyVars(el: HTMLElement, vars: Record<string, string> | null) {
  for (const k of ALL_KEYS) el.style.removeProperty("--" + k);
  if (!vars) return;
  for (const [k, val] of Object.entries(vars)) el.style.setProperty("--" + k, val);
}

/** Öğeye inline stil nesnesi (önizleme kutuları için) */
export function varsStyle(vars: Record<string, string>): Record<string, string> {
  const o: Record<string, string> = {};
  for (const [k, val] of Object.entries(vars)) o["--" + k] = val;
  return o;
}

const ALL_KEYS = Object.keys(deriveRack(RACK_PALETTES[0].seeds));

// Tarzlar (themes.ts'de pickable) Hi-Fi Raf düzenini kullanır; renkleri buradan
// türetilir. Doku, yazı tipi ve süslemeler src/tarz.css'te.
const LIGHT_WELL = (paper: string, ink: string, vfd: string): Record<string, string> => ({
  well: paper,
  "well-2": paper,
  "vfd-bg": paper,
  "vfd-dim": mix(paper, ink, 0.16),
  "vfd-glow": "transparent",
  "vfd-sub": readable(mix(vfd, paper, 0.3), ink, [paper], 4),
  wink: ink,
  "wink-hi": ink,
  "wink-2": mix(ink, paper, 0.2),
  "wink-dim": mix(ink, paper, 0.45),
});
export const TARZ_PALETTES: Record<string, { seeds: RackSeeds; over?: Record<string, string> }> = {
  cam: {
    seeds: { face: "#5d6f9c", vfd: "#ffffff", acc: "#ff8fc6", key: "#e9eefa" },
    over: { well: "rgba(18, 22, 48, 0.32)", "well-2": "rgba(18, 22, 48, 0.26)", "vfd-bg": "rgba(16, 20, 46, 0.34)", "vfd-dim": "rgba(255, 255, 255, 0.22)", "vfd-sub": "#dfe6ff", ink: "#ffffff", "ink-hi": "#ffffff", "ink-2": "#eef1ff", "ink-dim": "#e6ebff", "face-vfd": "#ffffff", "face-hot": "#ffd0e6" },
  },
  pas: {
    seeds: { face: "#4a3527", vfd: "#f0913f", acc: "#c8642a", key: "#d9cbb4" },
    over: { "vfd-bg": "#141110", well: "#17130f", "lcd-1": "#e6d6b4", "lcd-2": "#cdb68a", "lcd-ink": "#2a1a0c" },
  },
  anime: {
    seeds: { face: "#c4b0ee", vfd: "#7a4fd0", acc: "#ff7fb0", key: "#fff0f6" },
    over: { ...LIGHT_WELL("#fdf6ff", "#2d2342", "#7a4fd0"), ink: "#2d2342", "ink-hi": "#1f1733", "ink-2": "#3e3060", "ink-dim": "#6a5a8a", "face-vfd": "#6a3fc0", "face-hot": "#e0457f", "face-hot-glow": "none", emboss: "rgba(255,255,255,.6)", "lcd-1": "#ffe3f0", "lcd-2": "#ffc6dd", "lcd-ink": "#2d2342" },
  },
  gotik: {
    seeds: { face: "#1a0609", vfd: "#f0dcdf", acc: "#c0142a", key: "#2a0a10" },
    over: { "vfd-glow": "rgba(220, 20, 40, 0.6)", "vfd-sub": "#c98a94", "vfd-bg": "#0a0103", ink: "#f0dcdf", "ink-hi": "#fff0f2", "ink-2": "#e0c4c8", "ink-dim": "#b0707a", "face-hot": "#ff3a4e", "face-vfd": "#ff4a5e", "lcd-1": "#d9c9a6", "lcd-2": "#bba57a", "lcd-ink": "#2a160e" },
  },
  pop: {
    seeds: { face: "#1d6fe0", vfd: "#e8202a", acc: "#e8202a", key: "#ffe14a" },
    over: { ...LIGHT_WELL("#fff6d8", "#111111", "#e8202a"), ink: "#ffffff", "ink-hi": "#ffffff", "ink-2": "#f2f6ff", "ink-dim": "#d6e4ff", "face-vfd": "#ffe14a", "face-hot": "#ffe14a", "face-hot-glow": "none", "accent-ink": "#ffffff", "key-text": "#111111", "lcd-1": "#ffffff", "lcd-2": "#fff2a8", "lcd-ink": "#111111" },
  },
  kozmik: {
    seeds: { face: "#271f5c", vfd: "#7ff3ff", acc: "#b06bff", key: "#3a2d86" },
    over: { well: "rgba(6, 4, 24, 0.72)", "well-2": "rgba(8, 6, 30, 0.66)", "vfd-bg": "rgba(6, 4, 22, 0.74)", "lcd-1": "#b8f6ff", "lcd-2": "#7fe3f5", "lcd-ink": "#0a0820" },
  },
  asit: {
    seeds: { face: "#151515", vfd: "#c6ff1f", acc: "#ff4fd8", key: "#b48cff" },
    over: { "vfd-bg": "#060606", well: "#070707", "lcd-1": "#c6ff1f", "lcd-2": "#a6e000", "lcd-ink": "#111111", "face-vfd": "#c6ff1f" },
  },
  deco: {
    seeds: { face: "#1b1916", vfd: "#e8c66a", acc: "#d4a94a", key: "#2a2622" },
    over: { "key-text": "#e8c66a", "vfd-bg": "#0c0b0a", "lcd-1": "#ecd28a", "lcd-2": "#d4b05a", "lcd-ink": "#1a1408", "face-vfd": "#e8c66a" },
  },
  grafiti: {
    seeds: { face: "#232323", vfd: "#ffe500", acc: "#ff2d8f", key: "#1fd1ff" },
    over: { "vfd-bg": "#0a0a0a", "lcd-1": "#ffe500", "lcd-2": "#f2c800", "lcd-ink": "#111111", "face-vfd": "#ffe500" },
  },
  ukiyo: {
    seeds: { face: "#eadcb9", vfd: "#1d3f6e", acc: "#c3362b", key: "#1d2f4f" },
    over: { ...LIGHT_WELL("#f6ecd4", "#1b2238", "#1d3f6e"), ink: "#1b2238", "ink-hi": "#111a2e", "ink-2": "#2c3550", "ink-dim": "#6a6250", "face-vfd": "#1d3f6e", "face-hot": "#c3362b", "face-hot-glow": "none", emboss: "rgba(255,255,255,.5)", "lcd-1": "#f6ecd4", "lcd-2": "#e6d6b0", "lcd-ink": "#1b2238" },
  },
  kot: {
    seeds: { face: "#2a4470", vfd: "#f2c27a", acc: "#c8763a", key: "#b07444" },
    over: { "vfd-bg": "#141c2c", well: "#18223a", "well-2": "#1c2844", "lcd-1": "#d9a56a", "lcd-2": "#b07444", "lcd-ink": "#2a1608", "face-vfd": "#f2c27a" },
  },
  w95: {
    seeds: { face: "#c0c0c0", vfd: "#000080", acc: "#000080", key: "#c0c0c0" },
    over: { ...LIGHT_WELL("#ffffff", "#000000", "#000080"), ink: "#000000", "ink-hi": "#000000", "ink-2": "#202020", "ink-dim": "#404040", "face-vfd": "#000080", "face-hot": "#000080", "face-hot-glow": "none", emboss: "transparent", "key-text": "#000000", "accent-ink": "#ffffff", "lcd-1": "#ffffff", "lcd-2": "#e0e0e0", "lcd-ink": "#000000", "vfd-sub": "#000080" },
  },
  manga: {
    seeds: { face: "#f4f4f0", vfd: "#111111", acc: "#111111", key: "#ffffff" },
    over: { ...LIGHT_WELL("#ffffff", "#111111", "#111111"), ink: "#111111", "ink-hi": "#000000", "ink-2": "#222222", "ink-dim": "#555555", "face-vfd": "#111111", "face-hot": "#111111", "face-hot-glow": "none", emboss: "transparent", "key-text": "#111111", "accent-ink": "#ffffff", "lcd-1": "#ffffff", "lcd-2": "#e8e8e8", "lcd-ink": "#111111", "vfd-sub": "#444444" },
  },
  gazete: {
    seeds: { face: "#e2d6ba", vfd: "#1c1814", acc: "#2a221a", key: "#ece2c8" },
    over: { ...LIGHT_WELL("#efe6d0", "#1c1814", "#1c1814"), ink: "#1c1814", "ink-hi": "#0c0a08", "ink-2": "#2e2820", "ink-dim": "#6a5e4a", "face-vfd": "#1c1814", "face-hot": "#8a1c10", "face-hot-glow": "none", emboss: "transparent", "key-text": "#1c1814", "accent-ink": "#efe6d0", "lcd-1": "#efe6d0", "lcd-2": "#e0d4b4", "lcd-ink": "#1c1814", "vfd-sub": "#4a4034" },
  },
  blok: {
    seeds: { face: "#5e5e62", vfd: "#8cff6a", acc: "#5aa832", key: "#a37a44" },
    over: { "vfd-bg": "#16181a", well: "#1b1d20", "well-2": "#222428", "lcd-1": "#8cff6a", "lcd-2": "#5aa832", "lcd-ink": "#102008", "key-text": "#fff6e0", "face-vfd": "#ffffff", ink: "#ffffff", "ink-hi": "#ffffff", "ink-2": "#e6e6e6", "ink-dim": "#d2d2d2" },
  },
  orgu: {
    seeds: { face: "#262c40", vfd: "#f4e3c8", acc: "#d0485a", key: "#c8955a" },
    over: { "vfd-bg": "#1a1e2e", well: "#1c2132", "well-2": "#22283c", "lcd-1": "#f4e3c8", "lcd-2": "#e0c8a0", "lcd-ink": "#2a1a10", "face-vfd": "#f2c86a", "key-text": "#2a1608" },
  },
  vhs: {
    seeds: { face: "#1b1b1d", vfd: "#ff9a2a", acc: "#36e05a", key: "#2a2a2e" },
    over: { "vfd-bg": "#0a0705", well: "#0c0c0e", "well-2": "#111114", "lcd-1": "#ffb04a", "lcd-2": "#e8862a", "lcd-ink": "#1a0c00", "accent-ink": "#05140a", "face-vfd": "#ff9a2a" },
  },
  tahta: {
    seeds: { face: "#2c3e38", vfd: "#f4f1e6", acc: "#f2d46a", key: "#8a5a34" },
    over: { "vfd-bg": "rgba(20, 32, 28, 0.55)", well: "rgba(20, 32, 28, 0.45)", "well-2": "rgba(24, 38, 33, 0.5)", "vfd-glow": "rgba(255, 255, 240, 0.25)", "vfd-sub": "#d8d4c4", "vfd-dim": "rgba(244, 241, 230, 0.22)", "lcd-1": "#f4f1e6", "lcd-2": "#dcd6c0", "lcd-ink": "#1c2a24", "face-vfd": "#f2d46a", "key-text": "#f4f1e6" },
  },
};
export function tarzVars(id: string): Record<string, string> | null {
  const p = TARZ_PALETTES[id];
  return p ? { ...deriveRack(p.seeds), ...(p.over ?? {}) } : null;
}
