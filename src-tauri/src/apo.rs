//! Equalizer APO köprüsü (yalnız Windows, isteğe bağlı).
//!
//! Spotify sesi Soloist'ten doğrudan Windows ses aygıtına gider; Naphian bu sese
//! erişemez. Kullanıcı ücretsiz Equalizer APO'yu kurmuşsa ve ayarı açmışsa,
//! seçili efektin EQ kısmını APO'nun ayar klasörüne `naphian.txt` olarak yazarız.
//! APO bu süzgeçleri ses kartı sürücüsü düzeyinde uygular (sesi yakalamaz, kaydetmez).
//! Bu yüzden bilgisayarın tüm sesini etkiler. Kapatınca ya da uygulama
//! kapanınca dosya boşaltılır ve config.txt'teki satırımız silinir.

use serde::Serialize;
use std::path::PathBuf;

const OUR_FILE: &str = "naphian.txt";
const INCLUDE: &str = "Include: naphian.txt";
pub const DOWNLOAD_PAGE: &str = "https://sourceforge.net/projects/equalizerapo/";
/// Resmi kurulum dosyası (Equalizer APO 1.4.2, GPL). Naphian bunu kendisi dağıtmaz;
/// kullanıcı "Kur"a basınca resmi SourceForge sunucusundan indirilir ve özeti doğrulanır.
const INSTALLER_URL: &str = "https://downloads.sourceforge.net/project/equalizerapo/1.4.2/EqualizerAPO-x64-1.4.2.exe";
const INSTALLER_SHA256: &str = "7403be7427bbe1936a40dded082829b6e217fc4f5990fee5cba501f0ae055afa";

#[derive(Serialize, Clone)]
pub struct ApoStatus {
    pub supported: bool,
    pub installed: bool,
    pub cable: bool,
    pub config_dir: Option<String>,
    pub download_page: &'static str,
}

#[cfg(windows)]
fn registry_config_dir() -> Option<PathBuf> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let out = std::process::Command::new("reg")
        .args(["query", r"HKLM\SOFTWARE\EqualizerAPO", "/v", "ConfigPath"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    for line in text.lines() {
        if let Some(i) = line.find("REG_SZ") {
            let p = line[i + 6..].trim();
            if !p.is_empty() {
                return Some(PathBuf::from(p));
            }
        }
    }
    None
}

#[cfg(not(windows))]
fn registry_config_dir() -> Option<PathBuf> {
    None
}

fn config_dir() -> Option<PathBuf> {
    if !cfg!(windows) {
        return None;
    }
    let mut cands: Vec<PathBuf> = registry_config_dir().into_iter().collect();
    for var in ["ProgramW6432", "ProgramFiles"] {
        if let Ok(pf) = std::env::var(var) {
            cands.push(PathBuf::from(pf).join("EqualizerAPO").join("config"));
        }
    }
    cands.into_iter().find(|d| d.join("config.txt").is_file())
}

pub fn status() -> ApoStatus {
    let dir = config_dir();
    ApoStatus {
        supported: cfg!(windows),
        installed: dir.is_some(),
        cable: cable_installed(),
        config_dir: dir.map(|d| d.display().to_string()),
        download_page: DOWNLOAD_PAGE,
    }
}

fn read_text(p: &PathBuf) -> String {
    std::fs::read(p).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default()
}

/// `text` doluysa yazar ve config.txt'e Include satırını ekler; boşsa temizler.
pub fn apply(text: Option<&str>) -> Result<(), String> {
    let Some(dir) = config_dir() else {
        return if text.is_some() { Err("Equalizer APO bulunamadı".into()) } else { Ok(()) };
    };
    let ours = dir.join(OUR_FILE);
    let main = dir.join("config.txt");
    let cfg = read_text(&main);
    let has = cfg.lines().any(|l| l.trim().eq_ignore_ascii_case(INCLUDE));
    let perm = |e: std::io::Error| {
        if e.kind() == std::io::ErrorKind::PermissionDenied {
            "Equalizer APO klasörüne yazma izni yok".to_string()
        } else {
            e.to_string()
        }
    };
    match text {
        Some(t) => {
            std::fs::write(&ours, t).map_err(perm)?;
            if !has {
                let mut s = cfg.clone();
                if !s.is_empty() && !s.ends_with('\n') {
                    s.push_str("\r\n");
                }
                s.push_str("# Naphian: Spotify efekti (Naphian kapatınca kendiliğinden silinir)\r\n");
                s.push_str(INCLUDE);
                s.push_str("\r\n");
                std::fs::write(&main, s).map_err(perm)?;
            }
        }
        None => {
            if ours.exists() {
                std::fs::write(&ours, "").map_err(perm)?;
            }
            if has {
                let kept: Vec<&str> = cfg
                    .lines()
                    .filter(|l| {
                        let t = l.trim();
                        !t.eq_ignore_ascii_case(INCLUDE) && !t.starts_with("# Naphian:")
                    })
                    .collect();
                let mut s = kept.join("\r\n");
                if !s.is_empty() {
                    s.push_str("\r\n");
                }
                std::fs::write(&main, s).map_err(perm)?;
            }
        }
    }
    Ok(())
}

#[derive(Serialize, Clone)]
struct Progress {
    received: u64,
    total: Option<u64>,
}

/// Resmi kurulumu indirir, SHA-256 ile doğrular ve başlatır. Windows yönetici onayı
/// (UAC) ister; kurulumun sonunda açılan pencerede kullanıcı hoparlörünü seçer.
pub async fn install(app: &tauri::AppHandle) -> Result<(), String> {
    use futures_util::StreamExt;
    use sha2::{Digest, Sha256};
    use tauri::Emitter;
    use tauri_plugin_opener::OpenerExt;
    if !cfg!(windows) {
        return Err("yalnız Windows".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client.get(INSTALLER_URL).send().await.map_err(|e| format!("indirilemedi: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("indirilemedi: http {}", resp.status()));
    }
    let total = resp.content_length();
    let mut bytes: Vec<u8> = Vec::with_capacity(total.unwrap_or(12_000_000) as usize);
    let mut stream = resp.bytes_stream();
    let mut last = 0u64;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("indirilemedi: {e}"))?;
        bytes.extend_from_slice(&chunk);
        let received = bytes.len() as u64;
        if received - last > 256 * 1024 {
            last = received;
            let _ = app.emit("apo-download", Progress { received, total });
        }
    }
    let _ = app.emit("apo-download", Progress { received: bytes.len() as u64, total });
    let hash: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    if hash != INSTALLER_SHA256 {
        return Err("indirilen dosya doğrulanamadı".into());
    }
    let path = std::env::temp_dir().join("EqualizerAPO-x64-1.4.2.exe");
    std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    // Kurulum yönetici ister; ShellExecute ile açılınca Windows onay penceresini gösterir.
    app.opener()
        .open_path(path.display().to_string(), None::<&str>)
        .map_err(|e| format!("kurulum başlatılamadı: {e}"))?;
    Ok(())
}

/// Naphian kurulumunda "Equalizer APO da kurulsun mu?" sorusuna Evet denmişse
/// kurulum programı HKCU\Software\Naphian\ApoInstall=1 bırakır. Bir kez okunup silinir.
pub fn take_pending_install() -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let out = std::process::Command::new("reg")
            .args(["query", r"HKCU\Software\Naphian", "/v", "ApoInstall"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        let pending = out
            .map(|o| String::from_utf8_lossy(&o.stdout).lines().any(|l| l.contains("ApoInstall") && l.trim_end().ends_with('1')))
            .unwrap_or(false);
        if pending {
            let _ = std::process::Command::new("reg")
                .args(["delete", r"HKCU\Software\Naphian", "/v", "ApoInstall", "/f"])
                .creation_flags(CREATE_NO_WINDOW)
                .status();
        }
        pending
    }
    #[cfg(not(windows))]
    {
        false
    }
}

// ---- Sanal kablo (VB-CABLE): efekt yalnız müzikte, Discord temiz ----
//
// Windows bütün uygulamaların sesini birleştirdiği için APO, Spotify ile Discord'u
// ayıramaz. Çözüm: Spotify'ın çalıcısı (soloist.exe) Windows'un uygulama başına çıkış
// ayarıyla sanal kabloya gider, APO yalnız o kabloda çalışır (`Device: CABLE Input`),
// kablonun sesi "Bu aygıtı dinle" ile hoparlöre verilir. Discord hoparlörde temiz kalır.
// VB-CABLE, VB-Audio'nun bağış destekli (donationware) ücretsiz sürücüsüdür (vb-cable.com).

const CABLE_URLS: [&str; 2] = [
    "https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack46.zip",
    "https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack43.zip",
];

/// Sanal kablonun çıkış ucu ("CABLE Input") Windows'ta var mı?
pub fn cable_installed() -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let out = std::process::Command::new("reg")
            .args([
                "query",
                r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render",
                "/s",
                "/f",
                "CABLE Input",
                "/d",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        out.map(|o| String::from_utf8_lossy(&o.stdout).contains("CABLE Input")).unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        false
    }
}

#[cfg(windows)]
fn signature_ok(path: &std::path::Path) -> bool {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let p = path.display().to_string().replace('\'', "''");
    let script = format!("$s = Get-AuthenticodeSignature -LiteralPath '{p}'; \"$($s.Status)|$($s.SignerCertificate.Subject)\"");
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let Ok(o) = out else { return false };
    let t = String::from_utf8_lossy(&o.stdout).to_lowercase();
    t.starts_with("valid|") && (t.contains("vb-audio") || t.contains("burel"))
}

/// VB-CABLE'ı resmi sunucudan indirir, açar, kurulum programının imzasını doğrular
/// ve başlatır (Windows yönetici onayı ister; kullanıcı "Install Driver"a basar).
pub async fn install_cable(app: &tauri::AppHandle) -> Result<(), String> {
    use std::io::Read;
    use tauri::Emitter;
    use tauri_plugin_opener::OpenerExt;
    if !cfg!(windows) {
        return Err("yalnız Windows".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .build()
        .map_err(|e| e.to_string())?;
    let mut bytes = None;
    let mut last_err = String::new();
    for url in CABLE_URLS {
        match client.get(url).send().await {
            Ok(r) if r.status().is_success() => match r.bytes().await {
                Ok(b) => {
                    bytes = Some(b);
                    break;
                }
                Err(e) => last_err = e.to_string(),
            },
            Ok(r) => last_err = format!("http {}", r.status()),
            Err(e) => last_err = e.to_string(),
        }
    }
    let bytes = bytes.ok_or(format!("indirilemedi: {last_err}"))?;
    let _ = app.emit("cable-download", true);
    let dir = std::env::temp_dir().join("naphian-vbcable");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(&bytes[..])).map_err(|e| format!("arşiv açılamadı: {e}"))?;
    let mut setup = None;
    for i in 0..zip.len() {
        let mut f = zip.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel) = f.enclosed_name() else { continue };
        let dest = dir.join(rel);
        if f.is_dir() {
            let _ = std::fs::create_dir_all(&dest);
            continue;
        }
        if let Some(parent) = dest.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let mut buf = Vec::new();
        f.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        std::fs::write(&dest, buf).map_err(|e| e.to_string())?;
        let name = dest.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
        if name.ends_with(".exe") && name.contains("setup") && name.contains("x64") {
            setup = Some(dest);
        }
    }
    let setup = setup.ok_or("kurulum programı bulunamadı")?;
    #[cfg(windows)]
    if !signature_ok(&setup) {
        return Err("kurulum programının imzası doğrulanamadı".into());
    }
    app.opener()
        .open_path(setup.display().to_string(), None::<&str>)
        .map_err(|e| format!("kurulum başlatılamadı: {e}"))?;
    Ok(())
}

/// Equalizer APO'nun cihaz seçme penceresini açar (yönetici onayı ister).
pub fn open_configurator(app: &tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let dir = config_dir().ok_or("Equalizer APO bulunamadı")?;
    // APO 1.4'ten beri aygıt listesi DeviceSelector.exe; eski sürümlerde Configurator.exe.
    let root = dir.parent().ok_or("Equalizer APO klasörü bulunamadı")?;
    let exe = ["DeviceSelector.exe", "Configurator.exe"]
        .iter()
        .map(|n| root.join(n))
        .find(|p| p.is_file())
        .ok_or("Equalizer APO'nun aygıt seçici programı bulunamadı")?;
    app.opener().open_path(exe.display().to_string(), None::<&str>).map_err(|e| e.to_string())
}

/// Windows ayar pencerelerini açar: uygulama başına ses çıkışı ya da Kayıt aygıtları.
pub fn open_windows_panel(which: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let r = match which {
            "apps-volume" => std::process::Command::new("cmd")
                .args(["/C", "start", "", "ms-settings:apps-volume"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn(),
            "recording" => std::process::Command::new("control").args(["mmsys.cpl,,1"]).spawn(),
            _ => return Err("bilinmeyen pencere".into()),
        };
        r.map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = which;
        Err("yalnız Windows".into())
    }
}

// ---- Otomatik yönlendirme: Soloist → CABLE Input, CABLE Output → hoparlör ----
//
// Windows'un kendi "Uygulama ses seçenekleri" ve "Bu aygıtı dinle" ayarlarını,
// EarTrumpet ve SoundVolumeView'un da kullandığı Windows ses ilkesi arayüzleriyle
// yapar. Bu arayüzler belgelenmemiştir; Windows sürümüne göre başarısız olabilir,
// o zaman arayüz kullanıcıya elle yapma yolunu gösterir.

/// Kayıt defterinden uç nokta GUID'ini bulur ("Render" ya da "Capture").
/// Aynı adla birden çok kayıt olabilir (eski sürücü kurulumları): etkin olan seçilir.
#[cfg(windows)]
fn find_endpoint(flow: &str, name: &str) -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let root = format!(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\{flow}");
    let out = std::process::Command::new("reg")
        .args(["query", &root, "/s", "/f", name, "/d"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout).into_owned();
    let mut key = String::new();
    let mut found: Vec<String> = Vec::new();
    for line in text.lines() {
        if line.starts_with("HKEY_") {
            key = line.trim().to_string();
        } else if line.contains(name) && key.ends_with(r"\Properties") {
            // ...\Render\{guid}\Properties
            let parts: Vec<&str> = key.split('\\').collect();
            if parts.len() >= 2 {
                let guid = parts[parts.len() - 2];
                if guid.starts_with('{') && !found.iter().any(|g| g == guid) {
                    found.push(guid.to_string());
                }
            }
        }
    }
    found.iter().find(|g| endpoint_active(flow, g)).or(found.first()).cloned()
}

/// Uç nokta etkin mi (DeviceState = 1)?
#[cfg(windows)]
fn endpoint_active(flow: &str, guid: &str) -> bool {
    reg_text(&format!(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\{flow}\{guid}"), Some("DeviceState"))
        .map(|t| t.lines().any(|l| l.contains("DeviceState") && l.trim_end().ends_with("0x1")))
        .unwrap_or(false)
}

#[cfg(windows)]
fn reg_text(key: &str, value: Option<&str>) -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut cmd = std::process::Command::new("reg");
    cmd.args(["query", key]);
    if let Some(v) = value {
        cmd.args(["/v", v]);
    }
    let out = cmd.creation_flags(CREATE_NO_WINDOW).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Equalizer APO bu çıkış aygıtına kurulu mu? (APO'nun kendi Device Selector'ının
/// FxProperties'e yazdığı APO kimliklerine bakar.)
#[cfg(windows)]
fn apo_on_render(guid: &str) -> bool {
    reg_text(&format!(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render\{guid}\FxProperties"), None)
        .map(|t| {
            let t = t.to_ascii_lowercase();
            t.contains("eacd2258-fcac-4ff4-b36d-419e924a6d79") || t.contains("ec1cc9ce-faed-4822-828a-82a81a6f018f")
        })
        .unwrap_or(false)
}

#[cfg(windows)]
fn windows_build() -> u32 {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    std::process::Command::new("reg")
        .args(["query", r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion", "/v", "CurrentBuildNumber"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()
        .and_then(|o| {
            String::from_utf8_lossy(&o.stdout)
                .split_whitespace()
                .last()
                .and_then(|v| v.parse().ok())
        })
        .unwrap_or(0)
}

#[cfg(windows)]
unsafe fn vfn(obj: *mut std::ffi::c_void, idx: usize) -> *const std::ffi::c_void {
    let vtbl = *(obj as *const *const *const std::ffi::c_void);
    *vtbl.add(idx)
}

#[cfg(windows)]
unsafe fn release(obj: *mut std::ffi::c_void) {
    let f: unsafe extern "system" fn(*mut std::ffi::c_void) -> u32 = std::mem::transmute(vfn(obj, 2));
    f(obj);
}

/// Verilen sürecin ses çıkışını bir uç noktaya sabitler (Ayarlar > Uygulama ses seçenekleri).
/// `render_guid` None ise sürecin ayarı varsayılana döner.
#[cfg(windows)]
fn set_app_output(pid: u32, render_guid: Option<&str>) -> Result<(), String> {
    use std::ffi::c_void;
    use windows_core::{GUID, HRESULT, HSTRING};
    windows_link::link!("api-ms-win-core-winrt-l1-1-0.dll" "system" fn RoGetActivationFactory(id: *mut c_void, iid: *const GUID, out: *mut *mut c_void) -> HRESULT);
    windows_link::link!("ole32.dll" "system" fn CoInitializeEx(reserved: *const c_void, coinit: u32) -> HRESULT);
    let iid = if windows_build() >= 21390 {
        GUID::from_u128(0xab3d4648_e242_459f_b02f_541c70306324)
    } else {
        GUID::from_u128(0x2a59116d_6c4f_45e0_a74f_707e3fef9258)
    };
    unsafe {
        let _ = CoInitializeEx(std::ptr::null(), 0); // MTA
        let cls = HSTRING::from("Windows.Media.Internal.AudioPolicyConfig");
        let mut f: *mut c_void = std::ptr::null_mut();
        let hr = RoGetActivationFactory(std::mem::transmute_copy(&cls), &iid, &mut f);
        if hr.is_err() || f.is_null() {
            return Err(format!("ses ilkesi arayüzü yok ({:#x})", hr.0));
        }
        let id = match render_guid {
            Some(g) => HSTRING::from(format!(r"\\?\SWD#MMDEVAPI#{{0.0.0.00000000}}.{g}#{{e6327cad-dcec-4949-ae8a-991e976a79d2}}")),
            None => HSTRING::new(),
        };
        // IInspectable (6) + 19 yöntemden sonra SetPersistedDefaultAudioEndpoint
        type SetFn = unsafe extern "system" fn(*mut c_void, u32, i32, i32, *mut c_void) -> HRESULT;
        let set: SetFn = std::mem::transmute(vfn(f, 25));
        let mut res = Ok(());
        for role in [0, 1] {
            // eRender = 0; eConsole = 0, eMultimedia = 1
            let hr = set(f, pid, 0, role, std::mem::transmute_copy(&id));
            if hr.is_err() {
                res = Err(format!("çıkış ayarlanamadı ({:#x})", hr.0));
            }
        }
        release(f);
        res
    }
}

#[repr(C)]
struct RawPropVariant {
    vt: u16,
    r1: u16,
    r2: u16,
    r3: u16,
    data: [u64; 2],
}

/// "Bu aygıtı dinle": kayıt ucunun sesini varsayılan hoparlöre aktarır.
#[cfg(windows)]
fn set_listen(capture_guid: &str, on: bool) -> Result<(), String> {
    use std::ffi::c_void;
    use windows_core::{GUID, HRESULT, PCWSTR};
    #[repr(C)]
    struct PropKey {
        fmtid: GUID,
        pid: u32,
    }
    windows_link::link!("ole32.dll" "system" fn CoCreateInstance(clsid: *const GUID, outer: *mut c_void, ctx: u32, iid: *const GUID, out: *mut *mut c_void) -> HRESULT);
    windows_link::link!("ole32.dll" "system" fn CoInitializeEx(reserved: *const c_void, coinit: u32) -> HRESULT);
    let clsid = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);
    let iid = GUID::from_u128(0xf8679f50_850a_41cf_9c72_430f290290c8);
    unsafe {
        let _ = CoInitializeEx(std::ptr::null(), 0);
        let mut pc: *mut c_void = std::ptr::null_mut();
        let hr = CoCreateInstance(&clsid, std::ptr::null_mut(), 0x17 /* CLSCTX_ALL */, &iid, &mut pc);
        if hr.is_err() || pc.is_null() {
            return Err(format!("ses ayar arayüzü yok ({:#x})", hr.0));
        }
        let dev: Vec<u16> = format!("{{0.0.1.00000000}}.{capture_guid}").encode_utf16().chain([0]).collect();
        let key = PropKey { fmtid: GUID::from_u128(0x24dbb0fc_9311_4b3d_9cf0_18ff155639d4), pid: 1 };
        // VT_BOOL = 11, VARIANT_TRUE = 0xFFFF
        let val = RawPropVariant { vt: 11, r1: 0, r2: 0, r3: 0, data: [if on { 0xFFFF } else { 0 }, 0] };
        type SetProp = unsafe extern "system" fn(*mut c_void, PCWSTR, i32, *const PropKey, *const RawPropVariant) -> HRESULT;
        let set: SetProp = std::mem::transmute(vfn(pc, 12));
        let hr = set(pc, PCWSTR(dev.as_ptr()), 0, &key, &val);
        release(pc);
        if hr.is_err() {
            return Err(format!("dinleme açılamadı ({:#x})", hr.0));
        }
        Ok(())
    }
}

#[derive(Serialize, Clone, Default)]
pub struct RouteResult {
    pub app_output: bool,
    pub listen: bool,
    pub errors: Vec<String>,
}

/// Sanal kablo yolunu kurar (`on`) ya da geri alır. `pid`: Soloist süreci.
pub fn route_cable(pid: Option<u32>, on: bool) -> RouteResult {
    let mut r = RouteResult::default();
    #[cfg(windows)]
    {
        let render = find_endpoint("Render", "CABLE Input");
        let capture = find_endpoint("Capture", "CABLE Output");
        match (pid, &render) {
            (Some(pid), Some(g)) => match set_app_output(pid, if on { Some(g) } else { None }) {
                Ok(()) => r.app_output = true,
                Err(e) => r.errors.push(e),
            },
            (None, _) => r.errors.push("Spotify motoru çalışmıyor".into()),
            (_, None) => r.errors.push("CABLE Input bulunamadı".into()),
        }
        match &capture {
            Some(g) => match set_listen(g, on) {
                Ok(()) => r.listen = true,
                Err(e) => r.errors.push(e),
            },
            None => r.errors.push("CABLE Output bulunamadı".into()),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (pid, on);
        r.errors.push("yalnız Windows".into());
    }
    r
}

// ---- Denetim: "Yalnız şarkı" yolu gerçekten çalışıyor mu? ----

#[derive(Serialize, Clone, Default)]
pub struct CableCheck {
    /// Sanal kablo kurulu ve etkin
    pub cable: bool,
    /// Equalizer APO "CABLE Input"a bağlı
    pub apo_on_cable: bool,
    /// Spotify motorunun sesi şu an kablodan çıkıyor (None: ses oturumu bulunamadı)
    pub on_cable: Option<bool>,
}

pub fn cable_check(pid: Option<u32>) -> CableCheck {
    let mut c = CableCheck::default();
    #[cfg(windows)]
    {
        if let Some(g) = find_endpoint("Render", "CABLE Input") {
            c.cable = endpoint_active("Render", &g);
            c.apo_on_cable = apo_on_render(&g);
            if let Some(pid) = pid {
                c.on_cable = session_on_cable(pid, &g);
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = pid;
    }
    c
}

/// Sürecin ses oturumu hangi aygıtta? Some(true): kabloda, Some(false): başka aygıtta.
/// Belgelenmiş Core Audio arayüzleriyle (IAudioSessionManager2) bakar.
#[cfg(windows)]
fn session_on_cable(pid: u32, cable_guid: &str) -> Option<bool> {
    use std::ffi::c_void;
    use windows_core::{GUID, HRESULT, PCWSTR};
    windows_link::link!("ole32.dll" "system" fn CoCreateInstance(clsid: *const GUID, outer: *mut c_void, ctx: u32, iid: *const GUID, out: *mut *mut c_void) -> HRESULT);
    windows_link::link!("ole32.dll" "system" fn CoInitializeEx(reserved: *const c_void, coinit: u32) -> HRESULT);
    let clsid_enum = GUID::from_u128(0xbcde0395_e52f_467c_8e3d_c4579291692e);
    let iid_enum = GUID::from_u128(0xa95664d2_9614_4f35_a746_de8db63617e6);
    let iid_mgr2 = GUID::from_u128(0x77aa99a0_1bd6_484f_8bc7_2c654c9a9b6f);
    let iid_ctl2 = GUID::from_u128(0xbfb7ff88_7239_4fc9_8fa2_07c950be9c6d);
    type GetDevice = unsafe extern "system" fn(*mut c_void, PCWSTR, *mut *mut c_void) -> HRESULT;
    type GetDefault = unsafe extern "system" fn(*mut c_void, i32, i32, *mut *mut c_void) -> HRESULT;
    type Activate = unsafe extern "system" fn(*mut c_void, *const GUID, u32, *const c_void, *mut *mut c_void) -> HRESULT;
    type GetEnum = unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> HRESULT;
    type GetCount = unsafe extern "system" fn(*mut c_void, *mut i32) -> HRESULT;
    type GetSession = unsafe extern "system" fn(*mut c_void, i32, *mut *mut c_void) -> HRESULT;
    type Qi = unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT;
    type GetPid = unsafe extern "system" fn(*mut c_void, *mut u32) -> HRESULT;
    unsafe {
        let _ = CoInitializeEx(std::ptr::null(), 0);
        let mut en: *mut c_void = std::ptr::null_mut();
        if CoCreateInstance(&clsid_enum, std::ptr::null_mut(), 0x17, &iid_enum, &mut en).is_err() || en.is_null() {
            return None;
        }
        // Aygıtta bu sürecin oturumu var mı?
        let has = |dev: *mut c_void| -> bool {
            let mut found = false;
            let mut mgr: *mut c_void = std::ptr::null_mut();
            let act: Activate = std::mem::transmute(vfn(dev, 3));
            if act(dev, &iid_mgr2, 0x17, std::ptr::null(), &mut mgr).is_ok() && !mgr.is_null() {
                let mut list: *mut c_void = std::ptr::null_mut();
                let ge: GetEnum = std::mem::transmute(vfn(mgr, 5));
                if ge(mgr, &mut list).is_ok() && !list.is_null() {
                    let mut n = 0;
                    let gc: GetCount = std::mem::transmute(vfn(list, 3));
                    let _ = gc(list, &mut n);
                    for i in 0..n {
                        let mut ctl: *mut c_void = std::ptr::null_mut();
                        let gs: GetSession = std::mem::transmute(vfn(list, 4));
                        if gs(list, i, &mut ctl).is_err() || ctl.is_null() {
                            continue;
                        }
                        let mut ctl2: *mut c_void = std::ptr::null_mut();
                        let qi: Qi = std::mem::transmute(vfn(ctl, 0));
                        if qi(ctl, &iid_ctl2, &mut ctl2).is_ok() && !ctl2.is_null() {
                            let mut p = 0u32;
                            let gp: GetPid = std::mem::transmute(vfn(ctl2, 14));
                            if gp(ctl2, &mut p).is_ok() && p == pid {
                                found = true;
                            }
                            release(ctl2);
                        }
                        release(ctl);
                        if found {
                            break;
                        }
                    }
                    release(list);
                }
                release(mgr);
            }
            found
        };
        let mut result = None;
        let id: Vec<u16> = format!("{{0.0.0.00000000}}.{cable_guid}").encode_utf16().chain([0]).collect();
        let mut dev: *mut c_void = std::ptr::null_mut();
        let gd: GetDevice = std::mem::transmute(vfn(en, 5));
        if gd(en, PCWSTR(id.as_ptr()), &mut dev).is_ok() && !dev.is_null() {
            if has(dev) {
                result = Some(true);
            }
            release(dev);
        }
        if result.is_none() {
            let mut def: *mut c_void = std::ptr::null_mut();
            let gdef: GetDefault = std::mem::transmute(vfn(en, 4));
            // eRender = 0, eMultimedia = 1
            if gdef(en, 0, 1, &mut def).is_ok() && !def.is_null() {
                if has(def) {
                    result = Some(false);
                }
                release(def);
            }
        }
        release(en);
        result
    }
}

/// Windows ses hizmetini yeniden başlatır (yönetici onayı ister). APO'nun yeni bağlandığı
/// aygıtta çalışmaya başlaması için bilgisayarı yeniden başlatmak yerine bu yeter.
pub fn restart_audio() -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let out = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "try { Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-Command','Restart-Service -Force Audiosrv' -ErrorAction Stop; exit 0 } catch { exit 1 }",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(())
        } else {
            Err("Windows izni verilmedi".into())
        }
    }
    #[cfg(not(windows))]
    {
        Err("yalnız Windows".into())
    }
}
