"""(3.18.0) ARK: Survival Evolved servers on the Servers/Mods page (the old ARK, not Ascended).

Same page and same buttons as Minecraft servers (gameservers.py), so this is a kind of gameservers.Server.
What's different:
- The server is Steam's free "ARK: Survival Evolved Dedicated Server" (app 376030), fetched with Valve's own
  SteamCMD (about 20 GB the first time).
- It doesn't talk on its console: VaultHub reads its log file (ShooterGame.log) and sends commands over
  RCON (the admin connection ARK has built in, on this PC only), with a password VaultHub makes up.
- Mods are Steam Workshop items. The server downloads them itself when it starts (-automanagedmods),
  and friends' games download them when they join.
- playit.gg gives a free UDP address for the game port; friends join with "open <address>" in ARK's console.
"""

import json
import os
import random
import re
import shutil
import socket
import string
import struct
import subprocess
import threading
import time
import urllib.parse
import urllib.request
import zipfile

import gameservers as g

APP_ID = "376030"  # ARK: Survival Evolved Dedicated Server (free, no Steam account needed)
GAME_ID = "346110"  # ARK: Survival Evolved itself (its Workshop)
STEAMCMD_URL = "https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip"
WORKSHOP_INFO = "https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/"
# (3.18.1) ARK's server needs two old Windows add-ons that a fresh PC doesn't have (or it stops with
# "XAPOFX1_5.dll was not found"): DirectX (June 2010) and Visual C++ 2013. Both are Microsoft's own installers.
DIRECTX_URL = "https://download.microsoft.com/download/8/4/A/84A35BF1-DAFE-4AE8-82AF-AD2AE20B6B14/directx_Jun2010_redist.exe"
VCREDIST_URL = "https://aka.ms/highdpimfc2013x64enu"
NEED_GB = 25  # (the server is about 20 GB, plus room for the world and mods)
SIZE_GB = 20
FAKE = os.environ.get("VH_ARK_FAKE", "")  # (tests: a script that acts like the server, see tests)

# id, name, needs the DLC to play (the server files have every map; players need the paid ones in their game)
MAPS = [("TheIsland", "The Island", False), ("TheCenter", "The Center", False), ("Ragnarok", "Ragnarok", False),
        ("Valguero_P", "Valguero", False), ("CrystalIsles", "Crystal Isles", False), ("LostIsland", "Lost Island", False),
        ("Fjordur", "Fjordur", False), ("ScorchedEarth_P", "Scorched Earth", True), ("Aberration_P", "Aberration", True),
        ("Extinction", "Extinction", True), ("Genesis", "Genesis: Part 1", True), ("Gen2", "Genesis: Part 2", True)]
MAP_NAMES = {m[0]: m[1] for m in MAPS}

DEFAULTS = {"password": "", "maxPlayers": 10, "pve": False, "difficulty": 5, "xp": 1, "taming": 1, "harvest": 1,
            "crosshair": True, "thirdPerson": True, "mapDot": True, "autoStop": True, "share": True,
            "joinPopup": True, "backupHours": 6, "keepBackups": 10, "memoryGb": 8}
MULTS = (1, 2, 3, 5, 10)

# A few well-known mods, offered on the Mods tab (titles and pictures come from Steam, live).
SUGGESTED = ["731604991", "1404697612", "1609138312"]  # Structures Plus, Awesome Spyglass, Dino Storage v2

READY = "advertising for join"
LOG_PREFIX = re.compile(r"^\[[^\]]*\]\[\s*\d+\]")


def _hidden():
    """(3.18.2) Start ARK's server without its empty black window (closing that window stopped the server)."""
    if os.name != "nt":
        return None
    si = subprocess.STARTUPINFO()
    si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    si.wShowWindow = 0  # SW_HIDE
    return si


def _secret(n=16):
    return "".join(random.SystemRandom().choice(string.ascii_letters + string.digits) for _ in range(n))


def _clean(text, n=60):
    """Text that goes on ARK's command line: no ? (it splits options), quotes or odd characters."""
    return re.sub(r'[?"=\\\x00-\x1f]', "", str(text or "")).strip()[:n]


# ---------------------------------------------------------------- SteamCMD

def steamcmd(step=None):
    """Valve's SteamCMD (it updates itself the first time it runs)."""
    folder = os.path.join(g.TOOLS, "steamcmd")
    exe = os.path.join(folder, "steamcmd.exe")
    if not os.path.isfile(exe):
        zpath = os.path.join(g.TOOLS, "steamcmd.zip")
        g.download(STEAMCMD_URL, zpath, step)
        with zipfile.ZipFile(zpath) as z:
            z.extractall(folder)
        os.remove(zpath)
    return exe


def _sys32(name):
    return os.path.isfile(os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", name))


def missing_runtimes():
    """Which of DirectX (June 2010) / Visual C++ 2013 this PC still needs, for ARK's server."""
    if os.name != "nt" or FAKE:
        return []
    out = []
    if not _sys32("XAPOFX1_5.dll") or not _sys32("X3DAudio1_7.dll"):
        out.append("directx")
    if not _sys32("msvcr120.dll") or not _sys32("msvcp120.dll"):
        out.append("vc2013")
    return out


def _elevated(exe, args):
    """Run an installer as administrator (Windows asks once) and wait for it."""
    q = lambda t: "'" + str(t).replace("'", "''") + "'"  # noqa: E731
    cmd = f"Start-Process -FilePath {q(exe)} -ArgumentList {q(args)} -Verb RunAs -Wait"
    subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", cmd], capture_output=True,
                   timeout=1200, creationflags=g.NO_WINDOW)


def install_runtimes(log):
    need = missing_runtimes()
    if not need:
        return
    log("ARK's server needs DirectX and Visual C++ 2013 from Microsoft. Installing them (Windows asks for permission)...", "info")
    folder = os.path.join(g.TOOLS, "ark-runtimes")
    try:
        if "directx" in need:
            exe = os.path.join(folder, "directx_Jun2010_redist.exe")
            if not os.path.isfile(exe):
                g.download(DIRECTX_URL, exe)
            out = os.path.join(folder, "directx")
            os.makedirs(out, exist_ok=True)
            subprocess.run([exe, "/Q", f"/T:{out}"], capture_output=True, timeout=600, creationflags=g.NO_WINDOW)
            _elevated(os.path.join(out, "DXSETUP.exe"), "/silent")
        if "vc2013" in need:
            exe = os.path.join(folder, "vcredist_x64_2013.exe")
            if not os.path.isfile(exe):
                g.download(VCREDIST_URL, exe)
            _elevated(exe, "/install /quiet /norestart")
    except (OSError, subprocess.SubprocessError) as e:
        log(f"Installing them didn't finish: {e}", "warn")
    if missing_runtimes():
        raise g.Error("ARK's server needs DirectX (June 2010) and Visual C++ 2013. Press Start again and say Yes when "
                      "Windows asks, or install them yourself from Microsoft's site.")
    log("DirectX and Visual C++ are installed.", "ok")


def workshop_info(ids):
    """{id: {title, icon, size, updated}} for Steam Workshop items (ARK ones only)."""
    ids = [i for i in ids if re.fullmatch(r"\d{4,20}", str(i))][:50]
    if not ids:
        return {}
    body = {"itemcount": str(len(ids))}
    body.update({f"publishedfileids[{n}]": i for n, i in enumerate(ids)})
    req = g._req(WORKSHOP_INFO, urllib.parse.urlencode(body).encode())
    try:
        with urllib.request.urlopen(req, timeout=20, context=g._ctx()) as r:
            items = json.loads(r.read().decode("utf-8")).get("response", {}).get("publishedfiledetails", [])
    except (OSError, ValueError) as e:
        raise g.Error("Couldn't reach Steam. Check your connection and try again.") from e
    out = {}
    for it in items:
        if it.get("result") != 1 or str(it.get("consumer_app_id") or it.get("creator_app_id")) != GAME_ID:
            continue
        out[str(it["publishedfileid"])] = {"title": it.get("title") or "Mod", "icon": it.get("preview_url") or "",
                                           "size": int(it.get("file_size") or 0), "updated": int(it.get("time_updated") or 0),
                                           "subs": int(it.get("lifetime_subscriptions") or it.get("subscriptions") or 0),
                                           "about": _about(it.get("description") or "")}
    return out


WORKSHOP_BROWSE = "https://steamcommunity.com/workshop/browse/"


def search_workshop(query, page=1):
    """ARK mods on the Steam Workshop, best match first (or most popular with no words).
    Steam's search needs a key VaultHub doesn't have, so this reads the Workshop's own page for the ids in
    order, then gets each mod's title and picture from Steam's open details call."""
    query = str(query or "").strip()[:80]
    page = max(1, min(20, int(page or 1)))

    def load():
        args = {"appid": GAME_ID, "section": "readytouseitems", "p": str(page), "numperpage": "30"}
        args.update({"searchtext": query, "browsesort": "textsearch", "actualsort": "textsearch"} if query
                    else {"browsesort": "totaluniquesubscribers", "actualsort": "totaluniquesubscribers"})
        url = WORKSHOP_BROWSE + "?" + urllib.parse.urlencode(args)
        try:
            with urllib.request.urlopen(g._req(url, accept="text/html"), timeout=20, context=g._ctx()) as r:
                html = r.read(3_000_000).decode("utf-8", "replace")
        except OSError as e:
            raise g.Error("Couldn't reach the Steam Workshop. Check your connection and try again.") from e
        ids = list(dict.fromkeys(re.findall(r"filedetails/\?id=(\d{4,20})", html)))[:30]
        info = workshop_info(ids)
        return [dict(info[i], id=i) for i in ids if i in info]
    return g._cached(f"ark-ws:{query.lower()}:{page}", load, ttl=1800)


def _about(text):
    """The first plain words of a Workshop description (no [b]tags[/b], links or mod-id lines)."""
    text = re.sub(r"\[[^\]]{0,40}\]", " ", text)
    text = re.sub(r"https?://\S+|mod id:?\s*\d+", " ", text, flags=re.I)
    text = re.sub(r"\s+", " ", text).strip(" -:|")
    return text[:120].rsplit(" ", 1)[0] + "..." if len(text) > 120 else text


def mod_id(text):
    """A Workshop link or a plain number -> the mod's id."""
    text = str(text or "").strip()
    m = re.search(r"[?&]id=(\d{4,20})", text) or re.fullmatch(r"(\d{4,20})", text)
    if not m:
        raise g.Error("Paste a Steam Workshop link for an ARK mod (or its number).")
    return m.group(1)


# ---------------------------------------------------------------- RCON (Valve's admin connection)

class Rcon:
    def __init__(self, port, password):
        self.port, self.password, self.sock, self.lock, self.n = port, password, None, threading.Lock(), 0

    def _packet(self, kind, body):
        self.n += 1
        data = struct.pack("<ii", self.n, kind) + body.encode("utf-8") + b"\x00\x00"
        self.sock.sendall(struct.pack("<i", len(data)) + data)
        return self.n

    def _recv(self):
        def exact(n):
            buf = b""
            while len(buf) < n:
                part = self.sock.recv(n - len(buf))
                if not part:
                    raise OSError("closed")
                buf += part
            return buf
        size = struct.unpack("<i", exact(4))[0]
        data = exact(size)
        rid, kind = struct.unpack("<ii", data[:8])
        return rid, kind, data[8:-2].decode("utf-8", "replace")

    def _connect(self):
        self.sock = socket.create_connection(("127.0.0.1", self.port), timeout=5)
        rid = self._packet(3, self.password)
        while True:
            got, kind, _ = self._recv()
            if kind == 2:
                if got == -1:
                    raise OSError("wrong password")
                if got == rid:
                    return

    def close(self):
        if self.sock:
            try:
                self.sock.close()
            except OSError:
                pass
        self.sock = None

    def run(self, command):
        with self.lock:
            for attempt in range(2):
                try:
                    if not self.sock:
                        self._connect()
                    rid = self._packet(2, command)
                    while True:
                        got, _kind, body = self._recv()
                        if got == rid:
                            return body.strip()
                except OSError:
                    self.close()
                    if attempt:
                        raise
        return ""


# ---------------------------------------------------------------- one ARK server

class ArkServer(g.Server):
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
        self.conf.setdefault("arkMods", [])  # [{id, title, icon, off}] in load order
        self.steam_ids = {}  # player name -> Steam id (for kicking)
        self.rcon = None
        self._log_pos = 0

    @property
    def game_dir(self):
        return os.path.join(self.folder, "game")

    @property
    def exe(self):
        return os.path.join(self.game_dir, "ShooterGame", "Binaries", "Win64", "ShooterGameServer.exe")

    @property
    def log_path(self):
        return os.path.join(self.game_dir, "ShooterGame", "Saved", "Logs", "ShooterGame.log")

    @property
    def content_dir(self):
        return os.path.join(self.game_dir, "ShooterGame", "Content", "Mods")

    # ---- what the page shows

    def summary(self):
        c = self.conf
        mods = [m for m in c["arkMods"] if not m.get("off")]
        q = c.get("queryPort", 27015)
        return {
            "id": self.id, "game": "ark", "name": c.get("name", "Server"), "map": c.get("map", "TheIsland"), "arkMap": c.get("map", "TheIsland"),
            "mapName": MAP_NAMES.get(c.get("map"), c.get("map", "")), "kind": "ark", "mc": "",
            "state": self.state, "error": self.error, "crash": self.crash, "setup": dict(self.setup),
            "players": sorted(self.players), "maxPlayers": c["settings"]["maxPlayers"],
            "address": self.address, "lan": f"{g.lan_ip()}:{q}" if g.lan_ip() else "", "tunnelNote": self.tunnel_note,
            "port": c.get("port", 7777), "queryPort": q, "joinIp": c.get("joinIp", ""),
            "uptime": int(g._now() - self.ready_at) if self.state == "running" and self.ready_at else 0,
            "mods": len(mods), "made": c.get("made", 0), "lastBackup": c.get("lastBackup", 0), "memMb": self.mem_mb,
            "memoryGb": c["settings"]["memoryGb"], "icon": "", "needsSetup": not c.get("installed"),
        }

    def detail(self, since=0):
        out = self.summary()
        with self.lock:
            out["log"] = [line for line in self.log if line[0] > since][-g.LOG_LINES:]
        out["settings"] = dict(self.conf["settings"])
        out["allowed"], out["ops"], out["modList"], out["knocked"] = [], [], [], []
        out["arkMods"] = [dict(m, next=bool(self.started and float(m.get("added") or 0) > self.started)) for m in self.conf["arkMods"]]
        out["adminPass"] = self.conf.get("adminPass", "")
        out["maps"] = [{"id": m[0], "name": m[1], "dlc": m[2]} for m in MAPS]
        out["stats"] = {k: v for k, v in self.stats.items() if k != "worldAt"}
        out["backups"] = self.backups()
        out["backingUp"] = self.backing_up
        out["playit"] = g.PLAYIT.status()
        out["map"], out["pack"] = {"on": False, "port": 0}, None
        return out

    # ---- setting it up

    def install(self):
        try:
            self.state, self.error = "setup", ""
            self._step("Checking free space", 1)
            os.makedirs(self.game_dir, exist_ok=True)
            have = shutil.disk_usage(self.game_dir).free / 1e9
            if have < NEED_GB and not os.path.isfile(self.exe):
                raise g.Error(f"ARK's server needs about {NEED_GB} GB free, and this drive has {have:.0f} GB. Free up some space and press Try again.")
            if FAKE:
                self._fake_install()
            else:
                self._step("Getting SteamCMD (Steam's download tool)", 2)
                exe = steamcmd(self._bar("Getting SteamCMD (Steam's download tool)", 2, 5))
                self._steam_first_run(exe)
                for attempt in range(4):  # (SteamCMD often needs a second go, the first time)
                    if self._steam_update(exe) and os.path.isfile(self.exe):
                        break
                    if self._missing_config:
                        # (3.18.1) "Missing configuration": SteamCMD's saved info about the app is stale or
                        # half-written. Forget it (and the half-done install note) so the next go fetches it fresh.
                        self._forget_steam_cache(exe)
                    if attempt == 3:
                        break
                    self.add_log("SteamCMD stopped early. Trying again...", "warn")
                if not self._steam_ok and os.path.isfile(self.exe) and g._dir_size(self.game_dir) > 15e9:
                    self.add_log("Steam said it didn't finish, but the server's files are all there. Carrying on.", "info")
                elif not self._steam_ok:
                    raise g.Error("Steam didn't finish the download. Press Try again. If it keeps failing, restart the PC first.")
                if not os.path.isfile(self.exe):
                    raise g.Error("Steam didn't finish the download. Check the free space and your internet, then press Try again.")
                # The server fetches Workshop mods with its own copy of SteamCMD (-automanagedmods).
                mine = os.path.join(self.game_dir, "Engine", "Binaries", "ThirdParty", "SteamCMD", "Win64")
                os.makedirs(mine, exist_ok=True)
                if not os.path.isfile(os.path.join(mine, "steamcmd.exe")):
                    shutil.copy2(exe, os.path.join(mine, "steamcmd.exe"))
            self._step("Almost done", 98)
            if not self.conf.get("adminPass"):
                self.conf["adminPass"] = _secret()
            self.conf["installed"] = True
            self.save()
            self.state = "stopped"
            self._step("", 0)
            self.add_log("ARK server is set up. Press Start to play (starting takes a few minutes).", "ok")
        except g.Error as e:
            self.state, self.error = "error", str(e)
            self.add_log(str(e), "warn")
        except Exception as e:  # noqa: BLE001
            self.state, self.error = "error", "Setting up the server didn't work. Try again."
            self.add_log(f"Setup failed: {e}", "warn")

    def update_game(self):
        """Get ARK's newest server from Steam (when friends' games updated and they can't join)."""
        if self.state not in ("stopped", "error"):
            raise g.Error("Stop the server first.")
        self.state = "setup"
        threading.Thread(target=self.install, daemon=True).start()

    def _steam_first_run(self, exe):
        """SteamCMD updates itself the first time it runs, and a download started in that same run often fails.
        So it gets a run of its own first."""
        self._step("Updating SteamCMD", 5)
        try:
            subprocess.run([exe, "+login", "anonymous", "+quit"], cwd=os.path.dirname(exe), stdin=subprocess.DEVNULL,
                           capture_output=True, timeout=600, creationflags=g.NO_WINDOW)
        except (OSError, subprocess.SubprocessError):
            pass

    def _forget_steam_cache(self, exe):
        for path in (os.path.join(os.path.dirname(exe), "appcache"),):
            shutil.rmtree(path, ignore_errors=True)
        for name in ("appmanifest_376030.acf",):
            try:
                os.remove(os.path.join(self.game_dir, "steamapps", name))
            except OSError:
                pass

    def _steam_update(self, exe):
        """SteamCMD: fetch or update the server. Its progress lines don't always come through a pipe,
        so the folder's size moves the bar too."""
        label = "Downloading ARK's server (about 20 GB)"
        self._missing_config, self._steam_ok = False, False
        self._step(label, max(6, self.setup.get("progress", 0)))
        done = threading.Event()

        def by_size():
            while not done.wait(4):
                got = g._dir_size(self.game_dir) / (SIZE_GB * 1e9)
                pct = int(6 + 90 * min(got, 1))
                if pct > self.setup.get("progress", 0):
                    self._step(label, min(pct, 96))
        threading.Thread(target=by_size, daemon=True).start()
        try:
            proc = subprocess.Popen([exe, "+@sSteamCmdForcePlatformType", "windows", "+force_install_dir", self.game_dir,
                                     "+login", "anonymous", "+app_info_update", "1", "+app_update", APP_ID, "validate", "+quit"], cwd=os.path.dirname(exe),
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                                    creationflags=g.NO_WINDOW, text=True, encoding="utf-8", errors="replace")
            for raw in proc.stdout:
                line = raw.strip()
                m = re.search(r"progress: ([\d.]+)", line)
                if m and "download" in line.lower():
                    self._step(label, max(self.setup.get("progress", 0), int(6 + 90 * float(m.group(1)) / 100)))
                elif "verifying" in line.lower() and m:
                    self._step("Checking the downloaded files", max(self.setup.get("progress", 0), 96))
                elif line.lower().startswith("error!") or "ERROR" in line:
                    self.add_log(line, "warn")
                    if "missing configuration" in line.lower():
                        self._missing_config = True
                    if "0x202" in line:
                        raise g.Error("The drive ran out of space while Steam was downloading. Free up some space and press Try again.")
                elif "Success!" in line:
                    self.add_log(line, "ok")
                    self._steam_ok = True
            proc.wait()
            self._steam_ok = self._steam_ok or (proc.returncode == 0 and not self._missing_config)
            return self._steam_ok
        finally:
            done.set()

    def _fake_install(self):
        os.makedirs(os.path.dirname(self.exe), exist_ok=True)
        with open(self.exe, "w") as f:
            f.write("fake")
        for p in range(6, 97, 15):
            self._step("Downloading ARK's server (about 20 GB)", p)
            time.sleep(0.2)

    # ---- start and stop

    def options(self):
        """ARK's settings, the way its command line takes them (Map?Key=Value?...)."""
        c, s = self.conf, self.conf["settings"]
        opts = [c.get("map", "TheIsland"), "listen", f"SessionName={_clean(c.get('name'), 60) or 'VaultHub ARK'}",
                f"Port={c['port']}", f"QueryPort={c['queryPort']}", f"MaxPlayers={int(s['maxPlayers'])}",
                "RCONEnabled=True", f"RCONPort={c['rconPort']}", f"ServerAdminPassword={c['adminPass']}",
                f"ServerPVE={bool(s['pve'])}", f"OverrideOfficialDifficulty={float(s['difficulty']):.1f}",
                f"DifficultyOffset=1.0", f"XPMultiplier={s['xp']}", f"TamingSpeedMultiplier={s['taming']}",
                f"HarvestAmountMultiplier={s['harvest']}", f"ServerCrosshair={bool(s['crosshair'])}",
                f"AllowThirdPersonPlayer={bool(s['thirdPerson'])}", f"ShowMapPlayerLocation={bool(s['mapDot'])}"]
        if _clean(s.get("password")):
            opts.append(f"ServerPassword={_clean(s['password'], 40)}")
        mods = [m["id"] for m in c["arkMods"] if not m.get("off")]
        if mods:
            opts.append("GameModIds=" + ",".join(mods))
        return "?".join(opts)

    def command_line(self):
        args = [self.exe, self.options(), "-server", "-NoBattlEye", "-servergamelog", "-nosound"]
        if any(not m.get("off") for m in self.conf["arkMods"]):
            args.append("-automanagedmods")
        if FAKE:
            args = [*FAKE.split("|"), self.options(), self.log_path]
        return args

    def _ports(self, taken):
        """This PC's ports (7777 for the game, 27015 for Steam's list), then (3.18.3) a free UDP address from
        playit.gg that reaches the game port. (playit only gives TCP+UDP to paying accounts; ARK only needs UDP.)"""
        c = self.conf
        c["joinIp"] = ""
        c["port"] = g.free_port(7777, taken)
        c["queryPort"] = g.free_port(27015, {*taken, c["port"], c["port"] + 1})
        c["rconPort"] = g.free_port(27020, {*taken, c["port"], c["port"] + 1, c["queryPort"]})
        if c["settings"].get("share") and g.PLAYIT.secret() and not (FAKE and not os.environ.get("VH_PLAYIT_API")):
            self.add_log("Getting the address for friends from playit.gg...", "info")
            try:
                self._playit_ports(taken)
            except (g.Error, ValueError) as e:
                self.address = ""
                self.tunnel_note = str(e) if isinstance(e, g.Error) else "playit.gg gave an address VaultHub didn't understand."
                self.add_log(f"Free address: {self.tunnel_note}", "warn")
        self.save()

    def _playit_ports(self, taken):
        """(3.18.4) Two free UDP addresses: one for the game, one for Steam's server info (the "query" that
        +connect and the server list ask first). ARK tells players which game port to use, so on this PC the
        server uses the SAME numbers playit gave out, and each address is pointed at its own number here."""
        c, done = self.conf, self.conf.setdefault("playitPorts", {})
        got = {}
        for key, local in (("playitTunnel", c["port"]), ("playitQueryTunnel", c["queryPort"])):
            tid = c.get(key)
            known = done.get(tid) if tid else None
            addr = g.PLAYIT.address_for(self, port=known or local, kind="ark", key=key)
            host, public = addr.rsplit(":", 1)
            public = int(public)
            tid = c.get(key)
            if done.get(tid) != public:
                try:
                    g.PLAYIT.set_local_port(tid, public)
                except g.Error as e:
                    self.add_log(f"playit.gg: {e}", "warn")
                    raise g.Error(f"VaultHub couldn't point the address at the right port. On playit.gg, open the tunnel "
                                  f"for {addr}, set its local port to {public}, then press Stop and Start here.") from None
                done[tid] = public
            got[key] = (host, public)
        (ghost, gport), (qhost, qport) = got["playitTunnel"], got["playitQueryTunnel"]
        try:
            gip, qip = socket.gethostbyname(ghost), socket.gethostbyname(qhost)
        except OSError:
            gip, qip = ghost, qhost
        if gip != qip:
            self.add_log("playit.gg gave the two addresses different IPs, so joining may not work. Delete the newest "
                         "tunnel on playit.gg and press Stop and Start to get another.", "warn")
        c["port"], c["queryPort"] = gport, qport
        c["rconPort"] = g.free_port(27020, {*taken, gport, gport + 1, qport})
        self.address, self.tunnel_note, self.tunnel = f"{qip}:{qport}", "", True
        c["joinIp"] = f"{qip}:{qport}"

    def start(self, taken_ports=()):
        with self.lock:
            if self.state in ("starting", "running", "stopping", "setup"):
                return
            if not self.conf.get("installed"):
                raise g.Error("This server isn't set up yet.")
            self.state, self.error, self.crash = "starting", "", None
            self.players, self.empty_since, self.started, self.ready_at = {}, 0, g._now(), 0
            self._cpu_last, self.address, self.tunnel_note = None, "", ""
            self.stats = {"history": [], "peak": 0, "worldMb": self.stats.get("worldMb")}
        threading.Thread(target=self._launch, args=(set(taken_ports),), daemon=True).start()

    def _launch(self, taken):
        try:
            self._ports(taken)
            if not self.conf.get("adminPass"):
                self.conf["adminPass"] = _secret()
                self.save()
            install_runtimes(self.add_log)
            self.rcon = Rcon(self.conf["rconPort"], self.conf["adminPass"])
            try:
                self._log_pos = os.path.getsize(self.log_path)
            except OSError:
                self._log_pos = 0
            self.add_log("Starting the ARK server. This takes a few minutes" +
                         (" (longer the first time with new mods: it downloads them)." if self.conf["arkMods"] else "."), "info")
            proc = subprocess.Popen(self.command_line(), cwd=os.path.dirname(self.exe) if not FAKE else self.folder,
                                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                    creationflags=g.NO_WINDOW, startupinfo=_hidden())
            if g.on_spawn:
                g.on_spawn(proc)
        except Exception as e:  # noqa: BLE001
            self.state, self.error = "error", str(e) if isinstance(e, g.Error) else "The server didn't start."
            self.add_log(f"Start failed: {e}", "warn")
            self.stop_tunnel()
            return
        with self.lock:
            self.proc = proc
            stopped = self.state != "starting"  # (Stop was pressed while it was getting the address)
        if stopped:
            proc.kill()
        threading.Thread(target=self._tail, args=(proc,), daemon=True).start()
        threading.Thread(target=self._wait, args=(proc,), daemon=True).start()

    def _tail(self, proc):
        """Read ShooterGame.log as it grows (ARK starts a fresh one each time). (3.18.2) The log can be UTF-16,
        and ARK doesn't always write the "ready" line, so while it starts VaultHub also knocks on RCON:
        RCON only answers once the server is up."""
        utf16, knocked = None, 0
        while proc.poll() is None:
            try:
                size = os.path.getsize(self.log_path)
                if size < self._log_pos:
                    self._log_pos = 0
                with open(self.log_path, "rb") as f:
                    f.seek(self._log_pos)
                    raw = f.read()
                if utf16 is None and raw:
                    utf16 = raw[:2] in (b"\xff\xfe", b"\xfe\xff") or raw[1:2] == b"\x00"
                if utf16 and len(raw) % 2:
                    raw = raw[:-1]
                self._log_pos += len(raw)
                text = raw.decode("utf-16" if utf16 and raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-16-le" if utf16 else "utf-8", "replace")
                for line in text.replace("\ufeff", "").splitlines():
                    line = LOG_PREFIX.sub("", line).strip()
                    if line:
                        self.on_line(line)
            except OSError:
                pass
            if self.state == "starting" and self.rcon and time.time() - knocked > 15 and time.time() - self.started > 20:
                knocked = time.time()
                try:
                    self.rcon.run("ListPlayers")
                    if self.state == "starting":
                        self.state, self.ready_at, self.empty_since = "running", g._now(), g._now()
                        self._on_ready()
                except OSError:
                    pass
            time.sleep(1)

    def _wait(self, proc):
        code = proc.wait()
        with self.lock:
            if self.proc is proc:
                self.proc = None
                crashed = self.state != "stopping"
                self.state = "error" if crashed and code not in (0, None) else "stopped"
                if self.state == "error":
                    self.error = "The server stopped by itself. See the console for why."
                    self.crash = self.why_crashed()
                self.players, self.ready_at, self.mem_mb = {}, 0, 0
        if self.rcon:
            self.rcon.close()
        self.add_log("Server stopped." if self.state == "stopped" else self.error, "info" if self.state == "stopped" else "warn")
        self.stop_tunnel()

    def _quiet_line(self, line):
        low = line.lower()
        return any(x in low for x in ("commandline:", "logstreaming", "logmemory", "logexit:", "loginit:", "logconfig", "logtexture",
                                      "lognet: warning: unet", "logshaders", "failed to load", "logderiveddatacache"))

    def on_line(self, line):
        if self._quiet_line(line):
            return
        low = line.lower()
        kind = "warn" if ("error" in low or "warning" in low) else ""
        if READY in low and self.state == "starting":
            self.state, self.ready_at, self.empty_since = "running", g._now(), g._now()
            self.add_log(line, "")
            self._on_ready()
            return
        if "downloading mod" in low or "mod download" in low or "mounting mod" in low:
            kind = "info"
        self.add_log(line, kind)

    def _on_ready(self):
        where = (f"{self.address} (add it in Steam's Favorites list, then Join ARK > Favorites)" if self.address
                 else f"{g.lan_ip()}:{self.conf['queryPort']} (same Wi-Fi)")
        self.add_log(f"Ready! Friends join at {where}", "ok")

    def why_crashed(self):
        tail = " ".join(t for _a, t, _k in self.log[-40:]).lower()
        if "address already in use" in tail or "bind" in tail and "port" in tail:
            return {"why": "Another program is using the server's port.", "fix": "Close other game servers and press Start again."}
        if "out of memory" in tail or "ran out of memory" in tail:
            return {"why": "The PC ran out of memory. ARK's server needs about 6 to 8 GB.",
                    "fix": "Close other programs (or games) on that PC, turn off big mods, then press Start again."}
        if "mod" in tail and ("fail" in tail or "error" in tail):
            return {"why": "A mod didn't load.", "fix": "Turn off the newest mod on the Mods tab and press Start again."}
        return {"why": "ARK's server closed by itself.", "fix": "Press Start again. If it keeps happening, look at the last lines in the Console."}

    def send(self, text):
        text = str(text or "").strip().lstrip("/")
        if not text:
            return ""
        if text in ("save-off", "save-on"):  # (Minecraft's backup words: ARK doesn't need them)
            return ""
        if text.startswith("save-all"):
            text = "SaveWorld"
        if self.state not in ("running",) or not self.rcon:
            raise g.Error("Wait until the server is running." if self.state == "starting" else "The server isn't running.")
        try:
            out = self.rcon.run(text)
        except OSError as e:
            raise g.Error("The server didn't answer. Try again in a moment.") from e
        if text != "ListPlayers":
            self.add_log(f"> {text}", "info")
            if out and "no response" not in out.lower():
                for line in out.splitlines()[:20]:
                    self.add_log(line)
        return out

    def stop(self, wait=False, why=""):
        with self.lock:
            proc = self.proc
            if self.state == "starting" and not proc:
                self.state = "stopping"  # (still getting the address: _launch stops it)
                return
            if not proc or self.state == "stopping":
                return
            was_running = self.state == "running"
            self.state = "stopping"
            self.add_log(why or "Stopping the server (saving the world first)...", "info")

        def guard():
            try:
                if was_running and self.rcon:
                    self.rcon.run("SaveWorld")
                    time.sleep(2)
                    self.rcon.run("DoExit")
                else:
                    raise OSError
                proc.wait(timeout=120)
            except (OSError, subprocess.TimeoutExpired):
                proc.kill()
        if wait:
            guard()
        else:
            threading.Thread(target=guard, daemon=True).start()

    # ---- the address (made before it starts, see _ports)

    def retry_tunnel(self):
        if self.state != "running":
            raise g.Error("Start the server first.")
        self.conf["settings"]["share"] = True
        self.save()
        raise g.Error("Restart the server to get the free address (ARK picks its ports when it starts).")

    def start_tunnel(self):
        pass

    def stop_tunnel(self):
        self.tunnel, self.address = None, ""
        g.PLAYIT.done_with(self)

    # ---- players

    def sample(self):
        proc = self.proc
        if self.state != "running" or not proc:
            return
        try:
            out = self.send("ListPlayers")
            now = {}
            for line in (out or "").splitlines():
                m = re.match(r"\s*\d+\.\s*(.+?),\s*(\d+)\s*$", line)
                if m:
                    now[m.group(1)] = m.group(2)
            for name in now:
                if name not in self.players:
                    self.players[name] = g._now()
                    self.add_log(f"{name} joined", "ok")
                    if self.conf["settings"].get("joinPopup") and g.on_join:
                        try:
                            g.on_join(self.conf.get("name", "Server"), name)
                        except Exception:  # noqa: BLE001
                            pass
            for name in list(self.players):
                if name not in now:
                    self.players.pop(name, None)
                    self.add_log(f"{name} left", "info")
            self.steam_ids = now
            self.empty_since = 0 if self.players else (self.empty_since or g._now())
        except g.Error:
            pass
        self.mem_mb = g._memory_mb(proc.pid)
        cpu, now = g._cpu_seconds(proc.pid), time.time()
        if cpu is not None:
            if self._cpu_last:
                used, wall = cpu - self._cpu_last[0], now - self._cpu_last[1]
                if wall > 0:
                    self.stats["cpu"] = max(0, min(100, round(used / wall / (os.cpu_count() or 1) * 100)))
            self._cpu_last = (cpu, now)
        self.stats["peak"] = max(self.stats.get("peak", 0), len(self.players))
        h = self.stats.setdefault("history", [])
        h.append([int(now), len(self.players), self.stats.get("cpu"), self.mem_mb, None])
        del h[:-90]
        if not self.stats.get("worldAt") or now - self.stats["worldAt"] > 300:
            self.stats["worldAt"] = now
            self.stats["worldMb"] = round(sum(g._dir_size(os.path.join(self.folder, d)) for d in self.world_dirs()) / 1e6)

    def kick(self, name):
        sid = self.steam_ids.get(name)
        if not sid:
            raise g.Error("They already left.")
        self.send(f"KickPlayer {sid}")

    def set_player(self, name, allowed=None, op=None):
        raise g.Error("ARK uses a join password instead. Set it in Settings.")

    def sync_players(self):
        pass

    # ---- settings

    def set_settings(self, changes):
        s = self.conf["settings"]
        for key in ("pve", "crosshair", "thirdPerson", "mapDot", "autoStop", "share", "joinPopup"):
            if key in changes:
                s[key] = bool(changes[key])
        if "maxPlayers" in changes:
            s["maxPlayers"] = max(1, min(70, int(changes["maxPlayers"])))
        if "difficulty" in changes and float(changes["difficulty"]) in (1, 4, 5):
            s["difficulty"] = int(float(changes["difficulty"]))
        for key in ("xp", "taming", "harvest"):
            if key in changes and int(changes[key]) in MULTS:
                s[key] = int(changes[key])
        if "password" in changes:
            s["password"] = _clean(changes["password"], 40)
        if "backupHours" in changes:
            s["backupHours"] = int(changes["backupHours"]) if int(changes["backupHours"]) in (0, 1, 3, 6, 12, 24) else 6
        if "name" in changes and str(changes["name"]).strip():
            self.conf["name"] = _clean(changes["name"], 40) or self.conf.get("name")
        if changes.get("map") in MAP_NAMES:
            self.conf["map"] = changes["map"]
        self.save()

    # ---- mods (Steam Workshop)

    def add_ark_mod(self, text):
        mid = mod_id(text)
        if any(m["id"] == mid for m in self.conf["arkMods"]):
            raise g.Error("That mod is already on this server.")
        info = workshop_info([mid]).get(mid)
        if not info:
            raise g.Error("That isn't an ARK: Survival Evolved mod on the Steam Workshop.")
        with self.lock:
            self.conf["arkMods"].append({"id": mid, "title": info["title"], "icon": info["icon"], "added": g._now()})
            self.save()
        return info["title"]

    def _ark_mod(self, mid):
        m = next((m for m in self.conf["arkMods"] if m["id"] == str(mid)), None)
        if not m:
            raise g.Error("That mod is gone.")
        return m

    def toggle_mod(self, project, on):
        m = self._ark_mod(project)
        m["off"] = not on
        m["added"] = g._now()
        self.save()

    def remove_mod(self, project):
        m = self._ark_mod(project)
        with self.lock:
            self.conf["arkMods"].remove(m)
            self.save()

    def move_mod(self, project, step):
        mods = self.conf["arkMods"]
        m = self._ark_mod(project)
        i = mods.index(m)
        j = max(0, min(len(mods) - 1, i + (1 if int(step) > 0 else -1)))
        mods[i], mods[j] = mods[j], mods[i]
        m["added"] = g._now()
        self.save()

    def suggested(self):
        info = workshop_info(SUGGESTED)
        have = {m["id"] for m in self.conf["arkMods"]}
        return [dict(info[i], id=i) for i in SUGGESTED if i in info and i not in have]

    # ---- backups: the saved world (SavedArks)

    def world_dirs(self):
        rel = os.path.join("game", "ShooterGame", "Saved", "SavedArks")
        return [rel] if os.path.isdir(os.path.join(self.folder, rel)) else []

    def tick(self):
        s = self.conf["settings"]
        if self.state == "running":
            if s.get("autoStop") and not self.players and self.empty_since and g._now() - self.empty_since > g.EMPTY_STOP:
                self.stop(why="Nobody played for 30 minutes, so the server is stopping to save power.")
                return
            hours = int(s.get("backupHours") or 0)
            since = float(self.conf.get("lastBackup") or 0) or self.ready_at
            if hours and not self.backing_up and g._now() - since > hours * 3600 and self.world_dirs():
                try:
                    self.backup("auto")
                except g.Error:
                    pass

    # (Minecraft-only things)
    def map_mod(self):
        return None

    def icon_url(self):
        return ""


def create(folder, data, taken_ports):
    s = ArkServer(folder)
    name = _clean(data.get("name"), 40) or "My ARK"
    mp = data.get("map") if data.get("map") in MAP_NAMES else "TheIsland"
    s.conf.update({"game": "ark", "name": name, "map": mp, "made": g._now(), "port": 7777, "queryPort": 27015,
                   "rconPort": 27020, "installed": False, "adminPass": _secret()})
    s.conf["settings"]["password"] = _clean(data.get("password"), 40)
    s.save()
    return s
