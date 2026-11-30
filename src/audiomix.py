"""(3.7.0) The Audio page: a volume for every app (like Windows' own volume mixer, or EarTrumpet), your
sound devices, presets, and smart rules that change your sound for you (lower the music when you talk...).

Talks to Windows' sound system (Core Audio: the device enumerator, audio sessions, endpoint volume) directly
through ctypes, like loopback.py: nothing extra to install. Everything here is Windows only; elsewhere the
mixer is just empty (and a test can swap `backend` for a pretend one).

Words used here:
- an "app" is every sound session of one program on your speakers (Chrome's many tabs are one app). Its
  key is the program's file path, in lower case, so the volume you set sticks to it.
- VaultHub's own sound plays inside Edge WebView2 (msedgewebview2.exe), so a WebView2 session is counted
  for the program that started that WebView2: VaultHub shows up as VaultHub, not as "WebView2".
"""

import ctypes
import os
import re
import threading
import time

import settings

CLSID_ENUMERATOR = "{BCDE0395-E52F-467C-8E3D-C4579291692E}"
IID_ENUMERATOR = "{A95664D2-9614-4F35-A746-DE8DB63617E6}"
IID_ENDPOINT_VOLUME = "{5CDF2C82-841E-4546-9722-0CF74078229A}"
IID_METER = "{C02216F6-8C67-4B5B-9D00-D008E73E0064}"
IID_SESSION_MANAGER2 = "{77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F}"
IID_SESSION_CONTROL2 = "{BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D}"
IID_SIMPLE_VOLUME = "{87CE5498-68D6-44E5-9215-6DA47EF883D8}"
IID_AUDIO_CLIENT = "{1CB9AD4C-DBFA-4C32-B178-C2F568A703B2}"
CLSID_POLICY_CONFIG = "{870AF99C-171D-4F9E-AF0D-E63DF40C2BC9}"  # (not documented, but every mixer uses it)
IID_POLICY_CONFIG = "{F8679F50-850A-41CF-9C72-430F290290C8}"
CLSCTX_ALL = 23
RENDER, CAPTURE = 0, 1
CONSOLE, MULTIMEDIA, COMMUNICATIONS = 0, 1, 2
ACTIVE = 1

# Method numbers in the COM tables (0-2 are IUnknown).
QUERY_INTERFACE = 0
ENUM_ENDPOINTS, DEFAULT_ENDPOINT, GET_DEVICE = 3, 4, 5  # IMMDeviceEnumerator
COUNT, ITEM = 3, 4  # IMMDeviceCollection
ACTIVATE, OPEN_PROPS, GET_ID = 3, 4, 5  # IMMDevice
PROP_GET_VALUE = 5  # IPropertyStore
EP_SET_SCALAR, EP_GET_SCALAR, EP_SET_MUTE, EP_GET_MUTE = 7, 9, 14, 15  # IAudioEndpointVolume
METER_PEAK = 3  # IAudioMeterInformation
SESSION_ENUM = 5  # IAudioSessionManager2.GetSessionEnumerator
SE_COUNT, SE_GET = 3, 4  # IAudioSessionEnumerator
SC_STATE, SC_PID, SC_SYSTEM = 3, 14, 15  # IAudioSessionControl(2)
SV_SET, SV_GET, SV_SET_MUTE, SV_GET_MUTE = 3, 4, 5, 6  # ISimpleAudioVolume
PC_SET_DEFAULT = 13  # IPolicyConfig.SetDefaultEndpoint

PKEY_FRIENDLY = ("{A45C254E-DF1C-4EFD-8020-67D146A850E0}", 14)  # "Headphones (BEACN Mic)"
PKEY_DESC = ("{A45C254E-DF1C-4EFD-8020-67D146A850E0}", 2)  # "Headphones"
PKEY_INTERFACE = ("{026E516E-B814-414B-83CD-856D6FEF4822}", 2)  # "BEACN Mic"

WEBVIEW = "msedgewebview2.exe"


class Error(Exception):
    pass


# ---------------------------------------------------------------- Windows

if os.name == "nt":
    from ctypes import POINTER, byref, c_float, c_void_p, wintypes

    from folder_picker import GUID, call, release

    class PROPERTYKEY(ctypes.Structure):
        _fields_ = [("fmtid", GUID), ("pid", wintypes.DWORD)]

    class PROPVARIANT(ctypes.Structure):
        _fields_ = [("vt", ctypes.c_ushort), ("r1", ctypes.c_ushort), ("r2", ctypes.c_ushort), ("r3", ctypes.c_ushort),
                    ("val", c_void_p), ("pad", c_void_p)]

    class PROCESSENTRY32W(ctypes.Structure):
        _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                    ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", wintypes.DWORD), ("cntThreads", wintypes.DWORD),
                    ("th32ParentProcessID", wintypes.DWORD), ("pcPriClassBase", ctypes.c_long), ("dwFlags", wintypes.DWORD),
                    ("szExeFile", ctypes.c_wchar * 260)]


def _hr(hr, what):
    if hr < 0:
        raise Error(f"{what} (0x{hr & 0xFFFFFFFF:08X})")


class _Com:
    """One COM pointer, released when it's dropped."""

    def __init__(self, ptr=None):
        self.p = ptr if ptr is not None else c_void_p()

    def __del__(self):
        if self.p:
            try:
                release(self.p)
            except Exception:  # noqa: BLE001
                pass
            self.p = c_void_p()

    def qi(self, iid):
        out = _Com()
        if call(self.p, QUERY_INTERFACE, byref(GUID(iid)), byref(out.p), argtypes=(POINTER(GUID), POINTER(c_void_p))) < 0:
            return None
        return out


class WindowsSound:
    """The real thing. Every public method can be called from any thread (one at a time: the lock)."""

    def __init__(self):
        self.lock = threading.RLock()
        self.names = {}  # exe path -> its friendly name ("Discord")
        self.icons = {}  # exe path -> PNG data URL
        self.cache = None  # (made at, default device id, {key: app}) for the meters in between full looks
        self.capture_meter = None  # (device id, meter, audio client kept open so the meter moves)

    # -- helpers

    def _start(self):
        ctypes.windll.ole32.CoInitializeEx(None, 0)  # COINIT_MULTITHREADED (S_FALSE if it already is)

    def _enum(self):
        enum = _Com()
        _hr(ctypes.windll.ole32.CoCreateInstance(byref(GUID(CLSID_ENUMERATOR)), None, CLSCTX_ALL,
                                                 byref(GUID(IID_ENUMERATOR)), byref(enum.p)), "No sound devices")
        return enum

    def _default(self, enum, flow, role=CONSOLE):
        dev = _Com()
        if call(enum.p, DEFAULT_ENDPOINT, flow, role, byref(dev.p), argtypes=(ctypes.c_int, ctypes.c_int, POINTER(c_void_p))) < 0:
            return None
        return dev

    def _activate(self, dev, iid):
        out = _Com()
        _hr(call(dev.p, ACTIVATE, byref(GUID(iid)), CLSCTX_ALL, None, byref(out.p),
                 argtypes=(POINTER(GUID), ctypes.c_uint32, c_void_p, POINTER(c_void_p))), "Couldn't open the device")
        return out

    def _id(self, dev):
        text = ctypes.c_wchar_p()
        if call(dev.p, GET_ID, byref(text), argtypes=(POINTER(ctypes.c_wchar_p),)) < 0:
            return ""
        out = text.value or ""
        ctypes.windll.ole32.CoTaskMemFree(text)
        return out

    def _prop(self, dev, key):
        store = _Com()
        if call(dev.p, OPEN_PROPS, 0, byref(store.p), argtypes=(wintypes.DWORD, POINTER(c_void_p))) < 0:  # STGM_READ
            return ""
        pk = PROPERTYKEY(GUID(key[0]), key[1])
        value = PROPVARIANT()
        if call(store.p, PROP_GET_VALUE, byref(pk), byref(value), argtypes=(POINTER(PROPERTYKEY), POINTER(PROPVARIANT))) < 0:
            return ""
        out = ctypes.wstring_at(value.val) if value.vt == 31 and value.val else ""  # VT_LPWSTR
        ctypes.windll.ole32.PropVariantClear(byref(value))
        return out

    def _device_info(self, dev):
        return {"id": self._id(dev), "name": self._prop(dev, PKEY_DESC) or self._prop(dev, PKEY_FRIENDLY),
                "detail": self._prop(dev, PKEY_INTERFACE), "full": self._prop(dev, PKEY_FRIENDLY)}

    def _processes(self):
        """{pid: (parent pid, exe name)} for every program running."""
        k32 = ctypes.windll.kernel32
        k32.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
        k32.Process32FirstW.argtypes = k32.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.c_void_p]
        k32.CloseHandle.argtypes = [wintypes.HANDLE]
        snap = k32.CreateToolhelp32Snapshot(2, 0)  # TH32CS_SNAPPROCESS
        out = {}
        if not snap or snap == wintypes.HANDLE(-1).value:
            return out
        entry = PROCESSENTRY32W(dwSize=ctypes.sizeof(PROCESSENTRY32W))
        try:
            ok = k32.Process32FirstW(snap, byref(entry))
            while ok:
                out[int(entry.th32ProcessID)] = (int(entry.th32ParentProcessID), entry.szExeFile)
                ok = k32.Process32NextW(snap, byref(entry))
        finally:
            k32.CloseHandle(snap)
        return out

    def _exe_path(self, pid):
        k32 = ctypes.windll.kernel32
        k32.OpenProcess.restype = wintypes.HANDLE
        k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        k32.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
        k32.CloseHandle.argtypes = [wintypes.HANDLE]
        h = k32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return ""
        try:
            buf = ctypes.create_unicode_buffer(1024)
            size = wintypes.DWORD(1024)
            if k32.QueryFullProcessImageNameW(h, 0, buf, byref(size)):
                return buf.value
        finally:
            k32.CloseHandle(h)
        return ""

    def _owner(self, pid, procs):
        """The program a WebView2 session really belongs to: the first one up the family that isn't WebView2."""
        seen = 0
        while pid in procs and seen < 12:
            parent, exe = procs[pid]
            if exe.lower() != WEBVIEW:
                return pid
            if parent == pid:
                break
            pid, seen = parent, seen + 1
        return pid

    def _friendly(self, path):
        if path in self.names:
            return self.names[path]
        name = ""
        try:
            ver = ctypes.windll.version
            size = ver.GetFileVersionInfoSizeW(path, None)
            if size:
                data = ctypes.create_string_buffer(size)
                if ver.GetFileVersionInfoW(path, 0, size, data):
                    trans, n = c_void_p(), wintypes.UINT()
                    langs = ["040904B0", "040904E4", "000004B0"]
                    if ver.VerQueryValueW(data, "\\VarFileInfo\\Translation", byref(trans), byref(n)) and n.value >= 4:
                        w = ctypes.cast(trans, POINTER(ctypes.c_ushort))
                        langs.insert(0, f"{w[0]:04X}{w[1]:04X}")
                    for lang in langs:
                        val, n = c_void_p(), wintypes.UINT()
                        if ver.VerQueryValueW(data, f"\\StringFileInfo\\{lang}\\FileDescription", byref(val), byref(n)) and n.value:
                            name = ctypes.wstring_at(val).strip()
                            break
        except (OSError, AttributeError, ValueError):
            pass
        self.names[path] = name = nice_name(path, name)
        return name

    def _icon(self, path):
        if path in self.icons:
            return self.icons[path]
        url = ""
        try:
            import sharepick
            shell = ctypes.windll.shell32
            large = wintypes.HICON()
            if shell.ExtractIconExW(path, 0, byref(large), None, 1) and large:
                try:
                    url = sharepick.icon_png(large.value)
                finally:
                    ctypes.windll.user32.DestroyIcon(large)
        except Exception:  # noqa: BLE001 (no icon: the page shows the first letter)
            url = ""
        if not url:  # some apps (Brave, Discord) give nothing above: ask Explorer for the icon it shows
            try:
                import sharepick

                class SHFILEINFOW(ctypes.Structure):
                    _fields_ = [("hIcon", wintypes.HICON), ("iIcon", ctypes.c_int), ("attrs", wintypes.DWORD),
                                ("name", ctypes.c_wchar * 260), ("type", ctypes.c_wchar * 80)]
                info = SHFILEINFOW()
                get = ctypes.windll.shell32.SHGetFileInfoW
                get.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, ctypes.c_void_p, wintypes.UINT, wintypes.UINT]
                get.restype = ctypes.c_size_t
                if get(path, 0, byref(info), ctypes.sizeof(info), 0x100) and info.hIcon:  # SHGFI_ICON (large)
                    try:
                        url = sharepick.icon_png(info.hIcon)
                    finally:
                        ctypes.windll.user32.DestroyIcon(info.hIcon)
            except Exception:  # noqa: BLE001
                url = ""
        self.icons[path] = url
        return url

    def _sessions(self, dev):
        """[(key, path, pid, control2, simple volume, meter)] for every live session on this device."""
        manager = self._activate(dev, IID_SESSION_MANAGER2)
        enum = _Com()
        _hr(call(manager.p, SESSION_ENUM, byref(enum.p), argtypes=(POINTER(c_void_p),)), "Couldn't list the apps")
        n = ctypes.c_int()
        call(enum.p, SE_COUNT, byref(n), argtypes=(POINTER(ctypes.c_int),))
        procs = None
        out = []
        for i in range(n.value):
            ctl = _Com()
            if call(enum.p, SE_GET, i, byref(ctl.p), argtypes=(ctypes.c_int, POINTER(c_void_p))) < 0:
                continue
            ctl2 = ctl.qi(IID_SESSION_CONTROL2)
            if not ctl2:
                continue
            st = ctypes.c_int()
            call(ctl2.p, SC_STATE, byref(st), argtypes=(POINTER(ctypes.c_int),))
            if st.value == 2:  # AudioSessionStateExpired: the app is gone
                continue
            pid = wintypes.DWORD()
            call(ctl2.p, SC_PID, byref(pid), argtypes=(POINTER(wintypes.DWORD),))
            system = call(ctl2.p, SC_SYSTEM) == 0
            if system:
                key, path = "system", ""
            else:
                if procs is None:
                    procs = self._processes()
                owner = pid.value
                if procs.get(owner, (0, ""))[1].lower() == WEBVIEW:
                    owner = self._owner(owner, procs)
                path = self._exe_path(owner)
                if not path:
                    continue
                key = path.lower()
            vol, meter = ctl2.qi(IID_SIMPLE_VOLUME), ctl2.qi(IID_METER)
            if vol:
                out.append((key, path, int(pid.value), ctl2, vol, meter))
        return out

    @staticmethod
    def _peak(meter):
        if not meter:
            return 0.0
        v = c_float()
        if call(meter.p, METER_PEAK, byref(v), argtypes=(POINTER(c_float),)) < 0:
            return 0.0
        return float(v.value)

    # -- what the page and the rules use

    def mixer(self):
        """{"device": {...}, "master": {volume, muted, level}, "apps": [{key, name, icon, volume, muted, level}]}"""
        with self.lock:
            self._start()
            enum = self._enum()
            dev = self._default(enum, RENDER)
            if not dev:
                return {"device": None, "master": None, "apps": []}
            info = self._device_info(dev)
            ep = self._activate(dev, IID_ENDPOINT_VOLUME)
            mv, mm = c_float(), wintypes.BOOL()
            call(ep.p, EP_GET_SCALAR, byref(mv), argtypes=(POINTER(c_float),))
            call(ep.p, EP_GET_MUTE, byref(mm), argtypes=(POINTER(wintypes.BOOL),))
            meter = self._activate(dev, IID_METER)
            apps = {}
            sessions = self._sessions(dev)
            for key, path, pid, ctl2, vol, mtr in sessions:
                v, m = c_float(), wintypes.BOOL()
                call(vol.p, SV_GET, byref(v), argtypes=(POINTER(c_float),))
                call(vol.p, SV_GET_MUTE, byref(m), argtypes=(POINTER(wintypes.BOOL),))
                a = apps.get(key)
                if not a:
                    a = apps[key] = {"key": key, "name": "System sounds" if key == "system" else self._friendly(path),
                                     "icon": "" if key == "system" else self._icon(path), "volume": float(v.value),
                                     "muted": bool(m.value), "level": 0.0, "own": pid == os.getpid() or _is_ours(path)}
                a["level"] = max(a["level"], self._peak(mtr))
            self.cache = (time.time(), info["id"], sessions, meter)
            return {"device": info, "master": {"volume": float(mv.value), "muted": bool(mm.value), "level": self._peak(meter)},
                    "apps": sorted(apps.values(), key=lambda a: (a["key"] == "system", a["name"].lower()))}

    def levels(self):
        """{key: level} and the main level, fast (the apps found in the last full look, at most 2 s ago)."""
        with self.lock:
            if not self.cache or time.time() - self.cache[0] > 2:
                m = self.mixer()
                return {a["key"]: a["level"] for a in m["apps"]}, (m["master"] or {}).get("level", 0.0)
            self._start()
            out = {}
            for key, _p, _pid, _c, _v, mtr in self.cache[2]:
                out[key] = max(out.get(key, 0.0), self._peak(mtr))
            return out, self._peak(self.cache[3])

    def set_app(self, key, volume=None, muted=None):
        with self.lock:
            self._start()
            dev = self._default(self._enum(), RENDER)
            if not dev:
                raise Error("No speakers or headphones are on.")
            hit = False
            for k, _p, _pid, _c, vol, _m in self._sessions(dev):
                if k != key:
                    continue
                hit = True
                if volume is not None:
                    call(vol.p, SV_SET, c_float(max(0.0, min(1.0, float(volume)))), None, argtypes=(c_float, c_void_p))
                if muted is not None:
                    call(vol.p, SV_SET_MUTE, bool(muted), None, argtypes=(wintypes.BOOL, c_void_p))
            return hit

    def set_master(self, volume=None, muted=None):
        with self.lock:
            self._start()
            dev = self._default(self._enum(), RENDER)
            if not dev:
                raise Error("No speakers or headphones are on.")
            ep = self._activate(dev, IID_ENDPOINT_VOLUME)
            if volume is not None:
                call(ep.p, EP_SET_SCALAR, c_float(max(0.0, min(1.0, float(volume)))), None, argtypes=(c_float, c_void_p))
            if muted is not None:
                call(ep.p, EP_SET_MUTE, bool(muted), None, argtypes=(wintypes.BOOL, c_void_p))

    def devices(self):
        """{"out": [...], "in": [...]}, each {id, name, detail, default}."""
        with self.lock:
            self._start()
            enum = self._enum()
            out = {}
            for flow, name in ((RENDER, "out"), (CAPTURE, "in")):
                default = self._default(enum, flow)
                default_id = self._id(default) if default else ""
                coll = _Com()
                items = []
                if call(enum.p, ENUM_ENDPOINTS, flow, ACTIVE, byref(coll.p), argtypes=(ctypes.c_int, wintypes.DWORD, POINTER(c_void_p))) >= 0:
                    n = wintypes.UINT()
                    call(coll.p, COUNT, byref(n), argtypes=(POINTER(wintypes.UINT),))
                    for i in range(n.value):
                        dev = _Com()
                        if call(coll.p, ITEM, i, byref(dev.p), argtypes=(wintypes.UINT, POINTER(c_void_p))) >= 0:
                            info = self._device_info(dev)
                            info["default"] = info["id"] == default_id
                            items.append(info)
                out[name] = items
            return out

    def default_id(self, flow):
        with self.lock:
            self._start()
            dev = self._default(self._enum(), flow)
            return self._id(dev) if dev else ""

    def set_default(self, device_id):
        with self.lock:
            self._start()
            pc = _Com()
            _hr(ctypes.windll.ole32.CoCreateInstance(byref(GUID(CLSID_POLICY_CONFIG)), None, CLSCTX_ALL,
                                                     byref(GUID(IID_POLICY_CONFIG)), byref(pc.p)), "Windows won't switch devices")
            for role in (CONSOLE, MULTIMEDIA, COMMUNICATIONS):
                _hr(call(pc.p, PC_SET_DEFAULT, device_id, role, argtypes=(ctypes.c_wchar_p, ctypes.c_int)), "Windows won't switch devices")
            self.cache = None

    def mic_level(self):
        """How loud your mic (Windows' default one) is right now, 0..1. Keeps the mic open while it's asked,
        because Windows only measures a mic something is listening to."""
        with self.lock:
            self._start()
            enum = self._enum()
            dev = self._default(enum, CAPTURE)
            if not dev:
                self.capture_meter = None
                return 0.0
            dev_id = self._id(dev)
            if not self.capture_meter or self.capture_meter[0] != dev_id:
                meter = self._activate(dev, IID_METER)
                client = None
                try:
                    import loopback
                    client = self._activate(dev, IID_AUDIO_CLIENT)
                    fmt = ctypes.POINTER(loopback.WAVEFORMATEX)()
                    if call(client.p, loopback.GET_MIX_FORMAT, byref(fmt), argtypes=(POINTER(POINTER(loopback.WAVEFORMATEX)),)) >= 0:
                        call(client.p, loopback.INITIALIZE, 0, 0, ctypes.c_uint64(2_000_000), ctypes.c_uint64(0), fmt, None,
                             argtypes=(ctypes.c_int, ctypes.c_uint32, ctypes.c_uint64, ctypes.c_uint64, POINTER(loopback.WAVEFORMATEX), c_void_p))
                        call(client.p, loopback.START)
                        ctypes.windll.ole32.CoTaskMemFree(fmt)
                except Exception:  # noqa: BLE001 (the meter can still work when another app has the mic open)
                    client = None
                self.capture_meter = (dev_id, meter, client)
            return self._peak(self.capture_meter[1])

    def mic_close(self):
        with self.lock:
            self.capture_meter = None


def _is_ours(path):
    """VaultHub itself (the installed app, or python running main.py while testing)."""
    import sys
    return os.path.normcase(path) == os.path.normcase(sys.executable)


KNOWN = {"discord": "Discord", "spotify": "Spotify", "chrome": "Chrome", "msedge": "Edge", "brave": "Brave",
         "firefox": "Firefox", "opera": "Opera", "steam": "Steam", "steamwebhelper": "Steam", "obs64": "OBS",
         "vlc": "VLC", "teams": "Teams", "ms-teams": "Teams", "explorer": "Windows", "vaulthub": "VaultHub"}


def nice_name(path, description=""):
    """A short name for a program: VaultHub for VaultHub, then a few well known ones, then what the
    program calls itself, then its file name."""
    import sys
    base = os.path.splitext(os.path.basename(path or ""))[0]
    if path and os.path.normcase(path) == os.path.normcase(sys.executable):
        return "VaultHub"
    if base.lower() in KNOWN:
        return KNOWN[base.lower()]
    desc = re.sub(r"\s+", " ", description or "").strip()
    if desc and len(desc) <= 28 and not re.search(r"(?i)\b(host|helper|service|launcher|client)\b$", desc):
        return desc
    if desc and len(desc) <= 40:
        return re.sub(r"(?i)\s+(application|executable|app)$", "", desc)
    return base[:1].upper() + base[1:] if base else "App"


class NoSound:
    """Not Windows: nothing to show."""

    def mixer(self):
        return {"device": None, "master": None, "apps": []}

    def levels(self):
        return {}, 0.0

    def set_app(self, key, volume=None, muted=None):
        return False

    def set_master(self, volume=None, muted=None):
        pass

    def devices(self):
        return {"out": [], "in": []}

    def default_id(self, flow):
        return ""

    def set_default(self, device_id):
        raise Error("Only on Windows.")

    def mic_level(self):
        return 0.0

    def mic_close(self):
        pass


backend = WindowsSound() if os.name == "nt" else NoSound()


# ---------------------------------------------------------------- prefs: presets, rules, the pop-up

RULES = {  # id: (what it does, on by default)
    "duck": False,  # when I talk: lower music (and the browser) to 15%
    "call": False,  # when someone talks in Discord: lower the game
    "safety": False,  # something too loud: turn it down for a moment
    "unplug": False,  # headphones unplugged: mute instead of blasting the speakers
    "night": False,  # after 23:00: main volume at most 50%
    "game": False,  # a game opens: switch to the Gaming preset
    "keepmic": False,  # keep my mic picked (Windows and games can't switch it)
    "quietmic": False,  # warn me if the mic goes quiet while I'm live
    "live": False,  # when I go live: mute Discord and the browser in OBS
}
DEFAULT_PRESETS = [{"id": "gaming", "name": "Gaming", "icon": "game", "volumes": {}},
                   {"id": "chatting", "name": "Just chatting", "icon": "chat", "volumes": {}},
                   {"id": "editing", "name": "Editing", "icon": "film", "volumes": {}}]
MUSIC = ("spotify", "music", "itunes", "tidal", "deezer", "foobar", "winamp", "vlc", "aimp")
BROWSERS = ("chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "arc")
CALLS = ("discord", "teams", "zoom", "skype", "slack", "guilded", "teamspeak", "ts3client", "mumble")
NOT_GAMES = MUSIC + BROWSERS + CALLS + ("obs64", "steam", "steamwebhelper", "explorer", "vaulthub", "python", "pythonw")


def kind_of(key):
    """"music", "browser", "call", "game" (a guess), "system" or "app" for an app key (its file path)."""
    if key == "system":
        return "system"
    base = os.path.splitext(re.split(r"[\\/]", key)[-1])[0].lower()
    if any(base.startswith(m) for m in MUSIC):
        return "music"
    if base in BROWSERS:
        return "browser"
    if base in CALLS:
        return "call"
    k = key.replace("/", "\\").lower()
    if base not in NOT_GAMES and ("\\steamapps\\" in k or "\\epic games\\" in k or "\\riot games\\" in k or "\\games\\" in k
                                  or "fortnite" in k or "\\ubisoft" in k or "\\battle.net\\" in k or "\\xboxgames\\" in k):
        return "game"
    return "app"


def prefs():
    saved = settings.load().get("audio")
    out = {"rules": {}, "duckTo": 15, "callBy": 40, "nightMax": 50, "nightFrom": 23, "safetyMax": 90,
           "presets": [dict(p) for p in DEFAULT_PRESETS], "preset": "", "popup": False, "startup": True,
           "mic": "", "swapA": "", "swapB": "", "duckApps": [], "callApps": [], "live": [], "hidden": []}
    if isinstance(saved, dict):
        for k in out:
            if k in saved and type(saved[k]) is type(out[k]):
                out[k] = saved[k]
    out["rules"] = {r: bool(out["rules"].get(r, d)) for r, d in RULES.items()}
    return out


def set_prefs(changes):
    p = prefs()
    for k, v in (changes or {}).items():
        if k == "rules" and isinstance(v, dict):
            p["rules"].update({r: bool(on) for r, on in v.items() if r in RULES})
        elif k in ("duckTo", "callBy", "nightMax", "safetyMax"):
            p[k] = max(0, min(100, int(v)))
        elif k == "nightFrom":
            p[k] = max(0, min(23, int(v)))
        elif k in ("popup", "startup"):
            p[k] = bool(v)
        elif k in ("mic", "swapA", "swapB", "preset"):
            p[k] = str(v or "")[:400]
        elif k in ("duckApps", "callApps", "live", "hidden") and isinstance(v, list):
            p[k] = [str(x)[:400] for x in v][:40]
        elif k == "presets" and isinstance(v, list):
            p[k] = [{"id": str(x.get("id") or "")[:40], "name": str(x.get("name") or "")[:40], "icon": str(x.get("icon") or "")[:20],
                     "volumes": {str(a)[:400]: max(0.0, min(1.0, float(b))) for a, b in (x.get("volumes") or {}).items()}}
                    for x in v if isinstance(x, dict)][:8]
    settings.save(audio=p)
    if "startup" in (changes or {}):
        set_startup(p["startup"])
    rules.wake()
    return p


def save_preset(pid):
    p = prefs()
    m = backend.mixer()
    vols = {a["key"]: round(a["volume"], 3) for a in m["apps"]}
    if m["master"]:
        vols["@master"] = round(m["master"]["volume"], 3)
    for x in p["presets"]:
        if x["id"] == pid:
            x["volumes"] = vols
    p["preset"] = pid
    settings.save(audio=p)
    return p


def use_preset(pid, why=""):
    p = prefs()
    x = next((x for x in p["presets"] if x["id"] == pid), None)
    if not x:
        raise Error("That preset is gone.")
    for key, v in x["volumes"].items():
        if key == "@master":
            backend.set_master(volume=v)
        else:
            backend.set_app(key, volume=v)
    p["preset"] = pid
    settings.save(audio=p)
    rules.forget()  # (what the rules turned down now has new volumes to go back to)
    if why:
        rules.log(f"{x['name']} preset turned on ({why})")
    return p


def set_startup(on):
    """Start VaultHub with Windows (quietly, by the clock), for the volume pop-up."""
    if os.name != "nt":
        return
    import sys
    import winreg
    path = r"Software\Microsoft\Windows\CurrentVersion\Run"
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, path, 0, winreg.KEY_SET_VALUE) as key:
        if on:
            exe = sys.executable
            if exe.lower().endswith(("python.exe", "pythonw.exe")):  # (testing from the source)
                main = os.path.join(os.path.dirname(os.path.abspath(__file__)), "main.py")
                cmd = f'"{exe}" "{main}" --tray'
            else:
                cmd = f'"{exe}" --tray'
            winreg.SetValueEx(key, "VaultHub", 0, winreg.REG_SZ, cmd)
        else:
            try:
                winreg.DeleteValue(key, "VaultHub")
            except FileNotFoundError:
                pass


# ---------------------------------------------------------------- smart rules

class Rules:
    """Watches your sound about 10 times a second while a rule is on, and changes volumes for you.
    Anything a rule turns down is put back the way it was when the rule lets go."""

    def __init__(self):
        self.lock = threading.Lock()
        self.thread = None
        self.down = {}  # (rule, key) -> the volume it had before the rule turned it down
        self.history = []  # [(at, text)] what the rules did today
        self.counts = {}
        self.talk_until = 0.0
        self.call_until = 0.0
        self.loud = {}  # key -> until when it's turned down for being too loud
        self.last_out = None  # the speakers/headphones last time we looked
        self.last_in = None
        self.games_seen = set()
        self.was_live = None
        self.quiet_since = 0.0
        self.warned_quiet = 0.0
        self.toast = None  # set by main.py: toast(title, text)
        self.live_now = lambda: False  # set by main.py: are you streaming (OBS)?
        self.obs_mute = None  # set by main.py: obs_mute(app keys, muted)

    def log(self, text, count=None):
        now = time.time()
        with self.lock:
            if count:
                self.counts[count] = self.counts.get(count, 0) + 1
            self.history.append((now, text))
            day = time.localtime(now)[:3]
            self.history = [h for h in self.history if time.localtime(h[0])[:3] == day][-40:]

    def today(self):
        with self.lock:
            out = [{"at": at, "text": t} for at, t in self.history[-12:]][::-1]
            counts = dict(self.counts)
        return {"log": out, "ducked": counts.get("duck", 0)}

    def wake(self):
        p = prefs()
        if not any(p["rules"].values()):
            return
        if not (self.thread and self.thread.is_alive()):
            self.thread = threading.Thread(target=self._run, daemon=True)
            self.thread.start()

    def forget(self):
        with self.lock:
            self.down.clear()

    def forget_app(self, key):
        """You moved this app's slider yourself: no rule puts its old volume back over yours."""
        with self.lock:
            for k in [k for k in self.down if k[1] == key]:
                self.down.pop(k, None)

    def _lower(self, rule, key, to, current):
        """Turn an app down to `to` (0..1) for a rule, remembering what it was."""
        if (rule, key) not in self.down:
            if current <= to:
                return
            self.down[(rule, key)] = current
        backend.set_app(key, volume=to)

    def _restore(self, rule, keys=None):
        for (r, key), was in list(self.down.items()):
            if r == rule and (keys is None or key in keys):
                backend.set_app(key, volume=was)
                self.down.pop((r, key), None)

    def _run(self):
        slow = 0.0
        apps = []
        while True:
            p = prefs()
            on = p["rules"]
            if not any(on.values()):
                for rule in list({r for r, _k in self.down}):
                    self._restore(rule)
                backend.mic_close()
                return
            now = time.time()
            try:
                if now - slow > 2:  # the slow look: which apps, which devices (every 2 s)
                    slow = now
                    apps = backend.mixer()["apps"]
                    self._slow(p, apps, now)
                levels, _master = backend.levels()
                vols = {a["key"]: a["volume"] for a in apps}
                self._fast(p, apps, levels, vols, now)
            except Error:
                time.sleep(2)
            except Exception:  # noqa: BLE001 (a rule must never stop the others)
                time.sleep(1)
            time.sleep(0.1)

    def _fast(self, p, apps, levels, vols, now):
        on = p["rules"]
        # When I talk: lower the music (and the browser) while you speak, back up 1.2 s after.
        if on["duck"] or on["quietmic"]:
            mic = backend.mic_level()
        else:
            mic = 0.0
            backend.mic_close()
        if on["duck"]:
            targets = set(p["duckApps"]) or {a["key"] for a in apps if kind_of(a["key"]) in ("music", "browser")}
            if mic > 0.08:
                if self.talk_until < now:
                    with self.lock:
                        self.counts["duck"] = self.counts.get("duck", 0) + 1
                self.talk_until = now + 1.2
            if self.talk_until > now:
                for key in targets:
                    if key in vols:
                        self._lower("duck", key, p["duckTo"] / 100, self.down.get(("duck", key), vols[key]))
            else:
                self._restore("duck")
        else:
            self._restore("duck")
        # When someone talks in Discord: lower the game.
        if on["call"]:
            calls = set(p["callApps"]) or {a["key"] for a in apps if kind_of(a["key"]) == "call"}
            if any(levels.get(k, 0) > 0.05 for k in calls):
                if self.call_until < now:
                    self.log("Game lowered while someone talked")
                self.call_until = now + 1.5
            if self.call_until > now:
                for a in apps:
                    if kind_of(a["key"]) == "game":
                        was = self.down.get(("call", a["key"]), vols.get(a["key"], 1))
                        self._lower("call", a["key"], was * (1 - p["callBy"] / 100), was)
            else:
                self._restore("call")
        else:
            self._restore("call")
        # Too loud (a screamer, a jumpscare): that app goes to half for 2 seconds.
        if on["safety"]:
            limit = p["safetyMax"] / 100
            for key, level in levels.items():
                if key in vols and level >= limit and kind_of(key) != "system" and key not in self.loud:
                    was = self.down.get(("safety", key), vols[key])
                    self._lower("safety", key, was * 0.5, was)
                    self.loud[key] = now + 2
                    self.log(f"Loud sound caught in {next((a['name'] for a in apps if a['key'] == key), 'an app')}")
            for key, until in list(self.loud.items()):
                if until < now:
                    self._restore("safety", {key})
                    self.loud.pop(key, None)
        else:
            self._restore("safety")
            self.loud.clear()
        # The mic went quiet while you're live.
        if on["quietmic"] and self.live_now():
            if mic > 0.01:
                self.quiet_since = now
            elif self.quiet_since and now - self.quiet_since > 30 and now - self.warned_quiet > 300:
                self.warned_quiet = now
                self.log("Mic was quiet for 30 seconds while live")
                if self.toast:
                    self.toast("Is your mic on?", "VaultHub hasn't heard your mic for 30 seconds, and you're live.")
        else:
            self.quiet_since = now

    def _slow(self, p, apps, now):
        on = p["rules"]
        out_id, in_id = backend.default_id(RENDER), backend.default_id(CAPTURE)
        # Headphones unplugged: Windows moves the sound to the speakers. Mute those instead of blasting.
        if on["unplug"] and self.last_out and out_id != self.last_out:
            devs = {d["id"]: d for d in backend.devices()["out"]}
            if self.last_out not in devs:  # (gone: unplugged. Picking another device yourself doesn't count)
                backend.set_master(muted=True)
                self.log("Headphones unplugged: muted the speakers")
                if self.toast:
                    self.toast("Headphones unplugged", "VaultHub muted your speakers. Unmute in the volume pop-up.")
        self.last_out = out_id
        # Keep my mic picked.
        if on["keepmic"] and p["mic"] and in_id and in_id != p["mic"]:
            if any(d["id"] == p["mic"] for d in backend.devices()["in"]):
                backend.set_default(p["mic"])
                self.log("Switched your mic back")
        self.last_in = in_id
        # Late at night: the main volume at most nightMax.
        if on["night"]:
            hour = time.localtime(now).tm_hour
            if hour >= p["nightFrom"] or hour < 6:
                m = backend.mixer()["master"]
                if m and m["volume"] > p["nightMax"] / 100 + 0.005:
                    backend.set_master(volume=p["nightMax"] / 100)
                    self.log(f"Night volume: main volume at {p['nightMax']}%")
        # A game opens: the Gaming preset.
        games = {a["key"] for a in apps if kind_of(a["key"]) == "game"}
        if on["game"] and games - self.games_seen:
            gaming = next((x for x in p["presets"] if x["id"] == "gaming" and x["volumes"]), None)
            if gaming and p["preset"] != "gaming":
                name = next((a["name"] for a in apps if a["key"] in games - self.games_seen), "a game")
                try:
                    use_preset("gaming", f"{name} opened")
                except Error:
                    pass
        self.games_seen = games
        # When I go live: mute Discord and the browser in OBS (so viewers never hear them).
        if on["live"] and self.obs_mute:
            live = bool(self.live_now())
            if live and self.was_live is False:
                keys = p["live"] or [a["key"] for a in apps if kind_of(a["key"]) in ("call", "browser")]
                try:
                    if self.obs_mute(keys, True):
                        self.log("You went live: muted Discord and the browser on stream")
                except Exception:  # noqa: BLE001
                    pass
            self.was_live = live


rules = Rules()


def page():
    """Everything the Audio page's Mixer shows."""
    m = backend.mixer()
    p = prefs()
    for a in m["apps"]:
        a["kind"] = kind_of(a["key"])
    m["apps"] = [a for a in m["apps"] if a["key"] not in p["hidden"]]
    return {**m, "prefs": p, "today": rules.today(), "windows": type(backend) is not NoSound}
