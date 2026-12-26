"""(3.7.0) The sound engine of the Audio page (the page itself moved to apps/audio/ in Dec 2026: it's becoming
its own app; VaultHub still uses this for the phone's Mixer and mic button, and "Start VaultHub with Windows").
A volume for every app (like Windows' own volume mixer, or EarTrumpet), your
sound devices and your presets. (3.8.0) One board, like Voicemeeter: your mics (inputs), your apps, and your
speakers/headphones (outputs), each with a volume and mute; an app can be moved to another output (A/B).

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
# (3.8.0) Which output one app plays on: Windows' own "App volume and device preferences" (Settings > Sound >
# Volume mixer) uses this. Not documented either; EarTrumpet uses it the same way. Its id changed in Windows 10 21H2.
POLICY_FACTORY = "Windows.Media.Internal.AudioPolicyConfig"
IID_POLICY_FACTORY = ("{AB3D4648-E242-459F-B02F-541C70306324}", "{2A59116D-6C4F-45E0-A74F-707E3FEF9258}")
PF_SET_APP_DEVICE = 25  # IAudioPolicyConfigFactory.SetPersistedDefaultAudioEndpoint (6 IInspectable + 19 before it)
RENDER_INTERFACE = "{e6327cad-dcec-4949-ae8a-991e976a79d2}"  # DEVINTERFACE_AUDIO_RENDER

PKEY_FRIENDLY = ("{A45C254E-DF1C-4EFD-8020-67D146A850E0}", 14)  # "Headphones (BEACN Mic)"
PKEY_DESC = ("{A45C254E-DF1C-4EFD-8020-67D146A850E0}", 2)  # "Headphones"
PKEY_INTERFACE = ("{026E516E-B814-414B-83CD-856D6FEF4822}", 2)  # "BEACN Mic"

WEBVIEW = "msedgewebview2.exe"


class Error(Exception):
    pass


# ---------------------------------------------------------------- Windows

if os.name == "nt":
    from ctypes import POINTER, byref, c_float, c_void_p, wintypes

    from folder_picker import GUID, release
    from folder_picker import call as _com_call

    def call(obj, index, *args, argtypes=()):
        """folder_picker's call, but a "no" from Windows comes back as its (negative) number instead of an OSError:
        a PC without speakers or a mic, or a headset pulled out halfway, must not take the whole page down."""
        try:
            return _com_call(obj, index, *args, argtypes=argtypes)
        except OSError as e:
            code = getattr(e, "winerror", None) or -1
            return code if code < 0 else -1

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
        self.icon_errors = {}  # exe path -> why its icon failed (for fixing it)
        self.cache = None  # (made at, [(key, meter)], [(device id, meter)]) for the meters in between full looks
        self.capture_meter = None  # (device id, meter, audio client kept open so the meter moves)
        self.captures = {}  # (3.8.0) mic id -> (meter, audio client): the board's mic meters
        self.policy = None  # (3.8.0) the app-device factory (False: this Windows has none)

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
            import traceback
            self.icon_errors[path] = traceback.format_exc(limit=6)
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
                        ctypes.windll.user32.DestroyIcon(wintypes.HICON(info.hIcon))
            except Exception:  # noqa: BLE001
                import traceback
                self.icon_errors[path] = self.icon_errors.get(path, "") + traceback.format_exc(limit=6)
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

    def _list(self, enum, flow):
        """Every device that's on (plugged in and turned on) for this flow."""
        coll = _Com()
        out = []
        if call(enum.p, ENUM_ENDPOINTS, flow, ACTIVE, byref(coll.p), argtypes=(ctypes.c_int, wintypes.DWORD, POINTER(c_void_p))) >= 0:
            n = wintypes.UINT()
            call(coll.p, COUNT, byref(n), argtypes=(POINTER(wintypes.UINT),))
            for i in range(n.value):
                dev = _Com()
                if call(coll.p, ITEM, i, byref(dev.p), argtypes=(wintypes.UINT, POINTER(c_void_p))) >= 0:
                    out.append(dev)
        return out

    def _get(self, enum, device_id):
        dev = _Com()
        if call(enum.p, GET_DEVICE, device_id, byref(dev.p), argtypes=(ctypes.c_wchar_p, POINTER(c_void_p))) < 0:
            raise Error("That sound device isn't plugged in.")
        return dev

    # -- what the page uses

    def board(self):
        """(3.8.0) {"outputs": [...], "inputs": [...], "apps": [...]}: every device with its volume, mute and
        level, and every app on any output: {key, name, icon, volume, muted, level, own, dev (the output it's on)}."""
        with self.lock:
            self._start()
            enum = self._enum()
            outs, ins, apps, app_meters, dev_meters = [], [], {}, [], []
            for flow, items in ((RENDER, outs), (CAPTURE, ins)):
                default = self._default(enum, flow)
                default_id = self._id(default) if default else ""
                for dev in self._list(enum, flow):
                    info = self._device_info(dev)
                    info["default"] = info["id"] == default_id
                    v, m = c_float(), wintypes.BOOL()
                    try:
                        ep = self._activate(dev, IID_ENDPOINT_VOLUME)
                        call(ep.p, EP_GET_SCALAR, byref(v), argtypes=(POINTER(c_float),))
                        call(ep.p, EP_GET_MUTE, byref(m), argtypes=(POINTER(wintypes.BOOL),))
                        meter = self._activate(dev, IID_METER)
                    except Error:
                        continue
                    info.update(volume=float(v.value), muted=bool(m.value), level=self._peak(meter))
                    items.append(info)
                    dev_meters.append((info["id"], meter))
                    if flow != RENDER:
                        continue
                    try:
                        sessions = self._sessions(dev)
                    except Error:
                        sessions = []
                    for key, path, pid, ctl2, vol, mtr in sessions:
                        sv, sm = c_float(), wintypes.BOOL()
                        call(vol.p, SV_GET, byref(sv), argtypes=(POINTER(c_float),))
                        call(vol.p, SV_GET_MUTE, byref(sm), argtypes=(POINTER(wintypes.BOOL),))
                        st = ctypes.c_int()
                        call(ctl2.p, SC_STATE, byref(st), argtypes=(POINTER(ctypes.c_int),))
                        active = st.value == 1
                        a = apps.get(key)
                        if not a:
                            a = apps[key] = {"key": key, "name": "System sounds" if key == "system" else self._friendly(path),
                                             "icon": "" if key == "system" else self._icon(path), "volume": float(sv.value),
                                             "muted": bool(sm.value), "level": 0.0, "own": pid == os.getpid() or _is_ours(path),
                                             "dev": info["id"], "pids": [], "_rank": -1}
                        rank = (2 if active else 0) + (1 if info["default"] else 0)
                        if rank > a["_rank"]:  # (the output it's playing on now: an active session wins)
                            a.update(_rank=rank, dev=info["id"], volume=float(sv.value), muted=bool(sm.value))
                        if pid and pid not in a["pids"]:
                            a["pids"].append(pid)
                        a["level"] = max(a["level"], self._peak(mtr))
                        app_meters.append((key, mtr))
            for a in apps.values():
                a.pop("_rank", None)
            self.cache = (time.time(), app_meters, dev_meters)
            return {"outputs": outs, "inputs": ins,
                    "apps": sorted(apps.values(), key=lambda a: (a["key"] == "system", a["name"].lower()))}

    def mixer(self):
        """The volume pop-up's view: the output in use, its volume, and every app."""
        b = self.board()
        dev = next((d for d in b["outputs"] if d["default"]), None)
        if not dev:
            return {"device": None, "master": None, "apps": b["apps"]}
        return {"device": {k: dev[k] for k in ("id", "name", "detail", "full")},
                "master": {"volume": dev["volume"], "muted": dev["muted"], "level": dev["level"]}, "apps": b["apps"]}

    def levels(self, mics=()):
        """{"apps": {key: level}, "devs": {device id: level}}, fast (what the last full look found, at most 2 s
        ago). mics: the mic ids shown, which are kept open so Windows measures them."""
        with self.lock:
            if not self.cache or time.time() - self.cache[0] > 2:
                self.board()
            self._start()
            apps, devs = {}, {}
            for key, mtr in self.cache[1]:
                apps[key] = max(apps.get(key, 0.0), self._peak(mtr))
            for dev_id, mtr in self.cache[2]:
                devs[dev_id] = self._peak(mtr)
            devs.update(self.capture_levels(mics))
            return {"apps": apps, "devs": devs}

    def capture_levels(self, ids):
        """How loud each of these mics is, 0..1. Opens them (and closes the ones not asked for any more)."""
        with self.lock:
            ids = [i for i in ids if i]
            for gone in [i for i in self.captures if i not in ids]:
                self.captures.pop(gone, None)
            if not ids:
                return {}
            self._start()
            enum = self._enum()
            out = {}
            for dev_id in ids:
                if dev_id not in self.captures:
                    try:
                        dev = self._get(enum, dev_id)
                        self.captures[dev_id] = self._open_capture(dev)
                    except Error:
                        continue
                out[dev_id] = self._peak(self.captures[dev_id][0])
            return out

    def _open_capture(self, dev):
        """A mic's meter, with the mic opened, because Windows only measures a mic something listens to."""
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
        return (meter, client)

    def set_app(self, key, volume=None, muted=None):
        """An app's volume and mute, on every output it has sound on."""
        with self.lock:
            self._start()
            enum = self._enum()
            hit = False
            for dev in self._list(enum, RENDER):
                try:
                    sessions = self._sessions(dev)
                except Error:
                    continue
                for k, _p, _pid, _c, vol, _m in sessions:
                    if k != key:
                        continue
                    hit = True
                    if volume is not None:
                        call(vol.p, SV_SET, c_float(max(0.0, min(1.0, float(volume)))), None, argtypes=(c_float, c_void_p))
                    if muted is not None:
                        call(vol.p, SV_SET_MUTE, bool(muted), None, argtypes=(wintypes.BOOL, c_void_p))
            return hit

    def set_device(self, device_id, volume=None, muted=None):
        """(3.8.0) A speaker's, headphone's or mic's own volume and mute (what Windows' sound settings show)."""
        with self.lock:
            self._start()
            ep = self._activate(self._get(self._enum(), device_id), IID_ENDPOINT_VOLUME)
            if volume is not None:
                _hr(call(ep.p, EP_SET_SCALAR, c_float(max(0.0, min(1.0, float(volume)))), None, argtypes=(c_float, c_void_p)),
                    "Windows wouldn't change the volume")
            if muted is not None:
                _hr(call(ep.p, EP_SET_MUTE, bool(muted), None, argtypes=(wintypes.BOOL, c_void_p)), "Windows wouldn't mute it")

    def set_master(self, volume=None, muted=None):
        """The output in use (the pop-up's main volume)."""
        dev_id = self.default_id(RENDER)
        if not dev_id:
            raise Error("No speakers or headphones are on.")
        self.set_device(dev_id, volume, muted)

    def _factory(self):
        if self.policy is None:
            self.policy = False
            combase = ctypes.windll.combase
            combase.WindowsCreateString.argtypes = (ctypes.c_wchar_p, ctypes.c_uint32, POINTER(c_void_p))
            combase.WindowsDeleteString.argtypes = (c_void_p,)
            combase.RoGetActivationFactory.argtypes = (c_void_p, POINTER(GUID), POINTER(c_void_p))
            name = c_void_p()
            if combase.WindowsCreateString(POLICY_FACTORY, len(POLICY_FACTORY), byref(name)) >= 0:
                for iid in IID_POLICY_FACTORY:
                    f = _Com()
                    if combase.RoGetActivationFactory(name, byref(GUID(iid)), byref(f.p)) >= 0 and f.p:
                        self.policy = f
                        break
                combase.WindowsDeleteString(name)
        return self.policy or None

    def set_app_device(self, key, device_id):
        """(3.8.0) Play an app on this output ("" or the output in use: follow Windows again). Windows
        remembers it for that app, like its own "App volume and device preferences"."""
        with self.lock:
            self._start()
            f = self._factory()
            if not f:
                raise Error("This Windows can't move one app to another device (Windows 10 from 2018 or newer can).")
            pids = next((a["pids"] for a in self.board()["apps"] if a["key"] == key), [])
            if not pids:
                raise Error("That app isn't playing anything right now.")
            combase = ctypes.windll.combase
            text = c_void_p()
            if device_id and device_id != self.default_id(RENDER):
                full = "\\\\?\\SWD#MMDEVAPI#" + device_id + "#" + RENDER_INTERFACE
                _hr(combase.WindowsCreateString(full, len(full), byref(text)), "Couldn't move the app")
            try:
                for pid in pids:
                    for role in (CONSOLE, MULTIMEDIA):
                        _hr(call(f.p, PF_SET_APP_DEVICE, pid, RENDER, role, text,
                                 argtypes=(ctypes.c_uint32, ctypes.c_int, ctypes.c_int, c_void_p)), "Windows wouldn't move the app")
            finally:
                if text:
                    combase.WindowsDeleteString(text)
            self.cache = None

    def devices(self):
        """{"out": [...], "in": [...]}, each {id, name, detail, default}."""
        with self.lock:
            self._start()
            enum = self._enum()
            out = {}
            for flow, name in ((RENDER, "out"), (CAPTURE, "in")):
                default = self._default(enum, flow)
                default_id = self._id(default) if default else ""
                items = []
                for dev in self._list(enum, flow):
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
        """How loud your mic (Windows' default one) is right now, 0..1 (the "mic went quiet" warning)."""
        with self.lock:
            self._start()
            dev = self._default(self._enum(), CAPTURE)
            if not dev:
                self.capture_meter = None
                return 0.0
            dev_id = self._id(dev)
            if not self.capture_meter or self.capture_meter[0] != dev_id:
                self.capture_meter = (dev_id, *self._open_capture(dev))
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

    def board(self):
        return {"outputs": [], "inputs": [], "apps": []}

    def mixer(self):
        return {"device": None, "master": None, "apps": []}

    def levels(self, mics=()):
        return {"apps": {}, "devs": {}}

    def capture_levels(self, ids):
        return {}

    def set_app(self, key, volume=None, muted=None):
        return False

    def set_device(self, device_id, volume=None, muted=None):
        raise Error("Only on Windows.")

    def set_master(self, volume=None, muted=None):
        pass

    def set_app_device(self, key, device_id):
        raise Error("Only on Windows.")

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


# ---------------------------------------------------------------- prefs: presets, hidden strips, the pop-up

RULES = {  # id: on by default (the Devices tab's two switches)
    "keepmic": False,  # keep my mic picked (Windows and games can't switch it)
    "quietmic": False,  # warn me if the mic goes quiet while I'm live
}
ICONS = ("game", "chat", "film", "mic", "ear", "music", "moon", "star")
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


def _clean_preset(x):
    num = lambda v: max(0.0, min(1.0, float(v)))  # noqa: E731
    return {"id": str(x.get("id") or "")[:40], "name": str(x.get("name") or "")[:30].strip() or "Preset",
            "icon": str(x.get("icon") or "") if x.get("icon") in ICONS else "star",
            "volumes": {str(a)[:400]: num(b) for a, b in (x.get("volumes") or {}).items()},
            "muted": {str(a)[:400]: bool(b) for a, b in (x.get("muted") or {}).items()},
            "routes": {str(a)[:400]: str(b)[:400] for a, b in (x.get("routes") or {}).items()}}


def prefs():
    saved = settings.load().get("audio")
    out = {"rules": {}, "presets": [], "preset": "", "popup": False, "startup": True,
           "mic": "", "swapA": "", "swapB": "", "hidden": [], "names": {}, "order": []}
    if isinstance(saved, dict):
        for k in out:
            if k in saved and type(saved[k]) is type(out[k]):
                out[k] = saved[k]
    out["rules"] = {r: bool(out["rules"].get(r, d)) for r, d in RULES.items()}
    # (3.7.0 came with three empty presets to fill; 3.8.0 starts with none: you make your own)
    out["presets"] = [_clean_preset(x) for x in out["presets"] if isinstance(x, dict) and x.get("volumes")][:12]
    return out


def set_prefs(changes):
    p = prefs()
    for k, v in (changes or {}).items():
        if k == "rules" and isinstance(v, dict):
            p["rules"].update({r: bool(on) for r, on in v.items() if r in RULES})
        elif k in ("popup", "startup"):
            p[k] = bool(v)
        elif k in ("mic", "swapA", "swapB", "preset"):
            p[k] = str(v or "")[:400]
        elif k in ("hidden", "order") and isinstance(v, list):
            p[k] = [str(x)[:400] for x in v][:80]
        elif k == "names" and isinstance(v, dict):  # (3.8.0) your own names for strips ("" puts the real one back)
            for key, name in v.items():
                name = str(name or "").strip()[:30]
                if name:
                    p["names"][str(key)[:400]] = name
                else:
                    p["names"].pop(str(key), None)
    settings.save(audio=p)
    if "startup" in (changes or {}):
        set_startup(p["startup"])
    # (Dec 2026) The Audio page left VaultHub (it's becoming its own app), so the Devices tab's two switches
    # (rules) don't run here any more: the Audio app calls rules.wake() itself.
    return p


def _snapshot():
    """Everything a preset keeps: each app's and device's volume and mute, and the output each app is on."""
    b = backend.board()
    vols, muted, routes = {}, {}, {}
    default_out = next((d["id"] for d in b["outputs"] if d["default"]), "")
    for a in b["apps"]:
        vols[a["key"]], muted[a["key"]] = round(a["volume"], 3), a["muted"]
        if a["key"] != "system":
            routes[a["key"]] = "" if a["dev"] == default_out else a["dev"]
    for d in b["outputs"] + b["inputs"]:
        vols["dev:" + d["id"]], muted["dev:" + d["id"]] = round(d["volume"], 3), d["muted"]
    return {"volumes": vols, "muted": muted, "routes": routes}


def new_preset(name, icon):
    p = prefs()
    if len(p["presets"]) >= 12:
        raise Error("You have 12 presets. Delete one to make a new one.")
    pid = "p" + str(int(time.time() * 1000))[-9:]
    p["presets"].append(_clean_preset({"id": pid, "name": name, "icon": icon, **_snapshot()}))
    p["preset"] = pid
    settings.save(audio=p)
    return p


def edit_preset(pid, name=None, icon=None, delete=False, save=False):
    """Rename it, change its icon, save what you have now into it, or delete it."""
    p = prefs()
    x = next((x for x in p["presets"] if x["id"] == pid), None)
    if not x:
        raise Error("That preset is gone.")
    if delete:
        p["presets"].remove(x)
        if p["preset"] == pid:
            p["preset"] = ""
    else:
        x.update(_clean_preset({**x, **({"name": name} if name is not None else {}), **({"icon": icon} if icon is not None else {}),
                                **(_snapshot() if save else {})}))
        if save:
            p["preset"] = pid
    settings.save(audio=p)
    return p


def use_preset(pid):
    p = prefs()
    x = next((x for x in p["presets"] if x["id"] == pid), None)
    if not x:
        raise Error("That preset is gone.")
    b = backend.board()
    apps = {a["key"]: a for a in b["apps"]}
    devs = {d["id"] for d in b["outputs"] + b["inputs"]}
    for key, v in x["volumes"].items():
        m = x["muted"].get(key)
        if key.startswith("dev:"):
            if key[4:] in devs:
                backend.set_device(key[4:], volume=v, muted=m)
        elif key in apps:
            backend.set_app(key, volume=v, muted=m)
    default_out = next((d["id"] for d in b["outputs"] if d["default"]), "")
    for key, dev in x["routes"].items():
        a = apps.get(key)
        if a and (dev or default_out) != a["dev"] and (not dev or dev in devs):
            try:
                backend.set_app_device(key, dev)
            except Error:
                pass
    p["preset"] = pid
    settings.save(audio=p)
    return p


MEDIA_KEYS = {"prev": 0xB1, "play": 0xB3, "next": 0xB0}  # VK_MEDIA_PREV_TRACK, VK_MEDIA_PLAY_PAUSE, VK_MEDIA_NEXT_TRACK


def media(key):
    """(3.8.0) Play/pause, next or previous on the music that's playing (Spotify...): the keyboard's media keys."""
    vk = MEDIA_KEYS.get(key)
    if not vk:
        raise Error("Which button?")
    if os.name != "nt":
        raise Error("Only on Windows.")
    press = ctypes.windll.user32.keybd_event
    press(vk, 0, 1, 0)  # KEYEVENTF_EXTENDEDKEY
    press(vk, 0, 3, 0)  # ... | KEYEVENTF_KEYUP


def toggle(target):
    """A shortcut's "mute / unmute": an app key, or "dev:" + a device id. Returns (name, muted now)."""
    b = backend.board()
    if target.startswith("dev:"):
        d = next((d for d in b["outputs"] + b["inputs"] if d["id"] == target[4:]), None)
        if not d:
            raise Error("That device isn't plugged in.")
        backend.set_device(d["id"], muted=not d["muted"])
        return d["name"] or d["full"], not d["muted"]
    a = next((a for a in b["apps"] if a["key"] == target), None)
    if not a:
        raise Error("That app isn't playing anything right now.")
    backend.set_app(a["key"], muted=not a["muted"])
    return a["name"], not a["muted"]


def fix_startup():
    """Until 4.0.0 "Start VaultHub with Windows" was saved without main.py, so nothing started: write it again."""
    if os.name != "nt":
        return
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run") as key:
            cmd = winreg.QueryValueEx(key, "VaultHub")[0]
        if "main.py" not in cmd:
            set_startup(True)
    except OSError:
        pass  # (it's off)


def set_startup(on):
    """Start VaultHub with Windows (quietly, by the clock), for the volume pop-up."""
    if os.name != "nt":
        return
    import sys
    import winreg
    path = r"Software\Microsoft\Windows\CurrentVersion\Run"
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, path, 0, winreg.KEY_SET_VALUE) as key:
        if on:
            # (VaultHub.exe is Python itself, so it needs to be told what to run, like the shortcut does)
            main = os.path.join(os.path.dirname(os.path.abspath(__file__)), "main.py")
            winreg.SetValueEx(key, "VaultHub", 0, winreg.REG_SZ, f'"{sys.executable}" -E -s "{main}" --tray')
        else:
            try:
                winreg.DeleteValue(key, "VaultHub")
            except FileNotFoundError:
                pass


# ---------------------------------------------------------------- the Devices tab's two switches

class Rules:
    """Keeps your mic picked, and warns you when it goes quiet while you're live. Runs only while one is on."""

    def __init__(self):
        self.thread = None
        self.quiet_since = 0.0
        self.warned_quiet = 0.0
        self.toast = None  # set by main.py: toast(title, text)
        self.live_now = lambda: False  # set by main.py: are you streaming (OBS)?

    def wake(self):
        if not any(prefs()["rules"].values()):
            return
        if not (self.thread and self.thread.is_alive()):
            self.thread = threading.Thread(target=self._run, daemon=True)
            self.thread.start()

    def _run(self):
        slow = 0.0
        while True:
            p = prefs()
            on = p["rules"]
            if not any(on.values()):
                backend.mic_close()
                return
            now = time.time()
            try:
                if now - slow > 2:
                    slow = now
                    self._keep_mic(p)
                self._quiet_mic(on, now)
            except Exception:  # noqa: BLE001 (keep going)
                time.sleep(2)
            time.sleep(0.25)

    def _keep_mic(self, p):
        if p["rules"]["keepmic"] and p["mic"]:
            in_id = backend.default_id(CAPTURE)
            if in_id and in_id != p["mic"] and any(d["id"] == p["mic"] for d in backend.devices()["in"]):
                backend.set_default(p["mic"])

    def _quiet_mic(self, on, now):
        if not (on["quietmic"] and self.live_now()):
            backend.mic_close()
            self.quiet_since = now
            return
        if backend.mic_level() > 0.01:
            self.quiet_since = now
        elif now - self.quiet_since > 30 and now - self.warned_quiet > 300:
            self.warned_quiet = now
            if self.toast:
                self.toast("Is your mic on?", "VaultHub hasn't heard your mic for 30 seconds, and you're live.")


rules = Rules()


def page():
    """Everything the Audio page's Mixer shows (hidden strips too: the + menu lists them)."""
    b = backend.board()
    for a in b["apps"]:
        a["kind"] = kind_of(a["key"])
    return {**b, "prefs": prefs(), "windows": type(backend) is not NoSound}
