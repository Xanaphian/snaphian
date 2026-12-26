//! Discord "Dinliyor" durumu. Varsayılan olarak Naphian'ın kendi uygulama
//! kimliği kullanılır; isteyen kendi kimliğini girebilir. Discord kapalıysa sessizce
//! bekler, açılınca tekrar bağlanır.

use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};
use serde::Deserialize;
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::time::Duration;

#[derive(Deserialize, Clone, Debug)]
pub struct Presence {
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub cover_url: Option<String>,
    /// Unix milisaniye; çalıyorsa başlangıç ve bitiş.
    pub start_ms: Option<i64>,
    pub end_ms: Option<i64>,
    pub url: Option<String>,
}

enum Msg {
    Set { app_id: String, presence: Option<Presence> },
}

pub struct Discord {
    tx: Sender<Msg>,
}

impl Discord {
    pub fn new() -> Self {
        let (tx, rx) = channel();
        std::thread::Builder::new()
            .name("discord".into())
            .spawn(move || worker(rx))
            .expect("discord iş parçacığı");
        Discord { tx }
    }

    pub fn set(&self, app_id: String, presence: Option<Presence>) {
        let _ = self.tx.send(Msg::Set { app_id, presence });
    }
}

fn clip(s: &str, n: usize) -> String {
    let s: String = s.chars().take(n).collect();
    // Discord en az 2 karakter istiyor.
    if s.chars().count() < 2 {
        format!("{s}  ")
    } else {
        s
    }
}

fn worker(rx: Receiver<Msg>) {
    let mut client: Option<(String, DiscordIpcClient)> = None;
    let mut wanted: Option<(String, Option<Presence>)> = None;
    let mut dirty = false;
    // Discord kapalıyken aynı uyarı 15 saniyede bir günlüğü doldurmasın
    let mut warned = false;
    loop {
        match rx.recv_timeout(Duration::from_secs(15)) {
            Ok(mut msg) => {
                // Şarkılar hızlı geçilince birikenlerin yalnız sonuncusu gönderilir (Discord sık isteği reddeder)
                while let Ok(newer) = rx.try_recv() {
                    msg = newer;
                }
                let Msg::Set { app_id, presence } = msg;
                log::info!(
                    target: "naphian",
                    "discord: istek geldi, kimlik={}, durum={}",
                    app_id,
                    presence.as_ref().map(|p| format!("{} - {}", p.title, p.artist)).unwrap_or_else(|| "temizle".into())
                );
                wanted = Some((app_id, presence));
                dirty = true;
            }
            Err(RecvTimeoutError::Timeout) => {
                // Bağlantı yoksa ara ara yeniden dene.
                if client.is_none() && matches!(&wanted, Some((_, Some(_)))) {
                    dirty = true;
                }
            }
            Err(RecvTimeoutError::Disconnected) => return,
        }
        if !dirty {
            continue;
        }
        dirty = false;
        let Some((app_id, presence)) = wanted.clone() else { continue };

        // Kimlik değiştiyse ya da boşsa eski bağlantıyı kapat.
        if app_id.trim().is_empty() || client.as_ref().map(|(id, _)| id != &app_id).unwrap_or(false) {
            if let Some((_, mut c)) = client.take() {
                let _ = c.clear_activity();
                let _ = c.close();
            }
        }
        if app_id.trim().is_empty() {
            continue;
        }
        if client.is_none() {
            let Ok(mut c) = DiscordIpcClient::new(&app_id) else {
                log::warn!(target: "naphian", "discord: geçersiz uygulama kimliği");
                continue;
            };
            // El sıkışma yanıtını kendimiz okuyup günlüğe yazarız (kütüphane reddi saklıyor).
            let hs = c.connect_ipc().and_then(|_| {
                c.send(serde_json::json!({ "v": 1, "client_id": app_id }), 0)?;
                c.recv()
            });
            match hs {
                Ok((_, v)) if v.get("evt").and_then(|e| e.as_str()) == Some("READY") => {
                    log::info!(target: "naphian", "discord: bağlandı");
                    warned = false;
                }
                Ok((_, v)) => {
                    log::warn!(target: "naphian", "discord: el sıkışma reddedildi: {}", v.to_string().chars().take(300).collect::<String>());
                    let _ = c.close();
                    continue;
                }
                Err(e) => {
                    if !warned {
                        log::warn!(target: "naphian", "discord: bağlanılamadı (masaüstü Discord açık mı?): {e}");
                    }
                    warned = true;
                    continue;
                }
            }
            client = Some((app_id.clone(), c));
        }
        let Some((_, c)) = client.as_mut() else { continue };
        let result = match &presence {
            None => c.clear_activity(),
            Some(p) => {
                let details = clip(&p.title, 120);
                // Sanatçı boşsa "state" hiç gönderilmez: yalnız boşluktan oluşan değer kartın
                // metinlerini bozuyordu (arkadaşlarda şarkı adı da görünmüyordu).
                let state = (!p.artist.trim().is_empty()).then(|| clip(p.artist.trim(), 120));
                let large_text = p.album.as_deref().map(|a| clip(a, 120));
                let mut assets = activity::Assets::new();
                // Kapak yoksa (kaset) uygulama logosu ("logo" varlığı) büyük görsel olur.
                // Kapak varsa logo küçük rozet olarak köşede durur.
                match &p.cover_url {
                    Some(url) => {
                        assets = assets.large_image(url).small_image("logo").small_text("Naphian");
                    }
                    None => assets = assets.large_image("logo"),
                }
                if let Some(t) = &large_text {
                    assets = assets.large_text(t);
                }
                let mut act = activity::Activity::new()
                    .activity_type(activity::ActivityType::Listening)
                    .details(&details)
                    .assets(assets);
                if let Some(st) = &state {
                    act = act.state(st);
                }
                if let (Some(s), Some(e)) = (p.start_ms, p.end_ms) {
                    act = act.timestamps(activity::Timestamps::new().start(s).end(e));
                }
                // En fazla 2 düğme: şarkı bağlantısı varsa "Eşlik et", her zaman "Naphian'ı indir".
                let mut buttons = Vec::new();
                if let Some(url) = &p.url {
                    buttons.push(activity::Button::new("Eşlik et", url));
                }
                buttons.push(activity::Button::new("Naphian'ı indir", "https://xanaphian.com/uygulamalar/snaphian"));
                act = act.buttons(buttons);
                c.set_activity(act)
            }
        };
        // Discord'un SET_ACTIVITY yanıtını oku; hata varsa günlüğe yaz.
        let result = result.and_then(|_| c.recv().map(|(_, v)| {
            if v.get("evt").and_then(|e| e.as_str()) == Some("ERROR") {
                log::warn!(target: "naphian", "discord: durum reddedildi: {}", v.to_string().chars().take(400).collect::<String>());
            } else if presence.is_some() {
                log::info!(target: "naphian", "discord: durum gönderildi");
            }
        }));
        if let Err(e) = &result {
            log::warn!(target: "naphian", "discord: durum gönderilemedi: {e}");
        }
        if result.is_err() {
            // Discord kapanmış olabilir; bir sonraki turda yeniden bağlan.
            if let Some((_, mut c)) = client.take() {
                let _ = c.close();
            }
            dirty = presence.is_some();
        }
    }
}
