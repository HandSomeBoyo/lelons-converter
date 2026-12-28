//! The voice, live: mic in, the sound chain, and out to VB-CABLE (what Discord and OBS hear) and, when you want to
//! hear yourself, to your headphones. Sleeps completely (mic off) when nobody listens to the VaultAudio Mic.

use super::sound::{self, Res};
use crate::dsp::{basic, find, Chain, Clean, Fx, Point, Voice, BLOCK, SR};
use rustfft::{num_complex::Complex, FftPlanner};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering::Relaxed};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};
use windows::core::{w, HRESULT};
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::{CoTaskMemFree, CLSCTX_ALL};
use windows::Win32::System::Threading::{AvRevertMmThreadCharacteristics, AvSetMmThreadCharacteristicsW, CreateEventW, WaitForSingleObject};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Config {
    pub voice: Voice,
    /// The effect everybody hears.
    pub fx: Option<Fx>,
    /// The effect only you hear, to try it out.
    pub me: Option<Fx>,
    pub muted: bool,
    pub hear: bool,
    /// "" is the one Windows uses.
    pub mic: String,
    /// Where you hear yourself and the tests. "" is the one Windows uses.
    pub out: String,
    pub delay: String,
}

impl Default for Config {
    fn default() -> Self {
        Config { voice: Voice::default(), fx: None, me: None, muted: false, hear: false, mic: String::new(), out: String::new(), delay: "Normal".into() }
    }
}

pub enum Do {
    Set(Box<Config>),
    /// "" nothing, "wave" how loud you are, "eq" also the pitch picture.
    Watch(String),
    /// Records 3 seconds and plays them back.
    Test,
    /// A short sound on this device ("" is the usual one). True: left, right, both.
    Beep(String, bool),
    /// Find my voice: "quiet", "read", "end" (gives the result), "stop".
    Find(String),
    /// Plays what was read out loud, as it was or with the new sound.
    Replay(Option<(Vec<Point>, Clean)>),
    Wake,
}

/// Numbers for the checks: how much was done, what went wrong.
#[derive(Default)]
pub struct Stats {
    pub blocks: AtomicU64,
    pub busy_us: AtomicU64,
    pub worst_us: AtomicU32,
    pub gaps: AtomicU32,
    pub skips: AtomicU32,
    pub running: AtomicU32,
}

pub struct Handle {
    pub tx: Sender<Do>,
    pub stats: Arc<Stats>,
}

pub fn start(tell: impl Fn(Value) + Send + 'static) -> Handle {
    let (tx, rx) = channel();
    let stats = Arc::new(Stats::default());
    let s = stats.clone();
    std::thread::Builder::new().name("voice".into()).spawn(move || {
        sound::com();
        Engine::new(rx, Box::new(tell), s).run()
    }).unwrap();
    Handle { tx, stats }
}

/// 32-bit float, 48 kHz. Windows converts from whatever the device uses.
fn format(ch: u16) -> WAVEFORMATEX {
    WAVEFORMATEX { wFormatTag: 3, nChannels: ch, nSamplesPerSec: SR as u32, nAvgBytesPerSec: SR as u32 * 4 * ch as u32, nBlockAlign: 4 * ch, wBitsPerSample: 32, cbSize: 0 }
}
const CONVERT: u32 = 0x8000_0000 | 0x0800_0000; // AUTOCONVERTPCM | SRC_DEFAULT_QUALITY
const EVENTS: u32 = 0x0004_0000;

pub struct Mic {
    id: String,
    client: IAudioClient,
    cap: IAudioCaptureClient,
    ready: HANDLE,
    ch: usize,
}

impl Mic {
    pub fn open(d: &IMMDevice) -> Res<Self> {
        unsafe {
            let client: IAudioClient = d.Activate(CLSCTX_ALL, None)?;
            let mix = client.GetMixFormat()?;
            let ch = if (*mix).nChannels >= 2 { 2 } else { 1 };
            CoTaskMemFree(Some(mix as _));
            client.Initialize(AUDCLNT_SHAREMODE_SHARED, EVENTS | CONVERT, 1_000_000, 0, &format(ch), None)?;
            let ready = CreateEventW(None, false, false, None)?;
            client.SetEventHandle(ready)?;
            let cap = client.GetService()?;
            client.Start()?;
            Ok(Mic { id: sound::id_of(d), client, cap, ready, ch: ch as usize })
        }
    }

    pub fn read(&self, into: &mut Vec<f32>) -> Res<()> {
        unsafe {
            while self.cap.GetNextPacketSize()? > 0 {
                let (mut p, mut n, mut flags) = (std::ptr::null_mut(), 0, 0);
                self.cap.GetBuffer(&mut p, &mut n, &mut flags, None, None)?;
                if flags & 2 != 0 || p.is_null() {
                    into.resize(into.len() + n as usize, 0.0); // (AUDCLNT_BUFFERFLAGS_SILENT)
                } else {
                    let s = std::slice::from_raw_parts(p as *const f32, n as usize * self.ch);
                    if self.ch == 1 {
                        into.extend_from_slice(s);
                    } else {
                        // Many mics only use one of the two sides: then take that one, or you'd be half as loud.
                        let (l, r) = s.chunks_exact(2).fold((0f32, 0f32), |a, f| (a.0 + f[0].abs(), a.1 + f[1].abs()));
                        let (a, b) = if r < l * 0.02 { (1.0, 0.0) } else if l < r * 0.02 { (0.0, 1.0) } else { (0.5, 0.5) };
                        into.extend(s.chunks_exact(2).map(|f| f[0] * a + f[1] * b));
                    }
                }
                self.cap.ReleaseBuffer(n)?;
            }
        }
        Ok(())
    }
}

impl Drop for Mic {
    fn drop(&mut self) {
        unsafe {
            let _ = self.client.Stop();
            let _ = CloseHandle(self.ready);
        }
    }
}

/// A device we play on. The mic and this device each have their own clock, so the sound is stretched by a hair
/// (never more than 0.4 %, you can't hear it) to keep the same small amount waiting.
pub struct Out {
    id: String,
    pub client: IAudioClient,
    render: IAudioRenderClient,
    pub size: u32,
    keep: f32,
    fill: f32,
    at: f32,
    last: [f32; 3],
    fresh: bool,
}

impl Out {
    pub fn open(d: &IMMDevice, keep_ms: f32) -> Res<Self> {
        unsafe {
            let client: IAudioClient = d.Activate(CLSCTX_ALL, None)?;
            client.Initialize(AUDCLNT_SHAREMODE_SHARED, CONVERT, 2_500_000, 0, &format(2), None)?;
            let keep = keep_ms * SR / 1000.0;
            Ok(Out { id: sound::id_of(d), size: client.GetBufferSize()?, render: client.GetService()?, client, keep, fill: keep, at: 0.0, last: [0.0; 3], fresh: true })
        }
    }

    pub fn write(&self, n: u32, mut f: impl FnMut(usize) -> [f32; 2]) -> Res<()> {
        unsafe {
            let n = n.min(self.size - self.client.GetCurrentPadding()?);
            if n > 0 {
                let p = self.render.GetBuffer(n)? as *mut [f32; 2];
                for i in 0..n as usize {
                    *p.add(i) = f(i);
                }
                self.render.ReleaseBuffer(n, 0)?;
            }
        }
        Ok(())
    }

    pub fn push(&mut self, x: &[f32], st: &Stats) -> Res<()> {
        let wait = unsafe { self.client.GetCurrentPadding()? } as f32;
        if self.fresh || wait < 1.0 {
            if !self.fresh {
                st.gaps.fetch_add(1, Relaxed);
            }
            self.write(self.keep as u32, |_| [0.0; 2])?;
            if self.fresh {
                unsafe { self.client.Start()? };
            }
            self.fresh = false;
            self.fill = self.keep;
        } else if wait > self.keep + 0.045 * SR {
            // Way behind (the PC was stuck for a moment): skip this bit to catch up.
            st.skips.fetch_add(1, Relaxed);
            return Ok(());
        } else {
            self.fill += (wait - self.fill) * 0.01;
            if self.fill > self.keep + 0.012 * SR && x.iter().all(|s| s.abs() < 0.001) {
                // A pause between words is the moment to catch up, nobody hears it.
                self.fill -= x.len() as f32;
                return Ok(());
            }
        }
        let step = 1.0 + ((self.fill - self.keep) / self.keep * 0.004).clamp(-0.004, 0.004);
        let mut out = Vec::with_capacity(x.len() + 8);
        for &s in x {
            let [a, b, c] = self.last;
            while self.at < 1.0 {
                // (a smooth line through four samples)
                let t = self.at;
                let k1 = 0.5 * (c - a);
                let k2 = a - 2.5 * b + 2.0 * c - 0.5 * s;
                let k3 = 0.5 * (s - a) + 1.5 * (b - c);
                out.push(((k3 * t + k2) * t + k1) * t + b);
                self.at += step;
            }
            self.at -= 1.0;
            self.last = [b, c, s];
        }
        self.write(out.len() as u32, |i| [out[i]; 2])
    }
}

impl Drop for Out {
    fn drop(&mut self) {
        unsafe {
            let _ = self.client.Stop();
        }
    }
}

#[derive(PartialEq)]
enum Tape {
    Off,
    Test(usize),
    Quiet,
    Read,
}

struct Engine {
    rx: Receiver<Do>,
    tell: Box<dyn Fn(Value) + Send>,
    st: Arc<Stats>,
    cfg: Config,
    watch: String,
    tape: Tape,
    rec: Vec<f32>,
    quiet: Vec<f32>,
    said: Vec<f32>,
    /// What's waiting to be played to you (left and right).
    play: Vec<[f32; 2]>,
    play_at: usize,
    play_on: String,
    testing: bool,
}

const SILENT: HRESULT = HRESULT(1); // (not an error: stop because nobody listens)

impl Engine {
    fn new(rx: Receiver<Do>, tell: Box<dyn Fn(Value) + Send>, st: Arc<Stats>) -> Self {
        Engine { rx, tell, st, cfg: Config::default(), watch: String::new(), tape: Tape::Off, rec: vec![], quiet: vec![], said: vec![], play: vec![], play_at: 0,
                 play_on: String::new(), testing: false }
    }

    fn playing(&self) -> bool {
        self.play_at < self.play.len()
    }

    /// Something of our own needs the mic.
    fn wanted(&self) -> bool {
        self.cfg.hear || self.cfg.me.is_some() || !self.watch.is_empty() || self.tape != Tape::Off
    }

    /// False: the app is closing.
    fn listen(&mut self, wait: Option<Duration>) -> bool {
        let mut first = wait;
        loop {
            let m = match first.take() {
                Some(d) => match self.rx.recv_timeout(d) {
                    Ok(m) => m,
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout) => return true,
                    Err(_) => return false,
                },
                None => match self.rx.try_recv() {
                    Ok(m) => m,
                    Err(std::sync::mpsc::TryRecvError::Empty) => return true,
                    Err(_) => return false,
                },
            };
            match m {
                Do::Set(c) => self.cfg = *c,
                Do::Watch(w) => self.watch = w,
                Do::Test => {
                    self.rec.clear();
                    self.play.clear();
                    self.tape = Tape::Test(0);
                    (self.tell)(json!({"t": "test", "s": "rec"}));
                }
                Do::Beep(on, sides) => {
                    self.play_on = on;
                    self.put(beep(sides));
                }
                Do::Find(s) => match s.as_str() {
                    "quiet" => {
                        self.quiet.clear();
                        self.play.clear();
                        self.tape = Tape::Quiet;
                    }
                    "read" => {
                        self.said.clear();
                        self.tape = Tape::Read;
                    }
                    "end" => {
                        self.tape = Tape::Off;
                        (self.tell)(json!({"t": "found", "r": find::find(&self.quiet, &self.said)}));
                    }
                    _ => {
                        self.tape = Tape::Off;
                        self.play.clear();
                    }
                },
                Do::Replay(how) => {
                    let mut c = Chain::new();
                    let mut v = Voice::default();
                    if let Some((eq, clean)) = how {
                        v.eq = eq;
                        v.clean = clean;
                    }
                    c.set(v);
                    let mut out = Vec::with_capacity(self.said.len());
                    for b in self.said.chunks_exact(BLOCK) {
                        let mut k: [f32; BLOCK] = b.try_into().unwrap();
                        c.process(&mut k);
                        out.extend(k.map(|s| [s; 2]));
                    }
                    self.play_on.clear();
                    self.put(out);
                }
                Do::Wake => {}
            }
        }
    }

    fn put(&mut self, x: Vec<[f32; 2]>) {
        self.play = x;
        self.play_at = 0;
    }

    fn run(&mut self) {
        let mut told = String::new();
        let mut asked = Instant::now() - Duration::from_secs(9);
        let mut used = false;
        loop {
            if !self.listen(Some(Duration::from_millis(if self.playing() { 5 } else { 400 }))) {
                return;
            }
            if asked.elapsed() > Duration::from_millis(350) {
                asked = Instant::now();
                used = sound::cable(eCapture).is_some_and(|d| sound::in_use(&d));
            }
            if !(used || self.wanted()) {
                if self.playing() && self.just_play().is_err() {
                    self.play.clear();
                }
                self.st.running.store(0, Relaxed);
                continue;
            }
            let blocked;
            let r = self.live();
            asked = Instant::now() - Duration::from_secs(9);
            let why = match r {
                Ok(()) => return,
                Err(e) if e.code() == SILENT => continue,
                Err(e) => {
                    blocked = e.code().0 as u32 == 0x8007_0005; // (Windows' own privacy switch for the mic is off)
                    e.to_string()
                }
            };
            // The mic was pulled out, or another app keeps it for itself: say so once and try again.
            if why != told {
                (self.tell)(json!({"t": "mic", "ok": false, "why": why, "blocked": blocked}));
                told = why;
            }
            std::thread::sleep(Duration::from_millis(600));
        }
    }

    fn output(&self) -> Res<IMMDevice> {
        let want = if self.play_on.is_empty() { &self.cfg.out } else { &self.play_on };
        if !want.is_empty() {
            if let Ok(d) = sound::open(want) {
                return Ok(d);
            }
        }
        unsafe { sound::devices()?.GetDefaultAudioEndpoint(eRender, eConsole) }
    }

    /// Only a test sound, the mic stays off.
    fn just_play(&mut self) -> Res<()> {
        let o = Out::open(&self.output()?, 30.0)?;
        unsafe { o.client.Start()? };
        while self.playing() {
            let left = &self.play[self.play_at..];
            let free = o.size - unsafe { o.client.GetCurrentPadding()? };
            let n = left.len().min(free as usize);
            o.write(n as u32, |i| left[i])?;
            self.play_at += n;
            if !self.listen(Some(Duration::from_millis(20))) {
                return Ok(());
            }
        }
        std::thread::sleep(Duration::from_millis(280));
        Ok(())
    }

    fn pick_mic(&self) -> Res<IMMDevice> {
        if !self.cfg.mic.is_empty() {
            if let Ok(d) = sound::open(&self.cfg.mic) {
                if unsafe { d.GetState()? } == DEVICE_STATE_ACTIVE {
                    return Ok(d);
                }
            }
        }
        // Never listen to our own cable: that would go round and round.
        let e = sound::devices()?;
        let all = sound::list(eCapture);
        let d = all.iter().filter(|d| !d.is_cable()).max_by_key(|d| d.default);
        match d {
            Some(d) => sound::open(&d.id),
            None => unsafe { e.GetDefaultAudioEndpoint(eCapture, eConsole) },
        }
    }

    fn live(&mut self) -> Res<()> {
        let mic = Mic::open(&self.pick_mic()?)?;
        let mut task = 0;
        let fast = unsafe { AvSetMmThreadCharacteristicsW(w!("Pro Audio"), &mut task) };
        let r = self.pump(&mic);
        if let Ok(h) = fast {
            unsafe {
                let _ = AvRevertMmThreadCharacteristics(h);
            }
        }
        r
    }

    fn pump(&mut self, mic: &Mic) -> Res<()> {
        let keep = match self.cfg.delay.as_str() {
            "Low" => 12.0,
            "Safe" => 45.0,
            _ => 22.0,
        };
        let mut set = self.cfg.clone();
        let mut main = Chain::new();
        main.set(voice(&set, &set.fx));
        let mut mine = set.me.as_ref().map(|_| {
            let mut c = Chain::new();
            c.set(voice(&set, &set.me));
            c
        });
        let line = sound::cable(eCapture);
        let mut cable = sound::cable(eRender).and_then(|d| Out::open(&d, keep).ok());
        (self.tell)(json!({"t": "mic", "ok": true, "id": mic.id, "cable": cable.is_some()}));
        self.st.running.store(1, Relaxed);
        let mut ear: Option<Out> = None;
        let mut inbox: Vec<f32> = Vec::with_capacity(4800);
        let mut checked = Instant::now();
        let mut idle = Instant::now();
        let mut heard = Instant::now();
        let mut fresh = true;
        let mut noted = Instant::now();
        let log = std::env::var_os("VAULTAUDIO_LOG");
        let mut levels: Vec<[f32; 2]> = vec![];
        let mut look = Look::new();
        loop {
            if !self.listen(None) {
                return Ok(());
            }
            if self.cfg != set {
                if self.cfg.mic != set.mic || self.cfg.delay != set.delay {
                    return Err(windows::core::Error::from_hresult(SILENT));
                }
                if self.cfg.out != set.out {
                    ear = None;
                }
                set = self.cfg.clone();
                main.set(voice(&set, &set.fx));
                match (&set.me, &mut mine) {
                    (None, m) => *m = None,
                    (Some(_), Some(m)) => m.set(voice(&set, &set.me)),
                    (Some(_), m) => m.insert(Chain::new()).set(voice(&set, &set.me)),
                }
            }
            if checked.elapsed() > Duration::from_millis(1000) {
                checked = Instant::now();
                if self.wanted() || self.playing() || line.as_ref().is_some_and(sound::in_use) {
                    idle = Instant::now();
                } else if idle.elapsed() > Duration::from_secs(4) {
                    return Err(windows::core::Error::from_hresult(SILENT));
                }
            }
            unsafe { WaitForSingleObject(mic.ready, 100) };
            mic.read(&mut inbox)?;
            // Sound that piled up while things were starting (or the PC was stuck) would stay behind as extra delay.
            let most = if fresh { BLOCK } else { (keep * SR / 1000.0) as usize + BLOCK };
            if inbox.len() > most {
                inbox.drain(..inbox.len() - BLOCK);
                self.st.skips.fetch_add(1, Relaxed);
            }
            if inbox.is_empty() {
                if heard.elapsed() > Duration::from_secs(3) {
                    return Err(windows::core::Error::new(HRESULT(-1), "The mic went quiet"));
                }
                continue;
            }
            heard = Instant::now();
            fresh = false;
            let whole = inbox.len() / BLOCK * BLOCK;
            for i in (0..whole).step_by(BLOCK) {
                let t = Instant::now();
                let raw: [f32; BLOCK] = inbox[i..i + BLOCK].try_into().unwrap();
                match self.tape {
                    Tape::Quiet => self.quiet.extend(raw),
                    Tape::Read if self.said.len() < 48000 * 30 => self.said.extend(raw),
                    _ => {}
                }
                let mut out = raw;
                main.process(&mut out);
                let me = mine.as_mut().map(|m| {
                    let mut o = raw;
                    m.process(&mut o);
                    o
                });
                if let Tape::Test(n) = &mut self.tape {
                    *n += 1;
                    let done = *n >= 300;
                    self.rec.extend(me.unwrap_or(out));
                    if done {
                        self.tape = Tape::Off;
                        self.testing = true;
                        self.play_on.clear();
                        let x = self.rec.drain(..).map(|s| [s; 2]).collect();
                        self.put(x);
                        (self.tell)(json!({"t": "test", "s": "play"}));
                    }
                }
                if !self.watch.is_empty() {
                    levels.push([basic::rms(&raw), if set.muted { 0.0 } else { basic::rms(&out) }]);
                    if self.watch == "eq" {
                        look.push(me.as_ref().unwrap_or(&out));
                    }
                }
                if let Some(c) = &mut cable {
                    let send = if set.muted { [0.0; BLOCK] } else { out };
                    if c.push(&send, &self.st).is_err() {
                        return Err(windows::core::Error::from_hresult(SILENT)); // (the cable was removed or changed: start over)
                    }
                }
                // Your own ears: hear myself, "only I hear it", or something being played back.
                if self.playing() || set.hear || set.me.is_some() {
                    if ear.is_none() || (!self.play_on.is_empty() && ear.as_ref().is_some_and(|e| e.id != self.play_on)) {
                        ear = self.output().ok().and_then(|d| Out::open(&d, keep).ok());
                    }
                    let mut x = [0.0; BLOCK];
                    if self.playing() {
                        for s in x.iter_mut() {
                            *s = self.play.get(self.play_at).map_or(0.0, |s| (s[0] + s[1]) * 0.5);
                            self.play_at += 1;
                        }
                        if !self.playing() {
                            self.play.clear();
                            self.play_on.clear();
                            if std::mem::take(&mut self.testing) {
                                (self.tell)(json!({"t": "test", "s": "done"}));
                            }
                        }
                    } else {
                        x = me.unwrap_or(out);
                    }
                    if ear.as_mut().is_some_and(|e| e.push(&x, &self.st).is_err()) {
                        ear = None;
                    }
                } else {
                    ear = None;
                }
                let us = t.elapsed().as_micros() as u32;
                self.st.blocks.fetch_add(1, Relaxed);
                self.st.busy_us.fetch_add(us as u64, Relaxed);
                self.st.worst_us.fetch_max(us, Relaxed);
            }
            inbox.drain(..whole);
            if let (Some(f), true) = (&log, noted.elapsed() > Duration::from_secs(2)) {
                noted = Instant::now();
                note(f, &format!("waiting {:.1} ms (wanted {keep}), gaps {}, skips {}, slowest block {} us", cable.as_ref().map_or(0.0, |c| c.fill / SR * 1000.0),
                                 self.st.gaps.load(Relaxed), self.st.skips.load(Relaxed), self.st.worst_us.load(Relaxed)));
            }
            if levels.len() >= 4 {
                let n = |v: f32| ((basic::to_db(v) + 60.0) / 54.0 * 100.0).clamp(0.0, 100.0) as i32;
                let l: Vec<[i32; 2]> = levels.drain(..).map(|l| [n(l[0]), n(l[1])]).collect();
                let mut m = json!({"t": "wave", "l": l});
                if self.watch == "eq" {
                    m["s"] = json!(look.see());
                }
                (self.tell)(m);
            }
        }
    }
}

/// Only for the checks.
fn note(to: &std::ffi::OsStr, s: &str) {
    use std::io::Write;
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(to) {
        let _ = writeln!(f, "{s}");
    }
}

fn voice(c: &Config, fx: &Option<Fx>) -> Voice {
    Voice { fx: fx.clone(), ..c.voice.clone() }
}

/// A soft two-note sound: left, right and both, or just once.
fn beep(sides: bool) -> Vec<[f32; 2]> {
    let one = |l: f32, r: f32| {
        (0..(SR * 0.6) as usize).map(move |i| {
            let t = i as f32 / SR;
            let hz = if t < 0.16 { 523.25 } else { 783.99 };
            let u = if t < 0.16 { t } else { t - 0.16 };
            let s = (2.0 * std::f32::consts::PI * hz * t).sin() * 0.22 * (u * 200.0).min(1.0) * (-u * 9.0).exp();
            [s * l, s * r]
        })
    };
    if sides {
        let gap = || std::iter::repeat_n([0f32; 2], (SR * 0.6) as usize);
        one(1.0, 0.0).chain(gap()).chain(one(0.0, 1.0)).chain(gap()).chain(one(1.0, 1.0)).collect()
    } else {
        one(1.0, 1.0).collect()
    }
}

/// The moving picture behind the EQ: how much of each pitch is in your voice right now.
struct Look {
    x: Vec<f32>,
    fft: Arc<dyn rustfft::Fft<f32>>,
}

impl Look {
    fn new() -> Self {
        Look { x: vec![0.0; 2048], fft: FftPlanner::new().plan_fft_forward(2048) }
    }
    fn push(&mut self, b: &[f32]) {
        self.x.copy_within(b.len().., 0);
        let n = self.x.len();
        self.x[n - b.len()..].copy_from_slice(b);
    }
    /// 72 steps from 20 Hz to 20 kHz, 0 to 100.
    fn see(&self) -> Vec<i32> {
        let mut c: Vec<Complex<f32>> = self.x.iter().enumerate().map(|(i, s)| Complex::new(s * (0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / 2048.0).cos()), 0.0)).collect();
        self.fft.process(&mut c);
        (0..72).map(|i| {
            let f = |k: f32| 20.0 * 1000f32.powf(k / 71.0) / SR * 2048.0;
            let (a, b) = (f(i as f32 - 0.5), f(i as f32 + 0.5));
            let p = if b - a < 1.5 {
                let m = f(i as f32).max(0.5);
                let k = m.floor() as usize;
                c[k].norm() * (1.0 - m.fract()) + c[k + 1].norm() * m.fract()
            } else {
                c[a as usize..=(b as usize).min(1023)].iter().map(|c| c.norm()).fold(0.0, f32::max)
            };
            // (voices get weaker towards the top: lift it, or the right half of the picture would be empty)
            let db = basic::to_db(p / 512.0) + (i as f32 / 71.0 - 0.4) * 24.0;
            ((db + 70.0) / 60.0 * 100.0).clamp(0.0, 95.0) as i32
        }).collect()
    }
}
