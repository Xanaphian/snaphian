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
  { id: "brutal", pickable: true, name: "BRÜTAL (KALIN ÇERÇEVE)", light: true },
  { id: "cam", pickable: true, name: "BUZLU CAM" },
  { id: "terminal", pickable: true, name: "TERMİNAL" },
  { id: "vapur", pickable: true, name: "VAPURDALGA" },
  { id: "plan", pickable: true, name: "MAVİ PROJE" },
  { id: "neon", pickable: true, name: "NEON ŞEHİR" },
  { id: "sade", pickable: true, name: "SADE", light: true },
  { id: "pencere", pickable: true, name: "ESKİ PENCERE", light: true },
  { id: "gazete", pickable: true, name: "GAZETE", light: true },
  { id: "orman", pickable: true, name: "ORMAN SESSİZLİĞİ" },
];

export function themeById(id: string): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

