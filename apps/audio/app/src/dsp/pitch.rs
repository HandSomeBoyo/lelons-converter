//! Pitch: finds the note you're on, and moves the voice up or down without making it faster or slower.
//! The voice is cut into short pieces, one per swing of the vocal cords, and put back closer together or further
//! apart. The throat size (what makes a child sound like a child) is changed by playing each piece faster or slower.

use super::basic::{Block, Delay};
use super::{BLOCK, SR};
use std::collections::VecDeque;
use std::f32::consts::PI;

const LATE: i64 = 1536; // samples behind the mic: 32 ms
const SHORT: usize = 4; // the note is looked for at 12 kHz
const LOOK: usize = 480; // 40 ms at 12 kHz
const RING: usize = 1 << 14;

#[derive(Clone, Copy, Debug)]
pub struct Mark {
    pub at: i64,
    pub period: f32,
    pub voiced: bool,
}

pub struct Listener {
    small: Vec<f32>,
    avg: f32,
    n: usize,
    pub sound: Delay,
    pub now: i64,
    pub marks: VecDeque<Mark>,
    period: f32,
    voiced: bool,
}

impl Default for Listener {
    fn default() -> Self {
        Self::new()
    }
}

impl Listener {
    pub fn new() -> Self {
        Listener { small: vec![0.0; LOOK + 200], avg: 0.0, n: 0, sound: Delay::new(RING), now: 0, marks: VecDeque::from([Mark { at: 0, period: 240.0, voiced: false }]),
                   period: 240.0, voiced: false }
    }

    /// The note right now in Hz, when there is one.
    pub fn note(&self) -> Option<f32> {
        self.voiced.then(|| SR / self.period)
    }

    #[inline]
    fn at(&self, t: i64) -> f32 {
        let back = self.now - 1 - t;
        if back < 0 {
            0.0
        } else {
            self.sound.get(back as usize)
        }
    }

    pub fn hear(&mut self, x: &Block) {
        let mut fresh = Vec::with_capacity(BLOCK / SHORT);
        for &s in x {
            self.sound.push(s);
            self.avg += s;
            self.n += 1;
            if self.n == SHORT {
                fresh.push(self.avg / SHORT as f32);
                self.avg = 0.0;
                self.n = 0;
            }
        }
        self.now += BLOCK as i64;
        let k = fresh.len();
        self.small.copy_within(k.., 0);
        let end = self.small.len();
        self.small[end - k..].copy_from_slice(&fresh);
        self.find();
        loop {
            let last = *self.marks.back().unwrap();
            let step = self.period;
            let mut at = last.at + step.round() as i64;
            if at + step as i64 + 160 > self.now {
                break;
            }
            if self.voiced && last.voiced {
                at = self.line_up(last.at, at, step);
            }
            self.marks.push_back(Mark { at, period: step, voiced: self.voiced });
            while self.marks.front().is_some_and(|m| m.at < self.now - RING as i64 / 2) && self.marks.len() > 2 {
                self.marks.pop_front();
            }
        }
    }

    /// Moves the next cut a little, so it falls on the same spot of the swing as the one before.
    fn line_up(&self, a: i64, b: i64, period: f32) -> i64 {
        let reach = (period * 0.12) as i64;
        let half = (period * 0.5) as i64;
        let (mut best, mut to) = (f32::MIN, b);
        for d in (-reach..=reach).step_by(2) {
            let mut c = 0.0;
            let mut i = -half;
            while i < half {
                c += self.at(a + i) * self.at(b + d + i);
                i += 4;
            }
            c -= d.abs() as f32 * 1e-7;
            if c > best {
                (best, to) = (c, b + d);
            }
        }
        to
    }

    /// YIN: the shift where the sound looks most like itself.
    fn find(&mut self) {
        let x = &self.small;
        let rate = SR / SHORT as f32;
        let (lo, hi) = ((rate / 520.0) as usize, (rate / 68.0) as usize);
        let w = x.len() - hi - 1;
        let power: f32 = x.iter().map(|s| s * s).sum::<f32>() / x.len() as f32;
        if power < 1e-7 {
            self.voiced = false;
            self.period = 240.0;
            return;
        }
        let mut d = [1f32; 200];
        let mut sum = 0.0;
        for t in 1..=hi {
            let mut s = 0.0;
            for i in 0..w {
                let e = x[i] - x[i + t];
                s += e * e;
            }
            sum += s;
            d[t] = s * t as f32 / sum.max(1e-12);
        }
        let mut t = lo.max(2);
        let mut best = (f32::MAX, 0);
        while t < hi {
            if d[t] < 0.14 {
                while t + 1 < hi && d[t + 1] < d[t] {
                    t += 1;
                }
                best = (d[t], t);
                break;
            }
            if d[t] < best.0 {
                best = (d[t], t);
            }
            t += 1;
        }
        let (v, t) = best;
        if v < if self.voiced { 0.35 } else { 0.22 } && t > 1 {
            let (a, b, c) = (d[t - 1], d[t], d[(t + 1).min(hi)]);
            let m = a + c - 2.0 * b;
            let fine = if m.abs() > 1e-9 { ((a - c) / (2.0 * m)).clamp(-0.5, 0.5) } else { 0.0 };
            let p = (t as f32 + fine) * SHORT as f32;
            // (a sudden small step is a real note; smooth only the shaking of the measurement)
            self.period = if self.voiced && (p / self.period - 1.0).abs() < 0.03 { self.period * 0.4 + p * 0.6 } else { p };
            self.voiced = true;
        } else {
            self.voiced = false;
            self.period = 240.0;
        }
    }
}

/// One voice made from what the Listener heard. Several can share one Listener (choir, harmony).
pub struct Voice {
    next: f64,
    ola: Vec<f32>,
    pub ratio: f32,
    pub throat: f32,
}

impl Default for Voice {
    fn default() -> Self {
        Self::new()
    }
}

impl Voice {
    pub fn new() -> Self {
        Voice { next: 0.0, ola: vec![0.0; RING], ratio: 1.0, throat: 1.0 }
    }

    pub fn speak(&mut self, l: &Listener, out: &mut Block) {
        let from = l.now - LATE - BLOCK as i64;
        let to = l.now - LATE;
        if self.next < (from - 1200) as f64 {
            self.next = from as f64;
        }
        let throat = self.throat.clamp(0.5, 1.9);
        loop {
            let Some(m) = l.marks.iter().min_by_key(|m| (m.at - self.next as i64).abs()) else { break };
            let ratio = if m.voiced { self.ratio.clamp(0.35, 3.2) } else { 1.0 };
            let step = m.period / ratio;
            // (long pieces for a low voice, or there would be holes between them)
            let half = m.period.max(step * 0.75).min(600.0);
            if self.next - half as f64 > to as f64 {
                break;
            }
            let h = half as i64;
            let c = self.next.round() as i64;
            let loud = (step / half).min(1.3);
            for i in -h..=h {
                let w = 0.5 + 0.5 * (PI * i as f32 / half).cos();
                let p = i as f32 * throat;
                let f = p.floor();
                let k = p - f;
                let j = m.at + f as i64;
                let s = l.at(j) * (1.0 - k) + l.at(j + 1) * k;
                self.ola[((c + i) & (RING as i64 - 1)) as usize] += s * w * loud;
            }
            self.next += step as f64;
        }
        for (i, o) in out.iter_mut().enumerate() {
            let j = ((from + i as i64) & (RING as i64 - 1)) as usize;
            *o = self.ola[j];
            self.ola[j] = 0.0;
        }
    }
}

pub const KEYS: [&str; 12] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/// The nearest note (as a MIDI number) in a key.
pub fn nearest(note: f32, key: &str, scale: &str) -> f32 {
    let steps: &[i32] = match scale {
        "Minor" => &[0, 2, 3, 5, 7, 8, 10],
        "Major" => &[0, 2, 4, 5, 7, 9, 11],
        "Minor chord" => &[0, 3, 7],
        "Major chord" | "All notes chord" => &[0, 4, 7],
        _ => &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    };
    let k = KEYS.iter().position(|n| *n == key).unwrap_or(0) as i32;
    let mid = note.round() as i32;
    (mid - 7..=mid + 7).filter(|n| steps.contains(&(n - k).rem_euclid(12))).min_by(|a, b| (*a as f32 - note).abs().total_cmp(&(*b as f32 - note).abs())).unwrap_or(mid) as f32
}

pub fn midi(hz: f32) -> f32 {
    69.0 + 12.0 * (hz / 440.0).log2()
}

pub fn steps(n: f32) -> f32 {
    2f32.powf(n / 12.0)
}
