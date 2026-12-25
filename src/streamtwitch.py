"""Twitch for the Live console: chat, viewers, followers, subs, raids and bits.

- Chat is read over Twitch's chat server (IRC), which works with no key at all. Subs, gifted subs,
  raids and bits come through the chat too.
- With a free Twitch "developer app" (dev.twitch.tv, the Live tab's guide) you sign in once. Then
  the app can also write in chat, see new followers, the exact viewer count, and remove messages.
  The sign-in uses Twitch's "device code" way: you type a short code on twitch.tv/activate, so no
  secret is needed and nothing has to listen for a reply.
- Without signing in, the viewer count comes from yt-dlp (the same free way Stream alerts use).
"""

import calendar
import datetime
import json
import random
import re
import socket
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import settings

IRC = ("irc.chat.twitch.tv", 6697)
HELIX = "https://api.twitch.tv/helix/"
ID = "https://id.twitch.tv/oauth2/"
SCOPES = ("chat:read chat:edit moderator:read:followers moderator:manage:chat_messages "
          "moderator:manage:banned_users channel:read:subscriptions bits:read channel:manage:broadcast "
          "clips:edit moderator:manage:chat_settings moderator:manage:shield_mode "
          "channel:read:ads channel:edit:commercial channel:manage:ads "
          # (3.25) channel points sounds, raiding a friend, and shouting out whoever raided you
          "channel:manage:redemptions channel:manage:raids moderator:manage:shoutouts")
POINTS_EVERY = 3  # seconds between looks for new channel points sounds
LOOK_EVERY = 30  # seconds between looks at viewers and followers


class Error(Exception):
    pass


class SignedOut(Error):
    pass


def name_of(text):
    """A Twitch link or name as the plain lowercase name ("" if it isn't one)."""
    text = str(text or "").strip()
    m = re.match(r"^(?:https?://)?(?:www\.|m\.)?twitch\.tv/([A-Za-z0-9_]{1,25})", text)
    name = m.group(1) if m else text.lstrip("@")
    return name.lower() if re.fullmatch(r"[A-Za-z0-9_]{1,25}", name) else ""


def channel_of(s):
    """(3.5.1) The channel the console follows: the name typed in Set up, or else the account you
    signed in with. Before, signing in without typing your name left the console with no channel at all
    (no chat, no live check, and the pre-stream check said "Twitch isn't set up" while you were signed in)."""
    name = name_of(s.get("lv_twitch"))
    if not name and s.get("lv_tw_refresh"):
        name = name_of(s.get("lv_tw_login"))
    return name


def guests_of(names):
    """The friends' channels for co-streaming: plain names, at most 3, no doubles."""
    out = []
    for n in names if isinstance(names, list) else []:
        n = name_of(n)
        if n and n not in out:
            out.append(n)
    return out[:3]


# ---------------------------------------------------------------- the chat lines

def _unescape(value):
    return (value.replace("\\s", " ").replace("\\:", ";").replace("\\\\", "\\").replace("\\r", "\r").replace("\\n", "\n"))


def parse(line):
    """One IRC line as (tags, prefix, command, params). The last param keeps its spaces."""
    tags = {}
    if line.startswith("@"):
        raw, _, line = line[1:].partition(" ")
        for part in raw.split(";"):
            k, _, v = part.partition("=")
            tags[k] = _unescape(v)
    prefix = ""
    if line.startswith(":"):
        prefix, _, line = line[1:].partition(" ")
    head, sep, last = line.partition(" :")
    params = head.split()
    command = params.pop(0) if params else ""
    if sep:
        params.append(last)
    return tags, prefix, command, params


def _parts(text, emotes):
    """The message as pieces: text, and Twitch emotes as pictures (tag: "25:0-4,12-16/1902:6-10")."""
    spots = []
    for group in (emotes or "").split("/"):
        eid, _, places = group.partition(":")
        for place in places.split(","):
            a, _, b = place.partition("-")
            if eid and a.isdigit() and b.isdigit():
                spots.append((int(a), int(b), eid))
    if not spots:
        return [{"t": text}]
    spots.sort()
    chars = list(text)  # Twitch counts by characters (code points), as Python does
    out, at = [], 0
    for a, b, eid in spots:
        if a < at or b >= len(chars):
            continue
        if a > at:
            out.append({"t": "".join(chars[at:a])})
        out.append({"e": "https://static-cdn.jtvnw.net/emoticons/v2/" + eid + "/default/dark/2.0", "t": "".join(chars[a:b + 1])})
        at = b + 1
    if at < len(chars):
        out.append({"t": "".join(chars[at:])})
    return out


def _badges(tags):
    have = {b.partition("/")[0] for b in (tags.get("badges") or "").split(",") if b}
    out = []
    for key, name in (("broadcaster", "host"), ("moderator", "mod"), ("vip", "vip"), ("subscriber", "sub"), ("founder", "sub")):
        if key in have and name not in out:
            out.append(name)
    return out


def to_item(line, own_login=""):
    """A chat line as something for the console (a message, an event, a removal), or None."""
    tags, prefix, command, params = parse(line)
    channel_text = params[1] if len(params) > 1 else ""
    at = int(tags.get("tmi-sent-ts") or time.time() * 1000) / 1000
    who = tags.get("display-name") or prefix.partition("!")[0]
    login = tags.get("login") or prefix.partition("!")[0]
    if command == "PRIVMSG":
        text = channel_text
        action = text.startswith("\x01ACTION ") and text.endswith("\x01")
        if action:
            text = text[8:-1]
        msg = {"type": "msg", "p": "tw", "id": tags.get("id") or f"tw{at}{random.random()}", "user": who, "login": login,
               "userId": tags.get("user-id") or "", "color": tags.get("color") or "", "badges": _badges(tags),
               "text": text, "parts": _parts(text, tags.get("emotes")), "at": at, "me": bool(action),
               "first": tags.get("first-msg") == "1", "sourceId": tags.get("source-id") or ""}
        bits = int(tags.get("bits") or 0)
        if bits:
            return [msg, {"type": "event", "kind": "bits", "p": "tw", "id": "b" + msg["id"], "user": who, "amount": bits,
                          "text": text, "at": at}]
        return [msg]
    if command == "USERNOTICE":
        kind = tags.get("msg-id") or ""
        base = {"type": "event", "p": "tw", "id": tags.get("id") or f"tw{at}", "user": who, "at": at, "text": channel_text}
        if kind in ("sub", "resub"):
            return [{**base, "kind": "sub", "months": int(tags.get("msg-param-cumulative-months") or 1),
                     "tier": (tags.get("msg-param-sub-plan") or "1000")}]
        if kind == "subgift":
            return [{**base, "kind": "gift", "to": tags.get("msg-param-recipient-display-name") or "", "amount": 1,
                     "tier": tags.get("msg-param-sub-plan") or "1000"}]
        if kind == "submysterygift":
            return [{**base, "kind": "gift", "amount": int(tags.get("msg-param-mass-gift-count") or 1),
                     "tier": tags.get("msg-param-sub-plan") or "1000"}]
        if kind == "raid":
            return [{**base, "kind": "raid", "user": tags.get("msg-param-displayName") or who,
                     "login": (tags.get("msg-param-login") or "").lower(),  # (3.25) for the Shout out button
                     "amount": int(tags.get("msg-param-viewerCount") or 0)}]
        if kind in ("announcement",) and channel_text:
            return [{"type": "msg", "p": "tw", "id": base["id"], "user": who, "login": login, "color": tags.get("color") or "",
                     "badges": _badges(tags), "text": channel_text, "parts": _parts(channel_text, tags.get("emotes")),
                     "at": at, "announce": True}]
        return []
    if command == "CLEARMSG":
        return [{"type": "remove", "p": "tw", "id": tags.get("target-msg-id") or ""}]
    if command == "CLEARCHAT" and len(params) > 1:
        return [{"type": "remove", "p": "tw", "login": params[1].lower()}]
    return []


# ---------------------------------------------------------------- Twitch's web API

def _when(text):
    try:
        return calendar.timegm(time.strptime(text or "", "%Y-%m-%dT%H:%M:%SZ"))
    except ValueError:
        return None


def _follow_history(channel, followers):
    """(3.6.0) One follower count per day on this PC, so Home can say how many came this week.
    Returns {"week": n} once there's a count from at least a day ago."""
    s = settings.load()
    hist = s.get("lv_tw_follow_hist")
    if not isinstance(hist, dict) or hist.get("channel") != channel:
        hist = {"channel": channel, "days": {}}
    days = hist["days"]
    today = time.strftime("%Y-%m-%d")
    if days.get(today) != followers:
        days[today] = followers
        for d in sorted(days)[:-40]:  # keep about a month and a bit
            days.pop(d, None)
        settings.save(lv_tw_follow_hist=hist)
    week_ago = time.strftime("%Y-%m-%d", time.localtime(time.time() - 7 * 86400))
    older = [d for d in sorted(days) if d < today]
    if not older:
        return {}
    base = [d for d in older if d >= week_ago] or older[-1:]
    first = base[0]
    return {"week": followers - days[first], "since": first}


def _revoke(client, token):
    try:
        _http(ID + "revoke", {"client_id": client, "token": token})
    except Exception:  # noqa: BLE001 (it's only a courtesy: the token is forgotten here anyway)
        pass


def _http(url, data=None, token=None, client=None, method=None, body=None):
    if body is not None:
        req = urllib.request.Request(url, data=json.dumps(body).encode(), method=method or "POST")
        req.add_header("Content-Type", "application/json")
    else:
        req = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode() if data is not None else None, method=method)
    if token:
        req.add_header("Authorization", "Bearer " + token)
    if client:
        req.add_header("Client-Id", client)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            text = r.read().decode("utf-8")
            return json.loads(text) if text.strip() else {}
    except urllib.error.HTTPError as e:
        try:
            info = json.loads(e.read().decode("utf-8") or "{}")
        except ValueError:
            info = {}
        message = info.get("message") or ""
        if message == "authorization_pending" or message == "slow_down":
            raise Error("pending")
        if e.code == 401 or message in ("Invalid refresh token", "invalid device code"):
            raise SignedOut("Twitch signed the app out. Sign in again on the Live tab.")
        raise Error(message or f"Twitch said no ({e.code}).")
    except (urllib.error.URLError, TimeoutError, OSError):
        raise Error("Can't reach Twitch. Check your internet.")


class Twitch:
    def __init__(self, emit):
        self.emit = emit  # emit(list of items)
        self.lock = threading.Lock()
        self.channel = ""
        self.sock = None
        self.thread = None
        self.looker = None
        self.stop = threading.Event()
        self.status = {"chat": "off", "live": False, "viewers": None, "title": "", "game": "", "started": None,
                       "followers": None, "error": "", "signedIn": False, "login": ""}
        self.access = {"token": "", "until": 0}
        self.refreshing = threading.Lock()
        self.device = None  # the sign-in waiting for the code to be typed
        self.seen_follows = set()
        self.user_id = ""
        self.me_id = ""
        self.anon_until = 0  # (3.5.1) read chat without the sign-in until then
        self.guests = guests_of(settings.load().get("lv_co"))  # (2.42.0) friends' chats shown too (co-streaming)

    # ---- setup

    def config(self):
        s = settings.load()
        return {"channel": channel_of(s), "client": s.get("lv_tw_client") or "",
                "refresh": s.get("lv_tw_refresh") or "", "login": s.get("lv_tw_login") or ""}

    def start(self):
        """Connect to the channel's chat (again, if the channel or the sign-in changed)."""
        c = self.config()
        with self.lock:
            same = self.channel == c["channel"] and self.thread and self.thread.is_alive()
            if same:
                return
            self.stop_now()
            self.channel = c["channel"]
            self.stop = threading.Event()
            self.status.update(chat="off", live=False, viewers=None, followers=None, error="",
                               signedIn=bool(c["refresh"] and c["client"]), login=c["login"])
            self.seen_follows.clear()
            self.user_id = ""
            if not self.channel:
                return
            self.thread = threading.Thread(target=self._chat_loop, args=(self.stop,), daemon=True)
            self.thread.start()
            self.looker = threading.Thread(target=self._look_loop, args=(self.stop,), daemon=True)
            self.looker.start()
            threading.Thread(target=self._points_loop, args=(self.stop,), daemon=True).start()

    def stop_now(self):
        self.stop.set()
        sock, self.sock = self.sock, None
        if sock:
            try:
                sock.close()
            except OSError:
                pass

    def restart(self):
        self.anon_until = 0
        with self.lock:
            self.channel = ""
        self.start()

    # ---- sign in (device code)

    def begin_sign_in(self, client_id):
        client_id = str(client_id or "").strip()
        if not client_id:  # (2.42.0) VaultHub's own Twitch app: nothing to make or paste
            import version
            client_id = getattr(version, "TWITCH_CLIENT_ID", "")
        if not re.fullmatch(r"[a-z0-9]{20,40}", client_id):
            raise Error("That Client ID doesn't look right. It's about 30 letters and numbers, from dev.twitch.tv.")
        r = _http(ID + "device", {"client_id": client_id, "scopes": SCOPES})
        self.device = {"client": client_id, "code": r["device_code"], "every": int(r.get("interval") or 5),
                       "until": time.time() + int(r.get("expires_in") or 1800), "next": 0}
        settings.save(lv_tw_client=client_id)
        return {"userCode": r.get("user_code"), "url": r.get("verification_uri") or "https://www.twitch.tv/activate"}

    def check_sign_in(self):
        """Has the code been typed on twitch.tv/activate yet? True once signed in."""
        d = self.device
        if not d:
            return False
        if time.time() > d["until"]:
            self.device = None
            raise Error("The code ran out. Press Sign in again.")
        if time.time() < d["next"]:
            return False
        d["next"] = time.time() + d["every"]
        try:
            r = _http(ID + "token", {"client_id": d["client"], "scopes": SCOPES, "device_code": d["code"],
                                     "grant_type": "urn:ietf:params:oauth:grant-type:device_code"})
        except Error as e:
            if str(e) == "pending":
                return False
            raise
        self.device = None
        self.access.update(token=r["access_token"], until=time.time() + int(r.get("expires_in") or 3600) - 60)
        who = _http(ID + "validate", token=r["access_token"])
        login = who.get("login") or ""
        settings.save(lv_tw_refresh=r.get("refresh_token") or "", lv_tw_login=login)
        if login and not name_of(settings.load().get("lv_twitch")):
            settings.save(lv_twitch=login)  # (3.5.1) your own channel, so there's nothing to type
        self.me_id = who.get("user_id") or ""
        self.restart()
        return True

    def sign_out(self):
        token, client = self.access.get("token") or "", self.config()["client"]
        settings.save(lv_tw_refresh="", lv_tw_login="")
        self.access.update(token="", until=0)
        self.restart()
        if token and client:  # (2.34.1) tell Twitch too, so the sign-in stops working everywhere
            threading.Thread(target=_revoke, args=(client, token), daemon=True).start()

    def token(self):
        if self.access["token"] and time.time() < self.access["until"]:
            return self.access["token"]
        # (2.38.2) One refresh at a time. Twitch's refresh keys only work once: when the app starts, the
        # chat, the live check and the page all asked at the same moment, so the second one used an
        # already-used key, Twitch said no, and the app forgot the sign-in (often right after an update).
        with self.refreshing:
            if self.access["token"] and time.time() < self.access["until"]:
                return self.access["token"]  # another one just got it
            c = self.config()
            if not (c["client"] and c["refresh"]):
                return ""
            try:
                r = _http(ID + "token", {"client_id": c["client"], "grant_type": "refresh_token", "refresh_token": c["refresh"]})
            except SignedOut:
                if self.config()["refresh"] == c["refresh"]:  # only forget the key that really stopped working
                    settings.save(lv_tw_refresh="")
                    self.status["signedIn"] = False
                raise
            if r.get("refresh_token"):
                settings.save(lv_tw_refresh=r["refresh_token"])  # saved first, so it's never lost
            self.access.update(token=r["access_token"], until=time.time() + int(r.get("expires_in") or 3600) - 60)
            return self.access["token"]

    def _helix(self, path, method=None, body=None, **query):
        c = self.config()
        tok = self.token()
        if not tok:
            raise Error("Sign in to Twitch first.")
        url = HELIX + path + ("?" + urllib.parse.urlencode(query) if query else "")
        return _http(url, token=tok, client=c["client"], method=method, body=body)

    def _ids(self):
        if not self.user_id:
            data = self._helix("users", login=self.channel).get("data") or []
            self.user_id = data[0]["id"] if data else ""
        if not self.me_id:
            self.me_id = (_http(ID + "validate", token=self.token()) or {}).get("user_id") or ""
        return self.user_id, self.me_id

    # ---- channel stats for the Home page (3.6.0)

    def home_stats(self, channel):
        """Followers, subs, picture and the newest past broadcasts of the channel, for Home's Your Twitch.
        Asked at most every 2 minutes; works without the Live console running."""
        cache = getattr(self, "_home", None)
        if cache and cache["channel"] == channel and time.time() - cache["at"] < 120:
            return cache["data"]
        out = {}
        if self.config()["refresh"]:
            try:
                users = self._helix("users", login=channel).get("data") or []
                if users:
                    u = users[0]
                    uid = u["id"]
                    out.update(name=u.get("display_name") or channel, avatar=u.get("profile_image_url") or "",
                               partner=u.get("broadcaster_type") or "")
                    out["followers"] = self._helix("channels/followers", broadcaster_id=uid, first=1).get("total")
                    try:  # only for your own channel (needs the subs permission from the sign-in)
                        out["subs"] = self._helix("subscriptions", broadcaster_id=uid, first=1).get("total")
                    except Error:
                        out["subs"] = None
                    live = (self._helix("streams", user_id=uid).get("data") or [None])[0]
                    out.update(live=bool(live), viewers=(live or {}).get("viewer_count"),
                               title=(live or {}).get("title") or "", game=(live or {}).get("game_name") or "")
                    vids = self._helix("videos", user_id=uid, type="archive", first=3).get("data") or []
                    out["videos"] = [{"title": v.get("title") or "Stream", "url": v.get("url") or "",
                                      "thumbnail": (v.get("thumbnail_url") or "").replace("%{width}", "320").replace("%{height}", "180"),
                                      "views": v.get("view_count"), "length": v.get("duration") or "",
                                      "when": _when(v.get("created_at"))} for v in vids]
            except SignedOut:
                raise
            except Error as e:
                out["error"] = str(e)
        if out.get("followers") is not None:
            out["gained"] = _follow_history(channel, out["followers"])
        self._home = {"channel": channel, "at": time.time(), "data": out}
        return out

    # ---- the Twitch stats page (Live > Twitch stats, 3.6.0)

    def _all_follows(self, uid):
        """When everyone who follows you now started following (newest first). Twitch only tells this to the
        channel owner, 100 at a time, so it's asked at most every 30 minutes and stops after 5,000."""
        cache = getattr(self, "_follows", None)
        if cache and cache["uid"] == uid and time.time() - cache["at"] < 1800:
            return cache["times"], cache["total"]
        times, after, total = [], "", None
        for _ in range(50):
            q = {"broadcaster_id": uid, "first": 100}
            if after:
                q["after"] = after
            r = self._helix("channels/followers", **q)
            total = r.get("total", total)
            times += [t for t in (_when(f.get("followed_at")) for f in r.get("data") or []) if t]
            after = (r.get("pagination") or {}).get("cursor") or ""
            if not after:
                break
        self._follows = {"uid": uid, "at": time.time(), "times": times, "total": total}
        return times, total

    def stats_page(self, channel, days):
        if not self.config()["refresh"]:
            return {"signedIn": False}
        users = self._helix("users", login=channel).get("data") or []
        if not users:
            return {"signedIn": True, "error": "Twitch doesn't know the channel " + channel + "."}
        u = users[0]
        uid = u["id"]
        now = time.time()
        since = now - days * 86400
        out = {"signedIn": True, "name": u.get("display_name") or channel, "login": u.get("login") or channel,
               "avatar": u.get("profile_image_url") or "", "partner": u.get("broadcaster_type") or "",
               "created": _when(u.get("created_at"))}
        try:
            live = (self._helix("streams", user_id=uid).get("data") or [None])[0]
        except Error:
            live = None
        out.update(live=bool(live), viewers=(live or {}).get("viewer_count"), title=(live or {}).get("title") or "",
                   game=(live or {}).get("game_name") or "")
        try:
            times, total = self._all_follows(uid)
        except Error:
            times, total = [], self._helix("channels/followers", broadcaster_id=uid, first=1).get("total")
        out["followers"] = total
        if times and total is not None:
            # followers on each day = the people following now, minus the ones who came after that day
            series, oldest = [], min(times)
            later = sorted(times)
            day = time.mktime(time.localtime(since)[:3] + (0, 0, 0, 0, 0, -1)) + 86400
            j = len(later)
            ends = []
            while day <= now + 86400:
                ends.append(min(day, now))
                day += 86400
            import bisect
            for end in ends:
                if end < oldest and len(times) < (total or 0):
                    continue  # older than the 5,000 newest: not known
                series.append([time.strftime("%Y-%m-%d", time.localtime(end - 1)), total - (j - bisect.bisect_right(later, end))])
            out["series"] = series
            out["gained"] = sum(1 for t in times if t >= since)
        try:
            out["subs"] = self._helix("subscriptions", broadcaster_id=uid, first=1).get("total")
        except Error:
            out["subs"] = None
        try:  # (3.8.1) past streams are extra: a hiccup there no longer hides the whole page
            vids = self._helix("videos", user_id=uid, type="archive", first=20).get("data") or []
        except Error:
            vids = []
        out["videos"] = [{"title": v.get("title") or "Stream", "url": v.get("url") or "",
                          "thumbnail": (v.get("thumbnail_url") or "").replace("%{width}", "320").replace("%{height}", "180"),
                          "views": v.get("view_count"), "length": v.get("duration") or "", "when": _when(v.get("created_at"))}
                         for v in vids]
        start = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(since))
        try:
            clips = self._helix("clips", broadcaster_id=uid, started_at=start, first=8).get("data") or []
        except Error:
            clips = []
        out["clips"] = [{"title": c.get("title") or "Clip", "url": c.get("url") or "", "thumbnail": c.get("thumbnail_url") or "",
                         "views": c.get("view_count"), "by": c.get("creator_name") or "", "seconds": c.get("duration"),
                         "when": _when(c.get("created_at"))} for c in clips]
        return out

    # ---- title and game (2.34.0)

    def info(self):
        """The channel's title and game as they are set now (live or not)."""
        broadcaster, _ = self._ids()
        d = (self._helix("channels", broadcaster_id=broadcaster).get("data") or [{}])[0]
        art = ""
        if d.get("game_id"):
            g = (self._helix("games", id=d["game_id"]).get("data") or [{}])[0]
            art = (g.get("box_art_url") or "").replace("{width}", "104").replace("{height}", "144")
        info = {"title": d.get("title") or "", "game": d.get("game_name") or "", "gameId": d.get("game_id") or "",
                "art": art, "tags": list(d.get("tags") or [])}
        self.status["info"] = info
        return info

    def games(self, query):
        """Twitch categories (games) that match what was typed."""
        query = str(query or "").strip()[:100]
        if not query:
            return []
        data = self._helix("search/categories", query=query, first=8).get("data") or []
        return [{"id": g.get("id") or "", "name": g.get("name") or "",
                 "art": (g.get("box_art_url") or "").replace("52x72", "104x144")} for g in data if g.get("id")]

    def set_info(self, title=None, game_id=None, tags=None):
        c = self.config()
        if c["login"] and c["login"] != self.channel:
            raise Error(f"You're signed in as {c['login']}, but the console shows {self.channel}. Only the channel's owner can change its title.")
        body = {}
        if title is not None:
            title = re.sub(r"\s+", " ", str(title)).strip()
            if not title:
                raise Error("The title can't be empty.")
            body["title"] = title[:140]
        if game_id is not None:
            if not re.fullmatch(r"\d{1,20}", str(game_id)):
                raise Error("Pick a game from the list.")
            body["game_id"] = str(game_id)
        if tags is not None:
            clean = []
            for t in list(tags)[:10]:
                t = re.sub(r"[^\w]", "", str(t), flags=re.UNICODE)[:25]
                if t and t.lower() not in [x.lower() for x in clean]:
                    clean.append(t)
            body["tags"] = clean
        if not body:
            return self.info()
        broadcaster, _ = self._ids()
        try:
            self._helix("channels", method="PATCH", body=body, broadcaster_id=broadcaster)
        except Error as e:
            if "scope" in str(e).lower() or isinstance(e, SignedOut):
                raise Error("Sign in to Twitch again (Set up > Twitch) so the app may change your title and game.")
            raise
        return self.info()

    # ---- clips and chat modes (2.34.0)

    def _needs(self, call, what):
        try:
            return call()
        except Error as e:
            if "scope" in str(e).lower() or isinstance(e, SignedOut):
                raise Error(f"Sign in to Twitch again (Set up > Twitch) so the app may {what}.")
            raise

    def clip(self):
        """Clips the last 30 seconds or so of the stream."""
        broadcaster, _ = self._ids()
        try:
            r = self._needs(lambda: self._helix("clips", method="POST", body={}, broadcaster_id=broadcaster), "make clips")
        except Error as e:
            if "not live" in str(e).lower() or "offline" in str(e).lower():
                raise Error("You can only clip while you're live.")
            raise
        d = (r.get("data") or [{}])[0]
        if not d.get("id"):
            raise Error("Twitch didn't make the clip. Try again in a moment.")
        return {"id": d["id"], "url": "https://clips.twitch.tv/" + d["id"], "edit": d.get("edit_url") or ""}

    def chat_modes(self):
        broadcaster, me = self._ids()
        d = (self._needs(lambda: self._helix("chat/settings", broadcaster_id=broadcaster, moderator_id=me), "change chat modes").get("data") or [{}])[0]
        try:
            shield = (self._helix("moderation/shield_mode", broadcaster_id=broadcaster, moderator_id=me).get("data") or [{}])[0].get("is_active")
        except Error:
            shield = None  # (an old sign-in without that permission)
        return {"slow": bool(d.get("slow_mode")), "slowWait": d.get("slow_mode_wait_time") or 30,
                "followers": bool(d.get("follower_mode")), "followersFor": d.get("follower_mode_duration") or 0,
                "emotes": bool(d.get("emote_mode")), "subs": bool(d.get("subscriber_mode")),
                "unique": bool(d.get("unique_chat_mode")), "shield": shield}

    def set_chat_modes(self, change):
        broadcaster, me = self._ids()
        body = {}
        if "slow" in change:
            body["slow_mode"] = bool(change["slow"])
            if change["slow"]:
                body["slow_mode_wait_time"] = max(3, min(120, int(change.get("slowWait") or 30)))
        if "followers" in change:
            body["follower_mode"] = bool(change["followers"])
            if change["followers"]:
                body["follower_mode_duration"] = max(0, min(129600, int(change.get("followersFor") or 0)))
        for key, name in (("emotes", "emote_mode"), ("subs", "subscriber_mode"), ("unique", "unique_chat_mode")):
            if key in change:
                body[name] = bool(change[key])
        if body:
            self._needs(lambda: self._helix("chat/settings", method="PATCH", body=body, broadcaster_id=broadcaster, moderator_id=me), "change chat modes")
        if "shield" in change:
            self._needs(lambda: self._helix("moderation/shield_mode", method="PUT", body={"is_active": bool(change["shield"])},
                                            broadcaster_id=broadcaster, moderator_id=me), "turn on Shield Mode")
        return self.chat_modes()

    # ---- ads (2.36.0)

    def ad_schedule(self):
        """When Twitch runs the next ad break, how long it is, snoozes left and pre-roll free time."""
        broadcaster, _ = self._ids()
        d = (self._needs(lambda: self._helix("channels/ads", broadcaster_id=broadcaster), "see your ad breaks").get("data") or [{}])[0]

        def when(v):
            # (3.0) Twitch's docs say these are dates ("2026-11-21T15:04:05+00:00"), but the API has sent plain
            # Unix seconds too. Both work now: a date used to count as "no ad planned".
            if v in (None, "", 0, "0"):
                return 0
            try:
                return int(float(v))
            except (TypeError, ValueError):
                pass
            try:
                text = str(v).strip().replace("Z", "+00:00")
                return int(datetime.datetime.fromisoformat(text).timestamp())
            except ValueError:
                return 0
        return {"next": when(d.get("next_ad_at")), "last": when(d.get("last_ad_at")), "length": int(d.get("duration") or 0),
                "prerollFree": int(d.get("preroll_free_time") or 0), "snoozes": int(d.get("snooze_count") or 0),
                "snoozeRefill": when(d.get("snooze_refresh_at"))}

    def run_ad(self, length):
        broadcaster, _ = self._ids()
        length = min((30, 60, 90, 120, 150, 180), key=lambda x: abs(x - int(length or 180)))
        try:
            r = self._needs(lambda: self._helix("channels/commercial", method="POST",
                                                body={"broadcaster_id": broadcaster, "length": length}), "run ads")
        except Error as e:
            if "live" in str(e).lower():
                raise Error("You can only run ads while you're live.")
            raise
        d = (r.get("data") or [{}])[0]
        return {"length": int(d.get("length") or length), "retryAfter": int(d.get("retry_after") or 0),
                "message": d.get("message") or ""}

    def snooze_ad(self):
        broadcaster, _ = self._ids()
        try:
            r = self._needs(lambda: self._helix("channels/ads/schedule/snooze", method="POST", body={}, broadcaster_id=broadcaster),
                            "snooze ads")
        except Error as e:
            if "snooze" in str(e).lower() or "429" in str(e):
                raise Error("No snoozes left right now. Twitch gives you a new one every hour.")
            raise
        d = (r.get("data") or [{}])[0]
        return {"snoozes": int(d.get("snooze_count") or 0)}

    # ---- the chat

    def _chat_loop(self, stop):
        wait = 2
        while not stop.is_set():
            c = self.config()
            try:
                # (3.5.1) After Twitch turned down the sign-in for chat, read the chat without it for a while,
                # so messages still show up (before, it tried the same sign-in again and again and showed nothing).
                tok = self.token() if c["refresh"] and time.time() > self.anon_until else ""
            except Error:
                tok = ""
            try:
                raw = socket.create_connection(IRC, timeout=15)
                sock = ssl.create_default_context().wrap_socket(raw, server_hostname=IRC[0])
                sock.settimeout(360)
                self.sock = sock
                if tok and c["login"]:
                    sock.sendall(f"PASS oauth:{tok}\r\nNICK {c['login']}\r\n".encode())
                else:
                    sock.sendall(f"NICK justinfan{random.randint(10000, 99999)}\r\n".encode())
                sock.sendall(b"CAP REQ :twitch.tv/tags twitch.tv/commands\r\n")
                sock.sendall(f"JOIN #{self.channel}\r\n".encode())
                for g in self.guests:
                    if g != self.channel:
                        sock.sendall(f"JOIN #{g}\r\n".encode())
                self.status.update(chat="on", error="", chatAs=c["login"] if tok and c["login"] else "")
                if tok:
                    self.status["chatNote"] = ""
                wait = 2
                buf = b""
                while not stop.is_set():
                    chunk = sock.recv(65536)
                    if not chunk:
                        break
                    buf += chunk
                    while b"\r\n" in buf:
                        line, buf = buf.split(b"\r\n", 1)
                        text = line.decode("utf-8", "replace")
                        if text.startswith("PING"):
                            sock.sendall(("PONG" + text[4:] + "\r\n").encode())
                            continue
                        _, _, command, params = parse(text)
                        if command == "RECONNECT":
                            raise OSError("reconnect")
                        if command == "NOTICE" and params and any(w in params[-1].lower() for w in ("authentication failed", "improperly formatted auth", "invalid nick")):
                            self.access.update(token="", until=0)
                            self.anon_until = time.time() + 600
                            self.status["chatNote"] = "Reading chat without your sign-in (Twitch said no to it). Sign in again in Set up to write in chat."
                            raise OSError("auth")
                        items = to_item(text)
                        if items:
                            ch = params[0].lstrip("#").lower() if params and params[0].startswith("#") else self.channel
                            for it in items:
                                it["ch"] = ch
                            self.emit(items)
            except (OSError, ssl.SSLError):
                pass
            self.status["chat"] = "off" if stop.is_set() else "reconnecting"
            stop.wait(wait)
            wait = min(wait * 2, 60)

    def set_guests(self, names):
        """(2.42.0) Show these friends' chats too (joins and leaves them right away)."""
        new = [g for g in guests_of(names) if g != self.channel]
        old, self.guests = self.guests, new
        settings.save(lv_co=new)
        sock = self.sock
        if sock:
            try:
                for g in old:
                    if g not in new:
                        sock.sendall(f"PART #{g}\r\n".encode())
                for g in new:
                    if g not in old:
                        sock.sendall(f"JOIN #{g}\r\n".encode())
            except OSError:
                pass
        return new

    def send(self, text, channel=None):
        c = self.config()
        sock = self.sock
        channel = channel or self.channel
        if channel != self.channel and channel not in self.guests:
            raise Error("That chat isn't open in the console.")
        if not (c["refresh"] and c["login"]):
            raise Error("Sign in to Twitch to write in chat.")
        if not sock or self.status.get("chat") != "on":
            raise Error("Twitch chat isn't connected right now. Give it a few seconds.")
        if not self.status.get("chatAs"):
            raise Error("Twitch chat is open for reading only right now. Sign in again in Set up to write in chat.")
        text = re.sub(r"[\r\n]+", " ", str(text or "")).strip()[:500]
        if not text:
            return None
        sock.sendall(f"PRIVMSG #{channel} :{text}\r\n".encode())
        # Twitch doesn't send your own message back, so it's added here.
        item = {"type": "msg", "p": "tw", "id": f"own{time.time()}", "user": c["login"], "login": c["login"],
                "color": "", "badges": ["host"] if c["login"] == channel else [], "text": text,
                "parts": [{"t": text}], "at": time.time(), "own": True, "ch": channel}
        self.emit([item])
        return item

    def moderate(self, action, message_id="", user_id="", login=""):
        broadcaster, me = self._ids()
        if action == "delete":
            self._helix("moderation/chat", method="DELETE", broadcaster_id=broadcaster, moderator_id=me, message_id=message_id)
            return
        if not user_id and login:
            data = self._helix("users", login=login).get("data") or []
            user_id = data[0]["id"] if data else ""
        if not user_id:
            raise Error("Couldn't find that person on Twitch.")
        ban = {"user_id": user_id, "reason": "From VaultHub"}
        if action == "timeout":
            ban["duration"] = 600
        self._helix("moderation/bans", body={"data": ban}, broadcaster_id=broadcaster, moderator_id=me)

    # ---- viewers and followers

    def _look_loop(self, stop):
        first = True
        while not stop.is_set():
            try:
                if self.config()["refresh"]:
                    self._look_signed_in(first)
                else:
                    self._look_public()
                first = False
            except SignedOut as e:
                self.status["error"] = str(e)
            except Error as e:
                self.status["error"] = str(e)
            except Exception:  # noqa: BLE001 (a site changed...)
                pass
            stop.wait(LOOK_EVERY)

    def _look_public(self):
        import live
        info = live._twitch(self.channel)
        self.status.update(live=bool(info), viewers=(info or {}).get("viewers"), title=(info or {}).get("title") or "",
                           started=(info or {}).get("started"), error="")

    def _look_signed_in(self, first):
        broadcaster, me = self._ids()
        data = (self._helix("streams", user_id=broadcaster).get("data") or [None])[0]
        started = None
        if data and data.get("started_at"):
            try:
                started = calendar.timegm(time.strptime(data["started_at"], "%Y-%m-%dT%H:%M:%SZ"))
            except ValueError:
                started = None
        self.status.update(live=bool(data), viewers=(data or {}).get("viewer_count"), title=(data or {}).get("title") or "",
                           game=(data or {}).get("game_name") or "", started=started, error="")
        follows = self._helix("channels/followers", broadcaster_id=broadcaster, first=20)
        self.status["followers"] = follows.get("total")
        new = []
        for f in follows.get("data") or []:
            if f.get("user_id") in self.seen_follows:
                continue
            self.seen_follows.add(f.get("user_id"))
            if not first:
                new.append({"type": "event", "kind": "follow", "p": "tw", "id": "f" + f.get("user_id", ""),
                            "user": f.get("user_name") or f.get("user_login") or "", "at": time.time()})
        if new:
            self.emit(new)


# ---------------------------------------------------------------- (3.25) raids, shout-outs and channel points sounds

def points_settings():
    """{"on": bool, "rewards": {pad key: Twitch reward id}}: the soundboard's own channel points rewards."""
    cp = settings.load().get("lv_cp")
    cp = cp if isinstance(cp, dict) else {}
    rewards = cp.get("rewards") if isinstance(cp.get("rewards"), dict) else {}
    return {"on": bool(cp.get("on")), "rewards": {str(k): str(v) for k, v in rewards.items() if v}}


def _user_id(tw, login):
    login = name_of(login)
    if not login:
        raise Error("That isn't a Twitch name.")
    data = tw._helix("users", login=login).get("data") or []
    if not data:
        raise Error(f"Twitch doesn't know {login}.")
    return data[0]["id"], data[0].get("display_name") or login


def raid(tw, login):
    """Send your viewers to another channel. Twitch counts down about 90 seconds, then they go."""
    broadcaster, _ = tw._ids()
    to, name = _user_id(tw, login)
    try:
        tw._needs(lambda: tw._helix("raids", method="POST", body={}, from_broadcaster_id=broadcaster, to_broadcaster_id=to), "start raids")
    except Error as e:
        low = str(e).lower()
        if "not live" in low or "offline" in low:
            raise Error("You can only raid while you're live.")
        if "already" in low:
            raise Error("A raid is already on its way. Cancel it on Twitch first.")
        raise
    return {"name": name}


def shoutout(tw, login):
    """A Twitch shout-out: chat sees a card with the channel and a Follow button."""
    broadcaster, me = tw._ids()
    to, name = _user_id(tw, login)
    try:
        tw._needs(lambda: tw._helix("chat/shoutouts", method="POST", body={}, from_broadcaster_id=broadcaster,
                                    to_broadcaster_id=to, moderator_id=me), "give shout-outs")
    except Error as e:
        low = str(e).lower()
        if "not live" in low or "offline" in low:
            raise Error("Shout-outs only work while you're live.")
        if "429" in low or "cooldown" in low or "too many" in low:
            raise Error("Twitch allows one shout-out every 2 minutes, and the same channel once an hour.")
        raise
    return {"name": name}


def _points_error(e):
    low = str(e).lower()
    if "partner or affiliate" in low or "affiliate" in low:
        return Error("Channel points need Twitch Affiliate or Partner.")
    if "duplicate" in low:
        return Error("You already have a channel points reward with that name on Twitch. Rename the sound or the reward.")
    return e


def points_sync(tw, on, pads):
    """Make the channel points rewards on Twitch match the soundboard: one reward per sound with a price.
    pads: [{key, name, cost}]. Rewards VaultHub made for sounds that are gone (or with the switch off) are deleted."""
    cp = points_settings()
    rewards = dict(cp["rewards"])
    broadcaster, _ = tw._ids()
    want = {}
    if on:
        for p in pads or []:
            key, cost = str(p.get("key") or ""), int(p.get("cost") or 0)
            if key and cost > 0:
                want[key] = {"title": ("🔊 " + str(p.get("name") or "Sound"))[:45], "cost": max(1, min(10**6, cost)),
                             "is_enabled": True, "is_global_cooldown_enabled": True, "global_cooldown_seconds": 30,
                             "prompt": "Plays this sound on stream"}
    try:
        for key, rid in list(rewards.items()):
            if key not in want:
                try:
                    tw._helix("channel_points/custom_rewards", method="DELETE", broadcaster_id=broadcaster, id=rid)
                except Error:
                    pass  # (deleted on Twitch already)
                rewards.pop(key, None)
        for key, body in want.items():
            rid = rewards.get(key)
            if rid:
                try:
                    tw._needs(lambda: tw._helix("channel_points/custom_rewards", method="PATCH", body=body, broadcaster_id=broadcaster, id=rid),
                              "make channel points rewards")
                    continue
                except Error as e:
                    if "not found" not in str(e).lower() and "404" not in str(e):
                        raise
            r = tw._needs(lambda: tw._helix("channel_points/custom_rewards", method="POST", body=body, broadcaster_id=broadcaster),
                          "make channel points rewards")
            rewards[key] = ((r.get("data") or [{}])[0]).get("id") or ""
    except Error as e:
        settings.save(lv_cp={"on": bool(on and rewards), "rewards": rewards})
        raise _points_error(e)
    settings.save(lv_cp={"on": bool(on), "rewards": {k: v for k, v in rewards.items() if v}})
    return {"on": bool(on), "count": len(rewards)}


def _take_points(tw):
    cp = points_settings()
    if not (cp["on"] and cp["rewards"] and tw.status.get("live") and tw.config()["refresh"]):
        return False
    broadcaster, _ = tw._ids()
    found = []
    for key, rid in cp["rewards"].items():
        data = tw._helix("channel_points/custom_rewards/redemptions", broadcaster_id=broadcaster, reward_id=rid,
                         status="UNFULFILLED", first=20).get("data") or []
        for d in data:
            found.append({"type": "event", "kind": "points", "p": "tw", "id": "cp" + str(d.get("id") or ""), "pad": key,
                          "user": d.get("user_name") or d.get("user_login") or "", "reward": (d.get("reward") or {}).get("title") or "",
                          "amount": (d.get("reward") or {}).get("cost") or 0, "at": time.time()})
        if data:  # (so it doesn't play again, and the viewer sees it went through)
            for d in data:
                try:
                    tw._helix("channel_points/custom_rewards/redemptions", method="PATCH", body={"status": "FULFILLED"},
                              broadcaster_id=broadcaster, reward_id=rid, id=d.get("id") or "")
                except Error:
                    pass
    if found:
        tw.emit(found)
    return True


def _points_loop_of(tw, stop):
    while not stop.is_set():
        busy = False
        try:
            busy = _take_points(tw)
        except Exception:  # noqa: BLE001 (signed out, no internet: try again later)
            busy = False
        stop.wait(POINTS_EVERY if busy else 15)


Twitch._points_loop = _points_loop_of
