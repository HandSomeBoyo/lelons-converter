"""(3.15.0) The Mods side of the Servers/Mods page: mod packs for games that use Thunderstore (R.E.P.O.,
Lethal Company, Valheim and more), shared with friends by a code.

How it works, like other Thunderstore mod managers:
- Each pack lives in DATA_DIR/Mods/<game>/<pack id>/ with its own BepInEx folder ("profile"), so the game's
  own folder stays clean. Starting the game "modded" puts BepInEx's small loader (winhttp.dll and
  doorstop_config.ini) next to the game and tells it, by launch options, which profile to load.
- Mods come from thunderstore.io (the community's package list, kept for a few hours).
- A pack can be shared: its list of mods goes to the database (lelons_mp) under a short code. Friends type
  the code, VaultHub installs the same mods, and before each Play everyone's pack is brought in line.
- "Mods broke?": a pack remembers the last set of mods the game ran fine with (3+ minutes). If the game
  closes by itself within a minute of starting, the page offers to go back to that set.
"""
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import threading
import time
import uuid
import zipfile

import gameservers
import settings
import sfx

ROOT = os.path.join(settings.DATA_DIR, "Mods")
DL = os.path.join(ROOT, "_dl")
CACHE = os.path.join(ROOT, "_cache")
TS = "https://thunderstore.io"
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
CATALOG_TTL = 6 * 3600
RAN_OK = 180      # the game ran this long: this set of mods works
CRASH_FAST = 60   # the game closed by itself this soon: something's wrong

Error = gameservers.Error

# The games (Thunderstore community, Steam app, the game's own program)
GAMES = [
    {"id": "repo", "name": "R.E.P.O.", "community": "repo", "appid": "3241660", "exe": "REPO.exe"},
    {"id": "lethal-company", "name": "Lethal Company", "community": "lethal-company", "appid": "1966720", "exe": "Lethal Company.exe"},
    {"id": "valheim", "name": "Valheim", "community": "valheim", "appid": "892970", "exe": "valheim.exe"},
    {"id": "content-warning", "name": "Content Warning", "community": "content-warning", "appid": "2881650", "exe": "Content Warning.exe"},
    {"id": "peak", "name": "PEAK", "community": "peak", "appid": "3527290", "exe": "PEAK.exe"},
    {"id": "riskofrain2", "name": "Risk of Rain 2", "community": "riskofrain2", "appid": "632360", "exe": "Risk of Rain 2.exe"},
]
GAME = {g["id"]: g for g in GAMES}
CODE_RE = re.compile(r"^[A-Z2-9]{6,10}$")
FULL_RE = re.compile(r"^[A-Za-z0-9_]{1,64}-[A-Za-z0-9_]{1,128}$")
VER_RE = re.compile(r"^\d+\.\d+\.\d+$")


def _now():
    return time.time()


def _game(gid):
    g = GAME.get(gid or "")
    if not g:
        raise Error("VaultHub can't mod that game yet.")
    return g


def cover(g, kind="header"):
    """The game's picture from Steam's store (header 460x215, or the wide library hero)."""
    name = {"header": "header.jpg", "hero": "library_hero.jpg"}[kind]
    return f"https://cdn.cloudflare.steamstatic.com/steam/apps/{g['appid']}/{name}"


# ---------------------------------------------------------------- Steam: is the game installed, and where

def steam_dir():
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as k:
            path = winreg.QueryValueEx(k, "SteamPath")[0]
        if path and os.path.isdir(path):
            return os.path.normpath(path)
    except (ImportError, OSError):
        pass
    for p in (r"C:\Program Files (x86)\Steam", r"C:\Program Files\Steam", os.environ.get("VH_STEAM_DIR", "")):
        if p and os.path.isdir(p):
            return p
    return ""


def _libraries():
    base = steam_dir()
    if not base:
        return []
    libs = [base]
    try:
        with open(os.path.join(base, "steamapps", "libraryfolders.vdf"), encoding="utf-8", errors="replace") as f:
            for m in re.finditer(r'"path"\s+"([^"]+)"', f.read()):
                p = m.group(1).replace("\\\\", "\\")
                if p not in libs:
                    libs.append(p)
    except OSError:
        pass
    return libs


def game_dir(g):
    for lib in _libraries():
        acf = os.path.join(lib, "steamapps", f"appmanifest_{g['appid']}.acf")
        try:
            with open(acf, encoding="utf-8", errors="replace") as f:
                m = re.search(r'"installdir"\s+"([^"]+)"', f.read())
        except OSError:
            continue
        if m:
            path = os.path.join(lib, "steamapps", "common", m.group(1))
            if os.path.isdir(path):
                return path
    return ""


# ---------------------------------------------------------------- Thunderstore's mod list

_catalogs = {}  # community -> (loaded at, [mods], {full: mod})
_cat_lock = threading.Lock()


def _gunzip(raw):
    return gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw


def _fetch(url, timeout=60):
    req = gameservers._req(url, accept="application/json")
    req.add_header("Accept-Encoding", "gzip")
    try:
        import urllib.request
        with urllib.request.urlopen(req, timeout=timeout, context=gameservers._ctx()) as r:
            return _gunzip(r.read())
    except OSError as e:
        raise Error("Couldn't reach Thunderstore. Check your connection and try again.") from e


def _slim(p):
    """One package from Thunderstore, cut down to what the page needs."""
    vs = p.get("versions") or []
    if not vs:
        return None
    cats = [c for c in p.get("categories") or [] if isinstance(c, str)]
    v = vs[0]
    # (old, adult and modpack entries stay in the list so mods that need them still install, but are hidden when browsing)
    hide = bool(p.get("is_deprecated") or p.get("has_nsfw_content") or "Modpacks" in cats)
    return {"hide": hide, "full": p.get("full_name", ""), "name": p.get("name", ""), "owner": p.get("owner", ""), "cats": cats,
            "rating": int(p.get("rating_score") or 0), "downloads": sum(int(x.get("downloads") or 0) for x in vs),
            "version": v.get("version_number", ""), "about": (v.get("description") or "")[:200], "icon": v.get("icon") or "",
            "deps": [d for d in v.get("dependencies") or [] if isinstance(d, str)][:60], "size": int(v.get("file_size") or 0),
            "updated": p.get("date_updated") or "", "pinned": bool(p.get("is_pinned")),
            "versions": [x.get("version_number", "") for x in vs[:40]]}


def _download_catalog(community):
    out = []
    try:  # the list in parts (smaller, easier on memory for the big games)
        index = json.loads(_fetch(f"{TS}/c/{community}/api/v1/package-listing-index/"))
        for url in index:
            for p in json.loads(_fetch(url, timeout=120)):
                s = _slim(p)
                if s:
                    out.append(s)
    except (Error, ValueError, TypeError):
        out = [s for s in (_slim(p) for p in json.loads(_fetch(f"{TS}/c/{community}/api/v1/package/", timeout=180))) if s]
    return out


def catalog(community, fresh=False):
    with _cat_lock:
        hit = _catalogs.get(community)
        if hit and not fresh and _now() - hit[0] < CATALOG_TTL:
            return hit[1], hit[2]
        path = os.path.join(CACHE, community + ".v2.json")  # (v2: hidden entries kept)
        mods = None
        if not fresh:
            try:
                if _now() - os.path.getmtime(path) < CATALOG_TTL:
                    with open(path, encoding="utf-8") as f:
                        mods = json.load(f)
            except (OSError, ValueError):
                mods = None
        if mods is None:
            try:
                mods = _download_catalog(community)
            except Error:
                if hit:
                    return hit[1], hit[2]
                try:  # (an old list beats nothing)
                    with open(path, encoding="utf-8") as f:
                        mods = json.load(f)
                except (OSError, ValueError):
                    raise Error("Couldn't get the mod list from Thunderstore. Try again in a bit.") from None
            else:
                os.makedirs(CACHE, exist_ok=True)
                with open(path + ".tmp", "w", encoding="utf-8") as f:
                    json.dump(mods, f)
                os.replace(path + ".tmp", path)
        by = {m["full"]: m for m in mods}
        _catalogs[community] = (_now(), mods, by)
        return mods, by


def categories(community):
    mods, _ = catalog(community)
    count = {}
    for m in mods:
        if m.get("hide"):
            continue
        for c in m["cats"]:
            count[c] = count.get(c, 0) + 1
    return [c for c, n in sorted(count.items(), key=lambda x: -x[1]) if n >= 3 and c != "Libraries"][:14]


def search(gid, query="", cat="", sort="downloads", offset=0, limit=24):
    g = _game(gid)
    mods, _ = catalog(g["community"])
    q = (query or "").strip().lower()
    rows = [m for m in mods if not m.get("hide") and not m["name"].lower().startswith("bepinexpack")]
    if q:
        rows = [m for m in rows if q in m["name"].lower() or q in m["owner"].lower() or q in m["about"].lower()]
    if cat:
        rows = [m for m in rows if cat in m["cats"]]
    key = {"downloads": lambda m: -m["downloads"], "rating": lambda m: -m["rating"], "new": lambda m: m["updated"] and -time.mktime(
        time.strptime(m["updated"][:19], "%Y-%m-%dT%H:%M:%S"))}.get(sort, lambda m: -m["downloads"])
    rows.sort(key=lambda m: (not m["pinned"] and not q, key(m)))
    offset = max(0, int(offset or 0))
    return {"mods": [{k: v for k, v in m.items() if k not in ("versions", "deps")} for m in rows[offset:offset + limit]],
            "total": len(rows)}


# ---------------------------------------------------------------- the packs

def _clean_name(name, default="My pack"):
    name = re.sub(r"\s+", " ", str(name or "")).strip()[:40]
    return name or default


def _split(dep):
    """'Owner-Name-1.2.3' -> ('Owner-Name', '1.2.3')"""
    parts = dep.rsplit("-", 1)
    if len(parts) == 2 and VER_RE.match(parts[1]):
        return parts[0], parts[1]
    return dep, ""


def _vkey(v):
    try:
        return tuple(int(x) for x in v.split("."))
    except ValueError:
        return (0,)


class Pack:
    def __init__(self, folder):
        self.folder = folder
        self.id = os.path.basename(folder)
        self.lock = threading.RLock()
        self.conf = {}
        self.busy = None      # {"step", "progress"} while installing
        self.playing = None   # {"started", "seen"} while the game runs from this pack
        self.error = ""
        self.load()

    @property
    def profile(self):
        return os.path.join(self.folder, "profile")

    def load(self):
        with open(os.path.join(self.folder, "pack.json"), encoding="utf-8") as f:
            self.conf = json.load(f)
        self.conf.setdefault("mods", {})

    def save(self):
        with self.lock:
            path = os.path.join(self.folder, "pack.json")
            with open(path + ".tmp", "w", encoding="utf-8") as f:
                json.dump(self.conf, f, indent=1)
            os.replace(path + ".tmp", path)

    @property
    def game(self):
        return GAME[self.conf["game"]]

    def wanted(self):
        """What the pack is (the mods turned on, by version): what friends get, and what 'worked' means."""
        return {k: m["version"] for k, m in self.conf["mods"].items() if not m.get("off")}

    def hash(self, mods=None):
        mods = self.wanted() if mods is None else mods
        return hashlib.sha1("\n".join(f"{k}-{v}" for k, v in sorted(mods.items())).encode()).hexdigest()[:12]

    def summary(self):
        c = self.conf
        crash = c.get("crash")
        good = c.get("lastGood")
        return {"id": self.id, "name": c.get("name"), "game": c["game"], "code": c.get("code", ""),
                "mods": len([m for m in c["mods"].values() if not m.get("loader")]),
                "busy": self.busy, "playing": bool(self.playing), "error": self.error, "made": c.get("made", 0),
                "crash": crash if crash and good and good != self.wanted() else None, "hash": self.hash(),
                "synced": c.get("syncedHash", "") == self.hash() if c.get("code") else True}

    def detail(self):
        out = self.summary()
        _, by = catalog(self.game["community"]) if _catalogs.get(self.game["community"]) else ({}, {})
        rows = []
        needed_by = {}
        for k, m in self.conf["mods"].items():
            for d in m.get("deps", []):
                needed_by.setdefault(_split(d)[0], []).append(m.get("name", k))
        for k, m in sorted(self.conf["mods"].items(), key=lambda x: (x[1].get("loader", False), x[1].get("dep", False), x[1].get("name", x[0]).lower())):
            live = by.get(k)
            rows.append({"full": k, "name": m.get("name", k), "owner": m.get("owner", ""), "version": m["version"], "icon": m.get("icon", ""),
                         "off": bool(m.get("off")), "dep": bool(m.get("dep")), "loader": bool(m.get("loader")),
                         "neededBy": needed_by.get(k, [])[:3],
                         "update": live["version"] if live and _vkey(live["version"]) > _vkey(m["version"]) else ""})
        out["modList"] = rows
        up = self.conf.get("lastUpdate")
        if up:
            out["lastUpdate"] = {"at": up.get("at", 0), "changes": [dict(c, link=f"{TS}/c/{self.game['community']}/p/{c['full'].replace('-', '/', 1)}/changelog/")
                                                                     for c in up.get("changes", [])]}
        out["members"] = self.conf.get("members", [])
        out["gameDir"] = bool(game_dir(self.game))
        return out

    # ---- installing

    def _step(self, step, progress=None):
        self.busy = {"step": step, "progress": progress}

    def _zip_for(self, full, version, url=""):
        path = os.path.join(DL, f"{full}-{version}.zip")
        if not os.path.isfile(path):
            owner, name = full.split("-", 1)
            url = url or f"{TS}/package/download/{owner}/{name}/{version}/"
            gameservers.download(url, path, limit=1_000_000_000)
        return path

    def _extract(self, full, zpath, loader):
        """Unpack a mod into the profile the way Thunderstore mod managers do; returns the files it made."""
        made = []
        prof = self.profile
        with zipfile.ZipFile(zpath) as z:
            names = [n for n in z.namelist() if not n.endswith("/")]
            if loader:  # BepInExPack: its inner folder (BepInExPack/ or BepInExPack_Game/) is the profile's root
                inner = next((n.split("/")[0] + "/" for n in names if re.match(r"^BepInExPack[^/]*/", n)), "")
            for n in names:
                rel = n.replace("\\", "/")
                if loader:
                    if not inner or not rel.startswith(inner):
                        continue
                    dest = rel[len(inner):]
                else:
                    top, _, rest = rel.partition("/")
                    low = top.lower()
                    if not rest and low in ("manifest.json", "icon.png", "readme.md", "changelog.md", "license", "license.md", "license.txt"):
                        continue
                    if low == "bepinex" and rest:
                        dest = "BepInEx/" + rest
                    elif low in ("plugins", "patchers", "monomod", "core") and rest:
                        dest = f"BepInEx/{low}/{full}/{rest}"
                    elif low == "config" and rest:
                        dest = "BepInEx/config/" + rest
                    else:
                        dest = f"BepInEx/plugins/{full}/{rel}"
                path = os.path.normpath(os.path.join(prof, dest))
                if not path.startswith(os.path.normpath(prof) + os.sep):
                    continue  # (a zip that tries to write outside the pack)
                if dest.startswith("BepInEx/config/") and os.path.exists(path):
                    continue  # (keep settings you changed)
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with z.open(n) as src, open(path, "wb") as out:
                    shutil.copyfileobj(src, out)
                made.append(os.path.relpath(path, prof).replace("\\", "/"))
        return made

    def _remove_files(self, files):
        prof = self.profile
        for rel in files:
            rel = str(rel or "").replace("\\", "/")
            if not rel or rel.startswith("/") or ".." in rel.split("/") or ":" in rel:
                continue  # (3.19.0) only ever files inside the pack's own folder
            for p in (os.path.join(prof, rel), os.path.join(prof, rel) + ".old"):
                if rel.startswith("BepInEx/config/"):
                    continue
                try:
                    os.remove(p)
                except OSError:
                    pass
        # (and the folders that are empty now)
        for base in ("BepInEx/plugins", "BepInEx/patchers", "BepInEx/monomod", "BepInEx/core"):
            top = os.path.join(prof, base)
            for d, _, _ in sorted(os.walk(top), key=lambda x: -len(x[0])):
                if d != top:
                    try:
                        os.rmdir(d)
                    except OSError:
                        pass

    def _install_one(self, full, version, as_dep, by, done):
        if full in done:
            return
        done.add(full)
        live = by.get(full)
        if not live and full not in self.conf["mods"] and not version:
            _, by2 = catalog(self.game["community"], fresh=True)  # (maybe it's newer than our saved list)
            by.update(by2)
            live = by.get(full)
        if not live and full not in self.conf["mods"] and not version:
            raise Error(f"Couldn't find {full} on Thunderstore.")
        version = version or (live["version"] if live else self.conf["mods"][full]["version"])
        have = self.conf["mods"].get(full)
        loader = full.split("-", 1)[-1].startswith("BepInExPack")
        if live and version != live["version"] and version not in live.get("versions", []):
            version = live["version"]  # (that version is gone: the newest one)
        if have and have["version"] == version and os.path.isdir(self.profile):
            deps = have.get("deps", [])
        else:
            self._step(f"Downloading {live['name'] if live else full}")
            url = f"{TS}/package/download/{full.replace('-', '/', 1)}/{version}/"
            zpath = self._zip_for(full, version, url)
            deps = _manifest_deps(zpath)
            if deps is None:
                deps = live["deps"] if live else (have or {}).get("deps", [])
        for d in deps:
            dfull, dver = _split(d)
            cur = self.conf["mods"].get(dfull)
            if cur and _vkey(cur["version"]) >= _vkey(dver or "0.0.0"):
                done.add(dfull)
                continue
            # (a dependency is installed at the newest version, like other mod managers do)
            self._install_one(dfull, "" if dfull in by else dver, True, by, done)  # (not in the list: the version it asks for)
        if have and have["version"] == version and os.path.isdir(self.profile):
            if have.get("off") and not as_dep:
                self.toggle(full, True)
            if have.get("dep") and not as_dep:
                with self.lock:
                    have.pop("dep", None)
                    self.save()
            return
        if have:
            self._remove_files(have.get("files", []))
        files = self._extract(full, zpath, loader)
        entry = {"version": version, "name": live["name"] if live else (have or {}).get("name", full),
                 "owner": live["owner"] if live else (have or {}).get("owner", ""), "icon": live["icon"] if live else (have or {}).get("icon", ""),
                 "deps": deps, "files": files, "added": (have or {}).get("added", _now())}
        if loader:
            entry["loader"] = True
        if as_dep and not (have and not have.get("dep")):
            entry["dep"] = True
        with self.lock:
            self.conf["mods"][full] = entry
            self.save()

    def install(self, items, as_dep=False):
        """items: [(full, version or '')]"""
        _, by = catalog(self.game["community"])
        done = set()
        for full, version in items:
            if not FULL_RE.match(full or ""):
                raise Error("That mod name doesn't look right.")
            self._install_one(full, version, as_dep, by, done)
        self._drop_orphans()

    def _drop_orphans(self):
        """Mods that were only there because another mod needed them, and nothing needs them now."""
        while True:
            need = set()
            for m in self.conf["mods"].values():
                need.update(_split(d)[0] for d in m.get("deps", []))
            gone = [k for k, m in self.conf["mods"].items() if m.get("dep") and k not in need and not m.get("loader")]
            if not gone:
                return
            for k in gone:
                self._remove_files(self.conf["mods"][k].get("files", []))
                del self.conf["mods"][k]
            self.save()

    def remove(self, full):
        m = self.conf["mods"].get(full)
        if not m:
            return
        need = [x.get("name", k) for k, x in self.conf["mods"].items() if k != full and any(_split(d)[0] == full for d in x.get("deps", []))]
        if need:
            raise Error(f"{need[0]} needs this mod. Remove {need[0]} first.")
        self._remove_files(m.get("files", []))
        with self.lock:
            del self.conf["mods"][full]
            self.save()
        self._drop_orphans()

    def toggle(self, full, on):
        m = self.conf["mods"].get(full)
        if not m or m.get("loader"):
            return
        prof = self.profile
        for rel in m.get("files", []):
            if not rel.lower().endswith(".dll"):
                continue
            a, b = os.path.join(prof, rel), os.path.join(prof, rel) + ".old"
            try:
                if on and os.path.exists(b):
                    os.replace(b, a)
                elif not on and os.path.exists(a):
                    os.replace(a, b)
            except OSError:
                raise Error("Couldn't change that mod. Close the game and try again.") from None
        with self.lock:
            m["off"] = not on
            self.save()

    def apply(self, wanted):
        """Make the pack exactly {full: version} (a friend's pack, or the last one that worked)."""
        items = [(k, v) for k, v in wanted.items()]
        for k, m in list(self.conf["mods"].items()):
            if k in wanted and m.get("off"):
                self.toggle(k, True)
        self.install(items)
        # the ones that aren't wanted go (unless a wanted mod needs them)
        need = set()
        for k in wanted:
            need.update(_split(d)[0] for d in self.conf["mods"].get(k, {}).get("deps", []))
        for k, m in list(self.conf["mods"].items()):
            if k not in wanted and k not in need and not m.get("loader"):
                self._remove_files(m.get("files", []))
                del self.conf["mods"][k]
        self.save()
        self._drop_orphans()

    # ---- the background jobs (installs take a while; the page polls)

    def run(self, what, fn, push=True):
        if self.busy:
            raise Error("Hold on, VaultHub is still working on this pack.")
        if self.playing:
            raise Error("Close the game first, then try again.")
        self._step(what, None)
        self.error = ""

        def go():
            try:
                fn()
            except Error as e:
                self.error = str(e)
            except Exception:  # noqa: BLE001 (a broken mod zip never takes the app down)
                self.error = "Something went wrong installing mods. Try again."
            finally:
                try:
                    if push and not self.error:
                        _share_push(self)
                except Exception:  # noqa: BLE001 (offline: friends get it next time)
                    pass
                self.busy = None
        threading.Thread(target=go, daemon=True).start()

    # ---- playing

    def launch(self):
        g = self.game
        gdir = game_dir(g)
        steam = steam_dir()
        if not gdir or not steam:
            raise Error(f"Couldn't find {g['name']} on this PC. Install it on Steam first.")
        if self.playing:
            raise Error(f"{g['name']} is already running.")
        if not any(m.get("loader") for m in self.conf["mods"].values()):
            raise Error("This pack doesn't have BepInEx yet. Add a mod first.")
        prof = self.profile
        # the small loader goes next to the game (it only does anything with the launch options below)
        for name in ("winhttp.dll", "doorstop_config.ini", ".doorstop_version"):
            src = os.path.join(prof, name)
            if os.path.isfile(src):
                try:
                    shutil.copyfile(src, os.path.join(gdir, name))
                except OSError:
                    raise Error(f"Couldn't set up {g['name']} for mods. Close the game and try again.") from None
        target = os.path.join(prof, "BepInEx", "core", "BepInEx.Preloader.dll")
        try:
            with open(os.path.join(prof, "doorstop_config.ini"), encoding="utf-8", errors="replace") as f:
                v4 = "[General]" in f.read()
        except OSError:
            v4 = False
        args = (["--doorstop-enabled", "true", "--doorstop-target-assembly", target] if v4
                else ["--doorstop-enable", "true", "--doorstop-target", target])
        try:
            subprocess.Popen([os.path.join(steam, "steam.exe"), "-applaunch", g["appid"], *args], creationflags=NO_WINDOW)
        except OSError:
            raise Error("Couldn't start Steam.") from None
        self.playing = {"started": _now(), "seen": 0, "mods": self.wanted()}
        threading.Thread(target=self._watch, daemon=True).start()

    def _watch(self):
        """Did the game run fine with these mods, or close by itself right away?"""
        exe, p = self.game["exe"], self.playing
        try:
            while _now() - p["started"] < 150 and not _running(exe):
                time.sleep(3)
            if not _running(exe):
                return
            p["seen"] = _now()
            saved = False
            while _running(exe):
                if not saved and _now() - p["seen"] >= RAN_OK:
                    with self.lock:
                        self.conf["lastGood"] = p["mods"]
                        self.conf.pop("crash", None)
                        self.save()
                    saved = True
                time.sleep(3)
            ran = _now() - p["seen"]
            if ran < CRASH_FAST and not saved:
                with self.lock:
                    self.conf["crash"] = {"at": _now(), "ran": int(ran)}
                    self.save()
        finally:
            self.playing = None

    def update_all(self, items):
        """Update mods, remembering the pack from before so it can be undone, and what changed."""
        before = self.wanted()
        old = {k: m["version"] for k, m in self.conf["mods"].items()}
        try:
            self.install(items)
        finally:
            changes = []
            for k, m in self.conf["mods"].items():
                if m.get("loader") or old.get(k) == m["version"]:
                    continue
                changes.append({"full": k, "name": m.get("name", k), "from": old.get(k, ""), "to": m["version"], "new": k not in old})
            if changes:
                with self.lock:
                    self.conf["lastUpdate"] = {"at": _now(), "before": before, "changes": changes[:60]}
                    self.save()

    def undo_update(self):
        up = self.conf.get("lastUpdate")
        if not up:
            raise Error("There's no update to undo.")

        def go():
            self.apply(up["before"])
            with self.lock:
                self.conf.pop("lastUpdate", None)
                self.conf.pop("crash", None)
                self.save()
        self.run("Putting the old versions back", go)

    def rollback(self):
        good = self.conf.get("lastGood")
        if not good:
            raise Error("There's no earlier pack that worked yet.")

        def go():
            self.apply(good)
            with self.lock:
                self.conf.pop("crash", None)
                self.conf.pop("lastUpdate", None)
                self.save()
        self.run("Going back to the pack that worked", go)


def _manifest_deps(zpath):
    """The mod's own list of what it needs (manifest.json in its zip), or None."""
    try:
        with zipfile.ZipFile(zpath) as z:
            raw = z.read("manifest.json")
        deps = json.loads(raw.decode("utf-8-sig")).get("dependencies")
    except (KeyError, OSError, ValueError, zipfile.BadZipFile, AttributeError):
        return None
    return [d for d in deps if isinstance(d, str)][:60] if isinstance(deps, list) else None


def _running(exe):
    if os.name != "nt":
        return bool(os.environ.get("VH_FAKE_GAME_RUNNING")) and os.path.exists(os.environ["VH_FAKE_GAME_RUNNING"])
    try:
        out = subprocess.run(["tasklist", "/FO", "CSV", "/NH", "/FI", f"IMAGENAME eq {exe}"], capture_output=True,
                             text=True, creationflags=NO_WINDOW, timeout=10).stdout
    except (OSError, subprocess.SubprocessError):
        return False
    return exe.lower() in out.lower()


# ---------------------------------------------------------------- sharing (lelons_mp)

def _token():
    return settings.load().get("library_token") or ""


def _share_push(pack):
    """After a change: the shared pack (if any) gets the new list, so friends get it before they play."""
    if not pack.conf.get("code") or not _token():
        return
    res = sfx._rpc("lelons_mp", token=_token(), what="save", code=pack.conf["code"],
                   data={"game": pack.conf["game"], "name": pack.conf["name"], "mods": pack.wanted(), "hash": pack.hash()}) or {}
    with pack.lock:
        pack.conf["syncedHash"] = pack.hash()
        pack.conf["remoteHash"] = pack.hash()
        if isinstance(res.get("members"), list):
            pack.conf["members"] = res["members"][:50]
        pack.save()


class Packs:
    def __init__(self):
        self.packs = {}
        self.lock = threading.Lock()
        os.makedirs(ROOT, exist_ok=True)
        for g in os.listdir(ROOT):
            gdir = os.path.join(ROOT, g)
            if g.startswith("_") or not os.path.isdir(gdir):
                continue
            for pid in os.listdir(gdir):
                if os.path.isfile(os.path.join(gdir, pid, "pack.json")):
                    try:
                        p = Pack(os.path.join(gdir, pid))
                        self.packs[p.id] = p
                    except (OSError, ValueError, KeyError):
                        pass

    def get(self, pid):
        p = self.packs.get(pid or "")
        if not p:
            raise Error("That pack is gone.")
        return p

    def games(self):
        out = []
        for g in GAMES:
            packs = [p.summary() for p in self.packs.values() if p.conf["game"] == g["id"]]
            out.append({**g, "cover": cover(g), "hero": cover(g, "hero"), "installed": bool(game_dir(g)),
                        "packs": sorted(packs, key=lambda x: -x["made"])})
        return out

    def create(self, gid, name="", code=""):
        g = _game(gid)
        pid = uuid.uuid4().hex[:10]
        folder = os.path.join(ROOT, g["id"], pid)
        os.makedirs(os.path.join(folder, "profile"), exist_ok=True)
        conf = {"name": _clean_name(name), "game": g["id"], "mods": {}, "made": _now()}
        if code:
            conf["code"] = code
        with open(os.path.join(folder, "pack.json"), "w", encoding="utf-8") as f:
            json.dump(conf, f)
        p = Pack(folder)
        with self.lock:
            self.packs[p.id] = p
        return p

    def delete(self, pid):
        p = self.get(pid)
        if p.busy or p.playing:
            raise Error("Wait until it's done, then try again.")
        if p.conf.get("code") and _token():
            try:
                sfx._rpc("lelons_mp", token=_token(), what="leave", code=p.conf["code"])
            except Exception:  # noqa: BLE001 (leaving the group is best effort)
                pass
        with self.lock:
            self.packs.pop(p.id, None)
        shutil.rmtree(p.folder, ignore_errors=True)

    # ---- share codes

    def share(self, pid):
        p = self.get(pid)
        if not _token():
            raise Error("Sign in to VaultHub first (Account), so friends can find your pack.")
        if p.conf.get("code"):
            return p.conf["code"]
        res = sfx._rpc("lelons_mp", token=_token(), what="save", code=None,
                       data={"game": p.conf["game"], "name": p.conf["name"], "mods": p.wanted(), "hash": p.hash()}) or {}
        code = str(res.get("code") or "")
        if not CODE_RE.match(code):
            raise Error("Couldn't make a code. Try again.")
        with p.lock:
            p.conf["code"] = code
            p.conf["syncedHash"] = p.conf["remoteHash"] = p.hash()
            if isinstance(res.get("members"), list):
                p.conf["members"] = res["members"][:50]
            p.save()
        return code

    def remote(self, code):
        code = re.sub(r"[^A-Za-z0-9]", "", str(code or "")).upper()
        if not CODE_RE.match(code):
            raise Error("That code doesn't look right. It's 8 letters and numbers.")
        if not _token():
            raise Error("Sign in to VaultHub first (Account).")
        res = sfx._rpc("lelons_mp", token=_token(), what="get", code=code) or {}
        pack = res.get("pack") or {}
        mods = pack.get("mods") if isinstance(pack.get("mods"), dict) else {}
        mods = {k: v for k, v in mods.items() if FULL_RE.match(k) and isinstance(v, str) and VER_RE.match(v)}
        return code, pack, mods

    def join(self, code):
        code, pack, mods = self.remote(code)
        g = _game(pack.get("game"))
        mine = next((p for p in self.packs.values() if p.conf.get("code") == code), None)
        p = mine or self.create(g["id"], pack.get("name") or "Friends' pack", code)
        p.conf["members"] = (pack.get("members") or [])[:50]
        p.save()

        def go():
            p.apply(mods)
            with p.lock:
                p.conf["syncedHash"] = p.conf["remoteHash"] = p.hash()
                p.save()
            sfx._rpc("lelons_mp", token=_token(), what="synced", code=code, data={"hash": p.hash()})
        if not p.busy:
            p.run(f"Getting {pack.get('owner') or 'your friend'}'s mods", go, push=False)
        return p

    def sync(self, pid):
        """Bring a shared pack in line with the group (before playing). Returns True if it's already in line."""
        p = self.get(pid)
        if not p.conf.get("code"):
            return True
        code, pack, mods = self.remote(p.conf["code"])
        with p.lock:
            p.conf["members"] = (pack.get("members") or [])[:50]
            p.save()
        if p.hash(mods) == p.hash():
            sfx._rpc("lelons_mp", token=_token(), what="synced", code=code, data={"hash": p.hash()})
            with p.lock:
                p.conf["syncedHash"] = p.hash()
                p.save()
            return True

        def go():
            p.apply(mods)
            with p.lock:
                p.conf["syncedHash"] = p.conf["remoteHash"] = p.hash()
                p.save()
            sfx._rpc("lelons_mp", token=_token(), what="synced", code=code, data={"hash": p.hash()})
        p.run("Getting the group's newest mods", go, push=False)
        return False


_packs = None
_packs_lock = threading.Lock()


def packs():
    global _packs
    with _packs_lock:
        if _packs is None:
            _packs = Packs()
        return _packs


def do(action, data):
    """One thing the page asks for (raises Error with a friendly message)."""
    ps = packs()
    pid = data.get("id")
    if action == "games":
        return {"games": ps.games()}
    if action == "search":
        g = _game(data.get("game"))
        out = search(g["id"], data.get("query"), data.get("cat"), data.get("sort"), data.get("offset"))
        if not data.get("offset"):
            out["cats"] = categories(g["community"])
        return out
    if action == "create":
        p = ps.create(data.get("game"), data.get("name"))
        return {"pack": p.summary()}
    if action == "get":
        p = ps.get(pid)
        if not _catalogs.get(p.game["community"]) and not p.busy:
            try:
                catalog(p.game["community"])
            except Error:
                pass
        return {"pack": p.detail()}
    if action == "rename":
        p = ps.get(pid)
        with p.lock:
            p.conf["name"] = _clean_name(data.get("name"))
            p.save()
        p.run("Saving", lambda: None) if p.conf.get("code") and not p.busy else None
        return {}
    if action == "delete":
        ps.delete(pid)
        return {}
    if action == "install":
        p = ps.get(pid)
        full = str(data.get("full") or "")
        p.run("Installing", lambda: p.install([(full, str(data.get("version") or ""))]))
        return {}
    if action == "update-all":
        p = ps.get(pid)
        _, by = catalog(p.game["community"])
        items = [(k, by[k]["version"]) for k, m in p.conf["mods"].items() if k in by and _vkey(by[k]["version"]) > _vkey(m["version"])]
        if not items:
            return {"none": True}
        p.run("Updating mods", lambda: p.update_all(items))
        return {}
    if action == "update-undo":
        p = ps.get(pid)
        p.undo_update()
        return {}
    if action == "update-ok":
        p = ps.get(pid)
        with p.lock:
            p.conf.pop("lastUpdate", None)
            p.save()
        return {}
    if action == "remove":
        p = ps.get(pid)
        if p.busy or p.playing:
            raise Error("Wait until it's done, then try again.")
        p.remove(str(data.get("full") or ""))
        p.run("Saving", lambda: None) if p.conf.get("code") else None
        return {}
    if action == "toggle":
        p = ps.get(pid)
        if p.busy or p.playing:
            raise Error("Close the game first, then try again.")
        p.toggle(str(data.get("full") or ""), bool(data.get("on")))
        p.run("Saving", lambda: None) if p.conf.get("code") else None
        return {}
    if action == "play":
        p = ps.get(pid)
        if p.busy:
            raise Error("Hold on, VaultHub is still working on this pack.")
        if p.conf.get("code") and not data.get("skipSync"):
            try:
                if not ps.sync(p.id):
                    return {"syncing": True}
            except Error:
                pass  # (offline: play with what you have)
        p.launch()
        return {"started": True}
    if action == "share":
        return {"code": ps.share(pid)}
    if action == "join":
        p = ps.join(data.get("code"))
        return {"pack": p.summary()}
    if action == "sync":
        return {"same": ps.sync(pid)}
    if action == "rollback":
        ps.get(pid).rollback()
        return {}
    if action == "crash-ok":
        p = ps.get(pid)
        with p.lock:
            p.conf.pop("crash", None)
            p.save()
        return {}
    if action == "folder":
        return {"folder": ps.get(pid).profile}
    raise Error("Unknown action.")
