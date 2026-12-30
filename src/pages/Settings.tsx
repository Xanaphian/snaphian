import { engineLink } from "../lib/player";
import { useEffect, useState } from "preact/hooks";
import { useStore } from "../lib/store";
import { settings, setSetting } from "../lib/settings";
import { WheelSkinPicker } from "../components/WheelSkinPicker";
import { THEMES } from "../lib/themes";
import { RackPalettePicker } from "../components/RackPalette";
import { invoke, isTauri } from "../lib/tauri";
import { ensureSoloist, loginBrowser, soloist, soloistErrorText, stopSoloist } from "../lib/soloist";
import { askConfirm, go, toast, toastError } from "../lib/ui";
import { library, loadLibrary, signedOut } from "../lib/library";
import { clearApiCache } from "../lib/spotify";
import { Cover } from "../components/common";
import { Icon } from "../components/Icon";
import { checkForUpdate, installUpdate, updates } from "../lib/updater";
import { useStore as useUpd } from "../lib/store";
import { bestImage } from "../lib/spotify";
import { FX_OPTS, PERF_OPTS, SCALE_OPTS, KeysList, Segmented, SetCard, SetRow, Switch, perfHint } from "../components/SettingBits";
import { OwnApiStep, SoloistStep, SpotifyAppStep, type AuthStatus, type SoloistStatus } from "./Setup";
import { TempoKeys } from "../components/TempoKeys";
import { setFx, setFx16d } from "../lib/kaset";
import type { FxMode } from "../lib/settings";
import { MAX_BG_BYTES, clearStdBg, loadStdBg, pickStdBg, stdBgFile } from "../lib/stdBg";
import { getAutostart, setAutostart, type AutostartInfo } from "../lib/autostart";
import { openPatchNotes } from "../lib/patchNotes";
import { toggleSmartMix } from "../lib/smartMix";
import { Equalizer } from "../components/Equalizer";
import { HiddenList } from "../components/HiddenList";
import { loadYtStatus, ytAccount, ytCancel, ytErrorText, ytLogin, ytLogout, ytSetClient } from "../lib/youtube";

type Tab = "gorunum" | "ses" | "motor" | "hesap" | "baglantilar" | "hakkinda";
const TABS: { id: Tab; title: string; hint: string; icon: string }[] = [
  { id: "gorunum", title: "Görünüm", hint: "Çark, raf rengi, boyut", icon: "star" },
  { id: "ses", title: "Ses", hint: "Kalite ve ses efektleri", icon: "volume" },
  { id: "motor", title: "Ses motoru", hint: "Spotify Connect bağlantısı", icon: "power" },
  { id: "hesap", title: "Hesap", hint: "Spotify girişi ve önbellek", icon: "heart" },
  { id: "baglantilar", title: "Bağlantılar", hint: "Discord, YouTube Music, bildirimler", icon: "mic" },
  { id: "hakkinda", title: "Hakkında", hint: "Sürüm, güncelleme, kısayollar", icon: "disc" },
];

const ACCENTS = ["", "#f15e6c", "#ff8a3d", "#f5c518", "#3d91f4", "#59d2fe", "#b14cf0", "#ff4fa3", "#ffffff"];
const STD_BG_OPTS = [
  ["none", "Kapalı"],
  ["cover", "Şarkı kapağı"],
  ["image", "Kendi resmim"],
] as const;

function RangeRow({ title, hint, value, min, max, unit, onChange }: { title: string; hint: string; value: number; min: number; max: number; unit: string; onChange: (v: number) => void }) {
  return (
    <SetRow title={title} hint={hint}>
      <div class="stdbg-range">
        <input type="range" min={min} max={max} value={value} aria-label={title} onInput={(e) => onChange(Number((e.target as HTMLInputElement).value))} />
        <output>
          {value}
          {unit}
        </output>
      </div>
    </SetRow>
  );
}

/** Standart görünüm: Spicetify tarzı özel arka plan (resim, GIF, video ya da kapak), bulanıklık, karartma, cam paneller, vurgu rengi. */
function StdCustomize() {
  const st = useStore(settings, (s) => ({ bg: s.stdBg, blur: s.stdBgBlur, dim: s.stdBgDim, accent: s.stdAccent }));
  const file = useStore(stdBgFile, (s) => s.file);
  useEffect(() => {
    loadStdBg();
  }, []);
  const pick = async () => {
    try {
      if (await pickStdBg()) {
        setSetting("stdBg", "image");
        toast("ARKA PLAN DEĞİŞTİ", "ok");
      }
    } catch (e) {
      toast((e as Error).message === "size" ? `DOSYA ÇOK BÜYÜK (EN ÇOK ${MAX_BG_BYTES / 1024 / 1024} MB)` : "BU DOSYA KULLANILAMADI", "error");
    }
  };
  const remove = async () => {
    await clearStdBg();
    if (settings.get().stdBg === "image") setSetting("stdBg", "none");
  };
  const custom = st.accent && st.accent !== "cover" && !ACCENTS.includes(st.accent) ? st.accent : "";
  return (
    <>
    <SetCard title="Arka plan ve renkler" hint="Standart görünümü kendine göre süsle: arkaya kendi resmini, GIF'ini ya da kısa bir videoyu koy veya çalan şarkının kapağını kullan. Paneller yarı saydam olur, arka plan içlerinden görünür.">
      <SetRow stack title="Arka plan" hint={st.bg === "cover" ? "Şarkı değiştikçe arka plan da o şarkının kapağı olur." : st.bg === "image" ? "Resim (JPG, PNG, WEBP), hareketli GIF ya da MP4/WEBM video." : "Düz siyah, klasik görünüm."}>
        <Segmented value={st.bg} options={STD_BG_OPTS} onChange={(v) => (v === "image" && !file ? pick() : setSetting("stdBg", v))} />
      </SetRow>
      {st.bg === "image" || file ? (
        <SetRow title="Kendi resmin" hint={file ? file.name : "Henüz bir dosya seçilmedi."} stack>
          <div class="stdbg-pick">
            <div class="stdbg-preview">
              {file ? file.kind === "video" ? <video src={file.url} autoplay muted loop playsInline /> : <img src={file.url} alt="" /> : <span class="empty">Önizleme</span>}
            </div>
            <div class="btns">
              <button class="btn primary" onClick={pick}>
                {file ? "Değiştir" : "Dosya seç"}
              </button>
              {file ? (
                <button class="btn" onClick={remove}>
                  Kaldır
                </button>
              ) : null}
            </div>
          </div>
        </SetRow>
      ) : null}
      {st.bg !== "none" ? (
        <>
          <RangeRow title="Bulanıklık" hint="Arka planı yumuşatır; yazılar daha kolay okunur." value={st.blur} min={0} max={40} unit=" px" onChange={(v) => setSetting("stdBgBlur", v)} />
          <RangeRow title="Karartma" hint="Arka planı koyulaştırır." value={st.dim} min={0} max={90} unit="%" onChange={(v) => setSetting("stdBgDim", v)} />
        </>
      ) : null}
      <SetRow stack title="Vurgu rengi" hint={st.accent === "cover" ? "Renk, çalan şarkının kapağından alınır." : "Çalma tuşu, anahtarlar, seçili sekmeler ve beğeni kalbi."}>
        <div class="stdbg-swatches" role="radiogroup">
          {ACCENTS.map((c) => (
            <button key={c || "def"} type="button" role="radio" aria-checked={st.accent === c} class={`stdbg-sw ${st.accent === c ? "on" : ""}`} style={{ "--sw": c || "#1ed760" }} title={c ? c : "Spotify yeşili"} onClick={() => setSetting("stdAccent", c)} />
          ))}
          <button type="button" role="radio" aria-checked={st.accent === "cover"} class={`stdbg-sw cover ${st.accent === "cover" ? "on" : ""}`} title="Kapaktan al" onClick={() => setSetting("stdAccent", "cover")} />
          <label class={`stdbg-sw custom ${custom ? "on" : ""}`} style={custom ? { background: custom } : undefined} title="Kendi rengin">
            {custom ? "" : "+"}
            <input type="color" value={custom || "#1ed760"} onInput={(e) => setSetting("stdAccent", (e.target as HTMLInputElement).value)} />
          </label>
        </div>
      </SetRow>
    </SetCard>
      {st.bg !== "none" ? <StdReadability /> : null}
    </>
  );
}

/** Hazır okunabilirlik ayarları: tek dokunuşla bölge opaklıkları, gölge ve karartma. */
const STD_PRESETS = {
  okunakli: { stdPanelAlpha: 78, stdSideAlpha: 78, stdDeckAlpha: 85, stdPopAlpha: 92, stdTextShadow: 70, stdTextBright: true, stdAutoContrast: true, stdBgDim: 50, stdGlass: true },
  dengeli: { stdPanelAlpha: 55, stdSideAlpha: 55, stdDeckAlpha: 70, stdPopAlpha: 85, stdTextShadow: 50, stdTextBright: true, stdAutoContrast: true, stdBgDim: 45, stdGlass: true },
  seffaf: { stdPanelAlpha: 22, stdSideAlpha: 28, stdDeckAlpha: 40, stdPopAlpha: 75, stdTextShadow: 80, stdTextBright: true, stdAutoContrast: true, stdBgDim: 35, stdGlass: true },
} as const;
type StdPreset = keyof typeof STD_PRESETS;
const STD_PRESET_OPTS = [
  ["okunakli", "Okunaklı"],
  ["dengeli", "Dengeli"],
  ["seffaf", "Şeffaf"],
] as const;

function StdReadability() {
  const st = useStore(settings, (s) => ({
    stdPanelAlpha: s.stdPanelAlpha,
    stdSideAlpha: s.stdSideAlpha,
    stdDeckAlpha: s.stdDeckAlpha,
    stdPopAlpha: s.stdPopAlpha,
    stdTextShadow: s.stdTextShadow,
    stdTextBright: s.stdTextBright,
    stdAutoContrast: s.stdAutoContrast,
    stdBgDim: s.stdBgDim,
    stdGlass: s.stdGlass,
  }));
  const preset = (Object.keys(STD_PRESETS) as StdPreset[]).find((k) => (Object.entries(STD_PRESETS[k]) as [keyof typeof st, unknown][]).every(([key, v]) => st[key] === v));
  const apply = (k: StdPreset) => {
    for (const [key, v] of Object.entries(STD_PRESETS[k])) setSetting(key as keyof typeof st, v as never);
  };
  return (
    <SetCard title="Okunabilirlik ve paneller" hint="Yazılar arka planda kayboluyorsa buradan düzelt. Ayarlar bütün sayfalara, sağ tık menülerine, pencerelere ve alt çubuğa birlikte uygulanır.">
      <SetRow stack title="Hazır ayar" hint={preset ? "Değerlerden birini değiştirince kendi ayarın olur." : "Kendi ayarın. Hazır bir ayara dönmek için birini seç."}>
        <Segmented value={(preset ?? "") as StdPreset} options={STD_PRESET_OPTS} onChange={apply} />
      </SetRow>
      <RangeRow title="Yazı gölgesi" hint="Yazıların arkasına yumuşak bir gölge koyar; açık renkli resimlerde en çok bu işe yarar." value={st.stdTextShadow} min={0} max={100} unit="%" onChange={(v) => setSetting("stdTextShadow", v)} />
      <SetRow title="Soluk yazıları parlat" hint="Gri yazıları (sanatçı adı, tarih, süre) beyaza yaklaştırır.">
        <Switch label="Soluk yazıları parlat" value={st.stdTextBright} onChange={(v) => setSetting("stdTextBright", v)} />
      </SetRow>
      <SetRow title="Otomatik kontrast" hint="Arka plan açık renkliyse onu kendiliğinden biraz daha karartır.">
        <Switch label="Otomatik kontrast" value={st.stdAutoContrast} onChange={(v) => setSetting("stdAutoContrast", v)} />
      </SetRow>
      <RangeRow title="Ana panel" hint="Ortadaki sayfalar ve listeler." value={st.stdPanelAlpha} min={0} max={100} unit="%" onChange={(v) => setSetting("stdPanelAlpha", v)} />
      <RangeRow title="Kitaplık ve sağ panel" hint="Soldaki kitaplık, kapak kutusu, sağdaki Şimdi çalıyor ve sohbet." value={st.stdSideAlpha} min={0} max={100} unit="%" onChange={(v) => setSetting("stdSideAlpha", v)} />
      <RangeRow title="Alt çalar çubuğu" hint="Çal, ilerleme ve ses çubuğu." value={st.stdDeckAlpha} min={0} max={100} unit="%" onChange={(v) => setSetting("stdDeckAlpha", v)} />
      <RangeRow title="Menüler ve pencereler" hint="Sağ tık menüleri, açılan pencereler, hızlı ayarlar, bildirimler." value={st.stdPopAlpha} min={0} max={100} unit="%" onChange={(v) => setSetting("stdPopAlpha", v)} />
      <SetRow title="Buzlu cam" hint="Panellerin arkasını cam gibi bulanıklaştırır; yazılar daha net okunur. Ekonomi modunda kapalıdır.">
        <Switch label="Buzlu cam" value={st.stdGlass} onChange={(v) => setSetting("stdGlass", v)} />
      </SetRow>
    </SetCard>
  );
}

function Appearance() {
  const st = useStore(settings, (s) => ({ theme: s.theme, motion: s.motion, crt: s.crtLines, scale: s.uiScale, perf: s.perf, tray: s.closeToTray, usage: s.usageStats, cover: s.sideCover, coverSize: s.sideCoverSize, coverLayout: s.sideCoverLayout, rackPal: s.rackPalette, wheel: s.wheelMode, dj: s.djMode, radio: s.radioOnPlay, auto: s.autoplayOn, pick: s.pickLoop, clean: s.noExplicit, mix: s.smartMix, std: s.standardMode }));
  return (
    <>
      <SetCard title="Standart görünüm" hint="Retro süsler olmadan sade, tanıdık bir müzik uygulaması düzeni. Arka planını ve renklerini değiştirebilirsin.">
        <SetRow title="Standart görünüm" hint={st.std ? "Tarz, raf rengi ve tarama çizgileri normal görünüme aittir; burayı kapatınca geri gelir." : undefined}>
          <Switch label="Standart görünüm" value={st.std} onChange={(v) => setSetting("standardMode", v)} />
        </SetRow>
      </SetCard>
      {st.std ? <StdCustomize /> : null}
      <SetCard title="Çark görünümü" hint="Ortada çarkla sürülen taşınabilir bir çalar; solda listeler, sağda çalan şarkı. Ctrl+J ile aç/kapat.">
        <SetRow title="Çark görünümü (deneysel)">
          <Switch label="Çark görünümü" value={st.wheel} onChange={(v) => setSetting("wheelMode", v)} />
        </SetRow>
      </SetCard>
      <SetCard title="DJ görünümü" hint="İki çeneli, mikserli, pedli bir DJ kontrolcüsü; ortadaki ekranda çalan şarkı ve listeler. Çeneler sarar, pedler efekt ve hot cue, mikserde EQ, filtre, yankı, flanger. Ctrl+Shift+J ile aç/kapat.">
        <SetRow title="DJ görünümü (deneysel)">
          <Switch label="DJ görünümü" value={st.dj} onChange={(v) => setSetting("djMode", v)} />
        </SetRow>
      </SetCard>
      {st.std ? null : (
        <SetCard title="Tarz" hint="Bütün arayüzün görünümü: arka plan, paneller, butonlar, çalar çubuğu, yazı tipi ve süslemeler. Hepsi Hi-Fi Raf düzenini kullanır. Tarzlar normal görünümde geçerlidir; çark açıksa seçince normal görünüme geçilir.">
          <div class="tz-picker">
            {[{ id: "hifi", name: "HI-FI RAF" }, ...THEMES.filter((t) => t.pickable)].map((t) => (
              <button
                key={t.id}
                class={`tz-card ${st.theme === t.id ? "on" : ""}`}
                data-t={t.id}
                onClick={() => {
                  setSetting("theme", t.id);
                  if (st.wheel) setSetting("wheelMode", false);
                }}
              >
                {t.name}
              </button>
            ))}
          </div>
        </SetCard>
      )}
      {st.theme === "hifi" && !st.std && (
        <SetCard title="Raf rengi" hint="Hi-Fi Raf'ın paneli, ekranı ve tuşları. Seçtiğin anda uygulanır.">
          <RackPalettePicker value={st.rackPal} />
        </SetCard>
      )}
      {st.wheel && (
        <SetCard title="Çark kaplaması" hint="Çark görünümündeki çaların gövdesi: kaplama türü ve renk.">
          <WheelSkinPicker />
        </SetCard>
      )}
      <SetCard title="Ekran">
        <SetRow title="Arayüz boyutu" hint="Yazıları ve düğmeleri büyütür ya da küçültür.">
          <Segmented value={st.scale} options={SCALE_OPTS} onChange={(v) => setSetting("uiScale", v)} />
        </SetRow>
        <SetRow title="Hareketli süslemeler" hint="Açılış ve geçiş animasyonları. Sözlerin parlaması buna bağlı değildir.">
          <Switch label="Hareketli süslemeler" value={st.motion} onChange={(v) => setSetting("motion", v)} />
        </SetRow>
        {st.std ? null : (
          <SetRow title="Tarama çizgileri" hint="Saat ve göstergelerde eski ekran (CRT) çizgileri.">
            <Switch label="Tarama çizgileri" value={st.crt} onChange={(v) => setSetting("crtLines", v)} />
          </SetRow>
        )}
        <SetRow title="Sol alt kapak paneli" hint="Kitaplığın altında büyük kapak ve saat. Panelin üst kenarından sürükleyerek de boyutlandırabilirsin.">
          <div class="row-ctl">
            {st.cover ? <Segmented small value={coverSizeOpt(st.coverSize)} options={COVER_OPTS} onChange={(v) => setSetting("sideCoverSize", v)} /> : null}
            {st.cover ? <Segmented small value={st.coverLayout} options={LAYOUT_OPTS} onChange={(v) => setSetting("sideCoverLayout", v)} /> : null}
            <Switch label="Sol alt kapak paneli" value={st.cover} onChange={(v) => setSetting("sideCover", v)} />
          </div>
        </SetRow>
        <SetRow title="Kapatınca arkada çalmaya devam et" hint="Açıkken X düğmesi Naphian'ı sağ alttaki simgeye gizler, müzik sürer. Tamamen kapatmak için simgeye sağ tıklayıp Tamamen kapat'ı seç.">
          <Switch label="Kapatınca arkada çalmaya devam et" value={st.tray} onChange={(v) => setSetting("closeToTray", v)} />
        </SetRow>
        <AutostartRow />
        <SetRow title="Anonim kullanım sayacı" hint="Günde bir kez rastgele bir kimlik, sürüm ve işletim sistemi gönderir. Ad, hesap, müzik bilgisi gönderilmez. Kaç kişinin kullandığını görmeye yarar.">
          <Switch label="Anonim kullanım sayacı" value={st.usage} onChange={(v) => setSetting("usageStats", v)} />
        </SetRow>
      </SetCard>
      <SetCard title="Çalma">
        <SetRow title="Önerilen sıra" hint="Aramadan ya da bir listeden tek şarkı açınca Spotify'daki gibi 60 şarkılık karışık bir sıra kurulur. Aynı albümden şarkılar art arda gelmez. Albüm ve çalma listeleri kendi sırasıyla çalar.">
          <Switch label="Önerilen sıra" value={st.radio} onChange={(v) => setSetting("radioOnPlay", v)} />
        </SetRow>
        <SetRow title="Liste bitince devam et" hint="Albüm ya da liste bitince benzer şarkılar çalmaya devam eder. Kapalıyken müzik listenin sonunda durur.">
          <Switch label="Liste bitince devam et" value={st.auto} onChange={(v) => setSetting("autoplayOn", v)} />
        </SetRow>
        <SetRow title="Akıllı Mix" hint="Kendi listeni dinlerken araya aynı havada, listede olmayan şarkılar karışır (Spotify'daki akıllı karıştırma gibi). Tek şarkı açınca sıra o tarzda sürer.">
          <Switch label="Akıllı Mix" value={st.mix} onChange={() => toggleSmartMix()} />
        </SetRow>
        <SetRow title="Seçili şarkılar döngüsü" hint="Açıkken şarkı listelerinde her satırın solunda bir seçim kutusu çıkar. İstediğin şarkıları (ör. 1., 3. ve 5.) işaretle, 'Seçilenleri döngüde çal' de: yalnız onlar sırayla ve başa sararak çalar. Başka bir şey açınca döngü biter.">
          <Switch label="Seçili şarkılar döngüsü" value={st.pick} onChange={(v) => setSetting("pickLoop", v)} />
        </SetRow>
        <SetRow title="Müstehcen şarkıları çalma" hint="Spotify'ın E işareti koyduğu şarkılar listelerde soluk görünür, sırada gelince ya da açınca atlanır, karışımlara girmez.">
          <Switch label="Müstehcen şarkıları çalma" value={st.clean} onChange={(v) => setSetting("noExplicit", v)} />
        </SetRow>
      </SetCard>
      <SetCard title="Gizlenenler" hint="Gizlediğin şarkı ve sanatçılar sırada gelince atlanır, önerilen sıraya ve karışımlara girmez. Kendin açarsan yine çalar.">
        <HiddenList />
      </SetCard>
      <SetCard title="Performans" hint="Ses kalitesi bu ayardan etkilenmez.">
        <SetRow title="Görsel yük" hint={perfHint(st.perf)}>
          <Segmented value={st.perf} options={PERF_OPTS} hint={perfHint} onChange={(v) => setSetting("perf", v)} />
        </SetRow>
      </SetCard>
    </>
  );
}

/** Windows açılınca başlat: durum her açılışta Windows'tan okunur (oradan da kapatılabilir). */
function AutostartRow() {
  const [info, setInfo] = useState<AutostartInfo | null>(null);
  useEffect(() => {
    getAutostart().then(setInfo);
  }, []);
  if (!info?.supported) return null;
  return (
    <SetRow title="Bilgisayar açılınca başlat" hint="Windows açılınca Naphian pencere açmadan sağ alttaki simgede başlar. Windows'un Başlangıç uygulamaları listesinde de görünür.">
      <Switch
        label="Bilgisayar açılınca başlat"
        value={info.enabled}
        onChange={async (v) => {
          const r = await setAutostart(v);
          setInfo(r ?? (await getAutostart()));
        }}
      />
    </SetRow>
  );
}

function Sound() {
  const st = useStore(settings, (s) => ({ fx: s.fxMode, amount: s.fxAmount, engine: s.engine, d16: s.fx16d, mono: s.mono }));
  const ls = st.engine === "librespot";
  return (
    <>
      <SetCard
        title="Ses kalitesi"
        hint={
          ls
            ? "Spotify sesi Naphian'ın içindeki librespot motoruyla en yüksek kalitede (320 kbps) çözülür ve kasetlerle aynı ses yolundan geçer."
            : "Spotify sesi Soloist ile, Spotify'ın bu cihaza verdiği kalitede çalınır. Efekt kapalıyken ses hiçbir işlemden geçmez."
        }
      >
        <SetRow title="Spotify akışı" hint={ls ? "Efekt kapalıyken ses olduğu gibi çalar; yalnız çıkış aygıtının örnekleme hızına çevrilir." : "Naphian'da ayrı bir kalite ayarı yok. Kaliteyi Spotify belirler."}>
          <span class="pill-note">{ls ? "320 kbps" : "İşlemsiz"}</span>
        </SetRow>
      </SetCard>
      <SetCard title="Ekolayzer" hint="Bas, orta ve tiz sesleri ayarla ya da hazır bir ayar seç. Kasetlerde ve Spotify şarkılarında çalışır; kapalıyken ses hiçbir işlemden geçmez.">
        <Equalizer />
        <SetRow title="Mono ses" hint="İki kulakta aynı ses çalar. Tek kulaklıkla dinlerken yalnız bir tarafa konmuş sesleri kaçırmazsın.">
          <Switch value={st.mono} onChange={(v) => setSetting("mono", v)} label="Mono ses" />
        </SetRow>
      </SetCard>
      <SetCard
        title="Ses efekti"
        hint={
          ls
            ? "Kasetlerde ve Spotify şarkılarında efektin tamamı çalışır, ses düzeyi kendiliğinden eşitlenir. Yalnız Naphian'ın sesi değişir; Discord ve diğer sesler temiz kalır."
            : "Kasetlerde ve Spotify şarkılarında efektin tamamı çalışır. Efekt açıkken Naphian, Soloist'in sesini Windows'un uygulama sesi yakalama özelliğiyle alıp efektten geçirir (Windows 10 2004 ve sonrası; sanal kablo gerekmez). Discord ve diğer sesler temiz kalır."
        }
      >
        <SetRow title="Efekt" stack>
          <Segmented value={st.fx} options={FX_OPTS} onChange={(v) => setFx(v as FxMode)} />
        </SetRow>
        <SetRow title="16D" hint="Ses kafanın etrafında döner; seçili efektin (Salon vb.) üstüne eklenir. Kulaklıkla çok daha iyi duyulur.">
          <Switch value={st.d16} onChange={(v) => setFx16d(v)} label="16D" />
        </SetRow>
        <SetRow title="Etki miktarı" hint={st.fx === "off" && !st.d16 ? "Önce bir efekt seç." : `%${Math.round(st.amount * 100)}`}>
          <input type="range" min={0} max={100} disabled={st.fx === "off" && !st.d16} value={Math.round(st.amount * 100)} onChange={(e) => setFx(st.fx, Number((e.target as HTMLInputElement).value) / 100)} />
        </SetRow>
      </SetCard>
      <SetCard title="Slowed ve Speed Up" hint="Yalnız kasetlerde çalışır. Efektlerden bağımsızdır, istersen bir efektle birlikte kullan. Slowed şarkıyı yavaşlatıp kalınlaştırır, Speed Up hızlandırıp inceltir.">
        <SetRow title="Hız" stack>
          <TempoKeys />
        </SetRow>
      </SetCard>
    </>
  );
}

const ENGINE_OPTS = [
  ["soloist", "Soloist"],
  ["librespot", "Librespot (deneysel)"],
] as const;

/** Soloist seçiliyken dinlenme sayıları ve aylık dinleyiciler için tek seferlik Spotify girişi. */
function StatsLogin() {
  const [has, setHas] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const check = () =>
    invoke<{ has_credentials: boolean }>("librespot_status")
      .then((r) => setHas(!!r.has_credentials))
      .catch(() => setHas(false));
  useEffect(() => {
    check();
  }, []);
  const login = async () => {
    // Beklerken yeniden basılabilir (tarayıcı sekmesi kapatılmış olabilir): eski giriş bırakılır
    setBusy(true);
    toast("TARAYICIDA SPOTIFY GİRİŞİ AÇILDI", "info");
    try {
      await invoke("stats_login");
      toast("BAĞLANDI: DİNLENME SAYILARI GÖRÜNECEK", "ok");
    } catch (e) {
      if (String(e).includes("login_replaced")) return;
      toastError(e);
    }
    setBusy(false);
    check();
  };
  return (
    <SetCard
      title="Dinlenme sayıları"
      hint="Spotify şarkıların dinlenme sayısını ve sanatçının aylık dinleyicisini yalnız kendi uygulamalarına veriyor. Naphian bunları senin hesabınla, çalma yapmayan ayrı bir bağlantıyla alır; ses Soloist'ten çalmaya devam eder."
    >
      <SetRow title={has ? "Bağlı" : "Bağlı değil"} hint={has ? "Sanatçı ve albüm sayfalarında dinlenme sayıları görünür." : "Bir kez Spotify hesabınla giriş yapman yeterli."}>
        {has ? null : (
          <button class="btn primary" disabled={has === null} onClick={login}>
            {busy ? "Bekleniyor… (yeniden aç)" : "Spotify ile bağlan"}
          </button>
        )}
      </SetRow>
    </SetCard>
  );
}

function Engine() {
  const [status, setStatus] = useState<SoloistStatus | null>(null);
  const engine = useStore(settings, (x) => x.engine);
  const ls = engine === "librespot";
  const link = useStore(engineLink, (x) => x);
  const s = useStore(soloist, (x) => ({ phase: x.phase, error: x.error, deviceName: x.deviceName, loggedIn: x.loggedIn, isActive: x.isActive, port: x.port, restoring: x.restoring }));
  const name = useStore(settings, (x) => x.deviceName);
  const [log, setLog] = useState("");
  const refresh = () => invoke<SoloistStatus>("soloist_status").then(setStatus).catch(() => {});
  const switchEngine = async (v: "librespot" | "soloist") => {
    if (v === engine) return;
    await stopSoloist();
    setSetting("engine", v);
    try {
      await ensureSoloist();
      toast(v === "librespot" ? "LIBRESPOT MOTORU AÇILDI" : "SOLOIST MOTORU AÇILDI", "ok");
    } catch (e) {
      toast(soloistErrorText(e), "error");
    }
    refresh();
  };
  useEffect(() => {
    refresh();
  }, [s.phase]);
  const restart = async () => {
    await stopSoloist();
    try {
      await ensureSoloist();
      toast("SES MOTORU YENİDEN BAŞLADI", "ok");
    } catch (e) {
      toast(soloistErrorText(e), "error");
    }
    refresh();
  };
  const phase = s.phase === "waiting_pair" && s.restoring ? "Oturum yükleniyor" : { off: "Kapalı", starting: "Başlıyor", waiting_pair: "Eşleşme bekliyor", ready: "Hazır", error: "Hata" }[s.phase];
  return (
    <>
      <SetCard
        title="Motor"
        hint={
          ls
            ? "Librespot Naphian'ın içinde çalışan açık kaynak Spotify Connect motorudur. Anahtar ya da indirme istemez, ses Naphian'dan geçer: efektler ve gerçek görselleştirici Spotify'da da çalışır. Spotify'ın resmi aracı değildir. Spotify bazı hesaplarda librespot'a şarkı vermiyor; o zaman Naphian kendiliğinden Soloist'e geçer."
            : "Soloist, Spotify'ın resmi Spotify Connect motorudur. Ayrı indirilir, anahtar ister ve sesi doğrudan hoparlöre verir. Efekt açıkken Naphian Soloist'in sesini yakalayıp efektten geçirir."
        }
      >
        <SetRow title="Ses motoru" hint="Değiştirince motor yeniden başlar. İki motorda da Spotify Premium gerekir.">
          <Segmented value={engine} options={ENGINE_OPTS} onChange={(v) => switchEngine(v as "librespot" | "soloist")} />
        </SetRow>
      </SetCard>
      <SetCard title="Durum" hint={ls ? "Librespot, Spotify'da bu bilgisayarı bir hoparlör gibi gösterir." : "Soloist, Spotify sesini çalan resmi Spotify Connect motorudur."}>
        <div class="engine-state">
          <span class={`led big ${s.phase}`} />
          <div>
            <div class="es-title">{phase}</div>
            <div class="srow-hint">
              {s.phase === "error" ? "Motor çalışmıyor" : s.phase === "off" ? "Motor kapalı" : s.loggedIn ? (s.isActive ? "Spotify'a bağlı, etkin cihaz" : "Spotify'a bağlı") : "Spotify uygulamasından cihaz seçilmedi"} · Cihaz adı: {s.deviceName || name}
              {s.port ? ` · 127.0.0.1:${s.port}` : ""}
            </div>
          </div>
        </div>
        {s.phase === "error" && s.error ? (
          <div class="err-line">
            {soloistErrorText(s.error)}
            {errDetail(s.error) ? <div class="err-detail keep">Ayrıntı: {errDetail(s.error)}</div> : null}
          </div>
        ) : null}
        {s.phase === "waiting_pair" && link.note ? <div class="fine keep">Spotify bağlantısı: {link.note}</div> : null}
        {s.phase === "waiting_pair" && s.restoring ? (
          <div class="pair-box">
            <Icon name="disc" size={28} class="spin" />
            <div>
              <b>Kayıtlı oturum yükleniyor…</b> Daha önce eşleştirdiysen bir şey yapmana gerek yok, birkaç saniye içinde kendiliğinden "Hazır" olur.
            </div>
          </div>
        ) : s.phase === "waiting_pair" ? (
          <div class="pair-box">
            <Icon name="disc" size={28} class="spin" />
            <div>
              <b>Tek seferlik eşleştirme:</b> Telefonunda Spotify'ı aç (bilgisayarla aynı Wi-Fi), bir şarkı başlat, alttaki <b>cihazlar</b> simgesine bas ve listeden <b>"{name}"</b> cihazını seç. Naphian bunu görünce kendiliğinden "Hazır" olur. Listede yoksa Windows güvenlik duvarında Naphian'a izin ver ve Yeniden başlat'a bas.
              {ls ? " Ya da aşağıdaki Tarayıcıyla giriş tuşuyla Spotify hesabınla bir kez giriş yap." : ""}
            </div>
          </div>
        ) : null}
        {ls && s.phase === "waiting_pair" && !s.restoring ? (
          <div class="row gap wrap">
            <button class="btn primary" onClick={() => (loginBrowser() ? toast("TARAYICIDA SPOTIFY GİRİŞİ AÇILDI", "info") : toast("SES MOTORUNA ULAŞILAMADI", "error"))}>
              Tarayıcıyla giriş yap
            </button>
          </div>
        ) : null}
        <div class="row gap wrap">
          <button class="btn primary" onClick={restart}>
            Yeniden başlat
          </button>
          <button class="btn" onClick={() => stopSoloist().then(refresh)}>
            Durdur
          </button>
          <button
            class="btn"
            onClick={async () => {
              if (!(await askConfirm("Kayıtlı Spotify Connect oturumu silinecek. Cihazı Spotify'dan yeniden seçmen gerekecek. Devam edilsin mi?", "SIFIRLA", true))) return;
              await stopSoloist();
              await invoke(ls ? "librespot_forget" : "soloist_forget_session").catch(toastError);
              ensureSoloist().catch(() => {});
            }}
          >
            Yeniden eşleştir
          </button>
        </div>
      </SetCard>
      {!ls ? <StatsLogin /> : null}
      <SetCard title="Cihaz">
        <SetRow title="Cihaz adı" hint="Spotify'daki cihaz listesinde bu adla görünür. Değiştirince motor yeniden başlar." stack>
          <div class="row gap">
            <input class="input" value={name} maxLength={40} onInput={(e) => setSetting("deviceName", (e.target as HTMLInputElement).value)} />
            <button class="btn" onClick={restart}>
              Uygula
            </button>
          </div>
        </SetRow>
      </SetCard>
      {!ls ? (
        <SetCard title="Kurulum ve anahtar">
          <SoloistStep status={status} onChange={setStatus} />
          {status?.installed_at ? (
            <p class="note">
              Soloist derlemeleri 90 gün geçerli. Bu derleme {new Date(status.installed_at * 1000).toLocaleDateString("tr-TR")} tarihinde indirildi; süresi dolunca Naphian sana güncellemeyi önerir.
            </p>
          ) : null}
        </SetCard>
      ) : null}
      <SetCard title="Sorun giderme">
        <div class="row gap wrap">
          <button class="btn" onClick={() => invoke<string>(ls ? "librespot_log_tail" : "soloist_log_tail").then(setLog).catch(toastError)}>
            Son günlük satırlarını göster
          </button>
          {isTauri ? (
            <button class="btn" onClick={() => invoke("open_folder", { which: "logs" })}>
              Günlük klasörünü aç
            </button>
          ) : null}
        </div>
        {log ? <pre class="log">{log}</pre> : null}
      </SetCard>
    </>
  );
}

function Account() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const me = useStore(library, (s) => s.me);
  useEffect(() => {
    invoke<AuthStatus>("auth_status").then(setAuth).catch(() => {});
  }, []);
  return (
    <>
      {me ? (
        <SetCard title="Spotify hesabı">
          <div class="engine-state">
            <Cover src={bestImage(me.images, 64)} size={56} round label={me.display_name ?? me.id} />
            <div>
              <div class="es-title keep">{me.display_name ?? me.id}</div>
              <div class="srow-hint keep">Kullanıcı: {me.id}</div>
            </div>
          </div>
          {auth && !auth.scope_ok && auth.logged_in ? <div class="err-line">Bazı izinler eksik, tekrar giriş yapman önerilir.</div> : null}
        </SetCard>
      ) : null}
      <SetCard title="Spotify API">
        <OwnApiStep
          status={auth}
          onChange={(s) => {
            setAuth(s);
            if (!s.logged_in) signedOut();
          }}
        />
      </SetCard>
      <SetCard title="Giriş">
        <SpotifyAppStep
          status={auth}
          onChange={(s) => {
            setAuth(s);
            if (!s.logged_in) signedOut();
          }}
        />
      </SetCard>
      <SetCard title="Bakım">
        <SetRow title="Önbelleği temizle" hint="Listeler ve kapaklar Spotify'dan yeniden yüklenir.">
          <button
            class="btn"
            onClick={() => {
              clearApiCache();
              loadLibrary(true);
              toast("ÖNBELLEK TEMİZLENDİ", "ok");
            }}
          >
            Temizle
          </button>
        </SetRow>
        <SetRow title="Kurulum sihirbazı" hint="İlk açılıştaki adım adım kurulumu yeniden aç.">
          <button class="btn" onClick={() => go({ page: "setup" })}>
            Aç
          </button>
        </SetRow>
        <SetRow title="Çıkış yap" hint="Bu bilgisayardaki Spotify oturumunu kapatır.">
          <button
            class="btn danger"
            onClick={async () => {
              if (!(await askConfirm("Spotify hesabından çıkış yapılsın mı?", "ÇIKIŞ YAP", true))) return;
              try {
                setAuth(await invoke<AuthStatus>("auth_logout"));
                signedOut();
              } catch (e) {
                toastError(e);
              }
            }}
          >
            Çıkış yap
          </button>
        </SetRow>
      </SetCard>
    </>
  );
}

/**
 * İsteğe bağlı YouTube / YouTube Music hesabı. Anahtar kapalıyken (varsayılan) hiçbir şey değişmez;
 * açınca hesap bağlanabilir ve Kasetçalar'da hesabın listeleri görünür.
 */
function YouTubeAccount() {
  const on = useStore(settings, (s) => s.ytAccount);
  const yt = useStore(ytAccount, (x) => x);
  const [cid, setCid] = useState("");
  const [secret, setSecret] = useState("");
  useEffect(() => {
    if (on) loadYtStatus();
  }, [on]);
  useEffect(() => {
    if (yt.status?.client_id) setCid(yt.status.client_id);
  }, [yt.status?.client_id]);
  const st = yt.status;
  const needClient = !!st && !st.builtin && !st.client_id;
  const connect = async () => {
    toast("TARAYICIDA GOOGLE GİRİŞİ AÇILDI", "info");
    try {
      await ytLogin();
      toast("YOUTUBE HESABI BAĞLANDI", "ok");
    } catch (e) {
      toast(ytErrorText(e).toLocaleUpperCase("tr-TR"), "info");
    }
  };
  const disconnect = async () => {
    if (!(await askConfirm("YOUTUBE HESABININ BAĞLANTISI KESİLSİN Mİ? İNEN ŞARKILAR SİLİNMEZ."))) return;
    try {
      await ytLogout();
    } catch (e) {
      toastError(e);
    }
  };
  const saveClient = async () => {
    try {
      await ytSetClient(cid, secret);
      setSecret("");
      toast("KAYDEDİLDİ", "ok");
    } catch (e) {
      toast(ytErrorText(e).toLocaleUpperCase("tr-TR"), "info");
    }
  };
  return (
    <SetCard
      title="YouTube Music hesabı"
      hint="İsteğe bağlı. Açarsan YouTube ya da YouTube Music hesabını bağlayabilirsin: Kasetçalar'da kendi oynatma listelerin ve beğendiğin şarkılar çıkar, seçtiğin liste MP3 olarak kendi kasetine iner (gizli listeler dahil). Spotify tarafında hiçbir şey değişmez. Naphian hesabında yalnız okuma izni ister."
    >
      <SetRow title="YouTube hesabı bağlama" hint={on ? undefined : "Kapalı: Naphian YouTube hesabına hiç bağlanmaz."}>
        <Switch label="YouTube hesabı bağlama" value={on} onChange={(v) => setSetting("ytAccount", v)} />
      </SetRow>
      {on && st ? (
        <>
          <SetRow
            title={st.logged_in ? "Bağlı" : "Bağlı değil"}
            hint={st.logged_in ? `${st.channel ? `Kanal: ${st.channel}. ` : ""}Listelerin Kasetçalar'daki "YouTube hesabım" düğmesinde.` : "Tarayıcıda Google hesabınla bir kez izin vermen yeterli."}
          >
            {st.logged_in ? (
              <button class="btn" onClick={disconnect}>
                Bağlantıyı kes
              </button>
            ) : yt.busy ? (
              <button class="btn" onClick={ytCancel}>
                Bekleniyor… İptal
              </button>
            ) : (
              <button class="btn primary" disabled={needClient} onClick={connect}>
                YouTube ile bağlan
              </button>
            )}
          </SetRow>
          {!st.builtin ? (
            <SetRow
              stack
              title="Google Client ID"
              hint="Bu sürümde hazır bir Google kaydı yok. Google Cloud Console'da YouTube Data API v3'ü aç, Kimlik bilgileri > OAuth istemci kimliği > Masaüstü uygulaması oluştur, Client ID ve gizli anahtarı buraya yapıştır."
            >
              <div class="link-row">
                <input class="input" placeholder="…apps.googleusercontent.com" value={cid} spellcheck={false} onInput={(e) => setCid((e.target as HTMLInputElement).value)} />
                <input class="input" type="password" placeholder="Client secret (GOCSPX-…)" value={secret} spellcheck={false} onInput={(e) => setSecret((e.target as HTMLInputElement).value)} />
                <button class="btn" disabled={!cid.trim()} onClick={saveClient}>
                  Kaydet
                </button>
              </div>
            </SetRow>
          ) : null}
        </>
      ) : null}
    </SetCard>
  );
}

function Connections() {
  const st = useStore(settings, (s) => ({ on: s.discordOn, notify: s.notifySong }));
  return (
    <>
      <SetCard title='Discord "Dinliyor" durumu' hint={"Discord profilinde Spotify gibi \u201CNaphian dinliyor\u201D kartı görünür: kapak, şarkı, sanatçı ve ilerleme çubuğu."}>
        <SetRow title="Discord'da çalan şarkıyı göster">
          <Switch label="Discord'da göster" value={st.on} onChange={(v) => setSetting("discordOn", v)} />
        </SetRow>
      </SetCard>
      <SetCard title="Bildirimler" hint="Windows ses kutusu, kilit ekranı ve klavyedeki medya tuşları her zaman çalışır.">
        <SetRow title="Şarkı değişince bildirim" hint="Yalnızca Naphian penceresi arka plandayken gösterilir.">
          <Switch label="Şarkı bildirimi" value={st.notify} onChange={(v) => setSetting("notifySong", v)} />
        </SetRow>
      </SetCard>
      <YouTubeAccount />
    </>
  );
}

/** Hata kodundan sonraki ham ayrıntı (Soloist günlüğünün son satırları). */
function errDetail(e: string) {
  const i = e.indexOf(":");
  return i < 0 ? "" : e.slice(i + 1).trim().slice(0, 400);
}

const LAYOUT_OPTS = [
  ["stack", "Üst üste"],
  ["side", "Yan yana"],
] as const;
const COVER_OPTS = [
  [130, "Küçük"],
  [170, "Orta"],
  [360, "Büyük"],
] as const;
function coverSizeOpt(n: number): 130 | 170 | 360 {
  return n >= 250 ? 360 : n >= 150 ? 170 : 130;
}

function About() {
  const [info, setInfo] = useState<{ version: string; platform: string; logs: string; data: string } | null>(null);
  const [upd, setUpd] = useState<string | null>(null);
  const u = useUpd(updates, (x) => x);
  useEffect(() => {
    invoke<any>("app_info").then(setInfo).catch(() => {});
  }, []);
  const check = async () => {
    if (!isTauri) return;
    setUpd("KONTROL EDİLİYOR…");
    const r = await checkForUpdate(true);
    setUpd(r === "ready" ? "YENİ SÜRÜM HAZIR" : r === "none" ? "NAPHIAN GÜNCEL" : "GÜNCELLEME SUNUCUSUNA ULAŞILAMADI");
  };
  return (
    <>
      <SetCard title="Naphian">
        <div class="about-brand">
          <span class="brand-word big">NAPHIAN</span>
          <span class="lcd">SÜRÜM {info?.version ?? "?"}</span>
        </div>
        <p class="srow-hint">Retro hi-fi görünümlü Spotify istemcisi. Ses: Spotify Soloist. Veri: Spotify Web API. Sözler: LRCLIB.</p>
        <SetRow title="Güncellemeler" hint={u.phase === "ready" ? `Naphian ${u.version} indirildi. Güncelle'ye basınca kurulur ve yeniden açılır.` : u.phase === "downloading" ? `Naphian ${u.version} indiriliyor… %${u.pct ?? 0}` : upd ? <span class="lcd">{upd}</span> : "Naphian 10 dakikada bir kendisi de bakar. Yeni sürüm çıkınca sağ üstte Güncelle düğmesi belirir."}>
          {u.phase === "ready" || u.phase === "installing" ? (
            <button class="btn primary" disabled={u.phase === "installing"} onClick={() => void installUpdate()}>
              {u.phase === "installing" ? "Kuruluyor…" : "Güncelle"}
            </button>
          ) : (
            <button class="btn" disabled={u.phase === "downloading"} onClick={check}>
              Denetle
            </button>
          )}
        </SetRow>
        <SetRow title="Yama notları" hint="Her sürümde neyin değiştiği, ekran görüntüleriyle.">
          <button class="btn" onClick={openPatchNotes}>
            Göster
          </button>
        </SetRow>
      </SetCard>
      <SetCard title="Klavye kısayolları">
        <KeysList />
      </SetCard>
      {info ? <p class="note">Veriler: {info.data}</p> : null}
      <p class="note">Naphian'ın Spotify AB ile resmi bir bağlantısı yoktur. Spotify, Spotify'ın tescilli markasıdır.</p>
    </>
  );
}

export function SettingsPage({ tab: initial }: { tab?: string }) {
  const [tab, setTab] = useState<Tab>((initial as Tab) || "gorunum");
  useEffect(() => {
    if (initial) setTab(initial as Tab);
  }, [initial]);
  const cur = TABS.find((t) => t.id === tab) ?? TABS[0];
  return (
    <div class="page settings">
      <h1 class="page-title">Ayarlar</h1>
      <div class="set-layout">
        <nav class="set-nav" aria-label="Ayar bölümleri">
          {TABS.map((t) => (
            <button key={t.id} class={`set-nav-item ${tab === t.id ? "on" : ""}`} onClick={() => setTab(t.id)}>
              <Icon name={t.icon} size={18} />
              <span>
                <span class="sn-title">{t.title}</span>
                <span class="sn-hint">{t.hint}</span>
              </span>
            </button>
          ))}
        </nav>
        <div class="set-body" key={tab}>
          <h2 class="set-body-title keep">{cur.title}</h2>
          {tab === "gorunum" ? <Appearance /> : null}
          {tab === "ses" ? <Sound /> : null}
          {tab === "motor" ? <Engine /> : null}
          {tab === "hesap" ? <Account /> : null}
          {tab === "baglantilar" ? <Connections /> : null}
          {tab === "hakkinda" ? <About /> : null}
        </div>
      </div>
    </div>
  );
}
