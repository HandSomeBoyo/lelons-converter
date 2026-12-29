//! VB-CABLE: the free virtual cable by VB-Audio that carries your voice to Discord and OBS. Its installer comes along
//! unchanged; only the label Windows shows in front of its name is ours ("VaultAudio Mic (VB-Audio Virtual Cable)").

use super::{sound, wide};
use std::path::PathBuf;
use std::time::{Duration, Instant};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Threading::{WaitForSingleObject, INFINITE};
use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};

pub const MIC: &str = "VaultAudio Mic";
pub const LINE: &str = "VaultAudio (don't pick this one)";
const LINE16: &str = "VaultAudio 16 (don't pick this one)";

fn setup() -> PathBuf {
    std::env::current_exe().unwrap_or_default().parent().map(|p| p.join("vb-cable").join("VBCABLE_Setup_x64.exe")).unwrap_or_default()
}

pub fn there() -> bool {
    sound::cable(eCapture).is_some() && sound::cable(eRender).is_some()
}

/// Runs in an administrator copy of the app (`VaultAudio.exe --cable install`). 0 is good.
pub fn work(what: &str) -> i32 {
    sound::com();
    let run = |arg: &str| std::process::Command::new(setup()).args([arg, "-h"]).current_dir(setup().parent().unwrap()).status();
    match what {
        "install" => {
            if !there() {
                // The driver makes itself the main speaker and mic. Remember what you had and put it back.
                let had = [eRender, eCapture].map(|f| sound::devices().map(|e| sound::default_id(&e, f)).unwrap_or_default());
                if let Err(e) = run("-i") {
                    eprintln!("couldn't start the VB-CABLE installer: {e}");
                    return 2;
                }
                let t = Instant::now();
                while !there() {
                    if t.elapsed() > Duration::from_secs(40) {
                        return 3; // (Windows wants a restart first)
                    }
                    std::thread::sleep(Duration::from_millis(300));
                }
                std::thread::sleep(Duration::from_millis(1500));
                for id in had.iter().filter(|h| !h.is_empty()) {
                    sound::set_default(id);
                }
            }
            label()
        }
        "label" => label(),
        "apo" => super::apo::install(),
        "remove" => {
            name("CABLE Output", "CABLE Input", "CABLE In 16 Ch");
            run("-u").map(|_| 0).unwrap_or(2)
        }
        _ => 1,
    }
}

fn label() -> i32 {
    if !there() {
        return 3;
    }
    name(MIC, LINE, LINE16)
}

fn name(mic: &str, line: &str, line16: &str) -> i32 {
    let Ok(e) = sound::devices() else { return 4 };
    let mut bad = 0;
    for f in [eCapture, eRender] {
        for d in sound::cables(&e, f) {
            sound::to_48k(&sound::id_of(&d));
            let now = sound::prop(&d, &sound::NAME);
            let n = if f == eCapture { mic } else if now.contains("16") { line16 } else { line };
            if now != n {
                if let Err(e) = sound::rename(&d, n) {
                    eprintln!("couldn't label it: {e}");
                    bad = 4;
                }
            }
        }
    }
    bad
}

/// Asks Windows for permission and runs `work` there. Waits, so not for the window's own thread.
pub fn ask(what: &str) -> i32 {
    let exe = wide(&std::env::current_exe().unwrap_or_default().to_string_lossy());
    let args = wide(&format!("--cable {what}"));
    let mut i = SHELLEXECUTEINFOW { cbSize: size_of::<SHELLEXECUTEINFOW>() as u32, fMask: SEE_MASK_NOCLOSEPROCESS, lpVerb: w!("runas"), lpFile: PCWSTR(exe.as_ptr()),
                                    lpParameters: PCWSTR(args.as_ptr()), ..Default::default() };
    unsafe {
        if ShellExecuteExW(&mut i).is_err() {
            return 5; // (you pressed No)
        }
        WaitForSingleObject(i.hProcess, INFINITE);
        let mut code = 1u32;
        let _ = windows::Win32::System::Threading::GetExitCodeProcess(i.hProcess, &mut code);
        let _ = CloseHandle(i.hProcess);
        code as i32
    }
}
