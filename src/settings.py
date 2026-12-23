"""Remembers the user's choices (save folder, quality) between runs."""

import json
import time
import os
import re
import threading

import windows

if windows.IS_MAC:  # (Mac version) where Mac apps keep their own files
    DATA_DIR = os.path.join(os.path.expanduser("~"), "Library", "Application Support", "LelonsConverter")
else:
    DATA_DIR = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "LelonsConverter")
SETTINGS_FILE = os.path.join(DATA_DIR, "settings.json")
DEFAULT_FOLDER = windows.downloads_folder()
_lock = threading.Lock()

# Quality choices shown in the dropdown: (value, label).
QUALITIES = {
    "mp3": [("320", "320 kbps (best)"), ("256", "256 kbps"), ("192", "192 kbps"), ("128", "128 kbps (smallest)")],
    "m4a": [("256", "256 kbps (best)"), ("192", "192 kbps"), ("128", "128 kbps (smallest)")],
    "wav": [("lossless", "Lossless (big files)")],
    "flac": [("lossless", "Lossless (smaller than WAV)")],
    "mp4": [("2160", "2160p (4K)"), ("1440", "1440p (2K)"), ("1080", "1080p (Full HD)"),
            ("720", "720p (HD)"), ("480", "480p"), ("360", "360p (smallest)"),
            ("fit10", "Under 10 MB (Discord)"), ("fit25", "Under 25 MB"), ("fit50", "Under 50 MB")],
    "gif": [("320", "320 px wide (smallest)"), ("480", "480 px wide"), ("640", "640 px wide"),
            ("800", "800 px wide (sharpest)")],
}
DEFAULT_QUALITY = {"mp3": "320", "m4a": "256", "wav": "lossless", "flac": "lossless", "mp4": "1080", "gif": "480"}


THEMES = ("dark", "black", "dim", "warm", "light")
SAVE_MODES = ("ask", "folder")
ACCENTS = ("white", "yellow", "orange", "red", "pink", "purple", "blue", "teal", "green")


def is_accent(value):
    """One of the ready-made colors, or your own as #rrggbb."""
    return value in ACCENTS or (isinstance(value, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", value) is not None)


def is_valid_quality(fmt, quality):
    return fmt in QUALITIES and quality in [value for value, _ in QUALITIES[fmt]]


# (2.33.0) Sign-ins are saved locked with Windows' own lock (DPAPI): only your Windows account on this PC
# can open them, so a copied settings.json (a backup, a virus sending files away) has no use.
SECRET_KEYS = ("library_token", "ch_refresh", "ch_client_secret", "lv_tw_refresh", "lv_obs_password", "lv_sl_token",
               "lv_ms_key_tw", "lv_ms_key_yt", "lv_ms_key_kick", "lv_ms_key_tt", "lv_ms_obs_saved")
LOCKED = "dpapi:"
_ENTROPY = b"VaultHub sign-in"
_opened = {}  # locked text -> what it says (opening it every time settings load would be wasted work)


def _dpapi(data, lock):
    import ctypes
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    def blob(b):
        buf = ctypes.create_string_buffer(b, len(b))
        return Blob(len(b), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), buf

    crypt32, kernel32 = ctypes.windll.crypt32, ctypes.windll.kernel32
    src, keep1 = blob(data)
    extra, keep2 = blob(_ENTROPY)
    out = Blob()
    call = crypt32.CryptProtectData if lock else crypt32.CryptUnprotectData
    # CRYPTPROTECT_UI_FORBIDDEN: never show a window
    if not call(ctypes.byref(src), None, ctypes.byref(extra), None, None, 0x1, ctypes.byref(out)):
        raise OSError("DPAPI")
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        kernel32.LocalFree(out.pbData)


# (Mac version) On a Mac, sign-ins are locked with a key kept in the Mac's Keychain (made once, never in a
# file): HMAC-SHA256 as the cipher stream, and an HMAC tag so a changed file is noticed.
MAC_LOCKED = "mackc:"
_mac_key = []


def _mac_master():
    if _mac_key:
        return _mac_key[0]
    import secrets as _secrets
    import subprocess
    find = ["security", "find-generic-password", "-s", "VaultHub", "-a", "sign-in key", "-w"]
    try:
        found = subprocess.run(find, capture_output=True, timeout=10)
        key = found.stdout.decode().strip()
        if not re.fullmatch(r"[0-9a-f]{64}", key):
            if found.returncode != 44:  # (44: there's no key yet. Anything else, like a locked Keychain: never
                raise OSError("keychain")  # make a new key over the old one, or saved sign-ins couldn't be opened)
            key = _secrets.token_hex(32)
            subprocess.run(["security", "add-generic-password", "-U", "-s", "VaultHub", "-a", "sign-in key", "-w", key],
                           capture_output=True, timeout=10, check=True)
            if subprocess.run(find, capture_output=True, timeout=10).stdout.decode().strip() != key:
                raise OSError("keychain")
    except (OSError, subprocess.SubprocessError) as e:
        raise OSError("keychain") from e
    _mac_key.append(bytes.fromhex(key))
    return _mac_key[0]


def _mac_stream(key, nonce, n):
    import hashlib
    import hmac
    out = b""
    i = 0
    while len(out) < n:
        out += hmac.new(key, b"s" + nonce + i.to_bytes(8, "big"), hashlib.sha256).digest()
        i += 1
    return out[:n]


def _mac_lock(value):
    import base64
    import hashlib
    import hmac
    import secrets as _secrets
    key = _mac_master()
    data, nonce = value.encode(), _secrets.token_bytes(16)
    body = bytes(a ^ b for a, b in zip(data, _mac_stream(key, nonce, len(data))))
    tag = hmac.new(key, b"t" + nonce + body, hashlib.sha256).digest()
    return MAC_LOCKED + base64.b64encode(nonce + tag + body).decode()


def _mac_open(value):
    import base64
    import hashlib
    import hmac
    raw = base64.b64decode(value[len(MAC_LOCKED):])
    nonce, tag, body = raw[:16], raw[16:48], raw[48:]
    key = _mac_master()
    if not hmac.compare_digest(tag, hmac.new(key, b"t" + nonce + body, hashlib.sha256).digest()):
        raise ValueError("changed")
    return bytes(a ^ b for a, b in zip(body, _mac_stream(key, nonce, len(body)))).decode()


def lock_secret(value):
    """A sign-in as it's saved: locked on Windows and Macs (elsewhere, where the app only runs for tests, as it is)."""
    if value and isinstance(value, str) and windows.IS_MAC:
        try:
            return _mac_lock(value)
        except (OSError, ValueError):
            return value
    if not value or not isinstance(value, str) or os.name != "nt":
        return value
    import base64
    try:
        return LOCKED + base64.b64encode(_dpapi(value.encode(), True)).decode()
    except (OSError, AttributeError):
        return value


def open_secret(value):
    """A saved sign-in as it was. A locked one from another PC or Windows account can't be opened: ""."""
    if isinstance(value, str) and value.startswith(MAC_LOCKED):
        if value not in _opened:
            try:
                _opened[value] = _mac_open(value)
            except (OSError, ValueError, UnicodeDecodeError):
                return ""
        return _opened[value]
    if not isinstance(value, str) or not value.startswith(LOCKED):
        return value
    if value in _opened:
        return _opened[value]
    import base64
    try:
        opened = _dpapi(base64.b64decode(value[len(LOCKED):]), False).decode()
    except (OSError, AttributeError, ValueError):
        opened = ""
    if len(_opened) > 20:
        _opened.clear()
    _opened[value] = opened
    return opened


def lock_old_secrets():
    """Sign-ins saved before 2.33.0 were plain text: lock them (once, at start). (Mac version: also on a Mac.)"""
    if os.name != "nt" and not windows.IS_MAC:
        return
    raw = _raw()
    plain = {k: raw[k] for k in SECRET_KEYS if isinstance(raw.get(k), str) and raw[k]
             and not raw[k].startswith((LOCKED, MAC_LOCKED))}
    if plain:
        save(**plain)


_read_cache = {"stamp": None, "text": ""}


def _read():
    """The settings file's text. It's read on almost every request (the chat polls), so it's only
    read from disk again when it changed, which also keeps it from being open while it's replaced."""
    try:
        st = os.stat(SETTINGS_FILE)
        stamp = (st.st_mtime_ns, st.st_size)
        if stamp != _read_cache["stamp"]:
            with open(SETTINGS_FILE, encoding="utf-8") as f:
                text = f.read()
            _read_cache.update(stamp=stamp, text=text)
        return _read_cache["text"]
    except OSError:
        return ""


def _raw():
    """The settings exactly as saved, without any filled-in defaults."""
    try:
        settings = json.loads(_read() or "{}")
        return settings if isinstance(settings, dict) else {}
    except ValueError:
        return {}


_dir_cache = {}


def _is_dir(path):
    """os.path.isdir, remembered for a bit: settings load on almost every request and a folder on an
    unplugged network drive can take seconds to answer."""
    if not path:
        return False
    now = time.monotonic()
    known = _dir_cache.get(path)
    if known and now - known[1] < 30:
        return known[0]
    result = os.path.isdir(path)
    _dir_cache[path] = (result, now)
    return result


def load():
    settings = _raw()
    for key in SECRET_KEYS:
        if key in settings:
            settings[key] = open_secret(settings[key])
    if not _is_dir(settings.get("folder") or ""):
        settings["folder"] = DEFAULT_FOLDER
    settings["auto_update"] = settings.get("auto_update") is not False  # on unless turned off
    settings["normalize"] = settings.get("normalize") is True  # "Even out volume", off unless turned on
    settings["hardware"] = settings.get("hardware") is not False  # graphics card for videos and the window
    try:
        settings["zoom"] = min(2.0, max(0.5, float(settings.get("zoom") or 1)))
    except (TypeError, ValueError):
        settings["zoom"] = 1.0
    if settings.get("save_mode") not in SAVE_MODES:
        settings["save_mode"] = "ask"  # ask where to save each time, unless "always save here" was picked
    if not _is_dir(settings.get("last_asked") or ""):
        settings["last_asked"] = settings["folder"]
    if settings.get("theme") not in THEMES:
        settings["theme"] = "dark"
    if not is_accent(settings.get("accent")):
        settings["accent"] = "white"
    if settings.get("accent_white") is not True:
        # 3.25: the app's color became white. Yellow was the old default, so it moves over once;
        # picking yellow again in Settings after that keeps it.
        if settings["accent"] == "yellow":
            settings["accent"] = "white"
        try:
            save(accent=settings["accent"], accent_white=True)
        except OSError:
            pass
    for fmt in QUALITIES:
        if not is_valid_quality(fmt, settings.get(f"quality_{fmt}")):
            settings[f"quality_{fmt}"] = DEFAULT_QUALITY[fmt]
    return settings


def save(**changes):
    with _lock:
        # Only what's really saved plus the changes: a save folder on a drive that's unplugged right
        # now must not be swapped for Downloads for good.
        settings = _raw()
        settings.update({k: lock_secret(v) if k in SECRET_KEYS else v for k, v in changes.items()})
        _dir_cache.clear()
        os.makedirs(DATA_DIR, exist_ok=True)
        # Written to a new file first, so a crash halfway can't leave a broken settings file.
        temp = SETTINGS_FILE + ".new"
        with open(temp, "w", encoding="utf-8") as f:
            json.dump(settings, f)
        # Windows refuses to replace a file another part of the app has open for a moment: try again.
        for attempt in range(8):
            try:
                os.replace(temp, SETTINGS_FILE)
                break
            except PermissionError:
                if attempt == 7:
                    raise
                time.sleep(0.05)
