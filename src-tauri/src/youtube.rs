//! İsteğe bağlı YouTube / YouTube Music hesabı bağlama (Google OAuth, PKCE).
//!
//! Ayarlardan açılmadıkça hiçbir şey yapmaz. Bağlanınca kullanıcının kendi
//! YouTube oynatma listeleri (YouTube Music'te oluşturdukları dahil) ve beğendiği
//! şarkılar YouTube Data API ile okunur; şarkılar Kasetçalar'ın mevcut yt-dlp
//! indirmesiyle MP3 olarak iner. Böylece özel (gizli) listeler de indirilebilir.
//!
//! Yalnız okuma izni istenir (youtube.readonly). Jetonlar config klasöründe durur.

use crate::auth::{challenge, page, parse_callback, random_string};
use crate::store::{log_line, now_secs, read_json, write_json, Dirs};
use crate::ytdl::{PlaylistEntry, PLAYLIST_MAX};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const REVOKE_URL: &str = "https://oauth2.googleapis.com/revoke";
const API: &str = "https://www.googleapis.com/youtube/v3";
const SCOPE: &str = "https://www.googleapis.com/auth/youtube.readonly";

/// Beğenilen videolar listesinin kimliği (YouTube Music'te beğenilen şarkılar da buraya düşer).
pub const LIKED_ID: &str = "LL";

/// Derlemeye gömülü Google OAuth kaydı (Google Cloud > Kimlik bilgileri > "Masaüstü uygulaması").
/// Masaüstü kayıtlarında gizli anahtar gerçekten gizli sayılmaz (Google'ın kendi belgesi de öyle der).
fn builtin_client() -> Option<(&'static str, &'static str)> {
    let id = option_env!("DALGA_YT_CLIENT_ID").map(str::trim).filter(|s| valid_client_id(s))?;
    Some((id, option_env!("DALGA_YT_CLIENT_SECRET").map(str::trim).unwrap_or("")))
}

pub fn valid_client_id(id: &str) -> bool {
    let id = id.trim();
    id.ends_with(".apps.googleusercontent.com") && id.len() > 30 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.' || c == '_')
}

#[derive(Serialize, Deserialize, Default, Clone)]
struct Tokens {
    /// Kullanıcının kendi girdiği kayıt (gömülü kayıt yoksa gerekir).
    client_id: Option<String>,
    client_secret: Option<String>,
    access_token: Option<String>,
    refresh_token: Option<String>,
    /// Unix saniye.
    expires_at: i64,
    /// Bağlı kanalın adı (ayarlarda gösterilir).
    channel: Option<String>,
}

#[derive(Serialize)]
pub struct YtStatus {
    pub logged_in: bool,
    pub channel: Option<String>,
    /// Bu derlemede gömülü bir Google kaydı var mı (yoksa kullanıcı kendi Client ID'sini girer).
    pub builtin: bool,
    /// Kullanıcının girdiği Client ID (varsa).
    pub client_id: Option<String>,
}

#[derive(Serialize, Clone)]
pub struct YtPlaylist {
    pub id: String,
    pub title: String,
    pub count: u32,
    pub thumb: Option<String>,
    /// İndirme ve "Playlisti güncelle" için saklanan bağlantı.
    pub url: String,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: i64,
}

pub struct YouTube {
    path: std::path::PathBuf,
    dirs: Dirs,
    tokens: Mutex<Tokens>,
    cancel: Mutex<Option<oneshot::Sender<()>>>,
    refresh_lock: tokio::sync::Mutex<()>,
    http: reqwest::Client,
}

/// Bir listenin YouTube bağlantısı.
pub fn playlist_url(id: &str) -> String {
    format!("https://www.youtube.com/playlist?list={id}")
}

/// Bağlantıdaki `list=` kimliği.
pub fn list_id(raw: &str) -> Option<String> {
    let u = url::Url::parse(raw.trim()).ok()?;
    u.query_pairs().find(|(k, _)| k == "list").map(|(_, v)| v.trim().to_string()).filter(|v| !v.is_empty())
}

fn api_error(status: reqwest::StatusCode, body: &str) -> String {
    let v: serde_json::Value = serde_json::from_str(body).unwrap_or_default();
    let reason = v["error"]["errors"][0]["reason"].as_str().unwrap_or("");
    let msg = v["error"]["message"].as_str().unwrap_or("");
    if status.as_u16() == 401 {
        return "yt_session_expired".into();
    }
    if reason == "quotaExceeded" || reason == "rateLimitExceeded" {
        return "yt_quota".into();
    }
    if reason == "playlistNotFound" || status.as_u16() == 404 {
        return "yt_playlist_not_found".into();
    }
    format!("yt_api: {} {msg}", status.as_u16())
}

/// playlistItems yanıtından indirilecek videoları çıkarır (özel/silinmiş olanlar atlanır).
fn parse_items(v: &serde_json::Value, out: &mut Vec<PlaylistEntry>) {
    for it in v["items"].as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
        let sn = &it["snippet"];
        let Some(id) = sn["resourceId"]["videoId"].as_str().map(str::trim) else { continue };
        if id.len() != 11 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
            continue;
        }
        let title = sn["title"].as_str().unwrap_or("").trim().to_string();
        if title == "Private video" || title == "Deleted video" {
            continue;
        }
        if out.iter().any(|x| x.id == id) {
            continue;
        }
        out.push(PlaylistEntry { id: id.to_string(), title });
        if out.len() >= PLAYLIST_MAX {
            return;
        }
    }
}

fn best_thumb(sn: &serde_json::Value) -> Option<String> {
    ["medium", "high", "default"].iter().find_map(|k| sn["thumbnails"][k]["url"].as_str().map(String::from))
}

impl YouTube {
    pub fn load(dirs: &Dirs) -> Self {
        let path = dirs.config.join("youtube_auth.json");
        YouTube {
            tokens: Mutex::new(read_json(&path)),
            path,
            dirs: dirs.clone(),
            cancel: Mutex::new(None),
            refresh_lock: tokio::sync::Mutex::new(()),
            http: reqwest::Client::builder().timeout(Duration::from_secs(20)).build().expect("http istemcisi"),
        }
    }

    fn save(&self, t: &Tokens) -> Result<(), String> {
        write_json(&self.path, t)
    }

    /// Kullanılacak kayıt: kullanıcının girdiği, yoksa gömülü olan.
    fn client(&self) -> Option<(String, String)> {
        let t = self.tokens.lock().unwrap();
        if let Some(id) = t.client_id.clone().filter(|s| valid_client_id(s)) {
            return Some((id, t.client_secret.clone().unwrap_or_default()));
        }
        builtin_client().map(|(i, s)| (i.to_string(), s.to_string()))
    }

    pub fn status(&self) -> YtStatus {
        let t = self.tokens.lock().unwrap();
        YtStatus { logged_in: t.refresh_token.is_some(), channel: t.channel.clone(), builtin: builtin_client().is_some(), client_id: t.client_id.clone() }
    }

    /// Kendi Google kaydını girer (boş = gömülü kayda dön). Kayıt değişirse oturum kapanır.
    pub fn set_client(&self, id: &str, secret: &str) -> Result<(), String> {
        let (id, secret) = (id.trim(), secret.trim());
        if !id.is_empty() && !valid_client_id(id) {
            return Err("yt_client_invalid".into());
        }
        let mut t = self.tokens.lock().unwrap();
        let new_id = (!id.is_empty()).then(|| id.to_string());
        if t.client_id != new_id {
            *t = Tokens::default();
        }
        t.client_id = new_id;
        t.client_secret = (!secret.is_empty()).then(|| secret.to_string());
        self.save(&t)
    }

    pub fn logout(&self) -> Result<(), String> {
        let mut t = self.tokens.lock().unwrap();
        // İzni Google'da da geri al (en iyi çaba, beklenmez).
        if let Some(tok) = t.refresh_token.clone().or_else(|| t.access_token.clone()) {
            let http = self.http.clone();
            tauri::async_runtime::spawn(async move {
                let _ = http.post(REVOKE_URL).form(&[("token", tok.as_str())]).send().await;
            });
        }
        *t = Tokens { client_id: t.client_id.take(), client_secret: t.client_secret.take(), ..Default::default() };
        log_line(&self.dirs, "youtube: logged out");
        self.save(&t)
    }

    pub fn cancel_login(&self) {
        if let Some(tx) = self.cancel.lock().unwrap().take() {
            let _ = tx.send(());
        }
    }

    /// Tarayıcıda Google'ın izin sayfasını açar, yerel geri dönüşü bekler (en çok 5 dakika).
    pub async fn login(&self, open_url: impl Fn(&str) -> Result<(), String>) -> Result<(), String> {
        let (client_id, secret) = self.client().ok_or("yt_client_missing")?;
        self.cancel_login();
        // Google masaüstü kayıtları 127.0.0.1'in her portuna izin verir: boş bir port seç.
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.map_err(|e| format!("port_busy: {e}"))?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let redirect = format!("http://127.0.0.1:{port}/callback");
        let verifier = random_string(96);
        let state = random_string(24);
        let mut url = url::Url::parse(AUTH_URL).unwrap();
        url.query_pairs_mut()
            .append_pair("client_id", &client_id)
            .append_pair("response_type", "code")
            .append_pair("redirect_uri", &redirect)
            .append_pair("scope", SCOPE)
            .append_pair("code_challenge_method", "S256")
            .append_pair("code_challenge", &challenge(&verifier))
            .append_pair("state", &state)
            .append_pair("access_type", "offline")
            .append_pair("prompt", "consent select_account");
        open_url(url.as_str())?;

        let (tx, mut rx) = oneshot::channel();
        *self.cancel.lock().unwrap() = Some(tx);
        let deadline = tokio::time::sleep(Duration::from_secs(300));
        tokio::pin!(deadline);
        let code = loop {
            tokio::select! {
                _ = &mut deadline => return Err("login_timeout".into()),
                _ = &mut rx => return Err("login_cancelled".into()),
                conn = listener.accept() => {
                    let Ok((mut sock, _)) = conn else { continue };
                    let mut buf = vec![0u8; 8192];
                    let n = match tokio::time::timeout(Duration::from_secs(5), sock.read(&mut buf)).await {
                        Ok(Ok(n)) => n,
                        _ => continue,
                    };
                    let req = String::from_utf8_lossy(&buf[..n]).to_string();
                    let Some(params) = parse_callback(&req) else {
                        let _ = sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                        continue;
                    };
                    let get = |k: &str| params.iter().find(|(a, _)| a == k).map(|(_, v)| v.clone());
                    if let Some(err) = get("error") {
                        let _ = sock.write_all(page("BAĞLANMADI", "YouTube hesabına izin verilmedi. Naphian'a dönüp yeniden deneyebilirsin.").as_bytes()).await;
                        return Err(format!("login_denied: {err}"));
                    }
                    if get("state").as_deref() != Some(state.as_str()) {
                        let _ = sock.write_all(page("HATA", "Bu bağlantı bu giriş denemesine ait değil.").as_bytes()).await;
                        continue;
                    }
                    let Some(code) = get("code") else { continue };
                    let _ = sock.write_all(page("YOUTUBE BAĞLANDI", "Bu sekmeyi kapatıp Naphian'a dönebilirsin.").as_bytes()).await;
                    let _ = sock.shutdown().await;
                    break code;
                }
            }
        };
        self.cancel.lock().unwrap().take();

        let mut form = vec![
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", redirect.as_str()),
            ("client_id", client_id.as_str()),
            ("code_verifier", verifier.as_str()),
        ];
        if !secret.is_empty() {
            form.push(("client_secret", secret.as_str()));
        }
        let resp = self.http.post(TOKEN_URL).form(&form).send().await.map_err(|e| format!("network: {e}"))?;
        let tok = self.read_token(resp).await?;
        {
            let mut t = self.tokens.lock().unwrap();
            t.access_token = Some(tok.access_token);
            t.refresh_token = tok.refresh_token.or(t.refresh_token.take());
            t.expires_at = now_secs() + tok.expires_in;
            if t.refresh_token.is_none() {
                return Err("yt_no_refresh".into());
            }
            self.save(&t)?;
        }
        // Kanal adı yalnız gösterim için; alınamazsa giriş yine geçerli.
        if let Ok(v) = self.get("channels?part=snippet&mine=true").await {
            let name = v["items"][0]["snippet"]["title"].as_str().map(String::from);
            let mut t = self.tokens.lock().unwrap();
            t.channel = name;
            let _ = self.save(&t);
        }
        log_line(&self.dirs, "youtube: logged in");
        Ok(())
    }

    async fn read_token(&self, resp: reqwest::Response) -> Result<TokenResponse, String> {
        let status = resp.status();
        let text = resp.text().await.map_err(|e| format!("network: {e}"))?;
        if status.is_success() {
            return serde_json::from_str(&text).map_err(|e| format!("bad_token_response: {e}"));
        }
        let v: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
        let msg = format!("{}: {}", v["error"].as_str().unwrap_or("http"), v["error_description"].as_str().unwrap_or(status.as_str()));
        log_line(&self.dirs, &format!("youtube: token error {msg}"));
        Err(format!("token_error: {msg}"))
    }

    /// Geçerli erişim jetonu; süresi dolmak üzereyse yenilenir.
    async fn token(&self) -> Result<String, String> {
        let fresh = |t: &Tokens| (t.expires_at - 60 > now_secs()).then(|| t.access_token.clone()).flatten();
        {
            let t = self.tokens.lock().unwrap();
            if t.refresh_token.is_none() {
                return Err("yt_not_logged_in".into());
            }
            if let Some(a) = fresh(&t) {
                return Ok(a);
            }
        }
        let _guard = self.refresh_lock.lock().await;
        let refresh = {
            let t = self.tokens.lock().unwrap();
            if let Some(a) = fresh(&t) {
                return Ok(a);
            }
            t.refresh_token.clone().ok_or("yt_not_logged_in")?
        };
        let (client_id, secret) = self.client().ok_or("yt_client_missing")?;
        let mut form = vec![("grant_type", "refresh_token"), ("refresh_token", refresh.as_str()), ("client_id", client_id.as_str())];
        if !secret.is_empty() {
            form.push(("client_secret", secret.as_str()));
        }
        let resp = self.http.post(TOKEN_URL).form(&form).send().await.map_err(|e| format!("network: {e}"))?;
        match self.read_token(resp).await {
            Ok(tok) => {
                let mut t = self.tokens.lock().unwrap();
                // Yenileme sürerken hesap çıkarıldıysa eski oturum geri gelmesin.
                if t.refresh_token.as_deref() != Some(refresh.as_str()) {
                    return Err("yt_not_logged_in".into());
                }
                t.access_token = Some(tok.access_token.clone());
                if tok.refresh_token.is_some() {
                    t.refresh_token = tok.refresh_token;
                }
                t.expires_at = now_secs() + tok.expires_in;
                self.save(&t)?;
                Ok(tok.access_token)
            }
            Err(e) if e.contains("invalid_grant") => {
                // İzin geri alınmış ya da süresi dolmuş: yeniden bağlanmak gerekir.
                let mut t = self.tokens.lock().unwrap();
                if t.refresh_token.as_deref() == Some(refresh.as_str()) {
                    *t = Tokens { client_id: t.client_id.take(), client_secret: t.client_secret.take(), ..Default::default() };
                    let _ = self.save(&t);
                }
                Err("yt_session_expired".into())
            }
            Err(e) => Err(e),
        }
    }

    async fn get(&self, path: &str) -> Result<serde_json::Value, String> {
        let token = self.token().await?;
        let resp = self.http.get(format!("{API}/{path}")).bearer_auth(token).send().await.map_err(|e| format!("network: {e}"))?;
        let status = resp.status();
        let text = resp.text().await.map_err(|e| format!("network: {e}"))?;
        if !status.is_success() {
            let e = api_error(status, &text);
            log_line(&self.dirs, &format!("youtube: {path} -> {e}"));
            return Err(e);
        }
        serde_json::from_str(&text).map_err(|e| format!("yt_api: {e}"))
    }

    /// Hesabın oynatma listeleri; en başta "Beğenilenler".
    pub async fn playlists(&self) -> Result<Vec<YtPlaylist>, String> {
        let mut out = vec![YtPlaylist { id: LIKED_ID.into(), title: "Beğenilenler".into(), count: 0, thumb: None, url: playlist_url(LIKED_ID) }];
        let mut page_token = String::new();
        for _ in 0..10 {
            let v = self.get(&format!("playlists?part=snippet,contentDetails&mine=true&maxResults=50&pageToken={page_token}")).await?;
            for it in v["items"].as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
                let Some(id) = it["id"].as_str() else { continue };
                out.push(YtPlaylist {
                    id: id.to_string(),
                    title: it["snippet"]["title"].as_str().unwrap_or("YouTube listesi").to_string(),
                    count: it["contentDetails"]["itemCount"].as_u64().unwrap_or(0) as u32,
                    thumb: best_thumb(&it["snippet"]),
                    url: playlist_url(id),
                });
            }
            match v["nextPageToken"].as_str() {
                Some(t) => page_token = t.to_string(),
                None => break,
            }
        }
        Ok(out)
    }

    /// Listenin adı ve videoları (özel listeler dahil, hesabın izniyle).
    pub async fn playlist_entries(&self, id: &str) -> Result<(String, Vec<PlaylistEntry>), String> {
        let enc: String = url::form_urlencoded::byte_serialize(id.as_bytes()).collect();
        let name = if id == LIKED_ID {
            "Beğenilenler".to_string()
        } else {
            let v = self.get(&format!("playlists?part=snippet&id={enc}")).await?;
            v["items"][0]["snippet"]["title"].as_str().unwrap_or("YouTube listesi").to_string()
        };
        let mut out = Vec::new();
        let mut page_token = String::new();
        while out.len() < PLAYLIST_MAX {
            let v = self.get(&format!("playlistItems?part=snippet&playlistId={enc}&maxResults=50&pageToken={page_token}")).await?;
            parse_items(&v, &mut out);
            match v["nextPageToken"].as_str() {
                Some(t) => page_token = t.to_string(),
                None => break,
            }
        }
        if out.is_empty() {
            return Err("playlist_empty".into());
        }
        Ok((name, out))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_client_ids() {
        assert!(valid_client_id("123456789012-abcdefghijklmnop.apps.googleusercontent.com"));
        assert!(!valid_client_id("abc"));
        assert!(!valid_client_id("6ec36aa699be491098275e8303f33066"));
    }

    #[test]
    fn reads_list_id() {
        assert_eq!(list_id("https://music.youtube.com/playlist?list=PLabc").as_deref(), Some("PLabc"));
        assert_eq!(list_id("https://www.youtube.com/watch?v=x&list=LL").as_deref(), Some("LL"));
        assert_eq!(list_id("https://www.youtube.com/watch?v=x"), None);
    }

    #[test]
    fn parses_playlist_items() {
        let v: serde_json::Value = serde_json::from_str(
            r#"{"items":[
                {"snippet":{"title":"Şarkı","resourceId":{"videoId":"aaaaaaaaaaa"}}},
                {"snippet":{"title":"Private video","resourceId":{"videoId":"bbbbbbbbbbb"}}},
                {"snippet":{"title":"Kısa","resourceId":{"videoId":"short"}}},
                {"snippet":{"title":"Tekrar","resourceId":{"videoId":"aaaaaaaaaaa"}}}
            ]}"#,
        )
        .unwrap();
        let mut out = Vec::new();
        parse_items(&v, &mut out);
        assert_eq!(out, vec![PlaylistEntry { id: "aaaaaaaaaaa".into(), title: "Şarkı".into() }]);
    }

    #[test]
    fn maps_api_errors() {
        assert_eq!(api_error(reqwest::StatusCode::UNAUTHORIZED, ""), "yt_session_expired");
        assert_eq!(api_error(reqwest::StatusCode::FORBIDDEN, r#"{"error":{"errors":[{"reason":"quotaExceeded"}]}}"#), "yt_quota");
    }
}
