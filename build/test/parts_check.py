"""Tries the app's own parts on this computer (Windows or Mac), the way the app uses them. Run it with the app's own
Python, from its app folder. Prints PASS or FAIL for each; nothing is changed outside a test folder."""
import os, sys, tempfile, time, traceback

sys.path.insert(0, os.getcwd())
WIN = sys.platform == "win32"
T = tempfile.mkdtemp()
results = []
SKIP = {"main.py"} | ({"macwindow.py"} if WIN else set())


def check(name, fn):
    t = time.time()
    try:
        out = fn()
        results.append(True)
        print(f"PASS {name} ({time.time() - t:.1f}s): {str(out)[:230]}", flush=True)
    except BaseException as e:  # noqa: BLE001
        results.append(False)
        print(f"FAIL {name} ({time.time() - t:.1f}s): {type(e).__name__}: {e}", flush=True)
        traceback.print_exc()


import downloader, media, settings, windows  # noqa: E402

check("ffmpeg", lambda: (downloader.use_bundled_ffmpeg(), media.ffmpeg())[1])
vid = os.path.join(T, "Test vidéo é.mp4")


def make():
    import subprocess
    subprocess.run([media.ffmpeg(), "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=1280x720:r=30:d=4", "-f", "lavfi", "-i", "sine=d=4",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", vid], check=True)
    return os.path.getsize(vid)


check("make a test video", make)
check("read it", lambda: media.probe(vid))
check("graphics card encoder", media.gpu_encoder)
prog = lambda *a, **k: None  # noqa: E731
out = lambda n: os.path.join(T, n)  # noqa: E731
check("to MP3", lambda: (media.convert_audio(vid, out("a.mp3"), "mp3", "192", length=4, on_progress=prog), os.path.getsize(out("a.mp3")))[1])
check("to WAV, evened out", lambda: (media.convert_audio(vid, out("a.wav"), "wav", "192", normalize=True, length=4, on_progress=prog), os.path.getsize(out("a.wav")))[1])
check("to smaller MP4", lambda: (media.convert_video(vid, out("b.mp4"), max_height=480, length=4, on_progress=prog), os.path.getsize(out("b.mp4")))[1])
check("to GIF", lambda: (media.make_gif(vid, out("b.gif"), length=4, on_progress=prog), os.path.getsize(out("b.gif")))[1])
check("thumbnail", lambda: (media.thumbnail(vid, out("t.jpg")), os.path.getsize(out("t.jpg")))[1])
check("secrets lock", lambda: settings.open_secret(settings.lock_secret("hei ø")) == "hei ø" or 1 / 0)
check("folders", lambda: [windows.downloads_folder(), windows.videos_folder(), windows.pictures_folder()])
check("clipboard", lambda: repr(windows.clipboard_text())[:60])
check("every part of the app loads", lambda: [__import__(f[:-3]).__name__ for f in sorted(os.listdir(".")) if f.endswith(".py") and f not in SKIP].__len__())
import audiomix, cliprec, gameservers, snip, storage  # noqa: E402,E401
check("audio page", lambda: list(audiomix.page()))
check("microphones", cliprec.mics)
check("screenshot", lambda: (snip.start(), (snip.frozen_info() or {}).get("w"), snip.cancel())[:2])


def health():
    i = storage.Health().snapshot(T)
    return {k: i.get(k) for k in ("name", "uptime", "mem", "space", "drives", "disks")}


check("storage health", health)
check("this PC's address", gameservers.lan_ip)
check("Java for game servers", lambda: gameservers.java_exe(21))
check("game server versions", lambda: len(gameservers.versions_for("paper")))
check("update check", lambda: __import__("updater").check())
print(f"PARTS: {sum(results)} of {len(results)} passed", flush=True)
