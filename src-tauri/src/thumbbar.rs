//! Görev çubuğu önizlemesinin altındaki tuşlar (Windows "thumbnail toolbar"):
//! önceki şarkı, çal / duraklat, sonraki şarkı ve beğen. Tuşa basılınca medya
//! tuşlarıyla aynı "media-key" olayı yayılır; simgeler çalma ve beğeni durumuna
//! göre güncellenir. Diğer sistemlerde hiçbir şey yapmaz.

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct ThumbState {
    pub playing: bool,
    /// None: beğenilemez (şarkı yok ya da kaset)
    pub liked: Option<bool>,
}

#[cfg(windows)]
mod imp {
    use super::ThumbState;
    use std::cell::RefCell;
    use tauri::{AppHandle, Emitter};
    use windows::core::{w, BOOL};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::Graphics::Gdi::{CreateBitmap, DeleteObject, HGDIOBJ};
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
    use windows::Win32::UI::Shell::{
        DefSubclassProc, ITaskbarList3, SetWindowSubclass, TaskbarList, THBF_DISABLED, THBF_ENABLED, THBN_CLICKED, THB_FLAGS, THB_ICON, THB_TOOLTIP,
        THUMBBUTTON,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        ChangeWindowMessageFilterEx, CreateIconIndirect, DestroyIcon, GetSystemMetrics, RegisterWindowMessageW, HICON, ICONINFO, MSGFLT_ALLOW,
        SM_CXSMICON, WM_COMMAND, WM_SETTINGCHANGE,
    };

    const ID_PREV: u32 = 1;
    const ID_TOGGLE: u32 = 2;
    const ID_NEXT: u32 = 3;
    const ID_LIKE: u32 = 4;
    const SUBCLASS_ID: usize = 0x6e61_7068; // "naph"

    #[derive(Clone, Copy)]
    enum Glyph {
        Prev,
        Play,
        Pause,
        Next,
        Heart,
        HeartFilled,
    }

    struct Icons {
        prev: HICON,
        play: HICON,
        pause: HICON,
        next: HICON,
        heart: HICON,
        heart_on: HICON,
    }

    impl Icons {
        fn build() -> Icons {
            let size = unsafe { GetSystemMetrics(SM_CXSMICON) }.clamp(16, 64) as usize;
            let fg = if light_theme() { [0x20, 0x20, 0x20] } else { [0xff, 0xff, 0xff] };
            let green = [0x1e, 0xd7, 0x60];
            Icons {
                prev: make_icon(size, Glyph::Prev, fg),
                play: make_icon(size, Glyph::Play, fg),
                pause: make_icon(size, Glyph::Pause, fg),
                next: make_icon(size, Glyph::Next, fg),
                heart: make_icon(size, Glyph::Heart, fg),
                heart_on: make_icon(size, Glyph::HeartFilled, green),
            }
        }
    }

    impl Drop for Icons {
        fn drop(&mut self) {
            for h in [self.prev, self.play, self.pause, self.next, self.heart, self.heart_on] {
                if !h.is_invalid() {
                    unsafe {
                        let _ = DestroyIcon(h);
                    }
                }
            }
        }
    }

    struct Bar {
        app: AppHandle,
        hwnd: HWND,
        msg_created: u32,
        taskbar: Option<ITaskbarList3>,
        added: bool,
        icons: Icons,
        icons_light: bool,
        state: ThumbState,
    }

    // Pencere ve COM nesnesi yalnızca ana (arayüz) iş parçacığında kullanılır.
    thread_local! {
        static BAR: RefCell<Option<Bar>> = const { RefCell::new(None) };
    }

    fn light_theme() -> bool {
        let mut v: u32 = 0;
        let mut len = std::mem::size_of::<u32>() as u32;
        let r = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
                w!("SystemUsesLightTheme"),
                RRF_RT_REG_DWORD,
                None,
                Some(&mut v as *mut u32 as *mut _),
                Some(&mut len),
            )
        };
        r.is_ok() && v == 1
    }

    // ---- Simgeleri çizme (kenarları yumuşatılmış, 4x4 örnekleme) ----

    fn in_poly(x: f32, y: f32, pts: &[(f32, f32)]) -> bool {
        // dışbükey, saat yönünde ya da tersine; tüm kenarlarda aynı işaret
        let mut pos = false;
        let mut neg = false;
        for i in 0..pts.len() {
            let (ax, ay) = pts[i];
            let (bx, by) = pts[(i + 1) % pts.len()];
            let c = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
            if c > 0.0 {
                pos = true;
            } else if c < 0.0 {
                neg = true;
            }
        }
        !(pos && neg)
    }

    fn in_rect(x: f32, y: f32, x0: f32, y0: f32, x1: f32, y1: f32) -> bool {
        x >= x0 && x <= x1 && y >= y0 && y <= y1
    }

    /// Kalp: iki daire ve altlarında bir üçgen.
    fn in_heart(x: f32, y: f32) -> bool {
        let r = 0.19;
        let c = |cx: f32| (x - cx) * (x - cx) + (y - 0.37) * (y - 0.37) <= r * r;
        c(0.32) || c(0.68) || in_poly(x, y, &[(0.142, 0.44), (0.858, 0.44), (0.5, 0.86)])
    }

    fn covered(g: Glyph, x: f32, y: f32) -> bool {
        match g {
            Glyph::Play => in_poly(x, y, &[(0.27, 0.15), (0.83, 0.5), (0.27, 0.85)]),
            Glyph::Pause => in_rect(x, y, 0.24, 0.17, 0.42, 0.83) || in_rect(x, y, 0.58, 0.17, 0.76, 0.83),
            Glyph::Next => in_poly(x, y, &[(0.18, 0.18), (0.66, 0.5), (0.18, 0.82)]) || in_rect(x, y, 0.68, 0.18, 0.82, 0.82),
            Glyph::Prev => in_poly(x, y, &[(0.82, 0.18), (0.34, 0.5), (0.82, 0.82)]) || in_rect(x, y, 0.18, 0.18, 0.32, 0.82),
            Glyph::HeartFilled => in_heart(x, y),
            Glyph::Heart => {
                // kontur: kalbin içinde olup çevresindeki noktalardan biri dışarıda kalan yerler
                if !in_heart(x, y) {
                    return false;
                }
                let t = 0.085;
                (0..12).any(|i| {
                    let a = i as f32 * std::f32::consts::PI / 6.0;
                    !in_heart(x + t * a.cos(), y + t * a.sin())
                })
            }
        }
    }

    fn make_icon(size: usize, g: Glyph, rgb: [u8; 3]) -> HICON {
        const SS: usize = 4;
        let mut bgra = vec![0u8; size * size * 4];
        for py in 0..size {
            for px in 0..size {
                let mut n = 0;
                for sy in 0..SS {
                    for sx in 0..SS {
                        let x = (px as f32 + (sx as f32 + 0.5) / SS as f32) / size as f32;
                        let y = (py as f32 + (sy as f32 + 0.5) / SS as f32) / size as f32;
                        if covered(g, x, y) {
                            n += 1;
                        }
                    }
                }
                let a = (n * 255 / (SS * SS)) as u8;
                let o = (py * size + px) * 4;
                bgra[o] = rgb[2];
                bgra[o + 1] = rgb[1];
                bgra[o + 2] = rgb[0];
                bgra[o + 3] = a;
            }
        }
        unsafe {
            let color = CreateBitmap(size as i32, size as i32, 1, 32, Some(bgra.as_ptr() as *const _));
            // 1 bitlik maske: satırlar 2 bayta hizalı; hepsi 0 (saydamlığı alfa belirler)
            let stride = size.div_ceil(16) * 2;
            let mask_bits = vec![0u8; stride * size];
            let mask = CreateBitmap(size as i32, size as i32, 1, 1, Some(mask_bits.as_ptr() as *const _));
            let info = ICONINFO { fIcon: BOOL(1), xHotspot: 0, yHotspot: 0, hbmMask: mask, hbmColor: color };
            let icon = CreateIconIndirect(&info).unwrap_or_default();
            let _ = DeleteObject(HGDIOBJ(color.0));
            let _ = DeleteObject(HGDIOBJ(mask.0));
            icon
        }
    }

    // ---- Tuşlar ----

    fn button(id: u32, icon: HICON, tip: &str, enabled: bool) -> THUMBBUTTON {
        let mut b = THUMBBUTTON {
            dwMask: THB_ICON | THB_TOOLTIP | THB_FLAGS,
            iId: id,
            hIcon: icon,
            dwFlags: if enabled { THBF_ENABLED } else { THBF_DISABLED },
            ..Default::default()
        };
        for (i, c) in tip.encode_utf16().take(259).enumerate() {
            b.szTip[i] = c;
        }
        b
    }

    fn buttons(bar: &Bar) -> [THUMBBUTTON; 4] {
        let ic = &bar.icons;
        let st = bar.state;
        [
            button(ID_PREV, ic.prev, "Önceki şarkı", true),
            if st.playing { button(ID_TOGGLE, ic.pause, "Duraklat", true) } else { button(ID_TOGGLE, ic.play, "Çal", true) },
            button(ID_NEXT, ic.next, "Sonraki şarkı", true),
            match st.liked {
                Some(true) => button(ID_LIKE, ic.heart_on, "Beğenilenlerden çıkar", true),
                Some(false) => button(ID_LIKE, ic.heart, "Beğenilenlere ekle", true),
                None => button(ID_LIKE, ic.heart, "Beğen", false),
            },
        ]
    }

    /// Tuşları görev çubuğuna ekler ya da (eklenmişse) günceller.
    /// COM çağrısı sırasında pencereye ileti gelebileceği için RefCell ödünç alınmadan yapılır.
    fn sync(add: bool) {
        let snap = BAR.with(|b| {
            let mut b = b.try_borrow_mut().ok()?;
            let bar = b.as_mut()?;
            if bar.taskbar.is_none() {
                bar.taskbar = unsafe {
                    CoCreateInstance::<_, ITaskbarList3>(&TaskbarList, None, CLSCTX_INPROC_SERVER)
                        .ok()
                        .filter(|t| t.HrInit().is_ok())
                };
            }
            Some((bar.taskbar.clone()?, bar.hwnd, buttons(bar), add || !bar.added))
        });
        let Some((tb, hwnd, btns, add)) = snap else { return };
        let ok = unsafe {
            if add {
                // Görev çubuğu düğmesi yeniden oluştuysa ekle; zaten ekliyse güncelle.
                tb.ThumbBarAddButtons(hwnd, &btns).is_ok() || tb.ThumbBarUpdateButtons(hwnd, &btns).is_ok()
            } else {
                tb.ThumbBarUpdateButtons(hwnd, &btns).is_ok()
            }
        };
        BAR.with(|b| {
            if let Ok(mut b) = b.try_borrow_mut() {
                if let Some(bar) = b.as_mut() {
                    bar.added = ok;
                }
            }
        });
    }

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _id: usize, _data: usize) -> LRESULT {
        if msg == WM_COMMAND && ((wp.0 >> 16) & 0xffff) as u32 == THBN_CLICKED {
            let key = match (wp.0 & 0xffff) as u32 {
                ID_PREV => Some("prev"),
                ID_TOGGLE => Some("toggle"),
                ID_NEXT => Some("next"),
                ID_LIKE => Some("like"),
                _ => None,
            };
            if let Some(key) = key {
                let app = BAR.with(|b| b.try_borrow().ok().and_then(|b| b.as_ref().map(|bar| bar.app.clone())));
                if let Some(app) = app {
                    let _ = app.emit("media-key", key);
                }
                return LRESULT(0);
            }
        } else if msg == WM_SETTINGCHANGE {
            // Açık / koyu tema değiştiyse simgeleri yeniden çiz.
            let light = light_theme();
            let changed = BAR.with(|b| {
                let mut b = b.try_borrow_mut().ok()?;
                let bar = b.as_mut()?;
                let was_light = bar.icons_light;
                if was_light == light {
                    return None;
                }
                bar.icons = Icons::build();
                bar.icons_light = light;
                Some(())
            });
            if changed.is_some() {
                sync(false);
            }
        } else {
            let created = BAR.with(|b| b.try_borrow().ok().and_then(|b| b.as_ref().map(|bar| bar.msg_created)));
            if created == Some(msg) && msg != 0 {
                sync(true);
                return LRESULT(0);
            }
        }
        unsafe { DefSubclassProc(hwnd, msg, wp, lp) }
    }

    /// Ana iş parçacığında çağrılmalı (Tauri `setup`).
    pub fn install(app: &AppHandle, hwnd: usize) {
        let hwnd = HWND(hwnd as *mut _);
        let msg_created = unsafe { RegisterWindowMessageW(w!("TaskbarButtonCreated")) };
        unsafe {
            // Yönetici olarak çalışırken de Explorer'ın iletileri ulaşsın.
            let _ = ChangeWindowMessageFilterEx(hwnd, msg_created, MSGFLT_ALLOW, None);
            let _ = ChangeWindowMessageFilterEx(hwnd, WM_COMMAND, MSGFLT_ALLOW, None);
        }
        BAR.with(|b| {
            *b.borrow_mut() = Some(Bar {
                app: app.clone(),
                hwnd,
                msg_created,
                taskbar: None,
                added: false,
                icons: Icons::build(),
                icons_light: light_theme(),
                state: ThumbState { playing: false, liked: None },
            });
        });
        unsafe {
            let _ = SetWindowSubclass(hwnd, Some(proc), SUBCLASS_ID, 0);
        }
        // Pencere zaten görünürse düğme oluşmuştur; ileti bir daha gelmeyebilir.
        sync(true);
    }

    pub fn update(app: &AppHandle, state: ThumbState) {
        let _ = app.run_on_main_thread(move || {
            let changed = BAR.with(|b| {
                let mut b = b.try_borrow_mut().ok()?;
                let bar = b.as_mut()?;
                if bar.state == state && bar.added {
                    return None;
                }
                bar.state = state;
                Some(())
            });
            if changed.is_some() {
                sync(false);
            }
        });
    }
}

#[cfg(not(windows))]
mod imp {
    use super::ThumbState;
    use tauri::AppHandle;

    pub fn install(_app: &AppHandle, _hwnd: usize) {}
    pub fn update(_app: &AppHandle, _state: ThumbState) {}
}

pub use imp::{install, update};
