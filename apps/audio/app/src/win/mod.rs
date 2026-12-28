//! Everything that talks to Windows.
pub mod apo;
pub mod app;
pub mod cable;
pub mod engine;
pub mod icon;
pub mod keys;
pub mod mixer;
pub mod sound;
pub mod state;

use windows::core::PCWSTR;
use windows::Win32::System::Registry::*;

pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

pub fn reg_read(root: HKEY, key: &str, name: &str) -> Option<String> {
    let (k, n) = (wide(key), wide(name));
    let mut buf = [0u16; 1024];
    let mut size = 2048u32;
    let r = unsafe { RegGetValueW(root, PCWSTR(k.as_ptr()), PCWSTR(n.as_ptr()), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as _), Some(&mut size)) };
    r.is_ok().then(|| String::from_utf16_lossy(&buf[..(size as usize / 2).saturating_sub(1)]))
}

/// Writes (or with None removes) a text value for this Windows user.
pub fn reg_write(key: &str, name: &str, value: Option<&str>) -> bool {
    let (k, n) = (wide(key), wide(name));
    unsafe {
        match value {
            Some(v) => {
                let v = wide(v);
                RegSetKeyValueW(HKEY_CURRENT_USER, PCWSTR(k.as_ptr()), PCWSTR(n.as_ptr()), REG_SZ.0, Some(v.as_ptr() as _), v.len() as u32 * 2).is_ok()
            }
            None => RegDeleteKeyValueW(HKEY_CURRENT_USER, PCWSTR(k.as_ptr()), PCWSTR(n.as_ptr())).is_ok(),
        }
    }
}
