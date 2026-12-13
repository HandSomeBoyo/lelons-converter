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

    def write_properties(self):
        s = self.conf["settings"]
        wanted = {
            "gamemode": s["gamemode"], "difficulty": s["difficulty"], "white-list": str(bool(s["whitelist"])).lower(),
            "enforce-whitelist": str(bool(s["whitelist"])).lower(), "pvp": str(bool(s["pvp"])).lower(),
            "max-players": str(int(s["maxPlayers"])), "server-port": str(self.conf.get("port", 25565)),
            "motd": (s.get("motd") or self.conf.get("name", "A VaultHub server"))[:59],
            "online-mode": "true",
        }
        path = os.path.join(self.folder, "server.properties")
        lines, seen = [], set()
        try:
            with open(path, encoding="utf-8") as f:
                for line in f.read().splitlines():
                    key = line.split("=", 1)[0].strip()
                    if not line.startswith("#") and key in wanted:
                        lines.append(f"{key}={wanted[key]}")
                        seen.add(key)
                    else:
                        lines.append(line)
        except OSError:
            pass
        lines += [f"{k}={v}" for k, v in wanted.items() if k not in seen]
        with open(path, "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")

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

    def on_line(self, line):
        kind = ""
        if self.RE_WARN.search(line):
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

    def start_tunnel(self):
        if FAKE_JAVA:
            return
        try:
            exe = bore_exe()
        except Error as e:
            self.tunnel_note = "The free address didn't work: " + str(e)
            return
        want = int(self.conf.get("borePort") or 0)
        for attempt in (want, 0) if want else (0,):
            proc = subprocess.Popen([exe, "local", str(self.conf.get("port", 25565)), "--to", BORE_HOST, "--port", str(attempt)],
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

    def _wait_tunnel(self, proc):
        found = {}

        def read():
            for line in proc.stdout:
                m = re.search(r"listening at ([\w.\-]+:\d+)", line)
                if m:
                    found["a"] = m.group(1)
                    return
        t = threading.Thread(target=read, daemon=True)
        t.start()
        t.join(15)
        return found.get("a", "")

    def _watch_tunnel(self, proc):
        for _ in proc.stdout:
            pass  # (keeps the pipe from filling up)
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
        os.makedirs(self.content_dir, exist_ok=True)
        download(f["url"], os.path.join(self.content_dir, fname), limit=500_000_000)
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

    def _mod(self, project):
        m = next((m for m in self.conf["mods"] if m["project"] == project), None)
        if not m:
            raise Error("That mod isn't on this server.")
        return m

    def toggle_mod(self, project, on):
        m = self._mod(project)
        path = os.path.join(self.content_dir, m["file"])
        if on and m.get("off"):
            if os.path.isfile(path + ".disabled"):
                os.replace(path + ".disabled", path)
            m["off"] = False
        elif not on and not m.get("off"):
            if os.path.isfile(path):
                os.replace(path, path + ".disabled")
            m["off"] = True
        self.save()

    def remove_mod(self, project):
        m = self._mod(project)
        for p in (m["file"], m["file"] + ".disabled"):
            try:
                os.remove(os.path.join(self.content_dir, p))
            except OSError:
                pass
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


# ---------------------------------------------------------------- all servers

class Servers:
    def __init__(self):
        self.lock = threading.Lock()
        self.servers = {}
        self.ticker = None
        os.makedirs(ROOT, exist_ok=True)
        for d in sorted(os.listdir(ROOT)):
            if d.startswith("_") or not os.path.isfile(os.path.join(ROOT, d, "server.json")):
                continue
            s = Server(os.path.join(ROOT, d))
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
        sid = uuid.uuid4().hex[:10]
        folder = os.path.join(ROOT, sid)
        os.makedirs(folder)
        taken = {s.conf.get("port") for s in self.servers.values()}
        s = Server(folder)
        s.conf.update({"name": name, "kind": kind, "mc": mc, "made": _now(), "eula": True,
                       "port": free_port(25565, taken), "installed": False})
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
        if s.proc:
            raise Error("Stop the server first.")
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
