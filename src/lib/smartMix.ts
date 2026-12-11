// Akıllı Mix: kendi listeni dinlerken araya dinlediğin türde başka şarkılar karışır.
// Her iki şarkıda bir, çalan şarkıya yakın (öneri motoru, radio.ts) bir şarkı rastgele seçilip
// Spotify sırasına eklenir; sıraya eklenen şarkı listenin sıradaki şarkısından önce çalar.
// Liste başa dönünce hep aynı şarkılar çalıyormuş hissi azalsın diye.
import { createStore } from "./store";
import { settings, setSetting } from "./settings";
import { soloist, send, type NowItem } from "./soloist";
import { player, isSilentRead } from "./player";
import { buildRadio } from "./radio";
import { recentRequests } from "./spotify";
import type { Track } from "./types";
import { logLine } from "./tauri";
import { toast } from "./ui";

/** Kaç kendi şarkından sonra bir mix şarkısı girsin. */
const EVERY = 2;

export const smartMix = createStore<{ added: number; busy: boolean; last: string }>({ added: 0, busy: false, last: "" });

/** Bu oturumda Akıllı Mix'in sıraya koyduğu şarkılar. */
const mixUris = new Set<string>();
/** Son çalınan şarkılar (aynı şarkı tekrar önerilmesin). */
const played: string[] = [];
/** Sanatçıya göre aday havuzu: her şarkıda yeniden kurulmasın (Spotify istek sınırı). */
const pools = new Map<string, Track[]>();

const idOf = (uri?: string) => uri?.split(":").pop() ?? "";
const toTrack = (it: NowItem): Track => ({
  id: idOf(it.uri),
  uri: it.uri,
  name: it.name,
  artists: it.artists.map((a) => ({ id: idOf(a.uri), name: a.name, uri: a.uri ?? "" })),
  album: it.album ? { id: idOf(it.album.uri) || it.album.name, name: it.album.name, uri: it.album.uri ?? "", images: it.cover ? [{ url: it.cover }] : [] } : undefined,
  duration_ms: it.durationMs,
  type: "track",
});

export const isMixTrack = (uri?: string) => !!uri && mixUris.has(uri);

function active(): boolean {
  return settings.get().smartMix && player.get().source === "spotify" && !isSilentRead();
}

async function inject(quiet: boolean) {
  const s = soloist.get();
  const it = s.item;
  if (!it?.uri.startsWith("spotify:track:") || smartMix.get().busy) return;
  // Sırada henüz çalmamış bir mix şarkısı varsa yenisini yığma.
  if (s.upcoming.some((q) => mixUris.has(q.item.uri))) return;
  if (recentRequests(10 * 60_000) > 150) return logLine("smartmix: istek sınırına yakın, atlandı");
  const seed = toTrack(it);
  const key = seed.artists[0]?.id || seed.artists[0]?.name || seed.id;
  if (!key) return;
  smartMix.set({ busy: true });
  try {
    let pool = pools.get(key);
    if (!pool) {
      pool = await buildRadio(seed, 30).catch((e) => (logLine(`smartmix: ${e}`), [] as Track[]));
      pools.set(key, pool);
      if (pools.size > 40) pools.delete(pools.keys().next().value!);
    }
    if (!settings.get().smartMix || soloist.get().item?.uri !== it.uri) return; // bu arada kapandı / şarkı değişti
    const skip = new Set([...played, ...mixUris, ...soloist.get().upcoming.map((q) => q.item.uri), it.uri]);
    const fresh = pool.filter((t) => !skip.has(t.uri) && t.playable !== false);
    // "başka şarkılar": önce başka sanatçılar, yoksa aynı sanatçının bilmediğin şarkıları
    const others = fresh.filter((t) => t.artists[0]?.id !== seed.artists[0]?.id);
    const list = (others.length ? others : fresh).slice(0, 15);
    if (!list.length) {
      if (!quiet) toast("AKILLI MİX: BU ŞARKIYA YAKIN YENİ ŞARKI BULUNAMADI", "info");
      return;
    }
    const pick = list[Math.floor(Math.random() * list.length)];
    mixUris.add(pick.uri);
    send("add_to_queue", { uri: pick.uri });
    smartMix.set({ added: smartMix.get().added + 1, last: `${pick.name} · ${pick.artists.map((a) => a.name).join(", ")}` });
    if (!quiet) toast(`AKILLI MİX: ${pick.name.toLocaleUpperCase("tr-TR")} SIRAYA KARIŞTI`, "ok");
    window.setTimeout(() => send("get_queue", { limit: 0 }), 1200);
  } finally {
    smartMix.set({ busy: false });
  }
}

export function toggleSmartMix() {
  const on = !settings.get().smartMix;
  setSetting("smartMix", on);
  if (!on) {
    toast("AKILLI MİX KAPALI", "info");
    return;
  }
  sinceMix = 0;
  toast("AKILLI MİX AÇIK: DİNLEDİĞİN TÜRDE ŞARKILAR SIRAYA KARIŞACAK", "ok");
  if (active()) inject(true);
}

let lastUri = "";
let sinceMix = 0;

export function initSmartMix() {
  soloist.sub(() => {
    if (isSilentRead()) return;
    const uri = soloist.get().item?.uri ?? "";
    if (!uri || uri === lastUri) return;
    lastUri = uri;
    played.unshift(uri);
    played.length = Math.min(played.length, 200);
    if (!active()) return;
    if (mixUris.has(uri)) {
      sinceMix = 0; // mix şarkısı çalıyor: sayaç baştan
      return;
    }
    if (++sinceMix >= EVERY) {
      sinceMix = 0;
      // şarkı yeni başladı: Spotify'a nefes aldır, sonra sıradakinden önce ekle
      window.setTimeout(() => active() && soloist.get().item?.uri === uri && inject(true), 4000);
    }
  });
}
