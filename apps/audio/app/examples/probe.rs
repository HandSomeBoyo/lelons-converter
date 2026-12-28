//! For the Windows check only: talks into the pretend mic (a second virtual cable), listens at the VaultAudio Mic and
//! measures the delay and the holes. probe <seconds> <"play" device text> <"listen" device text> [out.wav]
#[cfg(windows)]
fn main() {
    use std::time::{Duration, Instant};
    use va::win::{engine, sound};
    use windows::Win32::Media::Audio::*;
    sound::com();
    let a: Vec<String> = std::env::args().collect();
    if a.len() < 4 {
        for f in [eRender, eCapture] {
            for d in sound::list(f) {
                println!("{} {:?} default={} at {} Hz", if f == eRender { "out" } else { "in " }, d.name, d.default, sound::rate(&d.id));
                if a.get(1).is_some_and(|a| a == "48k") {
                    println!("    to 48 kHz: {}", sound::to_48k(&d.id));
                }
            }
        }
        return;
    }
    let secs: f32 = a[1].parse().unwrap();
    let find = |f, t: &str| sound::list(f).into_iter().find(|d| d.name.contains(t)).map(|d| sound::open(&d.id).unwrap()).unwrap_or_else(|| panic!("no {t}"));
    let out = engine::Out::open(&find(eRender, &a[2]), 30.0).unwrap();
    let ear = engine::Mic::open(&find(eCapture, &a[3])).unwrap();
    // Speech-like noise that never repeats, so there's only one place where it fits.
    let mut seed = 77u32;
    let mut low = 0f32;
    let x: Vec<f32> = (0..(secs * 48000.0) as usize).map(|i| {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        low += ((seed as f32 / u32::MAX as f32 - 0.5) - low) * 0.12;
        low * 0.6 * (0.55 + 0.45 * (i as f32 / 48000.0 * 21.0).sin())
    }).collect();
    let mut got = vec![];
    let mut sent = 0;
    let mut began = None;
    let room = |o: &engine::Out| (o.size - unsafe { o.client.GetCurrentPadding().unwrap() }) as usize;
    let mut fill = |o: &engine::Out| {
        let n = room(o).min(x.len() - sent);
        o.write(n as u32, |i| [x[sent + i]; 2]).unwrap();
        sent += n;
    };
    fill(&out);
    let t = Instant::now();
    unsafe { out.client.Start().unwrap() };
    while t.elapsed().as_secs_f32() < secs - 0.5 {
        fill(&out);
        let n = got.len();
        ear.read(&mut got).unwrap();
        if began.is_none() && got.len() > n {
            began = Some((t.elapsed().as_secs_f32() * 48000.0) as i64 - got.len() as i64);
        }
        std::thread::sleep(Duration::from_millis(2));
    }
    let start = began.unwrap_or(0);
    println!("heard {} samples, loudness {:.4}", got.len(), va::dsp::basic::rms(&got));
    if let Some(f) = a.get(4) {
        let raw = |v: &[f32]| v.iter().flat_map(|s| ((s * 32767.0) as i16).to_le_bytes()).collect::<Vec<u8>>();
        std::fs::write(format!("{f}.heard.raw"), raw(&got)).unwrap();
        std::fs::write(format!("{f}.said.raw"), raw(&x)).unwrap();
        println!("started at {start}");
    }
    // Where does a piece of what we said come back?
    let mut last = None;
    for at in (2..secs as usize - 2).map(|s| s * 48000) {
        let piece = &x[at..at + 1440];
        let (mut best, mut lag) = (0f32, 0i64);
        for l in (-9600..72000i64).filter(|_| at / 48000 % 2 == 0) {
            let s = at as i64 + l - start;
            if s < 0 || s as usize + 1440 > got.len() {
                continue;
            }
            let y = &got[s as usize..][..1440];
            let (mut c, mut e) = (0f32, 1e-9f32);
            for i in (0..1440).step_by(2) {
                c += piece[i] * y[i];
                e += y[i] * y[i];
            }
            let c = c.abs() / e.sqrt();
            if c > best {
                (best, lag) = (c, l);
            }
        }
        if best == 0.0 {
            continue;
        }
        let p = piece.iter().step_by(2).map(|s| s * s).sum::<f32>().sqrt();
        println!("second {:2}: {:6.1} ms, match {:.2}{}", at / 48000, lag as f32 / 48.0, best / p, last.map(|l: i64| format!(", moved {:+.1} ms", (lag - l) as f32 / 48.0)).unwrap_or_default());
        last = Some(lag);
    }
    let quiet = got[got.len() / 5..].chunks(48).filter(|c| c.iter().all(|s| s.abs() < 1e-7)).count();
    println!("silent milliseconds in the middle: {quiet}");
}
#[cfg(not(windows))]
fn main() {}
