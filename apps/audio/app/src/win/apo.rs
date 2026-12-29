//! The headphone EQ and Boost. Windows has no EQ of its own, so this uses Equalizer APO (free, a separate program):
//! we write our own small file next to its settings, and it picks up changes right away. VaultAudio can install it
//! for you (`install`, in the administrator copy): the official installer, checked against the one we tested.

use super::reg_read;
use crate::dsp::Point;
use std::path::PathBuf;
use windows::Win32::System::Registry::HKEY_LOCAL_MACHINE;

fn folder() -> Option<PathBuf> {
    let p = PathBuf::from(reg_read(HKEY_LOCAL_MACHINE, "SOFTWARE\\EqualizerAPO", "ConfigPath")?);
    p.is_dir().then_some(p)
}

pub fn there() -> bool {
    folder().is_some()
}

/// The most Boost there is, in dB. More than this crackles on almost everything.
pub const MAX_BOOST: f32 = 12.0;

/// How much the whole sound goes up or down: your Boost, minus a little room when the EQ lifts something a lot.
/// (It used to take back most of every lift, so turning up Bass made everything else quieter instead.)
pub fn preamp(eq: &[Point], boost: f32) -> f32 {
    let top = eq.iter().filter(|p| matches!(p.t.as_str(), "bell" | "low" | "high")).map(|p| p.g).fold(0.0, f32::max);
    boost.clamp(0.0, MAX_BOOST) - (top - 6.0).max(0.0) * 0.5
}

pub fn text(eq: &[Point], boost: f32) -> String {
    let mut s = String::from("# Made by VaultAudio. It writes this file again when you change your headphone sound.\r\n");
    let pre = preamp(eq, boost);
    if pre.abs() >= 0.05 {
        s += &format!("Preamp: {pre:+.1} dB\r\n");
    }
    for p in eq {
        let (f, g, q) = (p.f, p.g, p.q);
        let l = match p.t.as_str() {
            "hp" => format!("HPQ Fc {f:.0} Hz Q {q:.2}"),
            "lp" => format!("LPQ Fc {f:.0} Hz Q {q:.2}"),
            "notch" => format!("NO Fc {f:.0} Hz Q {q:.2}"),
            "low" => format!("LSC Fc {f:.0} Hz Gain {g:.1} dB Q {q:.2}"),
            "high" => format!("HSC Fc {f:.0} Hz Gain {g:.1} dB Q {q:.2}"),
            _ => format!("PK Fc {f:.0} Hz Gain {g:.1} dB Q {q:.2}"),
        };
        s += &format!("Filter: ON {l}\r\n");
    }
    s
}

/// EQ None is off, Boost 0 is off. The answer is false when Windows didn't let us write there.
pub fn set(eq: Option<&[Point]>, boost: f32) -> bool {
    let Some(dir) = folder() else { return false };
    let mine = dir.join("vaultaudio.txt");
    if std::fs::write(&mine, text(eq.unwrap_or(&[]), boost)).is_err() {
        return false;
    }
    let main = dir.join("config.txt");
    let old = std::fs::read_to_string(&main).unwrap_or_default();
    if (eq.is_some() || boost > 0.0) && !old.contains("vaultaudio.txt") {
        let gap = if old.is_empty() || old.ends_with('\n') { "" } else { "\r\n" };
        return std::fs::write(&main, format!("{old}{gap}Include: vaultaudio.txt\r\n")).is_ok();
    }
    true
}

const URL: &str = "https://sourceforge.net/projects/equalizerapo/files/1.4.2/EqualizerAPO-x64-1.4.2.exe/download";
/// Equalizer APO 1.4.2 64-bit, as SourceForge gives it (its SHA-1 f599c3a1... matches the one SourceForge lists).
const SHA256: &str = "7403BE7427BBE1936A40DDED082829B6E217FC4F5990FEE5CBA501F0AE055AFA";

#[cfg(windows)]
fn quiet(c: &mut std::process::Command) -> &mut std::process::Command {
    use std::os::windows::process::CommandExt;
    c.creation_flags(0x0800_0000) // (no black window popping up)
}

fn running(exe: &str) -> bool {
    let out = quiet(std::process::Command::new("tasklist").args(["/FI", &format!("IMAGENAME eq {exe}"), "/NH"])).output();
    out.map(|o| String::from_utf8_lossy(&o.stdout).to_lowercase().contains(&exe.to_lowercase())).unwrap_or(false)
}

/// Runs in the administrator copy (`VaultAudio.exe --cable apo`). 0: installed, and you went through its device list.
/// 8: it's there and its device list is open now, so you can tick your headphones. 6: couldn't download it, 7: the download wasn't the right file, 2/3: the install failed.
pub fn install() -> i32 {
    if !there() {
        let f = std::env::temp_dir().join("VaultAudio-EqualizerAPO-1.4.2.exe");
        let _ = std::fs::remove_file(&f);
        let got = quiet(std::process::Command::new("curl.exe").args(["-fsSL", "--retry", "3", "-o"]).arg(&f).arg(URL)).status();
        if !got.is_ok_and(|s| s.success()) || !f.is_file() {
            return 6;
        }
        // Windows' own certutil gives the fingerprint (on some lines, sometimes with spaces in it).
        let hash = quiet(std::process::Command::new("certutil.exe").args(["-hashfile"]).arg(&f).arg("SHA256")).output();
        let said = hash.map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
        let _ = std::fs::write(std::env::temp_dir().join("VaultAudio-apo.log"), &said);
        if !said.to_uppercase().replace(' ', "").contains(SHA256) {
            let _ = std::fs::remove_file(&f);
            return 7;
        }
        // Its installer opens its own list of devices near the end and waits there until you press OK.
        let Ok(mut run) = std::process::Command::new(&f).arg("/S").spawn() else { return 2 };
        let mut shown = false;
        loop {
            match run.try_wait() {
                Ok(Some(_)) => break,
                Ok(None) => shown = shown || running("DeviceSelector.exe") || running("Configurator.exe"),
                Err(_) => break,
            }
            std::thread::sleep(std::time::Duration::from_millis(700));
        }
        let _ = std::fs::remove_file(&f);
        let t = std::time::Instant::now();
        while !there() {
            if t.elapsed() > std::time::Duration::from_secs(20) {
                return 3;
            }
            std::thread::sleep(std::time::Duration::from_millis(300));
        }
        if shown {
            return 0; // (you already ticked your headphones in it)
        }
    }
    // Its list of devices, where you tick your headphones, when the installer didn't show it (or it was already there).
    if !running("DeviceSelector.exe") && !running("Configurator.exe") {
        if let Some(home) = folder().and_then(|c| c.parent().map(|p| p.to_path_buf())) {
            if let Some(p) = ["DeviceSelector.exe", "Configurator.exe"].iter().map(|n| home.join(n)).find(|p| p.is_file()) {
                let _ = std::process::Command::new(p).spawn();
            }
        }
    }
    8
}
