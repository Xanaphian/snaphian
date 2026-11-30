// İlk açılış sihirbazı: Spotify uygulaması (Client ID) → giriş → ses motoru → eşleştirme.
import { useEffect, useState } from "preact/hooks";
import { invoke, isTauri, listen, openUrl } from "../lib/tauri";
import { useStore } from "../lib/store";
import { ensureSoloist, loginBrowser, soloist, soloistErrorText } from "../lib/soloist";
import { settings, setSetting } from "../lib/settings";
import { askConfirm, go, toast } from "../lib/ui";
import { loadLibrary } from "../lib/library";
import { Icon } from "../components/Icon";

export interface AuthStatus {
  client_id: string | null;
  logged_in: boolean;
  redirect_uri: string;
  scope_ok: boolean;
  /** Client ID bu derlemeye gömülü: kullanıcı sadece "Spotify ile giriş yap"a basar. */
  builtin?: boolean;
  /** Gömülü kayıtlardan hangisi kullanılıyor: 1 = 1. API, 2 = 2. API. */
  api_slot?: number | null;
  /** Bu derlemedeki gömülü Spotify kaydı sayısı. */
  api_slots?: number;
}

export interface SoloistStatus {
  supported: boolean;
  installed: boolean;
  version: string | null;
  installed_at: number | null;
  has_key: boolean;
  builtin_key?: boolean;
  running: boolean;
  port: number | null;
  downloads_page: string;
  key_page: string;
  folder: string;
}

const AUTH_ERRORS: Record<string, string> = {
  client_id_invalid: "BU BİR CLIENT ID DEĞİL. 32 KARAKTERLİK HARF-RAKAM DİZİSİ OLMALI.",
  client_id_missing: "ÖNCE CLIENT ID GİR",
  login_timeout: "GİRİŞ 5 DAKİKADA TAMAMLANMADI, TEKRAR DENE",
  login_cancelled: "GİRİŞ İPTAL EDİLDİ",
  login_denied: "SPOTIFY'DA İZİN VERİLMEDİ",
  port_busy: "5589 PORTU BAŞKA BİR PROGRAM TARAFINDAN KULLANILIYOR",
  open_browser: "TARAYICI AÇILAMADI",
  token_error: "SPOTIFY GİRİŞİ REDDETTİ. CLIENT ID VE YÖNLENDİRME ADRESİNİ KONTROL ET",
  user_not_registered: "BU SPOTIFY HESABI NAPHIAN'IN KULLANICI LİSTESİNDE YOK. ENES'TEN SENİ EKLEMESİNİ İSTE.",
};

/** Gömülü iki kayıt varsa "1. API" / "2. API" arasında geç (oturum kapanır, yeniden giriş gerekir). */
export async function switchApi(status: AuthStatus): Promise<AuthStatus> {
  const n = status.api_slots ?? 1;
  const next = ((status.api_slot ?? 1) % n) + 1;
  return invoke<AuthStatus>("auth_use_api", { slot: next });
}

export function authErrorText(e: unknown) {
  const s = String(e);
  for (const [k, v] of Object.entries(AUTH_ERRORS)) if (s.startsWith(k)) return v;
  return s.toLocaleUpperCase("tr-TR").slice(0, 160);
}

export function Copy({ text }: { text: string }) {
  return (
    <span class="copy">
      <code>{text}</code>
      <button class="btn sm" onClick={() => navigator.clipboard.writeText(text).then(() => toast("KOPYALANDI", "ok"))}>
        KOPYALA
      </button>
    </span>
  );
}

export function SpotifyAppStep({ status, onChange }: { status: AuthStatus | null; onChange: (s: AuthStatus) => void }) {
  const [cid, setCid] = useState(status?.client_id ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setCid(status?.client_id ?? ""), [status?.client_id]);
  const saveAndLogin = async () => {
    setBusy(true);
    setErr(null);
    try {
      let st = await invoke<AuthStatus>("auth_set_client_id", { clientId: cid.trim() });
      onChange(st);
      st = await invoke<AuthStatus>("auth_login");
      onChange(st);
      toast("SPOTIFY GİRİŞİ TAMAM", "ok");
      loadLibrary(true);
    } catch (e) {
      setErr(authErrorText(e));
    }
    setBusy(false);
  };
  if (status?.builtin) {
    const login = async () => {
      setBusy(true);
      setErr(null);
      try {
        onChange(await invoke<AuthStatus>("auth_login"));
        toast("SPOTIFY GİRİŞİ TAMAM", "ok");
        loadLibrary(true);
      } catch (e) {
        setErr(authErrorText(e));
      }
      setBusy(false);
    };
    return (
      <div class="step-body">
        <p class="lead">Tarayıcında Spotify'ın kendi giriş sayfası açılacak. Giriş yapıp "Kabul et"e basman yeterli, sonra buraya dönebilirsin.</p>
        <div class="row gap">
          <button class="btn primary big" disabled={busy} onClick={login}>
            {busy ? "TARAYICIDA ONAY BEKLENİYOR…" : status.logged_in ? "TEKRAR GİRİŞ YAP" : "SPOTIFY İLE GİRİŞ YAP"}
          </button>
          {busy ? (
            <button class="btn" onClick={() => invoke("auth_cancel")}>
              VAZGEÇ
            </button>
          ) : null}
        </div>
        {status.logged_in ? <div class="ok-line">✓ SPOTIFY HESABINA BAĞLANDI{(status.api_slots ?? 1) > 1 ? ` (${status.api_slot}. API)` : ""}</div> : null}
        {(status.api_slots ?? 1) > 1 ? (
          <div class="row gap">
            <span class="srow-hint">Bağlantı: {status.api_slot}. API. Hesabın hangi listedeyse girişte o seçilir.</span>
            <button
              class="btn sm"
              disabled={busy}
              onClick={async () => {
                if (status.logged_in && !(await askConfirm(`${(status.api_slot ?? 1) % (status.api_slots ?? 1) + 1}. API'ye geçilsin mi? Oturum kapanır, yeniden giriş yaparsın.`, "GEÇ"))) return;
                try {
                  onChange(await switchApi(status));
                } catch (e) {
                  setErr(authErrorText(e));
                }
              }}
            >
              {(status.api_slot ?? 1) % (status.api_slots ?? 1) + 1}. API'YE GEÇ
            </button>
          </div>
        ) : null}
        {err ? <div class="err-line">{err}</div> : null}
      </div>
    );
  }
  return (
    <div class="step-body">
      <ol class="steps-list">
        <li>
          <button class="btn sm" onClick={() => openUrl("https://developer.spotify.com/dashboard/create")}>
            SPOTIFY FOR DEVELOPERS ↗
          </button>{" "}
          sayfasında Premium hesabınla giriş yap ve <b>Create app</b> de.
        </li>
        <li>App name: <b>Naphian</b> (ya da istediğin bir ad). Description: istediğin bir şey.</li>
        <li>
          Redirect URI kutusuna tam olarak şunu yaz ve <b>Add</b>'e bas: <Copy text={status?.redirect_uri ?? "http://127.0.0.1:5589/callback"} />
        </li>
        <li>
          "Which API/SDKs are you planning to use?" kısmında <b>Web API</b> kutusunu işaretle, şartları kabul et, <b>Save</b>.
        </li>
        <li>
          Açılan uygulama sayfasındaki <b>Client ID</b>'yi kopyala ve buraya yapıştır:
        </li>
      </ol>
      <div class="row gap">
        <input class="input mono" placeholder="Client ID (32 karakter)" value={cid} onInput={(e) => setCid((e.target as HTMLInputElement).value)} spellcheck={false} />
        <button class="btn primary" disabled={busy || cid.trim().length < 10} onClick={saveAndLogin}>
          {busy ? "TARAYICIDA ONAY BEKLENİYOR…" : status?.logged_in ? "TEKRAR GİRİŞ YAP" : "KAYDET VE GİRİŞ YAP"}
        </button>
        {busy ? (
          <button class="btn" onClick={() => invoke("auth_cancel")}>
            VAZGEÇ
          </button>
        ) : null}
      </div>
      {status?.logged_in ? <div class="ok-line">✓ SPOTIFY HESABINA BAĞLANDI</div> : null}
      {err ? <div class="err-line">{err}</div> : null}
      <p class="note">Spotify, geliştirme modundaki uygulamaları en çok 5 kişiyle sınırlıyor ve uygulama sahibinin Premium olmasını istiyor. Bu yüzden herkes kendi Client ID'sini kullanır; Naphian'ın ortak bir anahtarı yoktur.</p>
    </div>
  );
}

export function SoloistStep({ status, onChange }: { status: SoloistStatus | null; onChange: (s: SoloistStatus) => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ received: number; total: number | null } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let un: (() => void) | undefined;
    let dead = false;
    listen<{ received: number; total: number | null }>("soloist-download", setProgress).then((u) => (dead ? u() : (un = u)));
    return () => {
      dead = true;
      un?.();
    };
  }, []);
  const install = async () => {
    setBusy("install");
    setErr(null);
    try {
      onChange(await invoke<SoloistStatus>("soloist_install"));
      toast("SES MOTORU KURULDU", "ok");
    } catch (e) {
      setErr(soloistErrorText(e));
    }
    setBusy(null);
    setProgress(null);
  };
  const saveKey = async () => {
    setBusy("key");
    setErr(null);
    try {
      onChange(await invoke<SoloistStatus>("soloist_set_key", { key: key.trim() }));
      setKey("");
      toast("ANAHTAR KAYDEDİLDİ", "ok");
    } catch (e) {
      const s = String(e);
      setErr(s.startsWith("soloist_key_is_client_id") ? "BU BİR CLIENT ID. BURAYA SOLOIST API ANAHTARI GEREKİYOR." : "ANAHTAR GEÇERSİZ GÖRÜNÜYOR");
    }
    setBusy(null);
  };
  const pct = progress?.total ? Math.round((progress.received / progress.total) * 100) : null;
  return (
    <div class="step-body">
      <p>
        Müziği Spotify'ın resmi ses motoru <b>Spotify Soloist</b> çalar. Spotify, programın kendisinin dağıtılmasına izin vermediği için Naphian onu senin onayınla doğrudan Spotify'ın sunucusundan indirir.
      </p>
      <div class="status-grid">
        <span>MOTOR</span>
        <span class={status?.installed ? "ok" : "warn"}>{status?.installed ? `KURULU ${status.version ? "· " + status.version : ""}` : "KURULU DEĞİL"}</span>
        <span>ANAHTAR</span>
        <span class={status?.has_key ? "ok" : "warn"}>{status?.builtin_key ? "HAZIR (NAPHIAN'DA GÖMÜLÜ)" : status?.has_key ? "GİRİLDİ" : "GİRİLMEDİ"}</span>
      </div>
      <div class="row gap wrap">
        <button class="btn primary" disabled={!!busy || status?.supported === false} onClick={install}>
          {busy === "install" ? (pct !== null ? `İNDİRİLİYOR %${pct}` : "İNDİRİLİYOR…") : status?.installed ? "GÜNCELLE / YENİDEN İNDİR" : "SPOTIFY'DAN İNDİR VE KUR"}
        </button>
        <button class="btn" onClick={() => openUrl(status?.downloads_page ?? "https://developer.spotify.com/documentation/soloist/reference/downloads-and-updates")}>
          İNDİRME SAYFASI ↗
        </button>
        {isTauri ? (
          <button class="btn" onClick={() => invoke("open_folder", { which: "soloist" })}>
            KLASÖRÜ AÇ
          </button>
        ) : null}
      </div>
      {status?.supported === false ? <div class="err-line">SOLOIST BU İŞLETİM SİSTEMİNİ DESTEKLEMİYOR (WINDOWS x64, APPLE SILICON MAC, LINUX)</div> : null}
      {status?.builtin_key ? null : (
      <>
      <ol class="steps-list">
        <li>
          <button class="btn sm" onClick={() => openUrl(status?.key_page ?? "https://developer.spotify.com/dashboard/soloist")}>
            SOLOIST API ANAHTARI SAYFASI ↗
          </button>{" "}
          sayfasında (Premium hesapla) bir anahtar oluştur.
        </li>
        <li>Anahtarı kopyalayıp buraya yapıştır. Anahtar yalnızca bu bilgisayarda saklanır, kimseyle paylaşma.</li>
      </ol>
      <div class="row gap">
        <input class="input mono" type="password" placeholder={status?.has_key ? "Yeni anahtar (değiştirmek için)" : "Soloist API anahtarı"} value={key} onInput={(e) => setKey((e.target as HTMLInputElement).value)} spellcheck={false} />
        <button class="btn primary" disabled={!!busy || key.trim().length < 8} onClick={saveKey}>
          KAYDET
        </button>
      </div>
      </>
      )}
      {err ? <div class="err-line">{err}</div> : null}
    </div>
  );
}

/** Ses motoru seçimi: librespot (gömülü, kurulum yok) ya da Soloist (resmi, indirme ve anahtar). */
export function EngineStep({ status, onChange }: { status: SoloistStatus | null; onChange: (s: SoloistStatus) => void }) {
  const engine = useStore(settings, (x) => x.engine);
  return (
    <div class="step-body">
      <div class="row gap wrap">
        <button class={`btn ${engine === "soloist" ? "primary" : ""}`} onClick={() => setSetting("engine", "soloist")}>
          SOLOIST (ÖNERİLEN)
        </button>
        <button class={`btn ${engine === "librespot" ? "primary" : ""}`} onClick={() => setSetting("engine", "librespot")}>
          LIBRESPOT (DENEYSEL)
        </button>
      </div>
      {engine === "librespot" ? (
        <p class="lead">
          Müziği Naphian'ın içindeki <b>librespot</b> motoru çalar. İndirme ya da anahtar gerekmez. Ses Naphian'dan geçtiği için efektler ve gerçek görselleştirici Spotify şarkılarında da çalışır. Librespot açık kaynaklıdır, Spotify'ın resmi aracı değildir. Spotify bazı hesaplarda (özellikle yeni açılmış olanlarda) librespot'a şarkı vermiyor; öyleyse Naphian kendiliğinden Soloist'e geçer.
        </p>
      ) : (
        <SoloistStep status={status} onChange={onChange} />
      )}
    </div>
  );
}

export function PairStep() {
  const s = useStore(soloist, (x) => ({ phase: x.phase, error: x.error, loggedIn: x.loggedIn }));
  const ls = useStore(settings, (x) => x.engine === "librespot");
  const name = useStore(settings, (x) => x.deviceName);
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      await ensureSoloist();
    } catch {}
    setBusy(false);
  };
  return (
    <div class="step-body">
      <label class="field">
        CİHAZ ADI (Spotify'da bu adla görünür)
        <input class="input" value={name} maxLength={40} onInput={(e) => setSetting("deviceName", (e.target as HTMLInputElement).value)} disabled={s.phase === "ready"} />
      </label>
      <div class="row gap">
        <button class="btn primary" disabled={busy || s.phase === "starting" || s.loggedIn} onClick={start}>
          {s.loggedIn ? "EŞLEŞTİ ✓" : s.phase === "starting" ? "BAŞLIYOR…" : s.phase === "waiting_pair" ? "BEKLENİYOR…" : "SES MOTORUNU BAŞLAT"}
        </button>
      </div>
      {s.phase === "waiting_pair" ? (
        <div class="pair-box">
          <Icon name="disc" size={32} class="spin" />
          <div>
            <b>Son adım (yalnız ilk seferde):</b> Telefonunda ya da bilgisayarında Spotify uygulamasını aç, aynı Wi-Fi ağında olduğundan emin ol, alttaki <b>cihazlar</b> düğmesine bas ve listeden <b>"{name || "Naphian"}"</b> cihazını seç. Bir şarkı başlat. Naphian bunu görünce otomatik devam eder.
            {ls ? " Telefon elinde değilse alttaki tuşla tarayıcıda Spotify'a giriş yapman da yeter." : ""}
          </div>
        </div>
      ) : null}
      {ls && s.phase === "waiting_pair" ? (
        <div class="row gap">
          <button class="btn" onClick={() => loginBrowser()}>
            TARAYICIYLA GİRİŞ YAP
          </button>
        </div>
      ) : null}
      {s.phase === "error" && s.error ? <div class="err-line">{soloistErrorText(s.error)}</div> : null}
      {s.loggedIn ? <div class="ok-line">✓ SPOTIFY CONNECT OTURUMU KAYDEDİLDİ. BUNDAN SONRA OTOMATİK BAĞLANIR.</div> : null}
    </div>
  );
}

export function SetupPage() {
  const [step, setStep] = useState(0);
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [sol, setSol] = useState<SoloistStatus | null>(null);
  const loggedIn = useStore(soloist, (s) => s.loggedIn);
  const ls = useStore(settings, (x) => x.engine === "librespot");
  useEffect(() => {
    invoke<AuthStatus>("auth_status").then(setAuth).catch(() => {});
    invoke<SoloistStatus>("soloist_status").then(setSol).catch(() => {});
  }, []);
  const finish = () => {
    setSetting("setupDone", true);
    go({ page: "home" });
  };
  const steps = ["HOŞ GELDİN", auth?.builtin ? "SPOTIFY GİRİŞİ" : "SPOTIFY HESABI", "SES MOTORU", "EŞLEŞTİRME"];
  const canNext = step === 0 || (step === 1 && auth?.logged_in) || (step === 2 && (ls || (sol?.installed && sol?.has_key))) || step === 3;
  return (
    <div class="setup">
      <div class="setup-card panel">
        <div class="setup-brand">
          <span class="brand-word big">NAPHIAN</span>
          <span class="lcd">KURULUM {step + 1}/4</span>
        </div>
        <div class="setup-steps">
          {steps.map((s, i) => (
            <button key={s} class={`setup-step ${i === step ? "on" : ""} ${i < step ? "done" : ""}`} onClick={() => setStep(i)}>
              <span class="led" />
              {s}
            </button>
          ))}
        </div>
        {step === 0 ? (
          <div class="step-body">
            <p class="lead">Naphian, Spotify hesabınla çalışan retro hi-fi görünümlü bir müzik çalar. Bilgisayarındaki ses dosyalarını da "kaset" olarak çalabilir.</p>
            <ul class="check-list">
              <li>Spotify Premium hesabı (Spotify'ın geliştirici kuralı)</li>
              {auth?.builtin && (ls || sol?.builtin_key) ? (
                <li>Hiçbir anahtar girmen gerekmiyor: Spotify ile giriş yapman yeterli</li>
              ) : ls ? (
                <li>Birkaç dakika: bir Spotify geliştirici uygulaması (Client ID) oluşturacağız</li>
              ) : (
                <li>5 dakika: bir Spotify geliştirici uygulaması ve bir Soloist anahtarı oluşturacağız</li>
              )}
              <li>İlk seferde telefonundaki Spotify'dan cihaz olarak "Naphian"ı seçmen gerekecek</li>
            </ul>
            <p class="note">Naphian'ın Spotify ile resmi bir bağı yoktur. Kitaplık ve arama için Spotify Web API'sini, ses için açık kaynak librespot motorunu (ya da istersen Spotify'ın resmi Soloist motorunu) kullanır.</p>
          </div>
        ) : null}
        {step === 1 ? <SpotifyAppStep status={auth} onChange={setAuth} /> : null}
        {step === 2 ? <EngineStep status={sol} onChange={setSol} /> : null}
        {step === 3 ? <PairStep /> : null}
        <div class="setup-nav">
          {step === 0 ? (
            <button class="btn" onClick={finish} title="Spotify olmadan sadece bilgisayardaki dosyalarla">
              ŞİMDİLİK SADECE KASETLER
            </button>
          ) : (
            <button class="btn" onClick={() => setStep(step - 1)}>
              GERİ
            </button>
          )}
          <span class="grow" />
          {step === 0 ? (
            <button class="btn" onClick={() => setSetting("wheelMode", true)} title="Kurulumu MP3 çalar görünümünde yap">
              ÇARK GÖRÜNÜMÜ
            </button>
          ) : null}
          {step < 3 ? (
            <button class="btn primary" disabled={!canNext} onClick={() => setStep(step + 1)}>
              DEVAM
            </button>
          ) : (
            <button class="btn primary" onClick={finish}>
              {loggedIn ? "BAŞLA" : "SONRA EŞLEŞTİR, BAŞLA"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
