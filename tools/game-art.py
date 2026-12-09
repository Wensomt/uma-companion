"""Read local UnityFS art using Umamusume Global's cached asset manifest."""
import base64
from collections import Counter
import hashlib
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, sys.argv[1])
import lz4.block
import lz4.frame
import UnityPy

LZ4_FRAME = b"\x04\x22\x4d\x18"
UNITY_HEADERS = (b"UnityFS\0", b"UnityWeb\0", b"UnityRaw\0")
KINDS = ("trainee", "support", "skill")


class Entries:
    # Manifest fields based on Qpac-x/uma-downloader's MIT-licensed format documentation.
    def __init__(self, data):
        self.data = data
        self.pos = 4
        self.count = self.integer()
        if self.count > len(data) // 3:
            raise ValueError("Invalid manifest entry count")

    def take(self, size):
        end = self.pos + size
        if end > len(self.data):
            raise ValueError("Truncated manifest")
        value = self.data[self.pos:end]
        self.pos = end
        return value

    def integer(self):
        result = 0
        for _ in range(9):
            byte = self.take(1)[0]
            result = (result << 7) | (byte & 127)
            if byte < 128:
                return result
        raise ValueError("Invalid manifest integer")

    def name(self):
        end = self.data.index(b"\0", self.pos)
        name = self.take(end - self.pos + 1)
        return name[:-1]

    def platform(self):
        self.take(7)
        return {self.name(): (self.integer(), self.take(8)) for _ in range(self.count)}

    def assets(self):
        self.integer()
        self.take(10)
        for _ in range(self.count):
            path = self.name()
            alternate = self.name()
            self.take(2)
            size = self.integer()
            checksum = self.take(16)
            yield path, alternate, size, checksum


def hashed_file(dat, name, size, checksum):
    length = size.to_bytes(8, "big")
    key = hashlib.sha1(checksum[:8] + length + name).digest()
    filename = base64.b32encode(key).decode("ascii").rstrip("=")
    return dat / filename[:2] / filename


def decoded(path, limit):
    try:
        with path.open("rb") as file:
            if file.read(4) != LZ4_FRAME:
                return None
            file.seek(0)
            with lz4.frame.open(file, "rb") as stream:
                data = stream.read(limit + 1)
                return data if len(data) <= limit else None
    except (OSError, RuntimeError, EOFError):
        return None


def windows_manifest(dat):
    roots = []
    for folder in os.scandir(dat):
        if not folder.is_dir(follow_symlinks=False):
            continue
        for file in os.scandir(folder.path):
            if not file.is_file(follow_symlinks=False):
                continue
            info = file.stat(follow_symlinks=False)
            if 12 <= info.st_size <= 2048:
                roots.append((info.st_mtime_ns, file.path))
    for _, candidate in sorted(roots, reverse=True):
        data = decoded(Path(candidate), 65536)
        if data and (b"Windows\0" in data):
            try:
                size, checksum = Entries(data).platform()[b"Windows"]
            except (KeyError, ValueError):
                continue
            platform = decoded(hashed_file(dat, b"Windows", size, checksum), 1024 * 1024)
            if platform:
                return Entries(platform).platform()
    return {}


def entries_for(dat, manifest):
    for category, (size, checksum) in manifest.items():
        if category not in (b"chara", b"supportcard", b"outgame"):
            continue
        data = decoded(hashed_file(dat, category, size, checksum), 32 * 1024 * 1024)
        if data:
            for name, alternate, size, checksum in Entries(data).assets():
                yield category, name, alternate, size, checksum


def wanted_names(request):
    wanted = {}

    def targets(kind, number, names):
        for priority, name in enumerate(names):
            wanted.setdefault(name.encode(), []).append((kind + "-" + str(number), priority))

    for row in request["trainees"]:
        card, chara, dress = row
        prefix = f"chara/chr{chara}/chr_icon_{chara}"
        targets("trainee", card, [
            f"{prefix}_{dress:06}_01", f"{prefix}_{card:06}_01",
            f"outgame/piece/piece_icon_{card}_no_frame",
        ])
    for card in request["supports"]:
        prefix = f"supportcard/support{card}"
        targets("support", card, [f"{prefix}/support_card_s_{card}", f"{prefix}/support_thumb_{card}"])
    for icon in request["skills"]:
        targets("skill", icon, [f"outgame/skillicon/utx_ico_skill_{icon:05}"])
    return wanted


def save_texture(path, asset_name, size, destination):
    try:
        with path.open("rb") as file:
            if path.stat().st_size != size:
                return "size-mismatch"
            if size > 16 * 1024 * 1024:
                return "size-limit"
            if not file.read(9).startswith(UNITY_HEADERS):
                return "unsupported-header"
            file.seek(0)
            data = file.read()
    except OSError:
        return "file-read"
    try:
        objects = UnityPy.load(data).objects
    except lz4.block.LZ4BlockError:
        return "lz4-block"
    except Exception:
        return "bundle-unreadable"
    try:
        name = asset_name.decode().rsplit("/", 1)[-1].lower()
        textures = []
        for obj in objects:
            if obj.type.name in ("Sprite", "Texture2D"):
                label = (obj.peek_name() or "").lower()
                textures.append(((label != name, not label.startswith(name), obj.type.name != "Sprite"), obj))
        if not textures:
            return "texture-missing"
        for _, obj in sorted(textures, key=lambda row: row[0]):
            try:
                image = obj.read().image
                if 0 < image.width <= 4096 and 0 < image.height <= 4096:
                    image.thumbnail((360, 360))
                    tmp = destination.with_suffix(".tmp")
                    image.save(tmp, format="PNG")
                    tmp.replace(destination)
                    return None
            except Exception:
                continue
        return "texture-unreadable"
    except Exception:
        return "texture-unreadable"


def extract(dat, destination, request):
    wanted = wanted_names(request)
    manifest = windows_manifest(dat)
    manifest_digest = hashlib.sha256(repr(sorted(manifest.items())).encode()).hexdigest()[:16] if manifest else None
    targets = {asset for group in wanted.values() for asset, _ in group}
    mapped = set()
    tasks = {}
    for _, name, alternate, size, checksum in entries_for(dat, manifest):
        for asset, priority in wanted.get(name, []):
            mapped.add(asset)
            for candidate in dict.fromkeys((name, alternate)):
                if not candidate:
                    continue
                file = hashed_file(dat, candidate, size, checksum)
                if file.is_file():
                    tasks.setdefault(asset, []).append((priority, name, file, size))
    try:
        cache = json.loads((destination / "sources.json").read_text(encoding="utf-8"))
        if not isinstance(cache, dict):
            cache = {}
    except (OSError, ValueError):
        cache = {}
    result = {}
    errors = {kind: Counter() for kind in KINDS}
    for asset, options in sorted(tasks.items()):
        target = destination / (asset + ".png")
        for _, name, file, size in sorted(options, key=lambda row: row[0]):
            try:
                stat = file.stat()
                stamp = f"{file.name}:{stat.st_size}:{stat.st_mtime_ns}"
            except OSError:
                errors[asset.split("-", 1)[0]]["file-read"] += 1
                continue
            if cache.get(asset) == stamp and target.is_file() and target.stat().st_size > 0:
                result[asset] = stamp
                break
            error = save_texture(file, name, size, target)
            if error is None:
                result[asset] = stamp
                break
            errors[asset.split("-", 1)[0]][error] += 1

    cache.update(result)
    temporary = destination / "sources.tmp"
    temporary.write_text(json.dumps(cache, sort_keys=True), encoding="utf-8")
    temporary.replace(destination / "sources.json")
    coverage = {}
    for kind in KINDS:
        def count(rows):
            return sum(key.startswith(kind + "-") for key in rows)
        coverage[kind] = {"requested": count(targets), "mapped": count(mapped), "onDisk": count(tasks),
                          "images": count(result), "errors": dict(errors[kind])}
    revision = hashlib.sha256(repr(sorted(result.items())).encode()).hexdigest()[:16]
    return {"keys": sorted(result), "manifest": manifest_digest, "revision": revision,
            "decoder": UnityPy.__version__, "coverage": coverage}


if __name__ == "__main__":
    dat = Path(sys.argv[2]) / "dat"
    destination = Path(sys.argv[3])
    destination.mkdir(parents=True, exist_ok=True)
    request = json.load(sys.stdin)
    print(json.dumps(extract(dat, destination, request)))
