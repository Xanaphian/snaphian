//! Librespot: Naphian'ın içine gömülü Spotify Connect motoru.
//!
//! Soloist'in yerine (ya da yanında) çalışır ve arayüze Soloist ile aynı dili
//! konuşur: 127.0.0.1 üzerinde bir WebSocket açar, aynı komutları alır
//! (`play`, `pause`, `seek`, `set_volume`…) ve aynı olayları yayar
//! (`auth_state`, `playback_state`, `track_changed`…). Böylece arayüzün büyük
//! kısmı hangi motorun çalıştığını bilmek zorunda kalmaz.
//!
//! Farkı sesin yolu: Soloist sesi doğrudan hoparlöre verir. Librespot'un sesi
//! hoparlöre değil, aynı WebSocket üzerinden ikili çerçeveler olarak arayüze
//! gider (44,1 kHz, stereo, f32). Arayüz bu sesi kasetlerle aynı ses yoluna
//! (efektler, EQ, görselleştirici) sokar. Bu yüzden Spotify şarkılarında da
//! efektler ve gerçek görselleştirici çalışır; sanal kablo ya da sistem EQ'su gerekmez.
//!
//! Giriş iki yolla olur: telefondaki Spotify'dan cihaz olarak "Naphian"ı seçmek
//! (yerel ağda keşif, Soloist'teki eşleştirmeyle aynı) ya da tarayıcıyla giriş.
//! İkisinde de Spotify'ın verdiği yeniden kullanılabilir kimlik diske yazılır,
//! sonraki açılışlarda kendiliğinden bağlanır.

use crate::store::Dirs;
use futures_util::{SinkExt, StreamExt};
use librespot_connect::{ConnectConfig, LoadRequest, LoadRequestOptions, Spirc};
use librespot_core::{
    authentication::Credentials, cache::Cache, config::DeviceType, config::SessionConfig, error::ErrorKind, session::Session,
};
use librespot_metadata::audio::{AudioItem, UniqueFields};
use librespot_metadata::{Metadata, Track};
use librespot_playback::{
    audio_backend::{Sink, SinkResult},
    config::{Bitrate, PlayerConfig},
    convert::Converter,
    decoder::AudioPacket,
    mixer::{softmixer::SoftMixer, Mixer, MixerConfig, NoOpVolume},
    player::{Player, PlayerEvent},
};
use serde::Serialize;
use serde_json::{json, Value};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, mpsc, oneshot};
use tokio_tungstenite::tungstenite::Message;

/// Tarayıcıyla giriş için librespot'un kayıtlı geri dönüş adresi.
const OAUTH_REDIRECT: &str = "http://127.0.0.1:5588/login";
const LOGIN_PORT: u16 = 5588;
/// Kaçıncı tarayıcı girişi: yenisi başlayınca bekleyen eskisi bırakılır.
static LOGIN_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Tarayıcıda Spotify girişi açar ve bitmesini bekler (iş parçacığını tutar). `None`: bu sırada
/// yeni bir giriş başlatıldı. librespot'un geri dönüş sunucusu süresiz bekler; sekme kapatılıp
/// yeniden denenince eskisi portu tuttuğu için yenisi "adres kullanımda" hatasıyla açılmıyordu.
/// Yeni giriş, eskisine boş bir istek gönderip onu bitirir.
pub(crate) fn browser_login(client_id: &str) -> Option<Result<String, String>> {
    use std::sync::atomic::Ordering::SeqCst;
    let mine = LOGIN_SEQ.fetch_add(1, SeqCst) + 1;
    release_login_port(([127, 0, 0, 1], LOGIN_PORT).into());
    let res = librespot_oauth::OAuthClientBuilder::new(client_id, OAUTH_REDIRECT, vec!["streaming"])
        .open_in_browser()
        .with_custom_message("Naphian'a giriş tamam, bu sekmeyi kapatabilirsin.")
        .build()
        .and_then(|c| c.get_access_token());
    if LOGIN_SEQ.load(SeqCst) != mine {
        return None;
    }
    Some(res.map(|t| t.access_token).map_err(|e| e.to_string()))
}

/// Portta bekleyen eski giriş varsa bitirir ve portun boşalmasını kısa süre bekler.
fn release_login_port(addr: std::net::SocketAddr) {
    let wait = Duration::from_millis(300);
    let Ok(mut old) = std::net::TcpStream::connect_timeout(&addr, wait) else { return };
    let _ = old.write_all(b"GET /iptal HTTP/1.1\r\n\r\n");
    let _ = old.set_read_timeout(Some(wait));
    // Eski sunucu yanıtını yazıp kapanır; kapanınca okuma biter.
    let _ = std::io::copy(&mut old, &mut std::io::sink());
    drop(old);
    for _ in 0..20 {
        if std::net::TcpListener::bind(addr).is_ok() {
            return;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Örnekleme hızı ve kanal sayısı (Spotify'ın çözülmüş sesi hep böyle).
pub const SAMPLE_RATE: u32 = 44_100;
const CHANNELS: usize = 2;
/// Ses arayüze gerçek zamandan en çok bu kadar önde gönderilir. Daha azı
/// takılmaya, daha fazlası duraklat ve sar düğmelerinde gecikmeye yol açar.
const LEAD: Duration = Duration::from_millis(250);

#[derive(Serialize, Clone)]
pub struct LibrespotStatus {
    pub running: bool,
    pub port: Option<u16>,
    /// Diskte kayıtlı giriş var (bir kez eşleşilmiş).
    pub has_credentials: bool,
    pub folder: String,
}

/// Motora ve WebSocket istemcilerine giden mesajlar.
#[derive(Clone)]
enum Out {
    Text(Arc<str>),
    Pcm(Arc<Vec<u8>>),
}

/// Çalma hızı (Slowed / Speed Up). Çıkış iş parçacığı ile komutlar arasında paylaşılır.
/// f32 bitleri olarak tutulur; 0 = hiç ayarlanmadı = normal hız.
#[derive(Clone, Default)]
struct Speed(Arc<std::sync::atomic::AtomicU32>);

impl Speed {
    fn get(&self) -> f32 {
        let v = f32::from_bits(self.0.load(std::sync::atomic::Ordering::Relaxed));
        if v > 0.0 { v } else { 1.0 }
    }
    fn set(&self, v: f32) {
        let v = if v.is_finite() { v.clamp(0.5, 2.0) } else { 1.0 };
        self.0.store(v.to_bits(), std::sync::atomic::Ordering::Relaxed);
    }
}

/// Arayüzün `get_state` ile istediği anlık durum.
#[derive(Default)]
struct State {
    /// Art arda açılamayan şarkı sayısı (arada çalan olmadan).
    failed_loads: u8,
    logged_in: bool,
    is_active: bool,
    device_name: String,
    status: &'static str,
    item: Option<Value>,
    duration_ms: u32,
    volume: u8,
    shuffle: bool,
    repeat: &'static str,
    position_ms: u32,
    position_at_ms: u64,
    speed: Speed,
}

impl State {
    fn position_json(&self) -> Value {
        json!({ "position_ms": self.position_ms, "timestamp_ms": self.position_at_ms, "speed": self.speed.get() })
    }
    fn playback_json(&self) -> Value {
        json!({
            "type": "playback_state",
            "status": if self.status.is_empty() { "idle" } else { self.status },
            "item": self.item,
            "context": Value::Null,
            "volume": self.volume,
            "is_active": self.is_active,
            "options": { "shuffle": self.shuffle, "repeat": if self.repeat.is_empty() { "off" } else { self.repeat } },
            "position": self.position_json(),
            "available_actions": {},
        })
    }
    fn auth_json(&self) -> Value {
        json!({ "type": "auth_state", "logged_in": self.logged_in, "is_active": self.is_active, "device_name": self.device_name })
    }
    /// Hızı değiştirir; o ana kadar eski hızla ilerlemiş konumu sabitler.
    fn set_speed(&mut self, v: f32) {
        if self.status == "playing" {
            let gone = now_ms().saturating_sub(self.position_at_ms) as f64 * self.speed.get() as f64;
            let mut ms = self.position_ms.saturating_add(gone as u32);
            if self.duration_ms > 0 {
                ms = ms.min(self.duration_ms);
            }
            self.set_position(ms);
        }
        self.speed.set(v);
    }
    fn set_position(&mut self, ms: u32) {
        self.position_ms = ms;
        self.position_at_ms = now_ms();
    }
}

struct Running {
    port: u16,
    stop: Option<oneshot::Sender<()>>,
}

pub struct Librespot {
    root: PathBuf,
    log_path: PathBuf,
    running: Arc<Mutex<Option<Running>>>,
}

impl Librespot {
    pub fn new(dirs: &Dirs) -> Self {
        let root = dirs.data.join("librespot");
        let _ = std::fs::create_dir_all(&root);
        let log_path = dirs.logs.join("librespot.log");
        install_logger(log_path.clone());
        crate::stats::set_cache_root(root.clone());
        Self { root, log_path, running: Arc::new(Mutex::new(None)) }
    }

    fn cache(&self) -> Option<Cache> {
        Cache::new(Some(self.root.clone()), Some(self.root.clone()), None, None).ok()
    }

    pub fn status(&self) -> LibrespotStatus {
        let port = self.running.lock().unwrap().as_ref().map(|r| r.port);
        LibrespotStatus {
            running: port.is_some(),
            port,
            has_credentials: self.cache().and_then(|c| c.credentials()).is_some(),
            folder: self.root.display().to_string(),
        }
    }

    /// Kalıcı cihaz kimliği: Spotify'daki cihaz listesinde her açılışta yeni bir
    /// "Naphian" belirmesin diye bir kez üretilip saklanır.
    fn device_id(&self) -> String {
        let path = self.root.join("device_id");
        if let Ok(s) = std::fs::read_to_string(&path) {
            let s = s.trim().to_string();
            if s.len() >= 16 {
                return s;
            }
        }
        use rand::Rng;
        let id: String = (0..20).map(|_| format!("{:02x}", rand::thread_rng().gen::<u8>())).collect();
        let _ = std::fs::write(&path, &id);
        id
    }

    /// Motoru başlatır ve WebSocket portunu döndürür. Zaten çalışıyorsa portu verir.
    pub async fn start(&self, device_name: &str, volume: Option<u8>) -> Result<u16, String> {
        if let Some(r) = self.running.lock().unwrap().as_ref() {
            return Ok(r.port);
        }
        let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|e| format!("librespot_spawn: {e}"))?;
        let port = listener.local_addr().map_err(|e| format!("librespot_spawn: {e}"))?.port();
        let (stop_tx, stop_rx) = oneshot::channel();
        *self.running.lock().unwrap() = Some(Running { port, stop: Some(stop_tx) });

        let ctx = Engine {
            name: if device_name.trim().is_empty() { "Naphian".into() } else { device_name.trim().to_string() },
            device_id: self.device_id(),
            cache: self.cache(),
            volume: volume.unwrap_or(70).min(100),
        };
        let running = self.running.clone();
        tauri::async_runtime::spawn(async move {
            ctx.run(listener, stop_rx).await;
            let mut r = running.lock().unwrap();
            if r.as_ref().map(|r| r.port) == Some(port) {
                *r = None;
            }
        });
        log::info!(target: "naphian", "librespot motoru açıldı, port {port}");
        Ok(port)
    }

    pub fn stop(&self) {
        if let Some(mut r) = self.running.lock().unwrap().take() {
            if let Some(tx) = r.stop.take() {
                let _ = tx.send(());
            }
        }
    }

    /// Kayıtlı girişi siler (bir sonraki açılışta yeniden eşleşmek gerekir).
    pub fn forget(&self) -> Result<(), String> {
        self.stop();
        match std::fs::remove_file(self.root.join("credentials.json")) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn log_tail(&self) -> String {
        let text = std::fs::read_to_string(&self.log_path).unwrap_or_default();
        let lines: Vec<&str> = text.lines().collect();
        lines[lines.len().saturating_sub(40)..].join("\n")
    }
}

// ---- Motorun kendisi ----

struct Engine {
    name: String,
    device_id: String,
    cache: Option<Cache>,
    volume: u8,
}

enum Cmd {
    Client(Value),
    Credentials(Credentials),
    Error(String),
}

impl Engine {
    async fn run(self, listener: TcpListener, mut stop: oneshot::Receiver<()>) {
        let (out, _) = broadcast::channel::<Out>(1024);
        *KEY_DENIED_OUT.lock().unwrap() = Some(out.clone());
        KEY_DENIED_SENT.store(false, std::sync::atomic::Ordering::Relaxed);
        let (cmd_tx, mut cmd_rx) = mpsc::unbounded_channel::<Cmd>();
        let state = Arc::new(Mutex::new(State {
            device_name: self.name.clone(),
            volume: self.volume,
            ..Default::default()
        }));

        // WebSocket istemcileri (arayüz; normalde tek bir bağlantı).
        let accept = {
            let out = out.clone();
            let cmd_tx = cmd_tx.clone();
            tokio::spawn(async move {
                while let Ok((stream, _)) = listener.accept().await {
                    let out = out.clone();
                    let cmd_tx = cmd_tx.clone();
                    tokio::spawn(serve_client(stream, out, cmd_tx));
                }
            })
        };

        let mut session_config = SessionConfig::default();
        session_config.device_id = self.device_id.clone();
        let client_id = session_config.client_id.clone();
        let connect_config = ConnectConfig {
            name: self.name.clone(),
            device_type: DeviceType::Computer,
            initial_volume: vol_to_u16(self.volume),
            ..Default::default()
        };

        let mixer: Arc<dyn Mixer> = match SoftMixer::open(MixerConfig::default()) {
            Ok(m) => Arc::new(m),
            Err(e) => {
                log::error!(target: "naphian", "mixer: {e}");
                accept.abort();
                return;
            }
        };
        mixer.set_volume(vol_to_u16(self.volume));

        let player_config = PlayerConfig {
            bitrate: Bitrate::Bitrate320,
            position_update_interval: Some(Duration::from_secs(5)),
            ..Default::default()
        };
        let mut session = Session::new(session_config.clone(), self.cache.clone());
        let sink_out = out.clone();
        let sink_speed = state.lock().unwrap().speed.clone();
        // Ses düzeyi arayüzde uygulanır (düğme anında duyulsun, tampondaki ses beklemesin);
        // motor sesi tam seviyede gönderir, mikser yalnız Spotify'daki ses göstergesini tutar.
        let player = Player::new(player_config, session.clone(), Box::new(NoOpVolume), move || {
            Box::new(PcmSink::new(sink_out, sink_speed)) as Box<dyn Sink>
        });
        let mut events = player.get_player_event_channel();

        // Yerel ağda keşif: telefondaki Spotify "Naphian"ı cihaz olarak görür.
        let mut discovery = match librespot_discovery::Discovery::builder(self.device_id.clone(), client_id.clone())
            .name(self.name.clone())
            .device_type(DeviceType::Computer)
            .launch()
        {
            Ok(d) => Some(d),
            Err(e) => {
                log::warn!(target: "naphian", "keşif başlatılamadı: {e}");
                None
            }
        };

        let mut credentials = self.cache.as_ref().and_then(|c| c.credentials());
        let mut connecting = credentials.is_some();
        let mut spirc: Option<Spirc> = None;
        let mut spirc_task: Option<std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send>>> = None;
        let mut reconnects: Vec<Instant> = vec![];
        // Bağlantı kurulamadıysa (internet yok, Spotify yanıt vermiyor) yeniden deneme zamanı.
        let mut retry_at: Option<tokio::time::Instant> = None;
        let mut failures = 0u32;

        let emit = |v: Value| {
            let _ = out.send(Out::Text(Arc::from(v.to_string())));
        };

        loop {
            tokio::select! {
                _ = &mut stop => break,

                creds = async {
                    match discovery.as_mut() {
                        Some(d) => d.next().await,
                        None => std::future::pending().await,
                    }
                } => {
                    match creds {
                        Some(c) => {
                            log::info!(target: "naphian", "Spotify uygulamasından eşleşme geldi");
                            credentials = Some(c);
                            retry_at = None;
                            failures = 0;
                            reconnects.clear();
                            if let Some(s) = spirc.take() { let _ = s.shutdown(); }
                            if let Some(t) = spirc_task.take() { tokio::spawn(t); }
                            if !session.is_invalid() { session.shutdown(); }
                            connecting = true;
                        }
                        None => {
                            log::warn!(target: "naphian", "keşif durdu");
                            discovery = None;
                        }
                    }
                },

                _ = tokio::time::sleep_until(retry_at.unwrap_or_else(tokio::time::Instant::now)), if retry_at.is_some() => {
                    retry_at = None;
                    connecting = true;
                },

                _ = async {}, if connecting && credentials.is_some() => {
                    connecting = false;
                    retry_at = None;
                    if session.is_invalid() {
                        session = Session::new(session_config.clone(), self.cache.clone());
                        player.set_session(session.clone());
                    }
                    match Spirc::new(connect_config.clone(), session.clone(), credentials.clone().unwrap(), player.clone(), mixer.clone()).await {
                        Ok((s, task)) => {
                            failures = 0;
                            spirc = Some(s);
                            spirc_task = Some(Box::pin(task));
                            let auth = {
                                let mut st = state.lock().unwrap();
                                st.logged_in = true;
                                st.auth_json()
                            };
                            log::info!(target: "naphian", "Spotify'a bağlandı: {}", session.username());
                            crate::stats::set_session(Some(session.clone()));
                            emit(auth);
                        }
                        Err(e) => {
                            log::error!(target: "naphian", "bağlanılamadı: {e}");
                            // Yarım kalan oturum yeniden kullanılamaz.
                            if !session.is_invalid() { session.shutdown(); }
                            let rejected = login_rejected(e.kind, &e.to_string());
                            if rejected {
                                // Kayıtlı giriş artık geçerli değil: yeniden eşleşme beklenir.
                                credentials = None;
                            } else {
                                // İnternet koptu ya da Spotify yanıt vermiyor: giriş duruyor, kendiliğinden yeniden dene.
                                failures += 1;
                                let wait = retry_delay(failures);
                                log::info!(target: "naphian", "{} sn sonra yeniden denenecek", wait.as_secs());
                                retry_at = Some(tokio::time::Instant::now() + wait);
                            }
                            let auth = {
                                let mut st = state.lock().unwrap();
                                st.logged_in = false;
                                st.auth_json()
                            };
                            if rejected {
                                emit(json!({ "type": "error", "message": format!("librespot_login: {e}") }));
                            }
                            emit(auth);
                        }
                    }
                },

                _ = async {
                    match spirc_task.as_mut() {
                        Some(t) => t.await,
                        None => std::future::pending().await,
                    }
                } => {
                    spirc_task = None;
                    spirc = None;
                    log::warn!(target: "naphian", "Connect oturumu kapandı");
                    reconnects.retain(|t| t.elapsed() < Duration::from_secs(600));
                    if credentials.is_some() && reconnects.len() < 5 {
                        reconnects.push(Instant::now());
                        if !session.is_invalid() { session.shutdown(); }
                        tokio::time::sleep(Duration::from_secs(reconnects.len() as u64)).await;
                        connecting = true;
                    } else {
                        // Bağlantı sık sık kopuyor (zayıf internet): vazgeçme, biraz bekleyip yeniden dene.
                        if credentials.is_some() {
                            if !session.is_invalid() { session.shutdown(); }
                            retry_at = Some(tokio::time::Instant::now() + Duration::from_secs(60));
                        }
                        let auth = {
                            let mut st = state.lock().unwrap();
                            st.logged_in = false;
                            st.is_active = false;
                            st.auth_json()
                        };
                        emit(auth);
                    }
                },

                Some(ev) = events.recv() => {
                    on_player_event(ev, &state, &session, &out).await;
                },

                Some(cmd) = cmd_rx.recv() => match cmd {
                    Cmd::Client(v) => on_command(v, &state, spirc.as_ref(), &cmd_tx, &client_id, &out),
                    Cmd::Credentials(c) => {
                        credentials = Some(c);
                        retry_at = None;
                        failures = 0;
                        reconnects.clear();
                        if let Some(s) = spirc.take() { let _ = s.shutdown(); }
                        if let Some(t) = spirc_task.take() { tokio::spawn(t); }
                        if !session.is_invalid() { session.shutdown(); }
                        connecting = true;
                    }
                    Cmd::Error(e) => emit(json!({ "type": "error", "message": e })),
                },
            }
        }

        // Kapanış: çalmayı bırak, Spotify'daki cihaz kaydını temizle.
        crate::stats::set_session(None);
        if let Some(s) = spirc.take() {
            let _ = s.shutdown();
        }
        if let Some(t) = spirc_task.take() {
            let _ = tokio::time::timeout(Duration::from_secs(2), t).await;
        }
        if let Some(d) = discovery.take() {
            let _ = tokio::time::timeout(Duration::from_secs(2), d.shutdown()).await;
        }
        if !session.is_invalid() {
            session.shutdown();
        }
        accept.abort();
        log::info!(target: "naphian", "librespot motoru kapandı");
    }
}

/// Spotify girişi reddetti mi (yeniden eşleşmek gerekir), yoksa yalnız bağlantı mı kurulamadı?
/// (login5'in reddi genel bir hata türüyle gelir, yalnız metninden anlaşılır.)
fn login_rejected(kind: ErrorKind, message: &str) -> bool {
    matches!(kind, ErrorKind::PermissionDenied | ErrorKind::Unauthenticated | ErrorKind::InvalidArgument)
        || message.contains("Login request was denied")
}

/// Bağlantı kurulamayınca bekleme: 3, 6, 12… sn, en çok 1 dakika.
fn retry_delay(failures: u32) -> Duration {
    Duration::from_secs((3u64 << failures.saturating_sub(1).min(5)).min(60))
}

async fn serve_client(stream: tokio::net::TcpStream, out: broadcast::Sender<Out>, cmd_tx: mpsc::UnboundedSender<Cmd>) {
    let Ok(ws) = tokio_tungstenite::accept_async(stream).await else { return };
    let (mut tx, mut rx) = ws.split();
    let mut sub = out.subscribe();
    loop {
        tokio::select! {
            msg = sub.recv() => match msg {
                Ok(Out::Text(t)) => if tx.send(Message::text(t.to_string())).await.is_err() { break },
                Ok(Out::Pcm(b)) => if tx.send(Message::binary(b.as_ref().clone())).await.is_err() { break },
                // Arayüz yetişemediyse eski sesi atla, bağlantıyı koparma.
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(_) => break,
            },
            msg = rx.next() => match msg {
                Some(Ok(Message::Text(t))) => {
                    if let Ok(v) = serde_json::from_str::<Value>(t.as_str()) {
                        let _ = cmd_tx.send(Cmd::Client(v));
                    }
                }
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                _ => {}
            },
        }
    }
}

fn on_command(v: Value, state: &Arc<Mutex<State>>, spirc: Option<&Spirc>, cmd_tx: &mpsc::UnboundedSender<Cmd>, client_id: &str, out: &broadcast::Sender<Out>) {
    let emit = |v: Value| {
        let _ = out.send(Out::Text(Arc::from(v.to_string())));
    };
    let command = v.get("command").and_then(Value::as_str).unwrap_or("");
    let flag = || v.get("enabled").and_then(Value::as_bool).unwrap_or(false);
    let res = match (command, spirc) {
        ("get_auth_state", _) => {
            emit(state.lock().unwrap().auth_json());
            Ok(())
        }
        ("get_state", _) => {
            emit(state.lock().unwrap().playback_json());
            Ok(())
        }
        ("set_speed", _) => {
            let pos = {
                let mut st = state.lock().unwrap();
                st.set_speed(v.get("speed").and_then(Value::as_f64).unwrap_or(1.0) as f32);
                st.position_json()
            };
            emit(json!({ "type": "position_sync", "position": pos }));
            Ok(())
        }
        // Librespot sırayı dışarı vermez; arayüz sırayı Web API'den okur.
        ("get_queue", _) => Ok(()),
        ("login_browser", _) => {
            let tx = cmd_tx.clone();
            let client_id = client_id.to_string();
            std::thread::spawn(move || {
                let _ = match browser_login(&client_id) {
                    None => return,
                    Some(Ok(token)) => tx.send(Cmd::Credentials(Credentials::with_access_token(token))),
                    Some(Err(e)) => tx.send(Cmd::Error(format!("librespot_oauth: {e}"))),
                };
            });
            Ok(())
        }
        (_, None) => {
            emit(json!({ "type": "command_result", "command": command, "ok": false, "error": "not_logged_in" }));
            Ok(())
        }
        ("play", Some(s)) => match v.get("uri").and_then(Value::as_str) {
            Some(uri) if !uri.is_empty() => {
                let opts = LoadRequestOptions { start_playing: true, ..Default::default() };
                let req = if uri.starts_with("spotify:track:") || uri.starts_with("spotify:episode:") {
                    LoadRequest::from_tracks(vec![uri.to_string()], opts)
                } else {
                    LoadRequest::from_context_uri(uri.to_string(), opts)
                };
                s.activate().and_then(|_| s.load(req))
            }
            _ => s.play(),
        },
        ("pause", Some(s)) => s.pause(),
        ("skip_next", Some(s)) => s.next(),
        ("skip_prev", Some(s)) => s.prev(),
        ("seek", Some(s)) => s.set_position_ms(v.get("position_ms").and_then(Value::as_u64).unwrap_or(0) as u32),
        ("set_volume", Some(s)) => {
            let vol = v.get("volume").and_then(Value::as_u64).unwrap_or(0).min(100) as u8;
            state.lock().unwrap().volume = vol;
            s.set_volume(vol_to_u16(vol))
        }
        ("set_shuffle", Some(s)) => s.shuffle(flag()),
        ("set_repeat_context", Some(s)) => s.repeat(flag()),
        ("set_repeat_track", Some(s)) => s.repeat_track(flag()),
        ("activate", Some(s)) => s.activate(),
        _ => Ok(()),
    };
    if let Err(e) = res {
        log::warn!(target: "naphian", "komut {command}: {e}");
        emit(json!({ "type": "command_result", "command": command, "ok": false, "error": e.to_string() }));
    }
}

async fn on_player_event(ev: PlayerEvent, state: &Arc<Mutex<State>>, session: &Session, out: &broadcast::Sender<Out>) {
    let emit = |v: Value| {
        let _ = out.send(Out::Text(Arc::from(v.to_string())));
    };
    match ev {
        PlayerEvent::TrackChanged { audio_item } => {
            let album_uri = album_uri(session, &audio_item).await;
            let item = item_json(&audio_item, album_uri);
            {
                let mut st = state.lock().unwrap();
                st.item = Some(item.clone());
                st.duration_ms = audio_item.duration_ms;
                st.set_position(0);
            }
            emit(json!({ "type": "track_changed", "item": item }));
        }
        PlayerEvent::Playing { position_ms, .. } => {
            let pos = {
                let mut st = state.lock().unwrap();
                st.failed_loads = 0;
                st.status = "playing";
                st.is_active = true;
                st.set_position(position_ms);
                st.position_json()
            };
            emit(json!({ "type": "playback_changed", "status": "playing" }));
            emit(json!({ "type": "position_sync", "position": pos }));
            emit(json!({ "type": "device_changed", "is_active": true }));
        }
        PlayerEvent::Paused { position_ms, .. } => {
            let pos = {
                let mut st = state.lock().unwrap();
                st.status = "paused";
                st.is_active = true;
                st.set_position(position_ms);
                st.position_json()
            };
            emit(json!({ "type": "pcm_flush" }));
            emit(json!({ "type": "playback_changed", "status": "paused" }));
            emit(json!({ "type": "position_sync", "position": pos }));
        }
        PlayerEvent::Loading { position_ms, .. } => {
            let mut st = state.lock().unwrap();
            st.status = "buffering";
            st.is_active = true;
            st.set_position(position_ms);
            drop(st);
            emit(json!({ "type": "playback_changed", "status": "buffering" }));
        }
        PlayerEvent::Stopped { .. } => {
            {
                let mut st = state.lock().unwrap();
                st.status = "idle";
                st.is_active = false;
            }
            emit(json!({ "type": "pcm_flush" }));
            emit(json!({ "type": "playback_changed", "status": "idle" }));
            emit(json!({ "type": "device_changed", "is_active": false }));
        }
        PlayerEvent::Seeked { position_ms, .. } => {
            let pos = {
                let mut st = state.lock().unwrap();
                st.set_position(position_ms);
                st.position_json()
            };
            emit(json!({ "type": "pcm_flush" }));
            emit(json!({ "type": "position_sync", "position": pos }));
        }
        PlayerEvent::PositionCorrection { position_ms, .. } | PlayerEvent::PositionChanged { position_ms, .. } => {
            let pos = {
                let mut st = state.lock().unwrap();
                st.set_position(position_ms);
                st.position_json()
            };
            emit(json!({ "type": "position_sync", "position": pos }));
        }
        PlayerEvent::VolumeChanged { volume } => {
            let v = vol_from_u16(volume);
            state.lock().unwrap().volume = v;
            emit(json!({ "type": "volume_changed", "volume": v }));
        }
        PlayerEvent::ShuffleChanged { shuffle } => {
            let st = {
                let mut st = state.lock().unwrap();
                st.shuffle = shuffle;
                json!({ "shuffle": st.shuffle, "repeat": if st.repeat.is_empty() { "off" } else { st.repeat } })
            };
            emit(json!({ "type": "options_changed", "options": st }));
        }
        PlayerEvent::RepeatChanged { context, track } => {
            let st = {
                let mut st = state.lock().unwrap();
                st.repeat = if track { "track" } else if context { "context" } else { "off" };
                json!({ "shuffle": st.shuffle, "repeat": st.repeat })
            };
            emit(json!({ "type": "options_changed", "options": st }));
        }
        PlayerEvent::SessionDisconnected { .. } => {
            state.lock().unwrap().is_active = false;
            emit(json!({ "type": "device_changed", "is_active": false }));
        }
        PlayerEvent::Unavailable { track_id, .. } => {
            let n = {
                let mut st = state.lock().unwrap();
                st.failed_loads = st.failed_loads.saturating_add(1);
                st.failed_loads
            };
            emit(json!({ "type": "error", "message": format!("çalınamıyor: {}", track_id.to_uri().unwrap_or_default()) }));
            // Spotify bazı hesaplarda librespot'a şarkı anahtarı vermiyor ("audio key error"):
            // o zaman hiçbir şarkı açılmaz. Art arda birkaçı açılmazsa arayüz Soloist'e geçer.
            if n == 3 {
                log::warn!(target: "naphian", "art arda 3 şarkı açılamadı, Spotify bu hesapta librespot'u engelliyor olabilir");
                emit(json!({ "type": "error", "message": "librespot_blocked" }));
            }
        }
        _ => {}
    }
}

/// Şarkının albüm adresi (AudioItem'da yalnız albüm adı var). Bilgi zaten
/// önbellekte olduğundan hızlı döner; gelmezse albüm bağlantısız kalır.
async fn album_uri(session: &Session, item: &AudioItem) -> Option<String> {
    if !matches!(item.unique_fields, UniqueFields::Track { .. }) {
        return None;
    }
    let track = tokio::time::timeout(Duration::from_secs(2), Track::get(session, &item.track_id)).await.ok()?.ok()?;
    track.album.id.to_uri().ok()
}

/// AudioItem'ı Soloist'in "entity" biçimine çevirir (arayüz bu biçimi okur).
fn item_json(item: &AudioItem, album_uri: Option<String>) -> Value {
    let mut covers: Vec<_> = item.covers.iter().collect();
    covers.sort_by_key(|c| -(c.width.max(c.height)));
    let cover: Vec<Value> = covers
        .iter()
        .enumerate()
        .map(|(i, c)| json!({ "url": c.url, "size": if i == 0 { "large" } else { "small" } }))
        .collect();
    let (kind, creators, parent) = match &item.unique_fields {
        UniqueFields::Track { artists, album, .. } => (
            "track",
            artists
                .iter()
                .map(|a| json!({ "uri": a.id.to_uri().unwrap_or_default(), "decorations": { "identity": { "name": a.name } } }))
                .collect::<Vec<_>>(),
            Some(json!({ "entity": { "uri": album_uri.unwrap_or_default(), "decorations": { "identity": { "name": album } } } })),
        ),
        UniqueFields::Episode { show_name, .. } => (
            "episode",
            vec![json!({ "decorations": { "identity": { "name": show_name } } })],
            None,
        ),
        UniqueFields::Local { artists, album, .. } => (
            "track",
            artists.iter().map(|a| json!({ "decorations": { "identity": { "name": a } } })).collect(),
            album.as_ref().map(|a| json!({ "entity": { "uri": "", "decorations": { "identity": { "name": a } } } })),
        ),
    };
    let mut decorations = json!({
        "identity": { "name": item.name },
        "visual_identity": { "cover": cover },
        "creators": creators,
        "playback": { "duration_ms": item.duration_ms },
    });
    if let Some(p) = parent {
        decorations["parent"] = p;
    }
    json!({ "uri": item.uri, "entity_type": kind, "decorations": decorations })
}

// ---- Ses çıkışı ----

/// Çözülmüş sesi hoparlöre değil arayüze gönderen çıkış. Gerçek zamandan en çok
/// LEAD kadar önde kalacak şekilde kendini yavaşlatır (gerçek bir ses kartı gibi).
struct PcmSink {
    out: broadcast::Sender<Out>,
    started: Option<Instant>,
    /// Şimdiye kadar gönderilen sesin çalma süresi (saniye; hız hesaba katılmış).
    sent: f64,
    speed: Speed,
}

impl PcmSink {
    fn new(out: broadcast::Sender<Out>, speed: Speed) -> Self {
        Self { out, started: None, sent: 0.0, speed }
    }
}

impl Sink for PcmSink {
    fn start(&mut self) -> SinkResult<()> {
        self.started = None;
        self.sent = 0.0;
        Ok(())
    }

    fn stop(&mut self) -> SinkResult<()> {
        self.started = None;
        self.sent = 0.0;
        Ok(())
    }

    fn write(&mut self, packet: AudioPacket, converter: &mut Converter) -> SinkResult<()> {
        let Ok(samples) = packet.samples() else { return Ok(()) };
        if samples.is_empty() {
            return Ok(());
        }
        let f = converter.f64_to_f32(samples);
        let mut bytes = Vec::with_capacity(f.len() * 4);
        for s in &f {
            bytes.extend_from_slice(&s.to_le_bytes());
        }
        let _ = self.out.send(Out::Pcm(Arc::new(bytes)));

        let started = *self.started.get_or_insert_with(Instant::now);
        // Arayüz sesi seçilen hızda tüketir: yavaşta daha seyrek, hızlıda daha sık gönder.
        self.sent += (f.len() / CHANNELS) as f64 / SAMPLE_RATE as f64 / self.speed.get() as f64;
        let sent = Duration::from_secs_f64(self.sent);
        let elapsed = started.elapsed();
        if sent > elapsed + LEAD {
            std::thread::sleep(sent - elapsed - LEAD);
        } else if elapsed > sent + Duration::from_secs(1) {
            // Uzun bir takılmadan sonra saati baştan kur, art arda hızlı gönderip arayüzü taşırma.
            self.started = Some(Instant::now());
            self.sent = 0.0;
        }
        Ok(())
    }
}

// ---- Yardımcılar ----

fn vol_to_u16(v: u8) -> u16 {
    ((v.min(100) as u32 * u16::MAX as u32) / 100) as u16
}

fn vol_from_u16(v: u16) -> u8 {
    ((v as u32 * 100 + u16::MAX as u32 / 2) / u16::MAX as u32) as u8
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Spotify şarkı anahtarını kesin olarak reddedince ("error audio key 0 1") arayüze
/// hemen haber vermek için: bu hata kalıcıdır (Spotify'ın sunucu tarafı, librespot
/// #1649), tekrar denemek işe yaramaz. Kaydedici bu satırı görünce bir kez yollar.
static KEY_DENIED_OUT: Mutex<Option<broadcast::Sender<Out>>> = Mutex::new(None);
static KEY_DENIED_SENT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn is_key_denied(target: &str, msg: &str) -> bool {
    target.contains("audio_key") && msg.contains("audio key 0 1")
}

/// Librespot'un günlük satırlarını dosyaya yazan küçük kaydedici. Yalnız
/// librespot ve Naphian'ın motor satırları yazılır; dosya 1 MB'ı geçince baştan başlar.
struct FileLogger {
    path: PathBuf,
    lock: Mutex<()>,
}

impl log::Log for FileLogger {
    fn enabled(&self, m: &log::Metadata) -> bool {
        let t = m.target();
        (t.starts_with("librespot") && m.level() <= log::Level::Info) || t == "naphian"
    }
    fn log(&self, r: &log::Record) {
        if !self.enabled(r.metadata()) {
            return;
        }
        let msg = r.args().to_string();
        if is_key_denied(r.target(), &msg) && !KEY_DENIED_SENT.swap(true, std::sync::atomic::Ordering::Relaxed) {
            if let Some(out) = KEY_DENIED_OUT.lock().unwrap().as_ref() {
                let v = json!({ "type": "error", "message": "librespot_blocked" });
                let _ = out.send(Out::Text(Arc::from(v.to_string())));
            }
        }
        let _g = self.lock.lock().unwrap();
        if std::fs::metadata(&self.path).map(|m| m.len() > 1_000_000).unwrap_or(false) {
            let _ = std::fs::remove_file(&self.path);
        }
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&self.path) {
            let line = redact(&format!("{} {} {}", crate::store::now_secs(), r.level(), r.args()));
            let _ = writeln!(f, "{line}");
        }
    }
    fn flush(&self) {}
}

fn install_logger(path: PathBuf) {
    if log::set_boxed_logger(Box::new(FileLogger { path, lock: Mutex::new(()) })).is_ok() {
        log::set_max_level(log::LevelFilter::Info);
    }
}

/// Günlükte erişim anahtarı gibi uzun gizli dizgiler görünmesin.
fn redact(s: &str) -> String {
    s.split(' ')
        .map(|w| if w.len() > 60 && w.chars().all(|c| c.is_ascii_alphanumeric() || "-_=.".contains(c)) { "[gizli]" } else { w })
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_permanent_key_denial() {
        assert!(is_key_denied("librespot_core::audio_key", "error audio key 0 1"));
        assert!(!is_key_denied("librespot_core::audio_key", "error audio key 0 2"));
        assert!(!is_key_denied("librespot_playback", "error audio key 0 1"));
    }

    #[test]
    fn new_login_releases_waiting_one() {
        use std::io::{BufRead, BufReader};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        // librespot'un geri dönüş sunucusu gibi: tek istek bekler, yanıtlar, kapanır.
        let old = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(&s).read_line(&mut line).unwrap();
            let _ = s.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n");
            line
        });
        release_login_port(addr);
        assert!(old.join().unwrap().starts_with("GET /iptal"));
        assert!(std::net::TcpListener::bind(addr).is_ok());
    }

    #[test]
    fn speed_rebases_position() {
        let mut st = State { status: "playing", ..Default::default() };
        assert_eq!(st.position_json()["speed"], 1.0);
        st.position_ms = 10_000;
        st.position_at_ms = now_ms() - 2_000;
        st.set_speed(0.5);
        // Değişene kadar normal hızla geçen 2 sn eklenir
        assert!((12_000..12_500).contains(&st.position_ms), "{}", st.position_ms);
        assert_eq!(st.speed.get(), 0.5);
        st.set_speed(99.0);
        assert_eq!(st.speed.get(), 2.0);
    }

    /// Çıkış, sesi seçilen hızda gönderir: 1 sn'lik ses 2x hızda ~0,5 sn, 0,5x hızda ~2 sn sürer.
    #[test]
    fn sink_paces_by_speed() {
        for (v, want) in [(2.0f32, 0.5f64), (0.5, 2.0)] {
            let (tx, _rx) = broadcast::channel(256);
            let speed = Speed::default();
            speed.set(v);
            let mut sink = PcmSink::new(tx, speed);
            let mut conv = Converter::new(None);
            let t = Instant::now();
            for _ in 0..100 {
                sink.write(AudioPacket::Samples(vec![0.0; 441 * CHANNELS]), &mut conv).unwrap();
            }
            let took = t.elapsed().as_secs_f64() + LEAD.as_secs_f64();
            assert!((took - want).abs() < 0.15, "{v}x: {took}");
        }
    }

    #[test]
    fn volume_roundtrip() {
        for v in 0..=100u8 {
            assert_eq!(vol_from_u16(vol_to_u16(v)), v);
        }
    }

    #[test]
    fn redacts_tokens() {
        let t = "a".repeat(80);
        assert_eq!(redact(&format!("token {t} ok")), "token [gizli] ok");
    }

    /// Motor girişsiz açılır, WebSocket'ten Soloist diliyle cevap verir ve düzgün kapanır.
    #[tokio::test]
    async fn speaks_soloist_protocol_without_login() {
        let base = std::env::temp_dir().join(format!("naphian-ls-test-{}", std::process::id()));
        let dirs = Dirs { config: base.join("c"), data: base.join("d"), cache: base.join("k"), logs: base.join("l") };
        for d in [&dirs.config, &dirs.data, &dirs.cache, &dirs.logs] {
            std::fs::create_dir_all(d).unwrap();
        }
        let ls = Librespot::new(&dirs);
        assert!(!ls.status().has_credentials);
        let port = ls.start("Naphian Test", Some(40)).await.unwrap();
        assert_eq!(ls.start("Naphian Test", None).await.unwrap(), port, "ikinci başlatma aynı portu vermeli");

        let (mut ws, _) = tokio_tungstenite::connect_async(format!("ws://127.0.0.1:{port}")).await.unwrap();
        ws.send(Message::text(r#"{"type":"command","command":"get_auth_state"}"#)).await.unwrap();
        ws.send(Message::text(r#"{"type":"command","command":"pause"}"#)).await.unwrap();
        ws.send(Message::text(r#"{"type":"command","command":"get_state"}"#)).await.unwrap();
        let mut got = vec![];
        while got.len() < 3 {
            let m = tokio::time::timeout(Duration::from_secs(5), ws.next()).await.unwrap().unwrap().unwrap();
            if let Message::Text(t) = m {
                got.push(serde_json::from_str::<Value>(t.as_str()).unwrap());
            }
        }
        assert_eq!(got[0]["type"], "auth_state");
        assert_eq!(got[0]["logged_in"], false);
        assert_eq!(got[0]["device_name"], "Naphian Test");
        assert_eq!(got[1]["type"], "command_result");
        assert_eq!(got[1]["ok"], false);
        assert_eq!(got[2]["type"], "playback_state");
        assert_eq!(got[2]["volume"], 40);
        assert_eq!(got[2]["status"], "idle");

        ls.stop();
        assert!(!ls.status().running);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn network_failure_keeps_login() {
        assert!(login_rejected(ErrorKind::PermissionDenied, "Login failed with reason: Bad credentials"));
        assert!(login_rejected(ErrorKind::FailedPrecondition, "Login request was denied: INVALID_CREDENTIALS"));
        assert!(!login_rejected(ErrorKind::Unavailable, "Connection refused"));
        assert!(!login_rejected(ErrorKind::Unknown, "client error (Connect)"));
        assert_eq!(retry_delay(1), Duration::from_secs(3));
        assert_eq!(retry_delay(3), Duration::from_secs(12));
        assert_eq!(retry_delay(50), Duration::from_secs(60));
    }

    #[test]
    fn sink_paces_to_real_time() {
        let (tx, mut rx) = broadcast::channel(64);
        let mut sink = PcmSink::new(tx, Speed::default());
        let mut conv = Converter::new(None);
        let t = Instant::now();
        // 1 saniyelik ses: en çok LEAD kadar önden gitmeli.
        for _ in 0..10 {
            sink.write(AudioPacket::Samples(vec![0.5; 4410 * 2]), &mut conv).unwrap();
        }
        let took = t.elapsed();
        assert!(took >= Duration::from_millis(700), "çok hızlı: {took:?}");
        assert!(took < Duration::from_millis(1000), "çok yavaş: {took:?}");
        let Ok(Out::Pcm(b)) = rx.try_recv() else { panic!("ses gelmedi") };
        assert_eq!(b.len(), 4410 * 2 * 4);
        assert_eq!(f32::from_le_bytes([b[0], b[1], b[2], b[3]]), 0.5);
    }
}
