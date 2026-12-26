"""(3.17.0) Storage: a server PC as your own storage server (ui/storage.js).

The server PC runs VaultHub with "Use this PC as your storage server" on. It shares one folder (the storage)
and answers on port 47821, but only on its Tailscale address: Tailscale (installed by you on both PCs) is
a private, encrypted network between your own devices that works without any router settings. Nothing
from your home network or the internet can reach the server, only your own Tailscale devices.

On top of that, every request carries your VaultHub sign-in. The server asks VaultHub's database who that
is and only answers the owner account it is signed in to itself. So only you get in, from your own PCs.

The other PC (any PC signed in to the same owner account) finds the server in its Tailscale device list.
"""
import ctypes
import hashlib
import http.client
import http.server
import io
import ipaddress
import json
import os
import re
import shutil
import socketserver
import string
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import settings
import sfx
import stlink
import version
import windows

PORT = 47821
STATE_FILE = os.path.join(settings.DATA_DIR, "storage.json")
TRASH = ".vaulthub-trash"  # deleted files wait here on the server
CHUNK = 1024 * 1024
FILES_AT_ONCE = 5  # (3.24.2) how many files of a folder come at the same time
NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0
TAILNET = ipaddress.ip_network("100.64.0.0/10")
TEST = os.environ.get("VH_STORAGE_TEST") == "1"  # (for testing two app copies on one machine: no Tailscale)


class Error(Exception):
    pass


_lock = threading.RLock()  # (3.24.1: reading takes it too, Windows won't swap a file someone is reading)


def _load():
    try:
        with _lock, open(STATE_FILE, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(**changes):
    with _lock:
        data = _load()
        data.update(changes)
        tmp = STATE_FILE + ".tmp"
        os.makedirs(settings.DATA_DIR, exist_ok=True)
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(tmp, STATE_FILE)
        return data


def pc_name():
    return (_load().get("pcName") or os.environ.get("COMPUTERNAME") or __import__("platform").node() or "This PC")[:60]


# ---- (3.17.0) what happened on the server, for the Console's list

def event(kind, text):
    items = (_load().get("events") or [])[-39:]
    items.append([int(time.time()), kind, str(text)[:120]])
    _save(events=items)


def events():
    return list(reversed(_load().get("events") or []))[:12]


# ---- (3.17.0) the server PC's own settings, changed from your main PC (Console > Settings)

PC_DEFAULTS = {"sleep": "never", "screen": 5, "plan": "balanced", "restartWeekly": False, "restartDay": 6, "restartAt": "05:00",
               "gsAutostart": False}
PLANS = {"saver": "SCHEME_MAX", "balanced": "SCHEME_BALANCED", "fast": "SCHEME_MIN"}  # (Windows' own names, backwards as they are)


set_startup = None  # server_main.py: turns VaultServer's own "start with Windows" on or off
before_power = None  # server_main.py: game servers save their worlds before this PC restarts or shuts down


def _startup_on():
    if os.name != "nt":
        return False
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run") as key:
            winreg.QueryValueEx(key, windows.APP["name"])
        return True
    except OSError:
        return False


def pc_get():
    data = _load()
    out = {**PC_DEFAULTS, **(data.get("pc") or {})}
    out["startup"] = _startup_on()
    out["name"] = pc_name()
    out["version"] = version.VERSION
    try:
        out["binBytes"] = _dir_bytes(os.path.join(SERVER.root, TRASH)) if SERVER.root else 0
    except OSError:
        out["binBytes"] = 0
    return out


def _dir_bytes(path):
    total = 0
    for top, _, names in os.walk(path):
        for n in names:
            try:
                total += os.path.getsize(os.path.join(top, n))
            except OSError:
                pass
    return total


def _powercfg(*args):
    if sys.platform == "win32":
        subprocess.run(["powercfg", *args], capture_output=True, timeout=20, creationflags=NO_WINDOW)


def _apply_power(c, only_sleep=False):
    """(3.20.0) Puts the server PC's power settings into Windows. The power plan goes first, because each plan keeps
    its own sleep and screen times (switching plans used to bring back the plan's old sleep time). Hibernate is set
    too: some PCs hibernate instead of sleeping, which looked like "Never" didn't work."""
    if not only_sleep:
        _powercfg("/setactive", PLANS.get(c["plan"], PLANS["balanced"]))
    mins = 0 if c["sleep"] == "never" else int(c["sleep"])
    for ac in ("ac", "dc"):
        _powercfg("/change", f"standby-timeout-{ac}", str(mins))
        if not mins:
            _powercfg("/change", f"hibernate-timeout-{ac}", "0")
        if not only_sleep:
            _powercfg("/change", f"monitor-timeout-{ac}", str(int(c["screen"])))
    _keep_awake(c["sleep"] == "never" and SERVER.settings()["on"])


def pc_set(changes):
    """Changes the server PC's settings: Windows' sleep / screen / power plan right away, the rest kept here."""
    cur = {**PC_DEFAULTS, **(_load().get("pc") or {})}
    told = []
    if "sleep" in changes and changes["sleep"] in ("never", 60, 180):
        cur["sleep"] = changes["sleep"]
        mins = 0 if cur["sleep"] == "never" else cur["sleep"]
        told.append("Sleep: " + ("never" if not mins else f"after {mins // 60} h"))
    if "screen" in changes and changes["screen"] in (5, 15, 0):
        cur["screen"] = changes["screen"]
        told.append("Screen off: " + (f"after {cur['screen']} min" if cur["screen"] else "never"))
    if changes.get("plan") in PLANS:
        cur["plan"] = changes["plan"]
        told.append("Power plan: " + cur["plan"])
    if {"sleep", "screen", "plan"} & set(changes):
        _apply_power(cur)
    if "restartWeekly" in changes:
        cur["restartWeekly"] = bool(changes["restartWeekly"])
    if changes.get("restartDay") in range(7):
        cur["restartDay"] = int(changes["restartDay"])
    if re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", str(changes.get("restartAt") or "")):
        cur["restartAt"] = changes["restartAt"]
    if "gsAutostart" in changes:
        cur["gsAutostart"] = bool(changes["gsAutostart"])
    if "startup" in changes:
        try:
            if set_startup:
                set_startup(bool(changes["startup"]))
            else:
                import audiomix
                audiomix.set_prefs({"startup": bool(changes["startup"])})
        except Exception:  # noqa: BLE001
            raise Error("Couldn't change that on the server PC.") from None
    if "name" in changes:
        name = re.sub(r"[\x00-\x1f]", "", str(changes.get("name") or "")).strip()[:40]
        _save(pcName=name)
        told.append("Renamed to " + (name or pc_name()))
    _save(pc=cur)
    if told:
        event("settings", ", ".join(told))
    return pc_get()


def pc_action(how):
    if sys.platform != "win32":
        raise Error("That only works on Windows.")
    if how == "sleep":
        event("power", "Went to sleep (asked from your other PC)")
        _keep_awake(False)
        threading.Timer(3, lambda: ctypes.windll.powrprof.SetSuspendState(False, False, False)).start()
    elif how == "lock":
        ctypes.windll.user32.LockWorkStation()
        event("power", "Screen locked")
    elif how == "empty-bin":
        trash = os.path.join(SERVER.root, TRASH)
        shutil.rmtree(trash, ignore_errors=True)
        event("files", "Emptied the deleted files")
    else:
        raise Error("That didn't work.")


def _weekly_restart_due():
    c = {**PC_DEFAULTS, **(_load().get("pc") or {})}
    if not c["restartWeekly"]:
        return False
    now = time.localtime()
    hh, mm = (int(x) for x in c["restartAt"].split(":"))
    if now.tm_wday != c["restartDay"] or (now.tm_hour, now.tm_min) < (hh, mm) or now.tm_hour * 60 + now.tm_min > hh * 60 + mm + 30:
        return False
    return time.time() - (_load().get("lastWeekly") or 0) > 20 * 3600


def _autostart_game_servers():
    if not {**PC_DEFAULTS, **(_load().get("pc") or {})}["gsAutostart"]:
        return
    try:
        import gameservers
        gs = gameservers.servers()
        started = []
        for s in list(gs.servers.values()):
            if s.conf.get("installed") and not s.proc and s.state in ("stopped", "error"):
                try:
                    gs.start(s.id)
                    started.append(s.conf.get("name") or "a server")
                except Exception:  # noqa: BLE001
                    pass
        if started:
            event("game", "Started " + ", ".join(started))
    except Exception:  # noqa: BLE001
        pass


# ---- who you are

_me = {"at": 0, "user": None}


def me():
    """The account this app is signed in to (asked again every 5 minutes), or None."""
    if time.time() - _me["at"] < 300 and _me["user"]:
        return _me["user"]
    try:
        user = (sfx.library.account() or {}).get("user")
    except sfx.Error:
        user = _me["user"]  # offline for a moment: keep who it was
    _me.update(at=time.time(), user=user)
    return user


def is_owner():
    user = me()
    return bool(user and user.get("isOwner"))


def token():
    try:
        return sfx.library._token()
    except sfx.Error:
        return ""


# ---- Tailscale

def _tailscale_exe():
    for path in (os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "Tailscale", "tailscale.exe"),
                 "/Applications/Tailscale.app/Contents/MacOS/Tailscale",  # (Mac version) the Mac app is its own command line
                 "/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale",
                 shutil.which("tailscale") or ""):
        if path and os.path.isfile(path):
            return path
    return ""


_ts_cache = {"at": 0, "value": None}


def tailscale(fresh=False):
    """Is Tailscale on this PC, signed in, and which of your devices are online."""
    if not fresh and time.time() - _ts_cache["at"] < 8 and _ts_cache["value"]:
        return _ts_cache["value"]
    exe = _tailscale_exe()
    out = {"installed": bool(exe), "running": False, "ip": "", "name": "", "peers": []}
    if exe:
        try:
            raw = subprocess.run([exe, "status", "--json"], capture_output=True, timeout=6, creationflags=NO_WINDOW).stdout
            data = json.loads(raw.decode("utf-8", "replace") or "{}")
        except (OSError, subprocess.SubprocessError, ValueError):
            data = {}
        me_ = data.get("Self") or {}
        out["running"] = data.get("BackendState") == "Running"
        out["ip"] = next((ip for ip in me_.get("TailscaleIPs") or [] if "." in ip), "")
        out["name"] = me_.get("HostName") or ""
        for peer in (data.get("Peer") or {}).values():
            ip = next((ip for ip in peer.get("TailscaleIPs") or [] if "." in ip), "")
            if ip:
                out["peers"].append({"name": peer.get("HostName") or "", "ip": ip, "online": bool(peer.get("Online")),
                                     "direct": bool(peer.get("CurAddr")), "os": peer.get("OS") or ""})
    _ts_cache.update(at=time.time(), value=out)
    return out


# ---- this PC's health (the server sends it to the Console tab)

class _Filetime(ctypes.Structure):
    _fields_ = [("lo", ctypes.c_uint32), ("hi", ctypes.c_uint32)]


class _MemStatus(ctypes.Structure):
    _fields_ = [("dwLength", ctypes.c_uint32), ("dwMemoryLoad", ctypes.c_uint32), ("ullTotalPhys", ctypes.c_uint64),
                ("ullAvailPhys", ctypes.c_uint64), ("ullTotalPageFile", ctypes.c_uint64), ("ullAvailPageFile", ctypes.c_uint64),
                ("ullTotalVirtual", ctypes.c_uint64), ("ullAvailVirtual", ctypes.c_uint64), ("ullAvailExtendedVirtual", ctypes.c_uint64)]


def _ft(f):
    return (f.hi << 32) | f.lo


class Health:
    """Samples the PC every 10 seconds; keeps the last hour for the little graphs."""

    def __init__(self):
        self.cpu, self.net, self.temp = [], [], []  # (time, value), last hour
        self.bytes = 0  # sent and received by the server, for the transfer speed
        self.last = None
        self.disks_at, self.disks_health = 0, {}
        self.temp_at, self.temp_now, self.temp_ok = 0, None, True
        self.thread = None
        self.day = [list(b) for b in (_load().get("day") or [])]  # (3.17.0) [15-minute start, cpu sum, samples, MB moved], last 24 h
        self.mac_at, self.mac = 0, ""

    def start(self):
        if not self.thread:
            self.thread = threading.Thread(target=self._loop, daemon=True)
            self.thread.start()

    def count(self, n):
        self.bytes += n

    def _cpu_times(self):
        if sys.platform != "win32":
            return None
        idle, kernel, user = _Filetime(), _Filetime(), _Filetime()
        if not ctypes.windll.kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)):
            return None
        return _ft(idle), _ft(kernel) + _ft(user)

    def _loop(self):
        prev = (self._cpu_times(), self.bytes, time.time())
        while True:
            time.sleep(10)
            try:
                now = (self._cpu_times(), self.bytes, time.time())
                if prev[0] and now[0]:
                    idle, total = now[0][0] - prev[0][0], now[0][1] - prev[0][1]
                    self._add(self.cpu, round(100 * (1 - idle / total), 1) if total > 0 else 0)
                self._add(self.net, round((now[1] - prev[1]) / max(0.1, now[2] - prev[2]) / 1e6, 2))
                self._day(self.cpu[-1][1] if self.cpu else 0, (now[1] - prev[1]) / 1e6)
                if time.time() - self.temp_at > 60:
                    self.temp_at = time.time()
                    self.temp_now = self._temperature()
                if self.temp_now is not None:
                    self._add(self.temp, self.temp_now)
                prev = now
                _uptime_tick()
            except Exception:
                pass

    def _day(self, cpu, mb):
        slot = int(time.time() // 900 * 900)
        if not self.day or self.day[-1][0] != slot:
            if self.day:
                _save(day=self.day[-96:])
            self.day.append([slot, 0.0, 0, 0.0])
            self.day = [b for b in self.day if b[0] > time.time() - 86400]
        b = self.day[-1]
        b[1] += cpu
        b[2] += 1
        b[3] += mb

    def day_series(self):
        return [[b[0], round(b[1] / b[2], 1) if b[2] else 0, round(b[3], 1)] for b in self.day if b[0] > time.time() - 86400]

    def mac_address(self):
        """The network card's address, so your main PC can wake this one up (Wake-on-LAN)."""
        if time.time() - self.mac_at > 3600:
            self.mac_at = time.time()
            out = self._ps("Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | Sort-Object -Property MediaType |"
                           " Select-Object -First 1 -ExpandProperty MacAddress")
            mac = re.sub(r"[^0-9A-Fa-f]", "", out or "")
            self.mac = mac if len(mac) == 12 else self.mac
        return self.mac

    def _add(self, series, value):
        series.append((int(time.time()), value))
        while series and series[0][0] < time.time() - 3600:
            series.pop(0)

    def _ps(self, script, timeout=15):
        if sys.platform != "win32":
            return ""
        try:
            return subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", script], capture_output=True,
                                  timeout=timeout, creationflags=NO_WINDOW).stdout.decode("utf-8", "replace")
        except (OSError, subprocess.SubprocessError):
            return ""

    def _temperature(self):
        """The CPU area temperature, when Windows shares it (many PCs only tell programs run as admin)."""
        if not self.temp_ok:
            return None
        out = self._ps("(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop |"
                       " Measure-Object -Property CurrentTemperature -Maximum).Maximum")
        try:
            value = round(float(out.strip()) / 10 - 273.15)
            return value if 5 < value < 120 else None
        except ValueError:
            self.temp_ok = False  # not on this PC: don't ask every minute
            return None

    def _health(self):
        """Each drive's health from Windows (Healthy / Warning / Unhealthy), checked every 10 minutes.
        (3.24.1) In the background: the page waited for it before."""
        if time.time() - self.disks_at >= 600:
            self.disks_at = time.time()
            threading.Thread(target=self._check_health, daemon=True).start()
        return self.disks_health

    def _check_health(self):
        out = self._ps("Get-PhysicalDisk | Select-Object FriendlyName,MediaType,HealthStatus,Size | ConvertTo-Json -Compress")
        try:
            rows = json.loads(out or "[]")
            rows = rows if isinstance(rows, list) else [rows]
            self.disks_health = {"list": [{"name": str(r.get("FriendlyName") or "Drive").strip(), "kind": str(r.get("MediaType") or ""),
                                           "health": str(r.get("HealthStatus") or ""), "size": int(r.get("Size") or 0)} for r in rows]}
        except (ValueError, TypeError, AttributeError):
            self.disks_health = {}

    def snapshot(self, root):
        mem = None
        if sys.platform == "win32":
            m = _MemStatus()
            m.dwLength = ctypes.sizeof(_MemStatus)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)):
                mem = {"used": m.ullTotalPhys - m.ullAvailPhys, "total": m.ullTotalPhys}
        up = ctypes.windll.kernel32.GetTickCount64() / 1000 if sys.platform == "win32" else time.monotonic()
        drives = []
        letters = []
        if sys.platform == "win32":
            mask = ctypes.windll.kernel32.GetLogicalDrives()
            letters = [f"{c}:\\" for i, c in enumerate(string.ascii_uppercase) if mask >> i & 1]
            letters = [d for d in letters if ctypes.windll.kernel32.GetDriveTypeW(d) == 3]  # fixed drives only
        else:
            letters = ["/"]
        root_drive = os.path.splitdrive(os.path.abspath(root))[0].upper() + "\\" if sys.platform == "win32" else "/"
        for d in letters:
            try:
                u = shutil.disk_usage(d)
            except OSError:
                continue
            label = ""
            if sys.platform == "win32":
                buf = ctypes.create_unicode_buffer(64)
                ctypes.windll.kernel32.GetVolumeInformationW(d, buf, 64, None, None, None, None, 0)
                label = buf.value
            drives.append({"drive": d[:2] if sys.platform == "win32" else d, "label": label, "used": u.used, "total": u.total,
                           "storage": d.upper() == root_drive})
        try:
            space = shutil.disk_usage(root)
            space = {"used": space.used, "total": space.total, "free": space.free}
        except OSError:
            space = None
        return {"name": pc_name(), "version": version.VERSION, "uptime": int(up), "mem": mem, "space": space,
                "cpu": self.cpu[-60:], "net": self.net[-60:], "temp": self.temp[-60:], "tempKnown": self.temp_ok,
                "drives": drives, "disks": self._health().get("list", []), "days": _uptime_days(),
                "root": root, "kinds": _kinds(root), "day": self.day_series(), "events": events(), "mac": self.mac_address(),
                "awake": {**PC_DEFAULTS, **(_load().get("pc") or {})}["sleep"] == "never"}


HEALTH = Health()


def _uptime_tick():
    """Counts the minutes the server was on today, for the 30 day row on the Console tab."""
    day = time.strftime("%Y-%m-%d")
    data = _load()
    days = data.get("days") or {}
    days[day] = min(1440, days.get(day, 0) + 10 / 60)
    _save(days={k: v for k, v in sorted(days.items())[-30:]})


def _uptime_days():
    days = _load().get("days") or {}
    out = []
    for i in range(29, -1, -1):
        day = time.strftime("%Y-%m-%d", time.localtime(time.time() - i * 86400))
        out.append({"day": day, "minutes": round(days.get(day, 0))})
    return out


_kinds_cache = {"at": 0, "value": None, "busy": False}
VIDEO = {".mp4", ".mkv", ".mov", ".avi", ".webm", ".m4v", ".flv", ".wmv", ".ts"}
PHOTO = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".heic", ".heif", ".bmp", ".raw", ".dng", ".tif", ".tiff"}
MUSIC = {".mp3", ".wav", ".flac", ".m4a", ".ogg", ".opus", ".aac"}


def kind_of(name):
    ext = os.path.splitext(name)[1].lower()
    return "video" if ext in VIDEO else "photo" if ext in PHOTO else "music" if ext in MUSIC else \
        "zip" if ext in (".zip", ".rar", ".7z") else "file"


def _kinds(root):
    """How much of the storage is videos, photos and the rest (counted at most every 10 minutes).
    (3.24.1) Counted in the background: with many files it took so long that the page gave up on the server PC."""
    if time.time() - _kinds_cache["at"] >= 600 and not _kinds_cache["busy"]:
        _kinds_cache.update(at=time.time(), busy=True)
        threading.Thread(target=_count_kinds, args=(root,), daemon=True).start()
    return _kinds_cache["value"] or {}


def _count_kinds(root):
    try:
        _kinds_cache["value"] = _kind_sizes(root)
    finally:
        _kinds_cache["busy"] = False


def _kind_sizes(root):
    sizes = {"video": 0, "photo": 0, "other": 0}
    seen = 0
    for folder, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if d != TRASH]
        for n in names:
            seen += 1
            if seen > 200000:
                break
            try:
                size = os.path.getsize(os.path.join(folder, n))
            except OSError:
                continue
            k = kind_of(n)
            sizes[k if k in ("video", "photo") else "other"] += size
    return sizes


# ---- the server (on the server PC)

def _safe(root, rel):
    """The real path of a path inside the storage, or Error if it points outside it."""
    rel = str(rel or "").replace("\\", "/").strip("/")
    if any(part in ("..", TRASH) for part in rel.split("/")) or re.search(r'[<>:"|?*\x00-\x1f]', rel):
        raise Error("That name can't be used.")
    path = os.path.normpath(os.path.join(root, *[p for p in rel.split("/") if p]))
    base = os.path.normpath(root)
    if path != base and not path.startswith(base.rstrip(os.sep) + os.sep):  # (3.24.1: a whole drive, D:\\, works too)
        raise Error("That name can't be used.")
    return path


def _free_name(path):
    if not os.path.exists(path):
        return path
    stem, ext = os.path.splitext(path)
    n = 2
    while os.path.exists(f"{stem} ({n}){ext}"):
        n += 1
    return f"{stem} ({n}){ext}"


_verified = {}  # sha256(token) -> until when it is known to be you


_refused = {}


def _allowed(tok):
    """Is this sign-in the owner account this server is signed in to?"""
    if not tok:
        return False
    key = hashlib.sha256(tok.encode()).hexdigest()
    if _verified.get(key, 0) > time.time():
        return True
    if _refused.get(key, 0) > time.time():  # (3.19.0) a wrong sign-in isn't checked online again for a minute
        return False
    if len(_refused) > 200:
        _refused.clear()
    own = me()
    if not own or not own.get("isOwner"):
        return False
    if secrets_equal(tok, token()):
        _verified[key] = time.time() + 600
        return True
    try:
        them = sfx._rpc("lelons_me", token=tok)
    except sfx.Error:
        return False
    if isinstance(them, dict) and them.get("id") and them.get("id") == own.get("id") and them.get("role") == "owner":
        _verified[key] = time.time() + 600
        return True
    if isinstance(them, dict):  # (a real "no", not a network hiccup)
        _refused[key] = time.time() + 60
    return False


# (3.17.0) Who's using this server: shown on the server PC's own Storage screen.
_clients = {}


def _seen(ip, method, path, q):
    name = os.path.basename(str(q.get("p") or "").replace("\\", "/"))
    what = None
    if method == "PUT" and path == "/s/file":
        what = "Uploading " + name
    elif path == "/s/file":
        what = "Opened " + name
    elif path in ("/s/list", "/s/thumb"):
        what = "Looked at your files"
    elif path.startswith("/s/gs"):
        what = "Ran game servers"
    elif path in ("/s/do", "/s/pc"):
        what = "Changed settings" if method == "POST" else None
    old = _clients.get(ip) or {}
    _clients[ip] = {"at": time.time(), "what": what or old.get("what") or "Checked on it"}


def clients():
    """The devices that used this server, newest first, with their Tailscale names."""
    names = {p["ip"]: (p["name"], p.get("os", "")) for p in tailscale().get("peers", [])}
    out = []
    for ip, c in sorted(_clients.items(), key=lambda kv: -kv[1]["at"]):
        name, os_ = names.get(ip, (ip[4:] + " (through your account)" if ip.startswith("via:") else "This PC" if ip.startswith("127.") else ip, ""))
        out.append({"name": name, "os": os_, "at": int(c["at"]), "what": c["what"]})
    return out[:4]


def secrets_equal(a, b):
    import hmac
    return bool(a and b) and hmac.compare_digest(str(a), str(b))


class _Handler(http.server.BaseHTTPRequestHandler):
    server_version = "VaultHubStorage"
    sys_version = ""
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def _json(self, data, code=200):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _gate(self):
        addr = ipaddress.ip_address(self.client_address[0])
        # (3.23.0) Loopback too: requests that came through your account arrive from this PC's hidden page
        # (stlink.Outbound). They still need your sign-in, checked just below, like every other one.
        if not (addr in TAILNET or addr.is_loopback):
            self._json({"ok": False, "error": "no"}, 403)
            return False
        if not _allowed(self.headers.get("X-VaultHub-Token") or ""):
            self._json({"ok": False, "error": "not_you"}, 403)
            return False
        path, q = self._query()
        if path != "/s/hello":
            via = self.headers.get("X-VaultHub-Via") if addr.is_loopback and not TEST else ""
            _seen("via:" + urllib.parse.unquote(via)[:40] if via else self.client_address[0], self.command, path, q)
        return True

    def _query(self):
        url = urllib.parse.urlsplit(self.path)
        return url.path, {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}

    def do_GET(self):
        path, q = self._query()
        if path == "/s/hello":  # (tells VaultHub PCs that a storage server is here; nothing else)
            return self._json({"ok": True, "vaulthub": "storage"})
        if not self._gate():
            return
        root = SERVER.root
        try:
            if path == "/s/info":
                return self._json({"ok": True, **HEALTH.snapshot(root)})
            if path == "/s/pc":
                return self._json({"ok": True, "pc": pc_get()})
            if path == "/s/links":  # (3.23.0) the PCs allowed in through your account
                return self._json({"ok": True, "links": links()})
            if path == "/s/list":
                return self._json({"ok": True, **_list(root, q.get("p", ""))})
            if path == "/s/file":
                return self._send_file(_safe(root, q.get("p", "")))
            if path == "/s/thumb":  # (3.17.0) a small picture of a photo or video, made here and kept
                body = thumb(_safe(root, q.get("p", "")))
                if not body:
                    return self._json({"ok": False}, 404)
                self.send_response(200)
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                return self.wfile.write(body)
        except Error as e:
            return self._json({"ok": False, "error": str(e)})
        self._json({"ok": False, "error": "no"}, 404)

    def _send_file(self, path):
        if not os.path.isfile(path):
            return self._json({"ok": False, "error": "That file isn't there any more."}, 404)
        size = os.path.getsize(path)
        start, end = 0, size - 1
        m = re.match(r"bytes=(\d+)-(\d*)$", self.headers.get("Range") or "")
        if m and int(m.group(1)) < size:
            start = int(m.group(1))
            if m.group(2) and int(m.group(2)) >= start:  # (3.24.1) just the part asked for: videos on a Mac need that
                end = min(end, int(m.group(2)))
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        left = end - start + 1
        with open(path, "rb") as f:
            f.seek(start)
            try:
                while left > 0 and (chunk := f.read(min(CHUNK, left))):
                    self.wfile.write(chunk)
                    left -= len(chunk)
                    HEALTH.count(len(chunk))
            except (BrokenPipeError, ConnectionResetError):
                self.close_connection = True  # (a video player that jumped somewhere else)

    def do_PUT(self):
        path, q = self._query()
        if path in ("/s/gs-file", "/s/gs-import"):  # (3.17.0) game servers on this PC, run from your main PC
            if not self._gate():
                return None
            return self._gs_put(path, q)
        if path != "/s/file" or not self._gate():
            return None if path == "/s/file" else self._json({"ok": False}, 404)
        length = int(self.headers.get("Content-Length") or 0)
        try:
            target = _safe(SERVER.root, q.get("p", ""))
            if q.get("mk") == "1" and target != os.path.normpath(SERVER.root):  # (3.23.0) a dropped folder: make its folders
                os.makedirs(os.path.dirname(target), exist_ok=True)
            if not os.path.isdir(os.path.dirname(target)):
                raise Error("That folder isn't there any more.")
            if shutil.disk_usage(os.path.dirname(target)).free < length + 200 * 1024 * 1024:
                raise Error("The storage is full.")
        except (Error, OSError) as e:
            self.close_connection = True
            return self._json({"ok": False, "error": str(e) if isinstance(e, Error) else "Couldn't save it."})
        target = _free_name(target)
        part = f"{target}.{threading.get_ident()}.vhpart"
        left = length
        try:
            with open(part, "wb") as f:
                while left > 0:
                    chunk = self.rfile.read(min(CHUNK, left))
                    if not chunk:
                        break
                    f.write(chunk)
                    left -= len(chunk)
                    HEALTH.count(len(chunk))
            if left:
                raise OSError("cut off")
            if q.get("mtime"):
                try:
                    t = float(q["mtime"])
                    os.utime(part, (t, t))
                except (ValueError, OSError):
                    pass
            target = _free_name(target)  # (3.24.1) another upload may have taken the name meanwhile
            os.replace(part, target)
        except OSError:
            try:
                os.remove(part)
            except OSError:
                pass
            self.close_connection = True
            return self._json({"ok": False, "error": "The upload stopped. Try again."})
        _kinds_cache["at"] = 0
        event("up", os.path.basename(target) + " was put on the server")
        self._json({"ok": True, "name": os.path.basename(target)})

    def _gs_put(self, path, q):
        length = int(self.headers.get("Content-Length") or 0)
        try:
            if path == "/s/gs-file":
                name = urllib.parse.unquote(self.headers.get("X-File-Name") or "")
                return self._json({"ok": True, "title": gs_add_file(q.get("kind", ""), q.get("id", ""), name, self.rfile, length)})
            gs_import_file(q.get("p", ""), self.rfile, length, q.get("mtime"))
            return self._json({"ok": True})
        except Error as e:
            self.close_connection = True
            return self._json({"ok": False, "error": str(e)})
        except OSError:
            self.close_connection = True
            return self._json({"ok": False, "error": "Couldn't save that file on the server PC."})

    def do_POST(self):
        path, _ = self._query()
        if path == "/s/gs" and self._gate():
            try:
                data = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 4 * 1024 * 1024)) or b"{}")
                return self._json({"ok": True, **gs_here(str(data.get("action") or ""), data.get("data") or {})})
            except Error as e:
                return self._json({"ok": False, "error": str(e)})
            except (TypeError, ValueError):
                return self._json({"ok": False, "error": "Something about that wasn't right. Try again."})
        if path == "/s/gs":
            return None
        if path != "/s/do" or not self._gate():
            return None if path == "/s/do" else self._json({"ok": False}, 404)
        try:
            data = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 65536)) or b"{}")
            self._json({"ok": True, **_do(SERVER.root, data)})
        except Error as e:
            self._json({"ok": False, "error": str(e)})
        except (ValueError, OSError):
            self._json({"ok": False, "error": "That didn't work. Try again."})


# ---- (3.17.0) game servers on the server PC: the main PC's Servers page runs them through here

GS_HERE_ACTIONS = {"list", "versions", "create", "retry", "delete", "playit-setup", "import-done"}


# ---- (3.19.0) "See its screen": the main PC opens this PC in Remote

on_remote_on = None  # main.py: starts this PC's Remote sender after "let my other PCs control this one" turns on


def remote_for_main(data):
    """(on the server PC) Turns on Remote here when asked, and says yes for the main PC the first time it
    knocks. Only reached through the gate (Tailscale + your own account), so it's you asking. The yes
    only goes to the exact PC and key that asked through here."""
    import remote
    info = remote.info()
    if data.get("on") and not info["host"]:
        remote.set_options({"host": True})
        if on_remote_on:
            threading.Thread(target=on_remote_on, daemon=True).start()
        event("power", "Remote turned on from your main PC")
        info = remote.info()
    allowed = False
    device, key = str(data.get("allow") or "")[:40], str(data.get("key") or "")[:400]
    if device and key:
        allowed = remote.allowed(key)
        a = remote._state["asking"]
        if not allowed and a and a["device"] == device and a["key"] == key:
            allowed = remote.answer(a["id"], True)
    return {"device": info["device"], "host": info["host"], "name": info["name"], "busy": bool(info["session"]), "allowed": allowed}


def here(what, data):
    """(on the server PC itself) Its own Storage screen: the same things the main PC sees, without the network."""
    if not SERVER.settings()["on"]:
        raise Error("This PC isn't the server.")
    root = SERVER.root or SERVER.settings()["root"]
    if what == "info":
        return {**HEALTH.snapshot(root), "clients": clients()}
    if what == "pc":
        return {"pc": pc_get()}
    if what == "do" and data.get("what") in ("pc-set", "pc-do", "power"):
        return _do(root, {**data, "_here": True})
    if what == "open-folder":
        if sys.platform in ("win32", "darwin") and os.path.isdir(root):
            import windows
            windows.open_path(root)
        return {}
    raise Error("That didn't work.")


def _gs_error(e):
    return Error(str(e) or "That didn't work on the server PC.")


def gs_here(action, data):
    """(on the server PC) One Servers-page action, asked for by your main PC."""
    import gameservers
    gs = gameservers.servers()
    sid = str(data.get("id") or "")
    try:
        if action == "list":
            return {"servers": gs.list(), "lan": gameservers.lan_ip(), "playit": gameservers.PLAYIT.status(), "pc": pc_name()}
        if action == "versions":
            return {"versions": gameservers.versions_for(data.get("kind"))}
        if action == "create":
            if windows.APP["name"] != "VaultServer":  # (this PC became a server before VaultServer, and hasn't moved over)
                raise Error("Get VaultServer on the server PC first. It's in Apps, in VaultHub there.")
            return {"server": gs.create(data)}
        if action == "retry":
            gs.retry_setup(sid)
            return {}
        if action == "delete":
            gs.delete(sid)
            return {}
        if action == "playit-setup":  # (playit runs here; 3.20.1: the main PC opens the approve page, quiet=True here)
            return {"playit": gameservers.PLAYIT.start_claim(open_link=not data.get("quiet"))}
        if action == "import-done":
            return {"server": gs_import_done(sid, data.get("name"))}
        if action in gameservers.MANAGER_ACTIONS:
            out = gameservers.do_action(gs, action, sid, data)
            if action in ("start", "stop"):
                event("game", f"{gs.get(sid).conf.get('name') or 'A server'} {'started' if action == 'start' else 'stopped'}")
            return out
    except gameservers.Error as e:
        raise _gs_error(e) from None
    raise Error("The server PC can't do that yet. Update it.")


def gs_add_file(kind, sid, name, stream, length):
    import gameservers
    try:
        s = gameservers.servers().get(sid)
        add = {"pack": s.add_pack_file, "world": s.add_world_file}.get(kind, s.add_mod_file)
        return add(name, stream, length)
    except gameservers.Error as e:
        raise _gs_error(e) from None


def _incoming(sid):
    import gameservers
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,80}", sid or "") or sid.startswith("."):
        raise Error("That server's name isn't right.")
    return os.path.join(gameservers.ROOT, "_incoming-" + sid)


def gs_import_file(rel, stream, length, mtime=None):
    """(on the server PC) One file of a server being moved here. They wait in Servers/_incoming-<id> until all are in."""
    sid, _, rest = str(rel or "").replace("\\", "/").partition("/")
    path = _safe(_incoming(sid), rest)
    if shutil.disk_usage(os.path.dirname(_incoming(sid))).free < length + 500 * 1024 * 1024:
        raise Error("The server PC is full.")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    left = length
    with open(path + ".vhpart", "wb") as f:
        while left > 0:
            chunk = stream.read(min(CHUNK, left))
            if not chunk:
                break
            f.write(chunk)
            left -= len(chunk)
            HEALTH.count(len(chunk))
    if left:
        os.remove(path + ".vhpart")
        raise Error("The move stopped. Try again.")
    if mtime:
        try:
            os.utime(path + ".vhpart", (float(mtime), float(mtime)))
        except (ValueError, OSError):
            pass
    os.replace(path + ".vhpart", path)


def gs_import_done(sid, name=None):
    """(on the server PC) Every file is in: the server joins this PC's list."""
    import gameservers
    gs = gameservers.servers()
    src = _incoming(sid)
    if not os.path.isfile(os.path.join(src, "server.json")):
        raise Error("The move didn't finish. Try again.")
    dest = os.path.join(gameservers.ROOT, sid)
    if os.path.exists(dest) or sid in gs.servers:
        dest = os.path.join(gameservers.ROOT, f"{sid}-{int(time.time())}")
    with open(os.path.join(src, "server.json"), encoding="utf-8") as f:
        conf = json.load(f)
    for k in ("packPort", "address"):  # (3.20.1: the playit addresses are kept and moved over to this PC's playit, see Playit.adopt)
        conf.pop(k, None)
    with open(os.path.join(src, "server.json"), "w", encoding="utf-8") as f:
        json.dump(conf, f, indent=1)
    os.replace(src, dest)
    s = gameservers._make(dest)
    with gs.lock:
        gs.servers[s.id] = s
    return s.summary()


# ---- (3.17.0) previews: small pictures of photos and videos, made on the server and kept for next time

THUMBS = os.path.join(settings.DATA_DIR, "storage-thumbs")
THUMB_SIZE = 480
_thumb_slots = threading.Semaphore(2)  # (a server PC: two at a time is plenty)


def _ffmpeg():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return shutil.which("ffmpeg")


def _photo_thumb(path):
    from PIL import Image, ImageOps
    with Image.open(path) as im:
        im.draft("RGB", (THUMB_SIZE * 2, THUMB_SIZE * 2))  # (big JPEGs load much faster this way)
        im = ImageOps.exif_transpose(im)
        im.thumbnail((THUMB_SIZE, THUMB_SIZE))
        if im.mode != "RGB":
            im = im.convert("RGB")
        out = io.BytesIO()
        im.save(out, "JPEG", quality=80)
        return out.getvalue()


def _video_thumb(path):
    exe = _ffmpeg()
    if not exe:
        return None
    for at in ("8", "0"):  # (a few seconds in skips black starts; a very short video gets its first frame)
        try:
            r = subprocess.run([exe, "-hide_banner", "-loglevel", "error", "-ss", at, "-i", path, "-frames:v", "1",
                                "-vf", f"scale='min({THUMB_SIZE},iw)':-2", "-q:v", "5", "-f", "image2", "-c:v", "mjpeg", "pipe:1"],
                               capture_output=True, timeout=30, creationflags=NO_WINDOW)
        except (OSError, subprocess.TimeoutExpired):
            return None
        if r.stdout:
            return r.stdout
    return None


def thumb(path):
    if not os.path.isfile(path):
        return None
    kind = kind_of(path)
    if kind not in ("video", "photo") or os.path.splitext(path)[1].lower() in (".heic", ".heif", ".raw", ".dng"):
        return None
    st = os.stat(path)
    key = hashlib.sha1(f"{os.path.normcase(path)}|{st.st_size}|{int(st.st_mtime)}".encode()).hexdigest()
    cached = os.path.join(THUMBS, key + ".jpg")
    try:
        with open(cached, "rb") as f:
            return f.read()
    except OSError:
        pass
    with _thumb_slots:
        try:
            body = _photo_thumb(path) if kind == "photo" else _video_thumb(path)
        except Exception:
            body = None
    if body:
        try:
            os.makedirs(THUMBS, exist_ok=True)
            with open(cached + ".part", "wb") as f:
                f.write(body)
            os.replace(cached + ".part", cached)
        except OSError:
            pass
    return body


def _list(root, rel):
    folder = _safe(root, rel)
    if not os.path.isdir(folder):
        raise Error("That folder isn't there any more.")
    items = []
    with os.scandir(folder) as it:
        for e in it:
            if e.name in (TRASH,) or e.name.endswith(".vhpart") or e.name.lower() in ("desktop.ini", "thumbs.db"):
                continue
            try:
                st = e.stat()
                is_dir = e.is_dir()
            except OSError:
                continue
            item = {"name": e.name, "dir": is_dir, "size": 0 if is_dir else st.st_size, "mtime": int(st.st_mtime),
                    "kind": "folder" if is_dir else kind_of(e.name)}
            if is_dir:
                try:
                    item["count"] = sum(1 for _ in os.scandir(e.path))
                except OSError:
                    item["count"] = 0
            items.append(item)
    items.sort(key=lambda i: (not i["dir"], -i["mtime"] if not i["dir"] else 0, i["name"].lower()))
    return {"path": str(rel or "").strip("/"), "items": items}


def links():
    """(3.23.0) The PCs that may open this storage through your account (remote.json, "stAllowed")."""
    import remote
    return remote.st_links()


def _do(root, data):
    what = data.get("what")
    if what == "forget-link":  # (3.23.0) take a PC off "allowed in through your account"
        import remote
        remote.st_forget(str(data.get("key") or ""))
        return {"links": links()}
    if what == "mkdir":
        path = _free_name(_safe(root, f"{data.get('p', '')}/{_clean(data.get('name'))}"))
        os.makedirs(path)
        return {"name": os.path.basename(path)}
    if what == "rename":
        src = _safe(root, data.get("p"))
        if src == os.path.normpath(root) or not os.path.exists(src):
            raise Error("That isn't there any more.")
        dst = os.path.join(os.path.dirname(src), _clean(data.get("name")))
        _safe(root, os.path.relpath(dst, root))
        if os.path.exists(dst) and os.path.normcase(dst) != os.path.normcase(src):  # (3.24.1: "clip" to "Clip" is fine)
            raise Error("Something with that name is already there.")
        os.rename(src, dst)
        return {}
    if what == "delete":  # into the server's trash, emptied after 30 days
        src = _safe(root, data.get("p"))
        if src == os.path.normpath(root) or not os.path.exists(src):
            raise Error("That isn't there any more.")
        trash = os.path.join(root, TRASH)
        os.makedirs(trash, exist_ok=True)
        if sys.platform == "win32":
            ctypes.windll.kernel32.SetFileAttributesW(trash, 0x2)  # hidden
        there = _free_name(os.path.join(trash, os.path.basename(src)))
        # (3.24.1) When it was deleted is kept here. The file's own date was used before, so a file older than
        # 30 days was gone for good within a minute of deleting it.
        with _lock:
            _save(binWhen={**(_load().get("binWhen") or {}), os.path.basename(there): int(time.time())})
        shutil.move(src, there)
        _kinds_cache["at"] = 0
        event("files", f"Deleted {os.path.basename(src)}")
        return {}
    if what == "pc-set":
        return {"pc": pc_set(data.get("pc") or {})}
    if what == "remote" and not data.get("_here"):
        return remote_for_main(data)
    if what == "pc-do":
        pc_action(data.get("how"))
        return {}
    if what == "power":
        how = data.get("how")
        if how not in ("restart", "shutdown") or sys.platform != "win32":
            raise Error("That didn't work.")
        where = f"from {windows.APP['name']} on this PC" if data.get("_here") else "asked from your other PC"
        event("power", ("Restart" if how == "restart" else "Shut down") + f" ({where})")
        subprocess.Popen(["shutdown", "/r" if how == "restart" else "/s", "/t", "45" if before_power else "15", "/c",
                          f"{windows.APP['name']}: {where}"], creationflags=NO_WINDOW)
        if before_power:
            threading.Thread(target=before_power, daemon=True).start()
        return {}
    raise Error("That didn't work.")


def _clean(name):
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", str(name or "")).strip().rstrip(".")[:120]
    if not name or name in (".", "..", TRASH) or name.upper() in ("CON", "PRN", "AUX", "NUL"):
        raise Error("Pick another name.")
    return name


class _Threaded(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = False


class Server:
    """This PC as your storage server: started with the app when it's on (see storage.json)."""

    def __init__(self):
        self.httpd = None
        self.local = None  # (3.23.0) the same server on 127.0.0.1, for requests through your account
        self.ip = ""
        self.root = ""
        self.error = ""
        self.thread = None
        self.watch = None

    def settings(self):
        data = _load()
        return {"on": bool(data.get("server")), "root": data.get("root") or ""}

    def default_root(self):
        """A folder on the biggest drive, for the first time."""
        best, room = os.path.join(os.path.expanduser("~"), "VaultHub Storage"), -1
        if sys.platform == "win32":
            mask = ctypes.windll.kernel32.GetLogicalDrives()
            for i, c in enumerate(string.ascii_uppercase):
                d = f"{c}:\\"
                if mask >> i & 1 and ctypes.windll.kernel32.GetDriveTypeW(d) == 3:
                    try:
                        free = shutil.disk_usage(d).free
                    except OSError:
                        continue
                    if free > room:
                        best, room = (os.path.join(d, "VaultHub Storage") if c != "C" else best), free
        return best

    def turn_on(self, root):
        if not is_owner():
            raise Error("Only the owner account can do this.")
        root = os.path.abspath(root or self.default_root())
        os.makedirs(root, exist_ok=True)
        _save(server=True, root=root)
        self.start()
        return self.status()

    def turn_off(self):
        _save(server=False)
        self.stop()
        return self.status()

    def start(self):
        """Starts (or keeps) the server on this PC's Tailscale address, and keeps it there if that changes."""
        cfg = self.settings()
        if not cfg["on"]:
            return
        self.root = cfg["root"]
        HEALTH.start()
        try:  # (3.20.0) Windows gets the saved power settings every time, not only when one is changed
            saved = _load().get("pc")  # (never changed: only the sleep part, so your own plan and screen time stay)
            _apply_power({**PC_DEFAULTS, **(saved or {})}, only_sleep=not saved)
        except Exception:  # noqa: BLE001
            pass
        if not self.watch:
            self.watch = threading.Thread(target=self._watch, daemon=True)
            self.watch.start()
            event("power", "Server started")
            threading.Timer(45, _autostart_game_servers).start()
        self._bind()

    def port(self):
        return int(os.environ.get("VH_STORAGE_PORT") or PORT)

    def _bind(self):
        # (3.23.0) Always on 127.0.0.1 too: your other PCs reach it through your account (stlink), with no
        # Tailscale needed. On the Tailscale address as well when Tailscale is there.
        if not self.local:
            try:
                self.local = _Threaded(("127.0.0.1", self.port()), _Handler)
                threading.Thread(target=self.local.serve_forever, daemon=True).start()
            except OSError:
                self.local = None
                self.error = "port"
                return
        ip = "" if TEST else tailscale(fresh=True)["ip"]
        if self.httpd and ip == self.ip:
            self.error = ""
            return
        self._stop_ts()
        self.error = ""
        if not ip:
            return
        try:
            self.httpd = _Threaded((ip, self.port()), _Handler)
        except OSError:
            self.httpd = None
            return
        self.ip = ip
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def _watch(self):
        while True:
            time.sleep(30)
            if self.settings()["on"]:
                try:
                    self._bind()
                    _keep_awake({**PC_DEFAULTS, **(_load().get("pc") or {})}["sleep"] == "never")  # (back on after a Sleep now)
                    _empty_trash(self.root)
                    if _weekly_restart_due() and sys.platform == "win32":
                        _save(lastWeekly=time.time())
                        event("power", "Weekly restart")
                        subprocess.Popen(["shutdown", "/r", "/t", "60", "/c", f"{windows.APP['name']}: the weekly restart"], creationflags=NO_WINDOW)
                        if before_power:
                            before_power()
                except Exception:
                    pass

    def _stop_ts(self):
        if self.httpd:
            try:
                self.httpd.shutdown()
                self.httpd.server_close()
            except OSError:
                pass
        self.httpd, self.ip = None, ""

    def stop(self, keep_awake=False):
        self._stop_ts()
        if self.local:
            try:
                self.local.shutdown()
                self.local.server_close()
            except OSError:
                pass
        self.local = None
        if not keep_awake:
            _keep_awake(False)

    def status(self):
        cfg = self.settings()
        return {"on": cfg["on"], "root": cfg["root"], "running": bool(self.local or self.httpd), "ip": self.ip, "error": self.error,
                "name": pc_name(), "suggest": self.default_root() if not cfg["root"] else ""}


SERVER = Server()


_awake = {"on": False, "thread": None, "wake": threading.Event()}


def _keep_awake(on):
    """Keeps Windows from sleeping while the server is on and Sleep is Never. Windows ties this to the thread that
    asks, and forgets it when that thread ends (before 3.20.0 a short-lived thread asked, so the PC still slept),
    so one thread that lives as long as VaultHub holds it, and asks again every minute."""
    if sys.platform != "win32":
        return
    _awake["on"] = bool(on)
    if not _awake["thread"]:
        _awake["thread"] = threading.Thread(target=_awake_loop, daemon=True)
        _awake["thread"].start()
    _awake["wake"].set()


def _awake_loop():
    while True:
        _awake["wake"].clear()
        try:
            ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | (0x1 if _awake["on"] else 0))
        except Exception:  # noqa: BLE001
            pass
        _awake["wake"].wait(60)


def _empty_trash(root):
    trash = os.path.join(root, TRASH)
    if not os.path.isdir(trash):
        return
    with _lock:
        was = _load().get("binWhen") or {}
        with os.scandir(trash) as it:
            entries = list(it)
        when = {e.name: was.get(e.name) or int(time.time()) for e in entries}  # (from before 3.24.1: counted from now)
        if when != was:
            _save(binWhen=when)
    for e in entries:
        try:
            if time.time() - when[e.name] > 30 * 86400:
                shutil.rmtree(e.path) if e.is_dir() else os.remove(e.path)
        except OSError:
            pass


# ---- the client (on your main PC)

_found = {"at": 0, "list": []}
stlink.DOOR.on_change = lambda: _found.update(at=0)


def _probe(ip, port=PORT):
    try:
        with urllib.request.urlopen(urllib.request.Request(f"http://{ip}:{port}/s/hello"), timeout=2.5) as r:
            return json.loads(r.read()).get("vaulthub") == "storage"
    except (OSError, ValueError):
        return False


def _vaultserver_here():
    import vaultserver
    return vaultserver.shares_files()


def on_this_pc():
    """Is the storage server that Storage shows this same PC (VaultServer runs here too)?"""
    found = servers()
    return bool(found and found[0].get("here"))


def servers(fresh=False):
    """Your storage servers: Tailscale devices that answer as one."""
    if not SERVER.settings()["on"] and _vaultserver_here():  # VaultServer on this same PC
        return [{"name": pc_name(), "ip": "127.0.0.1", "port": PORT, "direct": True, "here": True}]
    if not fresh and time.time() - _found["at"] < 20:
        return _found["list"]
    ts = tailscale(fresh)
    found = []
    if TEST:
        port = int(os.environ.get("VH_STORAGE_TARGET_PORT") or PORT)
        if _probe("127.0.0.1", port):
            found.append({"name": "Server PC", "ip": "127.0.0.1", "port": port, "direct": True})
    else:
        threads, hits = [], []
        for p in [p for p in ts["peers"] if p["online"]]:
            t = threading.Thread(target=lambda p=p: _probe(p["ip"]) and hits.append({**p, "port": PORT}))
            t.start()
            threads.append(t)
        for t in threads:
            t.join(3)
        found = sorted(hits, key=lambda p: p["name"].lower())
    if not found and stlink.DOOR.linked():  # (3.23.0) no Tailscale: through your account, PC to PC
        found = [stlink.DOOR.target()]
    if found:
        _save(last=found[0]["name"], lastVia=found[0].get("via") or "")
    _found.update(at=time.time(), list=found)
    return found


def _target(name=None):
    found = servers()
    if not found:
        found = servers(fresh=True)
    if not found:
        raise Error("offline")
    pick = next((s for s in found if s["name"] == name), found[0]) if name else found[0]
    return pick


def call(method, path, query=None, body=None, target=None, timeout=20):
    t = target or _target()
    url = f"http://{t['ip']}:{t['port']}{path}" + ("?" + urllib.parse.urlencode(query) if query else "")
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={"X-VaultHub-Token": token(), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        if e.code in (502, 504) and t.get("via") == "account":  # (3.23.0) the link to it dropped on the way
            _found["at"] = 0
            raise Error("offline") from None
        try:
            return json.loads(e.read() or b"{}")
        except ValueError:
            return {"ok": False, "error": "no"}
    except (OSError, ValueError):
        _found["at"] = 0
        raise Error("offline") from None


def get_thumb(rel):
    """(3.17.0) The small picture of a file on the server, for the Files grid."""
    t = _target()
    req = urllib.request.Request(f"http://{t['ip']}:{t['port']}/s/thumb?" + urllib.parse.urlencode({"p": rel}),
                                 headers={"X-VaultHub-Token": token()})
    try:
        with urllib.request.urlopen(req, timeout=45) as r:
            return r.read() if r.headers.get_content_type() == "image/jpeg" else None
    except urllib.error.HTTPError:
        return None
    except OSError:
        raise Error("offline") from None


def open_file(rel, rng=""):
    """(3.17.0) A file on the server, read as it comes (for playing a video or showing a photo)."""
    t = _target()
    conn = http.client.HTTPConnection(t["ip"], t["port"], timeout=30)
    headers = {"X-VaultHub-Token": token()}
    if rng:
        headers["Range"] = rng
    try:
        conn.request("GET", "/s/file?" + urllib.parse.urlencode({"p": rel}), headers=headers)
        r = conn.getresponse()
    except OSError:
        conn.close()
        raise Error("offline") from None
    if r.status not in (200, 206):
        conn.close()
        raise Error("missing")
    return conn, r


def gs(action, data=None, timeout=60):
    """(main PC) A Servers-page action, done on the server PC."""
    res = call("POST", "/s/gs", body={"action": action, "data": data or {}}, timeout=timeout)
    if not res.get("ok"):
        raise Error(res.get("error") or "The server PC didn't answer. Try again.")
    res.pop("ok", None)
    return res


def _put(path, query, stream, length, name="", timeout=120):
    t = _target()
    conn = http.client.HTTPConnection(t["ip"], t["port"], timeout=timeout)
    try:
        conn.putrequest("PUT", path + "?" + urllib.parse.urlencode(query))
        conn.putheader("X-VaultHub-Token", token())
        conn.putheader("Content-Length", str(length))
        if name:
            conn.putheader("X-File-Name", urllib.parse.quote(name))
        conn.endheaders()
        left = length
        while left > 0:
            chunk = stream.read(min(CHUNK, left))
            if not chunk:
                break
            conn.send(chunk)
            left -= len(chunk)
        res = json.loads(conn.getresponse().read() or b"{}")
    except (OSError, ValueError):
        _found["at"] = 0
        raise Error("The server PC stopped answering. Try again.") from None
    finally:
        conn.close()
    if not res.get("ok"):
        raise Error(res.get("error") or "That didn't work on the server PC.")
    return res


def gs_file(kind, sid, name, stream, length):
    """(main PC) A mod, resource pack or world file for a server on the server PC."""
    return _put("/s/gs-file", {"kind": kind, "id": sid}, stream, length, name).get("title")


MOVES = {}  # server id -> {"done", "total", "state": going/done/error, "error", "newId"}


def gs_move(sid):
    """(main PC) Moves one of this PC's game servers to the server PC: copies every file, then the server PC takes it.
    This PC keeps its copy in Servers/_moved-<id> (out of the list), just in case."""
    import gameservers
    gs_list = gameservers.servers()
    s = gs_list.get(sid)
    if s.proc or s.state in ("running", "starting", "stopping", "setup"):
        raise Error("Stop the server first.")
    if (MOVES.get(sid) or {}).get("state") == "going":
        return MOVES[sid]
    _target()  # (the server PC has to be there)
    files = []
    for top, dirs, names in os.walk(s.folder):
        for n in names:
            full = os.path.join(top, n)
            try:
                files.append((full, os.path.getsize(full)))
            except OSError:
                pass
    job = MOVES[sid] = {"done": 0, "total": sum(sz for _, sz in files) or 1, "state": "going", "error": "", "newId": ""}

    def run():
        try:
            for full, size in files:
                rel = os.path.relpath(full, s.folder).replace(os.sep, "/")
                with open(full, "rb") as f:
                    _put("/s/gs-import", {"p": f"{s.id}/{rel}", "mtime": int(os.path.getmtime(full))}, f, size, timeout=300)
                job["done"] += size
            moved = gs("import-done", {"id": s.id}).get("server") or {}
            with gs_list.lock:
                gs_list.servers.pop(s.id, None)
            os.replace(s.folder, os.path.join(gameservers.ROOT, f"_moved-{s.id}-{int(time.time())}"))
            job.update(state="done", newId=moved.get("id", ""))
        except (Error, OSError) as e:
            job.update(state="error", error=str(e) if isinstance(e, Error) else "Couldn't read a file of the server. Try again.")

    threading.Thread(target=run, daemon=True).start()
    return job


# ---- (3.17.0) on your main PC: remember how to wake the server PC, and tell you when something's wrong with it

ALERT_DEFAULTS = {"hot": True, "drive": True, "offline": True, "full": False}


def remember_info(info):
    if info.get("ok") is not False and info.get("mac"):
        if _load().get("wakeMac") != info["mac"]:
            _save(wakeMac=info["mac"], wakeName=info.get("name") or "")
    return info


def wake():
    """Wake-on-LAN: the 'magic packet' to the server PC's network card, sent around your home network."""
    import socket
    mac = _load().get("wakeMac") or ""
    if len(mac) != 12:
        raise Error("VaultHub hasn't seen the server PC's network card yet. Open Storage once while it's on.")
    packet = b"\xff" * 6 + bytes.fromhex(mac) * 16
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for port in (9, 7):
            sock.sendto(packet, ("255.255.255.255", port))
    return True


def alerts_get():
    return {**ALERT_DEFAULTS, **(_load().get("alerts") or {})}


def alerts_set(changes):
    cur = alerts_get()
    for k in ALERT_DEFAULTS:
        if k in changes:
            cur[k] = bool(changes[k])
    _save(alerts=cur)
    return cur


def watch_alerts(toast):
    """Every minute, while you're the owner and have a storage server: a Windows notification when it gets hot,
    a drive has trouble, it's almost full, or it's been gone for 10 minutes. Each one once, until it's fine again."""
    time.sleep(90)
    told, gone_since = set(), 0

    def tell(key, on, title, text):
        if on and key not in told:
            told.add(key)
            toast(title, text, key="storage")
        elif not on:
            told.discard(key)

    while True:
        try:
            if is_owner() and not SERVER.settings()["on"] and _load().get("last"):
                a = alerts_get()
                try:
                    found = servers()
                    info = call("GET", "/s/info", target=found[0], timeout=10) if found else {"ok": False}
                except Error:
                    info = {"ok": False}
                gone = info.get("ok") is False or not info.get("name")
                if gone and (_load().get("lastVia") == "account" or not (TEST or tailscale()["running"])):
                    # (3.24.1) Through your account it's only connected while Storage is in use, and with Tailscale off
                    # on this PC nothing is seen: neither says that the server PC is off.
                    gone_since = 0
                elif gone:
                    gone_since = gone_since or time.time()
                    tell("offline", a["offline"] and time.time() - gone_since > 600, "Your server PC is offline",
                         "VaultHub can't reach your storage server. It may be off, asleep or without internet.")
                else:
                    gone_since = 0
                    tell("offline", False, "", "")
                    temp = (info.get("temp") or [[0, None]])[-1][1]
                    tell("hot", a["hot"] and temp is not None and temp > 80, "Your server PC is hot",
                         f"It's at {round(temp or 0)}°C. Check its fans and dust.")
                    bad = [d for d in info.get("disks") or [] if d.get("health") and d["health"] != "Healthy"]
                    tell("drive", a["drive"] and bool(bad), "A drive on your server PC has trouble",
                         f"{bad[0]['name']}: {bad[0]['health']}. Copy what matters somewhere else soon." if bad else "")
                    space = info.get("space") or {}
                    tell("full", a["full"] and space.get("free") is not None and space["free"] < 20e9, "Your storage is almost full",
                         "Less than 20 GB is left on your server PC.")
        except Exception:  # noqa: BLE001 (never stop watching)
            pass
        time.sleep(60)


# ---- uploads and downloads, with progress for the page

class Transfers:
    def __init__(self):
        self.jobs = []
        self.lock = threading.Lock()
        self.ids = 0

    def _new(self, kind, name, total):
        with self.lock:
            self.ids += 1
            job = {"id": self.ids, "kind": kind, "name": name, "done": 0, "total": total, "speed": 0, "state": "going",
                   "error": "", "path": "", "started": time.time(), "cancel": False}
            self.jobs.append(job)
            self.jobs = self.jobs[-30:]
            return job

    def list(self):
        """The transfers going now, and the ones that ended in the last 15 seconds (failed ones stay a minute)."""
        now = time.time()
        with self.lock:
            for j in self.jobs:
                if j["state"] != "going" and not j.get("ended"):
                    j["ended"] = now
            keep = [j for j in self.jobs if j["state"] == "going" or now - j["ended"] < (60 if j["state"] == "failed" else 15)]
            return [{k: v for k, v in j.items() if k not in ("cancel", "ended")} for j in keep]

    def cancel(self, job_id):
        for j in self.jobs:
            if j["id"] == job_id:
                j["cancel"] = True

    def clear(self):
        with self.lock:
            self.jobs = [j for j in self.jobs if j["state"] == "going"]

    def _tick(self, job, n):
        with self.lock:  # (3.24.2: a folder comes with a few files at once)
            job["done"] += n
        took = max(0.5, time.time() - job["started"])
        job["speed"] = round(job["done"] / took)
        if job["cancel"]:
            raise Error("cancelled")

    def upload_stream(self, folder, name, stream, length, mtime=None, make=False):
        """Sends a file to the server as it comes in (from a page drop or a file on this PC).
        make: (3.23.0) it's in a dropped folder, so the server makes the folders it needs."""
        job = self._new("up", name, length)
        try:  # (3.24.1: with no server the transfer hung around forever, and the files after it weren't sent)
            t = _target()
        except Error:
            job["state"], job["error"] = "failed", "Can't reach your server right now."
            return job
        query = {"p": f"{folder}/{name}".strip("/")}
        if mtime:
            query["mtime"] = str(mtime)
        if make:
            query["mk"] = "1"
        conn = http.client.HTTPConnection(t["ip"], t["port"], timeout=600 if t.get("via") == "account" else 60)
        try:
            conn.putrequest("PUT", "/s/file?" + urllib.parse.urlencode(query))
            conn.putheader("X-VaultHub-Token", token())
            conn.putheader("Content-Length", str(length))
            conn.endheaders()
            left = length
            while left > 0:
                chunk = stream.read(min(CHUNK, left))
                if not chunk:
                    raise OSError("cut off")
                try:
                    conn.send(chunk)
                except OSError:  # (3.24.1) it said no halfway (the storage is full, say): show what it said
                    try:
                        said = json.loads(conn.getresponse().read() or b"{}").get("error")
                    except (OSError, ValueError, AttributeError, http.client.HTTPException):
                        said = ""
                    raise Error(said) if said else OSError("cut off") from None
                left -= len(chunk)
                self._tick(job, len(chunk))
            res = json.loads(conn.getresponse().read() or b"{}")
            if not res.get("ok"):
                raise Error(res.get("error") or "The upload stopped.")
            job["state"], job["name"] = "done", res.get("name") or name
        except Error as e:
            job["state"], job["error"] = ("cancelled", "") if str(e) == "cancelled" else ("failed", str(e))
        except (OSError, ValueError, http.client.HTTPException):
            job["state"], job["error"] = "failed", "The connection to your server dropped."
        finally:
            conn.close()
        return job

    def upload_files(self, folder, paths):
        def go():
            for p in paths:
                try:
                    with open(p, "rb") as f:
                        self.upload_stream(folder, os.path.basename(p), f, os.path.getsize(p), os.path.getmtime(p))
                except OSError:
                    job = self._new("up", os.path.basename(p), 0)
                    job["state"], job["error"] = "failed", "Couldn't open this file."
        threading.Thread(target=go, daemon=True).start()

    def download(self, rel, size, folder):
        name = os.path.basename(rel.strip("/"))
        job = self._new("down", name, size)

        def go():
            try:
                job["path"] = self._get(_target(), rel, _free_name(os.path.join(folder, name)), job)
                job["state"] = "done"
            except Error as e:
                job["state"], job["error"] = self._why(e)
            except (OSError, ValueError):
                job["state"], job["error"] = "failed", "The connection to your server dropped."
        threading.Thread(target=go, daemon=True).start()
        return job

    @staticmethod
    def _why(e):
        text = str(e)
        return ("cancelled", "") if text == "cancelled" else ("failed", "Can't reach your server right now." if text in ("", "offline") else text)

    def _back(self, job):
        """(3.24.1) The connection dropped halfway: waits up to a minute and a half for the server to be back."""
        until = time.time() + 90
        while time.time() < until:
            if job["cancel"]:
                raise Error("cancelled")
            time.sleep(1.5)
            found = servers(fresh=True)
            if found:
                return found[0]
        raise OSError("gone")

    def _get(self, t, rel, target, job):
        """One file from the server into target (through a .vhpart file, so a half one is never left).
        (3.24.1) Checks that all of it came (a dropped connection used to look like the end of the file), and goes
        on where it was when the connection is back."""
        part = target + ".vhpart"
        got, total, stuck = 0, None, 0
        try:
            with open(part, "wb") as f:
                while total is None or got < total:
                    before = got
                    try:
                        headers = {"X-VaultHub-Token": token()}
                        if got:
                            headers["Range"] = f"bytes={got}-"
                        req = urllib.request.Request(f"http://{t['ip']}:{t['port']}/s/file?" + urllib.parse.urlencode({"p": rel}), headers=headers)
                        with urllib.request.urlopen(req, timeout=60) as r:
                            if r.headers.get_content_type() == "application/json":  # (files come as octet-stream: this is a "no")
                                raise Error("That file isn't there any more.")
                            size = int(r.headers.get("Content-Length") or 0) + (got if r.status == 206 else 0)
                            if got and (r.status != 206 or size != total):  # (the file changed: from the start)
                                with self.lock:
                                    job["done"] -= got
                                got = before = 0
                                if r.status == 206:
                                    raise OSError("changed")
                                f.seek(0)
                                f.truncate()
                            total = size
                            f.seek(got)
                            while chunk := r.read(CHUNK):
                                try:
                                    f.write(chunk)
                                except OSError:
                                    raise Error("Couldn't save it. Is the drive full?") from None
                                got += len(chunk)
                                self._tick(job, len(chunk))
                        if got < total:
                            raise OSError("cut off")
                    except urllib.error.HTTPError as e:
                        if e.code not in (502, 504):
                            raise Error("That file isn't there any more." if e.code == 404 else "Your server PC said no.") from None
                        t = self._back(job)
                    except (OSError, ValueError, http.client.HTTPException):
                        stuck = 0 if got > before else stuck + 1
                        if stuck > 5:
                            raise
                        t = self._back(job)
                f.truncate(got)
            os.replace(part, target)
            return target
        except BaseException:
            try:
                os.remove(part)
            except OSError:
                pass
            raise

    def download_folder(self, rel, dest):
        """(3.23.0) A whole folder from the server (a video project, say), with every folder in it, into dest."""
        rel = rel.strip("/")
        name = _clean(os.path.basename(rel) or "Storage")
        job = self._new("down", name, 0)

        def go():
            try:
                t = _target()
                files = []

                def walk(p, depth=0):
                    res = call("GET", "/s/list", {"p": p}, target=t, timeout=60)
                    if not res.get("ok"):
                        raise Error(res.get("error") or "offline")
                    for it in res.get("items") or []:
                        part = str(it.get("name") or "")
                        if part in ("", ".", "..") or "/" in part or "\\" in part:
                            continue
                        sub = f"{p}/{part}" if p else part
                        if it.get("dir"):
                            if depth < 30:
                                walk(sub, depth + 1)
                        else:
                            files.append((sub, int(it.get("size") or 0)))

                walk(rel)
                job["total"] = sum(size for _, size in files) or 1
                base = _free_name(os.path.join(dest, name))
                os.makedirs(base, exist_ok=True)
                # (3.24.2) A few at once: with many small files most of the time went to asking for the next one.
                left, wrong = iter(files), []

                def some():
                    while not wrong:
                        with self.lock:
                            sub = next(left, (None,))[0]
                        if sub is None:
                            return
                        inner = sub[len(rel) + 1:] if rel else sub
                        try:
                            local = os.path.join(base, *[_clean(x) for x in inner.split("/")])
                        except Error:  # (a name Windows can't have: left out)
                            continue
                        try:
                            os.makedirs(os.path.dirname(local), exist_ok=True)
                            self._get(t, sub, local, job)
                        except Exception as e:  # noqa: BLE001 (handed to the thread that started these)
                            wrong.append(e)

                crew = [threading.Thread(target=some, daemon=True) for _ in range(min(FILES_AT_ONCE, len(files)))]
                for w in crew:
                    w.start()
                for w in crew:
                    w.join()
                if wrong:
                    raise wrong[0]
                job["state"], job["path"] = "done", base
            except Error as e:
                job["state"], job["error"] = self._why(e)
            except (OSError, ValueError):
                job["state"], job["error"] = "failed", "The connection to your server dropped."
        threading.Thread(target=go, daemon=True).start()
        return job


TRANSFERS = Transfers()


def downloads_folder():
    return os.path.join(os.path.expanduser("~"), "Downloads")
