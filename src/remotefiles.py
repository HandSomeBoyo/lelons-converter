"""(4.3) Files between your PCs while one controls the other (Remote).

The two pages send the files to each other over the Remote connection itself (a data channel, so no
server and no size limit); this file only writes what comes in and reads what goes out, here on this PC.

- Coming in: begin() makes a hidden ".vaulthub-part" file in Downloads, write() adds pieces in order,
  finish() gives it its real name (with " (2)" when that name is taken).
- Going out: copied() reads the files you copied (Ctrl+C in File Explorer) and hands each one a random
  ticket; read() only ever reads files that have a ticket, so the page can't ask for any other file.
"""

import ctypes
import os
import re
import secrets
import shutil
import subprocess
import threading
import time

import windows

PART = ".vaulthub-part"
MAX_FILES = 2000  # copied at once (a folder counts its files)
_lock = threading.Lock()
_incoming = {}  # id: {"path", "name", "size", "got", "at"}
_tickets = {}  # ticket: {"path", "size", "at"}


class Error(Exception):
    pass


def folder():
    """Where files from your other PC go: Downloads (the place everyone looks first)."""
    path = windows.downloads_folder()
    os.makedirs(path, exist_ok=True)
    return path


def _clean_name(name):
    name = os.path.basename(str(name or "").replace("\\", "/")).strip().rstrip(". ")
    name = "".join("_" if c in '<>:"/\\|?*' or ord(c) < 32 else c for c in name)
    if len(name) > 180:  # keep the ending (.mp4)
        base, ext = os.path.splitext(name)
        name = base[:180 - len(ext[:20])] + ext[:20]
    if re.fullmatch(r"(?i)(con|prn|aux|nul|com\d|lpt\d)(\..*)?", name):  # names Windows keeps for itself
        name = "_" + name
    return name or "file"


def _clean_sub(sub):
    """A folder inside the copied folder ("Photos/Summer"), kept safe: no "..", no drive letters."""
    parts = [_clean_name(p) for p in str(sub or "").replace("\\", "/").split("/") if p.strip(" .")]
    return os.path.join(*parts[:12]) if parts else ""


def _free_name(where, name):
    base, ext = os.path.splitext(name)
    path, n = os.path.join(where, name), 2
    while os.path.exists(path) or os.path.exists(path + PART):
        path = os.path.join(where, f"{base} ({n}){ext}")
        n += 1
    return path


def _old():
    """Pieces nobody finished (a dropped connection): forgotten after a day, their part file deleted."""
    now = time.time()
    for fid, f in list(_incoming.items()):
        if now - f["at"] > 86400:
            _incoming.pop(fid, None)
            try:
                os.remove(f["path"] + PART)
            except OSError:
                pass
    for tok, t in list(_tickets.items()):
        if now - t["at"] > 86400:
            _tickets.pop(tok, None)


def begin(name, size, sub="", batch=""):
    """A new file is coming. Returns its id. sub = its folder inside a copied folder; batch = which send it is
    part of (files of one folder land in the same new folder)."""
    try:
        size = int(size)
    except (TypeError, ValueError):
        raise Error("That file's size is odd.")
    if size < 0:
        raise Error("That file's size is odd.")
    sub = _clean_sub(sub)
    with _lock:
        _old()
        where = folder()
        if shutil.disk_usage(where).free < size + (100 << 20):
            raise Error("There's not enough room on the drive.")
        if sub:  # the top folder gets a free name once per send, the rest goes inside it
            top, rest = (sub.split(os.sep, 1) + [""])[:2]
            key = ("top", str(batch)[:64], top)
            if key not in _incoming:
                _incoming[key] = {"path": _free_name(where, top), "at": time.time()}
            where = os.path.join(_incoming[key]["path"], rest) if rest else _incoming[key]["path"]
            os.makedirs(where, exist_ok=True)
        path = _free_name(where, _clean_name(name))
        open(path + PART, "wb").close()
        fid = secrets.token_hex(12)
        _incoming[fid] = {"path": path, "name": os.path.basename(path), "size": size, "got": 0, "at": time.time()}
    return {"id": fid, "name": os.path.basename(path)}


def write(fid, at, stream, length):
    f = _incoming.get(str(fid))
    if not f or not isinstance(f, dict) or "got" not in f:
        raise Error("That file isn't being sent any more.")
    if at != f["got"] or length < 0 or f["got"] + length > f["size"]:
        raise Error("A piece of the file got lost. Try again.")
    with open(f["path"] + PART, "ab") as out:
        left = length
        while left:
            chunk = stream.read(min(left, 1 << 20))
            if not chunk:
                raise Error("A piece of the file got lost. Try again.")
            out.write(chunk)
            left -= len(chunk)
    f["got"] += length
    f["at"] = time.time()
    return {"got": f["got"]}


def finish(fid):
    with _lock:
        f = _incoming.get(str(fid))
        if not f or "got" not in f:
            raise Error("That file isn't being sent any more.")
        if f["got"] != f["size"]:
            raise Error("The file didn't come in whole. Try again.")
        _incoming.pop(str(fid), None)
        path = f["path"]
        if os.path.exists(path):  # taken while it was coming in
            path = _free_name(os.path.dirname(path), os.path.basename(path))
        os.replace(f["path"] + PART, path)
    return {"name": os.path.basename(path), "path": path}


def cancel(fid):
    with _lock:
        f = _incoming.pop(str(fid), None)
    if f and "got" in f:
        try:
            os.remove(f["path"] + PART)
        except OSError:
            pass
    return {}


def show(path):
    """Show a file that just came in, selected in File Explorer (only files in the Downloads folder)."""
    path = os.path.normpath(str(path or ""))
    root = os.path.normpath(folder())
    if not path.startswith(root + os.sep) or not os.path.exists(path):
        raise Error("That file isn't there any more.")
    windows.reveal(path)
    return {}


def _clipboard_files():
    """The files and folders on the clipboard (after Ctrl+C in File Explorer or Finder)."""
    if windows.IS_MAC:
        script = ('set out to ""\ntry\nrepeat with f in (the clipboard as «class furl»)\n'
                  'set out to out & POSIX path of f & linefeed\nend repeat\non error\ntry\n'
                  'set out to POSIX path of (the clipboard as «class furl»)\nend try\nend try\nreturn out')
        try:
            text = subprocess.run(["osascript", "-e", script], capture_output=True, timeout=5).stdout.decode("utf-8", "replace")
        except (OSError, subprocess.SubprocessError):
            return []
        return [p.rstrip("/") for p in text.splitlines() if p.strip()]
    if not windows.IS_WINDOWS:
        return []
    from ctypes import wintypes
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    shell32 = ctypes.WinDLL("shell32", use_last_error=True)
    user32.OpenClipboard.argtypes = [wintypes.HWND]
    user32.GetClipboardData.argtypes = [wintypes.UINT]
    user32.GetClipboardData.restype = wintypes.HANDLE
    shell32.DragQueryFileW.argtypes = [wintypes.HANDLE, wintypes.UINT, wintypes.LPWSTR, wintypes.UINT]
    shell32.DragQueryFileW.restype = wintypes.UINT
    CF_HDROP = 15
    if not user32.IsClipboardFormatAvailable(CF_HDROP) or not user32.OpenClipboard(None):
        return []
    try:
        drop = user32.GetClipboardData(CF_HDROP)
        if not drop:
            return []
        out = []
        for i in range(min(shell32.DragQueryFileW(drop, 0xFFFFFFFF, None, 0), MAX_FILES)):
            n = shell32.DragQueryFileW(drop, i, None, 0)
            buf = ctypes.create_unicode_buffer(n + 1)
            shell32.DragQueryFileW(drop, i, buf, n + 1)
            out.append(buf.value)
        return out
    finally:
        user32.CloseClipboard()


def peek():
    """How many files and folders are copied right now, and the first one's name."""
    paths = _clipboard_files()
    return {"n": len(paths), "name": os.path.basename(os.path.normpath(paths[0])) if paths else ""}


def copied(paths=None):
    """The files you copied on this PC, each with a ticket to read it. A folder is sent with everything in it.
    Returns {"files": [{"tok", "name", "sub", "size"}], "size": total}."""
    found = []
    for top in (paths if paths is not None else _clipboard_files()):
        if os.path.isfile(top):
            found.append((top, ""))
        elif os.path.isdir(top):
            base = os.path.dirname(os.path.normpath(top))
            for root, dirs, names in os.walk(top):
                dirs.sort()
                rel = os.path.relpath(root, base).replace(os.sep, "/")
                for n in sorted(names):
                    if not n.endswith(PART):
                        found.append((os.path.join(root, n), rel))
                if len(found) > MAX_FILES:
                    break
        if len(found) > MAX_FILES:
            raise Error(f"That's more than {MAX_FILES} files. Zip them first, or copy fewer.")
    files, total = [], 0
    with _lock:
        _old()
        for path, sub in found:
            try:
                size = os.path.getsize(path)
            except OSError:
                continue
            tok = secrets.token_hex(16)
            _tickets[tok] = {"path": path, "size": size, "at": time.time()}
            files.append({"tok": tok, "name": os.path.basename(path), "sub": sub, "size": size})
            total += size
    return {"files": files, "size": total}


def read(tok, at, n):
    t = _tickets.get(str(tok))
    if not t:
        raise Error("That file isn't on offer any more. Copy it again.")
    at, n = int(at), max(0, min(int(n), 8 << 20))
    with open(t["path"], "rb") as f:
        f.seek(at)
        return f.read(n)


def done(tok):
    _tickets.pop(str(tok), None)
    return {}
