import type { Theme } from "./types";

// Her tema styles.css içinde [data-theme="id"] olarak tanımlı.
export const THEMES: Theme[] = [
  { id: "ceviz", name: "CEVİZ HI-FI" },
  { id: "hifi", name: "HI-FI RAF", rack: true },
  { id: "gece", name: "GECE MAVİSİ" },
  { id: "fosfor", name: "FOSFOR" },
  { id: "krom", name: "KROM", light: true },
  { id: "gunbatimi", name: "GÜN BATIMI" },
  { id: "kagit", name: "KAĞIT", light: true },
  { id: "dalga", name: "DALGA (HAREKETLİ)", animated: true },
  { id: "derin", name: "DERİN DENİZ (HAREKETLİ)", animated: true },
  { id: "bahce", name: "PİKSEL BAHÇE", pixel: true },
  { id: "atari", name: "ATARİ SALONU", pixel: true },
  { id: "kis", name: "PİKSEL KIŞ", pixel: true },
  { id: "kumsal", name: "PİKSEL KUMSAL", pixel: true },
];

export function themeById(id: string): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

// Hi-Fi Raf renk paletleri: styles.css içinde :root.rack[data-rack-pal="id"] olarak tanımlı.
export const RACK_PALETTES: { id: string; name: string; hint: string }[] = [
  { id: "raf", name: "Gümüş Raf", hint: "Orijinal: fırçalanmış alüminyum, turkuaz VFD, turuncu tuşlar" },
  { id: "siyah", name: "Siyah Amber", hint: "80'ler siyah eloksal panel, kehribar VFD, siyah tuşlar" },
  { id: "sampanya", name: "Şampanya", hint: "90'lar şampanya altın panel, sıcak beyaz VFD, altın tuşlar" },
  { id: "gece", name: "Gece Mavisi", hint: "Lacivert eloksal panel, buz mavisi VFD, gümüş tuşlar" },
  { id: "kirmizi", name: "Kırmızı LED", hint: "Mat siyah panel, kırmızı LED ekran, kırmızı tuşlar" },
  { id: "fosfor", name: "Fosfor", hint: "Koyu yeşil-gri panel, fosfor yeşili ekran, sarı tuşlar" },
  { id: "synth", name: "Synthwave", hint: "Mor eloksal panel, pembe neon ekran, camgöbeği tuşlar" },
  { id: "titanyum", name: "Titanyum", hint: "Grafit panel, beyaz VFD, elektrik mavisi tuşlar" },
  { id: "bakir", name: "Bakır", hint: "Bakır-kahve panel, kehribar ekran, petrol yeşili tuşlar" },
  { id: "zeytin", name: "Zeytin", hint: "Askeri telsiz yeşili panel, sarı ekran, haki tuşlar" },
  { id: "gul", name: "Gül Kurusu", hint: "Gül-gri panel, pembe ekran, krem tuşlar" },
  { id: "ceviz", name: "Ceviz Raf", hint: "Ceviz kaplama panel, sıcak kehribar ekran, pirinç tuşlar" },
];
