//! `naphian://` bağlantıları. Discord'daki "Eşlik et" sayfası `naphian://esle/<kod>` adresini
//! açar; Windows bunu Naphian'a iletir. Naphian açıksa ikinci süreç tek-örnek eklentisiyle
//! kapanır ve adres çalışan pencereye "deep-link" olayı olarak gelir. Kapalıysa ilk açılışta
//! arayüz `deep_link_take` ile bekleyen adresi alır.
//!
//! Kayıt kullanıcı başına (`HKCU\Software\Classes\naphian`), yönetici izni istemez; her
//! açılışta yeniden yazılır, böylece Naphian taşınsa da güncel exe yolunu gösterir.

use std::sync::Mutex;

pub const SCHEME: &str = "naphian://";

static PENDING: Mutex<Option<String>> = Mutex::new(None);

/// Komut satırından `naphian://` adresini bulur (yalnız güvenli karakterler, en çok 200).
pub fn find(args: &[String]) -> Option<String> {
    args.iter()
        .map(|a| a.trim().trim_matches('"'))
        .find(|a| a.len() <= 200 && a.to_ascii_lowercase().starts_with(SCHEME))
        .filter(|a| a.chars().all(|c| c.is_ascii_alphanumeric() || ":/-_.?=&".contains(c)))
        .map(String::from)
}

pub fn set_pending(url: String) {
    if let Ok(mut p) = PENDING.lock() {
        *p = Some(url);
    }
}

pub fn take_pending() -> Option<String> {
    PENDING.lock().ok().and_then(|mut p| p.take())
}

#[cfg(windows)]
pub fn register() -> Result<(), String> {
    use windows::core::{w, PCWSTR};
    use windows::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};

    fn put(key: PCWSTR, name: PCWSTR, value: &str) -> Result<(), String> {
        let wide: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
        let r = unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, key, name, REG_SZ.0, Some(wide.as_ptr() as *const _), (wide.len() * 2) as u32) };
        if r.is_err() {
            return Err(format!("naphian:// kaydı yazılamadı ({})", r.0));
        }
        Ok(())
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe = exe.display().to_string();
    put(w!("Software\\Classes\\naphian"), PCWSTR::null(), "URL:Naphian")?;
    put(w!("Software\\Classes\\naphian"), w!("URL Protocol"), "")?;
    put(w!("Software\\Classes\\naphian\\DefaultIcon"), PCWSTR::null(), &format!("\"{exe}\",0"))?;
    put(w!("Software\\Classes\\naphian\\shell\\open\\command"), PCWSTR::null(), &format!("\"{exe}\" \"%1\""))?;
    Ok(())
}

#[cfg(not(windows))]
pub fn register() -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_link() {
        let a = vec!["Naphian.exe".to_string(), "naphian://esle/AbC-12_xyz".to_string()];
        assert_eq!(find(&a).as_deref(), Some("naphian://esle/AbC-12_xyz"));
        let q = vec!["x".to_string(), "\"naphian://esle/abc\"".to_string()];
        assert_eq!(find(&q).as_deref(), Some("naphian://esle/abc"));
        assert_eq!(find(&["naphian://esle/a b".to_string()]), None);
        assert_eq!(find(&["--autostart".to_string()]), None);
    }
}
