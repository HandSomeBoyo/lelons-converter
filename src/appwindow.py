"""The app's own window, with the page shown inside it by WebView2.

WebView2 is the Edge engine that comes with Windows 10 and 11, made for
putting web pages inside apps. Because the window belongs to the app itself,
Task Manager and the taskbar show "VaultHub" instead of Microsoft Edge.

Talks to Windows and WebView2 through ctypes. If anything doesn't work
(no WebView2 on the PC, say), show() returns False and the app uses an Edge
app window like before.
"""

import ctypes
import os
import sys
import urllib.parse
import threading
import time
from ctypes import wintypes

import windows
import macwindow  # noqa: E402  (Mac version: the same windows on a Mac)

IS_MAC = sys.platform == "darwin"
TITLE = windows.APP["name"]
BACKGROUND = (0x14, 0x14, 0x14)  # the page's --bg, so opening it doesn't flash white
SIZE = (960, 760)

HRESULT = ctypes.c_long
_FUNCTYPE = getattr(ctypes, "WINFUNCTYPE", ctypes.CFUNCTYPE)  # (CFUNCTYPE only so this loads off Windows)
S_OK = 0
E_NOINTERFACE = 0x80004002 - 0x100000000

WM_DESTROY, WM_SIZE, WM_MOVE, WM_ACTIVATE, WM_CLOSE = 0x0002, 0x0005, 0x0003, 0x0006, 0x0010
WM_SETICON, WM_APP = 0x0080, 0x8000
WM_SHOW = WM_APP + 1  # "come to the front", from another thread
WM_DRAG = WM_APP + 2  # "drag this file out of the window", from another thread
WM_ZOOM = WM_APP + 3  # "show the page at this size", from another thread
WM_TOAST = WM_APP + 4  # "show a Windows notification", from another thread
WM_TRAY = WM_APP + 5  # the little icon by the clock (it's there for the notifications) was clicked
WM_HOTKEYS = WM_APP + 6  # "use these keys", from another thread (the Live soundboard)
WM_POPSET = WM_APP + 7  # the pop-out chat: on top or not, how see-through
WM_HIDE = WM_APP + 8  # (2.36.0) "hide to the tray": the window goes, the app keeps running
WM_BUBBLE = WM_APP + 9  # (3.2.0) MyVault's login pop-up: show (wparam 1) or hide it, from another thread
WM_GAMESET = WM_APP + 10  # (3.6.0) the chat over your game: moving it or not, from another thread
WM_TRAYSET = WM_APP + 11  # (3.7.0) the volume pop-up was turned on: put the icon by the clock now
WM_SNIP = WM_APP + 12  # (3.13.0) screenshots: 0 hide the cover, 1 show it, 2 "a new picture" to the page
WM_HOTKEY = 0x0312
GAME_KEY = 0xBF01  # (3.6.0) Ctrl+Shift+C: show or hide the chat over your game
GAME_BAR = 30  # (3.6.0) the "drag me" bar at the top while you move the chat over your game
NIN_BALLOONUSERCLICK = 0x0405

_lock = threading.Lock()
_window = None  # the open Window, if there is one
_pop = None  # the Live chat's pop-out window, if it's open
_hotkeys = []  # [(id, modifiers, key code)] the soundboard wants
_hotkeys_taken = []  # ids another program already uses
_zoom = 1.0  # how big the page is drawn (the Size setting)
_dark = True  # a dark title bar (the theme)
_engines = {}  # data folder -> hidden window: the Remote desktop's screen sender (2.37.0), a call's extra screen (3.0.1)
_args_lock = threading.Lock()
_popup = None  # (3.4.0) the Clips page's "Clipped!" pop-up (on top of everything, even a game)
_game = None  # (3.6.0) the chat over your game (see-through, clicks go to the game), if it's open
_game_key_taken = False
_bubble = None  # (3.2.0) MyVault's login pop-up window (made the first time it's needed, then kept hidden)
_snip = None  # (3.13.0) the window that covers your screens while you pick what to screenshot
_snipedit = None  # (3.13.0) the screenshot editor
_snippop = None  # (3.13.0) the pop-up in the corner with your screenshot in it (click it: the editor)
key_actions = {}  # (3.13.0) hotkey id -> fn() run right here (not through the page): the screenshot key
_volpop = None  # (3.7.0) the volume pop-up by the clock (the Audio page), made the first time it's clicked
tray_keep = False  # (3.7.0) the volume pop-up is on: the icon is always by the clock, and closing the window only hides it
start_hidden = False  # (3.7.0) started with Windows (--tray): the window starts hidden, by the clock
tray_click = None  # (3.7.0) fn(): the icon by the clock was clicked; True when it opened the volume pop-up
tray_note = "for your volume"  # why it stays by the clock when the window closes
tray_menu = "Volume"  # what a click on the icon opens, in its menu
tray_quit = None  # (3.7.0) fn(): "Quit VaultHub" in the icon's menu
_close_guard = None  # (2.36.0) a function: a reason not to close right away (you're multistreaming), or ""


def available():
    return os.name == "nt" and os.path.isfile(_loader_path())


def _loader_path():
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), "WebView2Loader.dll")


def show(url, data_folder, icon, on_closed, placement=None):
    """Open the window showing url (or bring the open one to the front).

    Returns False if WebView2 can't be used. on_closed(placement) is called once
    the window is gone, with where it was ([left, top, right, bottom, maximized])
    so it can open there next time (pass that back as placement).
    """
    global _window
    if not available():
        return False
    with _lock:
        if _window and (_window.alive or not (_window.started.is_set() or _window.cancelled)):
            _window.show()  # open, or opening right now
            return True
        window = _window = Window(url, data_folder, icon, on_closed, placement)
    window.thread.start()
    if not window.started.wait(60):
        window.cancel()  # taking far too long: the app uses Edge instead, so don't show this one later
        return False
    return window.ok


def drag(path, image=None, offset=None, done=None):
    """Start dragging a file out of the window (the mouse button is held on it right now).

    image/offset: the card to show under the mouse (see dragout.drag); done(result) is called after.
    Returns False if there's no window of ours to do it from.
    """
    window = _window
    if not (window and window.alive and window.hwnd):
        return False
    window.drag_path = (path, image, offset, done)
    window.user32.PostMessageW(window.hwnd, WM_DRAG, 0, 0)
    return True


def set_zoom(factor):
    """Draw the page bigger or smaller (1.0 = normal). Returns False if there's no window of ours."""
    global _zoom
    _zoom = float(factor)
    window = _window
    if not (window and window.alive and window.hwnd):
        return False
    window.user32.PostMessageW(window.hwnd, WM_ZOOM, 0, 0)
    return True


def set_dark(dark):
    """A dark or light title bar, to match the theme."""
    global _dark
    _dark = bool(dark)
    window = _window
    if window and window.alive and window.hwnd:
        window.title_bar()


class FLASHWINFO(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.UINT), ("hwnd", wintypes.HWND), ("dwFlags", wintypes.DWORD),
                ("uCount", wintypes.UINT), ("dwTimeout", wintypes.DWORD)]


def flash():
    """Blink the app in the taskbar until it's looked at (when it isn't in front already)."""
    window = _window
    if window and window.alive and window.hwnd:
        info = FLASHWINFO(ctypes.sizeof(FLASHWINFO), window.hwnd, 3 | 12, 0, 0)  # FLASHW_ALL | FLASHW_TIMERNOFG
        window.user32.FlashWindowEx(ctypes.byref(info))


class NOTIFYICONDATAW(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.DWORD), ("hWnd", wintypes.HWND), ("uID", wintypes.UINT),
                ("uFlags", wintypes.UINT), ("uCallbackMessage", wintypes.UINT), ("hIcon", wintypes.HICON),
                ("szTip", wintypes.WCHAR * 128), ("dwState", wintypes.DWORD), ("dwStateMask", wintypes.DWORD),
                ("szInfo", wintypes.WCHAR * 256), ("uVersion", wintypes.UINT), ("szInfoTitle", wintypes.WCHAR * 64),
                ("dwInfoFlags", wintypes.DWORD), ("guidItem", ctypes.c_byte * 16), ("hBalloonIcon", wintypes.HICON)]


def in_front():
    """True when the app's window is the one being used right now (not behind others or minimized)."""
    window = _window
    if not (window and window.alive and window.hwnd):
        return False
    try:
        window.user32.GetForegroundWindow.restype = wintypes.HWND
        return window.user32.GetForegroundWindow() == window.hwnd and not window.user32.IsIconic(window.hwnd)
    except Exception:
        return False


def toast(title, text, quiet=False, key=""):
    """A Windows notification in the corner of the screen (the kind other apps show).
    Clicking it brings the app to the front. Returns False when there's no window to show it from."""
    if IS_MAC:  # (Mac version) a Mac notification
        return macwindow.toast(title, text, quiet)
    window = _window
    if not (window and window.alive and window.hwnd):
        return False
    window.toast_next = (str(title or TITLE)[:63], str(text or "")[:255], bool(quiet))
    window.toast_key = str(key or "")[:200]
    window.user32.PostMessageW(window.hwnd, WM_TOAST, 0, 0)
    return True


def take_clicked():
    """Once after the person clicked one of the app's Windows notifications: the key of the one they
    clicked (the newest one shown), or True when there's no key. Otherwise False."""
    window = _window
    if window and window.toast_clicked:
        window.toast_clicked = False
        return window.toast_key or True
    return False


def active():
    window = _window
    return bool(window and window.alive and window.hwnd)


def set_close_guard(fn):
    """fn() -> a reason to ask before the window closes (the page shows "You're live. Close anyway?")."""
    global _close_guard
    _close_guard = fn


def hide():
    """Hide the window to the little icon by the clock. Clicking the icon brings it back."""
    window = _window
    if window and window.alive and window.hwnd:
        window.user32.PostMessageW(window.hwnd, WM_HIDE, 0, 0)
        return True
    return False


def close():
    """Close the window (when the app quits, or "Close anyway") and wait a moment for it to go."""
    window = _window
    if window and window.alive and window.hwnd:
        window.force_close = True
        window.user32.PostMessageW(window.hwnd, WM_CLOSE, 0, 0)
        window.thread.join(3)


# ---------------------------------------------------------------- COM plumbing

class GUID(ctypes.Structure):
    _fields_ = [("data1", wintypes.DWORD), ("data2", wintypes.WORD), ("data3", wintypes.WORD),
                ("data4", ctypes.c_ubyte * 8)]


def _method(obj, index, *argtypes):
    """A COM object's method number index, ready to call (the object is passed for you)."""
    vtable = ctypes.cast(obj, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0]
    function = _FUNCTYPE(HRESULT, ctypes.c_void_p, *argtypes)(vtable[index])
    return lambda *args: function(obj, *args)


INVOKE = _FUNCTYPE(HRESULT, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p)
INVOKE_RESULT = _FUNCTYPE(HRESULT, ctypes.c_void_p, HRESULT, ctypes.c_void_p)
QUERY = _FUNCTYPE(HRESULT, ctypes.c_void_p, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p))
REFCOUNT = _FUNCTYPE(wintypes.ULONG, ctypes.c_void_p)


def _guid(text):
    guid = GUID()
    ctypes.windll.ole32.CLSIDFromString("{%s}" % text, ctypes.byref(guid))
    return bytes(guid)


IUNKNOWN = "00000000-0000-0000-c000-000000000046"
ENVIRONMENT_DONE = "4e8a3389-c9d8-4bd2-b6b5-124fee6cc14d"
CONTROLLER_DONE = "6c4819f3-c9b7-4260-8127-c9f5bde7f68c"
CLOSE_REQUESTED = "5c19e9e0-092f-486b-affa-ca8231913039"
NEW_WINDOW_REQUESTED = "d4c185fe-c81c-4989-97af-2d3fa7ab5651"
CONTROLLER2 = "c979903e-d4ca-4228-92eb-47ee3fa96eab"
PERMISSION_REQUESTED = "15e1c6a3-c72a-4df3-91d7-d097fbec6bfd"
NAVIGATION_STARTING = "9adbe429-f36d-432b-9ddc-f8881fbd76e3"


class Handler:
    """A small COM object WebView2 calls back: IUnknown plus Invoke.

    kind: which handler it is (its interface id). with_result: Invoke(HRESULT,
    object) (the "completed" handlers), else Invoke(sender, args).
    """

    def __init__(self, kind, invoke, with_result):
        known = {_guid(IUNKNOWN), _guid(kind)}

        def query(this, iid, out):
            if bytes(iid.contents) in known:
                out[0] = this
                return S_OK
            out[0] = None
            return E_NOINTERFACE

        self._functions = [QUERY(query), REFCOUNT(lambda this: 1), REFCOUNT(lambda this: 1),
                           (INVOKE_RESULT if with_result else INVOKE)(invoke)]
        self._vtable = (ctypes.c_void_p * 4)(*[ctypes.cast(f, ctypes.c_void_p) for f in self._functions])
        self._object = ctypes.c_void_p(ctypes.addressof(self._vtable))
        self.pointer = ctypes.addressof(self._object)


class Token(ctypes.Structure):
    _fields_ = [("value", ctypes.c_int64)]


class Color(ctypes.Structure):
    _fields_ = [("A", ctypes.c_ubyte), ("R", ctypes.c_ubyte), ("G", ctypes.c_ubyte), ("B", ctypes.c_ubyte)]


# ---------------------------------------------------------------- Windows

WNDPROC = _FUNCTYPE(ctypes.c_ssize_t, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)


class WNDCLASSEXW(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.UINT), ("style", wintypes.UINT), ("lpfnWndProc", WNDPROC),
                ("cbClsExtra", ctypes.c_int), ("cbWndExtra", ctypes.c_int), ("hInstance", wintypes.HINSTANCE),
                ("hIcon", wintypes.HANDLE), ("hCursor", wintypes.HANDLE), ("hbrBackground", wintypes.HANDLE),
                ("lpszMenuName", wintypes.LPCWSTR), ("lpszClassName", wintypes.LPCWSTR), ("hIconSm", wintypes.HANDLE)]


class WINDOWPLACEMENT(ctypes.Structure):
    _fields_ = [("length", wintypes.UINT), ("flags", wintypes.UINT), ("showCmd", wintypes.UINT),
                ("ptMinPosition", wintypes.POINT), ("ptMaxPosition", wintypes.POINT),
                ("rcNormalPosition", wintypes.RECT)]


_windows = {}  # hwnd -> Window, for the one window procedure all windows share
# Every COM callback object ever handed to WebView2. Never freed: WebView2 may
# still hold one after its window is gone, and they're tiny.
_handlers = []


def set_hotkeys(keys):
    """Keys that work everywhere, even in a game (the Live soundboard). keys: [{id, mods, vk}],
    mods: 1 Alt, 2 Ctrl, 4 Shift, 8 Windows. Returns the ids another program already uses."""
    global _hotkeys
    clean = []
    for k in keys or []:
        try:
            kid, mods, vk = int(k["id"]), int(k.get("mods") or 0) & 0xF, int(k["vk"])
        except (KeyError, TypeError, ValueError):
            continue
        if 1 <= kid <= 0xBFFF and 0 < vk < 256:
            clean.append((kid, mods, vk))
    _hotkeys = clean[:40]
    if IS_MAC:
        return macwindow.set_hotkeys(_hotkeys, key_actions)
    window = _window
    if window and window.alive and window.hwnd:
        window.user32.SendMessageW(window.hwnd, WM_HOTKEYS, 0, 0)  # waits until the window's thread did it
    return list(_hotkeys_taken)


def popout(url, data_folder, icon, on_top=True, see=100, close=False, on_closed=None, placement=None):
    """The Live chat in its own small window, on top of everything (a game too) if wanted.
    see: 100 = solid, lower = see-through. Returns False when there's no window of our own."""
    global _pop
    if IS_MAC:
        return macwindow.popout(url, on_top, see, close, on_closed, placement)
    if not available():
        return False
    with _lock:
        pop = _pop if _pop and _pop.alive else None
        if close:
            if pop:
                pop.cancel()
            return True
        if pop:
            pop.pop_on_top, pop.pop_see = bool(on_top), max(30, min(100, int(see or 100)))
            pop.user32.PostMessageW(pop.hwnd, WM_POPSET, 0, 0)
            pop.show()
            return True
        pop = _pop = Window(url, data_folder, icon, on_closed or (lambda placement: None), placement,
                            popout=True, on_top=bool(on_top), see=see)
    pop.thread.start()
    if not pop.started.wait(30):
        pop.cancel()
        return False
    return pop.ok


# ---- (3.10.0) Stream mode: the main window fills a monitor, or half of one

class _MONITORINFOEX(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT),
                ("dwFlags", wintypes.DWORD), ("szDevice", wintypes.WCHAR * 32)]


_staged_from = None  # where the main window was before Stream mode (a WINDOWPLACEMENT), to go back there


def _monitor_list():
    user32 = ctypes.windll.user32
    found = []
    proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HANDLE, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)

    def each(handle, hdc, rect, data):
        info = _MONITORINFOEX(cbSize=ctypes.sizeof(_MONITORINFOEX))
        if user32.GetMonitorInfoW(handle, ctypes.byref(info)):
            found.append((handle, info))
        return True
    callback = proc(each)
    user32.EnumDisplayMonitors.argtypes = [wintypes.HDC, ctypes.c_void_p, proc, wintypes.LPARAM]
    user32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.c_void_p]
    user32.EnumDisplayMonitors(None, None, callback, 0)
    return found


def monitors():
    """The screens, as [{id, x, y, w, h, primary, here}] (pixels; "here" = the app's window is on it now).
    Empty when that can't be known (not Windows)."""
    if IS_MAC:
        return macwindow.monitors()
    if os.name != "nt":
        return []
    try:
        user32 = ctypes.windll.user32
        window = _window
        here = None
        if window and window.alive and window.hwnd:
            user32.MonitorFromWindow.restype = wintypes.HANDLE
            user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
            here = user32.MonitorFromWindow(window.hwnd, 2)
        out = []
        for handle, info in _monitor_list():
            r = info.rcMonitor
            out.append({"id": info.szDevice, "x": r.left, "y": r.top, "w": r.right - r.left, "h": r.bottom - r.top,
                        "primary": bool(info.dwFlags & 1), "here": bool(here and handle == here)})
        return out
    except Exception:  # noqa: BLE001 (never break the page over this)
        return []


def stage(device, part="whole"):
    """Put the main window on the screen `device` (an id from monitors()): all of it, or a half
    (part: whole, top, bottom, left, right), so the rest stays free for Discord and such.
    Remembers where it was, for unstage(). Returns False when it can't."""
    global _staged_from
    if IS_MAC:
        return macwindow.stage(device, part)
    window = _window
    if os.name != "nt" or not (window and window.alive and window.hwnd):
        return False
    pick = next((info for handle, info in _monitor_list() if info.szDevice == device), None)
    if not pick:
        return False
    user32 = ctypes.windll.user32
    hwnd = wintypes.HWND(window.hwnd)
    if _staged_from is None:
        place = WINDOWPLACEMENT(length=ctypes.sizeof(WINDOWPLACEMENT))
        if user32.GetWindowPlacement(hwnd, ctypes.byref(place)):
            _staged_from = place
    w = pick.rcWork
    left, top, right, bottom = w.left, w.top, w.right, w.bottom
    if part == "top":
        bottom = top + (bottom - top) // 2
    elif part == "bottom":
        top = top + (bottom - top) // 2
    elif part == "left":
        right = left + (right - left) // 2
    elif part == "right":
        left = left + (right - left) // 2
    user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
    if user32.IsZoomed(hwnd) or user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, 9)  # SW_RESTORE (a maximized window can't be moved)
    user32.SetWindowPos(hwnd, None, left, top, right - left, bottom - top, 0x4 | 0x40)  # NOZORDER|SHOWWINDOW
    if part == "whole":
        user32.ShowWindow(hwnd, 3)  # SW_MAXIMIZE, on that screen
    else:
        # Windows 10/11 windows have an invisible border for resizing: grow by it so the window
        # meets the screen's edges with no gap.
        try:
            seen = wintypes.RECT()
            whole = wintypes.RECT()
            ctypes.windll.dwmapi.DwmGetWindowAttribute(hwnd, 9, ctypes.byref(seen), ctypes.sizeof(seen))  # EXTENDED_FRAME_BOUNDS
            user32.GetWindowRect(hwnd, ctypes.byref(whole))
            dl, dt, dr, db = seen.left - whole.left, seen.top - whole.top, whole.right - seen.right, whole.bottom - seen.bottom
            if 0 <= max(dl, dt, dr, db) < 40:
                user32.SetWindowPos(hwnd, None, left - dl, top - dt, right - left + dl + dr, bottom - top + dt + db, 0x4)
        except (AttributeError, OSError):
            pass
    user32.SetForegroundWindow(hwnd)
    return True


def unstage():
    """Back to where the window was before Stream mode."""
    global _staged_from
    if IS_MAC:
        return macwindow.unstage()
    window, place = _window, _staged_from
    _staged_from = None
    if os.name != "nt" or not (window and window.alive and window.hwnd and place):
        return False
    user32 = ctypes.windll.user32
    hwnd = wintypes.HWND(window.hwnd)
    if place.showCmd == 2:  # was minimized: come back as a normal window
        place.showCmd = 1
    user32.ShowWindow(hwnd, 9)  # SW_RESTORE first, so the old size takes
    user32.SetWindowPlacement(hwnd, ctypes.byref(place))
    return True


def game_chat(url, data_folder, icon, on=None, move=None, placement=None, on_closed=None):
    """(3.6.0) Your chat over the game you're playing: no window around it, see-through, always on top,
    and your mouse clicks go straight through to the game. move=True lets you drag and size it
    (then it gets a dark background and a bar to grab), move=False locks it again.
    on=False closes it. Returns False when there's no window of our own."""
    global _game
    if IS_MAC:
        return macwindow.game_chat(url, on, move, placement, on_closed)
    if not available():
        return False
    with _lock:
        g = _game if _game and _game.alive else None
        if on is False:
            if g:
                g.cancel()
            return True
        if g:
            if move is not None:
                g.game_move = bool(move)
                g.user32.PostMessageW(g.hwnd, WM_GAMESET, 0, 0)
            return True
        if on is None:
            return True
        g = _game = Window(url, data_folder, icon, on_closed or (lambda placement: None), placement,
                           popout=True, game=True)
        g.game_move = bool(move)
    g.thread.start()
    if not g.started.wait(30):
        g.cancel()
        return False
    return g.ok


def game_chat_state():
    if IS_MAC:
        return macwindow.game_chat_state()
    g = _game if _game and _game.alive else None
    return {"on": bool(g), "move": bool(g and g.game_move), "shown": bool(g and g.game_shown), "keyTaken": _game_key_taken}


def bubble(url, data_folder, icon, show, near=None, height=None):
    """(3.2.0) MyVault's small login pop-up in the corner of the screen the login window is on. It's on top
    of everything, has no title bar and isn't in the taskbar. near: the login window's (left, top, right,
    bottom). height: how tall the page wants it. Returns False when there's no window of our own."""
    global _bubble
    if not available():
        return False
    with _lock:
        b = _bubble if _bubble and _bubble.alive else None
        if not b and not show:
            return True
        if not b:
            b = _bubble = Window(url, data_folder, icon, lambda placement: None, None, popout=True, hidden=True,
                                 bubble=True)
            b.thread.start()
            fresh = True
        else:
            fresh = False
    if fresh and (not b.started.wait(30) or not b.ok):
        b.cancel()
        return False
    if near:
        b.bubble_near = tuple(int(n) for n in near)
    if height:
        b.bubble_h = max(120, min(520, int(height)))
    b.user32.PostMessageW(b.hwnd, WM_BUBBLE, 1 if show else 0, 0)
    return True


def clip_popup(url, data_folder, icon, show):
    """(3.4.0) The small "Clipped!" pop-up at the top of the screen you're playing on. Like MyVault's
    bubble: on top of everything, no title bar, not in the taskbar, and it never takes the keyboard from
    your game. Returns False when there's no window of our own (then the page shows its own toast)."""
    global _popup
    if not available():
        return False
    with _lock:
        p = _popup if _popup and _popup.alive else None
        if not p and not show:
            return True
        if not p:
            p = _popup = Window(url, data_folder, icon, lambda placement: None, None, popout=True, hidden=True,
                                bubble=True)
            p.popup = True
            p.thread.start()
            fresh = True
        else:
            fresh = False
    if fresh and (not p.started.wait(30) or not p.ok):
        p.cancel()
        return False
    p.user32.PostMessageW(p.hwnd, WM_BUBBLE, 1 if show else 0, 0)
    return True


def snip_cover(url, data_folder, icon, show):
    """(3.13.0) The window over all your screens that shows the screenshot to pick from. show True: the page
    loads the new picture first (the window stays hidden), then snip_reveal() shows it, so nothing flashes.
    Returns False when there's no window of our own."""
    global _snip
    if not available():
        return False
    with _lock:
        c = _snip if _snip and _snip.alive else None
        if not c and not show:
            return True
        if not c:
            c = _snip = Window(url, data_folder, icon, lambda placement: None, None, popout=True, hidden=True, bubble=True)
            c.snip = True
            c.thread.start()
            fresh = True
        else:
            fresh = False
    if fresh and (not c.started.wait(30) or not c.ok):
        c.cancel()
        return False
    c.user32.PostMessageW(c.hwnd, WM_SNIP, 2 if show else 0, 0)
    return True


def snip_popup(url, data_folder, icon, show):
    """(3.13.0) The pop-up in the corner of the screen your mouse is on, with the screenshot you just took.
    On top of everything, and it never takes the keyboard from your game. False: no window of our own."""
    global _snippop
    if IS_MAC:  # (Mac version) a notification instead
        return not show or macwindow.toast("Screenshot copied", "Paste it anywhere. It's saved too, if that's on.", quiet=True)
    if not available():
        return False
    with _lock:
        p = _snippop if _snippop and _snippop.alive else None
        if not p and not show:
            return True
        if not p:
            p = _snippop = Window(url, data_folder, icon, lambda placement: None, None, popout=True, hidden=True, bubble=True)
            p.snippop = True
            p.thread.start()
            fresh = True
        else:
            fresh = False
    if fresh and (not p.started.wait(30) or not p.ok):
        p.cancel()
        return False
    p.user32.PostMessageW(p.hwnd, WM_BUBBLE, 1 if show else 0, 0)
    return True


def snip_reveal():
    c = _snip
    if c and c.alive and c.hwnd:
        c.user32.PostMessageW(c.hwnd, WM_SNIP, 1, 0)


def snip_editor(url, data_folder, icon):
    """(3.13.0) The quick editor for the screenshot you just took (its own window, in the taskbar)."""
    global _snipedit
    if IS_MAC:
        return macwindow.snip_editor(url)
    if not available():
        return False
    with _lock:
        e = _snipedit if _snipedit and _snipedit.alive else None
        if e:
            e.user32.PostMessageW(e.hwnd, WM_SNIP, 2, 0)
            e.show()
            return True
        e = _snipedit = Window(url, data_folder, icon, lambda placement: None, None, popout=True)
        e.snipedit = True
    e.thread.start()
    if not e.started.wait(30):
        e.cancel()
        return False
    return e.ok


def snip_editor_close():
    if IS_MAC:
        return macwindow.snip_editor_close()
    e = _snipedit
    if e and e.alive:
        e.cancel()


def volume_popup(url, data_folder, icon, show=None, height=None):
    """(3.7.0) The volume pop-up above the icon by the clock: a slider for each app. show None: open it, or
    close it if it's open. It goes away by itself when you click anywhere else. False: no window of our own."""
    global _volpop
    if not available():
        return False
    with _lock:
        v = _volpop if _volpop and _volpop.alive else None
        if not v and show is False:
            return True
        if not v:
            v = _volpop = Window(url, data_folder, icon, lambda placement: None, None, popout=True, hidden=True, bubble=True)
            v.volpop = True
            v.thread.start()
            fresh = True
        else:
            fresh = False
    if fresh and (not v.started.wait(30) or not v.ok):
        v.cancel()
        return False
    if height:
        v.bubble_h = max(140, min(720, int(height)))
    if show is None:
        # (clicking the icon while it's open: the click itself closed it a moment ago, so it stays closed)
        show = not (v.user32.IsWindowVisible(v.hwnd) or time.time() - v.vol_hidden_at < 0.4)
    v.user32.PostMessageW(v.hwnd, WM_BUBBLE, 1 if show else 0, 0)
    return True


def volume_popup_height(height):
    """(3.7.0) The pop-up's page says how tall it is (more apps, more sliders)."""
    v = _volpop
    if not (v and v.alive and v.hwnd):
        return
    h = max(140, min(720, int(height)))
    if abs(h - v.bubble_h) > 2:
        v.bubble_h = h
        if v.user32.IsWindowVisible(v.hwnd):
            v.user32.PostMessageW(v.hwnd, WM_BUBBLE, 1, 0)


def set_tray_keep(on, hidden=False):
    """(3.7.0) The volume pop-up on or off (from Settings or the Audio page)."""
    global tray_keep, start_hidden
    tray_keep = bool(on)
    start_hidden = bool(hidden) and tray_keep
    window = _window
    if window and window.alive and window.hwnd and tray_keep:
        window.user32.PostMessageW(window.hwnd, WM_TRAYSET, 0, 0)


def is_bubble(hwnd):
    b = _bubble
    return bool(b and b.hwnd and int(b.hwnd) == int(hwnd))


def own_windows():
    """The app's own windows (the main one, the pop-out chat, the bubble...)."""
    return {int(h) for h in list(_windows)}


_engine_start = threading.Lock()  # (2.37.1) one start or stop of the hidden engine at a time


def engine(url, data_folder, icon, browser_args, close=False):
    with _engine_start:
        return _engine_now(url, data_folder, icon, browser_args, close)


def _engine_now(url, data_folder, icon, browser_args, close):
    """(2.37.0) A window nobody sees, for the Remote desktop: it sends this PC's screen and sound when you
    connect from your other PC. It has its own engine (data_folder) so its switches don't touch the app's
    window. Returns True when it's running (or closed, with close=True). (3.0.1) One per data folder: calls
    use one too, to share a screen other than the main one."""
    if not available():
        return False
    with _lock:
        engine = _engines.get(data_folder)
        running = engine if engine and engine.alive else None
        if close or (running and running.browser_args != browser_args):
            if running:
                running.cancel()
                running.thread.join(10)
            _engines.pop(data_folder, None)
            running = None
            if close:
                return True
        if running:
            return True
    # (2.37.1) After a screen switch the old engine's browser takes a moment to really quit, and WebView2
    # won't start the same data folder with other switches while it's still there. Try again for a while
    # instead of giving up (that left the sender gone until the app was restarted).
    for attempt in range(12):
        with _lock:
            engine = _engines.get(data_folder)
            if engine and engine.alive:
                return True
            win = _engines[data_folder] = Window(url, data_folder, icon, lambda placement: None, None, popout=True,
                                                 hidden=True, browser_args=browser_args)
        win.thread.start()
        if not win.started.wait(30):
            win.cancel()
        elif win.ok:
            return True
        win.thread.join(5)
        time.sleep(min(1 + attempt, 5))
    return False


@WNDPROC  # (it must sit right on this: Windows calls it for every window message)
def _window_procedure(hwnd, message, wparam, lparam):
    window = _windows.get(hwnd)
    if window:
        return window._message(hwnd, message, wparam, lparam)
    default = ctypes.windll.user32.DefWindowProcW
    default.restype = ctypes.c_ssize_t
    default.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    return default(hwnd, message, wparam, lparam)


class Window:
    def __init__(self, url, data_folder, icon, on_closed, placement=None, popout=False, on_top=False, see=100,
                 hidden=False, browser_args="", bubble=False, game=False):
        self.url, self.data_folder, self.icon, self.on_closed = url, data_folder, icon, on_closed
        self.hidden, self.browser_args = hidden, browser_args  # (2.37.0) the Remote desktop's screen sender
        self.popout, self.pop_on_top, self.pop_see = popout, on_top, max(30, min(100, int(see or 100)))
        self.placement = placement
        self.bubble, self.bubble_near, self.bubble_h = bubble, None, 230  # (3.2.0) MyVault's login pop-up
        self.popup = False  # (3.4.0) a bubble that's the Clips page's "Clipped!" pop-up instead
        self.volpop, self.vol_hidden_at = False, 0.0  # (3.7.0) a bubble that's the volume pop-up by the clock
        self.snip, self.snipedit, self.snippop = False, False, False  # (3.13.0) the screenshot cover (a bubble) / the screenshot editor
        self.game, self.game_move, self.game_shown = game, False, True  # (3.6.0) the chat over your game
        self.cancelled = False
        self.webview = None
        self.hwnd = None
        self.drag_path = None
        self.toast_next = None
        self.toast_clicked = False
        self.toast_key = ""
        self.tray = False  # the icon by the clock is there
        self.force_close = False  # close without asking (the app quits, or you said Close anyway)
        self.small_icon = None
        self.controller = None
        self.environment = None
        self.ok = False
        self.alive = False
        self.started = threading.Event()  # set once it's showing the page, or failed
        self.handlers = _handlers  # kept so Python doesn't free them while WebView2 uses them
        self.thread = threading.Thread(target=self._run, daemon=True)

    # ---- from other threads

    def show(self):
        if self.hwnd:
            self.user32.PostMessageW(self.hwnd, WM_SHOW, 0, 0)

    def cancel(self):
        self.cancelled = True
        if self.hwnd:
            self.user32.PostMessageW(self.hwnd, WM_CLOSE, 0, 0)

    # ---- the window's own thread

    def _run(self):
        try:
            self._setup()
        except Exception:
            self._fail()
            return
        message = wintypes.MSG()
        while self.user32.GetMessageW(ctypes.byref(message), None, 0, 0) > 0:
            self.user32.TranslateMessage(ctypes.byref(message))
            self.user32.DispatchMessageW(ctypes.byref(message))
        self.alive = False
        if self.ok:
            self.on_closed(self.closed_at)

    def _guarded(self, callback):
        """A WebView2 callback that, if anything in it goes wrong, gives up on the window
        (so the app opens Edge instead of waiting with a window that never shows)."""
        def run(*args):
            try:
                return callback(*args)
            except Exception:
                self._fail()
                self.user32.PostQuitMessage(0)
                return S_OK
        return run

    def _fail(self):
        self.ok = False
        if self.hwnd:
            hwnd, self.hwnd = self.hwnd, None
            self.user32.DestroyWindow(hwnd)
        self.started.set()

    def _setup(self):
        user32 = self.user32 = ctypes.WinDLL("user32", use_last_error=True)
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        user32.CreateWindowExW.restype = wintypes.HWND
        user32.CreateWindowExW.argtypes = [wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD,
                                           ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.HWND,
                                           wintypes.HANDLE, wintypes.HINSTANCE, ctypes.c_void_p]
        user32.DefWindowProcW.restype = ctypes.c_ssize_t
        user32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        user32.LoadImageW.restype = wintypes.HANDLE
        user32.LoadImageW.argtypes = [wintypes.HINSTANCE, wintypes.LPCWSTR, wintypes.UINT, ctypes.c_int,
                                      ctypes.c_int, wintypes.UINT]
        user32.LoadCursorW.restype = wintypes.HANDLE
        user32.LoadCursorW.argtypes = [wintypes.HINSTANCE, ctypes.c_void_p]
        user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        user32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        user32.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
        user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
        user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
        user32.IsIconic.argtypes = [wintypes.HWND]
        user32.IsWindowVisible.argtypes = [wintypes.HWND]
        user32.SetForegroundWindow.argtypes = [wintypes.HWND]
        user32.DestroyWindow.argtypes = [wintypes.HWND]
        kernel32.GetModuleHandleW.restype = wintypes.HMODULE
        gdi32 = ctypes.WinDLL("gdi32")
        gdi32.CreateSolidBrush.restype = wintypes.HANDLE

        ctypes.windll.ole32.CoInitializeEx(None, 2)  # COINIT_APARTMENTTHREADED: WebView2 needs it
        ctypes.windll.ole32.OleInitialize(None)  # for dragging files out of the window
        try:  # sharp text on high-resolution screens
            user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))  # per monitor v2
        except (AttributeError, OSError):
            pass
        try:
            scale = user32.GetDpiForSystem() / 96
        except (AttributeError, OSError):
            scale = 1

        instance = kernel32.GetModuleHandleW(None)
        big = user32.LoadImageW(None, self.icon, 1, 0, 0, 0x10 | 0x40)  # IMAGE_ICON, LR_LOADFROMFILE | LR_DEFAULTSIZE
        small = user32.LoadImageW(None, self.icon, 1, 16, 16, 0x10)
        r, g, b = BACKGROUND
        cls = WNDCLASSEXW(cbSize=ctypes.sizeof(WNDCLASSEXW), lpfnWndProc=_window_procedure, hInstance=instance,
                          hIcon=big, hIconSm=small, hCursor=user32.LoadCursorW(None, ctypes.c_void_p(32512)),
                          hbrBackground=gdi32.CreateSolidBrush(r | g << 8 | b << 16), lpszClassName="LelonsConverterWindow")
        self.small_icon = small
        user32.RegisterClassExW(ctypes.byref(cls))  # fails harmlessly when already registered

        width, height = (int(n * scale) for n in ((360, 230) if self.bubble else (380, 440) if self.game else (1060, 740) if self.snipedit
                                                  else (360, 560) if self.popout else SIZE))
        self.scale = scale
        self.closed_at = None
        x = y = -0x80000000  # CW_USEDEFAULT: Windows picks the spot
        if self.game:  # on top, not in the taskbar, never takes the keyboard, see-through and clicks go through
            ex, style = 0x8 | 0x80 | 0x08000000 | 0x80000 | 0x20, 0x80000000 | 0x02000000  # +LAYERED|TRANSPARENT; POPUP
            x, y = int(24 * scale), max(0, (user32.GetSystemMetrics(1) - height) // 3)  # left side, a bit above the middle
        elif self.volpop or self.snip:  # (3.7.0) like a bubble, but it takes the keyboard, so clicking anywhere else closes it
            ex, style = 0x8 | 0x80, 0x80000000 | 0x02000000  # TOPMOST|TOOLWINDOW; POPUP|CLIPCHILDREN
        elif self.bubble:  # no title bar, not in the taskbar, on top, and clicking it doesn't take the keyboard
            ex, style = 0x8 | 0x80 | 0x08000000, 0x80000000 | 0x02000000  # TOPMOST|TOOLWINDOW|NOACTIVATE; POPUP|CLIPCHILDREN
        else:
            ex, style = (0x8 if self.popout and self.pop_on_top else 0), 0x00CF0000 | 0x02000000
        self.hwnd = user32.CreateWindowExW(ex,  # WS_EX_TOPMOST
                                           "LelonsConverterWindow", TITLE + (" screenshot" if self.snip or self.snipedit else " clipped" if self.popup else " volume" if self.volpop else " login" if self.bubble else " chat" if self.popout else ""), style,
                                           # WS_OVERLAPPEDWINDOW, and WS_CLIPCHILDREN so the window
                                           # doesn't paint its background over the page
                                           x, y, width, height,
                                           None, None, instance, None)
        if not self.hwnd:
            raise OSError("no window")
        _windows[self.hwnd] = self
        if self.game:
            self._game_look(self.hwnd)
            try:  # (3.6.3) Windows 11 draws a thin outline around windows: none on the chat overlay
                none = ctypes.c_uint(0xFFFFFFFE)  # DWMWA_COLOR_NONE
                ctypes.windll.dwmapi.DwmSetWindowAttribute(wintypes.HWND(self.hwnd), 34, ctypes.byref(none), 4)  # DWMWA_BORDER_COLOR
            except (AttributeError, OSError):
                pass
        if self.bubble:
            try:  # Windows 11: rounded corners
                corner = ctypes.c_int(2)  # DWMWCP_ROUND
                ctypes.windll.dwmapi.DwmSetWindowAttribute(wintypes.HWND(self.hwnd), 33, ctypes.byref(corner), 4)
            except (AttributeError, OSError):
                pass
        self._restore_placement()
        for kind, handle in ((1, big), (0, small)):  # ICON_BIG, ICON_SMALL
            if handle:
                user32.SendMessageW(self.hwnd, WM_SETICON, kind, handle)
        self.title_bar()

        loader = ctypes.WinDLL(_loader_path())
        create = loader.CreateCoreWebView2EnvironmentWithOptions
        create.restype = HRESULT
        create.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR, ctypes.c_void_p, ctypes.c_void_p]
        handler = Handler(ENVIRONMENT_DONE, self._guarded(self._environment_ready), with_result=True)
        self.handlers.append(handler)
        os.makedirs(self.data_folder, exist_ok=True)
        with _args_lock:
            # WebView2 reads its extra switches when the engine starts. The Remote desktop's hidden engine
            # gets its own (it picks the whole screen by itself); the app's window keeps the normal ones.
            before = os.environ.get("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")
            if self.browser_args:
                os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = self.browser_args
            try:
                made = create(None, self.data_folder, None, handler.pointer)
            finally:
                if self.browser_args:
                    if before is None:
                        os.environ.pop("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", None)
                    else:
                        os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = before
        if made != S_OK:
            raise OSError("WebView2 isn't installed")

    def _environment_ready(self, this, error, environment):
        if error != S_OK or not environment:
            self._fail()
            self.user32.PostQuitMessage(0)
            return S_OK
        _method(environment, 1)()  # AddRef: keep it while the window is open
        self.environment = environment
        handler = Handler(CONTROLLER_DONE, self._guarded(self._controller_ready), with_result=True)
        self.handlers.append(handler)
        result = _method(environment, 3, wintypes.HWND, ctypes.c_void_p)(self.hwnd, handler.pointer)
        if result != S_OK:
            self._fail()
            self.user32.PostQuitMessage(0)
        return S_OK

    def _controller_ready(self, this, error, controller):
        if error != S_OK or not controller or self.cancelled:
            self._fail()
            self.user32.PostQuitMessage(0)
            return S_OK
        _method(controller, 1)()  # AddRef: keep it after this call
        self.controller = controller
        webview = ctypes.c_void_p()
        _method(controller, 25, ctypes.POINTER(ctypes.c_void_p))(ctypes.byref(webview))  # get_CoreWebView2
        self.webview = webview.value

        # The page's own background colour while it loads (ICoreWebView2Controller2).
        iid = GUID.from_buffer_copy(_guid(CONTROLLER2))
        controller2 = ctypes.c_void_p()
        if _method(controller, 0, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p))(
                ctypes.byref(iid), ctypes.byref(controller2)) == S_OK and controller2.value:
            r, g, b = BACKGROUND
            # (3.6.0) The chat over your game has no background at all: you see the game behind it.
            _method(controller2.value, 27, Color)(Color(0, 0, 0, 0) if self.game else Color(255, r, g, b))
            _method(controller2.value, 2)()

        settings = ctypes.c_void_p()
        _method(self.webview, 3, ctypes.POINTER(ctypes.c_void_p))(ctypes.byref(settings))
        if settings.value:
            _method(settings.value, 10, wintypes.BOOL)(False)  # no status bar at the bottom
            _method(settings.value, 12, wintypes.BOOL)(False)  # no developer tools
            _method(settings.value, 18, wintypes.BOOL)(False)  # the page does Ctrl+scroll itself (the Size setting)
            _method(settings.value, 2)()

        # The page closes itself after starting an update: close the window too.
        token = Token()
        close = Handler(CLOSE_REQUESTED, self._close_requested, with_result=False)
        self.handlers.append(close)
        _method(self.webview, 59, ctypes.c_void_p, ctypes.POINTER(Token))(close.pointer, ctypes.byref(token))
        # Links that would open a new window open in the normal browser instead.
        popup = Handler(NEW_WINDOW_REQUESTED, self._new_window, with_result=False)
        self.handlers.append(popup)
        _method(self.webview, 44, ctypes.c_void_p, ctypes.POINTER(Token))(popup.pointer, ctypes.byref(token))
        # The microphone for calls, without a question every time (the page's address changes each start).
        allow = Handler(PERMISSION_REQUESTED, self._permission, with_result=False)
        self.handlers.append(allow)
        _method(self.webview, 23, ctypes.c_void_p, ctypes.POINTER(Token))(allow.pointer, ctypes.byref(token))

        # (2.33.0) The window only ever shows the app itself: an outside page opens in the normal browser.
        navigate = Handler(NAVIGATION_STARTING, self._navigation_starting, with_result=False)
        self.handlers.append(navigate)
        _method(self.webview, 7, ctypes.c_void_p, ctypes.POINTER(Token))(navigate.pointer, ctypes.byref(token))

        self._fit()
        self._zoom()
        _method(self.webview, 5, wintypes.LPCWSTR)(self.url)  # Navigate
        if self.game:
            self.user32.ShowWindow(self.hwnd, 4)  # SW_SHOWNOACTIVATE: your game keeps the keyboard
        elif not self.hidden and not (start_hidden and not self.popout):  # (3.7.0: started with Windows: by the clock)
            self.user32.ShowWindow(self.hwnd, 3 if self.maximized else 1)  # SW_SHOWMAXIMIZED / SW_SHOWNORMAL
            self.user32.SetForegroundWindow(self.hwnd)
        _method(controller, 4, wintypes.BOOL)(True)  # put_IsVisible
        _method(controller, 12, ctypes.c_int)(0)  # MoveFocus: typing goes to the page
        self.ok = self.alive = True
        if not self.popout and tray_keep:
            self._tray_icon(self.hwnd)
        if self.game:
            self._game_start(self.hwnd)
        elif self.popout and not self.bubble:
            self._pop_style(self.hwnd)
        elif _hotkeys and not self.hidden:
            self._use_hotkeys(self.hwnd)
        self.started.set()
        return S_OK

    def title_bar(self):
        try:  # a dark (or light) title bar, to match the theme
            dark = ctypes.c_int(1 if _dark else 0)
            ctypes.windll.dwmapi.DwmSetWindowAttribute(wintypes.HWND(self.hwnd), 20, ctypes.byref(dark), 4)
        except (AttributeError, OSError):
            pass

    def _zoom(self):
        if self.controller:
            _method(self.controller, 8, ctypes.c_double)(max(0.5, min(2.0, _zoom)))  # put_ZoomFactor

    def _restore_placement(self):
        """Put the window where it was last time, if that's still on a screen."""
        self.maximized = False
        try:
            left, top, right, bottom, maximized = (int(n) for n in self.placement)
        except (TypeError, ValueError):
            return
        rect = wintypes.RECT(left, top, right, bottom)
        if right - left < (200 if self.popout else 400) or bottom - top < 200:
            return
        monitor = ctypes.windll.user32.MonitorFromRect
        monitor.restype = wintypes.HANDLE
        monitor.argtypes = [ctypes.POINTER(wintypes.RECT), wintypes.DWORD]
        if not monitor(ctypes.byref(rect), 0):  # MONITOR_DEFAULTTONULL: not on any screen now
            return
        place = WINDOWPLACEMENT(length=ctypes.sizeof(WINDOWPLACEMENT), showCmd=0, rcNormalPosition=rect)  # SW_HIDE
        ctypes.windll.user32.SetWindowPlacement(wintypes.HWND(self.hwnd), ctypes.byref(place))
        self.maximized = bool(maximized)

    def _remember_placement(self, hwnd):
        place = WINDOWPLACEMENT(length=ctypes.sizeof(WINDOWPLACEMENT))
        if ctypes.windll.user32.GetWindowPlacement(wintypes.HWND(hwnd), ctypes.byref(place)):
            r = place.rcNormalPosition
            # 3: maximized now. 2 (WPF_RESTORETOMAXIMIZED): minimized from maximized.
            maximized = place.showCmd == 3 or (place.showCmd == 2 and place.flags & 2)
            self.closed_at = [r.left, r.top, r.right, r.bottom, int(bool(maximized))]

    def _close_requested(self, this, sender, args):
        self.force_close = True
        self.user32.PostMessageW(self.hwnd, WM_CLOSE, 0, 0)
        return S_OK

    def _is_app(self, link):
        """True for the app's own pages (http://127.0.0.1:<its port>/...)."""
        own = urllib.parse.urlsplit(self.url)
        there = urllib.parse.urlsplit(link or "")
        return there.scheme == "http" and there.netloc == own.netloc

    def _uri(self, args):
        uri = ctypes.c_wchar_p()
        _method(args, 3, ctypes.POINTER(ctypes.c_wchar_p))(ctypes.byref(uri))  # get_Uri (both kinds of args)
        link = uri.value or ""
        ctypes.windll.ole32.CoTaskMemFree(uri)
        return link

    def _permission(self, this, sender, args):
        kind = ctypes.c_int()
        _method(args, 4, ctypes.POINTER(ctypes.c_int))(ctypes.byref(kind))  # get_PermissionKind
        # The microphone and camera, for calls: only the app's own page gets them without asking (2.33.0).
        if kind.value in (1, 2) and self._is_app(self._uri(args)):  # MICROPHONE, CAMERA
            _method(args, 7, ctypes.c_int)(1)  # put_State: COREWEBVIEW2_PERMISSION_STATE_ALLOW
        return S_OK

    def _navigation_starting(self, this, sender, args):
        link = self._uri(args)
        if self._is_app(link) or link.startswith("about:"):
            return S_OK
        _method(args, 8, wintypes.BOOL)(True)  # put_Cancel
        if link.startswith(("https://", "http://")):
            os.startfile(link)
        return S_OK

    def _new_window(self, this, sender, args):
        uri = ctypes.c_wchar_p()
        _method(args, 3, ctypes.POINTER(ctypes.c_wchar_p))(ctypes.byref(uri))  # get_Uri
        _method(args, 6, wintypes.BOOL)(True)  # put_Handled: no WebView2 popup
        link = uri.value or ""
        ctypes.windll.ole32.CoTaskMemFree(uri)
        if link.startswith(("https://", "http://")):
            os.startfile(link)
        return S_OK

    def _tray_data(self, hwnd, flags):
        data = NOTIFYICONDATAW()
        data.cbSize = ctypes.sizeof(NOTIFYICONDATAW)
        data.hWnd = hwnd
        data.uID = 1
        data.uFlags = flags
        data.uCallbackMessage = WM_TRAY
        data.hIcon = self.small_icon
        data.szTip = TITLE
        return data

    def _tray_icon(self, hwnd):
        shell = ctypes.windll.shell32
        shell.Shell_NotifyIconW.argtypes = [wintypes.DWORD, ctypes.c_void_p]
        if not self.tray:
            # Windows shows notifications for an icon by the clock, so the app puts one there the first time.
            self.tray = bool(shell.Shell_NotifyIconW(0, ctypes.byref(self._tray_data(hwnd, 0x1 | 0x2 | 0x4))))  # NIM_ADD: MESSAGE, ICON, TIP
        return self.tray

    def _toast(self, hwnd, title, text, quiet):
        shell = ctypes.windll.shell32
        if not self._tray_icon(hwnd):
            return
        data = self._tray_data(hwnd, 0x10)  # NIF_INFO
        data.szInfoTitle = title
        data.szInfo = text or " "
        data.dwInfoFlags = 0x10 if quiet else 0  # NIIF_NOSOUND (the app plays its own ding)
        shell.Shell_NotifyIconW(1, ctypes.byref(data))  # NIM_MODIFY

    def _use_hotkeys(self, hwnd):
        global _hotkeys_taken
        user32 = ctypes.windll.user32
        user32.RegisterHotKey.argtypes = [wintypes.HWND, ctypes.c_int, wintypes.UINT, wintypes.UINT]
        user32.UnregisterHotKey.argtypes = [wintypes.HWND, ctypes.c_int]
        for kid in getattr(self, "hotkeys_on", []):
            user32.UnregisterHotKey(hwnd, kid)
        self.hotkeys_on, taken = [], []
        for kid, mods, vk in _hotkeys:
            if user32.RegisterHotKey(hwnd, kid, mods | 0x4000, vk):  # MOD_NOREPEAT: holding the key plays it once
                self.hotkeys_on.append(kid)
            else:
                taken.append(kid)
        _hotkeys_taken = taken

    def _pop_style(self, hwnd):
        user32 = ctypes.windll.user32
        user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
        user32.SetWindowPos(hwnd, wintypes.HWND(-1 if self.pop_on_top else -2), 0, 0, 0, 0, 0x1 | 0x2 | 0x10)  # (NO)TOPMOST; NOSIZE|NOMOVE|NOACTIVATE
        get = getattr(user32, "GetWindowLongPtrW", user32.GetWindowLongW)
        put = getattr(user32, "SetWindowLongPtrW", user32.SetWindowLongW)
        get.restype = ctypes.c_ssize_t
        get.argtypes = [wintypes.HWND, ctypes.c_int]
        put.restype = ctypes.c_ssize_t
        put.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_ssize_t]
        style = get(hwnd, -20)  # GWL_EXSTYLE
        if self.pop_see < 100:
            put(hwnd, -20, style | 0x80000)  # WS_EX_LAYERED
            user32.SetLayeredWindowAttributes.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_ubyte, wintypes.DWORD]
            user32.SetLayeredWindowAttributes(hwnd, 0, int(255 * self.pop_see / 100), 0x2)  # LWA_ALPHA
        elif style & 0x80000:
            put(hwnd, -20, style & ~0x80000)

    def _place_bubble(self, hwnd, show):
        user32 = self.user32
        if not show:
            user32.ShowWindow(hwnd, 0)  # SW_HIDE
            return
        if self.popup:
            return self._place_popup(hwnd)
        if self.snippop:
            return self._place_snippop(hwnd)
        if self.volpop:
            return self._place_volpop(hwnd)
        w, h = int(360 * self.scale), int(self.bubble_h * self.scale)
        near = wintypes.RECT(*(self.bubble_near or (0, 0, 1, 1)))
        monitor = user32.MonitorFromRect
        monitor.restype = wintypes.HANDLE
        monitor.argtypes = [ctypes.POINTER(wintypes.RECT), wintypes.DWORD]

        class MONITORINFO(ctypes.Structure):
            _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]
        info = MONITORINFO(cbSize=ctypes.sizeof(MONITORINFO))
        user32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(MONITORINFO)]
        user32.GetMonitorInfoW(monitor(ctypes.byref(near), 2), ctypes.byref(info))  # MONITOR_DEFAULTTONEAREST
        work = info.rcWork
        gap = int(16 * self.scale)
        user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
        user32.SetWindowPos(hwnd, wintypes.HWND(-1), work.right - w - gap, work.bottom - h - gap, w, h, 0x10 | 0x40)  # TOPMOST; NOACTIVATE|SHOWWINDOW
        self._fit()
        if self.webview:
            _method(self.webview, 33, wintypes.LPCWSTR)("bubble:show")  # PostWebMessageAsString: look again now

    def _place_popup(self, hwnd):
        """(3.4.0) At the top middle of the screen the window in front is on (your game), above the taskbar
        and everything else."""
        user32 = self.user32
        w, h = int(300 * self.scale), int(72 * self.scale)
        user32.GetForegroundWindow.restype = wintypes.HWND
        user32.MonitorFromWindow.restype = wintypes.HANDLE
        user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]

        class MONITORINFO(ctypes.Structure):
            _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]
        info = MONITORINFO(cbSize=ctypes.sizeof(MONITORINFO))
        user32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(MONITORINFO)]
        user32.GetMonitorInfoW(user32.MonitorFromWindow(user32.GetForegroundWindow(), 2), ctypes.byref(info))  # NEAREST
        screen = info.rcMonitor
        x = screen.left + (screen.right - screen.left - w) // 2
        user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
        user32.SetWindowPos(hwnd, wintypes.HWND(-1), x, screen.top + int(20 * self.scale), w, h, 0x10 | 0x40)  # TOPMOST; NOACTIVATE|SHOWWINDOW
        self._fit()
        if self.webview:
            _method(self.webview, 33, wintypes.LPCWSTR)("bubble:show")  # PostWebMessageAsString

    def _place_snippop(self, hwnd):
        """(3.13.0) Bottom right, above the taskbar, on the screen your mouse is on."""
        user32 = self.user32
        w, h = int(316 * self.scale), int(248 * self.scale)
        pt = wintypes.POINT()
        user32.GetCursorPos(ctypes.byref(pt))
        user32.MonitorFromPoint.restype = wintypes.HANDLE
        user32.MonitorFromPoint.argtypes = [wintypes.POINT, wintypes.DWORD]

        class MONITORINFO(ctypes.Structure):
            _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]
        info = MONITORINFO(cbSize=ctypes.sizeof(MONITORINFO))
        user32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(MONITORINFO)]
        user32.GetMonitorInfoW(user32.MonitorFromPoint(pt, 2), ctypes.byref(info))  # NEAREST
        work, gap = info.rcWork, int(16 * self.scale)
        try:  # Windows 11: round corners like its own pop-ups
            round_ = ctypes.c_int(2)  # DWMWCP_ROUND
            ctypes.windll.dwmapi.DwmSetWindowAttribute(wintypes.HWND(hwnd), 33, ctypes.byref(round_), 4)  # DWMWA_WINDOW_CORNER_PREFERENCE
        except (AttributeError, OSError):
            pass
        user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
        user32.SetWindowPos(hwnd, wintypes.HWND(-1), work.right - w - gap, work.bottom - h - gap, w, h, 0x10 | 0x40)  # TOPMOST; NOACTIVATE|SHOWWINDOW
        self._fit()
        if self.webview:
            _method(self.webview, 33, wintypes.LPCWSTR)("bubble:show")  # PostWebMessageAsString

    def _place_volpop(self, hwnd):
        """(3.7.0) In the corner by the clock, on the screen your mouse is on, and it takes the keyboard
        (so a click anywhere else closes it, like Windows' own volume)."""
        user32 = self.user32
        w, h = int(340 * self.scale), int(self.bubble_h * self.scale)
        pt = wintypes.POINT()
        user32.GetCursorPos(ctypes.byref(pt))
        user32.MonitorFromPoint.restype = wintypes.HANDLE
        user32.MonitorFromPoint.argtypes = [wintypes.POINT, wintypes.DWORD]

        class MONITORINFO(ctypes.Structure):
            _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]
        info = MONITORINFO(cbSize=ctypes.sizeof(MONITORINFO))
        user32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(MONITORINFO)]
        user32.GetMonitorInfoW(user32.MonitorFromPoint(pt, 2), ctypes.byref(info))  # NEAREST
        work, screen = info.rcWork, info.rcMonitor
        gap = int(12 * self.scale)
        x, y = work.right - w - gap, work.bottom - h - gap
        if work.top > screen.top:  # the taskbar is at the top
            y = work.top + gap
        if work.left > screen.left:  # or on the left
            x = work.left + gap
        user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
        user32.SetWindowPos(hwnd, wintypes.HWND(-1), x, y, w, h, 0x40)  # TOPMOST; SHOWWINDOW
        user32.SetForegroundWindow(hwnd)
        self._fit()
        if self.webview:
            _method(self.controller, 12, ctypes.c_int)(0)  # MoveFocus: the page has the keyboard (Esc closes it)
            _method(self.webview, 33, wintypes.LPCWSTR)("bubble:show")  # PostWebMessageAsString: look again now

    def _snip_message(self, hwnd, what):
        """(3.13.0) 0: hide the cover. 1: show it over every screen and take the keyboard (Esc). 2: tell the
        page there's a new picture (the cover loads it while hidden, then asks to be shown)."""
        user32 = self.user32
        if what == 2:
            if self.webview:
                _method(self.webview, 33, wintypes.LPCWSTR)("snip:new")  # PostWebMessageAsString
            return
        if not self.snip:
            return
        if what == 0:
            user32.ShowWindow(hwnd, 0)  # SW_HIDE
            return
        m = user32.GetSystemMetrics
        user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
        user32.SetWindowPos(hwnd, wintypes.HWND(-1), m(76), m(77), m(78), m(79), 0x40)  # the whole desktop; TOPMOST; SHOWWINDOW
        user32.SetForegroundWindow(hwnd)
        self._fit()
        if self.controller:
            _method(self.controller, 12, ctypes.c_int)(0)  # MoveFocus: Esc and Enter go to the page

    def _tray_menu(self, hwnd):
        """(3.7.0) Right-click on the icon by the clock: Open VaultHub, Volume, Quit."""
        user32 = self.user32
        user32.CreatePopupMenu.restype = wintypes.HANDLE
        user32.AppendMenuW.argtypes = [wintypes.HANDLE, wintypes.UINT, ctypes.c_size_t, wintypes.LPCWSTR]
        user32.TrackPopupMenu.argtypes = [wintypes.HANDLE, wintypes.UINT, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.HWND, ctypes.c_void_p]
        user32.DestroyMenu.argtypes = [wintypes.HANDLE]
        menu = user32.CreatePopupMenu()
        user32.AppendMenuW(menu, 0, 1, "Open " + TITLE)
        if tray_keep and tray_menu:
            user32.AppendMenuW(menu, 0, 2, tray_menu)
        user32.AppendMenuW(menu, 0x800, 0, None)  # MF_SEPARATOR
        user32.AppendMenuW(menu, 0, 3, "Quit " + TITLE)
        pt = wintypes.POINT()
        user32.GetCursorPos(ctypes.byref(pt))
        user32.SetForegroundWindow(hwnd)
        picked = user32.TrackPopupMenu(menu, 0x100 | 0x2 | 0x20, pt.x, pt.y, 0, hwnd, None)  # RETURNCMD|RIGHTBUTTON|BOTTOMALIGN
        user32.PostMessageW(hwnd, 0, 0, 0)  # WM_NULL (so the menu closes properly)
        user32.DestroyMenu(menu)
        if picked == 1:
            self._show_main(hwnd)
        elif picked == 2 and tray_click:
            tray_click()
        elif picked == 3 and tray_quit:
            tray_quit()

    def _show_main(self, hwnd):
        if self.user32.IsIconic(hwnd):
            self.user32.ShowWindow(hwnd, 9)  # SW_RESTORE
        elif not self.user32.IsWindowVisible(hwnd):
            self.user32.ShowWindow(hwnd, 5)  # SW_SHOW
        self.user32.SetForegroundWindow(hwnd)

    # ---- (3.6.0) the chat over your game

    def _game_look(self, hwnd):
        """See-through where the page draws nothing (the game shows through), or, while you move it,
        a dark rounded box with a bar to grab."""
        user32 = ctypes.windll.user32
        user32.SetLayeredWindowAttributes.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_ubyte, wintypes.DWORD]
        user32.SetLayeredWindowAttributes(hwnd, 0, 255, 0x2)  # LWA_ALPHA, fully drawn (the see-through comes from below)

        class BLURBEHIND(ctypes.Structure):
            _fields_ = [("dwFlags", wintypes.DWORD), ("fEnable", wintypes.BOOL), ("hRgnBlur", wintypes.HANDLE),
                        ("fTransitionOnMaximized", wintypes.BOOL)]
        try:
            gdi32 = ctypes.windll.gdi32
            gdi32.CreateRectRgn.restype = wintypes.HANDLE
            region = gdi32.CreateRectRgn(0, 0, -1, -1)  # an empty region: no blur, just per-pixel see-through
            blur = BLURBEHIND(0x1 | 0x2, not self.game_move, region, False)  # DWM_BB_ENABLE | DWM_BB_BLURREGION
            ctypes.windll.dwmapi.DwmEnableBlurBehindWindow(wintypes.HWND(hwnd), ctypes.byref(blur))
            gdi32.DeleteObject.argtypes = [wintypes.HANDLE]
            gdi32.DeleteObject(region)
        except (AttributeError, OSError):
            pass

    def _game_start(self, hwnd):
        global _game_key_taken
        user32 = ctypes.windll.user32
        user32.RegisterHotKey.argtypes = [wintypes.HWND, ctypes.c_int, wintypes.UINT, wintypes.UINT]
        _game_key_taken = not user32.RegisterHotKey(hwnd, GAME_KEY, 0x2 | 0x4 | 0x4000, 0x43)  # Ctrl+Shift+C
        user32.SetTimer.argtypes = [wintypes.HWND, ctypes.c_size_t, wintypes.UINT, ctypes.c_void_p]
        user32.SetTimer(hwnd, 1, 2000, None)  # a game going fullscreen can push it down: put it back on top
        self._game_set(hwnd)

    def _game_set(self, hwnd):
        user32 = ctypes.windll.user32
        get = getattr(user32, "GetWindowLongPtrW", user32.GetWindowLongW)
        put = getattr(user32, "SetWindowLongPtrW", user32.SetWindowLongW)
        get.restype = put.restype = ctypes.c_ssize_t
        get.argtypes = [wintypes.HWND, ctypes.c_int]
        put.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_ssize_t]
        style = get(hwnd, -20)  # GWL_EXSTYLE
        put(hwnd, -20, (style & ~0x20) if self.game_move else (style | 0x20))  # WS_EX_TRANSPARENT: clicks go through
        self._game_look(hwnd)
        self._fit()
        self._game_redraw(hwnd)
        self._game_top(hwnd)

    def _game_redraw(self, hwnd):
        """(3.8.1) Paint the whole window again right now, child (the page) too, so nothing of the
        "drag me" box is left behind as an outline once you press Done."""
        user32 = ctypes.windll.user32
        user32.RedrawWindow.argtypes = [wintypes.HWND, ctypes.c_void_p, ctypes.c_void_p, wintypes.UINT]
        user32.RedrawWindow(hwnd, None, None, 0x1 | 0x4 | 0x80 | 0x100 | 0x400)  # INVALIDATE|ERASE|ALLCHILDREN|UPDATENOW|FRAME

    def _game_top(self, hwnd):
        user32 = ctypes.windll.user32
        user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
        user32.SetWindowPos(hwnd, wintypes.HWND(-1), 0, 0, 0, 0, 0x1 | 0x2 | 0x10)  # TOPMOST; NOSIZE|NOMOVE|NOACTIVATE

    def _game_done_rect(self, w):
        s = self.scale
        return (w - int(76 * s), int(5 * s), w - int(8 * s), int((GAME_BAR - 5) * s))

    def _game_paint(self, hwnd):
        user32, gdi32 = ctypes.windll.user32, ctypes.windll.gdi32

        class PAINTSTRUCT(ctypes.Structure):
            _fields_ = [("hdc", wintypes.HDC), ("fErase", wintypes.BOOL), ("rcPaint", wintypes.RECT),
                        ("fRestore", wintypes.BOOL), ("fIncUpdate", wintypes.BOOL), ("rgbReserved", ctypes.c_byte * 32)]
        ps = PAINTSTRUCT()
        user32.BeginPaint.restype = wintypes.HDC
        user32.BeginPaint.argtypes = [wintypes.HWND, ctypes.POINTER(PAINTSTRUCT)]
        user32.EndPaint.argtypes = [wintypes.HWND, ctypes.POINTER(PAINTSTRUCT)]
        user32.FillRect.argtypes = [wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.HANDLE]
        gdi32.CreateSolidBrush.restype = wintypes.HANDLE
        gdi32.DeleteObject.argtypes = [wintypes.HANDLE]
        hdc = user32.BeginPaint(hwnd, ctypes.byref(ps))
        rect = wintypes.RECT()
        user32.GetClientRect(hwnd, ctypes.byref(rect))
        # Not moving: black, which is see-through here. Moving: a dark box with a bar to grab.
        back = gdi32.CreateSolidBrush(0x00221c1a if self.game_move else 0)
        user32.FillRect(hdc, ctypes.byref(rect), back)
        gdi32.DeleteObject(back)
        if self.game_move:
            s = self.scale
            bar = wintypes.RECT(0, 0, rect.right, int(GAME_BAR * s))
            brush = gdi32.CreateSolidBrush(0x00302826)
            user32.FillRect(hdc, ctypes.byref(bar), brush)
            gdi32.DeleteObject(brush)
            l, t, r, b = self._game_done_rect(rect.right)
            done = wintypes.RECT(l, t, r, b)
            yellow = gdi32.CreateSolidBrush(0x0032d2ff)  # the app's yellow (BGR)
            user32.FillRect(hdc, ctypes.byref(done), yellow)
            gdi32.DeleteObject(yellow)
            gdi32.CreateFontW.restype = wintypes.HANDLE
            font = gdi32.CreateFontW(-int(13 * s), 0, 0, 0, 600, 0, 0, 0, 1, 0, 0, 5, 0, "Segoe UI")
            gdi32.SelectObject.restype = wintypes.HANDLE
            gdi32.SelectObject.argtypes = [wintypes.HDC, wintypes.HANDLE]
            old = gdi32.SelectObject(hdc, font)
            gdi32.SetBkMode(hdc, 1)  # TRANSPARENT
            user32.DrawTextW.argtypes = [wintypes.HDC, wintypes.LPCWSTR, ctypes.c_int, ctypes.POINTER(wintypes.RECT), wintypes.UINT]
            gdi32.SetTextColor(hdc, 0x00d8d8d8)
            text = wintypes.RECT(int(12 * s), 0, l - int(8 * s), int(GAME_BAR * s))
            user32.DrawTextW(hdc, "Drag to move, edges to size", -1, ctypes.byref(text), 0x20 | 0x4 | 0x8000)  # SINGLELINE|VCENTER|END_ELLIPSIS
            gdi32.SetTextColor(hdc, 0x00141414)
            user32.DrawTextW(hdc, "Done", -1, ctypes.byref(done), 0x20 | 0x4 | 0x1)  # SINGLELINE|VCENTER|CENTER
            gdi32.SelectObject(hdc, old)
            gdi32.DeleteObject(font)
        user32.EndPaint(hwnd, ctypes.byref(ps))

    def _game_hit(self, hwnd, lparam):
        """While you move it: the bar drags it, the edges size it, Done locks it again."""
        if not self.game_move:
            return 0  # HTNOWHERE (clicks go through anyway)
        x, y = ctypes.c_short(lparam & 0xFFFF).value, ctypes.c_short((lparam >> 16) & 0xFFFF).value
        rect = wintypes.RECT()
        self.user32.GetWindowRect(hwnd, ctypes.byref(rect))
        x, y = x - rect.left, y - rect.top
        w, h, e = rect.right - rect.left, rect.bottom - rect.top, int(8 * self.scale)
        left, right, top, bottom = x < e, x >= w - e, y < e, y >= h - e
        if top and left: return 13  # HTTOPLEFT
        if top and right: return 14  # HTTOPRIGHT
        if bottom and left: return 16  # HTBOTTOMLEFT
        if bottom and right: return 17  # HTBOTTOMRIGHT
        if left: return 10  # HTLEFT
        if right: return 11  # HTRIGHT
        if top: return 12  # HTTOP
        if bottom: return 15  # HTBOTTOM
        l, t, r, b = self._game_done_rect(w)
        if l <= x < r and t <= y < b:
            return 1  # HTCLIENT: the Done button
        return 2  # HTCAPTION: drag

    def _fit(self):
        if self.controller:
            rect = wintypes.RECT()
            self.user32.GetClientRect(self.hwnd, ctypes.byref(rect))
            if self.game and self.game_move:  # room for the bar and the edges you grab (the window draws those)
                e = int(8 * self.scale)
                rect = wintypes.RECT(e, int(GAME_BAR * self.scale), max(e + 1, rect.right - e), max(int(GAME_BAR * self.scale) + 1, rect.bottom - e))
            _method(self.controller, 6, wintypes.RECT)(rect)  # put_Bounds

    def _message(self, hwnd, message, wparam, lparam):
        if message == WM_CLOSE and not self.popout and not self.force_close and tray_keep and self.webview:
            # (3.7.0) The volume pop-up is on: VaultHub keeps running by the clock (Quit is in the icon's menu).
            self._tray_icon(hwnd)
            self.user32.ShowWindow(hwnd, 0)  # SW_HIDE
            if not getattr(self, "told_tray", False):
                self.told_tray = True
                try:
                    self._toast(hwnd, TITLE, f"{TITLE} is still running by the clock, {tray_note}. Right-click the icon to quit.", True)
                except Exception:  # noqa: BLE001
                    pass
            return 0
        if message == WM_TRAYSET:
            self._tray_icon(hwnd)
            return 0
        if self.volpop and message == WM_ACTIVATE and not wparam & 0xFFFF:  # (3.7.0) clicked somewhere else
            self.vol_hidden_at = time.time()
            self.user32.ShowWindow(hwnd, 0)  # SW_HIDE
        if message == WM_CLOSE and not self.popout and not self.force_close and _close_guard and self.webview:
            try:
                reason = _close_guard()
            except Exception:  # noqa: BLE001 (never keep the window from closing because of a bug here)
                reason = ""
            if reason:
                # (2.36.0) You're multistreaming: closing would stop it everywhere. The page asks first.
                if self.user32.IsIconic(hwnd) or not self.user32.IsWindowVisible(hwnd):
                    self.user32.ShowWindow(hwnd, 9)  # SW_RESTORE
                self.user32.SetForegroundWindow(hwnd)
                _method(self.webview, 33, wintypes.LPCWSTR)("close-ask")  # PostWebMessageAsString
                return 0
        if message == WM_HIDE:
            self._tray_icon(hwnd)
            self.user32.ShowWindow(hwnd, 0)  # SW_HIDE
            try:
                self._toast(hwnd, TITLE, "Still streaming. Click this icon to open VaultHub again.", True)
            except Exception:  # noqa: BLE001
                pass
            return 0
        if message == WM_SIZE:
            self._fit()
            if self.game:  # (3.8.1) sizing it: draw the box again, so no old edge stays on screen
                self._game_redraw(hwnd)
            if self.controller:
                # Minimized: tell the page (document.hidden), so it polls less and stops animating.
                _method(self.controller, 4, ctypes.c_int)(0 if wparam == 1 else 1)  # put_IsVisible
        elif message == WM_MOVE and self.controller:
            _method(self.controller, 23)()  # NotifyParentWindowPositionChanged
        elif message == WM_ACTIVATE and self.controller and wparam & 0xFFFF:
            _method(self.controller, 12, ctypes.c_int)(0)
        elif message == WM_DRAG:
            wanted, self.drag_path = self.drag_path, None
            if wanted:
                path, image, offset, done = wanted
                result = False
                try:
                    import dragout
                    result = dragout.drag(path, hwnd, image, offset)  # Windows runs the drag here until it's dropped
                except Exception:
                    pass
                if done:
                    done(result)
            return 0
        elif message == WM_ZOOM:
            self._zoom()
            return 0
        elif message == WM_TOAST:
            wanted, self.toast_next = self.toast_next, None
            if wanted:
                try:
                    self._toast(hwnd, *wanted)
                except Exception:
                    pass
            return 0
        elif message == WM_HOTKEYS:
            self._use_hotkeys(hwnd)
            return 0
        elif message == WM_HOTKEY and self.game:
            if wparam == GAME_KEY:  # Ctrl+Shift+C: hide it or show it again
                self.game_shown = not self.game_shown
                self.user32.ShowWindow(hwnd, 4 if self.game_shown else 0)  # SW_SHOWNOACTIVATE / SW_HIDE
            return 0
        elif self.game and message == WM_GAMESET:
            self._game_set(hwnd)
            return 0
        elif self.game and message == 0x0084:  # WM_NCHITTEST
            return self._game_hit(hwnd, lparam)
        elif self.game and message == 0x000F:  # WM_PAINT
            self._game_paint(hwnd)
            return 0
        elif self.game and message == 0x0014:  # WM_ERASEBKGND: WM_PAINT does it
            return 1
        elif self.game and message == 0x0113:  # WM_TIMER
            if not self.game_move:
                self._game_top(hwnd)
                self.game_ticks = getattr(self, "game_ticks", 0) + 1
                if self.game_ticks % 5 == 0:  # (3.8.1) every 10 s: make sure it's still see-through
                    self._game_look(hwnd)
            return 0
        elif self.game and message in (0x031E, 0x007E, 0x02E0):  # DWM restarted, screen or scaling changed
            # (3.8.1) Windows can drop the see-through then (a game going fullscreen does this):
            # it showed as a black box with an outline. Set it up again.
            self._game_look(hwnd)
            self._game_redraw(hwnd)
            if message == 0x02E0:  # WM_DPICHANGED: let Windows size it as usual
                return self.user32.DefWindowProcW(hwnd, message, wparam, lparam)
            return 0
        elif self.game and message == 0x0202:  # WM_LBUTTONUP: on Done
            rect = wintypes.RECT()
            self.user32.GetClientRect(hwnd, ctypes.byref(rect))
            l, t, r, b = self._game_done_rect(rect.right)
            x, y = ctypes.c_short(lparam & 0xFFFF).value, ctypes.c_short((lparam >> 16) & 0xFFFF).value
            if self.game_move and l <= x < r and t <= y < b:
                self.game_move = False
                self._game_set(hwnd)
            return 0
        elif self.game and message == 0x0232:  # WM_EXITSIZEMOVE: remember where you put it
            self._remember_placement(hwnd)
            try:
                self.on_closed(self.closed_at)
            except Exception:  # noqa: BLE001
                pass
            return 0
        elif self.game and message == 0x0021:  # WM_MOUSEACTIVATE: never take the keyboard from the game
            return 3  # MA_NOACTIVATE
        elif message == WM_HOTKEY and wparam in key_actions:  # (3.13.0) the screenshot key: no trip through the page
            threading.Thread(target=key_actions[wparam], daemon=True).start()
            return 0
        elif message == WM_HOTKEY:
            if self.webview:
                _method(self.webview, 33, wintypes.LPCWSTR)("hotkey:%d" % wparam)  # PostWebMessageAsString
            return 0
        elif message == WM_POPSET:
            self._pop_style(hwnd)
            return 0
        elif message == WM_BUBBLE:
            self._place_bubble(hwnd, bool(wparam))
            return 0
        elif message == WM_SNIP:
            self._snip_message(hwnd, wparam)
            return 0
        elif message == WM_TRAY:
            event = lparam & 0xFFFF
            if event == 0x0202 and tray_keep and tray_click:  # (3.7.0) a click: the volume pop-up
                try:
                    if tray_click():
                        return 0
                except Exception:  # noqa: BLE001
                    pass
            if event == 0x0205:  # WM_RBUTTONUP: the menu
                self._tray_menu(hwnd)
                return 0
            if event in (NIN_BALLOONUSERCLICK, 0x0202, 0x0203):  # the notification, or the icon (WM_LBUTTONUP/DBLCLK)
                if event == NIN_BALLOONUSERCLICK:
                    self.toast_clicked = True
                if self.user32.IsIconic(hwnd):
                    self.user32.ShowWindow(hwnd, 9)  # SW_RESTORE
                elif not self.user32.IsWindowVisible(hwnd):
                    self.user32.ShowWindow(hwnd, 5)  # SW_SHOW (it was hidden to the tray)
                self.user32.SetForegroundWindow(hwnd)
            return 0
        elif message == WM_SHOW:
            if self.user32.IsIconic(hwnd):
                self.user32.ShowWindow(hwnd, 9)  # SW_RESTORE
            elif not self.user32.IsWindowVisible(hwnd):
                self.user32.ShowWindow(hwnd, 5)  # SW_SHOW
            self.user32.SetForegroundWindow(hwnd)
            return 0
        elif message == WM_DESTROY:
            if self.tray:
                self.tray = False
                try:
                    ctypes.windll.shell32.Shell_NotifyIconW(2, ctypes.byref(self._tray_data(hwnd, 0)))  # NIM_DELETE
                except Exception:
                    pass
            if self.ok:
                self._remember_placement(hwnd)
            if self.controller:
                controller, self.controller = self.controller, None
                _method(controller, 24)()  # Close
                if self.webview:
                    _method(self.webview, 2)()  # Release (get_CoreWebView2 gave us a reference)
                    self.webview = None
                _method(controller, 2)()  # Release
            if self.environment:
                _method(self.environment, 2)()
                self.environment = None
            _windows.pop(hwnd, None)
            self.hwnd = None
            self.user32.PostQuitMessage(0)
            return 0
        return self.user32.DefWindowProcW(hwnd, message, wparam, lparam)
