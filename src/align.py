"""(3.0) Exact word timing for English subtitles.

Whisper is good at which words were said, but its times for them are rough (often 0.1 to 0.4 s off).
A small second model (wav2vec2, made for English) hears the sounds of letters, and lines every word
Whisper heard up with the voice, to a few hundredths of a second. It downloads once (about 95 MB) and
runs on the processor next to the speech engine (onnxruntime comes with it).
"""

import os
import re
import shutil
import threading
import urllib.request

import settings
import updater

REPO = "Xenova/wav2vec2-base-960h"
MODEL_FILE = "onnx/model_quantized.onnx"
FOLDER = os.path.join(settings.DATA_DIR, "Speech", "models", "align-en")
SAMPLE_RATE = 16000
# The letters it knows (wav2vec2-base-960h): 0 is the "nothing" between sounds, "|" is a space.
VOCAB = {"<pad>": 0, "<s>": 1, "</s>": 2, "<unk>": 3, "|": 4, "E": 5, "T": 6, "A": 7, "O": 8, "N": 9, "I": 10, "H": 11,
         "S": 12, "R": 13, "D": 14, "L": 15, "U": 16, "M": 17, "W": 18, "C": 19, "F": 20, "G": 21, "Y": 22, "P": 23,
         "B": 24, "V": 25, "K": 26, "'": 27, "X": 28, "J": 29, "Q": 30, "Z": 31}
BLANK = 0
CHUNK_GAP = 1.2  # seconds of quiet that start a new piece to line up
CHUNK_LONGEST = 15.0
PAD = 0.5  # sound taken around each piece
MOST_OFF = 0.6  # a word lined up further than this from Whisper's time is left where Whisper put it
SURE_WORD = -2.5  # how clearly each letter of a word must be heard (log p) to move it

_lock = threading.Lock()
_session = None


def ready():
    return os.path.isfile(os.path.join(FOLDER, "ready"))


def get_ready(progress):
    """Downloads the model the first time. progress(text, percent)."""
    if ready():
        return
    with _lock:
        if ready():
            return
        listing = updater._get_json(f"https://huggingface.co/api/models/{REPO}/tree/main/onnx")
        size = next((f.get("size") for f in listing if f.get("path") == MODEL_FILE), 0) or 0
        temp = FOLDER + ".part"
        shutil.rmtree(temp, ignore_errors=True)
        os.makedirs(temp)
        target = os.path.join(temp, "model.onnx")
        request = urllib.request.Request(f"https://huggingface.co/{REPO}/resolve/main/{MODEL_FILE}",
                                         headers={"User-Agent": updater.USER_AGENT})
        done = 0
        with urllib.request.urlopen(request, timeout=60) as response, open(target, "wb") as out:
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                out.write(chunk)
                done += len(chunk)
                progress("Getting exact word timing ready (only the first time)", done * 100 / (size or 95e6))
        if size and os.path.getsize(target) != size:
            raise OSError("The download stopped halfway. Try again.")
        open(os.path.join(temp, "ready"), "w").close()
        shutil.rmtree(FOLDER, ignore_errors=True)
        os.replace(temp, FOLDER)


def _model():
    global _session
    if _session is None:
        import onnxruntime

        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = max(1, min(8, (os.cpu_count() or 4) // 2))
        options.log_severity_level = 3
        _session = onnxruntime.InferenceSession(os.path.join(FOLDER, "model.onnx"), options, providers=["CPUExecutionProvider"])
    return _session


def _emissions(audio):
    """How likely each letter is, every ~20 ms: (log probabilities [frames, letters], seconds per frame)."""
    import numpy as np

    x = audio.astype(np.float32)
    x = (x - x.mean()) / np.sqrt(x.var() + 1e-7)
    session = _model()
    logits = session.run(None, {session.get_inputs()[0].name: x[None, :]})[0][0]
    logits = logits - logits.max(axis=1, keepdims=True)
    logp = logits - np.log(np.exp(logits).sum(axis=1, keepdims=True))
    return logp, len(audio) / SAMPLE_RATE / max(1, len(logp))


def _letters(word):
    return [c for c in word.upper().replace("’", "'") if c in VOCAB and c != "|"]


def force_align(logp, tokens):
    """The best way through the letters (CTC forced alignment): for each token, the frames it covers,
    and how sure the model is overall. tokens: letter ids. Returns ([(first, last frame)], mean log p)."""
    import numpy as np

    frames, n = len(logp), len(tokens)
    if not n or frames < n:
        return None, -99.0
    neg = -1e30
    trellis = np.full((frames + 1, n + 1), neg, dtype=np.float64)
    trellis[0, 0] = 0.0
    moved = np.zeros((frames, n + 1), dtype=bool)
    tok = np.asarray(tokens)
    for t in range(frames):
        stay = trellis[t] + logp[t, BLANK]
        step = np.full(n + 1, neg)
        step[1:] = trellis[t, :-1] + logp[t, tok]
        # (staying on the same letter is fine too: "LL" and long sounds)
        same = np.full(n + 1, neg)
        same[1:] = trellis[t, 1:] + logp[t, tok]
        best_stay = np.maximum(stay, same)
        moved[t] = step > best_stay
        trellis[t + 1] = np.where(moved[t], step, best_stay)
    if trellis[frames, n] <= neg / 2:
        return None, -99.0
    # back from the end: when each letter was first and last heard
    spans = [[None, None] for _ in range(n)]
    j = n
    for t in range(frames - 1, -1, -1):
        if j == 0:
            break
        if moved[t, j]:
            spans[j - 1][0] = t
            if spans[j - 1][1] is None:
                spans[j - 1][1] = t
            j -= 1
        elif j > 0 and logp[t, tok[j - 1]] > logp[t, BLANK] and spans[j - 1][1] is None:
            spans[j - 1][1] = t
    if j:
        return None, -99.0
    for s in spans:
        if s[1] is None or s[1] < s[0]:
            s[1] = s[0]
    return spans, float(trellis[frames, n]) / frames


def align(words, audio, progress=None):
    """words: [(start, end, word, ...)] as Whisper heard them (in order). Returns them with exact
    times where it could line them up; any it couldn't keep Whisper's."""
    if not words or not len(audio) or not ready():
        return words
    words = list(words)
    chunks, current = [], []
    for i, w in enumerate(words):
        if current and (w[0] - words[current[-1]][1] > CHUNK_GAP or w[1] - words[current[0]][0] > CHUNK_LONGEST):
            chunks.append(current)
            current = []
        current.append(i)
    if current:
        chunks.append(current)
    out = list(words)
    for c, chunk in enumerate(chunks):
        if progress and c % 20 == 0:
            progress("Lining the words up with your voice", c * 100 / len(chunks))
        begin = max(0.0, words[chunk[0]][0] - PAD)
        finish = min(len(audio) / SAMPLE_RATE, words[chunk[-1]][1] + PAD)
        piece = audio[int(begin * SAMPLE_RATE):int(finish * SAMPLE_RATE)]
        if len(piece) < SAMPLE_RATE * 0.2:
            continue
        tokens, owner = [], []
        for i in chunk:
            letters = _letters(words[i][2])
            if not letters:
                continue  # (like "3" or "!": stays where Whisper put it)
            if tokens:
                tokens.append(VOCAB["|"])
                owner.append(None)
            for ch in letters:
                tokens.append(VOCAB[ch])
                owner.append(i)
        if not tokens:
            continue
        try:
            logp, step = _emissions(piece)
            spans, sure = force_align(logp, tokens)
        except Exception:
            continue
        if not spans or sure < -2.5:  # (it couldn't really hear these words: keep Whisper's times)
            continue
        found, heard = {}, {}
        for (first, last), i, token in zip(spans, owner, tokens):
            if i is None:
                continue
            a, b = begin + first * step, begin + (last + 1) * step
            heard.setdefault(i, []).append(float(logp[first:last + 1, token].max()))
            if i in found:
                found[i][1] = b
            else:
                found[i] = [a, b]
        for i, (a, b) in found.items():
            w = words[i]
            # (only words it clearly heard move: one it can't make out, like in crosstalk, keeps
            # Whisper's time instead of being squeezed in somewhere wrong)
            if abs(a - w[0]) > MOST_OFF or sum(heard[i]) / len(heard[i]) < SURE_WORD:
                continue
            out[i] = (round(a, 3), round(max(b, a + 0.06), 3), *w[2:])
    # in order, never on top of each other
    for i in range(1, len(out)):
        if out[i][0] < out[i - 1][0]:
            out[i] = (out[i - 1][0], max(out[i][1], out[i - 1][0] + 0.06), *out[i][2:])
    if progress:
        progress("Lining the words up with your voice", 100)
    return out


def is_english(text):
    return bool(re.fullmatch(r"en(\b|_|-).*|en", text or ""))
