//! Spotify Soloist yöneticisi.
//!
//! Soloist, Spotify'ın resmi komut satırı Spotify Connect istemcisidir. Sesi o
//! çalar; Dalga onu başlatır, kapatır ve yerel WebSocket API'si üzerinden
//! (arayüz doğrudan bağlanır) kontrol eder.
//!
//! Kurallar (developer.spotify.com/documentation/soloist):
//! - İkili dosya uygulamayla dağıtılmaz; kullanıcının onayıyla resmi
//!   sunucudan indirilir.
//! - API anahtarı kullanıcıya aittir; her kullanıcı kendisininkini oluşturur.
//! - Derlemeler 90 gün geçerlidir; süresi dolan derleme 10 koduyla çıkar.

use crate::store::{log_line, read_json, write_json, Dirs};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const DOWNLOADS_PAGE: &str = "https://developer.spotify.com/documentation/soloist/reference/downloads-and-updates";
pub const KEY_PAGE: &str = "https://developer.spotify.com/dashboard/soloist";

#[cfg(all(target_os = "windows", target_arch = "x86_64"))]
const DOWNLOAD_URL: Option<&str> = Some("https://soloist-builds.spotifycdn.com/soloist_release_windows_x86_64.zip");
#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
const DOWNLOAD_URL: Option<&str> = Some("https://soloist-builds.spotifycdn.com/soloist_release_osx_arm64.tar.gz");
#[cfg(all(target_os = "linux", target_arch = "x86_64"))]
const DOWNLOAD_URL: Option<&str> = Some("https://soloist-builds.spotifycdn.com/soloist_release_x86_64.tar.gz");
#[cfg(all(target_os = "linux", target_arch = "aarch64"))]
const DOWNLOAD_URL: Option<&str> = Some("https://soloist-builds.spotifycdn.com/soloist_release_arm64.tar.gz");
#[cfg(not(any(
    all(target_os = "windows", target_arch = "x86_64"),
    all(target_os = "macos", target_arch = "aarch64"),
    all(target_os = "linux", any(target_arch = "x86_64", target_arch = "aarch64"))
)))]
const DOWNLOAD_URL: Option<&str> = None;

#[cfg(windows)]
const EXE_NAME: &str = "soloist.exe";
#[cfg(not(windows))]
const EXE_NAME: &str = "soloist";

/// Derleme sırasında gömülebilen Soloist anahtarı (DALGA_SOLOIST_KEY). Kullanıcının girdiği anahtar önceliklidir.
fn builtin_key() -> Option<&'static str> {
    option_env!("DALGA_SOLOIST_KEY").map(str::trim).filter(|s| s.len() >= 16)
}

#[derive(Serialize, Deserialize, Default, Clone)]
struct Secrets {
    api_key: Option<String>,
    /// Kurulan derlemenin indirildiği an (unix saniye) ve sürüm satırı.
    installed_at: Option<i64>,
    version: Option<String>,
}

#[derive(Serialize, Clone)]
pub struct SoloistStatus {
    pub supported: bool,
    pub installed: bool,
    pub version: Option<String>,
    pub installed_at: Option<i64>,
    pub has_key: bool,
    /// Anahtar bu derlemeye gömülü ve kullanıcı ayrıca girmemiş.
    pub builtin_key: bool,
    pub running: bool,
    pub port: Option<u16>,
    pub downloads_page: &'static str,
    pub key_page: &'static str,
    pub folder: String,
}

#[derive(Serialize, Clone)]
struct DownloadProgress {
    received: u64,
    total: Option<u64>,
}

#[derive(Serialize, Clone)]
pub struct ExitInfo {
    pub code: Option<i32>,
    pub expired: bool,
    pub log_tail: String,
}

struct Running {
    child: Child,
    port: u16,
    /// Her başlatmada artar; eski izleyici iş parçacığı yeni süreci yanlışlıkla bildirmesin.
    generation: u64,
}

pub struct Soloist {
    dirs: Dirs,
    root: PathBuf,
    secrets_path: PathBuf,
    secrets: Mutex<Secrets>,
    running: Arc<Mutex<Option<Running>>>,
    generation: Mutex<u64>,
    start_lock: tokio::sync::Mutex<()>,
}

impl Soloist {
    pub fn new(dirs: &Dirs) -> Self {
        let root = dirs.data.join("soloist");
        let secrets_path = dirs.config.join("soloist.json");
        let mut secrets: Secrets = read_json(&secrets_path);
        // Gömülü anahtarı bir kez kalıcı ayara yaz: sonraki güncellemeler anahtarsız
        // derlense bile (ör. herkese açık GitHub sürümleri) motor çalışmaya devam eder.
        if secrets.api_key.is_none() {
            if let Some(k) = builtin_key() {
                secrets.api_key = Some(k.to_string());
                let _ = write_json(&secrets_path, &secrets);
            }
        }
        Soloist {
            dirs: dirs.clone(),
            root,
            secrets_path,
            secrets: Mutex::new(secrets),
            running: Arc::new(Mutex::new(None)),
            generation: Mutex::new(0),
            start_lock: tokio::sync::Mutex::new(()),
        }
    }

    fn exe(&self) -> PathBuf {
        self.root.join("bin").join(EXE_NAME)
    }
    fn data_dir(&self) -> PathBuf {
        self.root.join("data")
    }
    fn cache_dir(&self) -> PathBuf {
        self.dirs.cache.join("soloist")
    }
    fn log_path(&self) -> PathBuf {
        self.dirs.logs.join("soloist.log")
    }

    pub fn status(&self) -> SoloistStatus {
        let s = self.secrets.lock().unwrap().clone();
        let mut running = self.running.lock().unwrap();
        // Süreç kendi kendine kapandıysa durumu temizle.
        if let Some(r) = running.as_mut() {
            if !matches!(r.child.try_wait(), Ok(None)) {
                *running = None;
            }
        }
        SoloistStatus {
            supported: DOWNLOAD_URL.is_some(),
            installed: self.exe().exists(),
            version: s.version,
            installed_at: s.installed_at,
            has_key: s.api_key.is_some() || builtin_key().is_some(),
            builtin_key: builtin_key().is_some() && s.api_key.as_deref() == builtin_key(),
            running: running.is_some(),
            port: running.as_ref().map(|r| r.port),
            downloads_page: DOWNLOADS_PAGE,
            key_page: KEY_PAGE,
            folder: self.root.display().to_string(),
        }
    }

    pub fn folder(&self) -> PathBuf {
        self.root.clone()
    }
    pub fn logs_folder(&self) -> PathBuf {
        self.dirs.logs.clone()
    }

    pub fn set_key(&self, key: &str) -> Result<(), String> {
        let key = key.trim();
        if key.len() < 16 || key.chars().any(|c| c.is_whitespace()) {
            return Err("soloist_key_invalid".into());
        }
        // Web API Client ID'si yanlış kutuya yapıştırıldıysa uyar.
        if crate::auth::valid_client_id(key) {
            return Err("soloist_key_is_client_id".into());
        }
        let mut s = self.secrets.lock().unwrap();
        s.api_key = Some(key.to_string());
        write_json(&self.secrets_path, &*s)
    }

    pub fn clear_key(&self) -> Result<(), String> {
        let mut s = self.secrets.lock().unwrap();
        s.api_key = None;
        write_json(&self.secrets_path, &*s)
    }

    /// Resmi sunucudan güncel derlemeyi indirip kurar. Çalışıyorsa önce durdurur.
    pub async fn install(&self, app: &AppHandle) -> Result<SoloistStatus, String> {
        let url = DOWNLOAD_URL.ok_or("soloist_unsupported_platform")?;
        log_line(&self.dirs, &format!("soloist: downloading {url}"));
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(600))
            .build()
            .map_err(|e| e.to_string())?;
        let resp = client.get(url).send().await.map_err(|e| format!("soloist_download: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("soloist_download: http {}", resp.status()));
        }
        let total = resp.content_length();
        let mut bytes: Vec<u8> = Vec::with_capacity(total.unwrap_or(0) as usize);
        let mut stream = resp.bytes_stream();
        let mut last_emit = 0u64;
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| format!("soloist_download: {e}"))?;
            bytes.extend_from_slice(&chunk);
            let received = bytes.len() as u64;
            if received - last_emit > 256 * 1024 {
                last_emit = received;
                let _ = app.emit("soloist-download", DownloadProgress { received, total });
            }
        }
        let _ = app.emit("soloist-download", DownloadProgress { received: bytes.len() as u64, total });

        let exe_bytes = extract_exe(&bytes, url.ends_with(".zip"))?;
        self.stop();
        let bin = self.root.join("bin");
        std::fs::create_dir_all(&bin).map_err(|e| e.to_string())?;
        let new_path = bin.join(format!("{EXE_NAME}.new"));
        std::fs::write(&new_path, exe_bytes).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&new_path, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
        }
        let exe = self.exe();
        let prev = bin.join(format!("{EXE_NAME}.prev"));
        if exe.exists() {
            let _ = std::fs::remove_file(&prev);
            let _ = std::fs::rename(&exe, &prev);
        }
        if let Err(e) = std::fs::rename(&new_path, &exe) {
            // Yeni dosya yerine konamadı (virüs tarayıcısı tutuyor olabilir): eski motor çalışmaya devam etsin
            let _ = std::fs::rename(&prev, &exe);
            return Err(format!("soloist_download: {e}"));
        }

        let version = run_version(&exe).await;
        {
            let mut s = self.secrets.lock().unwrap();
            s.installed_at = Some(crate::store::now_secs());
            s.version = version.clone();
            write_json(&self.secrets_path, &*s)?;
        }
        log_line(&self.dirs, &format!("soloist: installed {:?}", version));
        Ok(self.status())
    }

    /// Soloist'i başlatır ve WebSocket portunu döndürür. Zaten çalışıyorsa portu verir.
    pub async fn start(&self, app: &AppHandle, device_name: &str, volume: Option<u8>) -> Result<u16, String> {
        let _guard = self.start_lock.lock().await;
        if let Some(port) = self.status().port {
            return Ok(port);
        }
        let exe = self.exe();
        if !exe.exists() {
            return Err("soloist_missing".into());
        }
        let key = self.secrets.lock().unwrap().api_key.clone().or_else(|| builtin_key().map(str::to_string)).ok_or("soloist_key_missing")?;
        let data = self.data_dir();
        let cache = self.cache_dir();
        std::fs::create_dir_all(&data).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
        // Naphian güncellenirken ya da çökerken arkada kalmış eski Soloist'i kapat;
        // yoksa yenisi aynı veri klasörünü kullanamayıp hemen kapanıyor.
        kill_stale(&data);
        kill_by_path(&exe);
        // Önceki çalıştırmadan kalan port dosyalarını sil ki yenisini bekleyebilelim.
        let _ = std::fs::remove_file(data.join("ws.port"));
        let _ = std::fs::remove_file(data.join("ws.addr"));

        let name = sanitize_device_name(device_name);
        // Günlük dosyası hâlâ eski bir süreçte açık olabilir: olmazsa yedek adla aç.
        let log = std::fs::File::create(self.log_path())
            .or_else(|_| std::fs::File::create(self.dirs.logs.join("soloist-2.log")))
            .map_err(|e| format!("soloist_spawn: {e}"))?;
        let log_err = log.try_clone().map_err(|e| e.to_string())?;
        let mut cmd = Command::new(&exe);
        cmd.arg("--device-name")
            .arg(&name)
            .arg("--api-key")
            .arg(&key)
            .arg("--data-dir")
            .arg(&data)
            .arg("--cache-dir")
            .arg(&cache)
            .arg("--cache-size")
            .arg("1024")
            .arg("--ws")
            .arg("127.0.0.1:0");
        // Son kullanılan ses düzeyiyle başla (yoksa Windows'un varsayılanı kullanılır).
        if let Some(v) = volume {
            cmd.arg("--initial-volume").arg(v.min(100).to_string());
        }
        cmd
            .stdin(Stdio::null())
            .stdout(Stdio::from(log))
            .stderr(Stdio::from(log_err))
            .current_dir(&self.root);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = cmd.spawn().map_err(|e| format!("soloist_spawn: {e}"))?;
        log_line(&self.dirs, &format!("soloist: started pid {} as {name:?}", child.id()));
        // Naphian nasıl kapanırsa kapansın Soloist arkada sahipsiz çalmaya devam etmesin.
        if let Err(e) = crate::childjob::bind(&child) {
            log_line(&self.dirs, &format!("soloist: job bind failed: {e}"));
        }
        let _ = std::fs::write(data.join("naphian.pid"), child.id().to_string());

        // Port dosyası yazılana kadar bekle (en çok 20 sn).
        let mut port = None;
        for _ in 0..200 {
            if let Ok(Some(status)) = child.try_wait() {
                let tail = self.log_tail();
                log_line(&self.dirs, &format!("soloist: exited early {status:?}: {tail}"));
                return Err(match status.code() {
                    Some(10) => "soloist_expired".to_string(),
                    _ if looks_like_key_error(&tail) => format!("soloist_key_rejected: {tail}"),
                    code => format!("soloist_exit: {} {}", code.unwrap_or(-1), tail),
                });
            }
            port = read_port(&data);
            if port.is_some() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let Some(port) = port else {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("soloist_timeout: {}", self.log_tail()));
        };

        let generation = {
            let mut g = self.generation.lock().unwrap();
            *g += 1;
            *g
        };
        *self.running.lock().unwrap() = Some(Running { child, port, generation });
        self.watch(app.clone(), generation);
        Ok(port)
    }

    /// Süreç beklenmedik şekilde kapanırsa arayüze "soloist-exited" olayı gönder.
    fn watch(&self, app: AppHandle, generation: u64) {
        let running = self.running.clone();
        let log_path = self.log_path();
        let dirs = self.dirs.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_millis(700));
            let mut guard = running.lock().unwrap();
            let Some(r) = guard.as_mut() else { return };
            if r.generation != generation {
                return;
            }
            match r.child.try_wait() {
                Ok(None) => continue,
                Ok(Some(status)) => {
                    *guard = None;
                    drop(guard);
                    let tail = tail_of(&log_path);
                    log_line(&dirs, &format!("soloist: exited {status:?}"));
                    let _ = app.emit(
                        "soloist-exited",
                        ExitInfo { code: status.code(), expired: status.code() == Some(10), log_tail: tail },
                    );
                    return;
                }
                Err(_) => return,
            }
        });
    }

    /// Çalışan Soloist sürecinin kimliği (uygulama başına ses çıkışı ayarı için).
    pub fn pid(&self) -> Option<u32> {
        self.running.lock().unwrap().as_ref().map(|r| r.child.id())
    }

    pub fn stop(&self) {
        if let Some(mut r) = self.running.lock().unwrap().take() {
            let _ = r.child.kill();
            let _ = r.child.wait();
            let _ = std::fs::remove_file(self.data_dir().join("naphian.pid"));
            log_line(&self.dirs, "soloist: stopped");
        }
    }

    fn backup_dir(&self) -> PathBuf {
        self.root.join("data-saved")
    }

    /// Giriş yapılmışken veri klasörünün (kayıtlı oturum) yedeğini alır.
    pub fn save_session(&self) -> Result<(), String> {
        let data = self.data_dir();
        if !data.exists() {
            return Ok(());
        }
        let tmp = self.root.join("data-saved.tmp");
        let _ = std::fs::remove_dir_all(&tmp);
        let dst = self.backup_dir();
        // Motor çalışırken bazı dosyaları kilitli tutar ve copy_dir onları atlar. Yeni yedeği
        // eskisinin üstüne kur: atlanan dosyanın son iyi kopyası yedekte kalsın. (Eskiden yedek
        // her açılışta bu dosyalar eksik olarak yeniden yazılıyordu; güncellemeden sonra oturum
        // kaybolunca geri konan yedekte giriş bilgisi olmuyor, cihaz yeniden seçilmek zorunda kalıyordu.)
        if dst.exists() {
            if let Err(e) = copy_dir(&dst, &tmp) {
                log_line(&self.dirs, &format!("soloist: old backup unreadable: {e}"));
                let _ = std::fs::remove_dir_all(&tmp);
            }
        }
        copy_dir(&data, &tmp).map_err(|e| e.to_string())?;
        let _ = std::fs::remove_dir_all(&dst);
        std::fs::rename(&tmp, &dst).map_err(|e| e.to_string())?;
        log_line(&self.dirs, "soloist: session saved");
        Ok(())
    }

    /// Yedek varsa motoru durdurup veri klasörüne geri koyar. Yedek yoksa false.
    pub fn restore_session(&self) -> Result<bool, String> {
        let src = self.backup_dir();
        if !src.exists() {
            return Ok(false);
        }
        self.stop();
        let data = self.data_dir();
        kill_stale(&data);
        std::thread::sleep(Duration::from_millis(400));
        copy_dir(&src, &data).map_err(|e| e.to_string())?;
        log_line(&self.dirs, "soloist: session restored from backup");
        Ok(true)
    }

    /// Kayıtlı Spotify Connect oturumunu siler; bir sonraki başlatmada cihaz
    /// yeniden Spotify uygulamasından seçilmelidir.
    pub fn forget_session(&self) -> Result<(), String> {
        self.stop();
        let data = self.data_dir();
        if data.exists() {
            std::fs::remove_dir_all(&data).map_err(|e| e.to_string())?;
        }
        let _ = std::fs::remove_dir_all(self.backup_dir());
        Ok(())
    }

    /// Kurulumdan önceki derlemeye dön (yeni derleme çökerse).
    pub fn rollback(&self) -> Result<(), String> {
        self.stop();
        let bin = self.root.join("bin");
        let prev = bin.join(format!("{EXE_NAME}.prev"));
        if !prev.exists() {
            return Err("soloist_no_previous".into());
        }
        std::fs::rename(prev, self.exe()).map_err(|e| e.to_string())
    }

    pub fn log_tail(&self) -> String {
        tail_of(&self.log_path())
    }
}

/// Bizim Soloist dosyamızdan (yol eşleşmesiyle) çalışan bütün süreçleri kapatır.
/// Başka programların (ör. Retrofy) Soloist'ine dokunmaz.
#[allow(unused_variables)]
fn kill_by_path(exe: &std::path::Path) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let name = exe.file_name().and_then(|n| n.to_str()).unwrap_or("soloist.exe").replace('\'', "''");
        let path = exe.display().to_string().replace('\'', "''");
        let script = format!(
            "$n=0; Get-CimInstance Win32_Process -Filter \"Name='{name}'\" | Where-Object {{ $_.ExecutablePath -and ($_.ExecutablePath -ieq '{path}') }} | ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $n++ }}; Write-Output $n"
        );
        let out = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &script])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        if let Ok(o) = out {
            let n: u32 = String::from_utf8_lossy(&o.stdout).trim().parse().unwrap_or(0);
            if n > 0 {
                std::thread::sleep(Duration::from_millis(800));
            }
        }
    }
}

/// Önceki Naphian oturumundan kalan Soloist sürecini (pid dosyasından) kapatır.
/// Klasörü kopyalar; çalışma anı dosyalarını (pid, port, kilit) atlar.
fn copy_dir(src: &std::path::Path, dst: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let name = entry.file_name();
        let n = name.to_string_lossy().to_lowercase();
        if n == "naphian.pid" || n.starts_with("ws.") || n.ends_with(".lock") || n == "lock" {
            continue;
        }
        let from = entry.path();
        let to = dst.join(&name);
        if entry.file_type()?.is_dir() {
            copy_dir(&from, &to)?;
        } else if let Err(e) = std::fs::copy(&from, &to) {
            // Motor bir dosyayı kilitli tutuyorsa onu atla, gerisini kopyala.
            if e.raw_os_error() != Some(32) && e.raw_os_error() != Some(33) {
                return Err(e);
            }
        }
    }
    Ok(())
}

fn kill_stale(data: &std::path::Path) {
    let pid_file = data.join("naphian.pid");
    let Some(pid) = std::fs::read_to_string(&pid_file).ok().and_then(|t| t.trim().parse::<u32>().ok()) else { return };
    let _ = std::fs::remove_file(&pid_file);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        // Pid başka bir programa geçmiş olabilir: yalnızca adı soloist olan süreci kapat.
        let out = Command::new("tasklist")
            .args(["/FI", &format!("PID eq {pid}"), "/FO", "CSV", "/NH"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        let is_soloist = out.map(|o| String::from_utf8_lossy(&o.stdout).to_ascii_lowercase().contains("soloist")).unwrap_or(false);
        if is_soloist {
            let _ = Command::new("taskkill").args(["/F", "/T", "/PID", &pid.to_string()]).creation_flags(CREATE_NO_WINDOW).status();
            std::thread::sleep(Duration::from_millis(600));
        }
    }
    #[cfg(unix)]
    {
        let comm = std::fs::read_to_string(format!("/proc/{pid}/comm")).unwrap_or_default();
        if comm.to_ascii_lowercase().contains("soloist") {
            let _ = Command::new("kill").arg(pid.to_string()).status();
            std::thread::sleep(Duration::from_millis(600));
        }
    }
}

fn tail_of(path: &PathBuf) -> String {
    let text = std::fs::read_to_string(path).unwrap_or_default();
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    let start = lines.len().saturating_sub(6);
    let joined = lines[start..].join(" | ");
    // API anahtarı günlükte geçerse gizle.
    redact(&joined).chars().take(600).collect()
}

fn redact(s: &str) -> String {
    s.split(' ')
        .map(|w| if w.starts_with("spak_") { "spak_***" } else { w })
        .collect::<Vec<_>>()
        .join(" ")
}

fn looks_like_key_error(tail: &str) -> bool {
    let t = tail.to_lowercase();
    t.contains("api key") || t.contains("api-key") || t.contains("unauthorized") || t.contains("invalid key")
}

fn read_port(data: &std::path::Path) -> Option<u16> {
    for name in ["ws.port", "ws.addr"] {
        if let Ok(text) = std::fs::read_to_string(data.join(name)) {
            let text = text.trim();
            let digits: String = text.rsplit(':').next().unwrap_or(text).chars().filter(|c| c.is_ascii_digit()).collect();
            if let Ok(p) = digits.parse::<u16>() {
                if p > 0 {
                    return Some(p);
                }
            }
        }
    }
    None
}

/// Cihaz adı Spotify uygulamasında görünür. Boş ya da çok uzun olmasın.
fn sanitize_device_name(name: &str) -> String {
    let clean: String = name.chars().filter(|c| !c.is_control()).collect::<String>().trim().to_string();
    let clean: String = clean.chars().take(40).collect();
    if clean.is_empty() {
        "Naphian".to_string()
    } else {
        clean
    }
}

fn extract_exe(archive: &[u8], is_zip: bool) -> Result<Vec<u8>, String> {
    use std::io::Read;
    if is_zip {
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(archive)).map_err(|e| format!("soloist_archive: {e}"))?;
        for i in 0..zip.len() {
            let mut f = zip.by_index(i).map_err(|e| e.to_string())?;
            let name = f.name().replace('\\', "/");
            if name.rsplit('/').next() == Some(EXE_NAME) {
                let mut out = Vec::new();
                f.read_to_end(&mut out).map_err(|e| e.to_string())?;
                return Ok(out);
            }
        }
    } else {
        let gz = flate2::read::GzDecoder::new(archive);
        let mut tar = tar::Archive::new(gz);
        for entry in tar.entries().map_err(|e| format!("soloist_archive: {e}"))? {
            let mut entry = entry.map_err(|e| e.to_string())?;
            let path = entry.path().map_err(|e| e.to_string())?.to_string_lossy().to_string();
            if path.rsplit('/').next() == Some(EXE_NAME) {
                let mut out = Vec::new();
                entry.read_to_end(&mut out).map_err(|e| e.to_string())?;
                return Ok(out);
            }
        }
    }
    Err("soloist_archive: arşivde soloist bulunamadı".into())
}

async fn run_version(exe: &PathBuf) -> Option<String> {
    let mut cmd = tokio::process::Command::new(exe);
    cmd.arg("--version");
    #[cfg(windows)]
    {
        cmd.creation_flags(0x0800_0000);
    }
    let out = tokio::time::timeout(Duration::from_secs(10), cmd.output()).await.ok()?.ok()?;
    let text = String::from_utf8_lossy(&out.stdout).to_string() + &String::from_utf8_lossy(&out.stderr);
    text.lines().find(|l| !l.trim().is_empty()).map(|l| l.trim().chars().take(120).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn port_file_formats() {
        let dir = std::env::temp_dir().join(format!("dalga-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("ws.port"), "40123\n").unwrap();
        assert_eq!(read_port(&dir), Some(40123));
        std::fs::remove_file(dir.join("ws.port")).unwrap();
        std::fs::write(dir.join("ws.addr"), "127.0.0.1:5555").unwrap();
        assert_eq!(read_port(&dir), Some(5555));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn device_names() {
        assert_eq!(sanitize_device_name("  "), "Naphian");
        assert_eq!(sanitize_device_name("Enes\n PC"), "Enes PC");
    }

    #[test]
    fn redacts_keys() {
        assert_eq!(redact("bad key spak_abc123 rejected"), "bad key spak_*** rejected");
    }
}
