import { sentence } from "../lib/format";
import { useEffect, useState } from "preact/hooks";
import { useStore } from "../lib/store";
import { settings, setSetting } from "../lib/settings";
import { THEMES } from "../lib/themes";
import { invoke, isTauri, openUrl } from "../lib/tauri";
import { ensureSoloist, soloist, soloistErrorText, stopSoloist } from "../lib/soloist";
import { askConfirm, go, toast, toastError } from "../lib/ui";
import { library, loadLibrary } from "../lib/library";
import { clearApiCache } from "../lib/spotify";
import { Toggle } from "../components/common";
import { SoloistStep, SpotifyAppStep, type AuthStatus, type SoloistStatus } from "./Setup";
import { setFx } from "../lib/kaset";
import type { FxMode } from "../lib/settings";

type Tab = "gorunum" | "motor" | "hesap" | "baglantilar" | "hakkinda";
const TABS: [Tab, string][] = [
  ["gorunum", "GÖRÜNÜM"],
  ["motor", "SES MOTORU"],
  ["hesap", "HESAP"],
  ["baglantilar", "DISCORD VE BİLDİRİM"],
  ["hakkinda", "HAKKINDA"],
];

function Appearance() {
  const st = useStore(settings, (s) => ({ theme: s.theme, motion: s.motion, crt: s.crtLines, scale: s.uiScale, fx: s.fxMode, amount: s.fxAmount, perf: s.perf }));
  return (
    <div class="set-section">
      <h2 class="sub-title">TEMA</h2>
      <div class="theme-grid">
        {THEMES.map((t) => (
          <button key={t.id} class={`theme-swatch ${st.theme === t.id ? "on" : ""}`} data-theme-preview={t.id} onClick={() => setSetting("theme", t.id)}>
            <span class="sw" data-theme={t.id}>
              <span class="sw-panel" />
              <span class="sw-vfd">88:88</span>
            </span>
            <span>{t.name}</span>
          </button>
        ))}
      </div>
      <div class="set-row">
        <span class="set-label">Süslemelerde hareket (hareketli temalar)</span>
        <Toggle value={st.motion} onChange={(v) => setSetting("motion", v)} />
      </div>
      <div class="set-row">
        <span class="set-label">Ekranlarda tarama çizgileri</span>
        <Toggle value={st.crt} onChange={(v) => setSetting("crtLines", v)} />
      </div>
      <div class="set-row">
        <span class="set-label">Arayüz boyutu</span>
        <div class="row gap">
          {[0.9, 1, 1.1, 1.2].map((z) => (
            <button key={z} class={`btn sm ${Math.abs(st.scale - z) < 0.01 ? "lit" : ""}`} onClick={() => setSetting("uiScale", z)}>
              %{Math.round(z * 100)}
            </button>
          ))}
        </div>
      </div>
      <h2 class="sub-title">PERFORMANS</h2>
      <div class="set-row">
        <div>
          <div class="set-label">Görsel yük</div>
          <div class="note">
            {st.perf === "eco"
              ? "Tasarruf: göstergeler saniyede 15 kare, hareketler kapalı. En az işlemci ve pil."
              : st.perf === "full"
                ? "Akıcı: göstergeler saniyede 60 kare. Daha fazla işlemci harcar."
                : "Dengeli: göstergeler saniyede 30 kare. Çoğu bilgisayar için önerilen."}{" "}
            Ses kalitesi bu ayardan etkilenmez.
          </div>
        </div>
        <div class="row gap">
          {([
            ["eco", "TASARRUF"],
            ["normal", "DENGELİ"],
            ["full", "AKICI"],
          ] as const).map(([v, l]) => (
            <button key={v} class={`btn sm ${st.perf === v ? "lit" : ""}`} onClick={() => setSetting("perf", v)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <h2 class="sub-title">KASET SES EFEKTİ</h2>
      <p class="note">Efektler bilgisayardaki dosyalarda (kasetlerde) çalışır. Spotify sesi ayrı bir program (Soloist) tarafından çalındığı için ona efekt uygulanamaz. KAPALI seçiliyken dosya hiçbir işlemden geçmeden, olduğu gibi çalınır.</p>
      <div class="row gap wrap">
        {(["off", "plak", "kaset", "radyo", "salon", "bas", "lofi"] as FxMode[]).map((m) => (
          <button key={m} class={`btn sm ${st.fx === m ? "lit" : ""}`} onClick={() => setFx(m)}>
            {{ off: "KAPALI", plak: "PLAK", kaset: "KASET", radyo: "RADYO", salon: "SALON", bas: "BAS+", lofi: "LO-FI" }[m]}
          </button>
        ))}
      </div>
      <div class="set-row">
        <span class="set-label">Etki</span>
        <input type="range" min={0} max={100} value={Math.round(st.amount * 100)} onChange={(e) => setFx(st.fx, Number((e.target as HTMLInputElement).value) / 100)} />
      </div>
    </div>
  );
}

function Engine() {
  const [status, setStatus] = useState<SoloistStatus | null>(null);
  const s = useStore(soloist, (x) => ({ phase: x.phase, error: x.error, deviceName: x.deviceName, loggedIn: x.loggedIn, isActive: x.isActive, port: x.port }));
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
  return (
    <div class="set-section">
      <div class="status-grid">
        <span>DURUM</span>
        <span class={s.phase === "ready" ? "ok" : s.phase === "error" ? "warn" : ""}>
          {{ off: "KAPALI", starting: "BAŞLIYOR", waiting_pair: "EŞLEŞME BEKLİYOR", ready: "HAZIR", error: "HATA" }[s.phase]}
        </span>
        <span>CİHAZ</span>
        <span>{s.deviceName || name}</span>
        <span>SPOTIFY CONNECT</span>
        <span>{s.loggedIn ? (s.isActive ? "BAĞLI · ETKİN CİHAZ" : "BAĞLI") : "OTURUM YOK"}</span>
        {s.port ? (
          <>
            <span>WEBSOCKET</span>
            <span>127.0.0.1:{s.port}</span>
          </>
        ) : null}
      </div>
      {s.phase === "error" && s.error ? <div class="err-line">{soloistErrorText(s.error)}</div> : null}
      {s.phase === "waiting_pair" ? (
        <div class="pair-box">
          Spotify uygulamasında (telefon ya da bilgisayar, aynı Wi-Fi) cihazlar listesinden <b>"{name}"</b>'yı seç ve bir şarkı başlat.
        </div>
      ) : null}
      <div class="row gap wrap">
        <button class="btn primary" onClick={restart}>
          YENİDEN BAŞLAT
        </button>
        <button class="btn" onClick={() => stopSoloist().then(refresh)}>
          DURDUR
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
          YENİDEN EŞLEŞTİR
        </button>
        <button class="btn" onClick={() => invoke<string>("soloist_log_tail").then(setLog)}>
          SON GÜNLÜK SATIRLARI
        </button>
        {isTauri ? (
          <button class="btn" onClick={() => invoke("open_folder", { which: "logs" })}>
            GÜNLÜK KLASÖRÜ
          </button>
        ) : null}
      </div>
      {log ? <pre class="log">{log}</pre> : null}
      <label class="field">
        CİHAZ ADI (değiştirince motor yeniden başlar)
        <div class="row gap">
          <input class="input" value={name} maxLength={40} onInput={(e) => setSetting("deviceName", (e.target as HTMLInputElement).value)} />
          <button class="btn" onClick={restart}>
            UYGULA
          </button>
        </div>
      </label>
      <h2 class="sub-title">KURULUM VE ANAHTAR</h2>
      <SoloistStep status={status} onChange={setStatus} />
      {status?.installed_at ? (
        <p class="note">
          Soloist derlemeleri 90 gün geçerli. Bu derleme {new Date(status.installed_at * 1000).toLocaleDateString("tr-TR")} tarihinde indirildi; süresi dolunca Dalga sana güncellemeyi önerir.
        </p>
      ) : null}
    </div>
  );
}

function Account() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const me = useStore(library, (s) => s.me);
  useEffect(() => {
    invoke<AuthStatus>("auth_status").then(setAuth).catch(() => {});
  }, []);
  return (
    <div class="set-section">
      {me ? (
        <div class="status-grid">
          <span>HESAP</span>
          <span>{me.display_name ?? me.id}</span>
          <span>KULLANICI</span>
          <span>{me.id}</span>
        </div>
      ) : null}
      {auth && !auth.scope_ok && auth.logged_in ? <div class="err-line">BAZI İZİNLER EKSİK: TEKRAR GİRİŞ YAPMAN ÖNERİLİR</div> : null}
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
      <div class="row gap wrap">
        <button
          class="btn danger"
          onClick={async () => {
            if (!(await askConfirm("Spotify hesabından çıkış yapılsın mı?", "ÇIKIŞ YAP", true))) return;
            setAuth(await invoke<AuthStatus>("auth_logout"));
            library.set({ me: null, playlists: [] });
          }}
        >
          ÇIKIŞ YAP
        </button>
        <button class="btn" onClick={() => go({ page: "setup" })}>
          KURULUM SİHİRBAZINI AÇ
        </button>
        <button
          class="btn"
          onClick={() => {
            clearApiCache();
            loadLibrary(true);
            toast("ÖNBELLEK TEMİZLENDİ", "ok");
          }}
        >
          ÖNBELLEĞİ TEMİZLE
        </button>
      </div>
    </div>
  );
}

function Connections() {
  const st = useStore(settings, (s) => ({ id: s.discordAppId, on: s.discordEnabled, notify: s.notifySong }));
  return (
    <div class="set-section">
      <h2 class="sub-title keep">Discord "Dinliyor" durumu</h2>
      <div class="set-row">
        <span class="set-label">Discord'da çalan şarkıyı göster</span>
        <Toggle value={st.on} onChange={(v) => setSetting("discordEnabled", v)} />
      </div>
      <ol class="steps-list">
        <li>
          <button class="btn sm" onClick={() => openUrl("https://discord.com/developers/applications")}>
            DISCORD DEVELOPER PORTAL ↗
          </button>{" "}
          sayfasında <b>New Application</b> de, adını <b>Dalga</b> koy.
        </li>
        <li>
          <b>Application ID</b>'yi kopyalayıp buraya yapıştır. Discord'da "Dalga dinliyor" olarak görünür.
        </li>
      </ol>
      <input class="input mono" placeholder="Discord Application ID" value={st.id} onInput={(e) => setSetting("discordAppId", (e.target as HTMLInputElement).value.trim())} />
      <h2 class="sub-title">BİLDİRİMLER</h2>
      <div class="set-row">
        <span class="set-label">Şarkı değişince Windows bildirimi (pencere arkadayken)</span>
        <Toggle value={st.notify} onChange={(v) => setSetting("notifySong", v)} />
      </div>
      <p class="note">Windows ses kutusu, kilit ekranı ve klavyedeki medya tuşları her zaman çalışır.</p>
    </div>
  );
}

function About() {
  const [info, setInfo] = useState<{ version: string; platform: string; logs: string; data: string } | null>(null);
  const [upd, setUpd] = useState<string | null>(null);
  useEffect(() => {
    invoke<any>("app_info").then(setInfo).catch(() => {});
  }, []);
  const check = async () => {
    if (!isTauri) return;
    setUpd("KONTROL EDİLİYOR…");
    try {
      const { check } = await import("@tauri-apps/plugin-updater");
      const u = await check();
      if (!u) {
        setUpd("DALGA GÜNCEL");
        return;
      }
      setUpd(`YENİ SÜRÜM ${u.version} İNDİRİLİYOR…`);
      await u.downloadAndInstall();
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    } catch (e) {
      setUpd("GÜNCELLEME SUNUCUSUNA ULAŞILAMADI");
      console.warn(e);
    }
  };
  return (
    <div class="set-section">
      <div class="about-brand">
        <span class="brand-word big">DALGA</span>
        <span class="lcd">SÜRÜM {info?.version ?? "?"}</span>
      </div>
      <p>Retro hi-fi görünümlü Spotify istemcisi. Ses: Spotify Soloist. Veri: Spotify Web API. Sözler: LRCLIB.</p>
      <div class="row gap wrap">
        <button class="btn" onClick={check}>
          GÜNCELLEMELERİ DENETLE
        </button>
        {upd ? <span class="lcd">{upd}</span> : null}
      </div>
      <h2 class="sub-title">KISAYOLLAR</h2>
      <div class="status-grid keys">
        <span>BOŞLUK</span>
        <span>Çal / duraklat</span>
        <span>CTRL + → / ←</span>
        <span>Sonraki / önceki</span>
        <span>CTRL + ↑ / ↓</span>
        <span>Ses aç / kıs</span>
        <span>CTRL + S</span>
        <span>Çalan şarkıyı beğen</span>
        <span>CTRL + K</span>
        <span>Komut paleti</span>
        <span>CTRL + L</span>
        <span>Aramaya git</span>
        <span>ALT + ← / →</span>
        <span>Geri / ileri</span>
        <span>CTRL + D</span>
        <span>Hi-Fi görünümü (Esc ile çık)</span>
        <span>CTRL + SHIFT + M</span>
        <span>Mini oynatıcı</span>
      </div>
      {info ? <p class="note">Veriler: {info.data}</p> : null}
      <p class="note">Dalga'nın Spotify AB ile resmi bir bağlantısı yoktur. Spotify, Spotify'ın tescilli markasıdır.</p>
    </div>
  );
}

export function SettingsPage({ tab: initial }: { tab?: string }) {
  const [tab, setTab] = useState<Tab>((initial as Tab) || "gorunum");
  useEffect(() => {
    if (initial) setTab(initial as Tab);
  }, [initial]);
  return (
    <div class="page settings">
      <h1 class="page-title">AYARLAR</h1>
      <div class="tabs">
        {TABS.map(([id, l]) => (
          <button key={id} class={`tab ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>
            {sentence(l)}
          </button>
        ))}
      </div>
      {tab === "gorunum" ? <Appearance /> : null}
      {tab === "motor" ? <Engine /> : null}
      {tab === "hesap" ? <Account /> : null}
      {tab === "baglantilar" ? <Connections /> : null}
      {tab === "hakkinda" ? <About /> : null}
    </div>
  );
}
