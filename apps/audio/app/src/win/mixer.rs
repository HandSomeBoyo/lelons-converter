//! The volumes: everything, every app, and which device plays. Sleeps when nobody is looking.

use super::{icon, sound};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};
use windows::Win32::Media::Audio::*;

pub enum Do {
    /// Somebody is looking at the volumes (send them, and the moving levels) or not.
    Watch(bool),
    App(String, f32, bool),
    Master(f32, bool),
    /// Plays on this device from now on, at this volume when given.
    Play(String, Option<f32>),
    Devices,
}

pub fn start(tell: impl Fn(Value) + Send + 'static) -> Sender<Do> {
    let (tx, rx) = channel();
    std::thread::Builder::new().name("mixer".into()).spawn(move || run(rx, tell)).unwrap();
    tx
}

struct Mixer {
    dev: Option<IMMDevice>,
    master: Option<sound::Master>,
    list: Vec<sound::Session>,
    names: HashMap<String, (String, Option<String>)>,
    order: Vec<String>, // (apps keep their place while they come and go)
    seen: Vec<sound::Device>,
    sent: HashSet<String>, // (icons the page already has)
    said: Value,
}

pub fn devices_json() -> Value {
    let keep = |f| sound::list(f).into_iter().filter(|d| !d.is_cable()).collect::<Vec<_>>();
    json!({"t": "devices", "outs": keep(eRender), "mics": keep(eCapture), "cable": sound::cable(eCapture).map(|d| sound::prop(&d, &sound::NAME))})
}

impl Mixer {
    fn look(&mut self) {
        let Ok(e) = sound::devices() else { return };
        let id = sound::default_id(&e, eRender);
        if self.master.as_ref().map(|m| &m.id) != Some(&id) {
            self.dev = sound::open(&id).ok();
            self.master = self.dev.as_ref().and_then(|d| sound::Master::open(d).ok());
        }
        self.list = self.dev.as_ref().map(sound::sessions).unwrap_or_default();
    }

    fn snapshot(&mut self) -> Value {
        for s in &self.list {
            if !self.names.contains_key(&s.key) {
                let v = if s.path.is_empty() { ("Windows".into(), None) } else { (sound::app_name(&s.path), icon::png_of(&s.path)) };
                self.names.insert(s.key.clone(), v);
            }
            if !self.order.contains(&s.key) {
                self.order.push(s.key.clone());
            }
        }
        let apps: Vec<Value> = self.order.iter().filter_map(|k| {
            let mut mine = self.list.iter().filter(|s| s.key == *k).peekable();
            let first = mine.peek()?;
            let (v, m) = unsafe { (first.vol.GetMasterVolume().unwrap_or(1.0), first.vol.GetMute().is_ok_and(|b| b.as_bool())) };
            let (name, pic) = &self.names[k];
            let pic = if self.sent.contains(k) { None } else { pic.as_ref() };
            Some(json!({"key": k, "name": name, "icon": pic, "v": (v * 100.0).round(), "m": m, "on": mine.any(|s| s.playing)}))
        }).collect();
        self.sent.extend(self.order.iter().cloned());
        let (v, m) = self.master.as_ref().map(|m| m.get()).unwrap_or((0.0, false));
        json!({"t": "apps", "dev": self.master.as_ref().map(|m| &m.id), "v": (v * 100.0).round(), "m": m, "apps": apps})
    }

    fn levels(&self) -> Value {
        let mut l: HashMap<&str, f32> = HashMap::new();
        for s in self.list.iter().filter(|s| s.playing) {
            let p = unsafe { s.meter.GetPeakValue().unwrap_or(0.0) * s.vol.GetMasterVolume().unwrap_or(1.0) };
            let e = l.entry(&s.key).or_default();
            *e = e.max(p);
        }
        let l: HashMap<&str, i32> = l.into_iter().map(|(k, v)| (k, (v.powf(0.6) * 100.0) as i32)).collect();
        json!({"t": "lv", "l": l, "main": self.master.as_ref().map(|m| (unsafe { m.meter.GetPeakValue().unwrap_or(0.0) }.powf(0.6) * 100.0) as i32)})
    }
}

fn run(rx: Receiver<Do>, tell: impl Fn(Value)) {
    sound::com();
    let mut m = Mixer { dev: None, master: None, list: vec![], names: HashMap::new(), order: vec![], seen: vec![], sent: HashSet::new(), said: Value::Null };
    let mut watch = false;
    let mut last = Instant::now();
    let mut hands = Instant::now() - Duration::from_secs(9);
    let mut quiet = false;
    loop {
        let job = if watch {
            match rx.recv_timeout(Duration::from_millis(40)) {
                Ok(j) => Some(j),
                Err(RecvTimeoutError::Timeout) => None,
                Err(_) => return,
            }
        } else {
            match rx.recv() {
                Ok(j) => Some(j),
                Err(_) => return,
            }
        };
        match job {
            Some(Do::Watch(on)) => {
                watch = on;
                if on {
                    m.sent.clear();
                    m.look();
                    let s = m.snapshot();
                    tell(s);
                    last = Instant::now();
                } else {
                    // Let go of everything while hidden.
                    m.list.clear();
                    m.dev = None;
                    m.master = None;
                }
            }
            Some(Do::App(key, v, mute)) => {
                if m.list.is_empty() {
                    m.look();
                }
                for s in m.list.iter().filter(|s| s.key == key) {
                    unsafe {
                        let _ = s.vol.SetMasterVolume((v / 100.0).clamp(0.0, 1.0), std::ptr::null());
                        let _ = s.vol.SetMute(mute, std::ptr::null());
                    }
                }
                hands = Instant::now();
            }
            Some(Do::Master(v, mute)) => {
                if m.master.is_none() {
                    m.look();
                }
                if let Some(x) = &m.master {
                    x.set(v / 100.0, mute);
                }
                hands = Instant::now();
            }
            Some(Do::Play(id, v)) => {
                if let (Some(v), Ok(x)) = (v, sound::open(&id).and_then(|d| sound::Master::open(&d))) {
                    x.set(v / 100.0, false);
                }
                sound::set_default(&id);
                m.look();
                if watch {
                    let s = m.snapshot();
                    tell(s);
                }
            }
            Some(Do::Devices) => tell(devices_json()),
            None => {
                let l = m.levels();
                // (nothing playing: say so once, then keep still)
                let still = l["l"].as_object().is_none_or(|o| o.values().all(|v| v == 0));
                if !(still && quiet) {
                    tell(l);
                }
                quiet = still;
                // Look for new apps every second, but never pull a slider out of somebody's hand.
                if last.elapsed() > Duration::from_millis(1000) && hands.elapsed() > Duration::from_millis(700) {
                    last = Instant::now();
                    m.look();
                    let s = m.snapshot();
                    if s != m.said {
                        m.said = s.clone();
                        tell(s);
                    }
                    let d: Vec<_> = sound::list(eRender).into_iter().chain(sound::list(eCapture)).collect();
                    if d != m.seen {
                        m.seen = d;
                        tell(devices_json());
                    }
                }
            }
        }
    }
}
