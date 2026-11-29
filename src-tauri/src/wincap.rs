//! Windows: tek bir uygulamanın (Soloist) sesini yakalama ve o uygulamanın
//! hoparlöre giden sesini kısma.
//!
//! Windows 10 2004'ten beri bir sürecin sesi "process loopback" ile ayrıca
//! yakalanabiliyor (sanal kablo gerekmez). Yakalanan ses, Windows ses
//! karıştırıcısındaki uygulama ses düzeyinden SONRA alınır; Soloist'i tamamen
//! kısarsak yakalanan ses de susar. Bu yüzden Soloist'in uygulama ses düzeyini
//! çok düşük bir değere (LEVEL, yaklaşık -54 dB) indiririz ve yakalanan sesi
//! aynı oranda geri yükseltiriz. Windows sesi kayan noktalı sayılarla
//! karıştırdığı için bu işlem kayıpsızdır; hoparlörden sızan kuru ses de
//! duyulmayacak kadar kısıktır.
//!
//! Soloist'in eski ses düzeyi diske yazılır: Naphian çökse bile bir sonraki
//! açılışta geri konur (Windows uygulama ses düzeyini kalıcı saklar).

#![cfg(windows)]

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::channel;
use std::sync::Arc;
use std::time::Duration;
use windows::core::{implement, Interface, Ref, Result as WinResult, HRESULT, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::StructuredStorage::{PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, BLOB, CLSCTX_ALL, COINIT_MULTITHREADED};
use windows::Win32::System::Threading::{CreateEventW, SetEvent, WaitForSingleObject};
use windows::Win32::System::Variant::VT_BLOB;

/// Soloist'in kısıldığı uygulama ses düzeyi (0..1). Yakalanan ses 1/LEVEL ile yükseltilir.
pub const LEVEL: f32 = 0.002;
pub const SAMPLE_RATE: u32 = 44_100;

const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
const REFTIMES_PER_MS: i64 = 10_000;

struct Com;
impl Com {
    fn init() -> Self {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        Com
    }
}
impl Drop for Com {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

#[implement(IActivateAudioInterfaceCompletionHandler)]
struct Completion {
    event: HANDLE,
}

impl IActivateAudioInterfaceCompletionHandler_Impl for Completion_Impl {
    fn ActivateCompleted(&self, _op: Ref<IActivateAudioInterfaceAsyncOperation>) -> WinResult<()> {
        unsafe { SetEvent(self.event) }
    }
}

/// Bir sürecin (ve alt süreçlerinin) sesini yakalamak için ses istemcisi açar.
fn activate_process_loopback(pid: u32) -> std::result::Result<IAudioClient, String> {
    unsafe {
        let params = AUDIOCLIENT_ACTIVATION_PARAMS {
            ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
            Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
                ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                    TargetProcessId: pid,
                    ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
                },
            },
        };
        let prop = PROPVARIANT {
            Anonymous: PROPVARIANT_0 {
                Anonymous: std::mem::ManuallyDrop::new(PROPVARIANT_0_0 {
                    vt: VT_BLOB,
                    wReserved1: 0,
                    wReserved2: 0,
                    wReserved3: 0,
                    Anonymous: PROPVARIANT_0_0_0 {
                        blob: BLOB {
                            cbSize: std::mem::size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>() as u32,
                            pBlobData: &params as *const _ as *mut u8,
                        },
                    },
                }),
            },
        };
        let event = CreateEventW(None, false, false, PCWSTR::null()).map_err(|e| format!("event: {e}"))?;
        let handler: IActivateAudioInterfaceCompletionHandler = Completion { event }.into();
        let op = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, &IAudioClient::IID, Some(&prop), &handler)
            .map_err(|e| format!("ActivateAudioInterfaceAsync: {e}"))?;
        let waited = WaitForSingleObject(event, 5000);
        let _ = CloseHandle(event);
        if waited != WAIT_OBJECT_0 {
            return Err("ses yakalama açılamadı (zaman aşımı)".into());
        }
        let mut hr = HRESULT(0);
        let mut unk = None;
        op.GetActivateResult(&mut hr, &mut unk).map_err(|e| format!("GetActivateResult: {e}"))?;
        hr.ok().map_err(|e| format!("process loopback: {e}"))?;
        unk.ok_or("ses istemcisi gelmedi")?.cast::<IAudioClient>().map_err(|e| e.to_string())
    }
}

/// Yakalama: Soloist'in sesini (44,1 kHz stereo f32, iç içe) `on_pcm`'e verir.
/// `stop` true olunca döner. Soloist'in ses düzeyini kısmak `Takeover`'ın işidir.
pub fn capture(pid: u32, stop: Arc<AtomicBool>, on_ready: impl FnOnce(), mut on_pcm: impl FnMut(&[f32])) -> std::result::Result<(), String> {
    let _com = Com::init();
    unsafe {
        let client = activate_process_loopback(pid)?;
        let format = WAVEFORMATEX {
            wFormatTag: WAVE_FORMAT_IEEE_FLOAT,
            nChannels: 2,
            nSamplesPerSec: SAMPLE_RATE,
            nAvgBytesPerSec: SAMPLE_RATE * 8,
            nBlockAlign: 8,
            wBitsPerSample: 32,
            cbSize: 0,
        };
        client
            .Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
                200 * REFTIMES_PER_MS,
                0,
                &format,
                None,
            )
            .map_err(|e| format!("Initialize: {e}"))?;
        let event = CreateEventW(None, false, false, PCWSTR::null()).map_err(|e| format!("event: {e}"))?;
        client.SetEventHandle(event).map_err(|e| format!("SetEventHandle: {e}"))?;
        let cap: IAudioCaptureClient = client.GetService().map_err(|e| format!("GetService: {e}"))?;
        client.Start().map_err(|e| format!("Start: {e}"))?;
        on_ready();
        let gain = 1.0 / LEVEL;
        let mut buf: Vec<f32> = Vec::with_capacity(8192);
        let result = loop {
            if stop.load(Ordering::Relaxed) {
                break Ok(());
            }
            // Ses yokken olay gelmez; yine de durdurma isteğine bakabilmek için zaman aşımı.
            let _ = WaitForSingleObject(event, 100);
            // Bekleyen tüm paketleri al (tampon boşken GetBuffer 0 kare döndürür).
            for _ in 0..64 {
                let mut data = std::ptr::null_mut();
                let mut frames = 0u32;
                let mut flags = 0u32;
                if cap.GetBuffer(&mut data, &mut frames, &mut flags, None, None).is_err() {
                    break;
                }
                if frames == 0 {
                    break;
                }
                buf.clear();
                let count = frames as usize * 2;
                if flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0 || data.is_null() {
                    buf.resize(count, 0.0);
                } else {
                    let src = std::slice::from_raw_parts(data as *const f32, count);
                    buf.extend(src.iter().map(|s| (s * gain).clamp(-1.0, 1.0)));
                }
                let _ = cap.ReleaseBuffer(frames);
                on_pcm(&buf);
            }
        };
        let _ = client.Stop();
        let _ = CloseHandle(event);
        result
    }
}

// ---- Soloist'in uygulama ses düzeyi ----

/// Tüm etkin çıkış aygıtlarında adı "soloist" geçen süreçlerin ses oturumları.
fn soloist_sessions() -> Vec<ISimpleAudioVolume> {
    let mut out = vec![];
    unsafe {
        let Ok(en) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) else { return out };
        let Ok(devices) = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) else { return out };
        let count = devices.GetCount().unwrap_or(0);
        for i in 0..count {
            let Ok(dev) = devices.Item(i) else { continue };
            let Ok(mgr) = dev.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
            let Ok(list) = mgr.GetSessionEnumerator() else { continue };
            let n = list.GetCount().unwrap_or(0);
            for j in 0..n {
                let Ok(ctl) = list.GetSession(j) else { continue };
                let Ok(ctl2) = ctl.cast::<IAudioSessionControl2>() else { continue };
                let id = ctl2.GetSessionIdentifier().ok().and_then(|p| {
                    let s = p.to_string().ok();
                    windows::Win32::System::Com::CoTaskMemFree(Some(p.0 as _));
                    s
                });
                if id.map(|s| s.to_ascii_lowercase().contains("soloist")).unwrap_or(false) {
                    if let Ok(v) = ctl.cast::<ISimpleAudioVolume>() {
                        out.push(v);
                    }
                }
            }
        }
    }
    out
}

/// Soloist'in oturumlarını `level`'a çeker; ilk bulunan oturumun eski düzeyini döndürür.
pub fn set_soloist_level(level: f32) -> Option<f32> {
    let _com = Com::init();
    let mut before = None;
    for v in soloist_sessions() {
        unsafe {
            if before.is_none() {
                before = v.GetMasterVolume().ok();
            }
            let _ = v.SetMasterVolume(level, std::ptr::null());
        }
    }
    before
}

/// Soloist'in (ilk bulunan) oturumunun şu anki düzeyi.
pub fn soloist_level() -> Option<f32> {
    let _com = Com::init();
    soloist_sessions().first().and_then(|v| unsafe { v.GetMasterVolume().ok() })
}

/// Ayrı bir iş parçacığında COM çağrısı yapıp sonucunu bekler (Tauri iş parçacıklarında
/// COM başka bir modda açılmış olabilir).
pub fn on_com_thread<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    let (tx, rx) = channel();
    let _ = std::thread::spawn(move || {
        let _ = tx.send(f());
    });
    rx.recv_timeout(Duration::from_secs(5)).ok()
}
