//! The sound itself: everything that happens to the voice between the mic and Discord/OBS.
//! No Windows code in here, so it can be tested anywhere. Mono, 48 kHz, 10 ms (480 samples) at a time.

pub mod basic;
pub mod clean;
pub mod find;
pub mod fx;
pub mod pitch;

use basic::{db, Biquad, Limiter};
use serde::{Deserialize, Serialize};

pub const SR: f32 = 48000.0;
pub const BLOCK: usize = 480;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Point {
    pub t: String,
    pub f: f32,
    #[serde(default)]
    pub g: f32,
    pub q: f32,
    /// Which easy slider this point belongs to (only the page uses it).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub s: Option<u8>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Clean {
    pub noise: f32,
    pub echo: f32,
    pub gate: bool,
    pub even: bool,
    pub pop: bool,
    pub ess: bool,
    pub max: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Fx {
    pub name: String,
    pub strength: f32,
    /// The options under Advanced, by their name in the page.
    pub p: std::collections::BTreeMap<String, serde_json::Value>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Voice {
    pub volume: f32,
    pub eq: Vec<Point>,
    /// Hear only this point of the EQ (its number), while tuning.
    pub solo: Option<usize>,
    pub clean: Clean,
    pub fx: Option<Fx>,
}

impl Default for Voice {
    fn default() -> Self {
        Voice { volume: 80.0, eq: vec![], solo: None, clean: Clean::default(), fx: None }
    }
}

/// Mic in, finished voice out.
pub struct Chain {
    cfg: Voice,
    high: Biquad,
    clean: clean::Cleaner,
    eq: Vec<Biquad>,
    solo: Option<Biquad>,
    fx: Option<fx::Effect>,
    old: Option<(fx::Effect, usize)>, // (an effect that was just turned off fades out)
    limit: Limiter,
    gain: f32,
}

impl Default for Chain {
    fn default() -> Self {
        Self::new()
    }
}

impl Chain {
    pub fn new() -> Self {
        let mut c = Chain { cfg: Voice::default(), high: Biquad::make("hp", 45.0, 0.0, 0.71), clean: clean::Cleaner::new(), eq: vec![], solo: None,
                            fx: None, old: None, limit: Limiter::new(), gain: 1.0 };
        c.set(Voice { volume: 80.0, ..Voice::default() });
        c
    }

    pub fn set(&mut self, v: Voice) {
        if v.eq != self.cfg.eq {
            // Keep the filters' memory while a point is dragged, so it doesn't click.
            self.eq.resize_with(v.eq.len(), Biquad::default);
            for (b, p) in self.eq.iter_mut().zip(&v.eq) {
                b.set(&p.t, p.f, p.g, p.q);
            }
        }
        self.solo = v.solo.and_then(|i| v.eq.get(i)).map(|p| Biquad::make("bp", p.f, 0.0, p.q.max(0.7)));
        if v.fx != self.cfg.fx {
            match (&v.fx, &mut self.fx) {
                (Some(f), Some(e)) if e.name() == f.name => e.set(f),
                (Some(f), _) => self.fx = Some(fx::Effect::new(f)),
                (None, _) => self.old = self.fx.take().map(|e| (e, 0)),
            }
        }
        self.cfg = v;
    }

    /// How sure the noise removal is that somebody is talking (0 to 1).
    pub fn talking(&self) -> f32 {
        self.clean.vad
    }

    pub fn process(&mut self, x: &mut [f32; BLOCK]) {
        for s in x.iter_mut() {
            if !s.is_finite() {
                *s = 0.0;
            }
            *s = self.high.run(*s);
        }
        self.clean.process(x, &self.cfg.clean);
        for b in &mut self.eq {
            for s in x.iter_mut() {
                *s = b.run(*s);
            }
        }
        if let Some(b) = &mut self.solo {
            for s in x.iter_mut() {
                *s = b.run(*s);
            }
        }
        self.clean.after_eq(x, &self.cfg.clean);
        if let Some(e) = &mut self.fx {
            e.process(x);
        } else if let Some((e, n)) = &mut self.old {
            let mut wet = *x;
            e.process(&mut wet);
            for i in 0..BLOCK {
                let k = ((*n * BLOCK + i) as f32 / (5 * BLOCK) as f32).min(1.0);
                x[i] = wet[i] * (1.0 - k) + x[i] * k;
            }
            *n += 1;
            if *n >= 5 {
                self.old = None;
            }
        }
        // 80 on the slider is "as it is". 100 is +6 dB.
        let to = volume(self.cfg.volume);
        for s in x.iter_mut() {
            self.gain += (to - self.gain) * 0.002;
            *s *= self.gain;
        }
        self.limit.process(x, if self.cfg.clean.max { db(-1.5) } else { 1.0 });
    }
}

pub fn volume(v: f32) -> f32 {
    if v <= 0.0 {
        0.0
    } else if v >= 80.0 {
        db((v - 80.0) * 0.3)
    } else {
        (v / 80.0).powf(1.6)
    }
}
