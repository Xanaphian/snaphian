//! Windows medya kontrolleri (ses kutusu, kilit ekranı, klavyedeki medya tuşları).
//! Diğer sistemlerde hiçbir şey yapmaz.

use serde::Deserialize;

#[derive(Deserialize, Clone, Debug)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct MediaInfo {
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub cover_url: Option<String>,
    pub duration_ms: Option<u64>,
    pub position_ms: Option<u64>,
    pub playing: bool,
    /// Görev çubuğu önizlemesindeki beğen tuşu için; None: beğenilemez
    #[serde(default)]
    pub liked: Option<bool>,
}

#[cfg(windows)]
mod imp {
    use super::MediaInfo;
    use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig};
    use std::sync::mpsc::{channel, Sender};
    use std::time::Duration;
    use tauri::{AppHandle, Emitter};

    pub struct Media {
        tx: Option<Sender<Option<MediaInfo>>>,
    }

    impl Media {
        pub fn new(app: AppHandle, hwnd: Option<usize>) -> Self {
            let Some(hwnd) = hwnd else { return Media { tx: None } };
            let (tx, rx) = channel::<Option<MediaInfo>>();
            let spawned = std::thread::Builder::new().name("media".into()).spawn(move || {
                let config = PlatformConfig {
                    dbus_name: "dalga",
                    display_name: "Naphian",
                    hwnd: Some(hwnd as *mut std::ffi::c_void),
                };
                let Ok(mut controls) = MediaControls::new(config) else { return };
                let app2 = app.clone();
                let attached = controls.attach(move |event: MediaControlEvent| {
                    let name = match event {
                        MediaControlEvent::Play => "play",
                        MediaControlEvent::Pause => "pause",
                        MediaControlEvent::Toggle => "toggle",
                        MediaControlEvent::Next => "next",
                        MediaControlEvent::Previous => "prev",
                        MediaControlEvent::Stop => "pause",
                        _ => return,
                    };
                    let _ = app2.emit("media-key", name);
                });
                if attached.is_err() {
                    return;
                }
                while let Ok(msg) = rx.recv() {
                    match msg {
                        None => {
                            let _ = controls.set_playback(MediaPlayback::Stopped);
                        }
                        Some(info) => {
                            let _ = controls.set_metadata(MediaMetadata {
                                title: Some(&info.title),
                                artist: Some(&info.artist),
                                album: info.album.as_deref(),
                                cover_url: info.cover_url.as_deref(),
                                duration: info.duration_ms.map(Duration::from_millis),
                            });
                            let progress = info.position_ms.map(|p| MediaPosition(Duration::from_millis(p)));
                            let _ = controls.set_playback(if info.playing {
                                MediaPlayback::Playing { progress }
                            } else {
                                MediaPlayback::Paused { progress }
                            });
                        }
                    }
                }
            });
            Media { tx: spawned.ok().map(|_| tx) }
        }

        pub fn update(&self, info: Option<MediaInfo>) {
            if let Some(tx) = &self.tx {
                let _ = tx.send(info);
            }
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::MediaInfo;
    use tauri::AppHandle;

    pub struct Media;

    impl Media {
        pub fn new(_app: AppHandle, _hwnd: Option<usize>) -> Self {
            Media
        }
        pub fn update(&self, _info: Option<MediaInfo>) {}
    }
}

pub use imp::Media;
