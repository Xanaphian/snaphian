// "Liste bitince benzer şarkılar çalsın" kapalıyken: Spotify listenin arkasına kendi önerilerini
// koyar (sırada "autoplay" kaynağıyla görünür). Öneriye geçildiği an müzik durur.
import { esle } from "./esle";
import { isSilentRead, player, radioPending, sleepJustStopped, userPlayMark } from "./player";
import { settings } from "./settings";
import { send, soloist } from "./soloist";
import { toast } from "./ui";

let last = "";
/** Çalan şarkı süresince sırada öneri olarak görülenler (sıra, şarkıdan önce yenilenebilir). */
const auto = new Set<string>();
/** Durduktan sonra kullanıcı yine de çal dedi: bu öneriler artık kesilmez. */
let goOn = false;
let playAt = 0;

function check() {
  const s = soloist.get();
  if (isSilentRead()) return;
  const uri = s.item?.uri ?? "";
  // Kullanıcı yeni bir şey açtı: eski sıranın önerileri artık geçersiz
  if (userPlayMark().at !== playAt) {
    playAt = userPlayMark().at;
    auto.clear();
    goOn = false;
  }
  const own = auto.has(uri);
  if (uri !== last) {
    const first = !last;
    last = uri;
    if (!own) goOn = false;
    else if (!first && !goOn && !settings.get().autoplayOn && !radioPending() && !esle.get().following && !sleepJustStopped() && player.get().source === "spotify") {
      goOn = true;
      send("pause");
      toast("LİSTE BİTTİ", "info");
    }
    auto.clear();
  }
  for (const q of s.upcoming) if (q.source === "autoplay") auto.add(q.item.uri);
}

export function initAutoplayStop() {
  soloist.sub(check);
}
