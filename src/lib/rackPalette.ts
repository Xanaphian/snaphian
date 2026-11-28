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
