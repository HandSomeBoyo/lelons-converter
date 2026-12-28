//! VaultAudio. `dsp` is the sound itself (works anywhere), `win` is everything that talks to Windows.
pub mod dsp;
#[cfg(windows)]
pub mod win;
