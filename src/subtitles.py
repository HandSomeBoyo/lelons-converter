"""Auto subtitles: listens to the speech in a video and writes an .srt file.

Runs on the PC with Whisper (faster-whisper), so nothing is uploaded. The
speech tools (about 50 MB) and the speech model (about 0.5 or 1.6 GB) are
downloaded the first time and kept in DATA_DIR/Speech. The tools come
straight from PyPI as wheels (the same way the app updates yt-dlp), so the
installer stays small.

Also used by the "VaultHub Subtitles" button inside DaVinci Resolve (see
resolve.py): Resolve sends the clips on its timeline, and the subtitles come
back timed to that timeline.
"""

import ctypes
import glob
import hashlib
import io
import os
import re
import shutil
import subprocess
import sys
import threading
import types
import urllib.request
import zipfile

import media
import settings
import updater

SPEECH_DIR = os.path.join(settings.DATA_DIR, "Speech")
ENGINE_VERSION = "1"
ENGINE_DIR = os.path.join(SPEECH_DIR, "engine-" + ENGINE_VERSION)
MODEL_DIR = os.path.join(SPEECH_DIR, "models")
GPU_DIR = os.path.join(SPEECH_DIR, "gpu-1")  # NVIDIA's tools, for listening on the graphics card

# Known-good versions. If one has no wheel for this Python, the newest version is used instead.
PACKAGES = (("numpy", "2.5.4"), ("ctranslate2", "4.9.0"), ("onnxruntime", "1.31.1"), ("tokenizers", "0.23.3"),
            ("faster-whisper", "1.2.1"), ("msvc-runtime", "14.51.36231"))

# NVIDIA's own tools for the graphics card (CUDA 12, cuDNN 9: what the speech engine is built for,
# new enough for RTX 50 cards). Only their .dll files are kept. About 1.3 GB to download.
GPU_PACKAGES = (("nvidia-cuda-runtime-cu12", "12.9.79"), ("nvidia-cublas-cu12", "12.9.1.4"),
                ("nvidia-cudnn-cu12", "9.9.0.52"))

# "quick": good and fairly fast. "best": noticeably better, mostly for other languages than English.
MODELS = {
    "quick": "Systran/faster-whisper-small",
    "best": "mobiuslabsgmbh/faster-whisper-large-v3-turbo",
    # "best" on a graphics card for other languages than English: the full big model (about 3 GB).
    # (For English the one above hears about as well, and is 3 to 5 times faster.)
    "large": "Systran/faster-whisper-large-v3",
}
SAMPLE_RATE = 16000

# Subtitle line styles: (most characters on a line, most lines, longest time on screen)
STYLES = {"normal": (42, 2, 6.0), "short": (26, 1, 2.5)}
LANGUAGES = ("", "en", "no", "sv", "da", "de", "es", "fr")


class Stopped(Exception):
    pass


# ---------------------------------------------------------------- getting the speech tools

_ready_lock = threading.Lock()
_model_cache = {}  # model name -> loaded WhisperModel
_gpu_failed = False  # the graphics card didn't work once: don't keep trying


def _wheel_tags():
    cp = f"cp{sys.version_info[0]}{sys.version_info[1]}"
    return (f"-{cp}-{cp}-win_amd64.whl", "-abi3-win_amd64.whl", "-py3-none-win_amd64.whl", "-none-any.whl")


def _pick_wheel(package, version):
    tags = _wheel_tags()
    for url in (f"https://pypi.org/pypi/{package}/{version}/json", f"https://pypi.org/pypi/{package}/json"):
        files = updater._get_json(url)["urls"]
        for tag in tags:
            found = next((f for f in files if f["packagetype"] == "bdist_wheel" and f["filename"].endswith(tag)), None)
            if found:
                return found
    raise OSError(f"The speech tools aren't available for this PC ({package}).")


def _download(url, size, on_bytes, timeout=60):
    """Download url, calling on_bytes(n) as it goes. Returns the bytes."""
    out = io.BytesIO()
    with updater._get(url, timeout=timeout) as response:
        while True:
            chunk = response.read(1024 * 256)
            if not chunk:
                break
            out.write(chunk)
            on_bytes(len(chunk))
    return out.getvalue()


def engine_ready():
    return os.path.isfile(os.path.join(ENGINE_DIR, "ready"))


def model_ready(model):
    return os.path.isfile(os.path.join(MODEL_DIR, model, "ready"))


def _get_engine(progress):
    if engine_ready():
        return
    wheels = [_pick_wheel(name, version) for name, version in PACKAGES]
    total = sum(w["size"] for w in wheels) or 1
    done = 0
    temp = ENGINE_DIR + ".part"
    shutil.rmtree(temp, ignore_errors=True)
    os.makedirs(os.path.join(temp, "dlls"))
    for wheel in wheels:
        def on_bytes(n):
            nonlocal done
            done += n
            progress("Getting the speech tools ready (only the first time)", done * 100 / total)
        data = _download(wheel["url"], wheel["size"], on_bytes)
        if hashlib.sha256(data).hexdigest() != wheel["digests"]["sha256"]:
            raise OSError("A speech tools download was damaged. Try again.")
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if wheel["filename"].startswith("msvc_runtime"):
                # The Microsoft C++ files the speech tools need, in case this PC doesn't have them.
                for name in z.namelist():
                    if name.lower().endswith(".dll"):
                        with z.open(name) as src, open(os.path.join(temp, "dlls", os.path.basename(name)), "wb") as dst:
                            shutil.copyfileobj(src, dst)
            else:
                z.extractall(temp)
    open(os.path.join(temp, "ready"), "w").close()
    shutil.rmtree(ENGINE_DIR, ignore_errors=True)
    os.replace(temp, ENGINE_DIR)
    # Older engine folders from earlier versions of the app.
    for old in glob.glob(os.path.join(SPEECH_DIR, "engine-*")):
        if old != ENGINE_DIR:
            shutil.rmtree(old, ignore_errors=True)


def _get_model(model, progress):
    if model_ready(model):
        return
    repo = MODELS[model]
    listing = updater._get_json(f"https://huggingface.co/api/models/{repo}/tree/main")
    wanted = [f for f in listing if f.get("type") == "file" and not f["path"].endswith((".md", ".gitattributes"))
              and "/" not in f["path"]]
    total = sum(f.get("size") or 0 for f in wanted) or 1
    done = 0
    folder = os.path.join(MODEL_DIR, model)
    temp = folder + ".part"
    shutil.rmtree(temp, ignore_errors=True)
    os.makedirs(temp)
    for f in wanted:
        url = f"https://huggingface.co/{repo}/resolve/main/{f['path']}"
        request = urllib.request.Request(url, headers={"User-Agent": updater.USER_AGENT})
        with urllib.request.urlopen(request, timeout=60) as response, open(os.path.join(temp, f["path"]), "wb") as out:
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                out.write(chunk)
                done += len(chunk)
                progress("Downloading the speech model (only the first time)", done * 100 / total)
        if f.get("size") and os.path.getsize(os.path.join(temp, f["path"])) != f["size"]:
            raise OSError("The speech model download stopped halfway. Try again.")
    open(os.path.join(temp, "ready"), "w").close()
    shutil.rmtree(folder, ignore_errors=True)
    os.replace(temp, folder)


def has_nvidia():
    """An NVIDIA graphics card with its driver (the driver brings nvcuda.dll)."""
    if os.name != "nt":
        return False
    try:
        ctypes.WinDLL("nvcuda.dll")
        return True
    except OSError:
        return False


def gpu_ready():
    return os.path.isfile(os.path.join(GPU_DIR, "ready"))


def _get_gpu(progress):
    if gpu_ready():
        return
    wheels = [_pick_wheel(name, version) for name, version in GPU_PACKAGES]
    total = sum(w["size"] for w in wheels) or 1
    done = 0
    temp = GPU_DIR + ".part"
    shutil.rmtree(temp, ignore_errors=True)
    os.makedirs(temp)
    download = os.path.join(temp, "download.whl")
    for wheel in wheels:
        # These are big (up to 770 MB), so they go to a file instead of memory.
        digest = hashlib.sha256()
        with updater._get(wheel["url"], timeout=120) as response, open(download, "wb") as out:
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                out.write(chunk)
                digest.update(chunk)
                done += len(chunk)
                progress("Getting the graphics card tools (only the first time, about 1.3 GB)", done * 100 / total)
        if digest.hexdigest() != wheel["digests"]["sha256"]:
            raise OSError("A graphics card tools download was damaged. Try again.")
        with zipfile.ZipFile(download) as z:
            for name in z.namelist():
                if name.lower().endswith(".dll"):
                    with z.open(name) as src, open(os.path.join(temp, os.path.basename(name)), "wb") as dst:
                        shutil.copyfileobj(src, dst)
        os.remove(download)
    open(os.path.join(temp, "ready"), "w").close()
    shutil.rmtree(GPU_DIR, ignore_errors=True)
    os.replace(temp, GPU_DIR)


def _use_gpu_files():
    # Newer cards (like RTX 50) get the engine's graphics code translated for them the first time;
    # a bigger cache keeps that from happening again every time.
    os.environ.setdefault("CUDA_CACHE_MAXSIZE", str(2 ** 31))
    os.add_dll_directory(GPU_DIR)
    os.environ["PATH"] = GPU_DIR + os.pathsep + os.environ.get("PATH", "")
    for name in sorted(os.listdir(GPU_DIR)):
        if name.lower().startswith(("cudart64", "cublaslt64", "cublas64")):
            try:
                ctypes.WinDLL(os.path.join(GPU_DIR, name))
            except OSError:
                pass


def _stub_modules():
    """faster-whisper imports a few big packages it only needs for things the app doesn't use
    (reading files itself, downloading models, progress bars). Small stand-ins keep the download small."""
    for name in ("av", "huggingface_hub"):
        if name not in sys.modules:
            try:
                __import__(name)
            except ImportError:
                sys.modules[name] = types.ModuleType(name)
    try:
        import tqdm  # noqa: F401
    except ImportError:
        class tqdm:
            def __init__(self, *args, **kwargs):
                pass

            def update(self, *args):
                pass

            def close(self):
                pass

            def __enter__(self):
                return self

            def __exit__(self, *args):
                pass

        module, auto = types.ModuleType("tqdm"), types.ModuleType("tqdm.auto")
        module.tqdm = auto.tqdm = tqdm
        module.auto = auto
        sys.modules["tqdm"], sys.modules["tqdm.auto"] = module, auto


def _load_engine():
    if ENGINE_DIR not in sys.path:
        sys.path.insert(0, ENGINE_DIR)
    dlls = os.path.join(ENGINE_DIR, "dlls")
    if os.name == "nt" and os.path.isdir(dlls):
        os.add_dll_directory(dlls)
        for name in ("msvcp140.dll", "msvcp140_1.dll", "msvcp140_2.dll", "vcomp140.dll", "concrt140.dll"):
            path = os.path.join(dlls, name)
            if os.path.isfile(path):
                try:
                    ctypes.WinDLL(path)
                except OSError:
                    pass
    _stub_modules()
    from faster_whisper import WhisperModel

    return WhisperModel


def get_ready(model, progress, gpu=True, language=""):
    """Download what's missing and load the model. progress(text, percent). gpu: use an NVIDIA
    graphics card when there is one (much faster); otherwise, or if it doesn't work, the processor."""
    if model not in MODELS:
        model = "quick"
    global _gpu_failed
    gpu = gpu and not _gpu_failed and has_nvidia()
    if model == "best" and gpu and language and not language.startswith("en"):
        model = "large"
    with _ready_lock:
        cached = _model_cache.get(model)
        if cached and (cached.on_gpu or not gpu):
            return cached
        os.makedirs(SPEECH_DIR, exist_ok=True)
        try:
            _get_engine(progress)
            _get_model(model, progress)
        except (OSError, ValueError, KeyError) as e:
            if isinstance(e, Stopped) or getattr(e, "friendly", False):
                raise
            raise OSError("Couldn't download the speech tools. Check your internet and try again.") from e
        if gpu:
            try:
                _get_gpu(progress)
            except Stopped:
                raise
            except Exception:
                gpu = False  # no graphics card tools this time: the processor still works
        progress("Starting the speech model", 0)
        try:
            WhisperModel = _load_engine()
        except Exception as e:
            shutil.rmtree(ENGINE_DIR, ignore_errors=True)  # a broken download: start over next time
            raise OSError(f"The speech tools didn't start ({type(e).__name__}). Try again; they'll be downloaded fresh.") from e
        loaded = None
        if gpu:
            try:
                _use_gpu_files()
                loaded = WhisperModel(os.path.join(MODEL_DIR, model), device="cuda", compute_type="float16")
                loaded.on_gpu = True
            except Exception:
                loaded = None  # an older card or driver: the processor still works
                _gpu_failed = True
        if loaded is None:
            try:
                # Most of the processor; Windows still puts Resolve and the rest first (see _gentle).
                threads = max(1, min(16, (os.cpu_count() or 4) - 1))
                loaded = WhisperModel(os.path.join(MODEL_DIR, model), device="cpu", compute_type="int8", cpu_threads=threads)
                loaded.on_gpu = False
            except Exception as e:
                shutil.rmtree(os.path.join(MODEL_DIR, model), ignore_errors=True)
                raise OSError(f"The speech tools didn't start ({type(e).__name__}). Try again; they'll be downloaded fresh.") from e
        _model_cache.clear()  # only one model in memory at a time
        _model_cache[model] = loaded
        return loaded


# ---------------------------------------------------------------- listening

# (3.0) Keeps the sound in step with the video. Recordings (OBS most of all) often have tiny holes in
# the sound, or a sound clock that runs a hair fast or slow. Read as it is, the sound gets shorter
# than the video, so every line after a hole came too early, and more so the further into the video.
# This fills the holes with silence and follows the video's clock.
SOUND_IN_STEP = "aresample=async=1000:first_pts=0"


def read_audio(path, start=0.0, length=None, stream=0, on_progress=None):
    """The sound of a file as 16 kHz mono floats (what Whisper listens to)."""
    import numpy as np

    command = [media.ffmpeg(), "-hide_banner", "-nostdin", *(["-ss", f"{start:.3f}"] if start else []), "-i", path,
               *(["-t", f"{length:.3f}"] if length else []), "-map", f"0:a:{stream}?", "-vn", "-ac", "1",
               "-ar", str(SAMPLE_RATE), "-af", SOUND_IN_STEP, "-f", "f32le", "-"]
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=media.NO_WINDOW)
    chunks = []
    try:
        while True:
            chunk = process.stdout.read(SAMPLE_RATE * 4 * 10)
            if not chunk:
                break
            chunks.append(chunk)
            if on_progress:
                on_progress(sum(map(len, chunks)) / 4 / SAMPLE_RATE)
    except BaseException:
        process.kill()
        raise
    finally:
        process.wait()
    data = b"".join(chunks)
    return np.frombuffer(data[: len(data) // 4 * 4], dtype=np.float32)


heard_language = ""  # what the last listen() heard (for exact word timing, English only)


# Things Whisper "hears" in game sound, music or quiet that nobody said (when that's all a piece says).
MADE_UP = re.compile(r"^\W*(thanks?( you)?( so much)?( for watching)?|thank you\W*|please subscribe\W*|"
                     r"(like and )?subscribe\W*|you|bye(\W*bye)?|\.+|music|applause|silence|"
                     r"subtitles? by .*|transcri\w+ by .*)\W*$", re.I)


def _voice_spans(audio):
    """Where a voice is heard (seconds), from the voice finder (it hears voices, not game sound)."""
    try:
        from faster_whisper.vad import VadOptions, get_speech_timestamps

        found = get_speech_timestamps(audio, VadOptions(threshold=0.4, min_silence_duration_ms=250, speech_pad_ms=60))
    except Exception:
        return None
    return [(s["start"] / SAMPLE_RATE, s["end"] / SAMPLE_RATE) for s in found]


def _near_voice(spans, start, end, room=0.3):
    import bisect

    k = bisect.bisect_right([a for a, _b in spans], end + room)
    return any(a < end + room and b > start - room for a, b in spans[max(0, k - 4):k])


def _take(segments, heard, dropped, keep=None, on_each=None):
    """Words from Whisper's pieces, leaving out the made-up ones: pieces that repeat themselves over
    and over (it got stuck) or that are only "Thank you." in the noise, and words it barely heard."""
    for segment in segments:
        text = (segment.text or "").strip()
        stuck = getattr(segment, "compression_ratio", 0) > 2.4
        noise = MADE_UP.match(text) and (getattr(segment, "no_speech_prob", 0) > 0.2 or getattr(segment, "avg_logprob", 0) < -0.7)
        if stuck or noise:
            dropped.append((segment.start, segment.end))
        else:
            for w in segment.words or []:
                if w.word.strip() and (keep or (lambda w: True))(w):
                    heard.append((w.start, w.end, w.word, getattr(w, "probability", 1.0)))
        if on_each:
            on_each(segment)


def _gaps(heard, spans, dropped):
    """Bits where a voice talks for a while but no word was written (or the words were thrown out):
    worth listening to again, on their own."""
    covered = sorted([(w[0] - 0.25, w[1] + 0.25) for w in heard])
    out = []
    for a, b in sorted(spans + dropped):
        t = a
        for c, d in covered:
            if d <= t or c >= b:
                continue
            if c - t >= 1.0:
                out.append((t, c))
            t = max(t, d)
        if b - t >= 1.0:
            out.append((t, b))
    # a bit of sound around each, at least 2 s long, and the ones close together joined up
    clips = []
    for a, b in sorted(out):
        a, b = max(0.0, a - 0.3), b + 0.3
        if b - a < 2.0:
            a, b = max(0.0, (a + b) / 2 - 1.0), (a + b) / 2 + 1.0
        if clips and a <= clips[-1][1] + 0.3:
            clips[-1] = (clips[-1][0], max(clips[-1][1], b))
        else:
            clips.append((a, b))
    return out, clips


def listen(model, audio, language, on_progress, words="", on_partial=None):
    """Words with times: [(start, end, word)]. on_partial(words so far): called as it goes, so the
    page can show the lines while it still listens.

    (3.0) It listens to several pieces at once, on the graphics card too (3 to 5 times faster than one
    after another, same words). If the card runs out of memory, it tries again with fewer at once.
    Then it checks its work: words where nobody talks are left out, and bits where someone talks but
    nothing got written are listened to again, carefully, one at a time."""
    seconds = len(audio) / SAMPLE_RATE
    common = dict(language=language or None, word_timestamps=True, beam_size=5,
                  no_speech_threshold=0.6, log_prob_threshold=-1.0, compression_ratio_threshold=2.4,
                  hotwords=words.strip() or None)  # names and words it should know (spelled the way you want)
    from faster_whisper import BatchedInferencePipeline

    global heard_language
    on_gpu = getattr(model, "on_gpu", False)
    sizes = (16, 8, 4, 1) if on_gpu else (8,)
    for n, batch in enumerate(sizes):
        heard, dropped = [], []
        try:
            if batch == 1:  # (one piece at a time, the old way: needs the least memory)
                segments, _info = model.transcribe(audio, condition_on_previous_text=True, vad_filter=True,
                                                   vad_parameters={"min_silence_duration_ms": 500},
                                                   hallucination_silence_threshold=2.0, **common)
            else:
                # (with times inside each piece: it skips less when lots is said, and the first
                # word of a sentence starts where it's said, not where the piece starts)
                segments, _info = BatchedInferencePipeline(model=model).transcribe(
                    audio, batch_size=batch, vad_filter=True, vad_parameters={"min_silence_duration_ms": 500},
                    without_timestamps=False, language_detection_segments=4, **common)
            heard_language = getattr(_info, "language", "") or language or ""
            on_progress(0)

            def each(segment):
                if on_partial:
                    on_partial(sorted(w[:3] for w in heard))
                if seconds:
                    on_progress(min(95.0, segment.end * 95 / seconds))

            with _gentle():
                _take(segments, heard, dropped, on_each=each)
            break
        except RuntimeError as e:
            if "out of memory" not in str(e).lower() or n == len(sizes) - 1:
                raise
    spans = _voice_spans(audio)
    if spans is not None:
        # Barely heard, or nowhere near a voice: most likely made up.
        heard = [w for w in heard if w[3] >= 0.15 and (w[3] >= 0.6 or _near_voice(spans, w[0], w[1]))]
        gaps, clips = _gaps(heard, spans, dropped)
        if clips:
            heard += _second_look(model, audio, clips, gaps, heard_language or language, words)
    heard.sort()
    return [w[:3] for w in heard]


def _second_look(model, audio, clips, gaps, language, words):
    """Listens again to the bits nothing was written for, each on its own, the careful way (it tries
    a few times if it isn't sure). Keeps only words it's fairly sure of, inside those bits."""
    flat = [round(t, 3) for clip in clips for t in clip]
    try:
        with _gentle():
            segments, _info = model.transcribe(
                audio, language=language or None, word_timestamps=True, beam_size=5, vad_filter=False,
                clip_timestamps=flat, condition_on_previous_text=False, no_speech_threshold=0.6,
                log_prob_threshold=-1.0, compression_ratio_threshold=2.4, hotwords=words.strip() or None)
            found, dropped = [], []
            _take(segments, found, dropped, keep=lambda w: getattr(w, "probability", 1.0) >= 0.3)
    except Exception:
        return []
    return [w for w in found if any(a - 0.2 <= (w[0] + w[1]) / 2 <= b + 0.2 for a, b in gaps)]


class _gentle:
    """While listening, Windows gives the app less of the processor than other programs (like Resolve)."""
    BELOW_NORMAL, NORMAL = 0x4000, 0x20

    def __enter__(self):
        self._set(self.BELOW_NORMAL)

    def __exit__(self, *args):
        self._set(self.NORMAL)

    def _set(self, level):
        if os.name == "nt":
            try:
                ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), level)
            except (AttributeError, OSError):
                pass


# ---------------------------------------------------------------- writing the .srt

def _clock(t):
    t = max(0.0, t)
    ms = int(round(t * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def mark_loud(words, audio):
    """(3.0) Words said a lot louder than the rest (yelling, hype) get marked: (start, end, word, who,
    loud). Measured against how loud that person usually talks, so a quiet mic works the same."""
    import numpy as np

    if not words or not len(audio):
        return [(*w[:4], *([0] * (4 - len(w))), False) for w in words]
    level = []
    for w in words:
        a, b = int(w[0] * SAMPLE_RATE), int(w[1] * SAMPLE_RATE)
        bit = audio[max(0, a):max(a + 1, min(len(audio), b))]
        level.append(20 * np.log10(float(np.sqrt(np.mean(bit ** 2))) + 1e-6) if len(bit) else -120.0)
    usual = float(np.median(level))
    top = float(np.percentile(level, 93)) if len(level) >= 20 else max(level)
    out = []
    for w, db in zip(words, level):
        letters = len(re.sub(r"\W", "", w[2]))
        out.append((*w[:3], w[3] if len(w) > 3 else 0, bool(db >= usual + 9 and db >= top and letters >= 2)))
    return out


# (3.0) Swear words, written as F*** when you pick that (first letter kept so it still reads).
SWEARS = re.compile(r"\b(?:(?:mother)?fuck\w*|f+u+c+k+\w*|shit\w*|bullshit\w*|bitch\w*|cunt\w*|dick(?:head)?s?|cock(?:s|sucker\w*)?|"
                    r"pussy|pussies|bastards?|asshole\w*|whore\w*|slut\w*|wank\w*|twats?|nigg\w*|fag\w*|retard\w*)\b", re.I)


def bleep(text):
    return SWEARS.sub(lambda m: m[0][0] + "\u2217" * min(3, len(m[0]) - 1), text)  # (stars put back in dress())


def dress(text, punct="keep", case="as", swears="keep"):
    """(3.0) How the words are written in Resolve: without . , - ! ? and such (apostrophes inside words
    and decimal points stay), and/or in CAPITALS or small letters."""
    text = text.replace("*", "")  # (the stars that mark a loud word aren't written)
    if swears == "bleep":
        text = bleep(text)
    if punct == "remove":
        text = re.sub(r"(?<=\d)[.,](?=\d)", "\u2024", text)  # 3.5 keeps its point
        text = re.sub(r"(?<=\w)['\u2019](?=\w)", "\u02bc", text)  # don't keeps its '
        text = re.sub(r"[^\w\s\u2024\u02bc\u2217]", " ", text)  # (\u2217: F*** keeps its stars)
        text = text.replace("\u2024", ".").replace("\u02bc", "'")
        text = "\n".join(re.sub(r"[ \t]+", " ", line).strip() for line in text.split("\n"))
        text = "\n".join(line for line in text.split("\n") if line)
    if case == "upper":
        text = text.upper()
    elif case == "lower":
        text = text.lower()
    return text.replace("\u2217", "*")


def word_offsets(start, end, text, heard=None, who=None):
    """(3.0) When each word of a line is said, in seconds from the line's start (for lines that build
    up word by word). From the words it heard when they match the line; otherwise spread by length."""
    words = text.replace("*", "").split()
    if not words:
        return []
    if heard:
        found = [w for w in heard if start - 0.15 <= w[0] < end - 0.05 and (who is None or (w[3] if len(w) > 3 else 0) == who)]
        if len(found) == len(words):
            out, last = [], 0.0
            for k, w in enumerate(found):
                last = 0.0 if k == 0 else max(last, min(end - start - 0.1, w[0] - start))
                out.append(round(last, 3))
            return out
    total = sum(len(w) + 1 for w in words)
    span = max(0.0, end - start - 0.3)
    out, before = [], 0
    for w in words:
        out.append(round(span * before / total, 3))
        before += len(w) + 1
    return out


def make_cues(words, style="normal", per_screen=0):
    """Groups words into subtitles: [(start, end, text)]. per_screen: at most this many words at once
    (0: as many as fit)."""
    width, lines, longest = STYLES.get(style, STYLES["normal"])
    cues, current = [], []

    def flush(keep_tail=False):
        """keep_tail: it got too long, so end it after its last comma or full stop if it has one,
        and start the next subtitle with the words after it ("Hey, | welcome to VaultHub.")."""
        tail = []
        if keep_tail:
            cut = max((i for i, w in enumerate(current[:-1]) if re.search(r"[.!?,;:]$", w[2].strip())), default=-1)
            if cut >= 0:
                tail = current[cut + 1:]
                del current[cut + 1:]
        groups = _split_phrase(current, per_screen) if per_screen and len(current) > per_screen else [current]
        for group in groups if current else []:
            text = _wrap("".join(w[2] for w in group).strip(), width, lines)
            if loud(group[0]):
                text = "*" + text.replace("*", "") + "*"  # (in stars: it pops bigger)
            cues.append([group[0][0], group[-1][1], text, who(group[0])])
        current.clear()
        current.extend(tail)

    def who(w):
        return w[3] if len(w) > 3 else 0

    def loud(w):
        return len(w) > 4 and w[4]

    for word in words:
        # (3.0) a new person talking starts a new line, and a loud word gets a line of its own
        if current and (who(word) != who(current[0]) or loud(word) or loud(current[-1])):
            flush()
        if current:
            text = "".join(w[2] for w in current + [word]).strip()
            gap = word[0] - current[-1][1]
            # A pause ends a line: always after 0.7 s, and after a shorter one once there's a bit on screen.
            if gap > 0.7 or (gap > 0.35 and len(text) > width * 0.4) or \
                    (re.search(r"[.!?]$", current[-1][2].strip()) and len(text) > width * 0.5):
                flush()
            elif len(text) > width * lines or word[1] - current[0][0] > longest:
                flush(keep_tail=True)
        current.append(word)
        if style == "short" and re.search(r"[.!?,]$", word[2].strip()) and (len(current) > 1 or word[1] - word[0] > 0.6):
            flush()
    flush()
    # Keep each subtitle up long enough to read, without running into the next one.
    for i, cue in enumerate(cues):
        nxt = cues[i + 1][0] if i + 1 < len(cues) else cue[1] + 2
        shortest = 0.6 if cue[2].startswith("*") else 0.3 if per_screen == 1 else 0.6 if style == "short" or per_screen else 1.0
        cue[1] = min(max(cue[1] + 0.1, cue[0] + shortest), nxt - 0.02)  # (+0.1: not gone the moment the word ends)
        if 0 < nxt - cue[1] < 0.45:
            cue[1] = nxt - 0.02  # (a tiny gap: stays up until the next one, instead of blinking off)
        if cue[1] <= cue[0]:
            cue[1] = cue[0] + 0.3
    return [tuple(c) for c in cues]


# Words that lean on the word after them: a short subtitle shouldn't end on one ("just in I | mean").
LEANS = set("a an the i i'm i'll i've i'd we he she they and but or so my your his her our their no not very "
            "really if gonna wanna gotta".split())
LEANS_A_BIT = set("to of in on at for with from this that these those is are was were am be as by can could will "
                  "would should do does did don't can't won't".split())


def _split_phrase(words, most):
    """(3.0) "Words on screen": splits one spoken phrase into bits of at most `most` words, where it
    reads well: at commas and little pauses, not after words like "I" or "the", and in bits about as
    long as each other (not 3 + 1)."""
    n = len(words)

    def cut_cost(i):  # cutting after words[i]
        word = words[i][2].strip()
        bare = re.sub(r"[^\w']", "", word.lower())
        ends = re.search(r"[.!?,;:]$", word)
        cost = 0.0 if ends else 3.0 if bare in LEANS else 1.5 if bare in LEANS_A_BIT else 0.0
        if ends:
            cost -= 1.2
        cost -= min(2.0, max(0.0, words[i + 1][0] - words[i][1]) * 6)
        return cost

    best = [0.0] + [None] * n
    back = [0] * (n + 1)
    for j in range(1, n + 1):
        for k in range(max(0, j - most), j):
            if best[k] is None:
                continue
            size = j - k
            cost = best[k] + 2.0 + 0.4 * (most - size) ** 2 / most + (2.0 if size == 1 else 0.0) + \
                (cut_cost(j - 1) if j < n else 0.0)
            if best[j] is None or cost < best[j]:
                best[j], back[j] = cost, k
    groups, j = [], n
    while j:
        groups.append(words[back[j]:j])
        j = back[j]
    return groups[::-1]


def _wrap(text, width, lines):
    if lines == 1 or len(text) <= width:
        return text
    # Two lines about as long as each other.
    words = text.split()
    best, best_score = text, None
    for i in range(1, len(words)):
        a, b = " ".join(words[:i]), " ".join(words[i:])
        score = max(len(a), len(b))
        if best_score is None or score < best_score:
            best, best_score = a + "\n" + b, score
    return best


def write_srt(cues, target):
    with open(target, "w", encoding="utf-8", newline="\r\n") as f:
        for i, (start, end, text, *_who) in enumerate(cues, 1):
            text = text.replace("*", "")
            f.write(f"{i}\n{_clock(start)} --> {_clock(end)}\n{text}\n\n")


# ---------------------------------------------------------------- the whole thing

def _exact(words, audio, exact, report):
    """(3.0) Exact word timing (align.py), for English: lines every word up with the voice."""
    import align

    if not exact or not words or not align.is_english(heard_language):
        return words
    try:
        align.get_ready(report)
        return align.align(words, audio, report)
    except Exception:  # (no internet, or it didn't start: Whisper's times, as before)
        return words


def make_subtitles(parts, target, model="quick", language="", style="normal", on_progress=None, sound_copy=None, gpu=True,
                   words="", find_voice=False, per_screen=0, on_words=None, on_partial=None, speakers=False, exact=True):
    """parts: [(path, from_seconds, length_or_None, at_seconds)]: the bits of sound to listen to and
    where they go in the result (a single file is one part at 0; a Resolve timeline is many).
    on_progress(text, percent). Returns the number of subtitles written."""
    report = on_progress or (lambda text, percent: None)
    whisper = get_ready(model, report, gpu, language)
    import numpy as np

    pieces, total = [], 0.0
    for i, (path, start, length, at, *rest) in enumerate(parts):
        report("Reading the sound", i * 100 / max(1, len(parts)))
        audio = read_audio(path, start, length, stream=rest[0] if rest else 0)
        if length:
            audio = audio[: int(length * SAMPLE_RATE)]
        pieces.append((at, audio))
        total = max(total, at + len(audio) / SAMPLE_RATE)
    if not total:
        raise ValueError("There's no sound to listen to.")
    me = None
    if (find_voice or speakers) and len(pieces) > 1:
        report("Finding your voice", 0)
        me = _voice_track([audio for _at, audio in pieces])
        if find_voice and not speakers and me is not None:
            pieces = [pieces[me]]
    if speakers and len(pieces) > 1:
        # (3.0) Everyone: each sound track is listened to on its own, so every line knows who said it
        # (you are 0, the others 1, 2...).
        order = ([me] if me is not None else []) + [n for n in range(len(pieces)) if n != me]
        where = " on the graphics card" if getattr(whisper, "on_gpu", False) else ""
        heard = []
        for who, n in enumerate(order):
            at, audio = pieces[n]
            track = np.zeros(int(total * SAMPLE_RATE) + 1, dtype=np.float32)
            begin = max(0, int(at * SAMPLE_RATE))
            track[begin:begin + len(audio)] = audio[: len(track) - begin]
            label = "Listening to you" if who == 0 and me is not None else f"Listening to track {n + 1}"
            done = list(heard)
            got = listen(whisper, track, language,
                         lambda p, who=who, label=label: report(label + where, (who * 100 + p) / len(order)), words,
                         (lambda part, done=done, who=who: on_partial(sorted(done + [(*w, who) for w in part]))) if on_partial else None)
            got = _exact(fit_to_speech([(*w, who) for w in got], track), track, exact, report)
            heard += mark_loud(got, track)
        heard.sort()
        if not heard:
            raise ValueError("Couldn't hear any speech in this.")
        if on_words:
            on_words(heard)
        import fixes

        cues = fixes.apply(make_cues(heard, style, per_screen))
        write_srt(cues, target)
        return cues
    mix = np.zeros(int(total * SAMPLE_RATE) + 1, dtype=np.float32)
    for at, audio in pieces:
        begin = max(0, int(at * SAMPLE_RATE))
        end = min(len(mix), begin + len(audio))
        mix[begin:end] += audio[: end - begin]  # clips on several tracks play at the same time
    peak = float(np.max(np.abs(mix))) if len(mix) else 0.0
    if peak > 1.0:  # several sound tracks added up: turn it down instead of cutting off the loud bits
        mix /= peak
    if sound_copy:
        _save_wav(mix, sound_copy)  # for the subtitle editor, when there's no single file to play
    where = " on the graphics card" if getattr(whisper, "on_gpu", False) else ""
    heard = listen(whisper, mix, language, lambda percent: report("Listening" + where, percent), words, on_partial)
    if not heard:
        raise ValueError("Couldn't hear any speech in this.")
    report("Matching the timing to your voice", 99)
    heard = mark_loud(_exact(fit_to_speech(heard, mix), mix, exact, report), mix)
    if on_words:
        on_words(heard)  # (kept, so "Words on screen" can change later without listening again)
    import fixes

    cues = fixes.apply(make_cues(heard, style, per_screen))
    write_srt(cues, target)
    return cues


def _voice_track(tracks):
    """Which sound track has your voice: the one with the most speech that stands out the most from
    the sound around it (a mic track is quiet between words; game sound and music aren't)."""
    import numpy as np
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    best, best_score = None, 0.0
    for n, audio in enumerate(tracks):
        if not len(audio):
            continue
        sample = audio[: SAMPLE_RATE * 600]  # the first 10 minutes say enough
        speech = get_speech_timestamps(sample, VadOptions(min_silence_duration_ms=300))
        if not speech:
            continue
        mask = np.zeros(len(sample), dtype=bool)
        for s in speech:
            mask[s["start"]:s["end"]] = True
        share = mask.mean()
        talking = float(np.sqrt(np.mean(sample[mask] ** 2)))
        rest = float(np.sqrt(np.mean(sample[~mask] ** 2))) if (~mask).any() else 0.0
        score = share * talking / (rest + 1e-4)
        if score > best_score:
            best, best_score = n, score
    return best


def _fix_long_words(words):
    """(3.0) Where it can't make out what's said (everyone talking at once, cheering), Whisper stretches
    a word over the whole unclear bit. Two kinds:
    - a word right after the one before it, but really said seconds later: it keeps its end (where it
      was said) and starts just before that, so it doesn't show up early;
    - any other long word: it keeps its start and ends after about the time it takes to say it, so it
      doesn't hang on screen until the speech is clear again."""
    out = []
    for i, (start, end, text, *rest) in enumerate(words):
        letters = len(re.sub(r"\W", "", text))
        usual = min(1.2, 0.3 + 0.08 * max(1, letters))  # about how long saying it takes, with some room
        if end - start > usual + 0.6:
            after_last = out and start - out[-1][1] < 0.15
            if after_last:
                start = end - usual
            else:
                end = start + usual
        out.append((start, end, text, *rest))
    return out


def fit_to_speech(words, audio):
    """(3.0) Whisper's word times are rough: a word often hangs on into the quiet after it, or starts
    before the voice does. A voice finder (it hears voices, not game sound or music) marks where you
    really talk; each word is kept inside that, and the last word before a pause ends where your
    voice stops, so lines leave with you and pauses stay pauses."""
    words = _fix_long_words(words)
    if not words or not len(audio):
        return words
    try:
        from faster_whisper.vad import VadOptions, get_speech_timestamps

        found = get_speech_timestamps(audio, VadOptions(threshold=0.4, min_silence_duration_ms=150, speech_pad_ms=40))
    except Exception:  # (an old speech engine without it: keep Whisper's times)
        return words
    spans = [(s["start"] / SAMPLE_RATE, s["end"] / SAMPLE_RATE) for s in found]
    if not spans:
        return words
    import bisect

    starts = [a for a, _b in spans]
    out = []
    for i, (start, end, text, *rest) in enumerate(words):
        k = max(0, bisect.bisect_right(starts, end) - 1)
        touching = [sp for sp in spans[max(0, k - 3):k + 1] if sp[0] < end and sp[1] > start]
        if touching:
            first, last = touching[0], touching[-1]
            prev_end = out[-1][1] if out else -1.0
            nxt = words[i + 1][0] if i + 1 < len(words) else 10.0 ** 9
            new_start = max(start, first[0])
            if prev_end <= first[0] and first[0] < start <= first[0] + 0.4:
                new_start = first[0]  # the first word after a pause starts with the voice
            new_end = min(end, last[1])
            if nxt >= last[1] and last[1] - end <= 0.5:
                new_end = max(new_end, last[1])  # ...and the last one ends with it
            if new_end - new_start >= 0.05:
                start, end = new_start, new_end
        if out and start < out[-1][1]:
            start = out[-1][1]
        out.append((round(start, 3), round(max(end, start + 0.05), 3), text, *rest))
    return out


def _save_wav(audio, target):
    import wave

    import numpy as np

    with wave.open(target, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
