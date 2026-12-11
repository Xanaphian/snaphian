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
import { fetchMeta } from "./fillMeta";
import type { Track } from "./types";
import { isTauri, logLine } from "./tauri";
import { toast } from "./ui";

/** Kaç kendi şarkından sonra bir mix şarkısı girsin. */
const EVERY = 2;

/** note: son denemede şarkı eklenemediyse nedeni (tuşun altında görünür). */
export const smartMix = createStore<{ added: number; busy: boolean; last: string; note: string }>({ added: 0, busy: false, last: "", note: "" });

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

function fail(note: string, quiet: boolean) {
  logLine(`smartmix: ${note}`);
  smartMix.set({ note });
  if (!quiet) toast(`AKILLI MİX: ${note.toLocaleUpperCase("tr-TR")}`, "info");
}

async function inject(quiet: boolean) {
  const s = soloist.get();
  const it = s.item;
  if (smartMix.get().busy) return;
  if (!it?.uri.startsWith("spotify:track:")) return fail("Çalan bir Spotify şarkısı yok", quiet);
  // Sırada henüz çalmamış bir mix şarkısı varsa yenisini yığma.
  if (s.upcoming.some((q) => mixUris.has(q.item.uri))) return;
  if (recentRequests(10 * 60_000) > 150) return fail("Spotify yoğun, biraz sonra denenecek", quiet);
  smartMix.set({ busy: true, note: "" });
  try {
    let seed = toTrack(it);
    // Spotify çalan şarkıyı çoğu zaman sanatçı kimliği olmadan verir; öneri motoru sanatçı
    // kimliğiyle çalışır. Eksikse şarkının kendisinden tamamla.
    if (!seed.artists[0]?.id) {
      const meta = await fetchMeta(it.uri);
      if (meta?.artists?.length) seed = toTrack({ ...it, artists: meta.artists, album: it.album ?? meta.album, cover: it.cover ?? meta.cover });
    }
    const main = seed.artists[0]?.id;
    if (!main) return fail("Şarkının sanatçısı okunamadı", quiet);
    let pool = pools.get(main);
    if (!pool?.length) {
      pool = await buildRadio(seed, 30).catch((e) => (logLine(`smartmix: ${e}`), [] as Track[]));
      if (pool.length) pools.set(main, pool);
      if (pools.size > 40) pools.delete(pools.keys().next().value!);
    }
    if (!settings.get().smartMix || soloist.get().item?.uri !== it.uri) return; // bu arada kapandı / şarkı değişti
    const skip = new Set([...played, ...mixUris, ...soloist.get().upcoming.map((q) => q.item.uri), it.uri]);
    const fresh = pool.filter((t) => !skip.has(t.uri) && t.playable !== false);
    // "başka şarkılar": önce başka sanatçılar, yoksa aynı sanatçının bilmediğin şarkıları
    const others = fresh.filter((t) => t.artists[0]?.id !== main);
    const list = (others.length ? others : fresh).slice(0, 15);
    if (!list.length) return fail(pool.length ? "Yakın şarkıların hepsi zaten çalındı" : "Bu şarkıya yakın şarkı bulunamadı", quiet);
    const pick = list[Math.floor(Math.random() * list.length)];
    // (tarayıcı önizlemesinde ses motoru yok: orada eklenmiş say)
    if (!send("add_to_queue", { uri: pick.uri }) && isTauri) return fail("Ses motoruna ulaşılamadı", quiet);
    mixUris.add(pick.uri);
    const label = `${pick.name} · ${pick.artists.map((a) => a.name).join(", ")}`;
    logLine(`smartmix: sıraya eklendi ${pick.uri} (${pool.length} aday)`);
    smartMix.set({ added: smartMix.get().added + 1, last: label, note: "" });
    toast(`AKILLI MİX: ${pick.name.toLocaleUpperCase("tr-TR")} SIRAYA KARIŞTI`, "ok");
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
  smartMix.set({ note: "" });
  toast("AKILLI MİX AÇIK: DİNLEDİĞİN TÜRDE ŞARKILAR SIRAYA KARIŞACAK", "ok");
  if (active()) inject(false);
}

let lastUri = "";
/** Açılışta tuş zaten açıksa ilk şarkıda hemen bir şarkı karışsın (iki şarkı beklemesin). */
let sinceMix = EVERY - 1;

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
