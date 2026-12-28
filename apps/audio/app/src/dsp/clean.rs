//! Clean up: background noise, room echo, silence when nobody talks, pops, sharp S, even volume.

use super::basic::{db, ease, rms, to_db, Biquad, Block, Delay};
use super::{Clean, BLOCK};
use nnnoiseless::DenoiseState;
use rustfft::{num_complex::Complex, Fft, FftPlanner};
use std::sync::Arc;

pub struct Cleaner {
    noise: Box<DenoiseState<'static>>,
    dry: Delay,
    echo: Echo,
    pub vad: f32,
    gate: f32,
    hold: usize,
    low: Biquad,
    low_env: f32,
    breath: f32,
    sharp: Biquad,
    sharp_env: f32,
    all_env: f32,
    level: f32,
    even: f32,
    amount: f32,
}

impl Default for Cleaner {
    fn default() -> Self {
        Self::new()
    }
}

impl Cleaner {
    pub fn new() -> Self {
        Cleaner { noise: DenoiseState::new(), dry: Delay::new(2048), echo: Echo::new(), vad: 0.0, gate: 1.0, hold: 0, low: Biquad::make("lp", 130.0, 0.0, 0.6),
                  low_env: 0.0, breath: 1.0, sharp: Biquad::make("hp", 5500.0, 0.0, 0.71), sharp_env: 0.0, all_env: 0.0, level: -30.0, even: 0.0, amount: 0.0 }
    }

    pub fn process(&mut self, x: &mut Block, c: &Clean) {
        // The noise removal also tells if somebody talks, which the gate and the volume need.
        if c.noise > 0.0 || c.gate || c.even || c.pop {
            let mut a = [0f32; BLOCK];
            let mut b = [0f32; BLOCK];
            for i in 0..BLOCK {
                a[i] = (x[i] * 32767.0).clamp(-32767.0, 32767.0);
            }
            let v = self.noise.process_frame(&mut b, &a);
            self.vad = v.max(self.vad * 0.85);
            for i in 0..BLOCK {
                self.dry.push(x[i]);
                self.amount += (c.noise / 100.0 - self.amount) * 0.001;
                // Its answer is 10 ms late, so the untouched sound waits the same time.
                x[i] = self.dry.get(BLOCK) * (1.0 - self.amount) + b[i] / 32767.0 * self.amount;
            }
        } else {
            self.vad = if rms(x) > 0.01 { 1.0 } else { 0.0 };
        }
        if c.echo > 0.0 {
            self.echo.process(x, c.echo / 100.0);
        }
        if c.pop {
            let (up, down) = (ease(2.0), ease(60.0));
            let quiet = if self.vad < 0.35 { db(-9.0) } else { 1.0 };
            for s in x.iter_mut() {
                let l = self.low.run(*s);
                let e = l.abs();
                self.low_env += (e - self.low_env) * if e > self.low_env { up } else { down };
                let cut = if self.low_env > 0.12 { 0.12 / self.low_env } else { 1.0 };
                self.breath += (quiet - self.breath) * 0.0008;
                *s = (*s - l * (1.0 - cut)) * self.breath;
            }
        }
        if c.gate {
            let loud = to_db(rms(x));
            if self.vad > 0.55 && loud > -58.0 {
                self.hold = 28; // (keeps it open 280 ms after a word)
            } else {
                self.hold = self.hold.saturating_sub(1);
            }
            let (to, k) = if self.hold > 0 { (1.0, ease(3.0)) } else { (0.0, ease(70.0)) };
            for s in x.iter_mut() {
                self.gate += (to - self.gate) * k;
                *s *= self.gate;
            }
        } else {
            self.gate = 1.0;
        }
    }

    pub fn after_eq(&mut self, x: &mut Block, c: &Clean) {
        if c.ess {
            let (up, down) = (ease(1.0), ease(50.0));
            for s in x.iter_mut() {
                let h = self.sharp.run(*s);
                self.sharp_env += (h.abs() - self.sharp_env) * if h.abs() > self.sharp_env { up } else { down };
                self.all_env += (s.abs() - self.all_env) * if s.abs() > self.all_env { up } else { down };
                let top = (self.all_env * 0.3).max(0.02);
                let cut = if self.sharp_env > top { (top / self.sharp_env).max(0.25) } else { 1.0 };
                *s -= h * (1.0 - cut);
            }
        }
        if c.even {
            let l = to_db(rms(x));
            if self.vad > 0.5 && l > -60.0 {
                self.level += (l - self.level) * if l > self.level { 0.25 } else { 0.03 };
            }
            let want = ((-19.0 - self.level) * 0.6).clamp(-12.0, 12.0);
            for s in x.iter_mut() {
                self.even += (want - self.even) * if want < self.even { ease(15.0) } else { ease(350.0) };
                *s *= db(self.even);
            }
        } else {
            self.even = 0.0;
        }
    }
}

/// Takes the tail of a bare room away: what's left of a sound after it stopped is guessed from what was there just
/// before, and turned down.
struct Echo {
    f: Arc<dyn Fft<f32>>,
    b: Arc<dyn Fft<f32>>,
    win: Vec<f32>,
    input: Vec<f32>,
    out: Vec<f32>,
    ready: std::collections::VecDeque<f32>,
    fill: usize,
    past: Vec<[f32; N / 2 + 1]>,
    at: usize,
    gain: [f32; N / 2 + 1],
    work: Vec<Complex<f32>>,
    scratch: Vec<Complex<f32>>,
}

const N: usize = 512; // (short on purpose: this is how much delay it adds)
const HOP: usize = 128;

impl Echo {
    fn new() -> Self {
        let mut p = FftPlanner::new();
        let (f, b) = (p.plan_fft_forward(N), p.plan_fft_inverse(N));
        let scratch = vec![Complex::default(); f.get_inplace_scratch_len().max(b.get_inplace_scratch_len())];
        Echo { f, b, win: (0..N).map(|i| (0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / N as f32).cos()).sqrt()).collect(), input: vec![0.0; N],
               out: vec![0.0; N], ready: std::iter::repeat_n(0.0, HOP - 1).collect(), fill: 0, past: vec![[0.0; N / 2 + 1]; 16], at: 0, gain: [1.0; N / 2 + 1],
               work: vec![Complex::default(); N], scratch }
    }

    fn process(&mut self, x: &mut Block, amount: f32) {
        for s in x.iter_mut() {
            self.input[N - HOP + self.fill] = *s;
            self.fill += 1;
            if self.fill == HOP {
                self.fill = 0;
                self.frame(amount);
                self.input.copy_within(HOP.., 0);
            }
            *s = self.ready.pop_front().unwrap_or(0.0);
        }
    }

    fn frame(&mut self, amount: f32) {
        for i in 0..N {
            self.work[i] = Complex::new(self.input[i] * self.win[i], 0.0);
        }
        self.f.process_with_scratch(&mut self.work, &mut self.scratch);
        let len = self.past.len();
        // A room of about 0.6 s: 60 dB down in 0.6 s, and the late part starts after about 40 ms (16 steps back).
        let fall = 10f32.powf(-6.0 * (len * HOP) as f32 / super::SR / 0.6);
        for k in 0..=N / 2 {
            let p = self.work[k].norm_sqr();
            let old = self.past[self.at][k];
            let late = old * fall * 1.6;
            let g = (1.0 - amount * (late / (p + 1e-9)).min(1.0)).max(1.0 - 0.88 * amount);
            self.gain[k] += (g - self.gain[k]) * if g > self.gain[k] { 0.45 } else { 0.2 };
            let before = self.past[(self.at + len - 1) % len][k];
            self.past[self.at][k] = (before * 0.74 + p * 0.26).max(p * 0.26);
            self.work[k] *= self.gain[k];
            if k > 0 && k < N / 2 {
                self.work[N - k] = self.work[k].conj();
            }
        }
        self.at = (self.at + 1) % len;
        self.b.process_with_scratch(&mut self.work, &mut self.scratch);
        for i in 0..N {
            self.out[i] += self.work[i].re * self.win[i] / (N as f32 * 2.0);
        }
        self.ready.extend(&self.out[..HOP]);
        self.out.copy_within(HOP.., 0);
        self.out[N - HOP..].fill(0.0);
    }
}
