"""Watch your own stream inside the Live console, the way viewers see it (picture and sound).

yt-dlp finds the stream's HLS playlist on Twitch or YouTube (free, no keys). The page plays it with
hls.js, and every playlist and video piece goes through this app (/live-hls?u=...), because the
sites don't let other web pages load them directly. Only Twitch and YouTube video addresses pass.
"""

import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import live
import settings

LOG = os.path.join(settings.DATA_DIR, "preview.log")

HOSTS = (".ttvnw.net", ".twitch.tv", ".live-video.net", ".googlevideo.com", ".youtube.com")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"

_lock = threading.Lock()
_found = {}  # page url -> (time, playlist url)
_seen = set()  # (3.8.1) hosts named by a playlist we got from Twitch / YouTube themselves


class Error(Exception):
    pass


def log(text):
    """(3.11.1) A short note of what went wrong with the preview, so the next fix isn't a guess.
    Only addresses' host names go in, never the stream's access token."""
    try:
        if os.path.exists(LOG) and os.path.getsize(LOG) > 256 * 1024:
            os.replace(LOG, LOG + ".old")
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + str(text)[:600].replace("\n", " ") + "\n")
    except OSError:
        pass


def _host(url):
    try:
        return urllib.parse.urlsplit(url).hostname or "?"
    except ValueError:
        return "?"


def allowed(url):
    try:
        u = urllib.parse.urlsplit(url)
    except ValueError:
        return False
    host = (u.hostname or "").lower()
    # (3.8.1) Twitch moved the video pieces to new addresses (like *.playlist.live-video.net), which
    # weren't on the list, so the preview stayed on "Loading". Now any address that Twitch's own
    # playlist points to is fine too.
    return u.scheme == "https" and (any(host.endswith(h) or host == h[1:] for h in HOSTS) or host in _seen)


def source(p, name, fresh=False):
    """The local address of the live playlist for Twitch channel / YouTube video id `name`."""
    if p == "tw" and re.fullmatch(r"\w{2,25}", name or ""):
        page = "https://www.twitch.tv/" + name.lower()
    elif p == "yt" and re.fullmatch(r"[\w-]{11}", name or ""):
        page = "https://www.youtube.com/watch?v=" + name
    else:
        raise Error("Nothing to show yet.")
    with _lock:
        hit = _found.get(page)
    if hit and time.time() - hit[0] < 60 and not fresh:
        return local(hit[1])
    import yt_dlp

    try:
        with yt_dlp.YoutubeDL(live._options()) as ydl:
            info = ydl.extract_info(page, download=False) or {}
    except Exception as e:  # noqa: BLE001 (yt-dlp says "not live" in many ways)
        log(f"find {p}:{name} failed: {type(e).__name__}: {e}")
        raise Error("Twitch isn't showing your stream yet. It can take a minute after you go live." if live._not_live(e) and p == "tw"
                    else "Couldn't find your stream. Are you live?" if live._not_live(e) else "Couldn't load the stream just now.")
    if info.get("is_live") is False:
        log(f"find {p}:{name}: not live yet")
        raise Error("Twitch isn't showing your stream yet. It can take a minute after you go live." if p == "tw" else "You're not live there right now.")
    playlist = ""
    for f in reversed(info.get("formats") or []):  # (best last)
        if "m3u8" in str(f.get("protocol") or ""):
            playlist = f.get("manifest_url") or f.get("url") or ""
            if playlist:
                break
    if not allowed(playlist):
        log(f"find {p}:{name}: no playable playlist ({len(info.get('formats') or [])} formats, host {_host(playlist) if playlist else 'none'})")
        raise Error("Couldn't load the stream just now.")
    log(f"find {p}:{name}: ok, playlist on {_host(playlist)}")
    with _lock:
        _found[page] = (time.time(), playlist)
    return local(playlist)


def local(url):
    try:
        u = urllib.parse.urlsplit(url)
        if u.scheme == "https" and u.hostname and len(_seen) < 2000:
            _seen.add(u.hostname.lower())
    except ValueError:
        pass
    return "/live-hls?u=" + urllib.parse.quote(url, safe="")


NEW_CODECS = re.compile(r'CODECS="[^"]*\b(hvc1|hev1|av01|dvh1)', re.I)


def _plain_variants(lines):
    """(3.5.1) Leaves out the H.265 / AV1 versions of the stream. Twitch makes those for "Enhanced
    Broadcasting" on newer graphics cards, and the app's window often can't play them: the preview
    stayed black on "Loading". Every stream also has normal H.264 versions, which always play."""
    if not any(l.startswith("#EXT-X-STREAM-INF") and not NEW_CODECS.search(l) for l in lines):
        return lines  # (nothing else to play: keep them all)
    out, skip = [], False
    for line in lines:
        if line.startswith("#EXT-X-STREAM-INF"):
            skip = bool(NEW_CODECS.search(line))
            if skip:
                continue
        elif skip and line.strip() and not line.startswith("#"):
            skip = False
            continue
        out.append(line)
    return out


def _rewrite(text, base):
    """Points every address in a playlist back through this app."""
    out = []
    for line in _plain_variants(text.splitlines()):
        s = line.strip()
        if not s:
            out.append(line)
        elif s.startswith("#"):
            out.append(re.sub(r'URI="([^"]+)"', lambda m: f'URI="{local(urllib.parse.urljoin(base, m.group(1)))}"', line))
        else:
            out.append(local(urllib.parse.urljoin(base, s)))
    return "\n".join(out) + "\n"


def fetch(url):
    """(body, content type) of one playlist or video piece."""
    if not allowed(url):
        log(f"blocked address on {_host(url)}")
        raise Error("Not a stream address.")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            final = r.geturl()
            if not allowed(final):
                # (3.11.1) Twitch / YouTube sent us on to another of their video servers. That's fine
                # (the answer must still be a playlist or video, see below), so remember the server.
                if not final.lower().startswith("https://"):
                    log(f"blocked redirect {_host(url)} -> {_host(final)}")
                    raise Error("Not a stream address.")
                local(final)
            body = r.read(64 * 1024 * 1024)
            kind = r.headers.get("Content-Type") or "application/octet-stream"
    except urllib.error.HTTPError as e:
        log(f"fetch {_host(url)}: HTTP {e.code}")
        raise
    except (OSError, ValueError) as e:
        log(f"fetch {_host(url)}: {type(e).__name__}: {e}")
        raise
    if body[:7] == b"#EXTM3U":
        return _rewrite(body.decode("utf-8", "replace"), final).encode(), "application/vnd.apple.mpegurl"
    # (2.34.1) Only video pieces come back through here, never a web page that could act as part of the app.
    kind = kind.split(";")[0].strip().lower()
    if not (kind.startswith(("video/", "audio/")) or kind in ("application/octet-stream", "application/mp4")):
        kind = "application/octet-stream"
    return body, kind
