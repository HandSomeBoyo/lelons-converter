"""VaultServer: the app that turns a PC into your Server PC.

A separate, small app next to VaultHub, on the same code (storage.py, gameservers.py, remote.py...) but with its own
name, folder (%LOCALAPPDATA%\\VaultServer), window and page (ui/vaultserver/). It shares one folder with your own PCs,
runs your game servers and lets you see this PC's screen. You use all of that from VaultHub on your other PCs; this
window only shows how it's going.

Started plainly, this file is only the guard: a tiny program that starts the real one (--run) and starts it again if
it crashes or stops answering. A normal Quit ends both.
"""

import json
import os
import subprocess
import sys
import threading
import time
import urllib.request

import windows

windows.APP.update(name="VaultServer", data="VaultServer", mutex="Local\\VaultServerRunning", script="server_main.py")
DATA_DIR = windows.data_dir(windows.APP["data"])
PORT_FILE = os.path.join(DATA_DIR, "running.port")
LOG_FILE = os.path.join(DATA_DIR, "vaultserver.log")
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def ask_running(path="/api/vs/hello", timeout=5):
    """Ask the VaultServer that's running on this PC something. None when it doesn't answer."""
    try:
        with open(PORT_FILE, encoding="utf-8") as f:
            port, _, secret = f.read().strip().partition(" ")
        req = urllib.request.Request(f"http://127.0.0.1:{int(port)}{path}", data=b"{}", method="POST",
                                     headers={"X-Lelons-Token": secret, "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read() or b"{}")
    except (OSError, ValueError):
        return None


# ---------------------------------------------------------------- the guard

CHECK = 30  # seconds between "are you still there?"
MISSED = 4  # this many missed in a row: it hangs, start it again


def guard(args):
    os.makedirs(DATA_DIR, exist_ok=True)
    crashes = 0
    while True:
        windows.let_others_in_front()
        try:
            if os.path.getsize(LOG_FILE) > 2_000_000:
                os.replace(LOG_FILE, LOG_FILE + ".old")
        except OSError:
            pass
        started = time.time()
        with open(LOG_FILE, "a", encoding="utf-8") as log:
            app = subprocess.Popen([sys.executable, "-E", "-s", os.path.abspath(__file__), "--run", *args],
                                   stdin=subprocess.DEVNULL, stdout=log, stderr=log, creationflags=NO_WINDOW)
            code = _watch(app)
            if code == 0:
                return
            log.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} VaultServer stopped ({code}). Starting it again.\n")
        crashes = 0 if time.time() - started > 600 else crashes + 1
        time.sleep(min(60, 2 * 2 ** min(crashes, 5)))
        args = ["--tray"]


def _watch(app):
    """Waits until the app ends. If it stops answering for two minutes, it's ended here."""
    seen, missed = False, 0
    while True:
        try:
            return app.wait(timeout=CHECK)
        except subprocess.TimeoutExpired:
            pass
        if ask_running(timeout=15):
            seen, missed = True, 0
        elif seen:  # (never answered yet: still starting, or its window took over an already running one)
            missed += 1
            if missed >= MISSED:
                app.kill()
                app.wait()
                return "stopped answering"


def stop_running():
    """The installer asks the VaultServer that's running to save its game servers and close. They start again after."""
    if not ask_running("/api/vs/pause", timeout=10):
        return 1  # (it wasn't running)
    for _ in range(160):
        if not os.path.exists(PORT_FILE):
            break
        time.sleep(0.5)
    return 0


if __name__ == "__main__" and "--stop" in sys.argv:
    sys.exit(stop_running())
if __name__ == "__main__" and "--run" not in sys.argv:
    guard(sys.argv[1:])
    sys.exit(0)


# ---------------------------------------------------------------- the app

import http.client  # noqa: E402
import re  # noqa: E402
import secrets  # noqa: E402
import socketserver  # noqa: E402
import urllib.parse  # noqa: E402
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # noqa: E402

socketserver.TCPServer.request_queue_size = 128  # (like main.py)

import appwindow  # noqa: E402
import gameservers  # noqa: E402
import gslocal  # noqa: E402
import gsshare  # noqa: E402
import handover  # noqa: E402
import media  # noqa: E402
import remote  # noqa: E402
import settings  # noqa: E402
import sfx  # noqa: E402
import stlink  # noqa: E402
import storage  # noqa: E402
import updater  # noqa: E402
import vaultserver  # noqa: E402
from version import VERSION  # noqa: E402

updater.ASSET = vaultserver.ASSET
APP_DIR = os.path.dirname(os.path.abspath(__file__))
UI_DIR = os.path.join(APP_DIR, "ui")
ICON = next((p for p in (os.path.join(APP_DIR, "server.ico"), os.path.join(APP_DIR, "..", "assets", "server.ico"))
             if os.path.isfile(p)), "")
WEBVIEW = os.path.join(DATA_DIR, "webview")
TOKEN = secrets.token_urlsafe(24)
PORT = [0]
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2"}
# The only files the window may load.
FILES = re.compile(r"/(vaultserver/[a-z]+\.(html|css|js)|fonts/[a-z]+\.woff2|scene/[a-z-]+\.(jpg|png)|dunes\.js"
                   r"|remote-common\.js|remotefiles\.js|remote-host\.js|stlanes\.js|stlink-host\.js)")

app = {"quit": False, "installer": None, "keep": False, "user": None, "asked": 0.0, "update": None, "checked": 0.0,
       "updating": False, "progress": 0, "note": "", "moving": False, "returning": False}


class Error(Exception):
    pass


def prefs():
    s = settings.load()
    return {"setup": bool(s.get("vs_setup")), "updates": "ask" if s.get("vs_updates") == "ask" else "auto",
            "when": "any" if s.get("vs_when") == "any" else "night"}


# ---- the account

def refresh_user():
    """Who's signed in, asked now and then in the background, so the page never waits for the internet."""
    storage._me["at"] = 0
    app["user"] = storage.me()
    app["asked"] = time.time()
    return app["user"]


def user_loop():
    while True:
        try:
            refresh_user()
        except Exception:  # noqa: BLE001 (offline: try again)
            pass
        time.sleep(300 if app["user"] else 30)


def signed_out():
    storage._me.update(at=0, user=None)
    storage._verified.clear()
    app["user"] = None


# ---- starting with Windows

RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"


def set_startup(on):
    if not windows.IS_WINDOWS:
        return
    import winreg
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:
        if on:
            winreg.SetValueEx(key, "VaultServer", 0, winreg.REG_SZ,
                              f'"{sys.executable}" -E -s "{os.path.abspath(__file__)}" --tray')
        else:
            try:
                winreg.DeleteValue(key, "VaultServer")
            except FileNotFoundError:
                pass


# ---- the game servers that were running come back after a crash, an update or a restart of the PC

RUNNING_FILE = os.path.join(DATA_DIR, "running-servers.json")


def remember_running():
    was = None
    while not app["quit"]:
        # (not while they're still coming back: a second crash right then would forget them)
        if not app["keep"] and not app["returning"] and gameservers.has_servers():
            now = sorted(s.id for s in list(gameservers.servers().servers.values()) if s.proc and s.state != "stopping")
            if now != was:
                was = now
                save_running(now)
        time.sleep(3)


def save_running(ids):
    try:
        with open(RUNNING_FILE + ".tmp", "w", encoding="utf-8") as f:
            json.dump(ids, f)
        os.replace(RUNNING_FILE + ".tmp", RUNNING_FILE)
    except OSError:
        pass


def were_running():
    try:
        with open(RUNNING_FILE, encoding="utf-8") as f:
            ids = json.load(f)
        return [str(i) for i in ids] if isinstance(ids, list) else []
    except (OSError, ValueError):
        return []


def start_again(ids):
    app["returning"] = True
    try:
        _start_again(ids)
    finally:
        app["returning"] = False


def _start_again(ids):
    gs = gameservers.servers()
    names = []
    for sid in ids:
        s = gs.servers.get(sid)
        if s and not s.proc and s.conf.get("installed"):
            try:
                gs.start(sid)
                names.append(s.conf.get("name") or "a server")
            except Exception as e:  # noqa: BLE001 (one that can't start mustn't stop the others)
                print("start again:", e, flush=True)
    if names:
        storage.event("game", "Back on: " + ", ".join(names))


def before_power():
    """This PC restarts or shuts down in a moment: the worlds are saved first, and the same servers start after."""
    app["keep"] = True
    gameservers.shut_down()


# ---- updates, by itself while nobody is playing

def busy():
    """Somebody would notice if VaultServer restarted right now."""
    if remote._state["session"]:
        return True
    if any(time.time() - c["at"] < 300 for c in storage._clients.values()):
        return True
    if not gameservers.has_servers():
        return False
    return any(s.players or s.backing_up or s.state in ("setup", "starting", "stopping")
               for s in list(gameservers.servers().servers.values()))


def check_update():
    app["update"] = updater.check()
    app["checked"] = time.time()
    return app["update"]


def install_update():
    """Downloads it, then the app closes and the installer opens VaultServer again."""
    if app["updating"] or not app["update"]:
        return
    app.update(updating=True, progress=0, note="")

    def run():
        try:
            path = updater.download(app["update"]["url"], app["update"]["version"], lambda p: app.update(progress=round(p)),
                                    app["update"].get("size") or 0)
        except Exception:  # noqa: BLE001
            app.update(updating=False, note="The update didn't download. It tries again later.")
            return
        storage.event("power", f"Updating to {app['update']['version']}")
        app.update(keep=True, installer=path, quit=True)
    threading.Thread(target=run, daemon=True).start()


def update_loop():
    time.sleep(120)
    updater.remove_old_setups()
    while True:
        try:
            if time.time() - app["checked"] > 6 * 3600:
                check_update()
            p = prefs()
            night = p["when"] == "any" or 2 <= time.localtime().tm_hour < 6
            if app["update"] and p["updates"] == "auto" and night and not busy():
                install_update()
        except Exception:  # noqa: BLE001 (offline)
            pass
        time.sleep(300)


# ---- the hidden page that answers your other PCs (ui/remote-host.html, see main.py)

def start_engine(screen=None, fresh=False):
    on = storage.SERVER.settings()["on"] and storage.is_owner()
    try:
        # (storage=True also with only Remote on: VaultServer keeps its sender open, it has no standby)
        remote.run_engine(f"http://127.0.0.1:{PORT[0]}/remote-host?t={TOKEN}", ICON, screen, fresh,
                          storage=on or remote.info()["host"])
    except Exception as e:  # noqa: BLE001
        print("engine:", e, flush=True)


def engine_loop():
    time.sleep(3)
    while True:
        start_engine(fresh=remote.sender_stuck())
        time.sleep(30)


def storage_soon():
    """Right after VaultHub (or the VaultServer before this one) let go, its port can be busy for a moment.
    storage.py tries again every 30 seconds; this doesn't make you wait for that."""
    for _ in range(20):
        time.sleep(1.5)
        if storage.SERVER.error != "port" or not storage.SERVER.settings()["on"]:
            return
        storage.SERVER._bind()


_side = {"ports": [], "lock": threading.Lock()}


def side_doors():
    with _side["lock"]:
        while len(_side["ports"]) < 4:
            server = ThreadingHTTPServer(("127.0.0.1", 0), SideHandler)
            threading.Thread(target=server.serve_forever, daemon=True).start()
            _side["ports"].append(server.server_port)
        return list(_side["ports"])


# ---- what the page shows

def everything():
    p = prefs()
    srv = storage.SERVER.status()
    out = {"version": VERSION, "setup": p["setup"], "updates": p["updates"], "when": p["when"], "pc": storage.pc_name(),
           "user": None, "storage": srv, "update": None, "updating": app["updating"], "progress": app["progress"],
           "checked": int(app["checked"]), "note": app["note"], "moving": app["moving"], "events": storage.events()}
    user = app["user"]
    if user:
        out["user"] = {"name": user.get("username") or "", "owner": bool(user.get("isOwner")), "picture": user.get("avatarUrl") or ""}
    out["signedIn"] = bool(settings.load().get("library_token"))
    if app["update"]:
        out["update"] = app["update"]["version"]
    if not p["setup"]:
        out["hub"] = {**handover.found(), "signedIn": bool(handover.token())}
        root = srv["root"] or out["hub"]["root"] or srv["suggest"]
        out["place"] = {"root": root, "free": free_space(root)}
        return out
    out["hub"] = handover.found()
    out["windows"] = storage.pc_get()
    out["servers"] = gameservers.servers().list() if gameservers.has_servers() else []
    if srv["on"]:
        info = storage.HEALTH.snapshot(srv["root"])
        out["info"] = {k: info[k] for k in ("uptime", "space", "kinds", "net", "disks", "cpu", "mem", "temp")}
    else:
        out["info"] = {"uptime": uptime()}
    me = remote.info()
    out["remote"] = {"host": me["host"], "session": me["session"]}
    out["asking"] = me["asking"]
    out["links"] = storage.links()
    out["clients"] = storage.clients()
    return out


def uptime():
    if windows.IS_WINDOWS:
        import ctypes
        ctypes.windll.kernel32.GetTickCount64.restype = ctypes.c_ulonglong
        return int(ctypes.windll.kernel32.GetTickCount64() / 1000)
    return int(time.monotonic())


def free_space(path):
    """The free room on the drive a folder is (or will be) on."""
    import shutil
    while path and not os.path.isdir(path):
        up = os.path.dirname(path)
        if up == path:
            return 0
        path = up
    try:
        return shutil.disk_usage(path).free
    except OSError:
        return 0


# ---- what the page can do

def pick_root():
    import folder_picker
    now = storage.SERVER.status()
    return folder_picker.pick_folder(now["root"] or now["suggest"], "Which folder should your PCs share?") or ""


def set_up(data):
    """The first time: take over what VaultHub ran on this PC, share the folder, and start with Windows."""
    user = refresh_user()
    if not user:
        raise Error("Sign in first.")
    running = handover.take()
    if user.get("isOwner"):  # (shared files are for the owner's own PCs, like Storage in VaultHub)
        storage.SERVER.turn_on(str(data.get("root") or "") or storage.SERVER.settings()["root"])
    if data.get("always"):
        try:
            set_startup(True)
            if user.get("isOwner"):
                storage.pc_set({"sleep": "never"})
        except OSError:
            pass
    settings.save(vs_setup=True)
    threading.Thread(target=storage_soon, daemon=True).start()
    storage.event("power", "This PC is a server now")
    if running:
        threading.Thread(target=start_again, args=(running,), daemon=True).start()
    threading.Thread(target=start_engine, daemon=True).start()


def do(action, data):
    """The page's buttons. Raises Error (or one of the modules' own) with a friendly message."""
    if action == "state":
        return everything()
    if action == "login":
        sfx.library.login(data.get("username"), data.get("password"))
        refresh_user()
    elif action == "use-vaulthub":  # the account VaultHub on this PC is signed in to
        token = handover.token()
        if not token:
            raise Error("VaultHub isn't signed in on this PC.")
        settings.save(library_token=token)
        if not refresh_user():
            settings.save(library_token="")
            raise Error("That sign-in didn't work any more. Sign in with your name and password.")
    elif action == "logout":
        if settings.load().get("library_token") == handover.token():
            settings.save(library_token="")  # (VaultHub on this PC uses the same sign-in: that one stays)
        else:
            sfx.library.logout()
        signed_out()
    elif action == "setup":
        set_up(data)
    elif action == "move":  # game servers that were still in VaultHub
        app["moving"] = True
        try:
            start_again(handover.take())
        finally:
            app["moving"] = False
    elif action == "pick-root":
        return {"root": pick_root()}
    elif action == "files":  # sharing on or off, or another folder
        if data.get("on") is False:
            storage.SERVER.turn_off()
        else:
            storage.SERVER.turn_on(str(data.get("root") or "") or storage.SERVER.settings()["root"])
        threading.Thread(target=start_engine, daemon=True).start()
    elif action == "open-folder":
        root = storage.SERVER.settings()["root"]
        if windows.NATIVE_PICK and os.path.isdir(root):
            windows.open_path(root)
    elif action == "pc":
        storage.pc_set(data.get("pc") if isinstance(data.get("pc"), dict) else {})
    elif action == "power":
        storage._do(storage.SERVER.root, {"what": "power", "how": data.get("how"), "_here": True})
    elif action == "empty-bin":
        if not storage.SERVER.root:
            raise Error("Shared files are off.")
        storage.pc_action("empty-bin")
    elif action == "answer":
        remote.answer(str(data.get("id") or ""), bool(data.get("yes")))
    elif action == "forget":
        storage._do("", {"what": "forget-link", "key": data.get("id")})
        threading.Thread(target=start_engine, kwargs={"fresh": True}, daemon=True).start()  # (it's cut off right away)
    elif action == "remote":  # may your PCs see this one's screen?
        remote.set_options({"host": bool(data.get("on"))})
        threading.Thread(target=start_engine, daemon=True).start()
    elif action == "prefs":
        if data.get("updates") in ("auto", "ask"):
            settings.save(vs_updates=data["updates"])
        if data.get("when") in ("any", "night"):
            settings.save(vs_when=data["when"])
    elif action == "check":
        try:
            check_update()
        except Exception:  # noqa: BLE001
            raise Error("Couldn't check for updates. Is this PC online?") from None
    elif action == "update":
        install_update()
    elif action == "playit-setup":
        return gslocal.do("playit-setup", {})
    elif action == "show":
        open_window()
    elif action == "tray-height":
        appwindow.volume_popup_height(int(data.get("height") or 300))
    elif action == "quit":
        app["quit"] = True
    elif action == "pause":  # (stop_running: an update, or the uninstaller)
        app.update(keep=True, quit=True)
    else:
        raise Error("That didn't work.")
    return {}


def do_remote(action, data):
    """The hidden sender's own requests (the parts of main.py's handle_remote that a server PC needs)."""
    if action == "info":
        me = remote.info()
        return {**me, "startup": True, "storage": storage.SERVER.settings()["on"] and storage.is_owner(), "after": 0, "help": None}
    if action == "hello":
        remote._state["sender_seen"] = time.time()
        me = remote.info()
        # (VaultHub on the same PC is in the list too, with the same name)
        result = sfx._rpc("lelons_remote", token=sfx.library._token(), what="hello", device=me["device"], after=int(data.get("after") or 0),
                          data={"name": f"{me['name'][:26]} (VaultServer)", "kind": me["kind"], "host": me["host"], "ctrlKey": "",
                                "hostKey": str(data.get("hostKey") or "")[:400], "width": data.get("width"),
                                "height": data.get("height"), "busy": bool(me["session"]), "lite": True}) or {}
        return result if result.get("ok") else {"ok": False, "error": result.get("error") or "no"}
    if action == "signal":
        result = sfx._rpc("lelons_remote", token=sfx.library._token(), what="signal", device=remote.info()["device"],
                          data={"to": str(data.get("to") or ""), "kind": str(data.get("kind") or ""),
                                "body": str(data.get("body") or "")[:60000]}) or {}
        return result if result.get("ok") else {"ok": False, "error": result.get("error") or "no"}
    if action == "allowed":
        return {"allowed": remote.allowed(str(data.get("key") or ""), str(data.get("what") or "remote"))}
    if action == "ask":
        ask = remote.ask(data.get("name"), data.get("device"), data.get("key"), data.get("code"), str(data.get("what") or "remote"))
        open_window()
        appwindow.toast(f"{str(data.get('name') or 'A PC')[:40]} wants to connect", "Open VaultServer to check the code and allow it.")
        return {"id": ask}
    if action == "answered":
        return {"answer": remote.answered(str(data.get("id") or ""))}
    if action == "pin":
        return remote.pin_check(data.get("pin"), data.get("proof"), str(data.get("bound") or ""),
                                data.get("newcomer") if isinstance(data.get("newcomer"), dict) else None)
    if action == "start":
        remote.start(str(data.get("key") or ""), data.get("name"), data.get("screen"))
        return {}
    if action == "end":
        return {"ended": remote.end(str(data.get("reason") or ""))}
    if action == "input":
        return remote.input_events(data.get("e"))
    if action == "key":
        return remote.key("host", data.get("pub"), data.get("priv"))
    if action == "nonce":
        return {"fresh": remote.nonce_fresh(data.get("nonce"))}
    if action == "stop":
        remote.stop_now()
        return {}
    if action == "host-state":
        return remote.host_state()
    if action == "clip-set":
        text = str(data.get("text") or "")[:200000]
        if text and remote._state["session"] and text != windows.clipboard_text(200000):
            import myvault
            myvault.set_clipboard(text)
        return {}
    if action == "power":
        if data.get("what") == "restart" and remote.info()["host"]:  # (like the other restarts here: worlds are saved first)
            storage._do(storage.SERVER.root, {"what": "power", "how": "restart"})
            return {"what": "restart"}
        return remote.power(str(data.get("what") or ""))
    if action == "resolutions":
        return remote.resolutions()
    if action == "resolution":
        return remote.set_resolution(int(data.get("w") or 0), int(data.get("h") or 0))
    if action == "cursor":
        remote.cursor_hide(bool(data.get("hide")) and bool(remote.info().get("session")))
        return {"cur": remote.cursor_shape()}
    if action == "screen":
        remote.end("screen")
        threading.Thread(target=start_engine, args=(int(data.get("screen") or 0),), daemon=True).start()
        return {}
    raise Error("That didn't work.")


def do_link(action, data):
    """Requests that came across from a PC you let in (ui/stlink-host.js), made to the storage server here."""
    if action == "link-doors":
        return {"ports": side_doors()}
    if action == "link-open":
        pc = str(data.get("pc") or "")
        if not storage.SERVER.settings()["on"] or not remote.allowed(pc, "storage"):
            return {"ok": False, "error": "not_allowed"}
        remote.st_seen(pc)
        stlink.OUT.open(data.get("key"), data.get("m"), data.get("p"), data.get("h"), data.get("n"), data.get("via"),
                        storage.SERVER.port())
        return {}
    if action == "link-close":
        if data.get("key"):
            stlink.OUT.close(data.get("key"))
        if data.get("prefix"):
            stlink.OUT.close_all(data.get("prefix"))
        return {}
    raise Error("That didn't work.")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def trusted(self):
        """Only VaultServer's own window, and VaultHub on this PC (it reads the secret from running.port)."""
        port = self.server.server_port
        if self.headers.get("Host") not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            return False
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        given = [self.headers.get("X-Lelons-Token") or "", query.get("t", [""])[0]]
        cookie = f"vaultserver{port}="
        given += [c.strip()[len(cookie):] for c in (self.headers.get("Cookie") or "").split(";") if c.strip().startswith(cookie)]
        return any(secrets.compare_digest(g.encode(), TOKEN.encode()) for g in given if g)

    def body(self, code, data, kind, cookie=False):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache" if kind.startswith(("font", "image")) else "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if kind.startswith("text/html") and cookie:
            self.send_header("Set-Cookie", f"vaultserver{self.server.server_port}={TOKEN}; Path=/; HttpOnly; SameSite=Strict")
        self.end_headers()
        self.wfile.write(data)

    def json(self, data, code=200):
        self.body(code, json.dumps(data).encode(), "application/json")

    def file(self, path, cookie=False):
        try:
            with open(path, "rb") as f:
                data = f.read()
        except OSError:
            return self.send_error(404)
        self.body(200, data, TYPES.get(os.path.splitext(path)[1], "application/octet-stream"), cookie)

    def do_GET(self):
        if not self.trusted():
            return self.body(403, b"Open VaultServer from the Start menu or the desktop.", "text/plain; charset=utf-8")
        path = urllib.parse.urlsplit(self.path).path
        if path in ("/", "/tray"):
            return self.file(os.path.join(UI_DIR, "vaultserver", "index.html" if path == "/" else "tray.html"), cookie=True)
        if path == "/remote-host":
            return self.file(os.path.join(UI_DIR, "remote-host.html"), cookie=True)
        if path == "/api/remote-sound":
            return self.sound()
        if path == "/api/stl-out":
            return self.answer_across()
        if FILES.fullmatch(path):
            return self.file(os.path.join(UI_DIR, *path[1:].split("/")))
        self.send_error(404)

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        path = urllib.parse.urlsplit(self.path).path
        if not self.trusted():
            self.close_connection = True
            return self.json({"ok": False, "error": "no"}, 403)
        if path in gslocal.FILES:
            return self.json(gslocal.add_file(path, self.headers.get("X-Server-Id") or "", self.headers.get("X-File-Name") or "",
                                              self.rfile, length))
        if not 0 <= length <= 8 * 1024 * 1024:
            self.close_connection = True
            return self.json({"ok": False, "error": "too_big"}, 413)
        raw = self.rfile.read(length)
        if path == "/api/stl-in":  # a piece of an upload that comes across
            try:
                stlink.OUT.feed(urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("id", [""])[0], raw)
            except (stlink.Gone, ValueError, OSError):
                return self.json({"ok": False, "error": "gone"})
            return self.json({"ok": True})
        try:
            data = json.loads(raw or b"{}")
        except ValueError:
            data = None
        if not isinstance(data, dict):
            return self.json({"ok": False, "error": "no"}, 400)
        self.json(self.act(path, data))

    def act(self, path, data):
        try:
            if path == "/api/vs/hello":  # (VaultHub and the guard)
                return {"ok": True, "app": "vaultserver", "version": VERSION, "setup": prefs()["setup"],
                        "storage": bool(storage.SERVER.settings()["on"] and storage.SERVER.local)}
            if path.startswith("/api/vs/"):
                result = do(path[len("/api/vs/"):], data)
            elif path.startswith("/api/gs-"):
                result = gslocal.do(path[len("/api/gs-"):], data)
                if result is None:
                    raise Error("VaultServer can't do that yet. Update it.")
            elif path.startswith("/api/remote-"):
                result = do_remote(path[len("/api/remote-"):], data)
            elif path.startswith("/api/st-"):
                result = do_link(path[len("/api/st-"):], data)
            else:
                raise Error("no")
        except sfx.LoggedOut:
            return {"ok": False, "error": "login"}
        except (Error, handover.Error, storage.Error, gameservers.Error, remote.Error, sfx.Error) as e:
            return {"ok": False, "error": str(e)}
        except (stlink.Gone, http.client.HTTPException):
            return {"ok": False, "error": "gone"}
        except (TypeError, ValueError, OSError) as e:
            print(path, repr(e), flush=True)
            return {"ok": False, "error": "That didn't work. Try again."}
        return {"ok": True, **(result or {})}

    def answer_across(self):
        """The storage server's answer to a request that came across, as it comes."""
        key = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("key", [""])[0]
        try:
            r = stlink.OUT.response(key)
        except (stlink.Gone, OSError, http.client.HTTPException):
            stlink.OUT.close(key)
            return self.send_error(502)
        try:
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("X-Tun-Status", str(r.status))
            self.send_header("X-Tun-Headers", stlink.head_json(r))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            while piece := r.read(256 * 1024):
                self.wfile.write(piece)
        except (OSError, http.client.HTTPException):
            pass
        finally:
            self.close_connection = True
            stlink.OUT.close(key)

    def sound(self):
        """This PC's sound, while one of your PCs looks at its screen (see loopback.py)."""
        import loopback
        sound = loopback.capture(lambda: bool(remote._state["session"]) and not remote._state["stop"])
        try:
            info, _ = next(sound)
        except (loopback.Error, OSError, StopIteration) as e:
            return self.json({"ok": False, "error": str(e) or "no sound"})
        try:
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Sound", json.dumps(info))
            self.end_headers()
            for _, chunk in sound:
                self.wfile.write(chunk)
                self.wfile.flush()
        except (OSError, loopback.Error):
            pass
        finally:
            sound.close()
        self.close_connection = True


class SideHandler(Handler):
    """Only the bytes that come across, on ports of their own, so the page's requests can't hold them up (see main.py)."""

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", f"http://127.0.0.1:{PORT[0]}")
        self.send_header("Access-Control-Expose-Headers", "X-Tun-Status, X-Tun-Headers")
        super().end_headers()

    def do_GET(self):
        if urllib.parse.urlsplit(self.path).path != "/api/stl-out":
            return self.send_error(404)
        super().do_GET()

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        if path != "/api/stl-in" and not path.startswith("/api/st-link"):
            return self.send_error(404)
        super().do_POST()


# ---- the window and the icon by the clock

def open_window(hidden=False):
    if not hidden:
        appwindow.start_hidden = False
    url = f"http://127.0.0.1:{PORT[0]}/?t={TOKEN}"
    if appwindow.show(url, WEBVIEW, ICON, on_closed=lambda place: place and settings.save(window=place),
                      placement=settings.load().get("window")):
        return True
    print("window:", url, flush=True)
    return False


def tray_popup():
    threading.Thread(target=appwindow.volume_popup, args=(f"http://127.0.0.1:{PORT[0]}/tray?t={TOKEN}", WEBVIEW, ICON),
                     daemon=True).start()
    return True


def joined(server, who):
    storage.event("game", f"{who} joined {server}")
    appwindow.toast(f"{who} joined", server, quiet=True, key="servers")


def main():
    give_up = time.time() + 15
    while not windows.single_instance():  # already running: show that one
        if ask_running("/api/vs/show"):
            return
        if time.time() > give_up:
            return
        time.sleep(0.3)
    os.makedirs(DATA_DIR, exist_ok=True)
    hidden = "--tray" in sys.argv and prefs()["setup"]

    remote.cursor_restore_on_start()
    gameservers.on_spawn = media.tie_to_app  # (if VaultServer ever crashes, no game server is left running by itself)
    gameservers.on_join = joined
    storage.set_startup = set_startup
    storage.before_power = before_power
    storage.on_remote_on = start_engine
    back_on = were_running()
    app["returning"] = bool(back_on and prefs()["setup"])  # (until start_again is done)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    PORT[0] = server.server_port
    with open(PORT_FILE, "w", encoding="utf-8") as f:
        f.write(f"{server.server_port} {TOKEN}")

    os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = "--disable-background-timer-throttling --disable-features=IntensiveWakeUpThrottling"
    appwindow.set_dark(True)
    appwindow.tray_note = "so your files and game servers stay on"
    appwindow.tray_menu = ""
    appwindow.tray_click = tray_popup
    appwindow.tray_quit = lambda: app.update(quit=True)
    appwindow.set_tray_keep(True, hidden)

    for loop in (storage_soon, user_loop, remember_running, update_loop, engine_loop):
        threading.Thread(target=loop, daemon=True, name=loop.__name__).start()
    gsshare.start()  # friends who may run a game server from their own VaultHub
    storage.SERVER.start()
    if back_on and prefs()["setup"]:
        threading.Thread(target=start_again, args=(back_on,), daemon=True).start()
    if prefs()["setup"] and not storage.SERVER.settings()["on"]:  # (with shared files on, storage.py does this)
        threading.Timer(45, storage._autostart_game_servers).start()
    open_window(hidden)

    window_at = time.time()
    while not app["quit"]:
        time.sleep(0.5)
        # The window (it holds the icon by the clock) is gone although nobody quit: bring it back, hidden.
        if windows.IS_WINDOWS and not appwindow.active() and time.time() - window_at > 60:
            window_at = time.time()
            appwindow.set_tray_keep(True, True)
            open_window(hidden=True)
    close(server)


def close(server):
    if not app["keep"]:
        save_running([])  # (you quit it: nothing starts by itself next time)
        app["keep"] = True
    if remote._state["session"]:
        remote.end("off")
    gameservers.shut_down()  # worlds are saved
    storage.SERVER.stop()
    server.shutdown()
    try:
        os.remove(PORT_FILE)
    except OSError:
        pass
    appwindow.close()
    windows.stop_helpers()
    if app["installer"]:
        updater.run_installer(app["installer"], quiet=True)
    sys.stdout.flush()
    os._exit(0)  # (0: the guard ends too)


if __name__ == "__main__":
    main()
