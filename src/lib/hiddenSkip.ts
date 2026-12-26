// Gizlenen şarkı sırada gelince atlar. Kullanıcı "Önceki"ye basıp gizli bir şarkıya düştüyse
// geriye doğru, yoksa ileriye doğru geçilir.
import { soloist, send } from "./soloist";
import { isSilentRead, lastSkipDir, player, sleepJustStopped } from "./player";
import { settings } from "./settings";
import { esle } from "./esle";
import { pickLoopActive } from "./pickLoop";
import { hiddenAllowed, isHidden } from "./hidden";
import { logLine } from "./tauri";
import { toast } from "./ui";

/** Art arda bu kadar gizli şarkı gelirse (bütün liste gizli) atlamayı bırakıp duraklat. */
const MAX_SKIPS = 12;
let last = "";
let skips = 0;

function check() {
  const s = soloist.get();
  const it = s.item;
  if (!it || isSilentRead() || sleepJustStopped() || player.get().source !== "spotify") return;
  // Yalnız çalarken: açılışta duraklatılmış gösterilen son şarkı kendiliğinden değişmesin
  if (s.status !== "playing" && s.status !== "buffering") return;
  if (!isHidden(it)) {
    last = "";
    skips = 0;
    return;
  }
  // Eşlikte herkes aynı şarkıyı dinler; elle seçilen döngüdeki şarkılar da bilerek seçilmiştir
  if (it.uri === last || hiddenAllowed(it.uri) || esle.get().following || pickLoopActive()) return;
  last = it.uri;
  if (++skips > MAX_SKIPS) {
    skips = 0;
    send("pause");
    toast("BU SIRADAKİ ŞARKILARIN HEPSİ GİZLİ", "info");
    return;
  }
  logLine(`hidden: atlandı ${it.uri}`);
  send(lastSkipDir() === "prev" ? "skip_prev" : "skip_next");
}

export function initHiddenSkip() {
  soloist.sub(check);
  settings.sub(check); // çalan şarkı şimdi gizlendiyse hemen geç
}
