"""(3.5.0) VaultHub's own clip recorder, so clipping works without OBS (like ShadowPlay or Medal).

While it's on, ffmpeg keeps recording your screen and your PC's sound into small 2-second pieces in a
temp folder, and only the last minute or so is kept (older pieces are written over). When you press
your clip key, the pieces that cover the last N seconds are joined into one clip, without encoding
again, so it takes a moment.

- The picture: Windows' Desktop Duplication (ffmpeg's ddagrab), which also sees most fullscreen games,
  made into video by the graphics card (NVENC on NVIDIA). Falls back to gdigrab and the processor.
- The sound: what you hear, from Windows (loopback.py), fed to ffmpeg. Your mic too, if you pick one.
"""

import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time

import media
import settings

PIECE = 2  # seconds per piece
STUCK = 12  # (3.5.1) no new piece for this long: the recording is stuck, start it again
LENGTHS = (15, 30, 60, 120)
FOLDER = os.path.join(tempfile.gettempdir(), "LelonsConverter", "clip-buffer")
LOW_PRIORITY = 0x00004000  # BELOW_NORMAL_PRIORITY_CLASS: games stay first
test_input = None  # (tests) ffmpeg input args instead of the screen, like ["-re", "-f", "lavfi", "-i", "testsrc2"]

_lock = threading.Lock()
_rec = None


IS_MAC = sys.platform == "darwin"


class Error(Exception):
    pass


def _log(line):
    """(4.0) Why the recorder stopped, in DATA_DIR/cliprec.log (the last 200 lines), so it can be looked at."""
    try:
        path = os.path.join(settings.DATA_DIR, "cliprec.log")
        try:
            with open(path, encoding="utf-8") as f:
                lines = f.read().splitlines()[-199:]
        except OSError:
            lines = []
        lines.append(time.strftime("%Y-%m-%d %H:%M:%S ") + line)
        with open(path, "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
    except OSError:
        pass


def seconds():
    try:
        n = int(settings.load().get("clips_seconds") or 30)
    except (TypeError, ValueError):
        n = 30
    return n if n in LENGTHS else 30


def _avfoundation():
    """(Mac version) ffmpeg's list of the Mac's cameras/screens and microphones: ([(index, name)], [(index, name)])."""
    try:
        out = subprocess.run([media.ffmpeg(), "-hide_banner", "-f", "avfoundation", "-list_devices", "true", "-i", ""],
                             capture_output=True, timeout=15).stderr.decode("utf-8", "replace")
    except (OSError, subprocess.SubprocessError):
        return [], []
    video, audio, part = [], [], None
    for line in out.splitlines():
        if "video devices" in line:
            part = video
        elif "audio devices" in line:
            part = audio
        else:
            m = re.search(r"\[(\d+)\] (.+)$", line)
            if m and part is not None:
                part.append((m[1], m[2].strip()))
    return video, audio


def mics():
    """The microphones ffmpeg can record from (DirectShow names; on a Mac, AVFoundation names)."""
    if IS_MAC:
        return [name for _, name in _avfoundation()[1]]
    if os.name != "nt":
        return []
    try:
        out = subprocess.run([media.ffmpeg(), "-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"],
                             capture_output=True, timeout=15, creationflags=media.NO_WINDOW).stderr.decode("utf-8", "replace")
    except (OSError, subprocess.SubprocessError):
        return []
    return list(dict.fromkeys(re.findall(r'"([^"]+)" \(audio\)', out)))


class Recorder:
    def __init__(self):
        self.stop_now = threading.Event()
        self.proc = None
        self.started = 0.0  # when ffmpeg started (its time 0)
        self.error = ""
        self.how = ""  # "graphics card" / "processor"
        self.running = False
        self.retry_at = 0.0
        self.length = seconds()
        self.thread = threading.Thread(target=self._loop, daemon=True)
        self.thread.start()

    # ---- running ffmpeg, again after a crash

    def _loop(self):
        fails = 0
        # (3.13.1) "dda-gpu" first: the picture stays on the graphics card from capture to video. The old way
        # copied every frame (60 a second) from the card to the processor and back, which can make games
        # stutter even with good FPS. Only for NVIDIA/AMD video makers (they take the card's frames as they are).
        zero_copy = not test_input and media.gpu_encoder() in ("h264_nvenc", "h264_amf")
        modes = (["dda-gpu"] if zero_copy else []) + ["dda", "gdi"] if not IS_MAC else ["mac"]
        upgrade = 300  # (4.0) seconds on a fallback before trying the better way again (longer each time)
        while not self.stop_now.is_set():
            mode = modes[min(fails // 2, len(modes) - 1)]
            began = time.time()
            # (4.0) A fallback used to stay on for good once the better way stumbled twice (seen on a real PC:
            # the copying way, 240 MB instead of 100, for hours). Try the better way again after a while.
            self.retry_at = began + upgrade if mode != modes[0] else 0
            if mode != modes[0]:
                _log(f"using {mode} for now; trying {modes[0]} again in {upgrade // 60} min")
                upgrade = min(upgrade * 3, 7200)
            try:
                self._run(mode)
            except Exception as e:  # noqa: BLE001 (never take the app down)
                self.error = str(e)[:300] or "The recorder stopped."
                _log(f"{mode} stopped after {time.time() - began:.0f} s: {self.error}")
            self.running = False
            if self.stop_now.is_set():
                break
            fails = 0 if time.time() - began > 60 else fails + 1
            if fails >= 6:
                self.error = self.error or "The recorder keeps stopping."
                return
            self.stop_now.wait(min(30, 2 * fails))

    def _video_args(self, mode, encoder):
        # (3.13.1) 60 a second only on the zero-copy path; the copying ways use 30 to go easy on games
        fps = self._fps(mode, encoder)
        height = 1080 if encoder else 720
        if test_input:
            return list(test_input), f"scale=-2:'min({height},ih)'"
        if mode == "mac":  # (Mac version) the main screen through AVFoundation (the Mac asks once: Screen Recording)
            screens = [i for i, name in _avfoundation()[0] if name.lower().startswith("capture screen")]
            if not screens:
                raise Error("VaultHub can't see your screen. Allow it in System Settings > Privacy & Security > Screen Recording.")
            return (["-f", "avfoundation", "-capture_cursor", "1", "-framerate", str(fps), "-i", f"{screens[0]}:none"],
                    f"scale=-2:'min({height},ih)':flags=bilinear,format=yuv420p")
        if mode == "dda-gpu":  # straight into the video maker, at the screen's own size
            return (["-f", "lavfi", "-i", f"ddagrab=output_idx=0:framerate={fps}:draw_mouse=1"], "null")
        if mode == "dda":
            return (["-f", "lavfi", "-i", f"ddagrab=output_idx=0:framerate={fps}:draw_mouse=1"],
                    f"hwdownload,format=bgra,scale=-2:'min({height},ih)':flags=bilinear,format=yuv420p")
        return (["-f", "gdigrab", "-framerate", str(fps), "-draw_mouse", "1", "-i", "desktop"],
                f"scale=-2:'min({height},ih)':flags=bilinear,format=yuv420p")

    @staticmethod
    def _fps(mode, encoder):
        return 60 if encoder and mode == "dda-gpu" else 30

    def _codec(self, encoder, fps=30):
        g = str(fps * PIECE)  # a key picture at the start of every piece
        if encoder == "h264_nvenc":
            return ["-c:v", encoder, "-preset", "p1", "-tune", "ll", "-rc", "vbr", "-cq", "24", "-b:v", "0",
                    "-maxrate", "30M", "-bufsize", "30M", "-g", g, "-bf", "0"]
        if encoder == "h264_qsv":
            return ["-c:v", encoder, "-preset", "veryfast", "-global_quality", "25", "-g", g]
        if encoder == "h264_videotoolbox":  # (Mac version)
            return ["-c:v", encoder, "-realtime", "1", "-b:v", "12M", "-g", g, "-bf", "0", "-allow_sw", "1"]
        if encoder == "h264_amf":
            return ["-c:v", encoder, "-quality", "speed", "-rc", "cqp", "-qp_i", "22", "-qp_p", "24", "-g", g]
        return ["-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency", "-crf", "26", "-g", g]

    def _run(self, mode):
        shutil.rmtree(FOLDER, ignore_errors=True)
        os.makedirs(FOLDER, exist_ok=True)
        s = settings.load()
        encoder = media.gpu_encoder() if not test_input else ""
        self.length = seconds()
        keep = math.ceil(self.length / PIECE) + 4
        video, vf = self._video_args(mode, encoder)
        sound = self._sound_source()
        mic = str(s.get("clips_mic") or "")
        args = [media.ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", *([] if sound else ["-nostdin"]),
                "-thread_queue_size", "512", *video]
        inputs = 1
        if sound:
            args += ["-thread_queue_size", "1024", "-f", "f32le" if sound[0]["kind"] == "f32" else "s16le",
                     "-ar", str(sound[0]["rate"]), "-ac", str(sound[0]["channels"]), "-i", "pipe:0"]
            inputs += 1
        if mic and os.name == "nt" and not test_input:
            args += ["-thread_queue_size", "1024", "-f", "dshow", "-audio_buffer_size", "50", "-i", f"audio={mic}"]
            inputs += 1
        elif mic and IS_MAC and not test_input:  # (Mac version) your mic (a Mac can't record what you hear)
            index = next((i for i, name in _avfoundation()[1] if name == mic), None)
            if index is not None:
                args += ["-thread_queue_size", "1024", "-f", "avfoundation", "-i", f":{index}"]
                inputs += 1
        audio_in = [f"[{i}:a]" for i in range(1, inputs)]
        graph = f"[0:v]{vf}[v]"
        if len(audio_in) == 2:
            graph += f";{audio_in[0]}{audio_in[1]}amix=inputs=2:duration=first:normalize=0[a]"
        elif audio_in:
            graph += f";{audio_in[0]}anull[a]"
        args += ["-filter_complex", graph, "-map", "[v]", *(["-map", "[a]"] if audio_in else []),
                 *self._codec(encoder, self._fps(mode, encoder)), *(["-c:a", "aac", "-b:a", "160k", "-ar", "48000"] if audio_in else []),
                 "-f", "segment", "-segment_time", str(PIECE), "-segment_format", "mpegts", "-segment_wrap", str(keep + 1),
                 "-segment_list", os.path.join(FOLDER, "pieces.csv"), "-segment_list_type", "csv",
                 "-segment_list_size", str(keep), "-reset_timestamps", "0", os.path.join(FOLDER, "piece%03d.ts")]
        flags = media.NO_WINDOW | (LOW_PRIORITY if os.name == "nt" else 0)
        self.proc = subprocess.Popen(args, stdin=subprocess.PIPE if sound else subprocess.DEVNULL,
                                     stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, creationflags=flags)
        media.tie_to_app(self.proc)  # (4.0) never left running after VaultHub ends (it blocked updates)
        self.started = time.time()
        self.how = "graphics card" if encoder else "processor"
        self.error = ""
        self.running = True
        log = []
        threading.Thread(target=lambda: log.extend(self.proc.stderr.read().decode("utf-8", "replace").splitlines()[-6:]),
                         daemon=True).start()
        if sound:
            threading.Thread(target=self._feed, args=(sound,), daemon=True).start()
        while not self.stop_now.is_set() and self.proc.poll() is None:
            self.stop_now.wait(0.5)
            if self.retry_at and time.time() > self.retry_at:  # (4.0) time to try the better way again
                self._end()
                return
            if self._stuck():
                # (3.5.1) A game going fullscreen or changing its size can stop the picture while the
                # sound goes on. Then ffmpeg never starts a new piece and every clip comes out empty
                # (seen on a real PC: one piece grew for hours). Start the recording again.
                self._end()
                raise Error("The picture stopped, so the recorder started again.")
        if self.proc.poll() is None:
            self._end()
        elif not self.stop_now.is_set():
            time.sleep(0.3)
            raise Error(" ".join(log)[-300:] or "The recorder stopped.")

    def _sound_source(self):
        """(format, the capture) for what you hear, or None."""
        if test_input:
            return ({"rate": 48000, "channels": 2, "kind": "f32"}, None)
        if IS_MAC:  # (Mac version) Macs don't let apps record what you hear without an extra add-on
            return None
        try:
            import loopback
            cap = loopback.capture(lambda: not self.stop_now.is_set() and self.proc is not None and self.proc.poll() is None)
            fmt, _ = next(cap)
            return (fmt, cap)
        except Exception:  # noqa: BLE001 (no speakers: clips without sound)
            return None

    def _feed(self, sound):
        """Your PC's sound into ffmpeg. Windows gives nothing while nothing plays, so the quiet parts
        are filled with silence: the sound stays in step with the picture."""
        fmt, cap = sound
        frame = fmt["channels"] * (4 if fmt["kind"] == "f32" else 2)
        rate = fmt["rate"]
        start = time.time()
        sent = 0  # frames
        pipe = self.proc.stdin

        def chunks():
            if cap is None:  # (tests)
                while not self.stop_now.is_set():
                    time.sleep(0.02)
                    yield b""
            else:
                for _, data in cap:
                    yield data
        try:
            for data in chunks():
                behind = int((time.time() - start) * rate) - sent - len(data) // frame
                if behind > rate // 25:  # more than 40 ms missing: silence first
                    pipe.write(bytes(behind * frame))
                    sent += behind
                if data:
                    pipe.write(data)
                    sent += len(data) // frame
                if self.stop_now.is_set() or self.proc.poll() is not None:
                    break
        except (OSError, ValueError):
            pass

    def _last_piece_at(self):
        try:
            return os.path.getmtime(os.path.join(FOLDER, "pieces.csv"))
        except OSError:
            return self.started

    def _stuck(self):
        return self.running and time.time() - max(self.started, self._last_piece_at()) > STUCK

    def kick(self):
        """Stop ffmpeg now; the loop starts it again."""
        p = self.proc
        if p and p.poll() is None:
            try:
                p.kill()
            except OSError:
                pass

    def _end(self):
        p = self.proc
        if not p or p.poll() is not None:
            return
        try:
            if p.stdin:
                p.stdin.close()
        except OSError:
            pass
        try:
            p.wait(3)
        except subprocess.TimeoutExpired:
            p.kill()

    def stop(self):
        self.stop_now.set()
        self._end()

    # ---- saving a clip

    def _pieces(self):
        try:
            with open(os.path.join(FOLDER, "pieces.csv"), encoding="utf-8") as f:
                rows = [line.strip().split(",") for line in f if line.strip()]
            return [(os.path.join(FOLDER, r[0]), float(r[1]), float(r[2])) for r in rows if len(r) >= 3]
        except (OSError, ValueError):
            return []

    def save(self, target):
        """The last `length` seconds into target (an .mp4). Returns its length in seconds."""
        if not self.running or not self.proc or self.proc.poll() is not None:
            raise Error(self.error or "The clip recorder isn't running.")
        if self._stuck() or time.time() - self._last_piece_at() > PIECE * 3 + 2:
            self.kick()
            raise Error("The recorder got stuck, so it's starting again. Clip again in a few seconds.")
        pieces = self._pieces()
        if not pieces:
            raise Error("The recorder just started. Try again in a few seconds.")
        try:  # (where the recording is now: the last piece's end, plus the time since it was written)
            pressed = pieces[-1][2] + max(0.0, time.time() - os.path.getmtime(os.path.join(FOLDER, "pieces.csv")))
        except OSError:
            pressed = pieces[-1][2]
        end = time.time() + PIECE + 2.5
        while time.time() < end and not (pieces and pieces[-1][2] >= pressed - 0.15):
            time.sleep(0.2)
            pieces = self._pieces()
        if not pieces:
            raise Error("The recorder just started. Try again in a few seconds.")
        want = self.length
        use = []
        for p in reversed(pieces):
            if not os.path.isfile(p[0]):
                break
            use.insert(0, p)
            if pressed - p[1] >= want:
                break
        if not use:
            raise Error("The recorder just started. Try again in a few seconds.")
        first = use[0][1]
        skip = max(0.0, pressed - want - first)
        joined = "concat:" + "|".join(p[0] for p in use)
        result = subprocess.run([media.ffmpeg(), "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
                                 "-ss", f"{skip:.2f}", "-i", joined, "-t", str(want), "-c", "copy", "-avoid_negative_ts", "make_zero",
                                 "-movflags", "+faststart", target],
                                capture_output=True, timeout=60, creationflags=media.NO_WINDOW)
        if result.returncode != 0 or not os.path.isfile(target) or os.path.getsize(target) < 1000:
            raise Error("Couldn't put the clip together. Try again.")
        info = media.probe(target)
        if not info.get("video") or (info.get("duration") or 0) < 1:  # (3.5.1) never keep an empty clip
            try:
                os.remove(target)
            except OSError:
                pass
            self.kick()
            raise Error("The clip came out empty, so the recorder is starting again. Clip again in a few seconds.")
        return min(want, pressed - first)


def state():
    r = _rec
    return {"running": bool(r and r.running), "error": (r.error if r else ""), "how": (r.how if r else ""),
            "since": (r.started if r and r.running else 0), "seconds": seconds()}


def wanted():
    s = settings.load()
    return (s.get("clips_source") or "vaulthub") == "vaulthub" and s.get("clips_keep_on") is not False \
        and bool((s.get("clips_key") or {}).get("vk")) and (os.name == "nt" or test_input is not None)


def sync():
    """Start or stop the recorder to match the settings (also when the length changed)."""
    global _rec
    with _lock:
        if wanted():
            if _rec and (not _rec.thread.is_alive() or _rec.length != seconds()):
                _rec.stop()
                _rec = None
            if not _rec:
                _rec = Recorder()
        elif _rec:
            _rec.stop()
            _rec = None
    return state()


def restart():
    global _rec
    with _lock:
        if _rec:
            _rec.stop()
            _rec = None
    return sync()


def save(target):
    r = _rec
    if not r:
        raise Error("The clip recorder is off. Turn it on on the Clips page.")
    return r.save(target)


def stop_all():
    global _rec
    with _lock:
        if _rec:
            _rec.stop()
            _rec = None


if sys.platform != "win32" and os.environ.get("VAULTHUB_TEST_CLIPREC"):
    test_input = ["-re", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30"]
