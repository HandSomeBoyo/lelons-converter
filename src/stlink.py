"""(3.23.0) Storage through your VaultHub account: reach your server PC without Tailscale.

Your PCs find each other the same way Remote does (short notes through your account), then talk straight to each
other over a locked WebRTC connection. The connection itself lives in the pages (WebRTC is a browser thing):
  - on the PC you use (ui/stlink.js, in the main window), and
  - on the server PC (ui/remote-host.js, the hidden page that also sends the screen for Remote).
This file is the Python half on both ends. Nothing about the storage server changes: requests still carry your
sign-in and the server still checks it (storage._allowed). The tunnel only carries them.

On the PC you use, storage.py talks HTTP to a small "doorway" on 127.0.0.1 here, as if it were the server PC. Each
request becomes a job the page picks up (stl next), sends across, and answers (stl head / data / end).
On the server PC, the hidden page hands each request to Outbound, which makes it to the storage server on
127.0.0.1 and passes the answer back as it comes.
"""

import http.client
import http.server
import itertools
import json
import queue
import socketserver
import threading
import time
import urllib.parse

PIECE = 1024 * 1024
ROOM_STEP = 512 * 1024
HELD_MAX = 32 * 1024 * 1024
ASK_HEADERS = ("x-vaulthub-token", "content-type", "range", "x-file-name")
ANSWER_HEADERS = ("content-type", "content-length", "content-range", "accept-ranges", "cache-control")


class Gone(Exception):
    pass


# ---- the PC you use: the doorway storage.py talks to

class _Job:
    def __init__(self, jid, method, path, headers, length):
        self.id, self.method, self.path, self.headers, self.length = jid, method, path, headers, length
        self.inq = queue.Queue(maxsize=8)  # pieces of what's sent (an upload), b"" at the end
        self.outq = queue.Queue()  # pieces of the answer, None at the end, a str if it broke
        self.held = 0  # (3.24.1) how much of the answer waits here for whoever asked
        self.room = 0  # (3.24.1) how much they took since the page was last told (the server PC sends on then)
        self.head = None
        self.head_ev = threading.Event()
        self.taken = False


class Doorway:
    def __init__(self):
        self.lock = threading.Condition()
        self.jobs = {}
        self.stops = []  # (3.24.1) requests nobody waits for anymore (a video closed halfway): the server PC stops sending
        self.ids = itertools.count(1)
        self.httpd = None
        self.port = 0
        self.up = False
        self.name = ""
        self.device = ""
        self.seen = 0.0  # when the page last asked for work (it does all the time while linked)
        self.on_change = None  # storage.py: forget the cached server list

    def start(self):
        if self.httpd:
            return self.port

        class _Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
            daemon_threads = True
            allow_reuse_address = False

        self.httpd = _Server(("127.0.0.1", 0), _DoorHandler)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        return self.port

    def linked(self):
        return self.up and time.time() - self.seen < 30

    def state(self, up, name="", device=""):
        """The page: the connection is up (with the server PC's name) or it dropped."""
        was = self.up
        with self.lock:
            self.up = bool(up)
            if up:
                self.name, self.device, self.seen = str(name or "Server PC")[:40], str(device or "")[:60], time.time()
                self.start()
            else:
                for job in list(self.jobs.values()):
                    self._fail(job)
                self.jobs.clear()
                self.stops.clear()
            self.lock.notify_all()
        if was != self.up and self.on_change:
            self.on_change()
        return {"port": self.port}

    def target(self):
        return {"name": self.name, "ip": "127.0.0.1", "port": self.port, "direct": True, "via": "account", "device": self.device}

    def add(self, method, path, headers, length):
        with self.lock:
            if not self.linked():
                raise Gone()
            job = _Job(next(self.ids), method, path, headers, length)
            self.jobs[job.id] = job
            self.lock.notify_all()
            return job

    def drop(self, job, finished=True):
        with self.lock:
            if self.jobs.pop(job.id, None) and job.taken and not finished:
                self.stops.append(job.id)
                self.lock.notify_all()

    def took(self, job, n):
        """(3.24.1) Whoever asked took n bytes of the answer."""
        with self.lock:
            job.held -= n
            job.room += n
            if job.room >= ROOM_STEP:
                self.lock.notify_all()

    @staticmethod
    def _fail(job):
        if not job.head_ev.is_set():
            job.head = (502, {"Content-Type": "application/json"})
            job.head_ev.set()
        try:
            job.outq.put_nowait("dropped")
        except queue.Full:
            pass
        try:
            job.inq.put_nowait(b"")
        except queue.Full:
            pass

    def next(self, wait=15):
        """The page: requests not sent yet, ones to stop, and how much of the answers was taken (waits a little)."""
        until = time.time() + wait
        with self.lock:
            self.seen = time.time()
            while True:
                new = [j for j in self.jobs.values() if not j.taken]
                room = [j for j in self.jobs.values() if j.room >= ROOM_STEP]
                if new or room or self.stops or time.time() >= until or not self.up:
                    break
                self.lock.wait(min(1.0, until - time.time()))
                self.seen = time.time()
            for j in new:
                j.taken = True
            stops, self.stops = self.stops, []
            rooms = [[j.id, j.room] for j in room]
            for j in room:
                j.room = 0
            return {"jobs": [{"id": j.id, "m": j.method, "p": j.path, "h": j.headers, "n": j.length} for j in new],
                    "stops": stops, "rooms": rooms}

    def _job(self, jid):
        job = self.jobs.get(int(jid or 0))
        if not job:
            raise Gone()
        return job

    def body(self, jid):
        """The page: the next piece of what a request sends (b"" when it's all sent)."""
        try:
            return self._job(jid).inq.get(timeout=120)
        except queue.Empty:
            raise Gone() from None

    def answer_head(self, jid, status, headers):
        job = self._job(jid)
        keep = {k: str(v) for k, v in (headers or {}).items() if str(k).lower() in ANSWER_HEADERS}
        job.head = (int(status or 502), keep)
        job.head_ev.set()

    def answer_data(self, jid, data):
        job = self._job(jid)
        # A server PC from before 3.24.1 sends without waiting for room: hold it up here then.
        until = time.time() + 120
        while job.held > HELD_MAX:
            if time.time() > until or job.id not in self.jobs:
                raise Gone()
            time.sleep(0.05)
        with self.lock:
            job.held += len(data)
        job.outq.put(data)

    def answer_end(self, jid, error=""):
        try:
            job = self._job(jid)
        except Gone:
            return
        if not job.head_ev.is_set():
            job.head = (502, {})
            job.head_ev.set()
        job.outq.put(str(error) if error else None)


DOOR = Doorway()


class _DoorHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"  # one request per connection: the answer ends when the connection closes

    def log_message(self, *args):
        pass

    def _go(self):
        if self.client_address[0] != "127.0.0.1":
            return self.send_error(403)
        length = int(self.headers.get("Content-Length") or 0)
        headers = {k: v for k, v in self.headers.items() if k.lower() in ASK_HEADERS}
        try:
            job = DOOR.add(self.command, self.path, headers, length)
        except Gone:
            return self.send_error(502)
        finished = False
        try:
            left = length
            while left > 0:
                piece = self.rfile.read(min(PIECE, left))
                if not piece:
                    return  # (3.24.1) stopped halfway: the server PC is told, instead of taking it as the whole file
                job.inq.put(piece, timeout=300)
                left -= len(piece)
            if length:
                job.inq.put(b"", timeout=120)
            # (3.24.1) An upload still has its last part on the way at this point: slow internet needs minutes for it.
            if not job.head_ev.wait(600 if length > PIECE else 90):
                return self.send_error(504)
            status, head = job.head
            self.send_response(status)
            for k, v in head.items():
                self.send_header(k, v)
            self.end_headers()
            if status == 502 and not head:
                finished = True
                return
            while True:
                piece = job.outq.get(timeout=120)
                if piece is None or isinstance(piece, str):
                    finished = True
                    break
                self.wfile.write(piece)
                DOOR.took(job, len(piece))
        except (queue.Full, queue.Empty, OSError):
            pass
        finally:
            DOOR.drop(job, finished)

    do_GET = do_POST = do_PUT = do_DELETE = _go


# ---- the server PC: requests that came across, made to the storage server here

class Outbound:
    def __init__(self):
        self.lock = threading.Lock()
        self.jobs = {}  # key -> {"conn", "at", "via"}

    def open(self, key, method, path, headers, length, via, port):
        method = str(method or "GET").upper()
        path = str(path or "")
        if method not in ("GET", "POST", "PUT", "DELETE") or not path.startswith("/s/") or len(path) > 4000:
            raise Gone()
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=120)
        conn.putrequest(method, path, skip_accept_encoding=True)
        for k, v in (headers or {}).items():
            if str(k).lower() in ASK_HEADERS:
                conn.putheader(str(k), str(v).replace("\r", "").replace("\n", ""))
        conn.putheader("X-VaultHub-Via", urllib.parse.quote(str(via or "PC")[:40]))
        length = max(0, int(length or 0))
        if length or method in ("POST", "PUT"):
            conn.putheader("Content-Length", str(length))
        conn.endheaders()
        with self.lock:
            self._sweep()
            self.jobs[str(key)] = {"conn": conn, "at": time.time()}

    def _sweep(self):
        for k, j in list(self.jobs.items()):
            if time.time() - j["at"] > 3600:
                self.close(k)

    def feed(self, key, data):
        j = self.jobs.get(str(key))
        if not j:
            raise Gone()
        j["at"] = time.time()
        j["conn"].send(data)

    def response(self, key):
        j = self.jobs.get(str(key))
        if not j:
            raise Gone()
        return j["conn"].getresponse()

    def close(self, key):
        j = self.jobs.pop(str(key), None)
        if j:
            try:
                j["conn"].close()
            except OSError:
                pass

    def close_all(self, prefix):
        with self.lock:
            for k in [k for k in self.jobs if k.startswith(str(prefix) + ":")]:
                self.close(k)


OUT = Outbound()


def head_json(resp):
    return json.dumps({k: v for k, v in resp.getheaders() if k.lower() in ANSWER_HEADERS})
