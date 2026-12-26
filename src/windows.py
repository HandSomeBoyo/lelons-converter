"""Small bits of Windows the app needs, through ctypes. Each does nothing elsewhere."""

import ctypes
import os
import subprocess
import sys
from ctypes import wintypes

IS_WINDOWS = os.name == "nt"
IS_MAC = sys.platform == "darwin"  # (Mac version) the Mac app: a WKWebView window, see macwindow.py
NATIVE_PICK = IS_WINDOWS or IS_MAC  # the system's own Open / Select Folder windows (folder_picker.py)
_mutex = None

# Which app this is. VaultServer (server_main.py) runs on the same code with its own name, folder and lock,
# and changes these before it loads anything else.
APP = {"name": "VaultHub", "data": "LelonsConverter", "mutex": "Local\\LelonsConverterRunning", "script": "main.py"}


def data_dir(folder):
    """Where an app keeps its own files (settings, sign-in, game servers)."""
    if IS_MAC:  # (Mac version) where Mac apps keep their own files
        return os.path.join(os.path.expanduser("~"), "Library", "Application Support", folder)
    return os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), folder)


def single_instance():
    """True if no other copy of the app is running (this one then counts as running until it exits).

    A named lock that Windows keeps for the process, so starting the app twice
    quickly can't slip past it the way a check of a file can. Windows lets go
    of it by itself when the app ends, even if it crashes.
    """
    global _mutex
    if not IS_WINDOWS:
        return True
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateMutexW.restype = wintypes.HANDLE
    if not _mutex:
        _mutex = kernel32.CreateMutexW(None, False, APP["mutex"])
        if not _mutex:
            return True  # can't tell: don't stop the app from starting
    # 0: got it; 0x80: the app that had it crashed, so it's ours now
    return kernel32.WaitForSingleObject(wintypes.HANDLE(_mutex), 0) in (0, 0x80)


def let_others_in_front():
    """Let the app started next show its window on top (Windows only allows that when the app in front says so)."""
    if IS_WINDOWS:
        ctypes.windll.user32.AllowSetForegroundWindow(-1)  # ASFW_ANY


def downloads_folder():
    """The user's real Downloads folder, also when it was moved to another drive or OneDrive."""
    return _known_folder("{374DE290-123F-4565-9164-39C4925E467B}", "Downloads")


def videos_folder():
    """(3.4.0) The user's real Videos folder (the Clips page keeps its clips in there)."""
    return _known_folder("{18989B1D-99B5-455B-841C-AB7C74E4DDFC}", "Videos")


def documents_folder():
    """The user's real Documents folder (the 3D assets page keeps its library in there)."""
    return _known_folder("{FDD39AD0-238F-46AF-ADB4-6C85480369C7}", "Documents")


def _known_folder(guid, name):
    fallback = os.path.join(os.path.expanduser("~"), name)
    if not IS_WINDOWS:
        return fallback

    class GUID(ctypes.Structure):
        _fields_ = [("data1", wintypes.DWORD), ("data2", wintypes.WORD), ("data3", wintypes.WORD),
                    ("data4", ctypes.c_ubyte * 8)]

    folder_id = GUID()
    ctypes.windll.ole32.CLSIDFromString(guid, ctypes.byref(folder_id))
    path = ctypes.c_wchar_p()
    try:
        if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(folder_id), 0, None, ctypes.byref(path)) != 0:
            return fallback
        return path.value or fallback
    except OSError:
        return fallback
    finally:
        ctypes.windll.ole32.CoTaskMemFree(path)


class PROCESSENTRY32W(ctypes.Structure):
    _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", wintypes.DWORD),
                ("cntThreads", wintypes.DWORD), ("th32ParentProcessID", wintypes.DWORD),
                ("pcPriClassBase", ctypes.c_long), ("dwFlags", wintypes.DWORD), ("szExeFile", ctypes.c_wchar * 260)]


def stop_helpers(names=("ffmpeg.exe", "deno.exe")):
    """Stop ffmpeg and deno programs this app started, so none keep running after it closes.

    (Windows doesn't stop a program's helpers when the program itself ends.)
    The window, Explorer and the update installer are left alone.
    """
    if IS_MAC:  # (Mac version) the same: ffmpeg/deno started by this app (not other apps' copies)
        for name in names:
            try:
                subprocess.run(["pkill", "-P", str(os.getpid()), "-x", name.removesuffix(".exe")], timeout=5)
            except (OSError, subprocess.SubprocessError):
                pass
        return
    if not IS_WINDOWS:
        return
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    kernel32.OpenProcess.restype = wintypes.HANDLE
    snapshot = kernel32.CreateToolhelp32Snapshot(0x2, 0)  # TH32CS_SNAPPROCESS
    if not snapshot or snapshot == wintypes.HANDLE(-1).value:
        return
    processes = []
    try:
        entry = PROCESSENTRY32W()
        entry.dwSize = ctypes.sizeof(entry)
        ok = kernel32.Process32FirstW(snapshot, ctypes.byref(entry))
        while ok:
            processes.append((entry.th32ProcessID, entry.th32ParentProcessID, entry.szExeFile.lower()))
            ok = kernel32.Process32NextW(snapshot, ctypes.byref(entry))
    finally:
        kernel32.CloseHandle(snapshot)
    # Everything started by this app, also by its helpers (yt-dlp starts ffmpeg too).
    ours, added = {os.getpid()}, True
    while added:
        added = False
        for pid, parent, _ in processes:
            if parent in ours and pid not in ours:
                ours.add(pid)
                added = True
    for pid, _, name in processes:
        if pid in ours and pid != os.getpid() and name in names:
            handle = kernel32.OpenProcess(0x0001, False, pid)  # PROCESS_TERMINATE
            if handle:
                kernel32.TerminateProcess(handle, 1)
                kernel32.CloseHandle(handle)


def clipboard_text(limit=4000):
    """The text on the clipboard ("" if there's none, or it isn't text). Read here, in the app,
    so the window doesn't have to ask for permission to read it."""
    if IS_MAC:
        try:
            return subprocess.run(["pbpaste"], capture_output=True, timeout=3).stdout.decode("utf-8", "replace")[:limit]
        except (OSError, subprocess.SubprocessError):
            return ""
    if not IS_WINDOWS:
        return ""
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    user32.OpenClipboard.argtypes = [wintypes.HWND]
    user32.OpenClipboard.restype = wintypes.BOOL
    user32.IsClipboardFormatAvailable.argtypes = [wintypes.UINT]
    user32.GetClipboardData.argtypes = [wintypes.UINT]
    user32.GetClipboardData.restype = wintypes.HANDLE
    kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalSize.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalSize.restype = ctypes.c_size_t
    CF_UNICODETEXT = 13
    if not user32.IsClipboardFormatAvailable(CF_UNICODETEXT) or not user32.OpenClipboard(None):
        return ""
    try:
        handle = user32.GetClipboardData(CF_UNICODETEXT)
        if not handle:
            return ""
        pointer = kernel32.GlobalLock(handle)
        if not pointer:
            return ""
        try:
            chars = min(kernel32.GlobalSize(handle) // 2, limit)
            text = ctypes.wstring_at(pointer, chars)
        finally:
            kernel32.GlobalUnlock(handle)
        return text.split("\0", 1)[0]
    finally:
        user32.CloseClipboard()


def pictures_folder():
    """(3.13.0) The user's real Pictures folder (screenshots go in there)."""
    return _known_folder("{33E28130-4E1E-4676-835A-98395C3BC3BB}", "Pictures")


def open_path(path):
    """(Mac version) Open a folder, file or link (steam://...) the way double-clicking it would."""
    if IS_WINDOWS:
        os.startfile(path)
    elif IS_MAC:
        subprocess.Popen(["open", path], close_fds=True)


def reveal(path):
    """(Mac version) Show a file in Finder with it selected (Windows: in File Explorer)."""
    if IS_WINDOWS:
        subprocess.Popen(["explorer", "/select,", os.path.normpath(path)])
    elif IS_MAC:
        subprocess.Popen(["open", "-R", path], close_fds=True)
