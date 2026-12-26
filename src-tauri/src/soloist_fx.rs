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
    meter: Arc<Mutex<Meter>>,
}

/// Soloist'in ses ölçeri (yardımcı sürecin "meter …" satırlarından): Soloist o an
/// gerçekten ses veriyor mu? Yakalanan ses sessizken bununla "Soloist henüz çalmıyor
/// (yükleniyor)" ile "yakalama bozuk" ayırt edilir.
#[derive(Default)]
struct Meter {
    /// Ölçer okunabiliyor mu (Soloist'in oturumu bulundu ve ölçeri var).
    known: bool,
    /// Soloist ne zamandan beri kesintisiz ses veriyor.
    since: Option<std::time::Instant>,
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
    pub async fn start(&self, pid: u32, mode: &str, amount: f32, device: &str, d16: bool) -> Result<u16, String> {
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
                    let port = run.port;
                    drop(r);
                    self.set_fx(mode, amount);
                    self.set_device(device);
                    self.set_d16(d16);
                    return Ok(port);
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
            .arg(mode)
            .arg(amount.to_string())
            .arg(if device.is_empty() { "-" } else { device })
            .arg(if d16 { "1" } else { "0" })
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
        let meter = Arc::new(Mutex::new(Meter::default()));
        {
            let dirs = self.dirs.clone();
            let meter = meter.clone();
            std::thread::spawn(move || {
                let mut ready_tx = Some(ready_tx);
                for line in std::io::BufReader::new(stderr).lines() {
                    let Ok(line) = line else { break };
                    // Ölçer satırları sık gelir: günlüğe yazma, yalnız durumu tut.
                    if let Some(m) = line.strip_prefix("meter ") {
                        let mut mt = meter.lock().unwrap();
                        match m {
                            "on" => {
                                mt.known = true;
                                mt.since.get_or_insert_with(std::time::Instant::now);
                            }
                            "off" => {
                                mt.known = true;
                                mt.since = None;
                            }
                            _ => *mt = Meter::default(),
                        }
                        continue;
                    }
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

        let run = Running { port, pid, stop: stop.clone(), stdin, child: child.clone(), meter };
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
    pub async fn start(&self, _pid: u32, _mode: &str, _amount: f32, _device: &str, _d16: bool) -> Result<u16, String> {
        Err("fx_capture_unsupported".into())
    }

    /// Efekt değişti: yardımcı sürece bildir.
    pub fn set_fx(&self, mode: &str, amount: f32) {
        use std::io::Write;
        if let Some(run) = self.running.lock().unwrap().as_mut() {
            if let Some(stdin) = run.stdin.as_mut() {
                let _ = writeln!(stdin, "fx {mode} {amount}");
                let _ = stdin.flush();
            }
        }
    }

    /// 16D açıldı/kapandı: yardımcı sürece bildir.
    pub fn set_d16(&self, on: bool) {
        use std::io::Write;
        if let Some(run) = self.running.lock().unwrap().as_mut() {
            if let Some(stdin) = run.stdin.as_mut() {
                let _ = writeln!(stdin, "d16 {}", if on { 1 } else { 0 });
                let _ = stdin.flush();
            }
        }
    }

    /// DJ mikseri (EQ, filtre, yankı…) değişti: yardımcı sürece bildir.
    pub fn set_dj(&self, p: &[f32]) {
        use std::io::Write;
        if let Some(run) = self.running.lock().unwrap().as_mut() {
            if let Some(stdin) = run.stdin.as_mut() {
                let line: Vec<String> = p.iter().take(crate::fxdsp::DJ_N).map(|v| format!("{v}")).collect();
                let _ = writeln!(stdin, "dj {}", line.join(" "));
                let _ = stdin.flush();
            }
        }
    }

    /// Ekolayzer ya da mono değişti: yardımcı sürece bildir (6 bant, sonra mono 0/1).
    pub fn set_eq(&self, p: &[f32]) {
        use std::io::Write;
        if let Some(run) = self.running.lock().unwrap().as_mut() {
            if let Some(stdin) = run.stdin.as_mut() {
                let line: Vec<String> = p.iter().take(crate::fxdsp::EQ_N + 1).map(|v| format!("{v}")).collect();
                let _ = writeln!(stdin, "eq {}", line.join(" "));
                let _ = stdin.flush();
            }
        }
    }

    /// GERİ ÇAL komutu (fxdsp::Rev::command): yardımcı sürece bildir.
    pub fn set_rev(&self, cmd: &str) {
        use std::io::Write;
        let cmd: String = cmd.chars().filter(|c| c.is_ascii_alphanumeric() || *c == ' ' || *c == '.').collect();
        if let Some(run) = self.running.lock().unwrap().as_mut() {
            if let Some(stdin) = run.stdin.as_mut() {
                let _ = writeln!(stdin, "rev {cmd}");
                let _ = stdin.flush();
            }
        }
    }

    /// Çıkış aygıtı değişti ("" = sistemin varsayılanı): yardımcı sürece bildir.
    pub fn set_device(&self, device: &str) {
        use std::io::Write;
        if let Some(run) = self.running.lock().unwrap().as_mut() {
            if let Some(stdin) = run.stdin.as_mut() {
                let _ = writeln!(stdin, "dev {device}");
                let _ = stdin.flush();
            }
        }
    }

    /// Soloist kaç ms'dir kesintisiz ses veriyor (0: sessiz). Ölçer okunamıyorsa None.
    pub fn meter_ms(&self) -> Option<u64> {
        let r = self.running.lock().unwrap();
        let mt = r.as_ref()?.meter.lock().unwrap();
        if !mt.known {
            return None;
        }
        Some(mt.since.map(|t| t.elapsed().as_millis() as u64).unwrap_or(0))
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

/// `--fx-capture <pid> <dosya> [mod] [miktar] [aygıt] [16d: 0/1]`: Retrofy'nin yolu. Soloist'in sesini
/// yakalar, efekti burada uygular ve sesi doğrudan seçilen çıkış aygıtına çalar
/// ("-" ya da yoksa sistemin varsayılanı; varsayılan değişince onu izler)
/// (arayüzden, WebView'den geçmez; ses önceliği MMCSS "Pro Audio"). Çalınan sesin bir
/// kopyası görselleştirici için stdout'a yazılır (f32 LE, 44,1 kHz stereo).
/// stdin satırları: "fx <mod> <miktar>", "dev [aygıt]", "d16 <0/1>", "dj <19 sayı>" (fxdsp::DjFx), "eq <6 sayı> <mono 0/1>" (fxdsp::Eq), "rev <komut> [sayı]" (fxdsp::Rev). stdin kapanınca durur, Soloist'in eski ses
/// düzeyini geri koyar ve çıkar. Hazır olunca stderr'e "ready" yazar.
pub fn capture_cli(args: &[String]) -> i32 {
    #[cfg(windows)]
    {
        use crate::fxdsp::{Fx, Mode};
        use std::collections::VecDeque;
        use std::io::{BufRead, Write};
        use std::sync::atomic::AtomicU32;
        let (Some(pid), Some(path)) = (args.first().and_then(|p| p.parse::<u32>().ok()), args.get(1).map(PathBuf::from)) else {
            eprintln!("error: kullanım: --fx-capture <pid> <dosya> [mod] [miktar]");
            return 2;
        };
        let mode0 = args.get(2).cloned().unwrap_or_else(|| "off".into());
        let amount0: f32 = args.get(3).and_then(|a| a.parse().ok()).unwrap_or(0.5);
        let device: Arc<Mutex<String>> = Arc::new(Mutex::new(args.get(4).filter(|d| d.as_str() != "-").cloned().unwrap_or_default()));
        let d16 = Arc::new(AtomicBool::new(args.get(5).map(|a| a == "1").unwrap_or(false)));
        let fx_cmd: Arc<Mutex<Option<(String, f32)>>> = Arc::new(Mutex::new(None));
        let dj_cmd: Arc<Mutex<Option<[f32; crate::fxdsp::DJ_N]>>> = Arc::new(Mutex::new(None));
        let eq_cmd: Arc<Mutex<Option<([f32; crate::fxdsp::EQ_N], bool)>>> = Arc::new(Mutex::new(None));
        let rev_cmd: Arc<Mutex<Vec<(String, f32)>>> = Arc::new(Mutex::new(Vec::new()));
        let stop = Arc::new(AtomicBool::new(false));
        {
            let stop = stop.clone();
            let fx_cmd = fx_cmd.clone();
            let dj_cmd = dj_cmd.clone();
            let eq_cmd = eq_cmd.clone();
            let rev_cmd = rev_cmd.clone();
            let device = device.clone();
            let d16 = d16.clone();
            std::thread::spawn(move || {
                for line in std::io::stdin().lock().lines() {
                    let Ok(line) = line else { break };
                    let mut it = line.split_whitespace();
                    match it.next() {
                        Some("fx") => {
                            let m = it.next().unwrap_or("off").to_string();
                            let a = it.next().and_then(|a| a.parse().ok()).unwrap_or(0.5);
                            *fx_cmd.lock().unwrap() = Some((m, a));
                        }
                        Some("dev") => *device.lock().unwrap() = it.next().unwrap_or("").to_string(),
                        Some("d16") => d16.store(it.next() == Some("1"), Ordering::Relaxed),
                        Some("dj") => {
                            let mut p = crate::fxdsp::DJ_NEUTRAL;
                            for (i, v) in it.take(crate::fxdsp::DJ_N).enumerate() {
                                if let Ok(v) = v.parse::<f32>() {
                                    p[i] = v;
                                }
                            }
                            *dj_cmd.lock().unwrap() = Some(p);
                        }
                        Some("eq") => {
                            let v: Vec<f32> = it.map(|v| v.parse().unwrap_or(0.0)).collect();
                            let mut p = [0.0; crate::fxdsp::EQ_N];
                            for (d, v) in p.iter_mut().zip(&v) {
                                *d = *v;
                            }
                            let mono = v.get(crate::fxdsp::EQ_N).is_some_and(|m| *m > 0.5);
                            *eq_cmd.lock().unwrap() = Some((p, mono));
                        }
                        Some("rev") => {
                            let c = it.next().unwrap_or("").to_string();
                            let a = it.next().and_then(|a| a.parse().ok()).unwrap_or(0.0);
                            rev_cmd.lock().unwrap().push((c, a));
                        }
                        _ => {}
                    }
                }
                stop.store(true, Ordering::Relaxed);
            });
        }

        // Yakalama → kuyruk → (efekt) → hoparlör. İki saat aynı aygıtın saati olduğu için
        // kayma çok azdır; kuyruk sınırlarıyla dengelenir.
        const SR: usize = crate::wincap::SAMPLE_RATE as usize;
        const START: usize = SR * 2 * 40 / 1000; // boşaldıktan sonra 40 ms biriktir
        const MAX: usize = SR * 2 * 250 / 1000; // 250 ms'den fazla birikirse
        const TRIM: usize = SR * 2 * 60 / 1000; // 60 ms'ye indir
        let queue: Arc<Mutex<VecDeque<f32>>> = Arc::new(Mutex::new(VecDeque::with_capacity(MAX * 2)));
        let (viz_tx, viz_rx) = std::sync::mpsc::sync_channel::<Vec<f32>>(64);
        std::thread::spawn(move || {
            let mut out = std::io::stdout().lock();
            let mut bytes = Vec::new();
            while let Ok(v) = viz_rx.recv() {
                bytes.clear();
                for s in &v {
                    bytes.extend_from_slice(&s.to_le_bytes());
                }
                if out.write_all(&bytes).and_then(|_| out.flush()).is_err() {
                    break;
                }
            }
        });
        let render_thread = {
            let stop = stop.clone();
            let queue = queue.clone();
            let fx_cmd = fx_cmd.clone();
            let dj_cmd = dj_cmd.clone();
            let eq_cmd = eq_cmd.clone();
            let rev_cmd = rev_cmd.clone();
            let d16 = d16.clone();
            std::thread::spawn(move || {
                if !crate::wincap::audio_priority() {
                    eprintln!("audio priority: not available");
                }
                let mut fx = Fx::new(SR as f32);
                let mut dj = crate::fxdsp::DjFx::new(SR as f32);
                let mut eq = crate::fxdsp::Eq::new(SR as f32);
                let mut rev = crate::fxdsp::Rev::new(SR as f32);
                fx.set_now(Mode::parse(&mode0), amount0);
                fx.set_d16(d16.load(Ordering::Relaxed));
                let mut filling = true;
                let (mut underruns, mut trims) = (0u32, 0u32);
                let mut last_report = std::time::Instant::now();
                while !stop.load(Ordering::Relaxed) {
                    let res = crate::wincap::render(&stop, &device, |buf| {
                        if let Some((m, a)) = fx_cmd.lock().unwrap().take() {
                            fx.set(Mode::parse(&m), a);
                        }
                        fx.set_d16(d16.load(Ordering::Relaxed));
                        if let Some(p) = dj_cmd.lock().unwrap().take() {
                            dj.set(p);
                        }
                        if let Some((p, mono)) = eq_cmd.lock().unwrap().take() {
                            eq.set(p);
                            eq.set_mono(mono);
                        }
                        for (c, a) in rev_cmd.lock().unwrap().drain(..) {
                            rev.command(&c, a);
                        }
                        {
                            let mut q = queue.lock().unwrap();
                            if q.len() > MAX {
                                let drop = q.len() - TRIM;
                                q.drain(..drop & !1);
                                trims += 1;
                            }
                            if filling && q.len() >= START {
                                filling = false;
                            }
                            if filling {
                                buf.fill(0.0);
                            } else {
                                let n = buf.len().min(q.len());
                                for (d, s) in buf.iter_mut().zip(q.drain(..n)) {
                                    *d = s;
                                }
                                if n < buf.len() {
                                    buf[n..].fill(0.0);
                                    filling = true;
                                    underruns += 1;
                                }
                            }
                        }
                        fx.process(buf);
                        eq.process(buf);
                        rev.process(buf);
                        dj.process(buf);
                        let _ = viz_tx.try_send(buf.to_vec());
                        if last_report.elapsed() > std::time::Duration::from_secs(30) && (underruns > 0 || trims > 0) {
                            eprintln!("queue: {underruns} underruns, {trims} trims in 30 s");
                            underruns = 0;
                            trims = 0;
                            last_report = std::time::Instant::now();
                        }
                    });
                    if let Err(e) = res {
                        eprintln!("render: {e}; reopening");
                        std::thread::sleep(std::time::Duration::from_millis(300));
                    }
                }
            })
        };

        let took_over = Arc::new(AtomicBool::new(false));
        let gain = Arc::new(AtomicU32::new(1f32.to_bits()));
        let res = {
            let queue = queue.clone();
            crate::wincap::capture(
                pid,
                stop.clone(),
                gain.clone(),
                || {
                    crate::wincap::audio_priority();
                    eprintln!("ready");
                    took_over.store(true, Ordering::Relaxed);
                    let stop = stop.clone();
                    let path = path.clone();
                    let gain = gain.clone();
                    std::thread::spawn(move || keep_quiet(pid, &path, &stop, &gain));
                },
                move |pcm| {
                    queue.lock().unwrap().extend(pcm.iter().copied());
                },
            )
        };
        stop.store(true, Ordering::Relaxed);
        if let Err(e) = &res {
            eprintln!("error: {e}");
        }
        let _ = render_thread.join();
        if took_over.load(Ordering::Relaxed) {
            // Kısma döngüsü durana kadar bekle, sonra eski düzeyi geri koy.
            std::thread::sleep(std::time::Duration::from_millis(300));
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

/// Yakalama sürerken Soloist'in hoparlöre giden sesini kısık tutar ve yakalanan sesin
/// kazancını Soloist'in o anki düzeyine göre ayarlar:
/// kazanç = istenen düzey / şu anki düzey. Soloist (ya da kullanıcı, Windows ses
/// karıştırıcısından) düzeyi değiştirirse yeni düzey "istenen" olur, kaydedilir ve
/// Soloist yeniden kısılır; ses yüksekliği korunur, kazanç hiçbir zaman düzeyi
/// bilinmeyen bir sese uygulanmaz (oturum bulunamazsa kazanç 1 kalır).
#[cfg(windows)]
fn keep_quiet(pid: u32, path: &Path, stop: &AtomicBool, gain: &std::sync::atomic::AtomicU32) {
    use crate::wincap::{soloist_meters, soloist_sessions, Com};
    let lv = crate::wincap::level();
    let _com = Com::init();
    let set_gain = |g: f32| gain.store(g.clamp(0.0, 1.0 / lv).to_bits(), Ordering::Relaxed);
    let mut desired: Option<f32> = std::fs::read_to_string(path).ok().and_then(|s| s.trim().parse().ok()).filter(|l: &f32| *l > lv * 1.5);
    let mut sessions = vec![];
    let mut meters = vec![];
    // Ölçer durumu ("meter on/off/unknown" satırları; bkz. Meter). Kısa sessizlikler
    // (parça arası) "off" sayılmasın diye 1 sn beklenir.
    let mut meter_state = "";
    let mut last_sound = std::time::Instant::now() - std::time::Duration::from_secs(10);
    let mut say_meter = |st: &'static str| {
        if meter_state != st {
            meter_state = st;
            eprintln!("meter {st}");
        }
    };
    let mut refreshed = std::time::Instant::now() - std::time::Duration::from_secs(10);
    let mut said_missing = false;
    let mut said = false;
    while !stop.load(Ordering::Relaxed) {
        if refreshed.elapsed() > std::time::Duration::from_secs(2) {
            sessions = soloist_sessions(pid);
            meters = soloist_meters(pid);
            refreshed = std::time::Instant::now();
        }
        if meters.is_empty() {
            say_meter("unknown");
        } else {
            // Ölçer uygulama ses düzeyinden sonra ölçer: kısık Soloist'te de 0'dan büyüktür.
            let peak = meters.iter().filter_map(|m| unsafe { m.GetPeakValue().ok() }).fold(0f32, f32::max);
            if peak > 1e-7 {
                last_sound = std::time::Instant::now();
                say_meter("on");
            } else if last_sound.elapsed() > std::time::Duration::from_secs(1) {
                say_meter("off");
            }
        }
        let now = sessions.first().and_then(|v| unsafe { v.GetMasterVolume().ok() });
        match now {
            None => {
                set_gain(1.0);
                if !said_missing {
                    said_missing = true;
                    eprintln!("soloist session not found yet");
                }
                // Oturum çalmaya başlayınca oluşur: hemen yeniden ara.
                refreshed = std::time::Instant::now() - std::time::Duration::from_secs(10);
                std::thread::sleep(std::time::Duration::from_millis(250));
                continue;
            }
            Some(now) if (now - lv).abs() > lv * 0.1 => {
                // Düzey bizim değil: istenen düzey bu. Önce kaydet, sonra kıs.
                let want = desired.filter(|_| now <= lv * 1.5).unwrap_or(now).max(lv);
                desired = Some(want);
                let _ = std::fs::write(path, format!("{want}"));
                set_gain(want / now);
                for v in &sessions {
                    unsafe {
                        let _ = v.SetMasterVolume(lv, std::ptr::null());
                    }
                }
                if !said {
                    said = true;
                    eprintln!("soloist level {now} -> {lv}");
                } else {
                    eprintln!("soloist level changed to {now}, lowered again");
                }
                // Yakalanmış ama henüz okunmamış ses eski düzeyde: kazancı biraz sonra değiştir.
                std::thread::sleep(std::time::Duration::from_millis(40));
                set_gain(want / lv);
            }
            Some(now) => set_gain(desired.unwrap_or(1.0) / now),
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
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
