//! The headphone EQ. Windows has no EQ of its own, so this uses Equalizer APO (free, a separate program) when it's
//! installed: we write our own small file next to its settings, and it picks up changes right away.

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

pub fn text(eq: &[Point]) -> String {
    let mut s = String::from("# Made by VaultAudio. It writes this file again when you change your headphone sound.\r\n");
    let top = eq.iter().filter(|p| matches!(p.t.as_str(), "bell" | "low" | "high")).map(|p| p.g).fold(0.0, f32::max);
    if top > 0.0 {
        s += &format!("Preamp: -{:.1} dB\r\n", top * 0.7); // (room for the boost, or loud games crackle)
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

/// None is off. The answer is false when Windows didn't let us write there.
pub fn set(eq: Option<&[Point]>) -> bool {
    let Some(dir) = folder() else { return false };
    let mine = dir.join("vaultaudio.txt");
    if std::fs::write(&mine, text(eq.unwrap_or(&[]))).is_err() {
        return false;
    }
    let main = dir.join("config.txt");
    let old = std::fs::read_to_string(&main).unwrap_or_default();
    if eq.is_some() && !old.contains("vaultaudio.txt") {
        let gap = if old.is_empty() || old.ends_with('\n') { "" } else { "\r\n" };
        return std::fs::write(&main, format!("{old}{gap}Include: vaultaudio.txt\r\n")).is_ok();
    }
    true
}
