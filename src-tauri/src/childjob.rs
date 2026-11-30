//! Naphian'ın başlattığı yan süreçleri (Soloist) Windows iş nesnesine bağlar.
//! İş nesnesi "kapanınca hepsini öldür" ayarlıdır ve tutamacı yalnız Naphian'da
//! durur: Naphian hangi yolla biterse bitsin (Tamamen kapat, güncelleme, çökme,
//! Görev Yöneticisi'nden "Görevi sonlandır"), Windows tutamacı kapatır ve Soloist
//! de onunla birlikte kapanır. Böylece arkada sahipsiz çalan Soloist kalmaz.

#[cfg(windows)]
mod imp {
    use std::os::windows::io::AsRawHandle;
    use std::sync::OnceLock;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    /// Tutamaç süreç boyunca açık kalır (bilerek hiç kapatılmaz).
    struct Job(isize);

    fn job() -> Option<HANDLE> {
        static JOB: OnceLock<Option<Job>> = OnceLock::new();
        JOB.get_or_init(|| unsafe {
            let h = CreateJobObjectW(None, PCWSTR::null()).ok()?;
            let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(
                h,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
            .ok()?;
            Some(Job(h.0 as isize))
        })
        .as_ref()
        .map(|j| HANDLE(j.0 as *mut core::ffi::c_void))
    }

    pub fn bind(child: &std::process::Child) -> Result<(), String> {
        let job = job().ok_or("iş nesnesi kurulamadı")?;
        let proc = HANDLE(child.as_raw_handle() as *mut core::ffi::c_void);
        unsafe { AssignProcessToJobObject(job, proc) }.map_err(|e| e.to_string())
    }
}

/// Süreci Naphian'a bağla: Naphian kapanınca o da kapansın.
#[cfg(windows)]
pub fn bind(child: &std::process::Child) -> Result<(), String> {
    imp::bind(child)
}

#[cfg(not(windows))]
pub fn bind(_child: &std::process::Child) -> Result<(), String> {
    Ok(())
}
