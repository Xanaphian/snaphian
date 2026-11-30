//! Görev çubuğunun sağ altındaki (bildirim alanı) Naphian simgesi.
//! Sol tık pencereyi gösterir; sağ tık menüsünden çalma, güncelleme ve
//! "Tamamen kapat" (ses motoruyla birlikte) yapılır.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

pub struct Tray {
    icon: TrayIcon<Wry>,
    play: MenuItem<Wry>,
    update: MenuItem<Wry>,
    /// Pencerenin X düğmesi uygulamayı kapatmak yerine tepsiye gizlesin mi?
    pub close_to_tray: AtomicBool,
    last_tip: Mutex<String>,
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn toggle_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false) {
            let _ = w.hide();
        } else {
            show_main(app);
        }
    }
}

/// Naphian'ı ses motoruyla birlikte tamamen kapatır.
pub fn quit(app: &AppHandle) {
    if let Some(state) = app.try_state::<crate::App>() {
        state.soloist.stop();
    }
    app.exit(0);
}

pub fn build(app: &AppHandle) -> tauri::Result<Tray> {
    let show = MenuItem::with_id(app, "show", "Naphian'ı göster / gizle", true, None::<&str>)?;
    let play = MenuItem::with_id(app, "toggle", "Çal / Duraklat", true, None::<&str>)?;
    let next = MenuItem::with_id(app, "next", "Sonraki şarkı", true, None::<&str>)?;
    let prev = MenuItem::with_id(app, "prev", "Önceki şarkı", true, None::<&str>)?;
    let update = MenuItem::with_id(app, "update", "Güncellemeleri denetle", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Tamamen kapat", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let sep3 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&show, &sep1, &play, &next, &prev, &sep2, &update, &sep3, &quit_item])?;

    let mut b = TrayIconBuilder::with_id("main")
        .tooltip("Naphian")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            "show" => toggle_main(app),
            "toggle" | "next" | "prev" => {
                let _ = app.emit("media-key", ev.id().as_ref().to_string());
            }
            "update" => {
                show_main(app);
                let _ = app.emit("tray-update", ());
            }
            "quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone());
    }
    let icon = b.build(app)?;
    Ok(Tray { icon, play, update, close_to_tray: AtomicBool::new(false), last_tip: Mutex::new(String::new()) })
}

impl Tray {
    /// Çalan şarkıyı ipucuna ve menüye yansıtır.
    pub fn now_playing(&self, title: Option<(&str, &str)>, playing: bool) {
        let tip = match title {
            Some((t, a)) if !t.is_empty() => {
                let s = format!("Naphian\n{t} · {a}");
                s.chars().take(120).collect()
            }
            _ => "Naphian".to_string(),
        };
        let mut last = self.last_tip.lock().unwrap();
        if *last != tip {
            let _ = self.icon.set_tooltip(Some(&tip));
            *last = tip;
        }
        let _ = self.play.set_text(if playing { "Duraklat" } else { "Çal" });
    }

    pub fn set_update(&self, version: Option<&str>) {
        let _ = self.update.set_text(match version {
            Some(v) => format!("Güncelle ve yeniden başlat ({v})"),
            None => "Güncellemeleri denetle".to_string(),
        });
    }

    pub fn closes_to_tray(&self) -> bool {
        self.close_to_tray.load(Ordering::Relaxed)
    }
}
