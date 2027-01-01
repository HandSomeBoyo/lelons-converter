"""(Mac version) The app's window on a Mac: the page shown in Apple's own web view (WKWebView).

The Windows app draws its window itself (appwindow.py, WebView2). On a Mac,
pywebview does that job. Cocoa wants its window on the program's main thread,
so main.py runs everything else on other threads and calls run() last.
"""

import threading

TITLE = "VaultHub"
BACKGROUND = "#141414"  # the page's --bg, so opening it doesn't flash white

_window = None
_on_closed = None
_ready = threading.Event()
_gone = threading.Event()  # the main window was closed


def run(url, on_closed, placement=None):
    """Open the window and keep it going until it's closed (blocks; call on the main thread)."""
    global _window, _on_closed
    import webview

    _on_closed = on_closed
    webview.settings["ALLOW_DOWNLOADS"] = True
    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
    left, top, width, height = _placement(placement)
    _window = webview.create_window(
        TITLE, url, width=width, height=height, x=left, y=top, min_size=(720, 520),
        background_color=BACKGROUND, text_select=True, zoomable=True)
    _window.events.closed += _closed
    _window.events.shown += lambda: _ready.set()
    _allow_mic()
    _allow_pointer_lock()
    _quit_is_close()
    # private_mode=False: the page's saved choices (localStorage) stay between starts.
    webview.start(private_mode=False)
    _vanish()
    if not _gone.is_set():  # (quit from the menu or Dock: the window may not have said it closed)
        _closed()


def _quit_is_close():
    """Cmd+Q, the app menu's Quit and the Dock's Quit do what closing the window does, so the
    app still says bye, stops its helpers and lets game servers save (the Mac would just end it)."""
    try:
        import objc
        from webview.platforms import cocoa

        class AppDelegate(objc.Category(cocoa.BrowserView.AppDelegate)):
            def applicationShouldTerminate_(self, app):
                i = cocoa.BrowserView.instances.get(_window.uid) if _window else None
                if i is None or _gone.is_set():
                    return 1  # NSTerminateNow
                i.window.performClose_(None)
                return 0  # NSTerminateCancel: the window's own close takes it from here
    except Exception as e:  # noqa: BLE001 (older pywebview: the Mac quits it the old way)
        print("Quit can't close the window first:", e, flush=True)


def _vanish():
    """The window is closed: hide everything and leave the Dock right away, while the app finishes
    in the background (it used to sit in the Dock, not answering, for a few seconds)."""
    try:
        from AppKit import NSApplication
        app = NSApplication.sharedApplication()
        for w in list(app.windows() or ()):
            w.orderOut_(None)
        app.setActivationPolicy_(2)  # NSApplicationActivationPolicyProhibited: no Dock icon, no menu bar
    except Exception:  # noqa: BLE001
        pass


def wait_for(thread):
    """Wait for the rest of the app to finish, still answering the Mac meanwhile
    (a main thread that just waits makes macOS show the spinning wheel)."""
    try:
        from AppKit import NSApplication, NSDate, NSDefaultRunLoopMode
        app = NSApplication.sharedApplication()
    except Exception:  # noqa: BLE001
        thread.join()
        return
    while thread.is_alive():
        try:
            event = app.nextEventMatchingMask_untilDate_inMode_dequeue_(
                0xFFFFFFFFFFFFFFFF, NSDate.dateWithTimeIntervalSinceNow_(0.2), NSDefaultRunLoopMode, True)
            if event is not None:
                app.sendEvent_(event)
        except Exception:  # noqa: BLE001
            thread.join(0.2)


def _allow_mic():
    """Calls: the app's own pages (127.0.0.1) may use the mic and camera without asking every time.
    (The Mac itself still asks once, for VaultHub as a whole.) Other sites are refused."""
    try:
        import objc
        from webview.platforms import cocoa
        delegate = cocoa.BrowserView.BrowserDelegate

        class BrowserDelegate(objc.Category(delegate)):  # (pyobjc: a category is named after its class)
            def webView_requestMediaCapturePermissionForOrigin_initiatedByFrame_type_decisionHandler_(
                    self, webview, origin, frame, kind, decide):
                decide(1 if str(origin.host()) in ("127.0.0.1", "localhost") else 2)  # Grant / Deny
    except Exception as e:  # noqa: BLE001 (older Mac or pywebview: WebKit asks instead)
        print("Mic permission helper not added:", e, flush=True)


def _allow_pointer_lock():
    """(4.4.1) Remote's Game mode locks the mouse to the picture, so it can turn all the way round in a
    game. Apple's web view says no to that lock unless the app answers a (private) question about it, so
    the pointer stayed on screen and stopped at the edge. Say yes for the app's own pages only."""
    try:
        import objc
        from webview.platforms import cocoa
        delegate = cocoa.BrowserView.BrowserDelegate
        sel = b"_webViewDidRequestPointerLock:completionHandler:"
        block = {"arguments": {3: {"callable": {"retval": {"type": b"v"},
                                                "arguments": {0: {"type": b"^v"}, 1: {"type": b"Z"}}}}}}
        for cls in (b"NSObject", delegate.__name__.encode()):
            objc.registerMetaDataForSelector(cls, sel, block)

        def lock_asked(self, webview, done):
            try:
                url = webview.URL()
                ok = url is not None and str(url.host()) in ("127.0.0.1", "localhost")
            except Exception:  # noqa: BLE001
                ok = False
            done(bool(ok))

        # (4.4.3) The selector is given by hand: made from the Python name (as in 4.4.1), the leading "_"
        # became ":", so the web view never saw the answer and kept saying no.
        objc.classAddMethods(delegate, [objc.selector(lock_asked, selector=sel, signature=b"v@:@@?")])
    except Exception as e:  # noqa: BLE001 (older Mac or pywebview: Game mode keeps the pointer free)
        print("Pointer lock helper not added:", e, flush=True)


def _placement(saved):
    """[left, top, width, height] from last time, if it looks sane."""
    try:
        left, top, width, height = (int(v) for v in saved[:4])
        if 600 <= width <= 8000 and 400 <= height <= 6000:
            return left, top, width, height
    except (TypeError, ValueError):
        pass
    return None, None, 1180, 800


def _where():
    try:
        return [int(_window.x), int(_window.y), int(_window.width), int(_window.height)]
    except Exception:  # noqa: BLE001
        return None


_last_where = [None]


def _closed():
    _gone.set()
    _close_others()  # (the Live chat and such would keep the app open with nothing behind them)
    fn = _on_closed
    if fn:
        fn(_last_where[0])


def remember():
    """Note where the window is (called now and then, since it can't be asked once it's gone)."""
    if _window and _ready.is_set():
        where = _where()
        if where:
            _last_where[0] = where


def gone():
    """The main window was opened and then closed."""
    return _gone.is_set()


def alive():
    return _window is not None and _ready.is_set() and not _gone.is_set()


def show():
    """Bring the window to the front."""
    if not alive():
        return
    try:
        _window.restore()
        _window.show()
        from AppKit import NSApplication  # pyobjc, comes with pywebview
        from PyObjCTools import AppHelper
        AppHelper.callAfter(lambda: NSApplication.sharedApplication().activateIgnoringOtherApps_(True))
    except Exception:  # noqa: BLE001
        pass


def close():
    _close_others()
    if _window and not _gone.is_set():
        try:
            _window.destroy()
        except Exception:  # noqa: BLE001
            pass


def _close_others():
    for w in (_pop, _game, _snipedit[0]):
        if w:
            try:
                w.destroy()
            except Exception:  # noqa: BLE001
                pass


# ---------------------------------------------------------------- the Open / Choose Folder windows

def _kinds(kinds):
    """[("Videos", "*.mp4;*.mov"), ...] -> ("Videos (*.mp4;*.mov)", ...), as pywebview wants them."""
    out = []
    for name, spec in kinds or ():
        if spec.strip() in ("*.*", "*"):
            continue  # any file: that's what no filter at all means
        out.append(f"{name.replace('(', '').replace(')', '')} ({spec})")
    return tuple(out)


def _dialog(kind, **options):
    import webview
    if not alive():
        raise OSError("The window isn't open.")
    dialogs = getattr(webview, "FileDialog", None)
    which = getattr(dialogs, kind) if dialogs else getattr(webview, kind + "_DIALOG")
    return _window.create_file_dialog(which, **options) or ()


def pick_files(title, kinds):
    """The Mac's Open window for one or more files; returns their paths ([] if cancelled)."""
    picked = _dialog("OPEN", allow_multiple=True, file_types=_kinds(kinds))
    return [str(p) for p in picked]


def pick_folder(current, title="Where should files be saved?"):
    """The Mac's Choose Folder window; returns the folder, or '' if cancelled."""
    import os
    picked = _dialog("FOLDER", directory=current if current and os.path.isdir(current) else "")
    return str(picked[0]) if picked else ""


# ---------------------------------------------------------------- (Mac version, step 2) more windows

def _on_main(fn, wait=5):
    """Run fn() on the main thread (where AppKit wants it) and return what it returned."""
    from PyObjCTools import AppHelper
    box, done = {}, threading.Event()

    def go():
        try:
            box["v"] = fn()
        except Exception as e:  # noqa: BLE001
            box["e"] = e
        done.set()
    AppHelper.callAfter(go)
    if not done.wait(wait):
        raise OSError("The Mac didn't answer in time.")
    if "e" in box:
        raise box["e"]
    return box.get("v")


def _ns(window):
    return getattr(window, "native", None)


def _screens():
    from AppKit import NSScreen
    return list(NSScreen.screens() or [])


def monitors():
    """The screens as [{id, x, y, w, h, primary, here}], like appwindow.monitors() on Windows."""
    if not alive():
        return []

    def read():
        screens = _screens()
        if not screens:
            return []
        top = screens[0].frame().origin.y + screens[0].frame().size.height  # (Macs count y from the bottom)
        here = _ns(_window).screen() if _ns(_window) else None
        out = []
        for i, s in enumerate(screens):
            f = s.frame()
            out.append({"id": str(i), "x": int(f.origin.x), "y": int(top - f.origin.y - f.size.height),
                        "w": int(f.size.width), "h": int(f.size.height), "primary": i == 0, "here": s == here})
        return out
    try:
        return _on_main(read)
    except Exception:  # noqa: BLE001
        return []


_staged_from = [None]


def stage(device, part="whole"):
    """Stream mode: the main window fills a screen, or half of it (part: whole, top, bottom, left, right)."""
    if not alive():
        return False

    def go():
        win = _ns(_window)
        screens = _screens()
        try:
            screen = screens[int(device)]
        except (ValueError, IndexError):
            return False
        if _staged_from[0] is None:
            _staged_from[0] = win.frame()
        f = screen.visibleFrame()
        x, y, w, h = f.origin.x, f.origin.y, f.size.width, f.size.height
        if part == "top":
            h /= 2
            y += h
        elif part == "bottom":
            h /= 2
        elif part == "left":
            w /= 2
        elif part == "right":
            w /= 2
            x += w
        from Foundation import NSMakeRect
        win.setFrame_display_animate_(NSMakeRect(x, y, w, h), True, True)
        win.makeKeyAndOrderFront_(None)
        return True
    try:
        return bool(_on_main(go))
    except Exception:  # noqa: BLE001
        return False


def unstage():
    if not alive() or _staged_from[0] is None:
        return False
    frame, _staged_from[0] = _staged_from[0], None
    try:
        return bool(_on_main(lambda: _ns(_window).setFrame_display_animate_(frame, True, True) or True))
    except Exception:  # noqa: BLE001
        return False


_pop = None  # the Live chat in its own window
_game = None  # the chat over your game
_game_move = [False]


def _see(window, see):
    win = _ns(window)
    if win:
        _on_main(lambda: win.setAlphaValue_(max(30, min(100, int(see or 100))) / 100))


def popout(url, on_top=True, see=100, close=False, on_closed=None, placement=None):
    """The Live chat in a small window of its own, on top of everything if wanted; see < 100: see-through."""
    global _pop
    import webview
    if not alive():
        return False
    if close:
        if _pop:
            _pop.destroy()
        return True
    if _pop:
        _pop.on_top = bool(on_top)
        _see(_pop, see)
        _pop.show()
        return True
    left, top, width, height = _placement(placement) if placement else (None, None, 380, 620)
    if placement and (width, height) == (1180, 800):
        width, height = 380, 620
    pop = _pop = webview.create_window("Live chat", url, width=width, height=height, x=left, y=top, min_size=(260, 300),
                                       on_top=bool(on_top), background_color=BACKGROUND, text_select=True)

    def gone():
        global _pop
        _pop = None
        if on_closed:
            on_closed(_last_pop[0])
    pop.events.closed += gone
    pop.events.shown += lambda: _see(pop, see)
    pop.events.moved += lambda *a: _remember_pop(pop)
    pop.events.resized += lambda *a: _remember_pop(pop)
    return True


_last_pop = [None]


def _remember_pop(pop):
    try:
        _last_pop[0] = [int(pop.x), int(pop.y), int(pop.width), int(pop.height)]
    except Exception:  # noqa: BLE001
        pass


def game_chat(url, on=None, move=None, placement=None, on_closed=None):
    """Your chat over the game: no frame, see-through, on top of everything (full-screen games too),
    and clicks go through to the game. move=True lets you drag and size it, move=False locks it again."""
    global _game
    import webview
    if not alive():
        return False
    if on is False:
        if _game:
            _game.destroy()
        return True
    if _game:
        if move is not None:
            _game_move[0] = bool(move)
            _game_lock(_game)
        return True
    if on is None:
        return True
    _game_move[0] = bool(move)
    left, top, width, height = _placement(placement) if placement else (40, 120, 360, 520)
    if placement and (width, height) == (1180, 800):
        width, height = 360, 520
    g = _game = webview.create_window("Chat over game", url, width=width, height=height, x=left, y=top, min_size=(200, 160),
                                      frameless=True, transparent=True, on_top=True, easy_drag=True, focus=False,
                                      background_color="#000000")

    def gone():
        global _game
        _game = None
        if on_closed:
            on_closed(_last_game[0])
    g.events.closed += gone
    g.events.shown += lambda: _game_lock(g)
    g.events.moved += lambda *a: _remember_game(g)
    g.events.resized += lambda *a: _remember_game(g)
    return True


_last_game = [None]


def _remember_game(g):
    try:
        _last_game[0] = [int(g.x), int(g.y), int(g.width), int(g.height)]
    except Exception:  # noqa: BLE001
        pass


def _game_lock(g):
    """Locked: clicks go through to the game. Moving: it takes clicks, so it can be dragged and sized."""
    win = _ns(g)
    if not win:
        return

    def go():
        from AppKit import NSWindowCollectionBehaviorCanJoinAllSpaces, NSWindowCollectionBehaviorFullScreenAuxiliary
        win.setIgnoresMouseEvents_(not _game_move[0])
        win.setLevel_(1000)  # above full-screen games
        win.setCollectionBehavior_(NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary)
        win.setHasShadow_(False)
        from AppKit import NSColor
        win.setOpaque_(False)  # moving: a dark see-through box to grab; locked: only the chat itself shows
        win.setBackgroundColor_(NSColor.colorWithCalibratedRed_green_blue_alpha_(0.10, 0.11, 0.13, 0.82)
                                if _game_move[0] else NSColor.clearColor())
    try:
        _on_main(go)
    except Exception:  # noqa: BLE001
        pass


def game_chat_state():
    return {"on": bool(_game), "move": bool(_game and _game_move[0]), "shown": bool(_game), "keyTaken": False}


# ---------------------------------------------------------------- (Mac version) keys that work in any app

_hotkeys = []  # [(id, mods, mac key code)]
_monitor = [None, None]  # [keys in other apps, keys in VaultHub itself]


def _vk_to_mac(vk):
    """A Windows key code (how the page saves keys) -> the Mac's key code for the same key, or None."""
    import inputoverlay
    name = inputoverlay.KEYS.get(vk)
    return next((code for code, n in inputoverlay.MAC_KEYS.items() if n == name and code < 1000), None)


def set_hotkeys(keys, actions):
    """keys: [(id, mods, vk)] (mods: 1 Alt/Option, 2 Ctrl, 4 Shift, 8 Windows/Cmd). While another app is in
    front (a game), these still work: the Mac asks once for Accessibility for that. In VaultHub itself the
    page sees them as normal key presses. actions: {id: fn()} run here instead of in the page."""
    # (The page turns Cmd into Ctrl, see macos.js, so a key saved as Ctrl+X works with Cmd+X or Ctrl+X.)
    _hotkeys[:] = [(kid, mods, code) for kid, mods, vk in keys if (code := _vk_to_mac(vk)) is not None]
    if not _hotkeys or _monitor[0] or not alive():
        return []

    def install():
        from AppKit import (NSEvent, NSEventMaskKeyDown, NSEventModifierFlagCommand, NSEventModifierFlagControl,
                            NSEventModifierFlagOption, NSEventModifierFlagShift)
        try:  # ask for Accessibility once (keys pressed in other apps need it)
            from ApplicationServices import AXIsProcessTrustedWithOptions, kAXTrustedCheckOptionPrompt
            AXIsProcessTrustedWithOptions({kAXTrustedCheckOptionPrompt: True})
        except Exception:  # noqa: BLE001
            pass
        def held(event):
            f = event.modifierFlags()
            return ((1 if f & NSEventModifierFlagOption else 0) | (4 if f & NSEventModifierFlagShift else 0)
                    | (2 if f & (NSEventModifierFlagControl | NSEventModifierFlagCommand) else 0))

        def seen(event):
            if event.isARepeat():
                return
            mods_now = held(event)
            for kid, mods, code in list(_hotkeys):
                if code == event.keyCode() and mods == mods_now:
                    if kid in actions:
                        threading.Thread(target=actions[kid], daemon=True).start()
                    elif alive():
                        _window.evaluate_js(f"typeof vhHotkey === 'function' && vhHotkey({int(kid)})")

        def seen_here(event):
            # In VaultHub itself the page handles its own keys; only the ones Python runs (the screenshot key) go here.
            if not event.isARepeat():
                mods_now = held(event)
                for kid, mods, code in list(_hotkeys):
                    if kid in actions and code == event.keyCode() and mods == mods_now:
                        threading.Thread(target=actions[kid], daemon=True).start()
            return event
        _monitor[0] = NSEvent.addGlobalMonitorForEventsMatchingMask_handler_(NSEventMaskKeyDown, seen)
        _monitor[1] = NSEvent.addLocalMonitorForEventsMatchingMask_handler_(NSEventMaskKeyDown, seen_here)
    try:
        _on_main(install)
    except Exception:  # noqa: BLE001
        pass
    return []


def toast(title, text, quiet=False):
    """A Mac notification in the corner (through AppleScript: no Apple-signed app needed)."""
    import json
    import subprocess
    title, text = str(title or "VaultHub")[:63], str(text or "")[:255]
    script = f"display notification {json.dumps(text, ensure_ascii=False)} with title {json.dumps(title, ensure_ascii=False)}" + ("" if quiet else ' sound name "Glass"')
    try:
        subprocess.Popen(["osascript", "-e", script], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    except OSError:
        return False


_snipedit = [None]


def snip_editor(url):
    """The screenshot editor in a window of its own."""
    import webview
    if not alive():
        return False
    e = _snipedit[0]
    if e:
        try:
            e.evaluate_js("typeof load === 'function' && load()")
            e.show()
            return True
        except Exception:  # noqa: BLE001
            _snipedit[0] = None
    e = _snipedit[0] = webview.create_window("Screenshot", url, width=1100, height=760, min_size=(640, 420),
                                             background_color=BACKGROUND, text_select=False)

    def gone():
        _snipedit[0] = None
    e.events.closed += gone
    return True


def snip_editor_close():
    if _snipedit[0]:
        try:
            _snipedit[0].destroy()
        except Exception:  # noqa: BLE001
            pass
