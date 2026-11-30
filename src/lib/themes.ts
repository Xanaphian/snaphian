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
  // Tarzlar (Ayarlar > Tarz): stilleri src/tarz.css
  { id: "cam", pickable: true, rack: true, name: "BUZLU CAM" },
  { id: "pas", pickable: true, rack: true, name: "PASLI GRUNGE" },
  { id: "anime", pickable: true, rack: true, name: "PASTEL ANİME", light: true },
  { id: "gotik", pickable: true, rack: true, name: "GOTİK" },
  { id: "pop", pickable: true, rack: true, name: "POP ART", light: true },
  { id: "kozmik", pickable: true, rack: true, name: "KOZMİK" },
  { id: "asit", pickable: true, rack: true, name: "ASİT Y2K" },
  { id: "deco", pickable: true, rack: true, name: "ART DECO" },
  { id: "grafiti", pickable: true, rack: true, name: "GRAFİTİ" },
  { id: "ukiyo", pickable: true, rack: true, name: "UKIYO-E", light: true },
];

export function themeById(id: string): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

