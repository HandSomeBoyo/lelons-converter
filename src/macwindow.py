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
    # private_mode=False: the page's saved choices (localStorage) stay between starts.
    webview.start(private_mode=False)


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
    fn = _on_closed
    if fn:
        fn(_last_where[0])


def remember():
    """Note where the window is (called now and then, since it can't be asked once it's gone)."""
    if _window and _ready.is_set():
        where = _where()
        if where:
            _last_where[0] = where


def alive():
    return _window is not None and _ready.is_set()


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
    if _window:
        try:
            _window.destroy()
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
