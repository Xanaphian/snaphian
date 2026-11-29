//! Soloist ile çalan Spotify şarkılarında efekt ve gerçek görselleştirici.
//!
//! Soloist sesi doğrudan hoparlöre verir. Efekt açıkken Soloist'in sesini
//! Windows'un uygulama sesi yakalama özelliğiyle alırız (`wincap`), Soloist'in
//! hoparlöre giden sesini duyulmayacak kadar kısarız ve yakalanan sesi
//! 127.0.0.1 üzerindeki bir WebSocket'ten arayüze göndeririz (44,1 kHz stereo
//! f32). Arayüz bu sesi kasetlerle aynı yoldan (efekt, görselleştirici) çalar.
//! Sanal kablo ya da Equalizer APO gerekmez.
//!
//! Windows ses arayüzlerine (COM) yalnız yardımcı bir süreç dokunur:
//! `naphian.exe --fx-capture <pid> <dosya>`. Yardımcı süreç sesi stdout'a
//! yazar, durumunu stderr'e satır satır yazar; stdin kapanınca durur ve
//! Soloist'in eski ses düzeyini geri koyar. Orada bir sorun çıkarsa (çökme
//! dahil) Naphian açık kalır, Soloist kendi sesine döner.
//!
//! Soloist'in eski düzeyi diske yazılır; yardımcı süreç ya da Naphian çökerse
//! `--fx-restore` ile geri konur.

#[cfg(windows)]
use crate::store::log_line;
use crate::store::Dirs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

#[allow(dead_code)]
struct Running {
    port: u16,
    pid: u32,
    stop: Arc<AtomicBool>,
    stdin: Option<std::process::ChildStdin>,
    child: Arc<Mutex<Option<std::process::Child>>>,
}

#[allow(dead_code)]
pub struct SoloistFx {
    dirs: Dirs,
    saved_path: PathBuf,
    running: Arc<Mutex<Option<Running>>>,
}

/// Yakalanan ses bu boyda parçalarla okunur: 10 ms (441 kare × 2 kanal × 4 bayt).
#[cfg(windows)]
const CHUNK: usize = 441 * 8;

impl SoloistFx {
    pub fn new(dirs: &Dirs) -> Self {
        let fx = Self { dirs: dirs.clone(), saved_path: dirs.data.join("soloist_volume.json"), running: Arc::new(Mutex::new(None)) };
        #[cfg(windows)]
        if fx.saved_path.exists() {
            // Önceki çalıştırmadan kısık kalmış olabilir: Soloist çalmaya başlayınca geri koy.
            spawn_restore(&fx.saved_path, 200);
        }
        fx
    }

    /// Soloist'in sesini yakalamaya başlar ve WebSocket portunu döndürür.
    #[cfg(windows)]
    pub async fn start(&self, pid: u32) -> Result<u16, String> {
        use futures_util::{SinkExt, StreamExt};
        use std::io::{BufRead, Read};
        use std::os::windows::process::CommandExt;
        use std::process::{Command, Stdio};
        use tokio::sync::broadcast;
        use tokio_tungstenite::tungstenite::Message;

        {
            let r = self.running.lock().unwrap();
            if let Some(run) = r.as_ref() {
                if run.pid == pid && !run.stop.load(Ordering::Relaxed) {
                    return Ok(run.port);
                }
            }
        }
        self.stop();

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.map_err(|e| format!("fx_capture: {e}"))?;
        let port = listener.local_addr().map_err(|e| format!("fx_capture: {e}"))?.port();
        let stop = Arc::new(AtomicBool::new(false));
        let (tx, _) = broadcast::channel::<Arc<Vec<u8>>>(512);

        // Yardımcı süreç
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let exe = std::env::current_exe().map_err(|e| format!("fx_capture: {e}"))?;
        let mut child = Command::new(exe)
            .arg("--fx-capture")
            .arg(pid.to_string())
            .arg(&self.saved_path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("fx_capture: yardımcı süreç açılamadı: {e}"))?;
        let stdin = child.stdin.take();
        let mut stdout = child.stdout.take().ok_or("fx_capture: stdout yok")?;
        let stderr = child.stderr.take().ok_or("fx_capture: stderr yok")?;
        let child = Arc::new(Mutex::new(Some(child)));

        // Durum satırları: günlüğe yaz, "ready" ve "error" satırlarını bildir.
        let (ready_tx, ready_rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
        {
            let dirs = self.dirs.clone();
            std::thread::spawn(move || {
                let mut ready_tx = Some(ready_tx);
                for line in std::io::BufReader::new(stderr).lines() {
                    let Ok(line) = line else { break };
                    log_line(&dirs, &format!("fx: {line}"));
                    if line == "ready" {
                        if let Some(t) = ready_tx.take() {
                            let _ = t.send(Ok(()));
                        }
                    } else if let Some(e) = line.strip_prefix("error: ") {
                        if let Some(t) = ready_tx.take() {
                            let _ = t.send(Err(e.to_string()));
                        }
                    }
                }
                if let Some(t) = ready_tx.take() {
                    let _ = t.send(Err("yardımcı süreç kapandı".into()));
                }
            });
        }

        // Ses: stdout'tan oku, bağlı arayüzlere yay. Süreç bitince Soloist'i geri ver.
        {
            let tx = tx.clone();
            let stop = stop.clone();
            let child = child.clone();
            let saved_path = self.saved_path.clone();
            let dirs = self.dirs.clone();
            std::thread::spawn(move || {
                let mut buf = vec![0u8; CHUNK];
                while stdout.read_exact(&mut buf).is_ok() {
                    let _ = tx.send(Arc::new(buf.clone()));
                }
                stop.store(true, Ordering::Relaxed);
                let status = child.lock().unwrap().as_mut().map(|c| c.wait());
                if let Some(Ok(st)) = status {
                    if !st.success() {
                        log_line(&dirs, &format!("fx: yardımcı süreç beklenmedik biçimde kapandı ({st})"));
                    }
                }
                // Yardımcı süreç düzgün kapandıysa düzeyi kendisi geri koymuştur (dosya silinir).
                if saved_path.exists() {
                    spawn_restore(&saved_path, 5);
                }
            });
        }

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

        let run = Running { port, pid, stop: stop.clone(), stdin, child: child.clone() };
        match tokio::time::timeout(std::time::Duration::from_secs(8), ready_rx).await {
            Ok(Ok(Ok(()))) => {
                *self.running.lock().unwrap() = Some(run);
                Ok(port)
            }
            other => {
                end(run, &self.saved_path);
                Err(match other {
                    Ok(Ok(Err(e))) => format!("fx_capture: {e}"),
                    _ => "fx_capture: zaman aşımı".into(),
                })
            }
        }
    }

    #[cfg(not(windows))]
    pub async fn start(&self, _pid: u32) -> Result<u16, String> {
        Err("fx_capture_unsupported".into())
    }

    pub fn stop(&self) {
        let was = self.running.lock().unwrap().take();
        if let Some(run) = was {
            let path = self.saved_path.clone();
            std::thread::spawn(move || end(run, &path));
        }
    }

    /// Uygulama kapanırken: yakalamayı durdur ve Soloist'in sesini geri ver (bekleyerek).
    pub fn shutdown(&self) {
        let was = self.running.lock().unwrap().take();
        if let Some(run) = was {
            end(run, &self.saved_path);
        }
    }
}

/// Yardımcı süreci durdurur: stdin'i kapatır (süreç Soloist'i geri verip çıkar),
/// en çok 3 sn bekler, çıkmazsa öldürür ve geri koymayı ayrı bir süreçle yapar.
fn end(mut run: Running, saved_path: &Path) {
    run.stop.store(true, Ordering::Relaxed);
    drop(run.stdin.take());
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
    loop {
        let done = match run.child.lock().unwrap().as_mut() {
            Some(c) => !matches!(c.try_wait(), Ok(None)),
            None => true,
        };
        if done {
            break;
        }
        if std::time::Instant::now() > deadline {
            if let Some(c) = run.child.lock().unwrap().as_mut() {
                let _ = c.kill();
            }
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    #[cfg(windows)]
    if saved_path.exists() {
        if let Some(mut c) = spawn_restore(saved_path, 3) {
            let _ = c.wait();
        }
    }
    #[cfg(not(windows))]
    let _ = saved_path;
}

/// `naphian.exe --fx-restore <dosya> <deneme>` olarak kendini arka planda çalıştırır.
#[cfg(windows)]
fn spawn_restore(path: &Path, tries: u32) -> Option<std::process::Child> {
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

// ---- Yardımcı süreç ----

/// `--fx-capture <pid> <dosya>`: Soloist'in sesini stdout'a yazar (f32 LE, 44,1 kHz
/// stereo). Hazır olunca stderr'e "ready" yazar; stdin kapanınca durur, Soloist'in
/// eski ses düzeyini geri koyar ve çıkar.
pub fn capture_cli(args: &[String]) -> i32 {
    #[cfg(windows)]
    {
        use std::io::{Read, Write};
        let (Some(pid), Some(path)) = (args.first().and_then(|p| p.parse::<u32>().ok()), args.get(1).map(PathBuf::from)) else {
            eprintln!("error: kullanım: --fx-capture <pid> <dosya>");
            return 2;
        };
        let stop = Arc::new(AtomicBool::new(false));
        {
            let stop = stop.clone();
            std::thread::spawn(move || {
                let mut b = [0u8; 64];
                let mut input = std::io::stdin();
                while matches!(input.read(&mut b), Ok(n) if n > 0) {}
                stop.store(true, Ordering::Relaxed);
            });
        }
        let took_over = Arc::new(AtomicBool::new(false));
        let mut out = std::io::stdout().lock();
        let res = crate::wincap::capture(
            pid,
            stop.clone(),
            || {
                eprintln!("ready");
                took_over.store(true, Ordering::Relaxed);
                let stop = stop.clone();
                let path = path.clone();
                std::thread::spawn(move || keep_quiet(pid, &path, &stop));
            },
            |pcm| {
                let mut bytes = Vec::with_capacity(pcm.len() * 4);
                for s in pcm {
                    bytes.extend_from_slice(&s.to_le_bytes());
                }
                if out.write_all(&bytes).and_then(|_| out.flush()).is_err() {
                    stop.store(true, Ordering::Relaxed);
                }
            },
        );
        stop.store(true, Ordering::Relaxed);
        if let Err(e) = &res {
            eprintln!("error: {e}");
        }
        if took_over.load(Ordering::Relaxed) {
            // Kısma döngüsü durana kadar bekle, sonra eski düzeyi geri koy.
            std::thread::sleep(std::time::Duration::from_millis(700));
            let ok = restore(&path);
            eprintln!("stopped, restored={ok}");
        }
        if res.is_ok() {
            0
        } else {
            1
        }
    }
    #[cfg(not(windows))]
    {
        let _ = args;
        eprintln!("error: fx_capture_unsupported");
        2
    }
}

/// Yakalama sürerken Soloist'in hoparlöre giden sesini kısık tutar. Soloist'in ses
/// oturumu çalmaya başlayınca oluşur ve Windows düzeyi değiştirebilir: düzenli bakılır.
#[cfg(windows)]
fn keep_quiet(pid: u32, path: &Path, stop: &AtomicBool) {
    use crate::wincap::{session_level, set_session_level};
    let lv = crate::wincap::level();
    let mut said = false;
    while !stop.load(Ordering::Relaxed) {
        if let Some(now) = session_level(pid) {
            // Önce eski düzeyi kaydet, sonra kıs: arada çöksek bile geri konabilsin.
            if now > lv * 1.5 && !path.exists() {
                let _ = std::fs::write(path, format!("{now}"));
            }
            if (now - lv).abs() > lv * 0.1 {
                set_session_level(pid, lv);
                if !said {
                    said = true;
                    eprintln!("soloist level {now} -> {lv}");
                }
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(500));
    }
}

/// `--fx-restore <dosya> <deneme>`: kayıtlı Soloist düzeyini geri koyar (Soloist'in
/// oturumu çalmaya başlayınca oluştuğu için aralıklarla dener).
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
fn restore(path: &Path) -> bool {
    use crate::wincap::{session_level, set_session_level};
    let lv = crate::wincap::level();
    let saved = std::fs::read_to_string(path).ok().and_then(|s| s.trim().parse::<f32>().ok());
    let Some(now) = session_level(0) else { return false };
    let target = saved.filter(|l| *l > lv * 1.5).map(|l| l.clamp(0.0, 1.0));
    match target {
        Some(l) => set_session_level(0, l),
        None if now <= lv * 1.5 => set_session_level(0, 1.0),
        None => {}
    }
    let _ = std::fs::remove_file(path);
    true
}
