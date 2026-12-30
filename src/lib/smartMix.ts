// Akıllı Mix: dinlediğin şarkıya yakın (öneri motoru, radio.ts) şarkılar Spotify sırasına karışır.
//  - Liste / albüm çalarken: her şarkıdan sonra bir yakın şarkı araya girer (liste, mix, liste…).
//  - Tek şarkı açınca (liste yok): hemen o tarzda birkaç şarkı sıraya girer ve sıra azaldıkça
//    tamamlanır; sıra o şarkının havasında sürer.
// Sıraya eklenen şarkı listenin sıradaki şarkısından önce çalar.
import { createStore } from "./store";
import { settings, setSetting } from "./settings";
import { soloist, send, type NowItem } from "./soloist";
import { player, isSilentRead, toggleShuffle } from "./player";
import { buildRadio } from "./radio";
import { isHidden } from "./hidden";
import { recentRequests } from "./spotify";
import { fetchMeta } from "./fillMeta";
import type { Track } from "./types";
import { isTauri, logLine } from "./tauri";
import { toast } from "./ui";
import { pickLoopActive } from "./pickLoop";

/** Tek şarkı modunda sırada hep bu kadar mix şarkısı beklesin. */
const SINGLE_AHEAD = 4;
/** Eklenen ama henüz çalmamış bir şarkı bu süreden sonra beklemede sayılmaz (sıra temizlenmiş olabilir). */
const PENDING_MS = 25 * 60_000;

/** note: son denemede şarkı eklenemediyse nedeni (tuşun altında görünür). */
export const smartMix = createStore<{ added: number; busy: boolean; last: string; note: string }>({ added: 0, busy: false, last: "", note: "" });

/** Bu oturumda Akıllı Mix'in sıraya koyduğu şarkılar. */
const mixUris = new Set<string>();
/** Sıraya eklenip henüz çalmamış mix şarkıları (eklenme zamanı). Spotify'ın sıra bilgisi her
 *  motorda gelmiyor; kaç şarkının beklediğini kendimiz de tutarız. */
const pendingMix = new Map<string, number>();
function pendingCount(): number {
  const now = Date.now();
  const up = soloist.get().upcoming;
  for (const [u, at] of pendingMix) {
    // sıra bilgisi geliyorsa ve şarkı sırada yoksa (atlandı / temizlendi) bekleyen sayılmaz
    // (yeni eklenen şarkı Spotify'ın sıra bilgisine birkaç saniye sonra düşer: o arada silme)
    if (now - at > PENDING_MS || (now - at > 15_000 && up.length > 0 && !up.some((q) => q.item.uri === u))) pendingMix.delete(u);
  }
  return pendingMix.size;
}

/** Sırada bekleyen mix şarkıları, eklenme sırasıyla. */
export const pendingMixUris = () => (pendingCount(), [...pendingMix.keys()]);

/** Bir liste ya da albüm mü çalıyor (yoksa tek şarkı / öneri sırası). */
const inList = () => /^spotify:(playlist|album|show|user:[^:]+:collection)/.test(soloist.get().contextUri ?? "");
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
  // seçili şarkı döngüsünde araya başka şarkı girmesin
  return settings.get().smartMix && player.get().source === "spotify" && !isSilentRead() && !pickLoopActive();
}

function fail(note: string, quiet: boolean) {
  logLine(`smartmix: ${note}`);
  smartMix.set({ note });
  if (!quiet) toast(`AKILLI MİX: ${note.toLocaleUpperCase("tr-TR")}`, "info");
}

/** Mix'in elle başlatılan bir öneri sırasıyla çakışmaması için: sırada zaten çok şarkı varsa
 *  (uygulamanın 60 şarkılık önerilen sırası gibi) tek şarkı modu sıra eklemez. */
const longQueue = () => soloist.get().upcoming.filter((q) => !mixUris.has(q.item.uri)).length >= 10;

async function inject(quiet: boolean, count = 1) {
  const s = soloist.get();
  const it = s.item;
  if (smartMix.get().busy) return;
  if (!it?.uri.startsWith("spotify:track:")) return fail("Çalan bir Spotify şarkısı yok", quiet);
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
    const fresh = pool.filter((t) => !skip.has(t.uri) && t.playable !== false && !isHidden(t));
    // Liste çalarken "başka şarkılar": önce başka sanatçılar. Tek şarkıda o sanatçı da karışabilir.
    const others = fresh.filter((t) => t.artists[0]?.id !== main);
    const list = (count === 1 && others.length ? others : fresh).slice(0, 20);
    if (!list.length) return fail(pool.length ? "Yakın şarkıların hepsi zaten çalındı" : "Bu şarkıya yakın şarkı bulunamadı", quiet);
    const picks: Track[] = [];
    const bag = list.slice();
    while (picks.length < count && bag.length) picks.push(bag.splice(Math.floor(Math.random() * bag.length), 1)[0]);
    let n = 0;
    for (const pick of picks) {
      // (tarayıcı önizlemesinde ses motoru yok: orada eklenmiş say)
      if (!send("add_to_queue", { uri: pick.uri }) && isTauri) {
        if (!n) return fail("Ses motoruna ulaşılamadı", quiet);
        break;
      }
      mixUris.add(pick.uri);
      pendingMix.set(pick.uri, Date.now());
      n++;
    }
    const first = picks[0];
    const label = `${first.name} · ${first.artists.map((a) => a.name).join(", ")}`;
    logLine(`smartmix: sıraya ${n} şarkı eklendi (${pool.length} aday)`);
    const firstEver = smartMix.get().added === 0;
    smartMix.set({ added: smartMix.get().added + n, last: label, note: "" });
    // her şarkıda bildirim yorucu olur: ilkinde ve toplu eklemede söyle; sonrası tuşun altında ve sırada MİX etiketiyle görünür
    if (!quiet || firstEver || n > 1) toast(n > 1 ? `AKILLI MİX: ${seed.artists[0]?.name.toLocaleUpperCase("tr-TR")} TARZINDA ${n} ŞARKI SIRAYA GİRDİ` : `AKILLI MİX: ${first.name.toLocaleUpperCase("tr-TR")} SIRAYA KARIŞTI`, "ok");
    window.setTimeout(() => send("get_queue", { limit: 0 }), 1200);
  } finally {
    smartMix.set({ busy: false });
  }
}

/** Çalan şarkı değişince (ya da tuş açılınca) ne kadar mix gerektiğine karar verir. */
function step(quiet: boolean) {
  if (!active()) return;
  const uri = soloist.get().item?.uri ?? "";
  if (!uri.startsWith("spotify:track:")) return quiet ? undefined : fail("Çalan bir Spotify şarkısı yok", quiet);
  if (inList()) {
    // liste: her kendi şarkısından sonra bir mix; mix çalarken sıradaki liste şarkısı gelir
    if (mixUris.has(uri) || pendingCount() > 0) return;
    inject(quiet, 1);
    return;
  }
  // tek şarkı / bağlamsız: sırada hep birkaç o tarzda şarkı beklesin
  if (longQueue()) return;
  const need = SINGLE_AHEAD - pendingCount();
  if (need >= 2 || (need > 0 && !mixUris.has(uri))) inject(quiet, need);
}

export function toggleSmartMix() {
  const on = !settings.get().smartMix;
  setSetting("smartMix", on);
  if (!on) {
    toast("AKILLI MİX KAPALI", "info");
    return;
  }
  smartMix.set({ note: "" });
  toast("AKILLI MİX AÇIK: DİNLEDİĞİN TÜRDE ŞARKILAR SIRAYA KARIŞACAK", "ok");
  step(false);
}

/** Akıllı Mix yalnız Spotify çalarken iş görür; kasette karıştırma düğmesini yakmaz. */
export const mixLit = () => settings.get().smartMix && player.get().source !== "kaset";

/**
 * Karıştırma düğmesi. Düğme Akıllı Mix yüzünden de yandığı için, mix açıkken tıklama ikisini birden
 * kapatır: yanan düğme her zaman aynı yerden söner. (Yalnız birini değiştirmek için sağ tık menüsü var.)
 */
export function pressShuffle() {
  if (!mixLit()) return toggleShuffle();
  toggleSmartMix();
  if (soloist.get().shuffle) toggleShuffle();
}

let lastUri = "";

export function initSmartMix() {
  soloist.sub(() => {
    if (isSilentRead()) return;
    const uri = soloist.get().item?.uri ?? "";
    if (!uri || uri === lastUri) return;
    lastUri = uri;
    played.unshift(uri);
    played.length = Math.min(played.length, 200);
    pendingMix.delete(uri); // çalmaya başladı
    if (!active()) return;
    // şarkı yeni başladı: bağlam bilgisi otursun diye kısa bekle, sonra sıradakinden önce ekle
    window.setTimeout(() => soloist.get().item?.uri === uri && step(true), 1500);
  });
}
