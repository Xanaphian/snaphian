//! Uygulama klasörleri ve küçük JSON dosyaları için yardımcılar.

use serde::{de::DeserializeOwned, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Clone, Debug)]
pub struct Dirs {
    /// Ayarlar ve gizli anahtarlar (config).
    pub config: PathBuf,
    /// Soloist, kaset kitaplığı gibi kalıcı veriler.
    pub data: PathBuf,
    /// Silinebilir önbellek (kapak resimleri, Soloist önbelleği).
    pub cache: PathBuf,
    /// Günlük dosyaları.
    pub logs: PathBuf,
}

impl Dirs {
    pub fn new(app: &AppHandle) -> Result<Self, String> {
        let p = app.path();
        let d = Dirs {
            config: p.app_config_dir().map_err(|e| e.to_string())?,
            data: p.app_data_dir().map_err(|e| e.to_string())?,
            cache: p.app_cache_dir().map_err(|e| e.to_string())?,
            logs: p.app_log_dir().map_err(|e| e.to_string())?,
        };
        for dir in [&d.config, &d.data, &d.cache, &d.logs] {
            std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        }
        Ok(d)
    }
}

/// JSON dosyasını oku; yoksa ya da bozuksa varsayılanı döndür.
pub fn read_json<T: DeserializeOwned + Default>(path: &Path) -> T {
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_default(),
        Err(_) => T::default(),
    }
}

/// JSON dosyasını önce geçici dosyaya yazıp sonra yerine taşıyarak kaydet.
/// Böylece yazma sırasında uygulama kapanırsa eski dosya bozulmaz.
pub fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("tmp");
    let bytes = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

pub fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Basit günlük satırı: logs/dalga.log dosyasına ekler.
pub fn log_line(dirs: &Dirs, line: &str) {
    use std::io::Write;
    let path = dirs.logs.join("dalga.log");
    // Dosya 2 MB'ı geçerse baştan başla.
    if std::fs::metadata(&path).map(|m| m.len() > 2_000_000).unwrap_or(false) {
        let _ = std::fs::rename(&path, dirs.logs.join("dalga.old.log"));
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(f, "[{}] {}", now_secs(), line);
    }
}
