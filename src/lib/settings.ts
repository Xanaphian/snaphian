// Kalıcı arayüz ayarları (Rust tarafında settings.json'a yazılır).
import { createStore } from "./store";
import { invoke } from "./tauri";
import { THEMES } from "./themes";

export type FxMode = "off" | "plak" | "kaset" | "radyo" | "salon" | "bas" | "lofi" | "gramofon" | "konser" | "telefon" | "sualti" | "oyun" | "eko" | "uzay" | "robot" | "megafon" | "ruya";

export type TempoMode = "off" | "slowrev" | "fast" | "fastrev";

export type LibSort = "custom" | "recent" | "owner" | "az" | "za";

export interface Settings {
  theme: string;
  deviceName: string;
  volume: number; // 0..100 (Spotify ve kaset ortak)
  fxMode: FxMode;
  fxAmount: number; // 0..1
  /** 16D: sesi kafanın etrafında döndürür; seçili efektin (Salon vb.) üstüne açılıp kapanır. */
  fx16d: boolean;
  /** Slowed + Reverb / Speed Up tuşları: efektlerden bağımsız, her şarkıda geçerli (tempo.ts) */
  tempo: TempoMode;
  /** Ses çıkış aygıtının Windows kimliği; "" = sistemin varsayılanı (varsayılan değişince onu izler). */
  outputDevice: string;
  /** Seçilen aygıtın adı (aygıt takılı değilken de gösterebilmek için). */
  outputName: string;
  /**
   * Spotify ses motoru. librespot: Naphian'ın içinde çalışır, ses Naphian'dan geçer
   * (efektler ve gerçek görselleştirici Spotify'da da çalışır). soloist: Spotify'ın resmi
   * motoru, ses doğrudan hoparlöre gider.
   */
  engine: "librespot" | "soloist";
  rightPanel: boolean;
  discordAppId: string;
  discordOn: boolean;
  notifySong: boolean;
  /** Tek şarkı açılınca ~60 şarkılık önerilen sıra (radyo) kur */
  radioOnPlay: boolean;
  /** Liste ya da albüm bitince Spotify'ın benzer şarkıları çalsın mı */
  autoplayOn: boolean;
  /** Akıllı Mix: kendi listeni dinlerken araya dinlediğin türde başka şarkılar karışsın */
  smartMix: boolean;
  /** Seçili şarkılar döngüsü: şarkı listelerinde satır başına seçim kutusu; seçilenler arasında döngü */
  pickLoop: boolean;
  /** X düğmesi uygulamayı kapatmak yerine sağ alttaki simgeye gizlesin */
  closeToTray: boolean;
  /** 0.8.89: X düğmesi varsayılan olarak tamamen kapatır; eski kurulumlara bir kez uygulandı mı? */
  closeToTrayReset: boolean;
  /** "Bilgisayar açılınca başlasın mı" bir kez soruldu mu (asıl kayıt Windows'ta) */
  autostartAsked: boolean;
  /** Anonim kullanım sayacı (rastgele kurulum kimliği, kişisel veri yok) */
  usageStats: boolean;
  installId: string;
  /** "Kendi Spotify API'n" penceresi gösterildi ve kullanıcı karar verdi (bağladı ya da ortakta kaldı). */
  ownApiAsked: boolean;
  /** Premium yok: ortak bağlantıyla kalmayı bilerek seçti (kendi API penceresi artık çıkmaz). */
  sharedByChoice: boolean;
  /** sol alttaki büyük kapak + saat paneli */
  sideCover: boolean;
  sideCoverSize: number;
  /** sol sütun genişliği (0 = varsayılan) */
  sideWidth: number;
  /** Sol kitaplık yalnız kapaklara daraltılmış mı (Alt+Shift+L) */
  sideMini: boolean;
  /** sağ panel genişliği (0 = varsayılan) */
  rightWidth: number;
  /** Hi-Fi Raf alt deck ölçeği (1 = varsayılan) */
  deckScale: number;
  /** sol alt kapak düzeni: stack = kapak üstte, altında ad + saat; side = kapak solda, bilgi sağda */
  sideCoverLayout: "stack" | "side";
  /** Hi-Fi Raf renk paleti (RACK_PALETTES id ya da "ozel") */
  rackPalette: string;
  /** "Kendi rengin" tohum renkleri */
  rackCustom: { face: string; vfd: string; acc: string; key: string } | null;
  /** "Çark" görünümü: çarkla sürülen taşınabilir çalar (yeni kurulumlarda varsayılan) */
  wheelMode: boolean;
  /** Çark cihaz kaplaması: sade (paletten), fırçalanmış metal ya da parlak cila */
  wheelFinish: "plain" | "alu" | "gloss" | "mat";
  /** Çark gövdesi: "yeni" = görsel metal gövde (renk kaplamadan boyanır), "eski" = çizilmiş gövde */
  wheelBody?: "eski" | "yeni";
  /** Kaplama rengi (WHEEL_COLORS id) */
  wheelColor: string;
  /** Çarkın tarzı (themes.ts'de pickable bir tarz id'si); boşsa kaplama geçerli */
  wheelTarz: string;
  /** Çarktan açılan mini oynatıcının tasarımı (1..10) */
  wheelMiniStyle: number;
  /** çark cihazının boyu (köşelerden tutup büyütme/küçültme), 1 = varsayılan */
  wheelScale: number;
  /** Playlists panelinde en üste sabitlenen çalma listeleri (id), son sabitlenen başta */
  wheelPins: string[];
  /** Çalma listesi klasörleri (yalnız Naphian'da; folders.ts) */
  listFolders: { id: string; name: string; open: boolean; ids: string[] }[];
  /** Beğenilen kasetler (yalnız Naphian'da; kasetLikes.ts), son beğenilen başta */
  kasetLiked: { id: string; at: number }[];
  /** Gizlenen şarkılar ve sanatçılar: sırada atlanır, önerilere girmez (hidden.ts) */
  hiddenTracks: { uri: string; name: string; artist: string; /** Süreli gizleme: bu ana kadar (ms) */ until?: number }[];
  hiddenArtists: { uri?: string; name: string }[];
  /** Müstehcen işaretli (E) şarkı ve bölümler çalmasın */
  noExplicit: boolean;
  /** Dinlenince karışımlara katılmayan liste ve albümler (Spotify'daki "zevk profilinden çıkar") */
  noTaste: string[];
  /** Elle "dinlendi" (true) ya da "dinlenmedi" (false) denen podcast bölümleri; Spotify'a yazılamıyor */
  epMarks: Record<string, boolean>;
  /** Ekolayzer: açık mı ve 6 bandın kazancı (dB, eq.ts) */
  eqOn: boolean;
  eqBands: number[];
  /** Mono ses: iki kulakta aynı ses (eq.ts) */
  mono: boolean;
  /** "DJ" görünümü: iki çenesi, mikseri ve pedleri olan kontrolcü; ortadaki ekranda uygulama. Çarkla birlikte açık olmaz. */
  djMode: boolean;
  /** Naphian'da gösterilen profil fotoğrafı (data: JPEG); boşsa Spotify'daki */
  profilePhoto: string;
  /** Naphian'da gösterilen ad; boşsa Spotify'daki */
  profileName: string;
  /** Salon (genel sohbet) açık mı */
  salonOn: boolean;
  /** Standart (sade, Spotify tarzı) görünüm */
  standardMode: boolean;
  /** Standart görünüm arka planı: yok, çalan şarkının kapağı ya da kendi resmin/GIF/videon (IndexedDB'de) */
  stdBg: "none" | "cover" | "image";
  /** Arka plan bulanıklığı (px, 0..40) */
  stdBgBlur: number;
  /** Arka plan karartma (0..90 %) */
  stdBgDim: number;
  /** Ana (orta) panelin opaklığı (0..100 %); düşükçe arka plan panelden görünür */
  stdPanelAlpha: number;
  /** Sol kitaplık ve sağ panelin opaklığı (0..100 %) */
  stdSideAlpha: number;
  /** Alt çalar çubuğunun opaklığı (0..100 %) */
  stdDeckAlpha: number;
  /** Menüler, pencereler, hızlı ayarlar gibi açılır kutuların opaklığı (0..100 %) */
  stdPopAlpha: number;
  /** Yazıların arkasındaki gölgenin gücü (0..100) */
  stdTextShadow: number;
  /** Soluk (gri) yazıları açık renge çek */
  stdTextBright: boolean;
  /** Arka plan açık renkliyse kendiliğinden biraz daha karart */
  stdAutoContrast: boolean;
  /** Panellerin arkasını buzlu cam gibi bulanıklaştır */
  stdGlass: boolean;
  /** Vurgu rengi: "" = Spotify yeşili, "cover" = kapaktan, yoksa #rrggbb */
  stdAccent: string;
  /** Hi-Fi Raf teması bir kez otomatik açıldı mı */
  hifiTried: boolean;
  /** Standart görünümde sözler sayfası: kapağın renklerinden akan arka plan */
  lyricsFlow: boolean;
  /** Dinleme modunda (F11) kapağın iki yanında sözler */
  listenLyrics: boolean;
  /** Dinleme modunda sözlerin durduğu yan (sürükleyerek değişir) */
  listenLyricsSide: "left" | "right";
  motion: boolean;
  lastRoute: string;
  setupDone: boolean;
  /** Erişim kodu bir kez doğru girildi (açılışta tekrar sorulmaz) */
  accessOk: boolean;
  /** Okunan son yama notunun sürümü ("" = henüz bilinmiyor) */
  patchSeen: string;
  crtLines: boolean;
  uiScale: number;
  recentSearches: string[];
  /** Aramadan açılan son sonuçlar (sanatçı, albüm, liste, podcast, şarkı) */
  recentOpened: { uri: string; name: string; sub: string; img?: string }[];
  /** Soldaki kitaplık: liste, sıkışık (kapaksız) ya da ızgara */
  libView: "list" | "compact" | "grid";
  /** Kitaplık sıralaması: özel sıra, son çalınanlar, oluşturan, A→Z, Z→A */
  libSort: LibSort;
  /** Şarkı listelerinde satırlar: kapaklı ya da sık (tek satır, kapaksız) */
  trackView: "list" | "compact";
  kasetRepeat: "off" | "all" | "one";
  kasetShuffle: boolean;
  /** YouTube / YouTube Music hesabı bağlama (isteğe bağlı; açılmadıkça hiçbir şey değişmez) */
  ytAccount: boolean;
  /** Görsel yük: eco (en az işlemci), normal, full (60 kare) */
  perf: "eco" | "normal" | "full";
}

/** Naphian'ın kendi Discord uygulaması: kartta "Naphian dinliyor" yazar. Kullanıcı ayrıca kimlik girmez. */
export const DISCORD_APP_ID = "1577780570870784080";

export const defaults: Settings = {
  theme: "hifi",
  deviceName: "Naphian",
  volume: 70,
  fxMode: "off",
  fxAmount: 0.5,
  fx16d: false,
  tempo: "off",
  outputDevice: "",
  outputName: "",
  // Spotify bazı hesaplarda librespot'a şarkı anahtarı vermiyor; varsayılan resmi motor.
  engine: "soloist",
  rightPanel: true,
  discordAppId: "",
  discordOn: true,
  notifySong: false,
  radioOnPlay: true,
  autoplayOn: true,
  smartMix: false,
  pickLoop: false,
  // X düğmesi Naphian'ı (ve Soloist'i) kapatır; isteyen arkada çalmayı açar.
  closeToTray: false,
  closeToTrayReset: false,
  autostartAsked: false,
  usageStats: true,
  installId: "",
  ownApiAsked: false,
  sharedByChoice: false,
  sideCover: true,
  sideCoverSize: 170,
  sideWidth: 0,
  sideMini: false,
  rightWidth: 0,
  deckScale: 1,
  sideCoverLayout: "side",
  lyricsFlow: true,
  listenLyrics: true,
  listenLyricsSide: "right",
  motion: true,
  lastRoute: "home",
  setupDone: false,
  accessOk: false,
  patchSeen: "",
  crtLines: true,
  uiScale: 1,
  recentSearches: [],
  recentOpened: [],
  libView: "list",
  libSort: "custom",
  trackView: "list",
  kasetRepeat: "off",
  kasetShuffle: false,
  ytAccount: false,
  perf: "normal",
  hifiTried: true,
  rackPalette: "raf",
  rackCustom: null,
  // Yeni indiren çark görünümünde açar; istersen normal görünüme geçersin.
  wheelMode: true,
  wheelFinish: "alu",
  wheelColor: "gumus",
  wheelTarz: "",
  wheelMiniStyle: 1,
  wheelScale: 1,
  wheelPins: [],
  listFolders: [],
  kasetLiked: [],
  hiddenTracks: [],
  hiddenArtists: [],
  noExplicit: false,
  noTaste: [],
  epMarks: {},
  eqOn: false,
  eqBands: [0, 0, 0, 0, 0, 0],
  mono: false,
  djMode: false,
  profilePhoto: "",
  profileName: "",
  salonOn: true,
  standardMode: false,
  stdBg: "none",
  stdBgBlur: 12,
  stdBgDim: 45,
  stdPanelAlpha: 55,
  stdSideAlpha: 55,
  stdDeckAlpha: 70,
  stdPopAlpha: 85,
  stdTextShadow: 50,
  stdTextBright: true,
  stdAutoContrast: true,
  stdGlass: true,
  stdAccent: "",
};

export const settings = createStore<Settings>({ ...defaults });
let loaded = false;
let saveTimer: number | undefined;
let pending: Partial<Settings> = {};

/** Günde en çok bir kez anonim "açıldım" bildirimi; kapalıysa hiçbir şey gitmez. */
export function pingUsage() {
  const s = settings.get();
  if (!s.usageStats) return;
  if (!s.installId) setSetting("installId", crypto.randomUUID());
  const id = settings.get().installId;
  const day = new Date().toISOString().slice(0, 10);
  if (localStorage.getItem("usagePing") === day) return;
  localStorage.setItem("usagePing", day);
  invoke("usage_ping", { id }).catch(() => {});
}

/** Remiks açıkken asıl ses düzeyinin yedeği (deckB.ts yazar). */
export const REMIX_VOL_KEY = "naphian.remixVol";

export async function loadSettings() {
  let raw: Partial<Settings> | null = null;
  try {
    raw = await invoke<Partial<Settings>>("settings_get");
    settings.set({ ...defaults, ...(raw ?? {}) });
  } catch {
    settings.set({ ...defaults });
  }
  loaded = true;
  // Uygulama remiks sırasında kapandıysa ses kısık kaydedilmiş olabilir: asıl düzeyi geri koy.
  try {
    const v = localStorage.getItem(REMIX_VOL_KEY);
    localStorage.removeItem(REMIX_VOL_KEY);
    if (v !== null && Number.isFinite(Number(v))) setSetting("volume", Math.max(0, Math.min(100, Number(v))));
  } catch {}
  // Erişim kodu yalnız ilk kez kuranlardan istenir: ayar dosyası doluysa (eski kurulum) kod sorulmaz.
  // İlk kurulumda 'false' diske yazılır ki sonraki açılışta eski kurulum sanılmasın.
  if (!raw || typeof raw.accessOk !== "boolean") setSetting("accessOk", !!raw && Object.keys(raw).length > 0);
  // 0.8.77: varsayılan görünüm çark oldu. Görünüm seçimi diske yalnız değiştirilince yazılıyordu;
  // daha önce kullanılmış bir kurulumda (ayar dosyası dolu) kayıt yoksa kişi hep normal görünümdeydi,
  // o öyle kalsın. Boş dosya = yeni kurulum: çarkla açılır. İkisi de bir kez diske yazılır ki
  // sonraki açılışlarda tahmin gerekmesin.
  if (raw && typeof raw.wheelMode !== "boolean") setSetting("wheelMode", Object.keys(raw).length > 0 ? false : true);
  // 0.8.89: X'e basınca müzik sürüyordu, kapatınca durması beklendi. Eski kurulumlarda bir kez kapat.
  if (!settings.get().closeToTrayReset) {
    setSetting("closeToTray", false);
    setSetting("closeToTrayReset", true);
  }
  // Uygulamanın eski adı: Spotify'daki cihaz adı da yeni adla görünsün.
  if (settings.get().deviceName === "Dalga") setSetting("deviceName", "Naphian");
  // 0.8.26: tema seçimi kalktı, herkes Hi-Fi Raf'ı (raf rengiyle) kullanır.
  if (settings.get().theme !== "hifi" && !THEMES.some((t) => t.id === settings.get().theme && t.pickable)) setSetting("theme", "hifi");
  // 0.8.36: "Sade" kaplama kalktı
  // 0.8.41: karbon / buzlu cam / ahşap kalktı; en yakın kaplamaya geçer
  const fin = settings.get().wheelFinish as string;
  if (fin === "plain" || fin === "ahsap") setSetting("wheelFinish", "alu");
  else if (fin === "karbon") setSetting("wheelFinish", "mat");
  else if (fin === "buzlu") setSetting("wheelFinish", "gloss");
  // Yeni MP3 çalar: herkes bir kez yeni görsel gövdeye geçer (kaplama ve rengi korunur, çark tarzı
  // seçimi kalktığı için tarz temizlenir). Ayarlardan "Eski MP3 çalar" seçen o seçimde kalır.
  if (!settings.get().wheelBody) {
    setSetting("wheelBody", "yeni");
    if (settings.get().wheelTarz) setSetting("wheelTarz", "");
  }
}

/** Ayarı hemen uygula, diske 400 ms sonra toplu yaz. */
export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  // Çark ve DJ ayrı arayüzler: biri açılınca öteki kapanır.
  if (key === "wheelMode" && value === true && settings.get().djMode) setSetting("djMode", false);
  if (key === "djMode" && value === true && settings.get().wheelMode) setSetting("wheelMode", false);
  // Standart görünüm, çark ve DJ birbirini dışlar
  if ((key === "wheelMode" || key === "djMode") && value === true && settings.get().standardMode) setSetting("standardMode", false);
  if (key === "standardMode" && value === true) {
    if (settings.get().wheelMode) setSetting("wheelMode", false);
    if (settings.get().djMode) setSetting("djMode", false);
  }
  settings.set({ [key]: value } as Partial<Settings>);
  if (!loaded) return;
  pending[key] = value;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(flushSettings, 400);
}

/** Bekleyen ayarları hemen diske yaz (pencere kapanırken son değişiklik kaybolmasın). */
function flushSettings() {
  clearTimeout(saveTimer);
  if (!Object.keys(pending).length) return;
  const patch = pending;
  pending = {};
  invoke("settings_set", { patch }).catch(() => {});
}
if (typeof window !== "undefined") window.addEventListener("beforeunload", flushSettings);
