//! Bağlantıdan kaset ekleme: doğrudan ses dosyası bağlantılarını (mp3, m4a, flac, ogg,
//! wav, opus) indirir. Drive ve Dropbox paylaşım bağlantılarını indirme bağlantısına
//! çevirir. Akış servislerini (YouTube, Spotify, Apple Music, SoundCloud…) bilerek
//! desteklemez: bunlar kopya korumalı ya da kullanım şartları indirmeyi yasaklıyor.

use futures_util::StreamExt;
use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const MAX_BYTES: u64 = 600 * 1024 * 1024;
const AUDIO_EXT: &[&str] = &["mp3", "m4a", "aac", "flac", "wav", "ogg", "opus", "wma"];

#[derive(Serialize, Clone)]
struct Progress {
    received: u64,
    total: Option<u64>,
}

/// Desteklenmeyen akış servisleri: (alan adı parçası, kullanıcıya gösterilecek ad).
const STREAMING: &[(&str, &str)] = &[
    ("youtube.com", "YouTube"),
    ("youtu.be", "YouTube"),
    ("spotify.com", "Spotify"),
    ("spotify.link", "Spotify"),
    ("music.apple.com", "Apple Music"),
    ("itunes.apple.com", "Apple Music"),
    ("soundcloud.com", "SoundCloud"),
    ("on.soundcloud.com", "SoundCloud"),
    ("deezer.com", "Deezer"),
    ("tidal.com", "Tidal"),
    ("music.amazon.", "Amazon Music"),
    ("tiktok.com", "TikTok"),
    ("instagram.com", "Instagram"),
];

/// Bağlantıyı kontrol eder ve gerekirse indirme bağlantısına çevirir.
pub fn normalize(raw: &str) -> Result<url::Url, String> {
    let mut u = url::Url::parse(raw.trim()).map_err(|_| "bad_url".to_string())?;
    if u.scheme() != "https" && u.scheme() != "http" {
        return Err("bad_url".into());
    }
    let host = u.host_str().unwrap_or("").to_ascii_lowercase();
    for (part, name) in STREAMING {
        if host == *part || host.ends_with(&format!(".{part}")) || (part.ends_with('.') && host.contains(part)) {
            return Err(format!("streaming_site:{name}"));
        }
    }
    // Google Drive: /file/d/<id>/view -> doğrudan indirme
    if host == "drive.google.com" {
        let segs: Vec<String> = u.path_segments().map(|s| s.map(str::to_string).collect()).unwrap_or_default();
        if let Some(i) = segs.iter().position(|s| s == "d") {
            if let Some(id) = segs.get(i + 1) {
                u = url::Url::parse(&format!("https://drive.usercontent.google.com/download?id={id}&export=download&confirm=t")).unwrap();
            }
        }
    }
    // Dropbox: dl=0 -> dl=1
    if host.ends_with("dropbox.com") {
        let pairs: Vec<(String, String)> = u.query_pairs().filter(|(k, _)| k != "dl").map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
        u.query_pairs_mut().clear().extend_pairs(pairs).append_pair("dl", "1");
    }
    Ok(u)
}

fn ext_for_type(ct: &str) -> Option<&'static str> {
    let ct = ct.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    Some(match ct.as_str() {
        "audio/mpeg" | "audio/mp3" | "audio/mpeg3" => "mp3",
        "audio/mp4" | "audio/x-m4a" | "audio/m4a" | "audio/aac" | "audio/x-aac" => "m4a",
        "audio/flac" | "audio/x-flac" => "flac",
        "audio/ogg" | "application/ogg" | "audio/vorbis" => "ogg",
        "audio/opus" => "opus",
        "audio/wav" | "audio/x-wav" | "audio/wave" | "audio/vnd.wave" => "wav",
        "audio/x-ms-wma" => "wma",
        _ => return None,
    })
}

fn ext_of(name: &str) -> Option<String> {
    let e = Path::new(name).extension()?.to_str()?.to_ascii_lowercase();
    AUDIO_EXT.contains(&e.as_str()).then_some(e)
}

/// Content-Disposition başlığından dosya adı.
fn disposition_name(v: &str) -> Option<String> {
    for part in v.split(';') {
        let p = part.trim();
        if let Some(rest) = p.strip_prefix("filename*=") {
            let enc = rest.split("''").nth(1).unwrap_or(rest);
            let dec = url::form_urlencoded::parse(format!("x={enc}").as_bytes()).next().map(|(_, v)| v.into_owned());
            if dec.is_some() {
                return dec;
            }
        }
    }
    for part in v.split(';') {
        if let Some(rest) = part.trim().strip_prefix("filename=") {
            return Some(rest.trim_matches('"').to_string());
        }
    }
    None
}

fn sanitize(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { '_' } else { c })
        .collect();
    let t = cleaned.trim().trim_matches('.').to_string();
    let t: String = t.chars().take(120).collect();
    if t.is_empty() { "indirilen".into() } else { t }
}

fn unique(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let mut p = dir.join(format!("{stem}.{ext}"));
    let mut n = 2;
    while p.exists() {
        p = dir.join(format!("{stem} ({n}).{ext}"));
        n += 1;
    }
    p
}

/// Bağlantıyı `dir` klasörüne indirir ve dosyanın yolunu döndürür.
pub async fn download(app: &AppHandle, raw: &str, dir: &Path) -> Result<PathBuf, String> {
    let url = normalize(raw)?;
    let http = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .user_agent("Naphian")
        .build()
        .map_err(|e| e.to_string())?;
    let resp = http.get(url.clone()).send().await.map_err(|e| format!("network: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("http_status:{}", resp.status().as_u16()));
    }
    let final_url = resp.url().clone();
    let ct = resp.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let disp = resp.headers().get(reqwest::header::CONTENT_DISPOSITION).and_then(|v| v.to_str().ok()).and_then(disposition_name);
    let url_name = final_url
        .path_segments()
        .and_then(|s| s.filter(|x| !x.is_empty()).last().map(str::to_string))
        .map(|s| url::form_urlencoded::parse(format!("x={s}").as_bytes()).next().map(|(_, v)| v.into_owned()).unwrap_or(s))
        .unwrap_or_default();
    let name = disp.clone().unwrap_or(url_name.clone());

    let ext = ext_for_type(&ct)
        .map(str::to_string)
        .or_else(|| ext_of(&name))
        .or_else(|| ext_of(&url_name))
        .ok_or_else(|| if ct.starts_with("text/html") { "not_audio_page".to_string() } else { "not_audio".to_string() })?;

    let total = resp.content_length();
    if total.map_or(false, |t| t > MAX_BYTES) {
        return Err("too_big".into());
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let stem = sanitize(Path::new(&name).file_stem().and_then(|s| s.to_str()).unwrap_or("indirilen"));
    let dest = unique(dir, &stem, &ext);
    let part = dest.with_extension(format!("{ext}.part"));
    let mut file = std::fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut received: u64 = 0;
    let mut last = 0u64;
    let mut stream = resp.bytes_stream();
    let res: Result<(), String> = async {
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| format!("network: {e}"))?;
            received += chunk.len() as u64;
            if received > MAX_BYTES {
                return Err("too_big".into());
            }
            file.write_all(&chunk).map_err(|e| e.to_string())?;
            if received - last > 256 * 1024 {
                last = received;
                let _ = app.emit("kaset-download", Progress { received, total });
            }
        }
        Ok(())
    }
    .await;
    drop(file);
    if let Err(e) = res {
        let _ = std::fs::remove_file(&part);
        return Err(e);
    }
    if received < 1024 {
        let _ = std::fs::remove_file(&part);
        return Err("not_audio".into());
    }
    std::fs::rename(&part, &dest).map_err(|e| e.to_string())?;
    let _ = app.emit("kaset-download", Progress { received, total: Some(received) });
    Ok(dest)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_streaming_sites() {
        assert_eq!(normalize("https://www.youtube.com/watch?v=x").unwrap_err(), "streaming_site:YouTube");
        assert_eq!(normalize("https://youtu.be/x").unwrap_err(), "streaming_site:YouTube");
        assert_eq!(normalize("https://open.spotify.com/track/x").unwrap_err(), "streaming_site:Spotify");
        assert_eq!(normalize("https://music.apple.com/tr/album/x").unwrap_err(), "streaming_site:Apple Music");
        assert_eq!(normalize("https://soundcloud.com/a/b").unwrap_err(), "streaming_site:SoundCloud");
        assert!(normalize("ftp://x/y.mp3").is_err());
        assert!(normalize("https://example.com/a.mp3").is_ok());
    }

    #[test]
    fn rewrites_share_links() {
        let d = normalize("https://drive.google.com/file/d/ABC123/view?usp=sharing").unwrap();
        assert!(d.as_str().contains("id=ABC123"));
        let b = normalize("https://www.dropbox.com/s/xyz/song.mp3?dl=0").unwrap();
        assert!(b.as_str().ends_with("dl=1"));
    }

    #[test]
    fn names() {
        assert_eq!(disposition_name("attachment; filename=\"Şarkı.mp3\"").as_deref(), Some("Şarkı.mp3"));
        assert_eq!(disposition_name("attachment; filename*=UTF-8''%C5%9Eark%C4%B1.flac").as_deref(), Some("Şarkı.flac"));
        assert_eq!(sanitize("a/b:c"), "a_b_c");
        assert_eq!(ext_for_type("audio/mpeg; charset=x"), Some("mp3"));
    }
}
