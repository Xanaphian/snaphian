//! Eski sürümlerden kalanları temizler.
//!
//! Naphian'ın eski sürümleri Spotify şarkılarında efekt için Equalizer APO'ya
//! `naphian.txt` yazıp config.txt'e bir Include satırı ekliyordu (Soloist sesi
//! Naphian'dan geçmediği için). Librespot motoruyla ses artık Naphian'ın içinden
//! geçiyor ve efektler orada uygulanıyor; bu köprü kaldırıldı. Açılışta bir kez
//! bizim dosyamızı boşaltıp Include satırımızı sileriz ki bilgisayarın tüm sesine
//! eski bir EQ takılı kalmasın. Equalizer APO ve VB-CABLE'ın kendisine dokunulmaz.

use std::path::PathBuf;

const OUR_FILE: &str = "naphian.txt";
const INCLUDE: &str = "Include: naphian.txt";

/// Eski Equalizer APO ayarımızı kaldırır (yoksa hiçbir şey yapmaz).
pub fn cleanup_apo() -> Result<(), String> {
    apply(None)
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

fn read_text(p: &PathBuf) -> String {
    std::fs::read(p).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default()
}

/// `text` doluysa yazar ve config.txt'e Include satırını ekler; boşsa temizler.
fn apply(text: Option<&str>) -> Result<(), String> {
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
