"""(3.14.0) Game servers: your own Minecraft server, made and run from VaultHub (the Servers page, ui/gameservers.js).

Everything runs on this PC (put VaultHub on your laptop to run it there). VaultHub fetches what a server
needs by itself, the first time: Java (Eclipse Temurin, from Adoptium) and the server itself (Mojang's
own, Fabric, Forge or Paper). Friends join through a free address from bore.pub (no account, no card, no
router setup), and on the same Wi-Fi through this PC's own address.

Each server is a folder in DATA_DIR/Servers/<id>, with server.json (VaultHub's notes about it) next to the
server's own files. Mods and plugins come from Modrinth.
"""

import hashlib
import io
import json
import os
import re
import shutil
import socket
import subprocess
import threading
import time
import urllib.parse
import urllib.request
import uuid
import zipfile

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
JAVA = "https://api.adoptium.net/v3/binary/latest/{major}/ga/windows/x64/{image}/hotspot/normal/eclipse"
BORE = "https://github.com/ekzhang/bore/releases/download/v0.6.0/bore-v0.6.0-x86_64-pc-windows-msvc.zip"
BORE_HOST = "bore.pub"
DEFAULTS = {"gamemode": "survival", "difficulty": "normal", "whitelist": True, "pvp": True, "maxPlayers": 10,
            "motd": "", "memoryGb": 4, "autoStop": True, "backupHours": 6, "keepBackups": 10, "share": True}
LOG_LINES = 600
ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
EMPTY_STOP = 30 * 60  # "Stop when nobody plays": after this long with nobody on

# For tests: a command that stands in for "java" (see tests), so no real Java or Minecraft is needed.
FAKE_JAVA = os.environ.get("VH_GS_FAKE_JAVA", "")


class Error(Exception):
    pass


# ---------------------------------------------------------------- the internet

def _req(url, data=None, accept="application/json"):
    return urllib.request.Request(url, data=data, headers={"User-Agent": UA, "Accept": accept})


def get_json(url, timeout=20):
    try:
        with urllib.request.urlopen(_req(url), timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            raise Error("not found") from e
        raise Error(f"The server said no ({e.code}). Try again in a bit.") from e
    except (OSError, ValueError) as e:
        raise Error("Couldn't reach the internet. Check your connection and try again.") from e


def download(url, path, step=None, limit=2_000_000_000):
    """Fetch url into the file path (through a .part file, so a broken download never looks done)."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    part = path + ".part"
    try:
        with urllib.request.urlopen(_req(url, accept="*/*"), timeout=60) as r, open(part, "wb") as f:
            total = int(r.headers.get("Content-Length") or 0)
            got = 0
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
        os.replace(part, path)
    except urllib.error.HTTPError as e:
        raise Error(f"A download failed ({e.code}). Try again in a bit.") from e
    except OSError as e:
        raise Error("A download stopped halfway. Check your connection and try again.") from e
    finally:
        if os.path.exists(part):
            try:
                os.remove(part)
            except OSError:
                pass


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
    exe = os.path.join(home, "bin", "java.exe")
    with _tool_lock:
        if os.path.isfile(exe):
            return exe
        zpath = os.path.join(TOOLS, f"java-{major}.zip")
        try:
            download(JAVA.format(major=major, image="jre"), zpath, step)
        except Error:
            download(JAVA.format(major=major, image="jdk"), zpath, step)  # (not every version has a JRE)
        tmp = home + ".new"
        shutil.rmtree(tmp, ignore_errors=True)
        with zipfile.ZipFile(zpath) as z:
            z.extractall(tmp)
        os.remove(zpath)
        inner = next((os.path.join(tmp, d) for d in os.listdir(tmp) if os.path.isdir(os.path.join(tmp, d, "bin"))), tmp)
        shutil.rmtree(home, ignore_errors=True)
        shutil.move(inner, home)
        shutil.rmtree(tmp, ignore_errors=True)
        if not os.path.isfile(exe):
            raise Error("Java didn't unpack right. Try again.")
        return exe


def bore_exe():
    exe = os.path.join(TOOLS, "bore.exe")
    with _tool_lock:
        if os.path.isfile(exe):
            return exe
        zpath = os.path.join(TOOLS, "bore.zip")
        download(BORE, zpath)
        with zipfile.ZipFile(zpath) as z:
            name = next(n for n in z.namelist() if n.lower().endswith("bore.exe"))
            with z.open(name) as src, open(exe + ".part", "wb") as dst:
                shutil.copyfileobj(src, dst)
        os.replace(exe + ".part", exe)
        os.remove(zpath)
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
        self.started = 0
        self.ready_at = 0
        self.players = {}  # name -> joined at
        self.knocked = {}  # name -> when someone not on the list tried to join
        self.empty_since = 0
        self.address = ""
        self.tunnel_note = ""
        self.mem_mb = 0
        self.backing_up = False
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
            "loaderVersion": c.get("loaderVersion", ""), "state": self.state, "error": self.error,
            "setup": dict(self.setup), "players": sorted(self.players), "maxPlayers": c["settings"]["maxPlayers"],
            "address": self.address, "lan": f"{lan_ip()}:{c.get('port', 25565)}" if lan_ip() else "",
            "tunnelNote": self.tunnel_note, "port": c.get("port", 25565),
            "uptime": int(_now() - self.ready_at) if self.state == "running" and self.ready_at else 0,
            "mods": len([m for m in c["mods"] if not m.get("off")]), "made": c.get("made", 0),
            "lastBackup": c.get("lastBackup", 0), "memMb": self.mem_mb, "memoryGb": c["settings"]["memoryGb"],
            "where": c.get("where", "pc"),
        }

    def detail(self, since=0):
        out = self.summary()
        with self.lock:
            out["log"] = [line for line in self.log if line[0] > since][-LOG_LINES:]
        out["settings"] = dict(self.conf["settings"])
        out["allowed"] = list(self.conf["allowed"])
        out["ops"] = list(self.conf["ops"])
        out["modList"] = list(self.conf["mods"])
        out["backups"] = self.backups()
        out["backingUp"] = self.backing_up
        allowed = {n.lower() for n in self.conf["allowed"]}
        out["knocked"] = [n for n, at in self.knocked.items() if n.lower() not in allowed and _now() - at < 3600]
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
            args = self.command_line()
            self.state, self.error = "starting", ""
            self.players, self.empty_since, self.started, self.ready_at = {}, 0, _now(), 0
            self.add_log("Starting the server...", "info")
            self.proc = subprocess.Popen(args, cwd=self.folder, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                         stderr=subprocess.STDOUT, creationflags=NO_WINDOW, bufsize=1,
                                         text=True, encoding="utf-8", errors="replace")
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
                self.players, self.ready_at, self.mem_mb = {}, 0, 0
        self.add_log("Server stopped." if self.state == "stopped" else self.error, "info" if self.state == "stopped" else "warn")
        self.stop_tunnel()

    # The lines Minecraft (and Fabric, Forge, Paper) write, that matter here
    RE_DONE = re.compile(r"Done \(\d+[.,]\d+s\)!")
    RE_JOIN = re.compile(r"\]: (?:\[[^\]]*\] )?([A-Za-z0-9_]{2,16}) joined the game")
    RE_LEFT = re.compile(r"\]: (?:\[[^\]]*\] )?([A-Za-z0-9_]{2,16}) left the game")
    RE_WARN = re.compile(r"/(WARN|ERROR)\]")
    RE_KNOCK = re.compile(r"Disconnecting ([A-Za-z0-9_]{2,16}) \(.*\): You are not white-listed")

    def on_line(self, line):
        kind = ""
        if self.RE_WARN.search(line):
            kind = "warn"
        m = self.RE_KNOCK.search(line)
        if m:
            self.knocked[m.group(1)] = _now()
            kind = "warn"
        m = self.RE_JOIN.search(line)
        if m:
            self.players[m.group(1)] = _now()
            self.empty_since = 0
            kind = "join"
        m = self.RE_LEFT.search(line)
        if m:
            self.players.pop(m.group(1), None)
            if not self.players:
                self.empty_since = _now()
            kind = "left"
        if self.state == "starting" and self.RE_DONE.search(line):
            self.state, self.ready_at, self.empty_since = "running", _now(), _now()
            kind = "ok"
            self.add_log(self._short(line), kind)
            threading.Thread(target=self._on_ready, daemon=True).start()
            return
        self.add_log(self._short(line), kind)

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

    # ---- the address for friends (bore.pub)

    def retry_tunnel(self):
        if self.state != "running":
            raise Error("Start the server first.")
        self.stop_tunnel()
        self.tunnel_note = ""
        self.conf["settings"]["share"] = True
        self.save()
        threading.Thread(target=self.start_tunnel, daemon=True).start()

    def start_tunnel(self):
        if FAKE_JAVA:
            return
        try:
            self._start_tunnel()
        except Exception as e:  # noqa: BLE001 (say what went wrong instead of "Getting a free address..." for ever)
            self.tunnel_note = "The free address didn't work. Press Try again."
            self.add_log(f"Free address: {e}", "warn")

    def _start_tunnel(self):
        self.add_log("Getting a free address for friends...", "info")
        try:
            exe = bore_exe()
        except Error as e:
            self.tunnel_note = "The free address didn't work: " + str(e)
            return
        want = int(self.conf.get("borePort") or 0)
        for attempt in (want, 0) if want else (0,):
            proc = subprocess.Popen([exe, "local", str(self.conf.get("port", 25565)), "--local-host", "127.0.0.1", "--to", BORE_HOST, "--port", str(attempt)],
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                                    errors="replace", creationflags=NO_WINDOW)
            got = self._wait_tunnel(proc)
            if got:
                with self.lock:
                    if self.state != "running":
                        proc.kill()
                        return
                    self.tunnel, self.address, self.tunnel_note = proc, got, ""
                    self.conf["borePort"] = int(got.rsplit(":", 1)[1])
                    self.save()
                self.add_log(f"Friends anywhere join at {got}", "ok")
                threading.Thread(target=self._watch_tunnel, args=(proc,), daemon=True).start()
                return
            proc.kill()
        self.tunnel_note = "The free address isn't working right now. Friends on your Wi-Fi can still join."
        try:
            with open(os.path.join(TOOLS, "bore.log"), encoding="utf-8") as f:
                last = [ANSI.sub("", x).strip() for x in f.read().splitlines()[-4:] if x.strip() and not x.startswith("---")]
            if last:
                self.add_log("Free address: " + last[-1][-200:], "warn")
        except OSError:
            pass

    def _wait_tunnel(self, proc):
        found = {}

        def read():
            with open(os.path.join(TOOLS, "bore.log"), "a", encoding="utf-8") as log:  # (to see why, if it fails)
                log.write(f"--- {time.strftime('%Y-%m-%d %H:%M:%S')} {self.conf.get('name', '')}\n")
                for line in proc.stdout:
                    log.write(line)
                    log.flush()
                    m = re.search(r"listening at ([\w.\-]+:\d+)", ANSI.sub("", line))
                    if m:
                        found["a"] = m.group(1)
                        return
        t = threading.Thread(target=read, daemon=True)
        t.start()
        t.join(15)
        return found.get("a", "")

    def _watch_tunnel(self, proc):
        try:
            with open(os.path.join(TOOLS, "bore.log"), "a", encoding="utf-8") as log:
                for line in proc.stdout:  # (also keeps the pipe from filling up)
                    log.write(line)
                    log.flush()
        except OSError:
            for _ in proc.stdout:
                pass
        proc.wait()
        if self.tunnel is proc:
            self.tunnel, self.address = None, ""
            if self.state == "running":
                self.add_log("The free address dropped. Getting it back...", "warn")
                time.sleep(5)
                if self.state == "running":
                    self.start_tunnel()

    def stop_tunnel(self):
        proc, self.tunnel, self.address = self.tunnel, None, ""
        if proc:
            try:
                proc.kill()
            except OSError:
                pass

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
        for key in ("whitelist", "pvp", "autoStop", "share"):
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
        if info.get("server_side") == "unsupported" and self.conf["kind"] != "paper":
            raise Error(f"{info.get('title', 'That mod')} only works in your own game, not on a server.")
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
               "server": info.get("server_side", "required"), "dep": _dep, "off": False, "added": _now()}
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

    def check_updates(self):
        """The mods that have a newer version for this server."""
        out = []
        for m in self.conf["mods"]:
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
        files = []
        for m in self.conf["mods"]:
            if m.get("off") or m.get("client") == "unsupported" or not m.get("sha512"):
                continue
            files.append({"path": f"mods/{m['file']}", "hashes": {"sha1": m["sha1"], "sha512": m["sha512"]},
                          "env": {"client": "optional" if m.get("client") == "optional" else "required", "server": "unsupported"},
                          "downloads": [m["url"]], "fileSize": int(m.get("size") or 0)})
        if not files:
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
        return path

    # ---- every minute or so

    def tick(self):
        s = self.conf["settings"]
        if self.state == "running":
            self.mem_mb = _memory_mb(self.proc.pid) if self.proc else 0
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


def _memory_mb(pid):
    if os.name != "nt":
        try:
            with open(f"/proc/{pid}/status") as f:
                for line in f:
                    if line.startswith("VmRSS:"):
                        return int(line.split()[1]) // 1024
        except OSError:
            return 0
        return 0
    try:
        out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH"], capture_output=True, text=True,
                             timeout=5, creationflags=NO_WINDOW).stdout
        m = re.search(r'"([\d.,\s\xa0]+) K"', out)
        return int(re.sub(r"\D", "", m.group(1))) // 1024 if m else 0
    except (OSError, subprocess.SubprocessError):
        return 0


# ---------------------------------------------------------------- a free server on Oracle Cloud

ORACLE_FILE = os.path.join(ROOT, "_oracle.json")
ORACLE_KEY = os.path.join(ROOT, "_oracle_key")
BORE_LINUX = "https://github.com/ekzhang/bore/releases/download/v0.6.0/bore-v0.6.0-{arch}-unknown-linux-musl.tar.gz"


def _ssh_tool(name):
    if os.name == "nt":
        path = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "OpenSSH", name + ".exe")
        if os.path.isfile(path):
            return path
    found = shutil.which(name)
    if not found:
        raise Error("Windows' SSH tool is missing. Turn on \"OpenSSH Client\" in Settings > System > Optional features.")
    return found


def oracle_key():
    """VaultHub's own key for the Oracle server (made once). Returns the public half, to paste into Oracle."""
    if not os.path.isfile(ORACLE_KEY):
        os.makedirs(ROOT, exist_ok=True)
        r = subprocess.run([_ssh_tool("ssh-keygen"), "-t", "ed25519", "-N", "", "-C", "vaulthub", "-f", ORACLE_KEY],
                           capture_output=True, text=True, creationflags=NO_WINDOW)
        if r.returncode != 0:
            raise Error("Couldn't make a key for the server.")
        if os.name == "nt":  # (Windows' ssh only uses a key that just you can read)
            user = os.environ.get("USERNAME", "")
            subprocess.run(["icacls", ORACLE_KEY, "/inheritance:r", "/grant:r", f"{user}:F"], capture_output=True,
                           creationflags=NO_WINDOW)
    with open(ORACLE_KEY + ".pub", encoding="utf-8") as f:
        return f.read().strip()


def oracle_host():
    try:
        with open(ORACLE_FILE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


class Remote:
    """Commands on the Oracle server, over SSH (Windows' own ssh.exe)."""

    def __init__(self, host):
        self.ip, self.user = host.get("ip", ""), host.get("user", "ubuntu")
        self.port = int(host.get("port") or 22)

    def args(self, *extra):
        known = os.path.join(ROOT, "_known_hosts")
        return [_ssh_tool("ssh"), "-i", ORACLE_KEY, "-p", str(self.port), "-o", "BatchMode=yes",
                "-o", "StrictHostKeyChecking=accept-new", "-o", f"UserKnownHostsFile={known}",
                "-o", "ConnectTimeout=12", "-o", "ServerAliveInterval=20", "-o", "LogLevel=ERROR",
                *extra, f"{self.user}@{self.ip}"]

    def run(self, cmd, data=None, timeout=60, check=True):
        try:
            r = subprocess.run(self.args() + [cmd], input=data, capture_output=True, text=True, encoding="utf-8",
                               errors="replace", timeout=timeout, creationflags=NO_WINDOW)
        except subprocess.TimeoutExpired as e:
            raise Error("The free server took too long to answer.") from e
        if r.returncode == 255:
            raise Error("Couldn't reach your free server. Is it running in Oracle? " + (r.stderr.strip().splitlines() or [""])[-1][:160])
        if check and r.returncode != 0:
            raise Error((r.stderr or r.stdout).strip()[-300:] or "A command on the free server failed.")
        return r.stdout

    def stream(self, cmd):
        return subprocess.Popen(self.args() + [cmd], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                                text=True, encoding="utf-8", errors="replace", creationflags=NO_WINDOW)


def oracle_connect(ip, user="ubuntu"):
    """Check VaultHub can get in to the Oracle server, then remember it."""
    ip = str(ip or "").strip()
    user = str(user or "ubuntu").strip() or "ubuntu"
    port = 22
    m = re.fullmatch(r"(.+):(\d+)", ip)
    if m and "." in m.group(1):
        ip, port = m.group(1), int(m.group(2))
    if not re.fullmatch(r"[A-Za-z0-9.\-]{3,253}", ip):
        raise Error("Paste the server's Public IP address (it looks like 140.238.12.34).")
    if not re.fullmatch(r"[a-z_][a-z0-9_\-]{0,31}", user):
        raise Error("That user name doesn't look right. On Ubuntu it's \"ubuntu\".")
    oracle_key()
    r = Remote({"ip": ip, "user": user, "port": port})
    out = r.run("uname -m; nproc; free -m | awk '/Mem:/{print $2}'; command -v tmux >/dev/null && echo tmux-ok", timeout=40)
    lines = out.split()
    if "tmux-ok" not in lines:
        r.run("sudo -n apt-get update -qq && sudo -n DEBIAN_FRONTEND=noninteractive apt-get install -y -qq tmux curl", timeout=600)
    info = {"ip": ip, "user": user, "port": port, "arch": lines[0] if lines else "", "cores": lines[1] if len(lines) > 1 else "",
            "memMb": int(lines[2]) if len(lines) > 2 and lines[2].isdigit() else 0, "connected": _now()}
    with open(ORACLE_FILE, "w", encoding="utf-8") as f:
        json.dump(info, f)
    return info


def _q(text):
    return "'" + str(text).replace("'", "'\"'\"'") + "'"


class OracleServer(Server):
    """A server that runs on the free Oracle machine. It keeps running when this PC is off: VaultHub only
    steers it (in a tmux session there, over SSH) and shows what it says."""

    def __init__(self, folder):
        super().__init__(folder)
        self.follower = None
        self.attached = False

    @property
    def remote(self):
        host = oracle_host()
        if not host.get("ip"):
            raise Error("Connect your free Oracle server first.")
        return Remote(host)

    @property
    def rdir(self):
        return f"vaulthub/{self.id}"

    @property
    def session(self):
        return f"vh-{self.id}"

    @property
    def rcontent(self):
        return f"{self.rdir}/{'plugins' if self.conf.get('kind') == 'paper' else 'mods'}"

    def summary(self):
        out = super().summary()
        host = oracle_host()
        out["lan"] = ""
        out["host"] = host.get("ip", "")
        return out

    # ---- setting it up

    def install(self):
        kind, mc = self.conf["kind"], self.conf["mc"]
        try:
            self.state, self.error = "setup", ""
            self._step("Connecting to your free server", 3)
            r = self.remote
            major = java_major(mc)
            self.conf["java"] = major
            if kind == "vanilla":
                url = (_mc_info(mc).get("downloads") or {}).get("server", {}).get("url")
            elif kind == "fabric":
                loader = next(x["version"] for x in get_json(f"{FABRIC}/versions/loader") if x.get("stable"))
                inst = next(x["version"] for x in get_json(f"{FABRIC}/versions/installer") if x.get("stable"))
                url = f"{FABRIC}/versions/loader/{mc}/{loader}/{inst}/server/jar"
                self.conf["loaderVersion"] = loader
            elif kind == "paper":
                builds = get_json(f"{PAPER}/versions/{mc}/builds")
                build = next((b for b in builds if b.get("channel") == "STABLE"), builds[0] if builds else None)
                url = build and ((build.get("downloads") or {}).get("server:default") or {}).get("url")
                self.conf["loaderVersion"] = str((build or {}).get("id", ""))
            else:
                promos = get_json(FORGE_PROMOS).get("promos", {})
                fv = promos.get(f"{mc}-recommended") or promos.get(f"{mc}-latest")
                if not fv:
                    raise Error(f"Forge has no version for {mc}.")
                url = f"{FORGE_MAVEN}/{mc}-{fv}/forge-{mc}-{fv}-installer.jar"
                self.conf["loaderVersion"] = fv
            if not url:
                raise Error(f"There's no server download for {mc}.")
            script = REMOTE_SETUP.format(dir=self.rdir, major=major, url=_q(url), ua=_q(UA), forge="1" if kind == "forge" else "",
                                         java=_q(JAVA), bore=_q(BORE_LINUX), content="plugins" if kind == "paper" else "mods" if kind != "vanilla" else "")
            proc = subprocess.Popen(r.args() + ["bash -s"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                    text=True, encoding="utf-8", errors="replace", creationflags=NO_WINDOW)
            proc.stdin.write(script)
            proc.stdin.close()
            last = []
            for line in proc.stdout:
                line = line.rstrip()
                m = re.match(r"@@step (\d+) (.*)", line)
                if m:
                    self._step(m.group(2), int(m.group(1)))
                elif line:
                    last = (last + [line])[-12:]
            if proc.wait() != 0:
                for line in last:
                    self.add_log(line, "warn")
                raise Error("Setting up on the free server didn't finish. See the console for what it said.")
            self.write_properties()
            self.conf["installed"] = True
            self.save()
            self.state = "stopped"
            self._step("", 0)
            self.add_log("Server is set up on your free Oracle server. Press Start to play.", "ok")
        except Error as e:
            self.state, self.error = "error", str(e)
            self.add_log(str(e), "warn")
        except Exception as e:  # noqa: BLE001
            self.state, self.error = "error", "Setting up the server didn't work. Try again."
            self.add_log(f"Setup failed: {e}", "warn")

    # ---- files there

    def write_properties(self):
        r = self.remote
        existing = r.run(f"cat {self.rdir}/server.properties 2>/dev/null || true")
        r.run(f"cat > {self.rdir}/server.properties", data=self.properties_text(existing))

    def fetch_mod(self, url, fname):
        self.remote.run(f"mkdir -p {self.rcontent} && curl -fsSL -A {_q(UA)} -o {self.rcontent}/{_q(fname)} {_q(url)}", timeout=300)

    def content_move(self, src, dst):
        self.remote.run(f"cd {self.rcontent} && [ -f {_q(src)} ] && mv -f {_q(src)} {_q(dst)} || true")

    def content_remove(self, name):
        self.remote.run(f"rm -f {self.rcontent}/{_q(name)}")

    def world_dirs(self):
        out = self.remote.run(f"cd {self.rdir} && L=$(grep -s '^level-name=' server.properties | cut -d= -f2); L=${{L:-world}}; "
                              "for d in \"$L\" \"${L}_nether\" \"${L}_the_end\"; do [ -d \"$d\" ] && echo \"$d\"; done; true")
        return [x for x in out.splitlines() if x.strip()]

    def backups(self):
        try:
            out = self.remote.run(f"cd {self.rdir}/_backups 2>/dev/null && stat -c '%n|%s|%Y' *.tar.gz 2>/dev/null; true", timeout=20)
        except Error:
            return []
        rows = []
        for line in out.splitlines():
            parts = line.rsplit("|", 2)
            if len(parts) == 3 and parts[1].isdigit():
                rows.append({"file": parts[0], "size": int(parts[1]), "at": float(parts[2])})
        return sorted(rows, key=lambda b: b["file"], reverse=True)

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
            name = time.strftime("%Y-%m-%d %H-%M-%S") + ".tar.gz"
            keep = int(self.conf["settings"].get("keepBackups") or 10)
            self.remote.run(f"cd {self.rdir} && mkdir -p _backups && tar czf {_q('_backups/' + name + '.part')} --exclude=session.lock "
                            + " ".join(_q(w) for w in worlds) + f" && mv {_q('_backups/' + name + '.part')} {_q('_backups/' + name)}"
                            + f" && ls -1t _backups/*.tar.gz | tail -n +{keep + 1} | xargs -r rm -f", timeout=900)
            self.conf["lastBackup"] = _now()
            self.save()
            self.add_log("Backed up the world (kept on the free server).", "ok")
            return name
        finally:
            if running:
                try:
                    self.send("save-on")
                except Error:
                    pass
            self.backing_up = False

    def restore(self, fname):
        if self.state not in ("stopped", "error"):
            raise Error("Stop the server before you go back to a backup.")
        name = os.path.basename(str(fname or ""))
        if not name.endswith(".tar.gz"):
            raise Error("That backup is gone.")
        if self.world_dirs():
            self.backup("before-restore")
        worlds = " ".join(_q(w) for w in self.world_dirs())
        self.remote.run(f"cd {self.rdir} && [ -f {_q('_backups/' + name)} ] && rm -rf {worlds or 'world'} && tar xzf {_q('_backups/' + name)}", timeout=900)
        self.add_log(f"Went back to the backup from {name[:-7]}.", "ok")

    def delete_backup(self, fname):
        name = os.path.basename(str(fname or ""))
        if name.endswith(".tar.gz"):
            self.remote.run(f"rm -f {self.rdir}/_backups/{_q(name)}")

    def sync_players(self):
        r = self.remote
        try:
            raw = r.run(f"cd {self.rdir}; echo '@@W'; cat whitelist.json 2>/dev/null; echo; echo '@@O'; cat ops.json 2>/dev/null; true")
        except Error:
            return
        part = {"W": "", "O": ""}
        cur = None
        for line in raw.splitlines():
            if line in ("@@W", "@@O"):
                cur = line[2]
            elif cur:
                part[cur] += line
        def names(text):
            try:
                return {p.get("name", "").lower() for p in json.loads(text or "[]")}
            except ValueError:
                return set()
        have_w, have_o = names(part["W"]), names(part["O"])
        want_w = {n.lower(): n for n in self.conf["allowed"]}
        want_o = {n.lower(): n for n in self.conf["ops"]}
        cmds = [f"whitelist add {n}" for low, n in want_w.items() if low not in have_w]
        cmds += [f"whitelist remove {low}" for low in have_w - set(want_w)]
        cmds += [f"op {n}" for low, n in want_o.items() if low not in have_o]
        cmds += [f"deop {low}" for low in have_o - set(want_o)]
        cmds += ["whitelist on" if self.conf["settings"]["whitelist"] else "whitelist off", "whitelist reload"]
        for c in cmds:
            try:
                self.send(c)
            except Error:
                pass

    # ---- running it there

    def command_line(self):
        mem = max(1, min(32, int(self.conf["settings"]["memoryGb"])))
        java = f"$HOME/vaulthub/_tools/java-{self.conf.get('java') or 21}/bin/java"
        args = [java, f"-Xmx{mem}G", f"-Xms{min(mem, 1)}G", f"-Dvaulthub={self.id}"]
        if self.conf["kind"] == "forge":
            fv = self.conf.get("loaderVersion", "")
            return args + [f"@libraries/net/minecraftforge/forge/{self.conf['mc']}-{fv}/unix_args.txt", "nogui"]
        return args + ["-jar", "server.jar", "nogui"]

    def start(self, taken_ports=()):
        with self.lock:
            if self.state in ("starting", "running", "stopping", "setup"):
                return
            if not self.conf.get("installed"):
                raise Error("This server isn't set up yet.")
            if not self.conf.get("eula"):
                raise Error("Agree to Minecraft's EULA first.")
            self.state, self.error = "starting", ""
        try:
            r = self.remote
            self.write_properties()
            run = " ".join(self.command_line())
            inner = f"cd ~/{self.rdir} && {{ {run}; echo \"@@VH-EXIT $?\"; }} 2>&1 | tee -a console.log"
            r.run(f"cd {self.rdir} && printf 'eula=true\\n' > eula.txt && : > console.log && "
                  f"tmux kill-session -t {self.session} 2>/dev/null; "
                  f"tmux new-session -d -s {self.session} {_q('bash -c ' + _q(inner))}")
        except Error:
            self.state = "stopped"
            raise
        self.players, self.empty_since, self.started, self.ready_at = {}, 0, _now(), 0
        self.add_log("Starting the server on your free Oracle server...", "info")
        self.follow()

    def follow(self, replay=False):
        """Read the server's console (from the free server) as it comes."""
        if self.follower and self.follower.poll() is None:
            return
        try:
            proc = self.remote.stream(f"tail -n +1 -F {self.rdir}/console.log 2>/dev/null")
        except Error:
            return
        self.follower = proc
        threading.Thread(target=self._follow_read, args=(proc, replay), daemon=True).start()

    def _follow_read(self, proc, replay):
        quiet_until = _now() + 3 if replay else 0
        for raw in proc.stdout:
            line = ANSI.sub("", raw.rstrip("\r\n"))
            if not line:
                continue
            if line.startswith("@@VH-EXIT"):
                code = line.split()[-1]
                with self.lock:
                    stopping = self.state == "stopping"
                    self.state = "stopped" if stopping or code == "0" else "error"
                    if self.state == "error":
                        self.error = "The server stopped by itself. See the console for why."
                    self.players, self.ready_at, self.mem_mb = {}, 0, 0
                self.add_log("Server stopped." if self.state == "stopped" else self.error, "info" if self.state == "stopped" else "warn")
                self.stop_tunnel()
                break
            if replay and _now() < quiet_until and self.state == "running":
                self.add_log(self._short(line), "")  # (old lines, after VaultHub opened again)
                continue
            self.on_line(line)
        try:
            proc.kill()
        except OSError:
            pass
        if self.follower is proc:
            self.follower = None
            if self.state in ("starting", "running", "stopping"):
                time.sleep(5)  # the connection dropped: the server itself keeps going there
                self.attach()

    def attach(self):
        """After VaultHub opens (or the connection drops): is the server running there? Then follow it."""
        try:
            out = self.remote.run(f"tmux has-session -t {self.session} 2>/dev/null && echo up; "
                                  f"tmux has-session -t {self.session}-bore 2>/dev/null && grep -ao 'listening at [^ ]*' {self.rdir}/bore.log | tail -1; true",
                                  timeout=30)
        except Error as e:
            self.tunnel_note = str(e)
            return
        if "up" not in out.split("\n")[0]:
            if self.state in ("starting", "running", "stopping"):
                self.state = "stopped"
            return
        if self.state not in ("running", "starting"):
            self.state, self.ready_at = "running", self.ready_at or _now()
        m = re.search(r"listening at (\S+)", ANSI.sub("", out))
        if m:
            self.address = m.group(1)
        self.follow(replay=True)
        try:
            self.send("list")
        except Error:
            pass

    RE_LIST = re.compile(r"There are \d+ of a max(?: of)? \d+ players online:\s*(.*)$")

    def on_line(self, line):
        m = self.RE_LIST.search(line)
        if m:
            names = [n.strip() for n in m.group(1).split(",") if n.strip()]
            self.players = {n: self.players.get(n, _now()) for n in names}
        super().on_line(line)

    def send(self, text):
        text = str(text or "").strip().lstrip("/")
        if not text:
            return
        if self.state not in ("running", "starting", "stopping"):
            raise Error("The server isn't running.")
        self.remote.run(f"tmux send-keys -t {self.session} -l -- {_q(text)} && tmux send-keys -t {self.session} Enter")

    def stop(self, wait=False, why=""):
        if self.state not in ("running", "starting"):
            return
        self.add_log(why or "Stopping the server (saving the world first)...", "info")
        try:
            self.send("stop")
        except Error as e:
            self.add_log(str(e), "warn")
            return
        self.state = "stopping"
        self.stop_tunnel()

    def kill(self):
        self.remote.run(f"tmux kill-session -t {self.session} 2>/dev/null; tmux kill-session -t {self.session}-bore 2>/dev/null; true")

    def _on_ready(self):
        self.sync_players()
        self.add_log("Ready! It keeps running even when your PC is off.", "ok")
        if self.conf["settings"].get("share"):
            self.start_tunnel()

    def start_tunnel(self):
        want = int(self.conf.get("borePort") or 0)
        r = self.remote
        port = self.conf.get("port", 25565)
        for attempt in (want, 0) if want else (0,):
            try:
                out = r.run(f"cd {self.rdir} && tmux kill-session -t {self.session}-bore 2>/dev/null; : > bore.log; "
                            f"tmux new-session -d -s {self.session}-bore {_q(f'$HOME/vaulthub/_tools/bore local {port} --local-host 127.0.0.1 --to {BORE_HOST} --port {attempt} 2>&1 | tee bore.log')}; "
                            "for i in $(seq 1 30); do grep -ao 'listening at [^ ]*' bore.log && break; sleep 0.5; done; true", timeout=40)
            except Error as e:
                self.tunnel_note = str(e)
                return
            m = re.search(r"listening at (\S+)", ANSI.sub("", out))
            if m:
                self.address, self.tunnel_note = m.group(1), ""
                self.conf["borePort"] = int(self.address.rsplit(":", 1)[1])
                self.save()
                self.add_log(f"Friends anywhere join at {self.address}", "ok")
                return
        self.tunnel_note = "The free address isn't working right now. Try again in a bit."

    def stop_tunnel(self):
        self.address = ""
        try:
            self.remote.run(f"tmux kill-session -t {self.session}-bore 2>/dev/null; true", timeout=20)
        except Error:
            pass

    def tick(self):
        if self.state == "running":
            try:
                out = self.remote.run(f"ps -eo rss,args | grep -F -- '-Dvaulthub={self.id}' | grep -v grep | awk '{{s+=$1}} END {{print s+0}}'", timeout=20)
                self.mem_mb = int(out.strip() or 0) // 1024
            except (Error, ValueError):
                pass
            s = self.conf["settings"]
            hours = int(s.get("backupHours") or 0)
            since = float(self.conf.get("lastBackup") or 0) or self.ready_at
            if hours and not self.backing_up and _now() - since > hours * 3600:
                try:
                    self.backup("auto")
                except Error:
                    pass

    def delete_files(self):
        try:
            self.kill()
            self.remote.run(f"rm -rf {self.rdir}")
        except Error:
            pass


# The setup script that runs on the Oracle server (bash). "@@step N text" lines move the progress bar.
REMOTE_SETUP = r"""
set -e
D="$HOME/{dir}"; T="$HOME/vaulthub/_tools"; mkdir -p "$D" "$T"
A=$(uname -m); JA=x64; BA=x86_64; [ "$A" = aarch64 ] && JA=aarch64 && BA=aarch64
J="$T/java-{major}"
if [ ! -x "$J/bin/java" ]; then
  echo "@@step 10 Getting Java {major}"
  JURL=$(printf %s {java} | sed "s#{{major}}#{major}#; s#windows#linux#; s#/x64/#/$JA/#")
  curl -fsSL -A {ua} -o "$T/java.tgz" "$(echo "$JURL" | sed 's#{{image}}#jre#')" || curl -fsSL -A {ua} -o "$T/java.tgz" "$(echo "$JURL" | sed 's#{{image}}#jdk#')"
  rm -rf "$J.new"; mkdir -p "$J.new"; tar xzf "$T/java.tgz" -C "$J.new" --strip-components=1; rm -f "$T/java.tgz"
  rm -rf "$J"; mv "$J.new" "$J"
fi
if [ ! -x "$T/bore" ]; then
  echo "@@step 35 Getting the free address tool"
  BURL=$(printf %s {bore} | sed "s#{{arch}}#$BA#")
  curl -fsSL -o "$T/bore.tgz" "$BURL" && tar xzf "$T/bore.tgz" -C "$T" && rm -f "$T/bore.tgz" && chmod +x "$T/bore" || echo "(no free address tool)"
fi
echo "@@step 50 Getting the server"
cd "$D"
if [ -n "{forge}" ]; then
  curl -fsSL -A {ua} -o forge-installer.jar {url}
  echo "@@step 70 Setting up Forge (takes a minute)"
  "$J/bin/java" -jar forge-installer.jar --installServer > forge-install.log 2>&1 || {{ tail -n 20 forge-install.log; exit 1; }}
  rm -f forge-installer.jar forge-installer.jar.log
else
  curl -fsSL -A {ua} -o server.jar.part {url} && mv server.jar.part server.jar
fi
[ -n "{content}" ] && mkdir -p "{content}"
# The firewall on Oracle's Ubuntu: let Minecraft in (for joining by the server's own address).
sudo -n iptables -C INPUT -p tcp --dport 25565 -j ACCEPT 2>/dev/null || sudo -n iptables -I INPUT 6 -p tcp --dport 25565 -j ACCEPT 2>/dev/null || true
sudo -n netfilter-persistent save >/dev/null 2>&1 || true
echo "@@step 97 Almost done"
"""


# ---------------------------------------------------------------- all servers

def _make(folder):
    try:
        with open(os.path.join(folder, "server.json"), encoding="utf-8") as f:
            where = json.load(f).get("where")
    except (OSError, ValueError):
        where = None
    return OracleServer(folder) if where == "oracle" else Server(folder)


class Servers:
    def __init__(self):
        self.lock = threading.Lock()
        self.servers = {}
        self.ticker = None
        os.makedirs(ROOT, exist_ok=True)
        for d in sorted(os.listdir(ROOT)):
            if d.startswith("_") or not os.path.isfile(os.path.join(ROOT, d, "server.json")):
                continue
            s = _make(os.path.join(ROOT, d))
            if isinstance(s, OracleServer) and s.conf.get("installed"):
                threading.Thread(target=s.attach, daemon=True).start()
                self.ensure_ticker()
            if not s.conf.get("installed"):
                s.state = "error"
                s.error = "Setting up didn't finish. Press Try again."
            self.servers[s.id] = s

    def _tick_loop(self):
        while True:
            time.sleep(30)
            for s in list(self.servers.values()):
                try:
                    s.tick()
                except Exception:  # noqa: BLE001 (one server's trouble shouldn't stop the others)
                    pass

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
        name = str(data.get("name") or "").strip()[:40] or "My server"
        kind = data.get("kind")
        mc = str(data.get("mc") or "")
        if kind not in KINDS:
            raise Error("Pick a server type.")
        if not data.get("eula"):
            raise Error("You need to agree to Minecraft's EULA to run a server.")
        if mc not in versions_for(kind):
            raise Error(f"{kind.title()} doesn't have Minecraft {mc}.")
        where = "oracle" if data.get("where") == "oracle" else "pc"
        if where == "oracle" and not oracle_host().get("ip"):
            raise Error("Connect your free Oracle server first.")
        sid = uuid.uuid4().hex[:10]
        folder = os.path.join(ROOT, sid)
        os.makedirs(folder)
        with open(os.path.join(folder, "server.json"), "w", encoding="utf-8") as f:
            json.dump({"where": where}, f)
        s = _make(folder)
        if where == "oracle":
            # Each server on the Oracle machine gets its own port there (friends mostly use the free address).
            taken = {o.conf.get("port") for o in self.servers.values() if o.conf.get("where") == "oracle"}
            port = next(p for p in range(25565, 25700) if p not in taken)
            host = oracle_host()
            s.conf["settings"]["memoryGb"] = max(2, min(9, (int(host.get("memMb") or 12000) // 1024) - 3))
        else:
            taken = {o.conf.get("port") for o in self.servers.values() if o.conf.get("where") != "oracle"}
            port = free_port(25565, taken)
        s.conf.update({"name": name, "kind": kind, "mc": mc, "made": _now(), "eula": True, "where": where,
                       "port": port, "installed": False})
        settings_in = data.get("settings") or {}
        if isinstance(settings_in, dict):
            s.conf["settings"].update({k: v for k, v in settings_in.items() if k in DEFAULTS})
        me = str(data.get("me") or "").strip()
        if re.fullmatch(r"[A-Za-z0-9_]{2,16}", me):
            s.conf["allowed"], s.conf["ops"] = [me], [me]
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
        if isinstance(s, OracleServer):
            s.delete_files()
        with self.lock:
            self.servers.pop(s.id, None)
        shutil.rmtree(s.folder, ignore_errors=True)

    def stop_all(self):
        """When VaultHub closes: every server on this PC saves and stops. (The ones on Oracle keep going.)"""
        for s in self.servers.values():
            if isinstance(s, OracleServer) and s.follower:
                s.follower, f = None, s.follower
                try:
                    f.kill()
                except OSError:
                    pass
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

    def any_running(self):
        return any(s.proc for s in self.servers.values())


_servers = None
_lock = threading.Lock()


def servers():
    global _servers
    with _lock:
        if _servers is None:
            _servers = Servers()
        return _servers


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
