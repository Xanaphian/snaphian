// Çark görünümünde ilk açılış kurulumu: aynı beş adım (hoş geldin → Spotify API → Spotify
// girişi → ses motoru → eşleştirme), ama MP3 çaların ekranında ve çarkla sürülür.
// Çevir / ↑↓: satır seç · Orta tuş / Enter: seç · MENÜ / Esc: önceki adım · ⏭: sonraki adım.
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import { useStore } from "../lib/store";
import { settings, setSetting } from "../lib/settings";
import { ensureSoloist, loginBrowser, soloist, soloistErrorText } from "../lib/soloist";
import { invoke, isTauri, listen, openUrl } from "../lib/tauri";
import { go, toast, ui } from "../lib/ui";
import { loadLibrary } from "../lib/library";
import { applySkinToPage, skinRackVars, skinVars } from "../lib/wheelSkin";
import { dragWindow, startClickThrough } from "../lib/clickThrough";
import { DEV_CREATE_URL, DEFAULT_REDIRECT, authErrorText, clientIdFromClipboard, looksLikeClientId, ownApi, sharedApi, switchApi, type AuthStatus, type SoloistStatus } from "./Setup";
import { clearApiCache, resetRateLimit } from "../lib/spotify";

const STEP_DEG = 22;
const LAST = 4;

interface Row {
  key: string;
  label: string;
  value?: string;
  icon?: string;
  more?: boolean;
  dim?: boolean;
  run?: () => void;
}

export function WheelSetup() {
  const skin = useStore(settings, (s) => ({ finish: s.wheelFinish ?? "alu", color: s.wheelColor ?? "gumus" }));
  const zoom = useStore(settings, (s) => s.wheelScale ?? 1);
  const engine = useStore(settings, (s) => s.engine);
  const sharedOk = useStore(settings, (s) => s.sharedByChoice);
  const deviceName = useStore(settings, (s) => s.deviceName);
  const so = useStore(soloist, (x) => ({ phase: x.phase, error: x.error, loggedIn: x.loggedIn }));
  const ls = engine === "librespot";

  const [step, setStep] = useState(0);
  const [cur, setCur] = useState(0);
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [sol, setSol] = useState<SoloistStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ received: number; total: number | null } | null>(null);
  /** ekranda açık yazı alanı: Client ID, Soloist anahtarı ya da cihaz adı */
  const [field, setField] = useState<null | "cid" | "key" | "name">(null);
  const [text, setText] = useState("");
  const [angle, setAngle] = useState(0);
  const [press, setPress] = useState<string | null>(null);

  useEffect(() => {
    invoke<AuthStatus>("auth_status").then(setAuth).catch(() => {});
    invoke<SoloistStatus>("soloist_status").then(setSol).catch(() => {});
    let un: (() => void) | undefined;
    let dead = false;
    listen<{ received: number; total: number | null }>("soloist-download", setProgress).then((u) => (dead ? u() : (un = u)));
    return () => {
      dead = true;
      un?.();
    };
  }, []);

  // Çark görünümüyle aynı pencere: saydam zemin, yalnız cihaz görünür, boş yere tıklama arkaya geçer.
  useEffect(() => applySkinToPage(skin.finish, skin.color), [skin.finish, skin.color]);
  useEffect(() => {
    document.documentElement.classList.add("wheel-mode");
    isTauri && invoke("window_bare", { bare: true }).catch(() => {});
    const stopThrough = startClickThrough();
    return () => {
      stopThrough();
      document.documentElement.classList.remove("wheel-mode");
      isTauri && invoke("window_bare", { bare: false }).catch(() => {});
    };
  }, []);

  // ---- İşler (klasik kurulumdakiyle aynı komutlar) ----
  /** Spotify bağlantısını değiştir (kendi Client ID'n ya da ortak bağlantı). */
  const setApi = async (f: () => Promise<AuthStatus>) => {
    setBusy("api");
    setErr(null);
    try {
      const st = await f();
      if (st.client_id !== auth?.client_id) (resetRateLimit(), clearApiCache());
      setAuth(st);
      setField(null);
      toast(ownApi(st) ? "KENDİ API'N KAYDEDİLDİ" : "ORTAK BAĞLANTI SEÇİLDİ", "ok");
    } catch (e) {
      setErr(authErrorText(e));
    }
    setBusy(null);
  };
  const login = async () => {
    setBusy("login");
    setErr(null);
    try {
      setAuth(await invoke<AuthStatus>("auth_login"));
      toast("SPOTIFY GİRİŞİ TAMAM", "ok");
      loadLibrary(true);
    } catch (e) {
      setErr(authErrorText(e));
    }
    setBusy(null);
  };
  const install = async () => {
    setBusy("install");
    setErr(null);
    try {
      setSol(await invoke<SoloistStatus>("soloist_install"));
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
      setSol(await invoke<SoloistStatus>("soloist_set_key", { key: text.trim() }));
      setField(null);
      setText("");
      toast("ANAHTAR KAYDEDİLDİ", "ok");
    } catch (e) {
      setErr(String(e).startsWith("soloist_key_is_client_id") ? "BU BİR CLIENT ID. BURAYA SOLOIST API ANAHTARI GEREKİYOR." : "ANAHTAR GEÇERSİZ GÖRÜNÜYOR");
    }
    setBusy(null);
  };
  const startEngine = async () => {
    setBusy("pair");
    try {
      await ensureSoloist();
    } catch {}
    setBusy(null);
  };
  const finish = () => {
    setSetting("setupDone", true);
    setSetting("ownApiAsked", true); // API adımı kurulumda soruldu
    go({ page: "home" });
  };

  const canNext = step === 0 || (step === 1 && (ownApi(auth) || (!!auth?.builtin && sharedOk))) || (step === 2 && !!auth?.logged_in) || (step === 3 && (ls || (!!sol?.installed && !!sol?.has_key))) || step === LAST;
  const goStep = (n: number) => {
    if (n < 0 || n > LAST) return;
    setStep(n);
    setCur(0);
    setErr(null);
    setField(null);
  };
  const next = () => (step < LAST ? canNext && goStep(step + 1) : finish());
  const prev = () => (field ? setField(null) : goStep(step - 1));
  const openField = (f: "cid" | "key" | "name", v = "") => {
    setText(v);
    setField(f);
  };

  // ---- Adımlar: başlık, kısa açıklama, satırlar ----
  const pct = progress?.total ? Math.round((progress.received / progress.total) * 100) : null;
  let title = "";
  let lead: string = "";
  let rows: Row[] = [];
  const nextRow = (label = "Devam"): Row => ({ key: "next", label, more: true, dim: !canNext, run: next });

  if (step === 0) {
    title = "Hoş geldin";
    lead = "Spotify hesabınla çalışan cep müzik çaların. Bilgisayardaki şarkıları da kaset olarak çalar.";
    rows = [
      { key: "start", label: "Kuruluma başla", icon: "play", more: true, run: next },
      { key: "tapes", label: "Şimdilik sadece kasetler", icon: "disc", run: finish },
      { key: "classic", label: "Normal görünümle kur", icon: "panel", run: () => setSetting("wheelMode", false) },
    ];
  } else if (step === 1) {
    title = "Spotify API";
    lead =
      field === "cid"
        ? "Developers'taki uygulamanın Client ID'sini yaz."
        : ownApi(auth)
          ? `Kendi API'n bağlı (${auth!.client_id!.slice(0, 6)}…). İstek sınırın yalnız sana ait.`
          : "Kendi API'nle istek sınırın sana ait olur. Premium gerekir, 5 dk sürer: 1) Developers'ta Create app 2) Redirect URI'yi ekle 3) Web API'yi seç, Save 4) Client ID'yi kopyala.";
    rows = [];
    if (field === "cid")
      rows.push({ key: "savecid", label: "Kaydet", icon: "check", dim: !looksLikeClientId(text), run: () => looksLikeClientId(text) && setApi(() => invoke<AuthStatus>("auth_set_client_id", { clientId: text.trim() })) });
    else
      rows.push(
        { key: "dev", label: "1. Developers sayfası ↗", icon: "external", run: () => openUrl(DEV_CREATE_URL) },
        {
          key: "uri",
          label: "2. Redirect URI'yi kopyala",
          icon: "pin",
          run: () => navigator.clipboard.writeText(auth?.redirect_uri ?? DEFAULT_REDIRECT).then(() => toast("KOPYALANDI: " + (auth?.redirect_uri ?? DEFAULT_REDIRECT), "ok")),
        },
        { key: "paste", label: "3. Client ID'yi yapıştır", icon: "check", value: ownApi(auth) ? "✓" : undefined, run: () => setApi(clientIdFromClipboard).catch(() => {}) },
        { key: "cid", label: "Client ID'yi elle yaz", icon: "settings", run: () => openField("cid", ownApi(auth) ? auth!.client_id! : "") },
      );
    if ((auth?.api_slots ?? 0) > 0 && field !== "cid")
      rows.push({ key: "shared", label: "Premium yok: ortak bağlantı", icon: "disc", value: auth?.builtin && sharedOk ? "✓" : undefined, run: () => (setSetting("sharedByChoice", true), !auth?.builtin && setApi(sharedApi)) });
    rows.push(nextRow());
  } else if (step === 2) {
    title = "Spotify girişi";
    lead = !auth?.client_id
      ? "Önce bir önceki adımda Spotify API'ni bağla."
      : auth.logged_in
        ? "Spotify hesabına bağlandın."
        : "Tarayıcıda Spotify'ın giriş sayfası açılır. Giriş yap, Kabul et'e bas, buraya dön.";
    rows = [];
    if (busy === "login") rows.push({ key: "wait", label: "Tarayıcıda onay bekleniyor…", icon: "external" }, { key: "cancel", label: "Vazgeç", run: () => invoke("auth_cancel") });
    else if (auth?.client_id)
      rows.push({ key: "login", label: auth?.logged_in ? "Tekrar giriş yap" : "Spotify ile giriş yap", icon: "power", value: auth?.logged_in ? "✓" : undefined, run: login });
    // İki gömülü kayıt varsa: hesap hangi listedeyse girişte kendiliğinden o seçilir, elle de değişir.
    if (auth?.builtin && (auth.api_slots ?? 1) > 1 && busy !== "login")
      rows.push({
        key: "api",
        label: "Ortak bağlantı",
        icon: "settings",
        value: `${auth.api_slot}. API`,
        run: () => switchApi(auth).then(setAuth, (e) => setErr(authErrorText(e))),
      });
    rows.push(nextRow());
  } else if (step === 3) {
    title = "Ses motoru";
    lead = ls
      ? "Librespot Naphian'ın içinde çalışır, indirme gerekmez. Bazı hesaplarda çalmazsa Soloist'e geçer."
      : sol?.installed
        ? "Spotify'ın resmi motoru Soloist kurulu."
        : "Müziği Spotify'ın resmi motoru Soloist çalar. Onayınla Spotify'ın sunucusundan indirilir.";
    rows = [];
    if (!ls) {
      rows.push({
        key: "install",
        label: busy === "install" ? (pct !== null ? `İndiriliyor %${pct}` : "İndiriliyor…") : sol?.installed ? "Yeniden indir" : "İndir ve kur",
        icon: "plus",
        value: sol?.installed && busy !== "install" ? "✓" : undefined,
        dim: !!busy || sol?.supported === false,
        run: () => !busy && sol?.supported !== false && install(),
      });
      if (!sol?.builtin_key) {
        if (field === "key") rows.push({ key: "savekey", label: "Anahtarı kaydet", icon: "check", dim: text.trim().length < 8, run: () => text.trim().length >= 8 && saveKey() });
        else
          rows.push(
            { key: "key", label: "Soloist anahtarı", icon: "settings", value: sol?.has_key ? "✓" : "gir", run: () => openField("key") },
            { key: "keypage", label: "Anahtar sayfası ↗", icon: "external", run: () => openUrl(sol?.key_page ?? "https://developer.spotify.com/dashboard/soloist") },
          );
      }
    }
    rows.push({ key: "engine", label: "Motor", icon: "disc", value: ls ? "Librespot" : "Soloist", run: () => setSetting("engine", ls ? "soloist" : "librespot") });
    rows.push(nextRow());
    if (sol?.supported === false && !ls) lead = "Soloist bu sistemde çalışmıyor. Motoru Librespot yap.";
  } else {
    title = "Eşleştirme";
    lead =
      so.phase === "waiting_pair"
        ? `Telefonunda Spotify'ı aç, cihazlar düğmesine bas, "${deviceName || "Naphian"}"ı seç ve bir şarkı başlat.`
        : so.loggedIn
          ? "Eşleşti. Bundan sonra kendiliğinden bağlanır."
          : "Bir kereye mahsus: ses motorunu başlat, sonra telefonundaki Spotify'dan bu cihazı seç.";
    rows = [];
    if (field === "name") rows.push({ key: "savename", label: "Adı kaydet", icon: "check", run: () => (setSetting("deviceName", text.trim() || "Naphian"), setField(null)) });
    rows.push({
      key: "pair",
      label: so.loggedIn ? "Eşleşti" : so.phase === "starting" ? "Başlıyor…" : so.phase === "waiting_pair" ? "Telefondan seçmen bekleniyor…" : "Ses motorunu başlat",
      icon: "volume",
      value: so.loggedIn ? "✓" : undefined,
      dim: !!busy || so.phase === "starting" || so.loggedIn,
      run: () => !busy && so.phase !== "starting" && !so.loggedIn && startEngine(),
    });
    if (field !== "name" && !so.loggedIn && so.phase !== "waiting_pair" && so.phase !== "starting")
      rows.push({ key: "name", label: "Cihaz adı", icon: "tape", value: deviceName || "Naphian", run: () => openField("name", deviceName) });
    if (ls && so.phase === "waiting_pair") rows.push({ key: "web", label: "Tarayıcıyla giriş yap", icon: "external", run: () => loginBrowser() });
    rows.push({ key: "done", label: so.loggedIn ? "Başla" : "Sonra eşleştir, başla", more: true, run: finish });
  }
  if (step === LAST && so.phase === "error" && so.error && !err) lead = soloistErrorText(so.error);

  const sel = Math.min(cur, rows.length - 1);
  // satır sayısı değişince seçim taşmasın
  useEffect(() => {
    if (cur > rows.length - 1) setCur(Math.max(0, rows.length - 1));
  }, [rows.length]);
  // adımın işi bitince (giriş yapıldı, motor kuruldu, eşleşti) imleç "Devam"a gelsin
  const doneNow = step === LAST ? so.loggedIn : step === 1 ? ownApi(auth) : step > 0 && canNext;
  useEffect(() => {
    if (!doneNow) return;
    const i = rows.findIndex((r) => r.key === "next" || r.key === "done");
    if (i >= 0) setCur(i);
  }, [doneNow, step]);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(".wl-row.on")?.scrollIntoView({ block: "nearest" });
  }, [sel, step]);

  // ---- Çark ----
  const live = useRef({ rows, sel, next, prev });
  live.current = { rows, sel, next, prev };
  const move = (dir: number) => {
    const n = live.current.rows.length;
    setCur((c) => Math.max(0, Math.min(n - 1, Math.min(c, n - 1) + dir)));
  };
  const select = () => {
    const r = live.current.rows[live.current.sel];
    r?.run?.();
  };
  const flash = (z: string) => {
    setPress(z);
    setTimeout(() => setPress((p) => (p === z ? null : p)), 160);
  };
  const wheelRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ last: number; acc: number; moved: boolean; zone: string } | null>(null);
  const angAt = (e: PointerEvent) => {
    const r = wheelRef.current!.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
  };
  const quadAt = (a: number) => (a >= -135 && a < -45 ? "menu" : a >= -45 && a < 45 ? "next" : a >= 45 && a < 135 ? "play" : "prev");
  const onDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest(".wh-center")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const a = angAt(e);
    drag.current = { last: a, acc: 0, moved: false, zone: quadAt(a) };
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const a = angAt(e);
    let delta = a - d.last;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    d.last = a;
    d.acc += delta;
    setAngle((x) => x + delta);
    while (Math.abs(d.acc) >= STEP_DEG) {
      d.moved = true;
      const dir = Math.sign(d.acc);
      d.acc -= dir * STEP_DEG;
      move(dir);
    }
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    flash(d.zone);
    if (d.zone === "menu" || d.zone === "prev") live.current.prev();
    else if (d.zone === "next") live.current.next();
    else select();
  };
  const wheelAcc = useRef(0);
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    wheelAcc.current += e.deltaY;
    setAngle((x) => x + e.deltaY / 6);
    while (Math.abs(wheelAcc.current) >= 50) {
      const dir = Math.sign(wheelAcc.current);
      wheelAcc.current -= dir * 50;
      move(dir);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).tagName === "INPUT";
      const u = ui.get();
      if (u.dialog || u.quick || u.menu || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        move(1);
        setAngle((x) => x + STEP_DEG);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        move(-1);
        setAngle((x) => x - STEP_DEG);
      } else if (e.key === "Enter" && !typing) {
        // yazı alanındaki Enter'ı alanın kendi formu karşılar (iki kez çalışmasın)
        e.preventDefault();
        flash("center");
        select();
      } else if (e.key === "Escape" || (e.key === "Backspace" && !typing)) {
        e.preventDefault();
        flash("menu");
        live.current.prev();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const placeholder = field === "cid" ? "Client ID (32 karakter)" : field === "key" ? "Soloist API anahtarı" : "Cihaz adı";

  return (
    <div class={`wheel-app wsu-app ${skin.finish !== "plain" ? `skinned fin-${skin.finish}` : ""}`} style={{ ...skinRackVars(skin.finish, skin.color), ...skinVars(skin.finish, skin.color) }}>
      <header class="wh-top" data-tauri-drag-region>
        <span class="wh-top-sp" data-tauri-drag-region />
      </header>
      <div class="wh-stage" style={{ zoom: String(zoom) }}>
        <div class="wh-rig">
          <div
            class={`wh-device ${skin.finish !== "plain" ? `skin sk-${skin.finish}` : ""}`}
            style={skinVars(skin.finish, skin.color)}
            onPointerDown={(e) => (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains("wh-grab")) && dragWindow(e)}
          >
            <span class="wh-grab" title="Tutup sürükle: pencereyi taşı" />
            <span class="wh-led" data-on={busy ? "1" : "0"} />
            <div class="wh-screen wsu-screen">
              <div class="wsu-bar">
                <span class="wsu-brand">NAPHIAN</span>
                <span class="wsu-dots" aria-label={`Kurulum ${step + 1}/${LAST + 1}`}>
                  {[0, 1, 2, 3, 4].map((i) => (
                    <span key={i} role="button" class={`wsu-dot ${i === step ? "on" : i < step ? "done" : ""}`} onClick={() => (i <= step || (i === step + 1 && canNext)) && goStep(i)} title={`Adım ${i + 1}`} />
                  ))}
                </span>
                <span class="wsu-count">{step + 1}/{LAST + 1}</span>
              </div>
              <div class="wh-title">{title}</div>
              {step === 0 ? (
                <div class="wsu-hero">
                  <Icon name="disc" size={30} class={busy ? "spin" : ""} />
                </div>
              ) : null}
              <div class={`wsu-lead ${err ? "err" : ""}`}>{err ?? lead}</div>
              {busy === "install" && pct !== null ? (
                <div class="wsu-prog">
                  <i style={{ width: `${pct}%` }} />
                </div>
              ) : null}
              {field ? (
                <form
                  class="wsu-field"
                  onSubmit={(e) => {
                    e.preventDefault();
                    select();
                  }}
                >
                  <input
                    autoFocus
                    class="mono"
                    type={(field === "key" ? "password" : "text") as "text"}
                    placeholder={placeholder}
                    value={text}
                    maxLength={field === "name" ? 40 : 200}
                    spellcheck={false}
                    onInput={(e) => setText((e.target as HTMLInputElement).value)}
                  />
                </form>
              ) : null}
              <div class="wl" ref={listRef}>
                {rows.map((r, i) => (
                  <button
                    key={r.key}
                    class={`wl-row ${i === sel ? "on" : ""} ${r.dim ? "dim" : ""}`}
                    onMouseEnter={() => setCur(i)}
                    onClick={() => {
                      setCur(i);
                      r.run?.();
                    }}
                  >
                    {r.icon ? (
                      <span class="wl-ic">
                        <Icon name={r.icon} size={14} />
                      </span>
                    ) : null}
                    <span class="tt">
                      <span class="t-name">{r.label}</span>
                    </span>
                    {r.value ? <span class="wl-val">{r.value}</span> : null}
                    {r.more ? <span class="wl-more">›</span> : null}
                  </button>
                ))}
              </div>
            </div>

            <div class="wh-wheel" ref={wheelRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => (drag.current = null)} onWheel={onWheel} title="Çevir: seç · Ortası: tamam · MENÜ: geri">
              <div class="wh-ring" style={{ "--a": `${angle}deg` }}>
                <span class="wh-grip" />
              </div>
              <button class={`wh-z z-menu ${press === "menu" ? "p" : ""}`} data-z="menu" title="Önceki adım">
                MENÜ
              </button>
              <button class={`wh-z z-prev ${press === "prev" ? "p" : ""}`} data-z="prev" title="Önceki adım">
                <Icon name="prev" size={17} />
              </button>
              <button class={`wh-z z-next ${press === "next" ? "p" : ""} ${canNext ? "" : "dim"}`} data-z="next" title="Sonraki adım">
                <Icon name="next" size={17} />
              </button>
              <button class={`wh-z z-play ${press === "play" ? "p" : ""}`} data-z="play" title="Seç">
                <Icon name="play" size={13} />
                <Icon name="pause" size={13} />
              </button>
              <button
                class={`wh-center ${press === "center" ? "p" : ""}`}
                onClick={() => {
                  flash("center");
                  select();
                }}
                title="Seç"
              />
            </div>
            <div class="wsu-hint">Çevir: seç · Orta tuş: tamam · Menü: geri</div>
          </div>
        </div>
      </div>
    </div>
  );
}
