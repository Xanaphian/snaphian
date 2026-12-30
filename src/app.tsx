import { startAutoUpdate } from "./lib/updater";
import { ProfilePage } from "./pages/Profile";
import { useEffect, useState } from "preact/hooks";
import { useStore } from "./lib/store";
import { go, goBack, goForward, routeKey, ui, type Route, replaceRoute, focusOnMount } from "./lib/ui";
import { loadSettings, pingUsage, settings, setSetting } from "./lib/settings";
import { invoke, isTauri, setMock } from "./lib/tauri";
import { loadLibrary } from "./lib/library";
import { ensureSoloist, initSoloistEvents } from "./lib/soloist";
import { initSoloistFx } from "./lib/soloistFx";
import { initOutput } from "./lib/output";
import { loadKaset } from "./lib/kaset";
import { canLike } from "./lib/kasetLikes";
import { cycleRepeat, initPlayer, next, prev, seekBy, setLiked, setVolume, toggleMute, togglePlay, toggleShuffle, useNow, player } from "./lib/player";
import { SCALE_OPTS } from "./components/SettingBits";
import { initAutoplayStop } from "./lib/autoplayStop";
import { initHiddenSkip } from "./lib/hiddenSkip";
import { initSmartMix, pressShuffle } from "./lib/smartMix";
import { initPickLoop } from "./lib/pickLoop";
import { jumpToPlaying } from "./lib/jump";
import { initHistory } from "./lib/history";
import { initTempo } from "./lib/tempoApply";
import { initRecentLists } from "./lib/recentLists";
import { applyVars, paletteVars, tarzVars } from "./lib/rackPalette";
import { themeById } from "./lib/themes";
import { PlayerBar, RightPanel, Sidebar, TopBar, UpdateBanner, WindowControls } from "./components/Layout";
import { Guard } from "./components/common";
import { CommandPalette, ContextMenu, Dialogs, Toasts } from "./components/Overlays";
import { WaveBackground, startEnergyLoop } from "./components/Visualizer";
import { SetupPage } from "./pages/Setup";
import { HomePage } from "./pages/Home";
import { SearchPage } from "./pages/Search";
import { AlbumPage, ArtistPage, LikedPage, PlaylistPage, ShowPage } from "./pages/Collections";
import { LibraryPage, LyricsPage, QueuePage, StatsPage } from "./pages/Misc";
import { DiscographyPage } from "./pages/Discography";
import { MixPage } from "./pages/Mix";
import { RecapPage } from "./pages/Recap";
import { KasetPage } from "./pages/Kaset";
import { SettingsPage } from "./pages/Settings";
import { mockInvoke } from "./lib/mockInvoke";
import { DeckView, MiniPlayer } from "./pages/Deck";
import { ListenView } from "./components/ListenView";
import { enterMini } from "./lib/window";
import { WheelView } from "./pages/Wheel";
import { DjView } from "./pages/Dj";
import { WheelMiniPlayer } from "./pages/WheelMiniPlayer";
import { WheelSetup } from "./pages/WheelSetup";
import { maybeAskAutostart } from "./lib/autostart";
import { maybeAskOwnApi } from "./lib/ownApi";
import { announceNotes } from "./lib/patchNotes";
import { checkAccessCode } from "./lib/access";
import { initSalon, salon, stopSalon } from "./lib/salon";
import { initEsle } from "./lib/esle";
import { EsleBar } from "./components/EsleBar";
import { SalonView } from "./components/Salon";
import "./standart.css";
import { StdBackground } from "./components/StdBackground";
import { UserPage } from "./pages/User";
import { EpisodesPage } from "./pages/Episodes";
import { NewsPage, RecentPage } from "./pages/Feed";
import { Icon } from "./components/Icon";

if (!isTauri) setMock(mockInvoke);

function Page({ route }: { route: Route }) {
  switch (route.page) {
    case "home":
      return <HomePage />;
    case "search":
      return <SearchPage q={route.q} start={route.tab} />;
    case "library":
      return <LibraryPage tab={route.tab} />;
    case "liked":
      return <LikedPage />;
    case "playlist":
      return <PlaylistPage id={route.id} />;
    case "album":
      return <AlbumPage id={route.id} />;
    case "artist":
      return <ArtistPage id={route.id} />;
    case "discography":
      return <DiscographyPage key={route.id} id={route.id} name={route.name} tab={route.tab} />;
    case "show":
      return <ShowPage id={route.id} />;
    case "episodes":
      return <EpisodesPage tab={route.tab} />;
    case "news":
      return <NewsPage />;
    case "recent":
      return <RecentPage />;
    case "queue":
      return <QueuePage />;
    case "lyrics":
      return <LyricsPage />;
    case "kaset":
      return <KasetPage tape={route.tape} />;
    case "profile":
      return <ProfilePage />;
    case "user":
      return <UserPage id={route.id} name={route.name} />;
    case "stats":
      return <StatsPage />;
    case "mix":
      return <MixPage id={route.id} />;
    case "recap":
      return <RecapPage />;
    case "settings":
      return <SettingsPage tab={route.tab} />;
    default:
      return <HomePage />;
  }
}

/** Alt + Shift + tuş: sayfaya git (Spotify'ın kısayolları). */
const GO_KEYS: Record<string, Route> = {
  KeyH: { page: "home" },
  KeyS: { page: "liked" },
  KeyQ: { page: "queue" },
  KeyM: { page: "mix", id: "weekly" },
  KeyN: { page: "mix", id: "releases" },
  Digit0: { page: "library" },
  Digit1: { page: "library", tab: "playlists" },
  Digit2: { page: "library", tab: "shows" },
  Digit3: { page: "library", tab: "artists" },
  Digit4: { page: "library", tab: "albums" },
};
const nowIsEpisode = () => !!(window as any).__dalgaNowUri?.startsWith("spotify:episode:");

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  // Kaydırma çubuğunda yazı yazılmaz: ses ya da efekt çubuğuna dokunduktan sonra da Boşluk çalışsın
  if (t?.tagName === "INPUT" && (t as HTMLInputElement).type === "range") return false;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

/** Pencerelerin (komut paleti, hızlı ayarlar…) göründüğü bir ekranda mıyız? Mini oynatıcıda ve kurulumda değil. */
const inMain = () => ui.get().view !== "mini" && ui.get().route.page !== "setup";

/** Ses kısayolu. DJ remiksinde ses ayarı yalnız A'nın payıdır: orada ikisinin ortak düzeyi değişir. */
function nudgeVolume(d: number) {
  if (!settings.get().djMode) return setVolume(settings.get().volume + d);
  import("./lib/deckB").then(({ deckB, setBaseVol }) => (deckB.get().on ? setBaseVol(deckB.get().baseVol + d) : setVolume(settings.get().volume + d)));
}

/** Geri/ileri yalnız sayfaların göründüğü ekranda: Hi-Fi, dinleme modu, çark ve DJ'de arkadaki sayfa gizlice değişmesin. */
const onPages = () => inMain() && ui.get().view === "app" && !settings.get().wheelMode && !settings.get().djMode;

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      // Tuş basılı tutulunca aç/kapat türü kısayollar durmadan gidip gelmesin (tarayıcının kendi işi yine engellenir)
      const first = !e.repeat;
      if (ctrl && (e.key === "k" || e.key === "K" || e.key === "p" || e.key === "P")) {
        e.preventDefault();
        if (first && inMain()) ui.set({ palette: !ui.get().palette });
        return;
      }
      if (ctrl && e.key === ",") {
        e.preventDefault();
        if (first && inMain() && ui.get().view === "app" && !settings.get().djMode) ui.set({ quick: !ui.get().quick });
        return;
      }
      if (ctrl && (e.key === "l" || e.key === "L")) {
        e.preventDefault();
        if (!first || !inMain() || ui.get().dialog) return;
        // Hi-Fi görünümü ve dinleme modu arama kutusunu örter: önce sayfaya dön
        ui.set({ palette: false, view: "app" });
        requestAnimationFrame(() => {
          const el = document.querySelector<HTMLInputElement>("#global-search, #wheel-search");
          el?.focus();
          el?.select();
        });
        return;
      }
      if (ctrl && !e.altKey && (e.key === "/" || e.key === "?")) {
        e.preventDefault();
        if (inMain() && !ui.get().dialog) ui.set({ dialog: { kind: "keys" } });
        return;
      }
      if (ctrl && !e.shiftKey && !e.altKey && (e.key === "f" || e.key === "F")) {
        // Açık listede ara (yoksa üstteki arama kutusu). Tarayıcının kendi arama çubuğu açılmasın.
        e.preventDefault();
        if (ui.get().dialog || ui.get().palette || ui.get().view !== "app") return;
        const box = document.querySelector<HTMLInputElement>(".list-tools input") ?? document.querySelector<HTMLInputElement>("#global-search, #wheel-search");
        box?.focus();
        box?.select();
        return;
      }
      if (ctrl && !e.altKey && ["+", "=", "-", "_", "0"].includes(e.key)) {
        // Yakınlaştır / uzaklaştır (Ayarlar > Görünüm > Boyut ile aynı ayar)
        e.preventDefault();
        if (!inMain()) return;
        const steps = SCALE_OPTS.map((o) => o[0] as number);
        const at = steps.indexOf(settings.get().uiScale);
        const to = e.key === "0" ? 1 : steps[Math.max(0, Math.min(steps.length - 1, (at < 0 ? steps.indexOf(1) : at) + (e.key === "-" || e.key === "_" ? -1 : 1)))];
        setSetting("uiScale", to);
        return;
      }
      if (ctrl && !e.altKey && (e.key === "r" || e.key === "R")) {
        // Pencere yeniden yüklenmesin (müzik kesilirdi): Spotify'daki gibi tekrar düğmesi
        e.preventDefault();
        if (first && inMain()) cycleRepeat();
        return;
      }
      if (e.altKey && e.shiftKey && !ctrl) {
        // Spotify'daki sayfa kısayolları. Harf yerine tuşun yeri okunur (Shift rakamı değiştirir).
        const to = GO_KEYS[e.code];
        const appView = inMain() && !settings.get().wheelMode && !settings.get().djMode;
        if (to && appView) {
          e.preventDefault();
          ui.set({ view: "app" });
          go(to);
          return;
        }
        if (e.code === "KeyJ" && appView) {
          e.preventDefault();
          jumpToPlaying();
          return;
        }
        if (e.code === "KeyB") {
          e.preventDefault();
          const uri = (window as any).__dalgaNowUri as string | undefined;
          if (first && inMain() && uri && canLike(uri)) setLiked([uri], !player.get().liked[uri]);
          return;
        }
        if (e.code === "KeyP" && inMain()) {
          e.preventDefault();
          if (!ui.get().dialog) ui.set({ dialog: { kind: "newPlaylist" } });
          return;
        }
        if (e.code === "KeyL" && appView) {
          e.preventDefault();
          setSetting("sideMini", !settings.get().sideMini);
          return;
        }
        if (e.code === "KeyR" && appView) {
          e.preventDefault();
          if (first) setSetting("rightPanel", !settings.get().rightPanel);
          return;
        }
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        if (onPages()) goBack();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        if (onPages()) goForward();
        return;
      }
      if (e.key === "F11" && !ctrl && !e.altKey) {
        // Standart görünümde tam ekran dinleme modu
        e.preventDefault();
        const v = ui.get().view;
        if (first && inMain() && settings.get().standardMode && (v === "app" || v === "listen")) ui.set({ view: v === "listen" ? "app" : "listen" });
        return;
      }
      if (ctrl && (e.key === "d" || e.key === "D")) {
        e.preventDefault();
        // Çark ve DJ'de bu görünüm yok: gizlice açılıp sonra normal görünüme geçince karşına çıkmasın
        if (first && inMain() && !settings.get().wheelMode && !settings.get().djMode) ui.set({ view: ui.get().view === "deck" ? "app" : "deck" });
        return;
      }
      if (ctrl && e.shiftKey && (e.key === "j" || e.key === "J")) {
        e.preventDefault();
        if (first && inMain()) setSetting("djMode", !settings.get().djMode);
        return;
      }
      if (ctrl && !e.shiftKey && (e.key === "j" || e.key === "J")) {
        e.preventDefault();
        // mini oynatıcıda ve kurulumda görünüm değişmez (pencere boyu karışmasın)
        if (first && inMain()) setSetting("wheelMode", !settings.get().wheelMode);
        return;
      }
      if (ctrl && e.shiftKey && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        enterMini();
        return;
      }
      if (ui.get().view === "mini") return;
      if (isTyping(e) || ui.get().dialog || ui.get().palette) return;
      if (e.key === " " && !ctrl) {
        e.preventDefault();
        // Odaktaki düğme boşlukla bir de kendisi tıklanmasın (çift çal/duraklat olmasın)
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === "BUTTON" || t.getAttribute("role") === "slider")) t.blur();
        if (first) togglePlay();
      } else if (!ctrl && !e.altKey && e.shiftKey && (e.key === "ArrowRight" || e.key === "ArrowLeft") && (e.target as HTMLElement | null)?.getAttribute("role") !== "slider") {
        e.preventDefault();
        const step = nowIsEpisode() ? 15000 : 5000;
        seekBy(e.key === "ArrowRight" ? step : -step);
      } else if (!ctrl && !e.altKey && !e.shiftKey && !settings.get().djMode && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        if (first) toggleMute();
      } else if (ctrl && e.shiftKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        // Çark ve DJ'de karıştırma düğmesi Akıllı Mix'i göstermez (çarkta ayrı anahtarı var)
        if (first) settings.get().wheelMode || settings.get().djMode ? toggleShuffle() : pressShuffle();
      } else if (ctrl && e.key === "ArrowRight") {
        e.preventDefault();
        next();
      } else if (ctrl && e.key === "ArrowLeft") {
        e.preventDefault();
        prev();
      } else if (ctrl && e.key === "ArrowUp") {
        e.preventDefault();
        nudgeVolume(5);
      } else if (ctrl && e.key === "ArrowDown") {
        e.preventDefault();
        nudgeVolume(-5);
      } else if (ctrl && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        const uri = (window as any).__dalgaNowUri as string | undefined;
        if (first && uri && canLike(uri)) setLiked([uri], !player.get().liked[uri]);
      }
    };
    // Fare yan tuşları ile geri/ileri
    const onMouse = (e: MouseEvent) => {
      if (!onPages()) return;
      if (e.button === 3) goBack();
      if (e.button === 4) goForward();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mouseup", onMouse);
    // Sağ tık menüsü yalnız bizim menülerimizde; tarayıcınınkini kapat (yazı alanları hariç).
    const noCtx = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName !== "INPUT" && t.tagName !== "TEXTAREA") e.preventDefault();
    };
    window.addEventListener("contextmenu", noCtx);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mouseup", onMouse);
      window.removeEventListener("contextmenu", noCtx);
    };
  }, []);
}

function NowUriBridge() {
  const now = useNow();
  (window as any).__dalgaNowUri = now.item?.uri;
  return null;
}

function AccessGate() {
  const [code, setCode] = useState("");
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await checkAccessCode(code).catch(() => false);
    setBusy(false);
    if (ok) setSetting("accessOk", true);
    else setErr(true);
  };
  return (
    <div class="boot">
      <div class="boot-screen" style={{ gap: "14px" }}>
        <span class="brand-word big">NAPHIAN</span>
        <div class="boot-lines">
          <span>ERİŞİM KODU GEREKLİ</span>
        </div>
        <input
          class="input mono"
          type="password"
          ref={focusOnMount}
          placeholder="xxxx-xxxx-xxxx-xxxx"
          value={code}
          spellcheck={false}
          onInput={(e) => (setCode((e.target as HTMLInputElement).value), setErr(false))}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        {err && <span style={{ color: "#ff6b6b" }}>Kod yanlış.</span>}
        <button class="btn" onClick={submit} disabled={busy || !code.trim()}>
          Aç
        </button>
      </div>
    </div>
  );
}

export function App() {
  const [booted, setBooted] = useState(false);
  const route = useStore(ui, (s) => s.route);
  const view = useStore(ui, (s) => s.view);
  const st = useStore(settings, (s) => ({ theme: s.theme, panel: s.rightPanel, crt: s.crtLines, scale: s.uiScale, motion: s.motion, perf: s.perf, rackPal: s.rackPalette, rackCustom: s.rackCustom }));
  const sideMini = useStore(settings, (s) => s.sideMini);
  const sideW = useStore(settings, (s) => (s.sideMini ? 76 : s.sideWidth));
  const rightW = useStore(settings, (s) => s.rightWidth);
  const deckZ = useStore(settings, (s) => s.deckScale || 1);
  const wheel = useStore(settings, (s) => s.wheelMode);
  const dj = useStore(settings, (s) => s.djMode);
  const std = useStore(settings, (s) => s.standardMode);
  const sohbetPanel = useStore(salon, (s) => s.panel);
  const accessOk = useStore(settings, (s) => s.accessOk);
  useShortcuts();
  // Normal/Standart görünümde pencere kenarlığı ve cam zemin kapalı (saydam pencerenin kenar
  // şeritleri beyaz görünmesin). Çark ve DJ kendi açılışlarında pencereyi "çıplak" yapar.
  useEffect(() => {
    if (isTauri && booted && !wheel && !dj) invoke("window_bare", { bare: false }).catch(() => {});
  }, [booted, wheel, dj]);

  useEffect(() => {
    (async () => {
      const t0 = performance.now();
      await loadSettings();
      // Yama notları: kurulumu bu açılıştan önce bitmiş olan (güncelleyen) kişiye yenilikleri haber ver
      const wasSetUp = settings.get().setupDone;
      initSoloistEvents();
      initSoloistFx();
      initOutput();
      initPlayer();
      initTempo();
      initSmartMix();
      initPickLoop();
      initHiddenSkip();
      initAutoplayStop();
      initEsle();
      initHistory();
      initRecentLists();
      startEnergyLoop();
      loadKaset();
      startAutoUpdate();
      pingUsage();
      {
        // X düğmesi tepsiye mi gizlesin, kapatsın mı: Rust tarafına bildir.
        let tray = settings.get().closeToTray;
        invoke("set_close_to_tray", { on: tray }).catch(() => {});
        settings.sub(() => {
          if (settings.get().closeToTray === tray) return;
          tray = settings.get().closeToTray;
          invoke("set_close_to_tray", { on: tray }).catch(() => {});
        });
      }
      // Kurulum bitince Salon'a bağlan: sunucu ilk bağlantıda "<İsim> aramıza katıldı" yazar.
      settings.sub(() => {
        const x = settings.get();
        if (!x.salonOn) stopSalon();
        else if (x.setupDone) initSalon();
      });
      let loggedIn = false;
      try {
        const auth = await invoke<{ logged_in: boolean }>("auth_status");
        loggedIn = auth.logged_in;
      } catch {}
      const s = settings.get();
      if (!loggedIn && !s.setupDone) {
        replaceRoute({ page: "setup" });
      } else {
        try {
          const last = JSON.parse(s.lastRoute) as Route;
          if (last && typeof last === "object" && last.page) replaceRoute(last);
        } catch {
          replaceRoute({ page: "home" });
        }
        if (loggedIn) {
          loadLibrary();
          // Spotify'a girişliyse Sohbet'e bağlan (ilk bağlantıda "aramıza katıldı" yazılır)
          initSalon();
          try {
            // Librespot kurulum istemez; Soloist için indirilmiş motor ve anahtar gerekir.
            if (settings.get().engine === "librespot") ensureSoloist().catch(() => {});
            else {
              const sol = await invoke<{ installed: boolean; has_key: boolean }>("soloist_status");
              if (sol.installed && sol.has_key) ensureSoloist().catch(() => {});
            }
          } catch {}
        }
      }
      // Tüp ısınma animasyonu görünsün diye kısa bir süre bekle (hareket kapalıysa beklemeden aç).
      const wait = settings.get().motion ? 1150 - (performance.now() - t0) : 0;
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      setBooted(true);
      window.setTimeout(() => announceNotes(wasSetUp), 2500);
    })();
  }, []);

  // İlk açılışta (kurulum ekranı geçildikten sonra) bir kez "bilgisayar açılınca başlasın mı" sor.
  useEffect(() => {
    if (!booted || route.page === "setup") return;
    const t = window.setTimeout(() => maybeAskAutostart(), 1500);
    // Ardından (başka pencere açık değilse) bir kez "kendi Spotify API'n" penceresi
    const t2 = window.setTimeout(() => maybeAskOwnApi(), 4000);
    return () => (clearTimeout(t), clearTimeout(t2));
  }, [booted, route.page]);

  // Sayfa değişince kaydırmayı geri yükle
  useEffect(() => {
    const el = document.querySelector(".main-scroll");
    if (!el) return;
    const y = ui.get().scrollMemory[routeKey(route)] ?? 0;
    if (!y) {
      requestAnimationFrame(() => (el.scrollTop = 0));
      return;
    }
    // Sayfanın içeriği (liste, raflar) sonradan gelir: yeterince uzayana kadar kısa süre yeniden dene.
    // Kullanıcı bu arada kendisi kaydırırsa bırak.
    let stop = false;
    let raf = 0;
    const t0 = performance.now();
    const give = () => (stop = true);
    el.addEventListener("wheel", give, { passive: true });
    el.addEventListener("pointerdown", give);
    window.addEventListener("keydown", give);
    const tick = () => {
      if (stop) return;
      el.scrollTop = y;
      if (Math.abs(el.scrollTop - y) > 2 && performance.now() - t0 < 2500) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      el.removeEventListener("wheel", give);
      el.removeEventListener("pointerdown", give);
      window.removeEventListener("keydown", give);
    };
  }, [route]);

  const djOn = useStore(settings, (s) => s.djMode);
  // DJ görünümü tek, sabit görünümdür: seçili tarzın dokuları ve renkleri pencerelere, menülere sızmasın
  const stdOn = useStore(settings, (s) => s.standardMode);
  const theme = themeById(djOn || stdOn ? "gece" : st.theme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme.id;
    document.documentElement.classList.toggle("light", !!theme.light);
    document.documentElement.classList.toggle("pixel", !!theme.pixel);
    document.documentElement.classList.toggle("rack", !!theme.rack);
    document.documentElement.classList.toggle("tarz", !!theme.pickable);
    // tarzlar rafın kendi renklerini tarz.css'ten alır; raf paleti yalnız HI-FI RAF'ta
    const pal = theme.rack && !theme.pickable;
    document.documentElement.dataset.rackPal = pal ? st.rackPal || "raf" : "";
    applyVars(document.documentElement, pal ? paletteVars(st.rackPal || "raf", st.rackCustom) : theme.pickable ? tarzVars(theme.id) : null);
    document.documentElement.classList.toggle("crt", st.crt && !stdOn);
    document.documentElement.classList.toggle("std-mode", stdOn);
    document.documentElement.classList.toggle("no-motion", !st.motion || st.perf === "eco");
    document.documentElement.classList.toggle("eco", st.perf === "eco");
    document.documentElement.style.setProperty("--ui-scale", String(st.scale));
    // Uygulamada tarayıcının kendi yakınlaştırması kullanılır: düzen, pencere ve açılır
    // paneller ölçekle birlikte doğru hesaplanır. CSS zoom yalnızca tarayıcı önizlemesinde.
    if (isTauri) {
      (document.body.style as any).zoom = "";
      import("@tauri-apps/api/webview").then(({ getCurrentWebview }) => getCurrentWebview().setZoom(st.scale)).catch(() => {
        (document.body.style as any).zoom = String(st.scale);
      });
    } else {
      (document.body.style as any).zoom = String(st.scale);
    }
  }, [theme.id, st.crt, st.scale, st.motion, st.perf, st.rackPal, st.rackCustom, stdOn]);

  if (!booted) {
    return (
      <div class="boot">
        <div class="boot-screen">
          <span class="brand-word big">NAPHIAN</span>
          <div class="boot-lines">
            <span>DX-1 STEREO · ÖZ DENETİM</span>
            <span>EKRAN ............ TAMAM</span>
            <span>AMFİ ............. TAMAM</span>
            <span class="blink">MOTOR ISINIYOR…</span>
          </div>
        </div>
      </div>
    );
  }

  if (!accessOk) return <AccessGate />;

  if (view === "mini") {
    return (
      <>
        {wheel ? <WheelMiniPlayer /> : <MiniPlayer />}
        <Toasts />
      </>
    );
  }

  if (route.page === "setup" && wheel) {
    return (
      <>
        <WheelSetup />
        <Toasts />
      </>
    );
  }

  if (route.page === "setup") {
    return (
      <>
        {theme.animated && st.perf !== "eco" ? <WaveBackground /> : null}
        <SetupPage />
        <Toasts />
      </>
    );
  }

  if (dj) {
    return (
      <>
        <NowUriBridge />
        <DjView />
        <ContextMenu />
        <Dialogs />
        <CommandPalette />
        <UpdateBanner />
        <EsleBar />
        <Toasts />
      </>
    );
  }

  if (wheel) {
    return (
      <>
        <NowUriBridge />
        <WheelView />
        <ContextMenu />
        <Dialogs />
        <CommandPalette />
        <UpdateBanner />
        <EsleBar />
        <Toasts />
      </>
    );
  }

  return (
    <div
      class={`app ${std ? "std" : ""} ${theme.rack ? "rack" : ""} ${st.panel || sohbetPanel ? "with-right" : ""} ${sohbetPanel ? "with-sohbet" : ""} ${sideW ? "wide-side" : ""} ${sideMini ? "side-mini" : ""} ${rightW ? "wide-right" : ""}`}
      style={{ ...(sideW ? { "--side-w": `${sideW}px` } : {}), ...(rightW ? { "--right-w": `${rightW}px` } : {}), "--deck-z": String(deckZ) }}
    >
      {theme.animated && st.perf !== "eco" && !std ? <WaveBackground /> : null}
      {std ? <StdBackground /> : null}
      {theme.pixel && st.perf !== "eco" && st.motion ? (
        <>
          <div class="px-fx" aria-hidden="true" />
          <div class="px-fx b" aria-hidden="true" />
        </>
      ) : null}
      <NowUriBridge />
      {/* Her bölüm kendi hata sınırında: biri çizilemezse düzenin geri kalanı yerinde kalır. */}
      <Guard name="Sidebar" fallback={() => <aside class="sidebar" />}>
        <Sidebar />
      </Guard>
      <Guard
        name="TopBar"
        fallback={() => (
          <header class="topbar">
            <WindowControls />
          </header>
        )}
      >
        <TopBar />
      </Guard>
      <main class="main panel">
        <div class="main-scroll" key={route.page === "search" ? "search" : routeKey(route)}>
          <div class="page-anim">
            <Guard
              name={`Sayfa ${route.page}`}
              fallback={(retry) => (
                <div class="guard-fail">
                  <p>Bu sayfa açılırken bir sorun oldu.</p>
                  <button class="btn" onClick={retry}>
                    Tekrar dene
                  </button>
                </div>
              )}
            >
              <Page route={route} />
            </Guard>
          </div>
        </div>
      </main>
      {/* Sohbet ile "Şimdi çalıyor" aynı yeri paylaşır; anahtar, birinden ötekine geçerken
          eskisinin tamamen kaldırılıp yenisinin baştan kurulmasını garanti eder. */}
      {sohbetPanel ? (
        <Guard key="sohbet" name="Sohbet" fallback={(retry) => <RightFallback title="Sohbet" retry={retry} onClose={() => salon.set({ panel: false })} />}>
          <aside class="right sohbet-panel">
            <button class="icon-btn sohbet-close" title="Sohbeti kapat" onClick={() => salon.set({ panel: false })}>
              <Icon name="close" size={14} />
            </button>
            <SalonView />
          </aside>
        </Guard>
      ) : st.panel ? (
        <Guard key="sag" name="RightPanel" fallback={(retry) => <RightFallback title="Şimdi çalıyor" retry={retry} onClose={() => setSetting("rightPanel", false)} />}>
          <RightPanel />
        </Guard>
      ) : null}
      <Guard name="PlayerBar" fallback={() => <footer class="deck" />}>
        <PlayerBar />
      </Guard>
      {view === "deck" ? (
        <Guard name="DeckView">
          <DeckView />
        </Guard>
      ) : null}
      {view === "listen" && std ? (
        <Guard name="ListenView">
          <ListenView />
        </Guard>
      ) : null}
      <Guard name="ContextMenu">
        <ContextMenu />
      </Guard>
      <Guard name="Dialogs">
        <Dialogs />
      </Guard>
      <Guard name="CommandPalette">
        <CommandPalette />
      </Guard>
      <Guard name="UpdateBanner">
        <UpdateBanner />
      </Guard>
      <Guard name="EsleBar">
        <EsleBar />
      </Guard>
      <Guard name="Toasts">
        <Toasts />
      </Guard>
    </div>
  );
}

/** Sağ panel çizilemezse: yerini koruyan, kapatılabilen boş kutu. */
function RightFallback({ title, retry, onClose }: { title: string; retry: () => void; onClose: () => void }) {
  return (
    <aside class="right guard-fail">
      <header class="rp-top">
        <span class="rp-ctxname">{title}</span>
        <button class="icon-btn" title="Paneli kapat" onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      </header>
      <p>Bu panel açılırken bir sorun oldu.</p>
      <button class="btn" onClick={retry}>
        Tekrar dene
      </button>
    </aside>
  );
}

export { go };
