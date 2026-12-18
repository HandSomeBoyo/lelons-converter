"""Mod settings files turned into plain settings (switches, numbers, lists) and back.

Used by the Servers page's mod settings pop-up (3.21.0). Reads .toml, .properties, .ini,
Forge .cfg, .yml/.yaml and .json files. Only the value on a setting's own line is changed
when saving, so the file's notes, order and spacing stay the same.
"""

import json
import re

EASY_EXT = (".toml", ".properties", ".ini", ".cfg", ".yml", ".yaml", ".json")


class ConfigError(Exception):
    pass


def supported(path):
    return str(path or "").lower().endswith(EASY_EXT)


# ---------------------------------------------------------------- names and notes

def nice_name(key):
    """maxGenerationRequestDistance / max_generation-distance -> Max generation request distance."""
    k = str(key).split(".")[-1].strip("\"'")
    k = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", k)
    k = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1 \2", k)
    k = re.sub(r"[_\-]+", " ", k).strip()
    words = k.split()
    if not words:
        return str(key)
    out = [w if w.isupper() and len(w) > 1 else w.lower() for w in words]
    out[0] = out[0][:1].upper() + out[0][1:]
    return " ".join(out)


RE_RANGE = re.compile(r"range\s*[:=]\s*(?:\[\s*)?(-?[\d.]+)\s*(?:~|-|to|,|\.\.)\s*(-?[\d.]+)", re.I)
RE_ALLOWED = re.compile(r"(?:allowed values|valid values|options|possible values)\s*[:=]\s*(.+)", re.I)
RE_MINMAX = re.compile(r"^\s*(min|max)(?:imum)?\s*[:=]\s*(-?[\d.]+)\s*$", re.I)
RE_DEFAULT = re.compile(r"^\s*default(?: value)?\s*[:=]\s*(.+?)\s*$", re.I)


def read_notes(lines):
    """A setting's notes (the comment lines above it) -> about text, min, max, options, default."""
    about, info = [], {}
    for raw in lines:
        t = raw.strip()
        if not t or set(t) <= set("-=#*/ "):
            continue
        m = RE_RANGE.search(t)
        if m:
            try:
                info["min"], info["max"] = float(m.group(1)), float(m.group(2))
            except ValueError:
                pass
            continue
        m = RE_MINMAX.match(t)
        if m:
            try:
                info[m.group(1).lower()] = float(m.group(2))
            except ValueError:
                pass
            continue
        m = RE_ALLOWED.search(t)
        if m:
            opts = [o.strip().strip("\"'") for o in re.split(r"[,|]", m.group(1)) if o.strip()]
            if 1 < len(opts) <= 12:
                info["options"] = opts
            continue
        m = RE_DEFAULT.match(t)
        if m:
            info["default"] = m.group(1).strip().strip("\"'")
            continue
        about.append(t)
    text = " ".join(about)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > 260:
        cut = text[:260]
        text = cut[: cut.rfind(" ")] + "..." if " " in cut else cut + "..."
    info["about"] = text
    return info


# ---------------------------------------------------------------- values

def _plain_value(text):
    """A raw value -> (type, value, quote) or None when it isn't a simple value (a list, a table...)."""
    t = text.strip()
    if not t:
        return ("str", "", "")
    if t[0] in "[{":
        return None
    if t[0] in "\"'":
        q = t[0]
        if len(t) >= 2 and t.endswith(q):
            inner = t[1:-1]
            if q == '"':
                try:
                    inner = json.loads(t) if '\\' in inner else inner
                except ValueError:
                    pass
            return ("str", inner, q)
        return None
    low = t.lower()
    if low in ("true", "false"):
        return ("bool", low == "true", "")
    if re.fullmatch(r"[-+]?\d+", t):
        return ("int", int(t), "")
    if re.fullmatch(r"[-+]?(\d+\.\d*|\.\d+|\d+)([eE][-+]?\d+)?", t):
        return ("float", float(t), "")
    return ("str", t, "")


def _split_value(rest, hash_comments=True):
    """'value  # note' -> (value text, start, end) within rest."""
    i = 0
    while i < len(rest) and rest[i] in " \t":
        i += 1
    start = i
    if i < len(rest) and rest[i] in "\"'":
        q = rest[i]
        j = i + 1
        while j < len(rest):
            if rest[j] == "\\" and q == '"':
                j += 2
                continue
            if rest[j] == q:
                break
            j += 1
        end = min(j + 1, len(rest))
        return rest[start:end], start, end
    end = len(rest)
    if hash_comments:
        m = re.search(r"\s#", rest[start:])
        if m:
            end = start + m.start()
    while end > start and rest[end - 1] in " \t":
        end -= 1
    return rest[start:end], start, end


def _show(value, typ, quote, fmt):
    if typ == "bool":
        return "true" if value else "false"
    if typ == "int":
        return str(int(value))
    if typ == "float":
        v = float(value)
        return str(int(v)) + ".0" if v == int(v) else repr(v)
    s = str(value)
    if fmt == "toml":
        return json.dumps(s, ensure_ascii=False) if quote != "'" or "'" in s else "'" + s + "'"
    if fmt == "yaml":
        if quote == '"' or (not quote and (s == "" or re.search(r"^[\s\-?:,\[\]{}#&*!|>'\"%@`]|: |\s#|\s$", s) or s.lower() in ("true", "false", "yes", "no", "null", "~") or _plain_value(s)[0] != "str")):
            return json.dumps(s, ensure_ascii=False)
        if quote == "'":
            return "'" + s.replace("'", "''") + "'"
        return s
    if quote:
        return quote + s + quote
    return s


def _fit(setting, value):
    """A value from the page -> the setting's own type (raises ConfigError if it doesn't fit)."""
    typ = setting["type"]
    try:
        if typ == "bool":
            if isinstance(value, str):
                return value.strip().lower() == "true"
            return bool(value)
        if typ == "int":
            v = int(round(float(value)))
        elif typ == "float":
            v = float(value)
        else:
            v = str(value)
            if "\n" in v or "\r" in v:
                raise ConfigError(f"\"{setting['name']}\" can't have more than one line.")
            if setting.get("options") and v not in setting["options"]:
                raise ConfigError(f"\"{setting['name']}\" has to be one of the choices.")
            return v
    except (TypeError, ValueError):
        raise ConfigError(f"\"{setting['name']}\" needs a number.") from None
    if "min" in setting and v < setting["min"]:
        raise ConfigError(f"\"{setting['name']}\" can't be lower than {_num(setting['min'])}.")
    if "max" in setting and v > setting["max"]:
        raise ConfigError(f"\"{setting['name']}\" can't be higher than {_num(setting['max'])}.")
    return v


def _num(v):
    return str(int(v)) if float(v) == int(v) else str(v)


# ---------------------------------------------------------------- line files (toml, properties, ini, cfg, yaml)

def _fmt(path):
    p = str(path or "").lower()
    if p.endswith(".toml"):
        return "toml"
    if p.endswith((".yml", ".yaml")):
        return "yaml"
    if p.endswith(".json"):
        return "json"
    if p.endswith(".cfg"):
        return "cfg"
    if p.endswith(".ini"):
        return "ini"
    return "properties"


RE_TOML_HEAD = re.compile(r"^\s*(\[\[?)\s*([^\]]+?)\s*\]\]?\s*(#.*)?$")
RE_TOML_KEY = re.compile(r"""^(\s*)("[^"]*"|'[^']*'|[A-Za-z0-9_\-.]+)\s*=(.*)$""")
RE_PROP_KEY = re.compile(r"^(\s*)([^=:#!\s][^=:]*?)\s*[=:](.*)$")
RE_CFG_KEY = re.compile(r"""^(\s*)([BIDS]):("[^"]+"|[^=]+?)\s*=(.*)$""")
RE_CFG_OPEN = re.compile(r"""^\s*("[^"]+"|[^{#]+?)\s*\{\s*$""")
RE_YAML_KEY = re.compile(r"""^(\s*)("[^"]*"|'[^']*'|[^\s#:\-][^:#]*?)\s*:(\s.*|)$""")


def _parse_lines(text, fmt):
    lines = text.split("\n")
    out, notes, section, skip_to, notes_at = [], [], [], None, -1
    yaml_stack = []  # [(indent, key)]
    for i, line in enumerate(lines):
        s = line.strip()
        if skip_to:
            if skip_to in s:
                skip_to = None
            continue
        if not s:
            notes = []
            continue
        if s.startswith(("#", ";", "//", "!")) and not (fmt == "cfg" and s == "}"):
            if not notes:
                notes_at = i
            notes.append(s.lstrip("#;/! \t"))
            continue
        key, rest, start_col, typ_hint = None, None, 0, ""
        if fmt == "toml":
            m = RE_TOML_HEAD.match(line)
            if m:
                section = None if m.group(1) == "[[" else [p.strip().strip("\"'") for p in m.group(2).split(".")]
                notes = []
                continue
            m = RE_TOML_KEY.match(line)
            if m and section is not None:
                key, rest = m.group(2), m.group(3)
                start_col = len(line) - len(rest)
        elif fmt == "cfg":
            if s == "}":
                section = section[:-1]
                notes = []
                continue
            m = RE_CFG_OPEN.match(line)
            if m:
                section = section + [m.group(1).strip().strip('"')]
                notes = []
                continue
            m = RE_CFG_KEY.match(line)
            if m:
                typ_hint, key, rest = m.group(2), m.group(3).strip(), m.group(4)
                start_col = len(line) - len(rest)
                if rest.strip() == "<":  # (a list)
                    skip_to = ">"
                    notes = []
                    continue
        elif fmt == "yaml":
            if s.startswith("-") or s in ("---", "..."):
                notes = []
                continue
            m = RE_YAML_KEY.match(line)
            if m:
                ind = len(m.group(1))
                while yaml_stack and yaml_stack[-1][0] >= ind:
                    yaml_stack.pop()
                section = [k for _, k in yaml_stack]
                key, rest = m.group(2).strip(), m.group(3)
                start_col = len(line) - len(rest)
                if not rest.strip() or rest.strip().startswith("#"):
                    yaml_stack.append((ind, key.strip("\"'")))
                    notes = []
                    continue
                if rest.strip()[:1] in ("|", ">", "&", "*", "!"):
                    notes = []
                    continue
        else:  # properties / ini
            if fmt == "ini" and s.startswith("[") and s.endswith("]"):
                section = [s[1:-1].strip()]
                notes = []
                continue
            m = RE_PROP_KEY.match(line)
            if m:
                key, rest = m.group(2).strip(), m.group(3)
                start_col = len(line) - len(rest)
        if key is None:
            notes = []
            continue
        if fmt == "toml" and rest.strip()[:1] in "[{":
            depth = rest.count("[") + rest.count("{") - rest.count("]") - rest.count("}")
            if depth > 0:
                skip_to = "]" if rest.strip()[0] == "[" else "}"
            notes = []
            continue
        raw, a, b = _split_value(rest, hash_comments=fmt in ("toml", "yaml"))
        val = _plain_value(raw) if fmt in ("toml", "yaml") else _prop_value(raw, typ_hint)
        if val is None:
            notes = []
            continue
        typ, value, quote = val
        clean = key.strip("\"'")
        sec = list(section or [])
        if notes_at == 0 and not out and len(notes) > 1:
            notes = notes[1:]  # (the file's own title line, not this setting's)
        info = read_notes(notes)
        notes = []
        item = {"id": ".".join(sec + [clean]), "key": clean, "section": ".".join(sec), "name": nice_name(clean),
                "type": typ, "value": value, "line": i, "col": (start_col + a, start_col + b), "quote": quote,
                "about": info.get("about", "")}
        for k in ("min", "max"):
            if k in info and typ in ("int", "float"):
                item[k] = int(info[k]) if typ == "int" else info[k]
        if info.get("options") and typ == "str":
            item["options"] = info["options"]
            if value not in item["options"]:
                item["options"] = [value] + item["options"]
        if "default" in info:
            d = _plain_value(info["default"])
            if d and d[0] == typ or (d and typ == "float" and d[0] == "int"):
                item["default"] = d[1]
        out.append(item)
    return out


def _prop_value(raw, hint=""):
    t = raw.strip()
    if hint == "B":
        return ("bool", t.lower() == "true", "")
    if hint == "S":
        return ("str", t, "")
    v = _plain_value(t)
    if v is None:
        return ("str", t, "")
    if v[0] == "str" and v[2]:
        return ("str", t, "")  # (quotes are part of the value in these files)
    if hint == "D" and v[0] == "int":
        return ("float", float(v[1]), "")
    return v


# ---------------------------------------------------------------- json

def _parse_json(text):
    try:
        data = json.loads(text)
    except ValueError:
        raise ConfigError("This file has a mistake in it, so only the File view can open it.") from None
    out = []

    def walk(obj, path):
        for k, v in obj.items():
            p = path + [str(k)]
            if isinstance(v, dict):
                walk(v, p)
            elif isinstance(v, bool):
                out.append(("bool", v, p))
            elif isinstance(v, int):
                out.append(("int", v, p))
            elif isinstance(v, float):
                out.append(("float", v, p))
            elif isinstance(v, str) and "\n" not in v:
                out.append(("str", v, p))

    if isinstance(data, dict):
        walk(data, [])
    return [{"id": ".".join(p), "key": p[-1], "section": ".".join(p[:-1]), "name": nice_name(p[-1]),
             "type": t, "value": v, "about": "", "path": p} for t, v, p in out]


# ---------------------------------------------------------------- the two things the app calls

def parse(path, text):
    """A settings file -> list of settings (only simple ones: on/off, numbers, words)."""
    if not supported(path):
        raise ConfigError("VaultHub can't show this kind of file as switches yet. Use the File view.")
    fmt = _fmt(path)
    items = _parse_json(text) if fmt == "json" else _parse_lines(text, fmt)
    seen, out = set(), []
    for it in items:
        if it["id"] in seen:
            continue
        seen.add(it["id"])
        out.append(it)
    return out


def apply(path, text, changes):
    """Put new values into the file's text. changes = {setting id: value}. Returns the new text."""
    settings = {s["id"]: s for s in parse(path, text)}
    fmt = _fmt(path)
    fixed = {}
    for sid, value in (changes or {}).items():
        s = settings.get(sid)
        if not s:
            raise ConfigError("A setting changed in the file while you were editing. Close and open it again.")
        fixed[sid] = _fit(s, value)
    if fmt == "json":
        data = json.loads(text)
        for sid, v in fixed.items():
            obj = data
            for k in settings[sid]["path"][:-1]:
                obj = obj[k]
            obj[settings[sid]["path"][-1]] = v
        m = re.search(r"\n([ \t]+)\S", text)
        indent = m.group(1) if m else 2
        if isinstance(indent, str) and set(indent) == {" "}:
            indent = len(indent)
        out = json.dumps(data, indent=indent, ensure_ascii=False)
        return out + ("\n" if text.endswith("\n") else "")
    lines = text.split("\n")
    for sid, v in fixed.items():
        s = settings[sid]
        a, b = s["col"]
        line = lines[s["line"]]
        typ = "float" if s["type"] == "float" else s["type"]
        lines[s["line"]] = line[:a] + _show(v, typ, s.get("quote", ""), fmt) + line[b:]
    return "\n".join(lines)


def public(settings):
    """Settings as the page gets them (no line numbers)."""
    return [{k: v for k, v in s.items() if k not in ("line", "col", "quote", "path")} for s in settings]


# ---------------------------------------------------------------- Distant Horizons

DH_FILE = "config/DistantHorizons.toml"
# The settings worth showing first, in plain words. ids are section.key in DistantHorizons.toml.
DH_KEY_SETTINGS = [
    {"id": "server.maxGenerationRequestDistance", "name": "How far the server builds land",
     "about": "In chunks, around each player. Bigger means more to see, but more disk space and more work for your PC.",
     "ui": "slider", "min": 256, "max": 4096, "step": 256, "unit": "chunks"},
    {"id": "server.playerBandwidthLimit", "name": "Speed limit per player",
     "about": "How fast far land is sent to each player. Lower it if friends have slow internet.",
     "ui": "seg", "choices": [[200, "Low"], [500, "Normal"], [2000, "Fast"], [0, "No limit"]]},
    {"id": "server.enableRealTimeUpdates", "name": "Show changes in far land",
     "about": "When someone builds or digs far away, everyone sees it in the distance.", "ui": "switch"},
    {"id": "common.multiThreading.numberOfThreads", "name": "CPU cores it can use",
     "about": "More builds far land faster, but leaves less for the game itself.", "ui": "slider", "min": 1, "max": 16, "step": 1, "unit": "cores"},
]

RE_DH_PROGRESS = re.compile(r"Generated radius: ([\d.,]+) / ([\d.,]+) chunks \((\d+) cps, ([\d.,]+)%\), ETA: (.+?)\s*$")


def is_dh(mod):
    t = re.sub(r"[^a-z]", "", str(mod.get("title", "")).lower())
    return t == "distanthorizons" or str(mod.get("modId", "")).lower() == "distanthorizons"


def dh_pregen(log):
    """Where Distant Horizons' "build the far land" job is, from the server's console lines."""
    state = {"state": "idle"}
    for _, text, _kind in log:
        if "Starting pregen" in text:
            state = {"state": "running", "pct": 0}
        elif "Pregen is complete" in text:
            state = {"state": "done"}
        elif "Pregen is cancelled" in text:
            state = {"state": "stopped"}
        elif "Pregen failed" in text or "Unknown dimension" in text:
            state = {"state": "failed", "why": text.split("]: ")[-1][:200]}
        else:
            m = RE_DH_PROGRESS.search(text)
            if m:
                try:
                    pct = float(m.group(4).replace(",", "."))
                except ValueError:
                    pct = 0
                state = {"state": "running", "pct": min(100.0, pct), "eta": m.group(5)}
    return state
