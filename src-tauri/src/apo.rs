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

#[derive(Serialize, Clone)]
pub struct ApoStatus {
    pub supported: bool,
    pub installed: bool,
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
