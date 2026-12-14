"""(3.14.0) Game server managers: VaultHub friends who can run your server from their own VaultHub.

How it works: the owner's VaultHub tells the database (lelons_gs in setup.sql) how each shared server is doing,
every few seconds. A manager's VaultHub reads that, and leaves tasks ("start", "send a command", "add a mod"...)
that the owner's VaultHub picks up, does and answers. So it only works while the owner's PC and VaultHub are on.

Only servers that have managers are sent: a server's notes get a shareId the first time its owner adds one.
"""

import threading
import time
import uuid

import gameservers
import sfx

SLOW = 8  # seconds between hellos when nobody is looking
FAST = 1.5  # while a manager has the server open, or there are tasks
DETAIL_LOG = 150  # console lines a manager sees (the newest)
MAX_STATUS = 70000

_managers = {}  # shareId -> [usernames]
_watch = set()
_wake = threading.Event()
_started = False


def _token():
    if not sfx.configured():
        raise sfx.Error("Log in to VaultHub first (top right).")
    token = sfx.settings.load().get("library_token") or ""
    if not token:
        raise sfx.LoggedOut("Log in to VaultHub first (top right).")
    return token


def _rpc(what, **args):
    return sfx._rpc("lelons_gs", token=_token(), what=what, **args) or {}


# ---------------------------------------------------------------- the owner's PC

def _status(s, watched):
    out = s.summary()
    out.pop("lan", None)  # (your home address stays at home)
    out.pop("icon", None)  # (the picture goes only with the open server, below)
    if watched:
        d = s.detail()
        for k in ("lan", "playit", "managers"):
            d.pop(k, None)
        d["log"] = d["log"][-DETAIL_LOG:]
        d["backups"] = d["backups"][:10]
        out["detail"] = d
        out.pop("icon", None)
        import json
        while len(json.dumps(out)) > MAX_STATUS and d["log"]:
            del d["log"][: max(10, len(d["log"]) // 3)]
    return out


def _shared(gs):
    return [s for s in list(gs.servers.values()) if s.conf.get("shareId")]


def hello():
    """Tell the database how the shared servers are doing; run what managers asked for."""
    gs = gameservers.servers()
    shared = _shared(gs)
    if not shared:
        return False
    answer = _rpc("hello", data={"all": True, "servers": [
        {"id": s.conf["shareId"], "name": s.conf.get("name", "Server")[:60], "status": _status(s, s.conf["shareId"] in _watch)}
        for s in shared]})
    _watch.clear()
    _watch.update(str(x) for x in answer.get("watch") or [])
    managers = answer.get("managers") or {}
    _managers.clear()
    _managers.update({k: list(v or []) for k, v in managers.items()})
    for s in shared:  # nobody manages it any more: stop sending it
        if s.conf["shareId"] in managers and not managers[s.conf["shareId"]]:
            s.conf.pop("shareId", None)
            s.save()
    by_share = {s.conf.get("shareId"): s for s in shared}
    tasks = answer.get("tasks") or []
    for t in tasks:
        threading.Thread(target=_run, args=(t, by_share.get(t.get("server"))), daemon=True).start()
    return bool(_watch or tasks)


def _run(task, s):
    ok, result = False, {"error": "That server isn't on the owner's PC any more."}
    if s:
        action, data = str(task.get("action") or ""), task.get("data") or {}
        who = str(task.get("by") or "A manager")
        try:
            if action not in gameservers.MANAGER_ACTIONS or not isinstance(data, dict):
                raise gameservers.Error("Managers can't do that.")
            if action not in ("get", "mods-search", "mod-configs", "config-read", "mod-updates"):
                said = f": /{str(data.get('text') or '').lstrip('/')}" if action == "send" else ""
                s.add_log(f"{who} (manager) {_WORDS.get(action, action)}{said}", "info")
            result = gameservers.do_action(gameservers.servers(), action, s.id, data)
            if action == "world":
                result["world"].pop("singleplayer", None)  # (the owner's own worlds stay private)
            if action == "config-read" and len(result.get("text", "")) > 60000:
                raise gameservers.Error("That file is too big to open from another PC.")
            ok = True
        except (gameservers.Error, sfx.Error) as e:
            result = {"error": str(e)}
        except Exception:  # noqa: BLE001 (tell the manager instead of leaving them waiting)
            result = {"error": "That didn't work on the owner's PC."}
    try:
        _rpc("done", task=int(task.get("id") or 0), data={"ok": ok, "result": result})
    except Exception:  # noqa: BLE001
        pass
    _wake.set()


_WORDS = {"start": "started the server", "stop": "stopped the server", "send": "typed", "settings": "changed settings",
          "player": "changed the players list", "kick": "kicked someone", "backup": "made a backup",
          "restore": "went back to a backup", "backup-delete": "deleted a backup", "mod-add": "added a mod",
          "mod-toggle": "turned a mod on or off", "mod-remove": "removed a mod", "mod-update": "updated a mod",
          "config-save": "changed a mod's settings", "share-retry": "asked for the address again",
          "icon-set": "changed the server picture", "icon-remove": "removed the server picture"}


def _loop():
    time.sleep(6)
    while True:
        wait = SLOW
        try:
            if gameservers.has_servers() and hello():
                wait = FAST
        except Exception:  # noqa: BLE001 (no internet, logged out, database not set up yet...)
            wait = 30
        _wake.wait(wait)
        _wake.clear()


def start():
    global _started
    if not _started:
        _started = True
        threading.Thread(target=_loop, daemon=True).start()


def owner_info(s):
    """For the owner's own page: who manages this server."""
    sid = s.conf.get("shareId")
    return {"managers": list(_managers.get(sid, [])) if sid else [],
            "canShare": bool(sfx.configured() and sfx.settings.load().get("library_token"))}


def invite(s, name, add):
    name = name.strip().lstrip("@")
    if not name:
        raise gameservers.Error("Type their VaultHub username.")
    if add and not s.conf.get("shareId"):
        s.conf["shareId"] = str(uuid.uuid4())
        s.save()
    sid = s.conf.get("shareId")
    if not sid:
        return []
    token = _token()
    # (the database has to know the server before anyone can be added to it)
    sfx._rpc("lelons_gs", token=token, what="hello", data={"servers": [
        {"id": sid, "name": s.conf.get("name", "Server")[:60], "status": _status(s, False)}]})
    try:
        answer = sfx._rpc("lelons_gs", token=token, what="invite" if add else "remove", server=sid, data={"name": name}) or {}
    except sfx.Error:
        if add and not _managers.get(sid):
            s.conf.pop("shareId", None)
            s.save()
        raise
    _managers[sid] = list(answer.get("managers") or [])
    _wake.set()
    return _managers[sid]


# ---------------------------------------------------------------- a manager's PC

def remote_list():
    try:
        return _rpc("list", data={"watch": False}).get("servers") or []
    except sfx.LoggedOut:
        return []


def remote_get(sid, since=0):
    srv = _rpc("get", server=sid).get("server") or {}
    st = srv.get("status") or {}
    d = st.get("detail")
    if not isinstance(d, dict):  # (the owner's PC hasn't sent everything yet: it will within a few seconds)
        d = dict(st, settings={}, allowed=[], ops=[], modList=[], stats={}, backups=[], knocked=[], log=[], waiting=True)
        d.pop("detail", None)
    d = dict(d)
    d["log"] = [line for line in d.get("log") or [] if line[0] > since]
    d["id"] = sid
    d["remote"] = {"owner": srv.get("owner") or "", "online": bool(srv.get("online"))}
    if not srv.get("online"):
        d["state"] = "offline"
    return d


def remote_do(sid, action, data, wait=40):
    if action not in gameservers.MANAGER_ACTIONS or action == "get":
        raise gameservers.Error("Managers can't do that.")
    data = {k: v for k, v in (data or {}).items() if k != "id"}
    tid = _rpc("send", server=sid, data={"action": action, "data": data}).get("id")
    give_up = time.time() + wait
    pause = 0.6
    while time.time() < give_up:
        time.sleep(pause)
        pause = min(2, pause + 0.2)
        t = _rpc("task", task=tid)
        if t.get("state") == "done":
            return t.get("result") or {}
        if t.get("state") == "failed":
            raise gameservers.Error((t.get("result") or {}).get("error") or "That didn't work on the owner's PC.")
        if t.get("state") == "gone":
            break
    raise gameservers.Error("The owner's PC didn't answer. Their PC or VaultHub may be off.")


def remote_leave(sid):
    _rpc("leave", server=sid)
