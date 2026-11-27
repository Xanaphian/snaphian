import type { Theme } from "./types";

// Her tema styles.css içinde [data-theme="id"] olarak tanımlı.
export const THEMES: Theme[] = [
  { id: "ceviz", name: "CEVİZ HI-FI" },
  { id: "gece", name: "GECE MAVİSİ" },
  { id: "fosfor", name: "FOSFOR" },
  { id: "krom", name: "KROM", light: true },
  { id: "gunbatimi", name: "GÜN BATIMI" },
  { id: "kagit", name: "KAĞIT", light: true },
  { id: "dalga", name: "DALGA (HAREKETLİ)", animated: true },
  { id: "derin", name: "DERİN DENİZ (HAREKETLİ)", animated: true },
];

export function themeById(id: string): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
