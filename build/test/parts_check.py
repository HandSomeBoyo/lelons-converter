"""Tries the app's own parts on this computer (Windows or Mac), the way the app uses them. Run it with the app's own
Python, from its app folder. Prints PASS or FAIL for each; nothing is changed outside a test folder."""
import os, sys, tempfile, threading, time, traceback

sys.path.insert(0, os.getcwd())
WIN = sys.platform == "win32"
T = tempfile.mkdtemp()
results = []
SKIP = {"main.py"} | ({"macwindow.py"} if WIN else set())


def check(name, fn):
    t = time.time()
    done = {}

    def run():
        try:
            done["out"] = fn()
        except BaseException as e:  # noqa: BLE001
            done["error"], done["trace"] = e, traceback.format_exc()
    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    thread.join(90)
    took = f"{time.time() - t:.1f}s"
    results.append("out" in done)
    if "out" in done:
        print(f"PASS {name} ({took}): {str(done['out'])[:230]}", flush=True)
    elif "error" in done:
        print(f"FAIL {name} ({took}): {type(done['error']).__name__}: {done['error']}\n{done['trace']}", flush=True)
    else:
        frame = sys._current_frames().get(thread.ident)
        print(f"FAIL {name}: stuck for {took}\n{''.join(traceback.format_stack(frame)) if frame else ''}", flush=True)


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


def assets3d_check():  # (4.2) the 3D assets page: the real Poly Haven, one model, one texture and one sky, as files on this PC
    import glb
    import assets3d
    assets3d.root = lambda: out("3D")
    stl = out("part.stl")
    with open(stl, "w") as f:
        f.write("solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 9 0 0\nvertex 0 9 0\nendloop\nendfacet\nendsolid a\n")
    done = [os.path.getsize(glb.from_stl(stl, out("part.glb")))]
    for kind, word in (("model", "camera"), ("texture", "plywood"), ("sky", "lilienstein")):
        key = assets3d.search("ph", kind, word)["items"][0]["key"]
        assets3d.get(key, "1K", "Test æ")
        while assets3d.jobs()[key]["busy"]:
            time.sleep(.2)
        if assets3d.jobs()[key]["error"]:
            raise RuntimeError(assets3d.jobs()[key]["error"])
    for item in assets3d.library()["items"]:
        assets3d.move(item["id"], "Other")
        done.append((item["name"], item["bytes"], os.path.isfile(assets3d.main_path(item["id"]))))
        assets3d.remove(item["id"])
    return done if len(done) == 4 and not assets3d.library()["items"] else 1 / 0


check("3D assets", assets3d_check)
check("documents folder", windows.documents_folder)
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
def burst(queue):
    """150 small requests at once against a server like the app's: how many are turned away or wait over 0.9 s."""
    import http.server
    import threading
    import time
    import urllib.request

    class Quiet(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"x" * 20000)

        def log_message(self, *_):
            pass

    server = type("S", (http.server.ThreadingHTTPServer,), {"request_queue_size": queue})(("127.0.0.1", 0), Quiet)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    out, opener = [], urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def get():
        t = time.time()
        try:
            opener.open(f"http://127.0.0.1:{server.server_port}/", timeout=20).read()
            out.append("slow" if time.time() - t > 0.9 else "ok")
        except OSError:
            out.append("refused")
    threads = [threading.Thread(target=get) for _ in range(150)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    server.shutdown()
    return {k: out.count(k) for k in ("ok", "slow", "refused")}


check("150 requests at once, line of 5 (old)", lambda: burst(5))
check("150 requests at once, line of 128 (new)", lambda: burst(128))

print(f"PARTS: {sum(results)} of {len(results)} passed", flush=True)
os._exit(0)  # (a stuck part must not keep this going)
