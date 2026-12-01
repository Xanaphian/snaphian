//! YouTube ve SoundCloud bağlantılarından MP3 indirme (yt-dlp + ffmpeg).
//! Araçlar uygulamayla gelmez: ilk kullanımda `araclar` klasörüne indirilir
//! (yt-dlp ~18 MB, ffmpeg ~100 MB) ve sonraki seferlerde yeniden kullanılır.

use futures_util::StreamExt;
use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

const YTDLP_URL: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";
const FFMPEG_URL: &str = "https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-win64-gpl.zip";

/// Bu servislerin bağlantıları yt-dlp ile indirilir.
const MEDIA_HOSTS: &[&str] = &["youtube.com", "youtu.be", "music.youtube.com", "soundcloud.com", "on.soundcloud.com", "snd.sc"];

#[derive(Serialize, Clone)]
struct Stage {
    /// "tools" (araç indiriliyor), "download" (şarkı iniyor), "convert" (MP3'e çevriliyor)
    stage: &'static str,
    /// 0..100, bilinmiyorsa boş
    pct: Option<f32>,
}

/// Bağlantı yt-dlp ile indirilecek bir servise mi ait?
pub fn is_media_url(raw: &str) -> bool {
    let Ok(u) = url::Url::parse(raw.trim()) else { return false };
    if u.scheme() != "https" && u.scheme() != "http" {
        return false;
    }
    let host = u.host_str().unwrap_or("").to_ascii_lowercase();
    MEDIA_HOSTS.iter().any(|h| host == *h || host.ends_with(&format!(".{h}")))
}

fn emit(app: &AppHandle, stage: &'static str, pct: Option<f32>) {
    let _ = app.emit("kaset-stage", Stage { stage, pct });
}

fn exe(dir: &Path, name: &str) -> PathBuf {
    dir.join(if cfg!(windows) { format!("{name}.exe") } else { name.to_string() })
}

async fn http_download(app: &AppHandle, url: &str, dest: &Path) -> Result<(), String> {
    http_download_stage(app, url, dest, "tools").await
}

/// Dosyayı indirir; ilerlemeyi "kaset-stage" olayıyla `stage` adıyla bildirir.
pub async fn http_download_stage(app: &AppHandle, url: &str, dest: &Path, stage: &'static str) -> Result<(), String> {
    let http = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .user_agent("Naphian")
        .build()
        .map_err(|e| e.to_string())?;
    let resp = http.get(url).send().await.map_err(|e| format!("network: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("http_status:{}", resp.status().as_u16()));
    }
    let total = resp.content_length();
    let part = dest.with_extension("part");
    let mut file = std::fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut got = 0u64;
    let mut last = 0u64;
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(c) => c,
            Err(e) => {
                drop(file);
                let _ = std::fs::remove_file(&part);
                return Err(format!("network: {e}"));
            }
        };
        got += chunk.len() as u64;
        if let Err(e) = file.write_all(&chunk) {
            drop(file);
            let _ = std::fs::remove_file(&part);
            return Err(e.to_string());
        }
        if got - last > 512 * 1024 {
            last = got;
            emit(app, stage, total.map(|t| got as f32 / t as f32 * 100.0));
        }
    }
    drop(file);
    std::fs::rename(&part, dest).map_err(|e| e.to_string())
}

/// ffmpeg.exe ve ffprobe.exe'yi zip'ten `tools` klasörüne çıkarır.
fn extract_ffmpeg(zip_path: &Path, tools: &Path) -> Result<(), String> {
    let f = std::fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut z = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
    let mut found = false;
    for i in 0..z.len() {
        let mut entry = z.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().replace('\\', "/");
        let base = name.rsplit('/').next().unwrap_or("").to_ascii_lowercase();
        if (base == "ffmpeg.exe" || base == "ffprobe.exe") && name.contains("/bin/") {
            let dest = tools.join(&base);
            let mut out = std::fs::File::create(&dest).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
            if base == "ffmpeg.exe" {
                found = true;
            }
        }
    }
    if found { Ok(()) } else { Err("ffmpeg_missing_in_zip".into()) }
}

/// yt-dlp ve ffmpeg yoksa indirir.
async fn ensure_tools(app: &AppHandle, tools: &Path) -> Result<(), String> {
    if !cfg!(windows) {
        return Err("windows_only".into());
    }
    std::fs::create_dir_all(tools).map_err(|e| e.to_string())?;
    let ytdlp = exe(tools, "yt-dlp");
    if !ytdlp.exists() {
        emit(app, "tools", Some(0.0));
        http_download(app, YTDLP_URL, &ytdlp).await?;
    }
    if !exe(tools, "ffmpeg").exists() {
        emit(app, "tools", Some(0.0));
        let zip_path = tools.join("ffmpeg.zip");
        http_download(app, FFMPEG_URL, &zip_path).await?;
        let (z, t) = (zip_path.clone(), tools.to_path_buf());
        let r = tokio::task::spawn_blocking(move || extract_ffmpeg(&z, &t)).await.map_err(|e| e.to_string())?;
        let _ = std::fs::remove_file(&zip_path);
        r?;
    }
    Ok(())
}

/// yt-dlp çıktısındaki "NAPH 12.3%" ilerleme satırından yüzdeyi okur.
fn parse_progress(line: &str) -> Option<f32> {
    let rest = line.trim().strip_prefix("NAPH")?;
    rest.trim().trim_end_matches('%').trim().parse::<f32>().ok()
}

/// yt-dlp'nin ERROR satırını kullanıcıya gösterilecek koda çevirir.
fn classify_error(msg: &str) -> String {
    let m = msg.to_lowercase();
    let code = if m.contains("private video") || m.contains("sign in") || m.contains("log in") || m.contains("login") {
        "media_private"
    } else if m.contains("video unavailable") || m.contains("not available") || m.contains("removed") || m.contains("404") {
        "media_unavailable"
    } else if m.contains("geo") || m.contains("country") {
        "media_geo"
    } else if m.contains("unable to download") || m.contains("urlopen") || m.contains("getaddrinfo") || m.contains("timed out") {
        "network"
    } else {
        return format!("media_failed:{}", msg.chars().take(160).collect::<String>());
    };
    code.to_string()
}

struct Run {
    path: Option<PathBuf>,
    error: Option<String>,
}

async fn run_ytdlp(app: &AppHandle, tools: &Path, dir: &Path, url: &str) -> Result<Run, String> {
    let template = dir.join("%(title).120B.%(ext)s");
    let mut cmd = Command::new(exe(tools, "yt-dlp"));
    cmd.args(["--no-playlist", "--no-colors", "--newline", "--progress", "--windows-filenames", "--no-mtime"])
        .args(["-x", "--audio-format", "mp3", "--audio-quality", "0"])
        .args(["--embed-metadata", "--embed-thumbnail", "--convert-thumbnails", "jpg"])
        .args(["--progress-template", "download:NAPH %(progress._percent_str)s"])
        .args(["--print", "after_move:filepath"])
        .arg("--ffmpeg-location")
        .arg(tools)
        .arg("-o")
        .arg(&template)
        .arg("--")
        .arg(url)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd.spawn().map_err(|e| format!("spawn: {e}"))?;
    let stdout = child.stdout.take().unwrap();
    let stderr = child.stderr.take().unwrap();

    let err_task = tokio::spawn(async move {
        let mut last_error = None;
        let mut lines = BufReader::new(stderr).lines();
        while let Ok(Some(l)) = lines.next_line().await {
            if let Some(m) = l.strip_prefix("ERROR:") {
                last_error = Some(m.trim().to_string());
            }
        }
        last_error
    });

    let mut path = None;
    let mut lines = BufReader::new(stdout).lines();
    let mut converting = false;
    while let Ok(Some(l)) = lines.next_line().await {
        if let Some(p) = parse_progress(&l) {
            emit(app, "download", Some(p));
            if p >= 99.9 && !converting {
                converting = true;
                emit(app, "convert", None);
            }
        } else if l.starts_with('[') && (l.contains("ExtractAudio") || l.contains("Metadata") || l.contains("Thumbnails")) {
            emit(app, "convert", None);
        } else if !l.starts_with('[') && Path::new(l.trim()).is_file() {
            path = Some(PathBuf::from(l.trim()));
        }
    }
    let status = child.wait().await.map_err(|e| e.to_string())?;
    let error = err_task.await.ok().flatten();
    if !status.success() {
        return Ok(Run { path: None, error: Some(error.unwrap_or_else(|| format!("çıkış kodu {:?}", status.code()))) });
    }
    Ok(Run { path, error })
}

/// `dir` içindeki mp3 dosyaları ve değişme zamanları (yt-dlp'nin yazdığı yol okunamazsa yeni dosyayı bulmak için).
fn mp3_snapshot(dir: &Path) -> std::collections::HashMap<PathBuf, std::time::SystemTime> {
    let mut m = std::collections::HashMap::new();
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let p = e.path();
            if p.extension().and_then(|x| x.to_str()).map_or(false, |x| x.eq_ignore_ascii_case("mp3")) {
                if let Ok(t) = e.metadata().and_then(|md| md.modified()) {
                    m.insert(p, t);
                }
            }
        }
    }
    m
}

/// Çalıştırmadan önce yoktu ya da sonradan değişti: yeni inen MP3.
fn newest_new_mp3(dir: &Path, before: &std::collections::HashMap<PathBuf, std::time::SystemTime>) -> Option<PathBuf> {
    mp3_snapshot(dir)
        .into_iter()
        .filter(|(p, t)| before.get(p).map_or(true, |b| t > b))
        .max_by_key(|(_, t)| *t)
        .map(|(p, _)| p)
}

/// yt-dlp'yi kendi kendine günceller (site değişince eski sürümler bozulur).
async fn self_update(tools: &Path) {
    let mut cmd = Command::new(exe(tools, "yt-dlp"));
    cmd.arg("-U").stdout(Stdio::null()).stderr(Stdio::null()).stdin(Stdio::null());
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let _ = tokio::time::timeout(Duration::from_secs(90), async {
        if let Ok(mut c) = cmd.spawn() {
            let _ = c.wait().await;
        }
    })
    .await;
}

/// Bağlantıdaki şarkıyı MP3 olarak `dir` klasörüne indirir, dosyanın yolunu döndürür.
pub async fn download(app: &AppHandle, tools: &Path, dir: &Path, url: &str) -> Result<PathBuf, String> {
    ensure_tools(app, tools).await?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    emit(app, "download", Some(0.0));
    let before = mp3_snapshot(dir);
    let mut run = run_ytdlp(app, tools, dir, url).await?;
    // Yazdırılan yol bazen dönüştürme öncesi uzantıyı gösterir: yoksa klasördeki yeni MP3'ü bul.
    if !run.path.as_ref().map_or(false, |p| p.is_file() && p.extension().map_or(false, |e| e.eq_ignore_ascii_case("mp3"))) {
        run.path = newest_new_mp3(dir, &before);
    }
    if run.path.is_none() {
        // Eski yt-dlp sürümü siteyi çözemiyor olabilir: güncelle ve bir kez daha dene.
        self_update(tools).await;
        emit(app, "download", Some(0.0));
        run = run_ytdlp(app, tools, dir, url).await?;
        run.path = newest_new_mp3(dir, &before);
    }
    match run.path {
        Some(p) => Ok(p),
        None => Err(classify_error(&run.error.unwrap_or_else(|| "yt-dlp bir MP3 üretmedi (ffmpeg ya da site sorunu)".into()))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_media_urls() {
        assert!(is_media_url("https://www.youtube.com/watch?v=abc"));
        assert!(is_media_url("https://youtu.be/abc"));
        assert!(is_media_url("https://music.youtube.com/watch?v=abc"));
        assert!(is_media_url("https://m.soundcloud.com/a/b"));
        assert!(is_media_url("https://on.soundcloud.com/xyz"));
        assert!(!is_media_url("https://open.spotify.com/track/x"));
        assert!(!is_media_url("https://notyoutube.com/x"));
        assert!(!is_media_url("youtube.com/watch"));
    }

    #[test]
    fn parses_progress() {
        assert_eq!(parse_progress("NAPH  12.3%"), Some(12.3));
        assert_eq!(parse_progress("NAPH 100%"), Some(100.0));
        assert_eq!(parse_progress("[download] 12%"), None);
    }

    #[test]
    fn classifies_errors() {
        assert_eq!(classify_error("[youtube] x: Private video. Sign in"), "media_private");
        assert_eq!(classify_error("Video unavailable"), "media_unavailable");
        assert!(classify_error("something odd").starts_with("media_failed:"));
    }
}
