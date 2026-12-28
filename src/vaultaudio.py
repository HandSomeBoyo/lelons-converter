"""The Apps page's VaultAudio card: gets, updates and opens VaultAudio, our app for your voice and volumes (apps/audio).

It installs for the whole PC, because it brings a sound driver (VB-CABLE by VB-Audio). So Windows asks for administrator,
and the first time you see its own installer, which says whose driver it is.
"""

import ctypes
import os
import subprocess
import tempfile
import threading
import urllib.error

import updater
import version
import windows

VERSION = "1.0.0"  # the VaultAudio that comes with this VaultHub (the same as in apps/audio/app/Cargo.toml)
ASSET = "VaultAudio-Installer.exe"  # (not "...Setup.exe": VaultHub 4.0.0 and older would take it for their own update)
EXE = os.path.join(os.environ.get("ProgramW6432") or os.environ.get("ProgramFiles", ""), "VaultAudio", "VaultAudio.exe")
KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\VaultAudio"

_lock = threading.Lock()
_job = {"busy": False, "progress": 0, "step": "", "error": ""}


class Error(Exception):
    pass


def installed():
    """The version that's installed, or ""."""
    if not windows.IS_WINDOWS or not os.path.isfile(EXE):
        return ""
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, KEY, 0, winreg.KEY_READ | winreg.KEY_WOW64_64KEY) as k:
            return str(winreg.QueryValueEx(k, "DisplayVersion")[0])
    except OSError:
        return ""


def status():
    have = installed()
    return {"windows": windows.IS_WINDOWS, "installed": bool(have), "version": have, "job": dict(_job),
            "update": bool(have) and updater.parse_version(have) < updater.parse_version(VERSION)}


def _download(done):
    """The installer that belongs to this VaultHub's version (the newest one if that's gone)."""
    tries = [f"https://github.com/{version.UPDATE_REPO}/releases/download/v{version.VERSION}/{ASSET}",
             f"https://github.com/{version.UPDATE_REPO}/releases/latest/download/{ASSET}"]
    path = os.path.join(tempfile.gettempdir(), ASSET)
    for i, url in enumerate(tries):
        try:
            with updater._get(url, timeout=30) as r, open(path + ".part", "wb") as out:
                total = int(r.headers.get("Content-Length") or 0)
                got = 0
                while chunk := r.read(256 * 1024):
                    out.write(chunk)
                    got += len(chunk)
                    if total:
                        done(got * 100 / total)
        except urllib.error.HTTPError as e:
            if e.code == 404 and i + 1 < len(tries):
                continue
            raise Error("VaultAudio's download isn't there yet. Try again in a few minutes." if e.code == 404
                        else "The download didn't work. Try again.") from None
        except OSError:
            raise Error("Couldn't download it. Check your internet and try again.") from None
        if total and got != total:
            raise Error("The download was cut off. Try again.")
        os.replace(path + ".part", path)
        return path


class _Run(ctypes.Structure):  # (SHELLEXECUTEINFOW)
    _fields_ = [("size", ctypes.c_uint32), ("mask", ctypes.c_uint32), ("hwnd", ctypes.c_void_p), ("verb", ctypes.c_wchar_p),
                ("file", ctypes.c_wchar_p), ("params", ctypes.c_wchar_p), ("folder", ctypes.c_wchar_p), ("show", ctypes.c_int),
                ("inst", ctypes.c_void_p), ("idlist", ctypes.c_void_p), ("cls", ctypes.c_wchar_p), ("hkey", ctypes.c_void_p),
                ("hotkey", ctypes.c_uint32), ("icon", ctypes.c_void_p), ("process", ctypes.c_void_p)]


def _run_as_admin(path, args=""):
    """Starts it with Windows' "Do you want to allow" question and waits until it's done. False: you said no."""
    run = _Run(mask=0x40 | 0x100, verb="runas", file=path, params=args, show=1)  # NOCLOSEPROCESS | NOASYNC
    run.size = ctypes.sizeof(run)
    shell, kernel = ctypes.WinDLL("shell32", use_last_error=True), ctypes.WinDLL("kernel32")
    if not shell.ShellExecuteExW(ctypes.byref(run)):
        if ctypes.get_last_error() == 1223:  # ERROR_CANCELLED
            return False
        raise Error("The installer didn't start. Try again.")
    if run.process:
        kernel.WaitForSingleObject(ctypes.c_void_p(run.process), 0xFFFFFFFF)
        kernel.CloseHandle(ctypes.c_void_p(run.process))
    return True


def install():
    if not windows.IS_WINDOWS:
        raise Error("VaultAudio is for Windows PCs.")
    with _lock:
        if _job["busy"]:
            return
        _job.update(busy=True, progress=0, step="Downloading", error="")
    threading.Thread(target=_install, daemon=True).start()


def _install():
    try:
        had = installed()
        path = _download(lambda p: _job.update(progress=round(p)))
        _job.update(step="Updating" if had else "Follow the steps in VaultAudio's installer", progress=100)
        windows.let_others_in_front()
        if _run_as_admin(path, "/S" if had else ""):  # (an update needs no questions; saying no is not an error)
            if had:
                if installed() != VERSION:
                    raise Error("The update didn't finish. Try again.")
                open_app()
        try:
            os.remove(path)
        except OSError:
            pass
    except Error as e:
        _job.update(error=str(e))
    except OSError:
        _job.update(error="The installer didn't start. Try again.")
    finally:
        _job.update(busy=False, step="", progress=0)


def open_app():
    if not installed():
        raise Error("VaultAudio isn't installed on this PC.")
    windows.let_others_in_front()
    subprocess.Popen([EXE], close_fds=True, cwd=os.path.dirname(EXE))
