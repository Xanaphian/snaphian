//! Soloist ile çalan Spotify şarkılarında efekt ve gerçek görselleştirici.
//!
//! Soloist sesi doğrudan hoparlöre verir. Efekt açıkken Soloist'in sesini
//! Windows'un uygulama sesi yakalama özelliğiyle alırız (`wincap`), Soloist'in
//! hoparlöre giden sesini duyulmayacak kadar kısarız ve yakalanan sesi
//! 127.0.0.1 üzerindeki bir WebSocket'ten arayüze göndeririz (44,1 kHz stereo
//! f32). Arayüz bu sesi kasetlerle aynı yoldan (efekt, görselleştirici) çalar.
//! Sanal kablo ya da Equalizer APO gerekmez.
//!
//! Efekt kapatılınca (ya da Naphian kapanınca) yakalama durur ve Soloist'in ses
//! düzeyi eski haline döner. Eski düzey diske de yazılır; Naphian çökerse bir
//! sonraki açılışta geri konur.

use crate::store::Dirs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

struct Running {
    port: u16,
    pid: u32,
    stop: Arc<AtomicBool>,
}

pub struct SoloistFx {
    saved_path: PathBuf,
    running: Arc<Mutex<Option<Running>>>,
}

impl SoloistFx {
    pub fn new(dirs: &Dirs) -> Self {
        let fx = Self { saved_path: dirs.data.join("soloist_volume.json"), running: Arc::new(Mutex::new(None)) };
        fx.restore_pending();
        fx
    }

    /// Soloist'in sesini yakalamaya başlar ve WebSocket portunu döndürür.
    #[cfg(windows)]
    pub async fn start(&self, pid: u32) -> Result<u16, String> {
        use futures_util::{SinkExt, StreamExt};
        use tokio::sync::broadcast;
        use tokio_tungstenite::tungstenite::Message;

        {
            let mut r = self.running.lock().unwrap();
            if let Some(run) = r.as_ref() {
                if run.pid == pid && !run.stop.load(Ordering::Relaxed) {
                    return Ok(run.port);
                }
                run.stop.store(true, Ordering::Relaxed);
                *r = None;
            }
        }

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.map_err(|e| format!("fx_capture: {e}"))?;
        let port = listener.local_addr().map_err(|e| format!("fx_capture: {e}"))?.port();
        let stop = Arc::new(AtomicBool::new(false));
        let (tx, _) = broadcast::channel::<Arc<Vec<u8>>>(512);

        // Arayüz bağlantıları
        {
            let tx = tx.clone();
            let stop = stop.clone();
            tokio::spawn(async move {
                loop {
                    let accepted = tokio::select! {
                        a = listener.accept() => a,
                        _ = tokio::time::sleep(std::time::Duration::from_millis(500)) => {
                            if stop.load(Ordering::Relaxed) { break } else { continue }
                        }
                    };
                    let Ok((stream, _)) = accepted else { break };
                    let mut rx = tx.subscribe();
                    let stop = stop.clone();
                    tokio::spawn(async move {
                        let Ok(ws) = tokio_tungstenite::accept_async(stream).await else { return };
                        let (mut w, mut r) = ws.split();
                        loop {
                            tokio::select! {
                                m = rx.recv() => match m {
                                    Ok(b) => if w.send(Message::binary(b.as_ref().clone())).await.is_err() { break },
                                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                                    Err(_) => break,
                                },
                                m = r.next() => if matches!(m, None | Some(Err(_)) | Some(Ok(Message::Close(_)))) { break },
                                _ = tokio::time::sleep(std::time::Duration::from_millis(500)) => {
                                    if stop.load(Ordering::Relaxed) { break }
                                }
                            }
                        }
                        let _ = w.close().await;
                    });
                }
            });
        }

        // Yakalama iş parçacığı. Hazır olunca Soloist'i kısarız; açılamazsa hiç dokunmayız.
        let (ready_tx, ready_rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
        let saved_path = self.saved_path.clone();
        {
            let stop = stop.clone();
            std::thread::spawn(move || {
                let ready_tx = Mutex::new(Some(ready_tx));
                let took_over = Arc::new(AtomicBool::new(false));
                let keeper = {
                    let stop = stop.clone();
                    let took_over = took_over.clone();
                    let saved_path = saved_path.clone();
                    move || {
                        took_over.store(true, Ordering::Relaxed);
                        // Soloist'in ses oturumu çalmaya başlayınca oluşur; bir süre düzenli bak.
                        std::thread::spawn(move || {
                            while !stop.load(Ordering::Relaxed) {
                                if let Some(before) = crate::wincap::set_soloist_level(crate::wincap::LEVEL) {
                                    if before > crate::wincap::LEVEL * 1.5 && !saved_path.exists() {
                                        let _ = std::fs::write(&saved_path, format!("{before}"));
                                    }
                                }
                                std::thread::sleep(std::time::Duration::from_millis(1000));
                            }
                        });
                    }
                };
                let res = crate::wincap::capture(
                    pid,
                    stop.clone(),
                    || {
                        keeper();
                        if let Some(t) = ready_tx.lock().unwrap().take() {
                            let _ = t.send(Ok(()));
                        }
                    },
                    |pcm| {
                        let mut bytes = Vec::with_capacity(pcm.len() * 4);
                        for s in pcm {
                            bytes.extend_from_slice(&s.to_le_bytes());
                        }
                        let _ = tx.send(Arc::new(bytes));
                    },
                );
                stop.store(true, Ordering::Relaxed);
                if let Err(e) = &res {
                    if let Some(t) = ready_tx.lock().unwrap().take() {
                        let _ = t.send(Err(e.clone()));
                    }
                }
                if took_over.load(Ordering::Relaxed) {
                    // Kısma döngüsü durana kadar bekle, sonra eski düzeyi geri koy.
                    std::thread::sleep(std::time::Duration::from_millis(1100));
                    restore(&saved_path);
                }
            });
        }

        match tokio::time::timeout(std::time::Duration::from_secs(6), ready_rx).await {
            Ok(Ok(Ok(()))) => {
                *self.running.lock().unwrap() = Some(Running { port, pid, stop });
                Ok(port)
            }
            Ok(Ok(Err(e))) => Err(format!("fx_capture: {e}")),
            _ => {
                stop.store(true, Ordering::Relaxed);
                Err("fx_capture: zaman aşımı".into())
            }
        }
    }

    #[cfg(not(windows))]
    pub async fn start(&self, _pid: u32) -> Result<u16, String> {
        Err("fx_capture_unsupported".into())
    }

    pub fn stop(&self) {
        if let Some(run) = self.running.lock().unwrap().take() {
            run.stop.store(true, Ordering::Relaxed);
        }
    }

    /// Uygulama kapanırken: yakalamayı durdur ve Soloist'in sesini hemen geri ver.
    pub fn shutdown(&self) {
        let was = self.running.lock().unwrap().take();
        if let Some(run) = was {
            run.stop.store(true, Ordering::Relaxed);
            #[cfg(windows)]
            {
                std::thread::sleep(std::time::Duration::from_millis(1100));
                restore(&self.saved_path);
            }
        }
    }

    /// Önceki çalıştırmadan kalan kısık Soloist düzeyini geri koy (Soloist çalmaya
    /// başlayınca oturumu oluşur; bu yüzden bir süre aralıklarla denenir).
    fn restore_pending(&self) {
        #[cfg(windows)]
        {
            if !self.saved_path.exists() {
                return;
            }
            // Ses oturumlarına ayrı bir süreçte dokun: orada bir sorun çıkarsa Naphian kapanmasın.
            spawn_restore(&self.saved_path, 200);
        }
    }
}

/// `naphian.exe --fx-restore <dosya> <deneme>` olarak kendini arka planda çalıştırır.
#[cfg(windows)]
fn spawn_restore(path: &PathBuf, tries: u32) -> Option<std::process::Child> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let exe = std::env::current_exe().ok()?;
    std::process::Command::new(exe)
        .arg("--fx-restore")
        .arg(path)
        .arg(tries.to_string())
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .ok()
}

/// Yardımcı süreç girişi: kayıtlı Soloist düzeyini geri koyar (Soloist'in oturumu
/// çalmaya başlayınca oluştuğu için aralıklarla dener).
pub fn restore_cli(args: &[String]) -> i32 {
    #[cfg(windows)]
    {
        let Some(path) = args.first().map(PathBuf::from) else { return 2 };
        let tries: u32 = args.get(1).and_then(|t| t.parse().ok()).unwrap_or(1);
        for i in 0..tries.max(1) {
            if !path.exists() || restore(&path) {
                return 0;
            }
            if i + 1 < tries {
                std::thread::sleep(std::time::Duration::from_secs(3));
            }
        }
        1
    }
    #[cfg(not(windows))]
    {
        let _ = args;
        0
    }
}

/// Kaydedilmiş düzeyi Soloist'e geri verir. Kayıt yoksa yalnız hâlâ kısık duruyorsa
/// %100'e çeker (kullanıcının kendi ayarına dokunmaz). Bir oturum bulunduysa true.
#[cfg(windows)]
fn restore(path: &PathBuf) -> bool {
    use crate::wincap::{on_com_thread, set_soloist_level, soloist_level, LEVEL};
    let saved = std::fs::read_to_string(path).ok().and_then(|s| s.trim().parse::<f32>().ok());
    let found = on_com_thread(move || {
        let now = soloist_level()?;
        let target = saved.filter(|l| *l > LEVEL * 1.5).map(|l| l.clamp(0.0, 1.0));
        match target {
            Some(l) => set_soloist_level(l),
            None if now <= LEVEL * 1.5 => set_soloist_level(1.0),
            None => Some(now),
        }
    })
    .flatten()
    .is_some();
    if found {
        let _ = std::fs::remove_file(path);
    }
    found
}
