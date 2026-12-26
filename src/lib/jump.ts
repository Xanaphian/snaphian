// "Çalan şarkıya git": şarkının çaldığı liste, albüm ya da sanatçı açılır, satırı ekrana getirilir.
import { library } from "./library";
import { player, playingContext } from "./player";
import { idFromUri } from "./spotify";
import { soloist } from "./soloist";
import { createStore } from "./store";
import { go, routeKey, toast, ui, type Route } from "./ui";

/** Şarkı listesi yüklenince bu şarkının satırına kayar ve bunu boşaltır. */
export const jump = createStore<{ uri: string }>({ uri: "" });

function placeOf(): Route | null {
  const { item } = soloist.get();
  if (player.get().source === "kaset") return { page: "kaset" };
  const c = playingContext() ?? "";
  if (c === `spotify:user:${library.get().me?.id}:collection` || c === "spotify:collection:tracks") return { page: "liked" };
  const m = /^spotify:(playlist|album|artist|show):/.exec(c);
  if (m) return { page: m[1], id: idFromUri(c) } as Route;
  // Aramadan ya da öneriyle açıldı: bir listesi yok, albümüne gidilir
  const al = item?.album?.uri ?? "";
  if (al.startsWith("spotify:album:")) return { page: "album", id: idFromUri(al) };
  if (al.startsWith("spotify:show:")) return { page: "show", id: idFromUri(al) };
  return item ? { page: "queue" } : null;
}

let clearT: number | undefined;
export function jumpToPlaying() {
  const to = placeOf();
  if (!to) return toast("ŞU AN BİR ŞEY ÇALMIYOR", "info");
  jump.set({ uri: soloist.get().item?.uri ?? "" });
  if (ui.get().view !== "app") ui.set({ view: "app" });
  if (routeKey(ui.get().route) !== routeKey(to)) go(to);
  // Sayfada bu şarkı yoksa istek sonradan açılan başka bir listeyi kaydırmasın
  clearTimeout(clearT);
  clearT = window.setTimeout(() => jump.set({ uri: "" }), 15_000);
}
