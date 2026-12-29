use std::f32::consts::PI;
use va::dsp::{basic::*, find, fx, pitch, Chain, Clean, Fx, Point, Voice, BLOCK, SR};

/// Something like a voice: a buzz with a mouth shape, wobbling a little, in words of 0.7 s with 0.3 s pauses.
fn voice(hz: f32, secs: f32) -> Vec<f32> {
    let mut a = Biquad::make("bp", 700.0, 0.0, 4.0);
    let mut b = Biquad::make("bp", 1200.0, 0.0, 6.0);
    let mut ph = 0.0;
    (0..(secs * SR) as usize)
        .map(|i| {
            let t = i as f32 / SR;
            ph += hz * (1.0 + 0.006 * (2.0 * PI * 5.0 * t).sin()) / SR;
            ph %= 1.0;
            let buzz = (1..30).map(|k| (2.0 * PI * ph * k as f32).sin() / k as f32).sum::<f32>();
            let word = if t % 1.0 < 0.7 { (t % 1.0 * 30.0).min(1.0) * ((0.7 - t % 1.0) * 30.0).min(1.0) } else { 0.0 };
            (a.run(buzz) + b.run(buzz) * 0.6 + buzz * 0.1) * 0.35 * word
        })
        .collect()
}

fn run(c: &mut Chain, x: &[f32]) -> Vec<f32> {
    let mut out = vec![];
    for b in x.chunks_exact(BLOCK) {
        let mut k: Block = b.try_into().unwrap();
        c.process(&mut k);
        out.extend(k);
    }
    out
}

fn note(x: &[f32]) -> f32 {
    let mut l = pitch::Listener::new();
    let mut got = vec![];
    for b in x.chunks_exact(BLOCK) {
        l.hear(b.try_into().unwrap());
        got.extend(l.note());
    }
    got.sort_by(|a, b| a.total_cmp(b));
    got.get(got.len() / 2).copied().unwrap_or(0.0)
}

fn with(name: &str, p: &[(&str, serde_json::Value)]) -> Voice {
    Voice { fx: Some(Fx { name: name.into(), strength: 100.0, p: p.iter().map(|(k, v)| (k.to_string(), v.clone())).collect() }), ..Voice::default() }
}

#[test]
fn nothing_on_changes_nothing() {
    let x = voice(120.0, 2.0);
    let y = run(&mut Chain::new(), &x);
    let d = to_db(rms(&y)) - to_db(rms(&x));
    assert!(d.abs() < 0.5, "{d}");
}

#[test]
fn finds_the_note() {
    for hz in [85.0, 120.0, 180.0, 260.0, 380.0] {
        let n = note(&voice(hz, 2.0));
        assert!((n / hz - 1.0).abs() < 0.02, "{hz} -> {n}");
    }
}

#[test]
fn pitch_goes_where_it_should() {
    for (name, st, hz) in [("Deep voice", -5.0, 150.0), ("Chipmunk", 7.0, 130.0)] {
        let mut c = Chain::new();
        c.set(with(name, &[("Pitch", st.into()), ("Rumble", 0.into()), ("Speed wobble", 0.into()), ("Throat size", 50.into())]));
        let n = note(&run(&mut c, &voice(hz, 3.0)));
        let want = hz * pitch::steps(st as f32);
        assert!((n / want - 1.0).abs() < 0.04, "{name}: {n} instead of {want}");
    }
}

#[test]
fn autotune_lands_on_the_scale() {
    // 233 Hz is A#3 (in C minor). 226 is a bit under it, 200 is between G and G#.
    for (hz, want) in [(226.0, 233.08), (200.0, 196.0), (128.0, 130.81)] {
        let mut c = Chain::new();
        c.set(with("Autotune", &[("Snap speed", 100.into()), ("Keep natural wobble", 0.into()), ("Key", "C".into()), ("Scale", "Minor".into())]));
        let n = note(&run(&mut c, &voice(hz, 3.0)));
        assert!((pitch::midi(n) - pitch::midi(want)).abs() < 0.25, "{hz}: {n} instead of {want}");
    }
}

#[test]
fn every_effect_is_safe_and_heard() {
    let x = voice(130.0, 4.0);
    let plain = run(&mut Chain::new(), &x);
    for name in fx::NAMES {
        let mut c = Chain::new();
        c.set(with(name, &[]));
        let y = run(&mut c, &x);
        assert!(y.iter().all(|s| s.is_finite()), "{name}: broken numbers");
        assert!(peak(&y) <= 1.0, "{name}: too loud");
        let d = to_db(rms(&y[48000..])) - to_db(rms(&plain[48000..]));
        println!("{name:14} {d:+.1} dB, peak {:.2}", peak(&y));
        assert!(d.abs() < 4.5, "{name}: {d} dB away from the plain voice");
        let diff: f32 = y.iter().zip(&plain).map(|(a, b)| (a - b).abs()).sum::<f32>() / y.len() as f32;
        assert!(diff > 0.002, "{name} does nothing");
        // Off again: the plain voice comes back.
        c.set(Voice::default());
        let z = run(&mut c, &x);
        let e = to_db(rms(&z[24000..])) - to_db(rms(&plain[24000..]));
        assert!(e.abs() < 1.0, "{name}: doesn't turn off ({e})");
    }
}

#[test]
fn clean_up_works() {
    let x = voice(130.0, 5.0);
    let mut n = Noise::new(5);
    let noisy: Vec<f32> = x.iter().map(|s| s + n.next() * 0.02).collect();
    let mut c = Chain::new();
    c.set(Voice { clean: Clean { noise: 100.0, ..Clean::default() }, ..Voice::default() });
    let y = run(&mut c, &noisy);
    // the pause at 3.8-3.95 s
    let (a, b) = (rms(&noisy[182400..189600]), rms(&y[182400..189600]));
    println!("pause {:.1} -> {:.1} dB", to_db(a), to_db(b));
    assert!(to_db(b) < to_db(a) - 12.0);
    let all = Clean { noise: 80.0, echo: 60.0, gate: true, even: true, pop: true, ess: true, max: true };
    c.set(Voice { clean: all, ..Voice::default() });
    let y = run(&mut c, &noisy);
    assert!(y.iter().all(|s| s.is_finite()) && peak(&y) <= 0.86);
}

#[test]
fn eq_matches_the_drawing() {
    for (t, f, g, at, want) in [("bell", 1000.0, 6.0, 1000.0, 6.0), ("low", 500.0, -6.0, 130.0, -5.9), ("high", 5000.0, 4.0, 14000.0, 4.0), ("hp", 800.0, 0.0, 200.0, -24.0)] {
        let mut c = Chain::new();
        c.set(Voice { eq: vec![Point { t: t.into(), f, g, q: 0.71, s: None }], ..Voice::default() });
        let x: Vec<f32> = (0..96000).map(|i| (2.0 * PI * at * i as f32 / SR).sin() * 0.1).collect();
        let d = to_db(rms(&run(&mut c, &x)[48000..])) - to_db(0.1 / 2f32.sqrt());
        assert!((d - want).abs() < 0.8, "{t}: {d} instead of {want}");
    }
}

#[test]
fn loud_never_crackles_and_junk_is_survived() {
    let mut c = Chain::new();
    c.set(Voice { volume: 100.0, clean: Clean { max: true, ..Clean::default() }, ..Voice::default() });
    let x: Vec<f32> = voice(120.0, 2.0).iter().map(|s| s * 20.0).collect();
    assert!(peak(&run(&mut c, &x)) <= 0.85);
    let y = run(&mut c, &[f32::NAN; 4800]);
    assert!(y.iter().all(|s| s.is_finite()));
}

#[test]
fn how_heavy() {
    let x = voice(130.0, 10.0);
    let all = Clean { noise: 80.0, echo: 60.0, gate: true, even: true, pop: true, ess: true, max: true };
    for (n, v) in [("clean up", Voice { clean: all.clone(), ..Voice::default() }), ("noise only", Voice { clean: Clean { noise: 70.0, ..Clean::default() }, ..Voice::default() }),
                   ("Autotune", with("Autotune", &[])), ("Choir", with("Choir", &[("Voices", 12.into())])), ("Monster", with("Monster", &[]))] {
        let mut c = Chain::new();
        c.set(v);
        let t = std::time::Instant::now();
        run(&mut c, &x);
        println!("{n}: {:.2}% of one core", t.elapsed().as_secs_f32() / 10.0 * 100.0);
    }
}

#[test]
fn find_my_voice() {
    let mut n = Noise::new(3);
    let quiet: Vec<f32> = (0..144000).map(|_| n.next() * 0.004).collect();
    let said = voice(125.0, 8.0);
    let mut boom = Chain::new();
    boom.set(Voice { eq: vec![Point { t: "low".into(), f: 200.0, g: 14.0, q: 0.71, s: None }], ..Voice::default() });
    let boomy = run(&mut boom, &said);
    let (a, b) = (find::find(&quiet, &said).unwrap(), find::find(&quiet, &boomy).unwrap());
    println!("{:?}\n{:?}", a, b);
    assert!(b.eq[1].g < a.eq[1].g - 2.0, "a boomy voice gets less low end");
    assert!(find::find(&quiet, &quiet).is_none(), "silence isn't a voice");
}

#[test]
fn super_intense_is_safe_and_stronger() {
    let x = voice(130.0, 4.0);
    let plain = run(&mut Chain::new(), &x);
    let away = |y: &[f32]| y.iter().zip(&plain).map(|(a, b)| (a - b).abs()).sum::<f32>() / y.len() as f32;
    for (name, how) in fx::NAMES.iter().flat_map(|n| [(n, 50), (n, 100)]) {
        let mut c = Chain::new();
        c.set(with(name, &[("Intensity", how.into())]));
        let y = run(&mut c, &x);
        assert!(y.iter().all(|s| s.is_finite()), "{name}: broken numbers");
        assert!(peak(&y) <= 1.0, "{name}: too loud");
        let d = to_db(rms(&y[48000..])) - to_db(rms(&plain[48000..]));
        println!("{name:14} {how:3}% {d:+.1} dB, peak {:.2}", peak(&y));
        assert!(d.abs() < 6.0, "{name}: {d} dB away from the plain voice");
        let mut n = Chain::new();
        n.set(with(name, &[]));
        let normal = run(&mut n, &x);
        assert!(away(&y) >= away(&normal) * 0.9, "{name}: intense isn't stronger");
    }
}

#[test]
fn super_intense_autotune_jumps_to_the_chord() {
    // C minor chord is C, D#, G. 200 Hz (between G and G#) and 226 Hz (near A#) both land on G.
    for (hz, want) in [(200.0, 196.0), (226.0, 196.0), (150.0, 155.56)] {
        let mut c = Chain::new();
        let mut v = with("Autotune", &[("Intensity", 100.into()), ("Key", "C".into()), ("Scale", "Minor".into())]);
        v.fx.as_mut().unwrap().strength = 20.0; // full intensity ignores a low strength
        c.set(v);
        let n = note(&run(&mut c, &voice(hz, 3.0)));
        assert!((pitch::midi(n) - pitch::midi(want)).abs() < 0.3, "{hz}: {n} instead of {want}");
    }
}
