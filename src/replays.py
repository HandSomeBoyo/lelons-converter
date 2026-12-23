"""(3.4.0) The Clips page: press your key (even in a game) and the last moments are saved as a clip.

(3.5.0) VaultHub records by itself now (cliprec.py), so OBS doesn't need to be open. OBS's Replay
Buffer is still there as a choice ("Record with: OBS"), for people who'd rather use OBS's own recording.

It uses OBS's Replay Buffer: OBS always keeps the last 30 seconds or so in memory, and "save" writes them
to a file. VaultHub asks OBS to save, waits for the file, names it after the game you're playing and moves
it into your clips folder (Videos\\VaultHub Clips unless you pick another one). Everything in that folder
shows on the page, also videos you put there yourself. It all stays on your PC.

The key itself is one of the app's hotkeys (see appwindow.set_hotkeys and ui/clips.js).
"""

import hashlib
import json
import os
import re
import shutil
import sys
import threading
import time

import cliprec
import media
import obsctl
import settings
import windows

INDEX = os.path.join(settings.DATA_DIR, "clips.json")
THUMBS = os.path.join(settings.DATA_DIR, "clip-thumbs")
VIDEO = (".mp4", ".mkv", ".mov", ".flv", ".webm", ".m4v", ".ts")
KEEP_ON_EVERY = 20  # seconds between "is the clip recorder still on?" looks

_lock = threading.Lock()
_busy = threading.Lock()  # one clip at a time
_last = {"at": 0, "ok": None, "text": "", "clip": None, "title": "", "icon": ""}  # the last press (the pop-up shows it)
_watch = None
popup = None  # main.py: popup(show) shows or hides the "Clipped!" pop-up window


class Error(Exception):
    pass


def folder():
    path = settings.load().get("clips_dir") or ""
    if not path or not os.path.isdir(os.path.dirname(path.rstrip("\\/")) or path):
        path = os.path.join(windows.videos_folder(), "VaultHub Clips")
    return path


def _index():
    try:
        with open(INDEX, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_index(data):
    os.makedirs(settings.DATA_DIR, exist_ok=True)
    temp = INDEX + ".new"
    with open(temp, "w", encoding="utf-8") as f:
        json.dump(data, f)
    os.replace(temp, INDEX)


def _id(path):
    return hashlib.sha1(os.path.normcase(os.path.abspath(path)).encode("utf-8", "replace")).hexdigest()[:16]


def _game():
    """The game you're playing right now (the window in front first), or ""."""
    try:
        import gamedetect
        found = gamedetect._pick()
    except Exception:  # noqa: BLE001 (never stop a clip over this)
        return ""
    if not found:
        return ""
    taught = found[2]
    return (taught.get("name") or "") if isinstance(taught, dict) else str(taught or "")


def _safe(name):
    return re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", name).strip(" .")[:60]


# ---------------------------------------------------------------- the page

def source():
    """Who records: "vaulthub" (cliprec.py, the default) or "obs" (OBS's Replay Buffer)."""
    return "obs" if settings.load().get("clips_source") == "obs" else "vaulthub"


def prefs():
    s = settings.load()
    key = s.get("clips_key") if isinstance(s.get("clips_key"), dict) else {}
    return {"keepOn": s.get("clips_keep_on") is not False, "folder": folder(), "source": source(),
            "seconds": cliprec.seconds(), "mic": str(s.get("clips_mic") or ""),
            "key": {"vk": int(key.get("vk") or 0), "mods": int(key.get("mods") or 0)}}


def set_prefs(data):
    changes = {}
    if "keepOn" in data:
        changes["clips_keep_on"] = bool(data["keepOn"])
    if "folder" in data:
        path = str(data["folder"] or "")
        if path and not os.path.isdir(path):
            raise Error("That folder isn't there.")
        changes["clips_dir"] = path
    if data.get("source") in ("vaulthub", "obs"):
        changes["clips_source"] = data["source"]
    if "seconds" in data:
        try:
            n = int(data["seconds"])
        except (TypeError, ValueError):
            n = 0
        if n in cliprec.LENGTHS:
            changes["clips_seconds"] = n
    if "mic" in data:
        changes["clips_mic"] = str(data["mic"] or "")[:200]
    if changes:
        settings.save(**changes)
    if "clips_mic" in changes:
        cliprec.restart()
    else:
        cliprec.sync()
    return prefs()


def status():
    """How clipping is doing, for the page: {"source", "rec": the VaultHub recorder, "obs": OBS (only with OBS)}."""
    src = source()
    return {"source": src, "rec": cliprec.sync(), "obs": obs_state() if src == "obs" else None}


def obs_state():
    """{"obs": reachable, "replay": True on / False off / None not turned on in OBS, "seconds", "error"}."""
    out = {"obs": False, "replay": None, "seconds": 0, "error": ""}
    try:
        status = obsctl.ask_once("GetReplayBufferStatus")
        out.update(obs=True, replay=bool((status or {}).get("outputActive")))
    except obsctl.Error as e:
        text = str(e)
        if "isn't open" in text or "turned off" in text or "password" in text.lower():
            out["error"] = text
        else:  # OBS is there, but its replay buffer isn't turned on in its settings
            out["obs"] = True
    if out["obs"]:
        out["seconds"] = _seconds()
    return out


def _seconds():
    try:
        mode = (obsctl.ask_once("GetProfileParameter", {"parameterCategory": "Output", "parameterName": "Mode"}) or {}).get("parameterValue")
        cat = "AdvOut" if mode == "Advanced" else "SimpleOutput"
        value = (obsctl.ask_once("GetProfileParameter", {"parameterCategory": cat, "parameterName": "RecRBTime"}) or {})
        return int(value.get("parameterValue") or value.get("defaultParameterValue") or 0)
    except (obsctl.Error, TypeError, ValueError):
        return 0


def turn_on():
    """Start OBS's replay buffer. When it isn't turned on in OBS's settings yet, turn that on too (OBS
    only picks that up after it's opened again, so the page then says so)."""
    try:
        obsctl.ask_once("StartReplayBuffer")
        return {**obs_state(), "restart": False}
    except obsctl.Error as e:
        if "isn't open" in str(e) or "turned off" in str(e):
            raise Error(str(e))
    for cat in ("SimpleOutput", "AdvOut"):
        try:
            obsctl.ask_once("SetProfileParameter", {"parameterCategory": cat, "parameterName": "RecRB", "parameterValue": "true"})
        except obsctl.Error:
            pass
    time.sleep(0.5)
    try:
        obsctl.ask_once("StartReplayBuffer")
        return {**obs_state(), "restart": False}
    except obsctl.Error:
        return {**obs_state(), "restart": True}


def clips():
    """Every video in the clips folder, newest first."""
    where = folder()
    try:
        names = [n for n in os.listdir(where) if os.path.splitext(n)[1].lower() in VIDEO
                 and ".part." not in n]  # (a clip being trimmed right now)
    except OSError:
        names = []
    index = _index()
    out, changed = [], False
    for name in names:
        path = os.path.join(where, name)
        try:
            st = os.stat(path)
        except OSError:
            continue
        cid = _id(path)
        meta = index.get(cid)
        if not meta or meta.get("size") != st.st_size:
            info = media.probe(path)
            meta = {**(meta or {}), "size": st.st_size, "seconds": round(info.get("duration") or 0, 1),
                    "w": info.get("width") or 0, "h": info.get("height") or 0,
                    "at": (meta or {}).get("at") or st.st_mtime}
            index[cid] = meta
            changed = True
        out.append({"id": cid, "name": os.path.splitext(name)[0], "file": name, "game": meta.get("game") or "",
                    "at": meta.get("at") or st.st_mtime, "seconds": meta.get("seconds") or 0, "size": st.st_size,
                    "w": meta.get("w") or 0, "h": meta.get("h") or 0, "fav": bool(meta.get("fav"))})
    if changed:
        with _lock:
            _save_index(index)
    out.sort(key=lambda c: -c["at"])
    return out


def path_of(cid):
    where = folder()
    try:
        for name in os.listdir(where):
            if os.path.splitext(name)[1].lower() in VIDEO and _id(os.path.join(where, name)) == cid:
                return os.path.join(where, name)
    except OSError:
        pass
    return None


def thumb(cid):
    """A small picture of the clip (made the first time it's asked for)."""
    if not re.fullmatch(r"[0-9a-f]{16}", str(cid)):  # (3.10.1) only a clip's own id, never a path
        return None
    target = os.path.join(THUMBS, cid + ".jpg")
    if os.path.isfile(target):
        return target
    path = path_of(cid)
    if not path:
        return None
    os.makedirs(THUMBS, exist_ok=True)
    seconds = (_index().get(cid) or {}).get("seconds") or 0
    return target if media.thumbnail(path, target, min(2.0, seconds / 2) if seconds else 1.0) else None


def rename(cid, name):
    path = path_of(cid)
    if not path:
        raise Error("That clip isn't there anymore.")
    name = _safe(str(name or ""))
    if not name:
        raise Error("Give it a name first.")
    target = os.path.join(os.path.dirname(path), name + os.path.splitext(path)[1])
    if os.path.normcase(target) == os.path.normcase(path):
        return
    if os.path.exists(target):
        raise Error("There's already a clip with that name.")
    try:
        os.rename(path, target)
    except OSError:
        raise Error("Couldn't rename it. Is it open in another program?")
    with _lock:
        index = _index()
        meta = index.pop(cid, None)
        if meta:
            index[_id(target)] = meta
            _save_index(index)
    old = os.path.join(THUMBS, cid + ".jpg")
    if os.path.isfile(old):
        try:
            os.replace(old, os.path.join(THUMBS, _id(target) + ".jpg"))
        except OSError:
            pass


def set_fav(cid, on):
    with _lock:
        index = _index()
        if cid in index:
            index[cid]["fav"] = bool(on)
            _save_index(index)


def delete(cid):
    """Into the Recycle Bin, so a wrong click can be undone there."""
    path = path_of(cid)
    if not path:
        return
    if not _recycle(path):
        raise Error("Couldn't delete it. Is it open in another program?")
    with _lock:
        index = _index()
        if index.pop(cid, None) is not None:
            _save_index(index)
    try:
        os.remove(os.path.join(THUMBS, cid + ".jpg"))
    except OSError:
        pass


def trim(cid, start, end, replace=False, vertical=None):
    """(3.25) Keep only start..end (seconds) of a clip. Made again (not cut on keyframes), so it starts on
    the exact frame. replace: the trimmed one takes the clip's place and the old one goes to the Recycle Bin;
    else it's saved next to it as "<name> (trimmed)".
    vertical: {"mode": "crop", "x": 0..1} keeps a 9:16 part of the picture (x = where, left to right), or
    {"mode": "fit"}: the whole picture in the middle over a blurred copy of itself. 1080x1920, for Shorts/TikTok."""
    path = path_of(cid)
    if not path:
        raise Error("That clip isn't there anymore.")
    meta = dict(_index().get(cid) or {})
    whole = float(meta.get("seconds") or media.probe(path).get("duration") or 0)
    start, end = max(0.0, float(start)), float(end)
    if whole:
        end = min(end, whole)
    if end - start < 0.5:
        raise Error("Keep at least half a second.")
    base, ext = os.path.splitext(path)
    ext = ext.lower() if ext.lower() in (".mp4", ".mov", ".mkv") else ".mp4"
    word = "vertical" if vertical else "trimmed"
    if vertical:
        replace = False  # (a vertical one is always a new clip)
    target = f"{base} ({word}){ext}"
    n = 2
    while os.path.exists(target):
        target = f"{base} ({word} {n}){ext}"
        n += 1
    if not vertical:
        picture = ["-map", "0:v:0"]
    elif vertical.get("mode") == "fit":
        picture = ["-filter_complex", "[0:v:0]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,"
                   "boxblur=24:2,eq=brightness=-0.08[bg];[b]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v]", "-map", "[v]"]
    else:
        x = min(1.0, max(0.0, float(vertical.get("x", 0.5))))
        picture = ["-filter_complex", f"[0:v:0]crop=trunc(ih*9/16/2)*2:ih:(iw-trunc(ih*9/16/2)*2)*{x:.4f}:0,"
                   "scale=1080:1920,setsar=1[v]", "-map", "[v]"]
    temp = target + ".part" + ext
    try:
        media.run_video(["-ss", f"{start:.3f}", "-i", path, "-t", f"{end - start:.3f}", *picture, "-map", "0:a?"],
                        ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"], temp, end - start, None)
    except OSError:
        try:
            os.remove(temp)
        except OSError:
            pass
        raise Error("Couldn't trim it. Try again, or check the clip still plays.")
    if replace:
        if not _recycle(path):
            os.remove(temp)
            raise Error("Couldn't swap it in. Is the clip open in another program?")
        target = os.path.splitext(path)[0] + ext
        os.replace(temp, target)
        try:
            os.remove(os.path.join(THUMBS, cid + ".jpg"))
        except OSError:
            pass
    else:
        os.replace(temp, target)
    info = media.probe(target)
    new = {**meta, "size": os.path.getsize(target), "seconds": round(info.get("duration") or 0, 1),
           "w": info.get("width") or meta.get("w") or 0, "h": info.get("height") or meta.get("h") or 0,
           "at": (meta.get("at") or time.time()) + (0 if replace else 0.001)}  # (a copy sits right before the original)
    nid = _id(target)
    with _lock:
        index = _index()
        if replace and nid != cid:
            index.pop(cid, None)
        index[nid] = new
        _save_index(index)
    return {"id": nid}


def _recycle(path):
    if sys.platform == "darwin":  # (3.25) into the Mac's Trash (it was deleted for good)
        name, ext = os.path.splitext(os.path.basename(path))
        try:
            shutil.move(path, os.path.join(os.path.expanduser("~/.Trash"), f"{name} {int(time.time() * 1000)}{ext}"))
            return True
        except OSError:
            return False
    if os.name != "nt":
        try:
            os.remove(path)
            return True
        except OSError:
            return False
    import ctypes
    from ctypes import wintypes

    class SHFILEOPSTRUCTW(ctypes.Structure):
        _fields_ = [("hwnd", wintypes.HWND), ("wFunc", wintypes.UINT), ("pFrom", wintypes.LPCWSTR), ("pTo", wintypes.LPCWSTR),
                    ("fFlags", ctypes.c_ushort), ("fAnyOperationsAborted", wintypes.BOOL), ("hNameMappings", ctypes.c_void_p),
                    ("lpszProgressTitle", wintypes.LPCWSTR)]
    op = SHFILEOPSTRUCTW(wFunc=3, pFrom=os.path.abspath(path) + "\0", fFlags=0x40 | 0x10 | 0x4 | 0x400)  # DELETE; ALLOWUNDO|NOCONFIRMATION|SILENT|NOERRORUI
    return ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op)) == 0 and not os.path.exists(path)


# ---------------------------------------------------------------- the key

def last():
    return dict(_last)


def notice(title, text, icon=""):
    """(3.14.0) The same pop-up, for something else (like "Alex joined your server"). False: no pop-up window."""
    if not popup or _busy.locked():
        return False
    _last.update(at=time.time(), ok=True, text=text, clip=None, title=title, icon=icon)
    try:
        return popup(True) is not False
    except Exception:  # noqa: BLE001
        return False


def _tell(ok, text, clip=None):
    _last.update(at=time.time(), ok=ok, text=text, clip=clip, title="", icon="")
    if popup:
        try:
            popup(True)
        except Exception:  # noqa: BLE001
            pass


def clip_now():
    """The key was pressed: save the last moments. Runs on its own thread; the pop-up tells how it went."""
    if not _busy.acquire(blocking=False):
        return
    try:
        _last.update(at=time.time(), ok=None, text="Saving your clip...", clip=None, title="", icon="")
        if popup:
            popup(True)
        try:
            clip = _save()
        except Error as e:
            return _tell(False, str(e))
        _tell(True, (clip["game"] + " · " if clip["game"] else "") + (f"{round(clip['seconds'])} seconds" if clip["seconds"] else "Saved"), clip)
    finally:
        _busy.release()


def _save():
    game = _game()
    if source() == "vaulthub":
        os.makedirs(cliprec.FOLDER, exist_ok=True)
        part = os.path.join(cliprec.FOLDER, f"clip-{int(time.time() * 1000)}.mp4")
        try:
            cliprec.save(part)
        except cliprec.Error as e:
            raise Error(str(e))
        return _keep(part, game)
    try:
        conn, own = obsctl.connect_once()
    except obsctl.Error as e:
        raise Error("OBS isn't open. Open OBS to clip." if "isn't open" in str(e) else str(e))
    try:
        return _keep(_save_with(conn), game)
    finally:
        if own:
            conn.close()


def _save_with(conn):
    def ask(kind):
        return conn.ask(kind) or {}
    try:
        active = ask("GetReplayBufferStatus").get("outputActive")
    except obsctl.Error:
        raise Error("Turn on the Replay Buffer in OBS first (see the Clips page).")
    if not active:
        try:
            ask("StartReplayBuffer")
        except obsctl.Error:
            raise Error("Turn on the Replay Buffer in OBS first (see the Clips page).")
        raise Error("The clip recorder was off. It's on now, so your next clip works.")
    try:
        before = ask("GetLastReplayBufferReplay").get("savedReplayPath") or ""
    except obsctl.Error:
        before = ""
    try:
        ask("SaveReplayBuffer")
    except obsctl.Error:
        raise Error("OBS couldn't save the clip. Try again.")
    path = ""
    end = time.time() + 20
    while time.time() < end:
        time.sleep(0.3)
        try:
            path = ask("GetLastReplayBufferReplay").get("savedReplayPath") or ""
        except obsctl.Error:
            path = ""
        if path and path != before and os.path.isfile(path):
            break
        path = ""
    if not path:
        raise Error("OBS took too long to save the clip.")
    size = -1  # wait until OBS is done writing it
    for _ in range(25):
        try:
            now = os.path.getsize(path)
        except OSError:
            now = -1
        if now == size and now > 0:
            break
        size = now
        time.sleep(0.3)
    return path


def _keep(path, game):
    """Move OBS's file into the clips folder with a good name, and remember the game."""
    where = folder()
    os.makedirs(where, exist_ok=True)
    stamp = time.strftime("%Y-%m-%d %H.%M.%S")
    base = _safe(f"{game} {stamp}" if game else f"Clip {stamp}") or "Clip"
    ext = os.path.splitext(path)[1].lower() or ".mp4"
    target = os.path.join(where, base + ext)
    n = 2
    while os.path.exists(target):
        target = os.path.join(where, f"{base} ({n}){ext}")
        n += 1
    for _ in range(10):  # OBS may still hold the file for a moment
        try:
            shutil.move(path, target)
            break
        except OSError:
            time.sleep(0.5)
    else:
        target = path  # (couldn't move it: it stays where OBS put it, and shows up there)
    info = media.probe(target)
    meta = {"game": game, "at": time.time(), "size": os.path.getsize(target), "seconds": round(info.get("duration") or 0, 1),
            "w": info.get("width") or 0, "h": info.get("height") or 0}
    cid = _id(target)
    with _lock:
        index = _index()
        index[cid] = meta
        _save_index(index)
    return {"id": cid, "name": os.path.splitext(os.path.basename(target))[0], "path": target, **meta}


# ---------------------------------------------------------------- keep the recorder on

def watch_start():
    """While "Keep it on" is on and you have a clip key, start OBS's replay buffer whenever OBS is open
    and it's off (OBS turns it off every time it closes)."""
    global _watch
    if _watch:
        return
    _watch = threading.Thread(target=_keep_on, daemon=True)
    _watch.start()


def _keep_on():
    while True:
        time.sleep(KEEP_ON_EVERY)
        s = settings.load()
        if s.get("clips_source") != "obs" or s.get("clips_keep_on") is False or not (s.get("clips_key") or {}).get("vk") \
                or s.get("lv_obs_on") is False:
            continue
        try:
            status = obsctl.ask_once("GetReplayBufferStatus")
            if not (status or {}).get("outputActive"):
                obsctl.ask_once("StartReplayBuffer")
        except obsctl.Error:
            pass
