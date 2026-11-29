//! Windows: yardımcı süreçle uygulama sesi yakalama testi (CI'da sanal ses aygıtıyla).
//! Bir PowerShell süreci 440 Hz ton çalar; `--fx-capture` onun sesini yakalamalı,
//! oturum düzeyini kısmalı ve kapanınca eski düzeyi geri koymalı.
//! Çalıştırma: cargo test --test fx_capture -- --ignored --nocapture
#![cfg(windows)]

use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

fn exe() -> String {
    std::env::var("NAPHIAN_EXE").unwrap_or_else(|_| env!("CARGO_BIN_EXE_dalga").to_string())
}

fn write_wav(path: &std::path::Path) {
    let rate = 44_100u32;
    let secs = 20u32;
    let n = rate * secs;
    let mut data = Vec::with_capacity(n as usize * 4);
    for i in 0..n {
        let v = ((i as f32 / rate as f32 * 440.0 * std::f32::consts::TAU).sin() * 0.5 * i16::MAX as f32) as i16;
        data.extend_from_slice(&v.to_le_bytes());
        data.extend_from_slice(&v.to_le_bytes());
    }
    let mut f = std::fs::File::create(path).unwrap();
    f.write_all(b"RIFF").unwrap();
    f.write_all(&(36 + data.len() as u32).to_le_bytes()).unwrap();
    f.write_all(b"WAVEfmt ").unwrap();
    f.write_all(&16u32.to_le_bytes()).unwrap();
    f.write_all(&1u16.to_le_bytes()).unwrap();
    f.write_all(&2u16.to_le_bytes()).unwrap();
    f.write_all(&rate.to_le_bytes()).unwrap();
    f.write_all(&(rate * 4).to_le_bytes()).unwrap();
    f.write_all(&4u16.to_le_bytes()).unwrap();
    f.write_all(&16u16.to_le_bytes()).unwrap();
    f.write_all(b"data").unwrap();
    f.write_all(&(data.len() as u32).to_le_bytes()).unwrap();
    f.write_all(&data).unwrap();
}

#[test]
#[ignore]
fn captures_a_process_and_restores_its_volume() {
    let dir = std::env::temp_dir().join(format!("naphian-fx-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let wav = dir.join("tone.wav");
    write_wav(&wav);
    let saved = dir.join("soloist_volume.json");
    let _ = std::fs::remove_file(&saved);

    let mut player = Command::new("powershell")
        .args(["-NoProfile", "-Command", &format!("$p = New-Object Media.SoundPlayer '{}'; $p.PlayLooping(); Start-Sleep 60", wav.display())])
        .spawn()
        .unwrap();
    std::thread::sleep(Duration::from_secs(3));

    let mut cap = Command::new(exe())
        .arg("--fx-capture")
        .arg(player.id().to_string())
        .arg(&saved)
        .env("NAPHIAN_FX_TARGET", "powershell")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let stdin = cap.stdin.take();
    let mut out = cap.stdout.take().unwrap();
    let err = cap.stderr.take().unwrap();
    let lines = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
    let lines2 = lines.clone();
    let err_thread = std::thread::spawn(move || {
        for l in BufReader::new(err).lines().map_while(Result::ok) {
            println!("helper: {l}");
            lines2.lock().unwrap().push(l);
        }
    });
    let reader = std::thread::spawn(move || {
        let start = Instant::now();
        let mut peak = 0f32;
        let mut bytes = 0usize;
        let mut buf = [0u8; 3528];
        while start.elapsed() < Duration::from_secs(5) {
            if out.read_exact(&mut buf).is_err() {
                break;
            }
            bytes += buf.len();
            for c in buf.chunks_exact(4) {
                peak = peak.max(f32::from_le_bytes([c[0], c[1], c[2], c[3]]).abs());
            }
        }
        (peak, bytes, out)
    });
    let (peak, bytes, out) = reader.join().unwrap();
    println!("captured {bytes} bytes, peak {peak}");
    if bytes == 0 {
        std::thread::sleep(Duration::from_millis(500));
        println!("helper exit: {:?}", cap.try_wait());
        println!("helper lines: {:?}", lines.lock().unwrap());
    }
    // Hâlâ çalışıyor olmalı; kısılmış düzeyi kaydetmiş olmalı.
    assert!(saved.exists(), "eski düzey kaydedilmedi");
    drop(stdin);
    // stdout'u boşalt ki yardımcı süreç yazarken takılmasın.
    let drain = std::thread::spawn(move || {
        let mut out = out;
        let mut sink = Vec::new();
        let _ = out.read_to_end(&mut sink);
    });
    let deadline = Instant::now() + Duration::from_secs(8);
    let status = loop {
        if let Some(st) = cap.try_wait().unwrap() {
            break st;
        }
        assert!(Instant::now() < deadline, "yardımcı süreç stdin kapanınca çıkmadı");
        std::thread::sleep(Duration::from_millis(50));
    };
    let _ = drain.join();
    let _ = err_thread.join();
    let _ = player.kill();
    let log = lines.lock().unwrap().join("\n");
    assert!(status.success(), "yardımcı süreç hata ile çıktı: {status}\n{log}");
    assert!(log.contains("ready"), "{log}");
    assert!(log.contains("level"), "oturum kısılmadı:\n{log}");
    assert!(log.contains("restored=true"), "düzey geri konmadı:\n{log}");
    assert!(!saved.exists(), "kayıt dosyası silinmedi");
    assert!(bytes > 44_100 * 8, "yeterli ses gelmedi: {bytes} bayt");
    assert!(peak > 0.05, "yakalanan ses sessiz (tepe {peak})");
}

#[test]
fn restore_without_saved_file_is_harmless() {
    let path = std::env::temp_dir().join("naphian-fx-none.json");
    let _ = std::fs::remove_file(&path);
    let st = Command::new(exe()).arg("--fx-restore").arg(&path).arg("1").status().unwrap();
    assert!(st.success());
}
