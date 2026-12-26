"""Makes one .glb file (a 3D model with its textures inside) out of a .gltf with loose files, an .stl, or the pictures of
a texture. One file is what you can drag into Blender or Unreal, and what the 3D assets page shows."""

import array
import json
import os
import struct
import sys
import urllib.parse

MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}
MAX_TRIANGLES = 6_000_000


class Error(Exception):
    """Shown to the user as it is."""


def _write(path, doc, blob):
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    blob += b"\0" * (-len(blob) % 4)
    tmp = path + ".part"
    with open(tmp, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(text) + 8 + len(blob)))
        f.write(struct.pack("<I4s", len(text), b"JSON") + text)
        f.write(struct.pack("<I4s", len(blob), b"BIN\0") + blob)
    os.replace(tmp, path)
    return path


def _inside(folder, uri):
    """A file a .gltf asks for, only if it's really in its own folder."""
    root = os.path.realpath(folder)
    path = os.path.realpath(os.path.join(root, urllib.parse.unquote(uri).replace("\\", "/")))
    if not path.startswith(root + os.sep) or not os.path.isfile(path):
        raise Error("This model is missing some of its files.")
    return path


def pack(gltf, out):
    """A .gltf and the files next to it, as one .glb."""
    import base64
    folder = os.path.dirname(gltf)
    with open(gltf, encoding="utf-8-sig") as f:
        doc = json.load(f)
    blob = bytearray()

    def add(data):
        blob.extend(b"\0" * (-len(blob) % 4))
        at = len(blob)
        blob.extend(data)
        return at

    def read(uri):
        if uri.startswith("data:"):
            return base64.b64decode(uri.split(",", 1)[1])
        with open(_inside(folder, uri), "rb") as f:
            return f.read()

    starts = [add(read(b["uri"])) for b in doc.get("buffers") or []]
    views = doc.setdefault("bufferViews", [])
    for view in views:
        view["byteOffset"] = view.get("byteOffset", 0) + starts[view["buffer"]]
        view["buffer"] = 0
    for image in doc.get("images") or []:
        uri = image.pop("uri", None)
        if not uri:
            continue
        data = read(uri)
        if uri.startswith("data:"):
            image["mimeType"] = uri[5:].split(";", 1)[0].split(",", 1)[0]
        else:
            image["mimeType"] = MIME.get(os.path.splitext(uri)[1].lower(), "image/png")
        views.append({"buffer": 0, "byteOffset": add(data), "byteLength": len(data)})
        image["bufferView"] = len(views) - 1
    if not views:
        doc.pop("bufferViews")
    doc["buffers"] = [{"byteLength": len(blob) + (-len(blob) % 4)}]
    return _write(out, doc, blob)


def _stl_floats(data):
    """The corners of every triangle in an .stl (x, y, z, x, y, z...)."""
    count = struct.unpack_from("<I", data, 80)[0] if len(data) >= 84 else 0
    if count and 84 + count * 50 <= len(data):
        if count > MAX_TRIANGLES:
            raise Error("This model is too detailed to open here.")
        out = array.array("f")
        for start in range(84, 84 + count * 50, 50):
            out.frombytes(data[start + 12:start + 48])
        if sys.byteorder == "big":
            out.byteswap()
        return out
    out = array.array("f")
    for line in data.decode("ascii", "ignore").splitlines():
        bits = line.split()
        if len(bits) == 4 and bits[0].lower() == "vertex":
            out.extend(float(x) for x in bits[1:])
    if not out or len(out) % 9:
        raise Error("This .stl file couldn't be opened.")
    return out


def from_stl(stl, out):
    """An .stl (for 3D printing: millimeters, up is Z) as a .glb (meters, up is Y)."""
    with open(stl, "rb") as f:
        points = _stl_floats(f.read())
    new, normals = array.array("f", bytes(4 * len(points))), array.array("f", bytes(4 * len(points)))
    k = 0.001
    new[0::3] = array.array("f", [v * k for v in points[0::3]])
    new[1::3] = array.array("f", [v * k for v in points[2::3]])
    new[2::3] = array.array("f", [-v * k for v in points[1::3]])
    for i in range(0, len(new), 9):
        ax, ay, az, bx, by, bz, cx, cy, cz = new[i:i + 9]
        ux, uy, uz, vx, vy, vz = bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az
        x, y, z = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
        size = (x * x + y * y + z * z) ** .5
        n = (x / size, y / size, z / size) if size else (0, 1, 0)
        normals[i:i + 9] = array.array("f", n * 3)
    if sys.byteorder == "big":
        new.byteswap()
        normals.byteswap()
    blob = bytearray(new.tobytes() + normals.tobytes())
    count, half = len(points) // 3, len(points) * 4
    low = [min(new[i::3]) for i in range(3)]
    high = [max(new[i::3]) for i in range(3)]
    doc = {
        "asset": {"version": "2.0", "generator": "VaultHub"}, "scene": 0, "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": os.path.splitext(os.path.basename(stl))[0]}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1}, "material": 0}]}],
        "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [.36, .36, .35, 1], "metallicFactor": 0, "roughnessFactor": .6},
                       "doubleSided": True}],
        "accessors": [{"bufferView": 0, "componentType": 5126, "count": count, "type": "VEC3", "min": low, "max": high},
                      {"bufferView": 1, "componentType": 5126, "count": count, "type": "VEC3"}],
        "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": half, "target": 34962},
                        {"buffer": 0, "byteOffset": half, "byteLength": half, "target": 34962}],
        "buffers": [{"byteLength": len(blob)}],
    }
    return _write(out, doc, blob)


def from_texture(name, color, normal, arm, out, meters=2.0):
    """A flat tile with the texture on it: dropped into a 3D program, its material comes along ready to use."""
    h = meters / 2
    blob = bytearray(struct.pack("<12f", -h, 0, h, h, 0, h, h, 0, -h, -h, 0, -h)
                     + struct.pack("<12f", *([0, 1, 0] * 4)) + struct.pack("<16f", *([1, 0, 0, 1] * 4))
                     + struct.pack("<8f", 0, 1, 1, 1, 1, 0, 0, 0) + struct.pack("<6H", 0, 1, 2, 0, 2, 3))
    views, at = [], 0
    for size in (48, 48, 64, 32, 12):
        views.append({"buffer": 0, "byteOffset": at, "byteLength": size})
        at += size
    accessor = [{"bufferView": 0, "componentType": 5126, "count": 4, "type": "VEC3", "min": [-h, 0, -h], "max": [h, 0, h]},
                {"bufferView": 1, "componentType": 5126, "count": 4, "type": "VEC3"},
                {"bufferView": 2, "componentType": 5126, "count": 4, "type": "VEC4"},
                {"bufferView": 3, "componentType": 5126, "count": 4, "type": "VEC2"},
                {"bufferView": 4, "componentType": 5123, "count": 6, "type": "SCALAR"}]
    images, textures = [], []

    def picture(path):
        with open(path, "rb") as f:
            data = f.read()
        blob.extend(b"\0" * (-len(blob) % 4))
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data)})
        blob.extend(data)
        images.append({"bufferView": len(views) - 1, "mimeType": MIME.get(os.path.splitext(path)[1].lower(), "image/jpeg")})
        textures.append({"source": len(images) - 1, "sampler": 0})
        return {"index": len(textures) - 1}

    pbr = {"baseColorTexture": picture(color), "metallicFactor": 0, "roughnessFactor": .8}
    material = {"name": name, "pbrMetallicRoughness": pbr, "doubleSided": True}
    if normal:
        material["normalTexture"] = picture(normal)
    if arm:  # (one picture with shadows in red, roughness in green and metal in blue, just like glTF wants it)
        pbr.update(metallicRoughnessTexture=picture(arm), metallicFactor=1, roughnessFactor=1)
        material["occlusionTexture"] = {"index": pbr["metallicRoughnessTexture"]["index"]}
    doc = {"asset": {"version": "2.0", "generator": "VaultHub"}, "scene": 0, "scenes": [{"nodes": [0]}],
           "nodes": [{"mesh": 0, "name": name}], "materials": [material], "images": images, "textures": textures,
           "samplers": [{"wrapS": 10497, "wrapT": 10497, "magFilter": 9729, "minFilter": 9987}],
           "meshes": [{"name": name, "primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "TANGENT": 2, "TEXCOORD_0": 3},
                                                     "indices": 4, "material": 0}]}],
           "accessors": accessor, "bufferViews": views}
    doc["buffers"] = [{"byteLength": len(blob) + (-len(blob) % 4)}]
    return _write(out, doc, blob)
