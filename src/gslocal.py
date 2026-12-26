"""What the Servers page can do with the game servers that run in this app (/api/gs-*).

VaultHub (main.py) and VaultServer (server_main.py) both answer with this. Making a new server is only
possible in VaultServer: VaultHub passes it on to there (see vaultserver.py)."""

import os
import urllib.parse

import gameservers
import gsshare
import windows

FILES = {"/api/gs-mod-file": "add_mod_file", "/api/gs-pack-file": "add_pack_file", "/api/gs-world-file": "add_world_file"}


def _downloads():
    return os.path.join(os.path.expanduser("~"), "Downloads")


def _show(path):
    if windows.NATIVE_PICK and os.path.isfile(path):
        windows.reveal(path)


def do(action, data):
    """One action. Returns what the page gets back (raises gameservers.Error or sfx.Error), or None if it isn't one."""
    gs = gameservers.servers()
    sid = data.get("id")
    if action == "list":
        return {"servers": gs.list(), "lan": gameservers.lan_ip()}
    if action == "versions":
        return {"versions": gameservers.versions_for(data.get("kind"))}
    if action == "playit-setup":  # the free address for friends: approve this PC on playit.gg (once)
        return {"playit": gameservers.PLAYIT.start_claim(open_link=not data.get("quiet"))}
    if action == "playit-reset":
        gameservers.PLAYIT.reset()
        return {"playit": gameservers.PLAYIT.status()}
    if action == "create":
        return {"server": gs.create(data)}
    if action == "retry":
        gs.retry_setup(sid)
        return {}
    if action in gameservers.MANAGER_ACTIONS:
        result = gameservers.do_action(gs, action, sid, data)
        if action == "get":
            result["server"].update(gsshare.owner_info(gs.get(sid)))
        return result
    if action in ("share-invite", "share-remove"):  # managers: VaultHub friends who can run this server too
        return {"managers": gsshare.invite(gs.get(sid), str(data.get("name") or ""), action == "share-invite")}
    if action == "world-download":  # (into Downloads)
        path = gs.get(sid).download_world(_downloads())
        _show(path)
        return {"path": path}
    if action == "world-use":  # one of your own singleplayer worlds
        gs.get(sid).use_singleplayer(data.get("folder"))
        return {}
    if action == "modpack":
        path = gs.get(sid).modpack(_downloads())
        _show(path)
        return {"path": path}
    if action == "open-folder":
        folder = gs.get(sid).folder
        if windows.NATIVE_PICK and os.path.isdir(folder):
            windows.open_path(folder)
        return {}
    if action == "delete":
        gs.delete(sid)
        return {}
    return None


def add_file(path, sid, name, stream, length):
    """A mod, resource pack or world dropped on a server's page. The answer for the page."""
    try:
        s = gameservers.servers().get(sid)
    except gameservers.Error as e:
        gameservers._drain(stream, length)
        return {"ok": False, "error": str(e)}
    try:
        return {"ok": True, "title": getattr(s, FILES[path])(urllib.parse.unquote(name), stream, length)}
    except gameservers.Error as e:
        return {"ok": False, "error": str(e)}
    except OSError:
        return {"ok": False, "error": "Couldn't save that file."}
