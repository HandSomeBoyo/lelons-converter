//! "Find my voice": compares how you sound with how a clear voice usually sounds, and makes an EQ from it.

use super::basic::{rms, to_db};
use super::{Point, BLOCK, SR};
use rustfft::{num_complex::Complex, FftPlanner};
use serde::Serialize;

const N: usize = 4096;

/// How strong each part of an average speaking voice is (long-term average speech, in dB; only the shape matters).
const USUAL: [(f32, f32); 12] = [(125.0, 57.7), (180.0, 59.0), (250.0, 60.3), (350.0, 60.5), (500.0, 62.1), (800.0, 56.8), (1250.0, 53.0), (2000.0, 48.7), (3150.0, 46.8),
                                 (4500.0, 45.0), (6300.0, 44.3), (8500.0, 43.0)];

#[derive(Serialize, Debug)]
pub struct Found {
    pub eq: Vec<Point>,
    pub noise: f32,
    pub echo: f32,
    /// [what I heard, what I changed]
    pub told: Vec<[String; 2]>,
}

fn bands(x: &[f32], floor: f32) -> Option<[f32; 12]> {
    let fft = FftPlanner::new().plan_fft_forward(N);
    let mut sum = [0f64; 12];
    let mut n = 0;
    for w in x.windows(N).step_by(N / 2) {
        if rms(w) < floor {
            continue;
        }
        let mut c: Vec<Complex<f32>> = w.iter().enumerate().map(|(i, s)| Complex::new(s * (0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / N as f32).cos()), 0.0)).collect();
        fft.process(&mut c);
        for (b, (f, _)) in sum.iter_mut().zip(USUAL) {
            let (lo, hi) = ((f * 0.84 / SR * N as f32) as usize, (f * 1.19 / SR * N as f32) as usize);
            *b += c[lo..=hi.max(lo)].iter().map(|c| c.norm_sqr() as f64).sum::<f64>();
        }
        n += 1;
    }
    (n >= 8).then(|| std::array::from_fn(|i| 10.0 * ((sum[i] / n as f64) as f32 + 1e-9).log10()))
}

/// None: nothing useful was said.
pub fn find(quiet: &[f32], said: &[f32]) -> Option<Found> {
    // The quietest second of the silence (somebody may have coughed).
    let floor = quiet.chunks(BLOCK * 50).filter(|c| c.len() > BLOCK * 20).map(rms).fold(f32::MAX, f32::min).clamp(1e-6, 1.0);
    let loud = {
        let mut l: Vec<f32> = said.chunks(BLOCK * 2).map(rms).collect();
        l.sort_by(|a, b| a.total_cmp(b));
        *l.get(l.len() * 8 / 10)?
    };
    if loud < 0.002 || loud < floor * 1.8 {
        return None;
    }
    let me = bands(said, (loud * 0.3).max(floor * 1.5))?;
    let mid = |v: &dyn Fn(usize) -> f32| (2..9).map(v).sum::<f32>() / 7.0;
    let (a, b) = (mid(&|i| me[i]), mid(&|i| USUAL[i].1));
    let off: Vec<f32> = (0..12).map(|i| (me[i] - a) - (USUAL[i].1 - b)).collect();
    // Only part of the way: it should still be you. A little extra on top, because that's what sounds clear on stream.
    let fix = |i: std::ops::RangeInclusive<usize>, k: f32, more: f32| {
        let n = i.clone().count() as f32;
        ((-i.map(|i| off[i]).sum::<f32>() / n * k + more).clamp(-7.0, 7.0) * 10.0).round() / 10.0
    };
    let (low, mud, mid, high, sharp) = (fix(0..=1, 0.5, 0.0), fix(3..=4, 0.45, -1.0), fix(7..=7, 0.4, 0.5), fix(8..=9, 0.5, 1.5), fix(10..=11, 0.5, 0.0).min(2.0));
    let snr = to_db(loud) - to_db(floor);
    let noise = (110.0 - snr).clamp(45.0, 92.0).round();
    let told = |d: f32, less: [&str; 2], more: [&str; 2]| {
        if d < -1.4 {
            Some(less.map(String::from))
        } else if d > 1.4 {
            Some(more.map(String::from))
        } else {
            None
        }
    };
    let mut list: Vec<[String; 2]> = [told(low, ["A little boomy", "Less low end"], ["A little thin", "More low end"]), told(mud, ["Some muddiness", "Less mud"], ["A bit hollow", "More body"]),
                                      told(high - 1.5, ["A bit bright", "Softer top"], ["Slightly muffled", "Clearer words"]), told(sharp, ["Sharp S sounds", "Softer S"], ["", ""])]
        .into_iter()
        .flatten()
        .filter(|t| !t[0].is_empty())
        .collect();
    if noise > 60.0 {
        list.push([if noise > 80.0 { "A noisy room" } else { "Some noise in the room" }.into(), "Stronger noise removal".into()]);
    }
    if list.is_empty() {
        list.push(["Already a good sound".into(), "Only small touches".into()]);
    }
    let p = |t: &str, f, g, q, s: Option<u8>| Point { t: t.into(), f, g, q, s };
    let mut eq = vec![p("hp", 80.0, 0.0, 0.71, None), p("low", 150.0, low, 0.71, Some(0)), p("bell", 380.0, mud, 1.1, None), p("bell", 2000.0, mid, 0.9, Some(2)), p("high", 5000.0, high, 0.71, Some(1))];
    if sharp < -1.0 {
        eq.push(p("bell", 7200.0, sharp, 2.5, None));
    }
    Some(Found { eq, noise, echo: if noise > 75.0 { 55.0 } else { 35.0 }, told: list })
}
