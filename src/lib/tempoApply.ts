// Slowed + Reverb / Speed Up seçimini kasetlere uygular. Spotify şarkıları hep normal çalar:
// seçim Spotify'dayken bekler, kasete dönünce yine geçerlidir.
import { deckB } from "./deckB";
import { setTempoAudio } from "./kaset";
import { player } from "./player";
import { setSetting, settings, type TempoMode } from "./settings";
import { TEMPO, isFast, nextFast, tempoLive } from "./tempo";

function sync() {
  // Remikste iki şarkının vuruşları normal hıza göre eşlenir
  const t = TEMPO[deckB.get().on ? "off" : settings.get().tempo] ?? TEMPO.off;
  // Oda, Spotify (librespot) sesiyle ortak yoldadır: yalnız kaset çalarken açılır
  setTempoAudio(t.rate, player.get().source === "kaset" ? t.reverb : 0);
  tempoLive.set({ rate: t.rate, reverb: t.reverb });
}

export function initTempo() {
  settings.sub(sync);
  player.sub(sync);
  deckB.sub(sync);
  sync();
}

export const setTempo = (m: TempoMode) => setSetting("tempo", m);

/** SLOWED + REVERB tuşu: aç/kapat. */
export const pressSlowed = () => setTempo(settings.get().tempo === "slowrev" ? "off" : "slowrev");
/** SPEED UP tuşu: sırayla Speed Up + Reverb, Speed Up, Normal. */
export const pressSpeedUp = () => setTempo(nextFast(settings.get().tempo));
/** Speed Up tuşunun üstünde yazan ad. */
export const speedUpLabel = (m: TempoMode) => (isFast(m) ? TEMPO[m].label : "Speed Up");
