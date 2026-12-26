//! Kaset: bilgisayardaki ses dosyalarından oluşan yerel kitaplık.
//! Dosyalar kopyalanmaz, yerinde çalınır; ad, sanatçı, albüm, süre ve kapak
//! dosyanın etiketlerinden okunur. Kapaklar önbellek klasörüne yazılır.

use crate::store::{now_secs, read_json, write_json, Dirs};
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::tag::Accessor;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const AUDIO_EXTS: &[&str] = &["mp3", "m4a", "aac", "flac", "wav", "ogg", "opus", "wma"];

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct KasetTrack {
    pub id: String,
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: u64,
    pub cover: Option<String>,
    pub added_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Tape {
    pub id: String,
    pub name: String,
    pub track_ids: Vec<String>,
    #[serde(default)]
    pub color: Option<String>,
    /// YouTube oynatma listesinden geldiyse listenin bağlantısı (yeniden eşitlemek için).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Library {
    pub tracks: Vec<KasetTrack>,
    pub tapes: Vec<Tape>,
}

#[derive(Serialize)]
pub struct ImportResult {
    pub added: Vec<KasetTrack>,
    pub skipped: Vec<String>,
    pub library: Library,
}

pub struct Kaset {
    path: PathBuf,
    covers: PathBuf,
    lib: Mutex<Library>,
}

fn id_for(path: &str) -> String {
    let h = Sha256::digest(path.to_lowercase().as_bytes());
    h.iter().take(8).map(|b| format!("{b:02x}")).collect()
}

fn is_audio(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| AUDIO_EXTS.contains(&e.to_lowercase().as_str()))
        .unwrap_or(false)
}

/// Klasörleri gezerek ses dosyalarını topla (en çok 5000 dosya, 8 seviye derinlik).
fn collect(path: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if out.len() >= 5000 || depth > 8 {
        return;
    }
    if path.is_dir() {
        if let Ok(rd) = std::fs::read_dir(path) {
            let mut entries: Vec<_> = rd.flatten().map(|e| e.path()).collect();
            entries.sort();
            for p in entries {
                collect(&p, depth + 1, out);
            }
        }
    } else if is_audio(path) {
        out.push(path.to_path_buf());
    }
}

/// Dosya adından "Sanatçı - Şarkı" tahmini.
fn guess_from_name(path: &Path) -> (String, String) {
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("Bilinmeyen").replace('_', " ");
    if let Some((a, t)) = stem.split_once(" - ") {
        (t.trim().to_string(), a.trim().to_string())
    } else {
        (stem.trim().to_string(), String::new())
    }
}

impl Kaset {
    pub fn load(dirs: &Dirs) -> Self {
        let path = dirs.data.join("kaset.json");
        let covers = dirs.cache.join("covers");
        let _ = std::fs::create_dir_all(&covers);
        let lib: Library = read_json(&path);
        Kaset { path, covers, lib: Mutex::new(lib) }
    }

    pub fn list(&self) -> Library {
        let mut lib = self.lib.lock().unwrap().clone();
        // Kapak dosyası silindiyse yolu boşalt.
        for t in &mut lib.tracks {
            if let Some(c) = &t.cover {
                if !Path::new(c).exists() {
                    t.cover = None;
                }
            }
        }
        lib
    }

    fn read_track(&self, path: &Path) -> Result<KasetTrack, String> {
        let path_str = path.to_string_lossy().to_string();
        let id = id_for(&path_str);
        let (mut title, mut artist) = guess_from_name(path);
        let mut album = String::new();
        let mut duration_ms = 0;
        let mut cover = None;

        match lofty::read_from_path(path) {
            Ok(tagged) => {
                duration_ms = tagged.properties().duration().as_millis() as u64;
                if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
                    if let Some(t) = tag.title() {
                        if !t.trim().is_empty() {
                            title = t.trim().to_string();
                        }
                    }
                    if let Some(a) = tag.artist() {
                        if !a.trim().is_empty() {
                            artist = a.trim().to_string();
                        }
                    }
                    if let Some(al) = tag.album() {
                        album = al.trim().to_string();
                    }
                    if let Some(pic) = tag.pictures().first() {
                        let ext = match pic.mime_type().map(|m| m.as_str()) {
                            Some("image/png") => "png",
                            Some("image/webp") => "webp",
                            _ => "jpg",
                        };
                        let file = self.covers.join(format!("{id}.{ext}"));
                        if std::fs::write(&file, pic.data()).is_ok() {
                            cover = Some(file.to_string_lossy().to_string());
                        }
                    }
                }
            }
            Err(e) => {
                // Etiket okunamadıysa da dosyayı ekle; WebView çalabiliyorsa çalar.
                if !path.exists() {
                    return Err(format!("{path_str}: {e}"));
                }
            }
        }
        if artist.is_empty() {
            artist = "Bilinmeyen sanatçı".into();
        }
        Ok(KasetTrack { id, path: path_str, title, artist, album, duration_ms, cover, added_at: now_secs() })
    }

    pub fn import(&self, paths: Vec<String>) -> Result<ImportResult, String> {
        let mut files = Vec::new();
        for p in &paths {
            collect(Path::new(p), 0, &mut files);
        }
        let mut added = Vec::new();
        let mut skipped = Vec::new();
        let existing: std::collections::HashSet<String> =
            self.lib.lock().unwrap().tracks.iter().map(|t| t.id.clone()).collect();
        for f in files {
            let id = id_for(&f.to_string_lossy());
            if existing.contains(&id) || added.iter().any(|t: &KasetTrack| t.id == id) {
                skipped.push(f.to_string_lossy().to_string());
                continue;
            }
            match self.read_track(&f) {
                Ok(t) => added.push(t),
                Err(_) => skipped.push(f.to_string_lossy().to_string()),
            }
        }
        let mut lib = self.lib.lock().unwrap();
        // Dosyalar okunurken başka bir ekleme aynı şarkıyı yazmış olabilir: iki kez ekleme.
        added.retain(|t| !lib.tracks.iter().any(|x| x.id == t.id));
        lib.tracks.extend(added.iter().cloned());
        write_json(&self.path, &*lib)?;
        Ok(ImportResult { added, skipped, library: lib.clone() })
    }

    pub fn remove(&self, ids: Vec<String>) -> Result<Library, String> {
        let mut lib = self.lib.lock().unwrap();
        lib.tracks.retain(|t| !ids.contains(&t.id));
        for tape in &mut lib.tapes {
            tape.track_ids.retain(|id| !ids.contains(id));
        }
        for id in &ids {
            for ext in ["jpg", "png", "webp"] {
                let _ = std::fs::remove_file(self.covers.join(format!("{id}.{ext}")));
            }
        }
        write_json(&self.path, &*lib)?;
        Ok(lib.clone())
    }

    pub fn edit(&self, id: String, title: String, artist: String, album: String) -> Result<Library, String> {
        let mut lib = self.lib.lock().unwrap();
        let t = lib.tracks.iter_mut().find(|t| t.id == id).ok_or("kaset_not_found")?;
        if !title.trim().is_empty() {
            t.title = title.trim().to_string();
        }
        if !artist.trim().is_empty() {
            t.artist = artist.trim().to_string();
        }
        t.album = album.trim().to_string();
        write_json(&self.path, &*lib)?;
        Ok(lib.clone())
    }

    pub fn save_tapes(&self, tapes: Vec<Tape>) -> Result<Library, String> {
        let mut lib = self.lib.lock().unwrap();
        let known: std::collections::HashSet<String> = lib.tracks.iter().map(|t| t.id.clone()).collect();
        lib.tapes = tapes
            .into_iter()
            .map(|mut t| {
                t.track_ids.retain(|id| known.contains(id));
                t.name = t.name.trim().chars().take(60).collect();
                if t.name.is_empty() {
                    t.name = "Adsız kaset".into();
                }
                t
            })
            .collect();
        write_json(&self.path, &*lib)?;
        Ok(lib.clone())
    }

    pub fn has_tape(&self, id: &str) -> bool {
        self.lib.lock().unwrap().tapes.iter().any(|t| t.id == id)
    }

    /// Dosya yolu kitaplıkta varsa şarkının kimliği.
    pub fn id_for_path(&self, path: &str) -> Option<String> {
        let id = id_for(path);
        self.lib.lock().unwrap().tracks.iter().any(|t| t.id == id).then_some(id)
    }

    /// Oynatma listesi kasetini oluşturur ya da günceller (ad, bağlantı); verilen şarkıları
    /// sonuna ekler (zaten olanlar tekrar eklenmez).
    pub fn upsert_tape(&self, id: &str, name: &str, source: &str, color: Option<String>, add: &[String]) -> Result<Library, String> {
        let mut lib = self.lib.lock().unwrap();
        let idx = match lib.tapes.iter().position(|t| t.id == id) {
            Some(i) => i,
            None => {
                lib.tapes.push(Tape { id: id.to_string(), name: String::new(), track_ids: vec![], color, source: None });
                lib.tapes.len() - 1
            }
        };
        let known: std::collections::HashSet<String> = lib.tracks.iter().map(|t| t.id.clone()).collect();
        let tape = &mut lib.tapes[idx];
        let n: String = name.trim().chars().take(60).collect();
        if !n.is_empty() && tape.name.is_empty() {
            tape.name = n;
        }
        if tape.name.is_empty() {
            tape.name = "YouTube listesi".into();
        }
        tape.source = Some(source.to_string());
        for a in add {
            if known.contains(a) && !tape.track_ids.contains(a) {
                tape.track_ids.push(a.clone());
            }
        }
        write_json(&self.path, &*lib)?;
        Ok(lib.clone())
    }

    /// Diskte artık bulunmayan dosyaları listeden çıkar.
    pub fn prune_missing(&self) -> Result<(Library, usize), String> {
        let mut lib = self.lib.lock().unwrap();
        let before = lib.tracks.len();
        lib.tracks.retain(|t| Path::new(&t.path).exists());
        let removed = before - lib.tracks.len();
        if removed > 0 {
            let known: std::collections::HashSet<String> = lib.tracks.iter().map(|t| t.id.clone()).collect();
            for tape in &mut lib.tapes {
                tape.track_ids.retain(|id| known.contains(id));
            }
            write_json(&self.path, &*lib)?;
        }
        Ok((lib.clone(), removed))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guesses_artist_and_title() {
        let (t, a) = guess_from_name(Path::new("/m/Barış Manço - Gülpembe.mp3"));
        assert_eq!(t, "Gülpembe");
        assert_eq!(a, "Barış Manço");
        let (t, a) = guess_from_name(Path::new("/m/kayit_01.wav"));
        assert_eq!(t, "kayit 01");
        assert_eq!(a, "");
    }

    #[test]
    fn audio_ext() {
        assert!(is_audio(Path::new("a.FLAC")));
        assert!(!is_audio(Path::new("a.txt")));
    }
}
