"""(phone 1.6) Lets the VaultHub phone app use this PC: send it a link to download, add a game from
Steam (the phone can't ask Steam itself) and control OBS from the phone. (phone 1.7) Also the Stream deck
(clip, mic), the Mixer (the Audio page's volumes) and stream health.

While you're logged in, this PC says hello to the database every few seconds ("lelons_pc"). The answer
holds the jobs your phone left for it. When your phone has the OBS card or the "send to PC" sheet open,
the PC says hello faster and adds what OBS is doing, so the phone can show it.
Only your own account's phones can leave jobs for this PC (the database checks that).
"""
import socket
import threading
import time
import uuid

SLOW = 12  # seconds between hellos while no phone looks ((3.25.0) was 8: Supabase's free plan)
FAST = 1.5  # while your phone looks

_started = False
_handlers = {}  # kind -> function(data) -> short text for the phone


def start(on_link):
    """on_link(url, fmt) starts a download and returns what to tell the phone."""
    global _started
    if _started:
        return
    _started = True
    _handlers["link"] = lambda d: on_link(d.get("url"), d.get("fmt"))
    _handlers["game"] = _game
    _handlers["obs"] = _obs
    threading.Thread(target=_loop, daemon=True, name="phone-link").start()


def _pc_id():
    import settings

    saved = settings.load().get("phone_pc_id")
    try:
        return str(uuid.UUID(str(saved)))
    except (ValueError, TypeError):
        new = str(uuid.uuid4())
        settings.save(phone_pc_id=new)
        return new


def _game(data):
    import games

    result = games.games.add(str(data.get("url") or "")[:500], str(data.get("note") or "")[:300])
    if result.get("added"):
        return "Added " + (result["added"][0].get("info") or {}).get("name", "the game")
    if result.get("already"):
        return "Already on the list"
    return "Couldn't add it"


def _obs(data):
    import obsctl

    action = str(data.get("action") or "")
    if action in _DECK:  # (phone 1.7) the Stream deck and the Mixer ride along as "obs" jobs (no new database setup)
        return _DECK[action](data)
    obsctl.state()  # (connects if it isn't yet)
    for _ in range(20):
        if obsctl._conn and obsctl._conn.alive and obsctl._state.get("connected"):
            break
        time.sleep(0.25)
    obsctl.do(str(data.get("action") or ""), data)
    return "Done"


# ---------------------------------------------------------------- (phone 1.7) Stream deck, Mixer, stream health

def _deck_clip(data):
    """The Stream deck's "Clip that": the same as pressing your clip key (VaultHub's recorder, or OBS)."""
    import replays

    replays.clip_now()
    last = replays.last()
    if last.get("ok") is False:
        raise ValueError(last.get("text") or "Couldn't save the clip.")
    return "Clipped! " + (last.get("text") or "")


def _mic():
    import audiomix

    b = audiomix.backend.board()
    return next((d for d in b["inputs"] if d.get("default")), None)


def _deck_mic(data):
    """Mute or unmute your mic (the one Windows uses), for every app at once."""
    import audiomix

    d = _mic()
    if not d:
        raise ValueError("No mic found on your PC.")
    muted = bool(data["muted"]) if "muted" in data else not d["muted"]
    audiomix.backend.set_device(d["id"], muted=muted)
    _audio_cache[0] = 0
    return "Mic muted" if muted else "Mic on"


def _num(v):
    return None if v is None else max(0.0, min(1.0, float(v)))


def _audio_set(data):
    """The Mixer: {what: app/dev/route/preset, key/id, volume, muted}."""
    import audiomix

    what = str(data.get("what") or "")
    if what == "app":
        audiomix.backend.set_app(str(data.get("key") or ""), _num(data.get("volume")), data.get("muted"))
    elif what == "dev":
        audiomix.backend.set_device(str(data.get("id") or ""), _num(data.get("volume")), data.get("muted"))
    elif what == "route":
        audiomix.backend.set_app_device(str(data.get("key") or ""), str(data.get("id") or ""))
    elif what == "preset":
        audiomix.use_preset(str(data.get("id") or ""))
    else:
        raise ValueError("This PC doesn't know that yet. Update VaultHub.")
    _audio_cache[0] = 0
    return "Done"


_DECK = {"deck-clip": _deck_clip, "deck-mic": _deck_mic, "audio-set": _audio_set}
_audio_cache = [0, None]  # (looked at, what we saw): the board takes a moment, so look at most every 3 s


def _audio_status():
    import audiomix

    if _audio_cache[1] is not None and time.time() - _audio_cache[0] < 3:
        return _audio_cache[1]
    try:
        b = audiomix.backend.board()
        p = audiomix.prefs()
    except Exception as e:  # noqa: BLE001 (not on Windows, no sound devices...)
        return {"error": str(e) or "Can't reach the sound on your PC."}
    names = p["names"]
    order = {k: i for i, k in enumerate(p["order"])}
    r2 = lambda v: round(float(v or 0), 2)  # noqa: E731
    dev = lambda d: {"id": d["id"], "name": (names.get("dev:" + d["id"]) or d.get("name") or d.get("full") or "")[:40],  # noqa: E731
                     "volume": r2(d["volume"]), "muted": bool(d["muted"]), "default": bool(d.get("default"))}
    apps = sorted((a for a in b["apps"] if a["key"] not in p["hidden"]), key=lambda a: order.get(a["key"], 1e6))
    out = {"outputs": [dev(d) for d in b["outputs"] if "dev:" + d["id"] not in p["hidden"]][:6],
           "inputs": [dev(d) for d in b["inputs"] if "dev:" + d["id"] not in p["hidden"]][:6],
           "apps": [{"key": a["key"][:300], "name": (names.get(a["key"]) or a["name"] or "")[:40], "volume": r2(a["volume"]),
                     "muted": bool(a["muted"]), "dev": a["dev"], "own": bool(a.get("own"))} for a in apps][:24],
           "presets": [{"id": x["id"], "name": x["name"][:30]} for x in p["presets"]][:12], "preset": p["preset"]}
    _audio_cache[0], _audio_cache[1] = time.time(), out
    return out


def _health():
    """OBS's stream numbers (the Live page's Stream health), only while streaming."""
    import obsstats

    try:
        s = obsstats.state()
    except Exception:  # noqa: BLE001
        return None
    if not s.get("connected"):
        return None
    return {"streaming": bool(s.get("streaming")), "reconnecting": bool(s.get("reconnecting")), "bitrate": int(s.get("bitrate") or 0),
            "droppedPct": round(float(s.get("droppedPct") or 0), 1), "laggedPct": round(float(s.get("laggedPct") or 0), 1),
            "fps": round(float(s.get("fps") or 0)), "cpu": s.get("cpu") if s.get("cpu") is None else round(float(s["cpu"])),
            "warnings": [str(w.get("text") if isinstance(w, dict) else w)[:120] for w in (s.get("warnings") or [])][:3]}


def _obs_status():
    import obsctl
    import settings

    if not settings.load().get("lv_obs_on", True):
        return {"connected": False, "error": "OBS is turned off in the Live page's Set up."}
    s = obsctl.state()
    return {"connected": bool(s.get("connected")), "error": s.get("error") or "", "scene": s.get("scene") or "",
            "scenes": (s.get("scenes") or [])[:40], "stream": bool(s.get("stream")), "record": bool(s.get("record")),
            "recordPaused": bool(s.get("recordPaused")), "replay": s.get("replay"),
            "inputs": [{"name": i["name"], "muted": bool(i.get("muted"))} for i in (s.get("inputs") or [])[:20]]}


def _run(task, pc):
    import sfx

    fn = _handlers.get(task.get("kind"))
    try:
        if not fn:
            raise ValueError("This PC doesn't know that yet. Update VaultHub.")
        data = task.get("data") if isinstance(task.get("data"), dict) else {}
        ok, result = True, str(fn(data) or "Done")
    except Exception as e:  # noqa: BLE001 (tell the phone what went wrong)
        ok, result = False, str(e) or "Something went wrong."
    try:
        sfx._rpc("lelons_pc", token=sfx.settings.load().get("library_token") or "", what="done", pc=pc,
                 task=task.get("id"), data={"ok": ok, "result": result[:300]})
    except Exception:  # noqa: BLE001
        pass


def _loop():
    import sfx
    import version

    time.sleep(10)
    watch = False
    while True:
        wait = SLOW
        try:
            token = sfx.settings.load().get("library_token") if sfx.configured() else ""
            if token:
                pc = _pc_id()
                status = {"app": version.VERSION}
                if watch:
                    status["obs"] = _obs_status()
                    status["audio"] = _audio_status()  # (phone 1.7)
                    status["health"] = _health()

                answer = sfx._rpc("lelons_pc", token=token, what="hello", pc=pc,
                                  data={"name": socket.gethostname()[:40] or "PC", "status": status}) or {}
                watch = bool(answer.get("watch"))
                for task in answer.get("tasks") or []:
                    threading.Thread(target=_run, args=(task, pc), daemon=True).start()
                if watch or answer.get("tasks"):
                    wait = FAST
        except Exception:  # noqa: BLE001 (no internet, logged out, old database...)
            wait = 30
        time.sleep(wait)
