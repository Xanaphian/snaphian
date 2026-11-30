// İlk açılış sihirbazı: hoş geldin → Spotify API (kendi Client ID'n ya da ortak bağlantı) →
// giriş → ses motoru → eşleştirme.
import { useEffect, useState } from "preact/hooks";
import { invoke, isTauri, listen, openUrl } from "../lib/tauri";
import { useStore } from "../lib/store";
import { ensureSoloist, loginBrowser, soloist, soloistErrorText } from "../lib/soloist";
import { settings, setSetting } from "../lib/settings";
import { askConfirm, go, toast } from "../lib/ui";
import { loadLibrary } from "../lib/library";
import { Icon } from "../components/Icon";
import { clearApiCache, resetRateLimit } from "../lib/spotify";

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
  user_not_registered:
    "BU SPOTIFY HESABI UYGULAMANIN KULLANICI LİSTESİNDE YOK. KENDİ API'NSE: DEVELOPERS > UYGULAMAN > USER MANAGEMENT'A SPOTIFY E-POSTANI EKLE. ORTAK BAĞLANTIYSA ENES'TEN SENİ EKLEMESİNİ İSTE.",
};

/** Gömülü iki kayıt varsa "1. API" / "2. API" arasında geç (oturum kapanır, yeniden giriş gerekir). */
export async function switchApi(status: AuthStatus): Promise<AuthStatus> {
  const n = status.api_slots ?? 1;
  const next = ((status.api_slot ?? 1) % n) + 1;
  resetRateLimit();
  clearApiCache();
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

export const DEV_CREATE_URL = "https://developer.spotify.com/dashboard/create";
export const DEFAULT_REDIRECT = "http://127.0.0.1:5589/callback";
/** Spotify Client ID: 32 karakter harf-rakam (onaltılık). */
export const looksLikeClientId = (s: string) => /^[0-9a-f]{32}$/i.test(s.trim());
/** Kendi uygulamasının Client ID'si mi (gömülü ortak kayıtlardan biri değil)? */
export const ownApi = (s: AuthStatus | null) => !!s?.client_id && !s.builtin;

/** Panodaki metin bir Client ID ise kaydeder. */
export async function clientIdFromClipboard(): Promise<AuthStatus> {
  let t = "";
  try {
    t = isTauri ? await invoke<string>("clipboard_text") : await navigator.clipboard.readText();
  } catch {}
  const id = (t.match(/[0-9a-f]{32}/i)?.[0] ?? "").trim();
  if (!id) throw new Error("client_id_invalid");
  return invoke<AuthStatus>("auth_set_client_id", { clientId: id });
}

/** Ortak (gömülü) bağlantıya dön. */
export const sharedApi = () => invoke<AuthStatus>("auth_use_api", { slot: 1 });

/**
 * "Spotify API" adımı: herkesin kendi Spotify geliştirici uygulaması (Client ID) olsun diye.
 * Spotify geliştirme modunda kotayı geliştirici hesabı başına sayıyor (Temmuz 2026): ortak
 * bağlantıda bir kişinin yoğun kullanımı herkesi saatlerce kilitleyebiliyor, kendi API'nde kota
 * yalnız senin.
 */
export function OwnApiStep({ status, onChange }: { status: AuthStatus | null; onChange: (s: AuthStatus) => void }) {
  const [cid, setCid] = useState(ownApi(status) ? status!.client_id! : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const shared = (status?.api_slots ?? 0) > 0;
  const sharedOk = useStore(settings, (x) => x.sharedByChoice);
  useEffect(() => {
    if (ownApi(status)) setCid(status!.client_id!);
  }, [status?.client_id]);
  const run = async (f: () => Promise<AuthStatus>, ok: string) => {
    setBusy(true);
    setErr(null);
    try {
      const before = status?.client_id;
      const st = await f();
      if (st.client_id !== before) (resetRateLimit(), clearApiCache());
      onChange(st);
      if (ownApi(st)) (setCid(st.client_id ?? ""), setSetting("sharedByChoice", false));
      toast(ok, "ok");
    } catch (e) {
      setErr(authErrorText(e));
    }
    setBusy(false);
  };
  const confirmSwitch = async () => !status?.logged_in || (await askConfirm("Bağlantı değişirse Spotify oturumu kapanır, sonraki adımda yeniden giriş yaparsın. Devam edilsin mi?", "DEĞİŞTİR"));
  const save = async (id: string) => {
    if (id.trim() === status?.client_id) return;
    if (!(await confirmSwitch())) return;
    run(() => invoke<AuthStatus>("auth_set_client_id", { clientId: id.trim() }), "KENDİ API'N KAYDEDİLDİ");
  };
  return (
    <div class="step-body">
      <p class="lead">
        Kendi Spotify API'ni bağla: Spotify istek sınırını kişi başına sayar. Kendi API'nle sınırın yalnız sana ait olur, başkalarının kullanımı seni kilitlemez. Bir kereye mahsus, yaklaşık 5 dakika. Spotify <b>Premium</b> gerekir.
      </p>
      <div class="status-grid">
        <span>BAĞLANTI</span>
        <span class={ownApi(status) ? "ok" : "warn"}>
          {ownApi(status) ? `KENDİ API'N · ${status!.client_id!.slice(0, 6)}…` : status?.builtin ? `ORTAK BAĞLANTI (${status.api_slot ?? 1}. API)` : "YOK"}
        </span>
      </div>
      <ol class="steps-list">
        <li>
          <button class="btn sm" onClick={() => openUrl(DEV_CREATE_URL)}>
            SPOTIFY FOR DEVELOPERS ↗
          </button>{" "}
          sayfasını aç, Spotify hesabınla giriş yap.
        </li>
        <li>
          <b>App name</b>: Naphian (ya da istediğin bir ad). <b>App description</b>: istediğin bir şey.
        </li>
        <li>
          <b>Redirect URIs</b> kutusuna tam olarak şunu yaz ve <b>Add</b>'e bas: <Copy text={status?.redirect_uri ?? DEFAULT_REDIRECT} />
        </li>
        <li>
          "Which API/SDKs are you planning to use?" kısmında <b>Web API</b>'yi işaretle, şartları kabul et, <b>Save</b>'e bas.
        </li>
        <li>
          Açılan sayfadaki <b>Client ID</b>'yi kopyala ve buraya yapıştır:
        </li>
      </ol>
      <div class="row gap wrap">
        <input class="input mono" placeholder="Client ID (32 karakter)" value={cid} onInput={(e) => setCid((e.target as HTMLInputElement).value)} spellcheck={false} />
        <button class="btn primary" disabled={busy || !looksLikeClientId(cid)} onClick={() => save(cid)}>
          KAYDET
        </button>
        <button
          class="btn"
          disabled={busy}
          onClick={async () => (await confirmSwitch()) && run(clientIdFromClipboard, "KENDİ API'N KAYDEDİLDİ")}
          title="Kopyaladığın Client ID'yi panodan al"
        >
          PANODAN YAPIŞTIR
        </button>
      </div>
      {err ? <div class="err-line">{err}</div> : null}
      <p class="note">
        Girişte "kullanıcı listesinde yok" hatası alırsan: uygulamanın sayfasında <b>User Management</b>'a Spotify hesabının e-postasını ekle.
      </p>
      {shared ? (
        <div class="row gap wrap">
          <span class="srow-hint">
            {status?.builtin
              ? "Premium'un yoksa ortak bağlantıyla devam edebilirsin, ama ortak bağlantıda yoğun kullanım herkesi saatlerce bekletebilir."
              : "Premium'un yoksa ortak bağlantıya dönebilirsin. Ortak bağlantıda yoğun kullanım herkesi saatlerce bekletebilir."}
          </span>
          {status?.builtin ? (
            <button class="btn sm" disabled={busy || sharedOk} onClick={() => setSetting("sharedByChoice", true)}>
              {sharedOk ? "✓ ORTAK BAĞLANTIYLA DEVAM" : "PREMIUM'UM YOK, ORTAK BAĞLANTIYLA DEVAM"}
            </button>
          ) : (
            <button class="btn sm" disabled={busy} onClick={async () => (await confirmSwitch()) && (setSetting("sharedByChoice", true), run(sharedApi, "ORTAK BAĞLANTIYA DÖNÜLDÜ"))}>
              ORTAK BAĞLANTIYI KULLAN
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function SpotifyAppStep({ status, onChange }: { status: AuthStatus | null; onChange: (s: AuthStatus) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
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
  // Kendi API'n: Client ID önceki adımda (ya da Ayarlar > Spotify API'de) girildi, burada yalnız giriş.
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
  if (!status?.client_id)
    return (
      <div class="step-body">
        <p class="lead">Önce Spotify API adımında kendi Client ID'ni gir.</p>
      </div>
    );
  return (
    <div class="step-body">
      <p class="lead">Tarayıcında Spotify'ın giriş sayfası açılacak (kendi API'nle: {status.client_id.slice(0, 6)}…). Giriş yapıp "Kabul et"e bas, sonra buraya dön.</p>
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
      {status.logged_in ? <div class="ok-line">✓ SPOTIFY HESABINA BAĞLANDI (KENDİ API'N)</div> : null}
      {err ? <div class="err-line">{err}</div> : null}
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
  const sharedOk = useStore(settings, (x) => x.sharedByChoice);
  useEffect(() => {
    invoke<AuthStatus>("auth_status").then(setAuth).catch(() => {});
    invoke<SoloistStatus>("soloist_status").then(setSol).catch(() => {});
  }, []);
  const finish = () => {
    setSetting("setupDone", true);
    setSetting("ownApiAsked", true); // API adımı kurulumda soruldu
    go({ page: "home" });
  };
  const steps = ["HOŞ GELDİN", "SPOTIFY API", "SPOTIFY GİRİŞİ", "SES MOTORU", "EŞLEŞTİRME"];
  const last = steps.length - 1;
  const canNext = step === 0 || (step === 1 && (ownApi(auth) || (!!auth?.builtin && sharedOk))) || (step === 2 && auth?.logged_in) || (step === 3 && (ls || (sol?.installed && sol?.has_key))) || step === last;
  return (
    <div class="setup">
      <div class="setup-card panel">
        <div class="setup-brand">
          <span class="brand-word big">NAPHIAN</span>
          <span class="lcd">KURULUM {step + 1}/{steps.length}</span>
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
              <li>5 dakika: kendi Spotify API'ni (Client ID) açacağız, istek sınırın sana ait olsun{auth?.builtin ? " (Premium yoksa ortak bağlantıyla da geçebilirsin)" : ""}</li>
              {ls || sol?.builtin_key ? null : <li>Bir Soloist anahtarı oluşturacağız</li>}
              <li>İlk seferde telefonundaki Spotify'dan cihaz olarak "Naphian"ı seçmen gerekecek</li>
            </ul>
            <p class="note">Naphian'ın Spotify ile resmi bir bağı yoktur. Kitaplık ve arama için Spotify Web API'sini, ses için açık kaynak librespot motorunu (ya da istersen Spotify'ın resmi Soloist motorunu) kullanır.</p>
          </div>
        ) : null}
        {step === 1 ? <OwnApiStep status={auth} onChange={setAuth} /> : null}
        {step === 2 ? <SpotifyAppStep status={auth} onChange={setAuth} /> : null}
        {step === 3 ? <EngineStep status={sol} onChange={setSol} /> : null}
        {step === 4 ? <PairStep /> : null}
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
          {step < last ? (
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
