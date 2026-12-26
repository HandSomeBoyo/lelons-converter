"""(3.14.0) Game servers: your own Minecraft server, made and run from VaultHub (the Servers page, ui/gameservers.js).

Everything runs on this PC (put VaultHub on your laptop to run it there). VaultHub fetches what a server
needs by itself, the first time: Java (Eclipse Temurin, from Adoptium) and the server itself (Mojang's
own, Fabric, Forge or Paper). Friends join through a free address from playit.gg (no card, no router
setup), and on the same Wi-Fi through this PC's own address.

Each server is a folder in DATA_DIR/Servers/<id>, with server.json (VaultHub's notes about it) next to the
server's own files. Mods and plugins come from Modrinth.
"""

import base64
import hashlib
import io
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile

import lagfinder
import modconfig
import settings
import version

ROOT = os.path.join(settings.DATA_DIR, "Servers")
TOOLS = os.path.join(ROOT, "_tools")
UA = f"VaultHub/{version.VERSION} (https://github.com/HandSomeBoyo/lelons-converter)"
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
KINDS = ("vanilla", "fabric", "forge", "paper")
LOADER = {"fabric": "fabric", "forge": "forge", "paper": "paper"}  # Modrinth's name for each
MODRINTH = "https://api.modrinth.com/v2"
MOJANG = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"
FABRIC = "https://meta.fabricmc.net/v2"
PAPER = "https://fill.papermc.io/v3/projects/paper"
FORGE_PROMOS = "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json"
FORGE_MAVEN = "https://maven.minecraftforge.net/net/minecraftforge/forge"
IS_MAC = sys.platform == "darwin"
# (Mac version) a Mac gets the Mac Java (a .tar.gz) for its own chip
JAVA = ("https://api.adoptium.net/v3/binary/latest/{major}/ga/mac/" + ("aarch64" if platform.machine() == "arm64" else "x64")
        if IS_MAC else "https://api.adoptium.net/v3/binary/latest/{major}/ga/windows/x64") + "/{image}/hotspot/normal/eclipse"
DEFAULTS = {"gamemode": "survival", "difficulty": "normal", "whitelist": True, "pvp": True, "maxPlayers": 10,
            "motd": "", "memoryGb": 4, "autoStop": True, "backupHours": 6, "keepBackups": 10, "share": True,
            "joinPopup": True, "packRequired": False}
LOG_LINES = 600
ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
EMPTY_STOP = 30 * 60  # "Stop when nobody plays": after this long with nobody on

# For tests: a command that stands in for "java" (see tests), so no real Java or Minecraft is needed.
on_spawn = None  # server_main.py: every program a server starts (so none is left running if the app stops)
on_join = None  # main.py: on_join(server name, player) shows the "joined your server" pop-up
FAKE_JAVA = os.environ.get("VH_GS_FAKE_JAVA", "")


class Error(Exception):
    pass


# ---------------------------------------------------------------- the internet

_ssl_ctx = None


def _ctx():
    """(3.17.1) Windows' own certificates plus the ones VaultHub ships (certifi): a PC that never opened a browser
    can be missing the certificate a download site uses, and then every secure connection fails."""
    global _ssl_ctx
    if _ssl_ctx is None:
        import ssl
        ctx = ssl.create_default_context()
        try:
            import certifi
            ctx.load_verify_locations(certifi.where())
        except (ImportError, OSError, ssl.SSLError):
            pass
        _ssl_ctx = ctx
    return _ssl_ctx


def _req(url, data=None, accept="application/json"):
    return urllib.request.Request(url, data=data, headers={"User-Agent": UA, "Accept": accept})


def get_json(url, timeout=20):
    try:
        with urllib.request.urlopen(_req(url), timeout=timeout, context=_ctx()) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            raise Error("not found") from e
        raise Error(f"The server said no ({e.code}). Try again in a bit.") from e
    except (OSError, ValueError) as e:
        raise Error("Couldn't reach the internet. Check your connection and try again.") from e


def download(url, path, step=None, limit=2_000_000_000):
    """Fetch url into the file path (through a .part file, so a broken download never looks done).
    (3.17.1) A connection that drops is picked up where it stopped, a few times, before giving up."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    part = path + ".part"
    got, total, why = 0, 0, ""
    try:
        for attempt in range(5):
            if attempt:
                time.sleep(min(2 * attempt, 6))
            req = _req(url, accept="*/*")
            if got:
                req.add_header("Range", f"bytes={got}-")
            try:
                with urllib.request.urlopen(req, timeout=60, context=_ctx()) as r:
                    if got and r.status != 206:  # (this server can't pick up halfway: start over)
                        got = 0
                    if not got:
                        total = int(r.headers.get("Content-Length") or 0)
                    with open(part, "ab" if got else "wb") as f:
                        while True:
                            chunk = r.read(512 * 1024)
                            if not chunk:
                                break
                            f.write(chunk)
                            got += len(chunk)
                            if got > limit:
                                raise Error("That download was too big.")
                            if step:
                                step(got, total)
                if total and got < total:
                    why = "the connection closed early"
                    continue
                break
            except urllib.error.HTTPError as e:
                if e.code == 416 and got:  # (asked past the end: start over)
                    got = 0
                    continue
                if e.code < 500 and e.code != 429:
                    raise Error(f"A download failed ({e.code}). Try again in a bit.") from e
                why = f"the server said {e.code}"
            except (OSError, socket.timeout) as e:
                if isinstance(e, PermissionError) or getattr(e, "winerror", None) in (5, 32, 112):
                    raise Error("Windows didn't let VaultHub save a download. Check that the disk isn't full, "
                                "and that your antivirus didn't block it.") from e
                why = _why(e)
        else:
            raise Error(f"A download kept stopping halfway ({why}). Check this PC's internet and try again.")
        for n in range(10):  # (an antivirus can hold a new file for a moment while it checks it)
            try:
                os.replace(part, path)
                break
            except PermissionError:
                if n == 9:
                    raise Error("Windows is holding a downloaded file (often the antivirus checking it). "
                                "Wait a minute and try again.") from None
                time.sleep(1)
    finally:
        if os.path.exists(part):
            try:
                os.remove(part)
            except OSError:
                pass


def _why(e):
    """A few plain words on why a connection failed."""
    text = str(getattr(e, "reason", "") or e).lower()
    if "timed out" in text or isinstance(e, socket.timeout):
        return "it timed out"
    if "getaddrinfo" in text or "name or service" in text or "11001" in text:
        return "no internet, or the address couldn't be found"
    if "ssl" in text or "certificate" in text:
        return "a secure connection couldn't be made: is this PC's clock right?"
    if "reset" in text or "10054" in text or "aborted" in text or "10053" in text:
        return "the connection was cut"
    if "refused" in text:
        return "the connection was refused"
    return (str(getattr(e, "reason", "") or e) or "unknown")[:80]


# ---------------------------------------------------------------- versions

_cache = {}


def _cached(key, fn, ttl=1800):
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    value = fn()
    _cache[key] = (time.time(), value)
    return value


def mc_versions():
    """Minecraft's releases, newest first (no snapshots)."""
    def load():
        data = get_json(MOJANG)
        return [{"id": v["id"], "url": v["url"]} for v in data.get("versions", []) if v.get("type") == "release"]
    return _cached("mc", load)


def _vkey(v):
    return tuple(int(x) for x in re.findall(r"\d+", str(v))[:4])


def versions_for(kind):
    """The versions offered for a kind of server, newest first."""
    if kind not in KINDS:
        raise Error("Pick a server type.")
    all_mc = [v["id"] for v in mc_versions()]
    if kind == "vanilla":
        return all_mc[:40]
    if kind == "fabric":
        ok = _cached("fabric-games", lambda: {g["version"] for g in get_json(FABRIC + "/versions/game") if g.get("stable")})
        return [v for v in all_mc if v in ok][:40]
    if kind == "paper":
        data = _cached("paper", lambda: get_json(PAPER))
        ok = {v for group in (data.get("versions") or {}).values() for v in group}
        return [v for v in all_mc if v in ok][:40]
    promos = _cached("forge", lambda: get_json(FORGE_PROMOS).get("promos", {}))
    ok = {k.rsplit("-", 1)[0] for k in promos}
    # (modern Forge only: older versions start in a different way)
    return [v for v in all_mc if v in ok and _vkey(v) >= (1, 17)][:40]


def _mc_info(mc):
    hit = next((v for v in mc_versions() if v["id"] == mc), None)
    if not hit:
        raise Error(f"Minecraft {mc} wasn't found.")
    return _cached("mcv-" + mc, lambda: get_json(hit["url"]), ttl=86400)


def java_major(mc):
    info = _mc_info(mc)
    return int((info.get("javaVersion") or {}).get("majorVersion") or 21)


# ---------------------------------------------------------------- Java and the tunnel tool

_tool_lock = threading.Lock()


def java_exe(major, step=None):
    """java.exe for this Java version, fetched once into Servers/_tools/java-<major>."""
    if FAKE_JAVA:
        return FAKE_JAVA
    home = os.path.join(TOOLS, f"java-{major}")
    # (Mac version) a Mac's Java keeps its bin folder in Contents/Home
    exe = os.path.join(home, "Contents", "Home", "bin", "java") if IS_MAC else os.path.join(home, "bin", "java.exe")
    with _tool_lock:
        if os.path.isfile(exe):
            return exe
        zpath = os.path.join(TOOLS, f"java-{major}.tar.gz" if IS_MAC else f"java-{major}.zip")
        try:
            download(JAVA.format(major=major, image="jre"), zpath, step)
        except Error:
            download(JAVA.format(major=major, image="jdk"), zpath, step)  # (not every version has a JRE)
        tmp = home + ".new"
        shutil.rmtree(tmp, ignore_errors=True)
        if IS_MAC:
            import tarfile
            with tarfile.open(zpath) as t:
                t.extractall(tmp, filter="tar")  # (keeps java runnable; refuses paths outside tmp)
        else:
            with zipfile.ZipFile(zpath) as z:
                z.extractall(tmp)
        os.remove(zpath)
        has_bin = (lambda d: os.path.isdir(os.path.join(d, "Contents", "Home", "bin"))) if IS_MAC else (lambda d: os.path.isdir(os.path.join(d, "bin")))
        inner = next((os.path.join(tmp, d) for d in os.listdir(tmp) if has_bin(os.path.join(tmp, d))), tmp)
        shutil.rmtree(home, ignore_errors=True)
        shutil.move(inner, home)
        shutil.rmtree(tmp, ignore_errors=True)
        if not os.path.isfile(exe):
            raise Error("Java didn't unpack right. Try again.")
        return exe


def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))  # (no packet is sent: this only picks the network card)
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return ""


def free_port(start=25565, taken=()):
    for port in range(start, start + 200):
        if port in taken:
            continue
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("0.0.0.0", port))
                return port
            except OSError:
                continue
    raise Error("No free port was found for the server.")


# ---------------------------------------------------------------- one server

def _now():
    return time.time()


class Server:
    def __init__(self, folder):
        self.folder = folder
        self.id = os.path.basename(folder)
        self.lock = threading.RLock()
        self.conf = {}
        self.proc = None
        self.tunnel = None
        self.log = []  # [time, text, kind]
        self.state = "stopped"  # setup / stopped / starting / running / stopping / error
        self.setup = {"step": "", "progress": 0}
        self.error = ""
        self.crash = None  # {"why", "fix", "mod"?}: the plain-words reason the server stopped by itself
        self.started = 0
        self.ready_at = 0
        self.players = {}  # name -> joined at
        self.knocked = {}  # name -> when someone not on the list tried to join
        self.empty_since = 0
        self.address = ""
        self.tunnel_note = ""
        self.mem_mb = 0
        self.backing_up = False
        self.pack_note = ""
        self.stats = {}  # tps, mspt, cpu, peak, worldMb, history
        self.loaded = set()  # mod/plugin ids the server said it loaded, this run
        self.mod_trouble = {}  # mod id -> the last warning/error line about it
        self._cpu_last = None
        self._ask_tps = 0  # when VaultHub last asked for the tick speed (its answer stays out of the console)
        self._no_tps = False
        self._loading_list = False
        self.asker = lagfinder.Asker(self)  # (3.19.0) the lag finder's questions to the console
        self.lag = None  # its last result
        self.lag_busy = None  # {"step", "progress"} while it checks
        self.spark = {}  # {"url", "at", "busy"}: the deeper spark report
        self.load()

    # ---- notes

    @property
    def conf_path(self):
        return os.path.join(self.folder, "server.json")

    def load(self):
        try:
            with open(self.conf_path, encoding="utf-8") as f:
                self.conf = json.load(f)
        except (OSError, ValueError):
            self.conf = {}
        self.conf.setdefault("settings", {})
        for k, v in DEFAULTS.items():
            self.conf["settings"].setdefault(k, v)
        self.conf.setdefault("mods", [])
        self.conf.setdefault("allowed", [])
        self.conf.setdefault("ops", [])

    def save(self):
        with self.lock:
            tmp = self.conf_path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(self.conf, f, indent=1)
            os.replace(tmp, self.conf_path)

    def add_log(self, text, kind=""):
        with self.lock:
            self.log.append([_now(), text, kind])
            del self.log[:-LOG_LINES]

    @property
    def content_dir(self):
        return os.path.join(self.folder, "plugins" if self.conf.get("kind") == "paper" else "mods")

    # ---- what the page shows

    def summary(self):
        c = self.conf
        return {
            "id": self.id, "name": c.get("name", "Server"), "kind": c.get("kind"), "mc": c.get("mc"),
            "loaderVersion": c.get("loaderVersion", ""), "state": self.state, "error": self.error, "crash": self.crash,
            "setup": dict(self.setup), "players": sorted(self.players), "maxPlayers": c["settings"]["maxPlayers"],
            "address": self.address, "lan": f"{lan_ip()}:{c.get('port', 25565)}" if lan_ip() else "",
            "tunnelNote": self.tunnel_note, "port": c.get("port", 25565),
            "uptime": int(_now() - self.ready_at) if self.state == "running" and self.ready_at else 0,
            "mods": len([m for m in c["mods"] if not m.get("off")]), "made": c.get("made", 0),
            "lastBackup": c.get("lastBackup", 0), "memMb": self.mem_mb, "memoryGb": c["settings"]["memoryGb"],
            "icon": self.icon_url(),
        }

    def detail(self, since=0):
        out = self.summary()
        with self.lock:
            out["log"] = [line for line in self.log if line[0] > since][-LOG_LINES:]
        out["settings"] = dict(self.conf["settings"])
        out["allowed"] = list(self.conf["allowed"])
        out["ops"] = list(self.conf["ops"])
        mods = []
        for m in self.conf["mods"]:
            if "modId" not in m:  # (mods added before VaultHub kept this)
                path = os.path.join(self.content_dir, m["file"] + (".disabled" if m.get("off") else ""))
                m["modId"] = _jar_info(path, m["file"])[2] if os.path.isfile(path) else ""
            st, why = self.mod_status(m)
            mods.append(dict(m, status=st, why=why, guide="dh" if modconfig.is_dh(m) and self.conf.get("kind") != "paper" else "",
                             setupDone=bool(self.conf.get("dhPregenDone"))))
        out["modList"] = mods
        out["stats"] = {k: v for k, v in self.stats.items() if k != "worldAt"}
        out["backups"] = self.backups()
        out["backingUp"] = self.backing_up
        allowed = {n.lower() for n in self.conf["allowed"]}
        out["knocked"] = [n for n, at in self.knocked.items() if n.lower() not in allowed and _now() - at < 3600]
        out["playit"] = PLAYIT.status()
        pack = self.conf.get("pack")
        out["map"] = {"on": bool(self.map_mod()), "port": self.conf.get("mapPort", 0)}
        out["lag"] = self.lag_state()
        out["pack"] = dict(pack, ready=bool(not pack.get("own") or self.conf.get("packUrl")), note=self.pack_note) if pack else None
        return out

    # ---- setting it up (the first time)

    def _step(self, text, progress=0):
        self.setup = {"step": text, "progress": progress}

    def _bar(self, label, lo, hi):
        def step(got, total):
            if total:
                self._step(label, int(lo + (hi - lo) * got / total))
        return step

    def install(self):
        """Fetch Java and the server. Runs in its own thread; the page follows self.setup."""
        kind, mc = self.conf["kind"], self.conf["mc"]
        try:
            self.state, self.error = "setup", ""
            self._step("Getting ready", 2)
            major = java_major(mc)
            self.conf["java"] = major
            self._step(f"Getting Java {major}", 5)
            java = java_exe(major, self._bar(f"Getting Java {major}", 5, 45))
            jar = os.path.join(self.folder, "server.jar")
            self._step("Getting the server", 50)
            bar = self._bar("Getting the server", 50, 85)
            if kind == "vanilla":
                url = (_mc_info(mc).get("downloads") or {}).get("server", {}).get("url")
                if not url:
                    raise Error(f"Minecraft {mc} has no server download.")
                download(url, jar, bar)
            elif kind == "fabric":
                loader = next(x["version"] for x in get_json(f"{FABRIC}/versions/loader") if x.get("stable"))
                installer = next(x["version"] for x in get_json(f"{FABRIC}/versions/installer") if x.get("stable"))
                download(f"{FABRIC}/versions/loader/{mc}/{loader}/{installer}/server/jar", jar, bar)
                self.conf["loaderVersion"] = loader
            elif kind == "paper":
                builds = get_json(f"{PAPER}/versions/{mc}/builds")
                build = next((b for b in builds if b.get("channel") == "STABLE"), builds[0] if builds else None)
                url = build and ((build.get("downloads") or {}).get("server:default") or {}).get("url")
                if not url:
                    raise Error(f"Paper has no build for {mc} yet.")
                download(url, jar, bar)
                self.conf["loaderVersion"] = str(build.get("id", ""))
            else:  # forge: its installer sets the server up in the folder
                promos = get_json(FORGE_PROMOS).get("promos", {})
                fv = promos.get(f"{mc}-recommended") or promos.get(f"{mc}-latest")
                if not fv:
                    raise Error(f"Forge has no version for {mc}.")
                inst = os.path.join(self.folder, "forge-installer.jar")
                download(f"{FORGE_MAVEN}/{mc}-{fv}/forge-{mc}-{fv}-installer.jar", inst, bar)
                self._step("Setting up Forge (takes a minute)", 88)
                r = subprocess.run([java, "-jar", inst, "--installServer"], cwd=self.folder, capture_output=True,
                                   text=True, timeout=900, creationflags=NO_WINDOW)
                if r.returncode != 0:
                    self.add_log((r.stdout or "")[-2000:], "warn")
                    raise Error("Forge's installer didn't finish. See the console for what it said.")
                for leftover in ("forge-installer.jar", "forge-installer.jar.log", "installer.log"):
                    try:
                        os.remove(os.path.join(self.folder, leftover))
                    except OSError:
                        pass
                self.conf["loaderVersion"] = fv
            os.makedirs(self.content_dir, exist_ok=True) if kind != "vanilla" else None
            self._step("Almost done", 97)
            self.write_properties()
            self.conf["installed"] = True
            self.save()
            self.state = "stopped"
            self._step("", 0)
            self.add_log("Server is set up. Press Start to play.", "ok")
        except Error as e:
            self.state, self.error = "error", str(e)
            self.add_log(str(e), "warn")
        except Exception as e:  # noqa: BLE001 (a broken download or zip: say so, don't crash the app)
            self.state, self.error = "error", "Setting up the server didn't work. Try again."
            self.add_log(f"Setup failed: {e}", "warn")

    # ---- server.properties

    def properties_text(self, existing=""):
        """server.properties with VaultHub's settings put in (keeping every other line as it was)."""
        s = self.conf["settings"]
        wanted = {
            "gamemode": s["gamemode"], "difficulty": s["difficulty"], "white-list": str(bool(s["whitelist"])).lower(),
            "enforce-whitelist": str(bool(s["whitelist"])).lower(), "pvp": str(bool(s["pvp"])).lower(),
            "max-players": str(int(s["maxPlayers"])), "server-port": str(self.conf.get("port", 25565)),
            "motd": (s.get("motd") or self.conf.get("name", "A VaultHub server"))[:59],
            "online-mode": "true",
        }
        w = self.conf.get("world") or {}
        if s.get("viewDistance"):  # (3.19.0) set by the lag finder's fix
            wanted["view-distance"] = wanted["simulation-distance"] = str(int(s["viewDistance"]))
        if w.get("type"):  # (only matters when the world is made)
            wanted["level-seed"] = w.get("seed", "")
            wanted["level-type"] = "minecraft:" + w["type"]
        pack = self.conf.get("pack") or {}
        url = pack.get("url", "")
        if pack.get("own"):  # (the address of this PC's little pack server, once playit.gg gave it one)
            url = self.conf.get("packUrl", "")
            url = url if url.endswith("/" + urllib.parse.quote(pack.get("file", ""))) else ""
        wanted.update({"resource-pack": url.replace(":", "\\:") if url else "", "resource-pack-sha1": pack.get("sha1", "") if url else "",
                       "require-resource-pack": str(bool(url and s.get("packRequired"))).lower()})
        lines, seen = [], set()
        for line in (existing or "").splitlines():
            key = line.split("=", 1)[0].strip()
            if not line.startswith("#") and key in wanted:
                lines.append(f"{key}={wanted[key]}")
                seen.add(key)
            else:
                lines.append(line)
        lines += [f"{k}={v}" for k, v in wanted.items() if k not in seen]
        return "\n".join(lines) + "\n"

    def write_properties(self):
        path = os.path.join(self.folder, "server.properties")
        try:
            with open(path, encoding="utf-8") as f:
                existing = f.read()
        except OSError:
            existing = ""
        with open(path, "w", encoding="utf-8") as f:
            f.write(self.properties_text(existing))

    # ---- start and stop

    def command_line(self):
        java = java_exe(self.conf.get("java") or java_major(self.conf["mc"]))
        mem = max(1, min(32, int(self.conf["settings"]["memoryGb"])))
        args = [java, f"-Xmx{mem}G", f"-Xms{min(mem, 1)}G"]
        if self.conf["kind"] == "forge":
            fv = self.conf.get("loaderVersion", "")
            argfile = os.path.join("libraries", "net", "minecraftforge", "forge", f"{self.conf['mc']}-{fv}",
                                   "win_args.txt" if os.name == "nt" else "unix_args.txt")
            if not os.path.isfile(os.path.join(self.folder, argfile)):
                raise Error("Forge's files are missing. Make the server again.")
            return args + ["@" + argfile, "nogui"]
        return args + ["-jar", "server.jar", "nogui"]

    def start(self, taken_ports=()):
        with self.lock:
            if self.state in ("starting", "running", "stopping", "setup"):
                return
            if not self.conf.get("installed"):
                raise Error("This server isn't set up yet.")
            if not self.conf.get("eula"):
                raise Error("Agree to Minecraft's EULA first.")
            port = self.conf.get("port") or 25565
            try:
                port = free_port(port, taken_ports)
            except Error:
                raise
            if port != self.conf.get("port"):
                self.conf["port"] = port
                self.save()
            with open(os.path.join(self.folder, "eula.txt"), "w", encoding="utf-8") as f:
                f.write("# Agreed in VaultHub (https://aka.ms/MinecraftEULA)\neula=true\n")
            self.write_properties()
            if self.map_mod():
                self.fix_map_config()
            if (self.conf.get("pack") or {}).get("own"):
                self.host_pack()
            args = self.command_line()
            self.state, self.error, self.crash = "starting", "", None
            self.players, self.empty_since, self.started, self.ready_at = {}, 0, _now(), 0
            self.loaded, self.mod_trouble, self._cpu_last, self._no_tps = set(), {}, None, False
            self.stats = {"history": [], "peak": 0, "worldMb": self.stats.get("worldMb")}
            self.add_log("Starting the server...", "info")
            self.proc = subprocess.Popen(args, cwd=self.folder, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                         stderr=subprocess.STDOUT, creationflags=NO_WINDOW, bufsize=1,
                                         text=True, encoding="utf-8", errors="replace")
            if on_spawn:
                on_spawn(self.proc)
            threading.Thread(target=self._read, args=(self.proc,), daemon=True).start()

    def _read(self, proc):
        for raw in proc.stdout:
            line = raw.rstrip("\r\n")
            if not line:
                continue
            self.on_line(line)
        code = proc.wait()
        with self.lock:
            if self.proc is proc:
                self.proc = None
                crashed = self.state not in ("stopping",)
                self.state = "error" if crashed and code not in (0, None) else "stopped"
                if self.state == "error":
                    self.error = "The server stopped by itself. See the console for why."
                    try:
                        self.crash = self.why_crashed()
                    except Exception:  # noqa: BLE001 (working out why must never break the stop)
                        self.crash = None
                self.players, self.ready_at, self.mem_mb = {}, 0, 0
        self.add_log("Server stopped." if self.state == "stopped" else self.error, "info" if self.state == "stopped" else "warn")
        self.stop_tunnel()

    # ---- the server's picture (server-icon.png, 64x64, shown in Minecraft's server list)

    def icon_url(self):
        path = os.path.join(self.folder, "server-icon.png")
        try:
            st = os.stat(path)
        except OSError:
            return ""
        if getattr(self, "_icon_at", None) != st.st_mtime:
            try:
                with open(path, "rb") as f:
                    raw = f.read(24577)
                self._icon = "data:image/png;base64," + base64.b64encode(raw).decode() if len(raw) <= 24576 else ""
            except OSError:
                self._icon = ""
            self._icon_at = st.st_mtime
        return self._icon

    def set_icon(self, png):
        """png: base64 of a 64x64 PNG (the page resizes the picture), or "" to remove it."""
        path = os.path.join(self.folder, "server-icon.png")
        if not png:
            try:
                os.remove(path)
            except OSError:
                pass
            return
        if png.startswith("data:"):
            png = png.split(",", 1)[-1]
        try:
            raw = base64.b64decode(png, validate=True)
        except ValueError:
            raise Error("That picture didn't work. Try another one.") from None
        # Minecraft only takes a 64x64 PNG
        if len(raw) > 24576 or raw[:8] != b"\x89PNG\r\n\x1a\n" or raw[16:24] != (64).to_bytes(4, "big") * 2:
            raise Error("That picture didn't work. Try another one.")
        tmp = path + ".tmp"
        with open(tmp, "wb") as f:
            f.write(raw)
        os.replace(tmp, path)

    # ---- why it crashed, in plain words

    def _mod_by_id(self, mod_id):
        k = re.sub(r"[^a-z0-9]", "", (mod_id or "").lower())
        if len(k) < 3:
            return None
        for m in self.conf.get("mods", []):
            for name in (m.get("modId"), m.get("title"), m.get("project")):
                if re.sub(r"[^a-z0-9]", "", (name or "").lower()) == k:
                    return m
        return None

    def _crash_report(self):
        """The newest crash report written since this start, or ""."""
        folder = os.path.join(self.folder, "crash-reports")
        try:
            files = [os.path.join(folder, f) for f in os.listdir(folder) if f.endswith(".txt")]
        except OSError:
            return ""
        files = [f for f in files if os.path.getmtime(f) >= self.started - 5]
        if not files:
            return ""
        try:
            with open(max(files, key=os.path.getmtime), encoding="utf-8", errors="replace") as f:
                return f.read(200000)
        except OSError:
            return ""

    def why_crashed(self):
        lines = "\n".join(str(x[1]) for x in self.log[-250:])
        report = self._crash_report()
        text = lines + "\n" + report

        def out(why, fix, mod=None):
            res = {"why": why, "fix": fix}
            if mod and not mod.get("off"):
                res["mod"] = {"project": mod["project"], "title": mod.get("title") or mod["project"]}
            return res

        if re.search(r"FAILED TO BIND TO PORT|Address already in use|BindException", text, re.I):
            return out("Another program is already using this server's port.",
                       "Stop your other server (or close the program using it), then press Start again.")
        if "OutOfMemoryError" in text:
            return out("The server ran out of memory.", "Give it more memory in Settings, or remove some big mods.")
        if "UnsupportedClassVersionError" in text or "has been compiled by a more recent version of the Java" in text:
            return out("A mod or the server needs a newer Java.", "Press Start again. If it happens again, a mod may be made for another Minecraft version.")
        m = re.search(r"Mod '(.+?)' \(([a-z0-9_\-]+)\)[^\n]*?requires[^\n]*", text)
        if m or "Incompatible mods found" in text or "Mod resolution encountered an incompatible mod set" in text:
            mod = self._mod_by_id(m.group(2)) if m else None
            name = m.group(1) if m else "A mod"
            req = m.group(0).split("requires", 1)[1] if m else ""
            if re.search(r"\bminecraft\b", req, re.I):
                return out(f"{name} is made for another Minecraft version.",
                           "Turn it off, or look for a version made for this Minecraft in the Mods tab.", mod)
            need = re.search(r"of (?:mod )?'?([^',(]+?)'?\s*(?:\([a-z0-9_\-]+\))?\s*,", req)
            if need:
                dep = need.group(1).strip()
                dep = {"fabric-api": "Fabric API", "fabric": "Fabric API", "cloth-config": "Cloth Config", "architectury": "Architectury API"}.get(
                    dep.lower(), dep if " " in dep or any(ch.isupper() for ch in dep) else dep.replace("-", " ").replace("_", " ").title())
                return out(f"{name} needs {dep}, which isn't on the server.",
                           f"Add {dep} from the Mods tab, or turn {name} off.", mod)
            return out(f"{name} can't run on this server.", "Turn it off and press Start again.", mod)
        m = re.search(r"Suspected Mods?:\s*\n?\s*([^\n(]+?)\s*\(([a-z0-9_\-]+)\)", report)
        if m and m.group(2) not in ("minecraft", "java", "fabricloader"):
            return out(f"{m.group(1).strip()} made the server crash.", "Turn it off and press Start again, or look for an update in the Mods tab.",
                       self._mod_by_id(m.group(2)))
        m = re.search(r"Mixin apply for mod ([a-z0-9_\-]+) failed", text) or re.search(r"from mod ([a-z0-9_\-]+)[^\n]*failed", text)
        if m:
            mod = self._mod_by_id(m.group(1))
            return out(f"{mod['title'] if mod else m.group(1)} made the server crash.",
                       "Turn it off and press Start again. It may not fit this Minecraft version.", mod)
        if re.search(r"Failed to load level|level\.dat|Exception reading .*\.mca|Failed to read level", text, re.I):
            return out("The world couldn't load. It may be damaged.", "Go to Backups and restore the newest backup.")
        if "SocketException" in text and "Invalid argument" in text:
            return out("Windows stopped the server from using the network.", "Close VaultHub, open it again from the Start menu, then press Start.")
        if "agree to the EULA" in text:
            return out("Minecraft's rules (EULA) weren't accepted.", "Press Start again. VaultHub accepts them for you.")
        if report:
            return out("The server crashed. Minecraft wrote a crash report.", "Press Start again. If it keeps crashing, turn off the newest mod you added.")
        return None

    # The lines Minecraft (and Fabric, Forge, Paper) write, that matter here
    RE_DONE = re.compile(r"Done \(\d+[.,]\d+s\)!")
    RE_JOIN = re.compile(r"\]: (?:\[[^\]]*\] )?([A-Za-z0-9_]{2,16}) joined the game")
    RE_LEFT = re.compile(r"\]: (?:\[[^\]]*\] )?([A-Za-z0-9_]{2,16}) left the game")
    RE_WARN = re.compile(r"/(WARN|ERROR)\]")
    RE_KNOCK = re.compile(r"Disconnecting ([A-Za-z0-9_]{2,16}) \(.*\): You are not white-listed")

    RE_MSPT = re.compile(r"Average time per tick: ([\d.,]+) ?ms")
    RE_PAPER_TPS = re.compile(r"TPS from last 1m, 5m, 15m: \D*([\d.,]+)")
    RE_TPS_NOISE = re.compile(r"(Target tick rate|The game is running|Percentiles|P50:|P95:|P99:|Sample size|tick query|"
                              r"TPS from last|Current Memory Usage|Unknown or incomplete command|<--\[HERE\]|"
                              r"Incorrect argument for command|Unknown command)")
    RE_FABRIC_MOD = re.compile(r"^\s+[-|]+\s*([a-z0-9_.\-]+) \S")
    RE_PLUGIN_ON = re.compile(r"\[([^\]]+)\] Enabling \1")

    def _quiet_line(self, line):
        """VaultHub's own "how fast is the server" question and its answer stay out of the console."""
        if not self._ask_tps or _now() - self._ask_tps > 4:
            return False
        m = self.RE_MSPT.search(line)
        if m:
            mspt = float(m.group(1).replace(",", "."))
            self.stats["mspt"] = round(mspt, 1)
            self.stats["tps"] = round(min(20.0, 1000 / mspt), 1) if mspt > 0 else 20.0
            return True
        m = self.RE_PAPER_TPS.search(line)
        if m:
            self.stats["tps"] = round(min(20.0, float(m.group(1).replace(",", "."))), 1)
            return True
        if "Unknown or incomplete command" in line or "Unknown command" in line:
            self._no_tps = True  # (an older Minecraft: no tick query)
        return bool(self.RE_TPS_NOISE.search(line))

    def _mod_lines(self, line):
        """Which mods the server says it loaded (Fabric lists them; Paper says "Enabling" per plugin)."""
        if re.search(r"Loading \d+ mods:", line):
            self._loading_list = True
            return
        if self._loading_list:
            m = self.RE_FABRIC_MOD.match(line)
            if m and not line.startswith("["):
                self.loaded.add(m.group(1).lower())
                return
            self._loading_list = False
        m = self.RE_PLUGIN_ON.search(line)
        if m:
            self.loaded.add(m.group(1).lower())
        if self.RE_WARN.search(line) or "Exception" in line:
            low = line.lower()
            for mod in self.conf["mods"]:
                mid = (mod.get("modId") or "").lower()
                if mid and len(mid) > 2 and re.search(r"(?<![a-z0-9_])" + re.escape(mid) + r"(?![a-z0-9_])", low):
                    self.mod_trouble[mid] = self._short(line)[:300]

    def on_line(self, line):
        if self.asker.on_line(line) or self._quiet_line(line):
            return
        if self.spark.get("busy"):
            m = lagfinder.RE_SPARK.search(line)
            if m:
                self.spark.update(url=m.group(0), busy=False, at=_now())
        self._mod_lines(line)
        if "Pregen is complete" in line and not self.conf.get("dhPregenDone"):  # (3.21.0) Distant Horizons built the far land
            self.conf["dhPregenDone"] = True
            self.save()
        kind = ""
        if self.RE_WARN.search(line):
            kind = "warn"
        m = self.RE_KNOCK.search(line)
        if m:
            self.knocked[m.group(1)] = _now()
            kind = "warn"
        m = self.RE_JOIN.search(line)
        if m:
            self.conf.setdefault("seen", {})[m.group(1)] = _now()
            fresh = m.group(1) not in self.players
            self.players[m.group(1)] = _now()
            self.empty_since = 0
            kind = "join"
            if fresh and on_join and self.conf["settings"].get("joinPopup") and not self.is_me(m.group(1)):
                try:
                    on_join(self.conf.get("name", "Server"), m.group(1))
                except Exception:  # noqa: BLE001 (a pop-up never stops the server)
                    pass
        m = self.RE_LEFT.search(line)
        if m:
            self.players.pop(m.group(1), None)
            self.conf.setdefault("seen", {})[m.group(1)] = _now()
            self.save()
            if not self.players:
                self.empty_since = _now()
            kind = "left"
        if "accept the required file download" in line.lower() and not self._map_fixing:
            # (3.20.1) On Fabric BlueMap starts AFTER "Done", so its files weren't there yet when we looked:
            # say yes to the download now and make it start again.
            self._map_fixing = True
            threading.Thread(target=self._fix_map_late, daemon=True).start()
        if self.state == "starting" and self.RE_DONE.search(line):
            self.state, self.ready_at, self.empty_since = "running", _now(), _now()
            kind = "ok"
            self.add_log(self._short(line), kind)
            threading.Thread(target=self._on_ready, daemon=True).start()
            return
        self.add_log(self._short(line), kind)

    def is_me(self, name):
        """You, joining your own server (no pop-up for that)."""
        me = self.conf.get("me") or (self.conf["ops"][0] if self.conf["ops"] else "")
        return bool(me) and me.lower() == name.lower()

    @staticmethod
    def _short(line):
        # "[18:02:11] [Server thread/INFO]: text" -> "text" (the page shows its own time)
        m = re.match(r"^\[[^\]]*\] \[[^\]]*\]: (.*)$", line)
        if m:
            return m.group(1)
        m = re.match(r"^\[[^\]]*\]\s*\[[^\]]*\]\s*(?:\[[^\]]*\]\s*)?:?\s*(.*)$", line)  # (Forge/Fabric styles)
        return m.group(1) if m and m.group(1) else line

    def _on_ready(self):
        self.sync_players()
        if self.map_mod() and self.fix_map_config(made_now=True):
            self.send("bluemap reload")
        self.add_log(f"Ready! On this Wi-Fi, friends join at {lan_ip()}:{self.conf.get('port', 25565)}", "ok")
        if self.conf["settings"].get("share"):
            self.start_tunnel()

    def send(self, text):
        text = str(text or "").strip().lstrip("/")
        if not text:
            return
        with self.lock:
            proc = self.proc
            if not proc or self.state not in ("running", "starting"):
                raise Error("The server isn't running.")
            try:
                proc.stdin.write(text + "\n")
                proc.stdin.flush()
            except OSError as e:
                raise Error("The server didn't take that.") from e

    def stop(self, wait=False, why=""):
        with self.lock:
            proc = self.proc
            if not proc or self.state == "stopping":
                return
            self.state = "stopping"
            self.add_log(why or "Stopping the server (saving the world first)...", "info")
            try:
                proc.stdin.write("stop\n")
                proc.stdin.flush()
            except OSError:
                pass

        def guard():
            try:
                proc.wait(timeout=60)
            except subprocess.TimeoutExpired:
                proc.kill()
        if wait:
            guard()
        else:
            threading.Thread(target=guard, daemon=True).start()
        self.stop_tunnel()

    # ---- the address for friends (playit.gg, see Playit below)

    def retry_tunnel(self):
        if self.state != "running":
            raise Error("Start the server first.")
        self.tunnel_note = ""
        self.conf["settings"]["share"] = True
        self.save()
        threading.Thread(target=self.start_tunnel, daemon=True).start()

    def start_tunnel(self):
        if FAKE_JAVA and not os.environ.get("VH_PLAYIT_API"):
            return
        if not PLAYIT.secret():
            self.tunnel_note = ""  # (the page offers "Set up free address")
            return
        self.tunnel = True
        self.add_log("Getting the address for friends from playit.gg...", "info")
        try:
            got = PLAYIT.address_for(self)
        except Exception as e:  # noqa: BLE001 (say what went wrong instead of "Getting a free address..." for ever)
            self.tunnel = None
            self.tunnel_note = str(e) if isinstance(e, Error) else "The free address didn't work. Press Try again."
            self.add_log(f"Free address: {e}", "warn")
            return
        with self.lock:
            if self.state != "running" or not got:
                return
            self.address, self.tunnel_note = got, ""
        self.add_log(f"Friends anywhere join at {got}", "ok")

    def stop_tunnel(self):
        self.tunnel, self.address = None, ""
        _PackHost.stop(self.conf.get("packPort"))
        PLAYIT.done_with(self)

    # ---- players

    def sync_players(self):
        """Make the server's whitelist and ops match the lists here."""
        def names(fname):
            try:
                with open(os.path.join(self.folder, fname), encoding="utf-8") as f:
                    return {p.get("name", "").lower() for p in json.load(f)}
            except (OSError, ValueError):
                return set()
        try:
            have_w, have_o = names("whitelist.json"), names("ops.json")
            want_w = {n.lower(): n for n in self.conf["allowed"]}
            want_o = {n.lower(): n for n in self.conf["ops"]}
            for low, n in want_w.items():
                if low not in have_w:
                    self.send(f"whitelist add {n}")
            for low in have_w - set(want_w):
                self.send(f"whitelist remove {low}")
            for low, n in want_o.items():
                if low not in have_o:
                    self.send(f"op {n}")
            for low in have_o - set(want_o):
                self.send(f"deop {low}")
            self.send("whitelist on" if self.conf["settings"]["whitelist"] else "whitelist off")
            self.send("whitelist reload")
        except Error:
            pass

    def set_player(self, name, allowed=None, op=None):
        name = str(name or "").strip()
        if not re.fullmatch(r"[A-Za-z0-9_]{2,16}", name):
            raise Error("That isn't a Minecraft name (2 to 16 letters, numbers or _).")
        low = name.lower()
        with self.lock:
            if allowed is not None:
                self.conf["allowed"] = [n for n in self.conf["allowed"] if n.lower() != low] + ([name] if allowed else [])
                if not allowed:
                    self.conf["ops"] = [n for n in self.conf["ops"] if n.lower() != low]
            if op is not None:
                self.conf["ops"] = [n for n in self.conf["ops"] if n.lower() != low] + ([name] if op else [])
                if op and low not in {n.lower() for n in self.conf["allowed"]}:
                    self.conf["allowed"].append(name)
            self.save()
        if self.state == "running":
            self.sync_players()

    def kick(self, name):
        self.send(f"kick {name}")

    # ---- settings

    def set_settings(self, changes):
        s = self.conf["settings"]
        if "gamemode" in changes and changes["gamemode"] in ("survival", "creative", "adventure", "spectator"):
            s["gamemode"] = changes["gamemode"]
        if "difficulty" in changes and changes["difficulty"] in ("peaceful", "easy", "normal", "hard"):
            s["difficulty"] = changes["difficulty"]
        for key in ("whitelist", "pvp", "autoStop", "share", "joinPopup", "packRequired"):
            if key in changes:
                s[key] = bool(changes[key])
        if "maxPlayers" in changes:
            s["maxPlayers"] = max(1, min(100, int(changes["maxPlayers"])))
        if "memoryGb" in changes:
            s["memoryGb"] = max(1, min(32, int(changes["memoryGb"])))
        if "backupHours" in changes:
            s["backupHours"] = int(changes["backupHours"]) if int(changes["backupHours"]) in (0, 1, 3, 6, 12, 24) else 6
        if "motd" in changes:
            s["motd"] = str(changes["motd"] or "")[:59]
        if "viewDistance" in changes:
            s["viewDistance"] = max(3, min(32, int(changes["viewDistance"])))
        if "name" in changes and str(changes["name"]).strip():
            self.conf["name"] = str(changes["name"]).strip()[:40]
        self.save()
        self.write_properties()
        if self.state == "running":
            # The ones Minecraft can change while it runs; the rest apply on the next start.
            live = {"gamemode": f"defaultgamemode {s['gamemode']}", "difficulty": f"difficulty {s['difficulty']}"}
            for key, cmd in live.items():
                if key in changes:
                    try:
                        self.send(cmd)
                    except Error:
                        pass
            if "whitelist" in changes:
                self.sync_players()
            if "share" in changes:
                (threading.Thread(target=self.start_tunnel, daemon=True).start() if s["share"] and not self.tunnel else
                 self.stop_tunnel() if not s["share"] else None)

    # ---- backups

    @property
    def backup_dir(self):
        return os.path.join(self.folder, "_backups")

    def world_dirs(self):
        level = "world"
        try:
            with open(os.path.join(self.folder, "server.properties"), encoding="utf-8") as f:
                for line in f:
                    if line.startswith("level-name="):
                        level = line.split("=", 1)[1].strip() or "world"
        except OSError:
            pass
        return [d for d in (level, level + "_nether", level + "_the_end") if os.path.isdir(os.path.join(self.folder, d))]

    def backups(self):
        try:
            files = [f for f in os.listdir(self.backup_dir) if f.endswith(".zip")]
        except OSError:
            return []
        out = []
        for f in sorted(files, reverse=True):
            p = os.path.join(self.backup_dir, f)
            out.append({"file": f, "at": os.path.getmtime(p), "size": os.path.getsize(p)})
        return out

    def backup(self, why="manual"):
        worlds = self.world_dirs()
        if not worlds:
            raise Error("There's no world to back up yet. Start the server once first.")
        with self.lock:
            if self.backing_up:
                raise Error("A backup is already being made.")
            self.backing_up = True
        running = self.state == "running"
        try:
            if running:
                self.send("save-off")
                self.send("save-all flush")
                time.sleep(3)
            os.makedirs(self.backup_dir, exist_ok=True)
            name = time.strftime("%Y-%m-%d %H-%M-%S") + ".zip"
            path = os.path.join(self.backup_dir, name)
            with zipfile.ZipFile(path + ".part", "w", zipfile.ZIP_DEFLATED, compresslevel=5) as z:
                for w in worlds:
                    for dirpath, _dirs, files in os.walk(os.path.join(self.folder, w)):
                        for f in files:
                            if f == "session.lock":
                                continue
                            full = os.path.join(dirpath, f)
                            try:
                                z.write(full, os.path.relpath(full, self.folder))
                            except OSError:
                                pass  # (a file in use: skip it rather than lose the whole backup)
            os.replace(path + ".part", path)
            self.conf["lastBackup"] = _now()
            self.save()
            keep = int(self.conf["settings"].get("keepBackups") or 10)
            for old in self.backups()[keep:]:
                try:
                    os.remove(os.path.join(self.backup_dir, old["file"]))
                except OSError:
                    pass
            mb = os.path.getsize(path) / (1024 * 1024)
            self.add_log(f"Backed up the world ({mb:.1f} MB).", "ok")
            return name
        finally:
            if running:
                try:
                    self.send("save-on")
                except Error:
                    pass
            self.backing_up = False

    def restore(self, fname):
        if self.state != "stopped" and self.state != "error":
            raise Error("Stop the server before you go back to a backup.")
        path = os.path.join(self.backup_dir, os.path.basename(str(fname or "")))
        if not os.path.isfile(path):
            raise Error("That backup is gone.")
        # Keep the world as it is now too, in case.
        if self.world_dirs():
            self.backup("before-restore")
        for w in self.world_dirs():
            shutil.rmtree(os.path.join(self.folder, w), ignore_errors=True)
        with zipfile.ZipFile(path) as z:
            for member in z.namelist():
                target = os.path.realpath(os.path.join(self.folder, member))
                if not target.startswith(os.path.realpath(self.folder) + os.sep):
                    raise Error("That backup looks broken.")
            z.extractall(self.folder)
        self.add_log(f"Went back to the backup from {fname[:-4]}.", "ok")

    def delete_backup(self, fname):
        path = os.path.join(self.backup_dir, os.path.basename(str(fname or "")))
        if os.path.isfile(path):
            os.remove(path)

    # ---- mods and plugins (Modrinth)

    def _facets(self):
        kind = self.conf["kind"]
        if kind == "vanilla":
            raise Error("Vanilla servers can't have mods. Make a Fabric, Forge or Paper server for that.")
        ptype = "plugin" if kind == "paper" else "mod"
        return kind, ptype

    def search_mods(self, query, offset=0):
        kind, ptype = self._facets()
        facets = [[f"project_type:{ptype}"], [f"categories:{LOADER[kind]}"], [f"versions:{self.conf['mc']}"]]
        if ptype == "mod":
            facets.append(["server_side:required", "server_side:optional"])
        q = urllib.parse.urlencode({"query": str(query or "")[:100], "limit": 20, "offset": int(offset or 0),
                                    "index": "relevance" if query else "downloads", "facets": json.dumps(facets)})
        data = get_json(f"{MODRINTH}/search?{q}")
        if ptype == "mod":  # (Modrinth's filter can let "only in your own game" mods through, like Sodium or Iris)
            data["hits"] = [h for h in data.get("hits", []) if h.get("server_side") != "unsupported"]
        have = {m["project"] for m in self.conf["mods"]}
        return [{"id": h["project_id"], "slug": h.get("slug"), "title": h.get("title"), "about": h.get("description", ""),
                 "icon": h.get("icon_url") or "", "downloads": h.get("downloads", 0), "client": h.get("client_side", ""),
                 "author": h.get("author", ""), "installed": h["project_id"] in have} for h in data.get("hits", [])]

    def _best_version(self, project):
        kind, _ = self._facets()
        q = urllib.parse.urlencode({"loaders": json.dumps([LOADER[kind]]), "game_versions": json.dumps([self.conf["mc"]])})
        try:
            versions = get_json(f"{MODRINTH}/project/{urllib.parse.quote(project)}/version?{q}")
        except Error as e:
            if str(e) == "not found":
                raise Error("That mod wasn't found on Modrinth.") from e
            raise
        if not versions:
            return None
        return next((v for v in versions if v.get("version_type") == "release"), versions[0])

    def install_mod(self, project, _seen=None, _dep=False):
        """Add a mod (and the mods it needs) to the server. Returns the names added."""
        seen = _seen if _seen is not None else set()
        if project in seen:
            return []
        seen.add(project)
        if any(m["project"] == project for m in self.conf["mods"]):
            return []
        ver = self._best_version(project)
        if not ver:
            if _dep:
                return []
            raise Error(f"There's no version of that for {self.conf['kind'].title()} {self.conf['mc']}.")
        info = get_json(f"{MODRINTH}/project/{urllib.parse.quote(project)}")
        if info.get("id") and info["id"] != project:  # (asked by its name, like "automodpack": keep its id)
            project = info["id"]
            if any(m["project"] == project for m in self.conf["mods"]):
                return []
        if info.get("server_side") == "unsupported" and self.conf["kind"] != "paper":
            raise Error(f"{info.get('title', 'That mod')} only goes in your own game (it changes graphics or controls), so a server can't use it. Add it in your Minecraft launcher instead.")
        files = ver.get("files") or []
        f = next((x for x in files if x.get("primary")), files[0] if files else None)
        if not f:
            raise Error("That mod has no file to download.")
        fname = re.sub(r'[\\/:*?"<>|]', "_", f["filename"])
        self.fetch_mod(f["url"], fname)
        mod = {"project": project, "title": info.get("title", fname), "icon": info.get("icon_url") or "",
               "version": ver.get("version_number", ""), "versionId": ver["id"], "file": fname, "url": f["url"],
               "sha1": (f.get("hashes") or {}).get("sha1", ""), "sha512": (f.get("hashes") or {}).get("sha512", ""),
               "size": f.get("size", 0), "client": info.get("client_side", "required"),
               "server": info.get("server_side", "required"), "dep": _dep, "off": False, "added": _now(),
               "modId": _jar_info(os.path.join(self.content_dir, fname), fname)[2]}
        with self.lock:
            self.conf["mods"].append(mod)
            self.save()
        added = [mod["title"]]
        for d in ver.get("dependencies") or []:
            if d.get("dependency_type") == "required" and d.get("project_id"):
                try:
                    added += self.install_mod(d["project_id"], seen, True)
                except Error:
                    pass
        return added

    # ---- a live map of the world (BlueMap: a free mod/plugin with its own little web page, shown in the Map tab)

    MAP = "bluemap"

    def map_mod(self):
        return next((m for m in self.conf["mods"] if (m.get("modId") or "").lower() == self.MAP
                     or (m.get("title") or "").lower() == "bluemap"), None)

    @property
    def map_dir(self):
        return os.path.join(self.folder, "plugins", "BlueMap") if self.conf["kind"] == "paper" else os.path.join(self.folder, "config", "bluemap")

    def set_map(self, on):
        if self.conf["kind"] == "vanilla":
            raise Error("The map needs a Fabric, Forge or Paper server (Vanilla can't have mods).")
        m = self.map_mod()
        if on and not m:
            try:
                self.install_mod(self.MAP)
            except Error as e:
                raise Error(f"BlueMap isn't out for {self.conf['kind'].title()} {self.conf['mc']} yet. ({e})") from None
            if not self.conf.get("mapPort"):
                self.conf["mapPort"] = free_port(8100, {self.conf.get("port"), self.conf.get("packPort")})
                self.save()
            self.fix_map_config()
        elif not on and m:
            self.remove_mod(m["project"])

    _map_fixing = False

    def _fix_map_late(self):
        try:
            for _ in range(20):  # (BlueMap may still be writing its files)
                time.sleep(1)
                if os.path.isfile(os.path.join(self.map_dir, "core.conf")):
                    self.fix_map_config()
                    break
            else:
                return
            if self.state == "running":
                self.send("bluemap reload")
            else:  # (still starting: reload as soon as it's ready)
                for _ in range(300):
                    time.sleep(1)
                    if self.state == "running":
                        self.send("bluemap reload")
                        break
                    if self.state not in ("starting",):
                        return
            self.add_log("Fixed the map: BlueMap downloads what it needs now, then draws your world (the first time takes a while).", "info")
        finally:
            self._map_fixing = False

    def fix_map_config(self, made_now=False):
        """BlueMap may download the game's textures (it asks first) and uses this server's own map port.
        Returns True when a file changed (then "bluemap reload" makes it read them again)."""
        if not self.conf.get("mapPort"):
            self.conf["mapPort"] = free_port(8100, {self.conf.get("port"), self.conf.get("packPort")})
            self.save()
        changed = False
        for name, fix in (("core.conf", lambda t: re.sub(r"(?m)^(\s*accept-download\s*:\s*)false\b", r"\1true", t)),
                          ("webserver.conf", lambda t: re.sub(r"(?m)^(\s*port\s*:\s*)\d+", rf"\g<1>{self.conf['mapPort']}", t))):
            path = os.path.join(self.map_dir, name)
            if not os.path.isfile(path):
                continue  # (BlueMap writes them the first time it runs; they're fixed right after)
            try:
                with open(path, encoding="utf-8") as f:
                    old = f.read()
                new = fix(old)
                if new != old:
                    with open(path, "w", encoding="utf-8") as f:
                        f.write(new)
                    changed = True
            except OSError:
                pass
        if changed and made_now:
            self.add_log("The map is set up. It draws your world in the background (the first time takes a while).", "info")
        return changed

    # ---- players: who has played here, and their numbers (from the world's own stats files)

    def player_stats(self):
        worlds = self.world_dirs()
        names = {}
        try:
            with open(os.path.join(self.folder, "usercache.json"), encoding="utf-8") as f:
                names = {u.get("uuid", ""): u.get("name", "") for u in json.load(f)}
        except (OSError, ValueError, TypeError, AttributeError):
            pass
        out = {}
        stats_dir = os.path.join(self.folder, worlds[0], "stats") if worlds else ""
        for f in (os.listdir(stats_dir) if stats_dir and os.path.isdir(stats_dir) else []):
            if not f.endswith(".json"):
                continue
            uid = f[:-5]
            try:
                with open(os.path.join(stats_dir, f), encoding="utf-8") as fh:
                    st = (json.load(fh).get("stats") or {})
            except (OSError, ValueError):
                continue
            c = st.get("minecraft:custom") or {}
            walked = sum(c.get(f"minecraft:{k}", 0) for k in ("walk_one_cm", "sprint_one_cm", "crouch_one_cm", "swim_one_cm",
                                                               "walk_on_water_one_cm", "walk_under_water_one_cm"))
            name = names.get(uid) or uid[:8]
            out[name.lower()] = {"name": name, "playMin": round(c.get("minecraft:play_time", c.get("minecraft:play_one_minute", 0)) / 20 / 60),
                                 "deaths": c.get("minecraft:deaths", 0), "mobs": c.get("minecraft:mob_kills", 0),
                                 "walkedKm": round(walked / 100000, 1)}
        seen = self.conf.get("seen") or {}
        for n, at in seen.items():
            out.setdefault(n.lower(), {"name": n, "playMin": 0, "deaths": 0, "mobs": 0, "walkedKm": 0})
        for p in out.values():
            p["seen"] = next((at for n, at in seen.items() if n.lower() == p["name"].lower()), 0)
            p["online"] = any(n.lower() == p["name"].lower() for n in self.players)
        return {"players": sorted(out.values(), key=lambda p: (not p["online"], -p["playMin"], -p["seen"])),
                "days": dict(self.conf.get("days") or {})}

    # ---- the world: download it, use another one, or start fresh

    def world_info(self):
        worlds = self.world_dirs()
        info = {"name": worlds[0] if worlds else "", "size": sum(_dir_size(os.path.join(self.folder, w)) for w in worlds),
                "seed": "", "made": 0, "singleplayer": _singleplayer_worlds()}
        if worlds:
            level = os.path.join(self.folder, worlds[0], "level.dat")
            info["seed"] = _level_seed(level)
            try:
                info["made"] = os.path.getctime(os.path.join(self.folder, worlds[0]))
            except OSError:
                pass
        return info

    def download_world(self, dest_dir):
        worlds = self.world_dirs()
        if not worlds:
            raise Error("There's no world yet. Start the server once first.")
        if self.state == "running":
            self.send("save-all flush")
            time.sleep(3)
        os.makedirs(dest_dir, exist_ok=True)
        base = re.sub(r'[\\/:*?"<>|]', "_", self.conf.get("name", "Server"))[:40] or "Server"
        path = os.path.join(dest_dir, f"{base} world.zip")
        n = 2
        while os.path.exists(path):
            path = os.path.join(dest_dir, f"{base} world ({n}).zip")
            n += 1
        main = worlds[0]
        with zipfile.ZipFile(path + ".part", "w", zipfile.ZIP_DEFLATED, compresslevel=5) as z:
            # (laid out like a singleplayer world: open the zip into .minecraft/saves and play it)
            for w in worlds:
                inner = {main: "", main + "_nether": "DIM-1", main + "_the_end": "DIM1"}.get(w, w)
                root = os.path.join(self.folder, w)
                if w != main and os.path.isdir(os.path.join(root, inner)):
                    root = os.path.join(root, inner)  # (Paper keeps the nether in world_nether/DIM-1)
                for dirpath, _dirs, files in os.walk(root):
                    for f in files:
                        if f == "session.lock":
                            continue
                        full = os.path.join(dirpath, f)
                        rel = os.path.relpath(full, root)
                        try:
                            z.write(full, os.path.join(base, inner, rel) if inner else os.path.join(base, rel))
                        except OSError:
                            pass
        os.replace(path + ".part", path)
        return path

    def _replace_world(self, src_dir, why):
        """Put the world in src_dir (a folder with level.dat) in place of this server's world."""
        if self.state not in ("stopped", "error"):
            raise Error("Stop the server first.")
        if not os.path.isfile(os.path.join(src_dir, "level.dat")):
            raise Error("That isn't a Minecraft world (it has no level.dat).")
        if self.world_dirs():
            self.backup(why)
        level = self.world_dirs()[0] if self.world_dirs() else "world"
        for w in self.world_dirs():
            shutil.rmtree(os.path.join(self.folder, w), ignore_errors=True)
        shutil.copytree(src_dir, os.path.join(self.folder, level), ignore=shutil.ignore_patterns("session.lock"))
        for k in ("seed", "type"):
            self.conf.get("world", {}).pop(k, None)
        self.save()

    def use_singleplayer(self, folder_name):
        saves = _saves_dir()
        src = os.path.join(saves, os.path.basename(str(folder_name or "")))
        if not saves or not os.path.isdir(src):
            raise Error("That world is gone.")
        self._replace_world(src, "before-new-world")
        self.add_log(f"Now using your world \"{os.path.basename(src)}\". The old one is in Backups.", "ok")

    def add_world_file(self, name, stream, length):
        if not str(name or "").lower().endswith(".zip"):
            _drain(stream, length)
            raise Error("Worlds come as .zip files. Zip the world folder first, or pick one of your singleplayer worlds.")
        if self.state not in ("stopped", "error"):
            _drain(stream, length)
            raise Error("Stop the server first.")
        tmp = os.path.join(self.folder, "_upload")
        shutil.rmtree(tmp, ignore_errors=True)
        os.makedirs(tmp)
        try:
            zpath = os.path.join(tmp, "world.zip")
            left = length
            with open(zpath, "wb") as out:
                while left > 0:
                    chunk = stream.read(min(1 << 20, left))
                    if not chunk:
                        break
                    out.write(chunk)
                    left -= len(chunk)
            try:
                with zipfile.ZipFile(zpath) as z:
                    root = os.path.realpath(os.path.join(tmp, "x"))
                    for member in z.namelist():
                        if not os.path.realpath(os.path.join(root, member)).startswith(root + os.sep) and member.strip("/"):
                            raise Error("That zip looks broken.")
                    z.extractall(root)
            except zipfile.BadZipFile:
                raise Error("That .zip file is broken.") from None
            found = None
            for dirpath, _dirs, files in os.walk(os.path.join(tmp, "x")):
                if "level.dat" in files:
                    found = dirpath
                    break
            if not found:
                raise Error("There's no Minecraft world in that zip (no level.dat).")
            self._replace_world(found, "before-new-world")
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        self.add_log(f"Now using the world from {name}. The old one is in Backups.", "ok")
        return name

    def new_world(self, seed, kind):
        if self.state not in ("stopped", "error"):
            raise Error("Stop the server first.")
        if kind not in ("normal", "flat", "large_biomes", "amplified"):
            raise Error("Pick a world type.")
        if self.world_dirs():
            self.backup("before-new-world")
        for w in self.world_dirs():
            shutil.rmtree(os.path.join(self.folder, w), ignore_errors=True)
        self.conf["world"] = {"seed": str(seed or "").strip()[:60], "type": kind}
        self.save()
        self.write_properties()
        self.add_log("Made room for a new world. It's made the next time you start the server. The old one is in Backups.", "ok")

    # ---- a resource pack: players get it when they join (from Modrinth, or your own .zip)

    def search_packs(self, query, offset=0):
        facets = [["project_type:resourcepack"], [f"versions:{self.conf['mc']}"]]
        q = urllib.parse.urlencode({"query": str(query or "")[:100], "limit": 20, "offset": int(offset or 0),
                                    "index": "relevance" if query else "downloads", "facets": json.dumps(facets)})
        data = get_json(f"{MODRINTH}/search?{q}")
        return [{"id": h["project_id"], "title": h.get("title"), "about": h.get("description", ""), "icon": h.get("icon_url") or "",
                 "downloads": h.get("downloads", 0), "author": h.get("author", "")} for h in data.get("hits", [])]

    def set_pack(self, project):
        q = urllib.parse.urlencode({"game_versions": json.dumps([self.conf["mc"]])})
        versions = get_json(f"{MODRINTH}/project/{urllib.parse.quote(project)}/version?{q}")
        if not versions:
            raise Error(f"That pack isn't made for Minecraft {self.conf['mc']}.")
        ver = next((v for v in versions if v.get("version_type") == "release"), versions[0])
        files = ver.get("files") or []
        f = next((x for x in files if x.get("primary")), files[0] if files else None)
        if not f or not (f.get("hashes") or {}).get("sha1"):
            raise Error("That pack has no file to send.")
        info = get_json(f"{MODRINTH}/project/{urllib.parse.quote(project)}")
        self._drop_own_pack()
        self.conf["pack"] = {"project": info.get("id", project), "title": info.get("title", f["filename"]), "icon": info.get("icon_url") or "",
                             "url": f["url"], "sha1": f["hashes"]["sha1"], "size": f.get("size", 0), "own": False}
        self.save()
        return self.conf["pack"]["title"]

    def add_pack_file(self, name, stream, length):
        name = os.path.basename(str(name or "")).strip()
        if not name.lower().endswith(".zip"):
            _drain(stream, length)
            raise Error("Resource packs are .zip files.")
        if length > 250 * 1024 * 1024:
            _drain(stream, length)
            raise Error("That pack is too big. Minecraft takes packs up to 250 MB.")
        fname = re.sub(r'[\\/:*?"<>|\s]+', "_", name)[:80]
        folder = os.path.join(self.folder, "vaulthub-pack")
        os.makedirs(folder, exist_ok=True)
        tmp = os.path.join(folder, fname + ".part")
        left = length
        with open(tmp, "wb") as out:
            while left > 0:
                chunk = stream.read(min(1 << 20, left))
                if not chunk:
                    break
                out.write(chunk)
                left -= len(chunk)
        try:
            with zipfile.ZipFile(tmp) as z:
                if not any(n.rstrip("/").split("/")[-1] == "pack.mcmeta" and n.count("/") <= 1 for n in z.namelist()):
                    raise Error("That .zip isn't a resource pack (it has no pack.mcmeta).")
        except zipfile.BadZipFile:
            os.remove(tmp)
            raise Error("That .zip file is broken.") from None
        except Error:
            os.remove(tmp)
            raise
        self._drop_own_pack()
        os.replace(tmp, os.path.join(folder, fname))
        if not self.conf.get("packPort"):
            self.conf["packPort"] = free_port(25700, {self.conf.get("port")})
        self.conf["pack"] = {"title": name[:-4], "file": fname, "sha1": file_sha1(os.path.join(folder, fname)),
                             "size": length, "own": True, "icon": ""}
        self.save()
        threading.Thread(target=self.host_pack, daemon=True).start()
        return self.conf["pack"]["title"]

    def _drop_own_pack(self):
        old = self.conf.get("pack") or {}
        self.conf.pop("packUrl", None)
        if old.get("own"):
            try:
                os.remove(os.path.join(self.folder, "vaulthub-pack", old["file"]))
            except OSError:
                pass

    def remove_pack(self):
        self._drop_own_pack()
        _PackHost.stop(self.conf.get("packPort"))
        self.conf.pop("pack", None)
        self.save()

    def host_pack(self):
        """Your own pack file: a tiny web server on this PC, reached through playit.gg like the game."""
        pack = self.conf.get("pack") or {}
        path = os.path.join(self.folder, "vaulthub-pack", pack.get("file", ""))
        if not pack.get("own") or not os.path.isfile(path):
            return
        port = int(self.conf.get("packPort") or 0)
        try:
            _PackHost.start(port, path)
        except OSError:
            self.add_log("The resource pack couldn't be shared (its port is busy).", "warn")
            return
        if not PLAYIT.secret():
            self.pack_note = "Set up the free address first, so friends can get the pack."
            return
        try:
            addr = PLAYIT.address_for(self, port, "tcp", "playitPackTunnel")
        except Error as e:
            self.pack_note = str(e)
            return
        finally:
            if self.state not in ("running", "starting"):
                PLAYIT.done_with(self)
        if addr:
            url = f"http://{addr}/{urllib.parse.quote(pack['file'])}"
            if url != self.conf.get("packUrl"):
                self.conf["packUrl"] = url
                self.save()
                if self.state in ("running", "starting"):
                    self.add_log("The resource pack is ready. Restart the server so players get it.", "info")
            self.pack_note = ""

    def add_mod_file(self, name, stream, length):
        """(Dragged in) a mod or plugin file you already have. Returns its name."""
        kind = self.conf.get("kind")
        if kind == "vanilla":
            _drain(stream, length)
            raise Error("A plain Minecraft server can't use mods. Make a Fabric, Forge or Paper server for those.")
        fname = re.sub(r'[\\/:*?"<>|]', "_", os.path.basename(str(name or "")))[:120]
        if not fname.lower().endswith(".jar"):
            _drain(stream, length)
            raise Error(f"{fname or 'That file'} isn't a mod. Mods and plugins are .jar files.")
        if length <= 0 or length > 500_000_000:
            _drain(stream, length)
            raise Error("That file is empty or too big.")
        os.makedirs(self.content_dir, exist_ok=True)
        path = os.path.join(self.content_dir, fname)
        with open(path + ".part", "wb") as f:
            left = length
            while left > 0:
                chunk = stream.read(min(1 << 20, left))
                if not chunk:
                    break
                f.write(chunk)
                left -= len(chunk)
        if left > 0:
            os.remove(path + ".part")
            raise Error("The file didn't arrive in one piece. Try again.")
        title, client, mod_id = _jar_info(path + ".part", fname)
        if not title:
            os.remove(path + ".part")
            raise Error(f"{fname} doesn't look like a mod or plugin.")
        os.replace(path + ".part", path)
        with self.lock:
            key = "file:" + fname.lower()
            self.conf["mods"] = [m for m in self.conf["mods"] if m["project"] != key]
            self.conf["mods"].append({"project": key, "title": title, "icon": "", "version": "", "versionId": "",
                                      "file": fname, "url": "", "sha1": file_sha1(path), "sha512": "",
                                      "size": length, "client": client, "own": True, "modId": mod_id, "added": _now()})
            self.save()
        if self.state in ("running", "starting"):
            self.add_log(f"Added {title}. Restart the server to use it.", "info")
        return title

    def fetch_mod(self, url, fname):
        os.makedirs(self.content_dir, exist_ok=True)
        download(url, os.path.join(self.content_dir, fname), limit=500_000_000)

    def _mod(self, project):
        m = next((m for m in self.conf["mods"] if m["project"] == project), None)
        if not m:
            raise Error("That mod isn't on this server.")
        return m

    def content_move(self, src, dst):
        src, dst = os.path.join(self.content_dir, src), os.path.join(self.content_dir, dst)
        if os.path.isfile(src):
            os.replace(src, dst)

    def content_remove(self, name):
        try:
            os.remove(os.path.join(self.content_dir, name))
        except OSError:
            pass

    def toggle_mod(self, project, on):
        m = self._mod(project)
        if on and m.get("off"):
            self.content_move(m["file"] + ".disabled", m["file"])
            m["off"] = False
        elif not on and not m.get("off"):
            self.content_move(m["file"], m["file"] + ".disabled")
            m["off"] = True
        self.save()

    def remove_mod(self, project):
        m = self._mod(project)
        for p in (m["file"], m["file"] + ".disabled"):
            self.content_remove(p)
        with self.lock:
            self.conf["mods"] = [x for x in self.conf["mods"] if x["project"] != project]
            self.save()

    # ---- a mod's own settings (its files in config/, or plugins/<name>/ for Paper)

    CONFIG_EXT = (".json", ".json5", ".toml", ".properties", ".yml", ".yaml", ".cfg", ".conf", ".txt", ".ini")

    def mod_configs(self, project):
        m = self._mod(project)
        key = lambda t: re.sub(r"[^a-z0-9]", "", str(t or "").lower())  # noqa: E731
        names = {k for k in (key(m.get("modId")), key(m.get("title")), key(m.get("title", "").split(" ")[0])) if len(k) > 2}
        out = []
        roots = [os.path.join(self.folder, "plugins")] if self.conf.get("kind") == "paper" else [os.path.join(self.folder, "config")]
        for root in roots:
            if not os.path.isdir(root):
                continue
            for dirpath, dirs, files in os.walk(root):
                depth = os.path.relpath(dirpath, root).count(os.sep)
                if depth > 2:
                    dirs[:] = []
                    continue
                rel_dir = os.path.relpath(dirpath, root)
                in_named_dir = rel_dir != "." and any(n in key(rel_dir.split(os.sep)[0]) for n in names)
                for f in files:
                    if not f.lower().endswith(self.CONFIG_EXT):
                        continue
                    if in_named_dir or any(n in key(os.path.splitext(f)[0]) for n in names):
                        path = os.path.join(dirpath, f)
                        out.append({"path": os.path.relpath(path, self.folder).replace(os.sep, "/"), "size": os.path.getsize(path)})
        return sorted(out, key=lambda x: (x["path"].count("/"), x["path"]))[:30]

    def _config_path(self, rel):
        rel = str(rel or "").replace("\\", "/")
        if not rel.startswith(("config/", "plugins/")) or not rel.lower().endswith(self.CONFIG_EXT):
            raise Error("VaultHub can only open settings files.")
        path = os.path.realpath(os.path.join(self.folder, rel))
        if not any(path.startswith(os.path.realpath(os.path.join(self.folder, d)) + os.sep) for d in ("config", "plugins")):
            raise Error("VaultHub can only open settings files.")
        return path

    def config_read(self, rel):
        path = self._config_path(rel)
        if os.path.getsize(path) > 1_000_000:
            raise Error("That file is too big to edit here. Use Open folder instead.")
        with open(path, encoding="utf-8", errors="replace") as f:
            return f.read()

    def config_easy(self, rel):
        """(3.21.0) A settings file as plain settings for the Easy view."""
        text = self.config_read(rel)
        try:
            return {"settings": modconfig.public(modconfig.parse(rel, text)), "text": text}
        except modconfig.ConfigError as e:
            return {"settings": None, "why": str(e), "text": text}

    def config_set(self, rel, values):
        """(3.21.0) Save changed settings from the Easy view (only their values change in the file)."""
        text = self.config_read(rel)
        try:
            new = modconfig.apply(rel, text, values if isinstance(values, dict) else {})
        except modconfig.ConfigError as e:
            raise Error(str(e)) from None
        self.config_write(rel, new)
        return new

    def dh_guide(self):
        """(3.21.0) Where the Distant Horizons setup is."""
        with self.lock:
            log = list(self.log)
        pregen = modconfig.dh_pregen(log)
        if pregen["state"] == "idle" and self.conf.get("dhPregenDone"):
            pregen = {"state": "done"}
        has_file = os.path.isfile(os.path.join(self.folder, *modconfig.DH_FILE.split("/")))
        return {"pregen": pregen, "hasFile": has_file, "file": modconfig.DH_FILE, "cores": os.cpu_count() or 4,
                "key": modconfig.DH_KEY_SETTINGS, "done": bool(self.conf.get("dhPregenDone"))}

    def dh_pregen(self, go, radius=256):
        if go:
            radius = max(32, min(4096, int(radius or 256)))
            self.send(f"dh pregen start minecraft:overworld 0 0 {radius}")
        else:
            self.send("dh pregen stop")

    def config_write(self, rel, text):
        path = self._config_path(rel)
        if not os.path.isfile(path):
            raise Error("That file is gone.")
        text = str(text)
        if path.lower().endswith(".json"):
            try:
                json.loads(text)
            except ValueError as e:
                raise Error(f"That isn't valid JSON anymore (line {getattr(e, 'lineno', '?')}). Check for a missing comma or quote.") from None
        shutil.copy2(path, path + ".vaulthub-backup")
        with open(path + ".tmp", "w", encoding="utf-8", newline="") as f:
            f.write(text)
        os.replace(path + ".tmp", path)

    def check_updates(self):
        """The mods that have a newer version for this server."""
        out = []
        for m in self.conf["mods"]:
            if m.get("own"):
                continue
            try:
                v = self._best_version(m["project"])
            except Error:
                continue
            if v and v["id"] != m["versionId"]:
                out.append({"project": m["project"], "title": m["title"], "from": m["version"], "to": v.get("version_number", "")})
        return out

    def update_mod(self, project):
        m = self._mod(project)
        off = m.get("off")
        self.remove_mod(project)
        try:
            self.install_mod(project)
        except Error:
            raise
        if off:
            self.toggle_mod(project, False)

    def modpack(self, dest_dir):
        """A Modrinth modpack (.mrpack) of the mods friends need in their own game, for the Modrinth app,
        Prism Launcher or CurseForge to open. Returns its path."""
        kind = self.conf["kind"]
        if kind not in ("fabric", "forge"):
            raise Error("Only Fabric and Forge servers need a modpack. Paper plugins work without one.")
        files, own = [], []
        for m in self.conf["mods"]:
            if m.get("own") and not m.get("off") and m.get("client") != "unsupported":
                own.append(m["file"])  # (dragged-in files go inside the pack itself)
                continue
            if m.get("off") or m.get("client") == "unsupported" or not m.get("sha512"):
                continue
            files.append({"path": f"mods/{m['file']}", "hashes": {"sha1": m["sha1"], "sha512": m["sha512"]},
                          "env": {"client": "optional" if m.get("client") == "optional" else "required", "server": "unsupported"},
                          "downloads": [m["url"]], "fileSize": int(m.get("size") or 0)})
        if not files and not own:
            raise Error("None of this server's mods are needed in your friends' games.")
        deps = {"minecraft": self.conf["mc"]}
        deps["fabric-loader" if kind == "fabric" else "forge"] = self.conf.get("loaderVersion", "")
        index = {"formatVersion": 1, "game": "minecraft", "versionId": time.strftime("%Y.%m.%d"),
                 "name": self.conf.get("name", "Server"), "summary": "Made with VaultHub, to join the server.",
                 "files": files, "dependencies": deps}
        os.makedirs(dest_dir, exist_ok=True)
        safe = re.sub(r'[\\/:*?"<>|]', "_", self.conf.get("name", "Server"))
        path = os.path.join(dest_dir, f"{safe} modpack.mrpack")
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("modrinth.index.json", json.dumps(index, indent=1))
            for fname in own:
                src = os.path.join(self.content_dir, fname)
                if os.path.isfile(src):
                    z.write(src, f"overrides/mods/{fname}")
        return path

    # ---- every minute or so

    def sample(self):
        """(Every 10 s while running) how the server is doing: speed, CPU, memory, players."""
        proc = self.proc
        if self.state != "running" or not proc:
            return
        self.mem_mb = _memory_mb(proc.pid)
        cpu, now = _cpu_seconds(proc.pid), time.time()
        if cpu is not None:
            if self._cpu_last:
                used, wall = cpu - self._cpu_last[0], now - self._cpu_last[1]
                if wall > 0:
                    self.stats["cpu"] = max(0, min(100, round(used / wall / (os.cpu_count() or 1) * 100)))
            self._cpu_last = (cpu, now)
        if not self._no_tps:
            self._ask_tps = _now()
            try:
                self.send("tps" if self.conf.get("kind") == "paper" else "tick query")
            except Error:
                pass
        self.stats["peak"] = max(self.stats.get("peak", 0), len(self.players))
        if self.players:  # (the Players tab's "this week": minutes played per day, by everyone together)
            days = self.conf.setdefault("days", {})
            today = time.strftime("%Y-%m-%d")
            days[today] = days.get(today, 0) + 10 * len(self.players)
            for d in sorted(days)[:-14]:
                days.pop(d, None)
            seen = self.conf.setdefault("seen", {})
            for name in self.players:
                seen[name] = _now()
            if int(_now()) % 60 < 10:
                self.save()
        h = self.stats.setdefault("history", [])
        h.append([int(_now()), len(self.players), self.stats.get("cpu"), self.mem_mb, self.stats.get("tps")])
        del h[:-90]  # (15 minutes)
        if not self.stats.get("worldAt") or _now() - self.stats["worldAt"] > 300:
            self.stats["worldAt"] = _now()
            self.stats["worldMb"] = round(sum(_dir_size(d) for d in self.world_dirs()) / 1e6)

    # ---- (3.19.0) lag finder (lagfinder.py does the looking)

    def view_distance(self):
        if self.conf["settings"].get("viewDistance"):
            return int(self.conf["settings"]["viewDistance"])
        try:
            with open(os.path.join(self.folder, "server.properties"), encoding="utf-8") as f:
                m = re.search(r"^view-distance=(\d+)", f.read(), re.M)
            return int(m.group(1)) if m else 10
        except (OSError, ValueError):
            return 10

    def has_spark(self):
        """The free spark profiler: a mod/plugin here, or built into Paper since 1.21."""
        if "spark" in self.loaded or any((m.get("modId") or "").lower() == "spark" and not m.get("off") for m in self.conf["mods"]):
            return True
        return self.conf.get("kind") == "paper" and _vkey(self.conf.get("mc", "0")) >= _vkey("1.21")

    def lag_check(self):
        if self.state != "running":
            raise Error("Start the server first. The lag finder looks at it while it runs.")
        if self.conf.get("game", "minecraft") != "minecraft":
            raise Error("The lag finder works for Minecraft servers.")
        with self.lock:
            if self.lag_busy:
                return
            self.lag_busy = {"step": "Starting...", "progress": 0}

        def work():
            try:
                self.lag = lagfinder.run(self, lambda text, p: self.lag_busy.update(step=text, progress=p))
            except Error as e:
                self.lag = {"at": _now(), "error": str(e)}
            except Exception:  # noqa: BLE001 (a check never breaks the server)
                self.lag = {"at": _now(), "error": "The check didn't finish. Try again."}
            finally:
                self.lag_busy = None
        threading.Thread(target=work, daemon=True).start()

    LAG_FIXES = {"clear-items": "kill @e[type=minecraft:item]", "clear-xp": "kill @e[type=minecraft:experience_orb]",
                 "clear-arrows": "kill @e[type=#minecraft:arrows]"}

    def lag_fix(self, what, value=None):
        if what in self.LAG_FIXES:
            self.send(self.LAG_FIXES[what])
            if self.lag:
                self.lag["findings"] = [f for f in self.lag.get("findings", []) if (f.get("fix") or {}).get("do") != what]
            return "Done! They're gone."
        if what == "more-ram":
            self.set_settings({"memoryGb": int(value or 6)})
        elif what == "view-8":
            self.set_settings({"viewDistance": 8})
        else:
            raise Error("Unknown fix.")
        if self.lag:
            self.lag["findings"] = [f for f in self.lag.get("findings", []) if (f.get("fix") or {}).get("do") != what]
        return "Saved. It takes effect the next time the server starts."

    def spark_report(self):
        if self.state != "running":
            raise Error("Start the server first.")
        if not self.has_spark():
            raise Error("Add spark to the server first (it's free), then start it again.")
        if self.spark.get("busy") and _now() - self.spark.get("at", 0) < 90:
            return
        self.spark = {"busy": True, "at": _now(), "url": ""}
        self.send("spark profiler start --timeout 30")

    def lag_state(self):
        sp = dict(self.spark)
        if sp.get("busy") and _now() - sp.get("at", 0) > 90:  # (spark never answered)
            self.spark = sp = {"error": "spark didn't send a report. Is it up to date?"}
        return {"busy": self.lag_busy, "result": self.lag, "spark": sp, "hasSpark": self.has_spark()}

    def mod_status(self, m):
        """running / off / next (added after it started) / missing (didn't load) / trouble / unknown"""
        if m.get("off"):
            return "off", ""
        mid = (m.get("modId") or "").lower()
        if self.state not in ("running", "starting"):
            return "", ""
        if self.started and float(m.get("added") or 0) > self.started:
            return "next", ""
        if mid and mid in self.mod_trouble:
            return "trouble", self.mod_trouble[mid]
        if self.state == "running" and mid and self.loaded:
            return ("running", "") if mid in self.loaded else ("missing", "")
        return ("running", "") if self.state == "running" else ("", "")

    def tick(self):
        s = self.conf["settings"]
        if self.state == "running":
            if s.get("autoStop") and not self.players and self.empty_since and _now() - self.empty_since > EMPTY_STOP:
                self.stop(why="Nobody played for 30 minutes, so the server is stopping to save power.")
                return
            hours = int(s.get("backupHours") or 0)
            since = float(self.conf.get("lastBackup") or 0) or self.ready_at
            if hours and not self.backing_up and _now() - since > hours * 3600 and self.world_dirs():
                try:
                    self.backup("auto")
                except Error:
                    pass


def _drain(stream, length):
    """(3.19.0) Reads (and drops) an upload that can't be used, a bit at a time: a big world zip sent
    while the server runs used to be read into memory in one go."""
    left = max(0, int(length or 0))
    while left > 0:
        chunk = stream.read(min(1 << 20, left))
        if not chunk:
            break
        left -= len(chunk)


def _jar_info(path, fname):
    """A .jar's name, whether friends need it too, and the id the server knows it by:
    (title, "required"/"unsupported", id), or ("", "", "") if it isn't a mod or plugin at all."""
    stem = re.sub(r"[-_ ]?(mc)?\d[\w.+-]*$", "", fname[:-4]) or fname[:-4]
    try:
        with zipfile.ZipFile(path) as z:
            names = set(z.namelist())
            if "fabric.mod.json" in names:
                info = json.loads(z.read("fabric.mod.json").decode("utf-8", "replace"), strict=False)
                return (info.get("name") or stem, "unsupported" if info.get("environment") == "server" else "required",
                        str(info.get("id") or ""))
            if "quilt.mod.json" in names:
                info = json.loads(z.read("quilt.mod.json").decode("utf-8", "replace"), strict=False)
                return stem, "required", str((info.get("quilt_loader") or {}).get("id") or "")
            for toml in ("META-INF/mods.toml", "META-INF/neoforge.mods.toml"):
                if toml in names:
                    text = z.read(toml).decode("utf-8", "replace")
                    m = re.search(r'displayName\s*=\s*"([^"]+)"', text)
                    i = re.search(r'modId\s*=\s*"([^"]+)"', text)
                    return (m.group(1) if m else stem), "required", (i.group(1) if i else "")
            for meta in ("plugin.yml", "paper-plugin.yml"):
                if meta in names:
                    m = re.search(r"^name:\s*['\"]?([^'\"\n]+)", z.read(meta).decode("utf-8", "replace"), re.M)
                    name = m.group(1).strip() if m else stem
                    return name, "unsupported", name
            return stem, "required", ""  # (an older kind of mod: let it in)
    except (zipfile.BadZipFile, OSError, ValueError, KeyError):
        return "", "", ""


def _saves_dir():
    base = os.environ.get("APPDATA") or os.path.expanduser("~")
    path = os.path.join(base, ".minecraft", "saves")
    return path if os.path.isdir(path) else ""


def _singleplayer_worlds():
    """Your own Minecraft worlds (the launcher's saves folder), newest played first."""
    saves = _saves_dir()
    out = []
    for d in (os.listdir(saves) if saves else []):
        level = os.path.join(saves, d, "level.dat")
        if os.path.isfile(level):
            out.append({"folder": d, "played": os.path.getmtime(level)})
    return sorted(out, key=lambda w: -w["played"])[:12]


def _level_seed(path):
    """The world's seed, read from level.dat (gzipped NBT: the long called "seed", or "RandomSeed" in old worlds)."""
    import gzip
    import struct
    try:
        with gzip.open(path) as f:
            data = f.read(4_000_000)
    except (OSError, EOFError):
        return ""
    for name in (b"seed", b"RandomSeed"):
        tag = b"\x04" + struct.pack(">H", len(name)) + name
        i = data.find(tag)
        if i >= 0 and i + len(tag) + 8 <= len(data):
            return str(struct.unpack(">q", data[i + len(tag):i + len(tag) + 8])[0])
    return ""


def _dir_size(path):
    total = 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            try:
                total += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return total


def _cpu_seconds(pid):
    """How much CPU time a process has used so far (seconds), or None."""
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes
        k32 = ctypes.windll.kernel32
        h = k32.OpenProcess(0x1000, False, int(pid))  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return None
        try:
            c, e, kt, ut = (wintypes.FILETIME() for _ in range(4))
            if not k32.GetProcessTimes(h, ctypes.byref(c), ctypes.byref(e), ctypes.byref(kt), ctypes.byref(ut)):
                return None
            ft = lambda f: (f.dwHighDateTime << 32 | f.dwLowDateTime) / 1e7  # noqa: E731
            return ft(kt) + ft(ut)
        finally:
            k32.CloseHandle(h)
    if IS_MAC:  # (Mac version) ps says it as [[hh:]mm:]ss.xx
        try:
            text = subprocess.run(["ps", "-o", "time=", "-p", str(int(pid))], capture_output=True, timeout=3).stdout.decode().strip()
            days, _, rest = text.rpartition("-")
            total = 0.0
            for part in rest.split(":"):
                total = total * 60 + float(part)
            return total + int(days or 0) * 86400 if text else None
        except (OSError, ValueError, subprocess.SubprocessError):
            return None
    try:
        with open(f"/proc/{pid}/stat") as f:
            parts = f.read().rsplit(")", 1)[1].split()
        return (int(parts[11]) + int(parts[12])) / os.sysconf("SC_CLK_TCK")
    except (OSError, ValueError, IndexError):
        return None


def _memory_mb(pid):
    if IS_MAC:  # (Mac version)
        try:
            return int(subprocess.run(["ps", "-o", "rss=", "-p", str(int(pid))], capture_output=True, timeout=3).stdout or 0) // 1024
        except (OSError, ValueError, subprocess.SubprocessError):
            return 0
    if os.name != "nt":
        try:
            with open(f"/proc/{pid}/status") as f:
                for line in f:
                    if line.startswith("VmRSS:"):
                        return int(line.split()[1]) // 1024
        except OSError:
            return 0
        return 0
    # (3.19.0) asked from Windows directly: this used to start tasklist.exe every 10 s per running server
    import ctypes
    from ctypes import wintypes

    class PMC(ctypes.Structure):
        _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD), ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t), ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t), ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t), ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t)]
    k32 = ctypes.windll.kernel32
    h = k32.OpenProcess(0x1000, False, int(pid))  # PROCESS_QUERY_LIMITED_INFORMATION
    if not h:
        return 0
    try:
        pmc = PMC()
        pmc.cb = ctypes.sizeof(PMC)
        ok = ctypes.windll.psapi.GetProcessMemoryInfo(h, ctypes.byref(pmc), pmc.cb)
        return int(pmc.WorkingSetSize) // 2**20 if ok else 0
    except (OSError, AttributeError):
        return 0
    finally:
        k32.CloseHandle(h)


# ---------------------------------------------------------------- the address for friends (playit.gg)
#
# playit.gg gives a free address that reaches this PC (no router setup, no card). VaultHub uses playit's
# own signed program (playitd) from its GitHub releases, and talks to api.playit.gg the same way playit's
# own app does. The first time, you approve VaultHub once on playit.gg (sign in, or carry on as a guest);
# after that every server gets its own address, which stays the same.

class _PackHost:
    """Little web servers that hand out one resource pack file each (by port)."""
    hosts = {}
    lock = threading.Lock()

    @classmethod
    def start(cls, port, path):
        import http.server

        with cls.lock:
            h = cls.hosts.get(port)
            if h:
                h.pack_path = path
                return
            name = "/" + urllib.parse.quote(os.path.basename(path))

            class Handler(http.server.BaseHTTPRequestHandler):
                def do_GET(self):  # noqa: N802
                    p = self.server.pack_path
                    if self.path.split("?")[0] != "/" + urllib.parse.quote(os.path.basename(p)) or not os.path.isfile(p):
                        self.send_error(404)
                        return
                    self.send_response(200)
                    self.send_header("Content-Type", "application/zip")
                    self.send_header("Content-Length", str(os.path.getsize(p)))
                    self.end_headers()
                    with open(p, "rb") as f:
                        shutil.copyfileobj(f, self.wfile)

                def log_message(self, *a):
                    pass

            h = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
            h.daemon_threads = True
            h.pack_path = path
            _ = name
            threading.Thread(target=h.serve_forever, daemon=True).start()
            cls.hosts[port] = h

    @classmethod
    def stop(cls, port):
        with cls.lock:
            h = cls.hosts.pop(port, None)
        if h:
            threading.Thread(target=h.shutdown, daemon=True).start()


PLAYIT_VERSION = "v2.1.0"
PLAYIT_EXE = f"https://github.com/playit-cloud/playit-agent/releases/download/{PLAYIT_VERSION}/playitd-windows-x86_64-signed.exe"
PLAYIT_API = os.environ.get("VH_PLAYIT_API", "https://api.playit.gg")  # (tests point this at a stand-in)
PLAYIT_DIR = os.path.join(TOOLS, "playit")
PLAYIT_PIPE = r"\\.\pipe\vaulthub-playit"
# (Mac version) playit's Mac build (one file for Intel and Apple silicon), and a socket file instead of the pipe
PLAYIT_MAC = f"https://github.com/playit-cloud/playit-agent/releases/download/{PLAYIT_VERSION}/playit-macos-universal.tar.gz"

PLAYIT_ERRORS = {
    "RequiresVerifiedAccount": "playit.gg wants a verified account for this. Make a free account on playit.gg (or verify your email), then press Try again.",
    "AgentOverLimit": "Your free playit.gg account has used all its addresses. Delete an old one on playit.gg, then press Try again.",
    "AgentVersionTooOld": "playit.gg needs a newer version of its program. Update VaultHub, then try again.",
    "UserRejected": "You said no on playit.gg. Press Set up again if you'd like the free address.",
    "CodeExpired": "The playit.gg link ran out. Press Set up again.",
}


class Playit:
    def __init__(self):
        self.lock = threading.RLock()
        self.proc = None
        self.users = set()  # ids of servers that want their address on
        self.claim = None  # {"code", "url"} while you approve VaultHub on playit.gg
        self.note = ""
        self.on_ready = None  # (Servers sets this: gets the addresses once you approved)

    @property
    def secret_path(self):
        return os.path.join(PLAYIT_DIR, "playit.toml")

    def secret(self):
        try:
            with open(self.secret_path, encoding="utf-8") as f:
                m = re.search(r'secret_key\s*=\s*"([^"]+)"', f.read())
                return m.group(1).strip() if m else ""
        except OSError:
            return ""

    def status(self):
        return {"ready": bool(self.secret()), "claimUrl": (self.claim or {}).get("url", ""), "note": self.note}

    # ---- api.playit.gg

    def call(self, path, body, auth=True):
        head = {"Content-Type": "application/json", "User-Agent": UA}
        if auth:
            key = self.secret()
            if not key:
                raise Error("Set up the free address first.")
            head["Authorization"] = "Agent-Key " + key
        req = urllib.request.Request(PLAYIT_API + path, data=json.dumps(body).encode(), headers=head, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=20, context=_ctx()) as r:
                out = json.loads(r.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as e:
            try:
                out = json.loads(e.read().decode("utf-8", "replace"))
            except ValueError:
                raise Error(f"playit.gg answered {e.code}. Try again in a bit.") from None
        except (OSError, ValueError) as e:
            raise Error("Couldn't reach playit.gg. Check your internet.") from e
        status, data = out.get("status"), out.get("data")
        if status == "success":
            return data
        if status == "fail":
            name = data if isinstance(data, str) else json.dumps(data)
            raise Error(PLAYIT_ERRORS.get(name, f"playit.gg said: {name}"))
        if isinstance(data, dict) and data.get("type") == "auth":
            raise Error("playit.gg doesn't know this PC anymore. Press Set up again.")
        raise Error(f"playit.gg had a problem: {json.dumps(data)[:200]}")

    # ---- approving VaultHub on playit.gg (once)

    def start_claim(self, open_link=True):
        if self.secret():
            return self.status()
        with self.lock:
            if not self.claim:
                code = os.urandom(5).hex()
                self.claim = {"code": code, "url": f"https://playit.gg/claim/{code}"}
                self.note = ""
                threading.Thread(target=self._claim_loop, args=(code,), daemon=True).start()
            url = self.claim["url"]
        if open_link:
            try:
                import webbrowser
                webbrowser.open(url)
            except Exception:  # noqa: BLE001 (the page shows the link too)
                pass
        return self.status()

    def _claim_loop(self, code):
        give_up = time.time() + 20 * 60
        try:
            while time.time() < give_up:
                try:
                    step = self.call("/claim/setup", {"code": code, "agent_type": "self-managed",
                                                      "version": f"VaultHub {version.VERSION}"}, auth=False)
                except Error as e:
                    if "said" in str(e) or "link ran out" in str(e) or "said no" in str(e):
                        self.note = str(e)
                        return
                    time.sleep(3)
                    continue
                if step == "UserRejected":
                    self.note = PLAYIT_ERRORS["UserRejected"]
                    return
                if step == "UserAccepted":
                    key = self.call("/claim/exchange", {"code": code}, auth=False)["secret_key"]
                    os.makedirs(PLAYIT_DIR, exist_ok=True)
                    with open(self.secret_path + ".tmp", "w", encoding="utf-8") as f:
                        f.write(f'secret_key = "{key}"\n')
                    os.replace(self.secret_path + ".tmp", self.secret_path)
                    self.note = ""
                    try:
                        self.ensure_running()  # (playit.gg's page waits for the program to say hello)
                    except Exception as e:  # noqa: BLE001
                        self.note = f"Couldn't start playit's program: {e}"
                    if self.on_ready:
                        self.on_ready()
                    return
                time.sleep(2)
            self.note = PLAYIT_ERRORS["CodeExpired"]
        except Error as e:
            self.note = str(e)
        finally:
            with self.lock:
                if self.claim and self.claim["code"] == code:
                    self.claim = None

    def reset(self):
        """playit.gg forgot this PC (or you want another account): set up again."""
        self.stop()
        try:
            os.remove(self.secret_path)
        except OSError:
            pass

    # ---- playit's program

    def exe(self):
        if IS_MAC:
            return self._mac_exe()
        path = os.path.join(PLAYIT_DIR, f"playitd-{PLAYIT_VERSION}.exe")
        with _tool_lock:
            if not os.path.isfile(path):
                os.makedirs(PLAYIT_DIR, exist_ok=True)
                download(PLAYIT_EXE, path)
            return path

    def _mac_exe(self):
        """(Mac version) playit's own program for Macs, unpacked from its .tar.gz once."""
        path = os.path.join(PLAYIT_DIR, f"playit-mac-{PLAYIT_VERSION}")
        with _tool_lock:
            if os.path.isfile(path):
                return path
            os.makedirs(PLAYIT_DIR, exist_ok=True)
            tgz = path + ".tar.gz"
            download(PLAYIT_MAC, tgz)
            import tarfile
            with tarfile.open(tgz) as t:
                files = [m for m in t.getmembers() if m.isfile()]
                # the agent itself: "playitd" if it's there, else "playit"
                pick = (next((m for m in files if os.path.basename(m.name) == "playitd"), None)
                        or next((m for m in files if os.path.basename(m.name) == "playit"), None))
                if not pick:
                    raise Error("playit's Mac download looked wrong. Try again later.")
                with t.extractfile(pick) as src, open(path + ".new", "wb") as out:
                    shutil.copyfileobj(src, out)
            os.remove(tgz)
            os.chmod(path + ".new", 0o755)
            subprocess.run(["xattr", "-d", "com.apple.quarantine", path + ".new"], capture_output=True)
            os.replace(path + ".new", path)
            return path

    def running(self):
        return bool(self.proc and self.proc.poll() is None)

    def ensure_running(self):
        with self.lock:
            if self.running():
                return
            exe = self.exe() if not os.environ.get("VH_PLAYIT_FAKE_EXE") else os.environ["VH_PLAYIT_FAKE_EXE"]
            log = os.path.join(PLAYIT_DIR, "playitd.log")
            # (Mac: a short path, since a Mac socket path can only be about 100 letters long)
            import tempfile
            pipe = os.path.join(tempfile.gettempdir(), f"vaulthub-playit-{os.getuid()}.sock") if IS_MAC else PLAYIT_PIPE
            self.proc = subprocess.Popen([exe, "--secret-path", self.secret_path, "--log-path", log, "--socket-path", pipe],
                                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                         creationflags=NO_WINDOW)
            if on_spawn:
                on_spawn(self.proc)

    def stop(self):
        with self.lock:
            proc, self.proc = self.proc, None
            self.users.clear()
        if proc:
            try:
                proc.kill()
            except OSError:
                pass

    def keep_alive(self):
        """(Every 30 s) playit's program brings its own connection back; this brings the program back."""
        if self.users and not self.running() and self.secret():
            try:
                self.ensure_running()
            except Exception:  # noqa: BLE001
                pass

    # ---- one address per server

    def _rundata(self):
        """This PC's addresses on playit.gg: (agent id, [{id, address, port, disabled}])."""
        try:
            d = self.call("/v1/agents/rundata", {})
            out = []
            for t in d.get("tunnels", []):
                fields = {f.get("name"): f.get("value") for f in ((t.get("agent_config") or {}).get("fields") or [])}
                out.append({"id": t.get("id"), "address": t.get("display_address") or "", "type": t.get("tunnel_type"),
                            "port": str(fields.get("local_port") or ""), "disabled": t.get("disabled_reason"),
                            "ptype": t.get("port_type"), "count": int(t.get("port_count") or 0)})
            out += [{"id": t.get("id"), "address": "", "type": t.get("tunnel_type"), "port": "", "disabled": None} for t in d.get("pending", [])]
            return d["agent_id"], out
        except (Error, KeyError) as e:
            first = e
        try:  # (the older way playit's own program used to ask)
            d = self.call("/agents/rundata", {})
        except Error:
            raise first from None
        out = []
        for t in d.get("tunnels", []):
            addr = t.get("custom_domain") or t.get("assigned_domain") or ""
            if addr and t.get("tunnel_type") != "minecraft-java":
                addr += f":{(t.get('port') or {}).get('from', '')}"
            out.append({"id": t.get("id"), "address": addr, "type": t.get("tunnel_type"), "port": str(t.get("local_port") or ""),
                        "disabled": t.get("disabled"), "ptype": t.get("proto")})
        out += [{"id": t.get("id"), "address": "", "type": None, "port": "", "disabled": None} for t in d.get("pending", [])]
        return d["agent_id"], out

    def _create(self, agent_id, name, port, kind="minecraft-java"):
        """kind: "minecraft-java" (the game), "tcp" (a plain one, for the resource pack's little web server) or
        (3.18.0) "ark": three TCP+UDP ports in a row with no local port, so the server uses the same numbers."""
        if kind == "ark":  # (3.18.3) one UDP port (free on playit.gg; TCP+UDP needs Premium) to the game port
            first = None
            origin = {"type": "agent", "data": {"agent_id": agent_id, "config": {"fields": [
                {"name": "local_ip", "value": "127.0.0.1"}, {"name": "local_port", "value": str(port)}]}}}
            for ports in ({"type": "custom-udp", "details": 1}, {"type": "port-type", "details": "udp"}):
                try:
                    return self.call("/v1/tunnels/create", {"name": name, "ports": ports, "origin": origin, "enabled": True,
                                                            "alloc": None, "firewall_id": None})["id"]
                except Error as e:
                    first = first or e
            try:
                return self.call("/tunnels/create", {
                    "name": name, "tunnel_type": None, "port_type": "udp", "port_count": 1,
                    "origin": {"type": "agent", "data": {"agent_id": agent_id, "local_ip": "127.0.0.1", "local_port": port}},
                    "enabled": True, "alloc": None, "firewall_id": None, "proxy_protocol": None,
                })["id"]
            except Error as e:
                raise Error(f"{first} / {e}") from None
        try:
            return self.call("/v1/tunnels/create", {
                "name": name,
                "ports": {"type": "tunnel-type", "details": kind} if kind != "tcp" else {"type": "port-type", "details": "tcp"},
                "origin": {"type": "agent", "data": {"agent_id": agent_id, "config": {"fields": [
                    {"name": "local_ip", "value": "127.0.0.1"}, {"name": "local_port", "value": str(port)}]}}},
                "enabled": True, "alloc": None, "firewall_id": None,
            })["id"]
        except Error as e:
            first = e
        try:  # (the older way)
            return self.call("/tunnels/create", {
                "name": name, "tunnel_type": kind if kind != "tcp" else None, "port_type": "tcp", "port_count": 1,
                "origin": {"type": "agent", "data": {"agent_id": agent_id, "local_ip": "127.0.0.1", "local_port": port}},
                "enabled": True, "alloc": None, "firewall_id": None, "proxy_protocol": None,
            })["id"]
        except Error as e:
            raise Error(f"{first} / {e}") from None

    def address_for(self, server, port=None, kind="minecraft-java", key="playitTunnel"):
        """The address friends use for this server (or, with kind "tcp", for its resource pack)."""
        port = int(port or server.conf.get("port", 25565))
        with self.lock:
            self.users.add(server.id)
        self.ensure_running()
        agent_id, tunnels = self._rundata()
        tid = server.conf.get(key)
        if tid and tid not in {t["id"] for t in tunnels} and self.adopt(tid, agent_id, port):
            # (3.20.1) An address made by another PC (the server moved here): it now goes to THIS PC,
            # so friends keep the same address and the other PC doesn't need playit running.
            server.add_log("playit.gg: the address now goes to this PC.", "info")
            agent_id, tunnels = self._rundata()
        if not tid or tid not in {t["id"] for t in tunnels}:
            # One you made yourself on playit.gg (Minecraft Java, this server's port) counts too.
            mine = next((t for t in tunnels if t["type"] == kind and t["port"] == str(port)), None) if kind == "minecraft-java" else None
            if kind == "ark":  # one you made yourself on playit.gg: UDP, this server's game port
                mine = next((t for t in tunnels if not t["type"] and t.get("ptype") in ("udp", "both") and t["port"] == str(port)), None)
            if mine:
                tid = mine["id"]
            else:
                name = re.sub(r"[^a-z0-9-]", "", f"vaulthub-{server.conf.get('name', '')}".lower().replace(" ", "-"))[:24] or "vaulthub"
                try:
                    tid = self._create(agent_id, name + ("-pack" if kind == "tcp" else ""), port, kind)
                except Error as e:
                    server.add_log(f"playit.gg: {e}", "warn")
                    if kind == "ark":
                        raise Error(f"VaultHub couldn't make the address by itself. On playit.gg, open your agent and press Add Tunnel: "
                                    f"pick Other software, UDP (the free one), and type port {port}. Then press Stop and Start here.") from None
                    if kind == "tcp":
                        raise Error(f"VaultHub couldn't share the resource pack. On playit.gg, open your agent, press Add Tunnel, "
                                    f"pick TCP and local port {port}.") from None
                    raise Error(f"VaultHub couldn't make the address by itself. On playit.gg, open your agent, press Add Tunnel, "
                                f"pick Minecraft Java and local port {port}, then press Try again here.") from None
            server.conf[key] = tid
            server.save()
        give_up = time.time() + 90
        while time.time() < give_up:
            for t in tunnels:
                if t["id"] == tid:
                    if t["disabled"]:
                        why = t["disabled"] if isinstance(t["disabled"], str) else json.dumps(t["disabled"])
                        raise Error(PLAYIT_ERRORS.get(why, f"playit.gg turned this address off ({why})."))
                    if t["address"]:
                        return t["address"]
            if server.state not in ("running", "starting"):
                return ""
            time.sleep(3)
            agent_id, tunnels = self._rundata()
        raise Error("playit.gg is still making the address. Press Try again in a minute.")

    def adopt(self, tid, agent_id, port):
        """(3.20.1) Point an address that belongs to another PC's playit program at this PC's instead.
        Works when both PCs were approved with the same playit.gg account; False when it can't."""
        try:
            self.call("/v1/tunnels/config", {"tunnel_id": tid, "new_agent_id": agent_id, "new_config": {"fields": [
                {"name": "local_ip", "value": "127.0.0.1"}, {"name": "local_port", "value": str(port)}]}})
            return True
        except Error:
            pass
        try:
            self.call("/tunnels/update", {"tunnel_id": tid, "local_ip": "127.0.0.1", "local_port": int(port),
                                          "agent_id": agent_id, "enabled": True})
            return True
        except Error:
            return False

    def set_local_port(self, tid, port):
        """(3.18.4) Point a tunnel at another port on this PC (ARK needs the same port number here as outside)."""
        try:
            self.call("/v1/tunnels/config", {"tunnel_id": tid, "new_agent_id": None, "new_config": {"fields": [
                {"name": "local_ip", "value": "127.0.0.1"}, {"name": "local_port", "value": str(port)}]}})
            return
        except Error as e:
            first = e
        try:
            self.call("/tunnels/update", {"tunnel_id": tid, "local_ip": "127.0.0.1", "local_port": int(port), "agent_id": None, "enabled": True})
        except Error as e:
            raise Error(f"{first} / {e}") from None

    def done_with(self, server):
        with self.lock:
            self.users.discard(server.id)
            idle = not self.users
        if idle:
            self.stop()

    def forget(self, tid):
        """A server was deleted: take its address off playit.gg too."""
        if tid and self.secret():
            threading.Thread(target=lambda: self._try(lambda: self.call("/tunnels/delete", {"tunnel_id": tid})), daemon=True).start()

    @staticmethod
    def _try(fn):
        try:
            fn()
        except Exception:  # noqa: BLE001
            pass


PLAYIT = Playit()


# ---------------------------------------------------------------- all servers

def _game(folder):
    try:
        with open(os.path.join(folder, "server.json"), encoding="utf-8") as f:
            return json.load(f).get("game") or "minecraft"
    except (OSError, ValueError):
        return "minecraft"


def _make(folder):
    if _game(folder) == "ark":  # (3.18.0)
        import arkserver
        return arkserver.ArkServer(folder)
    return Server(folder)


class Servers:
    def __init__(self):
        self.lock = threading.Lock()
        self.servers = {}
        self.ticker = None
        PLAYIT.on_ready = self.playit_ready
        os.makedirs(ROOT, exist_ok=True)
        for d in sorted(os.listdir(ROOT)):
            if d.startswith("_") or not os.path.isfile(os.path.join(ROOT, d, "server.json")):
                continue
            s = _make(os.path.join(ROOT, d))
            if not s.conf.get("installed"):
                s.state = "error"
                s.error = "Setting up didn't finish. Press Try again."
            self.servers[s.id] = s

    def _tick_loop(self):
        n = 0
        while True:
            time.sleep(10)
            n += 1
            for s in list(self.servers.values()):
                try:
                    s.sample()
                    if n % 3 == 0:
                        s.tick()
                except Exception:  # noqa: BLE001 (one server's trouble shouldn't stop the others)
                    pass
            if n % 3 == 0:
                PLAYIT.keep_alive()

    def ensure_ticker(self):
        if not self.ticker:
            self.ticker = threading.Thread(target=self._tick_loop, daemon=True)
            self.ticker.start()

    def get(self, sid):
        s = self.servers.get(str(sid or ""))
        if not s:
            raise Error("That server is gone.")
        return s

    def list(self):
        return sorted((s.summary() for s in self.servers.values()), key=lambda x: x["made"])

    def create(self, data):
        if data.get("game") == "ark":  # (3.18.0) ARK: Survival Evolved, see arkserver.py
            import arkserver
            sid = uuid.uuid4().hex[:10]
            folder = os.path.join(ROOT, sid)
            os.makedirs(folder)
            s = arkserver.create(folder, data, set())
            with self.lock:
                self.servers[sid] = s
            s.state = "setup"
            threading.Thread(target=s.install, daemon=True).start()
            self.ensure_ticker()
            return s.summary()
        name = str(data.get("name") or "").strip()[:40] or "My server"
        kind = data.get("kind")
        mc = str(data.get("mc") or "")
        if kind not in KINDS:
            raise Error("Pick a server type.")
        if not data.get("eula"):
            raise Error("You need to agree to Minecraft's EULA to run a server.")
        if mc not in versions_for(kind):
            raise Error(f"{kind.title()} doesn't have Minecraft {mc}.")
        sid = uuid.uuid4().hex[:10]
        folder = os.path.join(ROOT, sid)
        os.makedirs(folder)
        s = _make(folder)
        taken = {o.conf.get("port") for o in self.servers.values()}
        port = free_port(25565, taken)
        s.conf.update({"name": name, "kind": kind, "mc": mc, "made": _now(), "eula": True,
                       "port": port, "installed": False})
        settings_in = data.get("settings") or {}
        if isinstance(settings_in, dict):
            s.conf["settings"].update({k: v for k, v in settings_in.items() if k in DEFAULTS})
        me = str(data.get("me") or "").strip()
        if re.fullmatch(r"[A-Za-z0-9_]{2,16}", me):
            s.conf["allowed"], s.conf["ops"], s.conf["me"] = [me], [me], me
        s.save()
        with self.lock:
            self.servers[sid] = s
        s.state = "setup"
        threading.Thread(target=s.install, daemon=True).start()
        self.ensure_ticker()
        return s.summary()

    def retry_setup(self, sid):
        s = self.get(sid)
        if s.conf.get("installed"):
            return
        s.state = "setup"
        threading.Thread(target=s.install, daemon=True).start()

    def start(self, sid):
        s = self.get(sid)
        taken = {o.conf.get("port") for o in self.servers.values() if o is not s and o.proc}
        s.start(taken)
        self.ensure_ticker()

    def delete(self, sid):
        s = self.get(sid)
        if s.proc or s.state in ("running", "starting", "stopping", "setup"):
            raise Error("Stop the server first.")
        PLAYIT.forget(s.conf.get("playitTunnel"))
        PLAYIT.forget(s.conf.get("playitPackTunnel"))
        PLAYIT.forget(s.conf.get("playitQueryTunnel"))
        _PackHost.stop(s.conf.get("packPort"))
        with self.lock:
            self.servers.pop(s.id, None)
        shutil.rmtree(s.folder, ignore_errors=True)

    def stop_all(self):
        """When VaultHub closes: every server saves and stops."""
        running = [s for s in self.servers.values() if s.proc]
        for s in running:
            s.stop()
        give_up = time.time() + 45
        for s in running:
            proc = s.proc
            if proc:
                try:
                    proc.wait(timeout=max(1, give_up - time.time()))
                except subprocess.TimeoutExpired:
                    proc.kill()
            s.stop_tunnel()
        PLAYIT.stop()

    def playit_ready(self):
        """You approved VaultHub on playit.gg: every running server that shares gets its address."""
        for s in list(self.servers.values()):
            if s.state == "running" and s.conf["settings"].get("share") and not s.address:
                threading.Thread(target=s.start_tunnel, daemon=True).start()

    def any_running(self):
        return any(s.proc for s in self.servers.values())


# ---------------------------------------------------------------- what can be done to one server
# (main.py's /api/gs-* and managers on other PCs, see gsshare.py, both come through here)

MANAGER_ACTIONS = {"get", "start", "stop", "send", "settings", "player", "share-retry", "kick", "backup", "restore",
                   "backup-delete", "mods-search", "mod-add", "mod-configs", "config-read", "config-save", "mod-toggle",
                   "mod-remove", "mod-updates", "mod-update", "map", "players", "world", "world-new", "packs-search", "pack-set", "pack-remove",
                   "icon-set", "icon-remove", "ark-mod-add", "ark-mod-move", "ark-mods-suggested", "ark-update", "ark-mods-search",
                   "lag-check", "lag-fix", "lag-spark", "config-easy", "config-set", "dh-guide", "dh-pregen"}


def do_action(gs, action, sid, data):
    """One thing done to one server. Returns what the page gets back (raises Error with a friendly message)."""
    s = gs.get(sid)
    if action == "get":
        return {"server": s.detail(float(data.get("since") or 0))}
    if action == "start":
        gs.start(sid)
    elif action == "stop":
        s.stop()
    elif action == "send":
        s.send(data.get("text"))
    elif action == "settings":
        s.set_settings(data.get("settings") or {})
    elif action == "player":
        s.set_player(data.get("name"), data.get("allowed"), data.get("op"))
    elif action == "share-retry":
        s.retry_tunnel()
    elif action == "kick":
        s.kick(str(data.get("name") or ""))
    elif action == "backup":
        return {"file": s.backup()}
    elif action == "restore":
        s.restore(data.get("file"))
    elif action == "backup-delete":
        s.delete_backup(data.get("file"))
    elif action == "mods-search":
        return {"mods": s.search_mods(data.get("query"), data.get("offset"))}
    elif action == "mod-add":
        added = s.install_mod(str(data.get("project") or ""))
        # (mods that every player needs in their own game too, or they can't join)
        need = [m["title"] for m in s.conf["mods"] if m["title"] in added and m.get("client") == "required" and s.conf["kind"] != "paper"]
        return {"added": added, "clientNeeded": need}
    elif action == "mod-configs":
        return {"files": s.mod_configs(str(data.get("project") or ""))}
    elif action == "config-read":
        return {"text": s.config_read(data.get("path"))}
    elif action == "config-save":
        s.config_write(data.get("path"), data.get("text", ""))
    elif action == "config-easy":
        return s.config_easy(data.get("path"))
    elif action == "config-set":
        return {"text": s.config_set(data.get("path"), data.get("values"))}
    elif action == "dh-guide":
        return {"guide": s.dh_guide()}
    elif action == "dh-pregen":
        s.dh_pregen(bool(data.get("go")), data.get("radius"))
    elif action == "mod-toggle":
        s.toggle_mod(str(data.get("project") or ""), bool(data.get("on")))
    elif action == "mod-remove":
        s.remove_mod(str(data.get("project") or ""))
    elif action == "mod-updates":
        return {"updates": s.check_updates()}
    elif action == "mod-update":
        s.update_mod(str(data.get("project") or ""))
    elif action == "players":
        return s.player_stats()
    elif action == "world":
        return {"world": s.world_info()}
    elif action == "world-use":
        s.use_singleplayer(data.get("folder"))
    elif action == "world-new":
        s.new_world(data.get("seed"), data.get("type"))
    elif action == "map":
        s.set_map(bool(data.get("on")))
    elif action == "packs-search":
        return {"packs": s.search_packs(data.get("query"), data.get("offset"))}
    elif action == "pack-set":
        return {"title": s.set_pack(str(data.get("project") or ""))}
    elif action == "pack-remove":
        s.remove_pack()
    elif action == "icon-set":
        s.set_icon(str(data.get("png") or ""))
    elif action == "icon-remove":
        s.set_icon("")
    elif action == "lag-check":  # (3.19.0) lag finder
        s.lag_check()
    elif action == "lag-fix":
        return {"note": s.lag_fix(str(data.get("what") or ""), data.get("value"))}
    elif action == "lag-spark":
        s.spark_report()
    elif action == "ark-mod-add":  # (3.18.0) ARK: a Steam Workshop link or number
        return {"title": s.add_ark_mod(data.get("text"))}
    elif action == "ark-mod-move":
        s.move_mod(str(data.get("project") or ""), int(data.get("step") or 1))
    elif action == "ark-update":
        s.update_game()
    elif action == "ark-mods-search":
        import arkserver
        have = {m["id"] for m in s.conf.get("arkMods", [])}
        return {"mods": [dict(m, added=m["id"] in have) for m in arkserver.search_workshop(data.get("query"), data.get("page"))]}
    elif action == "ark-mods-suggested":
        return {"mods": s.suggested()}
    else:
        raise Error("Unknown action.")
    return {}


_servers = None
_lock = threading.Lock()


def servers():
    global _servers
    with _lock:
        if _servers is None:
            _servers = Servers()
        return _servers


def has_servers():
    """Any servers on this PC (without loading them)."""
    if _servers is not None:
        return bool(_servers.servers)
    try:
        return any(os.path.isfile(os.path.join(ROOT, d, "server.json")) for d in os.listdir(ROOT) if not d.startswith("_"))
    except OSError:
        return False


def release():
    """VaultServer takes this PC's servers over: they save and stop, and this app lets go of their files.
    Returns the ones that were running (they start again over there)."""
    global _servers
    was = [s.id for s in _servers.servers.values() if s.proc] if _servers is not None else []
    shut_down()
    with _lock:
        _servers = None
    return was


def reload():
    """New server folders came in (handover.py): put them in the list. The ones that run aren't touched."""
    gs = servers()
    for d in sorted(os.listdir(ROOT)):
        if d.startswith("_") or d in gs.servers or not os.path.isfile(os.path.join(ROOT, d, "server.json")):
            continue
        s = _make(os.path.join(ROOT, d))
        with gs.lock:
            gs.servers[s.id] = s


def shut_down():
    if _servers is not None:
        _servers.stop_all()


def file_sha1(path):
    h = hashlib.sha1()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


_ = io  # (kept for symmetry with the other download helpers)
