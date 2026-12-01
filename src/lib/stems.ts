// Parçalar: şarkının vokal, davul, bas ve diğer müzik kısımlarını ayrı ayrı susturma.
// Ayırma ses motorunda yapılır (fx-worklet.js ve Rust stems.rs içindeki Stems): kasetlerde
// WebView'de, Soloist (Spotify) şarkılarında yardımcı süreçte. Seçim kaydedilmez; uygulama
// her açılışta bütün parçalar açık başlar (vokalsiz kaldığını unutup şaşırmayasın diye).
import { createStore } from "./store";

export interface StemDef {
  id: string;
  bit: number;
  label: string;
  sub: string;
  icon: string;
  /** Yalnız bu kapalıyken kısa ad. */
  without: string;
}

export const STEMS: StemDef[] = [
  { id: "vokal", bit: 1, label: "Vokal", sub: "Şarkıcının sesi", icon: "mic", without: "Vokalsiz" },
  { id: "davul", bit: 2, label: "Davul", sub: "Vuruşlar, ritim", icon: "disc", without: "Davulsuz" },
  { id: "bas", bit: 4, label: "Bas", sub: "Alt frekanslar, bas gitar", icon: "volume", without: "Bassız" },
  { id: "diger", bit: 8, label: "Diğer müzik", sub: "Gitar, piyano, synth…", icon: "fx", without: "Enstrümansız" },
];

/** Kapalı parçaların bit maskesi (0 = hepsi açık). */
export const stems = createStore<{ off: number }>({ off: 0 });

export const stemOn = (bit: number) => (stems.get().off & bit) === 0;

export function toggleStem(bit: number) {
  stems.set({ off: stems.get().off ^ bit });
}

export function setStems(off: number) {
  stems.set({ off: off & 15 });
}

/** Kısa durum: "Hepsi", "Vokalsiz", "Yalnız vokal"… */
export function stemsLabel(off = stems.get().off): string {
  if (!off) return "Hepsi açık";
  const on = STEMS.filter((s) => !(off & s.bit));
  const offs = STEMS.filter((s) => off & s.bit);
  if (!on.length) return "Hepsi kapalı";
  if (offs.length === 1) return offs[0].without;
  if (on.length === 1) return `Yalnız ${on[0].label.toLocaleLowerCase("tr-TR")}`;
  return on.map((s) => s.label).join(" + ");
}
