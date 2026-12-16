"""(3.19.0) Lag finder: why a Minecraft server feels laggy, in plain words.

It asks the running server a few questions through its console (the answers stay out of the console
the person sees), adds what VaultHub already knows (tick speed, memory, CPU, warnings), and turns it
into a short list: what's wrong, how bad, and a button to fix it when there's an easy fix.

  * How fast the world runs: ticks a second (20 is perfect) and "Can't keep up!" lines.
  * What's in the world: dropped items, XP orbs, villagers, animals, monsters, minecarts... counted
    with `execute if entity @e[type=...]` (works on Vanilla, Fabric, Forge and Paper).
  * Where: how much is around each player (a big farm shows up as "lots near Steve at x y z").
  * Force-loaded chunks, memory, CPU, mods that keep printing errors, a flooded console, view distance.
  * Deeper: the free spark profiler (by lucko), when the server has it; its report opens on spark's site.
"""

import os
import re
import threading
import time

RE_COUNT = re.compile(r"Test passed, count: (\d+)")
RE_POS = re.compile(r"has the following entity data: \[(-?[\d.]+)d, (-?[\d.]+)d, (-?[\d.]+)d\]")
RE_DIM = re.compile(r'has the following entity data: "(?:minecraft:)?([a-z0-9_/.:-]+)"')
RE_FORCED = re.compile(r"There are (\d+) force loaded chunks|(Chunk at .* is marked as force loaded)|(No force loaded chunks)")
RE_SPARK = re.compile(r"https://spark\.lucko\.me/[A-Za-z0-9]+")
# Lines that answer "no" (count 0) or "that's not a command here" while the lag finder asks.
RE_FAILED = re.compile(r"Test failed|No entity was found|Unknown or incomplete command|Unknown command|<--\[HERE\]|"
                       r"Incorrect argument|Unknown entity|Invalid or unknown entity type|Can't find element")

# What to count, by group: (group, label for one, label for many, entity types)
GROUPS = [
    ("items", "dropped item", "dropped items", ["item"]),
    ("xp", "XP orb", "XP orbs", ["experience_orb"]),
    ("villagers", "villager", "villagers", ["villager"]),
    ("animals", "farm animal", "farm animals", ["cow", "sheep", "pig", "chicken", "rabbit", "goat", "horse", "bee", "mooshroom"]),
    ("monsters", "monster", "monsters", ["zombie", "skeleton", "creeper", "spider", "enderman", "witch", "slime", "zombified_piglin",
                                         "drowned", "magma_cube", "blaze", "guardian", "piglin", "husk", "stray", "cave_spider"]),
    ("water", "fish or squid", "fish and squid", ["cod", "salmon", "tropical_fish", "squid", "glow_squid"]),
    ("golems", "iron golem", "iron golems", ["iron_golem"]),
    ("minecarts", "minecart", "minecarts", ["minecart", "hopper_minecart", "chest_minecart", "furnace_minecart", "tnt_minecart"]),
    ("frames", "armor stand or item frame", "armor stands and item frames", ["armor_stand", "item_frame", "glow_item_frame"]),
    ("arrows", "arrow", "arrows", ["arrow", "spectral_arrow"]),
    ("falling", "falling block or TNT", "falling blocks and TNT", ["falling_block", "tnt"]),
]
# How many before it's worth a word (warn) and before it's a real problem (bad)
LIMITS = {"items": (400, 1500), "xp": (200, 800), "villagers": (80, 250), "animals": (300, 900), "monsters": (250, 700),
          "water": (200, 600), "golems": (40, 150), "minecarts": (60, 250), "frames": (300, 1000), "arrows": (300, 1000),
          "falling": (50, 300)}
TOTAL_LIMITS = (2500, 6000)
NEAR = 64  # blocks around a player counted as "near"


def pc_memory():
    """(total MB, free MB) of this PC, or (0, 0)."""
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes

        class MEMSTAT(ctypes.Structure):
            _fields_ = [("dwLength", wintypes.DWORD), ("dwMemoryLoad", wintypes.DWORD), ("ullTotalPhys", ctypes.c_ulonglong),
                        ("ullAvailPhys", ctypes.c_ulonglong), ("ullTotalPageFile", ctypes.c_ulonglong),
                        ("ullAvailPageFile", ctypes.c_ulonglong), ("ullTotalVirtual", ctypes.c_ulonglong),
                        ("ullAvailVirtual", ctypes.c_ulonglong), ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
        m = MEMSTAT()
        m.dwLength = ctypes.sizeof(MEMSTAT)
        try:
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)):
                return m.ullTotalPhys // 2**20, m.ullAvailPhys // 2**20
        except (OSError, AttributeError):
            pass
        return 0, 0
    try:
        info = {}
        with open("/proc/meminfo") as f:
            for line in f:
                k, v = line.split(":", 1)
                info[k] = int(v.split()[0]) // 1024
        return info.get("MemTotal", 0), info.get("MemAvailable", 0)
    except (OSError, ValueError):
        return 0, 0


class Asker:
    """Puts one question to the server's console and waits for its answer line (kept out of the console)."""

    def __init__(self, server):
        self.server = server
        self.want = None  # {"re", "ev", "m", "failed"}

    def on_line(self, line):
        """Called with every console line; True = it was an answer, don't show it."""
        a = self.want
        if not a:
            return False
        m = a["re"].search(line)
        if m:
            a["m"] = m
            a["ev"].set()
            return True
        if RE_FAILED.search(line):
            a["failed"] = line
            a["ev"].set()
            return True
        return False

    def ask(self, cmd, pattern, wait=2.5):
        """The match, or None. (Raises the server's Error when it stopped.)"""
        a = {"re": pattern, "ev": threading.Event(), "m": None, "failed": ""}
        self.want = a
        try:
            self.server.send(cmd)
            a["ev"].wait(wait)
        finally:
            self.want = None
        return a

    def count(self, selector):
        """How many entities match, 0 when none, None when this Minecraft doesn't know the type."""
        a = self.ask(f"execute if entity {selector}", RE_COUNT)
        if a["m"]:
            return int(a["m"].group(1))
        if "Test failed" in a["failed"] or "No entity was found" in a["failed"]:
            return 0
        return None


def _say(n, one, many):
    return f"{n:,} {one if n == 1 else many}".replace(",", " ")


def run(server, step):
    """The whole check. step(text, progress 0-100) shows how far it is. Returns the result for the page."""
    asker = server.asker
    started = time.time()
    found = []  # {"level": bad|warn|ok, "title", "text", "fix"?: {"do", "label"}}
    counts, near = {}, []

    # 1. how fast the world runs (VaultHub asks every 10 s while it runs)
    step("Checking how fast the world runs...", 5)
    hist = [h for h in server.stats.get("history", []) if h[4] is not None and h[0] > time.time() - 300]
    tps_now = server.stats.get("tps")
    mspt = server.stats.get("mspt")
    tps = round(sum(h[4] for h in hist) / len(hist), 1) if hist else tps_now
    low = min((h[4] for h in hist), default=tps_now)
    with server.lock:
        recent = [line for line in server.log if line[0] > time.time() - 900]
    behind = sum(1 for line in recent if "Can't keep up" in line[1])

    # 2. what's in the world
    total = asker.count("@e")
    groups_done = 0
    for key, one, many, types in GROUPS:
        groups_done += 1
        step("Counting what's in the world...", 10 + int(55 * groups_done / len(GROUPS)))
        n, known = 0, False
        for t in types:
            c = asker.count(f"@e[type=minecraft:{t}]")
            if c is not None:
                n += c
                known = True
        if known:
            counts[key] = n

    # 3. where: around each player
    players = list(server.players)[:10]
    for i, name in enumerate(players):
        step(f"Looking around {name}...", 66 + int(20 * (i + 1) / max(1, len(players))))
        if not re.fullmatch(r"[A-Za-z0-9_]{2,16}", name):
            continue
        spot = {"name": name}
        c = asker.ask(f"execute at {name} if entity @e[distance=..{NEAR}]", RE_COUNT)
        spot["all"] = int(c["m"].group(1)) if c["m"] else 0
        c = asker.ask(f"execute at {name} if entity @e[type=minecraft:item,distance=..{NEAR}]", RE_COUNT)
        spot["items"] = int(c["m"].group(1)) if c["m"] else 0
        p = asker.ask(f"data get entity {name} Pos", RE_POS)
        if p["m"]:
            spot["pos"] = [round(float(p["m"].group(i))) for i in (1, 2, 3)]
        d = asker.ask(f"data get entity {name} Dimension", RE_DIM)
        if d["m"]:
            spot["dim"] = d["m"].group(1).split(":")[-1].replace("the_", "").replace("_", " ")
        near.append(spot)

    # 4. chunks kept loaded on purpose (chunk loaders)
    step("Checking chunk loaders...", 88)
    forced = 0
    f = asker.ask("forceload query", RE_FORCED)
    if f["m"]:
        forced = int(f["m"].group(1)) if f["m"].group(1) else (1 if f["m"].group(2) else 0)

    step("Putting it together...", 95)
    mem_total, mem_free = pc_memory()
    s = server.conf["settings"]

    # ---- the speed verdict comes first
    if tps is None:
        found.append({"level": "warn", "title": "Couldn't read the server's speed",
                      "text": "This Minecraft version doesn't say how fast it runs. The rest of the check still works."})
    elif tps < 15 or (mspt and mspt > 60):
        found.append({"level": "bad", "title": f"The server is struggling: {tps} of 20 ticks a second",
                      "text": "Everything in the world moves slower than it should. Players feel rubber-banding, blocks come back, mobs freeze."
                      + (f" It said \"Can't keep up!\" {behind} times in the last 15 minutes." if behind else "")})
    elif tps < 19 or behind >= 3:
        found.append({"level": "warn", "title": f"The server slows down now and then ({tps} of 20 ticks a second)",
                      "text": (f"It said \"Can't keep up!\" {behind} times in the last 15 minutes. " if behind else "")
                      + (f"Its slowest moment lately was {low}." if low is not None and low < tps else "")})
    else:
        found.append({"level": "ok", "title": f"The server itself runs fine ({tps} of 20 ticks a second)",
                      "text": "If it still feels laggy for friends, it's most likely their internet or the distance to the server. "
                      "Ping in the player list (Tab) tells you."})

    # ---- what's in the world
    worst = []
    for key, one, many, _types in GROUPS:
        n = counts.get(key)
        if n is None:
            continue
        warn, bad = LIMITS[key]
        if n >= warn:
            worst.append((n / bad, key, n, one, many))
    worst.sort(reverse=True)
    fixes = {"items": {"do": "clear-items", "label": "Clear dropped items"}, "xp": {"do": "clear-xp", "label": "Clear XP orbs"},
             "arrows": {"do": "clear-arrows", "label": "Clear arrows"}}
    why = {
        "items": "Every item on the ground is checked each tick. Usually a farm without hoppers, or a broken item sorter.",
        "xp": "Usually a mob farm where nobody picks the XP up.",
        "villagers": "A villager breeder or trading hall. Villagers are among the heaviest mobs: they look for beds and jobs all the time.",
        "animals": "An animal farm that keeps breeding. Cut it down, or put them in smaller pens.",
        "monsters": "A mob farm, or dark areas full of monsters. Light up caves near bases and check mob farms kill fast.",
        "water": "Fish and squid pile up in big oceans or water farms.",
        "golems": "An iron farm keeps making golems. Check its kill area works.",
        "minecarts": "Lots of minecarts, often from a broken rail or hopper-minecart setup.",
        "frames": "Lots of item frames or armor stands, like a big storage wall. They're checked all the time too.",
        "arrows": "Arrows stuck in walls, usually by a skeleton farm or a dispenser.",
        "falling": "Falling sand/gravel or TNT, like a sand duper or a TNT machine running.",
    }
    for score, key, n, one, many in worst[:5]:
        level = "bad" if score >= 1 else "warn"
        found.append({"level": level, "title": f"{_say(n, one, many)[0].upper()}{_say(n, one, many)[1:]} in the world",
                      "text": why[key], "fix": fixes.get(key)})
    if total is not None and total >= TOTAL_LIMITS[0] and not worst:
        found.append({"level": "bad" if total >= TOTAL_LIMITS[1] else "warn",
                      "title": f"{_say(total, 'thing', 'things')} moving around in the world",
                      "text": "Mobs, items and other entities add up. The spots below show where most of them are."})

    # ---- where
    busy = sorted([x for x in near if x.get("all", 0) >= 300], key=lambda x: -x["all"])
    for x in busy[:3]:
        where = f" at {x['pos'][0]} {x['pos'][1]} {x['pos'][2]}" if x.get("pos") else ""
        dim = f" in the {x['dim']}" if x.get("dim") and x["dim"] != "overworld" else ""
        found.append({"level": "bad" if x["all"] >= 1000 else "warn",
                      "title": f"{_say(x['all'], 'thing', 'things')} around {x['name']}",
                      "text": f"Within {NEAR} blocks of {x['name']}{where}{dim}"
                      + (f", {_say(x['items'], 'dropped item', 'dropped items')}" if x.get("items") else "")
                      + ". That's most likely a farm or a base. Look there first."})

    if forced >= 50:
        found.append({"level": "warn", "title": f"{forced} chunks are kept loaded all the time",
                      "text": "Chunk loaders (or /forceload) keep parts of the world running even when nobody is there."})

    # ---- the PC
    ram = int(s.get("memoryGb") or 4)
    mods = [m for m in server.conf.get("mods", []) if not m.get("off")]
    if mem_total and mem_free < 700:
        found.append({"level": "bad", "title": "This PC is almost out of memory",
                      "text": f"Only {mem_free} MB is free. Windows then swaps to the disk, which makes everything stutter. "
                      "Close big programs, or give the server less memory."})
    elif len(mods) >= 60 and ram < 6 or len(mods) >= 120 and ram < 8:
        can = mem_total // 1024 - 2 if mem_total else 8
        if can > ram:
            new = min(can, 8 if len(mods) < 120 else 10)
            found.append({"level": "warn", "title": f"{len(mods)} mods on {ram} GB of memory",
                          "text": "Big modpacks need more memory, or Java spends its time cleaning up. Takes effect on the next start.",
                          "fix": {"do": "more-ram", "label": f"Give it {new} GB", "value": new}})
    cpu = server.stats.get("cpu")
    cores = os.cpu_count() or 1
    if cpu is not None and cpu >= 85:
        found.append({"level": "warn", "title": "The server uses almost all of the PC's power",
                      "text": "Other programs (games, recording) get less, and so does the server. A game running on the same PC is the usual reason."})
    elif tps is not None and tps < 18 and cpu is not None and cpu <= 100 / cores * 1.6:
        found.append({"level": "ok", "title": "It's the world, not the PC",
                      "text": "Minecraft runs the world on one CPU core, and that core is full. More memory won't help; fewer mobs, items and farms will."})

    # ---- mods
    trouble = [m["title"] for m in mods if (m.get("modId") or "").lower() in server.mod_trouble]
    if trouble:
        found.append({"level": "warn", "title": "Mods printing errors: " + ", ".join(trouble[:3]) + (" and more" if len(trouble) > 3 else ""),
                      "text": "A mod that keeps hitting errors can slow every tick. Check for an update in Mods, or turn it off to test."})
    per_min = len([1 for line in recent if line[0] > time.time() - 300]) / 5
    if per_min > 120:
        found.append({"level": "warn", "title": f"The console is flooded ({int(per_min)} lines a minute)",
                      "text": "Writing that many lines costs time each tick. The console shows what keeps repeating."})

    view = server.view_distance()
    if view > 12 or (view > 8 and tps is not None and tps < 18 and len(server.players) >= 3):
        found.append({"level": "warn", "title": "The world loads far around every player",
                      "text": f"It loads {view} chunks around each player. With several players spread out, each one keeps a big area running. 8 is plenty. Takes effect on the next start.",
                      "fix": {"do": "view-8", "label": "Load 8 chunks around players"}})

    spark = server.has_spark()
    return {"at": time.time(), "took": round(time.time() - started), "tps": tps, "mspt": mspt, "behind": behind,
            "total": total, "counts": counts, "near": near, "forced": forced, "findings": found,
            "spark": "yes" if spark else ("no" if server.conf.get("kind") != "vanilla" else "vanilla"),
            "pcMem": [mem_total, mem_free], "serverMem": server.mem_mb, "ram": ram}
