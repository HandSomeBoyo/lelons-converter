//! The app around the sound: the window, the volume pop-up, the icon by the clock, and who tells what to whom.
//! The window is a web page (ui/index.html). It only exists while it's open, so hidden in the background
//! VaultAudio is just this small program.

use super::{apo, cable, engine, keys, mixer, reg_read, reg_write, sound, state, wide};
use crate::dsp::{Clean, Point, Voice};
use serde_json::{json, Value};
use std::borrow::Cow;
use std::path::PathBuf;
use std::sync::mpsc::Sender;
use std::time::{Duration, Instant};
use tao::dpi::{LogicalSize, PhysicalPosition, PhysicalSize};
use tao::event::{Event, StartCause, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy, EventLoopWindowTarget};
use tao::platform::windows::{WindowBuilderExtWindows, WindowExtWindows};
use tao::window::{Window, WindowBuilder};
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HWND, RECT, WAIT_OBJECT_0};
use windows::Win32::System::Registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
use windows::Win32::System::Threading::{CreateEventW, CreateMutexW, SetEvent, WaitForSingleObject, INFINITE};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::*;
use wry::{WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows};

const RUN: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const VERSION: &str = env!("CARGO_PKG_VERSION");

enum Msg {
    Page(bool, String), // (from the pop-up?, what)
    Tell(Value),
    Key(usize, bool),
    Show,
    Pop,
    Mute,
    Quit,
    CableDone(String, i32),
}

struct View {
    web: WebView,
    win: Window,
    _ctx: WebContext,
    ready: bool,
    at: Instant,
}

struct App {
    st: state::State,
    dirty: Option<Instant>,
    main: Option<View>,
    pop: Option<View>,
    pop_gone: Instant,
    mix: Sender<mixer::Do>,
    voice: engine::Handle,
    keys: keys::Keys,
    px: EventLoopProxy<Msg>,
}

pub fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().is_some_and(|a| a == "--cable") {
        std::process::exit(cable::work(args.get(1).map(String::as_str).unwrap_or("")));
    }
    let hidden = args.iter().any(|a| a == "--hidden");
    unsafe {
        // Only one VaultAudio at a time: a second one just opens the window of the first.
        let wake = CreateEventW(None, false, false, w!("Local\\VaultAudioShow")).unwrap();
        let _one = CreateMutexW(None, true, w!("Local\\VaultAudio"));
        if GetLastError() == ERROR_ALREADY_EXISTS {
            let _ = SetEvent(wake);
            return;
        }
        let wake = wake.0 as usize;
        run(hidden, wake);
    }
}

fn run(hidden: bool, wake: usize) {
    let ev = EventLoopBuilder::<Msg>::with_user_event().build();
    let px = ev.create_proxy();
    let send = |p: &EventLoopProxy<Msg>| {
        let p = p.clone();
        move |m: Msg| {
            let _ = p.send_event(m);
        }
    };
    {
        let s = send(&px);
        std::thread::spawn(move || unsafe {
            while WaitForSingleObject(windows::Win32::Foundation::HANDLE(wake as _), INFINITE) == WAIT_OBJECT_0 {
                s(Msg::Show);
            }
        });
    }
    let (a, b, c, d) = (send(&px), send(&px), send(&px), send(&px));
    let mut app = App {
        st: state::load(),
        dirty: None,
        main: None,
        pop: None,
        pop_gone: Instant::now() - Duration::from_secs(5),
        mix: mixer::start(move |v| a(Msg::Tell(v))),
        voice: engine::start(move |v| b(Msg::Tell(v))),
        keys: keys::Keys::start(move |i, down| c(Msg::Key(i, down)), move |bad| d(Msg::Tell(json!({"t": "taken", "keys": bad})))),
        px: px.clone(),
    };
    app.apply();
    app.set_keys();
    let mut tray = None;
    let mut mute = None;
    ev.run(move |event, target, flow| {
        match event {
            Event::NewEvents(StartCause::Init) => {
                let open = MenuItem::new("Open VaultAudio", true, None);
                let m = MenuItem::new(if app.st.engine.muted { "Unmute my mic" } else { "Mute my mic" }, true, None);
                let quit = MenuItem::new("Quit (Discord won't hear you)", true, None);
                let menu = Menu::new();
                let _ = menu.append_items(&[&open, &m, &PredefinedMenuItem::separator(), &quit]);
                let ids = (open.id().clone(), m.id().clone(), quit.id().clone());
                let p = px.clone();
                MenuEvent::set_event_handler(Some(std::sync::Arc::new(move |e: MenuEvent| {
                    let _ = p.send_event(if e.id == ids.0 { Msg::Show } else if e.id == ids.1 { Msg::Mute } else if e.id == ids.2 { Msg::Quit } else { return });
                })));
                let p = px.clone();
                TrayIconEvent::set_event_handler(Some(move |e| match e {
                    TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } => {
                        let _ = p.send_event(Msg::Pop);
                    }
                    TrayIconEvent::DoubleClick { button: MouseButton::Left, .. } => {
                        let _ = p.send_event(Msg::Show);
                    }
                    _ => {}
                }));
                mute = Some(m);
                tray = TrayIconBuilder::new().with_menu(Box::new(menu)).with_menu_on_left_click(false).with_tooltip("VaultAudio").with_icon(tray_icon(app.st.engine.muted)).build().ok();
                if !hidden {
                    app.show(target);
                }
            }
            Event::UserEvent(m) => match m {
                Msg::Page(pop, s) => app.page(pop, &s),
                Msg::Tell(v) => app.tell(v),
                Msg::Key(i, down) => app.key(i, down, target),
                Msg::Show => app.show(target),
                Msg::Pop => app.popup(target),
                Msg::Mute => app.mute(!app.st.engine.muted),
                Msg::CableDone(what, code) => {
                    let _ = app.mix.send(mixer::Do::Devices);
                    let _ = app.voice.tx.send(engine::Do::Wake);
                    if what == "apo" {
                        if code == 0 || code == 8 {
                            apo::set(app.st.heq_on.then_some(&app.st.heq[..]), app.st.boost);
                        }
                        app.tell(json!({"t": "apo_done", "code": code, "there": apo::there()}));
                    } else {
                        app.tell(json!({"t": "cable", "what": what, "code": code, "there": cable::there()}));
                    }
                }
                Msg::Quit => {
                    if app.dirty.is_some() {
                        state::save(&app.st);
                    }
                    tray = None;
                    *flow = ControlFlow::Exit;
                    return;
                }
            },
            Event::WindowEvent { window_id, event, .. } => {
                let is = |v: &Option<View>| v.as_ref().is_some_and(|v| v.win.id() == window_id);
                match event {
                    WindowEvent::CloseRequested if is(&app.main) => {
                        app.st.ui["win"] = app.main.as_ref().map(|v| {
                            let s: LogicalSize<f64> = v.win.inner_size().to_logical(v.win.scale_factor());
                            json!([s.width, s.height, v.win.is_maximized()])
                        }).into();
                        app.main = None;
                        app.dirty = Some(Instant::now());
                        app.st.engine.hear = false;
                        app.st.engine.me = None;
                        app.apply();
                        app.looked_away();
                    }
                    WindowEvent::Focused(false) if is(&app.pop) => {
                        if app.pop.as_ref().is_some_and(|p| p.at.elapsed() > Duration::from_millis(400)) {
                            app.pop = None;
                            app.pop_gone = Instant::now();
                            app.looked_away();
                        }
                    }
                    WindowEvent::Resized(s) if is(&app.main) => {
                        // Minimized: nobody is looking.
                        let away = s.width == 0;
                        app.main.as_ref().map(|v| v.web.evaluate_script(&format!("va&&va({{t:'away',on:{away}}})")));
                        if away {
                            app.looked_away();
                        }
                    }
                    _ => {}
                }
            }
            _ => {}
        }
        if let (Some(m), Some(t)) = (&mute, &tray) {
            let text = if app.st.engine.muted { "Unmute my mic" } else { "Mute my mic" };
            if m.text() != text {
                m.set_text(text);
                let _ = t.set_icon(Some(tray_icon(app.st.engine.muted)));
                let _ = t.set_tooltip(Some(if app.st.engine.muted { "VaultAudio, your mic is muted" } else { "VaultAudio" }));
            }
        }
        *flow = match app.dirty {
            Some(t) if t.elapsed() > Duration::from_millis(800) => {
                state::save(&app.st);
                app.dirty = None;
                ControlFlow::Wait
            }
            Some(t) => ControlFlow::WaitUntil(t + Duration::from_millis(820)),
            None => ControlFlow::Wait,
        };
    });
}

/// Five sound bars, red when your mic is muted.
fn tray_icon(muted: bool) -> tray_icon::Icon {
    const N: usize = 32;
    let mut px = vec![0u8; N * N * 4];
    let c = if muted { [235, 77, 75, 255] } else { [255, 255, 255, 255] };
    for (x0, h) in [(2, 10), (8, 20), (14, 30), (20, 16), (26, 8)] {
        for x in x0..x0 + 4 {
            for y in (N - h) / 2..(N + h) / 2 {
                let edge = (y == (N - h) / 2 || y + 1 == (N + h) / 2) && (x == x0 || x == x0 + 3);
                if !edge {
                    px[(y * N + x) * 4..][..4].copy_from_slice(&c);
                }
            }
        }
    }
    tray_icon::Icon::from_rgba(px, N as u32, N as u32).unwrap()
}

fn page(pop: bool, px: EventLoopProxy<Msg>, win: Window) -> Option<View> {
    let mut ctx = WebContext::new(Some(state::folder().join("web")));
    let web = WebViewBuilder::new_with_web_context(&mut ctx)
        .with_custom_protocol("va".into(), |_, r| {
            let (kind, body): (&str, Cow<'static, [u8]>) = match r.uri().path() {
                "/" | "/index.html" => ("text/html; charset=utf-8", Cow::Borrowed(include_bytes!("../../ui/index.html"))),
                "/dunes.jpg" => ("image/jpeg", Cow::Borrowed(include_bytes!("../../ui/dunes.jpg"))),
                "/dunes-soft.jpg" => ("image/jpeg", Cow::Borrowed(include_bytes!("../../ui/dunes-soft.jpg"))),
                "/inter.woff2" => ("font/woff2", Cow::Borrowed(include_bytes!("../../ui/inter.woff2"))),
                _ => return wry::http::Response::builder().status(404).body(Cow::Borrowed(&[][..])).unwrap(),
            };
            wry::http::Response::builder().header("Content-Type", kind).header("Cache-Control", "no-store").body(body).unwrap()
        })
        .with_ipc_handler(move |r| {
            let _ = px.send_event(Msg::Page(pop, r.into_body()));
        })
        .with_navigation_handler(|u| u.starts_with("http://va.localhost") || u.starts_with("va:"))
        .with_additional_browser_args(format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection{}",
                                              std::env::var("VAULTAUDIO_DEBUG").map(|p| format!(" --remote-debugging-port={p}")).unwrap_or_default())) // (for the Windows check)
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .with_background_color((12, 12, 14, 255))
        .with_hotkeys_zoom(false)
        .with_browser_accelerator_keys(false)
        .with_default_context_menus(false)
        .with_url(if pop { "va://localhost/?pop" } else { "va://localhost/" })
        .build(&win);
    match web {
        Ok(web) => Some(View { web, win, _ctx: ctx, ready: false, at: Instant::now() }),
        Err(e) => {
            let t = wide(&format!("VaultAudio couldn't open its window. It needs Microsoft Edge WebView2, which normally comes with Windows.\n\n{e}"));
            unsafe { MessageBoxW(None, PCWSTR(t.as_ptr()), w!("VaultAudio"), MB_OK | MB_ICONWARNING) };
            None
        }
    }
}

/// The main screen without the taskbar.
fn work_area() -> RECT {
    let mut r = RECT::default();
    unsafe {
        let _ = SystemParametersInfoW(SPI_GETWORKAREA, 0, Some(&mut r as *mut _ as _), Default::default());
    }
    r
}

fn front(w: &Window) {
    w.set_visible(true);
    w.set_minimized(false);
    w.set_focus();
    unsafe {
        let _ = SetForegroundWindow(HWND(w.hwnd() as _));
    }
}

impl App {
    fn show(&mut self, t: &EventLoopWindowTarget<Msg>) {
        self.pop = None;
        if let Some(v) = &self.main {
            return front(&v.win);
        }
        let was = &self.st.ui["win"];
        let size = (was[0].as_f64().unwrap_or(1240.0).max(760.0), was[1].as_f64().unwrap_or(820.0).max(560.0));
        // Never bigger than the screen.
        let size = match t.primary_monitor() {
            Some(m) => {
                let s: LogicalSize<f64> = m.size().to_logical(m.scale_factor());
                (size.0.min(s.width - 40.0), size.1.min(s.height - 90.0))
            }
            None => size,
        };
        let win = WindowBuilder::new()
            .with_title("VaultAudio")
            .with_inner_size(LogicalSize::new(size.0, size.1))
            .with_min_inner_size(LogicalSize::new(720.0, 520.0))
            .with_maximized(was[2].as_bool().unwrap_or(false))
            .with_theme(Some(tao::window::Theme::Dark))
            .with_background_color((12, 12, 14, 255))
            .with_window_icon(app_icon())
            .with_visible(false)
            .build(t);
        if let Ok(win) = win {
            let (r, s) = (work_area(), win.outer_size());
            win.set_outer_position(PhysicalPosition::new((r.left + r.right - s.width as i32) / 2, ((r.top + r.bottom - s.height as i32) / 2).max(r.top)));
            self.main = page(false, self.px.clone(), win);
            if let Some(v) = &self.main {
                front(&v.win);
            }
        }
    }

    fn popup(&mut self, t: &EventLoopWindowTarget<Msg>) {
        if self.pop.take().is_some() {
            self.pop_gone = Instant::now();
            return self.looked_away();
        }
        // (clicking the icon while it's open: losing focus already closed it)
        if self.pop_gone.elapsed() < Duration::from_millis(350) {
            return;
        }
        let win = WindowBuilder::new()
            .with_title("VaultAudio volume")
            .with_inner_size(PhysicalSize::new(10, 10))
            .with_decorations(false)
            .with_resizable(false)
            .with_always_on_top(true)
            .with_skip_taskbar(true)
            .with_background_color((22, 22, 24, 255))
            .with_visible(false)
            .build(t);
        if let Ok(win) = win {
            self.pop = page(true, self.px.clone(), win);
            self.place(420.0);
        }
    }

    /// The pop-up sits in the corner by the clock, as tall as what's in it.
    fn place(&self, height: f64) {
        let Some(v) = &self.pop else { return };
        let r = work_area();
        let k = v.win.scale_factor();
        let (w, h) = ((380.0 * k) as i32, ((height * k) as i32).min(r.bottom - r.top - 24));
        v.win.set_inner_size(PhysicalSize::new(w, h));
        let gap = (12.0 * k) as i32;
        v.win.set_outer_position(PhysicalPosition::new(r.right - w - gap, r.bottom - h - gap));
        unsafe {
            // Rounded corners (Windows 11).
            let round = 2u32;
            #[link(name = "dwmapi")]
            unsafe extern "system" {
                fn DwmSetWindowAttribute(h: isize, a: u32, v: *const u32, n: u32) -> i32;
            }
            DwmSetWindowAttribute(v.win.hwnd(), 33, &round, 4);
        }
    }

    /// To every page that's open.
    fn tell(&mut self, v: Value) {
        if v["t"] == "taken" {
            self.st.ui["taken"] = v["keys"].clone();
        }
        let js = format!("va({v})");
        for p in [&self.main, &self.pop].into_iter().flatten().filter(|p| p.ready) {
            let _ = p.web.evaluate_script(&js);
        }
    }

    fn apply(&mut self) {
        let mut c = self.st.engine.clone();
        c.out = self.out_id();
        let _ = self.voice.tx.send(engine::Do::Set(Box::new(c)));
    }

    fn out_id(&self) -> String {
        if self.st.on_speakers { self.st.speakers.clone() } else { self.st.phones.clone() }
    }

    fn set_keys(&self) {
        self.keys.set(self.st.keys.iter().map(|k| (k.key.clone(), k.hold)).collect());
    }

    fn looked_away(&mut self) {
        let main = self.main.as_ref().is_some_and(|v| !v.win.is_minimized());
        if !main {
            let _ = self.voice.tx.send(engine::Do::Watch(String::new()));
        }
        if !main && self.pop.is_none() {
            let _ = self.mix.send(mixer::Do::Watch(false));
        }
    }

    fn live(&self) -> Value {
        let e = &self.st.engine;
        json!({"t": "live", "on": e.fx.as_ref().map(|f| &f.name), "me": e.me.as_ref().map(|f| &f.name), "muted": e.muted, "hear": e.hear, "speakers": self.st.on_speakers})
    }

    fn changed(&mut self) {
        self.dirty = Some(Instant::now());
        self.apply();
        let l = self.live();
        self.tell(l);
    }

    fn mute(&mut self, on: bool) {
        self.st.engine.muted = on;
        self.changed();
    }

    fn switch(&mut self, speakers: bool) {
        let id = if speakers { self.st.speakers.clone() } else { self.st.phones.clone() };
        if id.is_empty() {
            return;
        }
        self.st.on_speakers = speakers;
        let _ = self.mix.send(mixer::Do::Play(id, self.st.vol[speakers as usize]));
        self.changed();
    }

    fn key(&mut self, i: usize, down: bool, t: &EventLoopWindowTarget<Msg>) {
        let Some(k) = self.st.keys.get(i).cloned() else { return };
        match k.act.as_str() {
            "out" if down => self.switch(!self.st.on_speakers),
            "mic" if down => self.mute(!self.st.engine.muted),
            "pop" if down => {
                self.popup(t);
            }
            "nofx" if down => {
                self.st.engine.fx = None;
                self.st.engine.me = None;
                self.changed();
            }
            "fx" => {
                let on = self.st.engine.fx.as_ref().map(|f| &f.name) == k.fx.as_ref().map(|f| &f.name);
                let want = if k.hold { down } else { !on };
                if !k.hold && !down {
                    return;
                }
                self.st.engine.fx = if want { k.fx } else { None };
                self.st.engine.me = None;
                self.changed();
            }
            _ => {}
        }
    }

    fn page(&mut self, pop: bool, s: &str) {
        let Ok(m) = serde_json::from_str::<Value>(s) else { return };
        let text = |k: &str| m[k].as_str().unwrap_or("").to_string();
        let on = |k: &str| m[k].as_bool().unwrap_or(false);
        let get = |k: &str| m[k].clone();
        use mixer::Do as M;
        use engine::Do as V;
        let voice = |d: V| {
            let _ = self.voice.tx.send(d);
        };
        match m["t"].as_str().unwrap_or("") {
            "hello" => {
                let v = if pop { &mut self.pop } else { &mut self.main };
                if let Some(v) = v {
                    v.ready = true;
                }
                if self.st.phones.is_empty() {
                    sound::com();
                    let l: Vec<_> = sound::list(windows::Win32::Media::Audio::eRender).into_iter().filter(|d| !d.is_cable()).collect();
                    self.st.phones = l.iter().find(|d| d.default).or(l.first()).map(|d| d.id.clone()).unwrap_or_default();
                    self.st.speakers = l.iter().find(|d| d.id != self.st.phones).map(|d| d.id.clone()).unwrap_or_default();
                }
                let init = json!({"t": "init", "v": VERSION, "ui": self.st.ui, "ready": self.st.ready, "mic": self.st.engine.mic, "phones": self.st.phones, "speakers": self.st.speakers,
                                  "volume": self.st.engine.voice.volume, "sound": self.st.ui.is_object().then_some(&self.st.engine.voice.clean), "delay": self.st.engine.delay, "apo": apo::there(), "boost": self.st.boost,
                                  "startup": reg_read(HKEY_CURRENT_USER, RUN, "VaultAudio").is_some(),
                                  "obs": reg_read(HKEY_LOCAL_MACHINE, "SOFTWARE\\OBS Studio", "").is_some()});
                // (only to the page that asked: the other one is already running)
                if let Some(v) = if pop { &self.pop } else { &self.main } {
                    let _ = v.web.evaluate_script(&format!("va({init})"));
                }
                let l = self.live();
                self.tell(l);
                let _ = self.mix.send(M::Devices);
                let _ = self.mix.send(M::Watch(true));
            }
            "devices" => {
                let _ = self.mix.send(M::Devices);
            }
            "size" => {
                self.place(m["h"].as_f64().unwrap_or(420.0));
                if let Some(p) = &mut self.pop {
                    p.at = Instant::now();
                    front(&p.win);
                }
            }
            "close" => {
                self.pop = None;
                self.looked_away();
            }
            // Everything the page decides: the voice, the effects and their keys, its own things.
            "state" => {
                let win = self.st.ui["win"].take();
                self.st.ui = get("ui");
                self.st.ui["win"] = win;
                let e = &mut self.st.engine;
                if let Ok(v) = serde_json::from_value::<Voice>(get("voice")) {
                    e.voice = v;
                }
                e.fx = serde_json::from_value(get("fx")).unwrap_or(None);
                e.me = serde_json::from_value(get("me")).unwrap_or(None);
                e.hear = on("hear");
                e.delay = text("delay");
                if let Ok(k) = serde_json::from_value::<Vec<state::Key>>(get("keys")) {
                    if k != self.st.keys {
                        let same = k.len() == self.st.keys.len() && k.iter().zip(&self.st.keys).all(|(a, b)| a.key == b.key && a.hold == b.hold);
                        self.st.keys = k;
                        if !same {
                            self.set_keys();
                        }
                    }
                }
                let heq: Vec<Point> = serde_json::from_value(get("heq")).unwrap_or_default();
                let heq_on = on("heq_on");
                let boost = (m["boost"].as_f64().unwrap_or(0.0) as f32).clamp(0.0, apo::MAX_BOOST);
                if heq != self.st.heq || heq_on != self.st.heq_on || boost != self.st.boost {
                    self.st.heq = heq;
                    self.st.heq_on = heq_on;
                    self.st.boost = boost;
                    if apo::there() && !apo::set(heq_on.then_some(&self.st.heq[..]), boost) {
                        self.tell(json!({"t": "apo", "ok": false}));
                    }
                }
                self.dirty = Some(Instant::now());
                self.apply();
            }
            "watch" => {
                voice(V::Watch(text("what")));
                let _ = self.mix.send(M::Watch(true));
            }
            "app" => {
                let _ = self.mix.send(M::App(text("key"), m["v"].as_f64().unwrap_or(100.0) as f32, on("m")));
            }
            "main" => {
                let v = m["v"].as_f64().unwrap_or(50.0) as f32;
                self.st.vol[self.st.on_speakers as usize] = Some(v);
                self.dirty = Some(Instant::now());
                let _ = self.mix.send(M::Master(v, on("m")));
            }
            "mic" => {
                self.st.engine.voice.volume = m["v"].as_f64().unwrap_or(80.0) as f32;
                self.mute(on("m"));
            }
            "out" => self.switch(on("speakers")),
            "device" => {
                let id = text("id");
                match text("for").as_str() {
                    "mic" => self.st.engine.mic = id,
                    "speakers" => {
                        self.st.speakers = id;
                        if self.st.on_speakers {
                            self.switch(true);
                        }
                    }
                    _ => {
                        self.st.phones = id;
                        if !self.st.on_speakers {
                            self.switch(false);
                        }
                    }
                }
                self.changed();
            }
            "test" => voice(V::Test),
            "beep" => voice(V::Beep(text("id"), on("sides"))),
            "find" => voice(V::Find(text("s"))),
            "replay" => {
                let eq: Option<Vec<Point>> = serde_json::from_value(get("eq")).unwrap_or(None);
                let clean: Clean = serde_json::from_value(get("clean")).unwrap_or_default();
                voice(V::Replay(eq.map(|e| (e, clean))));
            }
            "cable" => {
                let (p, what) = (self.px.clone(), text("what"));
                std::thread::spawn(move || {
                    sound::com();
                    let code = cable::ask(&what);
                    let _ = p.send_event(Msg::CableDone(what, code));
                });
            }
            "startup" => {
                let exe = std::env::current_exe().unwrap_or_default();
                reg_write(RUN, "VaultAudio", on("on").then(|| format!("\"{}\" --hidden", exe.display())).as_deref());
            }
            "ready" => {
                self.st.ready = true;
                self.dirty = Some(Instant::now());
            }
            "open" => {
                // Only the few places the page has buttons for.
                let url = match text("what").as_str() {
                    "cable" => "https://vb-audio.com/Cable/",
                    "apo" => "https://sourceforge.net/projects/equalizerapo/",
                    "sound" => "ms-settings:sound",
                    "privacy" => "ms-settings:privacy-microphone",
                    _ => return,
                };
                let u = wide(url);
                unsafe { ShellExecuteW(None, w!("open"), PCWSTR(u.as_ptr()), None, None, SW_SHOWNORMAL) };
            }
            "save" => {
                let dir = std::env::var_os("USERPROFILE").map(|p| PathBuf::from(p).join("Documents")).filter(|p| p.is_dir()).unwrap_or_else(state::folder);
                let f = dir.join("VaultAudio backup.json");
                let ok = std::fs::write(&f, serde_json::to_vec_pretty(&self.st).unwrap_or_default()).is_ok();
                self.tell(json!({"t": "saved", "ok": ok, "file": f.display().to_string()}));
            }
            "load" => {
                let new = serde_json::from_value::<state::State>(get("file")).ok().filter(|_| m["file"]["ui"].is_object());
                let ok = new.is_some();
                if let Some(mut n) = new {
                    n.phones = self.st.phones.clone();
                    n.speakers = self.st.speakers.clone();
                    n.engine.mic = self.st.engine.mic.clone();
                    self.fresh(n);
                } else {
                    self.tell(json!({"t": "loaded", "ok": ok}));
                }
            }
            "reset" => {
                let n = state::State { phones: self.st.phones.clone(), speakers: self.st.speakers.clone(), ..Default::default() };
                self.fresh(n);
            }
            _ => {}
        }
    }

    /// Other settings than before: the page starts again with them.
    fn fresh(&mut self, n: state::State) {
        self.st = n;
        self.st.engine.hear = false;
        self.st.engine.me = None;
        self.set_keys();
        if apo::there() {
            apo::set(self.st.heq_on.then_some(&self.st.heq[..]), self.st.boost);
        }
        self.changed();
        if let Some(v) = &mut self.main {
            v.ready = false;
            let _ = v.web.evaluate_script("location.reload()");
        }
    }
}

fn app_icon() -> Option<tao::window::Icon> {
    use tao::platform::windows::IconExtWindows;
    tao::window::Icon::from_resource(1, None).ok()
}

