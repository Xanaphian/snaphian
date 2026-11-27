//! Arayüz ayarları: tema, ses seviyesi, efekt, son sayfa vb.
//! Arayüz bunları serbest biçimli bir JSON nesnesi olarak tutar; burada sadece
//! diske yazılır. Gizli bilgiler (Client ID, anahtarlar, jetonlar) burada değil.

use crate::store::{read_json, write_json, Dirs};
use serde_json::{Map, Value};
use std::sync::Mutex;

pub struct Settings {
    path: std::path::PathBuf,
    data: Mutex<Map<String, Value>>,
}

impl Settings {
    pub fn load(dirs: &Dirs) -> Self {
        let path = dirs.config.join("settings.json");
        let data: Map<String, Value> = read_json(&path);
        Settings { path, data: Mutex::new(data) }
    }

    pub fn get(&self) -> Value {
        Value::Object(self.data.lock().unwrap().clone())
    }

    /// Verilen alanları mevcut ayarların üzerine yazar. `null` alanı siler.
    pub fn merge(&self, patch: Value) -> Result<Value, String> {
        let Value::Object(patch) = patch else {
            return Err("ayar nesnesi bekleniyordu".into());
        };
        let mut data = self.data.lock().unwrap();
        for (k, v) in patch {
            if v.is_null() {
                data.remove(&k);
            } else {
                data.insert(k, v);
            }
        }
        write_json(&self.path, &*data)?;
        Ok(Value::Object(data.clone()))
    }
}
