//! Windows açılınca Naphian'ı başlatma (Başlangıç uygulamaları).
//!
//! Kayıt `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\Naphian` değeridir; Windows'un
//! Ayarlar > Uygulamalar > Başlangıç listesi ve Görev Yöneticisi bunu gösterir. Kullanıcı
//! orada kapatırsa Windows `...\Explorer\StartupApproved\Run` altına "kapalı" işareti yazar;
//! bu yüzden açık/kapalı durumu ikisine birden bakılarak okunur ve Naphian'dan açılınca
//! o işaret de silinir.
//!
//! Başlangıçta `--autostart` ile açılır: pencere gösterilmez, Naphian sağ alttaki simgede bekler.

pub const ARG: &str = "--autostart";

#[cfg(windows)]
mod imp {
    use windows::core::{w, PCWSTR};
    use windows::Win32::System::Registry::{RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_BINARY, RRF_RT_REG_SZ};

    const RUN: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    const APPROVED: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run");
    const NAME: PCWSTR = w!("Naphian");

    pub fn is_enabled() -> bool {
        let mut len: u32 = 0;
        let has_run = unsafe { RegGetValueW(HKEY_CURRENT_USER, RUN, NAME, RRF_RT_REG_SZ, None, None, Some(&mut len)) }.is_ok();
        if !has_run {
            return false;
        }
        // StartupApproved: 12 baytlık değer, ilk bayt çiftse açık (02), tekse kapalı (03).
        let mut buf = [0u8; 16];
        let mut blen = buf.len() as u32;
        let r = unsafe { RegGetValueW(HKEY_CURRENT_USER, APPROVED, NAME, RRF_RT_REG_BINARY, None, Some(buf.as_mut_ptr() as *mut _), Some(&mut blen)) };
        !(r.is_ok() && blen > 0 && buf[0] & 1 == 1)
    }

    pub fn set(on: bool) -> Result<(), String> {
        if on {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let cmd = format!("\"{}\" {}", exe.display(), super::ARG);
            let wide: Vec<u16> = cmd.encode_utf16().chain(std::iter::once(0)).collect();
            let r = unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, RUN, NAME, REG_SZ.0, Some(wide.as_ptr() as *const _), (wide.len() * 2) as u32) };
            if r.is_err() {
                return Err(format!("başlangıç kaydı yazılamadı ({})", r.0));
            }
            // Windows'ta daha önce kapatıldıysa o işaret açmayı engellemesin.
            unsafe {
                let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, APPROVED, NAME);
            }
        } else {
            unsafe {
                let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, NAME);
                let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, APPROVED, NAME);
            }
        }
        if is_enabled() == on {
            Ok(())
        } else {
            Err("başlangıç ayarı değiştirilemedi".into())
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn is_enabled() -> bool {
        false
    }
    pub fn set(_on: bool) -> Result<(), String> {
        Err("yalnız Windows'ta".into())
    }
}

pub use imp::{is_enabled, set};

/// Bu açılış Windows başlangıcından mı geldi?
pub fn launched_at_login() -> bool {
    std::env::args().any(|a| a == ARG)
}
