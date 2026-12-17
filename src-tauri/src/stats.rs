//! Dinlenme sayıları ve aylık dinleyiciler.
//!
//! Spotify'ın açık Web API'si şarkıların dinlenme sayısını ve sanatçının aylık dinleyicisini
//! vermiyor. Bu bilgiler yalnız Spotify'ın kendi uygulamalarının kullandığı GraphQL ucunda
//! (api-partner.spotify.com/pathfinder) var. Bu uca, kullanıcının gömülü librespot motorunda
//! açık olan kendi Spotify oturumunun anahtarıyla (login5) sorulur; motor kapalıysa ya da
//! Soloist seçiliyse bilgi yoktur ve arayüz sütunu göstermez.
//!
//! Sorgular "kalıcı sorgu" adıyla ve bir özetle (sha256) çağrılır. Spotify özetleri zaman zaman
//! değiştirir; eski özet reddedilince güncel özet web oynatıcının betiğinden bir kez okunur.

use librespot_core::session::Session;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

const PATHFINDER: &str = "https://api-partner.spotify.com/pathfinder/v2/query";

/// Bilinen özetler (Aralık 2026, web oynatıcıdan).
const DEFAULT_HASHES: &[(&str, &str)] = &[
    ("queryArtistOverview", "eafb1620d783ece118e72fbfede2b0064483e029d3c1aafafa1c2de0e25a89e7"),
    ("getAlbum", "0b6ce3511e1b02e4a40fa95440f992acbe85080eb308af9194322d708fc1914f"),
];

static SESSION: Mutex<Option<Session>> = Mutex::new(None);
static HASHES: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

/// librespot motoru Spotify'a bağlanınca oturumu bırakır; kapanınca `None` ile siler.
pub fn set_session(s: Option<Session>) {
    *SESSION.lock().unwrap() = s;
}

fn session() -> Option<Session> {
    SESSION.lock().unwrap().as_ref().filter(|s| !s.is_invalid()).cloned()
}

fn hash_of(op: &str) -> Option<String> {
    let mut g = HASHES.lock().unwrap();
    let map = g.get_or_insert_with(|| DEFAULT_HASHES.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect());
    map.get(op).cloned()
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder().timeout(Duration::from_secs(15)).build().map_err(|e| e.to_string())
}

/// Web oynatıcının ana betiğindeki `"ad","query","özet"` kayıtlarını okur.
fn parse_hashes(js: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let needle = "\",\"query\",\"";
    let mut from = 0;
    while let Some(i) = js[from..].find(needle) {
        let at = from + i;
        from = at + needle.len();
        let hash = &js[from..js.len().min(from + 64)];
        if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
            continue;
        }
        let Some(start) = js[..at].rfind('"') else { continue };
        let name = &js[start + 1..at];
        if !name.is_empty() && name.len() < 64 && name.bytes().all(|b| b.is_ascii_alphanumeric()) {
            out.insert(name.to_string(), hash.to_string());
        }
    }
    out
}

/// Güncel özetleri web oynatıcıdan okur (yalnız eski özet reddedildiğinde).
async fn refresh_hashes() -> Result<(), String> {
    let c = client()?;
    let html = c.get("https://open.spotify.com/").send().await.map_err(|e| e.to_string())?.text().await.map_err(|e| e.to_string())?;
    let mut found = HashMap::new();
    for part in html.split('"') {
        if part.starts_with("https://") && part.contains("/web-player/") && part.ends_with(".js") {
            if let Ok(r) = c.get(part).send().await {
                if let Ok(js) = r.text().await {
                    found.extend(parse_hashes(&js));
                }
            }
        }
    }
    if found.is_empty() {
        return Err("stats_hash_missing".into());
    }
    let mut g = HASHES.lock().unwrap();
    let map = g.get_or_insert_with(HashMap::new);
    map.extend(found);
    Ok(())
}

async fn post(session: &Session, op: &str, variables: &Value) -> Result<Value, String> {
    let hash = hash_of(op).ok_or("stats_unknown_query")?;
    let token = session.login5().auth_token().await.map_err(|e| format!("stats_token: {e}"))?;
    let client_token = session.spclient().client_token().await.map_err(|e| format!("stats_client_token: {e}"))?;
    let body = json!({
        "variables": variables,
        "operationName": op,
        "extensions": { "persistedQuery": { "version": 1, "sha256Hash": hash } },
    });
    let res = client()?
        .post(PATHFINDER)
        .bearer_auth(&token.access_token)
        .header("client-token", client_token)
        .header("accept", "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("stats_net: {e}"))?;
    let status = res.status();
    let v: Value = res.json().await.map_err(|e| format!("stats_body: {e} ({status})"))?;
    if !status.is_success() && v.get("errors").is_none() {
        return Err(format!("stats_http_{}", status.as_u16()));
    }
    Ok(v)
}

fn stale_hash(v: &Value) -> bool {
    v.get("errors")
        .and_then(Value::as_array)
        .is_some_and(|errs| errs.iter().any(|e| e.to_string().contains("PersistedQueryNotFound")))
}

/// Kalıcı sorguyu çalıştırır ve `data` kısmını döndürür.
pub async fn query(op: &str, variables: Value) -> Result<Value, String> {
    if !DEFAULT_HASHES.iter().any(|(k, _)| *k == op) {
        return Err("stats_unknown_query".into());
    }
    let session = session().ok_or("stats_no_session")?;
    let mut v = post(&session, op, &variables).await?;
    if stale_hash(&v) {
        refresh_hashes().await?;
        v = post(&session, op, &variables).await?;
    }
    match v.get("data") {
        Some(d) if !d.is_null() => Ok(d.clone()),
        _ => Err(format!("stats_error: {}", v.get("errors").map(|e| e.to_string()).unwrap_or_default())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_hashes_from_bundle() {
        let js = r#"let u=new l.l("queryArtistOverview","query","eafb1620d783ece118e72fbfede2b0064483e029d3c1aafafa1c2de0e25a89e7",null),a=new i.l("getAlbum","query","0b6ce3511e1b02e4a40fa95440f992acbe85080eb308af9194322d708fc1914f",null),x=new i.l("bad","query","zz",null)"#;
        let m = parse_hashes(js);
        assert_eq!(m.get("queryArtistOverview").map(String::as_str), Some("eafb1620d783ece118e72fbfede2b0064483e029d3c1aafafa1c2de0e25a89e7"));
        assert_eq!(m.get("getAlbum").map(String::as_str), Some("0b6ce3511e1b02e4a40fa95440f992acbe85080eb308af9194322d708fc1914f"));
        assert!(!m.contains_key("bad"));
    }

    #[test]
    fn detects_stale_hash() {
        assert!(stale_hash(&json!({ "errors": [{ "message": "PersistedQueryNotFound" }] })));
        assert!(!stale_hash(&json!({ "data": {} })));
    }
}
