//! Windows' sound system (Core Audio): the devices and the apps that play sound.

use super::wide;
use serde::Serialize;
use std::collections::HashMap;
use windows::core::{interface, Interface, GUID, HRESULT, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, PROPERTYKEY};
use windows::Win32::Media::Audio::Endpoints::{IAudioEndpointVolume, IAudioMeterInformation};
use windows::Win32::Media::Audio::*;
use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
use windows::Win32::System::Com::StructuredStorage::{PropVariantClear, PROPVARIANT};
use windows::Win32::System::Com::*;
use windows::Win32::System::Diagnostics::ToolHelp::*;
use windows::Win32::System::Threading::*;

pub type Res<T> = windows::core::Result<T>;

const AUDIO: GUID = GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0);
/// "Headphones": the part people can rename.
pub const NAME: PROPERTYKEY = PROPERTYKEY { fmtid: AUDIO, pid: 2 };
/// "Headphones (BEACN Mic)"
const FULL: PROPERTYKEY = PROPERTYKEY { fmtid: AUDIO, pid: 14 };
/// "BEACN Mic"
const MAKER: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0x026e516e_b814_414b_83cd_856d6fef4822), pid: 2 };
/// What VB-CABLE calls itself. The name in front may be changed, this one never is.
pub const CABLE: &str = "VB-Audio Virtual Cable";

/// Not in Microsoft's documents, but it's what every volume mixer uses to change the default device.
#[interface("f8679f50-850a-41cf-9c72-430f290290c8")]
unsafe trait IPolicyConfig: windows::core::IUnknown {
    fn r3(&self) -> HRESULT;
    fn device_format(&self, id: PCWSTR, factory: i32, out: *mut *mut WAVEFORMATEX) -> HRESULT;
    fn r5(&self) -> HRESULT;
    fn set_device_format(&self, id: PCWSTR, dev: *const WAVEFORMATEX, mix: *const WAVEFORMATEX) -> HRESULT;
    fn r7(&self) -> HRESULT;
    fn r8(&self) -> HRESULT;
    fn r9(&self) -> HRESULT;
    fn r10(&self) -> HRESULT;
    fn r11(&self) -> HRESULT;
    fn r12(&self) -> HRESULT;
    fn set_default(&self, id: PCWSTR, role: u32) -> HRESULT;
}
const POLICY: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

pub fn com() {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
}

fn text(p: PWSTR) -> String {
    unsafe {
        let s = p.to_string().unwrap_or_default();
        CoTaskMemFree(Some(p.0 as _));
        s
    }
}

pub fn devices() -> Res<IMMDeviceEnumerator> {
    unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Device {
    pub id: String,
    pub name: String,
    /// The same without the maker: "Headphones".
    pub label: String,
    pub maker: String,
    pub default: bool,
}

impl Device {
    pub fn is_cable(&self) -> bool {
        self.maker.contains(CABLE)
    }
}

pub fn prop(d: &IMMDevice, key: &PROPERTYKEY) -> String {
    unsafe {
        let Ok(store) = d.OpenPropertyStore(STGM_READ) else { return String::new() };
        let Ok(mut v) = store.GetValue(key) else { return String::new() };
        // (VT_LPWSTR = 31: type, three spare numbers, then the pointer)
        let raw = &v as *const PROPVARIANT as *const u16;
        let s = if *raw == 31 { PWSTR(*(raw.add(4) as *const *mut u16)).to_string().unwrap_or_default() } else { String::new() };
        let _ = PropVariantClear(&mut v);
        s
    }
}

pub fn id_of(d: &IMMDevice) -> String {
    unsafe { d.GetId().map(text).unwrap_or_default() }
}

pub fn default_id(e: &IMMDeviceEnumerator, flow: EDataFlow) -> String {
    unsafe { e.GetDefaultAudioEndpoint(flow, eConsole).map(|d| id_of(&d)).unwrap_or_default() }
}

pub fn list(flow: EDataFlow) -> Vec<Device> {
    let Ok(e) = devices() else { return vec![] };
    let main = default_id(&e, flow);
    all(&e, flow)
        .iter()
        .map(|d| {
            let id = id_of(d);
            Device { default: id == main, name: prop(d, &FULL), label: prop(d, &NAME), maker: prop(d, &MAKER), id }
        })
        .collect()
}

pub fn all(e: &IMMDeviceEnumerator, flow: EDataFlow) -> Vec<IMMDevice> {
    unsafe {
        let Ok(c) = e.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE) else { return vec![] };
        (0..c.GetCount().unwrap_or(0)).filter_map(|i| c.Item(i).ok()).collect()
    }
}

pub fn open(id: &str) -> Res<IMMDevice> {
    let w = wide(id);
    unsafe { devices()?.GetDevice(PCWSTR(w.as_ptr())) }
}

/// VB-CABLE's side for us (Render: we play the voice into it) or for Discord (Capture: it listens there).
pub fn cable(flow: EDataFlow) -> Option<IMMDevice> {
    let e = devices().ok()?;
    // (its newest version has two speaker sides, one of them for 16 channels: the normal one comes first)
    cables(&e, flow).into_iter().min_by_key(|d| prop(d, &NAME).contains("16"))
}

pub fn cables(e: &IMMDeviceEnumerator, flow: EDataFlow) -> Vec<IMMDevice> {
    all(e, flow).into_iter().filter(|d| prop(d, &MAKER).contains(CABLE)).collect()
}

pub fn set_default(id: &str) -> bool {
    let w = wide(id);
    unsafe {
        let Ok(p) = CoCreateInstance::<_, IPolicyConfig>(&POLICY, None, CLSCTX_ALL) else { return false };
        // Games and music, and also calls.
        [0u32, 1, 2].iter().all(|r| p.set_default(PCWSTR(w.as_ptr()), *r).is_ok())
    }
}

/// How many samples a second a device runs at.
pub fn rate(id: &str) -> u32 {
    let w = wide(id);
    unsafe {
        let Ok(p) = CoCreateInstance::<_, IPolicyConfig>(&POLICY, None, CLSCTX_ALL) else { return 0 };
        let mut f = std::ptr::null_mut();
        if p.device_format(PCWSTR(w.as_ptr()), 0, &mut f).is_err() || f.is_null() {
            return 0;
        }
        let r = (*f).nSamplesPerSec;
        CoTaskMemFree(Some(f as _));
        r
    }
}

/// Both ends of the cable at 48 kHz, like the voice itself: nothing has to be converted on the way.
pub fn to_48k(id: &str) -> bool {
    let w = wide(id);
    unsafe {
        let Ok(p) = CoCreateInstance::<_, IPolicyConfig>(&POLICY, None, CLSCTX_ALL) else { return false };
        let mut f = std::ptr::null_mut();
        if p.device_format(PCWSTR(w.as_ptr()), 0, &mut f).is_err() || f.is_null() {
            return false;
        }
        let mut ok = true;
        if (*f).nSamplesPerSec != 48000 {
            (*f).nSamplesPerSec = 48000;
            (*f).nAvgBytesPerSec = 48000 * (*f).nBlockAlign as u32;
            ok = p.set_device_format(PCWSTR(w.as_ptr()), f, f).is_ok();
        }
        CoTaskMemFree(Some(f as _));
        ok
    }
}

/// Puts a new label in front of a device's name. Needs administrator.
pub fn rename(d: &IMMDevice, label: &str) -> Res<()> {
    let w = wide(label);
    unsafe {
        let store = d.OpenPropertyStore(STGM_READWRITE)?;
        let mut raw = [0u64; 3];
        raw[0] = 31;
        raw[1] = w.as_ptr() as u64;
        // (ManuallyDrop: the text is ours, Windows makes its own copy)
        let v = std::mem::ManuallyDrop::new(std::mem::transmute_copy::<[u64; 3], PROPVARIANT>(&raw));
        store.SetValue(&NAME, &*v)?;
        store.Commit()
    }
}

pub struct Master {
    pub id: String,
    vol: IAudioEndpointVolume,
    pub meter: IAudioMeterInformation,
}

impl Master {
    pub fn open(d: &IMMDevice) -> Res<Self> {
        unsafe { Ok(Master { id: id_of(d), vol: d.Activate(CLSCTX_ALL, None)?, meter: d.Activate(CLSCTX_ALL, None)? }) }
    }
    pub fn get(&self) -> (f32, bool) {
        unsafe { (self.vol.GetMasterVolumeLevelScalar().unwrap_or(0.0), self.vol.GetMute().map(|b| b.as_bool()).unwrap_or(false)) }
    }
    pub fn set(&self, v: f32, muted: bool) {
        unsafe {
            let _ = self.vol.SetMasterVolumeLevelScalar(v.clamp(0.0, 1.0), std::ptr::null());
            let _ = self.vol.SetMute(muted, std::ptr::null());
        }
    }
}

pub struct Session {
    pub key: String,
    pub path: String,
    pub vol: ISimpleAudioVolume,
    pub meter: IAudioMeterInformation,
    pub playing: bool,
}

struct Procs(HashMap<u32, (u32, String)>);

impl Procs {
    fn now() -> Self {
        let mut out = HashMap::new();
        unsafe {
            if let Ok(h) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) {
                let mut p = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
                let mut ok = Process32FirstW(h, &mut p).is_ok();
                while ok {
                    let n = p.szExeFile.iter().position(|c| *c == 0).unwrap_or(260);
                    out.insert(p.th32ProcessID, (p.th32ParentProcessID, String::from_utf16_lossy(&p.szExeFile[..n]).to_lowercase()));
                    ok = Process32NextW(h, &mut p).is_ok();
                }
                let _ = CloseHandle(h);
            }
        }
        Procs(out)
    }
    /// Apps made with Edge's web part (like VaultHub) play sound from "msedgewebview2": find the app itself.
    fn owner(&self, mut pid: u32) -> u32 {
        for _ in 0..12 {
            match self.0.get(&pid) {
                Some((up, exe)) if exe == "msedgewebview2.exe" && *up != pid => pid = *up,
                _ => break,
            }
        }
        pid
    }
}

fn exe_path(pid: u32) -> String {
    unsafe {
        let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return String::new() };
        let mut buf = [0u16; 1024];
        let mut n = 1024;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut n).is_ok();
        let _ = CloseHandle(h);
        if ok { String::from_utf16_lossy(&buf[..n as usize]) } else { String::new() }
    }
}

/// Everything that plays (or can play) sound on this device right now.
pub fn sessions(d: &IMMDevice) -> Vec<Session> {
    let mut out = vec![];
    let mut procs: Option<Procs> = None;
    let me = std::process::id();
    unsafe {
        let Ok(m) = d.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { return out };
        let Ok(list) = m.GetSessionEnumerator() else { return out };
        for i in 0..list.GetCount().unwrap_or(0) {
            let Ok(s) = list.GetSession(i).and_then(|s| s.cast::<IAudioSessionControl2>()) else { continue };
            let state = s.GetState().unwrap_or(AudioSessionStateExpired);
            if state == AudioSessionStateExpired {
                continue;
            }
            let (key, path) = if s.IsSystemSoundsSession().0 == 0 {
                ("system".to_string(), String::new())
            } else {
                let mut pid = s.GetProcessId().unwrap_or(0);
                let p = procs.get_or_insert_with(Procs::now);
                pid = p.owner(pid);
                if pid == me || pid == 0 {
                    continue;
                }
                let path = exe_path(pid);
                if path.is_empty() {
                    continue;
                }
                (path.to_lowercase(), path)
            };
            if let (Ok(vol), Ok(meter)) = (s.cast(), s.cast()) {
                out.push(Session { key, path, vol, meter, playing: state == AudioSessionStateActive });
            }
        }
    }
    out
}

/// Is any other app listening to (or playing on) this device?
pub fn in_use(d: &IMMDevice) -> bool {
    let me = std::process::id();
    unsafe {
        let Ok(m) = d.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { return false };
        let Ok(list) = m.GetSessionEnumerator() else { return false };
        (0..list.GetCount().unwrap_or(0)).any(|i| {
            list.GetSession(i).and_then(|s| s.cast::<IAudioSessionControl2>()).is_ok_and(|s| {
                s.GetState().is_ok_and(|x| x == AudioSessionStateActive) && s.GetProcessId().unwrap_or(0) != me
            })
        })
    }
}

/// "Discord" instead of "discord.exe".
pub fn app_name(path: &str) -> String {
    let file = path.rsplit('\\').next().unwrap_or(path);
    let stem = file.strip_suffix(".exe").or(file.strip_suffix(".EXE")).unwrap_or(file).to_string();
    match stem.to_lowercase().as_str() {
        "javaw" | "java" => return "Minecraft".into(), // (Java says "OpenJDK Platform binary")
        "msedge" => return "Edge".into(),
        "chrome" => return "Chrome".into(),
        "obs64" | "obs32" => return "OBS".into(),
        _ => {}
    }
    let w = wide(path);
    unsafe {
        let size = GetFileVersionInfoSizeW(PCWSTR(w.as_ptr()), None);
        if size > 0 {
            let mut data = vec![0u8; size as usize];
            if GetFileVersionInfoW(PCWSTR(w.as_ptr()), None, size, data.as_mut_ptr() as _).is_ok() {
                let mut langs = vec!["040904b0".to_string(), "040904e4".into(), "000004b0".into()];
                let (mut p, mut n) = (std::ptr::null_mut(), 0u32);
                let q = wide("\\VarFileInfo\\Translation");
                if VerQueryValueW(data.as_ptr() as _, PCWSTR(q.as_ptr()), &mut p, &mut n).as_bool() && n >= 4 {
                    let t = p as *const u16;
                    langs.insert(0, format!("{:04x}{:04x}", *t, *t.add(1)));
                }
                for l in langs {
                    let q = wide(&format!("\\StringFileInfo\\{l}\\FileDescription"));
                    if VerQueryValueW(data.as_ptr() as _, PCWSTR(q.as_ptr()), &mut p, &mut n).as_bool() && n > 1 {
                        let s = String::from_utf16_lossy(std::slice::from_raw_parts(p as *const u16, n as usize));
                        let s = s.trim_matches(['\0', ' ']);
                        if !s.is_empty() && s.chars().count() <= 32 {
                            return s.to_string();
                        }
                    }
                }
            }
        }
    }
    let mut c = stem.chars();
    c.next().map(|f| f.to_uppercase().chain(c).collect()).unwrap_or_default()
}
