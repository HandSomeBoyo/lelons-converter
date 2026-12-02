"""(3.9.0) Streamlabs Desktop instead of OBS.

Streamlabs Desktop has its own remote control (Settings > Remote Control > show details: a token).
VaultHub talks to it on this PC (ws://127.0.0.1:59650/api/websocket, JSON-RPC 2.0).

The rest of VaultHub speaks OBS's language (obs-websocket requests like "SetCurrentProgramScene").
Conn takes those same requests and does them in Streamlabs, and turns Streamlabs' news (scene switched,
stream started...) into the same events OBS sends. So the Live page, Add to OBS buttons, the pre-stream
check and the rest work with either app. Things Streamlabs can't do say so plainly.
"""

import datetime
import json
import socket
import threading
import time

import obsctl
import wsclient

PORT = 59650
NAME = "Streamlabs"
CANT = "Streamlabs Desktop can't do that one. It works with OBS."


class Error(obsctl.Error):  # (so everything that handles OBS saying no handles Streamlabs too)
    pass


def _since(when):
    """Milliseconds since a Streamlabs time (an ISO date), 0 when unknown."""
    if not when:
        return 0
    try:
        t = datetime.datetime.fromisoformat(str(when).replace("Z", "+00:00"))
        return max(0, int((datetime.datetime.now(datetime.timezone.utc) - t).total_seconds() * 1000))
    except ValueError:
        return 0


class Conn:
    """Looks like obsctl._Conn: ask(), read_forever(), close(), alive."""

    def __init__(self, token, on_event=None, port=PORT, timeout=5):
        if not token:
            raise Error("Streamlabs needs its token. Copy it in Streamlabs: Settings > Remote Control > show details.")
        self.ws = wsclient.WebSocket(f"ws://127.0.0.1:{port}/api/websocket", timeout=timeout)
        self.send_lock = threading.Lock()
        self.n = 0
        self.waiting = {}
        self.alive = True
        self.on_event = on_event
        self.reader = None
        self.status = {}  # the newest StreamingService model
        # Before the reader runs: say who we are, one answer at a time.
        ok = self._call_direct("auth", "TcpServerService", [token])
        if ok is False:
            raise Error("Streamlabs said the token is wrong. Copy it again: Settings > Remote Control > show details.")

    # ---------------------------------------------------------------- talking
    def _msg(self, method, resource, args):
        self.n += 1
        return self.n, {"jsonrpc": "2.0", "id": self.n, "method": method, "params": {"resource": resource, "args": list(args or [])}}

    def _call_direct(self, method, resource, args=None):
        rid, msg = self._msg(method, resource, args)
        self.ws.send(json.dumps(msg))
        while True:
            got = json.loads(self.ws.recv())
            if got.get("id") == rid:
                if got.get("error"):
                    if method == "auth":
                        raise Error("Streamlabs said the token is wrong. Copy it again: Settings > Remote Control > show details.")
                    raise Error(str((got["error"] or {}).get("message") or "Streamlabs said no."))
                return got.get("result")

    def call(self, method, resource, *args, timeout=6):
        if not self.reader:
            return self._call_direct(method, resource, args)
        with self.send_lock:
            rid, msg = self._msg(method, resource, args)
            slot = [threading.Event(), None]
            self.waiting[rid] = slot
            self.ws.send(json.dumps(msg))
        if not slot[0].wait(timeout):
            self.waiting.pop(rid, None)
            raise Error("Streamlabs didn't answer.")
        got = slot[1] or {}
        if got.get("error"):
            raise Error(str((got["error"] or {}).get("message") or "Streamlabs said no."))
        return got.get("result")

    def start(self):
        """Read in the background from now on (then many requests can wait at once)."""
        self.reader = threading.Thread(target=self.read_forever, daemon=True)
        self.reader.start()

    def read_forever(self):
        for svc, ev in (("ScenesService", "sceneSwitched"), ("ScenesService", "sceneAdded"), ("ScenesService", "sceneRemoved"),
                        ("StreamingService", "streamingStatusChange"), ("StreamingService", "recordingStatusChange"),
                        ("StreamingService", "replayBufferStatusChange"), ("SourcesService", "sourceUpdated")):
            try:
                rid, msg = self._msg(ev, svc, [])
                self.ws.send(json.dumps(msg))
            except OSError:
                break
        try:
            while self.alive:
                got = json.loads(self.ws.recv())
                res = got.get("result")
                if got.get("id") is not None and got.get("id") in self.waiting:
                    slot = self.waiting.pop(got["id"])
                    slot[1] = got
                    slot[0].set()
                elif isinstance(res, dict) and res.get("_type") == "EVENT":
                    self._news(res.get("resourceId") or "", res.get("data"))
        except (OSError, wsclient.Closed, ValueError, socket.timeout):
            pass
        finally:
            self.alive = False
            for slot in list(self.waiting.values()):
                slot[0].set()

    def close(self):
        self.alive = False
        try:
            self.ws.close()
        except OSError:
            pass

    def _emit(self, kind, data):
        if self.on_event:
            try:
                self.on_event(kind, data)
            except Exception:  # noqa: BLE001
                pass

    def _news(self, what, data):
        """Streamlabs' news, told the way OBS tells it."""
        if what == "ScenesService.sceneSwitched":
            self._emit("CurrentProgramSceneChanged", {"sceneName": (data or {}).get("name") or ""})
        elif what in ("ScenesService.sceneAdded", "ScenesService.sceneRemoved"):
            threading.Thread(target=self._scenes_changed, daemon=True).start()
        elif what == "StreamingService.streamingStatusChange":
            self._emit("StreamStateChanged", {"outputActive": data in ("live", "reconnecting", "starting")})
        elif what == "StreamingService.recordingStatusChange":
            self._emit("RecordStateChanged", {"outputActive": data in ("recording", "starting")})
        elif what == "StreamingService.replayBufferStatusChange":
            if self.status.get("replayBufferStatus") == "saving" and data == "running":
                self._emit("ReplayBufferSaved", {})
            self.status["replayBufferStatus"] = data
            self._emit("ReplayBufferStateChanged", {"outputActive": data in ("running", "saving")})
        elif what == "SourcesService.sourceUpdated" and isinstance(data, dict) and "muted" in data:
            self._emit("InputMuteStateChanged", {"inputName": data.get("name") or "", "inputMuted": bool(data.get("muted"))})

    def _scenes_changed(self):
        try:
            scenes = self.call("getScenes", "ScenesService") or []
            self._emit("SceneListChanged", {"scenes": [{"sceneName": s.get("name")} for s in reversed(scenes)]})
        except Error:
            pass

    # ---------------------------------------------------------------- lookups
    def _scenes(self):
        return [s for s in (self.call("getScenes", "ScenesService") or []) if isinstance(s, dict)]

    def _scene(self, name):
        for s in self._scenes():
            if s.get("name") == name:
                return s
        raise Error(f"Streamlabs has no scene called \"{name}\".")

    def _active(self):
        s = self.call("activeScene", "ScenesService") or {}
        return s if isinstance(s, dict) else {}

    def _sources(self):
        return [s for s in (self.call("getSources", "SourcesService") or []) if isinstance(s, dict)]

    def _source(self, name):
        for s in self._sources():
            if s.get("name") == name:
                return s
        raise Error(f"Streamlabs has no source called \"{name}\".")

    def _audio(self):
        out = self.call("getSourcesForCurrentScene", "AudioService") or []
        return [a for a in out if isinstance(a, dict)]

    def _audio_of(self, name):
        for a in self._audio():
            if a.get("name") == name:
                return a
        raise Error(f"\"{name}\" has no sound in Streamlabs.")

    def _streaming(self):
        m = self.call("getModel", "StreamingService") or {}
        if isinstance(m, dict):
            self.status = m
        return self.status

    @staticmethod
    def _res(obj, kind):
        return obj.get("resourceId") or f'{kind}["{obj.get("id") or obj.get("sourceId")}"]'

    # ---------------------------------------------------------------- OBS requests, done in Streamlabs
    def ask(self, kind, data=None, timeout=6):
        d = data or {}
        if kind == "GetVersion":
            return {"obsVersion": NAME, "app": "streamlabs"}
        if kind in ("GetSceneList", "GetCurrentProgramScene"):
            active = self._active().get("name") or ""
            out = {"currentProgramSceneName": active, "sceneName": active}
            if kind == "GetSceneList":
                out["scenes"] = [{"sceneName": s.get("name"), "sceneIndex": i} for i, s in enumerate(reversed(self._scenes()))]
            return out
        if kind == "SetCurrentProgramScene":
            self.call("makeSceneActive", "ScenesService", self._scene(d.get("sceneName"))["id"])
            return {}
        if kind == "GetStreamStatus":
            m = self._streaming()
            st = m.get("streamingStatus")
            perf = self._perf()
            ms = _since(m.get("streamingStatusTime")) if st in ("live", "reconnecting") else 0
            fps = float(perf.get("frameRate") or 0)
            pct = float(perf.get("percentageDroppedFrames") or 0)
            dropped = int(perf.get("numberDroppedFrames") or 0)
            # Streamlabs gives the dropped share itself: work back to a frame count that matches it
            total = int(dropped / (pct / 100)) if pct and dropped else int(ms / 1000 * fps) if fps else 0
            return {"outputActive": st in ("live", "reconnecting", "starting"), "outputReconnecting": st == "reconnecting",
                    "outputDuration": ms, "outputCongestion": 0, "outputTotalFrames": max(total, dropped), "outputSkippedFrames": dropped,
                    "outputBytes": 0, "kbps": int(float(perf.get("bandwidth") or 0))}
        if kind == "GetRecordStatus":
            m = self._streaming()
            st = m.get("recordingStatus")
            return {"outputActive": st in ("recording", "starting"), "outputPaused": False,
                    "outputDuration": _since(m.get("recordingStatusTime")) if st == "recording" else 0, "outputBytes": 0}
        if kind == "GetReplayBufferStatus":
            return {"outputActive": self._streaming().get("replayBufferStatus") in ("running", "saving")}
        if kind in ("StartStream", "StopStream"):
            live = self._streaming().get("streamingStatus") in ("live", "reconnecting", "starting")
            if live != (kind == "StartStream"):
                self.call("toggleStreaming", "StreamingService")
            return {}
        if kind in ("StartRecord", "StopRecord"):
            rec = self._streaming().get("recordingStatus") in ("recording", "starting")
            if rec != (kind == "StartRecord"):
                self.call("toggleRecording", "StreamingService")
            return {}
        if kind == "StartReplayBuffer":
            self.call("startReplayBuffer", "StreamingService")
            return {}
        if kind == "StopReplayBuffer":
            self.call("stopReplayBuffer", "StreamingService")
            return {}
        if kind == "SaveReplayBuffer":
            self.call("saveReplay", "StreamingService")
            return {}
        if kind == "GetStats":
            perf = self._perf()
            return {"activeFps": perf.get("frameRate") or 0, "cpuUsage": perf.get("CPU"), "renderTotalFrames": 0, "renderSkippedFrames": 0}
        if kind == "GetInputList":
            return {"inputs": [{"inputName": s.get("name"), "inputKind": s.get("type") or ""} for s in self._sources()]}
        if kind == "GetSpecialInputs":
            return {}
        if kind == "GetInputMute":
            return {"inputMuted": bool(self._audio_of(d.get("inputName")).get("muted"))}
        if kind == "SetInputMute":
            a = self._audio_of(d.get("inputName"))
            self.call("setMuted", self._res(a, "AudioSource"), bool(d.get("inputMuted")))
            return {}
        if kind == "GetInputVolume":
            fader = self._audio_of(d.get("inputName")).get("fader") or {}
            return {"inputVolumeMul": fader.get("mul", 1), "inputVolumeDb": fader.get("db", 0)}
        if kind == "SetInputVolume":
            a = self._audio_of(d.get("inputName"))
            if "inputVolumeMul" in d:
                mul = max(0.0, min(1.0, float(d["inputVolumeMul"])))
            else:
                mul = min(1.0, 10 ** (float(d.get("inputVolumeDb") or 0) / 20))
            self.call("setDeflection", self._res(a, "AudioSource"), round(mul ** (1 / 3), 4))  # (Streamlabs' fader is curved)
            return {}
        if kind == "GetSceneItemList":
            scene = self._scene(d.get("sceneName"))
            names = {s.get("id") or s.get("sourceId"): s.get("name") for s in self._sources()}
            items = self.call("getItems", self._res(scene, "Scene")) or []
            return {"sceneItems": [{"sourceName": names.get(i.get("sourceId"), ""), "sceneItemId": i.get("sceneItemId"),
                                    "sceneItemEnabled": bool(i.get("visible", True)), "_res": i.get("resourceId")}
                                   for i in items if isinstance(i, dict)]}
        if kind == "SetSceneItemEnabled":
            scene = self._scene(d.get("sceneName"))
            for i in self.call("getItems", self._res(scene, "Scene")) or []:
                if isinstance(i, dict) and str(i.get("sceneItemId")) == str(d.get("sceneItemId")):
                    self.call("setVisibility", i.get("resourceId"), bool(d.get("sceneItemEnabled")))
                    return {}
            raise Error("That isn't in the scene anymore.")
        if kind == "CreateInput":
            scene = self._scene(d.get("sceneName")) if d.get("sceneName") else self._active()
            kinds = {"browser_source": "browser_source"}
            item = self.call("createAndAddSource", self._res(scene, "Scene"), d.get("inputName"),
                             kinds.get(d.get("inputKind"), d.get("inputKind")), d.get("inputSettings") or {}) or {}
            return {"sceneItemId": item.get("sceneItemId") if isinstance(item, dict) else None}
        if kind == "CreateSceneItem":
            scene = self._scene(d.get("sceneName"))
            src = self._source(d.get("sourceName"))
            item = self.call("addSource", self._res(scene, "Scene"), src.get("sourceId") or src.get("id")) or {}
            return {"sceneItemId": item.get("sceneItemId") if isinstance(item, dict) else None}
        if kind == "SetInputSettings":
            src = self._source(d.get("inputName"))
            self.call("updateSettings", self._res(src, "Source"), d.get("inputSettings") or {})
            return {}
        if kind == "GetInputSettings":
            src = self._source(d.get("inputName"))
            return {"inputSettings": self.call("getSettings", self._res(src, "Source")) or {}, "inputKind": src.get("type")}
        if kind == "PressInputPropertiesButton":
            # Reload a browser source: set its address again
            src = self._source(d.get("inputName"))
            sett = self.call("getSettings", self._res(src, "Source")) or {}
            if sett.get("url"):
                self.call("updateSettings", self._res(src, "Source"), {"url": sett["url"]})
            return {}
        if kind == "SetInputAudioMonitorType":
            # Streamlabs: hear the alert sounds yourself too (1 = monitor and output)
            a = self._audio_of(d.get("inputName"))
            want = {"OBS_MONITORING_TYPE_NONE": 0, "OBS_MONITORING_TYPE_MONITOR_ONLY": 1, "OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT": 2}
            self.call("setSettings", self._res(a, "AudioSource"), {"monitoringType": want.get(d.get("monitorType"), 2)})
            return {}
        if kind == "GetInputAudioMonitorType":
            a = self._audio_of(d.get("inputName"))
            names = {0: "OBS_MONITORING_TYPE_NONE", 1: "OBS_MONITORING_TYPE_MONITOR_ONLY", 2: "OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT"}
            return {"monitorType": names.get(a.get("monitoringType"), "OBS_MONITORING_TYPE_NONE")}
        raise Error(CANT)

    def _perf(self):
        try:
            p = self.call("getModel", "PerformanceService") or {}
            return p if isinstance(p, dict) else {}
        except Error:
            return {}
