//! Hotkeys that work while you're in a game.

use std::sync::mpsc::{channel, Sender};
use std::time::Duration;
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

/// "F6", "Ctrl+Shift+M"... Plain letters and numbers aren't allowed: you couldn't type them anymore.
pub fn parse(s: &str) -> Option<(HOT_KEY_MODIFIERS, u32)> {
    let mut m = HOT_KEY_MODIFIERS(0);
    let mut k = 0;
    for p in s.split('+').map(str::trim) {
        match p {
            "Ctrl" => m |= MOD_CONTROL,
            "Alt" => m |= MOD_ALT,
            "Shift" => m |= MOD_SHIFT,
            _ => {
                k = match p {
                    "Pause" => 0x13,
                    "PageUp" => 0x21,
                    "PageDown" => 0x22,
                    "End" => 0x23,
                    "Home" => 0x24,
                    "Insert" => 0x2D,
                    "Delete" => 0x2E,
                    "ScrollLock" => 0x91,
                    "ArrowLeft" => 0x25,
                    "ArrowUp" => 0x26,
                    "ArrowRight" => 0x27,
                    "ArrowDown" => 0x28,
                    _ if p.starts_with("Num ") => 0x60 + p[4..].parse::<u32>().ok().filter(|n| *n < 10)?,
                    _ if p.len() > 1 && p.starts_with('F') => 0x6F + p[1..].parse::<u32>().ok().filter(|n| (1..=24).contains(n))?,
                    _ if p.len() == 1 && p.as_bytes()[0].is_ascii_alphanumeric() => p.to_uppercase().as_bytes()[0] as u32,
                    _ => return None,
                }
            }
        }
    }
    let typed = (0x30..=0x5A).contains(&k) || (0x21..=0x2E).contains(&k);
    (k > 0 && !(typed && !m.contains(MOD_CONTROL) && !m.contains(MOD_ALT))).then_some((m, k))
}

pub struct Keys {
    tx: Sender<Vec<(String, bool)>>,
    thread: u32,
}

impl Keys {
    /// `hit` gets the number of the key in the list, and whether it went down or (for hold keys) up again.
    /// `taken` gets the keys another program already uses.
    pub fn start(hit: impl Fn(usize, bool) + Send + 'static, taken: impl Fn(Vec<String>) + Send + 'static) -> Self {
        let (tx, rx) = channel::<Vec<(String, bool)>>();
        let (id_tx, id_rx) = channel();
        std::thread::Builder::new().name("keys".into()).spawn(move || unsafe {
            let mut msg = MSG::default();
            let _ = PeekMessageW(&mut msg, None, WM_USER, WM_USER, PM_NOREMOVE); // (makes the thread's queue)
            let _ = id_tx.send(GetCurrentThreadId());
            let mut now: Vec<(String, bool)> = vec![];
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                match msg.message {
                    WM_APP => {
                        let Some(new) = rx.try_iter().last() else { continue };
                        for i in 0..now.len() {
                            let _ = UnregisterHotKey(None, i as i32);
                        }
                        now = new;
                        let bad: Vec<String> = now.iter().enumerate().filter(|(i, (k, _))| {
                            parse(k).is_none_or(|(m, vk)| RegisterHotKey(None, *i as i32, m | MOD_NOREPEAT, vk).is_err())
                        }).map(|(_, (k, _))| k.clone()).collect();
                        taken(bad);
                    }
                    WM_HOTKEY => {
                        let i = msg.wParam.0;
                        let Some((k, hold)) = now.get(i) else { continue };
                        hit(i, true);
                        if let (true, Some((_, vk))) = (*hold, parse(k)) {
                            while GetAsyncKeyState(vk as i32) < 0 {
                                std::thread::sleep(Duration::from_millis(12));
                            }
                            hit(i, false);
                        }
                    }
                    _ => {}
                }
            }
        }).unwrap();
        Keys { tx, thread: id_rx.recv().unwrap_or(0) }
    }

    pub fn set(&self, list: Vec<(String, bool)>) {
        let _ = self.tx.send(list);
        unsafe {
            let _ = PostThreadMessageW(self.thread, WM_APP, Default::default(), Default::default());
        }
    }
}
