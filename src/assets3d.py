"""(4.2) The 3D assets page: finds 3D models, textures and skies on other sites, shows them in the app, and keeps the ones
you download in folders you can also open yourself: Documents/VaultHub 3D/<project>/Models, Textures or Skies.

Poly Haven needs no account. Sketchfab and Thingiverse want the user's own key for downloading (Thingiverse for searching
too). CGTrader and Fab don't let other apps search them, so the page opens those in the browser.

Each thing you keep is a folder with its files and a vaulthub.json that says what it is. The folders are the library:
moving or deleting one in File Explorer is fine.
"""

import json
import os
import re
import shutil
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile

import glb
import names
import settings
import windows
from version import VERSION

AGENT = f"VaultHub/{VERSION} (desktop app; 3D asset browser)"
POLY = "https://api.polyhaven.com"
SKETCHFAB = "https://api.sketchfab.com/v3"
THINGIVERSE = "https://api.thingiverse.com"
PER_PAGE = 24
MAX_BYTES = 2 * 1024 ** 3
LOOSE = "Not sorted"
PLACES = {"model": "Models", "texture": "Textures", "sky": "Skies"}
KINDS = {place: kind for kind, place in PLACES.items()}
INFO = "vaulthub.json"
THUMB = "preview.img"
CACHE = os.path.join(settings.DATA_DIR, "3d-cache")
OWN = {".glb": "model", ".fbx": "model", ".obj": "model", ".stl": "model", ".blend": "model", ".zip": "model",
       ".hdr": "sky", ".exr": "sky"}
BEST = (".glb", ".gltf", ".fbx", ".obj", ".stl", ".blend")  # what to use when a .zip has several
CHIPS = {  # the chips on the page -> words in Poly Haven's categories and tags
    "Wood": {"wood", "planks", "bark"}, "Stone": {"rock", "stone", "marble", "concrete"}, "Brick": {"brick", "bricks"},
    "Ground": {"terrain", "ground", "sand", "dirt", "grass", "snow"}, "Fabric": {"fabric", "leather", "cloth"},
    "Metal": {"metal", "rust"},
    "Day": {"midday", "morning-afternoon", "morning", "afternoon"}, "Sunset": {"sunrise-sunset", "sunset", "sunrise"},
    "Night": {"night"}, "Indoor": {"indoor", "studio"},
}

_lock = threading.RLock()
_poly = {}   # "models" -> (when, assets)
_files = {}  # a Poly Haven asset -> its files
_seen = {}   # key -> what a search came back with; only these can be opened or downloaded
_jobs = {}   # key -> {"busy", "progress", "error", "id"}
_busy = {}   # what's being fetched for a look right now, so two asks don't fetch it twice


class Error(Exception):
    """Shown to the user as it is. need: the site whose key is missing or wrong."""

    def __init__(self, text, need=""):
        super().__init__(text)
        self.need = need


# ---------------------------------------------------------------- the sites

class _Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not newurl.startswith("https://"):
            raise Error("That site sent something unexpected.")
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new and urllib.parse.urlsplit(newurl).netloc != urllib.parse.urlsplit(req.full_url).netloc:
            new.headers.pop("Authorization", None)  # (your key is only for the site it belongs to)
        return new


_opener = urllib.request.build_opener(_Redirect)
SITES = {"ph": "Poly Haven", "sk": "Sketchfab", "tv": "Thingiverse"}


def _open(url, src, key="", timeout=30):
    if not url.startswith("https://"):
        raise Error("That site sent something unexpected.")
    headers = {"User-Agent": AGENT}
    if key:
        headers["Authorization"] = key
    site = SITES[src]
    try:
        return _opener.open(urllib.request.Request(url, headers=headers), timeout=timeout)
    except urllib.error.HTTPError as e:
        if e.code == 401 or (e.code == 403 and key and src == "sk"):
            raise Error(f"{site} didn't accept your key. Copy it again and paste it here.", src) from None
        if e.code == 403:
            raise Error(f"{site} said no to this one. Try it on their website.") from None
        if e.code == 404:
            raise Error(f"This one isn't on {site} anymore.") from None
        if e.code == 429:
            raise Error(f"Too many requests to {site}. Wait a minute and try again.") from None
        raise Error(f"{site} isn't answering right now. Try again in a bit.") from None
    except (urllib.error.URLError, OSError, ValueError):
        raise Error(f"Couldn't reach {site}. Check your internet connection.") from None


def _json(url, src, key=""):
    with _open(url, src, key) as r:
        try:
            return json.loads(r.read(64 * 1024 * 1024).decode("utf-8", "replace"))
        except (ValueError, OSError):
            raise Error(f"{SITES[src]} isn't answering right now. Try again in a bit.") from None


def _fetch(url, path, src, key="", progress=None):
    """Download to path. progress(bytes) is called as it comes in."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp, got = path + ".part", 0
    try:
        with _open(url, src, key) as r, open(tmp, "wb") as f:
            want = int(r.headers.get("Content-Length") or 0)
            while chunk := r.read(256 * 1024):
                got += len(chunk)
                if got > MAX_BYTES:
                    raise Error("This one is too big.")
                f.write(chunk)
                if progress:
                    progress(len(chunk))
        if want and got < want:
            raise Error("The download stopped halfway. Try again.")
        os.replace(tmp, path)
    except OSError:
        raise Error("The download stopped. Check your internet and disk space.") from None
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass
    return path


def _key(src):
    key = settings.load().get(f"a3_{src}_key") or ""
    return f"{'Token' if src == 'sk' else 'Bearer'} {key}" if key else ""


def set_key(src, key):
    key = re.sub(r"\s+", "", str(key or ""))
    if src not in ("sk", "tv"):
        raise Error("Unknown site.")
    if key:
        if not re.fullmatch(r"[A-Za-z0-9_\-]{16,100}", key):
            raise Error("That doesn't look like a key. Copy all of it and try again.")
        if src == "sk":
            _json(SKETCHFAB + "/me", "sk", "Token " + key)
        else:
            _json(f"{THINGIVERSE}/search/cube/?type=things&per_page=1", "tv", "Bearer " + key)
    settings.save(**{f"a3_{src}_key": key})


def _remember(item):
    with _lock:
        key = item["key"] = f"{item['src']}-{item['id']}"
        old = _seen.pop(key, {})
        _seen[key] = {**old, **item}
        if len(_seen) > 4000:
            for k in list(_seen)[:1000]:
                del _seen[k]
    return item


def _found(key):
    with _lock:
        item = _seen.get(str(key))
    if not item:
        raise Error("Search for it again first.")
    return item


def _number(n):
    n = int(n or 0)
    return f"{n / 1e6:.1f}M" if n >= 1e6 else f"{n / 1e3:.0f}K" if n >= 1e4 else f"{n / 1e3:.1f}K" if n >= 1000 else str(n)


def _poly_list(kind):
    kind = {"model": "models", "texture": "textures", "sky": "hdris"}[kind]
    with _lock:
        had = _poly.get(kind)
    if had and time.time() - had[0] < 6 * 3600:
        return had[1]
    try:
        data = _json(f"{POLY}/assets?type={kind}", "ph")
    except Error:
        if had:
            return had[1]
        raise
    if not isinstance(data, dict):
        raise Error("Poly Haven isn't answering right now. Try again in a bit.")
    with _lock:
        _poly[kind] = (time.time(), data)
    return data


def _words(asset):
    words = {str(w).lower() for w in (asset.get("categories") or []) + (asset.get("tags") or [])}
    words |= {w for w in re.split(r"[^a-z\-]+", str(asset.get("category") or "").lower()) if w}
    for value in (asset.get("attributes") or {}).values():
        words |= {str(v).lower() for v in (value if isinstance(value, list) else [value])}
    return words


def _poly_search(kind, query, page, chip):
    wanted, found = query.lower().split(), []
    for slug, asset in _poly_list(kind).items():
        if not re.fullmatch(r"[A-Za-z0-9_\-]+", slug) or not isinstance(asset, dict):
            continue
        words, name = _words(asset), str(asset.get("name") or slug)
        if chip in CHIPS and not CHIPS[chip] & words:
            continue
        text = f"{name} {slug} {' '.join(words)}".lower()
        if all(w in text for w in wanted):
            title = sum(w in name.lower() for w in wanted)
            found.append((title, asset.get("download_count") or 0, slug, name, asset, words))
    found.sort(key=lambda f: (-f[0], -f[1]))
    items = []
    for _t, _d, slug, name, asset, words in found[(page - 1) * PER_PAGE:page * PER_PAGE]:
        sort = next((c for c, w in (list(CHIPS.items())[:6] if kind == "texture" else list(CHIPS.items())[6:]) if w & words), "") if kind != "model" else ""
        thumb = str(asset.get("thumbnail_url") or f"https://cdn.polyhaven.com/asset_img/thumbs/{slug}.png?width=256&height=256")
        items.append(_remember({"src": "ph", "id": slug, "kind": kind, "name": name, "by": ", ".join((asset.get("authors") or {}).keys()),
                                "thumb": re.sub(r"([?&](?:width|height)=)\d+", r"\g<1>420", thumb), "sort": sort,
                                "license": "Free to use (CC0)", "page": f"https://polyhaven.com/a/{slug}"}))
    return {"items": items, "more": len(found) > page * PER_PAGE}


def _sketch_item(m):
    images = [i for i in ((m.get("thumbnails") or {}).get("images") or []) if str(i.get("url") or "").startswith("https://")]
    images.sort(key=lambda i: abs((i.get("width") or 0) - 480))
    license_name = m.get("license") or {}
    return {"src": "sk", "id": str(m.get("uid")), "kind": "model", "name": str(m.get("name") or "Untitled")[:120],
            "by": str((m.get("user") or {}).get("displayName") or "")[:80], "thumb": images[0]["url"] if images else "",
            "license": str(license_name.get("label") or license_name.get("fullName") or ""), "tri": _number(m.get("faceCount")),
            "page": f"https://sketchfab.com/3d-models/{m.get('uid')}"}


def _sketch_search(query, cursor):
    params = {"type": "models", "downloadable": "true", "count": PER_PAGE, "archives_flavours": "false"}
    if query:
        params["q"] = query
    else:
        params.update(staffpicked="true", sort_by="-likeCount")
    if cursor:
        params["cursor"] = cursor
    data = _json(f"{SKETCHFAB}/search?{urllib.parse.urlencode(params)}", "sk")
    items = [_remember(_sketch_item(m)) for m in data.get("results") or []
             if re.fullmatch(r"[0-9a-f]{32}", str(m.get("uid"))) and not m.get("isAgeRestricted") and m.get("isDownloadable", True)]
    return {"items": items, "more": (data.get("cursors") or {}).get("next") or ""}


def _thing_search(query, page):
    key = _key("tv")
    if not key:
        raise Error("Thingiverse needs a key first.", "tv")
    q = urllib.parse.urlencode({"type": "things", "sort": "relevant" if query else "popular", "page": page, "per_page": PER_PAGE})
    data = _json(f"{THINGIVERSE}/search/{urllib.parse.quote(query or 'popular', safe='')}/?{q}", "tv", key)
    hits = data.get("hits") if isinstance(data, dict) else data
    items = []
    for t in hits or []:
        if not str(t.get("id") or "").isdigit() or t.get("is_nsfw"):
            continue
        thumb = str(t.get("preview_image") or t.get("thumbnail") or "")
        items.append(_remember({"src": "tv", "id": str(t["id"]), "kind": "model", "name": str(t.get("name") or "Untitled")[:120],
                                "by": str((t.get("creator") or {}).get("name") or "")[:80], "thumb": thumb if thumb.startswith("https://") else "",
                                "license": str(t.get("license") or ""), "page": f"https://www.thingiverse.com/thing:{t['id']}"}))
    return {"items": items, "more": len(hits or []) >= PER_PAGE}


def search(src, kind, query, page=1, chip=""):
    query = re.sub(r"\s+", " ", str(query or "")).strip()[:80]
    number = max(1, min(200, int(page))) if str(page).isdigit() else 1
    if src == "ph" and kind in PLACES:
        return _poly_search(kind, query, number, str(chip))
    if src == "sk":
        return _sketch_search(query, "" if page in (1, "1", "", None) else str(page)[:200])
    if src == "tv":
        return _thing_search(query, number)
    raise Error("Unknown site.")


# ---------------------------------------------------------------- one asset's files

def _poly_files(slug):
    with _lock:
        if slug in _files:
            return _files[slug]
    data = _json(f"{POLY}/files/{slug}", "ph")
    with _lock:
        _files[slug] = data
    return data


def _res(tree, want):
    """The size asked for, or the closest smaller one there is ("2k")."""
    sizes = sorted((r for r in tree if re.fullmatch(r"\d+k", r)), key=lambda r: int(r[:-1]))
    if not sizes:
        raise Error("This one has no files to download.")
    fitting = [r for r in sizes if int(r[:-1]) <= int(want[:-1])]
    return fitting[-1] if fitting else sizes[0]


def _tree(item):
    files = _poly_files(item["id"])
    name = {"model": "gltf", "sky": "hdri"}.get(item["kind"]) or next((k for k in ("Diffuse", "diffuse", "diff", "Color") if k in files), "")
    if not isinstance(files.get(name), dict):
        raise Error("This one has no files VaultHub can use. Get it on their website.")
    return files, files[name]


def _maps(files, res):
    """The pictures of a texture: {"color": file, "normal": file, "arm": file, ...}"""
    names_ = {"color": ("Diffuse", "diffuse", "diff", "Color"), "normal": ("nor_gl",), "arm": ("arm",), "rough": ("Rough", "rough"),
              "height": ("Displacement", "disp")}
    out = {}
    for what, options in names_.items():
        tree = next((files[o] for o in options if isinstance(files.get(o), dict)), None)
        if tree:
            formats = tree.get(_res(tree, res)) or {}
            file = formats.get("jpg") or formats.get("png")
            if file:
                out[what] = file
    if "color" not in out:
        raise Error("This texture has no color picture.")
    return out


def look(key):
    """What the viewer needs to show: more facts, and the addresses of the files to load."""
    item = dict(_found(key))
    src, kind = item["src"], item["kind"]
    out = {"item": item, "sizes": [], "files": {}}
    if src == "ph":
        _all, tree = _tree(item)
        out["sizes"] = [r.upper() for r in sorted((r for r in tree if re.fullmatch(r"\d+k", r)), key=lambda r: int(r[:-1])) if int(r[:-1]) <= 8]
    if src == "sk":  # (their own viewer: it needs no key)
        out["embed"] = f"https://sketchfab.com/models/{item['id']}/embed?autostart=1&ui_theme=dark&dnt=1&ui_infos=0"
        try:
            more = _json(f"{SKETCHFAB}/models/{item['id']}", "sk")
            lic = more.get("license") or {}
            if lic.get("label"):
                item["license"] = lic["label"]
                item["credit"] = bool(lic.get("requirements"))
            item["licenseUrl"] = lic.get("url") or ""
            _remember(item)
        except Error:
            pass
        return out
    out["files"] = {name: f"/a3-look/{key}/{name}" for name in (("color", "normal", "arm") if kind == "texture" else ("main",))}
    return out


def look_file(key, name):
    """One file for the viewer, small, fetched once and kept for a few days."""
    item = _found(key)
    if name not in ("main", "color", "normal", "arm"):
        raise Error("No such file.")
    base = os.path.join(CACHE, key)
    path = os.path.join(base, name + {"sky": ".hdr", "texture": ".jpg", "model": ".glb"}[item["kind"]])
    with _lock:
        gate = _busy.setdefault(path, threading.Lock())
    with gate:
        if os.path.isfile(path):
            os.utime(path)
            return path
        os.makedirs(base, exist_ok=True)
        if item["src"] == "tv":
            work = os.path.join(base, "work-" + uuid.uuid4().hex[:6])
            try:
                shutil.copyfile(_thing_get(item, work, None), path + ".new")
                os.replace(path + ".new", path)
            finally:
                shutil.rmtree(work, ignore_errors=True)
            return path
        files, _t = _tree(item)
        if item["kind"] == "texture":
            file = _maps(files, "1k").get(name)
            if not file:
                raise Error("No such file.")
            return _fetch(file["url"], path, "ph")
        if item["kind"] == "sky":
            return _fetch(_sky_file(files, "2k")["url"], path, "ph")
        work = os.path.join(base, "work-" + uuid.uuid4().hex[:6])
        try:
            return _poly_model(files, "1k", work, path, lambda n: None)
        finally:
            shutil.rmtree(work, ignore_errors=True)


def _sky_file(files, res):
    formats = files["hdri"][_res(files["hdri"], res)]
    file = formats.get("hdr") or formats.get("exr")
    if not file:
        raise Error("This sky has no file VaultHub can use.")
    return file


def _safe_rel(rel):
    bits = [b for b in str(rel).replace("\\", "/").split("/") if b not in ("", ".")]
    if not bits or ".." in bits or any(":" in b for b in bits):
        raise Error("That site sent something unexpected.")
    return os.path.join(*bits)


def _poly_model(files, res, work, out, step):
    main = files["gltf"][_res(files["gltf"], res)]["gltf"]
    gltf = os.path.join(work, "model.gltf")
    _fetch(main["url"], gltf, "ph", progress=step)
    for rel, file in (main.get("include") or {}).items():
        _fetch(file["url"], os.path.join(work, _safe_rel(rel)), "ph", progress=step)
    return glb.pack(gltf, out)


def _thing_get(item, folder, step):
    """A thing's .stl files, and the biggest one as a .glb too. Returns the .glb. step=None: only the biggest one, for a look."""
    key = _key("tv")
    if not key:
        raise Error("Thingiverse needs a key first.", "tv")
    listed = _json(f"{THINGIVERSE}/things/{item['id']}/files", "tv", key)
    parts = [f for f in (listed if isinstance(listed, list) else []) if str(f.get("name") or "").lower().endswith(".stl")][:30]
    if not parts:
        raise Error("This thing has no .stl files. Get it on their website.")
    parts.sort(key=lambda f: -int(f.get("size") or 0))
    first = None
    for f in parts if step is not None else parts[:1]:
        name = names.safe_stem(os.path.splitext(str(f["name"]))[0], "part")
        path = _free(os.path.join(folder, name + ".stl"))
        _fetch(str(f.get("download_url") or f.get("url") or ""), path, "tv", key, step)
        first = first or path
    return glb.from_stl(first, os.path.splitext(first)[0] + ".glb")


def _free(path):
    base, ext = os.path.splitext(path)
    n = 2
    while os.path.exists(path):
        path = f"{base} {n}{ext}"
        n += 1
    return path


# ---------------------------------------------------------------- downloading

def get(key, size="2K", folder=LOOSE):
    """Start downloading something a search found into My library. Follow it with jobs()."""
    item = _found(key)
    had = _have(key)
    if had:
        return {"id": had["id"]}
    if item["src"] in ("sk", "tv") and not _key(item["src"]):
        raise Error(f"{SITES[item['src']]} needs a key first.", item["src"])
    size = str(size).lower() if re.fullmatch(r"\d{1,2}k", str(size).lower()) else "2k"
    folder = _folder_name(folder)
    with _lock:
        job = _jobs.get(key)
        if job and job["busy"]:
            return {}
        job = _jobs[key] = {"busy": True, "progress": 0, "error": "", "need": "", "id": ""}
    threading.Thread(target=_get, args=(item, key, size, folder, job), daemon=True).start()
    return {}


def _get(item, key, size, folder, job):
    work = os.path.join(CACHE, "new-" + uuid.uuid4().hex)
    try:
        os.makedirs(work, exist_ok=True)
        done = {"got": 0, "all": 0}

        def step(n):
            done["got"] += n
            if done["all"]:
                job["progress"] = min(99, int(done["got"] * 100 / done["all"]))

        name = names.safe_stem(item["name"], "Untitled")
        main = os.path.join(work, name + ".glb")
        if item["src"] == "ph":
            files, _t = _tree(item)
            if item["kind"] == "model":
                gltf = files["gltf"][_res(files["gltf"], size)]["gltf"]
                done["all"] = int(gltf.get("size") or 0) + sum(int(f.get("size") or 0) for f in (gltf.get("include") or {}).values())
                parts = os.path.join(work, "parts")
                _poly_model(files, size, parts, main, step)
                shutil.rmtree(parts, ignore_errors=True)
            elif item["kind"] == "sky":
                file = _sky_file(files, size)
                done["all"] = int(file.get("size") or 0)
                main = os.path.join(work, name + os.path.splitext(urllib.parse.urlsplit(file["url"]).path)[1].lower())
                _fetch(file["url"], main, "ph", progress=step)
            else:
                maps = _maps(files, size)
                done["all"] = sum(int(f.get("size") or 0) for f in maps.values())
                got = {}
                for what, file in maps.items():
                    got[what] = _fetch(file["url"], os.path.join(work, f"{name} {what}" + os.path.splitext(urllib.parse.urlsplit(file["url"]).path)[1].lower()),
                                       "ph", progress=step)
                glb.from_texture(name, got["color"], got.get("normal"), got.get("arm"), main)
        elif item["src"] == "sk":
            links = _json(f"{SKETCHFAB}/models/{item['id']}/download", "sk", _key("sk"))
            file = links.get("glb") or links.get("gltf")
            if not file or not file.get("url"):
                raise Error("The maker doesn't let this one be downloaded.")
            done["all"] = int(file.get("size") or 0)
            if links.get("glb"):
                _fetch(file["url"], main, "sk", progress=step)
            else:
                box = _fetch(file["url"], os.path.join(work, "model.zip"), "sk", progress=step)
                parts = os.path.join(work, "parts")
                _unzip(box, parts)
                glb.pack(_best(parts, (".gltf",)), main)
                shutil.rmtree(parts, ignore_errors=True)
                os.remove(box)
        else:
            main = _thing_get(item, work, step)
        thumb = os.path.join(work, THUMB)
        if item.get("thumb"):
            try:
                _fetch(item["thumb"], thumb, item["src"])
            except Error:
                pass
        info = {k: item.get(k) or "" for k in ("src", "id", "kind", "name", "by", "license", "licenseUrl", "page", "tri", "sort")}
        info.update(key=key, credit=bool(item.get("credit")), size=size.upper() if item["src"] == "ph" else "")
        job["id"] = _keep(work, info, main, folder)
        job["progress"] = 100
    except (Error, glb.Error) as e:
        job.update(error=str(e), need=getattr(e, "need", ""))
    except Exception:
        job["error"] = "That download didn't work. Try again."
    finally:
        shutil.rmtree(work, ignore_errors=True)
        job["busy"] = False


def jobs():
    with _lock:
        return {k: dict(j) for k, j in _jobs.items()}


def forget_job(key):
    with _lock:
        if key in _jobs and not _jobs[key]["busy"]:
            del _jobs[key]


# ---------------------------------------------------------------- My library: folders on this PC

def root():
    return os.path.join(windows.documents_folder(), "VaultHub 3D")


def _folder_name(name):
    name = names.safe_stem(name, "", 60)
    if not name or name.lower() == "all" or name.startswith("."):
        return LOOSE
    return next((f for f in folders() if f.lower() == name.lower()), name)


def folders():
    try:
        return sorted((e.name for e in os.scandir(root()) if e.is_dir() and not e.name.startswith(".") and e.name != LOOSE), key=str.lower)
    except OSError:
        return []


def new_folder(name):
    if not str(name or "").strip():
        raise Error("Give the folder a name.")
    name = _folder_name(name)
    try:
        os.makedirs(os.path.join(root(), name), exist_ok=True)
    except OSError:
        raise Error("Couldn't make that folder.") from None
    return name


def _keep(work, info, main, folder):
    """Move finished files into the library. Returns the new id."""
    info = {**info, "main": os.path.relpath(main, work).replace("\\", "/"), "uid": uuid.uuid4().hex[:16], "added": int(time.time())}
    with open(os.path.join(work, INFO), "w", encoding="utf-8") as f:
        json.dump(info, f, ensure_ascii=False, indent=1)
    place = os.path.join(root(), folder, PLACES[info["kind"]])
    try:
        os.makedirs(place, exist_ok=True)
        shutil.move(work, _free_dir(os.path.join(place, names.safe_stem(info["name"], "Untitled"))))
    except OSError:
        raise Error("Couldn't save it in your Documents folder. Is the disk full?") from None
    return info["uid"]


def _free_dir(path):
    new, n = path, 2
    while os.path.exists(new):
        new = f"{path} {n}"
        n += 1
    return new


def _scan():
    """Everything in the library: [(folder on disk, project, info)]"""
    out = []
    try:
        projects = [e for e in os.scandir(root()) if e.is_dir()]
    except OSError:
        return out
    for project in projects:
        for place, kind in KINDS.items():
            try:
                found = [e.path for e in os.scandir(os.path.join(project.path, place)) if e.is_dir()]
            except OSError:
                continue
            for path in found:
                try:
                    with open(os.path.join(path, INFO), encoding="utf-8") as f:
                        info = json.load(f)
                    main = os.path.join(path, _safe_rel(info["main"]))
                    if re.fullmatch(r"[0-9a-f]{16}", str(info.get("uid"))) and os.path.isfile(main):
                        out.append((path, project.name, {**info, "kind": kind, "_main": main}))
                except (OSError, ValueError, KeyError, TypeError, Error):
                    continue
    return out


def _have(key):
    for _path, _project, info in _scan():
        if info.get("key") == key:
            return {"id": info["uid"]}
    return None


def find(uid):
    for path, project, info in _scan():
        if info["uid"] == str(uid):
            return path, project, info
    raise Error("That one isn't in the folder anymore.")


def library():
    items, seen = [], set()
    for path, project, i in sorted(_scan(), key=lambda s: -(s[2].get("added") or 0)):
        if i["uid"] in seen:  # (copied in File Explorer: the copy gets a number of its own)
            try:
                i["uid"] = uuid.uuid4().hex[:16]
                with open(os.path.join(path, INFO), "w", encoding="utf-8") as f:
                    json.dump({k: v for k, v in i.items() if k != "_main"}, f, ensure_ascii=False, indent=1)
            except OSError:
                continue
        seen.add(i["uid"])
        thumb = os.path.isfile(os.path.join(path, THUMB))
        ext = os.path.splitext(i["_main"])[1].lower()
        items.append({**{k: i.get(k) or "" for k in ("key", "src", "kind", "name", "by", "license", "licenseUrl", "credit", "page", "tri", "sort", "size")},
                      "id": i["uid"], "folder": project, "ext": ext, "bytes": os.path.getsize(i["_main"]),
                      "thumb": f"/a3-file/{i['uid']}/thumb" if thumb else ""})
    return {"items": items, "folders": folders(), "root": root(),
            "keys": {s: bool(settings.load().get(f"a3_{s}_key")) for s in ("sk", "tv")}}


def main_path(uid):
    return find(uid)[2]["_main"]


def lib_file(uid, name):
    """A file of something in the library, for the viewer."""
    path, _project, info = find(uid)
    if name == "main":
        return info["_main"]
    if name == "thumb":
        return os.path.join(path, THUMB)
    raise Error("No such file.")


def move(uid, folder):
    path, project, info = find(uid)
    folder = _folder_name(folder)
    if folder == project:
        return
    place = os.path.join(root(), folder, PLACES[info["kind"]])
    try:
        os.makedirs(place, exist_ok=True)
        shutil.move(path, _free_dir(os.path.join(place, os.path.basename(path))))
    except OSError:
        raise Error("Couldn't move it. Is it open in another program?") from None


def remove(uid):
    """To the Recycle Bin, so a mistake can be undone."""
    import replays
    path = find(uid)[0]
    if not replays._recycle(path):
        raise Error("Couldn't delete it. Is it open in another program?")


def set_thumb(uid, png):
    """A picture of your own model, taken by the viewer the first time you open it."""
    path = os.path.join(find(uid)[0], THUMB)
    if png[:8] == b"\x89PNG\r\n\x1a\n" and len(png) < 3_000_000 and not os.path.exists(path):
        with open(path, "wb") as f:
            f.write(png)


# ---- your own files (also what you got from Fab, CGTrader or anywhere else)

def _unzip(path, folder):
    try:
        with zipfile.ZipFile(path) as z:
            files = [i for i in z.infolist() if not i.is_dir() and not i.filename.startswith("__MACOSX")]
            if len(files) > 5000 or sum(i.file_size for i in files) > MAX_BYTES * 2:
                raise Error("That .zip is too big.")
            for i in files:
                to = os.path.join(folder, _safe_rel(i.filename))
                os.makedirs(os.path.dirname(to), exist_ok=True)
                with z.open(i) as a, open(to, "wb") as b:
                    shutil.copyfileobj(a, b)
    except (zipfile.BadZipFile, RuntimeError, NotImplementedError, OSError):
        raise Error("That .zip couldn't be opened.") from None


def _best(folder, kinds=BEST):
    found = []
    for base, _dirs, files in os.walk(folder):
        for f in files:
            ext = os.path.splitext(f)[1].lower()
            if ext in kinds:
                path = os.path.join(base, f)
                found.append((kinds.index(ext), -os.path.getsize(path), path))
    if not found:
        raise Error("There's no 3D model in that file.")
    return min(found)[2]


def add_own(path, name, folder):
    """Add a file from this PC (it's copied). name: what it was called."""
    title, ext = os.path.splitext(os.path.basename(name))
    kind = OWN.get(ext.lower())
    if not kind:
        raise Error("VaultHub can add .glb, .fbx, .obj, .stl, .blend, .zip, .hdr and .exr files.")
    title = names.safe_stem(title, "Untitled")
    work = os.path.join(CACHE, "new-" + uuid.uuid4().hex)
    os.makedirs(work, exist_ok=True)
    try:
        if ext.lower() == ".zip":
            _unzip(path, work)
            main = _best(work)
            if main.lower().endswith(".gltf"):
                main = glb.pack(main, _free(os.path.join(work, title + ".glb")))
        else:
            main = os.path.join(work, title + ext.lower())
            shutil.copyfile(path, main)
        if main.lower().endswith(".stl"):  # (Unreal doesn't take .stl)
            main = glb.from_stl(main, os.path.splitext(main)[0] + ".glb")
        return _keep(work, {"src": "own", "id": "", "kind": kind, "name": title, "key": ""}, main, _folder_name(folder))
    except (glb.Error, ValueError) as e:
        raise Error(str(e) if isinstance(e, glb.Error) else "That model couldn't be opened.") from None
    except OSError:
        raise Error("Couldn't copy that file.") from None
    finally:
        shutil.rmtree(work, ignore_errors=True)


def clean_cache(days=3):
    """Looks that are a few days old, and downloads that never finished."""
    try:
        for e in os.scandir(CACHE):
            old = time.time() - max([e.stat().st_mtime] + [f.stat().st_mtime for f in os.scandir(e.path)]) if e.is_dir() else 1e9
            if old > days * 86400 or (e.name.startswith("new-") and old > 3600):
                shutil.rmtree(e.path, ignore_errors=True)
    except OSError:
        pass
