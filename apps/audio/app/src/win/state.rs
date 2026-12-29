//! What VaultAudio remembers, in %LOCALAPPDATA%\VaultAudio\settings.json.

use super::engine::Config;
use crate::dsp::{Fx, Point};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
pub struct Key {
    pub key: String,
    /// "out" headphones/speakers, "mic" mute, "pop" volume pop-up, "nofx" effects off, "fx" an effect.
    pub act: String,
    pub fx: Option<Fx>,
    pub hold: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct State {
    /// The page's own things (chosen tabs, saved voices, mixes...), kept as they are.
    pub ui: Value,
    pub engine: Config,
    pub keys: Vec<Key>,
    pub phones: String,
    pub speakers: String,
    pub on_speakers: bool,
    /// Headphones, speakers: each keeps its own volume.
    pub vol: [Option<f32>; 2],
    pub heq: Vec<Point>,
    pub heq_on: bool,
    /// Headphone Boost in dB (0 is off): louder than Windows' 100%, like the BEACN app's.
    pub boost: f32,
    /// The first-time guide is done.
    pub ready: bool,
}

pub fn folder() -> PathBuf {
    let base = std::env::var_os("VAULTAUDIO_DATA").map(PathBuf::from).or_else(|| std::env::var_os("LOCALAPPDATA").map(|p| PathBuf::from(p).join("VaultAudio")));
    let p = base.unwrap_or_else(std::env::temp_dir);
    let _ = std::fs::create_dir_all(&p);
    p
}

pub fn load() -> State {
    let f = folder().join("settings.json");
    let read = |p: &PathBuf| std::fs::read(p).ok().and_then(|b| serde_json::from_slice(&b).ok());
    let mut s: State = read(&f).or_else(|| read(&f.with_extension("old"))).unwrap_or_default();
    // Trying things out never comes back by itself after a restart.
    s.engine.hear = false;
    s.engine.me = None;
    s
}

pub fn save(s: &State) {
    let f = folder().join("settings.json");
    let new = f.with_extension("new");
    if let Ok(b) = serde_json::to_vec(s) {
        if std::fs::write(&new, b).is_ok() {
            let _ = std::fs::rename(&f, f.with_extension("old"));
            let _ = std::fs::rename(&new, &f);
        }
    }
}
