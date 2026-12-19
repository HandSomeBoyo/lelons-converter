"""(3.13.0) Screenshots: press your key (Ctrl+Shift+S unless you pick another one), even in a game.

The whole screen is photographed first, then a window covers every monitor and shows that photo, dimmed.
Drag a box, click a window, or press Enter for the whole screen. The picture is copied right away (paste
it anywhere), saved in Pictures\\VaultHub Screenshots if that's on, and then either the quick editor opens
or (the normal way) a small pop-up in the corner shows the picture: click it for the editor (crop, pen,
arrows, boxes, circles, text, blur, highlighter).

The key itself is one of the app's hotkeys (id 500, see appwindow.key_actions, ui/livecon.js and ui/snip-set.js).
"""

import ctypes
import io
import os
import sys
import threading
import time

import settings
import windows

IS_WINDOWS = os.name == "nt"
IS_MAC = sys.platform == "darwin"

_lock = threading.Lock()
_frozen = {"png": b"", "img": None, "w": 0, "h": 0, "wins": [], "at": 0}  # the screen when you pressed the key
_last = {"png": b"", "w": 0, "h": 0, "path": "", "at": 0, "saved": False}  # the last picture you cut out
overlay = None  # main.py: overlay(show) shows or hides the window that covers the screens
editor = None  # main.py: editor() opens the quick editor
popup = None  # main.py: popup(show) the pop-up in the corner with the picture in it
_busy = False


class Error(Exception):
    pass


# ---- settings

def prefs():
    s = settings.load()  # (the key itself is kept by the page, with the app's other hotkeys: ui/snip-set.js)
    return {"after": "edit" if s.get("snip_after") == "edit" else "popup",
            "save": s.get("snip_save") is not False, "folder": folder()}


def set_prefs(data):
    changes = {}
    if data.get("after") in ("edit", "popup"):
        changes["snip_after"] = data["after"]
    if "save" in data:
        changes["snip_save"] = bool(data["save"])
    if data.get("folder"):
        changes["snip_dir"] = str(data["folder"])
    if changes:
        settings.save(**changes)
    return prefs()


def folder():
    path = settings.load().get("snip_dir") or ""
    if not path or not os.path.isdir(os.path.dirname(path.rstrip("\\/")) or path):
        path = os.path.join(windows.pictures_folder(), "VaultHub Screenshots")
    return path


# ---- 1. the key: photograph the screens, then cover them

def _virtual_origin():
    if not IS_WINDOWS:
        return 0, 0
    m = ctypes.windll.user32.GetSystemMetrics
    return m(76), m(77)  # SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN


def _windows_on_screen(own, ox, oy, w, h):
    """The windows you can see, front first, as boxes on the photo: [[x, y, w, h], ...]."""
    if not IS_WINDOWS:
        return []
    from ctypes import wintypes
    user32, dwm = ctypes.windll.user32, ctypes.windll.dwmapi
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(hwnd, _):
        try:
            if int(hwnd or 0) in own or not user32.IsWindowVisible(hwnd) or user32.IsIconic(hwnd):
                return True
            cloaked = ctypes.c_int(0)
            dwm.DwmGetWindowAttribute(hwnd, 14, ctypes.byref(cloaked), 4)  # DWMWA_CLOAKED: on another desktop
            if cloaked.value:
                return True
            ex = user32.GetWindowLongW(hwnd, -20)
            if ex & 0x20 or ex & 0x80000 and ex & 0x8 and not user32.GetWindowTextLengthW(hwnd):
                return True  # click-through, or a see-through layer on top (a game overlay): not one to pick
            r = wintypes.RECT()
            if dwm.DwmGetWindowAttribute(hwnd, 9, ctypes.byref(r), ctypes.sizeof(r)):  # DWMWA_EXTENDED_FRAME_BOUNDS
                user32.GetWindowRect(hwnd, ctypes.byref(r))
            x1, y1 = max(0, r.left - ox), max(0, r.top - oy)
            x2, y2 = min(w, r.right - ox), min(h, r.bottom - oy)
            if x2 - x1 >= 40 and y2 - y1 >= 30:
                found.append([x1, y1, x2 - x1, y2 - y1])
        except Exception:  # noqa: BLE001
            pass
        return len(found) < 120

    user32.EnumWindows(each, 0)
    return found


def _screens(ox, oy):
    """Each monitor as [x, y, w, h] on the photo."""
    try:
        import appwindow
        return [[m["x"] - ox, m["y"] - oy, m["w"], m["h"]] for m in appwindow.monitors()]
    except Exception:  # noqa: BLE001
        return []


def _main_screen(ox, oy):
    """(3.13.1) The main (primary) monitor as [x, y, w, h] on the photo: the bar opens there."""
    try:
        import appwindow
        for m in appwindow.monitors():
            if m.get("primary"):
                return [m["x"] - ox, m["y"] - oy, m["w"], m["h"]]
    except Exception:  # noqa: BLE001
        pass
    return [-ox, -oy, 0, 0]  # Windows keeps the main monitor at 0,0


def _mouse(ox, oy):
    if not IS_WINDOWS:
        return None
    from ctypes import wintypes
    pt = wintypes.POINT()
    ctypes.windll.user32.GetCursorPos(ctypes.byref(pt))
    return [pt.x - ox, pt.y - oy]


def start(own=()):
    """The key was pressed. Returns False if it couldn't (no window of our own to cover the screens)."""
    global _busy
    if IS_MAC:
        return _mac_start()
    with _lock:
        if _busy and time.time() - _frozen["at"] < 120:
            return True  # (already showing; pressing again does nothing)
        _busy = True
    try:
        from PIL import ImageGrab
        img = ImageGrab.grab(all_screens=True)
        ox, oy = _virtual_origin()
        out = io.BytesIO()
        img.save(out, "PNG", compress_level=1)
        _frozen.update(png=out.getvalue(), img=img, w=img.width, h=img.height, at=time.time(),
                       wins=_windows_on_screen(set(own), ox, oy, img.width, img.height),
                       screens=_screens(ox, oy), main=_main_screen(ox, oy), mouse=_mouse(ox, oy))
    except Exception:  # noqa: BLE001
        _busy = False
        return False
    if overlay and overlay(True):
        return True
    _busy = False
    return False


def frozen():
    return _frozen["png"]


def frozen_info():
    return {k: _frozen.get(k) for k in ("w", "h", "wins", "screens", "main", "mouse", "at")}


def cancel():
    global _busy
    _busy = False
    _frozen.update(img=None, png=b"")
    if overlay:
        overlay(False)


def _mac_start():
    """(Mac version) The Mac's own picker (drag a box, or Space then click a window; Esc to stop),
    then the same as on Windows: copied, maybe saved, then the editor or a notification."""
    global _busy
    with _lock:
        if _busy:
            return True
        _busy = True

    def run():
        global _busy
        import subprocess
        import tempfile
        fd, path = tempfile.mkstemp(suffix=".png")
        os.close(fd)
        try:
            subprocess.run(["screencapture", "-i", "-x", path], timeout=300)
            with open(path, "rb") as f:
                png = f.read()
            if png[:8] != b"\x89PNG\r\n\x1a\n":
                return  # (Esc: nothing taken)
            _keep(png)
            if prefs()["after"] == "edit" and editor and editor():
                return
            if popup:
                popup(True)
        except Exception:  # noqa: BLE001
            pass
        finally:
            _busy = False
            try:
                os.remove(path)
            except OSError:
                pass
    threading.Thread(target=run, daemon=True).start()
    return True


# ---- 2. you picked a part

def cut(x, y, w, h):
    """Cut that part out of the photo (in its own pixels), copy it, maybe save it, then the editor or pop-up."""
    global _busy
    img = _frozen["img"]
    if img is None:
        raise Error("That screenshot is gone. Press your key again.")
    x, y = max(0, int(x)), max(0, int(y))
    w, h = min(img.width - x, int(w)), min(img.height - y, int(h))
    if w < 2 or h < 2:
        raise Error("That's too small.")
    part = img.crop((x, y, x + w, y + h))
    out = io.BytesIO()
    part.save(out, "PNG", compress_level=3)
    _keep(out.getvalue(), part)
    _busy = False
    _frozen.update(img=None, png=b"")
    if overlay:
        overlay(False)
    if prefs()["after"] == "edit" and editor and editor():
        return {"edit": True}
    if popup:
        popup(True)
    return {"edit": False}


def _keep(png, image=None):
    p = prefs()
    _last.update(png=png, at=time.time(), path="", saved=False)
    if image is None:
        from PIL import Image
        image = Image.open(io.BytesIO(png))
    _last.update(w=image.width, h=image.height)
    copy(png, image)
    if p["save"]:
        try:
            _last.update(path=_write(png), saved=True)
        except OSError:
            pass


def _write(png, path=""):
    if not path:
        where = folder()
        os.makedirs(where, exist_ok=True)
        stamp = time.strftime("Screenshot %Y-%m-%d %H.%M.%S")
        path, n = os.path.join(where, stamp + ".png"), 2
        while os.path.exists(path):
            path, n = os.path.join(where, f"{stamp} ({n}).png"), n + 1
    with open(path, "wb") as f:
        f.write(png)
    return path


def last():
    return {"w": _last["w"], "h": _last["h"], "at": _last["at"], "path": _last["path"],
            "name": os.path.basename(_last["path"]) if _last["path"] else ""}


def last_png():
    return _last["png"]


# ---- 3. from the editor

def _check(png):
    if not png or png[:8] != b"\x89PNG\r\n\x1a\n" or len(png) > 60 * 1024 * 1024:
        raise Error("That picture didn't come through. Try again.")


def copy(png, image=None):
    """Put a picture on the clipboard (paste it in Discord, Paint, a doc...)."""
    _check(png)
    if IS_MAC:  # (Mac version) onto the Mac's clipboard, as a PNG
        from AppKit import NSPasteboard, NSPasteboardTypePNG
        from Foundation import NSData
        board = NSPasteboard.generalPasteboard()
        board.clearContents()
        board.setData_forType_(NSData.dataWithBytes_length_(png, len(png)), NSPasteboardTypePNG)
        return
    if not IS_WINDOWS:
        return
    from PIL import Image
    if image is None:
        image = Image.open(io.BytesIO(png))
    bmp = io.BytesIO()
    image.convert("RGB").save(bmp, "BMP")
    dib = bmp.getvalue()[14:]  # (without the file header: that's what CF_DIB is)
    from ctypes import wintypes
    user32, kernel32 = ctypes.windll.user32, ctypes.windll.kernel32
    kernel32.GlobalAlloc.restype = wintypes.HGLOBAL
    kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    user32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
    user32.SetClipboardData.restype = wintypes.HANDLE
    fmt_png = user32.RegisterClipboardFormatW("PNG")  # (apps that know it keep the picture exact)

    def put(fmt, data):
        handle = kernel32.GlobalAlloc(0x0002, len(data))  # GMEM_MOVEABLE
        ptr = kernel32.GlobalLock(handle)
        ctypes.memmove(ptr, data, len(data))
        kernel32.GlobalUnlock(handle)
        user32.SetClipboardData(fmt, handle)

    for _ in range(10):  # another app may have the clipboard open for a moment
        if user32.OpenClipboard(None):
            break
        time.sleep(0.05)
    else:
        raise Error("Another app is using the clipboard. Try again.")
    try:
        user32.EmptyClipboard()
        put(8, dib)  # CF_DIB
        if fmt_png:
            put(fmt_png, png)
    finally:
        user32.CloseClipboard()


def save(png, as_new=False):
    """The editor's Save: over this screenshot's own file (or a new one)."""
    _check(png)
    path = _last["path"] if _last["path"] and not as_new else ""
    try:
        path = _write(png, path)
    except OSError as e:
        raise Error("Couldn't save it there. Check the folder in Settings > Screenshots.") from e
    _last.update(path=path, saved=True)
    return path


def delete():
    """The editor's Delete: the saved file goes to the Recycle Bin. The picture stays copied."""
    path = _last["path"]
    if path and os.path.isfile(path):
        import replays
        if not replays._recycle(path):
            raise Error("Couldn't delete it. Is it open in another app?")
    _last.update(path="", saved=False)
