"""VaultServer takes over from VaultHub on the same PC: its sign-in, storage folder and settings, the PCs that were
let in, and the game servers. Before VaultServer, all of that ran inside VaultHub.

Nothing is copied twice or deleted: game servers are moved by renaming their folders (the same drive, so it's
instant and a world is never half way), and VaultHub's own files only get "this PC isn't the server any more".
"""

import json
import os
import shutil
import urllib.error
import urllib.request

import gameservers
import settings
import storage
import windows

HUB = windows.data_dir("LelonsConverter")
HUB_SERVERS = os.path.join(HUB, "Servers")


class Error(Exception):
    pass


def _read(name):
    try:
        with open(os.path.join(HUB, name), encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def token():
    """VaultHub's sign-in on this PC (locked to this Windows account, so only the same person can open it)."""
    return settings.open_secret(_read("settings.json").get("library_token") or "") or ""


def servers():
    """The game servers still in VaultHub: their folder names."""
    try:
        return [d for d in sorted(os.listdir(HUB_SERVERS))
                if not d.startswith("_") and os.path.isfile(os.path.join(HUB_SERVERS, d, "server.json"))]
    except OSError:
        return []


def found():
    """What there is to take over, for the page."""
    old = _read("storage.json")
    return {"storage": bool(old.get("server")), "root": old.get("root") or "", "servers": len(servers())}


def _ask_vaulthub_to_stop():
    """VaultHub is open: it stops sharing and its game servers save and stop. (Closed: nothing to do.)
    Returns the game servers that were running."""
    try:
        with open(os.path.join(HUB, "running.port"), encoding="utf-8") as f:
            port, _, secret = f.read().strip().partition(" ")
        port = int(port)
    except (OSError, ValueError):
        return []
    head = {"X-Lelons-Token": secret, "Content-Type": "application/json"}
    try:  # (the file can be left over from a VaultHub that didn't close properly)
        urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}/api/state", headers=head), timeout=5).close()
    except (OSError, ValueError):
        return []
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{port}/api/vs-release", data=b"{}", headers=head, method="POST")
        with urllib.request.urlopen(req, timeout=90) as r:
            answer = json.loads(r.read() or b"{}")
    except urllib.error.HTTPError:  # (an older VaultHub, which doesn't know VaultServer)
        raise Error("VaultHub is open and still runs the server. Close it (or update it) and try again.") from None
    except (OSError, ValueError):
        answer = {}
    if not answer.get("ok"):
        raise Error("VaultHub didn't stop its server. Close VaultHub and try again.")
    return [str(x) for x in answer.get("running") or []]


def _write(folder, name, data):
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, name)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(data, f)
    os.replace(path + ".tmp", path)


def take():
    """Everything VaultHub ran on this PC comes over. Safe to run again: what's here already stays.
    Returns the game servers that were running, to start again here."""
    old = found()
    if not old["storage"] and not old["servers"]:
        return []
    running = _ask_vaulthub_to_stop()
    _take_storage()
    _take_servers()
    return running


def _take_storage():
    old = _read("storage.json")
    if not old.get("server"):
        return
    keep = ("root", "pc", "pcName", "events", "binWhen", "days", "lastWeekly")
    mine = storage._load()
    storage._save(**{k: old[k] for k in keep if k in old and k not in mine}, server=True)
    # The PCs you let in stay let in, and Remote keeps its password.
    was = _read("remote.json")
    import remote
    with remote._lock:
        here = remote._this_pc()
        here["stAllowed"] = {**(was.get("stAllowed") or {}), **(here.get("stAllowed") or {})}
        if was.get("pin") and not here.get("pin"):
            here["pin"] = was["pin"]
        remote._save(here)
    _write(HUB, "storage.json", {**old, "server": False})


def _take_servers():
    names = servers()
    if not names:
        return
    os.makedirs(gameservers.ROOT, exist_ok=True)
    left = []
    # (_tools: Java, SteamCMD and the playit.gg address, so nothing is downloaded or set up again)
    for name in ["_tools", *names]:
        src, dst = os.path.join(HUB_SERVERS, name), os.path.join(gameservers.ROOT, name)
        if not os.path.isdir(src) or os.path.isdir(dst) and name != "_tools":
            continue
        try:
            if os.path.isdir(dst):
                _merge(src, dst)
            else:
                os.rename(src, dst)
        except OSError:
            left.append(name)
    gameservers.reload()
    if [n for n in left if n != "_tools"]:
        raise Error("Some game servers couldn't move, because something has their files open. Close VaultHub and try again.")


def _merge(src, dst):
    """The tools folder is in both: only what's missing here comes over."""
    for name in os.listdir(src):
        a, b = os.path.join(src, name), os.path.join(dst, name)
        if not os.path.exists(b):
            shutil.move(a, b)
        elif os.path.isdir(a) and os.path.isdir(b) and name == "playit" and not os.path.exists(os.path.join(b, "playit.toml")):
            _merge(a, b)
