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

    // NAPHIAN_FX_DEVICE=first: listedeki ilk aygıtı seç (varsayılanı izleme yerine).
    let device = match std::env::var("NAPHIAN_FX_DEVICE").as_deref() {
        Ok("first") => outputs().first().map(|o| o["id"].as_str().unwrap().to_string()).expect("çıkış aygıtı yok"),
        _ => "-".to_string(),
    };
    println!("device: {device}");
    let mut cap = Command::new(exe())
        .arg("--fx-capture")
        .arg(player.id().to_string())
        .arg(&saved)
        .arg(std::env::var("NAPHIAN_FX_MODE").unwrap_or_else(|_| "off".into()))
        .arg("0.5")
        .arg(&device)
        .arg(if std::env::var("NAPHIAN_FX_D16").is_ok() { "1" } else { "0" })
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
        let mut all: Vec<f32> = Vec::new();
        while start.elapsed() < Duration::from_secs(5) {
            if out.read_exact(&mut buf).is_err() {
                break;
            }
            bytes += buf.len();
            for c in buf.chunks_exact(4) {
                let v = f32::from_le_bytes([c[0], c[1], c[2], c[3]]);
                peak = peak.max(v.abs());
                all.push(v);
            }
        }
        // İnceleme için kaydet (f32 stereo wav).
        if let Ok(p) = std::env::var("NAPHIAN_FX_OUT") {
            let mut f = std::fs::File::create(&p).unwrap();
            let len = (all.len() * 4) as u32;
            f.write_all(b"RIFF").unwrap();
            f.write_all(&(36 + len).to_le_bytes()).unwrap();
            f.write_all(b"WAVEfmt ").unwrap();
            f.write_all(&16u32.to_le_bytes()).unwrap();
            f.write_all(&3u16.to_le_bytes()).unwrap();
            f.write_all(&2u16.to_le_bytes()).unwrap();
            f.write_all(&44_100u32.to_le_bytes()).unwrap();
            f.write_all(&(44_100u32 * 8).to_le_bytes()).unwrap();
            f.write_all(&8u16.to_le_bytes()).unwrap();
            f.write_all(&32u16.to_le_bytes()).unwrap();
            f.write_all(b"data").unwrap();
            f.write_all(&len.to_le_bytes()).unwrap();
            for v in &all {
                f.write_all(&v.to_le_bytes()).unwrap();
            }
        }
        // Kalite: 440 Hz sinüste ikinci farkın enerjisi sinyalin ~%0,4'ü olmalı;
        // nicemleme gürültüsü ya da kopukluk (cızırtı) bunu büyütür.
        let left: Vec<f32> = all.iter().step_by(2).copied().skip(44_100).collect();
        let rms = |v: &mut dyn Iterator<Item = f32>| {
            let (mut s, mut n) = (0f64, 0usize);
            for x in v {
                s += (x as f64) * (x as f64);
                n += 1;
            }
            (s / n.max(1) as f64).sqrt()
        };
        let sig = rms(&mut left.iter().copied());
        let d2 = rms(&mut left.windows(3).map(|w| w[0] - 2.0 * w[1] + w[2]));
        // Kopukluk: 2 ms'den uzun tam sessizlik.
        let mut gaps = 0;
        let mut run = 0;
        for x in &left {
            if *x == 0.0 {
                run += 1;
                if run == 88 {
                    gaps += 1;
                }
            } else {
                run = 0;
            }
        }
        println!("quality: rms {sig:.4}, d2/rms {:.5}, gaps {gaps}", d2 / sig.max(1e-9));
        (peak, bytes, out, d2 / sig.max(1e-9), gaps)
    });
    let (peak, bytes, out, roughness, gaps) = reader.join().unwrap();
    println!("captured {bytes} bytes, peak {peak}");
    if bytes == 0 {
        std::thread::sleep(Duration::from_millis(500));
        println!("helper exit: {:?}", cap.try_wait());
        println!("helper lines: {:?}", lines.lock().unwrap());
    }
    // Hâlâ çalışıyor olmalı; kısılmış düzeyi kaydetmiş olmalı.
    let lowered = std::env::var("NAPHIAN_FX_LEVEL").map(|v| v != "1").unwrap_or(true);
    if lowered {
        assert!(saved.exists(), "eski düzey kaydedilmedi");
    }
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
    if lowered {
        assert!(log.contains("level"), "oturum kısılmadı:\n{log}");
    }
    assert!(log.contains("restored=true"), "düzey geri konmadı:\n{log}");
    assert!(log.contains("output: "), "çıkış aygıtı açılmadı:\n{log}");
    assert!(!saved.exists(), "kayıt dosyası silinmedi");
    assert!(bytes > 44_100 * 8, "yeterli ses gelmedi: {bytes} bayt");
    assert!(peak > 0.05, "yakalanan ses sessiz (tepe {peak})");
    if std::env::var("NAPHIAN_FX_MODE").map(|m| m == "off").unwrap_or(true) && std::env::var("NAPHIAN_FX_D16").is_err() {
        // Efektsiz: çalınan ses temiz bir sinüs olmalı (cızırtı, kopukluk yok).
        assert!(roughness < 0.01, "ses pürüzlü (d2/rms {roughness})");
        assert_eq!(gaps, 0, "seste kopukluk var");
    }
}

fn outputs() -> Vec<serde_json::Value> {
    let out = Command::new(exe()).arg("--audio-outputs").output().unwrap();
    assert!(out.status.success());
    serde_json::from_slice(&out.stdout).unwrap()
}

#[test]
fn lists_audio_outputs() {
    let list = outputs();
    println!("outputs: {list:?}");
    for o in &list {
        assert!(!o["id"].as_str().unwrap().is_empty());
        assert!(!o["name"].as_str().unwrap().is_empty());
    }
    assert!(list.len() <= 1 || list.iter().filter(|o| o["default"] == true).count() == 1, "tek varsayılan olmalı");
}

#[test]
fn restore_without_saved_file_is_harmless() {
    let path = std::env::temp_dir().join("naphian-fx-none.json");
    let _ = std::fs::remove_file(&path);
    let st = Command::new(exe()).arg("--fx-restore").arg(&path).arg("1").status().unwrap();
    assert!(st.success());
}
