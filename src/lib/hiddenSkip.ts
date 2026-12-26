// Gizlenen şarkı sırada gelince atlar. Kullanıcı "Önceki"ye basıp gizli bir şarkıya düştüyse
// geriye doğru, yoksa ileriye doğru geçilir.
import { soloist, send } from "./soloist";
import { isSilentRead, lastSkipDir, player, sleepJustStopped } from "./player";
import { settings } from "./settings";
import { esle } from "./esle";
import { pickLoopActive } from "./pickLoop";
import { isExplicit, noteExplicit } from "./explicit";
import { hiddenAllowed, isBlocked, isHidden } from "./hidden";
import { idFromUri, sp } from "./spotify";
import { logLine } from "./tauri";
import { toast } from "./ui";

/** Art arda bu kadar gizli şarkı gelirse (bütün liste gizli) atlamayı bırakıp duraklat. */
const MAX_SKIPS = 12;
let last = "";
let skips = 0;
let pausedAt = -1e9;

/** "Müstehcen şarkıları çalma" açıkken: çalan ve sıradaki şarkının işareti bilinmiyorsa sor. */
const asked = new Set<string>();
function learn(uri: string | undefined) {
  if (!uri?.startsWith("spotify:track:") || isExplicit(uri) !== undefined || asked.has(uri)) return;
  asked.add(uri);
  sp.track(idFromUri(uri)).then(
    (t) => {
      noteExplicit(uri, !!t?.explicit); // yönlendirilen şarkı başka adresle dönebilir
      check();
    },
    () => window.setTimeout(() => asked.delete(uri), 60_000),
  );
}

function check() {
  const s = soloist.get();
  const it = s.item;
  if (!it || isSilentRead() || sleepJustStopped() || player.get().source !== "spotify") return;
  // Yalnız çalarken: açılışta duraklatılmış gösterilen son şarkı kendiliğinden değişmesin
  if (s.status !== "playing" && s.status !== "buffering") return;
  if (settings.get().noExplicit) {
    learn(it.uri);
    learn(s.upcoming[0]?.item.uri);
  }
  if (!isHidden(it)) {
    last = "";
    skips = 0;
    return;
  }
  // Eşlikte herkes aynı şarkıyı dinler; elle seçilen döngüdeki şarkılar da bilerek seçilmiştir
  if (it.uri === last || hiddenAllowed(it.uri) || esle.get().following || pickLoopActive()) return;
  if (isBlocked(it) && !s.upcoming.length) {
    if (performance.now() - pausedAt < 1500) return; // durdurma komutu yolda
    pausedAt = performance.now();
    send("pause"); // geçilecek şarkı yok; yeniden çal denirse yine durur
    toast("MÜSTEHCEN İŞARETLİ ŞARKILAR KAPALI (AYARLAR > GÖRÜNÜM)", "info");
    return;
  }
  last = it.uri;
  if (++skips > MAX_SKIPS) {
    skips = 0;
    send("pause");
    toast("BU SIRADAKİ ŞARKILARIN HEPSİ GİZLİ", "info");
    return;
  }
  if (isBlocked(it) && skips === 1) toast("MÜSTEHCEN İŞARETLİ ŞARKI ATLANDI (AYARLAR > GÖRÜNÜM)", "info");
  logLine(`hidden: atlandı ${it.uri}`);
  send(lastSkipDir() === "prev" ? "skip_prev" : "skip_next");
}

export function initHiddenSkip() {
  soloist.sub(check);
  settings.sub(check); // çalan şarkı şimdi gizlendiyse hemen geç
}
