//! Small building blocks: filters, a limiter, delay lines, noise.

use super::{BLOCK, SR};
use std::f32::consts::PI;

pub fn db(v: f32) -> f32 {
    10f32.powf(v / 20.0)
}

pub fn to_db(v: f32) -> f32 {
    20.0 * v.max(1e-7).log10()
}

/// How far a one-pole smoother moves per sample to get there in about `ms`.
pub fn ease(ms: f32) -> f32 {
    1.0 - (-1.0 / (SR * ms / 1000.0).max(1.0)).exp()
}

/// The same filters as the page draws, so the curve is the true sound.
#[derive(Clone, Debug)]
pub struct Biquad {
    b: [f32; 3],
    a: [f32; 2],
    z: [f32; 2],
}

impl Default for Biquad {
    fn default() -> Self {
        Biquad { b: [1.0, 0.0, 0.0], a: [0.0, 0.0], z: [0.0, 0.0] }
    }
}

impl Biquad {
    pub fn make(t: &str, f: f32, g: f32, q: f32) -> Self {
        let mut b = Biquad::default();
        b.set(t, f, g, q);
        b
    }

    pub fn set(&mut self, t: &str, f: f32, g: f32, q: f32) {
        let f = if f.is_finite() { f.clamp(10.0, SR * 0.49) } else { 1000.0 };
        let q = if q.is_finite() { q.clamp(0.1, 30.0) } else { 0.71 };
        let g = if g.is_finite() { g.clamp(-40.0, 40.0) } else { 0.0 };
        let w = 2.0 * PI * f / SR;
        let (s, c) = w.sin_cos();
        let al = s / (2.0 * q);
        let a = 10f32.powf(g / 40.0);
        let r = 2.0 * a.sqrt() * al;
        let k = match t {
            "bell" => [1.0 + al * a, -2.0 * c, 1.0 - al * a, 1.0 + al / a, -2.0 * c, 1.0 - al / a],
            "notch" => [1.0, -2.0 * c, 1.0, 1.0 + al, -2.0 * c, 1.0 - al],
            "hp" => [(1.0 + c) / 2.0, -1.0 - c, (1.0 + c) / 2.0, 1.0 + al, -2.0 * c, 1.0 - al],
            "lp" => [(1.0 - c) / 2.0, 1.0 - c, (1.0 - c) / 2.0, 1.0 + al, -2.0 * c, 1.0 - al],
            "bp" => [al, 0.0, -al, 1.0 + al, -2.0 * c, 1.0 - al],
            "low" => [a * (a + 1.0 - (a - 1.0) * c + r), 2.0 * a * (a - 1.0 - (a + 1.0) * c), a * (a + 1.0 - (a - 1.0) * c - r),
                      a + 1.0 + (a - 1.0) * c + r, -2.0 * (a - 1.0 + (a + 1.0) * c), a + 1.0 + (a - 1.0) * c - r],
            "high" => [a * (a + 1.0 + (a - 1.0) * c + r), -2.0 * a * (a - 1.0 + (a + 1.0) * c), a * (a + 1.0 + (a - 1.0) * c - r),
                       a + 1.0 - (a - 1.0) * c + r, 2.0 * (a - 1.0 - (a + 1.0) * c), a + 1.0 - (a - 1.0) * c - r],
            _ => [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
        };
        self.b = [k[0] / k[3], k[1] / k[3], k[2] / k[3]];
        self.a = [k[4] / k[3], k[5] / k[3]];
    }

    #[inline]
    pub fn run(&mut self, x: f32) -> f32 {
        let y = self.b[0] * x + self.z[0];
        self.z[0] = self.b[1] * x - self.a[0] * y + self.z[1];
        self.z[1] = self.b[2] * x - self.a[1] * y;
        if self.z[0].abs() < 1e-20 {
            self.z[0] = 0.0; // (very tiny numbers make a processor slow)
        }
        y
    }
}

/// Sees 2 ms ahead, so loud sounds are turned down before they crackle.
pub struct Limiter {
    line: [f32; 96],
    at: usize,
    gain: f32,
    hold: usize,
}

impl Default for Limiter {
    fn default() -> Self {
        Self::new()
    }
}

impl Limiter {
    pub fn new() -> Self {
        Limiter { line: [0.0; 96], at: 0, gain: 1.0, hold: 0 }
    }

    pub fn process(&mut self, x: &mut [f32], top: f32) {
        for s in x.iter_mut() {
            let want = if s.abs() > top { top / s.abs() } else { 1.0 };
            if want < self.gain {
                self.gain += (want - self.gain) * 0.08;
                self.hold = 480;
            } else if self.hold > 0 {
                self.hold -= 1;
            } else {
                self.gain += (1.0 - self.gain) * 0.0002;
            }
            let out = self.line[self.at] * self.gain;
            self.line[self.at] = *s;
            self.at = (self.at + 1) % self.line.len();
            *s = out.clamp(-top, top);
        }
    }
}

pub struct Delay {
    buf: Vec<f32>,
    at: usize,
}

impl Delay {
    pub fn new(max: usize) -> Self {
        Delay { buf: vec![0.0; (max + 4).next_power_of_two()], at: 0 }
    }
    #[inline]
    pub fn push(&mut self, x: f32) {
        self.at = (self.at + 1) & (self.buf.len() - 1);
        self.buf[self.at] = if x.abs() < 1e-15 { 0.0 } else { x };
    }
    /// The sound from `n` samples ago (0 = the newest).
    #[inline]
    pub fn get(&self, n: usize) -> f32 {
        self.buf[(self.at + self.buf.len() - n.min(self.buf.len() - 1)) & (self.buf.len() - 1)]
    }
    #[inline]
    pub fn between(&self, n: f32) -> f32 {
        let i = n.max(0.0) as usize;
        let k = n.max(0.0) - i as f32;
        self.get(i) * (1.0 - k) + self.get(i + 1) * k
    }
}

/// A room: eight ringing combs and four diffusers (the classic Freeverb).
pub struct Room {
    comb: Vec<(Vec<f32>, usize, f32)>,
    pass: Vec<(Vec<f32>, usize)>,
    pre: Delay,
    wait: usize,
    ring: Vec<f32>,
    dark: f32,
}

impl Room {
    /// seconds: how long it rings. size, dark: 0 to 1. pre: ms before the first reflection.
    pub fn new(seconds: f32, size: f32, dark: f32, pre: f32) -> Self {
        let k = 0.45 + size * 1.1;
        let lens = [1214, 1293, 1390, 1476, 1548, 1623, 1695, 1760];
        let comb: Vec<_> = lens.iter().map(|&n| (vec![0.0; ((n as f32 * k) as usize).max(64)], 0, 0.0)).collect();
        let ring = comb.iter().map(|c| 0.001f32.powf(c.0.len() as f32 / SR / seconds.max(0.1)).min(0.985)).collect();
        Room { comb, pass: [605, 480, 371, 245].iter().map(|&n| (vec![0.0; n], 0)).collect(), pre: Delay::new(SR as usize), wait: (pre / 1000.0 * SR) as usize,
               ring, dark: (0.05 + dark * 0.8).min(0.9) }
    }
    #[inline]
    pub fn run(&mut self, x: f32) -> f32 {
        self.pre.push(x);
        let x = self.pre.get(self.wait) * 0.12 + 1e-18;
        let mut y = 0.0;
        for ((b, i, low), g) in self.comb.iter_mut().zip(&self.ring) {
            let v = b[*i];
            y += v;
            *low = v * (1.0 - self.dark) + *low * self.dark;
            b[*i] = x + *low * g;
            *i = if *i + 1 == b.len() { 0 } else { *i + 1 };
        }
        for (b, i) in &mut self.pass {
            let v = b[*i];
            let o = v - y;
            b[*i] = y + v * 0.5;
            y = o;
            *i = if *i + 1 == b.len() { 0 } else { *i + 1 };
        }
        y
    }
}

pub struct Noise(u32);

impl Noise {
    pub fn new(seed: u32) -> Self {
        Noise(seed | 1)
    }
    #[inline]
    pub fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0
    }
}

pub fn rms(x: &[f32]) -> f32 {
    (x.iter().map(|s| s * s).sum::<f32>() / x.len().max(1) as f32).sqrt()
}

pub fn peak(x: &[f32]) -> f32 {
    x.iter().fold(0.0, |a, s| a.max(s.abs()))
}

pub type Block = [f32; BLOCK];
