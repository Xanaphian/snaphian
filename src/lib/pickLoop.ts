// Seçili şarkılar döngüsü: bir listede yalnız işaretlenen şarkılar (ör. 1., 3. ve 5.) sırayla
// ve başa sararak çalar. Ayarlardan ("Seçili şarkılar döngüsü") açılınca şarkı listelerinde her
// satırın solunda bir seçim kutusu çıkar.
import { createStore } from "./store";
import { settings } from "./settings";
import { send, soloist } from "./soloist";
import { isSilentRead, player, playSpotify } from "./player";
import { toast } from "./ui";

/** uris: döngüdeki şarkılar (boşsa döngü yok). ownRepeat: bağlam tekrarını döngü mü açtı. */
export const pickLoop = createStore<{ uris: string[]; ownRepeat: boolean }>({ uris: [], ownRepeat: false });

export const pickLoopActive = () => pickLoop.get().uris.length > 0 && player.get().source === "spotify";

/** Seçilen şarkıları (verilen sırayla) döngüde çal; start verilirse ondan başlar. */
export async function playPickLoop(uris: string[], start?: string) {
  const list = [...new Set(uris)].filter(Boolean);
  if (!list.length) return;
  // radio verilmez: önerilen sıra ve Akıllı Mix döngüye şarkı karıştırmasın
  pickLoop.set({ uris: list, ownRepeat: false });
  await playSpotify({ uris: list, startUri: start && list.includes(start) ? start : list[0] });
  if (soloist.get().repeat !== "context") {
    send("set_repeat_track", { enabled: false });
    send("set_repeat_context", { enabled: true });
    pickLoop.set({ ownRepeat: true });
  }
  toast(list.length === 1 ? "1 ŞARKI DÖNGÜDE" : `${list.length} SEÇİLİ ŞARKI DÖNGÜDE`, "ok");
}

/** Döngüyü bitir: döngünün açtığı tekrarı geri kapatır, çalan şarkı sürer. */
export function stopPickLoop(quiet = false) {
  const { uris, ownRepeat } = pickLoop.get();
  if (!uris.length) return;
  pickLoop.set({ uris: [], ownRepeat: false });
  if (ownRepeat && soloist.get().repeat === "context") send("set_repeat_context", { enabled: false });
  if (!quiet) toast("SEÇİLİ ŞARKI DÖNGÜSÜ BİTTİ", "info");
}

let lastUri = "";

export function initPickLoop() {
  // Döngü dışında bir şarkı çalmaya başladıysa (başka bir şey açıldı) döngü biter.
  soloist.sub(() => {
    if (isSilentRead()) return; // liste okumak için geçici açılan şarkı döngüyü bitirmesin
    const uri = soloist.get().item?.uri ?? "";
    if (!uri || uri === lastUri) return;
    lastUri = uri;
    const { uris } = pickLoop.get();
    if (uris.length && !uris.includes(uri)) stopPickLoop(true);
  });
  player.sub(() => {
    if (player.get().source !== "spotify" && pickLoop.get().uris.length) stopPickLoop(true);
  });
  settings.sub(() => {
    if (!settings.get().pickLoop && pickLoop.get().uris.length) stopPickLoop(true);
  });
}
