import { engineLink } from "../lib/player";
import { useEffect, useState } from "preact/hooks";
import { useStore } from "../lib/store";
import { settings, setSetting } from "../lib/settings";
import { WheelSkinPicker } from "../components/WheelSkinPicker";
import { RackPalettePicker } from "../components/RackPalette";
import { invoke, isTauri, openUrl } from "../lib/tauri";
import { ensureSoloist, soloist, soloistErrorText, stopSoloist } from "../lib/soloist";
import { askConfirm, go, toast, toastError } from "../lib/ui";
import { library, loadLibrary } from "../lib/library";
import { clearApiCache } from "../lib/spotify";
import { Cover } from "../components/common";
import { Icon } from "../components/Icon";
import { checkForUpdate, installUpdate, updates } from "../lib/updater";
import { useStore as useUpd } from "../lib/store";
import { bestImage } from "../lib/spotify";
import { FX_OPTS, PERF_OPTS, SCALE_OPTS, Segmented, SetCard, SetRow, Switch, perfHint } from "../components/SettingBits";
import { SoloistStep, SpotifyAppStep, type AuthStatus, type SoloistStatus } from "./Setup";
import { setFx } from "../lib/kaset";
import { type CableCheck, apo, cancelMusicOnly, checkCable, reopenSelector, installApo, musicOnlyBroken, openWindowsPanel, refreshApo, setApoCable, setApoEq, setupMusicOnly } from "../lib/apo";
import type { FxMode } from "../lib/settings";

type Tab = "gorunum" | "ses" | "motor" | "hesap" | "baglantilar" | "hakkinda";
const TABS: { id: Tab; title: string; hint: string; icon: string }[] = [
  { id: "gorunum", title: "Görünüm", hint: "Çark, raf rengi, boyut", icon: "star" },
  { id: "ses", title: "Ses", hint: "Kalite ve kaset efektleri", icon: "volume" },
  { id: "motor", title: "Ses motoru", hint: "Spotify Connect bağlantısı", icon: "power" },
  { id: "hesap", title: "Hesap", hint: "Spotify girişi ve önbellek", icon: "heart" },
  { id: "baglantilar", title: "Discord ve bildirimler", hint: "Dinliyor durumu, uyarılar", icon: "mic" },
  { id: "hakkinda", title: "Hakkında", hint: "Sürüm, güncelleme, kısayollar", icon: "disc" },
];

function Appearance() {
  const st = useStore(settings, (s) => ({ theme: s.theme, motion: s.motion, crt: s.crtLines, scale: s.uiScale, perf: s.perf, tray: s.closeToTray, cover: s.sideCover, coverSize: s.sideCoverSize, coverLayout: s.sideCoverLayout, rackPal: s.rackPalette, wheel: s.wheelMode, radio: s.radioOnPlay }));
  return (
    <>
      <SetCard title="Çark görünümü" hint="Ortada çarkla sürülen taşınabilir bir çalar; solda listeler, sağda çalan şarkı. Ctrl+J ile aç/kapat.">
        <SetRow title="Çark görünümü (deneysel)">
          <Switch label="Çark görünümü" value={st.wheel} onChange={(v) => setSetting("wheelMode", v)} />
        </SetRow>
      </SetCard>
      <SetCard title="Raf rengi" hint="Hi-Fi Raf'ın paneli, ekranı ve tuşları. Seçtiğin anda uygulanır.">
        <RackPalettePicker value={st.rackPal} />
      </SetCard>
      {st.wheel && (
        <SetCard title="Çark kaplaması" hint="Çark görünümündeki çaların gövdesi: kaplama türü ve renk.">
          <WheelSkinPicker />
        </SetCard>
      )}
      <SetCard title="Ekran">
        <SetRow title="Arayüz boyutu" hint="Yazıları ve düğmeleri büyütür ya da küçültür.">
          <Segmented value={st.scale} options={SCALE_OPTS} onChange={(v) => setSetting("uiScale", v)} />
        </SetRow>
        <SetRow title="Hareketli süslemeler" hint="Açılış ve geçiş animasyonları.">
          <Switch label="Hareketli süslemeler" value={st.motion} onChange={(v) => setSetting("motion", v)} />
        </SetRow>
        <SetRow title="Tarama çizgileri" hint="Saat ve göstergelerde eski ekran (CRT) çizgileri.">
          <Switch label="Tarama çizgileri" value={st.crt} onChange={(v) => setSetting("crtLines", v)} />
        </SetRow>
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
      </SetCard>
      <SetCard title="Çalma">
        <SetRow title="Önerilen sıra" hint="Aramadan ya da bir listeden tek şarkı açınca Spotify'daki gibi 60 şarkılık karışık bir sıra kurulur. Aynı albümden şarkılar art arda gelmez. Albüm ve çalma listeleri kendi sırasıyla çalar.">
          <Switch label="Önerilen sıra" value={st.radio} onChange={(v) => setSetting("radioOnPlay", v)} />
        </SetRow>
      </SetCard>
      <SetCard title="Performans" hint="Ses kalitesi bu ayardan etkilenmez.">
        <SetRow title="Görsel yük" hint={perfHint(st.perf)}>
          <Segmented value={st.perf} options={PERF_OPTS} onChange={(v) => setSetting("perf", v)} />
        </SetRow>
      </SetCard>
    </>
  );
}

function Sound() {
  const st = useStore(settings, (s) => ({ fx: s.fxMode, amount: s.fxAmount }));
  return (
    <>
      <SetCard title="Ses kalitesi" hint="Spotify sesi Soloist ile, Spotify'ın bu cihaza verdiği kalitede ve hiçbir işlemden geçmeden çalınır.">
        <SetRow title="Spotify akışı" hint="Naphian'da ayrı bir kalite ayarı yok. Kaliteyi Spotify belirler, Naphian sesi değiştirmez.">
          <span class="pill-note">İşlemsiz</span>
        </SetRow>
      </SetCard>
      <SetCard title="Ses efekti" hint="Kasetlerde efektin tamamı çalışır, ses düzeyi kendiliğinden eşitlenir.">
        <SetRow title="Efekt" stack>
          <Segmented value={st.fx} options={FX_OPTS} onChange={(v) => setFx(v as FxMode)} />
        </SetRow>
        <SetRow title="Etki miktarı" hint={st.fx === "off" ? "Önce bir efekt seç." : `%${Math.round(st.amount * 100)}`}>
          <input type="range" min={0} max={100} disabled={st.fx === "off"} value={Math.round(st.amount * 100)} onChange={(e) => setFx(st.fx, Number((e.target as HTMLInputElement).value) / 100)} />
        </SetRow>
      </SetCard>
      <SpotifyEq />
      <CableWizard />
    </>
  );
}

function SpotifyEq() {
  const on = useStore(settings, (s) => s.apoEq);
  const a = useStore(apo, (x) => x);
  useEffect(() => {
    refreshApo();
    // Kullanıcı kurulumu bitirip geri dönünce yeniden bak.
    const f = () => refreshApo();
    window.addEventListener("focus", f);
    return () => window.removeEventListener("focus", f);
  }, []);
  const st = a.status;
  if (st && !st.supported) return null;
  const installed = !!st?.installed;
  return (
    <SetCard title="Spotify şarkılarında efekt" hint="Equalizer APO ile, yalnız EQ.">
      <SetRow
        title="Spotify'da da uygula"
        hint={
          !installed
            ? "Spotify sesi Naphian'dan geçmez. Aşağıdaki Kur tuşuyla Equalizer APO'yu kur, bu ayar kendiliğinden açılır."
            : a.error
              ? `Yazılamadı: ${a.error}`
              : on
                ? a.active
                  ? "Açık: şu an Spotify'da çalışıyor."
                  : "Açık: Spotify çalarken ve bir efekt seçiliyken devreye girer."
                : "Seçtiğin efektin EQ kısmı (bas, tiz, bant) Equalizer APO'ya yazılır. Çıtırtı, titreme ve yankı EQ ile yapılamaz. Spotify çalarken bilgisayarın tüm sesini etkiler; duraklayınca, kaset çalarken ve Naphian kapanınca kalkar."
        }
      >
        <Switch
          value={on && installed}
          label="Spotify'da da uygula"
          onChange={async (v) => {
            const ok = await setApoEq(v);
            if (!ok) toast("Önce Equalizer APO'yu kur");
          }}
        />
      </SetRow>
      {!installed ? (
        <SetRow
          title="Equalizer APO'yu kur"
          hint={
            a.phase === "downloading"
              ? `İndiriliyor… %${a.pct}`
              : a.phase === "waiting"
                ? "Kurulum açıldı. Windows izin isterse Evet de. Son adımdaki listede hoparlörünü/kulaklığını işaretle. Bitince burada kendiliğinden açılır."
                : a.phase === "error"
                  ? `Olmadı: ${a.installError}. Tekrar dene.`
                  : "Ücretsiz, açık kaynak. Resmi kurulum indirilir ve doğrulanır; Windows bir kez izin ister, sonra hoparlörünü seçersin."
          }
        >
          <div style={{ display: "flex", gap: "8px" }}>
            <button class="btn primary" disabled={a.phase === "downloading"} onClick={() => installApo()}>
              {a.phase === "downloading" ? "İndiriliyor…" : a.phase === "waiting" ? "Kurulumu yeniden aç" : a.phase === "error" ? "Tekrar dene" : "Kur"}
            </button>
          </div>
        </SetRow>
      ) : a.phase === "done" ? (
        <SetRow title="Kuruldu" hint="Hoparlörünü seçtiysen bilgisayarı bir kez yeniden başlat; sonra efektler Spotify'da da duyulur.">
          <span class="pill-note">Hazır</span>
        </SetRow>
      ) : null}
    </SetCard>
  );
}

function checkText(c: CableCheck | null) {
  if (!c) return "Efekt duyulmuyorsa bas: her adımı Windows'tan okuyup eksik olanı düzeltir.";
  const mark = (ok: boolean | null) => (ok === null ? "…" : ok ? "✓" : "✗");
  return `Sanal kablo ${mark(c.cable)} · APO kabloda ${mark(c.apo_on_cable)} · Şarkı kablodan ${c.on_cable === null ? "(bir şarkı çal)" : mark(c.on_cable)}`;
}

/** Discord'u temiz tut: Spotify sanal kabloya (VB-CABLE) gider, efekt yalnız orada çalışır. */
function CableWizard() {
  const a = useStore(apo, (x) => x);
  const cableOn = useStore(settings, (s) => s.apoCable);
  const st = a.status;
  if (!st?.supported) return null;
  const ready = st.cable && st.installed && cableOn;
  const err = (e: unknown) => toastError(String(e));
  const manual = a.route && a.route.errors.length > 0;
  return (
    <SetCard title="Yalnız şarkı efektli" hint="Efekt yalnız şarkıda; diğer tüm sesler temiz.">
      <SetRow
        title="Efekt yalnız şarkıda"
        hint={
          a.wizError
            ? `Olmadı: ${a.wizError}. Tekrar dene.`
            : a.wiz ??
              (ready
                ? "Açık: Spotify sesi sanal kablodan geçer, efekt yalnız orada çalışır. Discord, oyunlar, tarayıcı ve diğer tüm sesler temiz kalır."
                : "Tek tuş: eksik olanı kurar (ücretsiz sanal kablo VB-CABLE ve Equalizer APO), Spotify'ı kabloya yönlendirir, kablonun sesini hoparlörüne verir. Windows bir iki kez izin ister, sonunda bir kez yeniden başlatırsın.")
        }
      >
        {a.wizWaiting ? (
          <span style={{ display: "flex", gap: "6px" }}>
            <button class="btn" onClick={() => reopenSelector()}>
              Listeyi aç
            </button>
            <button class="btn" onClick={() => cancelMusicOnly()}>
              Vazgeç
            </button>
          </span>
        ) : ready && !a.wizBusy ? (
          <Switch value={cableOn} label="Efekt yalnız şarkıda" onChange={(v) => setApoCable(v)} />
        ) : (
          <button class="btn primary" disabled={a.wizBusy} onClick={() => setupMusicOnly()}>
            {a.wizBusy ? "Kuruluyor…" : a.wizError ? "Tekrar dene" : "Kur ve ayarla"}
          </button>
        )}
      </SetRow>
      {manual && a.route && !a.route.app_output ? (
        <SetRow title="Elle: Spotify'ı kabloya gönder" hint={'Naphian\'da bir şarkı çalarken aç. "Soloist"in Çıkış ayarını "CABLE Input" yap.'}>
          <button class="btn" onClick={() => openWindowsPanel("apps-volume").catch(err)}>
            Aç
          </button>
        </SetRow>
      ) : null}
      {manual && a.route && !a.route.listen ? (
        <SetRow title="Elle: kablonun sesini hoparlöre ver" hint={'"CABLE Output"a çift tıkla > Dinle > "Bu aygıtı dinle" > Tamam.'}>
          <button class="btn" onClick={() => openWindowsPanel("recording").catch(err)}>
            Aç
          </button>
        </SetRow>
      ) : null}
      {ready ? (
        <SetRow title="Kontrol et ve düzelt" hint={checkText(a.check)}>
          <button class="btn" disabled={a.wizBusy} onClick={() => (musicOnlyBroken(a.check) ? setupMusicOnly() : checkCable())}>
            {musicOnlyBroken(a.check) ? "Düzelt" : "Kontrol et"}
          </button>
        </SetRow>
      ) : null}
      <SetRow title="VB-CABLE" hint="VB-Audio'nun bağış destekli ücretsiz programı (vb-cable.com).">
        <span class="pill-note">{st.cable ? "Kurulu" : "Kurulu değil"}</span>
      </SetRow>
    </SetCard>
  );
}

function Engine() {
  const [status, setStatus] = useState<SoloistStatus | null>(null);
  const link = useStore(engineLink, (x) => x);
  const s = useStore(soloist, (x) => ({ phase: x.phase, error: x.error, deviceName: x.deviceName, loggedIn: x.loggedIn, isActive: x.isActive, port: x.port, restoring: x.restoring }));
  const name = useStore(settings, (x) => x.deviceName);
  const [log, setLog] = useState("");
  const refresh = () => invoke<SoloistStatus>("soloist_status").then(setStatus).catch(() => {});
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
      <SetCard title="Durum" hint="Soloist, Spotify sesini çalan resmi Spotify Connect motorudur.">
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
            </div>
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
              await invoke("soloist_forget_session").catch(toastError);
              ensureSoloist().catch(() => {});
            }}
          >
            Yeniden eşleştir
          </button>
        </div>
      </SetCard>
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
      <SetCard title="Kurulum ve anahtar">
        <SoloistStep status={status} onChange={setStatus} />
        {status?.installed_at ? (
          <p class="note">
            Soloist derlemeleri 90 gün geçerli. Bu derleme {new Date(status.installed_at * 1000).toLocaleDateString("tr-TR")} tarihinde indirildi; süresi dolunca Naphian sana güncellemeyi önerir.
          </p>
        ) : null}
      </SetCard>
      <SetCard title="Sorun giderme">
        <div class="row gap wrap">
          <button class="btn" onClick={() => invoke<string>("soloist_log_tail").then(setLog)}>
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
      <SetCard title="Giriş">
        <SpotifyAppStep
          status={auth}
          onChange={(s) => {
            setAuth(s);
            if (s.logged_in) {
              clearApiCache();
              loadLibrary(true);
            }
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
              setAuth(await invoke<AuthStatus>("auth_logout"));
              library.set({ me: null, playlists: [] });
            }}
          >
            Çıkış yap
          </button>
        </SetRow>
      </SetCard>
    </>
  );
}

function Connections() {
  const st = useStore(settings, (s) => ({ id: s.discordAppId, on: s.discordEnabled, notify: s.notifySong }));
  return (
    <>
      <SetCard title='Discord "Dinliyor" durumu' hint="Arkadaşların Discord'da ne dinlediğini görür.">
        <SetRow title="Discord'da çalan şarkıyı göster">
          <Switch label="Discord'da göster" value={st.on} onChange={(v) => setSetting("discordEnabled", v)} />
        </SetRow>
        <SetRow title="Discord Application ID" hint="Bir kez ayarlaman yeterli. Adımlar aşağıda." stack>
          <input class="input mono" placeholder="Örnek: 1234567890123456789" value={st.id} onInput={(e) => setSetting("discordAppId", (e.target as HTMLInputElement).value.trim())} />
        </SetRow>
        <ol class="steps-list">
          <li>
            <button class="btn sm" onClick={() => openUrl("https://discord.com/developers/applications")}>
              Discord Developer Portal ↗
            </button>{" "}
            sayfasında <b>New Application</b> de, adını <b>Naphian</b> koy.
          </li>
          <li>
            <b>Application ID</b>'yi kopyalayıp yukarıya yapıştır. Discord'da "Naphian dinliyor" olarak görünür.
          </li>
        </ol>
      </SetCard>
      <SetCard title="Bildirimler" hint="Windows ses kutusu, kilit ekranı ve klavyedeki medya tuşları her zaman çalışır.">
        <SetRow title="Şarkı değişince bildirim" hint="Yalnızca Naphian penceresi arka plandayken gösterilir.">
          <Switch label="Şarkı bildirimi" value={st.notify} onChange={(v) => setSetting("notifySong", v)} />
        </SetRow>
      </SetCard>
    </>
  );
}

const KEYS: [string, string][] = [
  ["Boşluk", "Çal / duraklat"],
  ["Ctrl + → / ←", "Sonraki / önceki"],
  ["Ctrl + ↑ / ↓", "Ses aç / kıs"],
  ["Ctrl + S", "Çalan şarkıyı beğen"],
  ["Ctrl + K", "Komut paleti"],
  ["Ctrl + L", "Aramaya git"],
  ["Ctrl + ,", "Hızlı ayarlar"],
  ["Alt + ← / →", "Geri / ileri"],
  ["Ctrl + D", "Hi-Fi görünümü (Esc ile çık)"],
  ["Ctrl + Shift + M", "Mini oynatıcı"],
  ["Ctrl + J", "Çark görünümü (deneysel)"],
];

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
      </SetCard>
      <SetCard title="Klavye kısayolları">
        <div class="keys-list">
          {KEYS.map(([k, v]) => (
            <div key={k} class="key-row">
              <span>{v}</span>
              <span class="kbd-group">
                {k.split(" + ").map((p, i) => (
                  <>
                    {i ? <span class="plus">+</span> : null}
                    <kbd>{p}</kbd>
                  </>
                ))}
              </span>
            </div>
          ))}
        </div>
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
