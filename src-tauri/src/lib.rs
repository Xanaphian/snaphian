//! Dalga: retro hi-fi görünümlü Spotify istemcisi.
//!
//! Rust tarafı yalnızca arayüzün yapamadığı işleri yapar: Soloist sürecini
//! yönetmek, Spotify girişi (yerel geri dönüş sunucusu), yerel ses dosyalarının
//! etiketlerini okumak, Discord ve Windows medya kontrolleri.

mod apo;
mod auth;
mod discord;
mod fetch;
mod tray;
mod kaset;
mod media;
mod settings;
mod soloist;
mod store;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager, RunEvent, State};
use tauri_plugin_opener::OpenerExt;

pub struct App {
    dirs: store::Dirs,
    settings: settings::Settings,
    auth: auth::Auth,
    soloist: soloist::Soloist,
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
async fn apo_status() -> apo::ApoStatus {
    tokio::task::spawn_blocking(apo::status).await.map_err(|e| e.to_string()).unwrap_or_else(|_| apo::status())
}

#[tauri::command]
async fn cable_install(app: AppHandle) -> Result<(), String> {
    apo::install_cable(&app).await
}

#[tauri::command]
fn apo_open_configurator(app: AppHandle) -> Result<(), String> {
    apo::open_configurator(&app)
}

#[tauri::command]
fn open_windows_panel(which: String) -> Result<(), String> {
    apo::open_windows_panel(&which)
}

#[tauri::command]
async fn cable_route(s: S<'_>, on: bool) -> Result<apo::RouteResult, String> {
    let pid = s.soloist.pid();
    tokio::task::spawn_blocking(move || apo::route_cable(pid, on)).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn cable_check(s: S<'_>) -> Result<apo::CableCheck, String> {
    let pid = s.soloist.pid();
    tokio::task::spawn_blocking(move || apo::cable_check(pid)).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn audio_restart() -> Result<(), String> {
    tokio::task::spawn_blocking(apo::restart_audio).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn apo_take_pending() -> bool {
    apo::take_pending_install()
}

#[tauri::command]
async fn apo_install(app: AppHandle) -> Result<(), String> {
    apo::install(&app).await
}

#[tauri::command]
fn apo_apply(text: Option<String>) -> Result<(), String> {
    apo::apply(text.as_deref())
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
fn auth_cancel(s: S) {
    s.auth.cancel_login();
}

#[tauri::command]
fn auth_logout(s: S) -> Result<auth::AuthStatus, String> {
    s.auth.logout()?;
    Ok(s.auth.status())
}

#[tauri::command]
async fn auth_token(s: S<'_>, force: Option<bool>) -> Result<String, String> {
    s.auth.token(force.unwrap_or(false)).await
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
    let path = fetch::download(&app, &url, &dir).await?;
    store::log_line(&s.dirs, &format!("kaset url indirildi: {}", path.display()));
    let kaset = &s.kaset;
    tokio::task::block_in_place(|| kaset.import(vec![path.display().to_string()]))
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
fn media_update(s: S, info: Option<media::MediaInfo>) {
    if let Some(t) = &s.tray {
        t.now_playing(info.as_ref().map(|i| (i.title.as_str(), i.artist.as_str())), info.as_ref().map_or(false, |i| i.playing));
    }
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

#[tauri::command]
fn app_quit(app: AppHandle) {
    tray::quit(&app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_main(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let handle = app.handle().clone();
            let dirs = store::Dirs::new(&handle)?;
            store::log_line(&dirs, &format!("dalga {} starting", handle.package_info().version));

            #[cfg(windows)]
            let hwnd = app.get_webview_window("main").and_then(|w| w.hwnd().ok()).map(|h| h.0 as usize);
            #[cfg(not(windows))]
            let hwnd: Option<usize> = None;

            app.manage(App {
                settings: settings::Settings::load(&dirs),
                auth: auth::Auth::load(&dirs),
                soloist: soloist::Soloist::new(&dirs),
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
            Ok(())
        })
        .on_window_event(|w, ev| {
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
            log_line,
            settings_get,
            settings_set,
            auth_status,
            auth_set_client_id,
            auth_login,
            auth_cancel,
            auth_logout,
            auth_token,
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
            open_folder,
            window_click_through,
            kaset_list,
            kaset_import,
            kaset_import_url,
            kaset_remove,
            kaset_edit,
            kaset_save_tapes,
            kaset_prune,
            discord_set,
            media_update,
            tray_set_update,
            set_close_to_tray,
            app_quit,
            apo_status,
            apo_apply,
            apo_install,
            apo_take_pending,
            cable_route,
            cable_check,
            audio_restart,
            cable_install,
            apo_open_configurator,
            open_windows_panel,
        ])
        .build(tauri::generate_context!())
        .expect("Naphian başlatılamadı");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            // Soloist arkada çalışmaya devam etmesin.
            if let Some(state) = handle.try_state::<App>() {
                state.soloist.stop();
                state.discord.set(String::new(), None);
            }
            // Sistem EQ'su uygulama kapanınca açık kalmasın.
            let _ = apo::apply(None);
        }
    });
}
