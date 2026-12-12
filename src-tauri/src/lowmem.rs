//! Naphian kullanılmıyorken WebView2'den belleğini küçültmesini ister. Arayüz kapanmaz: betikler,
//! zamanlayıcılar ve ses çalışmaya devam eder; WebView2 yalnız önbelleklerini boşaltır.
//!
//! - Pencere simge durumunda ya da sağ alttaki simgedeyken: gizli kaldığı sürece küçük kalır.
//! - Pencere açık ama başka bir programa geçilmişse: bir kez toparlanır, sonra normale döner.
//! - Pencereye dönülünce hemen normale döner.

#[cfg(windows)]
mod imp {
    use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
    use std::sync::OnceLock;
    use std::time::Duration;
    use tauri::{AppHandle, Manager};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{IsIconic, IsWindowVisible, WM_ACTIVATE, WM_WINDOWPOSCHANGED};

    const SUBCLASS_ID: usize = 0x6c6f_776d; // "lowm"
    /// Pencere kısa süre gizlenip geri açılınca bellek boşuna boşaltılıp doldurulmasın.
    const HIDDEN_DELAY: Duration = Duration::from_secs(10);
    /// Pencere açık ama başka bir programa geçilmiş: bu kadar sonra bellek bir kez toparlanır.
    const IDLE_DELAY: Duration = Duration::from_secs(30);
    /// Toparlama süresi. Sonra normale dönülür ki görünen pencere akıcı kalsın.
    const IDLE_HOLD: Duration = Duration::from_secs(60);

    #[derive(Clone, Copy, PartialEq)]
    enum Mode {
        /// Kullanılıyor
        Active = 0,
        /// Açık ama odakta değil
        Idle = 1,
        /// Simge durumunda ya da sağ alttaki simgede
        Hidden = 2,
    }

    static APP: OnceLock<AppHandle> = OnceLock::new();
    static FOCUSED: AtomicBool = AtomicBool::new(true);
    static MODE: AtomicU8 = AtomicU8::new(Mode::Active as u8);
    /// Her durum değişiminde artar; bekleyen eski istekler böylece boşa düşer.
    static SEQ: AtomicU64 = AtomicU64::new(0);

    fn update(hwnd: HWND) {
        let hidden = unsafe { !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() };
        let mode = match (hidden, FOCUSED.load(Ordering::Relaxed)) {
            (true, _) => Mode::Hidden,
            (_, false) => Mode::Idle,
            _ => Mode::Active,
        };
        if MODE.swap(mode as u8, Ordering::Relaxed) == mode as u8 {
            return;
        }
        let mine = SEQ.fetch_add(1, Ordering::Relaxed) + 1;
        let Some(app) = APP.get().cloned() else { return };
        // Pencere iletisinin içindeyiz: WebView'e buradan dokunmak yerine sıraya bırakılır.
        tauri::async_runtime::spawn(async move {
            match mode {
                Mode::Active => apply(&app, mine, false),
                Mode::Hidden => {
                    tokio::time::sleep(HIDDEN_DELAY).await;
                    apply(&app, mine, true);
                }
                Mode::Idle => {
                    apply(&app, mine, false);
                    tokio::time::sleep(IDLE_DELAY).await;
                    apply(&app, mine, true);
                    tokio::time::sleep(IDLE_HOLD).await;
                    apply(&app, mine, false);
                }
            }
        });
    }

    fn apply(app: &AppHandle, mine: u64, low: bool) {
        let Some(w) = app.get_webview_window("main") else { return };
        let _ = w.with_webview(move |wv| {
            use webview2_com::Microsoft::Web::WebView2::Win32::*;
            use windows_core::Interface;
            // Ana iş parçacığı: beklerken pencere yeniden değiştiyse bu istek eskidir
            if SEQ.load(Ordering::Relaxed) != mine {
                return;
            }
            let level = if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
            let res = (|| -> windows_core::Result<()> {
                unsafe { wv.controller().CoreWebView2()?.cast::<ICoreWebView2_19>()?.SetMemoryUsageTargetLevel(level) }
            })();
            // Eski WebView2'de bu özellik yoktur; uygulama eskisi gibi çalışır
            if let Err(e) = res {
                eprintln!("lowmem: {e}");
            }
        });
    }

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _id: usize, _data: usize) -> LRESULT {
        unsafe {
            let r = DefSubclassProc(hwnd, msg, wp, lp);
            match msg {
                // Göster, gizle, küçült ve geri yükle: hepsi bu iletiyle biter
                WM_WINDOWPOSCHANGED => update(hwnd),
                // Alt sözcük 0: pencere odağı başka bir programa bıraktı
                WM_ACTIVATE => {
                    FOCUSED.store(wp.0 & 0xffff != 0, Ordering::Relaxed);
                    update(hwnd);
                }
                _ => {}
            }
            r
        }
    }

    /// Ana iş parçacığında çağrılmalı (Tauri `setup`). Pencere o an gizliyse (Windows'la açılış)
    /// küçültme de o andan başlar.
    pub fn install(app: &AppHandle, hwnd: usize) {
        let _ = APP.set(app.clone());
        let hwnd = HWND(hwnd as *mut _);
        unsafe {
            let _ = SetWindowSubclass(hwnd, Some(proc), SUBCLASS_ID, 0);
        }
        update(hwnd);
    }
}

#[cfg(windows)]
pub use imp::install;
