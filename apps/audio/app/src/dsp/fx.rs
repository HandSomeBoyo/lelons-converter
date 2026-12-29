//! The 27 voice effects. Each one is the same machine with different parts switched on.

use super::basic::{ease, rms, Biquad, Block, Delay, Noise, Room};
use super::pitch::{midi, nearest, steps, Listener, Voice};
use super::{Fx, BLOCK, SR};
use std::f32::consts::PI;

#[derive(Default)]
struct Sway {
    at: f32,
    hz: f32,
}

impl Sway {
    #[inline]
    fn run(&mut self) -> f32 {
        self.at += self.hz / SR;
        if self.at >= 1.0 {
            self.at -= 1.0;
        }
        (2.0 * PI * self.at).sin()
    }
}

/// What an effect is made of. 0 (or none) means that part is off.
#[derive(Default, Clone)]
struct Parts {
    tune: Option<(String, String, f32, f32)>, // key, scale, how fast, how much of your own wobble stays
    flat: f32,                                // robot: how much of the ups and downs go away
    voices: Vec<(f32, f32, f32)>,             // steps, throat, loudness
    detune: f32,                              // choir: how far out of tune, in steps
    roll: (f32, f32),                         // the pitch rolling up and down: Hz, steps
    lag: f32,                                 // slow motion: how much the words smear out
    ring: (f32, f32),                         // metal: Hz, amount
    chop: (f32, f32),                         // fan: Hz, amount
    growl: f32,
    whisper: f32,
    band: (f32, f32), // only the sound between these two (Hz)
    horn: f32,
    drive: f32,
    crush: f32,
    hiss: f32,
    crackle: f32,
    hum: f32,    // engine, car
    wind: f32,   // fan, breathing
    bubbles: f32,
    drops: f32,
    crowd: f32,
    fade: f32, // old radio losing the station
    gaps: f32, // words cut out
    stutter: (f32, f32, bool),
    echo: (f32, f32, f32), // ms, repeats, darker
    room: Option<(f32, f32, f32, f32, f32)>, // seconds, size, dark, ms before, how much
    start: u8,             // 1 ding, 2 squeal
    end: bool,             // beep when you stop
    intense: f32,          // "Intensity" 0 to 1: every part pushed further past normal, less of your own voice under it
}

fn parts(f: &Fx) -> Parts {
    let n = |k: &str, d: f32| f.p.get(k).and_then(|v| v.as_f64()).map(|v| v as f32).unwrap_or(d);
    let pc = |k: &str, d: f32| (n(k, d) / 100.0).clamp(0.0, 1.0);
    let t = |k: &str, d: &str| f.p.get(k).and_then(|v| v.as_str()).unwrap_or(d).to_string();
    let on = |k: &str, d: &str| t(k, d) == "On";
    let throat = |v: f32| 2f32.powf((0.5 - v) * 1.1); // 50 = your own, 100 = a giant
    let mut p = Parts::default();
    match f.name.as_str() {
        "Autotune" => {
            p.tune = Some((t("Key", "C"), t("Scale", "Minor"), pc("Snap speed", 85.0), pc("Keep natural wobble", 20.0)));
            p.voices = vec![(n("Shift", 0.0), 1.0, 1.0)];
        }
        "Deep voice" => {
            p.voices = vec![(n("Pitch", -5.0), throat(pc("Throat size", 65.0)), 1.0), (n("Pitch", -5.0) - 12.0, throat(0.75), pc("Rumble", 30.0) * 0.6)];
        }
        "Chipmunk" => {
            p.voices = vec![(n("Pitch", 7.0), throat(pc("Throat size", 25.0)), 1.0)];
            p.roll = (9.0, pc("Speed wobble", 10.0) * 1.5);
        }
        "Robot" => {
            p.flat = pc("Flatten my pitch", 90.0);
            p.voices = vec![(0.0, 1.0, 1.0)];
            p.ring = (n("Robot tone", 110.0), pc("Metal", 60.0));
            match t("Style", "Classic").as_str() {
                "Broken" => {
                    p.crush = 0.6;
                    p.stutter = (70.0, 0.25, true);
                }
                "Smooth" => p.echo = (12.0, 0.6, 0.2),
                _ => p.crush = 0.25,
            }
        }
        "Monster" => {
            let v = n("Pitch", -8.0);
            p.voices = vec![(v, 0.72, 1.0), (v - 12.0, 0.66, pc("Second voice below", 45.0))];
            p.growl = pc("Growl", 70.0);
            p.drive = pc("Growl", 70.0) * 0.4;
            p.room = Some((1.2, pc("Room size", 20.0), 0.6, 0.0, pc("Room size", 20.0)));
        }
        "Alien" => {
            p.voices = vec![(n("Pitch", 3.0), 1.2, 1.0)];
            p.roll = (n("Wobble speed", 6.0), pc("Wobble depth", 50.0) * 3.0);
            p.ring = (70.0, 0.3);
            p.echo = (230.0, pc("Space echo", 25.0) * 0.7, 0.3);
        }
        "Ghost" => {
            p.voices = vec![(n("Pitch", 0.0), 1.05, 1.0)];
            p.whisper = pc("Whisper", 70.0);
            p.room = Some((n("Echo length", 4.0), 0.9, 0.3, 60.0, 0.75));
            p.echo = (420.0, pc("Backwards echo", 40.0) * 0.7, 0.1);
        }
        "Choir" => {
            let k = n("Voices", 6.0).round().clamp(2.0, 12.0) as usize;
            let spread = pc("Spread left and right", 70.0);
            p.voices = (0..k).map(|i| (0.0, 1.0 + (i as f32 / k as f32 - 0.5) * 0.3 * (0.4 + spread), 1.3 / (k as f32).sqrt())).collect();
            p.detune = 0.08 + pc("Out of tune", 15.0) * 0.7;
            p.room = Some((n("Hall length", 2.5), 0.8, 0.4, 20.0, 0.4));
        }
        "Harmony" => {
            let v = pc("Harmony volume", 55.0);
            p.tune = Some((t("Key", "C"), "Major".into(), 0.6, 0.6));
            p.voices = vec![(0.0, 1.0, 1.0), (n("Upper voice", 4.0), 1.03, v), (n("Lower voice", -5.0), 0.97, v)];
            p.room = Some((1.2, 0.5, 0.4, 10.0, 0.15));
        }
        "Echo" => {
            p.echo = (n("Time between", 320.0).max(20.0), 0.15 + pc("Repeats", 45.0) * 0.75, pc("Darker each time", 50.0));
        }
        "Big hall" => p.room = Some((n("Length", 3.5), pc("Size", 80.0), pc("Darkness", 40.0), n("Delay before", 30.0), 0.8)),
        "Cave" => {
            p.room = Some((n("Length", 5.0), pc("Size", 65.0), pc("Darkness", 75.0), 45.0, 0.9));
            p.drops = pc("Dripping water", 20.0);
        }
        "Bathroom" => p.room = Some((n("Length", 0.9), pc("Size", 20.0) * 0.5, 0.5 - pc("Shine", 80.0) * 0.5, 2.0, 0.8)),
        "Stadium" => {
            p.echo = (n("Bounce back", 420.0).max(20.0), 0.45, 0.6);
            p.horn = pc("Loudspeaker sound", 60.0);
            p.crowd = pc("Crowd noise", 20.0);
            p.room = Some((2.8, 1.0, 0.5, 60.0, 0.35));
        }
        "Underwater" => {
            p.band = (40.0, n("Muffle above", 600.0));
            p.bubbles = pc("Bubbles", 45.0);
            p.voices = vec![(0.0, 1.0, 1.0)];
            p.roll = (2.2, pc("Wobble", 35.0) * 1.2);
        }
        "Next room" => {
            p.band = (60.0, n("Muffle above", 500.0) * (1.3 - pc("Wall thickness", 60.0) * 0.6));
            p.room = Some((0.7, 0.4, 0.8, 5.0, pc("Room behind", 30.0)));
        }
        "Walkie-talkie" => {
            p.band = (n("Cut lows", 450.0), n("Cut highs", 2800.0));
            p.hiss = pc("Static", 35.0);
            p.crush = pc("Crunch", 55.0) * 0.5;
            p.drive = pc("Crunch", 55.0);
            p.end = on("Beep when I stop", "On");
        }
        "Megaphone" => {
            p.band = (500.0, 5000.0);
            p.horn = pc("Horn sound", 60.0);
            p.drive = pc("Crunch", 70.0);
            p.echo = (140.0, pc("Outside echo", 25.0) * 0.8, 0.5);
            p.start = if on("Squeal at start", "Off") { 2 } else { 0 };
        }
        "Old phone" => {
            p.band = (n("Cut lows", 300.0), n("Cut highs", 3400.0));
            p.hiss = pc("Line noise", 30.0) * 0.6;
            p.drive = 0.3;
        }
        "Old radio" => {
            let age = pc("Age", 65.0);
            p.band = (150.0 + age * 350.0, 7000.0 - age * 4200.0);
            p.crackle = pc("Crackle", 50.0);
            p.hiss = age * 0.3;
            p.drive = pc("Tube warmth", 60.0) * 0.6;
            p.fade = pc("Fading in and out", 30.0);
        }
        "Pilot" => {
            p.band = (400.0, 3200.0);
            p.hum = pc("Engine noise", 40.0);
            p.drive = pc("Crunch", 35.0);
            p.start = on("Ding first", "On") as u8;
        }
        "Helmet" => {
            p.voices = vec![(n("Pitch", -2.0), 0.92, 1.0)];
            p.horn = pc("Closed in", 70.0) * 0.7;
            p.wind = pc("Breathing sound", 40.0);
            p.band = (120.0, 9000.0 - pc("Radio sound", 30.0) * 6500.0);
            p.echo = (9.0, pc("Closed in", 70.0) * 0.6, 0.4);
        }
        "Drive-through" => {
            p.band = (450.0, 3000.0);
            p.drive = pc("Crunch", 60.0);
            p.crush = pc("Crunch", 60.0) * 0.4;
            p.hum = pc("Car noise", 25.0) * 0.8;
            p.gaps = pc("Words cut out", 20.0);
        }
        "Stutter" => p.stutter = (n("Slice length", 90.0).max(20.0), pc("How often", 35.0), on("Random", "On")),
        "Fan voice" => {
            p.chop = (n("Fan speed", 9.0), pc("Depth", 70.0));
            p.wind = pc("Wind", 20.0) * 0.8;
        }
        "Slow motion" => {
            p.voices = vec![(n("Pitch", -4.0), 0.85, 1.0)];
            p.lag = pc("Slowdown", 45.0);
            p.echo = (110.0, pc("Smear", 35.0) * 0.8, 0.5);
        }
        "Seasick" => {
            p.voices = vec![(0.0, 1.0, 1.0)];
            p.roll = (n("Roll speed", 2.0), n("Roll height", 3.0));
            p.echo = (60.0, pc("Slur", 25.0) * 0.7, 0.4);
        }
        _ => {}
    }
    let more = pc("Intensity", 0.0);
    if more > 0.0 {
        push(&mut p, more);
    }
    p.voices.retain(|v| v.2 > 0.01);
    p
}

/// "Intensity": the same effect, pushed further the more it's turned up (t = 0 to 1), for the funny voices.
fn push(p: &mut Parts, t: f32) {
    let go = |v: f32, to: f32| v + (to - v) * t;
    let up = |v: f32| if v > 0.0 { go(v, (v * 1.8 + 0.25).min(1.0)) } else { 0.0 };
    p.intense = t;
    if let Some((_, scale, speed, keep)) = &mut p.tune {
        // snaps faster, less wobble left, and from halfway only to the 3 notes of the chord, so it jumps a lot
        if t >= 0.5 {
            *scale = format!("{scale} chord");
        }
        *speed = go(*speed, 1.0);
        *keep *= 1.0 - t;
    } else {
        for v in p.voices.iter_mut() {
            v.0 = (v.0 * (1.0 + 0.8 * t)).clamp(-18.0, 18.0);
            v.1 = (1.0 + (v.1 - 1.0) * (1.0 + 0.8 * t)).clamp(0.5, 1.9);
        }
    }
    for v in p.voices.iter_mut().skip(1) {
        v.2 = (v.2 * (1.0 + 0.4 * t)).min(1.0);
    }
    if p.flat > 0.0 {
        p.flat = go(p.flat, 1.0);
    }
    p.detune *= 1.0 + t;
    p.roll.1 *= 1.0 + 1.5 * t;
    p.lag = up(p.lag);
    p.ring.1 = up(p.ring.1);
    p.chop.1 = up(p.chop.1);
    for v in [&mut p.growl, &mut p.whisper, &mut p.horn, &mut p.drive, &mut p.crush, &mut p.hiss, &mut p.crackle, &mut p.hum, &mut p.wind, &mut p.bubbles,
              &mut p.drops, &mut p.crowd, &mut p.fade, &mut p.gaps] {
        *v = up(*v);
    }
    if p.band.1 > 0.0 {
        let lo = p.band.0 * (1.0 + 0.5 * t);
        p.band = (lo, (p.band.1 * (1.0 - 0.35 * t)).max(lo + 200.0));
    }
    p.stutter.1 = up(p.stutter.1);
    if p.echo.1 > 0.0 {
        p.echo.1 = go(p.echo.1, (p.echo.1 * 1.6 + 0.15).min(0.92));
    }
    if let Some(r) = &mut p.room {
        r.0 = (r.0 * (1.0 + 0.6 * t)).min(12.0);
        r.4 = go(r.4, (r.4 * 1.5).min(1.0));
    }
}

pub struct Effect {
    fx: Fx,
    p: Parts,
    hear: Listener,
    voices: Vec<Voice>,
    ratio: f32,
    dry: Delay,
    roll: Sway,
    ring: Sway,
    chop: Sway,
    slow: [Sway; 3],
    lo: [Biquad; 2],
    hi: [Biquad; 2],
    horn: [Biquad; 2],
    back: [Biquad; 2],
    noise: Noise,
    echo: Delay,
    echo_low: f32,
    room: Option<Room>,
    held: f32,
    held_n: f32,
    env: f32,
    talk: bool,
    quiet: usize,
    slice: Vec<f32>,
    slice_at: usize,
    slice_left: usize,
    clock: usize,
    beep: usize,
    blip: (f32, f32, f32), // Hz, how loud, how far
    gap: f32,
    gap_to: f32,
    lagged: f32,
    beds: f32,
    even: f32, // so that switching effects doesn't make you louder or quieter
    power: (f32, f32),
}

impl Effect {
    pub fn new(f: &Fx) -> Self {
        let mut e = Effect { fx: Fx::default(), p: Parts::default(), hear: Listener::new(), voices: vec![], ratio: 1.0, dry: Delay::new(4096), roll: Sway::default(),
                             ring: Sway::default(), chop: Sway::default(), slow: [Sway { at: 0.0, hz: 0.23 }, Sway { at: 0.3, hz: 0.31 }, Sway { at: 0.6, hz: 0.11 }],
                             lo: Default::default(), hi: Default::default(), horn: Default::default(), back: Default::default(), noise: Noise::new(7919),
                             echo: Delay::new(SR as usize * 11 / 10), echo_low: 0.0, room: None, held: 0.0, held_n: 0.0, env: 0.0, talk: false, quiet: 0,
                             slice: vec![0.0; SR as usize / 2], slice_at: 0, slice_left: 0, clock: 0, beep: 0, blip: (0.0, 0.0, 0.0), gap: 1.0, gap_to: 1.0,
                             lagged: 0.0, beds: 0.0, even: 1.0, power: (1e-4, 1e-4) };
        e.set(f);
        if e.p.start > 0 {
            e.beep = SR as usize;
        }
        e
    }

    pub fn name(&self) -> &str {
        &self.fx.name
    }

    pub fn set(&mut self, f: &Fx) {
        let p = parts(f);
        if p.room != self.p.room {
            self.room = p.room.map(|(s, size, dark, pre, _)| Room::new(s, size, dark, pre));
        }
        self.voices.resize_with(p.voices.len(), Voice::new);
        self.roll.hz = p.roll.0;
        self.ring.hz = p.ring.0;
        self.chop.hz = p.chop.0;
        if p.band.1 > 0.0 {
            for i in 0..2 {
                self.lo[i].set("hp", p.band.0, 0.0, 0.8);
                self.hi[i].set("lp", p.band.1, 0.0, 0.8);
            }
        }
        self.horn[0].set("bell", 1500.0, 14.0 * p.horn, 1.8);
        self.horn[1].set("bell", 2900.0, 8.0 * p.horn, 2.2);
        self.back[0].set("lp", 160.0, 0.0, 0.7);
        self.back[1].set("bp", 900.0, 0.0, 0.7);
        self.p = p;
        self.fx = f.clone();
    }

    pub fn process(&mut self, x: &mut Block) {
        let p = self.p.clone();
        let input = *x;
        let loud = rms(x);
        self.env += (loud - self.env) * if loud > self.env { 0.6 } else { 0.12 };
        let was = self.talk;
        if loud > 0.012 {
            self.talk = true;
            self.quiet = 0;
        } else {
            self.quiet += 1;
            if self.quiet > 35 {
                self.talk = false;
            }
        }
        if was && !self.talk && p.end {
            self.beep = SR as usize / 4;
        }
        // 1. pitch
        if !self.voices.is_empty() {
            self.hear.hear(x);
            let sway = {
                let mut s = 0.0;
                for _ in 0..BLOCK {
                    s = self.roll.run();
                }
                s * p.roll.1
            };
            let mut want = 1.0;
            if let Some(hz) = self.hear.note() {
                let m = midi(hz);
                if let Some((key, scale, speed, keep)) = &p.tune {
                    let to = nearest(m, key, scale);
                    let off = to - m;
                    // near the note, your own small wobble may stay
                    let k = if off.abs() < 0.35 { 1.0 - keep } else { 1.0 };
                    want = steps(off * k);
                    let speed = 0.04 + speed * speed * 0.96;
                    self.ratio += (want - self.ratio) * speed;
                } else if p.flat > 0.0 {
                    want = steps((midi(p.ring.0.clamp(70.0, 300.0)) - m) * p.flat);
                    self.ratio = want;
                }
            }
            if p.tune.is_none() && p.flat == 0.0 {
                self.ratio = want;
            }
            let mut sum = [0f32; BLOCK];
            let mut one = [0f32; BLOCK];
            for (i, (v, s)) in self.voices.iter_mut().zip(&p.voices).enumerate() {
                let mut st = s.0 + sway;
                if p.detune > 0.0 && i > 0 {
                    st += p.detune * (self.slow[i % 3].at * 2.0 * PI + i as f32 * 1.7).sin();
                }
                v.ratio = self.ratio * steps(st);
                v.throat = s.1;
                v.speak(&self.hear, &mut one);
                for (a, b) in sum.iter_mut().zip(&one) {
                    *a += b * s.2;
                }
            }
            for _ in 0..BLOCK {
                self.slow.iter_mut().for_each(|s| {
                    s.run();
                });
            }
            *x = sum;
        }
        let late = if self.voices.is_empty() { 0 } else { 1536 };
        let wet = (self.fx.strength / 100.0).clamp(0.0, 1.0);
        let wet = wet + (1.0 - wet) * p.intense;
        let (up, down) = (ease(8.0), ease(120.0));
        for i in 0..BLOCK {
            let mut s = x[i];
            self.clock += 1;
            // 2. shape
            if p.whisper > 0.0 {
                let e = s.abs();
                self.lagged += (e - self.lagged) * if e > self.lagged { up } else { ease(20.0) };
                let air = self.noise.next();
                self.held = air - self.held * 0.1; // (a bright hiss)
                s = s * (1.0 - p.whisper * 0.9) + self.held * self.lagged * p.whisper * 0.8;
            }
            if p.growl > 0.0 {
                let g = self.chop.at;
                self.chop.at = (g + 34.0 / SR) % 1.0;
                s *= 1.0 - p.growl * 0.55 * (0.5 + 0.5 * (2.0 * PI * g).sin());
            }
            if p.lag > 0.0 {
                self.lagged += (s.abs() - self.lagged) * down;
                s = s * (1.0 - p.lag * 0.3) + self.echo.get(2600) * p.lag * 0.35;
            }
            if p.ring.1 > 0.0 {
                s = s * (1.0 - p.ring.1 * 0.7) + s * self.ring.run() * p.ring.1 * 1.2;
            }
            if p.chop.1 > 0.0 {
                let c = 0.5 + 0.5 * self.chop.run();
                s *= 1.0 - p.chop.1 * 0.92 * c * c;
            }
            // 3. broken things
            if p.stutter.0 > 0.0 {
                s = self.glitch(s, p.stutter);
            }
            if p.drive > 0.0 {
                let k = 1.0 + p.drive * 14.0;
                s = (s * k).tanh() / k.powf(0.62);
            }
            if p.crush > 0.0 {
                self.held_n += 1.0;
                if self.held_n >= 1.0 + p.crush * 11.0 {
                    self.held_n -= 1.0 + p.crush * 11.0;
                    let q = 2f32.powf(12.0 - p.crush * 7.0);
                    self.lagged = (s * q).round() / q;
                }
                s = self.lagged;
            }
            if p.gaps > 0.0 {
                if self.clock % 3600 == 0 {
                    self.gap_to = if self.noise.next() * 0.5 + 0.5 < p.gaps * 0.6 { 0.0 } else { 1.0 };
                }
                self.gap += (self.gap_to - self.gap) * 0.01;
                s *= self.gap;
            }
            // 4. noises around the voice (only while you talk, or your friends hear hiss all day)
            let on = if self.talk { 1.0 } else { 0.0 };
            self.beds += (on - self.beds) * down;
            let bed = self.beds;
            if bed > 0.001 {
                if p.hiss > 0.0 {
                    s += self.noise.next() * p.hiss * 0.05 * bed;
                }
                if p.crackle > 0.0 {
                    let r = self.noise.next();
                    if r > 1.0 - p.crackle * 0.0011 {
                        s += self.noise.next().signum() * (0.05 + p.crackle * 0.2) * bed;
                    }
                }
            }
            if p.band.1 > 0.0 {
                for b in self.lo.iter_mut().chain(&mut self.hi) {
                    s = b.run(s);
                }
                if p.band.1 < 1200.0 {
                    s *= 1.5;
                }
            }
            if p.horn > 0.0 {
                s = self.horn[0].run(s);
                s = self.horn[1].run(s) * (1.0 - p.horn * 0.45);
            }
            if p.fade > 0.0 {
                s *= 1.0 - p.fade * 0.75 * (0.5 + 0.5 * self.slow[0].run() * self.slow[1].run());
            }
            if bed > 0.001 {
                if p.hum > 0.0 {
                    s += self.back[0].run(self.noise.next()) * p.hum * 0.45 * bed;
                }
                if p.wind > 0.0 {
                    let breath = 0.5 + 0.5 * self.slow[0].run();
                    s += self.back[1].run(self.noise.next()) * p.wind * 0.16 * breath * bed;
                }
                if p.crowd > 0.0 {
                    let w = 0.7 + 0.3 * self.slow[1].run();
                    s += self.back[1].run(self.noise.next()) * p.crowd * 0.14 * w * bed;
                }
                s += self.blips(p.bubbles, p.drops) * bed;
            }
            // 5. space
            let (ms, again, dark) = p.echo;
            if again > 0.0 {
                let e = self.echo.get((ms / 1000.0 * SR) as usize);
                self.echo_low += (e - self.echo_low) * (1.0 - dark * 0.88);
                self.echo.push(s + self.echo_low * again.min(0.92));
                s += self.echo_low * (0.35 + again * 0.6);
            } else {
                self.echo.push(s);
            }
            if let (Some(r), Some(set)) = (&mut self.room, p.room) {
                s = s * (1.0 - set.4 * 0.35) + r.run(s) * set.4 * 2.2;
            }
            // 6. your own voice under it, and the beeps on top
            self.dry.push(input[i]);
            self.power.1 += s * s * 1e-5;
            s = s * self.even * wet + self.dry.get(late) * (1.0 - wet);
            if self.beep > 0 {
                self.beep -= 1;
                s = s * 0.5 + self.tone(p.start) * wet;
            }
            x[i] = s;
        }
        if self.talk {
            self.power.0 += loud * loud * BLOCK as f32 * 1e-5;
            self.power.0 *= 0.99;
            self.power.1 *= 0.99;
            let to = ((self.power.0 + 1e-7) / (self.power.1 + 1e-7)).sqrt().clamp(0.2, 2.2);
            self.even += (to - self.even) * 0.04;
        }
    }

    /// The beep when you stop, the ding of a plane or the squeal of a megaphone.
    fn tone(&self, kind: u8) -> f32 {
        let t = self.beep as f32 / SR;
        match kind {
            1 => (2.0 * PI * if t > 0.55 { 740.0 } else { 587.0 } * t).sin() * 0.16 * (t * 1.8 % 1.0).min(1.0),
            2 => (2.0 * PI * 2700.0 * t).sin() * 0.1 * (t * 4.0).min(1.0),
            _ => (2.0 * PI * 1150.0 * t).sin() * 0.12 * (t * 60.0).min(1.0),
        }
    }

    /// Bubbles rise in pitch, drops fall.
    fn blips(&mut self, bubbles: f32, drops: f32) -> f32 {
        if bubbles <= 0.0 && drops <= 0.0 {
            return 0.0;
        }
        if self.blip.1 < 0.0005 {
            let chance = if bubbles > 0.0 { bubbles * 0.0007 } else { drops * 0.00006 };
            if self.noise.next() * 0.5 + 0.5 < chance {
                let hz = if bubbles > 0.0 { 260.0 } else { 1500.0 } * (1.0 + (self.noise.next() * 0.5 + 0.5) * 1.4);
                self.blip = (hz, 0.12, 0.0);
            }
            return 0.0;
        }
        self.blip.2 = (self.blip.2 + self.blip.0 / SR) % 1.0;
        self.blip.0 *= if bubbles > 0.0 { 1.00022 } else { 0.99995 };
        self.blip.1 *= if bubbles > 0.0 { 0.9994 } else { 0.9988 };
        (2.0 * PI * self.blip.2).sin() * self.blip.1
    }

    fn glitch(&mut self, s: f32, (ms, often, random): (f32, f32, bool)) -> f32 {
        let n = ((ms / 1000.0 * SR) as usize).min(self.slice.len());
        if self.slice_left == 0 {
            self.slice[self.slice_at % n] = s;
            self.slice_at += 1;
            if self.slice_at % n == 0 {
                self.slice_at = 0;
                let hit = if random { self.noise.next() * 0.5 + 0.5 < often } else { (self.clock / n) as f32 * often % 1.0 < often };
                if hit && self.talk {
                    self.slice_left = n * (2 + (self.noise.next().abs() * 3.0) as usize);
                }
            }
            return s;
        }
        self.slice_left -= 1;
        let i = self.slice_at % n;
        self.slice_at = if self.slice_left == 0 { 0 } else { self.slice_at + 1 };
        let edge = (i.min(n - i) as f32 / 96.0).min(1.0); // (soft ends, no clicks)
        self.slice[i] * edge
    }
}

/// Every effect the engine knows. The page and this list must match (there's a test for it).
pub const NAMES: [&str; 27] = ["Autotune", "Deep voice", "Chipmunk", "Robot", "Monster", "Alien", "Ghost", "Choir", "Harmony", "Echo", "Big hall", "Cave", "Bathroom",
                               "Stadium", "Underwater", "Next room", "Walkie-talkie", "Megaphone", "Old phone", "Old radio", "Pilot", "Helmet", "Drive-through", "Stutter",
                               "Fan voice", "Slow motion", "Seasick"];

