//! Spotify Web API girişi: kullanıcının kendi Client ID'si ile OAuth PKCE.
//!
//! Akış: tarayıcıda Spotify'ın izin sayfası açılır, Spotify kullanıcıyı
//! http://127.0.0.1:5589/callback adresine geri yollar, burada küçük bir yerel
//! sunucu kodu yakalar ve jetonla değiştirir. Jetonlar config klasöründe durur.

use crate::store::{log_line, now_secs, read_json, write_json, Dirs};
use base64::Engine;
use rand::Rng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::Mutex;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

pub const REDIRECT_PORT: u16 = 5589;
pub const REDIRECT_URI: &str = "http://127.0.0.1:5589/callback";
const AUTH_URL: &str = "https://accounts.spotify.com/authorize";
const TOKEN_URL: &str = "https://accounts.spotify.com/api/token";

pub const SCOPES: &[&str] = &[
    "user-read-private",
    "user-library-read",
    "user-library-modify",
    "playlist-read-private",
    "playlist-read-collaborative",
    "playlist-modify-private",
    "playlist-modify-public",
    "user-read-recently-played",
    "user-top-read",
    "user-follow-read",
    "user-follow-modify",
    "user-read-playback-state",
    "user-modify-playback-state",
    "user-read-currently-playing",
    "user-read-playback-position",
    "ugc-image-upload",
];

#[derive(Serialize, Deserialize, Default, Clone)]
struct Tokens {
    client_id: Option<String>,
    access_token: Option<String>,
    refresh_token: Option<String>,
    /// Unix saniye.
    expires_at: i64,
    scope: Option<String>,
    /// Client ID kullanıcının kendi girdisi (Ayarlar/kurulum). Eski gömülü ortak kayıt kimliği
    /// olsa bile (ör. kayıtların sahibi aynı uygulamayı kendi API'si olarak girdiyse) silinmez.
    #[serde(default)]
    own: bool,
}

pub struct Auth {
    path: std::path::PathBuf,
    dirs: Dirs,
    tokens: Mutex<Tokens>,
    cancel: Mutex<Option<oneshot::Sender<()>>>,
    /// Aynı anda iki yenileme isteği gitmesin.
    refresh_lock: tokio::sync::Mutex<()>,
    http: reqwest::Client,
}

#[derive(Serialize)]
pub struct AuthStatus {
    pub client_id: Option<String>,
    pub logged_in: bool,
    pub redirect_uri: &'static str,
    pub scope_ok: bool,
    /// Client ID bu derlemeye gömülü mü (kullanıcı geliştirici uygulaması oluşturmaz).
    pub builtin: bool,
    /// Gömülü kayıtlardan hangisi kullanılıyor (1 = 1. API, 2 = 2. API). Gömülü değilse yok.
    pub api_slot: Option<u8>,
    /// Bu derlemede kaç gömülü Spotify kaydı var.
    pub api_slots: u8,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: i64,
    scope: Option<String>,
}

#[derive(Deserialize)]
struct TokenError {
    error: String,
    error_description: Option<String>,
}

/// 2. API: Spotify Developer Dashboard'daki ikinci kayıt. PKCE akışında Client ID gizli değildir
/// (her giriş adresinde görünür); derlemede DALGA_CLIENT_ID_2 ile değiştirilebilir.
const SECOND_CLIENT_ID: &str = "6ec36aa699be491098275e8303f33066";

/// Eskiden derlemeye gömülü ortak Spotify kayıtları (1. API ve 2. API). Spotify geliştirme
/// modunda kotayı geliştirici hesabı başına saydığı için ortak kayıt herkesi aynı kotaya
/// bağlıyordu; kaldırıldı. Bu kayıtlara bağlı eski oturumlar açılışta silinir, kullanıcı kendi
/// Client ID'sini girer.
fn legacy_shared_ids() -> Vec<&'static str> {
    let mut ids = Vec::new();
    if let Some(f) = option_env!("DALGA_CLIENT_ID").map(str::trim).filter(|s| valid_client_id(s)) {
        ids.push(f);
    }
    ids.push(option_env!("DALGA_CLIENT_ID_2").map(str::trim).filter(|s| valid_client_id(s)).unwrap_or(SECOND_CLIENT_ID));
    ids
}

fn is_legacy_shared(id: Option<&str>) -> bool {
    id.map_or(false, |id| legacy_shared_ids().iter().any(|b| b.eq_ignore_ascii_case(id)))
}

/// Gömülü (ortak) Spotify kaydı yok: herkes kendi Client ID'sini girer.
pub fn builtin_client_ids() -> Vec<&'static str> {
    Vec::new()
}

/// Bu Client ID gömülü kayıtlardan hangisi (1'den başlar).
fn builtin_slot(id: Option<&str>) -> Option<u8> {
    let id = id?;
    builtin_client_ids().iter().position(|b| b.eq_ignore_ascii_case(id)).map(|i| i as u8 + 1)
}

pub fn valid_client_id(id: &str) -> bool {
    id.len() == 32 && id.chars().all(|c| c.is_ascii_hexdigit())
}

pub(crate) fn random_string(len: usize) -> String {
    const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
    let mut rng = rand::thread_rng();
    (0..len).map(|_| CHARS[rng.gen_range(0..CHARS.len())] as char).collect()
}

pub(crate) fn challenge(verifier: &str) -> String {
    let hash = Sha256::digest(verifier.as_bytes());
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(hash)
}

/// "GET /callback?code=..&state=.. HTTP/1.1" satırından sorgu parametrelerini çıkar.
pub(crate) fn parse_callback(request: &str) -> Option<Vec<(String, String)>> {
    let line = request.lines().next()?;
    let target = line.split_whitespace().nth(1)?;
    let url = url::Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    if url.path() != "/callback" {
        return None;
    }
    Some(url.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect())
}

pub(crate) fn page(title: &str, body: &str) -> String {
    let html = format!(
        "<!doctype html><html lang=\"tr\"><head><meta charset=\"utf-8\"><title>Naphian</title>\
<style>body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#1b1410;color:#ffb54a;\
font:18px/1.5 'Courier New',monospace}}main{{max-width:460px;padding:28px;border:2px solid #6b4a2b;\
background:#120d0a;text-align:center}}h1{{font-size:22px;letter-spacing:3px;margin:0 0 12px}}</style></head>\
<body><main><h1>{title}</h1><p>{body}</p></main></body></html>"
    );
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html.len(),
        html
    )
}

impl Auth {
    pub fn load(dirs: &Dirs) -> Self {
        let path = dirs.config.join("spotify_auth.json");
        let mut tokens: Tokens = read_json(&path);
        if !tokens.own && is_legacy_shared(tokens.client_id.as_deref()) {
            // Ortak kayıt kaldırıldı: oturum kapanır, kullanıcı kendi Client ID'sini girer.
            tokens = Tokens::default();
            let _ = write_json(&path, &tokens);
            log_line(dirs, "auth: shared api removed, own client id required");
        }
        Auth {
            path,
            dirs: dirs.clone(),
            tokens: Mutex::new(tokens),
            cancel: Mutex::new(None),
            refresh_lock: tokio::sync::Mutex::new(()),
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(20))
                .build()
                .expect("http istemcisi"),
        }
    }

    fn save(&self, t: &Tokens) -> Result<(), String> {
        write_json(&self.path, t)
    }

    pub fn status(&self) -> AuthStatus {
        let t = self.tokens.lock().unwrap();
        let scope_ok = t
            .scope
            .as_deref()
            .map(|s| SCOPES.iter().all(|need| s.split(' ').any(|have| have == *need)))
            .unwrap_or(false);
        AuthStatus {
            client_id: t.client_id.clone(),
            logged_in: t.refresh_token.is_some(),
            redirect_uri: REDIRECT_URI,
            scope_ok,
            builtin: builtin_slot(t.client_id.as_deref()).is_some(),
            api_slot: builtin_slot(t.client_id.as_deref()),
            api_slots: builtin_client_ids().len() as u8,
        }
    }

    pub fn set_client_id(&self, id: &str) -> Result<(), String> {
        let id = id.trim();
        if !valid_client_id(id) {
            return Err("client_id_invalid".into());
        }
        let mut t = self.tokens.lock().unwrap();
        if t.client_id.as_deref() != Some(id) {
            // Başka bir uygulamaya geçildi: eski jetonlar geçersiz.
            *t = Tokens { client_id: Some(id.to_string()), own: true, ..Default::default() };
        }
        t.own = true;
        self.save(&t)
    }

    /// Gömülü kayıtlardan birine geç (1 = 1. API, 2 = 2. API). Kayıt değişirse oturum kapanır,
    /// çünkü jetonlar eski kayda aittir.
    pub fn use_api(&self, slot: u8) -> Result<(), String> {
        let ids = builtin_client_ids();
        let id = ids.get((slot as usize).wrapping_sub(1)).ok_or("api_slot_invalid")?;
        self.set_client_id(id)
    }

    pub fn logout(&self) -> Result<(), String> {
        let mut t = self.tokens.lock().unwrap();
        let client_id = t.client_id.take();
        let own = t.own;
        *t = Tokens { client_id, own, ..Default::default() };
        self.save(&t)
    }

    pub fn cancel_login(&self) {
        if let Some(tx) = self.cancel.lock().unwrap().take() {
            let _ = tx.send(());
        }
    }

    /// Tarayıcıda giriş sayfasını açar ve geri dönüşü bekler (en çok 5 dakika).
    ///
    /// Geliştirme modundaki bir Spotify kaydına yalnızca Dashboard'daki User Management
    /// listesinde olan hesaplar girebilir; listede olmayan hesap giriş yapar ama her istekte
    /// 403 alır. Gömülü kayıtla girişten sonra bu denetlenir: hesap o kaydın listesinde
    /// yoksa diğer gömülü kayıt bir kez denenir (tarayıcıda ikinci bir onay sayfası açılır).
    /// Kullanıcı hangi kayıtta kabul edilirse kalıcı olarak ona bağlı kalır.
    pub async fn login(&self, open_url: impl Fn(&str) -> Result<(), String>) -> Result<(), String> {
        let start = self.tokens.lock().unwrap().client_id.clone().ok_or("client_id_missing")?;
        let ids = builtin_client_ids();
        let mut order: Vec<String> = vec![start.clone()];
        if builtin_slot(Some(start.as_str())).is_some() {
            order.extend(ids.iter().filter(|b| !b.eq_ignore_ascii_case(&start)).map(|b| b.to_string()));
        }
        for (i, client_id) in order.iter().enumerate() {
            let tokens = self.authorize(client_id, &open_url).await?;
            let registered = self.user_registered(&tokens.access_token).await;
            if !registered {
                log_line(&self.dirs, &format!("auth: account not in user list of api {}", builtin_slot(Some(client_id.as_str())).unwrap_or(0)));
                if i + 1 < order.len() {
                    continue;
                }
                return Err("user_not_registered".into());
            }
            let mut t = self.tokens.lock().unwrap();
            t.client_id = Some(client_id.clone());
            t.access_token = Some(tokens.access_token);
            t.refresh_token = tokens.refresh_token;
            t.expires_at = now_secs() + tokens.expires_in;
            t.scope = tokens.scope;
            self.save(&t)?;
            log_line(&self.dirs, &format!("auth: logged in (api {})", builtin_slot(Some(client_id.as_str())).map_or("custom".to_string(), |s| s.to_string())));
            return Ok(());
        }
        Err("client_id_missing".into())
    }

    /// Hesap bu kaydın kullanıcı listesinde mi? Yalnızca açık bir 403 "hayır" sayılır;
    /// ağ hatası ya da istek sınırı girişi engellemez.
    async fn user_registered(&self, access_token: &str) -> bool {
        match self.http.get("https://api.spotify.com/v1/me").bearer_auth(access_token).send().await {
            Ok(r) => r.status() != reqwest::StatusCode::FORBIDDEN,
            Err(_) => true,
        }
    }

    /// Tek bir kayıtla PKCE girişi: tarayıcıyı açar, kodu yakalar, jetonla değiştirir.
    async fn authorize(&self, client_id: &str, open_url: &impl Fn(&str) -> Result<(), String>) -> Result<TokenResponse, String> {

        self.cancel_login();
        // Az önce iptal edilen giriş denemesi portu hemen bırakmayabilir: kısa süre yeniden dene
        // ("Giriş yap"a art arda basınca "port dolu" hatası çıkmasın).
        let mut bound = None;
        let mut bind_err = String::new();
        for attempt in 0..10 {
            match TcpListener::bind(("127.0.0.1", REDIRECT_PORT)).await {
                Ok(l) => {
                    bound = Some(l);
                    break;
                }
                Err(e) => {
                    bind_err = e.to_string();
                    if attempt < 9 {
                        tokio::time::sleep(Duration::from_millis(150)).await;
                    }
                }
            }
        }
        let listener = bound.ok_or_else(|| format!("port_busy: {bind_err}"))?;

        let verifier = random_string(96);
        let state = random_string(24);
        let mut url = url::Url::parse(AUTH_URL).unwrap();
        url.query_pairs_mut()
            .append_pair("client_id", client_id)
            .append_pair("response_type", "code")
            .append_pair("redirect_uri", REDIRECT_URI)
            .append_pair("code_challenge_method", "S256")
            .append_pair("code_challenge", &challenge(&verifier))
            .append_pair("state", &state)
            .append_pair("scope", &SCOPES.join(" "));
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
                        // favicon vb. istekler
                        let _ = sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                        continue;
                    };
                    let get = |k: &str| params.iter().find(|(a, _)| a == k).map(|(_, v)| v.clone());
                    if let Some(err) = get("error") {
                        let _ = sock.write_all(page("GİRİŞ YAPILMADI", "Spotify izin vermedi. Naphian'a dönüp yeniden deneyebilirsin.").as_bytes()).await;
                        return Err(format!("login_denied: {err}"));
                    }
                    if get("state").as_deref() != Some(state.as_str()) {
                        let _ = sock.write_all(page("HATA", "Bu bağlantı bu giriş denemesine ait değil.").as_bytes()).await;
                        continue;
                    }
                    let Some(code) = get("code") else { continue };
                    let _ = sock.write_all(page("GİRİŞ TAMAM", "Bu sekmeyi kapatıp Naphian'a dönebilirsin.").as_bytes()).await;
                    let _ = sock.shutdown().await;
                    break code;
                }
            }
        };
        self.cancel.lock().unwrap().take();

        let resp = self
            .http
            .post(TOKEN_URL)
            .form(&[
                ("grant_type", "authorization_code"),
                ("code", code.as_str()),
                ("redirect_uri", REDIRECT_URI),
                ("client_id", client_id),
                ("code_verifier", verifier.as_str()),
            ])
            .send()
            .await
            .map_err(|e| format!("network: {e}"))?;
        self.read_token_response(resp).await
    }

    async fn read_token_response(&self, resp: reqwest::Response) -> Result<TokenResponse, String> {
        let status = resp.status();
        let text = resp.text().await.map_err(|e| format!("network: {e}"))?;
        if status.is_success() {
            return serde_json::from_str(&text).map_err(|e| format!("bad_token_response: {e}"));
        }
        let err: Option<TokenError> = serde_json::from_str(&text).ok();
        let msg = err
            .map(|e| format!("{}: {}", e.error, e.error_description.unwrap_or_default()))
            .unwrap_or_else(|| format!("http {status}"));
        log_line(&self.dirs, &format!("auth: token error {msg}"));
        Err(format!("token_error: {msg}"))
    }

    /// Geçerli bir erişim jetonu döndürür; süresi dolmak üzereyse yeniler.
    pub async fn token(&self, force_refresh: bool) -> Result<String, String> {
        let seen = {
            let t = self.tokens.lock().unwrap();
            if t.refresh_token.is_none() {
                return Err("not_logged_in".into());
            }
            if !force_refresh && t.expires_at - 60 > now_secs() {
                if let Some(a) = &t.access_token {
                    return Ok(a.clone());
                }
            }
            t.access_token.clone()
        };
        let _guard = self.refresh_lock.lock().await;
        // Başka bir istek biz beklerken yenilemiş olabilir.
        let (client_id, refresh) = {
            let t = self.tokens.lock().unwrap();
            // (Aynı anda 401 alan istekler de tek yenilemeyi paylaşır.)
            if (!force_refresh || t.access_token != seen) && t.expires_at - 60 > now_secs() {
                if let Some(a) = &t.access_token {
                    return Ok(a.clone());
                }
            }
            (
                t.client_id.clone().ok_or("client_id_missing")?,
                t.refresh_token.clone().ok_or("not_logged_in")?,
            )
        };
        let resp = self
            .http
            .post(TOKEN_URL)
            .form(&[
                ("grant_type", "refresh_token"),
                ("refresh_token", refresh.as_str()),
                ("client_id", client_id.as_str()),
            ])
            .send()
            .await
            .map_err(|e| format!("network: {e}"))?;
        match self.read_token_response(resp).await {
            Ok(tokens) => {
                let mut t = self.tokens.lock().unwrap();
                // Yenileme sürerken çıkış yapıldıysa ya da başka kayda geçildiyse eski oturum geri gelmesin.
                if t.refresh_token.as_deref() != Some(refresh.as_str()) {
                    return Err("not_logged_in".into());
                }
                t.access_token = Some(tokens.access_token.clone());
                if tokens.refresh_token.is_some() {
                    t.refresh_token = tokens.refresh_token;
                }
                if tokens.scope.is_some() {
                    t.scope = tokens.scope;
                }
                t.expires_at = now_secs() + tokens.expires_in;
                self.save(&t)?;
                Ok(tokens.access_token)
            }
            Err(e) => {
                if e.contains("invalid_grant") {
                    // Yenileme jetonu iptal edilmiş: yeniden giriş gerekir. (Bu arada yeniden girildiyse yeni oturuma dokunma.)
                    let same = self.tokens.lock().unwrap().refresh_token.as_deref() == Some(refresh.as_str());
                    if same {
                        let _ = self.logout();
                    }
                    return Err("session_expired".into());
                }
                Err(e)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_matches_rfc_example() {
        // RFC 7636 Ek B
        assert_eq!(
            challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn parses_callback() {
        let p = parse_callback("GET /callback?code=abc&state=xyz HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
        assert!(p.contains(&("code".into(), "abc".into())));
        assert!(parse_callback("GET /favicon.ico HTTP/1.1").is_none());
    }

    #[test]
    fn shared_apis_are_removed() {
        assert!(builtin_client_ids().is_empty());
        assert!(is_legacy_shared(Some(SECOND_CLIENT_ID)));
        assert!(!is_legacy_shared(Some("5177bc00000000000000000000000000")));
        assert!(!is_legacy_shared(None));
    }

    #[test]
    fn own_flag_defaults_false_for_old_files() {
        let t: Tokens = serde_json::from_str(r#"{"client_id":"abc","expires_at":0}"#).unwrap();
        assert!(!t.own);
    }

    #[test]
    fn second_api_id_is_valid() {
        assert!(valid_client_id(SECOND_CLIENT_ID));
    }

    #[test]
    fn client_id_check() {
        assert!(valid_client_id("0123456789abcdef0123456789ABCDEF"));
        assert!(!valid_client_id("spak_123"));
    }
}
