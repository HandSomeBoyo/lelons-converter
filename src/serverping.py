"""(3.25.0) Is a friend's Minecraft server online? For the game server invite cards in the chat.

Asks the server the same way Minecraft's server list does ("Server List Ping"): a short handshake, then
the server answers with its version and how many players are on. Only public addresses (the playit.gg
kind) are asked, so a chat message can't make your PC poke at things on your own network. Answers are
kept for 30 seconds, so a chat full of the same invite asks the server only once."""

import ipaddress
import json
import socket
import struct
import threading
import time

KEEP = 30
TIMEOUT = 3
_cache = {}
_lock = threading.Lock()


def _varint(n):
    out = b""
    n &= 0xFFFFFFFF
    while True:
        b = n & 0x7F
        n >>= 7
        out += struct.pack("B", b | (0x80 if n else 0))
        if not n:
            return out


def _read_varint(sock):
    n = 0
    for i in range(5):
        b = sock.recv(1)
        if not b:
            raise OSError("closed")
        n |= (b[0] & 0x7F) << (7 * i)
        if not b[0] & 0x80:
            return n
    raise OSError("bad number")


def _read_exact(sock, size):
    data = b""
    while len(data) < size:
        part = sock.recv(min(65536, size - len(data)))
        if not part:
            raise OSError("closed")
        data += part
    return data


def _split(address):
    address = str(address or "").strip()
    if not address or len(address) > 120 or any(c.isspace() for c in address):
        return None
    host, _, port = address.rpartition(":") if address.count(":") == 1 else (address, "", "")
    try:
        port = int(port) if port else 25565
    except ValueError:
        return None
    if not host or not 1024 <= port <= 65535:
        return None
    return host, port, ":" in address


def _srv(host):
    """playit.gg's Minecraft addresses (like name.gl.joinmc.link) have no port: Minecraft looks up the
    real one in a DNS "SRV" record, _minecraft._tcp.<address>. Asks a public DNS server for it."""
    name = "_minecraft._tcp." + host
    try:
        q = struct.pack(">HHHHHH", 0x5648, 0x0100, 1, 0, 0, 0)
        for label in name.encode("idna").split(b"."):
            q += struct.pack("B", len(label)) + label
        q += b"\x00" + struct.pack(">HH", 33, 1)
    except (UnicodeError, struct.error):
        return None
    for server in ("1.1.1.1", "8.8.8.8"):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.settimeout(2)
                s.sendto(q, (server, 53))
                data = s.recv(2048)
        except OSError:
            continue
        try:
            if struct.unpack(">H", data[:2])[0] != 0x5648:
                continue
            answers = struct.unpack(">H", data[6:8])[0]
            i = 12
            while data[i]:  # skip the question's name
                i += data[i] + 1
            i += 5
            for _ in range(answers):
                if data[i] & 0xC0 == 0xC0:
                    i += 2
                else:
                    while data[i]:
                        i += data[i] + 1
                    i += 1
                kind, _cls, _ttl, size = struct.unpack(">HHIH", data[i:i + 10])
                i += 10
                if kind == 33:
                    port = struct.unpack(">H", data[i + 4:i + 6])[0]
                    target, j = [], i + 6
                    while data[j] and data[j] & 0xC0 != 0xC0:
                        target.append(data[j + 1:j + 1 + data[j]].decode("ascii", "replace"))
                        j += data[j] + 1
                    return (".".join(target) or host), port
                i += size
            return None
        except (IndexError, struct.error):
            continue
    return None


def _public_ip(host):
    """The address to ask, or None when it's on your own network (or doesn't exist)."""
    try:
        infos = socket.getaddrinfo(host, None, socket.AF_INET, socket.SOCK_STREAM)
    except OSError:
        return None
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_global:
            return str(ip)
    return None


def _ping(host, port, given_port=True):
    if not given_port:
        found = _srv(host)
        if found:
            host, port = found
    ip = _public_ip(host)
    if not ip:
        return {"online": False, "unknown": True}
    with socket.create_connection((ip, port), timeout=TIMEOUT) as sock:
        sock.settimeout(TIMEOUT)
        h = host.encode("utf-8")[:255]
        hello = _varint(0) + _varint(765) + _varint(len(h)) + h + struct.pack(">H", port) + _varint(1)
        sock.sendall(_varint(len(hello)) + hello + _varint(1) + _varint(0))
        _read_varint(sock)  # the packet's length
        if _read_varint(sock) != 0:
            raise OSError("not a status answer")
        size = _read_varint(sock)
        if size > 1 << 20:
            raise OSError("too big")
        info = json.loads(_read_exact(sock, size).decode("utf-8", "replace"))
    players = info.get("players") or {}
    version = info.get("version") or {}
    return {"online": True, "players": int(players.get("online") or 0), "max": int(players.get("max") or 0),
            "version": str(version.get("name") or "")[:40]}


def ping(address):
    """{online, players, max, version} for a Minecraft server's address, like abc.joinmc.link:12345."""
    parts = _split(address)
    if not parts:
        return {"online": False, "unknown": True}
    key = "%s:%d" % parts[:2]
    with _lock:
        hit = _cache.get(key)
        if hit and time.time() - hit[0] < KEEP:
            return hit[1]
    try:
        result = _ping(*parts)
    except (OSError, ValueError, json.JSONDecodeError):
        result = {"online": False}
    with _lock:
        _cache[key] = (time.time(), result)
        if len(_cache) > 200:
            for k in sorted(_cache, key=lambda k: _cache[k][0])[:100]:
                _cache.pop(k, None)
    return result
