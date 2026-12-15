"""(3.17.0) Storage: an old PC as your own storage server (ui/storage.js).

The old PC runs VaultHub with "Use this PC as your storage server" on. It shares one folder (the storage)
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
import version

PORT = 47821
STATE_FILE = os.path.join(settings.DATA_DIR, "storage.json")
TRASH = ".vaulthub-trash"  # deleted files wait here on the server
CHUNK = 1024 * 1024
NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0
TAILNET = ipaddress.ip_network("100.64.0.0/10")
TEST = os.environ.get("VH_STORAGE_TEST") == "1"  # (for testing two app copies on one machine: no Tailscale)


class Error(Exception):
    pass


_lock = threading.Lock()


def _load():
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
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
    return (os.environ.get("COMPUTERNAME") or __import__("platform").node() or "This PC")[:60]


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
                if time.time() - self.temp_at > 60:
                    self.temp_at = time.time()
                    self.temp_now = self._temperature()
                if self.temp_now is not None:
                    self._add(self.temp, self.temp_now)
                prev = now
                _uptime_tick()
            except Exception:
                pass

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
        """Each drive's health from Windows (Healthy / Warning / Unhealthy), checked every 10 minutes."""
        if time.time() - self.disks_at < 600:
            return self.disks_health
        self.disks_at = time.time()
        out = self._ps("Get-PhysicalDisk | Select-Object FriendlyName,MediaType,HealthStatus,Size | ConvertTo-Json -Compress")
        try:
            rows = json.loads(out or "[]")
            rows = rows if isinstance(rows, list) else [rows]
            self.disks_health = {"list": [{"name": str(r.get("FriendlyName") or "Drive").strip(), "kind": str(r.get("MediaType") or ""),
                                           "health": str(r.get("HealthStatus") or ""), "size": int(r.get("Size") or 0)} for r in rows]}
        except (ValueError, TypeError, AttributeError):
            self.disks_health = {}
        return self.disks_health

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
                "root": root, "kinds": _kinds(root)}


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


_kinds_cache = {"at": 0, "value": None}
VIDEO = {".mp4", ".mkv", ".mov", ".avi", ".webm", ".m4v", ".flv", ".wmv", ".ts"}
PHOTO = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".heic", ".heif", ".bmp", ".raw", ".dng", ".tif", ".tiff"}
MUSIC = {".mp3", ".wav", ".flac", ".m4a", ".ogg", ".opus", ".aac"}


def kind_of(name):
    ext = os.path.splitext(name)[1].lower()
    return "video" if ext in VIDEO else "photo" if ext in PHOTO else "music" if ext in MUSIC else \
        "zip" if ext in (".zip", ".rar", ".7z") else "file"


def _kinds(root):
    """How much of the storage is videos, photos and the rest (counted at most every 10 minutes)."""
    if time.time() - _kinds_cache["at"] < 600 and _kinds_cache["value"] is not None:
        return _kinds_cache["value"]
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
    _kinds_cache.update(at=time.time(), value=sizes)
    return sizes


# ---- the server (on the old PC)

def _safe(root, rel):
    """The real path of a path inside the storage, or Error if it points outside it."""
    rel = str(rel or "").replace("\\", "/").strip("/")
    if any(part in ("..", TRASH) for part in rel.split("/")) or re.search(r'[<>:"|?*\x00-\x1f]', rel):
        raise Error("That name can't be used.")
    path = os.path.normpath(os.path.join(root, *[p for p in rel.split("/") if p]))
    base = os.path.normpath(root)
    if path != base and not path.startswith(base + os.sep):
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


def _allowed(tok):
    """Is this sign-in the owner account this server is signed in to?"""
    if not tok:
        return False
    key = hashlib.sha256(tok.encode()).hexdigest()
    if _verified.get(key, 0) > time.time():
        return True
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
    return False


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
        if not (addr in TAILNET or (TEST and addr.is_loopback)):
            self._json({"ok": False, "error": "no"}, 403)
            return False
        if not _allowed(self.headers.get("X-VaultHub-Token") or ""):
            self._json({"ok": False, "error": "not_you"}, 403)
            return False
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
        start = 0
        m = re.match(r"bytes=(\d+)-", self.headers.get("Range") or "")
        if m and int(m.group(1)) < size:
            start = int(m.group(1))
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{size - 1}/{size}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length", str(size - start))
        self.end_headers()
        with open(path, "rb") as f:
            f.seek(start)
            try:
                while chunk := f.read(CHUNK):
                    self.wfile.write(chunk)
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
            if not os.path.isdir(os.path.dirname(target)):
                raise Error("That folder isn't there any more.")
            if shutil.disk_usage(os.path.dirname(target)).free < length + 200 * 1024 * 1024:
                raise Error("The storage is full.")
        except (Error, OSError) as e:
            self.close_connection = True
            return self._json({"ok": False, "error": str(e) if isinstance(e, Error) else "Couldn't save it."})
        target = _free_name(target)
        part = target + ".vhpart"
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
            os.replace(part, target)
        except OSError:
            try:
                os.remove(part)
            except OSError:
                pass
            self.close_connection = True
            return self._json({"ok": False, "error": "The upload stopped. Try again."})
        _kinds_cache["at"] = 0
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
            return self._json({"ok": False, "error": "Couldn't save that file on the old PC."})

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


# ---- (3.17.0) game servers on the old PC: the main PC's Servers page runs them through here

GS_HERE_ACTIONS = {"list", "versions", "create", "retry", "delete", "playit-setup", "import-done"}


def _gs_error(e):
    return Error(str(e) or "That didn't work on the old PC.")


def gs_here(action, data):
    """(on the old PC) One Servers-page action, asked for by your main PC."""
    import gameservers
    gs = gameservers.servers()
    sid = str(data.get("id") or "")
    try:
        if action == "list":
            return {"servers": gs.list(), "lan": gameservers.lan_ip(), "playit": gameservers.PLAYIT.status(), "pc": pc_name()}
        if action == "versions":
            return {"versions": gameservers.versions_for(data.get("kind"))}
        if action == "create":
            return {"server": gs.create(data)}
        if action == "retry":
            gs.retry_setup(sid)
            return {}
        if action == "delete":
            gs.delete(sid)
            return {}
        if action == "playit-setup":  # (the approve page opens on the old PC itself: everything for its servers stays there)
            return {"playit": gameservers.PLAYIT.start_claim(open_link=not data.get("quiet"))}
        if action == "import-done":
            return {"server": gs_import_done(sid, data.get("name"))}
        if action in gameservers.MANAGER_ACTIONS:
            return gameservers.do_action(gs, action, sid, data)
    except gameservers.Error as e:
        raise _gs_error(e) from None
    raise Error("The old PC's VaultHub can't do that yet. Update it.")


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
    """(on the old PC) One file of a server being moved here. They wait in Servers/_incoming-<id> until all are in."""
    sid, _, rest = str(rel or "").replace("\\", "/").partition("/")
    path = _safe(_incoming(sid), rest)
    if shutil.disk_usage(os.path.dirname(_incoming(sid))).free < length + 500 * 1024 * 1024:
        raise Error("The old PC is full.")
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
    """(on the old PC) Every file is in: the server joins this PC's list."""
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
    for k in ("playitTunnel", "playitPackTunnel", "packPort", "address"):  # (this PC gets its own address from playit.gg)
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
_thumb_slots = threading.Semaphore(2)  # (an old PC: two at a time is plenty)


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


def _do(root, data):
    what = data.get("what")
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
        if os.path.exists(dst):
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
        shutil.move(src, _free_name(os.path.join(trash, os.path.basename(src))))
        _kinds_cache["at"] = 0
        return {}
    if what == "power":
        how = data.get("how")
        if how not in ("restart", "shutdown") or sys.platform != "win32":
            raise Error("That didn't work.")
        subprocess.Popen(["shutdown", "/r" if how == "restart" else "/s", "/t", "15", "/c", "VaultHub: asked from your other PC"],
                         creationflags=NO_WINDOW)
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
        _keep_awake(True)
        if not self.watch:
            self.watch = threading.Thread(target=self._watch, daemon=True)
            self.watch.start()
        self._bind()

    def _bind(self):
        ip = "127.0.0.1" if TEST else tailscale(fresh=True)["ip"]
        if self.httpd and ip == self.ip:
            return
        self.stop(keep_awake=True)
        if not ip:
            self.error = "tailscale"
            return
        try:
            self.httpd = _Threaded((ip, int(os.environ.get("VH_STORAGE_PORT") or PORT)), _Handler)
        except OSError:
            self.error = "port"
            self.httpd = None
            return
        self.ip, self.error = ip, ""
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def _watch(self):
        while True:
            time.sleep(30)
            if self.settings()["on"]:
                try:
                    self._bind()
                    _empty_trash(self.root)
                except Exception:
                    pass

    def stop(self, keep_awake=False):
        if self.httpd:
            try:
                self.httpd.shutdown()
                self.httpd.server_close()
            except OSError:
                pass
        self.httpd, self.ip = None, ""
        if not keep_awake:
            _keep_awake(False)

    def status(self):
        cfg = self.settings()
        return {"on": cfg["on"], "root": cfg["root"], "running": bool(self.httpd), "ip": self.ip, "error": self.error,
                "name": pc_name(), "suggest": self.default_root() if not cfg["root"] else ""}


SERVER = Server()


def _keep_awake(on):
    if sys.platform == "win32":
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | (0x1 if on else 0))


def _empty_trash(root):
    trash = os.path.join(root, TRASH)
    if not os.path.isdir(trash):
        return
    for e in os.scandir(trash):
        try:
            if time.time() - e.stat().st_mtime > 30 * 86400:
                shutil.rmtree(e.path) if e.is_dir() else os.remove(e.path)
        except OSError:
            pass


# ---- the client (on your main PC)

_found = {"at": 0, "list": []}


def _probe(ip, port=PORT):
    try:
        with urllib.request.urlopen(urllib.request.Request(f"http://{ip}:{port}/s/hello"), timeout=2.5) as r:
            return json.loads(r.read()).get("vaulthub") == "storage"
    except (OSError, ValueError):
        return False


def servers(fresh=False):
    """Your storage servers: Tailscale devices that answer as one."""
    if not fresh and time.time() - _found["at"] < 20:
        return _found["list"]
    ts = tailscale(fresh)
    found = []
    if TEST:
        port = int(os.environ.get("VH_STORAGE_TARGET_PORT") or PORT)
        if _probe("127.0.0.1", port):
            found.append({"name": "Old PC", "ip": "127.0.0.1", "port": port, "direct": True})
    else:
        threads, hits = [], []
        for p in [p for p in ts["peers"] if p["online"]]:
            t = threading.Thread(target=lambda p=p: _probe(p["ip"]) and hits.append({**p, "port": PORT}))
            t.start()
            threads.append(t)
        for t in threads:
            t.join(3)
        found = sorted(hits, key=lambda p: p["name"].lower())
    if found:
        _save(last=found[0]["name"])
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
            return r.read()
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
    """(main PC) A Servers-page action, done on the old PC."""
    res = call("POST", "/s/gs", body={"action": action, "data": data or {}}, timeout=timeout)
    if not res.get("ok"):
        raise Error(res.get("error") or "The old PC didn't answer. Try again.")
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
        raise Error("The old PC stopped answering. Try again.") from None
    finally:
        conn.close()
    if not res.get("ok"):
        raise Error(res.get("error") or "That didn't work on the old PC.")
    return res


def gs_file(kind, sid, name, stream, length):
    """(main PC) A mod, resource pack or world file for a server on the old PC."""
    return _put("/s/gs-file", {"kind": kind, "id": sid}, stream, length, name).get("title")


MOVES = {}  # server id -> {"done", "total", "state": going/done/error, "error", "newId"}


def gs_move(sid):
    """(main PC) Moves one of this PC's game servers to the old PC: copies every file, then the old PC takes it.
    This PC keeps its copy in Servers/_moved-<id> (out of the list), just in case."""
    import gameservers
    gs_list = gameservers.servers()
    s = gs_list.get(sid)
    if s.proc or s.state in ("running", "starting", "stopping", "setup"):
        raise Error("Stop the server first.")
    if (MOVES.get(sid) or {}).get("state") == "going":
        return MOVES[sid]
    _target()  # (the old PC has to be there)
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
            for k in ("playitTunnel", "playitPackTunnel"):
                gameservers.PLAYIT.forget(s.conf.get(k))
            with gs_list.lock:
                gs_list.servers.pop(s.id, None)
            os.replace(s.folder, os.path.join(gameservers.ROOT, f"_moved-{s.id}-{int(time.time())}"))
            job.update(state="done", newId=moved.get("id", ""))
        except (Error, OSError) as e:
            job.update(state="error", error=str(e) if isinstance(e, Error) else "Couldn't read a file of the server. Try again.")

    threading.Thread(target=run, daemon=True).start()
    return job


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
        job["done"] += n
        took = max(0.5, time.time() - job["started"])
        job["speed"] = round(job["done"] / took)
        if job["cancel"]:
            raise Error("cancelled")

    def upload_stream(self, folder, name, stream, length, mtime=None):
        """Sends a file to the server as it comes in (from a page drop or a file on this PC)."""
        job = self._new("up", name, length)
        t = _target()
        query = {"p": f"{folder}/{name}".strip("/")}
        if mtime:
            query["mtime"] = str(mtime)
        import http.client
        conn = http.client.HTTPConnection(t["ip"], t["port"], timeout=60)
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
                conn.send(chunk)
                left -= len(chunk)
                self._tick(job, len(chunk))
            res = json.loads(conn.getresponse().read() or b"{}")
            if not res.get("ok"):
                raise Error(res.get("error") or "The upload stopped.")
            job["state"], job["name"] = "done", res.get("name") or name
        except Error as e:
            job["state"], job["error"] = ("cancelled", "") if str(e) == "cancelled" else ("failed", str(e))
        except (OSError, ValueError):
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
            t = _target()
            target = _free_name(os.path.join(folder, name))
            part = target + ".vhpart"
            try:
                req = urllib.request.Request(f"http://{t['ip']}:{t['port']}/s/file?" + urllib.parse.urlencode({"p": rel}),
                                             headers={"X-VaultHub-Token": token()})
                with urllib.request.urlopen(req, timeout=60) as r, open(part, "wb") as f:
                    while chunk := r.read(CHUNK):
                        f.write(chunk)
                        self._tick(job, len(chunk))
                os.replace(part, target)
                job["state"], job["path"] = "done", target
            except Error:
                job["state"] = "cancelled"
            except (OSError, ValueError):
                job["state"], job["error"] = "failed", "The connection to your server dropped."
            if job["state"] != "done":
                try:
                    os.remove(part)
                except OSError:
                    pass
        threading.Thread(target=go, daemon=True).start()
        return job


TRANSFERS = Transfers()


def downloads_folder():
    return os.path.join(os.path.expanduser("~"), "Downloads")
