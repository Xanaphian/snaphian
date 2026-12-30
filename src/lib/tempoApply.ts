// Slowed + Reverb / Speed Up seçimini sese uygular.
// Kaset: <audio> hızı. Librespot: motor sesi seçilen hızda gönderir, pcm-worklet o hızda çalar.
// Soloist: sesi kendisi, gerçek zamanlı çalar ve hız komutu yoktur; orada uygulanamaz.
import { deckB } from "./deckB";
import { esle } from "./esle";
import { setTempoAudio } from "./kaset";
import { player } from "./player";
import { setSetting, settings, type TempoMode } from "./settings";
import { engineName, isLibrespot, send, soloist } from "./soloist";
import { TEMPO, isFast, nextFast, tempoLive } from "./tempo";
import { isTauri } from "./tauri";
import { go, toast } from "./ui";

/** Motora en son bildirilen hız; bağlantı yenilenince yeniden bildirilir. */
let sent = "";

/** Seçim şu an neden normal hızda bekliyor (yoksa null). */
function paused(): string | null {
  // Remikste iki şarkının vuruşları normal hıza göre eşlenir
  if (deckB.get().on) return "Remiks açıkken normal hızda çalar.";
  // Birlikte dinlerken herkes aynı yerde kalsın
  if (esle.get().following || esle.get().followers > 0) return "Birlikte dinlerken normal hızda çalar.";
  return null;
}

function sync() {
  const t = TEMPO[paused() ? "off" : settings.get().tempo] ?? TEMPO.off;
  const s = soloist.get();
  const tape = player.get().source === "kaset";
  // Podcast'ler olduğu gibi kalır
  const episode = !!s.item?.uri.startsWith("spotify:episode:");
  const pcm = isLibrespot() && !episode ? t.rate : 1;
  const reverb = !tape && episode ? 0 : t.reverb;
  setTempoAudio(t.rate, pcm, reverb);
  tempoLive.set({ rate: t.rate, reverb: t.reverb });
  if (!isLibrespot() || !s.connected) {
    sent = "";
    return;
  }
  const key = `${s.port}:${pcm}`;
  if (key !== sent && send("set_speed", { speed: pcm })) sent = key;
}

export function initTempo() {
  settings.sub(sync);
  soloist.sub(sync);
  player.sub(sync);
  deckB.sub(sync);
  esle.sub(sync);
  sync();
}

const needsLibrespot = () => isTauri && engineName() === "soloist";

/** Tuşların altında görünen kısa açıklama. */
export function tempoHint(): string {
  return (
    paused() ??
    (needsLibrespot()
      ? "Şu an yalnız kasetlerde çalışır. Spotify şarkıları için Ayarlar > Ses motoru'ndan Librespot'u seç."
      : "Seçtiğin, sonraki şarkılarda da kendiliğinden geçerli olur.")
  );
}

export function setTempo(m: TempoMode) {
  setSetting("tempo", m);
  if (m === "off") return;
  if (paused()) toast(paused()!.toLocaleUpperCase("tr-TR"), "info");
  else if (needsLibrespot() && player.get().source !== "kaset")
    toast("SPOTIFY ŞARKILARINDA HIZ YALNIZ LIBRESPOT MOTORUYLA DEĞİŞİR", "info", { label: "SES MOTORU", run: () => go({ page: "settings", tab: "motor" }) }, 7000);
}

/** SLOWED + REVERB tuşu: aç/kapat. */
export const pressSlowed = () => setTempo(settings.get().tempo === "slowrev" ? "off" : "slowrev");
/** SPEED UP tuşu: sırayla Speed Up + Reverb, Speed Up, Normal. */
export const pressSpeedUp = () => setTempo(nextFast(settings.get().tempo));
/** Speed Up tuşunun üstünde yazan ad. */
export const speedUpLabel = (m: TempoMode) => (isFast(m) ? TEMPO[m].label : "Speed Up");
