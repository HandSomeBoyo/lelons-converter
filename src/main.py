"""VaultHub (was Lelons Converter, then Ultimate Recording) - paste a YouTube link, pick MP3 or MP4, convert.

The window is a Microsoft Edge app window (Edge is on every Windows PC)
showing the page in ui/. This script runs a small local web server that the
page talks to, and does the downloading with yt-dlp.
"""

import ctypes
import base64
import json
import os
import re
import secrets
import shutil
import socketserver
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# The page asks for about 100 small files at once when it opens. Only 5 may wait in line by default: Windows then
# turns the rest away (a page with parts missing) and other systems make them wait a second. For all the app's servers.
socketserver.TCPServer.request_queue_size = 128

if sys.platform == "darwin":  # (Mac version) `kill -USR1 <pid>` writes what the app is doing to its log
    import faulthandler
    import signal
    faulthandler.register(signal.SIGUSR1, all_threads=True)

    # A web server here asks the Mac for this computer's full network name when it starts (getfqdn), which can
    # hang for half a minute on a Mac. The app's servers only answer on this computer: skip that.
    import http.server

    def _quick_bind(self):
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = str(self.server_address[0]), self.server_address[1]
    http.server.HTTPServer.server_bind = _quick_bind

import appwindow
import updater

# Before anything loads yt-dlp: use a newer one if one was downloaded.
YT_DLP_VERSION = updater.use_newest_yt_dlp()

import clips  # noqa: E402
import downloader  # noqa: E402
import files  # noqa: E402
import watchfolders  # noqa: E402
import assets3d  # noqa: E402
import findsounds  # noqa: E402
import pagecache  # noqa: E402
import boards  # noqa: E402
import channelstats  # noqa: E402
import comments  # noqa: E402
import streamlive  # noqa: E402
import streamtwitch  # noqa: E402
import streampreview  # noqa: E402
import obsctl  # noqa: E402
import adtimer  # noqa: E402
import multistream  # noqa: E402
import titles  # noqa: E402
import copycheck as copyright_check  # noqa: E402
import docs  # noqa: E402
import trash  # noqa: E402
import editprojects  # noqa: E402
import projectsync  # noqa: E402
import games  # noqa: E402
import myvault  # noqa: E402
import atexit  # noqa: E402
atexit.register(lambda: myvault.at_exit())
import povs  # noqa: E402
import replays  # noqa: E402
import snip  # noqa: E402
import remote  # noqa: E402
remote.cursor_restore_on_start()  # (3.4.1) arrows back if the app closed during a session
atexit.register(lambda: remote.cursor_hide(False))
import project  # noqa: E402
import resolvetools  # noqa: E402
import textstyles  # noqa: E402
import fixes  # noqa: E402
import subtitles  # noqa: E402
import resolve  # noqa: E402
import history  # noqa: E402
import home  # noqa: E402
import images  # noqa: E402
import jobs  # noqa: E402
import linkpreview  # noqa: E402
import media  # noqa: E402
import names  # noqa: E402
import settings  # noqa: E402
import gameservers  # noqa: E402
import storage  # noqa: E402
import stlink  # noqa: E402
import http.client  # noqa: E402
import gsshare  # noqa: E402
import gslocal  # noqa: E402
import vaultserver  # noqa: E402
import modpacks  # noqa: E402
import sharepick  # noqa: E402
import sfx  # noqa: E402
import waveform  # noqa: E402
import windows  # noqa: E402
import macwindow  # noqa: E402  (Mac version: the window on a Mac)
from version import VERSION  # noqa: E402

downloader.use_bundled_ffmpeg()

APP_DIR = os.path.dirname(os.path.abspath(__file__))
UI_DIR = os.path.join(APP_DIR, "ui")
PORT = [0]  # the local server's port, once it runs
ICON_CANDIDATES = [os.path.join(APP_DIR, "icon.png"), os.path.join(APP_DIR, "..", "assets", "icon.png")]
WINDOW_ICON = next((p for p in (os.path.join(APP_DIR, "icon.ico"), os.path.join(APP_DIR, "..", "assets", "icon.ico"))
                    if os.path.isfile(p)), "")
PORT_FILE = os.path.join(settings.DATA_DIR, "running.port")
NO_WINDOW = downloader.NO_WINDOW
# A secret only the app's own window knows, so web pages open in a browser
# can't use the app (they could otherwise reach it at 127.0.0.1).
TOKEN = secrets.token_urlsafe(24)
_static_files = {}  # app files read once: (path, tag) -> bytes
CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
    ".jpg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".bmp": "image/bmp",
    ".ico": "image/x-icon", ".woff2": "font/woff2", ".mp3": "audio/mpeg",
    ".wasm": "application/wasm", ".mjs": "text/javascript; charset=utf-8",
}

# pythonw has no console, so there's nowhere for text output to go.
# Send it nowhere instead of crashing.
if sys.stdout is None:
    sys.stdout = open(os.devnull, "w")
if sys.stderr is None:
    sys.stderr = open(os.devnull, "w")


# ---------------------------------------------------------------- app state

page_pref_lock = threading.Lock()

def live_or_recording():
    """True while you're streaming or OBS is recording (then notifications keep quiet)."""
    try:
        if streamlive._session:
            return True
        import obsstats
        obs = obsstats.state() if obsstats._cfg.get("on") else {}
        return bool(obs.get("streaming") or (obs.get("recording") or {}).get("active"))
    except Exception:
        return False


class State:
    """Everything the window shows. The page polls it a few times a second."""

    def __init__(self):
        saved = settings.load()
        self.lock = threading.Lock()
        self.folder = saved["folder"]
        self.quality = {fmt: saved[f"quality_{fmt}"] for fmt in settings.QUALITIES}
        # A message under the card: {"kind": "info"|"error"|"done", "text": ...}
        self.notice = None
        self.auto_update = saved["auto_update"]
        self.seen_version = saved.get("seen_version") or ""  # the last version whose "What's new" was shown
        self.normalize = saved["normalize"]
        self.hardware = saved["hardware"]
        self.theme = saved["theme"]
        self.accent = saved["accent"]
        self.zoom = saved["zoom"]
        self.save_mode = saved["save_mode"]
        self.last_asked = saved["last_asked"]
        self.checking = False
        self.check_failed = False  # (2.38.2) the last update check couldn't reach GitHub
        self.installing = False
        self.app_update = None  # newer version info, once found
        self.app_update_progress = None
        self.last_ping = time.time()
        self.closed_at = None
        self.quit = False
        self.installer = None  # a downloaded update to open once the app has closed

    def set(self, **changes):
        with self.lock:
            for key, value in changes.items():
                setattr(self, key, value)

    def snapshot(self):
        with self.lock:
            return {
                "version": VERSION,
                "folder": self.folder,
                "folderName": os.path.basename(self.folder.rstrip("\\/")) or self.folder,
                "quality": dict(self.quality),
                "qualities": settings.QUALITIES,
                "notice": self.notice,
                "autoUpdate": self.auto_update,
                "seenVersion": self.seen_version,
                "normalize": self.normalize,
                "hardware": self.hardware,
                "theme": self.theme,
                "accent": self.accent,
                "zoom": self.zoom,
                "saveMode": self.save_mode,
                "nativeZoom": appwindow.active(),
                "online": sfx.presence.get(),
                "checking": self.checking,
                "checkFailed": self.check_failed,
                "appUpdate": self.app_update,
                "appUpdateProgress": self.app_update_progress,
                "jobs": queue.snapshot(),
                "files": local_files.snapshot(),
                "fileScans": local_files.scan_snapshot(),
                "watches": watches.snapshot(),
                "resolveTools": resolvetools.get().snapshot(),
                "project": project.current(),
                "historyVersion": history.version,
                "sfxUploads": sfx.library.snapshot(),
            }

    @property
    def busy(self):
        return (self.checking or self.app_update_progress is not None or self.converting)

    @property
    def converting(self):
        return (queue.busy or local_files.busy or resolvetools.get().busy or waveform.busy() or sfx.library.busy
                or multistream.live())  # (2.36.0) passing a stream on: don't quit under it

    def start(self, flag):
        """Set a flag (like "checking") if it isn't set yet. False if it already was."""
        with self.lock:
            if getattr(self, flag):
                return False
            setattr(self, flag, True)
            return True


def convert_to_library(job, path, update):
    """(3.1.3) A link converted straight into the Library (see /api/convert with "library")."""
    lib = job["library"]
    try:
        sfx.library.add_converted(path, lib["name"], lib["category"], lib.get("genre") or "", update)
    except sfx.Error:
        raise
    except Exception:
        raise sfx.Error("Couldn't add it to the Library. Try again.")


def library_target(data, check=True):
    """(3.1.3) Checks a "straight into the Library" ask from the Convert page: logged in, allowed
    to upload, a free name and a real category. Raises sfx.Error."""
    account = sfx.library.account() if sfx.configured() else None
    user = (account or {}).get("user")
    if not user:
        raise sfx.LoggedOut("Log in to add sounds to the Library.")
    if not user.get("canUpload"):
        raise sfx.Error("Only the owner and admins can add sounds to the Library.")
    category = str(data.get("category") or "")
    if category not in sfx.CATEGORIES:
        raise sfx.Error("Pick a category.")
    name = sfx.library.check_name(str(data.get("name") or "")) if check else str(data.get("name") or "")
    genre = str(data.get("genre") or "")[:40]
    return {"name": name, "category": category, "categoryName": sfx.CATEGORIES[category], "genre": genre}


def library_too_long(url, trim):
    """Sounds in the Library are up to 10 MB, so about 27 minutes at the lowest quality."""
    longest = sfx.MAX_BYTES * 0.95 * 8 / 48000
    if trim:
        seconds = trim[1] - trim[0]
    else:
        try:
            seconds = queue.preview(url).get("seconds") or 0
        except Exception:
            seconds = 0
    if seconds > longest:
        return f"That's too long for the Library (up to about {int(longest // 60)} minutes). Trim it shorter."
    return ""


def library_folder():
    """Where a link going straight into the Library is converted: the app's own temporary folder."""
    os.makedirs(sfx.FOLDER, exist_ok=True)
    return sfx.FOLDER


queue = jobs.Queue(on_done=history.add_job, to_library=convert_to_library)
page_loaded = threading.Event()  # the window has shown the page
local_files = files.Files()
watches = watchfolders.Watches(local_files)
clip_maker = clips.Clips(queue.lookup, local_files.find)
state = State()


def warm_up():
    """Get the downloader ready. Waits for the window to show first, so it doesn't slow that down."""
    page_loaded.wait(timeout=8)
    downloader.warm_up()


def start_background(work, *args):
    threading.Thread(target=work, args=args, daemon=True).start()


def quality_label(fmt, quality):
    return next((label for value, label in settings.QUALITIES[fmt] if value == quality), quality)


def check_for_updates(manual=False):
    """Look for a new version of the app (shown as a popup) and of the downloader."""
    if not state.start("checking"):
        return
    if manual:
        state.set(notice={"kind": "info", "text": "Checking for updates..."})
    failed = False
    try:
        state.set(app_update=updater.check())
    except Exception:
        failed = True  # offline or GitHub unreachable
    new_downloader = None
    if not state.app_update:  # an app update brings a new downloader anyway
        try:
            new_downloader = updater.update_yt_dlp(YT_DLP_VERSION)
        except Exception:
            failed = True
    state.set(checking=False, check_failed=failed and not state.app_update)
    if not manual or state.app_update:
        if manual:
            state.set(notice=None)
        return
    if failed:
        text, kind = "Couldn't check for updates. Check your internet connection.", "error"
    else:
        text, kind = f"You have the newest version ({VERSION}).", "done"
        if new_downloader:
            text += " The downloader got an update too, which is used from the next time you open the app."
    state.set(notice={"kind": kind, "text": text})


def install_app_update():
    found = state.app_update
    if not found:
        return
    state.set(app_update_progress=0)
    try:
        path = updater.download(found["url"], found["version"], lambda p: state.set(app_update_progress=p),
                                found.get("size") or 0)
    except Exception as e:
        state.set(app_update_progress=None, installing=False,
                  notice={"kind": "error", "text": f"Couldn't download the update. ({e})"})
        return
    time.sleep(2.5)  # let the window show "Opening the installer..." and close itself
    # The installer opens once the app has saved everything and closed (main() below), so it
    # doesn't have to force the app shut halfway through.
    state.set(installer=path, quit=True)


docs_saved = set()  # files saved from the Docs tab (allowed for "show in folder")


def show_in_folder(path):
    if windows.NATIVE_PICK and os.path.isfile(path):
        windows.reveal(path)
    else:
        open_folder(os.path.dirname(path) or state.folder)


# The last drag out: the page shows it lifting while it's busy, then "Dropped" or settling back.
drag_state = {"id": 0, "busy": False, "result": None}


def start_drag(path, image=None, offset=None):
    """Drag a finished file out of the app into another one (the mouse is held on it now).

    image: a PNG of the card the page drew (name and waveform), shown under the mouse.
    Returns the drag's number, for /api/drag-state.
    """
    if not path or not os.path.isfile(path):
        raise ValueError("That file isn't there anymore.")
    if os.name != "nt":
        raise ValueError("Dragging files out only works on Windows.")
    import dragout
    drag_state.update(id=drag_state["id"] + 1, busy=True, result=None)
    number = drag_state["id"]

    def done(result):
        if drag_state["id"] == number:
            drag_state.update(busy=False, result=result or "cancel")
    if not appwindow.drag(path, image, offset, done):
        dragout.drag_on_new_thread(path, image, offset, done)
    return number


def drag_image(data):
    """The card PNG the page sent along (a data: URL), or None."""
    url = data.get("image")
    if not isinstance(url, str) or not url.startswith("data:image/png;base64,") or len(url) > 3_000_000:
        return None
    try:
        return base64.b64decode(url.split(",", 1)[1])
    except ValueError:
        return None


def drag_path(data):
    """Which file the page wants to drag. Only files the app made itself."""
    kind = data.get("kind")
    if kind == "job":
        job = queue.find(data.get("id"))
        return job and job["status"] == "done" and job["file"]
    if kind == "history":
        item = history.find(str(data.get("id")))
        return item and item.get("file")
    if kind == "file":
        item = local_files.find(data.get("id"))
        return item and item["out"]
    if kind == "rt":
        item = resolvetools.get().find(data.get("id"))
        return item and item["out"]
    if kind == "image":
        return images.was_made(data.get("path")) and data["path"]
    if kind == "a3":  # (4.2) a 3D model, a texture or a sky from the 3D assets page
        try:
            return assets3d.main_path(data.get("id"))
        except assets3d.Error as e:
            raise ValueError(str(e)) from None
    if kind == "clip":
        return clip_maker.path(data.get("key"))
    if kind == "replay":  # (3.4.0) a clip on the Clips page
        return replays.path_of(str(data.get("id") or ""))
    if kind == "sound":
        return sfx.library.drag_copy(str(data.get("url") or ""), data.get("name"), dragged=True)
    return None


def open_folder(folder):
    if windows.NATIVE_PICK and os.path.isdir(folder):
        windows.open_path(folder)


def pick_folder(current, title="Where should files be saved?"):
    """Show the Windows (or Mac) folder picker; returns '' if cancelled."""
    if not windows.NATIVE_PICK:
        return ""
    import folder_picker
    try:
        return folder_picker.pick_folder(current, title)
    except OSError:
        return ""


# ---------------------------------------------------------------- web server

def save_folder(data, kind=None):
    """The folder the page asked for with /api/ask-folder, else the one picked in Settings.
    While a project folder is on (Resolve tab), things go into its folder for their kind."""
    folder = data.get("folder") if isinstance(data, dict) else None
    if isinstance(folder, str) and folder and os.path.isdir(folder):
        folder = os.path.normpath(folder)
    else:
        folder = state.folder
    root = project.current()
    if kind and root and os.path.normcase(folder) == os.path.normcase(root):
        return project.folder_for(kind, folder)
    return folder


def feed_page(feed, days):
    """Adds the newest YouTube uploads of everyone who put their channel on their profile (looked at in
    the background, like on a profile: "loading" says to ask again in a moment)."""
    since = time.time() - max(1, min(int(days or 7), 14)) * 86400
    loading = False
    for c in feed.get("channels") or []:
        url = home.normalize(c.get("youtube"))
        found = home.channel(url, stats=False) if url else None
        if not found:
            continue
        loading = loading or found["loading"]
        info = found.get("info") or {}
        for v in (info.get("videos") or [])[:8]:
            if v.get("when") and v["when"] > since:
                feed["items"].append({"kind": "video", "at": v["when"], "id": v["id"], "title": v["title"], "url": v["url"],
                                      "thumbnail": v["thumbnail"], "seconds": v.get("seconds") or 0, "views": v.get("views"),
                                      "channel": info.get("name") or "", "username": c["username"],
                                      "avatar": c.get("avatar"), "avatarUrl": c.get("avatarUrl") or "", "me": c.get("me")})
    feed["items"].sort(key=lambda i: -(i.get("at") or 0))
    feed["loading"] = loading
    return feed


def home_page():
    """Everything on the Home page."""
    crew, error = None, ""
    if sfx.configured():
        try:
            crew = sfx.library.home()
        except sfx.Error as e:
            error = str(e)
    links = (crew or {}).get("channels") or version_channels()
    recent = history.recent(5)
    return {
        "ok": True,
        "channels": [home.channel(url) for url in links],
        "channelLinks": links,
        "canEditChannels": bool(crew and crew["isOwner"]),
        "loggedIn": bool(crew and crew["loggedIn"]),
        "sounds": (crew or {}).get("sounds") or [],
        "chat": (crew or {}).get("chat") or [],
        "activity": (crew or {}).get("activity") or [],
        "crewError": error,
        "online": sfx.presence.get(),
        "stats": history.stats(),
        "recent": recent,
    }


_stats_cache = {}


def stats_page(days):
    """The channels with their newest videos, and (logged in) each one's subscribers day by day."""
    try:
        days = max(2, min(3650, int(days or 30)))
    except (TypeError, ValueError):
        days = 30
    links = None
    history, error, logged_in = [], "", False
    # The history only changes once a day, so it's asked for at most once a minute (the page polls).
    key = (days, settings.load().get("library_token") or "")
    cached = _stats_cache.get(key)
    if cached and time.time() - cached[0] < 60:
        links, history, logged_in = cached[1:]
    elif sfx.configured():
        try:
            links = sfx.library.home().get("channels")
            history = sfx.library.channel_history(days)
            logged_in = True
            _stats_cache.clear()
            _stats_cache[key] = (time.time(), links, history, logged_in)
        except sfx.LoggedOut:
            pass
        except sfx.Error as e:
            error = str(e)
    links = links or version_channels()
    days_of = {}
    for row in history:
        days_of.setdefault(row["channel"], []).append([row["day"], row["subs"]])
    channels = []
    for url in links:
        found = home.channel(url)
        info = found["info"] or {}
        channels.append({"url": url, "name": info.get("name") or url.rsplit("/", 1)[-1], "avatar": info.get("avatar") or "",
                         "subscribers": info.get("subscribers"), "videos": info.get("videos") or info.get("uploads") or [],
                         "loading": found["loading"], "history": days_of.get(url, [])})
    return {"ok": True, "channels": channels, "days": days, "loggedIn": logged_in, "error": error}


def version_channels():
    import version
    return list(version.CHANNELS)


call_recordings = set()  # the recordings saved this time (the only files "Show in folder" may show)
pj_picked = set()  # (Projects) files picked in the Open window this time (the only ones a cut may upload)


def save_call_recording(name, body, length):
    """A call recording from the page (WebM sound), saved as an MP3 in the save folder."""
    if length <= 0 or length > 4 * 1024 ** 3:
        return {"ok": False, "error": "The recording was empty."}
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "", name).strip(" .")[:100] or "Call"
    folder = state.folder
    try:
        os.makedirs(folder, exist_ok=True)
        tmp = os.path.join(settings.DATA_DIR, f"call-{secrets.token_hex(4)}.webm")
        os.makedirs(settings.DATA_DIR, exist_ok=True)
        with open(tmp, "wb") as f:
            left = length
            while left > 0:
                chunk = body.read(min(left, 1 << 20))
                if not chunk:
                    break
                f.write(chunk)
                left -= len(chunk)
    except OSError:
        return {"ok": False, "error": "Couldn't save the recording. Is the drive full?"}
    out = os.path.join(folder, name + ".mp3")
    n = 2
    while os.path.exists(out):
        out = os.path.join(folder, f"{name} ({n}).mp3")
        n += 1
    try:
        done = subprocess.run([media.ffmpeg(), "-hide_banner", "-nostdin", "-y", "-i", tmp, "-vn", "-c:a", "libmp3lame",
                               "-b:a", "256k", out], capture_output=True, timeout=1800, creationflags=media.NO_WINDOW)
        if done.returncode != 0 or not os.path.isfile(out):
            raise OSError("ffmpeg")
    except Exception:
        # Couldn't make an MP3: keep the recording as it came (most players and editors open it too).
        out = out[:-4] + ".webm"
        try:
            shutil.move(tmp, out)
        except OSError:
            return {"ok": False, "error": "Couldn't save the recording."}
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass
    call_recordings.add(out)
    return {"ok": True, "path": out, "name": os.path.basename(out)}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def allowed(self):
        """Only the app's window may use the app (see TOKEN)."""
        port = self.server.server_port
        if self.headers.get("Host") not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            return False
        if secrets.compare_digest(self.headers.get("X-Lelons-Token") or "", TOKEN):
            return True
        # The page's goodbye message can't carry a header, so it puts the token in the address.
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        if secrets.compare_digest(query.get("t", [""])[0], TOKEN):
            return True
        cookie = f"lelons{port}="
        for part in (self.headers.get("Cookie") or "").split(";"):
            part = part.strip()
            if part.startswith(cookie) and secrets.compare_digest(part[len(cookie):], TOKEN):
                return True
        return False

    def refuse(self):
        body = b"Open VaultHub from the Start menu or the desktop."
        self.send_response(403)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_body(self, body, content_type, cookie=False, tag=None, nonce=None, sandbox=False):
        self.send_response(200)
        if sandbox:  # (2.34.1) something fetched from outside: never treated as a page of the app
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
        if nonce:
            # (2.33.0) A safety net: the page only runs the app's own scripts. Even if something someone sent
            # (a chat message, a shared doc) ever got past the cleaning, it couldn't run code here.
            self.send_header("Content-Security-Policy", f"script-src 'self' 'nonce-{nonce}' 'wasm-unsafe-eval'; "
                             "worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
        if cookie:
            port = self.server.server_port
            self.send_header("Set-Cookie", f"lelons{port}={TOKEN}; Path=/; HttpOnly; SameSite=Strict")
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        if tag:  # (a file of the app: the page may keep it, and asks each time if it changed)
            self.send_header("ETag", tag)
            self.send_header("Cache-Control", "no-cache")
        else:
            self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, data):
        self.send_body(json.dumps(data).encode(), "application/json")

    def send_file(self, path, cookie=False):
        tag = None
        if os.path.basename(path) != "index.html":
            # The app's own files: kept in memory once read, and not sent again when the page already has them.
            st = os.stat(path)
            tag = f'"{st.st_mtime_ns:x}-{st.st_size:x}"'
            if self.headers.get("If-None-Match") == tag:
                self.send_response(304)
                self.send_header("ETag", tag)
                self.end_headers()
                return
            body = _static_files.get((path, tag))
            if body is None:
                with open(path, "rb") as f:
                    body = f.read()
                if path.startswith(UI_DIR + os.sep) and len(body) <= 4 * 1024 * 1024:
                    _static_files[(path, tag)] = body
            content_type = CONTENT_TYPES.get(os.path.splitext(path)[1].lower(), "application/octet-stream")
            return self.send_body(body, content_type, cookie, tag)
        with open(path, "rb") as f:
            body = f.read()
        if os.path.basename(path) == "index.html":
            # What the page remembers (see ui/theme.js), plus the theme, so it shows the right colors at once.
            saved = {**(settings.load().get("page") or {}), "theme": state.theme, "accent": state.accent,
                     "zoom": state.zoom, "nativeZoom": appwindow.active()}
            text = json.dumps(saved).replace("<", "\\u003c")
            cache = json.dumps(pagecache.get(), separators=(",", ":")).replace("<", "\\u003c")
            nonce = secrets.token_urlsafe(16)
            body = body.replace(b"<!--SAVED-->", f"<script nonce=\"{nonce}\">const LELONS_SAVED = {text};\nconst LELONS_CACHE = {cache};</script>".encode())
            body = body.replace(b"<script data-boot>", f"<script nonce=\"{nonce}\">".encode())  # (3.12.3) the page you were on, at once
            if windows.IS_MAC:  # (Mac version) hides what doesn't work on a Mac yet (style.css: html.mac)
                body = body.replace(b'<html lang="en">', b'<html lang="en" class="mac">', 1)
        content_type = CONTENT_TYPES.get(os.path.splitext(path)[1].lower(), "application/octet-stream")
        self.send_body(body, content_type, cookie, nonce=nonce if os.path.basename(path) == "index.html" else None)

    def send_media(self, path, kind=None):
        """Audio for the trim editor. Supports byte ranges so the player can jump around."""
        size = os.path.getsize(path)
        start, end = 0, size - 1
        match = re.match(r"bytes=(\d*)-(\d*)$", self.headers.get("Range", ""))
        if match and (match[1] or match[2]):
            if match[1]:
                start = int(match[1])
                end = min(int(match[2]), size - 1) if match[2] else size - 1
            else:  # "bytes=-500": the last 500 bytes
                start = max(0, size - int(match[2]))
            if start > end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.end_headers()
                return
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        content_type = {".webm": "audio/webm", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".opus": "audio/ogg"}
        self.send_header("Content-Type", kind or content_type.get(os.path.splitext(path)[1], "application/octet-stream"))
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Accept-Ranges", "bytes")
        self.end_headers()
        with open(path, "rb") as f:
            f.seek(start)
            left = end - start + 1
            try:
                while left > 0 and (chunk := f.read(min(256 * 1024, left))):
                    self.wfile.write(chunk)
                    left -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass  # the player only wanted part of it

    def send_storage(self, url):
        if not storage.is_owner():
            return self.send_error(403)
        rel = urllib.parse.parse_qs(url.query).get("p", [""])[0]
        try:
            if url.path == "/st-thumb":
                body = storage.get_thumb(rel)
                if not body:
                    return self.send_error(404)
                self.send_response(200)
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "private, max-age=86400")
                self.end_headers()
                return self.wfile.write(body)
            conn, r = storage.open_file(rel, self.headers.get("Range", ""))
        except storage.Error:
            return self.send_error(404)
        ext = os.path.splitext(rel)[1].lower()
        kind = {".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/mp4", ".webm": "video/webm", ".mkv": "video/webm",
                ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp",
                ".bmp": "image/bmp", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav", ".ogg": "audio/ogg",
                ".opus": "audio/ogg", ".flac": "audio/flac", ".aac": "audio/aac"}.get(ext, "application/octet-stream")
        try:
            self.send_response(r.status)
            self.send_header("Content-Type", kind)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Accept-Ranges", "bytes")
            for name in ("Content-Length", "Content-Range"):
                if r.getheader(name):
                    self.send_header(name, r.getheader(name))
            self.end_headers()
            while chunk := r.read(256 * 1024):
                self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError, OSError):
            self.close_connection = True  # (the player jumped somewhere else)
        finally:
            conn.close()

    def send_stlink(self, url):
        """(3.23.0) Storage through your account. stl-body: the next piece of an upload, for the page to send to the
        server PC. stl-out (on the server PC): the storage server's answer to a request that came across, as it comes."""
        if not storage.is_owner():
            return self.send_error(403)
        q = urllib.parse.parse_qs(url.query)
        if url.path == "/api/stl-body":
            try:
                piece = stlink.DOOR.body(q.get("id", ["0"])[0])
            except (stlink.Gone, ValueError):
                return self.send_error(410)
            return self.send_body(piece, "application/octet-stream")
        key = q.get("key", [""])[0]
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

    def do_GET(self):
        # The window opens /?t=TOKEN; the page gets a cookie with it for everything after.
        url = urllib.parse.urlsplit(self.path)
        if url.path == "/" and secrets.compare_digest(urllib.parse.parse_qs(url.query).get("t", [""])[0], TOKEN):
            if self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}":
                return self.send_file(os.path.join(UI_DIR, "index.html"), cookie=True)
        if url.path == "/share-host" and secrets.compare_digest(urllib.parse.parse_qs(url.query).get("t", [""])[0], TOKEN):
            # (3.0.1) The hidden helper for sharing a screen other than the main one in a call (sharepick.py).
            if self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}":
                return self.send_file(os.path.join(UI_DIR, "share-host.html"), cookie=True)
        if url.path == "/remote-host" and secrets.compare_digest(urllib.parse.parse_qs(url.query).get("t", [""])[0], TOKEN):
            # (2.37.0) The Remote desktop's hidden sender (its own engine, so it gets its own cookie).
            if self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}":
                return self.send_file(os.path.join(UI_DIR, "remote-host.html"), cookie=True)
        if url.path == "/" and channelstats.is_callback(urllib.parse.parse_qs(url.query)):
            # Google sends the browser back here after you sign in on the Channel stats tab.
            if self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}":
                return self.send_google_done(*channelstats.finish(urllib.parse.parse_qs(url.query)))
        if not self.allowed():
            return self.refuse()
        if url.path == "/api/mv-screen":  # (3.2.0) MyVault: a picture of your screens, to find a 2FA QR code on them
            return self.send_mv_screen()
        if url.path == "/api/remote-sound":  # (3.0) this PC's sound, for Remote desktop (see loopback.py)
            return self.send_remote_sound()
        if self.path == "/api/state":
            state.set(last_ping=time.time())
            page_loaded.set()
            return self.send_json(state.snapshot())
        if self.path == "/api/history":
            return self.send_json({"items": history.items(), "version": history.version})
        if url.path == "/live-hls":  # (2.34.0) the stream preview in the Live console, passed through
            try:
                body, kind = streampreview.fetch(urllib.parse.parse_qs(url.query).get("u", [""])[0])
            except (streampreview.Error, OSError, ValueError):
                return self.send_error(404)
            return self.send_body(body, kind, sandbox=True)
        if self.path.startswith("/media/"):
            path = waveform.file_path(self.path[len("/media/"):])
            return self.send_media(path) if path and os.path.isfile(path) else self.send_error(404)
        if self.path.startswith("/rt-thumb/"):  # (3.0) /rt-thumb/<id>/<n>/<count>: the picture strip over the sound wave
            bits = self.path[len("/rt-thumb/"):].split("/")
            if len(bits) != 3 or not bits[1].isdigit() or not bits[2].isdigit():
                return self.send_error(404)
            path = resolvetools.get().thumb(bits[0], int(bits[1]), int(bits[2]))
            return self.send_file(path) if path else self.send_error(404)
        if self.path.startswith("/rt-video/"):  # a video on the Resolve tab, played right from where it is
            file_id, _, copy = self.path[len("/rt-video/"):].partition("/")
            path = resolvetools.get().video_path(file_id, copy if copy == "copy" or re.fullmatch(r"t\d{1,2}", copy) else "")
            if not path:
                return self.send_error(404)
            ext = os.path.splitext(path)[1].lower()
            kind = ("video/mp4" if ext in (".mp4", ".m4v", ".mov") else "video/webm" if ext in (".webm", ".mkv")
                    else "audio/mp4" if ext == ".m4a" else None)
            return self.send_media(path, kind)
        if self.path.startswith("/clip-video/"):  # (3.4.0) a clip on the Clips page, played right from its folder
            path = replays.path_of(self.path[len("/clip-video/"):].split("?")[0])
            if not path:
                return self.send_error(404)
            ext = os.path.splitext(path)[1].lower()
            return self.send_media(path, "video/mp4" if ext in (".mp4", ".m4v", ".mov") else "video/webm")
        if url.path in ("/snip-frozen.png", "/snip-last.png"):  # (3.13.0) the screenshot being picked / the one cut out
            body = snip.frozen() if url.path == "/snip-frozen.png" else snip.last_png()
            return self.send_body(body, "image/png") if body else self.send_error(404)
        if url.path in ("/st-thumb", "/st-file"):  # (3.17.0) Storage: a preview or a file from your server PC, passed through
            return self.send_storage(url)
        if url.path in ("/api/stl-body", "/api/stl-out"):  # (3.23.0) Storage through your account (stlink.py)
            return self.send_stlink(url)
        if url.path.startswith(("/a3-look/", "/a3-file/")):  # (4.2) 3D assets: a file for the viewer
            bits = url.path.split("/")
            try:
                path = (assets3d.look_file if bits[1] == "a3-look" else assets3d.lib_file)(*bits[2:4]) if len(bits) == 4 else ""
            except (assets3d.Error, assets3d.glb.Error, OSError, ValueError, KeyError):
                path = ""
            if not path or not os.path.isfile(path):
                return self.send_error(404)
            return self.send_media(path, "image/jpeg" if bits[3] != "main" else "application/octet-stream")
        if self.path.startswith("/clip-thumb/"):
            path = replays.thumb(self.path[len("/clip-thumb/"):].split("?")[0])
            return self.send_file(path) if path and os.path.isfile(path) else self.send_error(404)
        if self.path.startswith("/board-bg/"):  # a board's own background picture
            path = boards.background_path(self.path[len("/board-bg/"):])
            return self.send_file(path) if path and os.path.isfile(path) else self.send_error(404)
        if self.path.startswith("/file-thumb/"):
            file_id = self.path[len("/file-thumb/"):]
            item = (resolvetools.get() if file_id.startswith("r") else local_files).find(file_id)
            path = item and item["thumbPath"]
            return self.send_file(path) if path and os.path.isfile(path) else self.send_error(404)
        if self.path.startswith("/history-thumb/"):  # (3.0) a file or picture in the History tab
            path = history.thumb_path(self.path[len("/history-thumb/"):])
            return self.send_file(path) if path and os.path.isfile(path) else self.send_error(404)
        if self.path.startswith("/image/"):
            path = images.thumbnail_path(self.path[len("/image/"):])
            return self.send_file(path) if path and os.path.isfile(path) else self.send_error(404)
        if self.path.startswith("/pj-read/"):  # (Projects, 2.41.0) a piece of a project file, for the page to send to a friend
            url = urllib.parse.urlsplit(self.path)
            query = urllib.parse.parse_qs(url.query)
            try:
                body = projectsync.sync.read(url.path[len("/pj-read/"):], int(query.get("at", ["0"])[0]), int(query.get("n", ["0"])[0]))
            except (projectsync.Error, OSError, ValueError):
                return self.send_error(404)
            return self.send_body(body, "application/octet-stream")
        if self.path.startswith("/pj-file/"):  # (Projects, 2.41.0) a cut's video on this PC, for the player
            path = projectsync.sync.local_path(urllib.parse.urlsplit(self.path).path[len("/pj-file/"):])
            return self.send_media(path, "video/mp4") if path else self.send_error(404)
        if self.path.startswith("/pov-read/"):  # a piece of a POV you share, for the page to send to a friend
            url = urllib.parse.urlsplit(self.path)
            query = urllib.parse.parse_qs(url.query)
            try:
                body = povs.povs.read(url.path[len("/pov-read/"):], int(query.get("at", ["0"])[0]), int(query.get("n", ["0"])[0]))
            except (povs.Error, OSError, ValueError):
                return self.send_error(404)
            return self.send_body(body, "application/octet-stream")
        if self.path == "/icon.png":
            icon = next((p for p in ICON_CANDIDATES if os.path.isfile(p)), None)
            return self.send_file(icon) if icon else self.send_error(404)
        name = "index.html" if self.path == "/" else url.path.lstrip("/")
        path = os.path.normpath(os.path.join(UI_DIR, name))
        if path.startswith(UI_DIR + os.sep) and os.path.isfile(path):
            return self.send_file(path)
        self.send_error(404)

    def do_POST(self):
        if not self.allowed():
            return self.refuse()
        self.query = urllib.parse.urlsplit(self.path).query
        self.path = urllib.parse.urlsplit(self.path).path
        try:
            self.handle_post()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass  # the window went away
        except Exception:
            try:
                self.send_json({"ok": False, "error": "Something went wrong. Try again."})
            except OSError:
                pass

    def send_google_done(self, ok, text):
        """The little page in the browser after signing in with Google."""
        import html
        color = "#2fbf71" if ok else "#e5484d"
        body = (f"<!doctype html><meta charset=utf-8><title>VaultHub</title><body style=\"margin:0;display:grid;place-items:center;"
                f"height:100vh;background:#111;color:#eee;font:16px system-ui,sans-serif\"><div style=\"max-width:420px;"
                f"text-align:center\"><div style=\"width:14px;height:14px;border-radius:50%;background:{color};margin:0 auto 16px\">"
                f"</div><h2 style=\"margin:0 0 8px\">{'All set' if ok else 'That did not work'}</h2><p style=\"color:#aaa;"
                f"line-height:1.5\">{html.escape(text)}</p></div>").encode()
        self.send_body(body, "text/html; charset=utf-8")

    def handle_channel(self, action, data):
        """The Channel stats tab."""
        try:
            if action == "page":
                c = channelstats._config()
                if not c["channel"] and not c["refresh"] and sfx.configured() and not data.get("noGuess"):
                    try:  # the YouTube channel on your profile, if you put one there
                        mine = sfx.library.my_profile().get("youtube")
                        if mine:
                            channelstats.set_channel(mine)
                    except Exception:
                        pass
                return self.send_json(channelstats.page(data.get("days")))
            elif action == "uploads":
                return self.send_json({"ok": True, "videos": channelstats.uploads()})
            elif action == "compare":
                return self.send_json(channelstats.compare(data.get("ids")))
            elif action == "video-id":
                vid = channelstats.video_id(data.get("url"))
                if not vid:
                    raise channelstats.Error("That isn't a YouTube video link.")
                return self.send_json({"ok": True, "id": vid})
            elif action == "set":
                channelstats.set_channel(data.get("url"))
            elif action == "forget":
                settings.save(ch_channel="")
            elif action == "refresh":
                channelstats.refresh_now()
            elif action == "client":
                channelstats.set_client(data.get("clientId"), data.get("clientSecret"))
            elif action == "connect":
                webbrowser.open(channelstats.connect_url(self.server.server_port, bool(data.get("replies"))))
            elif action == "disconnect":
                channelstats.disconnect(bool(data.get("forgetClient")))
            elif action == "open":
                url = str(data.get("url") or "")
                if re.match(r"^https://(www\.youtube\.com|studio\.youtube\.com|console\.cloud\.google\.com)/", url):
                    webbrowser.open(url)
            else:
                return self.send_error(404)
        except channelstats.Error as e:
            return self.send_json({"ok": False, "error": str(e)})
        self.send_json({"ok": True})

    def handle_live(self, action, data):
        """The Live console (chat, viewers, OBS, alerts, stream stats)."""
        try:
            if action == "state":
                return self.send_json(streamlive.state(int(data.get("since") or 0)))
            elif action == "config":
                return self.send_json({"ok": True, "config": streamlive.config()})
            elif action == "setup":
                streamlive.setup(data)
                return self.send_json({"ok": True, "config": streamlive.config()})
            elif action == "send":
                return self.send_json({"ok": True, **streamlive.send(str(data.get("text") or ""), str(data.get("to") or "both"))})
            elif action == "mod":
                streamlive.moderate(str(data.get("p") or ""), str(data.get("action") or ""), str(data.get("id") or ""),
                                    str(data.get("userId") or ""), str(data.get("login") or ""), str(data.get("channelId") or ""))
            elif action == "twitch-signin":
                return self.send_json({"ok": True, **streamlive.twitch().begin_sign_in(data.get("clientId"))})
            elif action == "twitch-check":
                return self.send_json({"ok": True, "done": streamlive.twitch().check_sign_in()})
            elif action == "obs":  # (2.34.0) the OBS card: live picture, scenes, sound, recording
                return self.send_json({"ok": True, "obs": obsctl.state()})
            elif action == "obs-do":
                try:
                    return self.send_json({"ok": True, "obs": obsctl.do(str(data.get("what") or ""), data)})
                except obsctl.Error as e:
                    return self.send_json({"ok": False, "error": str(e)})
            elif action == "obs-shot":
                try:
                    return self.send_json({"ok": True, "image": obsctl.picture(data.get("width") or 640)})
                except obsctl.Error as e:
                    return self.send_json({"ok": False, "error": str(e)})
            elif action == "tw-clip":
                return self.send_json({"ok": True, "clip": streamlive.clip()})
            elif action == "tw-raid":  # (3.25) raid a friend who's live
                return self.send_json({"ok": True, "raid": streamtwitch.raid(streamlive.twitch(), str(data.get("login") or ""))})
            elif action == "tw-shoutout":  # (3.25) thank whoever raided you
                return self.send_json({"ok": True, "shoutout": streamtwitch.shoutout(streamlive.twitch(), str(data.get("login") or ""))})
            elif action == "tw-points":  # (3.25) channel points sounds: what's set up
                return self.send_json({"ok": True, "points": streamtwitch.points_settings()})
            elif action == "tw-points-set":
                pads = data.get("pads") if isinstance(data.get("pads"), list) else []
                return self.send_json({"ok": True, "points": streamtwitch.points_sync(streamlive.twitch(), bool(data.get("on")), pads[:24])})
            elif action == "tw-modes":
                return self.send_json({"ok": True, "modes": streamlive.twitch().chat_modes()})
            elif action == "tw-modes-set":
                return self.send_json({"ok": True, "modes": streamlive.twitch().set_chat_modes(data.get("change") or {})})
            elif action == "tw-info":  # (2.34.0) the Twitch title, game and tags
                return self.send_json({"ok": True, "info": streamlive.twitch().info()})
            elif action == "tw-games":
                return self.send_json({"ok": True, "games": streamlive.twitch().games(data.get("q"))})
            elif action == "tw-set":
                tags = data.get("tags")
                return self.send_json({"ok": True, "info": streamlive.twitch().set_info(
                    data.get("title"), data.get("gameId"), tags if isinstance(tags, list) else None)})
            elif action == "twitch-signout":
                streamlive.twitch().sign_out()
            elif action == "tw-stats":  # (3.6.0) Live > Twitch stats
                channel = streamlive.config()["twitch"]
                days = max(1, min(365, int(data.get("days") or 30)))
                if not channel:
                    return self.send_json({"ok": True, "channel": ""})
                try:
                    stats = streamlive.twitch().stats_page(channel, days)
                except streamtwitch.SignedOut as e:
                    stats = {"signedIn": False, "error": str(e)}
                except streamtwitch.Error as e:
                    return self.send_json({"ok": False, "error": str(e)})
                since = time.time() - days * 86400
                past = [p for p in streamlive.streams() if p["start"] >= since]
                return self.send_json({"ok": True, "channel": channel, "days": days, "stats": stats, "streams": past,
                                       "totals": {"streams": len(past), "minutes": sum(p["minutes"] for p in past),
                                                  "average": round(sum(p["average"] for p in past) / len(past)) if past else None,
                                                  "peak": max((p["peak"] for p in past), default=None),
                                                  "hoursWatched": round(sum(p["hoursWatched"] for p in past), 1)}})
            elif action == "home":  # (3.0) the Your Twitch widget on Home: no channel set up, nothing is started
                channel = streamlive.config()["twitch"]
                if not channel:
                    return self.send_json({"ok": True, "channel": ""})
                tw = dict(streamlive.twitch().status)
                past = streamlive.streams()
                # (3.6.0) channel stats straight from Twitch, so they show without the Live console running
                try:
                    stats = streamlive.twitch().home_stats(channel)
                except Exception:  # noqa: BLE001 (signed out or offline: the widget shows what it has)
                    stats = {}
                month = time.strftime("%Y-%m")
                this_month = [p for p in past if time.strftime("%Y-%m", time.localtime(p["start"])) == month]
                recent = past[:10]
                return self.send_json({"ok": True, "channel": channel, "last": past[0] if past else None, "stats": stats,
                                       "month": {"streams": len(this_month), "minutes": sum(p["minutes"] for p in this_month)},
                                       "avg": round(sum(p["average"] for p in recent) / len(recent)) if recent else None,
                                       "signedIn": bool(streamlive.twitch().config()["refresh"]),
                                       "twitch": {k: tw.get(k) for k in ("live", "viewers", "title", "game", "started", "followers", "signedIn")}})
            elif action == "streams":
                return self.send_json({"ok": True, "streams": streamlive.streams()})
            elif action == "stream":
                found = streamlive.stream(data.get("id"))
                return self.send_json({"ok": bool(found), **(found or {"error": "That stream is gone."})})
            elif action == "forget":
                streamlive.forget(data.get("id"))
            elif action == "gd-set":  # (2.43.0) game auto-detect
                import gamedetect
                gamedetect.set_prefs(data)
                return self.send_json({"ok": True, "gd": gamedetect.status()})
            elif action == "gd-teach":
                import gamedetect
                gamedetect.teach(data.get("exe"), data.get("game") if isinstance(data.get("game"), dict) else None)
                return self.send_json({"ok": True, "gd": gamedetect.status()})
            elif action == "gd-apply":
                import gamedetect
                return self.send_json({"ok": True, "gd": gamedetect.apply()})
            elif action == "earn-set":  # (2.43.0) earnings estimate
                streamlive.set_earn_prefs(data)
                return self.send_json({"ok": True, "earn": streamlive.earnings_now()})
            elif action == "mic":  # (2.43.0) one-click mic sound
                return self.send_json({"ok": True, "mic": obsctl.mic_state()})
            elif action == "mic-set":
                try:
                    return self.send_json({"ok": True, "mic": obsctl.mic_set(data)})
                except obsctl.Error as e:
                    return self.send_json({"ok": False, "error": str(e)})
            elif action == "co-set":  # (2.42.0) co-streaming: friends' chats in the console
                names = data.get("names")
                return self.send_json({"ok": True, "co": streamlive.set_costream(names if isinstance(names, list) else [])})
            elif action == "co-friends":
                import live
                out = []
                try:
                    for c in sfx.library.live_channels():
                        name = live.twitch_name(c.get("twitch"))
                        if name:
                            out.append({"username": c.get("username") or "", "twitch": name, "avatarUrl": c.get("avatarUrl") or ""})
                except Exception:  # noqa: BLE001 (signed out of VaultHub, no internet...)
                    out = []
                return self.send_json({"ok": True, "friends": out})
            elif action == "hotkeys":
                return self.send_json({"ok": True, "taken": appwindow.set_hotkeys(data.get("keys") or [])})
            elif action == "popout":
                top, see = bool(data.get("onTop", True)), max(30, min(100, int(data.get("see") or 100)))
                ok = appwindow.popout(f"http://127.0.0.1:{self.server.server_port}/livechat.html?top={int(top)}&see={see}",
                                      os.path.join(settings.DATA_DIR, "webview"), WINDOW_ICON,
                                      on_top=top, see=see, close=bool(data.get("close")),
                                      placement=settings.load().get("lv_popout_at"),
                                      on_closed=lambda at: at and settings.save(lv_popout_at=at))
                return self.send_json({"ok": ok, "error": "" if ok else "The pop-out chat needs the app's own window."})
            elif action == "stage":  # (3.10.0) Stream mode: fill a monitor (or half) / go back
                what = str(data.get("do") or "")
                if what == "screens":
                    return self.send_json({"ok": True, "screens": appwindow.monitors()})
                if what == "enter":
                    part = str(data.get("part") or "whole")
                    part = part if part in ("whole", "top", "bottom", "left", "right") else "whole"
                    return self.send_json({"ok": appwindow.stage(str(data.get("screen") or ""), part)})
                return self.send_json({"ok": appwindow.unstage()})
            elif action == "preview":
                try:
                    return self.send_json({"ok": True, "url": streampreview.source(str(data.get("p") or ""), str(data.get("name") or ""), fresh=bool(data.get("fresh")))})
                except streampreview.Error as e:
                    return self.send_json({"ok": False, "error": str(e)})
            elif action == "preview-log":  # (3.11.1) what the player saw, for preview.log
                streampreview.log("player: " + str(data.get("what") or "")[:300])
                return self.send_json({"ok": True})
            elif action == "ms-config":  # (2.36.0) multistreaming
                return self.send_json({"ok": True, "config": multistream.config()})
            elif action == "ms-setup":
                return self.send_json({"ok": True, "config": multistream.setup(data)})
            elif action == "ms-switch":
                return self.send_json({"ok": True, "ms": multistream.switch(bool(data.get("on")))})
            elif action == "ms-site":
                return self.send_json({"ok": True, "ms": multistream.site_switch(str(data.get("site") or ""), bool(data.get("on")))})
            elif action == "ms-test":
                return self.send_json({"ok": True, "test": multistream.speed_test()})
            elif action == "ms-obs":
                ok = multistream.point_obs(bool(multistream.config()["on"]))
                return self.send_json({"ok": True, "done": ok, "ms": multistream.status()})
            elif action == "ads-run":  # (2.36.0) the ad timer
                return self.send_json({"ok": True, "ads": adtimer.run_now(data.get("length"))})
            elif action == "ads-snooze":
                return self.send_json({"ok": True, "ads": adtimer.snooze()})
            elif action == "ads-end":
                return self.send_json({"ok": True, "ads": adtimer.end_now()})
            elif action == "ads-set":
                return self.send_json({"ok": True, "prefs": adtimer.set_prefs(data.get("prefs") or {})})
            elif action == "ads-scenes":
                return self.send_json({"ok": True, "scenes": adtimer.scenes()})
            elif action == "ov":  # (3.0) stream alerts on your stream (an OBS Browser Source)
                import streamoverlay
                return self.send_json({"ok": True, "ov": streamoverlay.status()})
            elif action == "ov-set":
                import streamoverlay
                streamoverlay.set_prefs(data)
                return self.send_json({"ok": True, "ov": streamoverlay.status()})
            elif action == "ov-link":
                import streamoverlay
                try:
                    return self.send_json({"ok": True, "prefs": streamoverlay.save_link(str(data.get("kind") or ""), str(data.get("what") or ""), data.get("url"))})
                except ValueError as e:
                    return self.send_json({"ok": False, "error": str(e)})
            elif action == "ov-test":
                import streamoverlay
                try:
                    streamoverlay.test(str(data.get("kind") or ""))
                except ValueError as e:
                    return self.send_json({"ok": False, "error": str(e)})
            elif action == "chat-ov":  # (3.4.0) your chat as a source in OBS
                import streamoverlay
                return self.send_json({"ok": True, "chat": streamoverlay.chat_status()})
            elif action == "chat-ov-set":
                import streamoverlay
                streamoverlay.set_chat_prefs(data)
                return self.send_json({"ok": True, "chat": streamoverlay.chat_status()})
            elif action == "gamechat":  # (3.6.0) your chat over the game you're playing (on your screen only)
                import streamoverlay
                if any(k in data for k in ("size", "fade", "bg", "alerts")):
                    streamoverlay.set_game_prefs(data)
                ok = True
                if "on" in data or "move" in data:
                    on = data.get("on")
                    if on is not None:
                        settings.save(lv_gamechat_on=bool(on))  # (3.6.0) it comes back on next time
                    port = streamoverlay.start() if on else 0
                    if on and not port:
                        return self.send_json({"ok": False, "error": "VaultHub couldn't open the chat page. Close other programs using ports 17771-17780."})
                    ok = appwindow.game_chat(f"http://127.0.0.1:{port}/chat?game=1", os.path.join(settings.DATA_DIR, "webview"), WINDOW_ICON,
                                             on=None if on is None else bool(on), move=None if "move" not in data else bool(data.get("move")),
                                             placement=settings.load().get("lv_gamechat_at"),
                                             on_closed=lambda at: at and settings.save(lv_gamechat_at=at))
                return self.send_json({"ok": ok, "error": "" if ok else "The chat overlay needs the app's own window.",
                                       **appwindow.game_chat_state(), "look": streamoverlay.game_prefs(),
                                       "wanted": bool(settings.load().get("lv_gamechat_on"))})
            elif action == "chat-ov-obs":
                import streamoverlay
                try:
                    return self.send_json({"ok": True, "obs": streamoverlay.add_chat_to_obs()})
                except obsctl.Error as e:
                    return self.send_json({"ok": False, "error": str(e)})
            elif action == "ov-obs":
                import streamoverlay
                try:
                    return self.send_json({"ok": True, "obs": streamoverlay.add_to_obs()})
                except obsctl.Error as e:
                    return self.send_json({"ok": False, "error": str(e)})
            elif action == "in":  # (3.2) the input overlay: keys, mouse and controller on your stream
                import inputoverlay
                return self.send_json({"ok": True, "input": inputoverlay.status()})
            elif action == "in-set":
                import inputoverlay
                inputoverlay.set_prefs(data)
                return self.send_json({"ok": True, "input": inputoverlay.status()})
            elif action == "in-obs":
                import inputoverlay
                try:
                    return self.send_json({"ok": True, "obs": inputoverlay.add_to_obs()})
                except obsctl.Error as e:
                    return self.send_json({"ok": False, "error": str(e)})
            elif action == "pre":  # (3.1) the pre-stream check
                import precheck
                return self.send_json({"ok": True, **precheck.run()})
            elif action == "pre-net":
                import precheck
                return self.send_json({"ok": True, "check": precheck.net()})
            elif action == "pre-fix":
                import precheck
                try:
                    return self.send_json({"ok": True, **precheck.fix(str(data.get("what") or ""), data)})
                except (obsctl.Error, ValueError) as e:
                    return self.send_json({"ok": False, "error": str(e)})
            elif action == "close-ask":  # (2.36.0) what the "You're live. Close anyway?" box lists
                return self.send_json({"ok": True, "sites": multistream.live_sites()})
            elif action == "hide":
                return self.send_json({"ok": appwindow.hide()})
            elif action == "close-now":
                multistream.stop_all()
                threading.Thread(target=appwindow.close, daemon=True).start()
            elif action == "open":
                url = str(data.get("url") or "")
                if re.match(r"^https://(www\.twitch\.tv|clips\.twitch\.tv|dashboard\.twitch\.tv|dev\.twitch\.tv|www\.youtube\.com|studio\.youtube\.com|obsproject\.com)/", url):
                    webbrowser.open(url)
            else:
                return self.send_error(404)
        except (streamtwitch.Error, streamlive.streamyt.Error, multistream.Error, RuntimeError) as e:
            return self.send_json({"ok": False, "error": str(e)})
        except channelstats.Error as e:
            return self.send_json({"ok": False, "error": str(e)})
        self.send_json({"ok": True})

    def handle_comments(self, action, data):
        """The Comments tab (your channel's comments, answer them fast)."""
        try:
            if action == "page":
                return self.send_json(comments.page())
            elif action == "count":
                return self.send_json({"ok": True, "count": comments.count()})
            elif action == "refresh":
                comments.refresh_now()
            elif action == "done":
                comments.set_done(data.get("id"), bool(data.get("done")))
            elif action == "saved":
                return self.send_json({"ok": True, "saved": comments.set_saved(data.get("saved"))})
            elif action == "reply":
                return self.send_json({"ok": True, "reply": comments.reply(data.get("id"), data.get("text"))})
            elif action == "hide":
                comments.moderate(data.get("id"), "rejected")
            elif action == "approve":
                comments.moderate(data.get("id"), "published")
            elif action == "unreply":
                comments.delete_reply(data.get("id"))
            else:
                return self.send_error(404)
        except (comments.Error, channelstats.Error) as e:
            return self.send_json({"ok": False, "error": str(e)})
        self.send_json({"ok": True})

    def handle_resolve(self, data):
        """The Resolve tab (rt-) and project folders (project-)."""
        tools = resolvetools.get()
        path = self.path
        try:
            if path == "/api/rt-pick":
                if not windows.NATIVE_PICK:
                    return self.send_json({"ok": False, "fallback": True})
                import folder_picker
                try:
                    picked = folder_picker.pick_files("Pick videos", files.PICK_KINDS)
                except OSError:
                    return self.send_json({"ok": False, "fallback": True})
                added, errors = [], []
                for p in picked:
                    try:
                        added.append(tools.add_path(p))
                    except (ValueError, OSError) as e:
                        errors.append(str(e) if isinstance(e, ValueError) else f"Couldn't open {os.path.basename(p)}.")
                return self.send_json({"ok": True, "files": added, "errors": errors})
            if path == "/api/rt-convert":
                tool = (data.get("options") or {}).get("tool")
                kind = "subtitles" if tool == "subtitles" else "footage"
                tools.convert(data.get("items") or [], data.get("options") or {}, save_folder(data, kind))
                return self.send_json({"ok": True})
            if path == "/api/rt-options":
                return self.send_json({"ok": True, "options": resolvetools.load_options(), "nvidia": subtitles.has_nvidia(),
                                       "learned": len(fixes.all_fixes())})
            if path == "/api/rt-remove":
                tools.remove(data.get("id"))
            elif path == "/api/rt-cancel":
                tools.cancel(data.get("id"))
            elif path == "/api/rt-clear":
                tools.clear()
            elif path == "/api/rt-show":
                item = tools.find(data.get("id"))
                shown = item and (item.get("timeline") if data.get("timeline") else item["out"])
                if shown and os.path.exists(shown):
                    show_in_folder(shown)
            elif path == "/api/rt-cues":
                item = tools.cues(data.get("id"))
                trim = (item.get("job") or {}).get("trim")
                return self.send_json({"ok": True, "cues": [{"start": c[0], "end": c[1], "text": c[2], "who": c[3] if len(c) > 3 else 0,
                                                             "words": subtitles.word_offsets(c[0], c[1], c[2], item.get("heard"), c[3] if len(c) > 3 else 0)}
                                                            for c in item["cues"]],
                                       "offset": trim[0] if trim else 0, "name": item["name"], "sent": item.get("sent"),
                                       "perScreen": (item.get("job") or {}).get("perScreen", "0")})
            elif path == "/api/rt-preview":
                return self.send_json({"ok": True, **tools.preview(data.get("id"))})
            elif path == "/api/rt-tracks":
                return self.send_json({"ok": True, **tools.sound_tracks(data.get("id"))})
            elif path == "/api/rt-regroup":
                cues = tools.regroup(data.get("id"), data.get("perScreen"), data.get("style"))
                heard = tools.cues(data.get("id")).get("heard")
                return self.send_json({"ok": True, "cues": [{"start": c[0], "end": c[1], "text": c[2], "who": c[3] if len(c) > 3 else 0,
                                                             "words": subtitles.word_offsets(c[0], c[1], c[2], heard, c[3] if len(c) > 3 else 0)}
                                                            for c in cues]})
            elif path == "/api/rt-wave":
                return self.send_json({"ok": True, "peaks": tools.peaks(data.get("id"))})
            elif path == "/api/rt-sofar":
                item = tools.find(data.get("id"))
                trim = ((item or {}).get("job") or {}).get("trim")
                return self.send_json({"ok": True, "cues": [{"start": c[0], "end": c[1], "text": c[2], "who": c[3] if len(c) > 3 else 0}
                                                            for c in tools.heard_so_far(data.get("id"))],
                                       "offset": trim[0] if trim else 0})
            elif path == "/api/rt-learn":
                pairs = [(str(p.get("heard", "")), str(p.get("text", ""))) for p in (data.get("pairs") or [])[:5000] if isinstance(p, dict)]
                return self.send_json({"ok": True, "learned": fixes.learn(pairs, bool(data.get("direct")))})
            elif path == "/api/rt-forget":
                fixes.forget()
                return self.send_json({"ok": True, "learned": 0})
            elif path == "/api/rt-cues-save":
                tools.save_cues(data.get("id"), data.get("cues") or [])
            elif path == "/api/rt-send":
                words = {}
                for pair in (data.get("words") or [])[:20000]:  # (3.0) [line start, when each word is said]
                    if isinstance(pair, list) and len(pair) == 2 and isinstance(pair[1], list):
                        try:
                            words[round(float(pair[0]), 3)] = [float(x) for x in pair[1][:200]]
                        except (TypeError, ValueError):
                            pass
                return self.send_json({"ok": True, **tools.send(data.get("id"), "fcpxml" if data.get("old") else "drt",
                                                                {k: str(data[k]) for k in ("textStyle", "fadeOut", "fadeLen", "fadeGap", "punct", "case", "position", "reveal",
                                                                                                "swears", "loud", "friendColor", "loudColor")
                                                                 if k in data}, words)})
            elif path == "/api/rt-styles":
                return self.send_json({"ok": True, "styles": textstyles.all_styles()})
            elif path == "/api/rt-style-preview":
                return self.send_json({"ok": True, "look": textstyles.preview(data.get("id"))})
            elif path == "/api/rt-style-remove":
                textstyles.remove(data.get("id"))
                return self.send_json({"ok": True, "styles": textstyles.all_styles()})
            # ---- project folders
            elif path == "/api/project-make":
                parent = pick_folder(state.folder, "Where should the project folder go?")
                if not parent:
                    return self.send_json({"ok": False, "cancelled": True})
                root = project.make(parent, data.get("name"))
                return self.send_json({"ok": True, "project": root, "projects": project.recent()})
            elif path == "/api/project-use":
                project.use(str(data.get("path") or ""))
            elif path == "/api/project-list":
                return self.send_json({"ok": True, "project": project.current(), "projects": project.recent(),
                                       "folders": [project.FOLDERS[k].replace(os.sep, " › ") for k in project.ORDER]})
            elif path == "/api/project-open":
                if project.current():
                    open_folder(project.current())
            elif path == "/api/project-pick":
                picked = pick_folder(state.folder, "Pick a project folder")
                if not picked:
                    return self.send_json({"ok": False, "cancelled": True})
                project.use(picked)
                return self.send_json({"ok": True, "project": project.current(), "projects": project.recent()})
            else:
                return self.send_json({"ok": False, "error": "Unknown."})
            self.send_json({"ok": True})
        except (ValueError, KeyError, TypeError) as e:
            self.send_json({"ok": False, "error": str(e) if isinstance(e, ValueError) else "Something's missing."})

    def handle_sfx(self, action, data):
        """The SFX tab. Every answer is {"ok": true, ...} or {"ok": false, "error": "..."}."""
        library = sfx.library
        try:
            if action == "account":
                result = {"account": library.account()}
                user = (result["account"] or {}).get("user") or {}
                if ((pagecache.get().get("account") or {}).get("user") or {}).get("id") != user.get("id"):
                    pagecache.forget()
                pagecache.put("account", result["account"])
            elif action == "signup":
                result = {"account": library.signup(data.get("username"), data.get("password"), data.get("invite"))}
            elif action == "login":
                result = {"account": library.login(data.get("username"), data.get("password"))}
            elif action == "logout":
                library.logout()
                result = {"account": library.account()}
            elif action == "password":
                library.change_password(data.get("old"), data.get("new"))
                result = {}
            elif action == "rename":
                result = {"account": library.rename(data.get("username"))}
            elif action == "delete-me":
                result = {"account": library.delete_me(data.get("password"))}
            elif action == "picture-pick":
                if not windows.NATIVE_PICK:
                    return self.send_json({"ok": False, "fallback": True})
                import folder_picker
                try:
                    paths = folder_picker.pick_files("Pick a picture", [
                        ("Pictures", "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp"), ("All files", "*.*")])
                except OSError:
                    return self.send_json({"ok": False, "fallback": True})
                if not paths:
                    return self.send_json({"ok": True, "account": None})
                if os.path.getsize(paths[0]) > 30 * 1024 * 1024:
                    raise sfx.Error("That picture is too big.")
                with open(paths[0], "rb") as f:
                    result = {"account": library.set_picture(f.read())}
            elif action == "picture-remove":
                result = {"account": library.remove_picture()}
            elif action == "people":
                result = {"people": library.people()}
            elif action == "devices":
                result = library.devices(str(data.get("what") or "list"), data.get("id"))
            elif action == "invites":
                result = library.invites(str(data.get("what") or "list"), data.get("code"), data.get("hours"), data.get("uses"))
            elif action == "role":
                library.set_role(data.get("id"), data.get("role"))
                result = {"people": library.people()}
            elif action == "remove-person":
                library.remove_person(data.get("id"))
                result = {"people": library.people()}
            elif action == "list":
                result = {"sounds": library.sounds(), "songsChecking": library.songs_checking()}
            elif action == "peaks":
                result = {"peaks": sfx.waveforms.get(str(data.get("path") or ""))}
            elif action == "feedback-send":
                library.send_feedback(data.get("kind"), data.get("message"))
                result = {}
            elif action == "feedback-list":
                result = {"feedback": library.feedback()}
            elif action == "feedback-set":
                result = {"feedback": library.set_feedback(data.get("id"), data.get("done"), data.get("remove"))}
            elif action == "chat":
                result = library.chat(data.get("after"), data.get("with"), data.get("before"))
            elif action == "chat-send":
                clip = None
                if data.get("clip"):
                    clip = clip_maker.for_sending(data["clip"])
                    if not clip:
                        raise sfx.Error("Make the clip first.")
                gif = data.get("gif")
                if gif:
                    gif = linkpreview.gif_link(gif)
                    if not gif:
                        raise sfx.Error("That GIF link didn't work. Try a GIPHY or Tenor link.")
                library.chat_send(data.get("message"), data.get("with"), data.get("sound"), clip, data.get("reply"),
                                  data.get("thread"), gif, data.get("sticker"), data.get("poll"))
                result = {} if data.get("thread") else library.chat(data.get("after"), data.get("with"))
            elif action == "chat-edit":
                library.chat_edit(data.get("id"), data.get("message"))
                result = {}
            elif action == "chat-pin":
                library.chat_pin(data.get("id"), data.get("on"))
                result = {}
            elif action == "chat-poll":
                library.chat_poll(data.get("id"), data.get("what"), data.get("choices"))
                result = {}
            elif action == "chat-thread":
                result = library.chat_thread(data.get("id"))
            elif action == "chat-search":
                result = library.chat_search(data.get("with"), data.get("q"))
            elif action == "chat-pins":
                result = library.chat_pins(data.get("with"))
            elif action == "chat-mode":
                library.set_mode(data.get("mode"), data.get("status"))
                result = {}
            elif action == "chat-link":
                result = {"card": linkpreview.preview(data.get("url"))}
            elif action == "chat-server-ping":  # (3.25.0) is the game server in an invite card online?
                import serverping
                result = {"status": serverping.ping(data.get("address"))}
            elif action == "chat-group":
                result = library.chat_group(data.get("what"), data.get("group"), data.get("name"), data.get("usernames"))
            elif action == "group-picture-pick":
                if not windows.NATIVE_PICK:
                    return self.send_json({"ok": False, "fallback": True})
                import folder_picker
                try:
                    paths = folder_picker.pick_files("Pick a picture for the group", [
                        ("Pictures", "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp"), ("All files", "*.*")])
                except OSError:
                    return self.send_json({"ok": False, "fallback": True})
                if not paths:
                    return self.send_json({"ok": True, "group": None})
                if os.path.getsize(paths[0]) > 30 * 1024 * 1024:
                    raise sfx.Error("That picture is too big.")
                with open(paths[0], "rb") as f:
                    result = library.set_group_picture(data.get("group"), f.read())
            elif action == "server":
                result = library.server(data.get("what"), data.get("server"), data.get("data"))
            elif action == "server-picture-pick":
                if not windows.NATIVE_PICK:
                    return self.send_json({"ok": False, "fallback": True})
                import folder_picker
                try:
                    paths = folder_picker.pick_files("Pick a picture for the server", [
                        ("Pictures", "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp"), ("All files", "*.*")])
                except OSError:
                    return self.send_json({"ok": False, "fallback": True})
                if not paths:
                    return self.send_json({"ok": True, "server": None})
                if os.path.getsize(paths[0]) > 30 * 1024 * 1024:
                    raise sfx.Error("That picture is too big.")
                with open(paths[0], "rb") as f:
                    result = library.set_server_picture(data.get("server"), f.read())
            elif action == "group-picture-remove":
                result = library.chat_group("picture", data.get("group"))
            elif action == "chat-typing":
                library.chat_typing(data.get("with"), data.get("stop"))
                result = {}
            elif action == "chat-live":
                result = library.chat_live(data.get("with"), data.get("seen"))
            elif action == "chat-react":
                library.chat_react(data.get("id"), data.get("emoji"), data.get("on"))
                result = {}
            elif action == "chat-delete":
                library.chat_delete(data.get("id"))
                result = {}
            elif action == "call":
                result = library.room(data.get("what"), data.get("room"), data.get("with"), data.get("to"),
                                      data.get("kind"), data.get("sdp"), data.get("after"))
            elif action == "call-ringing":  # someone is calling: the app blinks in the taskbar
                appwindow.flash()
                result = {}
            elif action == "feed":  # the Friends page
                result = feed_page(library.feed(data.get("days")), data.get("days"))
            elif action == "profile":
                result = {"profile": library.profile(data.get("username"))}
            elif action == "profile-save":
                result = {"profile": library.set_profile(data.get("profile"))}
            elif action == "banner-pick":
                if not windows.NATIVE_PICK:
                    return self.send_json({"ok": False, "fallback": True})
                import folder_picker
                try:
                    paths = folder_picker.pick_files("Pick a banner picture", [
                        ("Pictures", "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp"), ("All files", "*.*")])
                except OSError:
                    return self.send_json({"ok": False, "fallback": True})
                if not paths:
                    return self.send_json({"ok": True, "profile": None})
                if os.path.getsize(paths[0]) > 30 * 1024 * 1024:
                    raise sfx.Error("That picture is too big.")
                with open(paths[0], "rb") as f:
                    result = {"profile": library.set_banner(f.read())}
            elif action == "banner-remove":
                result = {"profile": library.remove_banner()}
            elif action == "live":  # friends who are live on YouTube or Twitch right now (stream alerts)
                import live
                channels = []
                for c in library.live_channels():
                    url = home.normalize(c.get("youtube"))
                    channels.append({**c, "youtube": url or "", "twitch": live.twitch_name(c.get("twitch")) or ""})
                result = live.live(channels)
            elif action == "profile-videos":  # someone's YouTube channel on their profile (looked at in the background)
                url = home.normalize(data.get("url"))
                found = home.channel(url, stats=False) if url else None
                info = (found or {}).get("info") or {}
                result = {"loading": bool(found and found["loading"]), "error": (found or {}).get("error") or "",
                          "name": info.get("name") or "", "avatar": info.get("avatar") or "",
                          "subscribers": info.get("subscribers"), "videos": (info.get("videos") or [])[:6]}
            elif action == "playlists":
                result = library.playlists()
            elif action == "playlist":
                result = library.playlist(data.get("what"), data.get("playlist"), data.get("name"), data.get("sound"),
                                          data.get("usernames"))
            elif action == "favorite":
                library.favorite(data.get("id"), data.get("on"))
                result = {}
            elif action == "edit":
                library.edit(data.get("id"), data.get("name"), data.get("category"), data.get("genre"))
                result = {"sounds": library.sounds()}
            elif action == "delete":  # into the Trash (30 days), or for good from the Trash's own page
                if data.get("forGood"):
                    library.delete(data.get("id"))
                else:
                    trash.put_shared("sound", data.get("id"))
                result = {}
            elif action == "download":
                path = library.download(str(data.get("url") or ""), data.get("name"), save_folder(data, "sfx"))
                result = {"path": path, "fileName": os.path.basename(path)}
            elif action == "show":
                path = str(data.get("path") or "")
                if os.path.normcase(path) in library.saved:
                    show_in_folder(path)
                result = {}
            elif action == "pick":
                if not windows.NATIVE_PICK:
                    return self.send_json({"ok": False, "fallback": True})
                import folder_picker
                try:
                    paths = folder_picker.pick_files("Pick a sound or video", sfx.UPLOAD_KINDS)
                except OSError:
                    return self.send_json({"ok": False, "fallback": True})
                result = {"file": library.add_path(paths[0]) if paths else None}
            elif action == "upload":
                trim = None
                try:
                    start, end = float(data.get("start")), float(data.get("end"))
                    item = library.find(data.get("id"))
                    if item and 0 <= start < end and not (start <= 0.05 and end >= item["seconds"] - 0.05):
                        trim = (start, min(end, item["seconds"] or end))
                except (TypeError, ValueError):
                    pass
                library.upload(data.get("id"), data.get("name"), data.get("category"), trim, data.get("genre"))
                result = {}
            elif action == "forget":
                library.forget(data.get("id"))
                result = {}
            elif action == "clear":
                library.clear_done()
                result = {}
            else:
                return self.send_error(404)
        except sfx.Error as e:
            return self.send_json({"ok": False, "error": str(e), "loggedOut": isinstance(e, sfx.LoggedOut)})
        except OSError:
            return self.send_json({"ok": False, "error": "Couldn't open that file."})
        if action == "list":
            pagecache.put("sounds", result["sounds"])
        elif action in ("login", "signup", "logout"):
            pagecache.forget()
            pagecache.put("account", result.get("account"))
        self.send_json({"ok": True, **result})

    def handle_boards(self, action, data):
        """The Boards tab. Every answer is {"ok": true, ...} or {"ok": false, "error": "..."}."""
        board_id = data.get("id")
        try:
            if action.startswith("team-"):  # team boards, shared through the accounts
                try:
                    if action == "team-delete" and not data.get("forGood"):  # into the Trash (30 days)
                        trash.put_shared("board", board_id)
                        result = {}
                    else:
                        result = boards.team(action[5:], data)
                except sfx.LoggedOut as e:
                    return self.send_json({"ok": False, "error": str(e), "loggedOut": True})
            elif action == "list":
                result = {"boards": boards.list_all()}
            elif action == "link":  # what a link on a card is called
                result = {"card": linkpreview.preview(data.get("url"))}
            elif action == "due":  # the Home widget: cards due soon
                result = {"cards": boards.due_cards()}
            elif action == "create":
                result = {"board": boards.create(data.get("board"))}
            elif action == "open":
                result = {"board": boards.open_(board_id)}
            elif action == "get":  # another board, to move a card or list there
                result = {"board": boards.get(board_id)}
            elif action == "save":
                result = {"updated": boards.save(board_id, data.get("board"))}
            elif action == "star":
                boards.star(board_id, data.get("starred"))
                result = {}
            elif action == "delete":  # into the Trash (30 days)
                if data.get("forGood"):
                    boards.delete(board_id)
                else:
                    trash.put_local("board", board_id, boards._title(boards.get(board_id).get("title")))
                result = {}
            else:
                return self.send_error(404)
        except sfx.LoggedOut as e:
            return self.send_json({"ok": False, "error": str(e), "loggedOut": True})
        except (boards.Error, sfx.Error) as e:
            return self.send_json({"ok": False, "error": str(e)})
        except OSError:
            return self.send_json({"ok": False, "error": "Couldn't save the board. Try again."})
        self.send_json({"ok": True, **result})

    def handle_projects(self, action, data):
        """(Beta) Projects: edit videos together. Every answer is {"ok": true, ...} or {"ok": false, "error": "..."}."""
        p = editprojects.projects
        pid = str(data.get("project") or "") or None
        try:
            if action == "list":
                result = p.list()
            elif action == "open":
                result = p.open(pid)
            elif action == "people":
                result = {"people": p.people()}
            elif action == "create":
                result = p.create(data)
            elif action == "edit":
                result = p.edit(pid, data)
            elif action == "invite":
                result = {"people": p.invite(pid, data.get("usernames"), data.get("role"))}
            elif action == "role":
                result = {"people": p.set_role(pid, data.get("username"), data.get("role"))}
            elif action == "remove":
                result = {"people": p.remove(pid, data.get("username"))}
            elif action == "leave":
                p.leave(pid)
                result = {}
            elif action == "answer":
                p.answer(pid, data.get("join"))
                result = {}
            elif action == "delete":
                p.delete(pid)
                result = {}
            elif action in ("note", "note_done", "note_delete", "ask_turn", "shot_add", "shot_edit", "shot_done", "shot_delete"):
                keep = {"note": ("cut", "at", "body", "drawing"), "note_done": ("id", "done"), "note_delete": ("id",),
                        "ask_turn": (), "shot_add": ("title", "about", "who"),
                        "shot_edit": ("id", "title", "about", "who"), "shot_done": ("id", "done"), "shot_delete": ("id",)}[action]
                if action == "shot_edit":
                    keep = tuple(k for k in keep if k in data)
                p.simple(pid, action, {k: data.get(k) for k in keep})
                result = {}
            elif action == "delete-file":
                p.delete_file(pid, data.get("id"))
                result = {}
            elif action == "delete-cut":
                p.delete_cut(pid, data.get("id"))
                result = {}
            elif action == "add-sound":
                p.add_sound(pid, data.get("sound") or {})
                result = {}
            elif action == "pick-footage":  # choose footage to upload (Windows' Open window)
                if not windows.NATIVE_PICK:
                    return self.send_json({"ok": False, "fallback": True})
                import folder_picker
                try:
                    paths = folder_picker.pick_files("Pick the footage to add", editprojects.PICK_FOOTAGE)
                except OSError:
                    return self.send_json({"ok": False, "fallback": True})
                if paths:
                    p.add_paths(pid, data.get("folder"), paths, shot=data.get("shot"))
                result = {"added": len(paths)}
            elif action == "pick-file":  # the timeline or the video for a new cut
                if not windows.NATIVE_PICK:
                    return self.send_json({"ok": False, "error": "Picking files only works on Windows."})
                import folder_picker
                video = data.get("kind") == "video"
                paths = folder_picker.pick_files("Pick the video of this cut" if video else "Pick the timeline you exported from Resolve",
                                                 editprojects.PICK_VIDEO if video else editprojects.PICK_TIMELINE)
                path = paths[0] if paths else ""
                if path:
                    pj_picked.add(os.path.normcase(os.path.abspath(path)))
                result = {"path": path, "name": os.path.basename(path)}
            elif action == "upload-cut":
                timeline, video = str(data.get("timeline") or ""), str(data.get("video") or "")
                for path in filter(None, (timeline, video)):  # (only files picked in the Open window)
                    if os.path.normcase(os.path.abspath(path)) not in pj_picked:
                        return self.send_json({"ok": False, "error": "Pick the file again."})
                result = {"job": p.upload_cut(pid, timeline, video, data.get("note"))}
            elif action == "get-all":
                result = {"job": p.get_all(pid)}
            elif action == "edit-start":
                result = p.start_editing(pid, str(data.get("cut") or "") or None, data.get("markers") is not False, bool(data.get("force")))
            elif action == "edit-stop":
                p.stop_editing(pid)
                result = {}
            elif action == "jobs":
                result = p.snapshot()
            elif action == "cancel":
                p.cancel(str(data.get("id") or ""))
                result = p.snapshot()
            elif action == "clear":
                p.clear_done()
                result = p.snapshot()
            # ---- (2.41.0) PC to PC: the page sends and gets the files (projects.js), this PC keeps them (projectsync.py)
            elif action == "net-sync":
                result = projectsync.sync.sync(str(data.get("me") or ""))
            elif action == "net-check":
                result = editprojects._rpc("check", data={"after": int(data.get("after") or 0)})
            elif action == "net-signal":
                editprojects._rpc("signal", pid, {k: str(data.get(k) or "") for k in ("to", "transfer", "kind", "sdp")})
                result = {}
            elif action == "net-can-send":
                result = projectsync.sync.can_send(pid, str(data.get("id") or ""))
            elif action == "net-start":
                result = projectsync.sync.start(str(data.get("id") or ""))
            elif action == "net-options":
                result = {"options": projectsync.set_options(data.get("options") or {}) if data.get("options") else projectsync.options()}
            elif action == "show":  # a file or folder inside a project's folder on this PC
                path = os.path.abspath(str(data.get("path") or ""))
                root = os.path.abspath(editprojects.base_folder())
                known = [os.path.abspath(v) for v in (settings.load().get("projects_dirs") or {}).values() if isinstance(v, str)]
                inside = any(os.path.normcase(path) == os.path.normcase(r) or os.path.normcase(path).startswith(os.path.normcase(r) + os.sep)
                             for r in [root, *known])
                if inside and os.path.isdir(path):
                    open_folder(path)
                elif inside and os.path.isfile(path):
                    show_in_folder(path)
                result = {}
            else:
                return self.send_error(404)
        except sfx.LoggedOut as e:
            return self.send_json({"ok": False, "error": str(e), "loggedOut": True})
        except (editprojects.Error, sfx.Error, projectsync.Error) as e:
            return self.send_json({"ok": False, "error": str(e)})
        except OSError:
            return self.send_json({"ok": False, "error": "Couldn't open that file or folder."})
        self.send_json({"ok": True, **result})

    def handle_games(self, action, data):
        """The Games tab. Every answer is {"ok": true, ...} or {"ok": false, "error": "..."}."""
        g = games.games
        game_id = str(data.get("game") or "") or None
        try:
            if action == "list":
                result = g.list()
            elif action == "add":
                result = g.add(data.get("text"), data.get("note"))
            elif action == "refresh":
                result = {"game": g.refresh(game_id)}
            elif action == "youtube":
                result = {"game": g.youtube(game_id, data.get("name"))}
            elif action == "vote":
                result = {"game": g.vote(game_id, data.get("on"))}
            elif action == "status":
                result = {"game": g.set_status(game_id, data.get("status"), data.get("video"))}
            elif action == "note":
                result = {"game": g.set_note(game_id, data.get("note"))}
            elif action == "delete":
                g.delete(game_id)
                result = {}
            elif action == "comments":
                result = {"comments": g.comments(game_id)}
            elif action == "comment":
                result = {"comments": g.comment(game_id, data.get("text"))}
            elif action == "delete-comment":
                result = {"comments": g.delete_comment(game_id, data.get("comment"))}
            elif action == "open":  # the game's Steam page, or the video made of it
                url = str(data.get("url") or "")
                if data.get("app"):
                    url = games.store_url(data["app"])
                if re.fullmatch(r"https?://[^\s]+", url, re.I):
                    webbrowser.open(url)
                result = {}
            else:
                return self.send_error(404)
        except sfx.LoggedOut as e:
            return self.send_json({"ok": False, "error": str(e), "loggedOut": True})
        except (games.Error, sfx.Error) as e:
            return self.send_json({"ok": False, "error": str(e)})
        except (TypeError, ValueError):
            return self.send_json({"ok": False, "error": "Something about that wasn't right. Try again."})
        self.send_json({"ok": True, **result})

    def handle_snip(self, action, data):
        """(3.13.0) Screenshots: the cover over your screens (ui/snip-cover.js), the editor (ui/snip-edit.js)
        and Settings > Screenshots (ui/snip-set.js). See snip.py."""
        try:
            if action == "info":  # the cover: how big the picture is and where the windows are on it
                accent = state.accent
                result = {**snip.frozen_info(), "accent": accent if accent.startswith("#") else CLIP_ACCENTS.get(accent, "#f1f1ee")}
            elif action == "ready":  # the cover has the new picture: show it
                appwindow.snip_reveal()
                result = {}
            elif action == "cut":
                result = snip.cut(data.get("x"), data.get("y"), data.get("w"), data.get("h"))
            elif action == "cancel":
                snip.cancel()
                result = {}
            elif action == "now":  # (the button in Settings: same as pressing the key)
                result = {"started": snip.start(appwindow.own_windows())}
            elif action == "last":
                accent = state.accent
                result = {"last": {**snip.last(), "accent": accent if accent.startswith("#") else CLIP_ACCENTS.get(accent, "#f1f1ee"),
                                   "theme": state.theme}}
            elif action == "popup-hide":
                appwindow.snip_popup(None, None, None, False)
                result = {}
            elif action == "delete":  # the saved file goes; the picture stays copied
                snip.delete()
                result = {"last": snip.last()}
            elif action == "edit-last":  # the pop-up in the corner was clicked
                appwindow.snip_popup(None, None, None, False)
                result = {"edit": bool(snip.last_png() and snip.editor and snip.editor())}
            elif action == "editor-close":
                appwindow.snip_editor_close()
                result = {}
            elif action == "prefs":
                result = {"prefs": snip.set_prefs(data) if data else snip.prefs()}
            elif action == "pick-folder":
                picked = pick_folder(snip.folder(), "Where should your screenshots go?")
                result = {"prefs": snip.set_prefs({"folder": picked}) if picked else snip.prefs()}
            elif action == "open-folder":
                where = snip.folder()
                os.makedirs(where, exist_ok=True)
                open_folder(where)
                result = {}
            elif action == "show-file":
                path = snip.last()["path"]
                if path:
                    show_in_folder(path)
                result = {}
            else:
                return self.send_json({"ok": False, "error": "Unknown action."})
        except snip.Error as e:
            return self.send_json({"ok": False, "error": str(e)})
        except (TypeError, ValueError):
            return self.send_json({"ok": False, "error": "Something about that wasn't right. Try again."})
        self.send_json({"ok": True, **result})

    def handle_modpacks(self, action, data):
        """(3.15.0) Servers/Mods > Mods: shared Thunderstore mod packs, see modpacks.py and ui/mods.js."""
        try:
            if action == "folder":
                result = modpacks.do(action, data)
                show_in_folder(result["folder"])
            else:
                result = modpacks.do(action, data)
        except (gameservers.Error, sfx.Error) as e:
            return self.send_json({"ok": False, "error": str(e)})
        self.send_json({"ok": True, **result})

    def handle_storage(self, action, data):
        """(3.17.0) The Storage page (ui/storage.js): your server PC as a storage server, see storage.py. Owner only."""
        if not storage.is_owner():
            return self.send_json({"ok": False, "error": "owner_only"})
        try:
            if action == "status":
                ts = storage.tailscale(bool(data.get("fresh")))
                found = storage.servers(bool(data.get("fresh")))
                result = {"tailscale": {k: v for k, v in ts.items() if k != "peers"}, "server": storage.SERVER.status(),
                          "servers": found, "transfers": storage.TRANSFERS.list(), "test": storage.TEST,
                          "app": {"windows": windows.IS_WINDOWS, "installed": vaultserver.installed(), "ready": vaultserver.ready()}, "canWake": not found and bool(storage._load().get("wakeMac"))}
            elif action == "server-off":
                result = {"server": storage.SERVER.turn_off()}
            elif action == "info":
                result = storage.remember_info(storage.call("GET", "/s/info"))
            elif action == "pc":  # (3.17.0) the server PC's own settings, and the alerts this PC shows about it
                result = {**storage.call("GET", "/s/pc"), "alerts": storage.alerts_get()}
            elif action == "here":  # the server PC's own Storage screen (this PC is the server)
                result = storage.here(str(data.get("here") or ""), data)
            elif action == "alerts":
                result = {"alerts": storage.alerts_set(data.get("alerts") or {})}
            elif action == "wake":  # Wake-on-LAN, over your home network
                result = {"sent": storage.wake()}
            elif action == "list":
                result = storage.call("GET", "/s/list", {"p": str(data.get("p") or "")})
            elif action == "do":
                result = storage.call("POST", "/s/do", body={k: data.get(k) for k in ("what", "p", "name", "how", "pc", "on", "allow", "key")})
            elif action == "upload":
                import folder_picker
                paths = folder_picker.pick_files("Pick files to put on your storage", [("All files", "*.*")])
                storage.TRANSFERS.upload_files(str(data.get("p") or ""), paths)
                result = {"count": len(paths)}
            elif action == "download":
                if data.get("dir"):  # (3.23.0) a whole folder
                    storage.TRANSFERS.download_folder(str(data.get("p") or ""), storage.downloads_folder())
                else:
                    storage.TRANSFERS.download(str(data.get("p") or ""), int(data.get("size") or 0), storage.downloads_folder())
                result = {}
            elif action == "transfers":
                result = {"transfers": storage.TRANSFERS.list()}
            elif action == "cancel":
                storage.TRANSFERS.cancel(int(data.get("id") or 0))
                result = {}
            elif action == "clear":
                storage.TRANSFERS.clear()
                result = {}
            elif action == "show":
                job = next((j for j in storage.TRANSFERS.list() if j["id"] == int(data.get("id") or 0) and j["path"]), None)
                if job and os.path.isfile(job["path"]):
                    show_in_folder(job["path"])
                result = {}
            elif action == "get-tailscale":
                webbrowser.open("https://tailscale.com/download/windows")
                result = {}
            # ---- (3.23.0) through your account (stlink.py, ui/stlink.js and ui/remote-host.js)
            elif action == "link":  # the page: the connection to the server PC is up, or dropped
                result = stlink.DOOR.state(bool(data.get("up")), data.get("name"), data.get("device"))
            elif action == "link-next":
                result = stlink.DOOR.next(min(20, max(0, float(data.get("wait") or 15))))
            elif action == "link-doors":  # (3.24.1)
                result = {"ports": side_doors()}
            elif action == "link-head":
                stlink.DOOR.answer_head(data.get("id"), data.get("s"), data.get("h"))
                result = {}
            elif action == "link-end":
                stlink.DOOR.answer_end(data.get("id"), data.get("err") or "")
                result = {}
            elif action == "links":
                result = storage.call("GET", "/s/links")
            elif action == "link-open":  # (the server PC) a request came across from a PC allowed in
                if not storage.SERVER.settings()["on"] or not remote.allowed(str(data.get("pc") or ""), "storage"):
                    return self.send_json({"ok": False, "error": "not_allowed"})
                remote.st_seen(str(data.get("pc") or ""))
                stlink.OUT.open(data.get("key"), data.get("m"), data.get("p"), data.get("h"), data.get("n"),
                                data.get("via"), storage.SERVER.port())
                result = {}
            elif action == "link-close":
                if data.get("key"):
                    stlink.OUT.close(data.get("key"))
                if data.get("prefix"):
                    stlink.OUT.close_all(data.get("prefix"))
                result = {}
            else:
                return self.send_json({"ok": False, "error": "no"})
        except storage.Error as e:
            return self.send_json({"ok": False, "error": str(e)})
        except (stlink.Gone, OSError, http.client.HTTPException, ValueError, TypeError):
            return self.send_json({"ok": False, "error": "gone"})
        if result.get("ok") is False:
            return self.send_json(result)
        self.send_json({"ok": True, **{k: v for k, v in result.items() if k != "ok"}})

    def handle_servers(self, action, data):
        """(3.14.0) The Servers page (ui/gameservers.js): your own Minecraft servers, see gameservers.py and ui/gameservers.js."""
        try:
            sid = data.get("id")
            if action == "list":  # this PC's: the ones in VaultServer, and any that haven't moved over from VaultHub yet
                mine = gslocal.do("list", {}) if gameservers.has_servers() else {"servers": [], "lan": gameservers.lan_ip()}
                here = {"windows": windows.IS_WINDOWS, "installed": vaultserver.installed(), "ready": vaultserver.ready(),
                        "left": len(mine["servers"])}
                for s in mine["servers"]:
                    s["inHub"] = True
                if here["ready"]:
                    try:
                        mine["servers"] = vaultserver.call("/api/gs-list").get("servers", []) + mine["servers"]
                    except vaultserver.Error:  # (closed a moment ago)
                        here["ready"] = False
                result = {**mine, "app": here}
            elif action == "steam-join":  # (3.18.6) ARK: open Steam's server list (Favorites); +connect invites fail over playit
                if windows.NATIVE_PICK:
                    windows.open_path("steam://open/servers")
                result = {}
            elif action == "old-list":  # (3.17.0) servers on your server PC (Storage), run from here
                if not storage.is_owner():
                    result = {"servers": [], "here": False}
                else:
                    try:
                        # (the server PC can be this one: its servers are in the list already)
                        result = {"servers": [], "here": False} if storage.on_this_pc() else {**storage.gs("list", timeout=8), "here": True}
                    except storage.Error:
                        result = {"servers": [], "here": False}
            elif action == "old":
                if not storage.is_owner():
                    raise gameservers.Error("Only the owner can run servers on the server PC.")
                what = str(data.get("action") or "")
                sent = dict(data.get("data") or {})
                if what == "playit-setup":  # (3.20.1) the server PC runs playit itself; you approve it from here
                    sent["quiet"] = True
                try:
                    result = storage.gs(what, sent)
                    url = ((result or {}).get("playit") or {}).get("claimUrl") or ""
                    if what == "playit-setup" and url.startswith("https://playit.gg/claim/"):
                        webbrowser.open(url)
                except storage.Error as e:
                    raise gameservers.Error("Your server PC didn't answer. Is it on, with VaultServer open?" if str(e) == "offline" else str(e)) from None
            elif action == "old-move":  # move one of this PC's servers to the server PC
                if not storage.is_owner():
                    raise gameservers.Error("Only the owner can do that.")
                try:
                    result = {"move": storage.gs_move(str(sid or ""))}
                except storage.Error as e:
                    raise gameservers.Error("Your server PC didn't answer. Is it on, with VaultServer open?" if str(e) == "offline" else str(e)) from None
            elif action == "old-move-status":
                result = {"move": storage.MOVES.get(str(sid or ""))}
            elif action == "remote-list":  # servers your friends made you a manager of
                result = {"servers": gsshare.remote_list()}
            elif action == "remote-get":
                result = {"server": gsshare.remote_get(str(sid or ""), float(data.get("since") or 0))}
            elif action == "remote-do":
                result = gsshare.remote_do(str(sid or ""), str(data.get("action") or ""), data.get("data") or {})
            elif action == "remote-leave":
                gsshare.remote_leave(str(sid or ""))
                result = {}
            elif action == "create" or (action != "versions" and not self.gs_in_vaulthub(sid) and (sid or vaultserver.ready())):
                # In VaultServer (a new one always is).
                if not vaultserver.ready():
                    raise gameservers.Error(vaultserver.AWAY if vaultserver.installed() else vaultserver.NEED)
                return self.send_json(vaultserver.call("/api/gs-" + action, data, timeout=180))
            else:
                result = gslocal.do(action, data)
                if result is None:
                    return self.send_json({"ok": False, "error": "Unknown action."})
        except (gameservers.Error, sfx.Error, vaultserver.Error) as e:
            return self.send_json({"ok": False, "error": str(e)})
        except (TypeError, ValueError):
            return self.send_json({"ok": False, "error": "Something about that wasn't right. Try again."})
        self.send_json({"ok": True, **result})

    @staticmethod
    def gs_in_vaulthub(sid):
        """A game server made in VaultHub before VaultServer, that hasn't moved over yet: it still runs here."""
        return gameservers.has_servers() and str(sid or "") in gameservers.servers().servers

    def handle_vaultserver(self, action):
        """The Apps page's VaultServer card (ui/apps.js), and VaultServer itself taking over from VaultHub ("release")."""
        try:
            if action == "install":
                vaultserver.install()
            elif action == "open":
                vaultserver.open_app()
            elif action == "release":  # (VaultServer, handover.py) stop being a server here, so it can take everything over
                storage.SERVER.turn_off()
                was = gameservers.release()
                threading.Thread(target=start_remote_engine, daemon=True).start()
                return self.send_json({"ok": True, "running": was})
            elif action != "status":
                return self.send_json({"ok": False, "error": "Unknown action."})
        except vaultserver.Error as e:
            return self.send_json({"ok": False, "error": str(e)})
        self.send_json({"ok": True, **vaultserver.status()})

    def add_asset3d(self, length):
        name = os.path.basename(urllib.parse.unquote(self.headers.get("X-File-Name") or "file"))
        folder = urllib.parse.unquote(self.headers.get("X-Folder") or "")
        if length > assets3d.MAX_BYTES:
            return self.send_json({"ok": False, "error": "That file is too big."})
        os.makedirs(assets3d.CACHE, exist_ok=True)
        tmp = os.path.join(assets3d.CACHE, "drop-" + secrets.token_hex(8))
        try:
            left = length
            with open(tmp, "wb") as f:
                while left > 0 and (chunk := self.rfile.read(min(1024 * 1024, left))):
                    f.write(chunk)
                    left -= len(chunk)
            self.send_json({"ok": True, "id": assets3d.add_own(tmp, name, folder)})
        except assets3d.Error as e:
            self.send_json({"ok": False, "error": str(e)})
        finally:
            try:
                os.remove(tmp)
            except OSError:
                pass

    def handle_assets3d(self, action, data):
        """(4.2) The 3D assets page (ui/assets3d.js), see assets3d.py."""
        uid = data.get("id")
        try:
            if action == "search":
                result = assets3d.search(data.get("src"), data.get("kind"), data.get("query"), data.get("page") or 1, data.get("chip") or "")
            elif action == "look":
                result = assets3d.look(data.get("key"))
            elif action == "get":
                result = assets3d.get(data.get("key"), data.get("size"), data.get("folder"))
            elif action == "jobs":
                result = {"jobs": assets3d.jobs()}
            elif action == "job-forget":
                assets3d.forget_job(data.get("key"))
                result = {}
            elif action == "library":
                result = assets3d.library()
            elif action == "new-folder":
                result = {"folder": assets3d.new_folder(data.get("name"))}
            elif action == "move":
                assets3d.move(uid, data.get("folder"))
                result = {}
            elif action == "remove":
                assets3d.remove(uid)
                result = {}
            elif action == "thumb":
                png = drag_image(data)
                if png:
                    assets3d.set_thumb(uid, png)
                result = {}
            elif action == "show":  # in File Explorer: one of them, or a project's folder
                if uid:
                    show_in_folder(assets3d.main_path(uid))
                else:
                    folder = data.get("folder")
                    path = os.path.join(assets3d.root(), folder) if folder in [*assets3d.folders(), assets3d.LOOSE] else assets3d.root()
                    open_folder(path)
                result = {}
            elif action == "pick":  # your own files, also what you got from Fab or CGTrader
                if not windows.NATIVE_PICK:
                    return self.send_json({"ok": False, "fallback": True})
                import folder_picker
                kinds = [("3D models and skies", ";".join("*" + e for e in assets3d.OWN))]
                try:
                    paths = folder_picker.pick_files("Pick files to add to My library", kinds)
                except OSError:
                    return self.send_json({"ok": False, "fallback": True})
                result = {"ids": [assets3d.add_own(p, p, data.get("folder")) for p in paths[:50]]}
            elif action == "key":
                assets3d.set_key(data.get("src"), data.get("key"))
                result = {}
            elif action == "web":  # a page on one of the sites, in the browser
                url = str(data.get("url") or "")
                if re.match(r"^https://((www\.)?(sketchfab|thingiverse|cgtrader|polyhaven|fab)\.com|creativecommons\.org)/", url):
                    webbrowser.open(url)
                result = {}
            else:
                return self.send_error(404)
        except assets3d.Error as e:
            return self.send_json({"ok": False, "error": str(e), "need": e.need})
        self.send_json({"ok": True, **result})

    def handle_clips(self, action, data):
        """(3.4.0) The Clips page (ui/clips.js) and its "Clipped!" pop-up (ui/clip-popup.js), see replays.py."""
        cid = str(data.get("id") or "")
        try:
            if action == "list":
                result = {"clips": replays.clips(), "prefs": replays.prefs()}
            elif action == "obs":
                result = replays.obs_state()
            elif action == "status":  # (3.5.0) VaultHub's own recorder, or OBS
                result = replays.status()
            elif action == "mics":
                import cliprec
                result = {"mics": cliprec.mics()}
            elif action == "turn-on":
                result = replays.turn_on()
            elif action == "now":  # the key (or the button): saving takes a moment, the pop-up shows how it went
                threading.Thread(target=replays.clip_now, daemon=True).start()
                result = {}
            elif action == "last":
                accent = state.accent
                result = {"last": {**replays.last(), "accent": accent if accent.startswith("#") else CLIP_ACCENTS.get(accent, "#f1f1ee")}}
            elif action == "popup-hide":
                appwindow.clip_popup(None, None, None, False)
                result = {}
            elif action == "prefs":
                if "key" in data:  # (the key itself is one of the window's hotkeys, sent by the page)
                    k = data.get("key") or {}
                    settings.save(clips_key={"vk": int(k.get("vk") or 0), "mods": int(k.get("mods") or 0)})
                result = {"prefs": replays.set_prefs(data)}
            elif action == "pick-folder":
                picked = pick_folder(replays.folder(), "Where should your clips go?")
                result = {"prefs": replays.set_prefs({"folder": picked}) if picked else replays.prefs()}
            elif action == "open-folder":
                where = replays.folder()
                os.makedirs(where, exist_ok=True)
                open_folder(where)
                result = {}
            elif action == "show":
                path = replays.path_of(cid)
                if path:
                    show_in_folder(path)
                result = {}
            elif action == "rename":
                replays.rename(cid, data.get("name"))
                result = {}
            elif action == "fav":
                replays.set_fav(cid, data.get("on"))
                result = {}
            elif action == "delete":
                replays.delete(cid)
                result = {}
            elif action == "trim":  # (3.25) keep only a part of a clip
                v = data.get("vertical")
                result = replays.trim(cid, data.get("start") or 0, data.get("end") or 0, bool(data.get("replace")),
                                      v if isinstance(v, dict) else None)
            else:
                return self.send_error(404)
        except (replays.Error, OSError, ValueError, TypeError) as e:
            return self.send_json({"ok": False, "error": str(e)})
        self.send_json({"ok": True, **result})

    def handle_povs(self, action, data):
        """The POVs tab. Every answer is {"ok": true, ...} or {"ok": false, "error": "..."}."""
        p = povs.povs
        item = str(data.get("id") or "") or None
        try:
            if action == "list":
                result = p.list()
            elif action == "delete-session":
                p.delete_session(item)
                result = {}
            elif action == "pick":  # choose the video for "New video" (Windows' Open window); saved with "new-video"
                path = ""
                if os.environ.get("VAULTHUB_TEST_PICK"):  # (tests: no Windows window to pick in)
                    path = str(data.get("path") or "")
                elif windows.NATIVE_PICK:
                    import folder_picker
                    try:
                        paths = folder_picker.pick_files("Pick your video", povs.PICK_KINDS)
                    except OSError:
                        paths = []
                    path = paths[0] if paths else ""
                if not path or not os.path.isfile(path):
                    return self.send_json({"ok": False, "cancelled": True})
                result = p.picked(path)
            elif action == "new-video":
                result = {"file": p.new_video(data.get("name"), data.get("path"), data.get("hours"))}
            elif action in ("add", "relink"):  # pick your recording (Windows' Open window)
                path = ""
                if os.environ.get("VAULTHUB_TEST_PICK"):  # (tests: no Windows window to pick in)
                    path = str(data.get("path") or "")
                elif windows.NATIVE_PICK:
                    import folder_picker
                    try:
                        paths = folder_picker.pick_files("Pick your recording", povs.PICK_KINDS)
                    except OSError:
                        paths = []
                    path = paths[0] if paths else ""
                if not path:
                    return self.send_json({"ok": False, "cancelled": True})
                if action == "add":
                    result = {"file": p.add(item, path, data.get("hours"))}
                else:
                    p.relink(item, path, data.get("size"))
                    result = {}
            elif action == "timer":
                result = {"file": p.timer(item, data.get("hours"))}
            elif action == "remove":
                p.remove(item)
                result = {}
            elif action == "check":
                result = p.check(data.get("after"), bool(data.get("busy")))
            elif action == "signal":
                p.signal(item, data.get("to"), data.get("transfer"), data.get("kind"), data.get("sdp"))
                result = {}
            elif action == "can-send":
                result = p.can_send(item)
            elif action == "start":
                result = p.start(item, save_folder(data, "footage") if data.get("folder") else "",
                                 data.get("name"), data.get("size"), data.get("session"), data.get("by"))
            elif action == "cancel":
                p.cancel(item, bool(data.get("delete")))
                result = {}
            elif action == "show":
                path = p.path_of(item)
                if path and os.path.isfile(path):
                    show_in_folder(path)
                elif path and os.path.isdir(path):
                    open_folder(path)
                result = {}
            elif action == "awake":
                p.keep_awake(bool(data.get("on")))
                result = {}
            else:
                return self.send_error(404)
        except sfx.LoggedOut as e:
            return self.send_json({"ok": False, "error": str(e), "loggedOut": True})
        except (povs.Error, sfx.Error) as e:
            return self.send_json({"ok": False, "error": str(e)})
        except OSError:
            return self.send_json({"ok": False, "error": "Couldn't open that file or folder."})
        except (TypeError, ValueError):
            return self.send_json({"ok": False, "error": "Something about that wasn't right. Try again."})
        self.send_json({"ok": True, **result})

    def send_remote_sound(self):
        """(3.0) Streams this PC's own sound to the hidden sender page while someone controls this PC."""
        import loopback
        live = lambda: bool(remote._state["session"]) and not remote._state["stop"]  # noqa: E731
        if not live():
            return self.send_json({"ok": False, "error": "no session"})
        sound = loopback.capture(live)
        try:
            info, _ = next(sound)
        except (loopback.Error, OSError, StopIteration) as e:
            return self.send_json({"ok": False, "error": str(e) or "no sound"})
        try:
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Sound", json.dumps(info))
            self.end_headers()
            for _, chunk in sound:
                self.wfile.write(chunk)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, loopback.Error, OSError):
            pass  # the page stopped listening, or the session ended
        finally:
            sound.close()
        self.close_connection = True

    def send_mv_screen(self):
        if os.name != "nt" or not myvault.is_open():
            return self.send_error(404)
        try:
            import io
            from PIL import ImageGrab
            img = ImageGrab.grab(all_screens=True)
            out = io.BytesIO()
            img.save(out, "PNG", compress_level=1)
        except Exception:  # noqa: BLE001
            return self.send_error(404)
        self.send_body(out.getvalue(), "image/png")

    def handle_myvault(self, action, data):
        """(3.2.0) MyVault: the page (ui/myvault.js) and the login pop-up (ui/myvault-bubble.js)."""
        mv = myvault
        try:
            if action == "state":
                mv.check_timeout()
                mv.sync_if_old()
                result = mv.state()
            elif action == "setup":
                result = mv.setup(data.get("pin"))
            elif action == "unlock":
                result = mv.unlock(data.get("pin"))
            elif action == "lock":
                mv.lock()
                result = mv.state()
            elif action == "touch":
                mv.touch()
                result = {}
            elif action == "items":
                result = {"items": mv.items(), "codes": mv.codes(), "folders": mv.folders(), "rev": mv._s["rev"]}
            elif action == "codes":
                result = {"codes": mv.codes()}
            elif action == "get":
                result = {"item": mv.get(str(data.get("id") or ""))}
            elif action == "save":
                result = {"item": mv.save(data.get("item"))}
            elif action == "delete":
                mv.delete(str(data.get("id") or ""))
                result = {}
            elif action == "reveal":
                result = {"value": mv.reveal(str(data.get("id") or ""), str(data.get("field") or "password"))}
            elif action == "copy":
                result = mv.copy(str(data.get("id") or ""), str(data.get("field") or "password"))
            elif action == "health":
                result = mv.health()
            elif action == "otp-parse":
                result = {"otp": mv.parse_otp(data.get("text"))}
            elif action == "import-read":
                found = mv.parse_migration(data.get("link"))
                found["codes"] = mv.match_codes(found["codes"])
                result = found
            elif action == "import-add":
                result = {"added": mv.add_codes(data.get("codes"))}
            elif action == "prefs":
                result = {"prefs": mv.set_prefs(data.get("prefs"))}
            elif action == "change-pin":
                result = mv.change_pin(data.get("old"), data.get("new"))
            elif action == "reset":
                result = mv.reset()
            elif action == "backup":
                folder = pick_folder(os.path.expanduser("~"), "Where should the MyVault backup go?")
                if not folder:
                    return self.send_json({"ok": False, "cancelled": True})
                result = {"path": mv.backup(folder, data.get("password"))}
            elif action == "restore":
                path = ""
                if windows.NATIVE_PICK:
                    import folder_picker
                    picked = folder_picker.pick_files("Pick your MyVault backup", [("MyVault backup", "*.vhvault"), ("All files", "*.*")])
                    path = picked[0] if picked else ""
                if not path:
                    return self.send_json({"ok": False, "cancelled": True})
                result = mv.restore(path, data.get("password"), data.get("pin"))
            elif action == "offer":  # the login pop-up asks what to show
                result = mv.offer()
            elif action == "fill":
                result = mv.fill(str(data.get("id") or ""), str(data.get("what") or "login"))
            elif action == "dismiss":
                mv.offer_dismiss(bool(data.get("never")))
                result = {}
            elif action == "bubble-size":
                if mv._w.get("offer") and appwindow.is_bubble(appwindow._bubble.hwnd if appwindow._bubble else 0):
                    appwindow.bubble(None, None, None, True, height=data.get("height"))
                result = {}
            elif action == "camera-app":  # (3.2.3) the Windows Camera app instead of the webcam view
                result = mv.camera_open()
            elif action == "camera-photo":
                result = mv.camera_photo()
            # (3.3.0) Bitwarden, folders, favorites, moving the old MyVault over
            elif action == "bw-connect":
                result = mv.connect(data.get("email"), data.get("password"), str(data.get("server") or "us"), data.get("custom"))
            elif action == "bw-more":
                result = mv.connect_more(str(data.get("what") or ""), data.get("code"), data.get("method"),
                                         data.get("clientId"), data.get("clientSecret"))
            elif action == "bw-job":
                result = mv.job()
            elif action == "bw-cancel":
                result = mv.connect_cancel()
            elif action == "bw-unlock":
                result = mv.unlock_master(data.get("password"))
            elif action == "bw-pin-unlock":
                result = mv.unlock_pin(data.get("pin"))
            elif action == "bw-pin":
                result = mv.pin_off() if data.get("off") else mv.pin_set(data.get("pin"))
            elif action == "bw-sync":
                result = mv.sync()
            elif action == "bw-signout":
                result = mv.sign_out()
            elif action == "move-preview":
                result = mv.move_preview(data.get("pin"))
            elif action == "old-delete":
                result = mv.old_delete()
            elif action == "move":
                result = mv.move_to_bw(data.get("pin"))
            elif action == "folder-save":
                result = {"folder": mv.folder_save(str(data.get("id") or ""), data.get("name"))}
            elif action == "folder-delete":
                mv.folder_delete(str(data.get("id") or ""))
                result = {}
            elif action == "fav":
                result = {"item": mv.set_fav(str(data.get("id") or ""), data.get("on"))}
            elif action == "set-folder":
                result = {"item": mv.set_folder(str(data.get("id") or ""), str(data.get("folder") or ""))}
            elif action == "open-link":  # Bitwarden's sign-up and API key pages (only those)
                url = str(data.get("url") or "")
                if re.fullmatch(r"https://(vault\.bitwarden\.(com|eu)|bitwarden\.com)/[\w#/?=&.-]*", url) or (
                        url.startswith(str(settings.load().get("bw_server") or "~") + "/#/")):
                    webbrowser.open(url)
                result = {}
            elif action == "open-app":  # the pop-up's "Open MyVault"
                show_window()
                result = {}
            else:
                return self.send_error(404)
        except (myvault.Error, myvault.bitwarden.Error) as e:
            return self.send_json({"ok": False, "error": str(e)})
        except OSError:
            return self.send_json({"ok": False, "error": "Couldn't do that. Try again."})
        self.send_json({"ok": True, **result})

    def remote_help(self, what, data):
        """(4.0) Remote: help a friend (see lelons_remote_help in setup.sql and ui/remotehelp.js)."""
        token = sfx.library._token()
        hid = str(data.get("id") or "")[:40]
        if what == "friends":  # who is online now (the people list the app already keeps)
            people = (sfx.presence.get() or {}).get("people") or []
            return {"friends": [{"username": p.get("username"), "avatarUrl": p.get("avatarUrl") or ""}
                                for p in people if p.get("username")]}
        if what == "check":
            result = sfx._rpc("lelons_remote_help", token=token, what="check") or {}
            asks = [a for a in result.get("asks") or [] if a.get("status") == "asked"]
            seen = REMOTE_HELP_SEEN
            if any(a.get("id") not in seen for a in asks):
                seen.update(a.get("id") for a in asks)
                show_window()  # a friend wants to help: bring the app up so you see it
            h = remote.help_now()
            if h and not any(a.get("id") == h["id"] for a in result.get("asks") or []) and result.get("ok"):
                remote.help_drop()  # they stopped, or it ran out
                threading.Thread(target=start_remote_engine, daemon=True).start()
            for a in result.get("asks") or []:
                a["avatarUrl"] = sfx.public_url(a["avatar"]) if a.get("avatar") else ""
            return {**result, "here": remote.help_public()}
        if what == "ask":
            return sfx._rpc("lelons_remote_help", token=token, what="ask",
                            data={"friend": str(data.get("friend") or "")[:40], "key": str(data.get("key") or "")[:400],
                                  "pc": remote.info()["name"], "control": bool(data.get("control"))}) or {}
        if what == "answer":
            yes = bool(data.get("yes"))
            key = str(data.get("key") or "")[:400]
            result = sfx._rpc("lelons_remote_help", token=token, what="answer",
                              data={"id": hid, "yes": yes, "control": bool(data.get("control")), "key": key}) or {}
            if yes and result.get("ok"):
                remote.help_allow(hid, data.get("peer"), str(data.get("helperKey") or ""), bool(data.get("control")))
                threading.Thread(target=start_remote_engine, daemon=True).start()  # the hidden sender, this time
            return result
        if what == "poll":
            return sfx._rpc("lelons_remote_help", token=token, what="poll", data={"id": hid},
                            after=int(data.get("after") or 0)) or {}
        if what == "point":  # (4.0) the friend helping you points at something (a yellow dot, see remote.help_point)
            remote.help_point(data.get("x"), data.get("y"))
            return {}
        if what == "control":  # "Only let them look" while being helped
            remote.help_control(bool(data.get("on")))
            return {"here": remote.help_public()}
        if what == "end":
            h = remote.help_now()
            if h and h["id"] == hid:
                remote.help_drop()
            threading.Thread(target=start_remote_engine, daemon=True).start()  # (closes it again if it was only for this)
            return sfx._rpc("lelons_remote_help", token=token, what="end", data={"id": hid}) or {}
        raise remote.Error("That didn't work.")

    def handle_remote(self, action, data):
        """(2.37.0) The Remote desktop: the Remote page, and the hidden sender page (ui/remote-host.html)."""
        try:
            if action == "info":
                result = {**remote.info(), "startup": remote_startup_on(),
                          "storage": storage.SERVER.settings()["on"] and storage.is_owner(),  # (3.23.0) this PC is a storage server
                          "after": remote._state["start_after"]}  # (4.0) a sender started from standby picks up from here
            elif action == "set":
                if "startup" in data:  # (3.16) "Start VaultHub with Windows" (kept in audiomix.py's prefs)
                    import audiomix
                    audiomix.set_prefs({"startup": bool(data.pop("startup"))})
                result = {**remote.set_options(data), "startup": remote_startup_on()}
                if any(k in data for k in ("host",)):
                    remote.need()  # (4.0) the sender makes its key and says how big the screen is first
                    start_remote_engine()
            elif action == "wake":  # (3.16) one of your PCs couldn't reach this one: start the hidden sender fresh
                if remote.info()["host"] and not remote._state["session"] and time.time() - REMOTE_WOKE[0] > 20:
                    REMOTE_WOKE[0] = time.time()
                    remote.need()
                    threading.Thread(target=start_remote_engine, kwargs={"fresh": True}, daemon=True).start()
                result = {}
            elif action == "hello":  # every few seconds: this PC is here; the others and notes for it
                if data.get("sender"):
                    remote._state["sender_seen"] = time.time()
                    remote.remember_size(data.get("width"), data.get("height"))  # (4.0, for standby)
                me = remote.info()
                args = {"token": sfx.library._token(), "what": "hello", "device": me["device"], "after": int(data.get("after") or 0),
                        "data": {"name": me["name"], "kind": me["kind"], "host": me["host"] and bool(data.get("sender")),
                                 "ctrlKey": str(data.get("ctrlKey") or "")[:400], "hostKey": str(data.get("hostKey") or "")[:400],
                                 "width": data.get("width"), "height": data.get("height"), "busy": bool(me["session"])}}
                if not data.get("sender"):
                    args["data"]["host"] = me["host"] and remote.sender_alive()
                # (3.25.0) Less to send back (Supabase's free plan): no list at all ("lite"), or none when it's the
                # same as last time ("devs" = what the last answer said).
                if data.get("lite"):
                    args["data"]["lite"] = True
                elif data.get("devs"):
                    args["data"]["devs"] = str(data.get("devs"))[:64]
                result = sfx._rpc("lelons_remote", **args) or {}
                if not result.get("ok"):
                    return self.send_json({"ok": False, "error": result.get("error") or "no"})
                if data.get("sender"):  # (4.0) notes keep the sender running for a while (see remote.need)
                    after = int(data.get("after") or 0)
                    remote._state["after"] = max(remote._state["after"], after)
                    if any(int(sig.get("id") or 0) > after for sig in result.get("signals") or []):
                        remote.need()
            elif action == "signal" and str(data.get("to") or "").startswith("help:"):
                # (4.0) To a friend's PC (or back to the friend helping you): through the help notes instead.
                result = sfx._rpc("lelons_remote_help", token=sfx.library._token(), what="signal",
                                  data={"id": str(data["to"]).split(":")[1], "kind": str(data.get("kind") or ""),
                                        "body": str(data.get("body") or "")[:60000]}) or {}
                if not result.get("ok"):
                    return self.send_json({"ok": False, "error": result.get("error") or "no"})
            elif action.startswith("help-"):
                result = self.remote_help(action[5:], data)
                if result.get("ok") is False:
                    return self.send_json(result)
            elif action == "signal":
                me = remote.info()
                result = sfx._rpc("lelons_remote", token=sfx.library._token(), what="signal", device=me["device"],
                                  data={"to": str(data.get("to") or ""), "kind": str(data.get("kind") or ""),
                                        "body": str(data.get("body") or "")[:60000]}) or {}
                if not result.get("ok"):
                    return self.send_json({"ok": False, "error": result.get("error") or "no"})
            elif action in ("rename", "forget"):
                me = remote.info()
                device = str(data.get("device") or me["device"])
                result = sfx._rpc("lelons_remote", token=sfx.library._token(), what=action, device=device,
                                  data={"name": str(data.get("name") or "")}) or {}
                if action == "rename" and device == me["device"] and result.get("ok"):
                    remote.set_options({"name": data.get("name")})
                if action == "forget" and device != me["device"]:
                    remote.forget_host(device)
            elif action == "allowed":
                result = {"allowed": remote.allowed(str(data.get("key") or ""), str(data.get("what") or "remote"))}
            elif action == "ask":
                result = {"id": remote.ask(data.get("name"), data.get("device"), data.get("key"), data.get("code"), str(data.get("what") or "remote"))}
                show_window()
            elif action == "answer":
                result = {"done": remote.answer(str(data.get("id") or ""), bool(data.get("yes")))}
            elif action == "answered":
                result = {"answer": remote.answered(str(data.get("id") or ""))}
            elif action == "remember-host":
                remote.remember_host(data.get("device"), data.get("key"))
                result = {}
            elif action == "pin":
                result = remote.pin_check(data.get("pin"), data.get("proof"), str(data.get("bound") or ""),
                                          data.get("newcomer") if isinstance(data.get("newcomer"), dict) else None)
            elif action == "start":
                remote.start(str(data.get("key") or ""), data.get("name"), data.get("screen"))
                result = {}
            elif action == "end":
                result = {"ended": remote.end(str(data.get("reason") or ""))}
            elif action == "input":
                result = remote.input_events(data.get("e"))
            elif action == "key":  # (2.38.1) this PC's own key, kept by the app (see remote.key)
                result = remote.key(data.get("role"), data.get("pub"), data.get("priv"))
            elif action == "nonce":  # (2.37.1) a hello is only ever answered once, even across restarts
                result = {"fresh": remote.nonce_fresh(data.get("nonce"))}
            elif action == "stop":  # (3.0) the Stop button on this PC's own Remote page
                remote.stop_now()
                result = {}
            elif action == "host-state":
                result = remote.host_state()
            elif action == "clip-set":  # (3.25) copy and paste between your PCs (only while one controls the other)
                text = str(data.get("text") or "")[:200000]
                if text and text != windows.clipboard_text(200000):
                    if windows.IS_MAC:  # (myvault's one is Windows only)
                        subprocess.run(["pbcopy"], input=text.encode("utf-8"), timeout=3, check=False)
                    else:
                        myvault.set_clipboard(text)
                result = {}
            elif action == "power":  # (3.25) lock, sleep or restart, asked by one of your PCs (checked in remote.js)
                result = remote.power(str(data.get("what") or ""))
            elif action == "resolutions":  # (3.4.1) sizes the controlled screen can use
                result = remote.resolutions()
            elif action == "resolution":
                result = remote.set_resolution(int(data.get("w") or 0), int(data.get("h") or 0))
            elif action == "cursor":  # (3.4.1) instant mouse on/off (off in Game mode: games want their own)
                remote.cursor_hide(bool(data.get("hide")) and bool(remote.info().get("session")))
                result = {"cur": remote.cursor_shape()}
            elif action == "screen":  # show another screen: the sender starts again on it
                remote.end("screen")
                threading.Thread(target=start_remote_engine, args=(int(data.get("screen") or 0),), daemon=True).start()
                result = {}
            else:
                raise remote.Error("That didn't work.")
        except sfx.LoggedOut:
            return self.send_json({"ok": False, "error": "login"})
        except (remote.Error, sfx.Error) as e:
            return self.send_json({"ok": False, "error": str(e)})
        self.send_json({"ok": True, **result})

    def handle_trash(self, action, data):
        """The Trash bin (Settings > Trash). Every answer is {"ok": true, ...} or {"ok": false, "error": "..."}."""
        kind, item_id, where = str(data.get("kind") or ""), data.get("id"), str(data.get("where") or "")
        try:
            if action == "list":
                result = trash.list_all()
            elif action == "restore":
                trash.restore(kind, item_id, where)
                result = {}
            elif action == "purge":
                trash.purge(kind, item_id, where)
                result = {}
            elif action == "empty":
                trash.empty()
                result = {}
            else:
                return self.send_error(404)
        except sfx.LoggedOut as e:
            return self.send_json({"ok": False, "error": str(e), "loggedOut": True})
        except (trash.Error, sfx.Error, docs.Error, boards.Error) as e:
            return self.send_json({"ok": False, "error": str(e)})
        except OSError:
            return self.send_json({"ok": False, "error": "Couldn't do that. Try again."})
        self.send_json({"ok": True, **result})

    def handle_docs(self, action, data):
        """The Docs tab. Every answer is {"ok": true, ...} or {"ok": false, "error": "..."}."""
        doc_id = data.get("id")
        collab = data.get("where") == "collab"
        try:
            if action == "list":
                result = {"local": docs.local_list(), "folders": docs.folders_get()}
                if data.get("collab"):
                    try:
                        result.update(collab=docs.collab_list())
                    except sfx.LoggedOut:
                        result.update(collab=None)
                    except (docs.Error, sfx.Error) as e:
                        result.update(collab=None, collabError=str(e))
            elif action == "find":  # words inside the local documents
                result = {"hits": docs.local_find(data.get("q"))}
            elif action == "folders":  # your folders (and what's in them) changed
                result = {"folders": docs.folders_set(data.get("folders"))}
            elif action == "create":
                args = (data.get("title"), data.get("kind"), data.get("blocks"), data.get("settings"))
                result = {"id": docs.collab_create(*args) if collab else docs.local_create(*args)["id"]}
            elif action == "open":
                result = {"doc": docs.collab_open(doc_id) if collab else docs.local_open(doc_id)}
            elif action == "save":  # a local doc
                result = {"updated": docs.local_save(doc_id, data.get("title"), data.get("blocks"), data.get("settings"))}
            elif action == "sync":  # a collab doc that's open
                result = docs.collab_sync(doc_id, data.get("since"), data.get("changes"), data.get("title"),
                                          data.get("block"), data.get("typing"), data.get("settings"))
            elif action == "close":
                docs.collab_close(doc_id)
                result = {}
            elif action == "delete":  # into the Trash (30 days); a new doc that was never saved goes for good
                if data.get("forGood"):
                    docs.collab_delete(doc_id) if collab else docs.local_delete(doc_id)
                elif collab:
                    trash.put_shared("doc", doc_id)
                else:
                    folder = docs.folders_get()["local"]["place"].get(str(doc_id))
                    trash.put_local("doc", doc_id, docs._title(docs.local_open(doc_id).get("title")),
                                    {"folder": folder} if folder else None)
                result = {}
            elif action == "people":
                result = {"people": docs.collab_people()}
            elif action == "invite":
                result = {"people": docs.collab_invite(doc_id, data.get("usernames"))}
            elif action == "answer":
                docs.collab_answer(doc_id, data.get("join"))
                result = {}
            elif action == "remove":
                result = {"people": docs.collab_remove(doc_id, data.get("username"))}
            elif action == "comments":
                result = {"comments": docs.collab_comments(doc_id)}
            elif action == "comment":
                result = {"comments": docs.collab_comment(doc_id, data.get("what"), data.get("comment"),
                                                          data.get("block"), data.get("quote"), data.get("body"))}
            elif action == "export":
                path = docs.export(save_folder(data, "docs"), data.get("title"), data.get("ext"), data.get("text"))
                result = {"path": path, "fileName": os.path.basename(path)}
            elif action == "show":
                path = str(data.get("path") or "")
                if path in docs_saved and os.path.isfile(path):
                    show_in_folder(path)
                result = {}
            elif action == "open-link":  # ctrl+click on a link in a document
                url = str(data.get("url") or "")
                if re.fullmatch(r"(https?://|mailto:)[^\s]+", url, re.I):
                    webbrowser.open(url)
                result = {}
            else:
                return self.send_error(404)
        except sfx.LoggedOut as e:
            return self.send_json({"ok": False, "error": str(e), "loggedOut": True})
        except (docs.Error, sfx.Error) as e:
            return self.send_json({"ok": False, "error": str(e)})
        except OSError:
            return self.send_json({"ok": False, "error": "Couldn't save that. Try another folder."})
        if action == "export":
            docs_saved.add(result["path"])
        self.send_json({"ok": True, **result})

    def handle_watch(self, data):
        """Watched folders in the Files tab (watchfolders.py)."""
        action = self.path[len("/api/watch-"):]
        test_path = data.get("path") if isinstance(data.get("path"), str) and not windows.NATIVE_PICK else ""
        try:
            if action == "add":
                folder = test_path or pick_folder(state.last_asked, "Pick a folder to watch")
                if not folder:
                    return self.send_json({"ok": False})
                return self.send_json({"ok": True, "watch": watches.add(folder, data.get("options"),
                                                                        data.get("subfolders", True))})
            if action == "update":
                changes = {k: data[k] for k in ("options", "on", "subfolders") if k in data}
                return self.send_json({"ok": True, "watch": watches.update(data.get("id"), changes)})
            if action == "out":  # pick where its converted files go
                e = watches.get(data.get("id"))
                if not e:
                    return self.send_json({"ok": False})
                folder = test_path or pick_folder(e["out"] if os.path.isdir(e["out"]) else e["folder"],
                                                  "Where should the converted files go?")
                if not folder:
                    return self.send_json({"ok": False})
                return self.send_json({"ok": True, "watch": watches.update(e["id"], {"out": folder})})
            if action == "backlog":
                return self.send_json({"ok": True, "count": watches.convert_backlog(data.get("id"), bool(data.get("skip")))})
            if action == "remove":
                watches.remove(data.get("id"))
                return self.send_json({"ok": True})
            if action == "open":  # open the watched folder, or its converted files
                e = watches.get(data.get("id"))
                if e:
                    folder = e["out"] if data.get("which") == "out" else e["folder"]
                    if data.get("which") == "out":
                        os.makedirs(folder, exist_ok=True)
                    open_folder(folder)
                return self.send_json({"ok": True})
        except ValueError as e:
            return self.send_json({"ok": False, "error": str(e)})
        except OSError:
            return self.send_json({"ok": False, "error": "Couldn't open that folder."})
        self.send_json({"ok": False, "error": "Unknown request."})

    def handle_post(self):
        length = int(self.headers.get("Content-Length") or 0)
        if self.path == "/api/file-add":  # the body is the file itself
            name = urllib.parse.unquote(self.headers.get("X-File-Name") or "file")
            sub = urllib.parse.unquote(self.headers.get("X-File-Folder") or "")  # from a dropped folder
            try:
                return self.send_json({"ok": True, "file": local_files.add(name, self.rfile, length, sub)})
            except ValueError as e:
                return self.send_json({"ok": False, "error": str(e)})
            except OSError:
                return self.send_json({"ok": False, "error": "Couldn't open this file."})
        if self.path in ("/api/stl-data", "/api/stl-in"):  # (3.23.0) Storage through your account: raw pieces
            body = self.rfile.read(length) if 0 <= length <= 8 * 1024 * 1024 else b""
            if not storage.is_owner():
                return self.send_json({"ok": False, "error": "owner_only"})
            job_id = self.headers.get("X-Id") or urllib.parse.parse_qs(self.query).get("id", [""])[0]
            try:
                if self.path == "/api/stl-data":  # (the PC you use) a piece of the server PC's answer
                    stlink.DOOR.answer_data(job_id or "0", body)
                else:  # (the server PC) a piece of what a request sends
                    stlink.OUT.feed(job_id, body)
            except (stlink.Gone, ValueError, OSError):
                return self.send_json({"ok": False, "error": "gone"})
            return self.send_json({"ok": True})
        if self.path == "/api/st-drop":  # (3.17.0) Storage: a file dropped on the page, sent on to your server as it comes in
            if not storage.is_owner():
                return self.send_json({"ok": False, "error": "owner_only"})
            try:
                job = storage.TRANSFERS.upload_stream(urllib.parse.unquote(self.headers.get("X-Folder") or ""),
                                                      urllib.parse.unquote(self.headers.get("X-File-Name") or "file"),
                                                      self.rfile, length, self.headers.get("X-Mtime") or None,
                                                      make=self.headers.get("X-Make-Folders") == "1")
            except storage.Error as e:
                return self.send_json({"ok": False, "error": str(e)})
            return self.send_json({"ok": job["state"] == "done", "error": job["error"]})
        if self.path in ("/api/gs-mod-file", "/api/gs-pack-file", "/api/gs-world-file") and self.headers.get("X-On-Old"):
            # (3.17.0) the same, for a server on your server PC: passed straight on
            kind = {"/api/gs-pack-file": "pack", "/api/gs-world-file": "world"}.get(self.path, "mod")
            try:
                if not storage.is_owner():
                    raise storage.Error("Only the owner can do that.")
                return self.send_json({"ok": True, "title": storage.gs_file(kind, self.headers.get("X-Server-Id") or "",
                                                                             urllib.parse.unquote(self.headers.get("X-File-Name") or ""), self.rfile, length)})
            except storage.Error as e:
                self.close_connection = True
                return self.send_json({"ok": False, "error": str(e)})
        if self.path in gslocal.FILES:  # (3.14.0) a mod/plugin, resource pack or world for a server; the body is the file
            sid = self.headers.get("X-Server-Id") or ""
            if self.gs_in_vaulthub(sid) or not vaultserver.ready():
                return self.send_json(gslocal.add_file(self.path, sid, self.headers.get("X-File-Name") or "", self.rfile, length))
            try:
                return self.send_json(vaultserver.send_file(self.path, self.headers, self.rfile, length))
            except vaultserver.Error as e:
                self.close_connection = True
                return self.send_json({"ok": False, "error": str(e)})
        if self.path == "/api/live-ov-file":  # (3.0) your own sound or picture for a stream alert; the body is the file
            import streamoverlay
            try:
                return self.send_json({"ok": True, "prefs": streamoverlay.save_file(
                    self.headers.get("X-Alert-Kind") or "", self.headers.get("X-Alert-What") or "",
                    urllib.parse.unquote(self.headers.get("X-File-Name") or ""), self.rfile, length)})
            except ValueError as e:
                return self.send_json({"ok": False, "error": str(e)})
            except OSError:
                return self.send_json({"ok": False, "error": "Couldn't save that file."})
        if self.path == "/api/rt-style-add":  # (3.0) a .drt with your own Text+ in it; the body is the file
            if length > 50_000_000:
                return self.send_json({"ok": False, "error": "That file is too big for a timeline."})
            try:
                added = textstyles.add(self.rfile.read(length), urllib.parse.unquote(self.headers.get("X-File-Name") or ""))
                return self.send_json({"ok": True, "added": added, "styles": textstyles.all_styles()})
            except ValueError as e:
                return self.send_json({"ok": False, "error": str(e)})
        if self.path == "/api/rt-add":  # a file dropped on the Resolve tab; the body is the file itself
            name = urllib.parse.unquote(self.headers.get("X-File-Name") or "file")
            try:
                return self.send_json({"ok": True, "file": resolvetools.get().add(name, self.rfile, length)})
            except ValueError as e:
                return self.send_json({"ok": False, "error": str(e)})
            except OSError:
                return self.send_json({"ok": False, "error": "Couldn't open this file."})
        if self.path == "/api/pov-write":  # the body is a piece of a POV a friend is sending
            try:
                return self.send_json({"ok": True, **povs.povs.write(self.headers.get("X-Pov") or "", int(self.headers.get("X-At") or 0), self.rfile, length)})
            except povs.Error as e:
                return self.send_json({"ok": False, "error": str(e)})
            except OSError:
                return self.send_json({"ok": False, "error": "Couldn't save the download. Is the drive full or gone?"})
        if self.path == "/api/pj-write":  # (Projects, 2.41.0) a piece of a file a friend is sending
            try:
                return self.send_json({"ok": True, **projectsync.sync.write(self.headers.get("X-File") or "", int(self.headers.get("X-At") or 0), self.rfile, length)})
            except projectsync.Error as e:
                return self.send_json({"ok": False, "error": str(e)})
            except OSError:
                return self.send_json({"ok": False, "error": "Couldn't save it. Is the drive full or gone?"})
        if self.path == "/api/pj-add":  # (Projects) the body is footage dropped on a project
            name = urllib.parse.unquote(self.headers.get("X-File-Name") or "clip")
            try:
                editprojects.projects.add_stream(self.headers.get("X-Project") or "", urllib.parse.unquote(self.headers.get("X-Folder") or ""),
                                                 os.path.basename(name), self.rfile, length, self.headers.get("X-Shot") or None)
                return self.send_json({"ok": True})
            except editprojects.Error as e:
                return self.send_json({"ok": False, "error": str(e)})
            except OSError:
                return self.send_json({"ok": False, "error": "Couldn't open this file."})
        if self.path in ("/api/snip-copy", "/api/snip-save"):  # (3.13.0) the body is the edited screenshot (PNG)
            if length > 60 * 1024 * 1024:
                return self.send_json({"ok": False, "error": "That picture is too big."})
            body = self.rfile.read(length)
            try:
                if self.path == "/api/snip-copy":
                    snip.copy(body)
                    return self.send_json({"ok": True})
                path = snip.save(body, self.headers.get("X-New") == "1")
                return self.send_json({"ok": True, "path": path, "name": os.path.basename(path)})
            except snip.Error as e:
                return self.send_json({"ok": False, "error": str(e)})
            except (OSError, ValueError):
                return self.send_json({"ok": False, "error": "That didn't work. Try again."})
        if self.path in ("/api/chat-voice", "/api/chat-gif"):  # (2.31.0) the body is a voice message (WebM) or a GIF
            if length > 40 * 1024 * 1024:
                return self.send_json({"ok": False, "error": "That's too big to send."})
            h = self.headers
            try:
                body = self.rfile.read(length)
                if self.path == "/api/chat-voice":
                    upload = sfx.library.chat_voice(body, h.get("X-Seconds"), json.loads(urllib.parse.unquote(h.get("X-Peaks") or "[]")))
                else:
                    upload = sfx.library.chat_gif(body, urllib.parse.unquote(h.get("X-File-Name") or "GIF"))
                to = urllib.parse.unquote(h.get("X-With") or "") or None
                sfx.library.chat_send("", to, reply_to=h.get("X-Reply") or None, thread_of=h.get("X-Thread") or None, upload=upload)
                return self.send_json({"ok": True})
            except ValueError:
                return self.send_json({"ok": False, "error": "That didn't send. Try again."})
            except sfx.Error as e:
                return self.send_json({"ok": False, "error": str(e), "loggedOut": isinstance(e, sfx.LoggedOut)})
        if self.path == "/api/call-record":  # the body is a call recording (WebM); saved as an MP3
            return self.send_json(save_call_recording(urllib.parse.unquote(self.headers.get("X-File-Name") or "Call"), self.rfile, length))
        if self.path == "/api/sfx-add":  # the body is the sound itself
            if length > 2 * 1024 ** 3:
                return self.send_json({"ok": False, "error": "That file is too big."})
            name = urllib.parse.unquote(self.headers.get("X-File-Name") or "sound")
            try:
                return self.send_json({"ok": True, "file": sfx.library.add(name, self.rfile, length)})
            except sfx.Error as e:
                return self.send_json({"ok": False, "error": str(e)})
            except OSError:
                return self.send_json({"ok": False, "error": "Couldn't open this file."})
        if self.path == "/api/copyright-add":  # the body is the sound or video to check
            if length > 2 * 1024 ** 3:
                return self.send_json({"ok": False, "error": "That file is too big."})
            name = urllib.parse.unquote(self.headers.get("X-File-Name") or "sound")
            try:
                return self.send_json({"ok": True, "item": copyright_check.checker.add(name, self.rfile, length)})
            except copyright_check.Error as e:
                return self.send_json({"ok": False, "error": str(e)})
            except OSError:
                return self.send_json({"ok": False, "error": "Couldn't open this file."})
        if self.path == "/api/sfx-group-picture-upload":  # the body is the group chat's new picture
            if length > 30 * 1024 * 1024:
                return self.send_json({"ok": False, "error": "That picture is too big."})
            group = self.headers.get("X-Group") or ""
            try:
                return self.send_json({"ok": True, **sfx.library.set_group_picture(group, self.rfile.read(length))})
            except sfx.Error as e:
                return self.send_json({"ok": False, "error": str(e), "loggedOut": isinstance(e, sfx.LoggedOut)})
        if self.path == "/api/sfx-server-picture-upload":  # the body is a server's new picture
            if length > 30 * 1024 * 1024:
                return self.send_json({"ok": False, "error": "That picture is too big."})
            try:
                return self.send_json({"ok": True, **sfx.library.set_server_picture(
                    self.headers.get("X-Server") or "", self.rfile.read(length))})
            except sfx.Error as e:
                return self.send_json({"ok": False, "error": str(e), "loggedOut": isinstance(e, sfx.LoggedOut)})
        if self.path == "/api/boards-background":  # the body is a picture for a board's background
            if length > 40 * 1024 * 1024:
                return self.send_json({"ok": False, "error": "That picture is too big."})
            try:
                bg = boards.background(self.rfile.read(length), self.headers.get("X-Team") == "1", self.headers.get("X-Card") == "1")
            except sfx.LoggedOut as e:
                return self.send_json({"ok": False, "error": str(e), "loggedOut": True})
            except boards.Error as e:
                return self.send_json({"ok": False, "error": str(e)})
            except OSError:
                return self.send_json({"ok": False, "error": "Couldn't save the picture. Try again."})
            return self.send_json({"ok": True, "bg": bg})
        if self.path == "/api/sfx-banner":  # the body is the new banner for your profile
            if length > 30 * 1024 * 1024:
                return self.send_json({"ok": False, "error": "That picture is too big."})
            try:
                return self.send_json({"ok": True, "profile": sfx.library.set_banner(self.rfile.read(length))})
            except sfx.Error as e:
                return self.send_json({"ok": False, "error": str(e), "loggedOut": isinstance(e, sfx.LoggedOut)})
        if self.path == "/api/sfx-picture":  # the body is the new profile picture
            if length > 30 * 1024 * 1024:
                return self.send_json({"ok": False, "error": "That picture is too big."})
            try:
                return self.send_json({"ok": True, "account": sfx.library.set_picture(self.rfile.read(length))})
            except sfx.Error as e:
                return self.send_json({"ok": False, "error": str(e), "loggedOut": isinstance(e, sfx.LoggedOut)})
        if self.path == "/api/a3-add":  # (4.2) 3D assets: a file dropped on the page
            return self.add_asset3d(length)
        if self.path == "/api/image-add":  # the body is the picture itself
            if length > images.MAX_BYTES:
                return self.send_json({"ok": False, "error": "That file is too big."})
            name = urllib.parse.unquote(self.headers.get("X-File-Name") or "image")
            try:
                return self.send_json({"ok": True, "image": images.add(os.path.basename(name), self.rfile.read(length))})
            except ValueError as e:
                return self.send_json({"ok": False, "error": str(e)})
        try:
            data = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            data = {}

        if self.path == "/api/clipboard-text":  # (3.0) the Link page's Paste button, and "Use the link you copied?"
            if not windows.NATIVE_PICK:
                return self.send_json({"ok": False, "fallback": True})
            try:
                limit = data.get("limit") if isinstance(data.get("limit"), int) else 4000
                self.send_json({"ok": True, "text": windows.clipboard_text(max(1, min(60000, limit)))})
            except OSError:
                self.send_json({"ok": False, "fallback": True})
        elif self.path == "/api/info":
            url = str(data.get("url", "")).strip()
            try:
                self.send_json({"ok": True, "preview": queue.preview(url)})
            except Exception as e:
                self.send_json({"ok": False, "error": downloader.friendly_error(e)})
        elif self.path == "/api/waveform" and data.get("sfx"):
            item = sfx.library.find(data["sfx"])
            try:
                if not item:
                    raise OSError("That file is gone. Pick it again.")
                self.send_json({"ok": True, **waveform.get_local("sfx-" + item["id"], item["path"])})
            except Exception as e:
                self.send_json({"ok": False, "error": str(e) if isinstance(e, OSError) else "Couldn't load this file."})
        elif self.path == "/api/waveform" and data.get("file"):
            item = (resolvetools.get() if str(data["file"]).startswith("r") else local_files).find(data["file"])
            try:
                if not item:
                    raise OSError("That file is gone. Drop it in again.")
                self.send_json({"ok": True, **waveform.get_local(item["id"], item["path"], bool(data.get("video")))})
            except Exception as e:
                self.send_json({"ok": False, "error": str(e) if isinstance(e, OSError) else "Couldn't load this file."})
        elif self.path == "/api/waveform":
            url = str(data.get("url", "")).strip()
            try:
                info, _ = queue.lookup(url, fresh=True)
                wave = waveform.get(url, info, bool(data.get("video")), bool(data.get("prefetch")))
                self.send_json({"ok": True, **wave})
            except Exception as e:
                self.send_json({"ok": False, "error": downloader.friendly_error(e)})
        elif self.path == "/api/convert":
            url = str(data.get("url", "")).strip()
            fmt = data.get("format") if data.get("format") in settings.QUALITIES else "mp3"
            if not url:
                return self.send_json({"ok": False, "error": "Paste a link first."})
            trim = None
            if data.get("start") or data.get("end"):
                start = downloader.parse_time(data.get("start") or "0")
                end = downloader.parse_time(data.get("end")) if data.get("end") else None
                try:
                    length = queue.preview(url).get("seconds") or 0
                except Exception:
                    length = 0  # the download will report what's wrong with the link
                if end is None and length:
                    end = length
                if start is None or end is None or end <= start:
                    return self.send_json({"ok": False, "error": "Check the trim times, like 1:20 to 2:05."})
                # The whole video isn't a trim. (For a GIF it is: no trim means the first 10 seconds.)
                if fmt == "gif" or not (start <= 0 and length and end >= length):
                    trim = [start, min(end, length) if length else end]
            if fmt == "gif":
                if trim and trim[1] - trim[0] > media.GIF_MAX_SECONDS + 0.05:
                    return self.send_json({"ok": False, "error": f"GIFs can be up to {media.GIF_MAX_SECONDS} seconds. Trim it shorter."})
                if not trim:  # a GIF of a whole video would be huge
                    try:
                        length = queue.preview(url).get("seconds") or 0
                    except Exception:
                        length = 0
                    trim = [0, min(media.GIF_DEFAULT_SECONDS, length or media.GIF_DEFAULT_SECONDS)]
            library = None
            if isinstance(data.get("library"), dict):  # (3.1.3) straight into the Library, not saved on the PC
                try:
                    library = library_target(data["library"])
                except sfx.Error as e:
                    return self.send_json({"ok": False, "error": str(e), "loggedOut": isinstance(e, sfx.LoggedOut)})
                fmt, trim = "wav", trim if fmt != "gif" else None  # lossless: the Library makes its own MP3
                problem = library_too_long(url, trim)
                if problem:
                    return self.send_json({"ok": False, "error": problem})
            quality = state.quality[fmt]
            queue.add(url, fmt, quality, "Library" if library else quality_label(fmt, quality),
                      library_folder() if library else save_folder(data, project.kind_for(fmt)), trim, state.normalize,
                      library=library)
            state.set(notice=None)
            self.send_json({"ok": True})
        elif self.path == "/api/thumbnail":  # (3.0) the Thumbnail button next to a looked-up video
            url = str(data.get("url", "")).strip()
            if not url:
                return self.send_json({"ok": False, "error": "Paste a link first."})
            queue.add(url, "jpg", "", "Thumbnail", save_folder(data, "pictures"))
            self.send_json({"ok": True})
        elif self.path == "/api/convert-many":
            # Videos picked from a playlist.
            fmt = data.get("format") if data.get("format") in settings.QUALITIES else "mp3"
            items = [i for i in (data.get("items") or []) if isinstance(i, dict) and str(i.get("url", "")).startswith("http")]
            library = None
            if isinstance(data.get("library"), dict):  # (3.1.3) each video goes into the Library under its own title
                try:
                    library = library_target({**data["library"], "name": "-"}, check=False)
                except sfx.Error as e:
                    return self.send_json({"ok": False, "error": str(e), "loggedOut": isinstance(e, sfx.LoggedOut)})
                fmt = "wav"
            quality = state.quality[fmt]
            for item in items:
                trim = [0, min(media.GIF_DEFAULT_SECONDS, int(item.get("seconds") or 0) or media.GIF_DEFAULT_SECONDS)] if fmt == "gif" else None
                each = {**library, "name": sfx._clean_name(str(item.get("title") or "")) or "Sound"} if library else None
                queue.add(str(item["url"]), fmt, quality, "Library" if library else quality_label(fmt, quality),
                          library_folder() if library else save_folder(data, project.kind_for(fmt)), trim,
                          state.normalize, preview=item, library=each)
            state.set(notice=None)
            self.send_json({"ok": True, "added": len(items)})
        elif self.path == "/api/normalize":
            state.set(normalize=bool(data.get("on")))
            settings.save(normalize=state.normalize)
            self.send_json(state.snapshot())
        elif self.path == "/api/remove":
            queue.remove(data.get("id"))
            self.send_json({"ok": True})
        elif self.path == "/api/history-again":
            item = history.find(str(data.get("id")))
            if item and item.get("url") and item.get("format") == "jpg":  # (3.0) a thumbnail
                queue.add(item["url"], "jpg", "", "Thumbnail", save_folder(data, "pictures"), preview=item)
                return self.send_json({"ok": True})
            if not item or item.get("format") not in settings.QUALITIES:
                return self.send_json({"ok": False, "error": "That download isn't in the list anymore."})
            fmt, quality = item["format"], str(item.get("quality"))
            if not settings.is_valid_quality(fmt, quality):
                quality = state.quality.get(fmt) or settings.DEFAULT_QUALITY[fmt]
            trim = item.get("trim")
            trim = (float(trim[0]), float(trim[1])) if isinstance(trim, list) and len(trim) == 2 else None
            # (Downloads saved before 3.0 don't say whether the volume was evened out: use the switch as it is now.)
            normalize = bool(item["normalize"]) if isinstance(item.get("normalize"), bool) else state.normalize
            queue.add(item["url"], fmt, quality, quality_label(fmt, quality), save_folder(data, project.kind_for(fmt)), trim,
                      normalize, preview=item)
            self.send_json({"ok": True})
        elif self.path == "/api/history-show":
            item = history.find(str(data.get("id")))
            if item:
                show_in_folder(item.get("file") or "")
            self.send_json({"ok": True})
        elif self.path == "/api/history-remove":
            ids = data.get("ids")  # (3.25) several at once: Clear missing
            history.remove(*[str(i) for i in (ids if isinstance(ids, list) else [data.get("id")])])
            self.send_json({"ok": True})
        elif self.path in ("/api/find-search", "/api/find-add", "/api/find-save"):  # Find sounds in the Library
            try:
                if self.path == "/api/find-search":
                    result = findsounds.search(data.get("query"), data.get("source"), data.get("page") or 1,
                                             data.get("safe", True))
                elif self.path == "/api/find-add":
                    result = {"file": findsounds.add_to_library(data.get("id"))}
                else:
                    path = findsounds.save(data.get("id"), save_folder(data, "sfx"))
                    result = {"path": path, "fileName": os.path.basename(path)}
            except (findsounds.Error, sfx.Error) as e:
                return self.send_json({"ok": False, "error": str(e)})
            except Exception:
                return self.send_json({"ok": False, "error": "That didn't work. Try another sound."})
            self.send_json({"ok": True, **result})
        elif self.path == "/api/stats":  # the channel stats page
            self.send_json(stats_page(data.get("days")))
        elif self.path == "/api/home":
            page = home_page()
            if not page["crewError"]:
                pagecache.put("home", page)
            self.send_json(page)
        elif self.path == "/api/home-channels":  # the owner changes the channels on everyone's Home page
            links = [home.normalize(t) for t in data.get("channels") or [] if str(t).strip()]
            if None in links:
                return self.send_json({"ok": False, "error": "One of those isn't a YouTube channel link."})
            try:
                sfx.library.set_channels(list(dict.fromkeys(links)))
            except sfx.Error as e:
                return self.send_json({"ok": False, "error": str(e)})
            self.send_json({"ok": True, **home_page()})
        elif self.path == "/api/open-youtube":  # Watch on the Home page
            url = str(data.get("url") or "")
            if re.fullmatch(r"https://www\.youtube\.com/(watch\?v=[\w-]{11}|@[^/?#\s]+|channel/[\w-]+|c/[^/?#\s]+|user/[^/?#\s]+)", url):
                webbrowser.open(url)
            self.send_json({"ok": True})
        elif self.path == "/api/call-key":  # push-to-talk: is this key held down? (in any app, so it works in games)
            vk = int(data.get("vk") or 0)
            if os.name != "nt" or not 0 < vk < 256:
                return self.send_json({"ok": False})
            down = bool(ctypes.windll.user32.GetAsyncKeyState(vk) & 0x8000)
            self.send_json({"ok": True, "down": down})
        elif self.path == "/api/share-sources":  # our own screen share picker (sharepick.py)
            self.send_json({"ok": True, **sharepick.sources(thumbs=data.get("thumbs") is not False)})
        elif self.path == "/api/share-pick":
            self.send_json(sharepick.prepare(data.get("id")))
        elif self.path == "/api/share-picked":
            sharepick.finish()
            self.send_json({"ok": True})
        elif self.path == "/api/share-relay":  # another screen than the main one, through the hidden helper
            self.send_json(sharepick.relay(data, share_helper))
        elif self.path == "/api/share-bar":  # keep the engine's "is sharing your screen" bar hidden
            sharepick.bar(bool(data.get("on")), self.server.server_port)
            self.send_json({"ok": True})
        elif self.path == "/api/call-record-show":
            path = data.get("path") or ""
            if path in call_recordings and os.path.isfile(path):
                show_in_folder(path)
            self.send_json({"ok": True})
        elif self.path == "/api/history-clear":
            history.clear()
            self.send_json({"ok": True})
        elif self.path.startswith("/api/sfx-"):
            self.handle_sfx(self.path[len("/api/sfx-"):], data)
        elif self.path.startswith("/api/docs-"):
            self.handle_docs(self.path[len("/api/docs-"):], data)
        elif self.path.startswith("/api/boards-"):
            self.handle_boards(self.path[len("/api/boards-"):], data)
        elif self.path.startswith("/api/trash-"):
            self.handle_trash(self.path[len("/api/trash-"):], data)
        elif self.path.startswith("/api/pj-"):
            self.handle_projects(self.path[len("/api/pj-"):], data)
        elif self.path.startswith("/api/ch-"):
            self.handle_channel(self.path[len("/api/ch-"):], data)
        elif self.path.startswith("/api/cm-"):
            self.handle_comments(self.path[len("/api/cm-"):], data)
        elif self.path.startswith("/api/live-"):
            self.handle_live(self.path[len("/api/live-"):], data)
        elif self.path == "/api/titles-look":  # the Titles & tags tab looks up a topic on YouTube
            try:
                self.send_json(titles.look_up(data.get("topic")))
            except titles.Error as e:
                self.send_json({"ok": False, "error": str(e)})
        elif self.path.startswith("/api/games-"):
            self.handle_games(self.path[len("/api/games-"):], data)
        elif self.path.startswith("/api/remote-"):
            self.handle_remote(self.path[len("/api/remote-"):], data)
        elif self.path.startswith("/api/mv-"):
            self.handle_myvault(self.path[len("/api/mv-"):], data)
        elif self.path.startswith("/api/pov-"):
            self.handle_povs(self.path[len("/api/pov-"):], data)
        elif self.path.startswith("/api/snip-"):
            self.handle_snip(self.path[len("/api/snip-"):], data)
        elif self.path.startswith("/api/gs-"):
            self.handle_servers(self.path[len("/api/gs-"):], data)
        elif self.path.startswith("/api/vs-"):
            self.handle_vaultserver(self.path[len("/api/vs-"):])
        elif self.path.startswith("/api/st-"):
            self.handle_storage(self.path[len("/api/st-"):], data)
        elif self.path.startswith("/api/mp-"):
            self.handle_modpacks(self.path[len("/api/mp-"):], data)
        elif self.path.startswith("/api/a3-"):
            self.handle_assets3d(self.path[len("/api/a3-"):], data)
        elif self.path.startswith("/api/clips-"):
            self.handle_clips(self.path[len("/api/clips-"):], data)
        elif self.path == "/api/cancel":
            queue.cancel(data.get("id"))
            self.send_json({"ok": True})
        elif self.path == "/api/retry":
            queue.retry(data.get("id"))
            self.send_json({"ok": True})
        elif self.path == "/api/clear":
            queue.clear_finished()
            self.send_json({"ok": True})
        elif self.path == "/api/drag":
            try:
                offset = data.get("offset")
                offset = offset if isinstance(offset, list) and len(offset) == 2 else None
                number = start_drag(drag_path(data), drag_image(data), offset)
                self.send_json({"ok": True, "drag": number})
            except (ValueError, sfx.Error) as e:
                self.send_json({"ok": False, "error": str(e)})
        elif self.path == "/api/copyright-list":
            self.send_json({"ok": True, "items": copyright_check.checker.snapshot()})
        elif self.path == "/api/copyright-pick":
            if not windows.NATIVE_PICK:
                return self.send_json({"ok": False, "fallback": True})
            import folder_picker
            try:
                paths = folder_picker.pick_files("Pick songs or videos to check", sfx.UPLOAD_KINDS)
            except OSError:
                return self.send_json({"ok": False, "fallback": True})
            for path in paths[:20]:
                copyright_check.checker.add_path(path)
            self.send_json({"ok": True})
        elif self.path == "/api/copyright-sound":  # a Library sound
            try:
                path = sfx.library.drag_copy(str(data.get("url") or ""), data.get("name"))
                sound_id = str(data.get("id") or "")
                copyright_check.checker.add_path(path, str(data.get("name") or os.path.basename(path)),
                                                 done=sfx.song_check.remember(sound_id) if sound_id else None)
                self.send_json({"ok": True})
            except (ValueError, sfx.Error) as e:
                self.send_json({"ok": False, "error": str(e)})
        elif self.path == "/api/copyright-remove":
            copyright_check.checker.remove(data.get("id"))
            self.send_json({"ok": True, "items": copyright_check.checker.snapshot()})
        elif self.path == "/api/copyright-clear":
            copyright_check.checker.clear()
            self.send_json({"ok": True, "items": copyright_check.checker.snapshot()})
        elif self.path == "/api/drag-state":
            self.send_json({"ok": True, **drag_state})
        elif self.path == "/api/clip":  # the trim editor's clip to drag: make it for this start and end
            try:
                self.send_json({"ok": True, "clip": clip_maker.want(data)})
            except ValueError as e:
                self.send_json({"ok": False, "error": str(e)})
        elif self.path == "/api/clip-close":
            clip_maker.close(data.get("key"))
            self.send_json({"ok": True})
        elif self.path == "/api/clip-state":
            self.send_json({"ok": True, "clip": clip_maker.state(data.get("key"))})
        elif self.path == "/api/drag-ready":  # the mouse is over a library sound: have it ready to drag
            try:
                sfx.library.drag_copy(str(data.get("url") or ""), data.get("name"))
                self.send_json({"ok": True})
            except sfx.Error as e:
                self.send_json({"ok": False, "error": str(e)})
        elif self.path == "/api/show-file":
            job = queue.find(data.get("id"))
            if job:
                show_in_folder(job["file"])
            self.send_json({"ok": True})
        elif self.path == "/api/files-pick":
            # The Windows Open window gives real paths, so nothing has to be copied.
            if not windows.NATIVE_PICK:
                return self.send_json({"ok": False, "fallback": True})
            import folder_picker
            try:
                # (3.25) The one Convert page picks pictures too (they go to its Pictures list).
                kinds = files.PICK_ALL_KINDS if data.get("all") else files.PICK_KINDS
                paths = folder_picker.pick_files("Pick videos, songs or pictures" if data.get("all") else "Pick videos or songs", kinds)
            except OSError:
                return self.send_json({"ok": False, "fallback": True})
            added, pictures, errors = [], [], []
            for path in paths:
                try:
                    if data.get("all") and os.path.splitext(path)[1].lower() in files.PICTURE_EXTS:
                        if os.path.getsize(path) > images.MAX_BYTES:
                            raise ValueError(f"{os.path.basename(path)} is too big.")
                        with open(path, "rb") as f:
                            pictures.append(images.add(os.path.basename(path), f.read()))
                        continue
                    added.append(local_files.add_path(path))
                except (ValueError, OSError) as e:
                    errors.append(str(e) if isinstance(e, ValueError) else f"Couldn't open {os.path.basename(path)}.")
            self.send_json({"ok": True, "files": added, "images": pictures, "errors": errors})
        elif self.path == "/api/files-pick-folder":
            # A whole folder: everything in it (and its subfolders) is added where it is, nothing copied.
            folder = data.get("path") if isinstance(data.get("path"), str) and not windows.NATIVE_PICK else ""
            folder = folder or pick_folder(state.last_asked, "Pick a folder with videos or songs")
            if not folder:
                return self.send_json({"ok": False})
            try:
                self.send_json({"ok": True, "count": local_files.add_folder(folder)})
            except (ValueError, OSError) as e:
                self.send_json({"ok": False, "error": str(e) if isinstance(e, ValueError) else "Couldn't open that folder."})
        elif self.path.startswith("/api/watch-"):
            self.handle_watch(data)
        elif self.path == "/api/files-convert":
            try:
                local_files.convert(data.get("items") or [], data.get("options") or {},
                                   save_folder(data, project.kind_for((data.get("options") or {}).get("format"))))
            except ValueError as e:
                return self.send_json({"ok": False, "error": str(e)})
            self.send_json({"ok": True})
        elif self.path == "/api/file-remove":
            local_files.remove(data.get("id"))
            self.send_json({"ok": True})
        elif self.path == "/api/file-cancel":
            local_files.cancel(data.get("id"))
            self.send_json({"ok": True})
        elif self.path == "/api/files-clear":
            local_files.clear()
            self.send_json({"ok": True})
        elif self.path.startswith(("/api/rt-", "/api/project-")):
            self.handle_resolve(data)
        elif self.path == "/api/file-show":
            item = local_files.find(data.get("id"))
            if item and item["out"]:
                show_in_folder(item["out"])
            self.send_json({"ok": True})
        elif self.path == "/api/image-convert":
            try:
                made = images.convert(str(data.get("id")), data.get("options") or {}, save_folder(data, "pictures"))
                try:  # (3.0) the History tab lists it too
                    fmt = (data.get("options") or {}).get("format")
                    history.add_local("image", os.path.splitext(made["name"])[0], made["path"],
                                      fmt if fmt in images.FORMATS else "png", f"{made['width']} × {made['height']}",
                                      picture=images.thumbnail_path(str(data.get("id"))))
                except Exception:
                    pass
                self.send_json({"ok": True, **made})
            except Exception as e:
                self.send_json({"ok": False, "error": str(e) if isinstance(e, ValueError) else "Couldn't save this picture."})
        elif self.path == "/api/image-remove":
            images.remove(str(data.get("id")))
            self.send_json({"ok": True})
        elif self.path == "/api/image-show":
            if images.was_made(data.get("path")):
                show_in_folder(data["path"])
            self.send_json({"ok": True})
        elif self.path == "/api/quality":
            fmt, quality = data.get("format"), str(data.get("quality"))
            if settings.is_valid_quality(fmt, quality):
                state.quality[fmt] = quality
                settings.save(**{f"quality_{fmt}": quality})
            self.send_json(state.snapshot())
        elif self.path == "/api/pick-folder":
            folder = pick_folder(state.folder)
            picked = bool(folder and os.path.isdir(folder))
            if picked:
                state.set(folder=os.path.normpath(folder))
                settings.save(folder=state.folder)
            self.send_json({**state.snapshot(), "picked": picked})
        elif self.path == "/api/ask-folder":  # before saving: where to? (or the folder picked in Settings)
            if project.current():  # a project folder is on: everything goes into it
                return self.send_json({"ok": True, "folder": project.current()})
            if state.save_mode != "ask":
                return self.send_json({"ok": True, "folder": state.folder})
            folder = pick_folder(state.last_asked, "Where should this be saved?")
            if not folder or not os.path.isdir(folder):
                return self.send_json({"ok": False, "cancelled": True})
            state.set(last_asked=os.path.normpath(folder))
            settings.save(last_asked=state.last_asked)
            self.send_json({"ok": True, "folder": state.last_asked})
        elif self.path == "/api/open-folder":
            open_folder(state.folder)
            self.send_json({"ok": True})
        elif self.path == "/api/check-updates":
            start_background(check_for_updates, True)
            self.send_json({"ok": True})
        elif self.path == "/api/notify":  # the bell got something new: a Windows notification, if the app isn't in front
            shown = False
            busy = bool(data.get("quietBusy")) and live_or_recording()
            if not busy and data.get("desktop") and appwindow.active() and not appwindow.in_front():
                shown = appwindow.toast(data.get("title"), data.get("text"), data.get("quiet"), data.get("key"))
                appwindow.flash()
            self.send_json({"ok": True, "shown": shown, "busy": busy})
        elif self.path == "/api/notify-clicked":  # did they click one of those? (then the page opens it)
            self.send_json({"ok": True, "clicked": appwindow.take_clicked()})
        elif self.path == "/api/page-pref":  # something the page remembers (see ui/theme.js)
            key, value = data.get("key"), data.get("value")
            # (3.0) Any plain name is kept.
            if isinstance(key, str) and re.fullmatch(r"[A-Za-z][\w:.-]{0,60}", key) and len(json.dumps(value)) < 40000:
                with page_pref_lock:
                    saved = settings.load().get("page") or {}
                    if key in saved or len(saved) < 600:
                        settings.save(page={**saved, key: value})
            self.send_json({"ok": True})
        elif self.path == "/api/settings":  # the Settings window
            changes = {}
            if "hardware" in data:
                changes["hardware"] = bool(data["hardware"])
                media.use_gpu(changes["hardware"])
            if data.get("theme") in settings.THEMES:
                changes["theme"] = data["theme"]
            if settings.is_accent(data.get("accent")):
                changes["accent"] = data["accent"].lower()
            if isinstance(data.get("zoom"), (int, float)):
                changes["zoom"] = round(min(2.0, max(0.5, float(data["zoom"]))), 2)
                appwindow.set_zoom(changes["zoom"])
            if data.get("saveMode") in settings.SAVE_MODES:
                changes["save_mode"] = data["saveMode"]
            if "theme" in changes:
                appwindow.set_dark(changes["theme"] != "light")
            state.set(**changes)
            settings.save(**changes)
            self.send_json(state.snapshot())
        elif self.path == "/api/seen-version":  # "What's new" was shown for this version
            state.set(seen_version=VERSION)
            settings.save(seen_version=VERSION)
            self.send_json({"ok": True})
        elif self.path == "/api/auto-update":
            state.set(auto_update=bool(data.get("on")))
            settings.save(auto_update=state.auto_update)
            self.send_json(state.snapshot())
        elif self.path == "/api/show-window":
            # The app was started again while it's open. (Maybe its window was
            # just closed: don't quit while the new one opens.)
            state.set(last_ping=time.time(), closed_at=None)
            open_window(f"http://127.0.0.1:{self.server.server_port}/?t={TOKEN}")
            self.send_json({"ok": True})
        elif self.path == "/api/quit":
            # A different version of the app was started and needs this one gone.
            state.set(quit=True)
            self.send_json({"ok": True})
        elif self.path == "/api/install-app-update":
            # Installing closes the app, which would stop what's converting.
            if state.converting:
                return self.send_json({"ok": False, "error": "Wait until your downloads and files are done, then install the update."})
            if state.start("installing"):
                start_background(install_app_update)
            self.send_json({"ok": True})
        elif self.path == "/api/bye":
            # The window was closed or reloaded; a reload pings again right away.
            state.set(closed_at=time.time())
            self.send_json({"ok": True})
        else:
            self.send_error(404)


class SideHandler(Handler):
    """(3.24.1) Only what Storage through your account carries (stlink.py), on ports of its own (side_doors)."""

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", f"http://127.0.0.1:{PORT[0]}")
        self.send_header("Access-Control-Expose-Headers", "X-Tun-Status, X-Tun-Headers")
        super().end_headers()

    def do_GET(self):
        if urllib.parse.urlsplit(self.path).path not in ("/api/stl-body", "/api/stl-out"):
            return self.refuse()
        super().do_GET()

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        if path not in ("/api/stl-data", "/api/stl-in") and not path.startswith("/api/st-link"):
            return self.refuse()
        super().do_POST()


_side = {"ports": [], "lock": threading.Lock()}


def side_doors():
    """(3.24.1) Extra ports on this PC for Storage through your account. A page only gets 6 requests at a time to one
    port. Pictures in Storage used all 6 while they waited for the connection, which then had none left to bring them:
    everything stood still for 45 seconds. With its own ports the connection can't be held up by the page."""
    with _side["lock"]:
        while len(_side["ports"]) < 4:
            server = ThreadingHTTPServer(("127.0.0.1", 0), SideHandler)
            threading.Thread(target=server.serve_forever, daemon=True).start()
            _side["ports"].append(server.server_port)
        return list(_side["ports"])



# ---------------------------------------------------------------- window

def find_edge():
    for var in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
        path = os.path.join(os.environ.get(var, ""), "Microsoft", "Edge", "Application", "msedge.exe")
        if os.path.isfile(path):
            return path
    return shutil.which("msedge")


# Written while the app's own window opens. If opening it ever crashed the app,
# the file is still there at the next start: then Edge is used from then on.
WINDOW_STARTING = os.path.join(settings.DATA_DIR, "window-starting")
_window_lock = threading.Lock()  # one window opening at a time


def check_window_crash():
    """Call once at startup."""
    if os.path.exists(WINDOW_STARTING):
        settings.save(own_window=False)
        try:
            os.remove(WINDOW_STARTING)
        except OSError:
            pass


def window_closed(placement):
    if placement and windows.IS_MAC:
        settings.save(mac_window=placement)
    elif placement:
        settings.save(window=placement)
    state.set(closed_at=time.time())
    # (2.39.0) Out of any call right away, so friends don't see you in a voice channel for half a minute
    try:
        if sfx.configured() and settings.load().get("library_token"):
            bye = threading.Thread(target=lambda: _quietly(sfx.library.room, "bye"), daemon=True)
            bye.start()
            bye.join(3)
    except Exception:  # noqa: BLE001
        pass


def _quietly(fn, *args):
    try:
        fn(*args)
    except Exception:  # noqa: BLE001 (closing anyway)
        pass


def start_remote_engine(screen=None, fresh=False):
    """(2.37.0) The Remote desktop's hidden sender runs while "let my other PCs control this one" is on."""
    try:
        remote.run_engine(f"http://127.0.0.1:{PORT[0]}/remote-host?t={TOKEN}", WINDOW_ICON, screen, fresh,
                          storage=storage.SERVER.settings()["on"] and storage.is_owner())
        remote.awake()
    except Exception:  # noqa: BLE001 (never stop the app over this)
        pass


def phone_link(url, fmt):
    """(phone 1.6) A link your phone sent: download it like the Convert page would."""
    url = str(url or "").strip()
    if not url.lower().startswith(("http://", "https://")):
        raise ValueError("That isn't a link.")
    fmt = fmt if fmt in ("mp4", "mp3") else "mp4"
    quality = state.quality[fmt]
    queue.add(url[:2000], fmt, quality, quality_label(fmt, quality), save_folder({}, project.kind_for(fmt)), None, state.normalize)
    return "Downloading on your PC"


REMOTE_WOKE = [0.0]
REMOTE_HELP_SEEN = set()  # (4.0) friends' asks already shown


def remote_startup_on():
    """(3.16) True when VaultHub starts with Windows (its line in the registry's Run list is there)."""
    if os.name != "nt":
        return False
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run") as key:
            winreg.QueryValueEx(key, "VaultHub")
        return True
    except OSError:
        return False


def remote_engine_watch():
    """(2.37.1) Starts the hidden sender a little after the window (so it doesn't slow the start), then
    checks every half minute that it's still there while the switch is on, and starts it again if not."""
    time.sleep(8)
    while True:
        try:
            if remote.info()["host"] or storage.SERVER.settings()["on"]:  # (3.23.0) also for storage through your account
                # (3.9.1) Also when it's there but stopped checking in (its page froze or crashed).
                start_remote_engine(fresh=remote.sender_stuck())
        except Exception:  # noqa: BLE001
            pass
        time.sleep(30)


def remote_standby():
    """(4.0) While the hidden sender is closed (remote.run_engine, standby), say hello for it, the way it
    would: your other PCs still see this PC as ready. When a note comes in for it, start the sender, which
    picks up the notes from there. Saves a whole second browser (about 150 MB) while nobody uses Remote."""
    quiet = 0.0
    while True:
        time.sleep(1.5 if time.time() - quiet < 60 else 4)  # (like the sender: quicker right after a note)
        if not remote._state["standby"]:
            continue
        try:
            me = remote.info()
            hello = remote.standby_hello_data()
            after = remote._state["after"]
            result = sfx._rpc("lelons_remote", token=sfx.library._token(), what="hello", device=me["device"], after=after,
                              data={"name": me["name"], "kind": me["kind"], "host": me["host"], "ctrlKey": "",
                                    "hostKey": hello["hostKey"], "width": hello["width"], "height": hello["height"],
                                    "busy": bool(me["session"])}) or {}
            if not result.get("ok") or not remote._state["standby"]:
                continue
            remote._state["sender_seen"] = time.time()
            if any(int(sig.get("id") or 0) > after for sig in result.get("signals") or []):
                quiet = time.time()
                remote.need()
                start_remote_engine()  # (it starts from remote._state["after"], so it sees this note too)
        except Exception:  # noqa: BLE001 (offline: try again; the watch starts it fresh if it's needed)
            pass


def show_window():
    """Bring the app's window to the front (a PC wants in and you need to answer)."""
    if windows.IS_MAC:
        macwindow.show()
        return
    try:
        if appwindow._window and appwindow._window.alive:
            appwindow._window.show()
    except Exception:  # noqa: BLE001
        pass


CLIP_ACCENTS = {"white": "#f1f1ee", "yellow": "#ffcf3f", "orange": "#ff9a4d", "red": "#ff6b5e", "pink": "#ff7ab8", "purple": "#b495ff",
                "blue": "#62adff", "teal": "#45dccb", "green": "#8fdc6a"}  # (the same as ui/theme.js)


def start_clip_popup(port):
    """(3.4.0) The Clips page: its "Clipped!" pop-up window, and keeping OBS's replay buffer on."""
    url = f"http://127.0.0.1:{port}/clip-popup.html"
    folder = os.path.join(settings.DATA_DIR, "webview")
    replays.popup = lambda show: appwindow.clip_popup(url, folder, WINDOW_ICON, show)
    if windows.IS_MAC:  # (Mac version) "Clipped!" as a Mac notification
        replays.popup = lambda show: show and replays._last.get("ok") is not None and appwindow.toast(
            replays._last.get("title") or ("Clipped!" if replays._last.get("ok") else "Clip failed"), replays._last.get("text") or "")
    replays.watch_start()
    # (3.14.0) "Alex joined your server": the same pop-up, or a Windows notification if it can't show
    gameservers.on_join = lambda server, who: replays.notice(f"{who} joined", server, "join") or \
        appwindow.toast(f"{who} joined your server", server, key="servers")
    import cliprec  # (3.5.0) VaultHub's own clip recorder: starts when it's on and you have a clip key
    atexit.register(cliprec.stop_all)
    threading.Thread(target=cliprec.sync, daemon=True).start()
    threading.Thread(target=storage.SERVER.start, daemon=True).start()  # (3.17.0) this PC as your storage server, when it's on
    threading.Thread(target=storage.watch_alerts, args=(appwindow.toast,), daemon=True).start()  # (and alerts about your server PC)
    storage.on_remote_on = start_remote_engine  # (3.19.0) "See its screen" turned Remote on from the main PC


def start_snip(port):
    """(3.13.0) Screenshots: the key, the cover over your screens, the editor and the "Copied!" pop-up."""
    base, folder = f"http://127.0.0.1:{port}", os.path.join(settings.DATA_DIR, "webview")
    snip.overlay = lambda show: appwindow.snip_cover(base + "/snip-cover.html", folder, WINDOW_ICON, show)
    snip.editor = lambda: appwindow.snip_editor(base + "/snip-edit.html", folder, WINDOW_ICON)
    snip.popup = lambda show: appwindow.snip_popup(base + "/snip-pop.html", folder, WINDOW_ICON, show)
    appwindow.key_actions[500] = lambda: snip.start(appwindow.own_windows())


_obs_live = [0.0, False]


def obs_live():
    """(3.7.0) Are you streaming? (OBS, asked at most every 10 s, for "warn me if my mic goes quiet".)"""
    if time.time() - _obs_live[0] > 10:
        _obs_live[0] = time.time()
        try:
            _obs_live[1] = bool((obsctl.ask_once("GetStreamStatus") or {}).get("outputActive"))
        except Exception:  # noqa: BLE001 (OBS closed, or off in Set up)
            _obs_live[1] = False
    return _obs_live[1]


def start_live_ping():
    """(3.12.0, phone 1.8) When your OBS / Streamlabs starts streaming, tell VaultHub once, so friends get a
    "<you> is live" notification on their phones. (The database sends at most one per 30 minutes.)"""
    def loop():
        was = None
        while True:
            time.sleep(20)
            try:
                token = settings.load().get("library_token")
                live = bool(token) and obs_live()
                went = live and was is False
                was = live
                if went:
                    sfx._rpc("lelons_went_live", token=token, title="")
            except Exception:  # noqa: BLE001 (offline, OBS closed, old setup.sql: try again next time)
                pass
    threading.Thread(target=loop, daemon=True, name="live-ping").start()


def start_myvault_watch(port):
    """(3.2.0) MyVault's login pop-up: watches for login windows (see myvault.watch_*)."""
    url = f"http://127.0.0.1:{port}/myvault-bubble.html"
    folder = os.path.join(settings.DATA_DIR, "webview")

    def bubble(show, near):
        appwindow.bubble(url, folder, WINDOW_ICON, show, near)
    myvault._w["bubble"] = bubble
    myvault.watch_start(appwindow.own_windows)


def open_window(url):
    """Show the app's window (or bring it to the front if it's open)."""
    if windows.IS_MAC:  # (Mac version) main() opens it on the main thread; here it can only come to the front
        macwindow.show()
        return
    shown = False
    saved = settings.load()
    if saved.get("own_window", True):
        with _window_lock:
            os.makedirs(settings.DATA_DIR, exist_ok=True)
            with open(WINDOW_STARTING, "w"):
                pass
            try:
                shown = appwindow.show(url, os.path.join(settings.DATA_DIR, "webview"), WINDOW_ICON,
                                       on_closed=window_closed, placement=saved.get("window"))
            finally:
                try:
                    os.remove(WINDOW_STARTING)
                except OSError:
                    pass
    if not shown:
        open_edge(url)  # no WebView2 on this PC


def open_edge(url):
    """An Edge app window, like the app used before it had its own window."""
    edge = find_edge()
    if not edge:
        webbrowser.open(url)
        return
    subprocess.Popen([
        edge,
        f"--app={url}",
        "--window-size=960,760",
        f"--user-data-dir={os.path.join(settings.DATA_DIR, 'window')}",
        "--no-first-run",
        "--no-default-browser-check",
        *([] if state.hardware else ["--disable-gpu"]),
    ])


def already_running_url():
    """If the app is already open, return its (address, token) so we just show it again."""
    try:
        with open(PORT_FILE) as f:
            port, _, token = f.read().strip().partition(" ")
        url = f"http://127.0.0.1:{int(port)}/"
        request = urllib.request.Request(url + "api/state", headers={"X-Lelons-Token": token})
        with urllib.request.urlopen(request, timeout=2) as response:
            running = json.load(response).get("version")
    except (OSError, ValueError):
        return None
    if running == VERSION:
        return url, token
    # The app was updated but the old version is still running in the
    # background. Close it and start the new one instead.
    try:
        request = urllib.request.Request(url + "api/quit", data=b"{}", method="POST",
                                         headers={"X-Lelons-Token": token})
        urllib.request.urlopen(request, timeout=2).close()
    except OSError:
        pass
    for _ in range(20):
        if not os.path.exists(PORT_FILE):
            break
        time.sleep(0.25)
    return None


def clean_up():
    waveform.clean_up()  # the whole temporary folder, with the Images and Files tabs' parts
    images.clean_up()
    files.clean_up()
    sfx.clean_drag_copies()
    sfx.waveforms.save()  # waveforms not written down yet
    pagecache.flush()
    copyright_check.clean_up()
    clips.clean_up()


# ---------------------------------------------------------------- main

def share_helper(screen):
    """(3.0.1) Start (screen = a number) or close (None) the hidden helper that shares another screen in a call."""
    folder = os.path.join(settings.DATA_DIR, "webview-share")
    url = f"http://127.0.0.1:{PORT[0]}/share-host?t={TOKEN}"
    if screen is None:
        appwindow.engine(url, folder, WINDOW_ICON, "", close=True)
    else:
        appwindow.engine(url, folder, WINDOW_ICON, sharepick.helper_args(screen))


def main():
    # Only one copy runs. Starting it again shows the open window instead.
    give_up = time.time() + 15
    while True:
        existing = already_running_url()
        if existing:
            # Ask the open app to show its window. (Windows only lets it come to
            # the front if this program, which the user just started, allows it.)
            url, token = existing
            if os.name == "nt":
                ctypes.windll.user32.AllowSetForegroundWindow(-1)  # ASFW_ANY
            try:
                request = urllib.request.Request(url + "api/show-window", data=b"{}", method="POST",
                                                 headers={"X-Lelons-Token": token})
                urllib.request.urlopen(request, timeout=70).close()
            except OSError:
                open_edge(f"{url}?t={token}")
            return
        if windows.single_instance():
            break
        if time.time() > give_up:
            return  # another copy is starting or closing and doesn't answer; leave it be
        time.sleep(0.3)

    # Left over from a time the app didn't close properly (the PC turned off, say).
    clean_up()
    check_window_crash()
    try:
        settings.lock_old_secrets()  # (2.33.0) sign-ins saved before were plain text
    except OSError:
        pass

    started = time.time()  # half-made files older than this are leftovers from last time
    names.FOLDERS_FILE = os.path.join(settings.DATA_DIR, "making-in.json")
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    os.makedirs(settings.DATA_DIR, exist_ok=True)
    with open(PORT_FILE, "w") as f:
        f.write(f"{server.server_port} {TOKEN}")
    PORT[0] = server.server_port
    threading.Thread(target=remote_engine_watch, daemon=True).start()
    threading.Thread(target=remote_standby, daemon=True, name="remote-standby").start()  # (4.0)

    media.use_gpu(state.hardware)
    import srvwatch
    srvwatch.start()  # auto-posts about your own videos and streams in your servers
    import phonelink
    phonelink.start(phone_link)  # (phone 1.6) links, games and OBS from your phone
    gsshare.start()  # (3.14.0) managers: friends who run your game servers from their VaultHub
    # A hidden or minimized window still checks for calls every few seconds (Edge would slow it to once a minute).
    browser_args = ["--disable-background-timer-throttling", "--disable-features=IntensiveWakeUpThrottling"]
    browser_args += sharepick.browser_args()  # (calls: our own screen share picker picks for the engine)
    if not state.hardware:  # Hardware acceleration off: the window draws without the graphics card too
        browser_args.append("--disable-gpu")
    os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = " ".join(browser_args)
    appwindow.set_zoom(state.zoom)
    appwindow.set_dark(state.theme != "light")
    # (2.36.0) While VaultHub passes your stream on to other sites, closing the window asks first.
    appwindow.set_close_guard(lambda: "multistream" if multistream.live() else "")
    url = f"http://127.0.0.1:{server.server_port}/?t={TOKEN}"
    if windows.IS_MAC:
        # (Mac version) The Mac wants its window on this, the main thread, until it's closed:
        # the rest of the app goes on on another one.
        rest = threading.Thread(target=run_app, args=(server, started), daemon=True)
        rest.start()
        if os.environ.get("VAULTHUB_NO_WINDOW"):  # (tests on GitHub's Macs: no window, just the app)
            rest.join()
            return
        saved = settings.load()
        try:
            macwindow.run(url, window_closed, saved.get("mac_window"))
        finally:
            # Closed: the app says bye, saves, lets game servers save their worlds and stops (it quits by itself now;
            # a download that's still going finishes first, like on Windows).
            state.set(closed_at=state.closed_at or time.time())
            macwindow.wait_for(rest)  # (the window is already hidden and out of the Dock)
        return
    open_window(url)
    run_app(server, started)


def run_app(server, started):
    """Everything after the window opened, until the app quits."""
    start_myvault_watch(server.server_port)
    start_clip_popup(server.server_port)
    start_snip(server.server_port)
    start_live_ping()
    sfx.presence.start()
    home.on_update = sfx.library.log_channel
    home.warm()  # (3.25) the channel numbers are fresh before Home is opened
    state.set(last_ping=time.time())  # the window has 3 minutes to start checking in
    # Chores that can wait until the window is up (so it opens sooner).
    def after_start():
        names.remove_all_leftovers(started, state.folder)
        updater.remove_old_setups()
        assets3d.clean_cache()  # 3D models you only looked at
        sfx.clean_drag_copies()  # left behind if the app was killed last time (dragged ones are kept)
        resolve.uninstall()  # the old test buttons in Resolve's Scripts menu (the free Resolve 21 can't run them)
        updater.tidy_yt_dlp()  # before the update check can start downloading a new one
        try:
            trash.tidy()  # local things that have been in the Trash for 30 days go for good
        except OSError:
            pass
        if state.auto_update:
            start_background(check_for_updates)
        warm_up()
        import audiomix
        audiomix.fix_startup()
        multistream.start_at_launch()  # (2.36.0) multistreaming was on: listen for OBS again
    start_background(after_start)

    # Quit once the window is closed (the page says bye and stops checking in).
    # Minimized windows check in rarely, so the plain-silence timeout is long.
    last_tick = time.time()
    waiting_said = False
    while True:
        time.sleep(0.5)
        now = time.time()
        if windows.IS_MAC:
            macwindow.remember()  # (where the window is, for next time)
            if macwindow.alive():  # (a Mac can pause the page's timers while it's hidden: the window is still open)
                state.set(last_ping=now)
        if now - last_tick > 30:
            # The PC was asleep, so the window couldn't check in. That's not closing it.
            state.set(last_ping=now)
        last_tick = now
        # (Mac: a closed window's page can keep checking in for a while, so the window's own word counts)
        closed = state.closed_at and (state.last_ping < state.closed_at or (windows.IS_MAC and macwindow.gone())) \
            and now - state.closed_at > 3
        silent = now - state.last_ping > 180
        if state.quit or ((closed or silent) and not state.busy):
            break
        if (closed or silent) and not waiting_said:  # (why it's still running with no window: in the log)
            waiting_said = True
            print("Window closed; finishing first:", {k: bool(v) for k, v in (
                ("checking", state.checking), ("update", state.app_update_progress is not None), ("queue", queue.busy),
                ("files", local_files.busy), ("resolve", resolvetools.get().busy), ("waveform", waveform.busy()),
                ("library", sfx.library.busy), ("multistream", multistream.live()))}, flush=True)

    server.shutdown()
    try:
        os.remove(PORT_FILE)
    except OSError:
        pass
    appwindow.close()
    macwindow.close()
    sfx.presence.bye()  # not "online" any more
    windows.stop_helpers()  # ffmpeg can keep running after the app if it isn't told to stop
    gameservers.shut_down()  # (3.14.0) game servers save their worlds and stop
    clean_up()
    if state.installer:
        updater.run_installer(state.installer)


if __name__ == "__main__":
    main()
