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
        // bağlantı donarsa indirme sonsuza kadar beklemesin
        .read_timeout(Duration::from_secs(60))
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
            // Yarıda kalan çıkarma (uygulama kapandı, disk doldu) "kurulu" sanılmasın: bitince yerine geçer
            let dest = tools.join(&base);
            let part = dest.with_extension("part");
            let mut out = std::fs::File::create(&part).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
            drop(out);
            std::fs::rename(&part, &dest).map_err(|e| e.to_string())?;
            if base == "ffmpeg.exe" {
                found = true;
            }
        }
    }
    if found { Ok(()) } else { Err("ffmpeg_missing_in_zip".into()) }
}

/// yt-dlp ve ffmpeg yoksa indirir.
pub(crate) async fn ensure_tools(app: &AppHandle, tools: &Path) -> Result<(), String> {
    if !cfg!(windows) {
        return Err("windows_only".into());
    }
    std::fs::create_dir_all(tools).map_err(|e| e.to_string())?;
    let ytdlp = exe(tools, "yt-dlp");
    if !ytdlp.exists() {
        emit(app, "tools", Some(0.0));
        http_download(app, YTDLP_URL, &ytdlp).await?;
    }
    if !exe(tools, "ffmpeg").exists() || !exe(tools, "ffprobe").exists() {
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

async fn run_ytdlp(app: &AppHandle, tools: &Path, dir: &Path, url: &str, name_tpl: &str) -> Result<Run, String> {
    let template = dir.join(name_tpl);
    let mut cmd = Command::new(exe(tools, "yt-dlp"));
    // utf-8: Türkçe Windows'ta yt-dlp yoksa kendi kod sayfasıyla yazar, "ş/ğ/ı" geçen satırda okuma dururdu.
    cmd.args(["--encoding", "utf-8", "--no-playlist", "--no-colors", "--newline", "--progress", "--windows-filenames", "--no-mtime"])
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
    // Ad yalnız başlık olsaydı aynı adlı başka bir şarkı ("Intro") inmez, yt-dlp eski dosyayı döndürürdü.
    download_named(app, tools, dir, url, "%(title).100B [%(id).40B].%(ext)s", true).await
}

/// `download` ile aynı; dosya adı şablonu ve başarısızlıkta yt-dlp'nin güncellenip yeniden denenmesi seçilebilir.
async fn download_named(app: &AppHandle, tools: &Path, dir: &Path, url: &str, name_tpl: &str, allow_update: bool) -> Result<PathBuf, String> {
    ensure_tools(app, tools).await?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    emit(app, "download", Some(0.0));
    let before = mp3_snapshot(dir);
    let mut run = run_ytdlp(app, tools, dir, url, name_tpl).await?;
    // Yazdırılan yol bazen dönüştürme öncesi uzantıyı gösterir: yoksa klasördeki yeni MP3'ü bul.
    if !run.path.as_ref().map_or(false, |p| p.is_file() && p.extension().map_or(false, |e| e.eq_ignore_ascii_case("mp3"))) {
        run.path = newest_new_mp3(dir, &before);
    }
    if run.path.is_none() && allow_update {
        // Eski yt-dlp sürümü siteyi çözemiyor olabilir: güncelle ve bir kez daha dene.
        self_update(tools).await;
        emit(app, "download", Some(0.0));
        run = run_ytdlp(app, tools, dir, url, name_tpl).await?;
        run.path = newest_new_mp3(dir, &before);
    }
    match run.path {
        Some(p) => Ok(p),
        None => Err(classify_error(&run.error.unwrap_or_else(|| "yt-dlp bir MP3 üretmedi (ffmpeg ya da site sorunu)".into()))),
    }
}


// ---- YouTube oynatma listeleri ----

/// Listedeki tek bir video.
#[derive(Debug, Clone, PartialEq)]
pub struct PlaylistEntry {
    pub id: String,
    pub title: String,
}

/// Bir listede en çok bu kadar şarkı indirilir (YouTube "mix" listeleri sonsuza yakın uzar).
pub const PLAYLIST_MAX: usize = 500;

/// YouTube oynatma listesi bağlantısı mı? (`/playlist?list=…` ya da `watch?v=…&list=…`)
pub fn is_playlist_url(raw: &str) -> bool {
    let Ok(u) = url::Url::parse(raw.trim()) else { return false };
    let host = u.host_str().unwrap_or("").to_ascii_lowercase();
    let yt = ["youtube.com", "youtu.be", "music.youtube.com"].iter().any(|h| host == *h || host.ends_with(&format!(".{h}")));
    yt && u.query_pairs().any(|(k, v)| k == "list" && !v.trim().is_empty())
}

/// Listedeki bir videonun tek başına indirme bağlantısı.
pub fn entry_url(id: &str) -> String {
    format!("https://www.youtube.com/watch?v={id}")
}

/// yt-dlp'nin `-J --flat-playlist` çıktısından liste adını ve videoları çıkarır.
/// Özel ya da silinmiş videolar atlanır.
fn parse_playlist(json: &str) -> Result<(String, Vec<PlaylistEntry>), String> {
    let v: serde_json::Value = serde_json::from_str(json).map_err(|e| format!("media_failed:liste okunamadı ({e})"))?;
    let title = v.get("title").and_then(|t| t.as_str()).unwrap_or("").trim().to_string();
    let mut out: Vec<PlaylistEntry> = Vec::new();
    for e in v.get("entries").and_then(|e| e.as_array()).map(|a| a.as_slice()).unwrap_or(&[]) {
        let Some(id) = e.get("id").and_then(|x| x.as_str()) else { continue };
        let id = id.trim();
        // YouTube video kimliği: 11 karakter, harf/rakam/-/_
        if id.len() != 11 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
            continue;
        }
        let t = e.get("title").and_then(|x| x.as_str()).unwrap_or("").trim().to_string();
        if t == "[Private video]" || t == "[Deleted video]" {
            continue;
        }
        if out.iter().any(|x| x.id == id) {
            continue;
        }
        out.push(PlaylistEntry { id: id.to_string(), title: t });
        if out.len() >= PLAYLIST_MAX {
            break;
        }
    }
    if out.is_empty() {
        return Err("playlist_empty".into());
    }
    Ok((if title.is_empty() { "YouTube listesi".into() } else { title }, out))
}

async fn fetch_playlist_json(tools: &Path, url: &str) -> Result<(bool, String, Option<String>), String> {
    let mut cmd = Command::new(exe(tools, "yt-dlp"));
    cmd.args(["--encoding", "utf-8", "--flat-playlist", "--yes-playlist", "-J", "--no-warnings", "--no-colors"])
        .args(["--playlist-end", &PLAYLIST_MAX.to_string()])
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
    let out = tokio::time::timeout(Duration::from_secs(120), cmd.output())
        .await
        .map_err(|_| "network".to_string())?
        .map_err(|e| format!("spawn: {e}"))?;
    let err = String::from_utf8_lossy(&out.stderr)
        .lines()
        .filter_map(|l| l.strip_prefix("ERROR:").map(|m| m.trim().to_string()))
        .last();
    Ok((out.status.success(), String::from_utf8_lossy(&out.stdout).into_owned(), err))
}

/// Oynatma listesinin adını ve videolarını getirir (indirmeden).
pub async fn playlist_entries(app: &AppHandle, tools: &Path, url: &str) -> Result<(String, Vec<PlaylistEntry>), String> {
    ensure_tools(app, tools).await?;
    emit(app, "list", None);
    let (mut ok, mut json, mut err) = fetch_playlist_json(tools, url).await?;
    if !ok || json.trim().is_empty() {
        self_update(tools).await;
        (ok, json, err) = fetch_playlist_json(tools, url).await?;
    }
    if !ok || json.trim().is_empty() {
        return Err(classify_error(&err.unwrap_or_else(|| "liste okunamadı".into())));
    }
    parse_playlist(&json)
}

/// Bu videonun daha önce (liste indirmesiyle) inmiş MP3'ü: dosya adı "… [kimlik].mp3".
pub fn find_downloaded(dir: &Path, video_id: &str) -> Option<PathBuf> {
    // Kimlik büyük/küçük harfe duyarlı; yalnız uzantı duyarsız karşılaştırılır.
    let tail = format!("[{video_id}]");
    std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).find(|p| {
        p.extension().and_then(|x| x.to_str()).map_or(false, |x| x.eq_ignore_ascii_case("mp3"))
            && p.file_stem().and_then(|n| n.to_str()).map_or(false, |n| n.ends_with(&tail))
    })
}

/// Listedeki tek bir videoyu indirir. Dosya adında video kimliği olur, böylece liste
/// yeniden indirilince aynı şarkı tekrar inmez. `allow_update`: başarısızlıkta yt-dlp güncellensin mi.
pub async fn download_entry(app: &AppHandle, tools: &Path, dir: &Path, video_id: &str, allow_update: bool) -> Result<PathBuf, String> {
    if let Some(p) = find_downloaded(dir, video_id) {
        return Ok(p);
    }
    download_named(app, tools, dir, &entry_url(video_id), "%(title).100B [%(id)s].%(ext)s", allow_update).await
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
    fn detects_playlists() {
        assert!(is_playlist_url("https://www.youtube.com/playlist?list=PLabc"));
        assert!(is_playlist_url("https://www.youtube.com/watch?v=abc&list=PLabc&index=2"));
        assert!(is_playlist_url("https://music.youtube.com/playlist?list=OLAK5uy"));
        assert!(!is_playlist_url("https://www.youtube.com/watch?v=abc"));
        assert!(!is_playlist_url("https://soundcloud.com/a/sets/b?list=x"));
        assert!(!is_playlist_url("https://www.youtube.com/playlist?list="));
    }

    #[test]
    fn parses_playlist_json() {
        let j = r#"{"title":"Yol","entries":[
            {"id":"dQw4w9WgXcQ","title":"Bir"},
            {"id":"aaaaaaaaaaa","title":"[Private video]"},
            {"id":"dQw4w9WgXcQ","title":"Bir tekrar"},
            {"id":"kısa","title":"x"},
            {"id":"bbbbbbbbb_-","title":"İki"}]}"#;
        let (t, e) = parse_playlist(j).unwrap();
        assert_eq!(t, "Yol");
        assert_eq!(e.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), vec!["dQw4w9WgXcQ", "bbbbbbbbb_-"]);
        assert_eq!(parse_playlist(r#"{"title":"Boş","entries":[]}"#).unwrap_err(), "playlist_empty");
        assert_eq!(parse_playlist(r#"{"entries":[{"id":"ccccccccccc"}]}"#).unwrap().0, "YouTube listesi");
    }

    #[test]
    fn finds_downloaded_entry() {
        let d = std::env::temp_dir().join(format!("naph-yt-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("Şarkı [dQw4w9WgXcQ].mp3"), b"x").unwrap();
        assert!(find_downloaded(&d, "dQw4w9WgXcQ").is_some());
        assert!(find_downloaded(&d, "bbbbbbbbbbb").is_none());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn classifies_errors() {
        assert_eq!(classify_error("[youtube] x: Private video. Sign in"), "media_private");
        assert_eq!(classify_error("Video unavailable"), "media_unavailable");
        assert!(classify_error("something odd").starts_with("media_failed:"));
    }
}
