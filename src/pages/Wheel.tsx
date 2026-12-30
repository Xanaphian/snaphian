// Deneysel "Çark" görünümü: ortada çarkla sürülen taşınabilir bir çalar. Yanında iki küçük
// pencere: PL (çalma listeleri, tıklayınca sola açılır) ve JAM·VS (çalan şarkı + sıra +
// görselleştirici, tıklayınca sağa açılır).
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import { Cover, useRetryOnline } from "../components/common";
import { Spectrum } from "../components/Visualizer";
import { openFxMenu, fxLabel } from "../components/Layout";
import { InfoLcd } from "../components/InfoLcd";
import { isMixTrack, smartMix, toggleSmartMix } from "../lib/smartMix";
import { enterMini } from "../lib/window";
import { WheelVolume } from "./WheelVolume";
import { JamMiniView, PlMiniView } from "./WheelMini";
import { applySkinToPage, skinRackVars, skinVars } from "../lib/wheelSkin";
import { WingShape } from "./WheelWing";
import { WheelLibrary, orderPlaylists, type WOpt } from "./WheelLibrary";
import { coverItems } from "../lib/playlistCover";
import { useFilled } from "../lib/fillMeta";
import { dragWindow, startClickThrough } from "../lib/clickThrough";
import { invoke, isTauri, openUrl } from "../lib/tauri";
import { NOW_FULL, NowVariant } from "./WheelNow";
import { SalonView, salonSelect } from "../components/Salon";
import { salon, stepSel as salonStep } from "../lib/salon";
import { profilePlaylists } from "../lib/profiles";

/** Önizleme: ?np=1..10 ile şimdi çalıyor düzeni */
/** Şimdi çalıyor düzeni (Enes 3'ü seçti; ?np=N önizleme için). */
type SearchFilter = "all" | "track" | "artist" | "album" | "playlist";
const SEARCH_FILTERS: [SearchFilter, string][] = [
  ["all", "Tümü"],
  ["track", "Şarkı"],
  ["artist", "Sanatçı"],
  ["album", "Albüm"],
  ["playlist", "Liste"],
];
const NP = Number(new URLSearchParams(location.search).get("np") || 3);
/** Bu kadar süre hiçbir tuşa basılmazsa şimdi çalıyor ekranı gelir. */
const IDLE_MS = 7000;
/** Kapalı pencere tasarımı önizlemesi (?mini=1..10). */
const MINI = Number(new URLSearchParams(location.search).get("mini") || 0);
const SHAPE = Number(new URLSearchParams(location.search).get("shape") || 29);
/** Ses kontrolü önizlemesi (?vol=1..10). */
const VOL = Number(new URLSearchParams(location.search).get("vol") || 5);
/** Profilim düzeni önizlemesi (?prof=1..10); yoksa ayardaki. */
const PROF = Number(new URLSearchParams(location.search).get("prof") || 0);
/** Enes'in seçtiği: ortada fotoğraf (4 Merkez), altta tek satır özet (10 Sade). */
const PROF_HEAD = 4,
  PROF_BAND = 10;
import { QuickSettings } from "../components/QuickSettings";
import { QueueList, useQueueMenuGuard, type QItem, type QueueNav } from "../components/QueueList";
import { PatchNotesButton, useUnseenNotes } from "../components/PatchNotes";
import { openPatchNotes } from "../lib/patchNotes";
import { useStore } from "../lib/store";
import { isOwn, library, listEdits, loadLibrary, signedOut } from "../lib/library";
import { kaset, playKaset, coverSrc, moveKaset, jumpKaset, removeTracks, saveTapes } from "../lib/kaset";
import { soloist, type QueueEntry } from "../lib/soloist";
import { settings, setSetting } from "../lib/settings";
import {
  addToSpotifyQueue,
  clearUpcoming,
  likesChanged,
  next,
  player,
  playFromUpcoming,
  playSpotify,
  positionNow,
  prev,
  refreshLiked,
  removeFromUpcoming,
  seek,
  seekBy,
  setLiked,
  setSpotifyUpcoming,
  setVolume,
  startRadio,
  toggleShuffle,
  togglePlay,
  useNow,
  shownUpcoming,
} from "../lib/player";
import { TEMPO, isFast } from "../lib/tempo";
import { pressSlowed, pressSpeedUp, speedUpLabel } from "../lib/tempoApply";
import { removeFromKasetQueue, setFx, setFx16d } from "../lib/kaset";
import { hideItems } from "../lib/trackMenu";
import { collectionItems } from "../lib/collectionMenu";
import { kindOf, remember } from "../lib/recentOpened";
import { MIX_EVENT } from "../components/MixMaker";
import { outputChoices, outputLabel, outputs, refreshOutputs, setOutput } from "../lib/output";
import { FX_AMOUNTS, FX_LIST, FxHero, InfoHero, ProfileBand, ProfileHead, TopHero, ago, profStats, type TopRange } from "./WheelExtras";
import { pickSquarePhoto } from "../lib/playlistCover";
import { clearApiCache } from "../lib/spotify";
import { history } from "../lib/history";
import { eqActive } from "../lib/eq";
import { folderMenu, groupLists, moveToFolderMenu, togglePin as togglePinId } from "../lib/folders";
import { listenerType, recapImage, recapOf, recapYears } from "../lib/recap";
import { privacy, togglePrivate } from "../lib/privacy";
import { canLike, LIKED_TAPE, likedKasetIds, tapeIds } from "../lib/kasetLikes";
import { allLiked } from "../lib/liked";
import { BROWSE } from "../lib/browse";
import { epDone, epPercent, epStart, newEpisodes, savedEpisodes } from "../lib/episodes";
import { genreCounts, inGenre, learnGenres } from "../lib/genres";
import { dailyMix, latestReleases, loadMix, mixCover, momentMix, momentTitle, mixById, moreMixes, weeklyDiscover, type MixInfo } from "../lib/discover";
import { bestImage, idFromUri, openLink, rateLimitedFor, sp, type SpotifyError } from "../lib/spotify";
import { cachedTracks, learnOrPlay, silentLearn, type Learned } from "../lib/contextTracks";
import { getLyrics, type Lyrics } from "../lib/lyrics";
import { LyricWords, useLyricSync } from "../components/FlowLyrics";
import { linkJob, runLinkImport } from "../lib/linkImport";
import { askConfirm, askText, go, openMenu, toast, toastError, ui, userOpen, type MenuItem } from "../lib/ui";
import type { Playlist, Track } from "../lib/types";
import { artistStats, fmtPlays } from "../lib/stats";

interface TrackRef {
  uri: string;
  artists: { name: string; uri?: string }[];
  album?: { name: string; uri?: string };
}

interface Row {
  key: string;
  label: string;
  sub?: string;
  cover?: string;
  /** sağda ">" işareti: içine girilir */
  more?: boolean;
  /** sağda gösterilen durum (KARIŞTIR: AÇIK gibi) */
  value?: string;
  /** şarkı satırı: sağ tık menüsü için */
  track?: TrackRef;
  /** Sırada ekranında sıradaki konumu */
  qi?: number;
  /** çalma listesi satırı: sağ tıkta sabitle */
  pl?: Playlist;
  /** kaset şarkısı: sağ tıkta kasetten çıkar / kitaplıktan kaldır */
  kid?: string;
  /** yuvarlak kapak (sanatçı) */
  round?: boolean;
  /** kapak yerine simge (Bu şarkı, Ses efektleri) */
  icon?: string;
  run: () => void;
}

type Screen =
  | { kind: "menu" }
  | { kind: "playlists" }
  | { kind: "tapes" }
  | { kind: "now" }
  | { kind: "lyrics" }
  | { kind: "queue" }
  | { kind: "info" }
  | { kind: "profile" }
  | { kind: "fx" }
  | { kind: "output" }
  | { kind: "salon" }
  | { kind: "top"; what: "tracks" | "artists" }
  | { kind: "list"; id: string; title: string };

interface ListData {
  title: string;
  rows: Row[];
  loading: boolean;
  error?: string;
  /** liste boşken gösterilecek not */
  empty?: string;
}

type ArtTab = "top" | "albums" | "liked";
const ART_TABS: [ArtTab, string][] = [
  ["top", "En çok dinlenen"],
  ["albums", "Albümler"],
  ["liked", "Beğendiklerin"],
];

/** Uzun listede bir seferde çizilen satır sayısı */
const ROW_STEP = 120;
const STEP_DEG = 22; // çarkta bir satır için gereken dönüş

const names = (a: { name: string }[]) => a.map((x) => x.name).join(", ");

function trackRef(t: Track): TrackRef {
  return { uri: t.uri, artists: t.artists.map((a) => ({ name: a.name, uri: a.uri })), album: t.album ? { name: t.album.name, uri: t.album.uri } : t.show ? { name: t.show.name, uri: t.show.uri } : undefined };
}

const JAM_KEY = "naphian.jamLink";
/** Spotify'ın Jam davet bağlantıları: spotify.link/… kısaltması ya da open.spotify.com/socialsession/… */
function isJamLink(v: string): boolean {
  return /^https:\/\/(spotify\.link\/[\w-]+|spotify\.app\.link\/[\w-]+|open\.spotify\.com\/socialsession\/[\w-]+)/i.test(v);
}
function logLineSafe(m: string) {
  invoke("log_line", { line: m }).catch(() => {});
}
async function readClipboard(): Promise<string> {
  try {
    if (isTauri) return (await invoke<string>("clipboard_text")) ?? "";
    return await navigator.clipboard.readText();
  } catch {
    return "";
  }
}
async function writeClipboard(v: string) {
  try {
    await navigator.clipboard.writeText(v);
  } catch {
    if (isTauri) await invoke("clipboard_set", { text: v }).catch(() => {});
  }
}
function readJamLink(): string {
  try {
    return localStorage.getItem(JAM_KEY) ?? "";
  } catch {
    return "";
  }
}
function writeJamLink(v: string) {
  try {
    if (v) localStorage.setItem(JAM_KEY, v);
    else localStorage.removeItem(JAM_KEY);
  } catch {}
}
function readOpen(key: string, def: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? def : v === "1";
  } catch {
    return def;
  }
}
function saveOpen(key: string, v: boolean) {
  try {
    localStorage.setItem(key, v ? "1" : "0");
  } catch {}
}

/** Yalnız uygulamanın ilk açılışında: son dinlenen bir şarkı varsa "Şimdi çalıyor" açılır. */
let launchShown = false;
function openNowOnLaunch(): boolean {
  if (launchShown) return false;
  launchShown = true;
  if (soloist.get().item || kaset.get().current) return true;
  try {
    return !!localStorage.getItem("naphian.resume");
  } catch {
    return false;
  }
}

export function WheelView() {
  const now = useNow();
  const lib = useStore(library, (s) => ({ playlists: s.playlists, me: s.me, loaded: s.loaded }));
  const tapes = useStore(kaset, (s) => s.library);
  const kq = useStore(kaset, (s) => ({ queue: s.queue, index: s.index }));
  const autoOn = useStore(settings, (x) => x.autoplayOn);
  const rawUp = useStore(soloist, (s) => s.upcoming);
  const upcoming = useFilled(useMemo(() => shownUpcoming(rawUp), [rawUp, autoOn]));
  const sleepOn = useStore(player, (s) => s.sleepAt !== null || s.sleepEndOfTrack);
  const vol = useStore(settings, (s) => s.volume);
  const mixOn = useStore(settings, (s) => !!s.smartMix);
  const mix = useStore(smartMix, (s) => s);
  const quick = useStore(ui, (s) => s.quick);
  const fxOn = useStore(settings, (s) => s.fxMode !== "off" || s.fx16d || (now.source === "kaset" && s.tempo !== "off"));
  const skin = useStore(settings, (s) => ({ finish: s.wheelFinish ?? "alu", color: s.wheelColor ?? "gumus", tarz: s.wheelTarz ?? "", body: s.wheelBody ?? "yeni" }));
  // yeni MP3 çalar: görsel metal gövde, seçilen kaplama ve renkle boyanır (tarz seçiliyken devre dışı)
  const foto = skin.body === "yeni" && skin.finish !== "plain" && !skin.tarz;
  const isK = now.source === "kaset";
  const lsFx = true;
  // kaplama: açılır pencereler ve menüler de çalarla aynı renklerde olsun
  useEffect(() => applySkinToPage(skin.finish, skin.color, skin.tarz), [skin.finish, skin.color, skin.tarz]);
  // Ayarlar şeridi açıkken cihaz şeride değmeyecek kadar aşağı kayar; pencerede aşağıda yer
  // kalmıyorsa altı kesilmesin diye orantılı küçülür (üst kenarı şeridin hemen altında kalır).
  useEffect(() => {
    const app = document.querySelector(".wheel-app") as HTMLElement | null;
    if (!app) return;
    const reset = () => {
      app.style.removeProperty("--qs-shift");
      app.style.removeProperty("--qs-scale");
    };
    if (!quick) return reset();
    const fit = () => {
      const strip = document.querySelector(".qset.wset") as HTMLElement | null;
      const stage = app.querySelector(".wh-stage") as HTMLElement | null;
      const dev = app.querySelector(".wh-device") as HTMLElement | null;
      if (!strip || !stage || !dev) return;
      // yerleşimi kaydırmasız ölç (geçiş animasyonu ölçümü bozmasın)
      stage.style.transition = "none";
      reset();
      const sr = stage.getBoundingClientRect();
      const dr = dev.getBoundingClientRect();
      const top = strip.getBoundingClientRect().bottom + 8;
      const bottom = window.innerHeight - 8;
      let shift = 0,
        scale = 1;
      if (dr.top < top) {
        scale = Math.max(0.5, Math.min(1, (bottom - top) / dr.height));
        // ölçek sahnenin üst ortasından: cihazın üstü tam şeridin altına gelsin
        shift = top - sr.top - (dr.top - sr.top) * scale;
      }
      stage.style.transition = "";
      // translate, sahnenin kendi (yakınlaştırılmış) birimindedir
      const z = parseFloat(stage.style.zoom || "1") || 1;
      app.style.setProperty("--qs-shift", `${Math.ceil(shift / z)}px`);
      app.style.setProperty("--qs-scale", scale.toFixed(4));
    };
    // şerit açılırken kayarak gelir: bir kez hemen, bir kez de yerine oturunca ölç
    const t = setTimeout(fit, 20),
      t2 = setTimeout(fit, 320);
    window.addEventListener("resize", fit);
    return () => {
      clearTimeout(t);
      clearTimeout(t2);
      window.removeEventListener("resize", fit);
    };
  }, [quick]);

  // ---- Cihaz boyu: köşelerden tutup orantılı büyüt / küçült (CSS zoom: her şey birlikte ölçeklenir) ----
  const savedZoom = useStore(settings, (s) => s.wheelScale ?? 1);
  const [liveZoom, setLiveZoom] = useState<number | null>(null);
  // Kayıtlı büyütme pencereye artık sığmıyorsa (pencere sonradan küçüldüyse) etkin boy sığacak kadar
  // düşürülür: gövde ve ekran içi birlikte küçülür, yazılar taşmaz. Ekran düzenleri en az 540 px'lik
  // eski cihaz boyuna göre yazıldı; yeni gövdede bu 664 px gövde boyuna denk gelir. Gövde bundan da
  // kısa kalacaksa CSS ile daraltılmaz, bütün cihaz zoom ile küçültülür (ekran içi de orantılı küçülür).
  const [winH, setWinH] = useState(() => window.innerHeight);
  useEffect(() => {
    const on = () => setWinH(window.innerHeight);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  // Yeni gövdenin zoom'suz (1x) boyu: pencere boyuna göre bir kez belirlenir, köşe büyütmesi bunun
  // üstüne zoom olarak biner. (Önceden gövde boyu zoom'a bölündüğü için zoom ne olursa olsun gövde
  // hep aynı boyda kalıyor, köşeden sürükleyince yalnız yan paneller büyüyüp küçülüyordu.)
  const fotoBase = Math.min(861, Math.max(664, winH - 80));
  const fitZoom = foto ? (winH - 80) / fotoBase : Math.max(1, (winH - 80) / 700);
  const zoom = liveZoom ?? Math.max(0.55, Math.min(savedZoom, fitZoom));
  const startResize = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const dev = (e.currentTarget as HTMLElement).closest(".wh-device") as HTMLElement;
    const z0 = zoom;
    const r = dev.getBoundingClientRect();
    const cx = r.left + r.width / 2,
      cy = r.top + r.height / 2;
    const d0 = Math.max(20, Math.hypot(e.clientX - cx, e.clientY - cy));
    // pencereye sığacak en büyük boy
    const natural = r.height / z0;
    // cihaz ve açık kanatların kapladığı genişlik
    let L = r.left,
      R = r.right;
    dev.parentElement?.querySelectorAll<HTMLElement>(":scope > *").forEach((el) => {
      const b = el.getBoundingClientRect();
      if (b.width && b.height) (L = Math.min(L, b.left)), (R = Math.max(R, b.right));
    });
    const naturalW = (R - L) / z0;
    const max = foto
      ? Math.max(0.55, Math.min(1.8, fitZoom, (window.innerWidth - 20) / naturalW))
      : Math.max(0.7, Math.min(1.8, (window.innerHeight - 40) / natural, (window.innerWidth - 20) / naturalW));
    let z = z0;
    const move = (ev: PointerEvent) => {
      const rr = dev.getBoundingClientRect();
      const mx = rr.left + rr.width / 2,
        my = rr.top + rr.height / 2;
      const d = Math.hypot(ev.clientX - mx, ev.clientY - my);
      z = Math.round(Math.min(max, Math.max(0.55, z0 * (d / d0))) * 100) / 100;
      setLiveZoom(z);
    };
    // Fare bırakılmasa da (odak kaybı, iptal) büyütme her durumda biter: yarım kalan büyütme
    // dinleyicileri ve "wh-resizing" sınıfı takılı kalmasın.
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", up);
      document.body.classList.remove("wh-resizing");
      setSetting("wheelScale", z);
      setLiveZoom(null);
      setTimeout(() => window.dispatchEvent(new Event("resize")), 30);
    };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* belge dinleyicileri yeter */
    }
    document.body.classList.add("wh-resizing");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", up);
  };

  // uygulama açılınca son dinlenen şarkı ekranda olsun (Menü ile ana menüye dönülür)
  const [stack, setStack] = useState<Screen[]>(() => (openNowOnLaunch() ? [{ kind: "menu" }, { kind: "now" }] : [{ kind: "menu" }]));
  const [sel, setSel] = useState<number[]>(() => stack.map(() => 0));
  const [fwd, setFwd] = useState<{ s: Screen; sel: number }[]>([]);
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const [q, setQ] = useState("");
  const [search, setSearch] = useState<ListData | null>(null);
  const [sf, setSf] = useState<SearchFilter>("all");
  const [artTab, setArtTab] = useState<Record<string, ArtTab>>({});
  const [topRange, setTopRange] = useState<TopRange>("short_term");
  const [artMeta, setArtMeta] = useState<Record<string, { uri: string; name: string; image?: string; listeners?: number }>>({});
  const [lists, setLists] = useState<Record<string, ListData>>({});
  /** Her liste için yükleme sırası (openList). */
  const listSeq = useRef<Record<string, number>>({});
  /** Her liste en son ne zaman istendi, nasıl yeniden istenir ve o anki kitaplık (kaydedilen albüm, sanatçı) */
  const listAt = useRef<Record<string, { at: number; rev: number; again: () => void }>>({});
  /** Hazır liste yeterli mi? Uygulama günlerce açık kalabilir: yarım saatten eski liste yeniden istenir. */
  const kept = (key: string) => {
    const e = listAt.current[key];
    return !!lists[key] && !lists[key].error && (!e || (Date.now() - e.at < 30 * 60_000 && e.rev === library.get().savedRev));
  };
  const asked = (key: string, again: () => void) => (listAt.current[key] = { at: Date.now(), rev: library.get().savedRev, again });
  const [angle, setAngle] = useState(0);
  const [press, setPress] = useState<string | null>(null);
  const [plOpen, setPlOpen] = useState(() => readOpen("wheel.pl", false));
  const [jamOpen, setJamOpen] = useState(() => readOpen("wheel.jam", false));
  const screen = stack[stack.length - 1];
  const searching = q.trim().length > 0;

  const togglePl = (v = !plOpen) => {
    setPlOpen(v);
    saveOpen("wheel.pl", v);
  };
  const toggleJam = (v = !jamOpen) => {
    setJamOpen(v);
    saveOpen("wheel.jam", v);
  };
  // Spotify, Jam için açık bir API vermiyor: Jam'i ve davet bağlantısını yalnızca Spotify'ın kendi
  // uygulaması üretir. BAŞLAT Spotify uygulamasını açar (şarkı/albüm sayfası değil). Orada
  // "Davet et → Bağlantıyı kopyala" denince bağlantı panoya gelir; Naphian'a dönülünce panodan
  // kendiliğinden alınır. LİNK tek tıkla o Jam bağlantısını arkadaşa atmak için kopyalar.
  const [jamLink, setJamLinkState] = useState(() => readJamLink());
  const keepJam = (v: string) => {
    if (v === readJamLink()) return false;
    setJamLinkState(v);
    writeJamLink(v);
    return true;
  };
  const grabJamFromClipboard = async () => {
    const t = (await readClipboard()).trim();
    return isJamLink(t) ? t : "";
  };
  useEffect(() => {
    const onFocus = () =>
      grabJamFromClipboard().then((t) => {
        if (t && keepJam(t)) {
          setJamWait(false);
          toast("JAM BAĞLANTISI ALINDI", "ok");
        }
      });
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  // BAŞLAT'tan sonra davet bağlantısı gelene kadar etikette ince bir ipucu kalır (talimat bildirimi yok).
  const [jamWait, setJamWait] = useState(false);
  const startJam = async () => {
    if (!isTauri) return toast("SPOTIFY UYGULAMASI BULUNAMADI", "info");
    const how = await invoke<string>("open_spotify_app").catch((e) => (logLineSafe(`open_spotify_app: ${e}`), ""));
    if (!how) return toast("SPOTIFY UYGULAMASI BULUNAMADI", "info");
    toast("SPOTIFY AÇILDI", "ok");
    setJamWait(true);
  };
  const copyInvite = async () => {
    const fresh = await grabJamFromClipboard();
    if (fresh) keepJam(fresh);
    const link = fresh || jamLink;
    if (!link) return startJam();
    setJamWait(false);
    await writeClipboard(link);
    toast("JAM LİNKİ KOPYALANDI", "ok");
  };

  useEffect(() => {
    if (!lib.loaded) loadLibrary();
    // Arka plan yok: pencere saydam, yalnızca cihaz ve pencereler görünür.
    document.documentElement.classList.add("wheel-mode");
    const shadow = (on: boolean) =>
      // Gölge açık/kapalı; kapalıyken Windows'un kenarlık, köşe ve cam zemini de kalkar
      isTauri && invoke("window_bare", { bare: !on }).catch(() => {});
    shadow(false);
    // Boş (saydam) yere tıklayınca tıklama arkadaki pencereye geçsin
    const stopThrough = startClickThrough();
    // Açılır pencereler cihazın tam üstüne, aynı boy ve köşelerle otursun diye cihazın yeri
    const root = document.documentElement;
    const dev = document.querySelector(".wheel-app .wh-device") as HTMLElement | null;
    const place = () => {
      if (!dev) return;
      const r = dev.getBoundingClientRect();
      root.style.setProperty("--wd-x", `${r.left}px`);
      root.style.setProperty("--wd-y", `${r.top}px`);
      root.style.setProperty("--wd-w", `${r.width}px`);
      root.style.setProperty("--wd-h", `${r.height}px`);
      root.style.setProperty("--wd-r", getComputedStyle(dev).borderRadius || "24px");
    };
    place();
    const ro = new ResizeObserver(place);
    if (dev) ro.observe(dev);
    window.addEventListener("resize", place);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
      stopThrough();
      document.documentElement.classList.remove("wheel-mode");
      shadow(true);
    };
  }, []);

  // ---- Arama satırı ----
  // Filtre: Tümü / Şarkı / Sanatçı / Albüm / Liste. Spotify bir istekte en çok 10 sonuç veriyor.
  // İstek sınırına (429) takılmamak için yazmayı bitirmeyi bekleriz, ilk sayfayı tek istekle
  // alırız; sonraki 10'luklar yalnız kullanıcı listenin sonuna yaklaşınca, tek tek gelir (en çok 50).
  const searchMore = useRef<(() => void) | null>(null);
  // Spotify "bekle" dediyse süre dolunca arama kendiliğinden yeniden denenir
  const [searchRetry, setSearchRetry] = useState(0);
  useEffect(() => {
    const term = q.trim();
    searchMore.current = null;
    if (!term) {
      setSearch(null);
      return;
    }
    setSearch({ title: "ARA", rows: [], loading: true });
    let dead = false;
    let retryT: ReturnType<typeof setTimeout> | undefined;
    const artistRow = (a: any): Row => ({ key: a.uri, label: a.name, sub: "Sanatçı", cover: bestImage(a.images, 64), more: true, run: () => (remember({ uri: a.uri, name: a.name, sub: "", img: bestImage(a.images) }), openArtist(a.uri, a.name)) });
    const albumRow = (a: any): Row => ({
      key: a.uri,
      label: a.name,
      sub: `Albüm · ${names(a.artists ?? [])}`,
      cover: bestImage(a.images, 64),
      more: true,
      run: () => (remember({ uri: a.uri, name: a.name, sub: names(a.artists ?? []), img: bestImage(a.images) }), openAlbum(a.uri, a.name)),
    });
    const listRow = (p: Playlist): Row => ({
      key: p.uri,
      label: p.name,
      sub: `Liste · ${p.owner?.display_name ?? ""}`,
      cover: bestImage(p.images, 64),
      more: true,
      run: () => (remember({ uri: p.uri, name: p.name, sub: p.owner?.display_name ?? "", img: bestImage(p.images) }), openPlaylist(p)),
    });
    const trackRows2 = (tracks: Track[]): Row[] =>
      tracks.map((t) => ({
        key: t.uri,
        label: t.name,
        sub: names(t.artists),
        cover: bestImage(t.album?.images, 64),
        track: trackRef(t),
        run: () => {
          remember({ uri: t.uri, name: t.name, sub: names(t.artists), img: bestImage(t.album?.images) });
          playSpotify({ uris: tracks.map((x) => x.uri), startUri: t.uri, radio: t });
          goNow();
        },
      }));
    const toRows = (type: string, items: any[]): Row[] =>
      type === "track"
        ? trackRows2(items as Track[])
        : type === "artist"
          ? items.map(artistRow)
          : type === "album"
            ? items.map(albumRow)
            : items.map(listRow);
    const seen = new Set<string>();
    const fresh = (items: any[]) => items.filter((it) => it && it.uri && !seen.has(it.uri) && (seen.add(it.uri), true));
    // Sonraki sayfa: şarkılar ("Tümü"de de şarkı listesi uzar) ya da seçili filtre.
    const pageType = sf === "all" ? "track" : sf;
    let offset = 10;
    let busy = false;
    let allTracks: Track[] = [];
    const more = async () => {
      if (dead || busy || offset >= 50) return;
      busy = true;
      try {
        const r: any = await sp.search(term, [pageType], offset, 10);
        if (dead) return;
        const items = fresh(r[pageType + "s"]?.items ?? []);
        const total = r[pageType + "s"]?.total ?? 0;
        offset += 10;
        if (offset >= total) offset = 50;
        if (!items.length) return;
        if (pageType === "track") {
          // Satıra basınca tüm şarkı listesi çalsın diye satırları yeniden kur
          allTracks = [...allTracks, ...(items as Track[])];
          const rows = trackRows2(allTracks);
          setSearch((s) => (s ? { ...s, rows: [...s.rows.filter((x) => !x.track), ...rows] } : s));
          return;
        }
        const add = toRows(pageType, items);
        setSearch((s) => (s ? { ...s, rows: [...s.rows, ...add] } : s));
      } catch {
        offset = 50; // sınıra takıldıysak bu aramada daha fazla isteme
      } finally {
        busy = false;
      }
    };
    const t = setTimeout(async () => {
      try {
        let rows: Row[];
        if (sf === "all") {
          const r: any = await sp.search(term, ["artist", "album", "track"], 0, 10);
          const tracks = fresh(r.tracks?.items ?? []);
          allTracks = tracks as Track[];
          if ((r.tracks?.total ?? 0) <= 10) offset = 50;
          rows = [
            ...fresh(r.artists?.items ?? []).slice(0, 3).map(artistRow),
            ...fresh(r.albums?.items ?? []).slice(0, 3).map(albumRow),
            // Yalnız Spotify bağlantısı yapıştırılınca dolu gelir
            ...toRows("playlist", r.playlists?.items ?? []),
            ...toRows("show", r.shows?.items ?? []),
            ...trackRows2(allTracks),
          ];
        } else {
          const r: any = await sp.search(term, [sf], 0, 10);
          const items = fresh(r[sf + "s"]?.items ?? []);
          if ((r[sf + "s"]?.total ?? 0) <= 10) offset = 50;
          if (sf === "track") {
            allTracks = items as Track[];
            rows = trackRows2(allTracks);
          } else rows = toRows(sf, items);
        }
        if (dead) return;
        setSearch({ title: "ARA", loading: false, rows });
        setSelAt(0);
        searchMore.current = () => void more();
      } catch (e) {
        if (dead) return;
        setSearch({ title: "ARA", rows: [], loading: false, error: String((e as Error)?.message ?? e) });
        if ((e as SpotifyError)?.status === 429) retryT = setTimeout(() => setSearchRetry((n) => n + 1), Math.max(1000, rateLimitedFor() + 300));
      }
    }, 650);
    return () => {
      dead = true;
      searchMore.current = null;
      clearTimeout(t);
      clearTimeout(retryT);
    };
  }, [q, sf, searchRetry]);

  // ---- Liste açıcılar ----
  const trackRows = (tracks: Track[], play: (t: Track, i: number) => void, from = 0): Row[] =>
    tracks.map((t, i) => ({
      key: `${t.uri}:${from + i}`,
      label: t.name,
      sub: names(t.artists),
      cover: bestImage(t.album?.images ?? t.images, 64),
      track: trackRef(t),
      run: () => {
        play(t, i);
        goNow();
      },
    }));

  /** Sayfalı listelerin hepsini getirir: ilk sayfayı döndürür, kalanları sırayla ekler.
   *  Sonraki sayfa Spotify'ın verdiği "next" adresinden okunur (uç bazen istenenden az verir). */
  async function allPages<T>(get: (offset: number) => Promise<{ items: T[]; total: number; next?: string | null }>, toRows: (items: T[], from: number) => Row[], append: (r: Row[]) => void, max = 10000) {
    const nextOff = (next?: string | null) => {
      if (!next) return null;
      const n = Number(new URL(next).searchParams.get("offset"));
      return Number.isFinite(n) && n > 0 && n < max ? n : null;
    };
    const first = await get(0);
    (async () => {
      let off = nextOff(first.next);
      let from = first.items.length;
      while (off !== null) {
        try {
          const pg = await get(off);
          // Boş sayfa son demek değil: içindekilerin hepsi elenmiş olabilir. Sonu "next" söyler.
          append(toRows(pg.items, from));
          from += pg.items.length;
          const n = nextOff(pg.next);
          if (n === null || n <= off) break;
          off = n;
        } catch {
          break;
        }
      }
    })();
    return toRows(first.items, 0);
  }

  // Başkasının listesi: Spotify şarkıları vermiyor (Şubat 2026 kuralı). Liste çalarken
  // ses motorunun sırasından (Soloist get_queue) okuyup gösteriyoruz.
  const restrictedRows = (p: Playlist, known: Learned | null): Row[] => {
    const learn: Row = {
      key: "learn",
      label: known ? "Listeyi yenile" : "Çal ve şarkıları göster",
      sub: known ? "Listede değişiklik varsa tekrar okur" : "Spotify bu listenin şarkılarını vermiyor; çalınca okunur",
      run: () => learnPlaylist(p),
    };
    return known ? [...trackRows(known.tracks, (t) => playSpotify({ contextUri: p.uri, startUri: t.uri })), learn] : [learn];
  };

  const learnPlaylist = async (p: Playlist) => {
    const id = `pl:${p.id}`;
    setLists((m) => ({ ...m, [id]: { title: p.name, rows: m[id]?.rows ?? [], loading: true } }));
    const { learned: l, aborted } = await learnOrPlay(p.uri);
    if (!l && !aborted) toast("ŞARKILAR OKUNAMADI. LİSTE NAPHIAN'DA ÇALIYOR MU?", "error");
    else if (l?.shuffled) toast("KARIŞIK ÇALMA AÇIK: SIRA LİSTENİN GERÇEK SIRASI DEĞİL", "info");
    const known = l ?? cachedTracks(p.uri);
    setLists((m) => ({ ...m, [id]: { title: p.name, rows: restrictedRows(p, known), loading: false } }));
  };

  const plLoadedAt = useRef<Record<string, number>>({});
  const openPlaylist = (p: Playlist) => {
    // Şarkı adresiyle çal: sıra numarası liste açıldıktan sonra kayabilir (ortak listeye şarkı
    // eklenip silinmesi, bölgede çalınamayan şarkılar) ve komşu şarkı çalardı. Numara yalnız aynı
    // şarkı listede birden çok kez geçiyorsa kullanılır.
    const seen = new Map<string, number>();
    // Listeye sonradan şarkı eklendiyse ilk yüklenen hâli değil yenisi gelsin
    const fresh = (listEdits.get()[p.id] ?? 0) > (plLoadedAt.current[p.id] ?? 0);
    if (fresh || !lists[`pl:${p.id}`]) plLoadedAt.current[p.id] = Date.now();
    return openList(`pl:${p.id}`, p.name, async (append) => {
      seen.clear();
      try {
        return await allPages(
          (off) => sp.playlistItems(p.id, off, 100),
          (items, from) => {
            const list = items.filter(Boolean);
            for (const t of list) seen.set(t.uri, (seen.get(t.uri) ?? 0) + 1);
            return trackRows(list, (t) => playSpotify({ contextUri: p.uri, ...(typeof t.pos === "number" && (seen.get(t.uri) ?? 0) > 1 ? { startIndex: t.pos, pickedUri: t.uri } : { startUri: t.uri }) }), from);
          },
          append,
        );
      } catch (e) {
        const st = (e as { status?: number })?.status;
        if (st !== 403 && st !== 404) throw e;
        // Önce saklanan liste; yoksa sesi kısıp arka planda okur, çalan şarkıya geri döner.
        const known = cachedTracks(p.uri) ?? (await silentLearn(p.uri));
        return restrictedRows(p, known);
      }
    }, { fresh });
  };

  // Beğenilenler ekranı son ne zaman yüklendi: sonra bir şarkı beğenilip/çıkarıldıysa yeniden yüklenir
  // (eskiden oturum boyunca ilk yüklenen liste gösteriliyordu, yeni beğeniler görünmüyordu)
  const likedLoadedAt = useRef(0);
  const openLiked = () => {
    const fresh = likesChanged() > likedLoadedAt.current;
    likedLoadedAt.current = Date.now();
    openList("liked", "Beğenilenler", (append) => {
      const me = library.get().me;
      return allPages(
        (off) => sp.savedTracks(off, 50),
        (items, from) => {
          const tracks = items.filter(Boolean);
          const rows = trackRows(tracks, (t) => (me ? playSpotify({ contextUri: `spotify:user:${me.id}:collection`, startUri: t.uri }) : playSpotify({ uris: tracks.map((x) => x.uri), startUri: t.uri })), from);
          return from || !tracks.length ? rows : [{ key: "genres", icon: "library", label: "Türe göre", sub: "Rock, pop, rap… beğendiklerini türüne göre aç", more: true, run: openLikedGenres }, ...rows];
        },
        append,
      );
    }, { fresh });
  };

  /** Beğenilenleri türüne göre açar (Standart görünümdeki tür düğmeleri). */
  const openLikedGenres = () =>
    openList(
      "liked:genres",
      "Türe göre",
      async () => {
        const all = await allLiked();
        await learnGenres(all, () => {});
        return genreCounts(all).map(([g, n]) => ({
          key: g,
          icon: "note",
          label: g,
          sub: `${n} şarkı`,
          more: true,
          run: () =>
            openList(
              `liked:g:${g}`,
              g,
              async () => {
                const mine = (await allLiked()).filter((t) => inGenre(t, g));
                const uris = mine.map((t) => t.uri);
                return [
                  { key: "shuf", icon: "shuffle", label: "Karıştırarak çal", sub: `${mine.length} şarkı`, run: () => (playSpotify({ uris: [...uris].sort(() => Math.random() - 0.5).slice(0, 100) }), goNow()) },
                  ...trackRows(mine, (t) => playSpotify({ uris, startUri: t.uri })),
                ];
              },
              { fresh: true },
            ),
        }));
      },
      { fresh: true, empty: "Beğendiğin şarkıların türü Spotify'da yazmıyor" },
    );

  /** Göz at: tür ve ruh haline göre hazır listeler (Arama sayfasındaki kutular). */
  const openBrowse = () =>
    openList("browse", "Göz at", async () =>
      BROWSE.map(([name]) => ({
        key: name,
        icon: "note",
        label: name,
        more: true,
        run: () =>
          openList(
            `browse:${name}`,
            name,
            async () => {
              const pages = await Promise.all([0, 10].map((off) => sp.search(name, ["playlist"], off, 10).then((r) => r.playlists?.items ?? [])));
              const seen = new Set<string>();
              return pages
                .flat()
                .filter((p) => p?.id && !seen.has(p.id) && (seen.add(p.id), true))
                .map((p) => ({ key: p.id, label: p.name, sub: p.owner.display_name ?? "Çalma listesi", cover: bestImage(p.images, 64), more: true, pl: p, run: () => openPlaylist(p) }));
            },
            { empty: "Bu türde liste bulunamadı" },
          ),
      })),
    );

  /** Podcast bölümü satırları: podcastin adı, ne kadar kaldığı; yarım kalan bölüm kaldığı yerden sürer. */
  const episodeRows = (eps: Track[], ctx?: string): Row[] =>
    trackRows(eps, (e) => playSpotify({ ...(ctx ? { contextUri: ctx } : { uris: eps.map((x) => x.uri) }), startUri: e.uri, positionMs: epStart(e) })).map((r, i) => {
      const e = eps[i];
      const left = Math.round((e.duration_ms - (e.resume_ms ?? 0)) / 60000);
      return { ...r, sub: [r.sub, e.release_date ? ago(Date.parse(`${e.release_date}T12:00:00`), true) : ""].filter(Boolean).join(" · "), value: epDone(e) ? "✓" : epPercent(e) ? `${left} dk kaldı` : "" };
    });
  const openEpisodes = () =>
    openList("episodes", "Bölümlerin", async () => [
      { key: "saved", icon: "heart", label: "Kaydedilen bölümler", more: true, run: () => openList("ep:saved", "Kaydedilen bölümler", async () => episodeRows(await savedEpisodes()), { fresh: true, empty: "Bir bölüme sağ tıklayıp kaydedince burada birikir" }) },
      { key: "new", icon: "spark", label: "Yeni bölümler", sub: "Takip ettiğin podcastlerden", more: true, run: () => openList("ep:new", "Yeni bölümler", async () => episodeRows(await newEpisodes()), { fresh: true, empty: "Takip ettiğin podcastlerde yeni bölüm yok" }) },
    ]);

  function openAlbum(uri: string, name: string) {
    if (uri.startsWith("spotify:show:")) return openShow(uri, name);
    if (!uri.startsWith("spotify:album:")) return;
    const id = idFromUri(uri);
    openList(`album:${id}`, name || "Albüm", async () => {
      const al = await sp.album(id);
      return trackRows(al.tracks, (t) => playSpotify({ contextUri: al.uri, startUri: t.uri }));
    });
  }

  function openShow(uri: string, name: string) {
    const id = idFromUri(uri);
    openList(`show:${id}`, name || "Podcast", async () => {
      const eps = (await sp.showEpisodes(id)).items.filter(Boolean);
      return episodeRows(eps, uri);
    });
  }

  function openArtist(uri: string, name: string) {
    if (!uri.startsWith("spotify:artist:")) return;
    const id = idFromUri(uri);
    setQ("");
    setArtMeta((m) => ({ ...m, [id]: { ...m[id], uri, name: m[id]?.name || name || "Sanatçı" } }));
    push({ kind: "list", id: `artist:${id}`, title: name || "Sanatçı" });
    if (!artMeta[id]?.image)
      sp.artist(id)
        .then((a) => setArtMeta((m) => ({ ...m, [id]: { ...m[id], uri, name: a.name || m[id]?.name || name, image: bestImage(a.images, 128) } })))
        .catch(() => {});
  }

  /** Sanatçı profilinin sekmesini (en çok dinlenen, albümler, beğendiklerin) yükler. */
  function loadArtistTab(id: string, tab: ArtTab) {
    const key = `artist:${id}:${tab}`;
    if (kept(key)) return;
    asked(key, () => loadArtistTab(id, tab));
    const meta = artMeta[id];
    const uri = meta?.uri ?? `spotify:artist:${id}`;
    const name = meta?.name ?? "";
    setLists((m) => ({ ...m, [key]: { title: name, rows: [], loading: true } }));
    const done = (rows: Row[], empty?: string) => setLists((m) => ({ ...m, [key]: { title: name, rows, loading: false, empty } }));
    const fail = (e: unknown) => setLists((m) => ({ ...m, [key]: { title: name, rows: [], loading: false, error: String((e as Error)?.message ?? e) } }));
    if (tab === "top")
      Promise.all([sp.artistTop(id, name).then((t) => ({ t }), (e: unknown) => ({ e })), artistStats(id).catch(() => null)])
        .then(([r, st]) => {
          if (st?.monthlyListeners !== undefined) setArtMeta((m) => ({ ...m, [id]: { ...m[id], uri, name: m[id]?.name || name, listeners: st.monthlyListeners } }));
          // Spotify'ın kendi "Popüler" sırası (dinlenme sayılarıyla) varsa onu göster
          const ranked = st?.top.length && Object.keys(st.plays).length ? st : null;
          if (!ranked && "e" in r) return fail(r.e);
          const top = ranked ? ranked.top : "t" in r ? r.t : [];
          done([
            { key: "play", label: "Sanatçıyı çal", more: false, run: () => (playSpotify({ contextUri: uri }), goNow()) },
            ...trackRows(top, (t) => playSpotify({ uris: top.map((x) => x.uri), startUri: t.uri })).map((row, i) => {
              const n = ranked?.plays[top[i].uri];
              return n !== undefined ? { ...row, sub: `${row.sub} · ${fmtPlays(n)} dinlenme` } : row;
            }),
          ]);
        })
        .catch(fail);
    else if (tab === "albums")
      sp.artistAlbums(id)
        .then((al) =>
          done(
            al.items.filter(Boolean).map((a) => ({
              key: a!.uri,
              label: a!.name,
              sub: `${a!.album_type === "single" ? "Tekli" : a!.album_type === "compilation" ? "Derleme" : "Albüm"} · ${(a!.release_date ?? "").slice(0, 4)}`,
              cover: bestImage(a!.images, 64),
              more: true,
              run: () => openAlbum(a!.uri, a!.name),
            })),
            "Albüm bulunamadı",
          ),
        )
        .catch(fail);
    else
      allLiked()
        .then((all) => {
          const mine = all.filter((t) => t.artists.some((a) => a.id === id || a.uri === uri));
          done(
            trackRows(mine, (t) => playSpotify({ uris: mine.map((x) => x.uri), startUri: t.uri })),
            "Bu sanatçıdan beğendiğin şarkı yok",
          );
        })
        .catch(fail);
  }

  const openAlbums = () =>
    openList("albums", "Albümler", (append) =>
      allPages(
        (off) => sp.savedAlbums(off),
        (items) =>
          items.filter(Boolean).map((a) => ({
            key: a!.uri,
            label: a!.name,
            sub: names(a!.artists ?? []),
            cover: bestImage(a!.images, 64),
            more: true,
            run: () => openAlbum(a!.uri, a!.name),
          })),
        append,
      ),
    );

  const openArtists = () =>
    openList("artists", "Sanatçılar", async () =>
      (await sp.followedArtists()).map((a) => ({ key: a.uri, label: a.name, sub: "Sanatçı", cover: bestImage(a.images, 64), more: true, run: () => openArtist(a.uri, a.name) })),
    );

  const openShows = () =>
    openList("shows", "Podcastler", async () => [
      { key: "episodes", icon: "podcast", label: "Bölümlerin", sub: "Kaydedilen ve yeni bölümler", more: true, run: openEpisodes },
      ...(await sp.allSavedShows()).map((s) => ({ key: s.uri, label: s.name, sub: s.publisher, cover: bestImage(s.images, 64), more: true, run: () => openShow(s.uri, s.name) })),
    ]);

  const openTape = (id: string | null, name: string) =>
    openList(`tape:${id ?? "all"}`, name, async () => {
      const lib = kaset.get().library;
      const ids = tapeIds(lib, id);
      return ids
        .map((tid) => lib.tracks.find((t) => t.id === tid))
        .filter(Boolean)
        .map((t) => ({
          key: t!.id,
          label: t!.title,
          sub: t!.artist,
          cover: coverSrc(t!),
          run: () => {
            playKaset(ids, t!.id, id);
            goNow();
          },
        }));
    });

  // ---- Menünün ek ekranları ----

  /** Son çalınanlar: her açılışta tazelenir; aynı şarkı bir kez (en son çalındığı an). */
  const openRecent = () =>
    openList(
      "recent",
      "Son çalınanlar",
      async () => {
        const seen = new Set<string>();
        const items = (await sp.recentlyPlayed()).filter((x: { track: Track }) => !seen.has(x.track.uri) && (seen.add(x.track.uri), true));
        const tracks: Track[] = items.map((x: { track: Track }) => x.track);
        return items.map((x: { track: Track; played_at: string }, i: number) => ({
          ...trackRows([x.track], () => playSpotify({ uris: tracks.map((t) => t.uri), startUri: x.track.uri }), i)[0],
          value: ago(x.played_at),
        }));
      },
      { fresh: true, empty: "Henüz dinleme geçmişi yok" },
    );

  /** Yeni çıkanlar: çok dinlediğin ve takip ettiğin sanatçıların son 4 aydaki albüm ve teklileri. */
  const openNewReleases = () =>
    openList(
      "new",
      "Yeni çıkanlar",
      async () => {
        return (await latestReleases())
          .map(({ a, at }) => ({
            key: a.uri,
            label: a.name,
            sub: `${a.album_type === "single" ? "Tekli" : "Albüm"} · ${names(a.artists ?? [])}`,
            cover: bestImage(a.images, 64),
            value: ago(at, true),
            more: true,
            run: () => openAlbum(a.uri, a.name),
          }));
      },
      { fresh: true, empty: "Son 4 ayda sevdiğin sanatçılardan yeni çıkan yok" },
    );

  /** Haftalık keşif / Günün karışımı: dinlediklerinden kurulan listeler (lib/discover.ts). */
  const mixRows = (tracks: Track[], what: string, note: string, again: () => void): Row[] => [
    {
      key: "all",
      icon: "play",
      label: "Hepsini çal",
      sub: `${tracks.length} şarkı · ${note}`,
      run: () => (playSpotify({ uris: tracks.map((t) => t.uri), startUri: tracks[0]?.uri }), goNow()),
    },
    ...trackRows(tracks, (t) => playSpotify({ uris: tracks.map((x) => x.uri), startUri: t.uri })),
    { key: "again", icon: "refresh", label: `${what} yeniden kur`, sub: "Başka şarkılarla", run: again },
  ];
  const openWeekly = (fresh = false) =>
    openList("weekly", "Haftalık keşif", async () => mixRows(await weeklyDiscover(fresh), "Keşfi", "her pazartesi yenilenir", () => openWeekly(true)), { fresh: true });
  const openDaily = (fresh = false) =>
    openList("daily", "Günün karışımı", async () => mixRows(await dailyMix(fresh), "Karışımı", "her gün yenilenir", () => openDaily(true)), { fresh: true });

  /** Günün saatine göre karışım (Spotify'daki "daylist" gibi). */
  const openMoment = (fresh = false) =>
    openList("moment", momentTitle(), async () => mixRows(await momentMix(fresh), "Karışımı", "günde dört kez değişir", () => openMoment(true)), { fresh: true });

  /** Tekrar listeleri, tür ve yıl karışımları. */
  const openMix = (m: MixInfo, fresh = false) =>
    openList(`mix:${m.id}`, m.title(), async () => mixRows(await loadMix(m.id, fresh), "Karışımı", m.note.toLocaleLowerCase("tr-TR"), () => openMix(m, true)), { fresh: true });
  /** Arama ekranı: kutuya yazmadan önce son baktıkların ve son aramalar durur. */
  const openSearch = () => {
    const { recentOpened, recentSearches } = settings.get();
    const seen = recentOpened.map((o): Row => {
      const kind = kindOf(o.uri);
      const id = idFromUri(o.uri);
      const open = () => {
        if (kind === "artist") return openArtist(o.uri, o.name);
        if (kind === "album") return openAlbum(o.uri, o.name);
        if (kind === "show") return openShow(o.uri, o.name);
        if (kind === "playlist") return openPlaylist({ id, uri: o.uri, name: o.name, images: o.img ? [{ url: o.img }] : [], owner: { id: "" } });
        sp.track(id).then(
          (t) => (playSpotify({ uris: [o.uri], radio: t ?? undefined }), goNow()),
          () => (playSpotify({ uris: [o.uri] }), goNow()),
        );
      };
      return { key: o.uri, label: o.name, sub: o.sub, cover: o.img, more: kind !== "track", run: () => (remember(o), open()) };
    });
    const typed = recentSearches.map((r): Row => ({ key: `q:${r}`, icon: "search", label: r, sub: "Son arama", run: () => setQ(r) }));
    if (seen.length + typed.length) openList("seen", "Ara", async () => [...seen, ...typed], { fresh: true });
    document.getElementById("wheel-search")?.focus();
  };
  const openMixes = () =>
    openList("mixes", "Karışımların", async () => {
      const [ar, tr] = await Promise.all([sp.topArtists("medium_term"), sp.topTracks("short_term")]);
      return [
        { key: "make", icon: "spark", label: "Karışım kur", sub: "Tür, yıl ve tanıdıklık seç", more: true, run: () => ui.set({ dialog: { kind: "mixMaker" } }) },
        ...moreMixes(ar.items, tr.items).map((m): Row => ({ key: m.id, label: m.title(), sub: m.sub, cover: mixCover(m), more: true, run: () => openMix(m) })),
      ];
    });
  // Karışım kur penceresinden gelen karışım
  const openMixRef = useRef(openMix);
  openMixRef.current = openMix;
  useEffect(() => {
    const on = (e: Event) => openMixRef.current(mixById((e as CustomEvent<string>).detail), true);
    window.addEventListener(MIX_EVENT, on);
    return () => window.removeEventListener(MIX_EVENT, on);
  }, []);

  /** Yıl özeti (Wrapped gibi): sayılar ve en çok dinlenenler; paylaşılacak görsel panoya kopyalanır. */
  const recapY = useMemo(() => Math.max(...Object.keys(recapYears(history())).map(Number), 0) || new Date().getFullYear(), []);
  const openRecap = () =>
    openList(
      "recap",
      `${recapY} özetin`,
      async () => {
        const y = recapY;
        const t = recapYears(history())[y];
        if (!t) return [];
        const r = recapOf(t, y);
        const nf = (n: number) => n.toLocaleString("tr-TR");
        // Özette kasetler de olabilir: Spotify'a yalnız kendi şarkıları gönderilir
        const playRecap = (uri: string) => {
          const kind = uri.startsWith("kaset:") ? "kaset:" : "spotify:";
          const uris = r.tracks.map((q) => q.uri).filter((u) => u.startsWith(kind));
          if (kind === "spotify:") return playSpotify({ uris, startUri: uri });
          const have = new Set(kaset.get().library.tracks.map((t) => t.id));
          const ids = uris.map((u) => u.slice(6)).filter((id) => have.has(id));
          if (have.has(uri.slice(6))) playKaset(ids, uri.slice(6));
          else toast("BU KASET ARTIK KİTAPLIKTA YOK", "info");
        };
        return [
          { key: "min", icon: "spark", label: `${nf(r.minutes)} dakika müzik`, sub: `${nf(r.plays)} dinleme · ${nf(r.trackCount)} farklı şarkı`, run: () => {} },
          {
            key: "img",
            icon: "image",
            label: "Görseli kopyala",
            sub: "Sohbete ya da paylaşıma yapıştır",
            run: () =>
              navigator.clipboard
                .write([new ClipboardItem({ "image/png": recapImage(r, `${y} özetim`, settings.get().profileName || library.get().me?.display_name || "") })])
                .then(() => toast("GÖRSEL KOPYALANDI, İSTEDİĞİN YERE YAPIŞTIR", "ok"))
                .catch(toastError),
          },
          { key: "type", icon: "moon", label: listenerType(r.peakHour).name, sub: `En çok saat ${String(r.peakHour).padStart(2, "0")}.00 civarı · ${r.streak} gün art arda`, run: () => {} },
          ...r.tracks.map((x, i) => ({ key: x.uri, label: x.name, sub: x.artist, cover: x.cover, value: `#${i + 1}`, run: () => (playRecap(x.uri), goNow()) })),
          ...r.artists.map((x, i) => ({ key: `ar:${x.name}`, icon: "mic", label: x.name, sub: `${nf(x.minutes)} dakika`, value: `#${i + 1}`, run: () => setQ(x.name) })),
        ] as Row[];
      },
      { fresh: true, empty: "Naphian'da dinledikçe yıl özetin burada birikir" },
    );

  /** Takip: Spotify takipçilerin kim olduğunu uygulamalara vermiyor; sayısı, takip ettiğin sanatçılar
   *  ve Spotify'daki takipçi / takip sayfalarına bağlantı. */
  const openFollow = () =>
    openList(
      "follow",
      "Takip",
      async () => {
        const me = library.get().me;
        const web = (path: string) => () => me && openUrl(`https://open.spotify.com/user/${encodeURIComponent(me.id)}/${path}`);
        const arts = await sp.followedArtists().catch(() => []);
        return [
          { key: "fers", icon: "external", label: "Takipçilerin", value: followers !== undefined ? String(followers) : "", sub: "Kimler olduğu Spotify'da açılır", run: web("followers") },
          { key: "fing", icon: "external", label: "Takip ettiğin kişiler", sub: "Spotify'da açılır", run: web("following") },
          ...arts.map((a) => ({ key: a.uri, label: a.name, sub: "Takip ettiğin sanatçı", cover: bestImage(a.images, 64), round: true, more: true, run: () => openArtist(a.uri, a.name) })),
        ] as Row[];
      },
      { fresh: true },
    );

  /** Spotify Connect cihazları: çalmayı seçilen cihaza aktarır. */
  const openDeviceList = () =>
    openList(
      "devices",
      "Bir cihaza bağlan",
      async () => ((await sp.devices()) as { id: string | null; name: string; is_active: boolean; is_restricted?: boolean }[]).filter((d) => d?.id && !d.is_restricted).map((d) => ({
        key: d.id!,
        icon: "devices",
        label: d.name,
        sub: d.is_active ? "Şu an burada çalıyor" : "Çalmayı buraya aktar",
        value: d.is_active ? "●" : "",
        run: () => void sp.transfer(d.id!, true).then(() => (toast(`ÇALMA "${d.name.toLocaleUpperCase("tr-TR")}" CİHAZINA GEÇTİ`, "ok"), goNow()), toastError),
      })),
      { fresh: true, empty: "Başka cihaz yok. Telefonunda Spotify'ı açınca burada görünür." },
    );

  /** Kayıtlı albümlerden rastgele birini çalar. */
  const randomAlbum = async () => {
    try {
      const first = await sp.savedAlbums(0);
      if (!first.total || !first.items.length) return toast("KAYITLI ALBÜM YOK", "info");
      const k = Math.floor(Math.random() * first.total);
      const pg = k < first.items.length ? first : await sp.savedAlbums(k - (k % 50)).catch(() => first);
      const a = pg.items[Math.min(pg.items.length - 1, Math.max(0, k - pg.offset))] ?? first.items[0];
      if (!a) return;
      playSpotify({ contextUri: a.uri });
      goNow();
      toast(`ŞANSINA: ${a.name.toLocaleUpperCase("tr-TR")}`, "ok");
    } catch {
      toast("ALBÜMLER ALINAMADI", "error");
    }
  };

  /** Çok dinlediklerin / favori sanatçıların: seçili dönemin listesini yükler. */
  function loadTop(what: "tracks" | "artists", range: TopRange) {
    const key = `top:${what}:${range}`;
    if (kept(key)) return;
    asked(key, () => loadTop(what, range));
    const title = what === "tracks" ? "Çok dinlediklerin" : "Favori sanatçıların";
    setLists((m) => ({ ...m, [key]: { title, rows: [], loading: true } }));
    const rank = (i: number) => `#${i + 1}`;
    const job =
      what === "tracks"
        ? sp.topTracks(range).then((p) => {
            const top = p.items.filter(Boolean) as Track[];
            if (!top.length) return [];
            return [
              { key: "all", label: "Hepsini sırayla çal", sub: `${top.length} şarkı`, cover: bestImage(top[0].album?.images, 64), run: () => (playSpotify({ uris: top.map((t) => t.uri), startUri: top[0].uri }), goNow()) },
              ...trackRows(top, (t) => playSpotify({ uris: top.map((x) => x.uri), startUri: t.uri })).map((r, i) => ({ ...r, value: rank(i) })),
            ] as Row[];
          })
        : sp.topArtists(range).then((p) =>
            p.items.filter(Boolean).map((a, i) => ({
              key: a.uri,
              label: a.name,
              sub: a.genres?.length ? a.genres.slice(0, 2).join(", ") : "Sanatçı",
              cover: bestImage(a.images, 64),
              round: true,
              value: rank(i),
              more: true,
              run: () => openArtist(a.uri, a.name),
            })),
          );
    job
      .then((rows) => setLists((m) => ({ ...m, [key]: { title, rows, loading: false, empty: "Bu dönem için yeterli dinleme yok" } })))
      .catch((e) => setLists((m) => ({ ...m, [key]: { title, rows: [], loading: false, error: String((e as Error)?.message ?? e) } })));
  }

  function openList(id: string, title: string, load: (append: (rows: Row[]) => void) => Promise<Row[]>, opt: { fresh?: boolean; empty?: string } = {}) {
    setQ("");
    push({ kind: "list", id, title });
    loadList(id, title, load, opt);
  }
  function loadList(id: string, title: string, load: (append: (rows: Row[]) => void) => Promise<Row[]>, opt: { fresh?: boolean; empty?: string }) {
    if (!opt.fresh && kept(id)) return;
    asked(id, () => loadList(id, title, load, { ...opt, fresh: true }));
    setLists((m) => ({ ...m, [id]: { title, rows: [], loading: true } }));
    // aynı liste yeniden açıldıysa eski yüklemenin geç gelen sayfaları yenisine karışmasın
    const seq = (listSeq.current[id] = (listSeq.current[id] ?? 0) + 1);
    const live = () => listSeq.current[id] === seq;
    // ilk sayfa gelince liste açılır, kalan sayfalar arkadan eklenir; ilk sayfadan önce
    // gelenler (önbellekten) kaybolmasın diye bekletilir
    let early: Row[] | null = [];
    const append = (more: Row[]) => {
      if (!more.length || !live()) return;
      if (early) return void early.push(...more);
      setLists((m) => (m[id] ? { ...m, [id]: { ...m[id], rows: [...m[id].rows, ...more] } } : m));
    };
    load(append)
      .then((first) => {
        if (!live()) return;
        const rows = [...first, ...(early ?? [])];
        early = null;
        setLists((m) => ({ ...m, [id]: { title, rows, loading: false, empty: opt.empty } }));
      })
      .catch((e) => live() && setLists((m) => ({ ...m, [id]: { title, rows: [], loading: false, error: String((e as Error)?.message ?? e) } })));
  }

  // Sohbetteki profil kartından "Spotify profilini aç": kişinin herkese açık listeleri çarkın ekranında
  const userReq = useStore(userOpen, (s) => s.req);
  useEffect(() => {
    if (!userReq) return;
    const { id, name } = userReq;
    userOpen.set({ req: null });
    const web = { key: "web", label: "Spotify'da aç", sub: "Profili tarayıcıda açar", run: () => openUrl(`https://open.spotify.com/user/${encodeURIComponent(id)}`) };
    openList(
      `user:${id}`,
      name || "Profil",
      async () => {
        const plRow = (p: Playlist): Row => ({ key: p.id, label: p.name, sub: p.owner.id === id ? "Çalma listesi" : p.owner.display_name ?? "Çalma listesi", cover: bestImage(p.images, 64), more: true, pl: p, run: () => openPlaylist(p) });
        // Spotify kapattıysa kitaplıkta ve aramada bulunan listeler gelir (lib/profiles.ts)
        const r = await profilePlaylists(id, name);
        return [...r.items.map(plRow), web];
      },
      { fresh: true, empty: "Herkese açık çalma listesi yok" },
    );
  }, [userReq?.n]);

  // Kitaplıkta sağ tık: öğe çaların ekranında, seçenekleriyle açılır
  const copyLink = (uri: string) => navigator.clipboard.writeText(openLink(uri)).then(() => toast("BAĞLANTI KOPYALANDI", "ok"));
  const shufflePlay = (uri: string) => {
    if (!soloist.get().shuffle) toggleShuffle();
    playSpotify({ contextUri: uri });
    goNow();
  };
  // ana menüye sabitlenen listeler
  const pins = useStore(settings, (s) => s.wheelPins ?? []);
  const togglePin = (p: Playlist) => togglePinId(p.id);
  /** Kitaplıkta çift tık: öğeyi hemen çal. */
  function playOpt(o: WOpt) {
    if (o.kind === "liked") {
      const me = library.get().me;
      if (me) playSpotify({ contextUri: `spotify:user:${me.id}:collection` });
    } else if (o.kind === "playlist") playSpotify({ contextUri: o.p.uri });
    else if (o.kind === "tape") {
      const lib = kaset.get().library;
      const ids = o.id ? lib.tapes.find((t) => t.id === o.id)?.track_ids ?? [] : lib.tracks.map((t) => t.id);
      if (ids.length) playKaset(ids, undefined, o.id);
    } else playSpotify({ contextUri: o.uri });
  }

  /** Çarkla seçilen satırdan açılan menü: tıklama yeri olmadığı için ortada; tıklama bitince açılır ki hemen kapanmasın. */
  const centerMenu = (items: MenuItem[]) => void setTimeout(() => ui.set({ menu: { x: innerWidth / 2, y: innerHeight / 3, items: items.map((m) => ({ ...m, icon: undefined })) } }));

  function openOptions(o: WOpt) {
    const me = library.get().me;
    let id = "",
      title = "",
      rows: Row[] = [];
    if (o.kind === "liked") {
      const uri = me ? `spotify:user:${me.id}:collection` : "";
      id = "liked";
      title = "Beğenilen Şarkılar";
      rows = [
        { key: "open", label: "Şarkıları aç", more: true, run: openLiked },
        ...(uri ? [{ key: "play", label: "Çal", run: () => (playSpotify({ contextUri: uri }), goNow()) }, { key: "shuf", label: "Karıştırarak çal", run: () => shufflePlay(uri) }] : []),
      ];
    } else if (o.kind === "playlist") {
      const p = o.p;
      const mine = !!me && p.owner.id === me.id;
      id = p.id;
      title = p.name;
      rows = [
        { key: "head", label: p.name, sub: `${p.owner.display_name ?? "Çalma listesi"}${p.total != null ? ` · ${p.total} şarkı` : ""}`, cover: bestImage(p.images, 128), more: true, run: () => openPlaylist(p) },
        { key: "play", label: "Çal", run: () => (playSpotify({ contextUri: p.uri }), goNow()) },
        { key: "shuf", label: "Karıştırarak çal", run: () => shufflePlay(p.uri) },
        {
          key: "pin",
          label: (settings.get().wheelPins ?? []).includes(p.id) ? "Sabitlemeyi kaldır" : "Sabitle",
          run: () => {
            togglePin(p);
            openOptions(o); // seçenekler yerinde yenilenir
          },
        },
        { key: "folder", icon: "folder", label: "Klasöre taşı", more: true, run: () => centerMenu(moveToFolderMenu(p.id).sub ?? []) },
        ...(mine
          ? [
              { key: "cover", label: "Kapağı değiştir", more: true, run: () => centerMenu(coverItems(p.id)) },
              { key: "edit", label: "Adını ve açıklamasını düzenle", run: () => ui.set({ dialog: { kind: "editPlaylist", id: p.id } }) },
              {
                key: "vis",
                label: p.public ? "Gizli yap" : "Herkese açık yap",
                run: () =>
                  sp
                    .updatePlaylist(p.id, { public: !p.public })
                    .then(() => (toast(p.public ? "Liste artık gizli." : "Liste artık herkese açık."), loadLibrary(true), back()))
                    .catch(() => toast("Değiştirilemedi.", "info")),
              },
            ]
          : []),
        { key: "more", label: "Diğer seçenekler", sub: "Radyo, sıraya ekle, paylaş", more: true, run: () => centerMenu(collectionItems(p.uri, p.name, () => openPlaylist(p))) },
        { key: "link", label: "Bağlantıyı kopyala", run: () => copyLink(p.uri) },
        { key: "web", label: "Spotify'da aç", run: () => openUrl(openLink(p.uri)) },
        { key: "ref", label: "Kitaplığı yenile", run: () => loadLibrary(true) },
      ];
    } else if (o.kind === "tape") {
      id = o.id ?? "all";
      title = o.name;
      const lib = kaset.get().library;
      const ids = o.id ? lib.tapes.find((t) => t.id === o.id)?.track_ids ?? [] : lib.tracks.map((t) => t.id);
      rows = [
        { key: "head", label: o.name, sub: `Kaset · ${o.count} şarkı`, more: true, run: () => openTape(o.id, o.name) },
        { key: "play", label: "Çal", run: () => (playKaset(ids, undefined, o.id), goNow()) },
      ];
    } else {
      const { uri, name } = o;
      id = idFromUri(uri);
      title = name;
      const what = o.kind === "artist" ? "Sanatçıyı aç" : o.kind === "album" ? "Albümü aç" : "Bölümleri aç";
      rows = [
        { key: "head", label: name, sub: o.sub, cover: o.cover, more: true, run: () => (o.kind === "artist" ? openArtist(uri, name) : openAlbum(uri, name)) },
        { key: "open", label: what, more: true, run: () => (o.kind === "artist" ? openArtist(uri, name) : openAlbum(uri, name)) },
        { key: "play", label: "Çal", run: () => (playSpotify({ contextUri: uri }), goNow()) },
        { key: "shuf", label: "Karıştırarak çal", run: () => shufflePlay(uri) },
        { key: "more", label: "Diğer seçenekler", sub: o.kind === "album" ? "Radyo, sıraya ekle, paylaş" : "Takip, paylaş", more: true, run: () => centerMenu(collectionItems(uri, name, () => (o.kind === "artist" ? openArtist(uri, name) : openAlbum(uri, name)))) },
        { key: "link", label: "Bağlantıyı kopyala", run: () => copyLink(uri) },
        { key: "web", label: "Spotify'da aç", run: () => openUrl(openLink(uri)) },
      ];
    }
    // her açılışta güncel seçenekler (önbelleği atla)
    const key = `opt:${o.kind}:${id}`;
    setLists((m) => {
      const n = { ...m };
      delete n[key];
      return n;
    });
    setQ("");
    push({ kind: "list", id: key, title });
    setLists((m) => ({ ...m, [key]: { title, rows, loading: false } }));
  }

  const nav: QueueNav = { artist: (u, n) => openArtist(u, n), album: (u, n) => openAlbum(u, n) };

  // ---- Gezinti ----
  function push(s: Screen) {
    const cur = stackRef.current;
    const top = cur[cur.length - 1];
    if (top.kind === s.kind && (top as any).id === (s as any).id) return;
    stackRef.current = [...cur, s];
    setStack((st) => [...st, s]);
    setSel((x) => [...x, 0]);
    setFwd([]);
  }
  function back() {
    if (searching) {
      setQ("");
      return;
    }
    if (stack.length < 2) return;
    setFwd((f) => [{ s: stack[stack.length - 1], sel: sel[sel.length - 1] ?? 0 }, ...f]);
    setStack((st) => (st.length > 1 ? st.slice(0, -1) : st));
    setSel((x) => (x.length > 1 ? x.slice(0, -1) : x));
  }
  function forward() {
    const [n, ...rest] = fwd;
    if (!n) return;
    setQ("");
    setStack((st) => [...st, n.s]);
    setSel((x) => [...x, n.sel]);
    setFwd(rest);
  }
  function home() {
    setQ("");
    if (stack.length < 2) return;
    // Geri gelinebilsin diye açık ekranlar ileri geçmişine gider
    setFwd(stack.slice(1).map((s, i) => ({ s, sel: sel[i + 1] ?? 0 })));
    setStack([{ kind: "menu" }]);
    setSel((x) => [x[0] ?? 0]);
  }
  function goNow() {
    push({ kind: "now" });
  }
  function setSelAt(i: number) {
    setSel((x) => [...x.slice(0, -1), i]);
  }

  // ---- Sıra ----
  const queueRows: Row[] = isK
    ? kq.queue.slice(kq.index + 1).map((id, i) => {
        const t = tapes.tracks.find((x) => x.id === id);
        return { key: `${id}:${i}`, label: t?.title ?? "?", sub: t?.artist ?? "", cover: coverSrc(t), qi: i, run: () => (jumpKaset(kq.index + 1 + i), goNow()) };
      })
    : upcoming.map((u, i) => ({
        key: `${u.uid}:${i}`,
        label: u.item.name || "Yükleniyor…",
        sub: names(u.item.artists),
        cover: u.item.cover,
        qi: i,
        track: { uri: u.item.uri, artists: u.item.artists, album: u.item.album },
        run: () => (playFromUpcoming(i), goNow()),
      }));

  const queueMenuGuard = useQueueMenuGuard(queueRows.map((r) => r.key));

  const moveQueue = (from: number, to: number) => {
    if (isK) {
      moveKaset(kq.index + 1 + from, kq.index + 1 + to);
      return;
    }
    const list: QueueEntry[] = [...soloist.get().upcoming];
    if (!list[from] || to < 0 || to >= list.length) return;
    const [x] = list.splice(from, 1);
    list.splice(to, 0, x);
    setSpotifyUpcoming(list);
  };
  const removeQueue = (i: number) => (isK ? removeFromKasetQueue([kq.index + 1 + i]) : removeFromUpcoming(i));
  const clearQueue = () => {
    if (isK) {
      removeFromKasetQueue(queueRows.map((_, i) => kq.index + 1 + i));
      return;
    }
    const before = soloist.get().upcoming;
    clearUpcoming();
    toast("SIRA TEMİZLENDİ", "ok", { label: "GERİ AL", run: () => setSpotifyUpcoming(before) });
  };

  // ---- Menü ----
  const fxMode = useStore(settings, (s) => s.fxMode);
  const fxAmount = useStore(settings, (s) => s.fxAmount);
  const fx16d = useStore(settings, (s) => s.fx16d);
  const tempo = useStore(settings, (s) => s.tempo);
  const eqOn = useStore(settings, () => eqActive());
  const hiddenN = useStore(settings, (s) => s.hiddenTracks.length + s.hiddenArtists.length);
  // Ses çıkışı satırları: aygıt listesi ya da seçim değişince yeniden çiz
  useStore(outputs, (s) => s.list);
  useStore(settings, (s) => s.outputDevice);
  const likedMap = useStore(player, (s) => s.liked);
  const salonUnread = useStore(salon, (x) => x.unread);
  const unseenNotes = useUnseenNotes();
  const salonOn = useStore(settings, (x) => x.salonOn);
  const menuRows: Row[] = [
    { key: "me", label: "Profilim", more: true, run: () => push({ kind: "profile" }) },
    { key: "pl", label: "Çalma listeleri", more: true, run: () => push({ kind: "playlists" }) },
    { key: "liked", label: "Beğenilenler", more: true, run: openLiked },
    { key: "albums", label: "Albümler", more: true, run: openAlbums },
    { key: "artists", label: "Sanatçılar", more: true, run: openArtists },
    { key: "shows", label: "Podcastler", more: true, run: openShows },
    { key: "tapes", label: "Kasetler", more: true, run: () => push({ kind: "tapes" }) },
    { key: "queue", label: "Sırada", more: true, run: () => push({ kind: "queue" }) },
    { key: "lyrics", label: "Sözler", more: true, run: () => push({ kind: "lyrics" }) },
    { key: "browse", label: "Göz at", more: true, run: openBrowse },
    { key: "weekly", label: "Haftalık keşif", more: true, run: openWeekly },
    { key: "daily", label: "Günün karışımı", more: true, run: openDaily },
    { key: "moment", label: momentTitle(), more: true, run: () => openMoment() },
    { key: "mixes", label: "Karışımların", more: true, run: openMixes },
    { key: "recent", label: "Son çalınanlar", more: true, run: openRecent },
    { key: "toptr", label: "Çok dinlediklerin", more: true, run: () => push({ kind: "top", what: "tracks" }) },
    { key: "topar", label: "Favori sanatçıların", more: true, run: () => push({ kind: "top", what: "artists" }) },
    { key: "new", label: "Yeni çıkanlar", more: true, run: openNewReleases },
    { key: "recap", icon: "spark", label: `${recapY} özetin`, more: true, run: openRecap },
    { key: "rand", label: "Şansına bir albüm", run: randomAlbum },
    ...(salonOn ? [{ key: "salon", icon: "chat" as const, label: "Sohbet", value: salonUnread ? String(salonUnread) : "", more: true, run: () => push({ kind: "salon" }) }] : []),
    { key: "fx", label: "Ses efektleri", value: fxMode !== "off" ? FX_LIST.find((f) => f.id === fxMode)?.label.toLocaleUpperCase("tr-TR") : tempo !== "off" ? TEMPO[tempo].label.toUpperCase() : "", more: true, run: () => (refreshOutputs(), push({ kind: "fx" })) },
    { key: "eq", label: "Ekolayzer", value: eqOn ? "AÇIK" : "", more: true, run: () => ui.set({ dialog: { kind: "eq" } }) },
    { key: "auto", label: "Liste bitince devam et", value: autoOn ? "AÇIK" : "KAPALI", run: () => setSetting("autoplayOn", !autoOn) },
    { key: "search", label: "Ara", more: true, run: openSearch },
    { key: "mini", label: "Mini oynatıcı", run: () => enterMini() },
    { key: "settings", label: "Ayarlar", more: true, run: () => ui.set({ quick: true }) },
    ...(hiddenN ? [{ key: "hidden", label: "Gizlenenler", value: String(hiddenN), more: true, run: () => ui.set({ dialog: { kind: "hidden" } }) }] : []),
    { key: "patch", icon: "spark", label: "Yama notları", value: unseenNotes ? "YENİ" : "", more: true, run: openPatchNotes },
    { key: "dj", label: "DJ görünümü", run: () => setSetting("djMode", true) },
    { key: "std", label: "Standart görünüm", run: () => setSetting("standardMode", true) },
    { key: "exit", label: "Normal görünüme dön", run: () => setSetting("wheelMode", false) },
  ];

  // Bu şarkı: çalan şarkıyla ilgili işler
  const infoRows: Row[] = (() => {
    const it = now.item;
    if (!it) return [];
    const isTrack = it.uri.startsWith("spotify:track:");
    const isSp = it.uri.startsWith("spotify:");
    const on = !!likedMap[it.uri];
    const ar = it.artists.find((a) => a.uri?.startsWith("spotify:artist:"));
    const al = it.album?.uri?.startsWith("spotify:album:") || it.album?.uri?.startsWith("spotify:show:") ? it.album : undefined;
    const out: Row[] = [];
    if (canLike(it.uri)) out.push({ key: "like", icon: "heart", label: on ? "Beğenilenlerden çıkar" : "Beğen", value: on ? "♥" : "♡", run: () => setLiked([it.uri], !on) });
    if (isTrack) out.push({ key: "addpl", icon: "plus", label: "Bir listeye ekle", more: true, run: () => ui.set({ dialog: { kind: "addToPlaylist", uris: [it.uri] } }) });
    if (isTrack)
      out.push({
        key: "radio", icon: "queue",
        label: "Bu şarkıdan radyo başlat",
        sub: "Benzer şarkılarla ~60 şarkılık sıra kurar",
        run: () =>
          sp
            .track(idFromUri(it.uri))
            .then((t) => (t ? (toast("ÖNERİLEN SIRA KURULUYOR…", "info"), startRadio(t)) : toast("ŞARKI BİLGİSİ ALINAMADI", "error")))
            .catch(() => toast("ŞARKI BİLGİSİ ALINAMADI", "error")),
      });
    if (it.uri.startsWith("spotify:episode:"))
      out.push(
        { key: "b15", icon: "back15", label: "15 saniye geri", run: () => seekBy(-15000) },
        { key: "f15", icon: "fwd15", label: "15 saniye ileri", run: () => seekBy(15000) },
      );
    for (const h of hideItems(it)) out.push({ key: `hide:${h.label}`, icon: "hide", label: h.raw ? h.label : h.label[0] + h.label.slice(1).toLocaleLowerCase("tr-TR"), run: () => h.run?.() });
    if (isSp) out.push({ key: "dev", icon: "devices", label: "Bir cihaza bağlan", sub: "Telefon, hoparlör, başka bilgisayar", run: openDeviceList });
    out.push({ key: "lyr", icon: "lyrics", label: "Sözleri göster", more: true, run: () => push({ kind: "lyrics" }) });
    out.push({ key: "lyrs", icon: "image", label: "Sözleri paylaş", sub: "Seçtiğin satırlardan görsel", more: true, run: () => ui.set({ dialog: { kind: "lyricShare" } }) });
    if (ar) out.push({ key: "artist", icon: "mic", label: "Sanatçıya git", sub: ar.name, more: true, run: () => openArtist(ar.uri!, ar.name) });
    if (al) out.push({ key: "album", icon: "disc", label: al.uri!.startsWith("spotify:show:") ? "Podcast'e git" : "Albüme git", sub: al.name, more: true, run: () => openAlbum(al.uri!, al.name) });
    if (isSp) {
      out.push({ key: "link", icon: "pin", label: "Bağlantıyı kopyala", run: () => copyLink(it.uri) });
      out.push({ key: "card", icon: "image", label: "Görsel olarak paylaş", more: true, run: () => ui.set({ dialog: { kind: "shareCard", uri: it.uri } }) });
      out.push({ key: "web", icon: "external", label: "Spotify'da aç", run: () => openUrl(openLink(it.uri)) });
    }
    return out;
  })();
  // Bu şarkı ekranı açılınca beğeni durumu tazelensin
  const infoUri = !searching && screen.kind === "info" ? now.item?.uri ?? "" : "";
  useEffect(() => {
    if (infoUri.startsWith("spotify:")) refreshLiked([infoUri]).catch(() => {});
  }, [infoUri]);

  // Profilim: hesap, Naphian'daki dinleme özeti ve kişisel listelere kısayollar
  const onProfile = !searching && screen.kind === "profile";
  const [followers, setFollowers] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (onProfile && followers === undefined)
      sp.me()
        .then((m: any) => typeof m?.followers?.total === "number" && setFollowers(m.followers.total))
        .catch(() => {});
  }, [onProfile]);
  const myLists = lib.me ? lib.playlists.filter((p) => p.owner.id === lib.me!.id) : [];
  const prof = useStore(settings, (s) => ({ photo: s.profilePhoto ?? "", name: s.profileName ?? "" }));
  const myName = prof.name || lib.me?.display_name || lib.me?.id || "";
  const myPhoto = prof.photo || bestImage(lib.me?.images, 96);
  const changePhoto = async () => {
    try {
      const d = await pickSquarePhoto();
      if (d) (setSetting("profilePhoto", d), toast("PROFİL FOTOĞRAFI DEĞİŞTİ", "ok"));
    } catch {
      toast("BU RESİM KULLANILAMADI", "error");
    }
  };
  const changeName = async () => {
    const v = await askText("Görünen ad", myName);
    if (v === null) return;
    const t = v.trim();
    setSetting("profileName", t === (lib.me?.display_name ?? "") ? "" : t);
  };
  const logout = async () => {
    if (!(await askConfirm("Spotify hesabından çıkış yapılsın mı?", "ÇIKIŞ YAP", true))) return;
    await invoke("auth_logout").catch(() => {});
    signedOut();
    setSetting("wheelMode", false);
    go({ page: "settings", tab: "hesap" });
  };
  const hush = useStore(privacy, (x) => x.on);
  const profRows: Row[] = [
    { key: "toptr", icon: "stats", label: "Çok dinlediklerin", more: true, run: () => push({ kind: "top", what: "tracks" }) },
    { key: "topar", icon: "star", label: "Favori sanatçıların", more: true, run: () => push({ kind: "top", what: "artists" }) },
    { key: "recent", icon: "refresh", label: "Son çalınanlar", more: true, run: openRecent },
    {
      key: "mine",
      icon: "library",
      label: "Çalma listelerin",
      value: String(myLists.length),
      more: true,
      run: () =>
        openList("mine", "Çalma listelerin", async () =>
          myLists.map((p) => ({ key: p.id, label: p.name, sub: p.total != null ? `${p.total} şarkı` : "Çalma listesi", cover: bestImage(p.images, 64), more: true, pl: p, run: () => openPlaylist(p) })),
          { fresh: true, empty: "Henüz kendi listen yok" },
        ),
    },
    { key: "photo", icon: "plus", label: "Profil fotoğrafını değiştir", sub: "Yalnız Naphian'da görünür", run: changePhoto },
    ...(prof.photo ? [{ key: "photo0", icon: "refresh", label: "Spotify fotoğrafına dön", run: () => setSetting("profilePhoto", "") }] : []),
    { key: "name", icon: "settings", label: "Görünen adı değiştir", sub: "Yalnız Naphian'da görünür", run: changeName },
    ...(prof.name ? [{ key: "name0", icon: "refresh", label: "Spotify adına dön", sub: lib.me?.display_name, run: () => setSetting("profileName", "") }] : []),
    ...(lib.me ? [{ key: "web", icon: "external", label: "Spotify'da profilimi aç", run: () => openUrl(openLink(lib.me!.uri)) }] : []),
    {
      key: "cache",
      icon: "refresh",
      label: "Önbelleği temizle",
      sub: "Listeler ve kapaklar yeniden yüklenir",
      run: () => {
        clearApiCache();
        loadLibrary(true);
        setLists({});
        toast("ÖNBELLEK TEMİZLENDİ", "ok");
      },
    },
    { key: "hush", icon: "mask", label: "Gizli oturum", sub: "Dinlediklerin kaydedilmez, Discord'da görünmez", value: hush ? "AÇIK" : "", run: togglePrivate },
    { key: "out", icon: "power", label: "Çıkış yap", sub: "Bu bilgisayardaki Spotify oturumunu kapatır", run: logout },
  ];

  // Ses efektleri: türler, ardından etki miktarı
  const fxRows: Row[] = [
    // Efektlerden bağımsız iki tuş; Speed Up'a bastıkça seçenek değişir
    { key: "t:slow", icon: "moon", label: "Slowed + Reverb", sub: "Kasetlerde: yavaş, kalın, yankılı", value: tempo === "slowrev" ? "●" : "", run: pressSlowed },
    { key: "t:fast", icon: "next", label: speedUpLabel(tempo), sub: "Kasetlerde: + Reverb, sade, Normal", value: isFast(tempo) ? "●" : "", run: pressSpeedUp },
    ...FX_LIST.map((f) => ({ key: `m:${f.id}`, icon: f.icon, label: f.label, sub: f.sub, value: fxMode === f.id ? "●" : "", run: () => setFx(f.id) })),
    ...FX_AMOUNTS.map(([l, v, ic]) => ({
      key: `a:${v}`,
      icon: ic,
      label: `Etki: ${l}`,
      value: Math.abs(fxAmount - v) < 0.05 ? "●" : "",
      run: () => setFx(fxMode === "off" ? "plak" : fxMode, v),
    })),
    // 16D: ses kafanın etrafında döner; seçili efektin (Salon vb.) üstüne açılıp kapanır.
    { key: "d16:0", icon: "power", label: "16D kapalı", sub: "Ses olduğu yerde", value: fx16d ? "" : "●", run: () => setFx16d(false) },
    { key: "d16:1", icon: "refresh", label: "16D açık", sub: "Ses kafanın etrafında dönüyor", value: fx16d ? "●" : "", run: () => setFx16d(true) },
    // Ses çıkışı: tek satır, içine girince cihazlar (değiştirilmedikçe sistemin varsayılanı)
    ...(isTauri ? [{ key: "out", icon: "volume", label: "Ses çıkışı", value: outputLabel().toLocaleUpperCase("tr-TR"), more: true, run: () => (refreshOutputs(), push({ kind: "output" })) }] : []),
  ];
  const outputRows: Row[] = outputChoices().map((c) => ({
    key: `o:${c.id}`,
    icon: c.id ? "volume" : "power",
    label: c.label,
    sub: c.sub,
    value: c.on ? "●" : "",
    run: () => setOutput(c.id),
  }));

  const playlistRow = (p: Playlist): Row => ({ key: p.id, label: p.name, sub: p.owner.display_name, cover: bestImage(p.images, 64), more: true, pl: p, run: () => openPlaylist(p) });
  const folders = useStore(settings, (s) => s.listFolders);
  const groups = groupLists(orderPlaylists(lib.playlists, pins), pins, folders);
  const playlistRows: Row[] = [
    ...groups.pinned.map(playlistRow),
    ...groups.folders.map(({ f, lists: inside }): Row => ({ key: f.id, icon: "folder", label: f.name, sub: `Klasör · ${inside.length} liste`, more: true, run: () => push({ kind: "list", id: `folder:${f.id}`, title: f.name }) })),
    ...groups.rest.map(playlistRow),
  ];

  const job = useStore(linkJob, (x) => x);
  const linkRow: Row = {
    key: "link",
    label: job.busy ? job.label : "Linkten MP3 ekle",
    sub: job.busy ? "Lütfen bekle" : job.err ?? "YouTube / SoundCloud linki yapıştır",
    more: !job.busy,
    run: async () => {
      if (job.busy) return;
      const v = await askText("YouTube / SoundCloud linki", "");
      if (v?.trim()) runLinkImport(v, screen.kind === "list" && screen.id.startsWith("tape:") && screen.id !== "tape:all" && screen.id !== `tape:${LIKED_TAPE}` ? screen.id.slice(5) : null);
    },
  };
  // Kaset listesi her çizimde kitaplıktan taze kurulur (yeni indirilen şarkı hemen görünsün).
  const tapeTrackRows = (id: string | null): Row[] => {
    const ids = tapeIds(tapes, id);
    return ids
      .map((tid) => tapes.tracks.find((t) => t.id === tid))
      .filter(Boolean)
      .map((t) => ({
        key: t!.id,
        kid: t!.id,
        label: t!.title,
        sub: t!.artist,
        cover: coverSrc(t!),
        run: () => {
          playKaset(ids, t!.id, id);
          goNow();
        },
      }));
  };
  const tapeRows: Row[] = [
    linkRow,
    { key: "all", label: "Bütün dosyalar", sub: `${tapes.tracks.length} şarkı`, more: true, run: () => openTape(null, "Bütün dosyalar") },
    ...tapes.tapes.map((t) => ({ key: t.id, label: t.name, sub: `${t.track_ids.length} şarkı`, more: true, run: () => openTape(t.id, t.name) })),
  ];

  // ana menü başlığı: hesabın görünen adı (yoksa kullanıcı adı)
  let title = myName || "NAPHIAN";
  const profSt = onProfile ? profStats(history()) : null;
  let emptyNote: string | undefined;
  let rows: Row[] = [];
  const artistId = !searching && screen.kind === "list" && screen.id.startsWith("artist:") ? screen.id.slice(7) : "";
  const tabOf = (id: string): ArtTab => artTab[id] ?? "top";
  let loading = false;
  let error: string | undefined;
  if (searching) {
    title = "ARA";
    rows = search?.rows ?? [];
    loading = !!search?.loading;
    error = search?.error;
  } else if (screen.kind === "menu") rows = menuRows;
  else if (screen.kind === "playlists") {
    title = "Çalma listeleri";
    rows = playlistRows;
    loading = !lib.loaded;
  } else if (screen.kind === "tapes") {
    title = "Kasetler";
    rows = tapeRows;
  } else if (screen.kind === "queue") {
    title = "Sırada";
    rows = queueRows;
  } else if (screen.kind === "info") {
    title = "Bu şarkı";
    rows = infoRows;
  } else if (screen.kind === "profile") {
    title = "Profilim";
    rows = profRows;
  } else if (screen.kind === "fx") {
    title = "Ses efektleri";
    rows = fxRows;
  } else if (screen.kind === "output") {
    title = "Ses çıkışı";
    rows = outputRows;
  } else if (screen.kind === "top") {
    const d = lists[`top:${screen.what}:${topRange}`];
    title = screen.what === "tracks" ? "Çok dinlediklerin" : "Favori sanatçıların";
    emptyNote = d?.empty;
    rows = d?.rows ?? [];
    loading = d?.loading ?? true;
    error = d?.error;
  } else if (screen.kind === "list" && screen.id.startsWith("tape:")) {
    title = screen.title;
    rows = [...(screen.id === `tape:${LIKED_TAPE}` ? [] : [linkRow]), ...tapeTrackRows(screen.id === "tape:all" ? null : screen.id.slice(5))];
  } else if (screen.kind === "list" && screen.id.startsWith("folder:")) {
    // Klasör her çizimde ayarlardan taze kurulur
    const fo = groups.folders.find(({ f }) => f.id === screen.id.slice(7));
    title = fo?.f.name ?? screen.title;
    emptyNote = "Bu klasör boş. Bir listeye sağ tıklayıp Klasöre taşı de.";
    rows = fo?.lists.map(playlistRow) ?? [];
  } else if (screen.kind === "list") {
    const d = lists[artistId ? `${screen.id}:${tabOf(artistId)}` : screen.id];
    title = screen.title;
    emptyNote = d?.empty;
    rows = d?.rows ?? [];
    loading = d?.loading ?? true;
    error = d?.error;
    // Beğenilen kasetler her çizimde taze: Spotify'a sorulmaz, yalnız Naphian'da durur
    const tapesLiked = screen.id === "liked" ? likedKasetIds(tapes).length : 0;
    if (tapesLiked) rows = [{ key: "tapes", icon: "tape", label: "Kasetlerden", sub: `${tapesLiked} şarkı · yalnız Naphian'da`, more: true, run: () => openTape(LIKED_TAPE, "Beğenilen kasetler") }, ...rows];
  } else if (screen.kind === "now") title = "Şimdi çalıyor";
  else if (screen.kind === "lyrics") title = "Sözler";

  // Açık liste internet yüzünden yüklenemediyse bağlantı dönünce kendiliğinden yeniden istenir
  useRetryOnline(!!error, () => {
    if (searching) return setSearchRetry((n) => n + 1);
    const key = screen.kind === "top" ? `top:${screen.what}:${topRange}` : screen.kind === "list" ? (artistId ? `${screen.id}:${tabOf(artistId)}` : screen.id) : "";
    listAt.current[key]?.again();
  });

  const cur = Math.min(sel[sel.length - 1] ?? 0, Math.max(0, rows.length - 1));
  // Uzun listede satırlar azar azar çizilir: binlerce beğenide her yeni sayfa ve her seçim hepsini yeniden çiziyordu.
  // Sona yaklaşınca (kaydırma ya da ok tuşları) sınır büyür.
  const rowsKey = searching ? "ara" : JSON.stringify(screen);
  const [drawn, setDrawn] = useState({ key: rowsKey, n: ROW_STEP });
  const limit = Math.max(drawn.key === rowsKey ? drawn.n : ROW_STEP, cur + ROW_STEP / 2);
  const growRows = (e: Event) => {
    const el = e.currentTarget as HTMLElement;
    if (limit < rows.length && el.scrollTop + el.clientHeight * 3 > el.scrollHeight) setDrawn({ key: rowsKey, n: limit + ROW_STEP });
  };
  const special = !searching && (screen.kind === "now" || screen.kind === "lyrics");
  const onSalon = !searching && screen.kind === "salon";

  // Arama sonuçlarının sonuna yaklaşınca sonraki 10'luğu iste
  const nearEnd = searching && !loading && rows.length > 0 && cur >= rows.length - 4;
  useEffect(() => {
    if (nearEnd) searchMore.current?.();
  }, [nearEnd, rows.length]);

  // Sanatçı profili: seçili sekme açılınca yüklenir
  const artKey = artistId ? `${artistId}:${tabOf(artistId)}` : "";
  useEffect(() => {
    if (artistId) loadArtistTab(artistId, tabOf(artistId));
  }, [artKey]);
  const topWhat = !searching && screen.kind === "top" ? screen.what : null;
  useEffect(() => {
    if (topWhat) loadTop(topWhat, topRange);
  }, [topWhat, topRange]);

  // ---- Sağ tık menüsü ----
  const rowMenu = (e: MouseEvent, r: Row) => {
    e.preventDefault();
    const items: MenuItem[] = [];
    const t = r.track;
    items.push({ label: r.qi !== undefined ? "BURADAN ÇAL" : t || r.kid ? "ÇAL" : "AÇ", run: r.run });
    if (r.qi !== undefined) {
      const n = queueRows.length;
      if (r.qi > 0) items.push({ label: "EN ÜSTE TAŞI", run: () => moveQueue(r.qi!, 0) });
      if (r.qi > 0) items.push({ label: "BİR YUKARI", run: () => moveQueue(r.qi!, r.qi! - 1) });
      if (r.qi < n - 1) items.push({ label: "BİR AŞAĞI", run: () => moveQueue(r.qi!, r.qi! + 1) });
      items.push({ label: "SIRADAN ÇIKAR", run: () => removeQueue(r.qi!) });
      items.push({ label: "SIRAYI TEMİZLE", run: () => clearQueue() });
    }
    if (t?.uri.startsWith("spotify:")) {
      const on = !!player.get().liked[t.uri];
      if (r.qi === undefined) items.push({ label: "SIRAYA EKLE", run: () => addToSpotifyQueue([t.uri]) });
      items.push({ label: "LİSTEYE EKLE…", run: () => ui.set({ dialog: { kind: "addToPlaylist", uris: [t.uri] } }) });
      items.push({ label: on ? "BEĞENİLENLERDEN ÇIKAR" : "BEĞEN", run: () => setLiked([t.uri], !on) });
      items.push({ label: "", sep: true });
      const ar = t.artists.find((a) => a.uri?.startsWith("spotify:artist:"));
      if (ar) items.push({ label: "SANATÇIYA GİT", run: () => openArtist(ar.uri!, ar.name) });
      if (t.album?.uri?.startsWith("spotify:album:")) items.push({ label: "ALBÜME GİT", run: () => openAlbum(t.album!.uri!, t.album!.name) });
      if (t.album?.uri?.startsWith("spotify:show:")) items.push({ label: "PODCAST'E GİT", run: () => openShow(t.album!.uri!, t.album!.name) });
      items.push(...hideItems({ ...t, name: r.label }).map((h) => ({ ...h, icon: undefined })));
      items.push({ label: "BAĞLANTIYI KOPYALA", run: () => navigator.clipboard.writeText(openLink(t.uri)).then(() => toast("BAĞLANTI KOPYALANDI", "ok")) });
    }
    // Liste, albüm, sanatçı, podcast: öbür görünümlerdeki sağ tık menüsünün aynısı
    const coll = r.pl?.uri ?? (/^spotify:(album|artist|show):/.test(r.key) ? r.key : "");
    if (coll) return openMenu(e, collectionItems(coll, r.label, r.run).map((m) => ({ ...m, icon: undefined })));
    const fo = folders.find((f) => f.id === r.key);
    if (fo) items.push(...folderMenu(fo).slice(1).map((m) => ({ ...m, icon: undefined })));
    const listId = !searching && screen.kind === "list" ? screen.id : "";
    // Kendi (ya da ortak) listende: şarkıyı listeden çıkar. Başkasının listesinde gösterilmez.
    const ownPl = t && listId.startsWith("pl:") ? lib.playlists.find((p) => p.id === listId.slice(3)) : undefined;
    if (t && ownPl && isOwn(ownPl)) {
      items.push({ label: "", sep: true });
      items.push({ label: "LİSTEDEN KALDIR", danger: true, run: () => removeFromPlaylist(ownPl, t.uri) });
    }
    if (r.kid) {
      const kid = r.kid;
      const tapeId = listId.startsWith("tape:") && listId !== "tape:all" && listId !== `tape:${LIKED_TAPE}` ? listId.slice(5) : null;
      const on = !!likedMap[`kaset:${kid}`];
      items.push({ label: on ? "BEĞENİLENLERDEN ÇIKAR" : "BEĞEN", run: () => setLiked([`kaset:${kid}`], !on) });
      items.push({ label: "", sep: true });
      if (tapeId) items.push({ label: "BU KASETTEN ÇIKAR", run: () => removeFromTape(tapeId, kid) });
      items.push({
        label: "KİTAPLIKTAN KALDIR",
        danger: true,
        run: async () => {
          // Geri alınamaz: kasetlerdeki yerleri de gider.
          if (!(await askConfirm(`"${r.label.toLocaleUpperCase("tr-TR")}" KİTAPLIKTAN KALDIRILSIN MI? (DOSYA SİLİNMEZ)`, "KALDIR", true))) return;
          await removeTracks([kid]).catch(toastError);
        },
      });
    }
    openMenu(e, items);
    if (r.qi !== undefined) queueMenuGuard(r.qi);
  };

  // Spotify listesinden çıkar: ekrandan hemen kalkar, hata olursa geri gelir.
  const removeFromPlaylist = async (p: Playlist, uri: string) => {
    const key = `pl:${p.id}`;
    const before = lists[key];
    if (!before) return;
    const at = before.rows.map((r, i) => (r.track?.uri === uri ? i : -1)).filter((i) => i >= 0);
    setLists((m) => (m[key] ? { ...m, [key]: { ...m[key], rows: m[key].rows.filter((r) => r.track?.uri !== uri) } } : m));
    try {
      await sp.removeFromPlaylist(p.id, [{ uri }]);
      clearApiCache(`/playlists/${p.id}`);
      loadLibrary(true);
      toast("ŞARKI LİSTEDEN KALDIRILDI", "ok", {
        label: "GERİ AL",
        run: async () => {
          try {
            for (const i of at) await sp.addToPlaylist(p.id, [uri], i);
            clearApiCache(`/playlists/${p.id}`);
            setLists((m) => ({ ...m, [key]: before }));
            loadLibrary(true);
          } catch (e) {
            toastError(e);
          }
        },
      });
    } catch (e) {
      setLists((m) => ({ ...m, [key]: before }));
      toastError(e);
    }
  };

  // Kasetten çıkar: dosya ve kitaplık kalır. Kaset satırları kitaplıktan kurulduğu için ekran kendiliğinden yenilenir.
  const removeFromTape = async (tapeId: string, kid: string) => {
    const all = kaset.get().library.tapes;
    const tp = all.find((x) => x.id === tapeId);
    if (!tp) return;
    try {
      await saveTapes(all.map((x) => (x.id === tapeId ? { ...x, track_ids: x.track_ids.filter((i) => i !== kid) } : x)));
      toast("KASETTEN ÇIKARILDI", "ok", {
        label: "GERİ AL",
        run: () => saveTapes(kaset.get().library.tapes.map((x) => (x.id === tapeId ? { ...x, track_ids: tp.track_ids } : x))).catch(toastError),
      });
    } catch (e) {
      toastError(e);
    }
  };

  // ---- Çark ----
  function step(d: number) {
    if (onSalon) return salonStep(d);
    if (special) {
      setVolume(settings.get().volume + d * 2);
      return;
    }
    if (!rows.length) return;
    setSelAt(Math.max(0, Math.min(rows.length - 1, cur + d)));
  }
  /** çarkı çevirmek: her ekranda sesi ayarlar (listede gezmek ok tuşları / fare ile) */
  function turn(d: number) {
    if (onSalon) return salonStep(d);
    setVolume(settings.get().volume + d * 2);
  }
  function select() {
    if (onSalon) return salonSelect();
    if (special) {
      togglePlay();
      return;
    }
    rows[cur]?.run();
  }
  /** orta tuş: şimdi çalan şarkının ekranına gider (çalma/duraklatma alttaki tuşta) */
  function centerPress() {
    if (searching) setQ("");
    if (!now.item) return select();
    if (screen.kind === "now" && !searching) return;
    if (screen.kind === "lyrics" && stack[stack.length - 2]?.kind === "now") return back();
    push({ kind: "now" });
  }
  const stepRef = useRef(step);
  stepRef.current = step;
  const turnRef = useRef(turn);
  turnRef.current = turn;
  const selectRef = useRef(select);
  selectRef.current = select;
  const backRef = useRef(back);
  backRef.current = back;

  const wheelRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ last: number; acc: number; moved: boolean; zone: string | null } | null>(null);
  // ⏮/⏭ basılı tutulunca şarkıda geri/ileri sar (kısa basış yine önceki/sonraki şarkı)
  const hold = useRef<{ t?: number; iv?: number; n: number }>({ n: 0 });
  const stopHold = () => {
    clearTimeout(hold.current.t);
    clearInterval(hold.current.iv);
    hold.current = { n: 0 };
  };
  // görünüm değişirken (Ctrl+J, mini) basılı tutma sürüyorsa sarma arka planda durmadan çalışmasın
  useEffect(() => () => stopHold(), []);
  const angAt = (e: PointerEvent) => {
    const r = wheelRef.current!.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
  };
  const quadAt = (a: number) => (a >= -135 && a < -45 ? "menu" : a >= -45 && a < 45 ? "next" : a >= 45 && a < 135 ? "play" : "prev");
  const [hz, setHz] = useState<string | null>(null);
  const onDown = (e: PointerEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest(".wh-center") || e.button) return; // sağ/orta tuş şarkı değiştirmesin
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    // çarkın hangi çeyreğine basıldıysa o tuş sayılır (yalnız yazı/simge değil, bütün dilim)
    const a = angAt(e);
    const quad = quadAt(a);
    drag.current = { last: a, acc: 0, moved: false, zone: (t.closest(".wh-z") as HTMLElement | null)?.dataset.z ?? quad };
    const z = drag.current.zone;
    if (z === "prev" || z === "next") {
      const dir = z === "next" ? 1 : -1;
      stopHold();
      hold.current.t = window.setTimeout(() => {
        const d = drag.current;
        if (!d || d.zone !== z) return;
        d.moved = true; // bırakınca şarkı değiştirme
        setPress(z);
        const tick = () => {
          const h = hold.current;
          h.n++;
          // basılı kaldıkça hızlanır: 2 sn, sonra 5 sn, sonra 10 sn adım
          const step = h.n < 6 ? 2000 : h.n < 14 ? 5000 : 10000;
          seek(positionNow() + dir * step);
        };
        tick();
        hold.current.iv = window.setInterval(tick, 220);
      }, 380);
    }
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) {
      // fare hangi dilimdeyse o tuş belirginleşir
      const q = (e.target as HTMLElement).closest(".wh-center") ? null : quadAt(angAt(e));
      if (q !== hz) setHz(q);
      return;
    }
    const a = angAt(e);
    let delta = a - d.last;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    d.last = a;
    d.acc += delta;
    setAngle((x) => x + delta);
    while (Math.abs(d.acc) >= STEP_DEG) {
      if (!hold.current.iv) clearTimeout(hold.current.t);
      d.moved = true;
      const dir = Math.sign(d.acc);
      d.acc -= dir * STEP_DEG;
      turnRef.current(dir);
    }
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (hold.current.iv) setPress(null);
    stopHold();
    const zone = d?.zone;
    if (!d || d.moved || !zone) return;
    e.preventDefault();
    flash(zone);
    if (zone === "menu") backRef.current();
    else if (zone === "prev") prev();
    else if (zone === "next") next();
    else if (zone === "play") togglePlay();
  };
  function flash(z: string) {
    setPress(z);
    setTimeout(() => setPress((p) => (p === z ? null : p)), 160);
  }

  // Fare tekerleği ve klavye
  const wheelAcc = useRef(0);
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    wheelAcc.current += e.deltaY;
    setAngle((x) => x + e.deltaY / 6);
    while (Math.abs(wheelAcc.current) >= 50) {
      const dir = Math.sign(wheelAcc.current);
      wheelAcc.current -= dir * 50;
      turnRef.current(dir);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable;
      const u = ui.get();
      if (u.dialog || u.palette || u.quick || u.menu || e.ctrlKey || e.metaKey || e.altKey) return;
      // Sohbet gibi başka bir yazı alanındayken çarkın ok/Enter kısayolları devreye girmesin:
      // Enter mesajı göndersin, orta tuşa basmasın. Yalnızca çarkın kendi arama kutusu çarkı sürer.
      if (typing && t.id !== "wheel-search" && e.key !== "Escape") return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        stepRef.current(1);
        setAngle((x) => x + STEP_DEG);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        stepRef.current(-1);
        setAngle((x) => x - STEP_DEG);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (e.repeat) return; // basılı tutulan Enter menülerde kendi kendine ilerlemesin
        flash("center");
        selectRef.current();
      } else if (e.key === "Escape" || (e.key === "Backspace" && !typing)) {
        e.preventDefault();
        flash("menu");
        backRef.current();
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 7 sn hiçbir tuşa basılmazsa şimdi çalıyor ekranına geç
  const idleRef = useRef(() => {});
  idleRef.current = () => {
    const u = ui.get();
    if (!now.item || searching || u.dialog || u.palette || u.quick || u.menu) return;
    if (screen.kind === "now" || screen.kind === "lyrics" || screen.kind === "salon") return;
    if (document.activeElement?.id === "wheel-search" || document.body.classList.contains("q-dragging")) return;
    push({ kind: "now" });
  };
  useEffect(() => {
    let t = 0;
    const arm = () => {
      clearTimeout(t);
      t = window.setTimeout(() => idleRef.current(), IDLE_MS);
    };
    const evs = ["pointerdown", "keydown", "wheel"] as const;
    evs.forEach((ev) => window.addEventListener(ev, arm, { passive: true }));
    arm();
    return () => {
      clearTimeout(t);
      evs.forEach((ev) => window.removeEventListener(ev, arm));
    };
  }, []);

  // Seçili satır görünür kalsın (çark ve klavyeyle seçince). Fareyle üstüne gelince kaydırma:
  // kenardaki yarım satıra gelince liste kayıp yeni satır imlecin altına giriyor, durmadan kayıyordu.
  const listRef = useRef<HTMLDivElement>(null);
  const hoverSel = useRef(false);
  useEffect(() => {
    if (hoverSel.current) {
      hoverSel.current = false;
      return;
    }
    listRef.current?.querySelector<HTMLElement>(".wl-row.on")?.scrollIntoView({ block: "nearest" });
  }, [cur, rows.length > 0, title]); // sayfa eklenince kaydırma

  // JAM penceresinin altındaki 6 yuvarlak tuş (deck'tekilerle aynı işler)
  const jamTools: { l: string; icon: string; title: string; run: (e: MouseEvent) => void; lit?: boolean; dim?: boolean }[] = [
    { l: "PANEL", icon: "panel", title: "Çalma listeleri penceresi", lit: plOpen, run: () => togglePl() },
    { l: "SÖZ", icon: "mic", title: "Sözler", lit: !searching && screen.kind === "lyrics", run: () => (screen.kind === "lyrics" ? back() : push({ kind: "lyrics" })) },
    { l: "SIRA", icon: "queue", title: "Sıra", lit: !searching && screen.kind === "queue", run: () => (screen.kind === "queue" ? back() : push({ kind: "queue" })) },
    { l: "UYKU", icon: "moon", title: "Uyku zamanlayıcısı", lit: sleepOn, run: () => ui.set({ dialog: { kind: "sleep" } }) },
    { l: "EQ", icon: "fx", title: `Efekt: ${fxLabel()}`, lit: fxOn && (isK || lsFx), dim: !isK && !lsFx, run: (e) => openFxMenu(e, isK) },
    { l: "MİNİ", icon: "mini", title: "Mini oynatıcı (Ctrl+Shift+M)", run: () => enterMini() },
  ];

  const activePl = screen.kind === "list" ? screen.id : "";

  // JAM penceresindeki sıra (sürükle bırak)
  const jamItems: QItem[] = queueRows.slice(0, 30).map((r) => ({
    key: r.key,
    name: r.label,
    artists: r.track?.artists ?? [{ name: r.sub ?? "" }],
    album: r.track?.album,
    cover: r.cover,
    durationMs: 0,
    uri: r.track?.uri,
    badge: isMixTrack(r.track?.uri) ? "MİX" : undefined,
  }));

  return (
    <div class={`wheel-app ${foto ? "body-foto" : ""} ${skin.finish !== "plain" ? `skinned fin-${skin.finish}` : ""} ${quick ? "qs-on" : ""}`} style={{ ...skinRackVars(skin.finish, skin.color, skin.tarz), ...skinVars(skin.finish, skin.color) }}>
      <header class="wh-top" data-tauri-drag-region>
        <span class="wh-top-sp" data-tauri-drag-region />
        <QuickSettings />
      </header>

      <div class="wh-stage" style={{ zoom: String(zoom), "--wzoom": String(zoom), "--fbase": `${fotoBase}px` }}>
        <div class="wh-rig">
          {/* PL: küçük pencere, tıklayınca sola açılır */}
          <aside class={`wh-wing w-l ${plOpen ? "open" : SHAPE ? "ws-on" : ""}`}>
            {plOpen ? (
              <div class="wh-full">
                <button class="wh-wing-head wh-closer" onClick={() => togglePl(false)} title="Kapat">
                  <span class="wh-wing-name">Playlists</span>
                  <span class="wh-wing-title">{lib.playlists.length} liste</span>
                  <span class="wh-closer-ic">
                    <Icon name="forward" size={14} />
                  </span>
                </button>
                <div class="wh-wing-scroll">
                  <WheelLibrary active={activePl} openLiked={openLiked} openPlaylist={openPlaylist} openArtist={openArtist} openAlbum={openAlbum} openTape={openTape} openEpisodes={openEpisodes} onOptions={openOptions} onPlay={playOpt} />
                </div>
              </div>
            ) : SHAPE ? (
              <WingShape v={SHAPE} side="l" onOpen={() => togglePl(true)} d={{ cover: bestImage(lib.playlists[0]?.images, 128), sub: `${lib.playlists.length} liste`, count: lib.playlists.length }} />
            ) : MINI ? (
              <PlMiniView
                v={MINI}
                onOpen={() => togglePl(true)}
                d={{ covers: lib.playlists.slice(0, 4).map((p) => bestImage(p.images, 128)), names: lib.playlists.slice(0, 4).map((p) => p.name), count: lib.playlists.length, tapes: tapes.tapes.length }}
              />
            ) : (
              <button class="wh-mini" onClick={() => togglePl(true)} title="Çalma listelerini aç">
                <span class="wh-mini-head">
                  <Icon name="back" size={12} />
                  <span class="wh-tag">PL</span>
                </span>
                <span class="wh-mini-grid">
                  {lib.playlists.slice(0, 4).map((p) => (
                    <Cover key={p.id} src={bestImage(p.images, 64)} size={34} label={p.name} />
                  ))}
                </span>
                <span class="wh-mini-sub">{lib.playlists.length} liste</span>
              </button>
            )}
          </aside>

          {/* Cihaz */}
          <div
            class={`wh-device ${skin.finish !== "plain" ? `skin sk-${skin.finish}` : ""} ${foto ? "sk-foto" : ""}`}
            style={skinVars(skin.finish, skin.color)}
            onPointerDown={(e) => (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains("wh-grab")) && dragWindow(e)}
          >
            <span class="wh-grab" title="Tutup sürükle: pencereyi taşı" />
            {(["tl", "tr", "bl", "br"] as const).map((c) => (
              <span key={c} class={`wh-rsz ${c}`} title="Köşeden tutup sürükle: büyüt / küçült (çift tık: varsayılan boy)" onPointerDown={startResize} onDblClick={() => setSetting("wheelScale", 1)} />
            ))}
            <span class="wh-led" title={now.playing ? "Çalıyor" : "Duraklatıldı"} data-on={now.playing ? "1" : "0"} />
            <div class={`wh-screen ${special && screen.kind === "now" && NOW_FULL.has(NP) ? "np-full" : ""}`}>
              <form
                class="wh-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  (document.activeElement as HTMLElement | null)?.blur?.();
                }}
              >
                <span class="wh-navs">
                  <button type="button" class="wh-nav" onClick={home} disabled={stack.length < 2 && !searching} title="Ana menü">
                    <Icon name="home" size={12} />
                  </button>
                  <button type="button" class={`wh-nav wh-gear ${quick ? "on" : ""}`} onClick={() => ui.set({ quick: !quick })} title="Ayarlar (Ctrl+,)">
                    <Icon name="settings" size={12} />
                  </button>
                  <button type="button" class="wh-nav" onClick={() => (flash("menu"), back())} disabled={stack.length < 2 && !searching} title="Geri">
                    <Icon name="back" size={12} />
                  </button>
                  <button type="button" class="wh-nav" onClick={forward} disabled={!fwd.length} title="İleri">
                    <Icon name="forward" size={12} />
                  </button>
                  <PatchNotesButton class="wh-nav wh-patch" size={12} />
                  {salonOn ? (
                    <button type="button" class={`wh-nav wh-salon ${onSalon ? "on" : ""}`} onClick={() => (onSalon ? back() : push({ kind: "salon" }))} title="Sohbet">
                      <Icon name="chat" size={12} />
                      {salonUnread && !onSalon ? <span class="sl-badge">{salonUnread > 99 ? "99+" : salonUnread}</span> : null}
                    </button>
                  ) : null}
                </span>
                <Icon name="search" size={13} />
                <input id="wheel-search" placeholder="Ara…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} spellcheck={false} />
                <span class="wh-batt" title={now.playing ? "Çalıyor" : "Duraklatıldı"}>
                  {now.playing ? <Icon name="play" size={10} /> : <Icon name="pause" size={10} />}
                </span>
              </form>
              {searching ? (
                <div class="wh-sfil" role="tablist">
                  {SEARCH_FILTERS.map(([id, label]) => (
                    <button key={id} type="button" role="tab" class={`wh-sf ${sf === id ? "on" : ""}`} onMouseDown={(e) => e.preventDefault()} onClick={() => setSf(id)}>
                      {label}
                    </button>
                  ))}
                </div>
              ) : (special && screen.kind === "now") || onSalon ? null : screen.kind === "info" ? (
                <InfoHero />
              ) : screen.kind === "profile" ? (
                <ProfileHead v={PROF || PROF_HEAD} name={myName || "Profilim"} avatar={myPhoto} meta={[`${myLists.length} liste`, followers !== undefined ? `${followers} takipçi` : null].filter(Boolean).join(" · ")} st={profSt!} onPhoto={changePhoto} onMeta={openFollow} />
              ) : screen.kind === "fx" ? (
                <FxHero />
              ) : screen.kind === "top" ? (
                <TopHero
                  what={screen.what}
                  range={topRange}
                  count={rows.filter((r) => r.key !== "all").length}
                  onRange={(r) => {
                    setTopRange(r);
                    setSelAt(0);
                  }}
                />
              ) : artistId ? (
                <div class="wh-art">
                  <div class="wh-art-h">
                    <span class="wh-art-img">
                      <Cover src={artMeta[artistId]?.image} size={30} label={title} />
                    </span>
                    <span class="wh-art-t">
                      <small>{artMeta[artistId]?.listeners !== undefined ? `Sanatçı · ${fmtPlays(artMeta[artistId]!.listeners!)} aylık dinleyici` : "Sanatçı"}</small>
                      <b>{artMeta[artistId]?.name || title}</b>
                    </span>
                  </div>
                  <div class="wh-sfil" role="tablist">
                    {ART_TABS.map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        class={`wh-sf ${tabOf(artistId) === id ? "on" : ""}`}
                        onClick={() => {
                          setArtTab((m) => ({ ...m, [artistId]: id }));
                          setSelAt(0);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div class="wh-title">{title}</div>
              )}
              {onSalon ? (
                <SalonView compact />
              ) : special && screen.kind === "now" ? (
                <NowVariant v={NP} onArtist={(u, n) => openArtist(u, n)} onAlbum={(u, n) => openAlbum(u, n)} onLyrics={() => push({ kind: "lyrics" })} />
              ) : special ? (
                <LyricsScreen onCover={() => (stack[stack.length - 2]?.kind === "now" ? back() : push({ kind: "now" }))} />
              ) : (
                <div class="wl" ref={listRef} onScroll={growRows}>
                  {loading && !rows.length ? <div class="wl-note">Yükleniyor…</div> : null}
                  {error ? <div class="wl-note err">{error}</div> : null}
                  {!loading && !error && !rows.length ? <div class="wl-note">{searching ? "Sonuç yok" : emptyNote ?? "Boş"}</div> : null}
                  {rows.slice(0, limit).map((r, i) => (
                    <button
                      key={r.key}
                      class={`wl-row ${i === cur ? "on" : ""}`}
                      onClick={() => {
                        setSelAt(i);
                        r.run();
                      }}
                      onContextMenu={(e) => {
                        setSelAt(i);
                        rowMenu(e, r);
                      }}
                      onMouseEnter={() => {
                        if (i === cur) return;
                        hoverSel.current = true;
                        setSelAt(i);
                      }}
                    >
                      {r.icon ? (
                        <span class="wl-ic">
                          <Icon name={r.icon} size={14} />
                        </span>
                      ) : r.cover !== undefined || r.sub ? (
                        <Cover src={r.cover} size={26} round={r.round} label={r.label} />
                      ) : null}
                      <span class="tt">
                        <span class="t-name">{r.label}</span>
                        {r.track && r.track.artists.some((a) => a.uri?.startsWith("spotify:artist:")) && r.sub === names(r.track.artists) ? (
                          <span class="t-artist">
                            {r.track.artists.map((a, k) => (
                              <>
                                {k ? ", " : ""}
                                {a.uri?.startsWith("spotify:artist:") ? (
                                  <span
                                    class="wl-ar"
                                    role="link"
                                    title={`${a.name} profiline git`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openArtist(a.uri!, a.name);
                                    }}
                                  >
                                    {a.name}
                                  </span>
                                ) : (
                                  a.name
                                )}
                              </>
                            ))}
                          </span>
                        ) : r.sub ? (
                          <span class="t-artist">{r.sub}</span>
                        ) : null}
                      </span>
                      {r.value ? <span class="wl-val">{r.value}</span> : null}
                      {r.more ? <span class="wl-more">›</span> : null}
                    </button>
                  ))}
                </div>
              )}
              {onProfile && profSt ? <ProfileBand v={PROF || PROF_BAND} st={profSt} /> : null}
            </div>

            <div
              class="wh-wheel"
              style={{ "--a": `${angle}deg` }}
              ref={wheelRef}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={() => {
                // basılı tutarken iptal olursa (dokunmatik, pencere odağı) sarma sürüp gitmesin
                drag.current = null;
                            if (hold.current.iv) setPress(null);
                stopHold();
              }}
              onPointerLeave={() => setHz(null)}
              onWheel={onWheel}
              title="Çevir: ses · Ortası: seç"
            >
              <div class="wh-ring" style={{ "--a": `${angle}deg` }}>
                <span class="wh-grip" />
              </div>
              <button class={`wh-z z-menu ${press === "menu" ? "p" : ""} ${hz === "menu" ? "h" : ""}`} data-z="menu" title="Menü / geri">
                MENÜ
              </button>
              <button class={`wh-z z-prev ${press === "prev" ? "p" : ""} ${hz === "prev" ? "h" : ""}`} data-z="prev" title="Önceki">
                <Icon name="prev" size={17} />
              </button>
              <button class={`wh-z z-next ${press === "next" ? "p" : ""} ${hz === "next" ? "h" : ""}`} data-z="next" title="Sonraki">
                <Icon name="next" size={17} />
              </button>
              <button class={`wh-z z-play ${press === "play" ? "p" : ""} ${hz === "play" ? "h" : ""}`} data-z="play" title="Çal / duraklat">
                <Icon name="play" size={13} />
                <Icon name="pause" size={13} />
              </button>
              <button
                class={`wh-center ${press === "center" ? "p" : ""}`}
                onClick={() => {
                  flash("center");
                  centerPress();
                }}
                title="Şimdi çalan"
              />
            </div>

            <WheelVolume v={VOL} vol={Math.round(vol)} />
          </div>

          {/* JAM · VS: küçük pencere, tıklayınca sağa açılır */}
          <aside class={`wh-wing w-r ${jamOpen ? "open" : SHAPE ? "ws-on" : ""}`}>
            {jamOpen ? (
              <div class="wh-full">
                <button class="wh-wing-head wh-closer" onClick={() => toggleJam(false)} title="Kapat">
                  <span class="wh-closer-ic">
                    <Icon name="back" size={14} />
                  </span>
                  <span class={`wh-onair ${now.playing ? "on" : ""}`} />
                  <span class="wh-wing-name">On Air</span>
                  <span class="wh-wing-title">Şimdi çalıyor</span>
                </button>
                <div class="wj-next-h">
                  SIRADA <span class="dim">{jamItems.length ? `${jamItems.length} şarkı · basılı tut, sürükle` : ""}</span>
                </div>
                <div class="q-scroll">
                  {jamItems.length ? (
                    <QueueList numbered items={jamItems} nav={nav} onMove={moveQueue} onRemove={removeQueue} onPlay={(i) => queueRows[i]?.run()} />
                  ) : (
                    <div class="wl-note">Sıra boş</div>
                  )}
                </div>
                <div class="wj-mix-row">
                <button
                  class={`wj-mix ${mixOn ? "on" : ""} ${mix.busy ? "busy" : ""}`}
                  onClick={toggleSmartMix}
                  aria-pressed={mixOn}
                  title={mixOn ? "Akıllı Mix açık: her iki şarkıda bir dinlediğin türde yeni bir şarkı sıraya karışır. Kapatmak için tıkla." : "Akıllı Mix: kendi listeni dinlerken araya dinlediğin türde başka şarkılar karışsın"}
                >
                  <span class="wj-knob">
                    <Icon name="spark" size={16} />
                  </span>
                  <span class="wj-mix-t">
                    <b>AKILLI MİX</b>
                    <small title={mix.last ? `Son eklenen: ${mix.last}` : undefined}>
                      {mixOn ? (mix.busy ? "Şarkı seçiliyor…" : mix.note ? mix.note : mix.added ? `Açık · ${mix.added} şarkı karıştı` : "Açık · benzer şarkılar karışacak") : "Kapalı · benzer şarkılar kat"}
                    </small>
                  </span>
                  <span class="wj-mix-sw" aria-hidden="true">
                    <span class="wj-mix-knob" />
                  </span>
                </button>
                </div>
                <div class="wj-info">
                  <div class={`wj-jam ${jamLink ? "on" : ""}`}>
                    <span class="wj-jam-led" />
                    <span class="wj-jam-t">
                      <b>JAM</b>
                      <small>{jamWait ? "Davet linkini kopyala" : jamLink ? "Link hazır" : "Birlikte dinle"}</small>
                    </span>
                    <button class="wj-key" onClick={startJam} title="Spotify uygulamasını aç: Jam başlat → Davet et → Bağlantıyı kopyala">
                      <i />
                      BAŞLAT
                    </button>
                    <button class="wj-key" onClick={copyInvite} title={jamLink ? "Jam bağlantısını arkadaşına atmak için kopyala" : "Önce BAŞLAT ile Spotify'da Jam davet bağlantısını kopyala"}>
                      <i />
                      LİNK
                    </button>
                  </div>
                  <InfoLcd item={now.item} source={now.source} />
                  <div class="wj-tools">
                    {jamTools.map((t) => (
                      <button key={t.l} class={`wj-tool ${t.lit ? "lit" : ""} ${t.dim ? "dim" : ""}`} onClick={t.run} title={t.title}>
                        <span class="wj-knob">
                          <Icon name={t.icon} size={15} />
                        </span>
                        <span class="wj-l">{t.l}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : SHAPE ? (
              <WingShape v={SHAPE} side="r" onOpen={() => toggleJam(true)} d={{ cover: now.item?.cover, sub: now.item?.name ?? "—" }} />
            ) : MINI ? (
              <JamMiniView v={MINI} onOpen={() => toggleJam(true)} d={{ next: jamItems.slice(0, 3).map((q) => q.name) }} />
            ) : (
              <button class="wh-mini" onClick={() => toggleJam(true)} title="Çalan şarkı ve sırayı aç">
                <span class="wh-mini-head">
                  <span class="wh-tag">JAM</span>
                  <span class="wh-tag vs">VS</span>
                  <Icon name="forward" size={12} />
                </span>
                <Cover src={now.item?.cover} size={58} label={now.item?.name ?? ""} />
                <span class="wh-mini-sub">{now.item?.name ?? "—"}</span>
                <Spectrum bars={8} height={18} segs={6} />
              </button>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

function LyricsScreen({ onCover }: { onCover: () => void }) {
  return (
    <div class="wly-wrap">
      <LyricsBody />
      <button class="wly-back" onClick={onCover} title="Kapağa dön" aria-label="Kapağa dön">
        <Icon name="back" size={13} />
      </button>
    </div>
  );
}

function LyricsBody() {
  const now = useNow();
  const [lyr, setLyr] = useState<Lyrics | null | undefined>(undefined);
  const box = useRef<HTMLDivElement>(null);
  const idx = useLyricSync(lyr?.synced, box, now.durationMs);
  // kullanıcı kaydırdıysa bir süre otomatik kaydırmayı bırak
  const userAt = useRef(0);
  useEffect(() => {
    setLyr(undefined);
    if (!now.item) return;
    let alive = true;
    getLyrics(now.item.name, now.item.artists[0]?.name ?? "", now.item.album?.name ?? "", now.item.durationMs).then((l) => alive && setLyr(l));
    return () => {
      alive = false;
    };
  }, [now.item?.uri, now.item?.name, now.item?.artists[0]?.name]);
  useEffect(() => {
    const el = box.current;
    if (!el || idx < 0 || Date.now() - userAt.current < 3500) return;
    const line = el.children[idx + 1] as HTMLElement | undefined; // ilk çocuk boşluk
    if (line) el.scrollTo({ top: line.offsetTop - el.clientHeight / 2 + line.offsetHeight / 2, behavior: "smooth" });
  }, [idx]);
  if (!now.item) return <div class="wl-note">Bir şey çalmıyor.</div>;
  const lines = lyr?.synced;
  const touched = () => (userAt.current = Date.now());
  return lines?.length ? (
    <div
      class="wly wly-scroll"
      ref={box}
      onWheel={touched}
      onPointerDown={touched}
    >
      <span class="wly-pad" />
      {lines.map((l, i) => (
        <button
          key={i}
          class={`wly-l ${i === idx ? "cur" : i < idx ? "past" : ""}`}
          onClick={() => {
            userAt.current = 0;
            seek(l.ms);
          }}
          title="Buraya atla"
        >
          <LyricWords text={l.text} letters={Math.abs(i - Math.max(0, idx)) <= 1} />
        </button>
      ))}
      <span class="wly-pad" />
    </div>
  ) : (
    <div class="wly">
      {lyr === undefined ? (
        <span class="dim">Sözler aranıyor…</span>
      ) : lyr?.instrumental ? (
        <span class="dim">♪ Enstrümantal ♪</span>
      ) : lyr?.plain ? (
        <div class="wly-plain">{lyr.plain}</div>
      ) : (
        <span class="dim">Söz bulunamadı</span>
      )}
    </div>
  );
}

