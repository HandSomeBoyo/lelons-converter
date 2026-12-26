"""VaultHub's side of VaultServer: the separate app that turns a PC into a server (server_main.py).

VaultHub itself no longer makes a PC a server. The Apps page installs VaultServer from here, and when it runs on
this PC, the Servers page's game servers live in there: VaultHub passes what you do on to it, over 127.0.0.1 with
the secret VaultServer keeps in its own folder (only your Windows account can read that).
"""

import http.client
import json
import os
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request

import updater
import version
import windows

ASSET = "VaultServer-Installer.exe"  # (not "...Setup.exe": VaultHub 4.0.0 and older would take it for their own update)
DATA = windows.data_dir("VaultServer")
PORT_FILE = os.path.join(DATA, "running.port")
APP_DIR = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "Programs", "VaultServer")
EXE = os.path.join(APP_DIR, "runtime", "VaultServer.exe")
MAIN = os.path.join(APP_DIR, "app", "server_main.py")
NEED = "Get VaultServer from the Apps page first. It's what turns a PC into a server."
AWAY = "VaultServer isn't answering. Open it from the Apps page and try again."

_lock = threading.Lock()
_job = {"busy": False, "progress": 0, "step": "", "error": ""}
_seen = {"at": 0.0, "state": None}


class Error(Exception):
    pass


def installed():
    return windows.IS_WINDOWS and os.path.isfile(EXE)


def _door():
    """(port, secret) of the VaultServer that's running, or None."""
    try:
        with open(PORT_FILE, encoding="utf-8") as f:
            port, _, secret = f.read().strip().partition(" ")
        return int(port), secret
    except (OSError, ValueError):
        return None


def call(path, body=None, timeout=60):
    door = _door()
    if not door:
        raise Error(AWAY)
    req = urllib.request.Request(f"http://127.0.0.1:{door[0]}{path}", data=json.dumps(body or {}).encode(), method="POST",
                                 headers={"X-Lelons-Token": door[1], "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read() or b"{}")
    except (OSError, ValueError, http.client.HTTPException):
        raise Error(AWAY) from None


def state(fresh=False):
    """What the running VaultServer says about itself: {"version", "setup", "storage"}, or None when it isn't running."""
    if not fresh and time.time() - _seen["at"] < 3:
        return _seen["state"]
    found = None
    if _door():
        try:
            found = call("/api/vs/hello", timeout=3)
            found = found if found.get("app") == "vaultserver" else None
        except Error:
            found = None
    _seen.update(at=time.time(), state=found)
    return found


def ready():
    """VaultServer runs here and is set up: this PC's game servers live in it."""
    return bool((state() or {}).get("setup"))


def shares_files():
    return bool((state() or {}).get("storage"))


def send_file(path, headers, stream, length):
    """A mod, pack or world dropped on a server's page, passed on as it comes."""
    door = _door()
    if not door:
        raise Error(AWAY)
    conn = http.client.HTTPConnection("127.0.0.1", door[0], timeout=600)
    try:
        conn.putrequest("POST", path)
        conn.putheader("X-Lelons-Token", door[1])
        conn.putheader("Content-Length", str(length))
        for k in ("X-Server-Id", "X-File-Name"):
            conn.putheader(k, headers.get(k) or "")
        conn.endheaders()
        left = length
        while left > 0:
            chunk = stream.read(min(1 << 20, left))
            if not chunk:
                break
            conn.send(chunk)
            left -= len(chunk)
        return json.loads(conn.getresponse().read() or b"{}")
    except (OSError, ValueError, http.client.HTTPException):
        raise Error(AWAY) from None
    finally:
        conn.close()


# ---- the Apps page

def status():
    here = state(fresh=True) if windows.IS_WINDOWS else None
    return {"windows": windows.IS_WINDOWS, "installed": installed(), "running": bool(here), "setup": bool((here or {}).get("setup")),
            "version": (here or {}).get("version", ""), "job": dict(_job)}


def _download(done):
    """The installer that belongs to this VaultHub's version (the newest one if that's gone)."""
    tries = [f"https://github.com/{version.UPDATE_REPO}/releases/download/v{version.VERSION}/{ASSET}",
             f"https://github.com/{version.UPDATE_REPO}/releases/latest/download/{ASSET}"]
    path = os.path.join(tempfile.gettempdir(), f"VaultServer Setup {version.VERSION}.exe")
    for i, url in enumerate(tries):
        try:
            with updater._get(url, timeout=30) as r, open(path + ".part", "wb") as out:
                total = int(r.headers.get("Content-Length") or 0)
                got = 0
                while chunk := r.read(256 * 1024):
                    out.write(chunk)
                    got += len(chunk)
                    if total:
                        done(got * 100 / total)
        except urllib.error.HTTPError as e:
            if e.code == 404 and i + 1 < len(tries):
                continue
            raise Error("VaultServer's download isn't there yet. Try again later." if e.code == 404
                        else "The download didn't work. Try again.") from None
        except OSError:
            raise Error("Couldn't download it. Check your internet and try again.") from None
        if total and got != total:
            raise Error("The download was cut off. Try again.")
        os.replace(path + ".part", path)
        return path


def install():
    if not windows.IS_WINDOWS:
        raise Error("VaultServer is for Windows PCs.")
    with _lock:
        if _job["busy"]:
            return
        _job.update(busy=True, progress=0, step="Downloading", error="")
    threading.Thread(target=_install, daemon=True).start()


def _install():
    try:
        path = _download(lambda p: _job.update(progress=round(p)))
        _job.update(step="Installing", progress=100)
        code = subprocess.run([path, "/S"], timeout=900).returncode
        if code or not installed():
            raise Error("The installer didn't finish. Try again.")
        try:
            os.remove(path)
        except OSError:
            pass
        open_app()
        for _ in range(40):
            if state(fresh=True):
                break
            time.sleep(0.5)
    except Error as e:
        _job.update(error=str(e))
    except (OSError, subprocess.SubprocessError):
        _job.update(error="The installer didn't start. Try again.")
    finally:
        _job.update(busy=False, step="", progress=0)


def open_app():
    if not installed():
        raise Error("VaultServer isn't installed on this PC.")
    windows.let_others_in_front()
    subprocess.Popen([EXE, "-E", "-s", MAIN], close_fds=True, cwd=APP_DIR)
