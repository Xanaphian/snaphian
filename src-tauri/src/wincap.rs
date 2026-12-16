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
use std::sync::Arc;
use windows::core::{implement, Interface, Ref, Result as WinResult, HRESULT, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::StructuredStorage::{PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, BLOB, CLSCTX_ALL, COINIT_MULTITHREADED};
use windows::Win32::System::Threading::{CreateEventW, SetEvent, WaitForSingleObject};
use windows::Win32::System::Variant::VT_BLOB;

/// Soloist'in kısıldığı uygulama ses düzeyi (0..1). Yakalanan ses 1/LEVEL ile yükseltilir.
pub const LEVEL_DEFAULT: f32 = 0.002;

/// Kısma düzeyi (testte NAPHIAN_FX_LEVEL ile değiştirilebilir).
pub fn level() -> f32 {
    std::env::var("NAPHIAN_FX_LEVEL").ok().and_then(|v| v.parse().ok()).filter(|v: &f32| *v > 0.0 && *v <= 1.0).unwrap_or(LEVEL_DEFAULT)
}
pub const SAMPLE_RATE: u32 = 44_100;

const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
const REFTIMES_PER_MS: i64 = 10_000;

/// Yardımcı süreçte adım adım iz (stderr'e "trace: …"; günlüğe düşer).
fn trace(step: &str) {
    eprintln!("trace: {step}");
}

pub struct Com;
impl Com {
    pub fn init() -> Self {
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
        // PROPVARIANT'ın Drop'u PropVariantClear çağırır ve blob'u serbest bırakmaya çalışır;
        // blob yığında duran `params`'ı gösteriyor. Bırakılmamalı (yoksa yığın bozulur, süreç çöker).
        let prop = std::mem::ManuallyDrop::new(PROPVARIANT {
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
        });
        let event = CreateEventW(None, false, false, PCWSTR::null()).map_err(|e| format!("event: {e}"))?;
        let handler: IActivateAudioInterfaceCompletionHandler = Completion { event }.into();
        trace("handler");
        let op = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, &IAudioClient::IID, Some(&*prop), &handler)
            .map_err(|e| format!("ActivateAudioInterfaceAsync: {e}"))?;
        trace("async started");
        let waited = WaitForSingleObject(event, 5000);
        trace("async done");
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
pub fn capture(pid: u32, stop: Arc<AtomicBool>, gain: Arc<std::sync::atomic::AtomicU32>, on_ready: impl FnOnce(), mut on_pcm: impl FnMut(&[f32])) -> std::result::Result<(), String> {
    let _com = Com::init();
    unsafe {
        trace("activate");
        let client = activate_process_loopback(pid)?;
        trace("activated");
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
        trace("initialized");
        let event = CreateEventW(None, false, false, PCWSTR::null()).map_err(|e| format!("event: {e}"))?;
        client.SetEventHandle(event).map_err(|e| format!("SetEventHandle: {e}"))?;
        let cap: IAudioCaptureClient = client.GetService().map_err(|e| format!("GetService: {e}"))?;
        client.Start().map_err(|e| format!("Start: {e}"))?;
        on_ready();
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
                // Kazanç Soloist'in o anki ses düzeyine göre ayarlanır (kısılmamışsa 1).
                let gain = f32::from_bits(gain.load(Ordering::Relaxed));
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

/// Bu iş parçacığını Windows'un ses önceliğine al (MMCSS "Pro Audio"): yük altında
/// ses kopmasın.
pub fn audio_priority() -> bool {
    use windows::core::w;
    use windows::Win32::System::Threading::AvSetMmThreadCharacteristicsW;
    let mut idx = 0u32;
    unsafe { AvSetMmThreadCharacteristicsW(w!("Pro Audio"), &mut idx).is_ok() }
}

// ---- Çıkış aygıtları ----

/// Bir çıkış aygıtı: Windows'taki kimliği ve adı ("Hoparlör (Realtek Audio)").
#[derive(serde::Serialize, Clone, Debug)]
pub struct Output {
    pub id: String,
    pub name: String,
    pub default: bool,
}

unsafe fn device_id(dev: &IMMDevice) -> Option<String> {
    let p = dev.GetId().ok()?;
    let s = p.to_string().ok();
    windows::Win32::System::Com::CoTaskMemFree(Some(p.0 as _));
    s
}

unsafe fn device_name(dev: &IMMDevice) -> Option<String> {
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::System::Com::STGM_READ;
    use windows::Win32::System::Com::StructuredStorage::PropVariantToStringAlloc;
    let store = dev.OpenPropertyStore(STGM_READ).ok()?;
    // GetValue'nun verdiği PROPVARIANT bize ait: Drop'u (PropVariantClear) doğru.
    let v = store.GetValue(&PKEY_Device_FriendlyName).ok()?;
    let p = PropVariantToStringAlloc(&v).ok()?;
    let s = p.to_string().ok();
    windows::Win32::System::Com::CoTaskMemFree(Some(p.0 as _));
    s
}

/// Varsayılan çıkış aygıtının kimliği.
fn default_output_id(en: &IMMDeviceEnumerator) -> Option<String> {
    unsafe { en.GetDefaultAudioEndpoint(eRender, eConsole).ok().and_then(|d| device_id(&d)) }
}

/// Etkin çıkış aygıtları (kulaklık, hoparlör, HDMI…).
pub fn outputs() -> Vec<Output> {
    let _com = Com::init();
    let mut out = vec![];
    unsafe {
        let Ok(en) = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL) else { return out };
        let def = default_output_id(&en);
        let Ok(devices) = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) else { return out };
        for i in 0..devices.GetCount().unwrap_or(0) {
            let Ok(dev) = devices.Item(i) else { continue };
            let Some(id) = device_id(&dev) else { continue };
            let name = device_name(&dev).unwrap_or_else(|| id.clone());
            out.push(Output { default: def.as_deref() == Some(id.as_str()), id, name });
        }
    }
    out
}

/// Çalınacak aygıt: `want` boş değilse ve takılıysa o, yoksa sistemin varsayılanı.
unsafe fn pick_output(en: &IMMDeviceEnumerator, want: &str) -> std::result::Result<(IMMDevice, String), String> {
    if !want.is_empty() {
        let wide: Vec<u16> = want.encode_utf16().chain(std::iter::once(0)).collect();
        if let Ok(dev) = en.GetDevice(PCWSTR(wide.as_ptr())) {
            if dev.GetState().map(|s| s == DEVICE_STATE_ACTIVE).unwrap_or(false) {
                return Ok((dev, want.to_string()));
            }
        }
    }
    let dev = en.GetDefaultAudioEndpoint(eRender, eConsole).map_err(|e| format!("çıkış aygıtı yok: {e}"))?;
    let id = device_id(&dev).unwrap_or_default();
    Ok((dev, id))
}

/// Çalınacak aygıtın kimliği (açmadan): seçilen takılı değilse varsayılan.
fn wanted_output(en: &IMMDeviceEnumerator, want: &str) -> Option<String> {
    unsafe { pick_output(en, want).ok().map(|(_, id)| id) }
}

/// Seçilen çıkış aygıtına çalar (44,1 kHz stereo f32; Windows aygıtın biçimine
/// çevirir). `device` boşsa sistemin varsayılan aygıtı; seçilen aygıt takılı değilse de
/// varsayılan. `pull` her seferinde istenen kadar iç içe örnekle tamponu doldurur.
/// `stop` true olunca ya da çalınması gereken aygıt değişince (varsayılan değişti, seçim
/// değişti, seçilen aygıt çıkarıldı ya da geri takıldı) döner (Err: yeniden açılmalı).
pub fn render(stop: &AtomicBool, device: &std::sync::Mutex<String>, mut pull: impl FnMut(&mut [f32])) -> std::result::Result<(), String> {
    let _com = Com::init();
    unsafe {
        let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| format!("enumerator: {e}"))?;
        let want = device.lock().unwrap().clone();
        let (dev, picked) = pick_output(&en, &want)?;
        // Seçim değişikliği bu kimlikle karşılaştırılır (açılış başarısız olup varsayılana
        // düşsek bile döngüye girmesin).
        let opened = picked.clone();
        let mut checked = std::time::Instant::now();
        let format = WAVEFORMATEX {
            wFormatTag: WAVE_FORMAT_IEEE_FLOAT,
            nChannels: 2,
            nSamplesPerSec: SAMPLE_RATE,
            nAvgBytesPerSec: SAMPLE_RATE * 8,
            nBlockAlign: 8,
            wBitsPerSample: 32,
            cbSize: 0,
        };
        let open = |dev: &IMMDevice| -> std::result::Result<IAudioClient, String> {
            let client: IAudioClient = dev.Activate(CLSCTX_ALL, None).map_err(|e| format!("Activate: {e}"))?;
            client
                .Initialize(
                    AUDCLNT_SHAREMODE_SHARED,
                    AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
                    40 * REFTIMES_PER_MS,
                    0,
                    &format,
                    None,
                )
                .map_err(|e| format!("render Initialize: {e}"))?;
            Ok(client)
        };
        eprintln!("output: {}", device_name(&dev).unwrap_or_else(|| picked.clone()));
        let client = match open(&dev) {
            Ok(c) => c,
            Err(e) => {
                // Seçilen aygıt açılamıyorsa (çok kanallı sanal kablo, başka uygulamanın
                // tekel kullanımı…) sessiz kalmak yerine sistemin varsayılanına düş.
                let def = en.GetDefaultAudioEndpoint(eRender, eConsole).map_err(|_| e.clone())?;
                if device_id(&def).as_deref() == Some(picked.as_str()) {
                    return Err(e);
                }
                eprintln!("output: seçilen aygıt açılamadı ({e}); varsayılana dönülüyor");
                eprintln!("output: {}", device_name(&def).unwrap_or_default());
                open(&def)?
            }
        };
        let size = client.GetBufferSize().map_err(|e| format!("GetBufferSize: {e}"))?;
        let event = CreateEventW(None, false, false, PCWSTR::null()).map_err(|e| format!("event: {e}"))?;
        client.SetEventHandle(event).map_err(|e| format!("render SetEventHandle: {e}"))?;
        let out: IAudioRenderClient = client.GetService().map_err(|e| format!("render GetService: {e}"))?;
        // Başlamadan önce tamponu sessizlikle doldur.
        if let Ok(p) = out.GetBuffer(size) {
            std::ptr::write_bytes(p, 0, size as usize * 8);
            let _ = out.ReleaseBuffer(size, 0);
        }
        client.Start().map_err(|e| format!("render Start: {e}"))?;
        let result = loop {
            if stop.load(Ordering::Relaxed) {
                break Ok(());
            }
            let _ = WaitForSingleObject(event, 100);
            if checked.elapsed() > std::time::Duration::from_millis(700) {
                checked = std::time::Instant::now();
                let want = device.lock().unwrap().clone();
                if let Some(now) = wanted_output(&en, &want) {
                    if now != opened {
                        break Err("çıkış aygıtı değişti".into());
                    }
                }
            }
            let padding = match client.GetCurrentPadding() {
                Ok(p) => p,
                Err(e) => break Err(format!("çıkış aygıtı değişti: {e}")),
            };
            let n = size.saturating_sub(padding);
            if n == 0 {
                continue;
            }
            let p = match out.GetBuffer(n) {
                Ok(p) => p,
                Err(e) => break Err(format!("render GetBuffer: {e}")),
            };
            let buf = std::slice::from_raw_parts_mut(p as *mut f32, n as usize * 2);
            pull(buf);
            if let Err(e) = out.ReleaseBuffer(n, 0) {
                break Err(format!("render ReleaseBuffer: {e}"));
            }
        };
        let _ = client.Stop();
        let _ = CloseHandle(event);
        result
    }
}

// ---- Soloist'in uygulama ses düzeyi ----

/// Ses oturumu bu adı taşıyan süreçler hedeflenir (testte başka bir süreç seçilebilir).
fn target_name() -> String {
    std::env::var("NAPHIAN_FX_TARGET").unwrap_or_else(|_| "soloist".into()).to_ascii_lowercase()
}

/// Tüm etkin çıkış aygıtlarında Soloist'in ses oturumları: süreç kimliği `pid` olan
/// (0 değilse) ya da oturum kimliğinde (exe yolu) Soloist'in adı geçen oturumlar.
pub fn soloist_sessions(pid: u32) -> Vec<ISimpleAudioVolume> {
    soloist_controls(pid).iter().filter_map(|c| c.cast::<ISimpleAudioVolume>().ok()).collect()
}

/// Soloist'in ses oturumlarının ölçerleri (Windows ses karıştırıcısındaki yeşil çubuk).
/// Soloist'in o an gerçekten ses verip vermediğini yakalamadan bağımsız gösterir.
pub fn soloist_meters(pid: u32) -> Vec<windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation> {
    soloist_controls(pid).iter().filter_map(|c| c.cast().ok()).collect()
}

fn soloist_controls(pid: u32) -> Vec<IAudioSessionControl> {
    let mut out = vec![];
    let name = target_name();
    let tree = if pid != 0 { process_tree(pid) } else { vec![] };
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
                let by_pid = pid != 0 && ctl2.GetProcessId().map(|p| tree.contains(&p)).unwrap_or(false);
                let by_name = !by_pid && {
                    let id = match ctl2.GetSessionIdentifier() {
                        Ok(p) if !p.is_null() => {
                            let s = p.to_string().ok();
                            windows::Win32::System::Com::CoTaskMemFree(Some(p.0 as _));
                            s
                        }
                        _ => None,
                    };
                    id.map(|s| s.to_ascii_lowercase().contains(&name)).unwrap_or(false)
                };
                if by_pid || by_name {
                    out.push(ctl);
                }
            }
        }
    }
    out
}

/// `pid` ve onun açtığı tüm alt süreçler (Soloist sesi bir alt süreçten çalabilir).
fn process_tree(pid: u32) -> Vec<u32> {
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    let mut pairs = vec![];
    unsafe {
        if let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) {
            let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            if Process32FirstW(snap, &mut e).is_ok() {
                loop {
                    pairs.push((e.th32ProcessID, e.th32ParentProcessID));
                    if Process32NextW(snap, &mut e).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);
        }
    }
    let mut tree = vec![pid];
    let mut i = 0;
    while i < tree.len() {
        let p = tree[i];
        for &(child, parent) in &pairs {
            if parent == p && child != p && !tree.contains(&child) {
                tree.push(child);
            }
        }
        i += 1;
    }
    tree
}

/// Soloist'in oturumlarını `level`'a çeker.
pub fn set_session_level(pid: u32, level: f32) {
    let _com = Com::init();
    for v in soloist_sessions(pid) {
        unsafe {
            let _ = v.SetMasterVolume(level, std::ptr::null());
        }
    }
}

/// Soloist'in (ilk bulunan) oturumunun şu anki düzeyi; oturum yoksa None.
pub fn session_level(pid: u32) -> Option<f32> {
    let _com = Com::init();
    let sessions = soloist_sessions(pid);
    let level = sessions.first().and_then(|v| unsafe { v.GetMasterVolume().ok() });
    drop(sessions);
    level
}
