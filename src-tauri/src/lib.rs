//! Dalga: retro hi-fi görünümlü Spotify istemcisi.
//!
//! Rust tarafı yalnızca arayüzün yapamadığı işleri yapar: Spotify ses motorunu
//! (gömülü librespot ya da Soloist süreci) yönetmek, Spotify girişi (yerel geri dönüş sunucusu), yerel ses dosyalarının
//! etiketlerini okumak, Discord ve Windows medya kontrolleri.

mod auth;
mod autostart;
mod childjob;
mod deeplink;
mod discord;
mod fetch;
mod ytdl;
mod youtube;
mod thumbbar;
mod windowframe;
mod lowmem;
mod tray;
#[cfg(windows)]
mod wincap;
mod kaset;
mod legacy;
mod librespot;
mod stats;
mod media;
mod settings;
mod soloist;
#[cfg_attr(not(windows), allow(dead_code))]
mod fxdsp;
#[cfg_attr(not(windows), allow(dead_code))]
mod soloist_fx;
mod store;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};
use tauri_plugin_opener::OpenerExt;

pub struct App {
    dirs: store::Dirs,
    settings: settings::Settings,
    auth: auth::Auth,
    youtube: youtube::YouTube,
    soloist: soloist::Soloist,
    librespot: librespot::Librespot,
    soloist_fx: soloist_fx::SoloistFx,
    kaset: kaset::Kaset,
    discord: discord::Discord,
    media: media::Media,
    tray: Option<tray::Tray>,
}

type S<'a> = State<'a, App>;

#[derive(Serialize)]
struct AppInfo {
    version: String,
    platform: &'static str,
    logs: String,
    data: String,
}

/// Anonim kullanım sayacı: rastgele kurulum kimliği + sürüm + işletim sistemi gönderir.
/// Adres boşsa hiçbir şey yapmaz. Ayarlardan kapatılabilir (arayüz tarafı kontrol eder).
const USAGE_URL: &str = ""; // örn. https://naphian-sayac.<hesap>.workers.dev/ping

#[tauri::command]
async fn usage_ping(app: AppHandle, id: String) -> Result<(), String> {
    if USAGE_URL.is_empty() || id.len() < 8 || id.len() > 64 {
        return Ok(());
    }
    let body = serde_json::json!({
        "id": id,
        "v": app.package_info().version.to_string(),
        "os": std::env::consts::OS,
    });
    let http = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| e.to_string())?;
    let _ = http.post(USAGE_URL).json(&body).send().await;
    Ok(())
}

#[tauri::command]
fn app_info(app: AppHandle, s: S) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        platform: std::env::consts::OS,
        logs: s.dirs.logs.display().to_string(),
        data: s.dirs.data.display().to_string(),
    }
}

#[tauri::command]
fn log_line(s: S, line: String) {
    store::log_line(&s.dirs, &format!("ui: {}", line.chars().take(500).collect::<String>()));
}

// ---- Ayarlar ----

#[tauri::command]
fn settings_get(s: S) -> Value {
    s.settings.get()
}

#[tauri::command]
fn settings_set(s: S, patch: Value) -> Result<Value, String> {
    s.settings.merge(patch)
}

// ---- Spotify girişi ----

#[tauri::command]
fn auth_status(s: S) -> auth::AuthStatus {
    s.auth.status()
}

#[tauri::command]
fn auth_set_client_id(s: S, client_id: String) -> Result<auth::AuthStatus, String> {
    s.auth.set_client_id(&client_id)?;
    Ok(s.auth.status())
}

#[tauri::command]
async fn auth_login(app: AppHandle, s: S<'_>) -> Result<auth::AuthStatus, String> {
    let opener = app.clone();
    s.auth
        .login(move |url| opener.opener().open_url(url, None::<&str>).map_err(|e| format!("open_browser: {e}")))
        .await?;
    Ok(s.auth.status())
}

#[tauri::command]
fn auth_use_api(s: S, slot: u8) -> Result<auth::AuthStatus, String> {
    s.auth.use_api(slot)?;
    Ok(s.auth.status())
}

#[tauri::command]
fn auth_cancel(s: S) {
    s.auth.cancel_login();
}

#[tauri::command]
fn auth_logout(s: S) -> Result<auth::AuthStatus, String> {
    s.auth.logout()?;
    Ok(s.auth.status())
}

/// Spotify'ın 429 yanıtındaki Retry-After başlığını okur. Arayüzün fetch'i bu başlığı
/// göremiyor (CORS); kaç saniye beklenmesi gerektiğini buradan öğreniriz. Reddedilen isteği
/// (yalnız GET) bir kez daha atar ve yanıtın tamamını kayda yazar: hangi kayıt (1./2. API),
/// durum kodu, Retry-After ve gövde. Dönen değer: sınır yoksa 0, varsa saniye; başlık yoksa None.
#[tauri::command]
async fn spotify_retry_after(s: S<'_>, token: String, url: Option<String>) -> Result<Option<u64>, String> {
    let url = url
        .filter(|u| u.starts_with("https://api.spotify.com/"))
        .unwrap_or_else(|| "https://api.spotify.com/v1/me".into());
    let st = s.auth.status();
    let cid = st.client_id.as_deref().unwrap_or("-");
    let cid = &cid[..cid.len().min(6)];
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client.get(&url).bearer_auth(token).send().await.map_err(|e| e.to_string())?;
    let code = resp.status().as_u16();
    let header = |n: &str| resp.headers().get(n).and_then(|v| v.to_str().ok()).unwrap_or("-").to_string();
    let retry = header("retry-after");
    let via = header("via");
    let body: String = resp.text().await.unwrap_or_default().chars().take(300).collect();
    let path = url.trim_start_matches("https://api.spotify.com").chars().take(120).collect::<String>();
    store::log_line(
        &s.dirs,
        &format!(
            "spotify probe: api={:?} client={cid}.. {path} -> {code} retry-after={retry} via={via} body={}",
            st.api_slot,
            body.replace('\n', " ")
        ),
    );
    if code != 429 {
        return Ok(Some(0));
    }
    Ok(retry.trim().parse::<u64>().ok())
}

#[tauri::command]
async fn auth_token(s: S<'_>, force: Option<bool>) -> Result<String, String> {
    s.auth.token(force.unwrap_or(false)).await
}

// ---- YouTube hesabı (isteğe bağlı, Ayarlar'dan açılır) ----

#[tauri::command]
fn yt_status(s: S) -> youtube::YtStatus {
    s.youtube.status()
}

#[tauri::command]
fn yt_set_client(s: S, client_id: String, client_secret: String) -> Result<youtube::YtStatus, String> {
    s.youtube.set_client(&client_id, &client_secret)?;
    Ok(s.youtube.status())
}

#[tauri::command]
async fn yt_login(app: AppHandle, s: S<'_>) -> Result<youtube::YtStatus, String> {
    let opener = app.clone();
    s.youtube
        .login(move |url| opener.opener().open_url(url, None::<&str>).map_err(|e| format!("open_browser: {e}")))
        .await?;
    Ok(s.youtube.status())
}

#[tauri::command]
fn yt_cancel(s: S) {
    s.youtube.cancel_login();
}

#[tauri::command]
fn yt_logout(s: S) -> Result<youtube::YtStatus, String> {
    s.youtube.logout()?;
    Ok(s.youtube.status())
}

#[tauri::command]
async fn yt_playlists(s: S<'_>) -> Result<Vec<youtube::YtPlaylist>, String> {
    s.youtube.playlists().await
}

// ---- Soloist ----

#[tauri::command]
fn soloist_status(s: S) -> soloist::SoloistStatus {
    s.soloist.status()
}

#[tauri::command]
async fn soloist_install(app: AppHandle, s: S<'_>) -> Result<soloist::SoloistStatus, String> {
    s.soloist.install(&app).await
}

#[tauri::command]
fn soloist_set_key(s: S, key: String) -> Result<soloist::SoloistStatus, String> {
    s.soloist.set_key(&key)?;
    Ok(s.soloist.status())
}

#[tauri::command]
fn soloist_clear_key(s: S) -> Result<soloist::SoloistStatus, String> {
    s.soloist.clear_key()?;
    Ok(s.soloist.status())
}

#[tauri::command]
async fn soloist_start(app: AppHandle, s: S<'_>, device_name: String, volume: Option<u8>) -> Result<u16, String> {
    s.soloist.start(&app, &device_name, volume).await
}

#[tauri::command]
fn soloist_stop(s: S) {
    s.soloist_fx.stop();
    s.soloist.stop();
}

#[tauri::command]
fn soloist_save_session(s: S) -> Result<(), String> {
    s.soloist.save_session()
}

#[tauri::command]
fn soloist_restore_session(s: S) -> Result<bool, String> {
    s.soloist.restore_session()
}

#[tauri::command]
fn soloist_forget_session(s: S) -> Result<(), String> {
    s.soloist.forget_session()
}

#[tauri::command]
fn soloist_rollback(s: S) -> Result<(), String> {
    s.soloist.rollback()
}

#[tauri::command]
fn soloist_log_tail(s: S) -> String {
    s.soloist.log_tail()
}

// ---- Soloist sesinde efekt (uygulama sesi yakalama) ----

#[tauri::command]
async fn fx_capture_start(s: S<'_>, mode: String, amount: f32, device: Option<String>, d16: Option<bool>) -> Result<u16, String> {
    let pid = s.soloist.pid().ok_or("fx_capture: soloist çalışmıyor")?;
    let port = s.soloist_fx.start(pid, &mode, amount, device.as_deref().unwrap_or(""), d16.unwrap_or(false)).await;
    match &port {
        Ok(p) => store::log_line(&s.dirs, &format!("fx: Soloist sesi yakalanıyor (pid {pid}, port {p})")),
        Err(e) => store::log_line(&s.dirs, &format!("fx: yakalama açılamadı: {e}")),
    }
    port
}

#[tauri::command]
fn fx_capture_set(s: S, mode: String, amount: f32) {
    s.soloist_fx.set_fx(&mode, amount);
}

#[tauri::command]
fn fx_capture_d16(s: S, on: bool) {
    s.soloist_fx.set_d16(on);
}

/// DJ görünümünde "bu haliyle indir": arayüzde işlenip MP3'e çevrilen şarkıyı, kullanıcının kaydet
/// penceresinde seçtiği yere yazar. Gövde ham baytlardır, yol "x-path" başlığında (URI kodlu).
#[tauri::command]
fn save_bytes(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("save_bytes: ham veri bekleniyordu".into());
    };
    let path = request.headers().get("x-path").and_then(|v| v.to_str().ok()).ok_or("save_bytes: yol yok")?;
    let path = urlencoding_decode(path);
    let path = std::path::PathBuf::from(path);
    if !matches!(path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref(), Some("mp3") | Some("wav") | Some("png")) {
        return Err("save_bytes: yalnız .mp3, .wav ve .png yazılır".into());
    }
    std::fs::write(&path, data).map_err(|e| format!("kaydedilemedi: {e}"))
}

fn urlencoding_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[tauri::command]
fn fx_capture_dj(s: S, p: Vec<f32>) {
    s.soloist_fx.set_dj(&p);
}

/// Ekolayzer: 6 bandın kazancı (dB) ve mono 0/1 (fxdsp::Eq). Hepsi 0 ise ses değişmez.
#[tauri::command]
fn fx_capture_eq(s: S, p: Vec<f32>) {
    s.soloist_fx.set_eq(&p);
}

/// GERİ ÇAL (DJ): "arm 0/1", "clear", "on <ms>", "off <ms>" (fxdsp::Rev).
#[tauri::command]
fn fx_capture_rev(s: S, cmd: String) {
    s.soloist_fx.set_rev(&cmd);
}

#[tauri::command]
fn fx_capture_device(s: S, device: String) {
    s.soloist_fx.set_device(&device);
}

/// Ses çıkış aygıtları (kulaklık, hoparlör…). Windows dışında boş.
#[tauri::command]
async fn audio_outputs() -> Vec<serde_json::Value> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(|| crate::wincap::outputs().into_iter().filter_map(|o| serde_json::to_value(o).ok()).collect()).await.unwrap_or_default()
    }
    #[cfg(not(windows))]
    {
        vec![]
    }
}

/// WebView'in ses çıkış aygıtlarının adlarını görebilmesi (enumerateDevices) için bu
/// sayfaya mikrofon izni verilir; tarayıcı motoru aygıt adlarını yalnız bu izinle
/// gösterir. Mikrofon hiç açılmaz. Adlar, Windows'taki aygıtla eşleştirmek için gerekli.
#[tauri::command]
async fn audio_allow_labels(window: tauri::WebviewWindow, origin: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
        window
            .with_webview(move |wv| {
                use webview2_com::Microsoft::Web::WebView2::Win32::*;
                use windows_core::Interface;
                let res = (|| -> windows_core::Result<()> {
                    unsafe {
                        let core = wv.controller().CoreWebView2()?;
                        let profile = core.cast::<ICoreWebView2_13>()?.Profile()?.cast::<ICoreWebView2Profile4>()?;
                        let origin: Vec<u16> = origin.encode_utf16().chain(std::iter::once(0)).collect();
                        let tx = std::sync::Mutex::new(Some(tx));
                        let handler = webview2_com::SetPermissionStateCompletedHandler::create(Box::new(move |hr| {
                            if let Some(tx) = tx.lock().unwrap().take() {
                                let _ = tx.send(hr.map_err(|e| e.to_string()));
                            }
                            Ok(())
                        }));
                        profile.SetPermissionState(COREWEBVIEW2_PERMISSION_KIND_MICROPHONE, windows_core::PCWSTR(origin.as_ptr()), COREWEBVIEW2_PERMISSION_STATE_ALLOW, &handler)
                    }
                })();
                if let Err(e) = res {
                    eprintln!("audio_allow_labels: {e}");
                }
            })
            .map_err(|e| e.to_string())?;
        match tokio::time::timeout(std::time::Duration::from_secs(3), rx).await {
            Ok(Ok(r)) => r,
            _ => Err("izin verilemedi".into()),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (window, origin);
        Ok(())
    }
}

#[tauri::command]
fn fx_capture_stop(s: S) {
    s.soloist_fx.stop();
}

/// Soloist kaç ms'dir kesintisiz ses veriyor (0: sessiz, null: bilinmiyor).
#[tauri::command]
fn fx_capture_meter(s: S) -> Option<u64> {
    s.soloist_fx.meter_ms()
}

// ---- Librespot (gömülü motor) ----

#[tauri::command]
fn librespot_status(s: S) -> librespot::LibrespotStatus {
    s.librespot.status()
}

#[tauri::command]
async fn librespot_start(s: S<'_>, device_name: String, volume: Option<u8>) -> Result<u16, String> {
    s.librespot.start(&device_name, volume).await
}

#[tauri::command]
fn librespot_stop(s: S) {
    s.librespot.stop();
}

#[tauri::command]
async fn librespot_forget(s: S<'_>) -> Result<(), String> {
    stats::forget().await;
    s.librespot.forget()
}

#[tauri::command]
fn librespot_log_tail(s: S) -> String {
    s.librespot.log_tail()
}

/// Dinlenme sayısı ve aylık dinleyici sorgusu (stats.rs): librespot oturumu gerekir.
#[tauri::command]
async fn spotify_stats(op: String, variables: serde_json::Value) -> Result<serde_json::Value, String> {
    stats::query(&op, variables).await
}

/// Soloist kullananlar için dinlenme sayılarına tek seferlik Spotify girişi.
#[tauri::command]
async fn stats_login() -> Result<(), String> {
    stats::login().await
}

/// Çark görünümünde pencere "çıplak" olur: başlık çubuğu ve boyutlandırma çerçevesi stilleri
/// kaldırılır (WS_CAPTION / WS_THICKFRAME), Windows 11'in ince kenarlığı, köşe yuvarlaması ve cam
/// zemini kapatılır; yalnızca sayfanın kendisi görünür.
///
/// Tao çerçevesiz pencerelerde bile WS_CAPTION'ı tutar ve başlık alanını yalnızca WM_NCCALCSIZE ile
/// gizler. Stil orada kaldıkça Windows bazı geçişlerde (odak değişimi, çerçevenin yeniden
/// hesaplanması) kenarlık ya da klasik başlık çubuğu çizebiliyordu. Stilin kendisi kalkınca
/// çizilecek bir çerçeve kalmaz. Tao stilleri kendi bayraklarından yeniden yazabildiği için
/// (küçült/geri yükle vb.) bu ayar pencere olaylarında ve fare geçirgenliği değişiminde yinelenir.
#[cfg(windows)]
static WINDOW_BARE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[cfg(windows)]
fn apply_window_bare(hwnd: isize, bare: bool) {
    use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, IsIconic, IsZoomed, SetWindowLongPtrW, SetWindowPos, GWL_STYLE, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER, WS_CAPTION, WS_MAXIMIZEBOX,
        WS_THICKFRAME,
    };
    // DWMWINDOWATTRIBUTE değerleri (eski Windows'ta tanınmayanlar sessizce yok sayılır)
    const CORNER_PREFERENCE: u32 = 33; // 0 = varsayılan, 1 = yuvarlama
    const BORDER_COLOR: u32 = 34; // 0xFFFFFFFE = kenarlık yok, 0xFFFFFFFF = varsayılan
    const SYSTEMBACKDROP_TYPE: u32 = 38; // 0 = otomatik, 1 = yok
    let set = |attr: u32, val: u32| unsafe {
        DwmSetWindowAttribute(
            hwnd,
            attr as _,
            &val as *const u32 as *const core::ffi::c_void,
            std::mem::size_of::<u32>() as u32,
        );
    };
    if bare {
        set(SYSTEMBACKDROP_TYPE, 1);
        set(BORDER_COLOR, 0xFFFF_FFFE);
        set(CORNER_PREFERENCE, 1);
        unsafe {
            // Küçültülmüş ya da büyütülmüş pencerenin stiline dokunma (geri yüklenemez olabilir)
            if IsIconic(hwnd) != 0 || IsZoomed(hwnd) != 0 {
                return;
            }
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
            let want = style & !((WS_CAPTION | WS_THICKFRAME | WS_MAXIMIZEBOX) as isize);
            if want != style {
                SetWindowLongPtrW(hwnd, GWL_STYLE, want);
                SetWindowPos(
                    hwnd,
                    0,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
        }
    } else {
        // Stilleri tao geri yazar (window_bare içindeki set_shadow(true) çağrısı).
        // Pencere saydam olduğu için Windows'un cam zemini (otomatik backdrop) ve açık renkli
        // kenarlığı, sayfanın boyamadığı çerçeve şeritlerinde (sağ, sol, alt) beyaz/mavi çizgi gibi
        // görünüyordu; normal görünümde ikisi de kapalı, köşeler yuvarlak ve gölge açık kalır.
        set(CORNER_PREFERENCE, 0);
        set(BORDER_COLOR, 0xFFFF_FFFE);
        set(SYSTEMBACKDROP_TYPE, 1);
    }
}

#[tauri::command]
fn window_bare(window: tauri::WebviewWindow, bare: bool) -> Result<(), String> {
    // Gölge Tauri'den de kapatılır; açarken önce DWM ayarları geri alınır, stilleri tao geri yazar
    #[cfg(windows)]
    {
        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
        WINDOW_BARE.store(bare, std::sync::atomic::Ordering::Relaxed);
        if bare {
            window.set_shadow(false).map_err(|e| e.to_string())?;
            // set_shadow olay döngüsünde uygulanıp stilleri yeniden yazar; bizimki ondan sonra çalışsın
            apply_window_bare(hwnd, true);
            window
                .run_on_main_thread(move || {
                    if WINDOW_BARE.load(std::sync::atomic::Ordering::Relaxed) {
                        apply_window_bare(hwnd, true);
                    }
                })
                .map_err(|e| e.to_string())?;
        } else {
            apply_window_bare(hwnd, false);
            window.set_shadow(true).map_err(|e| e.to_string())?;
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        window.set_shadow(!bare).map_err(|e| e.to_string())
    }
}

/// Çark görünümünde saydam alanlara tıklama arkadaki pencereye geçsin.
/// Tauri'nin setIgnoreCursorEvents'i her değişimde pencereyi yeniden gösterip (ShowWindow)
/// öne getiriyor; burada yalnız stil bitleri değişir, pencerenin sırası ve odağı değişmez.
#[tauri::command]
fn window_click_through(window: tauri::WebviewWindow, ignore: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE,
            SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER, WS_EX_LAYERED, WS_EX_TRANSPARENT,
        };
        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
        unsafe {
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let bits = (WS_EX_TRANSPARENT | WS_EX_LAYERED) as isize;
            let want = if ignore { ex | bits } else { ex & !bits };
            if want != ex {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, want);
                SetWindowPos(
                    hwnd,
                    0,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
                // Çerçeve yeniden hesaplandı: kenarlık/gölge geri gelmesin
                if WINDOW_BARE.load(std::sync::atomic::Ordering::Relaxed) {
                    apply_window_bare(hwnd, true);
                }
            }
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        window.set_ignore_cursor_events(ignore).map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn open_folder(app: AppHandle, s: S, which: String) -> Result<(), String> {
    let path = match which.as_str() {
        "soloist" => s.soloist.folder(),
        "logs" => s.soloist.logs_folder(),
        "data" => s.dirs.data.clone(),
        _ => return Err("unknown_folder".into()),
    };
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    app.opener().open_path(path.display().to_string(), None::<&str>).map_err(|e| e.to_string())
}

// ---- Jam: Spotify uygulaması ve pano ----

/// Spotify masaüstü uygulamasını açar (Jam yalnızca orada başlar).
#[tauri::command]
fn open_spotify_app(app: AppHandle) -> Result<String, String> {
    // Jam yalnızca masaüstü uygulamasında başlar: web'e düşmeyiz, uygulama yoksa hata döneriz.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        // 1) Klasik kurulum: %APPDATA%\Spotify\Spotify.exe (açıksa pencereyi öne getirir).
        if let Some(appdata) = std::env::var_os("APPDATA") {
            let exe = std::path::Path::new(&appdata).join("Spotify").join("Spotify.exe");
            if exe.exists() && std::process::Command::new(&exe).spawn().is_ok() {
                return Ok("exe".into());
            }
        }
        // 2) Microsoft Store sürümü.
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let pkgs = std::path::Path::new(&local).join("Packages");
            let store = std::fs::read_dir(&pkgs)
                .ok()
                .and_then(|rd| rd.flatten().find(|e| e.file_name().to_string_lossy().starts_with("SpotifyAB.SpotifyMusic_")))
                .map(|e| e.file_name().to_string_lossy().to_string());
            if let Some(pkg) = store {
                let target = format!("shell:AppsFolder\\{pkg}!Spotify");
                if std::process::Command::new("explorer.exe").arg(target).creation_flags(CREATE_NO_WINDOW).spawn().is_ok() {
                    return Ok("store".into());
                }
            }
        }
    }
    // 3) Son çare: spotify: protokolü (başka bir kurulum türü bunu kaydetmiş olabilir). Web'e düşmeyiz.
    app.opener()
        .open_url("spotify:", None::<&str>)
        .map(|_| "uri".to_string())
        .map_err(|_| "spotify_not_installed".to_string())
}

/// Panodaki metin (Spotify'dan kopyalanan Jam davet bağlantısını almak için).
#[tauri::command]
fn clipboard_text() -> Result<String, String> {
    arboard::Clipboard::new().and_then(|mut c| c.get_text()).map_err(|e| e.to_string())
}

#[tauri::command]
fn clipboard_set(text: String) -> Result<(), String> {
    arboard::Clipboard::new().and_then(|mut c| c.set_text(text)).map_err(|e| e.to_string())
}

// ---- Kaset ----

#[tauri::command]
fn kaset_list(s: S) -> kaset::Library {
    s.kaset.list()
}

#[tauri::command]
async fn kaset_import(s: S<'_>, paths: Vec<String>) -> Result<kaset::ImportResult, String> {
    // Etiket okuma diski bekletebilir; ana iş parçacığını tıkamasın.
    let kaset = &s.kaset;
    tokio::task::block_in_place(|| kaset.import(paths))
}

/// Bağlantıdaki ses dosyasını indirip kasetlere ekler.
#[tauri::command]
async fn kaset_import_url(app: tauri::AppHandle, s: S<'_>, url: String) -> Result<kaset::ImportResult, String> {
    let dir = s.dirs.data.join("indirilenler");
    let path = if ytdl::is_media_url(&url) {
        // YouTube / SoundCloud: yt-dlp + ffmpeg ile MP3'e çevirerek indir.
        ytdl::download(&app, &s.dirs.data.join("araclar"), &dir, &url).await?
    } else {
        fetch::download(&app, &url, &dir).await?
    };
    store::log_line(&s.dirs, &format!("kaset url indirildi: {}", path.display()));
    let kaset = &s.kaset;
    tokio::task::block_in_place(|| kaset.import(vec![path.display().to_string()]))
}

/// Spotify şarkısının kendisi kaydedilemez (DRM). Bunun yerine aynı şarkıyı adıyla YouTube'da
/// arar (ilk sonuç), yt-dlp ile MP3 olarak indirir ve Kasetler'e ekler.
#[tauri::command]
async fn kaset_import_search(app: tauri::AppHandle, s: S<'_>, query: String) -> Result<kaset::ImportResult, String> {
    let q: String = query.chars().filter(|c| !c.is_control()).collect::<String>().trim().chars().take(200).collect();
    if q.is_empty() {
        return Err("Aranacak şarkı adı boş".into());
    }
    let dir = s.dirs.data.join("indirilenler");
    let path = ytdl::download(&app, &s.dirs.data.join("araclar"), &dir, &format!("ytsearch1:{q}")).await?;
    store::log_line(&s.dirs, &format!("kaset arama ile indirildi: {}", path.display()));
    let kaset = &s.kaset;
    tokio::task::block_in_place(|| kaset.import(vec![path.display().to_string()]))
}

#[derive(Serialize, Clone)]
struct PlaylistProgress {
    tape_id: String,
    name: String,
    /// İşlenen video sayısı (inen + zaten olan + inemeyen)
    done: usize,
    total: usize,
    failed: usize,
    /// Şu an inen şarkının adı
    current: String,
}

#[derive(Serialize)]
struct PlaylistResult {
    library: kaset::Library,
    tape_id: String,
    name: String,
    total: usize,
    added: usize,
    failed: Vec<String>,
    cancelled: bool,
}

/// Aynı anda tek liste iner; iptal düğmesi bu bayrağı kaldırır.
static PLAYLIST_BUSY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static PLAYLIST_CANCEL: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

struct BusyGuard;
impl Drop for BusyGuard {
    fn drop(&mut self) {
        PLAYLIST_BUSY.store(false, std::sync::atomic::Ordering::SeqCst);
    }
}

/// YouTube oynatma listesindeki bütün şarkıları MP3 olarak indirir, kitaplığa ekler ve
/// liste sırasıyla bir kasete koyar. `tape_id` verilirse o kaset güncellenir (yeni şarkılar eklenir).
/// Her şarkıdan sonra kaset kaydedilir: yarıda kalırsa inenler kaybolmaz.
#[tauri::command]
async fn kaset_import_playlist(
    app: tauri::AppHandle,
    s: S<'_>,
    url: String,
    tape_id: Option<String>,
    color: Option<String>,
    account: Option<bool>,
) -> Result<PlaylistResult, String> {
    use std::sync::atomic::Ordering;
    let url = url.trim().to_string();
    if !ytdl::is_playlist_url(&url) {
        return Err("not_playlist".into());
    }
    if PLAYLIST_BUSY.swap(true, Ordering::SeqCst) {
        return Err("playlist_busy".into());
    }
    let _guard = BusyGuard;
    PLAYLIST_CANCEL.store(false, Ordering::SeqCst);
    let tools = s.dirs.data.join("araclar");
    let dir = s.dirs.data.join("indirilenler");
    // YouTube hesabı bağlıysa liste hesabın izniyle okunur (özel listeler ve Beğenilenler de iner);
    // okunamazsa herkese açık listeler için eski yola (yt-dlp) düşülür.
    let mut via_account = None;
    if account.unwrap_or(false) && s.youtube.status().logged_in {
        if let Some(id) = youtube::list_id(&url) {
            ytdl::ensure_tools(&app, &tools).await?;
            let _ = app.emit("kaset-stage", serde_json::json!({ "stage": "list", "pct": null }));
            match s.youtube.playlist_entries(&id).await {
                Ok(r) => via_account = Some(r),
                Err(e) => store::log_line(&s.dirs, &format!("kaset liste: hesapla okunamadı ({e}), yt-dlp deneniyor")),
            }
        }
    }
    let (name, entries) = match via_account {
        Some(r) => r,
        None => ytdl::playlist_entries(&app, &tools, &url).await?,
    };
    let tape_id = tape_id.filter(|t| !t.trim().is_empty()).unwrap_or_else(|| format!("yt{}", store::now_secs()));
    let kaset = &s.kaset;
    let mut library = kaset.upsert_tape(&tape_id, &name, &url, color, &[])?;
    store::log_line(&s.dirs, &format!("kaset liste: {} şarkı, {url}", entries.len()));
    let total = entries.len();
    let (mut added, mut failed, mut cancelled, mut processed) = (0usize, Vec::new(), false, 0usize);
    // yt-dlp güncellemesi en çok bir kez denenir (her bozuk videoda 90 sn beklenmesin).
    let mut allow_update = true;
    for (i, e) in entries.iter().enumerate() {
        if PLAYLIST_CANCEL.load(Ordering::SeqCst) {
            cancelled = true;
            break;
        }
        let _ = app.emit(
            "kaset-playlist",
            PlaylistProgress { tape_id: tape_id.clone(), name: name.clone(), done: i, total, failed: failed.len(), current: e.title.clone() },
        );
        match ytdl::download_entry(&app, &tools, &dir, &e.id, allow_update).await {
            Ok(path) => {
                let p = path.display().to_string();
                let id = match kaset.id_for_path(&p) {
                    Some(id) => Some(id),
                    None => {
                        let r = tokio::task::block_in_place(|| kaset.import(vec![p.clone()]))?;
                        added += r.added.len();
                        r.added.first().map(|t| t.id.clone()).or_else(|| kaset.id_for_path(&p))
                    }
                };
                // Kaset iniş sürerken silindi: geri getirme, listenin kalanını da indirme
                if !kaset.has_tape(&tape_id) {
                    library = kaset.list();
                    cancelled = true;
                    break;
                }
                match id {
                    Some(id) => library = kaset.upsert_tape(&tape_id, &name, &url, None, &[id])?,
                    None => failed.push(e.title.clone()),
                }
            }
            Err(err) => {
                // Araçlar kurulamıyorsa ya da internet yoksa sonraki şarkılar da inmez: dur.
                if err.starts_with("windows_only") || err.starts_with("spawn") || err.starts_with("network") || err.starts_with("http_status") {
                    if added == 0 && failed.is_empty() && i == 0 {
                        return Err(err);
                    }
                    failed.push(e.title.clone());
                    break;
                }
                allow_update = false;
                store::log_line(&s.dirs, &format!("kaset liste: {} inemedi: {err}", e.id));
                failed.push(if e.title.is_empty() { e.id.clone() } else { e.title.clone() });
            }
        }
        processed += 1;
    }
    let done = processed;
    let _ = app.emit(
        "kaset-playlist",
        PlaylistProgress { tape_id: tape_id.clone(), name: name.clone(), done, total, failed: failed.len(), current: String::new() },
    );
    Ok(PlaylistResult { library, tape_id, name, total, added, failed, cancelled })
}

#[tauri::command]
fn kaset_playlist_cancel() {
    PLAYLIST_CANCEL.store(true, std::sync::atomic::Ordering::SeqCst);
}

#[tauri::command]
fn kaset_remove(s: S, ids: Vec<String>) -> Result<kaset::Library, String> {
    s.kaset.remove(ids)
}

#[tauri::command]
fn kaset_edit(s: S, id: String, title: String, artist: String, album: String) -> Result<kaset::Library, String> {
    s.kaset.edit(id, title, artist, album)
}

#[tauri::command]
fn kaset_save_tapes(s: S, tapes: Vec<kaset::Tape>) -> Result<kaset::Library, String> {
    s.kaset.save_tapes(tapes)
}

#[derive(Serialize)]
struct PruneResult {
    library: kaset::Library,
    removed: usize,
}

#[tauri::command]
fn kaset_prune(s: S) -> Result<PruneResult, String> {
    let (library, removed) = s.kaset.prune_missing()?;
    Ok(PruneResult { library, removed })
}

// ---- Discord ve medya tuşları ----

#[tauri::command]
fn discord_set(s: S, app_id: String, presence: Option<discord::Presence>) {
    s.discord.set(app_id, presence);
}

#[tauri::command]
fn media_update(app: AppHandle, s: S, info: Option<media::MediaInfo>) {
    if let Some(t) = &s.tray {
        t.now_playing(info.as_ref().map(|i| (i.title.as_str(), i.artist.as_str())), info.as_ref().map_or(false, |i| i.playing));
    }
    thumbbar::update(&app, thumbbar::ThumbState { playing: info.as_ref().map_or(false, |i| i.playing), liked: info.as_ref().and_then(|i| i.liked) });
    s.media.update(info);
}

#[tauri::command]
fn tray_set_update(s: S, version: Option<String>) {
    if let Some(t) = &s.tray {
        t.set_update(version.as_deref());
    }
}

#[tauri::command]
fn set_close_to_tray(s: S, on: bool) {
    if let Some(t) = &s.tray {
        t.close_to_tray.store(on, std::sync::atomic::Ordering::Relaxed);
    }
}

#[derive(Serialize)]
struct AutostartInfo {
    supported: bool,
    enabled: bool,
}

/// Windows açılınca Naphian başlasın mı (Başlangıç uygulamaları kaydı).
#[tauri::command]
fn autostart_get() -> AutostartInfo {
    AutostartInfo { supported: cfg!(windows), enabled: autostart::is_enabled() }
}

#[tauri::command]
fn autostart_set(s: S, on: bool) -> Result<AutostartInfo, String> {
    autostart::set(on).map_err(|e| {
        store::log_line(&s.dirs, &format!("autostart: {e}"));
        e
    })?;
    Ok(autostart_get())
}

/// Bekleyen naphian:// adresi (uygulama bu adresle açıldıysa). Bir kez verilir.
#[tauri::command]
fn deep_link_take() -> Option<String> {
    deeplink::take_pending()
}

#[tauri::command]
fn app_quit(app: AppHandle) {
    tray::quit(&app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// Yardımcı süreç girişleri (`naphian.exe --fx-…`).
pub fn fx_helper(mode: &str, args: &[String]) -> i32 {
    match mode {
        "--fx-restore" => soloist_fx::restore_cli(args),
        "--fx-capture" => soloist_fx::capture_cli(args),
        "--audio-outputs" => {
            #[cfg(windows)]
            println!("{}", serde_json::to_string(&wincap::outputs()).unwrap_or_default());
            0
        }
        _ => 2,
    }
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            tray::show_main(app);
            // naphian://esle/... : Discord'daki "Eşlik et" çalışan Naphian'a gelir.
            if let Some(url) = deeplink::find(&args) {
                deeplink::set_pending(url.clone());
                let _ = app.emit("deep-link", url);
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let handle = app.handle().clone();
            let dirs = store::Dirs::new(&handle)?;
            store::log_line(&dirs, &format!("dalga {} starting", handle.package_info().version));
            if let Err(e) = deeplink::register() {
                store::log_line(&dirs, &format!("deeplink: {e}"));
            }
            if let Some(url) = deeplink::find(&std::env::args().collect::<Vec<_>>()) {
                deeplink::set_pending(url);
            }
            {
                // Çökme olursa sebebi günlükte kalsın (sürüm derlemesi panic=abort).
                let dirs = dirs.clone();
                let prev = std::panic::take_hook();
                std::panic::set_hook(Box::new(move |info| {
                    store::log_line(&dirs, &format!("PANIC: {info}"));
                    prev(info);
                }));
            }
            // Kaldırılan Parçalar özelliğinin dosyaları (166 MB model, ayrılmış WAV'lar) diskte kalmasın.
            {
                let _ = std::fs::remove_dir_all(dirs.data.join("modeller"));
                let _ = std::fs::remove_dir_all(dirs.cache.join("parcalar"));
            }
            // Eski sürümün Equalizer APO ayarı tüm sistem sesinde takılı kalmasın.
            {
                let dirs = dirs.clone();
                std::thread::spawn(move || {
                    if let Err(e) = legacy::cleanup_apo() {
                        store::log_line(&dirs, &format!("apo cleanup: {e}"));
                    }
                });
            }

            #[cfg(windows)]
            let hwnd = app.get_webview_window("main").and_then(|w| w.hwnd().ok()).map(|h| h.0 as usize);
            #[cfg(not(windows))]
            let hwnd: Option<usize> = None;

            app.manage(App {
                settings: settings::Settings::load(&dirs),
                auth: auth::Auth::load(&dirs),
                youtube: youtube::YouTube::load(&dirs),
                soloist: soloist::Soloist::new(&dirs),
                librespot: librespot::Librespot::new(&dirs),
                soloist_fx: soloist_fx::SoloistFx::new(&dirs),
                kaset: kaset::Kaset::load(&dirs),
                discord: discord::Discord::new(),
                media: media::Media::new(handle.clone(), hwnd),
                tray: match tray::build(&handle) {
                    Ok(t) => Some(t),
                    Err(e) => {
                        store::log_line(&dirs, &format!("tray: {e}"));
                        None
                    }
                },
                dirs,
            });
            #[cfg(windows)]
            if let Some(h) = hwnd {
                thumbbar::install(&handle, h);
                windowframe::install(h);
                lowmem::install(&handle, h);
            }
            // Pencere gizli oluşturulur (tauri.conf.json). Windows başlangıcında açıldıysa
            // ekrana gelmesin, sağ alttaki simgede beklesin; simge yoksa yine de göster.
            let tray_ok = handle.try_state::<App>().map_or(false, |s| s.tray.is_some());
            if !(autostart::launched_at_login() && tray_ok) {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.show();
                }
            }
            Ok(())
        })
        .on_window_event(|w, ev| {
            // Çark görünümünde tao stilleri yeniden yazmış olabilir: çerçeve geri gelmesin
            #[cfg(windows)]
            if WINDOW_BARE.load(std::sync::atomic::Ordering::Relaxed) && w.label() == "main" {
                if matches!(
                    ev,
                    tauri::WindowEvent::Focused(_)
                        | tauri::WindowEvent::Resized(_)
                        | tauri::WindowEvent::ScaleFactorChanged { .. }
                        | tauri::WindowEvent::ThemeChanged(_)
                ) {
                    if let Ok(h) = w.hwnd() {
                        apply_window_bare(h.0 as isize, true);
                    }
                }
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = ev {
                if w.label() == "main" {
                    let hide = w.app_handle().try_state::<App>().and_then(|s| s.tray.as_ref().map(|t| t.closes_to_tray())).unwrap_or(false);
                    if hide {
                        api.prevent_close();
                        let _ = w.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_spotify_app,
            clipboard_text,
            clipboard_set,
            app_info,
            usage_ping,
            log_line,
            settings_get,
            settings_set,
            auth_status,
            auth_set_client_id,
            auth_login,
            auth_use_api,
            auth_cancel,
            auth_logout,
            auth_token,
            spotify_retry_after,
            soloist_status,
            soloist_install,
            soloist_set_key,
            soloist_clear_key,
            soloist_start,
            soloist_stop,
            soloist_forget_session,
            soloist_save_session,
            soloist_restore_session,
            soloist_rollback,
            soloist_log_tail,
            fx_capture_start,
            fx_capture_set,
            fx_capture_device,
            fx_capture_d16,
            fx_capture_dj,
            fx_capture_eq,
            fx_capture_rev,
            save_bytes,
            fx_capture_stop,
            fx_capture_meter,
            audio_outputs,
            audio_allow_labels,
            librespot_status,
            librespot_start,
            librespot_stop,
            librespot_forget,
            librespot_log_tail,
            spotify_stats,
            stats_login,
            open_folder,
            window_click_through,
            window_bare,
            kaset_list,
            kaset_import,
            kaset_import_url,
            kaset_import_search,
            kaset_import_playlist,
            kaset_playlist_cancel,
            yt_status,
            yt_set_client,
            yt_login,
            yt_cancel,
            yt_logout,
            yt_playlists,
            kaset_remove,
            kaset_edit,
            kaset_save_tapes,
            kaset_prune,
            discord_set,
            media_update,
            tray_set_update,
            set_close_to_tray,
            autostart_get,
            autostart_set,
            deep_link_take,
            app_quit,
        ])
        .build(tauri::generate_context!())
        .expect("Naphian başlatılamadı");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            // Soloist arkada çalışmaya devam etmesin.
            if let Some(state) = handle.try_state::<App>() {
                state.soloist.stop();
                state.librespot.stop();
                // Soloist'in kısılan sesi geri gelsin.
                state.soloist_fx.shutdown();
                state.discord.set(String::new(), None);
            }
        }
    });
}
