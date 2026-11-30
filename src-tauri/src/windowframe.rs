//! Çark görünümünde Windows'un pencereye başlık çubuğu ya da çerçeve çizmesini engeller.
//!
//! Pencere çerçevesiz olsa da tao, WS_CAPTION stilini tutar ve stilleri kendi bayraklarından
//! yeniden yazabilir (her zaman üstte, küçült/geri yükle, gölge...). Başlık stili duran bir
//! pencerede Windows'un DefWindowProc'u bazı iletilerde başlık çubuğunu doğrudan pencereye
//! çizer: başlık metni değişince (WM_SETTEXT; uygulama her şarkıda pencere başlığını
//! güncelliyor), odak değişince (WM_NCACTIVATE) ve WM_NCPAINT'te. Saydam / katmanlı pencerede
//! bu, cihazın üstüne binen eski tarz bir başlık çubuğu olarak görünür.
//!
//! Burada pencereye bir alt sınıf (subclass) takılır. Çark görünümü açıkken:
//! - WM_STYLECHANGING: başlık, boyutlandırma çerçevesi ve büyüt tuşu stilleri hiç geri gelmez,
//! - WM_SETTEXT / WM_SETICON: metin pencere görünmezmiş gibi değiştirilir (çizim yapılmaz),
//! - WM_NCACTIVATE: etkinlik durumu işlenir ama çerçeve yeniden çizilmez,
//! - WM_NCPAINT: hiçbir şey çizilmez.

#[cfg(windows)]
mod imp {
    use crate::WINDOW_BARE;
    use std::sync::atomic::Ordering;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongW, SetWindowLongW, GWL_STYLE, STYLESTRUCT, WM_NCACTIVATE, WM_NCPAINT,
        WM_SETICON, WM_SETTEXT, WM_STYLECHANGING, WS_CAPTION, WS_MAXIMIZE, WS_MAXIMIZEBOX,
        WS_MINIMIZE, WS_THICKFRAME, WS_VISIBLE,
    };

    const SUBCLASS_ID: usize = 0x6672_616d; // "fram"

    /// Çark görünümünde pencerede olmaması gereken stiller.
    const STRIP: u32 = WS_CAPTION.0 | WS_THICKFRAME.0 | WS_MAXIMIZEBOX.0;

    unsafe extern "system" fn proc(
        hwnd: HWND,
        msg: u32,
        wp: WPARAM,
        lp: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        unsafe { bare_proc(hwnd, msg, wp, lp) }
    }

    unsafe fn bare_proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
        unsafe {
            if WINDOW_BARE.load(Ordering::Relaxed) {
                match msg {
                    WM_STYLECHANGING if wp.0 as i32 == GWL_STYLE.0 && lp.0 != 0 => {
                        let ss = &mut *(lp.0 as *mut STYLESTRUCT);
                        // Küçültülmüş / büyütülmüş pencereye dokunma: geri yüklenebilsin
                        if ss.styleNew & (WS_MINIMIZE.0 | WS_MAXIMIZE.0) == 0 {
                            ss.styleNew &= !STRIP;
                        }
                    }
                    WM_SETTEXT | WM_SETICON => {
                        let style = GetWindowLongW(hwnd, GWL_STYLE);
                        if style as u32 & WS_VISIBLE.0 != 0 {
                            // Görünmez pencerede DefWindowProc başlığı çizmez; metin yine de değişir
                            SetWindowLongW(hwnd, GWL_STYLE, (style as u32 & !WS_VISIBLE.0) as i32);
                            let r = DefSubclassProc(hwnd, msg, wp, lp);
                            SetWindowLongW(
                                hwnd,
                                GWL_STYLE,
                                GetWindowLongW(hwnd, GWL_STYLE) | WS_VISIBLE.0 as i32,
                            );
                            return r;
                        }
                    }
                    // lParam = -1: DefWindowProc etkinliği işler ama çerçeveyi yeniden çizmez
                    WM_NCACTIVATE => return DefSubclassProc(hwnd, msg, wp, LPARAM(-1)),
                    WM_NCPAINT => return LRESULT(0),
                    _ => {}
                }
            }
            DefSubclassProc(hwnd, msg, wp, lp)
        }
    }

    /// Ana iş parçacığında çağrılmalı (Tauri `setup`).
    pub fn install(hwnd: usize) {
        unsafe {
            let _ = SetWindowSubclass(HWND(hwnd as *mut _), Some(proc), SUBCLASS_ID, 0);
        }
    }
}

#[cfg(windows)]
pub use imp::install;
