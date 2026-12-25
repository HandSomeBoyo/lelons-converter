"""The Home page: the crew's YouTube channel (subscribers and newest uploads), and your own stats.

The channel is read with yt-dlp, like a video, so no Google key is needed. YouTube shows
subscribers rounded (like 12.3K), so that's what we get too.
"""

import json
import os
import re
import threading
import time

import downloader
import settings

REFRESH = 5 * 60  # seconds between looks at the channel
RETRY = 60  # after it didn't work
UPLOADS = 3  # newest uploads shown on Home
VIDEOS = 30  # newest videos looked at for the stats (one page of the channel)
on_update = None  # called with (url, info) after each new look, to remember the numbers

_lock = threading.Lock()
_cache = {}  # channel url -> {"at": time, "info": {...} or None, "error": "", "busy": bool}
_profile_only = set()  # channels only seen on someone's profile: not counted in the stats
_slots = threading.Semaphore(2)  # (3.25) at most 2 looks at YouTube at once, so it doesn't slow us down or block us
SAVED = os.path.join(settings.DATA_DIR, "channels.json")  # (3.25) the last numbers, so Home has them at once on start


def _load_saved():
    """The channels as they were last time the app ran: shown right away, then looked at again."""
    try:
        with open(SAVED, encoding="utf-8") as f:
            saved = json.load(f)
    except (OSError, ValueError):
        return
    for url, it in (saved.get("channels") or {}).items():
        if isinstance(it, dict) and isinstance(it.get("info"), dict):
            _cache[url] = {"at": 0, "info": it["info"], "error": "", "busy": False, "checked": it.get("checked") or 0}
            if it.get("profile"):
                _profile_only.add(url)


_save_lock = threading.Lock()


def _save():
    with _save_lock:
        _write()


def _write():
    with _lock:
        data = {"channels": {url: {"info": e["info"], "checked": e["checked"], "profile": url in _profile_only}
                             for url, e in _cache.items() if e["info"]}}
    try:
        os.makedirs(settings.DATA_DIR, exist_ok=True)
        tmp = SAVED + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, separators=(",", ":"))
        os.replace(tmp, SAVED)
    except OSError:
        pass


def warm():
    """On start: look at the channels Home showed last time, so they're fresh before Home is even opened."""
    with _lock:
        urls = [url for url in _cache if url not in _profile_only]
    for url in urls:
        channel(url)


def normalize(text):
    """A channel link (or just @name) as https://www.youtube.com/@name, or None if it isn't one."""
    text = (text or "").strip()
    if re.fullmatch(r"@[\w.\-]{1,100}", text):
        return "https://www.youtube.com/" + text
    found = re.match(r"^(?:https?://)?(?:www\.|m\.)?youtube\.com/(@[^/?#\s]{1,100}|channel/UC[A-Za-z0-9_-]{22}|c/[^/?#\s]{1,100}|user/[^/?#\s]{1,100})", text)
    return "https://www.youtube.com/" + found.group(1) if found else None


def _avatar(info):
    pictures = [t for t in info.get("thumbnails") or [] if "avatar" in str(t.get("id", ""))]
    pictures.sort(key=lambda t: t.get("width") or t.get("preference") or 0)
    return pictures[-1]["url"] if pictures else ""


_SUBS = re.compile(r'"accessibilityLabel":"([\d.,]+)\s*(thousand|million|billion|K|M|B)?\s*subscribers?\b', re.I)
_UNITS = {"k": 1e3, "thousand": 1e3, "m": 1e6, "million": 1e6, "b": 1e9, "billion": 1e9}


def _subs_from_page(ydl, url):
    """(4.0) YouTube's new channel header writes "48" with a little person icon, and the word "subscribers" only in
    the text for screen readers ("48 subscribers, 25 videos"), so yt-dlp misses it. Read it from there instead."""
    try:
        with ydl.urlopen(url + "?hl=en") as page:
            html = page.read(4_000_000).decode("utf-8", "replace")
    except Exception:
        return None
    found = _SUBS.search(html)
    if not found:
        return None
    try:
        number = float(found.group(1).replace(",", ""))
    except ValueError:
        return None
    return int(round(number * _UNITS.get((found.group(2) or "").lower(), 1)))


def _fetch(url):
    """Look at the channel's Videos page: its name, subscribers and newest uploads."""
    import yt_dlp

    options = {"quiet": True, "no_warnings": True, "extract_flat": "in_playlist", "playlistend": VIDEOS,
               "socket_timeout": 20, "js_runtimes": downloader._js_runtimes(),
               "extractor_args": {"youtubetab": {"approximate_date": ["true"]}}}
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(url + "/videos", download=False)
        uploads = []
        for entry in list(info.get("entries") or [])[:VIDEOS]:
            if not entry.get("id"):
                continue
            uploads.append({
                "id": entry["id"],
                "url": f"https://www.youtube.com/watch?v={entry['id']}",
                "title": entry.get("title") or "Untitled video",
                "views": entry.get("view_count"),
                "seconds": int(entry.get("duration") or 0),
                "when": entry.get("timestamp"),
                "thumbnail": f"https://i.ytimg.com/vi/{entry['id']}/mqdefault.jpg",
            })
        subscribers = info.get("channel_follower_count")
        if subscribers is None:
            subscribers = _subs_from_page(ydl, url)
    name = info.get("channel") or info.get("uploader") or info.get("title") or ""
    return {
        "url": url,
        "name": re.sub(r"\s+-\s+Videos$", "", name),
        "handle": info.get("uploader_id") or "",
        "avatar": _avatar(info),
        "subscribers": subscribers,
        "uploads": uploads[:UPLOADS],
        "videos": uploads,
    }


def _exact(url, uploads):
    """The newest upload's exact views and likes (the list only has them rounded). Slow, so done after."""
    import yt_dlp

    options = {"quiet": True, "no_warnings": True, "socket_timeout": 20, "js_runtimes": downloader._js_runtimes()}
    with yt_dlp.YoutubeDL(options) as ydl:
        video = ydl.extract_info(uploads[0]["url"], download=False, process=False)
    uploads[0].update(views=video.get("view_count", uploads[0]["views"]), likes=video.get("like_count"),
                      when=video.get("timestamp") or uploads[0]["when"])


def _refresh(url):
    with _slots:
        try:
            info, error = _fetch(url), ""
        except Exception as e:
            info, error = None, downloader.friendly_error(e)
    with _lock:
        entry = _cache[url]
        old = entry["info"] or {}
        if info and info.get("subscribers") is None and old.get("subscribers") is not None:
            info["subscribers"] = old["subscribers"]  # YouTube left it out this time: keep the last number
        if info and not info.get("avatar") and old.get("avatar"):
            info["avatar"] = old["avatar"]
        entry.update(at=time.time(), busy=False, error=error if not info else "")
        if info:
            entry["info"] = info
            entry["checked"] = time.time()
    if info:
        _save()
    if info and info["uploads"]:
        try:
            with _slots:
                _exact(url, info["uploads"])
            _save()
        except Exception:
            pass
    if info and on_update and url not in _profile_only:
        try:
            on_update(url, info)
        except Exception:
            pass  # only for the stats


def channel(url, stats=True):
    """What's known about the channel right now; looks again in the background when it's old.
    stats=False: a friend's channel on their profile, so its numbers aren't saved for the stats page."""
    if not url:
        return None
    with _lock:
        if stats:
            _profile_only.discard(url)
        elif url not in _cache:
            _profile_only.add(url)
        entry = _cache.setdefault(url, {"at": 0, "info": None, "error": "", "busy": False, "checked": 0})
        wait = REFRESH if entry["info"] and not entry["error"] else RETRY
        if not entry["busy"] and time.time() - entry["at"] > wait:
            entry["busy"] = True
            threading.Thread(target=_refresh, args=(url,), daemon=True).start()
        return {"url": url, "info": entry["info"], "error": entry["error"],
                "loading": entry["busy"] and not entry["info"], "checked": entry["checked"]}


_load_saved()
