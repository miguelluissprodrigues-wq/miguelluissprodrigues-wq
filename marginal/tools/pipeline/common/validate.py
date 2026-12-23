"""Validation of a data root: every rule of docs/DATA_FORMAT.md section 13 and the budgets
of DESIGN Appendix A.9, checked on the files read back from disk.

    .venv/bin/python -m tools.pipeline.common.validate <data root>      (from marginal/)

This module decodes the files itself and shares no code with the encoder: an encoding
mistake has to be made twice to stay hidden. A failure names file, section and record.

Tolerances. Stored values are rounded to 1 dm, so a rule stated in centimetres on the
unrounded world gets the rounding added: abutment height 0.05 m + 0.01, deck on its edge
0.3 m + 0.1, deck height against edge height 0.1 m, party neighbour 0.3 m (exact).
"""
import collections
import hashlib
import json
import math
import re
import struct
import sys
import zlib
from pathlib import Path

import numpy as np
import shapely

ENUMS = ("surface buildingKind roofType palette style treeSpecies propType barrierType markType deckKind deckEnd "
         "parkingKind roadClass control signalKind pathKind zoneKind landmarkKind facilityKind anchorKind meetType "
         "edgeFlag nodeFlag bldFlag crossingFlag busStopFlag").split()
SURFACES = ("ground sea sand rock lawn meadow scrub forest farmland dirt asphalt pavement plaza concrete ballast "
            "garden golf pitch water dune parking track bare pool gravel cobble").split()
MANIFEST_KEYS = ("format name build attribution source projection world tileSize tilesX tilesZ chunkTiles chunksX "
                 "chunksZ grid terrain constants tiles far counts max classes").split()
COUNT_KEYS = ("tiles farChunks masses surf kerbs marks bld trees props barriers parking decks rail farBuildings "
              "roadNodes roadEdges pathNodes pathEdges zones landmarks facilities anchors").split()
CONST_KEYS = "surfMargin kerbHeight deckAbutment pierHeight zonePointRadius farMinArea railGauge".split()
TILE_MAX = ("surf surfRings surfVerts kerbs kerbVerts marks bld bldRings bldVerts trees props barriers barrierVerts "
            "parking decks deckVerts rail railVerts").split()
SECTIONS = "surf kerbs marks bld trees props barriers parking decks rail".split()

# column: (kind, low, high). kind: rec = one per record, ring, vert2, vert, words, sparse, q
T = 5000
COLS = {
    "surf": {"cls": ("rec", 0, 25), "n": ("ring", -32768, 32767), "xz": ("vert2", -80, T + 80)},
    "kerbs": {"q": ("q",), "width": ("rec", 8, 40), "n": ("line", 2, 65535), "xz": ("vert2", 0, T)},
    "marks": {"q": ("q",), "type": ("rec", 0, 13), "edge": ("rec", 0, 2**32 - 1), "s0": ("rec", 0, 65535),
              "s1": ("rec", 0, 65535), "o0": ("rec", -200, 200), "o1": ("rec", -200, 200), "dir": ("rec", 0, 1)},
    "bld": {"q": ("q",), "n": ("ring", -32768, 32767), "xz": ("vert2", -30000, 30000), "base": ("rec", -100, 12000),
            "height": ("rec", 20, 1500), "floors": ("rec", 0, 40), "kind": ("rec", 0, 255), "roof": ("rec", 0, 255),
            "palette": ("rec", 0, 255), "style": ("rec", 0, 255), "mass": ("rec", 0, 2**32 - 1),
            "flags": ("rec", 0, 31), "party": ("words", 0, 2**32 - 1), "ref": ("sparse", 0, 2**31 - 1)},
    "trees": {"q": ("q",), "xz": ("pt", 0, T), "species": ("rec", 0, 255), "scale": ("rec", 40, 250)},
    "props": {"q": ("q",), "type": ("rec", 0, 255), "xz": ("pt", 0, T), "heading": ("rec", 0, 359),
              "y": ("sparse", -32768, 32767), "ref": ("sparse", 0, 2**31 - 1)},
    "barriers": {"q": ("q",), "type": ("rec", 0, 255), "height": ("rec", 3, 120), "n": ("line", 2, 65535),
                 "xz": ("vert2", 0, T)},
    "parking": {"q": ("q",), "kind": ("rec", 0, 255), "xz": ("pt", 0, T), "heading": ("rec", 0, 359),
                "y": ("sparse", -32768, 32767)},
    "decks": {"q": ("q",), "kind": ("rec", 0, 255), "width": ("rec", 10, 400), "ends": ("rec", 0, 15),
              "edge": ("rec", -1, 2**31 - 1), "n": ("line", 2, 65535), "xz": ("vert2", 0, T),
              "y": ("vert", -32768, 32767)},
    "rail": {"q": ("q",), "track": ("rec", 0, 255), "s0": ("rec", 0, 2**32 - 1), "n": ("line", 2, 65535),
             "xz": ("vert2", 0, T), "y": ("vert", -32768, 32767)},
}
CLASS_COLS = {"surf": {"cls": "surface"}, "marks": {"type": "markType"},
              "bld": {"kind": "buildingKind", "roof": "roofType", "palette": "palette", "style": "style"},
              "trees": {"species": "treeSpecies"}, "props": {"type": "propType"}, "barriers": {"type": "barrierType"},
              "parking": {"kind": "parkingKind"}, "decks": {"kind": "deckKind"}}
EDGE_COLS = {"a": (0, 2**32 - 1), "b": (0, 2**32 - 1), "n": (0, 65535), "xz": (-2**31, 2**31 - 1), "cls": (0, 12),
             "name": (0, 65535), "lanesF": (1, 4), "lanesB": (0, 4), "speed": (0, 120), "width": (28, 200),
             "flags": (0, 4095), "level": (-3, 3), "ctlF": (0, 7), "ctlR": (0, 7), "yEdge": (0, 2**32 - 1),
             "y": (-32768, 32767)}


class Report:
    def __init__(self):
        self.errors, self.warnings, self.stats = [], [], {}

    def err(self, where, msg, rows=None):
        """rows: boolean mask or indices of the failing records; nothing happens when empty."""
        if rows is not None:
            rows = np.asarray(rows)
            if rows.dtype == bool:
                rows = np.nonzero(rows)[0]
            if len(rows) == 0:
                return
            msg += f" [{len(rows)}: record {', '.join(str(int(r)) for r in rows[:6])}{', …' if len(rows) > 6 else ''}]"
        self.errors.append(f"{where}: {msg}")

    def warn(self, msg):
        self.warnings.append(msg)


class Lines:
    """Decoded rings or polylines of one section, world decimetres (int64)."""

    def __init__(self, n, xz, ox=0, oz=0):
        self.n = np.asarray(n, dtype=np.int64)
        self.m = np.abs(self.n)
        self.start = np.concatenate([[0], np.cumsum(self.m)])
        d = np.asarray(xz, dtype=np.int64).reshape(-1, 2)
        self.d = d
        c = np.cumsum(d, axis=0)
        s = self.start[:-1]
        off = c[s] - d[s] if len(s) else np.zeros((0, 2), np.int64)
        self.p = c - np.repeat(off, self.m, axis=0) + np.array([ox, oz])
        self.owner = np.repeat(np.arange(len(self.n)), self.m)

    def pts(self, i):
        return self.p[self.start[i]:self.start[i + 1]]


def runs(n, y):
    """Delta-coded scalar per polyline → absolute values."""
    y = np.asarray(y, dtype=np.int64)
    if not len(y):
        return y
    s = np.concatenate([[0], np.cumsum(n)])[:-1]
    c = np.cumsum(y)
    return c - np.repeat(c[s] - y[s], n)


def by_ring(values, L):
    return np.add.reduceat(values, L.start[:-1]) if len(L.n) else np.zeros(0)


def read_png(data):
    """(array h × w × c, problems)."""
    bad = []
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        return None, ["not a PNG"]
    at, tags, idat, hdr = 8, [], b"", None
    while at < len(data):
        size, tag = struct.unpack(">I4s", data[at:at + 8])
        body = data[at + 8:at + 8 + size]
        if struct.unpack(">I", data[at + 8 + size:at + 12 + size])[0] != zlib.crc32(tag + body):
            bad.append(f"CRC of {tag}")
        tags.append(tag)
        if tag == b"IHDR":
            hdr = struct.unpack(">IIBBBBB", body)
        elif tag == b"IDAT":
            idat += body
        at += 12 + size
    if tags != [b"IHDR"] + [b"IDAT"] * (len(tags) - 2) + [b"IEND"] or len(tags) < 3:
        bad.append(f"chunks {tags[:8]}")
    if hdr is None:
        return None, bad
    w, h, depth, color, comp, filt, lace = hdr
    if depth != 8 or color not in (2, 6) or comp or filt or lace:
        return None, bad + [f"IHDR {hdr}"]
    c = 3 if color == 2 else 4
    try:
        raw = zlib.decompress(idat)
    except zlib.error as e:
        return None, bad + [f"IDAT does not inflate: {e}"]
    if len(raw) != h * (1 + w * c):
        return None, bad + [f"inflated size {len(raw)}"]
    rows = np.frombuffer(raw, np.uint8).reshape(h, 1 + w * c)
    out = np.zeros((h + 1, w, c), np.uint8)
    for j in range(h):
        f, cur = rows[j, 0], rows[j, 1:].reshape(w, c)
        up = out[j]
        if f == 0:
            out[j + 1] = cur
        elif f == 2:
            out[j + 1] = cur + up
        elif f == 1:
            out[j + 1] = np.cumsum(cur, axis=0, dtype=np.uint64).astype(np.uint8)
        elif f in (3, 4):
            res = bytearray(w * c)
            src, u = cur.tobytes(), up.tobytes()
            if f == 3:
                for k in range(w * c):
                    a = res[k - c] if k >= c else 0
                    res[k] = (src[k] + ((a + u[k]) >> 1)) & 255
            else:
                for k in range(w * c):
                    a, d = (res[k - c], u[k - c]) if k >= c else (0, 0)
                    b = u[k]
                    pa, pb, pc = abs(b - d), abs(a - d), abs(a + b - 2 * d)
                    res[k] = (src[k] + (a if pa <= pb and pa <= pc else b if pb <= pc else d)) & 255
            out[j + 1] = np.frombuffer(bytes(res), np.uint8).reshape(w, c)
        else:
            return None, bad + [f"row {j}: filter type {f}"]
    return out[1:], bad


def image_size(data):
    """(w, h, problems) of a WebP, JPEG or PNG without decoding it."""
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return (*struct.unpack(">II", data[16:24]), [])
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        at, bad, size = 12, [], None
        while at + 8 <= len(data):
            tag, n = data[at:at + 4], struct.unpack("<I", data[at + 4:at + 8])[0]
            b = data[at + 8:at + 8 + n]
            if tag == b"VP8 ":
                size = struct.unpack("<HH", b[6:10])
                size = size[0] & 0x3fff, size[1] & 0x3fff
            elif tag != b"VP8X" or b[0]:
                bad.append(f"WebP chunk {tag}: only plain lossy WebP is allowed")
            at += 8 + n + (n & 1)
        return (*(size or (0, 0)), bad)
    if data[:2] == b"\xff\xd8":
        at = 2
        while at + 9 < len(data):
            m, n = data[at + 1], struct.unpack(">H", data[at + 2:at + 4])[0]
            if 0xC0 <= m <= 0xCF and m not in (0xC4, 0xC8, 0xCC):
                h, w = struct.unpack(">HH", data[at + 5:at + 9])
                return w, h, []
            at += 2 + n
    return 0, 0, ["unknown image format"]


class Validator:
    def __init__(self, root):
        self.root, self.r = Path(root), Report()
        self.files = {p.relative_to(self.root).as_posix(): p.read_bytes()
                      for p in sorted(self.root.rglob("*")) if p.is_file()}

    # ------------------------------------------------------------ helpers
    def json(self, name, keys):
        """Parse, check the byte form (2.3) and the top-level keys. None when unusable."""
        data = self.files.get(name)
        if data is None:
            self.r.err(name, "missing")
            return None
        try:
            obj = json.loads(data.decode("utf-8"))
        except ValueError as e:
            self.r.err(name, f"not JSON: {e}")
            return None
        if json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode() != data:
            self.r.err(name, "not in the canonical byte form of 2.3")
        if not isinstance(obj, dict) or list(obj) != keys:
            self.r.err(name, f"keys {list(obj)[:12]}, expected {keys}")
            return None
        if name != "manifest.json" and obj["v"] != 1:
            self.r.err(name, f"v = {obj['v']}")
        return obj

    def ints(self, where, col, lo, hi):
        """Column as int64 array, or None: checks that it is a flat list of integers in range."""
        if not isinstance(col, list) or not all(type(v) is int for v in col):
            self.r.err(where, "must be a flat array of integers")
            return None
        a = np.array(col, dtype=np.int64)
        self.r.err(where, f"outside {lo}…{hi}", (a < lo) | (a > hi))
        return a

    def section(self, where, sec, spec):
        """Decode a dict of columns against {name: (lo, hi)}; None when anything is off."""
        if not isinstance(sec, dict) or list(sec) != list(spec):
            self.r.err(where, f"columns {list(sec) if isinstance(sec, dict) else sec}, expected {list(spec)}")
            return None
        out = {k: self.ints(f"{where}.{k}", sec[k], *spec[k]) for k in spec}
        return None if any(v is None for v in out.values()) else out

    def same_len(self, where, c, names, n):
        ok = True
        for k in names:
            if len(c[k]) != n:
                self.r.err(f"{where}.{k}", f"{len(c[k])} values, expected {n}")
                ok = False
        return ok

    def sparse(self, where, col, count):
        """(indices, values) of a sparse column."""
        if len(col) % 2:
            self.r.err(where, "odd length")
            col = col[:-1]
        i, v = col[0::2], col[1::2]
        self.r.err(where, "indices not strictly ascending", np.nonzero(i[1:] <= i[:-1])[0] + 1)
        self.r.err(where, "index beyond the section", i >= count)
        ok = i < count
        return i[ok], v[ok]

    def sorted_by(self, where, *keys):
        """Records must be in non-descending order of the key columns."""
        n = len(keys[0])
        if n < 2:
            return
        lt, eq = np.zeros(n - 1, bool), np.ones(n - 1, bool)
        for k in keys:
            k = np.asarray(k)
            lt |= eq & (k[1:] < k[:-1])
            eq &= k[1:] == k[:-1]
        self.r.err(where, "sort order", np.nonzero(lt)[0] + 1)

    def rings(self, where, n, xz, ox=0, oz=0, one=False):
        """Checks 2.4 / 13.4 and returns (Lines, first ring per record, polygons in dm)."""
        if np.sum(np.abs(n)) * 2 != len(xz):
            self.r.err(where, f"xz has {len(xz)} numbers, n asks for {2 * np.sum(np.abs(n))}")
            return None
        self.r.err(where, "ring with fewer than 3 vertices", np.abs(n) < 3)
        if len(n) and n[0] < 0:
            self.r.err(where, "starts with a hole")
        if (np.abs(n) < 3).any() or (len(n) and n[0] < 0):
            return None
        L = Lines(n, xz, ox, oz)
        first = np.nonzero(n > 0)[0]
        if not len(n):
            L.rec, L.a2 = np.empty(0, np.int64), np.empty(0, np.int64)
            return L, first, np.empty(0, object)
        rec = np.cumsum(n > 0) - 1
        s, e = L.start[:-1], L.start[1:] - 1
        nxt = np.arange(len(L.p)) + 1
        nxt[e] = s
        v = L.p[nxt] - L.p
        self.r.err(where, "zero-length edge", np.unique(rec[L.owner[~v.any(axis=1)]]))
        rel = L.p - L.p[s][L.owner]
        cross = rel[:, 0] * rel[nxt, 1] - rel[nxt, 0] * rel[:, 1]
        a2 = by_ring(cross, L)
        self.r.err(where, "orientation of an outer ring", rec[(n > 0) & (a2 >= 0)])
        self.r.err(where, "orientation of a hole", rec[(n < 0) & (a2 <= 0)])
        self.r.err(where, "area below 0.05 m²", rec[np.abs(a2) < 10])
        key = L.p[:, 1] * 2**33 + L.p[:, 0]
        self.r.err(where, "ring does not start at its smallest z, then x",
                   rec[np.minimum.reduceat(key, s) != key[s]])
        lr = shapely.linearrings(L.p, indices=L.owner)              # closes the rings
        alone = shapely.polygons(lr)
        simple = shapely.is_valid(alone)
        self.r.err(where, "ring is not simple", np.unique(rec[~simple]))
        polys = alone[first].copy()
        cnt = np.bincount(rec, minlength=len(first))
        for i in np.nonzero(cnt > 1)[0]:
            holes = alone[first[i] + 1:first[i] + cnt[i]]
            if not simple[first[i]:first[i] + cnt[i]].all():
                continue
            shapely.prepare(polys[i])
            if not shapely.contains_properly(polys[i], holes).all():
                self.r.err(where, "hole not strictly inside its outer ring", [i])
            elif len(holes) > 1 and len(shapely.STRtree(holes).query(holes, predicate="intersects")[0]) > len(holes):
                self.r.err(where, "holes touch each other", [i])
            polys[i] = shapely.polygons(lr[first[i]], lr[first[i] + 1:first[i] + cnt[i]])
        L.rec, L.a2 = rec, a2
        return L, first, polys

    def polylines(self, where, n, xz, ox=0, oz=0, repeats=False):
        if 2 * n.sum() != len(xz):
            self.r.err(where, f"xz has {len(xz)} numbers, n asks for {2 * n.sum()}")
            return None
        self.r.err(where, "polyline with fewer than 2 vertices", n < 2)
        if (n < 2).any():
            return None
        L = Lines(n, xz, ox, oz)
        inner = np.ones(len(L.p), bool)
        inner[L.start[:-1]] = False
        self.r.err(where, "zero-length segment", np.unique(L.owner[inner & ~L.d.any(axis=1)]))
        if not repeats and len(n):
            key = np.column_stack([L.owner, L.p])
            u = np.unique(key, axis=0)
            if len(u) != len(key):
                bad = []
                for i in np.nonzero(np.bincount(u[:, 0], minlength=len(n)) < n)[0]:
                    p = L.pts(i)
                    if len(np.unique(p, axis=0)) < len(p) - 1 or (p[0] != p[-1]).any():
                        bad.append(i)
                self.r.err(where, "repeated vertex that does not close a loop", bad)
        return L

    def heights(self, x, z):
        """Triangulated terrain (DESIGN 6.3 R4) at world metres."""
        g, b = self.m["grid"], self.m["world"]
        fx, fz = (np.asarray(x) - b["xMin"]) / g["step"], (np.asarray(z) - b["zMin"]) / g["step"]
        i = np.clip(np.floor(fx).astype(int), 0, g["w"] - 2)
        j = np.clip(np.floor(fz).astype(int), 0, g["h"] - 2)
        u, v, H = np.clip(fx - i, 0, 1), np.clip(fz - j, 0, 1), self.H
        a, b_, c, d = H[j, i], H[j, i + 1], H[j + 1, i], H[j + 1, i + 1]
        return np.where(u + v <= 1, a + u * (b_ - a) + v * (c - a), d + (1 - u) * (c - d) + (1 - v) * (b_ - d))

    def cell(self, X, Z):
        """(ix, iz, q) of world decimetres, 2.1."""
        m, w = self.m, self.m["world"]
        t = 10 * m["tileSize"]
        X, Z = np.asarray(X) - 10 * w["xMin"], np.asarray(Z) - 10 * w["zMin"]
        ix = np.clip(np.floor(X / t), 0, m["tilesX"] - 1)
        iz = np.clip(np.floor(Z / t), 0, m["tilesZ"] - 1)
        q = (X - ix * t >= t / 2).astype(int) + 2 * (Z - iz * t >= t / 2)
        return ix.astype(int), iz.astype(int), q.astype(int)

    def in_world(self, p):
        w = self.m["world"]
        return (p[:, 0] >= 10 * w["xMin"]) & (p[:, 0] <= 10 * w["xMax"]) & \
               (p[:, 1] >= 10 * w["zMin"]) & (p[:, 1] <= 10 * w["zMax"])

    def ident(self, enum, name):
        return self.id[enum][name]

    # ------------------------------------------------------------ run
    def run(self):
        r = self.r
        self.m = self.json("manifest.json", MANIFEST_KEYS)
        if self.m is None:
            return r
        try:
            if not self.manifest():
                return r
            self.budgets()
            self.rasters()
            if getattr(self, "H", None) is None:
                return r
            self.places_()
            self.roads_()
            self.paths_()
            self.tiles_()
            self.far_()
            self.chart_()
            self.totals()
        except Exception as e:                                   # a broken file may break the checks themselves
            if not r.errors:
                raise
            r.err("validator", f"stopped after the errors above ({type(e).__name__}: {e})")
        return r

    # ------------------------------------------------------------ 13.2
    def manifest(self):
        r, m, w = self.r, self.m, "manifest.json"
        before = len(r.errors)
        if m["format"] != 1:
            r.err(w, f"format {m['format']}")
        b, t, g = m["world"], m["tileSize"], m["grid"]
        for lo, hi, n, c, k in (("xMin", "xMax", "tilesX", "chunksX", "w"), ("zMin", "zMax", "tilesZ", "chunksZ", "h")):
            size = b[hi] - b[lo]
            if size <= 0 or size % t:
                r.err(w, f"world: {hi} − {lo} = {size} is not a positive multiple of tileSize")
            elif (m[n], m[c], g[k]) != (size // t, math.ceil(size / t / m["chunkTiles"]), size // g["step"] + 1):
                r.err(w, f"{n}, {c}, grid.{k} do not follow from the world rectangle")
        if list(m["constants"]) != CONST_KEYS:
            r.err(w, f"constants {list(m['constants'])}")
        C = m["classes"]
        if list(C) != ENUMS:
            r.err(w, "classes: enumerations or their order")
            return False
        self.id = {}
        for e, rows in C.items():
            names = [x["name"] for x in rows]
            if [x["id"] for x in rows] != list(range(len(rows))) or len(set(names)) != len(names) or \
                    not all(re.fullmatch(r"[a-z][A-Za-z0-9]*", n) for n in names):
                r.err(w, f"classes.{e}: ids or names")
            self.id[e] = {n: i for i, n in enumerate(names)}
        if list(self.id["surface"]) != SURFACES:
            r.err(w, "classes.surface: names")
        if any(k["roof"] not in self.id["roofType"] for k in C["buildingKind"]) or \
                any(k["surface"] not in self.id["surface"] for k in C["deckKind"]):
            r.err(w, "classes: a referenced name does not exist")
        if m["constants"].get("kerbHeight") != C["surface"][self.id["surface"]["pavement"]]["raise"]:
            r.err(w, "constants.kerbHeight differs from surface pavement raise")
        for k, nx, nz, pat in (("tiles", "tilesX", "tilesZ", "tiles/t_{}_{}.json"),
                               ("far", "chunksX", "chunksZ", "far/f_{}_{}.json")):
            p = np.array(m[k], dtype=np.int64).reshape(-1, 2)
            order = [(z, x) for x, z in p.tolist()]
            if order != sorted(set(order)):
                r.err(w, f"{k}: not sorted by z, x or with duplicates")
            r.err(w, f"{k}: out of range", (p < 0).any(1) | (p[:, 0] >= m[nx]) | (p[:, 1] >= m[nz]))
            want = {pat.format(x, z) for x, z in p.tolist()}
            have = {f for f in self.files if f.startswith(k + "/")}
            if want != have:
                r.err(w, f"{k}: files present and listed differ: {sorted(want ^ have)[:5]}")
        h = hashlib.sha256()
        for f in sorted(self.files, key=str.encode):
            if f != "manifest.json":
                h.update(f"{f}\n{hashlib.sha256(self.files[f]).hexdigest()}\n".encode())
        if m["build"] != h.hexdigest()[:16]:
            r.err(w, f"build {m['build']}, the files hash to {h.hexdigest()[:16]}")
        self.real = m["name"] == "costa-do-sol"
        return len(r.errors) == before or all("build" in e or "files present" in e for e in r.errors[before:])

    # ------------------------------------------------------------ 13.1
    def budgets(self):
        r, m, F = self.r, self.m, self.files
        want = {"manifest.json", "roads.json", "paths.json", "places.json", "chart.json",
                m["terrain"]["height"]["file"], m["terrain"]["overview"]["file"], m["terrain"]["backdrop"]["file"]}
        want |= {f"tiles/t_{x}_{z}.json" for x, z in zip(m["tiles"][0::2], m["tiles"][1::2])}
        want |= {f"far/f_{x}_{z}.json" for x, z in zip(m["far"][0::2], m["far"][1::2])}
        for f in sorted(set(F) - want):
            r.err(f, "not a file of the format")
        for f in sorted(want - set(F)):
            r.err(f, "missing")
        size = {f: len(d) for f, d in F.items()}
        total, hp = sum(size.values()), m["terrain"]["height"]["file"]
        tiles = sum(s for f, s in size.items() if f.startswith("tiles/"))
        far = sum(s for f, s in size.items() if f.startswith("far/"))
        r.stats.update(files=len(F), bytes=total, tileBytes=tiles, farBytes=far)
        limit = [(len(F) <= 420, "data root", f"{len(F)} files, at most 420"),
                 (total <= 48 * 2**20, "data root", f"{total} bytes, at most 48 MiB"),
                 (size.get(hp, 0) <= 6 * 2**20, hp, f"{size.get(hp)} bytes, at most 6 MiB"),
                 (size.get(m["terrain"]["overview"]["file"], 0) <= 1.2e6, "overview", "more than 1.2 MB"),
                 (size.get("chart.json", 0) <= 400_000, "chart.json", f"{size.get('chart.json')} bytes, at most 400 KB"),
                 (far <= 4e6, "far/", f"{far} bytes, at most 4 MB")]
        limit += [(s <= 4 * 2**20, f, f"{s} bytes, at most 4 MiB") for f, s in size.items() if f != hp]
        limit += [(s <= 600_000, f, f"{s} bytes, at most 600 KB") for f, s in size.items() if f.startswith("tiles/")]
        for ok, f, msg in limit:
            if not ok:
                r.err(f, msg)
        if tiles > 25e6:
            r.warn(f"all tiles together have {tiles / 1e6:.1f} MB, more than 25 MB")
        if size.get(hp, 0) > 4 * 2**20:
            r.warn(f"{hp} has {size[hp] / 2**20:.2f} MiB, more than 4 MiB")

    # ------------------------------------------------------------ 13.3
    def rasters(self):
        r, m = self.r, self.m
        g, tr = m["grid"], m["terrain"]
        v0 = round(-g["offset"] / g["scale"])
        for key, ch, (w, h) in (("height", 3, (g["w"], g["h"])),
                                ("backdrop", 4, (tr["backdrop"]["w"], tr["backdrop"]["h"]))):
            f = tr[key]["file"]
            if f not in self.files:
                continue
            a, bad = read_png(self.files[f])
            for b in bad:
                r.err(f, b)
            if a is None:
                continue
            if a.shape != (h, w, ch):
                r.err(f, f"{a.shape[1]} × {a.shape[0]} × {a.shape[2]}, expected {w} × {h} × {ch}")
                continue
            v, B = a[..., 0].astype(int) * 256 + a[..., 1], a[..., 2]
            rows = lambda mask: np.nonzero(mask.ravel())[0]
            if key == "height":
                r.err(f, "cover class above 25 at pixel", rows(B > 25))
                r.err(f, "class sea and negative height do not coincide at pixel", rows((B == 1) != (v <= v0 - 1)))
                r.err(f, "height 0 at pixel", rows(v == v0))
                r.err(f, "deeper than 15 m at pixel", rows(v < v0 - 750))
                self.H, self.cover = v * g["scale"] + g["offset"], B
            else:
                r.err(f, "alpha below 255 at pixel", rows(a[..., 3] != 255))
                r.err(f, "B neither 0 nor 255 at pixel", rows((B != 0) & (B != 255)))
                r.err(f, "sea and height −5.00 m do not coincide at pixel", rows((B == 0) != (v == v0 - 250)))
                r.err(f, "land not above 0 at pixel", rows((B == 255) & (v < v0 + 1)))
        o = tr["overview"]
        if o["file"] in self.files:
            w, h, bad = image_size(self.files[o["file"]])
            for b in bad:
                r.err(o["file"], b)
            if (w, h) != (o["w"], o["h"]) or (w, h) != (g["w"] - 1, g["h"] - 1):
                r.err(o["file"], f"{w} × {h} px, expected {g['w'] - 1} × {g['h'] - 1}")

    # ------------------------------------------------------------ 13.6
    def graph(self, f, j, edge_spec):
        """Structure shared by roads.json and paths.json."""
        r = self.r
        nodes = self.section(f"{f} nodes", j["nodes"], {"xz": (-2**31, 2**31 - 1), "flags": (0, 15)}
                             if "ctlF" in edge_spec else {"xz": (-2**31, 2**31 - 1)})
        e = self.section(f"{f} edges", j["edges"], edge_spec)
        if nodes is None or e is None:
            return None
        N = nodes["xz"].reshape(-1, 2)
        E = len(e["a"])
        per = [k for k in edge_spec if k not in ("xz", "yEdge", "y", "ref")]
        if not self.same_len(f"{f} edges", e, per, E) or ("flags" in nodes and len(nodes["flags"]) != len(N)):
            return None
        r.err(f"{f} nodes", "outside the world rectangle", ~self.in_world(N))
        if len(N) > 1:
            k = N[:, 1] * 2**33 + N[:, 0]
            r.err(f"{f} nodes", "not sorted by z, x, or two nodes coincide", np.nonzero(k[1:] <= k[:-1])[0] + 1)
        bad = (e["a"] >= len(N)) | (e["b"] >= len(N))
        r.err(f"{f} edges", "end node does not exist", bad)
        r.err(f"{f} edges", "a = b", e["a"] == e["b"])
        if bad.any():
            return None
        if len(e["xz"]) != 2 * e["n"].sum():
            r.err(f"{f} edges.xz", f"{len(e['xz'])} numbers, n asks for {2 * e['n'].sum()}")
            return None
        # interior vertices, node to node
        cnt = e["n"] + 2
        vs = np.concatenate([[0], np.cumsum(cnt)])
        P = np.zeros((vs[-1], 2), np.int64)
        first, last = vs[:-1], vs[1:] - 1
        owner = np.repeat(np.arange(E), cnt)
        inner = np.ones(vs[-1], bool)
        inner[first] = inner[last] = False
        P[inner] = e["xz"].reshape(-1, 2)
        c = np.cumsum(P, axis=0)
        P = c - c[first][owner] + N[e["a"]][owner] if E else P
        P[last] = N[e["b"]]
        r.err(f"{f} edges", "vertex outside the world rectangle", np.unique(owner[~self.in_world(P)]))
        d = np.zeros((vs[-1], 2))
        d[1:] = P[1:] - P[:-1]
        seg = np.hypot(d[:, 0], d[:, 1]) / 10
        inner[last] = True
        r.err(f"{f} edges", "two consecutive vertices are equal", np.unique(owner[inner & (seg == 0)]))
        seg[first] = 0
        cum = np.cumsum(seg)
        cum -= cum[first][owner] if E else 0
        g = type("Graph", (), {})()
        g.N, g.e, g.E, g.P, g.vs, g.cum, g.flags = N, e, E, P, vs, cum, nodes.get("flags")
        g.length = cum[last] if E else np.zeros(0)
        g.far = 1.0 + float(g.length.max()) if E else 1.0
        g.flat = cum + owner * g.far
        g.at = lambda ed, s: np.column_stack([np.interp(np.asarray(s) + np.asarray(ed) * g.far, g.flat, P[:, k])
                                              for k in (0, 1)])
        # heights
        ye = e["yEdge"]
        r.err(f"{f} edges.yEdge", "not strictly ascending", np.nonzero(ye[1:] <= ye[:-1])[0] + 1)
        r.err(f"{f} edges.yEdge", "edge does not exist", ye >= E)
        g.y = {}
        if (ye < E).all():
            if len(e["y"]) != cnt[ye].sum():
                r.err(f"{f} edges.y", f"{len(e['y'])} values, expected {cnt[ye].sum()}")
            else:
                Y, s = runs(cnt[ye], e["y"]), np.concatenate([[0], np.cumsum(cnt[ye])])
                g.y = {int(k): Y[s[i]:s[i + 1]] for i, k in enumerate(ye)}
                r.err(f"{f} edges.y", "outside Int16", (np.abs(Y) > 32767))
        return g

    def roads_(self):
        r, f = self.r, "roads.json"
        self.R = None
        j = self.json(f, "v nodes edges names turns controls signals crossings busStops rail".split())
        if j is None:
            return
        g = self.graph(f, j, EDGE_COLS)
        names = j["names"]
        if not isinstance(names, list) or not all(isinstance(n, str) for n in names) or names[:1] != [""]:
            r.err(f, "names: must be strings starting with \"\"")
            return
        if len(set(names)) != len(names):
            r.err(f, "names: not unique")
        if g is None:
            return
        self.R, g.names = g, names
        e, E = g.e, g.E
        EF, NF, CT = self.id["edgeFlag"], self.id["nodeFlag"], self.id["control"]
        has = lambda name: (e["flags"] >> EF[name] & 1).astype(bool)
        r.err(f"{f} edges", "name index", e["name"] >= len(names))
        r.err(f"{f} edges", "class id", e["cls"] >= len(self.id["roadClass"]))
        one = e["lanesB"] == 0
        r.err(f"{f} edges", "lanesB = 0 must go with flag oneway", one != has("oneway"))
        r.err(f"{f} edges", "two-way roundabout edge", has("roundabout") & ~has("oneway"))
        r.err(f"{f} edges", "narrow edge without one lane each way", has("narrow") & ((e["lanesF"] != 1) | (e["lanesB"] != 1)))
        need = has("bridge") | (e["level"] != 0)
        have = np.isin(np.arange(E), e["yEdge"])
        r.err(f"{f} edges.yEdge", "must list exactly the edges with flag bridge or level ≠ 0", need != have)
        w = self.m["world"]
        border = (g.N[:, 0] == 10 * w["xMin"]) | (g.N[:, 0] == 10 * w["xMax"]) | \
                 (g.N[:, 1] == 10 * w["zMin"]) | (g.N[:, 1] == 10 * w["zMax"])
        nf = lambda name: (g.flags >> NF[name] & 1).astype(bool)
        r.err(f"{f} nodes", "worldEdge must mark exactly the nodes on the border", nf("worldEdge") != border)
        ring_e = has("roundabout")
        ring_n = np.zeros(len(g.N), bool)
        ring_n[e["a"][ring_e]] = ring_n[e["b"][ring_e]] = True
        r.err(f"{f} nodes", "flag ring", nf("ring") != ring_n)

        # directed edges
        degree = np.bincount(np.concatenate([e["a"], e["b"]]), minlength=len(g.N))
        g.ctl = np.column_stack([e["ctlF"], e["ctlR"]]).reshape(-1)
        end = np.column_stack([e["b"], e["a"]]).reshape(-1)          # node where de arrives
        begin = np.column_stack([e["a"], e["b"]]).reshape(-1)
        allowed = np.ones(2 * E, bool)
        allowed[1::2] = ~one
        g.allowed = allowed
        edge_of = np.arange(2 * E) // 2
        ctl = lambda name: g.ctl == CT[name]
        where = f"{f} edges.ctl (directed edge)"
        r.err(where, "noEntry must mark exactly the reverse of one-way edges", ctl("noEntry") != ~allowed)
        dead = (degree[end] == 1) | nf("worldEdge")[end] | nf("garage")[end]
        r.err(where, "end must mark exactly dead ends, border nodes and portals", allowed & (ctl("end") != dead))
        sig = nf("signal")[end] & allowed & ~dead
        r.err(where, "signal must mark exactly the approaches of junction signals", ctl("signal") != sig)
        rnd = allowed & ~dead & ~sig & nf("ring")[end] & ~ring_e[edge_of]
        r.err(where, "roundabout must mark exactly the entries of a ring", ctl("roundabout") != rnd)

        # controls
        c = self.section(f"{f} controls", j["controls"], {"de": (0, 2**32 - 1), "s": (0, 65535), "kind": (2, 3)})
        rec = np.zeros(2 * E, np.int64)
        if c and self.same_len(f"{f} controls", c, ("s", "kind"), len(c["de"])):
            ok = c["de"] < 2 * E
            r.err(f"{f} controls", "directed edge does not exist", ~ok)
            if ok.all():
                r.err(f"{f} controls", "direction not permitted", ~allowed[c["de"]])
                r.err(f"{f} controls", "s beyond the edge", c["s"] > np.floor(g.length[c["de"] // 2] * 10 + 1e-6))
                k = g.ctl[c["de"]]
                r.err(f"{f} controls", "the ctl of the directed edge disagrees",
                      ~((k == c["kind"]) | ((c["kind"] == CT["giveWay"]) & (k == CT["roundabout"]))))
                self.sorted_by(f"{f} controls", c["de"], c["s"])
                rec[c["de"]] = c["kind"]
        rank = np.array([x["rank"] for x in self.m["classes"]["roadClass"]])[e["cls"]] if E else np.zeros(0)
        plain = allowed & ~dead & ~sig & ~rnd & (rec == 0)
        r.err(where, "stop without a control record", plain & ctl("stop"))
        flat = plain & ((degree[end] == 2) | ring_e[edge_of])
        r.err(where, "must be free at a degree-2 node and on a ring", flat & ~ctl("free"))
        into = collections.defaultdict(list)
        for d in np.nonzero(allowed)[0].tolist():
            into[int(end[d])].append(d)
        bad = []
        for d in np.nonzero(plain & ~flat)[0].tolist():
            others = [rank[o // 2] for o in into[int(end[d])] if o != d]
            best, mine, k = min(others, default=99), rank[d // 2], int(g.ctl[d])
            want = {CT["giveWay"]} if best < mine else {CT["free"]} if best > mine else {CT["free"], CT["yieldRight"]}
            if k not in want:
                bad.append(d)
        r.err(where, "does not follow from the class ranks at its node", bad)

        # turns
        t = self.ints(f"{f} turns", j["turns"], 0, 2**32 - 1)
        if t is not None and len(t) % 2 == 0 and (t < 2 * E).all():
            a, b = t[0::2], t[1::2]
            r.err(f"{f} turns", "direction not permitted", ~allowed[a] | ~allowed[b])
            r.err(f"{f} turns", "the second edge does not leave the node where the first arrives", end[a] != begin[b])
            self.sorted_by(f"{f} turns", a, b)
            r.err(f"{f} turns", "listed twice", np.nonzero((a[1:] == a[:-1]) & (b[1:] == b[:-1]))[0] + 1)
        else:
            r.err(f"{f} turns", "odd length or directed edge that does not exist")

        # crossings, bus stops
        on_edge = {}
        for k, hi in (("crossings", 15), ("busStops", 3)):
            c = self.section(f"{f} {k}", j[k], {"edge": (0, 2**32 - 1), "s": (0, 65535), "flags": (0, hi)})
            if c is None or not self.same_len(f"{f} {k}", c, ("s", "flags"), len(c["edge"])):
                return
            r.err(f"{f} {k}", "edge does not exist", c["edge"] >= E)
            if (c["edge"] < E).all():
                r.err(f"{f} {k}", "s beyond the edge", c["s"] > np.floor(g.length[c["edge"]] * 10 + 1e-6))
            self.sorted_by(f"{f} {k}", c["edge"], c["s"])
            on_edge[k] = c
        X = g.crossings = on_edge["crossings"]

        # signals
        s = self.section(f"{f} signals", j["signals"], {"kind": (0, 1), "ref": (0, 2**32 - 1), "n": (1, 255),
                                                        "de": (0, 2**32 - 1), "group": (0, 1)})
        g.signals = 0
        if s and self.same_len(f"{f} signals", s, ("ref", "n"), len(s["kind"])) and \
                self.same_len(f"{f} signals", s, ("de", "group"), s["n"].sum()):
            g.signals = len(s["kind"])
            at, with_signal = np.concatenate([[0], np.cumsum(s["n"])]), []
            seen = set()
            for i in range(g.signals):
                kind, ref, de = int(s["kind"][i]), int(s["ref"][i]), s["de"][at[i]:at[i + 1]].tolist()
                if (kind, ref) in seen:
                    r.err(f"{f} signals", "a second signal for the same node or crossing", [i])
                seen.add((kind, ref))
                if kind == 0:
                    if ref >= len(g.N) or not nf("signal")[ref]:
                        r.err(f"{f} signals", "node does not exist or lacks flag signal", [i])
                    elif sorted(de) != into[ref]:
                        r.err(f"{f} signals", "must list every permitted approach of its node once", [i])
                elif ref >= len(X["edge"]):
                    r.err(f"{f} signals", "crossing does not exist", [i])
                else:
                    with_signal.append(ref)
                    ed = int(X["edge"][ref])
                    if sorted(de) != [d for d in (2 * ed, 2 * ed + 1) if d < 2 * E and allowed[d]] or \
                            s["group"][at[i]:at[i + 1]].any():
                        r.err(f"{f} signals", "a crossing signal lists the permitted directions of its edge in group 0", [i])
            junction = {ref for k, ref in seen if k == 0}
            r.err(f"{f} nodes", "flag signal without a junction signal",
                  [n for n in np.nonzero(nf("signal"))[0] if n not in junction])
            fl = np.nonzero(X["flags"] >> self.ident("crossingFlag", "signal") & 1)[0].tolist()
            if fl != sorted(with_signal):
                r.err(f"{f} crossings", "flag signal must mark exactly the crossings of crossing signals",
                      sorted(set(fl) ^ set(with_signal)))

        # rail
        q = j["rail"]
        if list(q) != ["n", "xz", "y", "stations"]:
            r.err(f"{f} rail", f"columns {list(q)}")
            return
        q2 = self.section(f"{f} rail", {k: q[k] for k in ("n", "xz", "y")},
                          {"n": (2, 65535), "xz": (-2**31, 2**31 - 1), "y": (-32768, 32767)})
        L = q2 and self.polylines(f"{f} rail", q2["n"], q2["xz"])
        if L:
            r.err(f"{f} rail", "outside the world rectangle", np.unique(L.owner[~self.in_world(L.p)]))
            if len(q2["y"]) != len(L.p):
                r.err(f"{f} rail.y", f"{len(q2['y'])} values, expected {len(L.p)}")
            g.tracks = []
            for i in range(len(L.n)):
                p = L.pts(i) / 10
                g.tracks.append((p, np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])))
            st = self.section(f"{f} rail.stations", q["stations"], {"track": (0, 255), "s": (0, 2**32 - 1),
                                                                    "name": (0, 65535)})
            if st and self.same_len(f"{f} rail.stations", st, ("s", "name"), len(st["track"])):
                r.err(f"{f} rail.stations", "track or name does not exist",
                      (st["track"] >= len(g.tracks)) | (st["name"] >= len(names)))
                r.err(f"{f} rail.stations", "s beyond the track",
                      [i for i, (k, s) in enumerate(zip(st["track"], st["s"])) if k < len(g.tracks)
                       and s > g.tracks[k][1][-1] * 10 + 1e-6])
        # roundabouts of the real world
        if E:
            parent = {}

            def root(n):
                while parent.setdefault(n, n) != n:
                    n = parent[n]
                return n
            for i in np.nonzero(ring_e)[0]:
                parent[root(int(e["a"][i]))] = root(int(e["b"][i]))
            count = sum(1 for n in parent if parent[n] == n)
            r.stats["roundabouts"] = count
            if self.real and count < 170:
                r.err(f, f"{count} roundabout rings, the real world has at least 170")
        else:
            r.warn("PARTIAL DATA: roads.json has no edges")

    def paths_(self):
        f = "paths.json"
        j = self.json(f, ["v", "nodes", "edges"])
        if j is None:
            return
        spec = {k: EDGE_COLS[k] for k in ("a", "b", "n", "xz")}
        spec.update(kind=(0, len(self.id["pathKind"]) - 1), width=(8, 120), ref=(0, 2**31 - 1),
                    yEdge=EDGE_COLS["yEdge"], y=EDGE_COLS["y"])
        g = self.graph(f, j, spec)
        self.G = g
        if g is None:
            return
        i, v = self.sparse(f"{f} edges.ref", g.e["ref"], g.E)
        nx = len(self.R.crossings["edge"]) if self.R is not None and hasattr(self.R, "crossings") else 0
        self.r.err(f"{f} edges.ref", "crossing does not exist, edge", i[v >= nx])
        k = g.e["kind"]
        crossing, under = self.ident("pathKind", "crossing"), self.ident("pathKind", "underpass")
        ref = np.zeros(g.E, bool)
        ref[i] = True
        self.r.err(f"{f} edges", "kind crossing without ref", (k == crossing) & ~ref)
        self.r.err(f"{f} edges", "ref on another kind than crossing or underpass", ref & (k != crossing) & (k != under))
        self.sorted_by(f"{f} edges", g.e["a"], g.e["b"])

    # ------------------------------------------------------------ 13.5
    def tiles_(self):
        m, r = self.m, self.r
        self.max_tile, self.max_quad = dict.fromkeys(TILE_MAX, 0), dict.fromkeys(TILE_MAX[3:], 0)
        self.max_prop = np.zeros(len(self.id["propType"]), int)
        self.max_tree = np.zeros(len(self.id["treeSpecies"]), int)
        self.count = dict.fromkeys(SECTIONS, 0)
        self.B, self.D, self.S, self.onDeck, self.around = [], [], {}, [], []
        for ix, iz in zip(m["tiles"][0::2], m["tiles"][1::2]):
            f = f"tiles/t_{ix}_{iz}.json"
            j = self.json(f, ["v", "ix", "iz", *SECTIONS])
            if j is None:
                continue
            if (j["ix"], j["iz"]) != (ix, iz):
                r.err(f, f"holds tile {j['ix']}, {j['iz']}")
            self.tile(f, ix, iz, j)
        self.buildings()
        self.decks()
        r.stats["counts"] = dict(self.count)

    def tile(self, f, ix, iz, j):
        r, m, total = self.r, self.m, 0
        ox = 10 * (m["world"]["xMin"] + m["tileSize"] * ix)
        oz = 10 * (m["world"]["zMin"] + m["tileSize"] * iz)
        half = 5 * m["tileSize"]
        edge_n = {s: 0 for s in SECTIONS}
        kerbs = pavement = None
        for s in SECTIONS:
            w, spec = f"{f} {s}", COLS[s]
            c = self.section(w, j[s], {k: (v[1:] if v[0] != "q" else (0, 65535)) if v[0] not in ("vert2", "vert")
                                       else (-2**31, 2**31 - 1) for k, v in spec.items()})
            if c is None:
                continue
            ringed, lined = "n" in c and s in ("surf", "bld"), "n" in c and s not in ("surf", "bld")
            n = int((c["n"] > 0).sum()) if ringed else len(c["n"]) if lined else \
                len(c["type" if s in ("marks", "props") else "kind" if s == "parking" else "species"])
            total += n
            self.count[s] += n
            edge_n[s] = n
            if not self.same_len(w, c, [k for k, v in spec.items() if v[0] == "rec"], n):
                continue
            for k, enum in CLASS_COLS.get(s, {}).items():
                r.err(f"{w}.{k}", "class id", c[k] >= len(self.id[enum]))
            q = None
            if "q" in c:
                if len(c["q"]) != 4 or c["q"].sum() != n:
                    r.err(f"{w}.q", f"{c['q'].tolist()} for {n} records")
                    continue
                q = np.repeat(np.arange(4), c["q"])
            L = P = polys = None
            if ringed:
                res = self.rings(w, c["n"], c["xz"], ox, oz)
                if res is None:
                    continue
                L, first, polys = res
            elif lined:
                L = self.polylines(w, c["n"], c["xz"], ox, oz)
                if L is None:
                    continue
            elif "xz" in c:
                if len(c["xz"]) != 2 * n:
                    r.err(f"{w}.xz", f"{len(c['xz'])} numbers for {n} records")
                    continue
                P = c["xz"].reshape(-1, 2) + (ox, oz)
                r.err(w, "position belongs to another tile or quadrant",
                      (np.column_stack(self.cell(P[:, 0], P[:, 1])) != np.column_stack(
                          [np.full(n, ix), np.full(n, iz), q])).any(1))
            if L is not None:
                lo, hi = spec["xz"][1:]
                loc = L.p - (ox, oz)
                owner = (L.rec if ringed else np.arange(len(L.n)))[L.owner]
                r.err(w, f"vertex outside {lo}…{hi} dm", np.unique(owner[((loc < lo) | (loc > hi)).any(1)]))
                if lined:
                    qx, qz = q[owner] % 2 * half, q[owner] // 2 * half
                    out = (loc[:, 0] < qx) | (loc[:, 0] > qx + half) | (loc[:, 1] < qz) | (loc[:, 1] > qz + half)
                    r.err(w, "vertex outside the record's quadrant", np.unique(owner[out]))
                    seg = np.hypot(L.d[:, 0], L.d[:, 1]).astype(float)
                    seg[L.start[:-1]] = 0
                    r.err(w, "piece shorter than 0.3 m", by_ring(seg, L) < 3 - 1e-9)
            y = None
            if "y" in c and lined:
                if len(c["y"]) != len(L.p):
                    r.err(f"{w}.y", f"{len(c['y'])} values, expected {len(L.p)}")
                    continue
                y = runs(L.n, c["y"])

            # sort orders of 14.4
            if n:
                fz = L.p[L.start[first if ringed else slice(None, -1)]] if L is not None and ringed else \
                    L.p[L.start[:-1]] if L is not None else P
                z, x = (fz[:, 1], fz[:, 0]) if fz is not None else (None, None)
                nv = np.bincount(L.rec[L.owner], minlength=n) if ringed else c.get("n")
                if s == "surf":
                    layer = np.array([k["layer"] for k in m["classes"]["surface"]])[np.minimum(c["cls"], 25)]
                    self.sorted_by(w, layer, c["cls"], z, x, nv)
                elif s == "kerbs":
                    self.sorted_by(w, q, z, x, nv)
                elif s in ("barriers", "decks"):
                    self.sorted_by(w, q, c["type" if s == "barriers" else "kind"], z, x, nv)
                elif s == "marks":
                    self.sorted_by(w, q, c["edge"], c["s0"], c["type"], c["o0"])
                elif s == "bld":
                    self.sorted_by(w, q, c["mass"], z, x, nv)
                elif s == "rail":
                    self.sorted_by(w, q, c["track"], c["s0"])
                else:
                    self.sorted_by(w, q, c[{"trees": "species", "props": "type", "parking": "kind"}[s]], z, x)

            # per section
            if s == "surf":
                r.err(w, "class sea", c["cls"] == 1)
                if n:
                    box = shapely.box(ox, oz, ox + 2 * half, oz + 2 * half)
                    b = shapely.bounds(polys)
                    maybe = (b[:, 0] < ox) | (b[:, 1] < oz) | (b[:, 2] > ox + 2 * half) | (b[:, 3] > oz + 2 * half)
                    r.err(w, "polygon lies only in the margin",
                          np.nonzero(maybe)[0][~shapely.intersects(polys[maybe], box)])
                    pavement = polys[c["cls"] == self.ident("surface", "pavement")]
                self.S[ix, iz] = (c["cls"], polys)
            elif s == "kerbs":
                kerbs = (L, c["width"], w)
            elif s == "marks":
                self.marks(w, c, q, ix, iz)
            elif s == "bld":
                self.B.append((w, c, L, first, polys, q, ix, iz))
            elif s in ("props", "parking"):
                i, v = self.sparse(f"{w}.y", c["y"], n)
                if len(i):
                    self.onDeck.append((w, i, P[i], v))
                if s == "props":
                    self.prop_refs(w, c, n)
            elif s == "decks":
                for i in range(n):
                    self.D.append((w, i, int(c["kind"][i]), int(c["width"][i]), int(c["ends"][i]), int(c["edge"][i]),
                                   L.pts(i), y[L.start[i]:L.start[i + 1]]))
            elif s == "rail":
                self.rail(w, c, L)
            if n and s in ("trees", "props", "parking", "barriers"):
                self.around.append((w, s, c, P if L is None else L))
            # maxima
            vals = {s: n}
            if ringed:
                vals[s + "Rings"] = len(c["n"])
            vert = {"surf": "surfVerts", "kerbs": "kerbVerts", "bld": "bldVerts", "barriers": "barrierVerts",
                    "decks": "deckVerts", "rail": "railVerts"}.get(s)
            if vert:
                vals[vert] = len(L.p)
            for k, v in vals.items():
                self.max_tile[k] = max(self.max_tile[k], int(v))
            if q is not None and n:
                per = {s: np.bincount(q, minlength=4)}
                if ringed:
                    per[s + "Rings"] = np.bincount(q[L.rec], minlength=4)
                if vert:
                    per[vert] = np.bincount(q[(L.rec[L.owner] if ringed else L.owner)], minlength=4)
                for k, v in per.items():
                    self.max_quad[k] = max(self.max_quad[k], int(v.max()))
                if s in ("props", "trees"):
                    arr = self.max_prop if s == "props" else self.max_tree
                    col = np.minimum(c["type" if s == "props" else "species"], len(arr) - 1)
                    for k in range(4):
                        np.maximum(arr, np.bincount(col[q == k], minlength=len(arr)), out=arr)
        if not total:
            r.err(f, "a tile without records has no file")
        if kerbs and edge_n["kerbs"]:
            self.kerbs(*kerbs, pavement)

    def kerbs(self, L, width, w, pavement):
        """A pavement polygon lies on the left of every kerb: tested at the segment midpoints."""
        nxt = np.ones(len(L.p), bool)
        nxt[L.start[1:] - 1] = False
        i = np.nonzero(nxt)[0]
        d = (L.p[i + 1] - L.p[i]).astype(float)
        ln = np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)
        off = width[L.owner[i]] / 2
        mid = (L.p[i] + L.p[i + 1]) / 2 + np.column_stack([d[:, 1], -d[:, 0]]) * (off / ln)[:, None]
        hit = np.zeros(len(i), bool)
        if pavement is not None and len(pavement):
            hit[shapely.STRtree(pavement).query(shapely.points(mid), predicate="intersects")[0]] = True
        good = np.bincount(L.owner[i], weights=ln * hit, minlength=len(L.n))
        full = np.bincount(L.owner[i], weights=ln, minlength=len(L.n))
        self.r.err(w, "no pavement polygon on the left", good < 0.5 * full)

    def marks(self, w, c, q, ix, iz):
        r, R, n = self.r, self.R, len(c["type"])
        if R is None or not n:
            return
        bad = c["edge"] >= R.E
        r.err(w, "edge does not exist", bad)
        if bad.any():
            return
        shape = np.array([x["shape"] for x in self.m["classes"]["markType"]])[c["type"]]
        s0, s1, o0, o1 = c["s0"], c["s1"], c["o0"], c["o1"]
        r.err(w, "s1 beyond the edge", s1 > np.ceil(R.length[c["edge"]] * 10 - 1e-6))
        r.err(w, "line needs s0 < s1, dir 0", (shape == "line") & ~((s0 < s1) & (c["dir"] == 0)))
        r.err(w, "band needs s0 < s1, o0 < o1", (shape == "band") & ~((s0 < s1) & (o0 < o1)))
        r.err(w, "symbol needs s0 = s1, o0 = o1", (shape == "symbol") & ~((s0 == s1) & (o0 == o1)))
        lim = R.e["width"][c["edge"]] / 2 + 10
        r.err(w, "more than 1 m outside the carriageway", np.maximum(np.abs(o0), np.abs(o1)) > lim)
        p = R.at(c["edge"], (s0 + s1) / 20)
        got = np.column_stack(self.cell(p[:, 0], p[:, 1]))
        r.err(w, "belongs to another tile or quadrant",
              (got != np.column_stack([np.full(n, ix), np.full(n, iz), q])).any(1))
        # the whole piece of a line stays in the quadrant
        half = 5 * self.m["tileSize"]
        x0 = 10 * self.m["world"]["xMin"] + 2 * half * ix + q % 2 * half
        z0 = 10 * self.m["world"]["zMin"] + 2 * half * iz + q // 2 * half
        out = np.zeros(n, bool)
        for t in (0, 0.25, 0.75, 1):
            p = R.at(c["edge"], (s0 + (s1 - s0) * t) / 10)
            out |= (p[:, 0] < x0 - 1) | (p[:, 0] > x0 + half + 1) | (p[:, 1] < z0 - 1) | (p[:, 1] > z0 + half + 1)
        r.err(w, "line not cut at a quadrant line", out & (shape == "line"))

    def prop_refs(self, w, c, n):
        i, v = self.sparse(f"{w}.ref", c["ref"], n)
        kind = [x["ref"] for x in self.m["classes"]["propType"]]
        anchors = len(self.A["id"]) if self.A else 0
        signals = getattr(self.R, "signals", 0)
        bad = []
        for a, b in zip(i.tolist(), v.tolist()):
            k = kind[c["type"][a]]
            if k == "none" or (k == "anchor" and b >= anchors) or (k == "signal" and (b >> 2 >= signals or b & 3 == 3)):
                bad.append(a)
        self.r.err(f"{w}.ref", "not allowed for the type, or target does not exist", bad)

    def rail(self, w, c, L):
        tracks = getattr(self.R, "tracks", [])
        bad, off = [], []
        for i in range(len(L.n)):
            if c["track"][i] >= len(tracks):
                bad.append(i)
                continue
            p, cum = tracks[c["track"][i]]
            s = c["s0"][i] / 10
            q = np.array([np.interp(s, cum, p[:, 0]), np.interp(s, cum, p[:, 1])])
            pts = L.pts(i) / 10
            if np.hypot(*(q - pts[0])) > 0.2 or \
                    shapely.distance(shapely.LineString(p), shapely.points(pts)).max() > 0.3:
                off.append(i)
        self.r.err(w, "track does not exist", bad)
        self.r.err(w, "s0 or a vertex does not lie on the track", off)

    def buildings(self):
        r, m, BF = self.r, self.m, self.id["bldFlag"]
        polys, mass, key, names, party_pts, party_own, foot, tall = [], [], [], [], [], [], [], []
        base = 0
        for w, c, L, first, pg, q, ix, iz in self.B:
            n = len(first)
            V = np.bincount(L.rec[L.owner], minlength=n)
            r.err(w, "more than 512 vertices", V > 512)
            words = (V + 31) // 32
            if len(c["party"]) != words.sum():
                r.err(f"{w}.party", f"{len(c['party'])} words, expected {words.sum()}")
                continue
            at, vat = np.concatenate([[0], np.cumsum(words)]), np.concatenate([[0], np.cumsum(V)])
            nxt = np.arange(len(L.p)) + 1
            nxt[L.start[1:] - 1] = L.start[:-1]
            high = []
            for i in np.nonzero(np.add.reduceat(c["party"], at[:-1]) if n else [])[0]:
                bits = [32 * k + b for k, v in enumerate(c["party"][at[i]:at[i + 1]].tolist())
                        for b in range(32) if v >> b & 1]
                if bits[-1] >= V[i]:
                    high.append(i)
                    continue
                k = vat[i] + np.array(bits)
                party_pts.append((L.p[k] + L.p[nxt[k]]) / 2)
                party_own.append(np.full(len(k), base + i))
            r.err(f"{w}.party", "bit beyond the last vertex", high)
            # quadrant of the centroid
            p = L.p - (L.p[L.start[:-1]])[L.owner]
            cr = p[:, 0] * p[nxt, 1] - p[nxt, 0] * p[:, 1]
            cen = np.column_stack([by_ring((p[:, k] + p[nxt, k]) * cr, L) for k in (0, 1)]) / (3 * L.a2[:, None])
            cen = (cen + L.p[L.start[:-1]])[first]
            ok = np.zeros(n, bool)
            for e in (-1e-6, 1e-6):
                got = np.column_stack(self.cell(cen[:, 0] + e, cen[:, 1] + e))
                ok |= (got == np.column_stack([np.full(n, ix), np.full(n, iz), q])).all(1)
            r.err(w, "centroid belongs to another tile or quadrant", ~ok)
            b = shapely.bounds(pg)
            r.err(w, "bounding box above 240 m", np.maximum(b[:, 2] - b[:, 0], b[:, 3] - b[:, 1]) > 2400)
            annex = (c["flags"] >> BF["annex"] & 1).astype(bool)
            r.err(w, "annex without 1 floor, flat roof, blank style",
                  annex & ~((c["floors"] == 1) & (c["roof"] == self.ident("roofType", "flat"))
                            & (c["style"] == self.ident("style", "blank"))))
            r.err(w, "floors 0 must go with kind canopy",
                  (c["floors"] == 0) != (c["kind"] == self.ident("buildingKind", "canopy")))
            r.err(w, "mass not below counts.masses", c["mass"] >= m["counts"].get("masses", 0))
            lm, vn = (c["flags"] >> BF["landmark"] & 1).astype(bool), (c["flags"] >> BF["venue"] & 1).astype(bool)
            r.err(w, "both landmark and venue", lm & vn)
            i, v = self.sparse(f"{w}.ref", c["ref"], n)
            has = np.zeros(n, bool)
            has[i] = True
            r.err(f"{w}.ref", "must exist exactly for landmark and venue records", has != (lm | vn))
            limit = np.where(lm[i], len(self.P["landmarks"]["id"]) if self.P else 0, len(self.A["id"]) if self.A else 0)
            r.err(f"{w}.ref", "target does not exist", i[v >= limit])
            polys.append(pg)
            mass.append(c["mass"])
            foot.append(c["base"]), tall.append(c["height"])
            key.append(np.column_stack([c["kind"], c["palette"], c["floors"], c["roof"], c["style"], annex]))
            names += [(w, i) for i in range(n)]
            base += n
        self.mass_n = 0
        self.bldTree = None
        if not polys:
            return
        polys, mass, key = np.concatenate(polys), np.concatenate(mass), np.concatenate(key)
        self.mass_n = len(np.unique(mass))
        r.err("tiles/* bld.mass", "mass ids are not 0…masses−1 without gaps",
              np.setdiff1d(np.arange(m["counts"].get("masses", 0)), mass))
        for cols, sel, what in (((0, 1), np.ones(len(mass), bool), "kind and palette"),
                                ((2, 3, 4), key[:, 5] == 0, "floors, roof and style")):
            u = np.unique(np.column_stack([mass[sel], key[sel][:, cols]]), axis=0)
            twice = u[1:, 0][u[1:, 0] == u[:-1, 0]]
            r.err("tiles/* bld", f"records of one mass differ in {what}; mass", np.unique(twice))
        self.bldTree = shapely.STRtree(polys)
        self.bldFoot, self.bldTall = np.concatenate(foot).astype(float), np.concatenate(tall).astype(float)
        self.bldKind, self.bldPalette = key[:, 0], key[:, 1]
        self.bldSolid = np.array([k["solid"] for k in m["classes"]["buildingKind"]], bool)[key[:, 0]]
        if party_pts:
            pts, own = np.concatenate(party_pts), np.concatenate(party_own)
            p, o = self.bldTree.query(shapely.points(pts), predicate="dwithin", distance=3.0 + 1e-6)
            good = np.zeros(len(pts), bool)
            good[p[(mass[o] == mass[own[p]]) & (o != own[p])]] = True
            for k in np.unique(own[~good])[:20]:
                r.err(names[k][0], "party edge without another footprint of the mass within 0.3 m", [names[k][1]])
            r.stats["partyEdges"] = len(pts)

    def decks(self):
        r, m, R = self.r, self.m, self.R
        KIND, END, t = m["classes"]["deckKind"], self.id["deckEnd"], 5 * m["tileSize"]
        W = m["world"]
        abut = m["constants"]["deckAbutment"]
        lines = [shapely.LineString(d[6] / 10) for d in self.D]
        cuts = collections.Counter()
        for w, i, kind, width, ends, edge, P, y in self.D:
            for e, p in ((ends & 3, P[0]), (ends >> 2, P[-1])):
                if e == END["cut"]:
                    cuts[kind, *p.tolist()] += 1
        nodes = {tuple(p) for p in R.N.tolist()} if R is not None else set()
        for (w, i, kind, width, ends, edge, P, y), line in zip(self.D, lines):
            name = KIND[kind]["name"]
            p = P / 10
            cum = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
            L = cum[-1]
            state = (ends & 3, ends >> 2)
            for e, q in zip(state, (P[0], P[-1])):
                if e != END["cut"]:
                    continue
                dx, dz = q[0] - 10 * W["xMin"], q[1] - 10 * W["zMin"]
                if q[0] in (10 * W["xMin"], 10 * W["xMax"]) or q[1] in (10 * W["zMin"], 10 * W["zMax"]):
                    continue                                    # the world ends here
                if dx % t and dz % t and tuple(q.tolist()) not in nodes and R is not None and R.E:
                    r.err(w, "cut end neither on a quadrant line nor at a road node", [i])
                if cuts[kind, *q.tolist()] < 2:
                    r.err(w, "cut end without a matching piece", [i])
            if name == "pier":
                if (y != round(m["constants"]["pierHeight"] * 10)).any():
                    r.err(w, "pier not at pierHeight", [i])
            else:
                for e, near in zip(state, (True, False)):
                    if e == END["abutment"]:
                        s = np.concatenate([np.linspace(0, min(abut, L), 6), cum[cum <= abut]]) if near else \
                            np.concatenate([L - np.linspace(0, min(abut, L), 6), cum[cum >= L - abut]])
                        x, z = np.interp(s, cum, p[:, 0]), np.interp(s, cum, p[:, 1])
                        d = np.abs(self.heights(x, z) - np.interp(s, cum, y / 10)).max()
                        if d > 0.06:
                            r.err(w, f"abutment {d:.2f} m off the terrain", [i])
            if (edge >= 0) != (name == "road"):
                if name != "road" or (R is not None and R.E):
                    r.err(w, "exactly road decks name an edge", [i])
                continue
            if edge < 0:
                continue
            if R is None or edge >= R.E:
                r.err(w, "edge does not exist", [i])
                continue
            if edge not in R.y:
                r.err(w, f"edge {edge} has neither flag bridge nor a level", [i])
                continue
            a, b = R.vs[edge], R.vs[edge + 1]
            ep, ec, ey = R.P[a:b] / 10, R.cum[a:b], R.y[edge] / 10
            el = shapely.LineString(ep)
            lo = abut + 0.2 if state[0] == END["abutment"] else 0
            hi = L - (abut + 0.2 if state[1] == END["abutment"] else 0)
            # a quadrant line may cut the deck inside its abutment metres: this piece then starts
            # past the end of the edge, on the terrain, and its neighbour holds the abutment
            for side in (0, 1):
                if state[side] != END["cut"]:
                    continue
                c = shapely.Point(p[-side])
                k = min((0, -1), key=lambda j: c.distance(shapely.Point(ep[j])))
                past = shapely.line_locate_point(line, shapely.Point(ep[k]))
                past = L - past if side else past
                if shapely.distance(el, c) > 0.4 and past <= abut + 0.2 and past < L:
                    lo, hi = (lo, hi - past - 0.2) if side else (past + 0.2, hi)
                    s = np.linspace(0, past, 6)
                    s = L - s if side else s
                    d = np.abs(self.heights(np.interp(s, cum, p[:, 0]), np.interp(s, cum, p[:, 1]))
                               - np.interp(s, cum, y / 10)).max()
                    if d > 0.06:
                        r.err(w, f"abutment {d:.2f} m off the terrain", [i])
            s = np.unique(np.concatenate([cum[(cum >= lo) & (cum <= hi)], np.linspace(lo, hi, 5) if hi > lo else []]))
            if len(s):
                q = shapely.points(np.interp(s, cum, p[:, 0]), np.interp(s, cum, p[:, 1]))
                if shapely.distance(el, q).max() > 0.4:
                    r.err(w, f"not on its edge {edge}", [i])
                else:
                    dy = np.abs(np.interp(shapely.line_locate_point(el, q), ec, ey) - np.interp(s, cum, y / 10)).max()
                    if dy > 0.101:
                        r.err(w, f"height differs by {dy:.2f} m from y of edge {edge}", [i])
        # props and slots with a height
        tree = shapely.STRtree(lines) if lines else None
        half = np.array([d[3] / 20 for d in self.D])
        for w, i, P, v in self.onDeck:
            pts = shapely.points(P / 10)
            ok = self.heights(P[:, 0] / 10, P[:, 1] / 10) < 0
            if tree is not None:
                a, b = tree.query(pts, predicate="dwithin", distance=float(half.max()) + 0.15)
                on = shapely.distance(pts[a], np.array(lines, object)[b]) <= half[b] + 0.15
                ok[a[on]] = True
            r.err(w, "explicit y neither on a deck nor on water", i[~ok])

    # ------------------------------------------------------------ 13.7
    def places_(self):
        r, f, big = self.r, "places.json", (-2**31, 2**31 - 1)
        self.P = self.A = None
        j = self.json(f, ["v", "zones", "landmarks", "facilities", "anchors"])
        if j is None:
            return
        text = {"zones": ["name"], "landmarks": ["id", "name"], "facilities": [], "anchors": ["id"]}
        spec = {"zones": {"kind": (0, 4), "label": big, "area": (0, 2**32 - 1), "rings": (0, 65535),
                          "n": (-32768, 32767), "xz": big},
                "landmarks": {"kind": (0, 15), "xz": big, "radius": (0, 65535)},
                "facilities": {"kind": (0, 18), "xz": big, "heading": (0, 359)},
                "anchors": {"kind": (0, 4), "type": (0, 8), "xz": big, "heading": (0, 359), "zone": (-1, 32767),
                            "y": (-32768, 32767)}}
        order = {"zones": "name kind label area rings n xz", "landmarks": "id kind name xz radius",
                 "facilities": "kind xz heading", "anchors": "id kind type xz heading zone y"}
        out = {}
        for s in spec:
            w = f"{f} {s}"
            if list(j[s]) != order[s].split():
                r.err(w, f"columns {list(j[s])}")
                return
            c = self.section(w, {k: j[s][k] for k in spec[s]}, spec[s])
            if c is None:
                return
            for k in text[s]:
                if not all(isinstance(v, str) for v in j[s][k]):
                    r.err(f"{w}.{k}", "must be strings")
                    return
                c[k] = j[s][k]
            n = len(c["kind"])
            if not self.same_len(w, c, [k for k in c if k in ("kind", "radius", "heading", "type", "zone", "id",
                                                              "name", "area", "rings")], n) or \
                    len(c["xz" if s != "zones" else "label"]) != 2 * n:
                r.err(w, "columns of different length")
                return
            out[s] = c
        Z, LM, FA, AN = out["zones"], out["landmarks"], out["facilities"], out["anchors"]
        self.P, self.A, w = out, AN, f"{f} zones"
        # zones
        if Z["rings"].sum() != len(Z["n"]):
            r.err(w, "rings do not sum to the length of n")
            return
        r.err(w, "area = 0 must go with rings = 0", (Z["area"] == 0) != (Z["rings"] == 0))
        start = np.concatenate([[0], np.cumsum(Z["rings"])])
        r.err(w, "first ring is a hole", [i for i in range(len(Z["name"])) if Z["rings"][i] and Z["n"][start[i]] < 0])
        lab = Z["label"].reshape(-1, 2)
        k = list(zip(Z["kind"].tolist(), Z["name"], map(tuple, lab.tolist())))
        r.err(w, "sort order", [i for i in range(1, len(k)) if k[i] < k[i - 1]])
        if any(not n for n in Z["name"]):
            r.err(w, "a zone without a name")
        res = self.rings(w, Z["n"], Z["xz"])
        if res is None:
            return
        L = res[0]
        r.err(w, "ring vertex outside the world rectangle", np.unique(L.owner[~self.in_world(L.p)]))
        self.zone = (Z, start, L, lab)
        # landmarks, facilities, anchors
        generic = [x["generic"] for x in self.m["classes"]["landmarkKind"]]
        r.err(f"{f} landmarks", "name is \"\" exactly for generic kinds",
              [i for i, (a, b) in enumerate(zip(LM["kind"], LM["name"])) if generic[a] != (b == "")])
        for s, c, pat in (("landmarks", LM, r"[a-z0-9_]+"), ("anchors", AN, r"[a-z0-9_.]+")):
            if len(set(c["id"])) != len(c["id"]) or c["id"] != sorted(c["id"]):
                r.err(f"{f} {s}", "ids not unique and sorted")
            r.err(f"{f} {s}", "id pattern", [i for i, v in enumerate(c["id"]) if not re.fullmatch(pat, v)])
            r.err(f"{f} {s}", "outside the world rectangle", ~self.in_world(c["xz"].reshape(-1, 2)))
        p = FA["xz"].reshape(-1, 2)
        self.sorted_by(f"{f} facilities", FA["kind"], p[:, 1], p[:, 0])
        r.err(f"{f} facilities", "outside the world rectangle", ~self.in_world(p))
        kinds = list(self.id["anchorKind"])
        w = f"{f} anchors"
        r.err(w, "the id does not start with the name of the kind",
              [i for i, v in enumerate(AN["id"]) if not v.startswith(kinds[AN["kind"][i]] + ".")])
        r.err(w, "type must be given exactly for meet anchors",
              (AN["type"] != 0) != (AN["kind"] == self.ident("anchorKind", "meet")))
        self.sparse(f"{w}.y", AN["y"], len(AN["id"]))
        p = AN["xz"].reshape(-1, 2)
        r.err(w, "zone differs from zoneAt", [i for i in range(len(p)) if self.zone_at(*p[i]) != AN["zone"][i]])
        if self.real:
            doc = Path(__file__).resolve().parents[3] / "docs" / "GAME_DESIGN.md"
            want = set()
            if doc.exists():
                body = re.search(r"^## 9\..*?(?=^## |\Z)", doc.read_text(encoding="utf-8"), re.M | re.S)
                want = set(re.findall(r"`((?:%s)\.[a-z0-9_]+)`" % "|".join(kinds), body.group(0) if body else ""))
            if not want:
                r.warn("docs/GAME_DESIGN.md section 9 not found: anchors not checked against it")
            elif not AN["id"]:
                r.warn(f"PARTIAL DATA: no anchors; GAME_DESIGN section 9 asks for {len(want)}")
            elif want - set(AN["id"]):
                r.err(w, f"anchors of GAME_DESIGN section 9 missing: {', '.join(sorted(want - set(AN['id'])))}")

    def zone_at(self, x, z):
        Z, start, L, lab = self.zone
        fallback = [k["fallback"] for k in self.m["classes"]["zoneKind"]]
        normal, back = [], []
        for i in range(len(Z["name"])):
            odd = False
            for k in range(start[i], start[i + 1]):
                p = L.pts(k)
                q = np.roll(p, -1, axis=0)
                s = (p[:, 1] > z) != (q[:, 1] > z)
                xs = p[s, 0] + (z - p[s, 1]) * (q[s, 0] - p[s, 0]) / (q[s, 1] - p[s, 1])
                odd ^= bool((xs > x).sum() % 2)
            if odd:
                (back if fallback[Z["kind"][i]] else normal).append((int(Z["area"][i]), i))
        if normal:
            return min(normal)[1]
        pt = [(math.hypot(lab[i, 0] - x, lab[i, 1] - z), i) for i in range(len(Z["name"])) if not Z["rings"][i]]
        if pt and min(pt)[0] <= 10 * self.m["constants"]["zonePointRadius"]:
            return min(pt)[1]
        return min(back)[1] if back else -1

    def surface_at(self, X, Z):
        """Class of the topmost polygon of the tile, else the cover class (world dm)."""
        ix, iz, _ = (int(v) for v in self.cell(X, Z))
        cls, polys = self.S.get((ix, iz), ((), None))
        if polys is not None and len(polys):
            hit = np.nonzero(shapely.intersects(polys, shapely.points(X, Z)))[0]
            if len(hit):
                return int(cls[hit[-1]])
        g, w = self.m["grid"], self.m["world"]
        return int(self.cover[min(g["h"] - 1, max(0, math.floor((Z / 10 - w["zMin"]) / g["step"] + 0.5))),
                              min(g["w"] - 1, max(0, math.floor((X / 10 - w["xMin"]) / g["step"] + 0.5)))])

    def far_(self):
        r, m = self.r, self.m
        self.far_n, self.max_chunk = 0, {"far": 0, "farVerts": 0}
        spec = {"tiles": (0, 65535), "n": (3, 8), "xz": (-32768, 32767), "base": (-32768, 32767), "height": (2, 255),
                "tone": (0, len(self.id["palette"]) - 1), "area": (m["constants"]["farMinArea"], 65535)}
        for cx, cz in zip(m["far"][0::2], m["far"][1::2]):
            f = f"far/f_{cx}_{cz}.json"
            j = self.json(f, ["v", "cx", "cz", *spec])
            if j is None:
                continue
            if (j["cx"], j["cz"]) != (cx, cz):
                r.err(f, f"holds chunk {j['cx']}, {j['cz']}")
            c = self.section(f, {k: j[k] for k in spec}, spec)
            if c is None:
                continue
            n = len(c["n"])
            if not n:
                r.err(f, "a chunk without masses has no file")
            if not self.same_len(f, c, ("base", "height", "tone", "area"), n):
                continue
            span = m["chunkTiles"] * m["tileSize"]
            res = self.rings_m(f, c["n"], c["xz"])
            t = c["tiles"].reshape(-1, 4) if len(c["tiles"]) % 4 == 0 else np.zeros((0, 4), int)
            self.sorted_by(f"{f} tiles", t[:, 1], t[:, 0])
            r.err(f"{f} tiles", "tile outside the chunk or the world", (t[:, 0] // m["chunkTiles"] != cx)
                  | (t[:, 1] // m["chunkTiles"] != cz) | (t[:, 0] >= m["tilesX"]) | (t[:, 1] >= m["tilesZ"]))
            ends = np.cumsum(t[:, 3])
            if (t[:, 3] < 1).any() or ends[-1:].tolist() != [n] or (t[:, 2] != ends - t[:, 3]).any():
                r.err(f"{f} tiles", "ranges do not cover the records one after the other")
            else:
                own = np.repeat(np.arange(len(t)), t[:, 3])
                first = res.p[res.start[:-1]] if res else np.zeros((n, 2))
                self.sorted_by(f, own, -c["area"], first[:, 1], first[:, 0], c["n"])
            if res:
                b = np.array([[*res.pts(i).min(0), *res.pts(i).max(0)] for i in range(n)])
                lim = np.abs(b - span / 2).max(1) if n else np.zeros(0)
                r.err(f, "outline more than 500 m outside its chunk", lim > span / 2 + 500)
            self.far_n += n
            self.max_chunk["far"] = max(self.max_chunk["far"], n)
            self.max_chunk["farVerts"] = max(self.max_chunk["farVerts"], int(c["n"].sum()))

    def rings_m(self, f, n, xz):
        """Ring rules for far outlines (metres: the area limit is 0.05 m² there too)."""
        res = self.rings(f, n, np.asarray(xz) * 10 if len(xz) == 2 * n.sum() else xz)
        if res is None:
            return None
        L = res[0]
        L.p = L.p // 10
        return L

    def chart_(self):
        r, f, big = self.r, "chart.json", (-2**31, 2**31 - 1)
        j = self.json(f, ["v", "land", "beach", "depth"])
        if j is None:
            return
        for s in ("land", "beach"):
            c = self.section(f"{f} {s}", j[s], {"n": (-32768, 32767), "xz": big})
            res = c and self.rings(f"{f} {s}", c["n"], c["xz"])
            if res:
                L, first, _ = res
                r.err(f"{f} {s}", "outside the world rectangle", np.unique(L.rec[L.owner[~self.in_world(L.p)]])
                      if len(L.n) else [])
                if len(first):
                    self.sorted_by(f"{f} {s}", L.a2[first])         # outer rings are negative: descending area
        c = self.section(f"{f} depth", j["depth"], {"level": (-100, -20), "n": (2, 65535), "xz": big})
        if c and self.same_len(f"{f} depth", c, ("level",), len(c["n"])):
            r.err(f"{f} depth", "level is not −20, −50 or −100", ~np.isin(c["level"], (-20, -50, -100)))
            L = self.polylines(f"{f} depth", c["n"], c["xz"])
            if L is not None and len(L.n):
                p = L.p[L.start[:-1]]
                r.err(f"{f} depth", "outside the world rectangle", np.unique(L.owner[~self.in_world(L.p)]))
                self.sorted_by(f"{f} depth", -c["level"], p[:, 1], p[:, 0], c["n"])

    # ------------------------------------------------------------ totals, 13.8
    def totals(self):
        r, m, w = self.r, self.m, "manifest.json"
        g = lambda o, k, d=0: getattr(o, k, d) if o is not None else d
        G = getattr(self, "G", None)
        have = {"tiles": len(m["tiles"]) // 2, "farChunks": len(m["far"]) // 2, "masses": self.mass_n, **self.count,
                "farBuildings": self.far_n, "roadNodes": len(g(self.R, "N", ())), "roadEdges": g(self.R, "E"),
                "pathNodes": len(g(G, "N", ())), "pathEdges": g(G, "E"),
                **{k: len(self.P[k]["kind"]) if self.P else 0 for k in ("zones", "landmarks", "facilities", "anchors")}}
        if list(m["counts"]) != COUNT_KEYS:
            r.err(w, f"counts: keys {list(m['counts'])}")
        for k in COUNT_KEYS:
            if m["counts"].get(k) != have[k]:
                r.err(w, f"counts.{k} = {m['counts'].get(k)}, the files hold {have[k]}")
        mx = {"tile": self.max_tile, "quad": self.max_quad, "quadProps": self.max_prop.tolist(),
              "quadTrees": self.max_tree.tolist(), "chunk": self.max_chunk}
        if json.dumps(m["max"]) != json.dumps(mx):
            bad = [k for k in mx if m["max"].get(k) != mx[k]]
            r.err(w, f"max.{', max.'.join(bad) or '(key order)'} differs from the files: "
                     f"{[m['max'].get(k) for k in bad]}, expected {[mx[k] for k in bad]}")
        # meet, spawn and respawn anchors stand outside solid buildings (a canopy is not solid), meet anchors on public ground
        if self.A:
            meet, spawn, respawn = (self.ident("anchorKind", k) for k in ("meet", "spawn", "respawn"))
            for i in np.nonzero(np.isin(self.A["kind"], (meet, spawn, respawn)))[0].tolist():
                X, Z = self.A["xz"][2 * i:2 * i + 2]
                # with a metre to spare: the game looks the surface up in cells of 1 m
                around = ((0, 0), (10, 0), (-10, 0), (0, 10), (0, -10)) if self.real and self.A["kind"][i] == meet else ()
                if self.ident("surface", "garden") in [self.surface_at(X + a, Z + b) for a, b in around]:
                    r.err("places.json anchors", f"{self.A['id'][i]} stands on class garden, or less than 1 m from it", [i])
                if self.bldTree is not None and \
                        self.bldSolid[self.bldTree.query(shapely.points(X, Z), predicate="intersects")].any():
                    r.err("places.json anchors", f"{self.A['id'][i]} stands inside a solid building", [i])
            self.clear_ground([i for i, k in enumerate(self.A["kind"].tolist()) if k in (meet, spawn, respawn)])

    def clear_ground(self, ids):
        """Nothing solid within 2 m of the anchors `ids` that reaches into the 2 m above them, less
        0.1 m for the rounding of both positions. Everything in dm."""
        if not ids:
            return
        r, K, GROUND, HEAD = self.r, self.m["classes"], 19, 20
        at = self.A["xz"].reshape(-1, 2)[ids].astype(float)
        name = [self.A["id"][i] for i in ids]
        ground = 10 * self.heights(at[:, 0] / 10, at[:, 1] / 10)
        for i, v in zip(*self.sparse("places.json anchors.y", self.A["y"], len(self.A["id"]))):
            if i in ids:
                ground[ids.index(i)] = v

        def test(w, what, a, d, bottom, height):
            """Pairs: index of the anchor, distance of the surface, foot and height of the thing."""
            bad = (d < GROUND) & (bottom < ground[a] + HEAD) & (bottom + height > ground[a])
            for q in np.nonzero(bad)[0]:
                r.err(w, f"{what} stands {max(d[q], 0) / 10:.2f} m from {name[a[q]]}, 2 m of clear ground are needed")

        def box(a, P, hx, hz, heading):
            t, v = np.radians(heading), at[a] - P
            across = np.abs(v[:, 0] * np.cos(t) + v[:, 1] * np.sin(t)) - hx
            along = np.abs(v[:, 0] * np.sin(t) - v[:, 1] * np.cos(t)) - hz
            return np.hypot(np.maximum(across, 0), np.maximum(along, 0))

        def column(enum, key, k):
            return np.array([e.get(key) or 0 for e in K[enum]], float)[k]

        for w, s, c, P in self.around:
            if s == "barriers":
                lines = shapely.linestrings(P.p.astype(float), indices=P.owner)
                a, i = shapely.STRtree(lines).query(shapely.points(at), predicate="dwithin", distance=60.0)
                k = c["type"][i]
                solid = column("barrierType", "solid", k) > 0
                a, i, k = a[solid], i[solid], k[solid]
                near = shapely.get_coordinates(shapely.line_interpolate_point(lines[i], shapely.line_locate_point(lines[i], shapely.points(at[a]))))
                d = np.hypot(*(near - at[a]).T) - 5 * column("barrierType", "thickness", k)
                test(w, "a barrier", a, d, 10 * self.heights(near[:, 0] / 10, near[:, 1] / 10), c["height"][i])
                continue
            a, i = np.nonzero(np.abs(at[:, None] - P[None]).max(2) < 200)
            if not len(a):
                continue
            foot = 10 * self.heights(P[:, 0] / 10, P[:, 1] / 10)
            if "y" in c:
                j, v = self.sparse(f"{w}.y", c["y"], len(P))
                foot[j] = v
            if s == "trees":
                k, size = c["species"][i], c["scale"][i] / 100
                d = np.hypot(*(at[a] - P[i]).T) - 10 * column("treeSpecies", "trunkR", k) * size
                solid, height = column("treeSpecies", "solid", k) > 0, 10 * column("treeSpecies", "height", k) * size
            elif s == "props":
                k = c["type"][i]
                boxed = np.array([e.get("shape") == "box" for e in K["propType"]])[k]
                d = np.where(boxed, box(a, P[i], 10 * column("propType", "hx", k), 10 * column("propType", "hz", k), c["heading"][i]),
                             np.hypot(*(at[a] - P[i]).T) - 10 * column("propType", "r", k))
                solid = column("propType", "solid", k) > 0
                height = 10 * np.where(boxed, 2 * column("propType", "hy", k), column("propType", "h", k))
            else:
                k = c["kind"][i]
                d = box(a, P[i], 5 * column("parkingKind", "width", k), 5 * column("parkingKind", "length", k), c["heading"][i])
                solid, height = np.ones(len(k), bool), np.full(len(k), HEAD)
            what = {"trees": "a tree", "props": "a prop", "parking": "a parking slot"}[s]
            test(w, what, a[solid], d[solid], foot[i][solid], height[solid])
        if self.bldTree is not None:
            a, i = self.bldTree.query(shapely.points(at), predicate="dwithin", distance=60.0)
            d = shapely.distance(shapely.points(at[a]), self.bldTree.geometries[i])
            k = self.bldSolid[i] & (d > 0)                       # inside one is an error of its own
            a, i = a[k], i[k]
            test("tiles/* bld", "a building", a, d[k], self.bldFoot[i], self.bldTall[i])


def validate(root):
    """Check a data root; returns a Report with `errors`, `warnings`, `stats`."""
    return Validator(root).run()


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) != 1 or argv[0].startswith("-"):
        print(__doc__)
        return 2
    rep = validate(argv[0])
    for w in rep.warnings:
        print("WARNING", w)
    for e in rep.errors:
        print("ERROR", e)
    print(json.dumps(rep.stats))
    print(f"{argv[0]}: " + (f"{len(rep.errors)} errors" if rep.errors else "valid"))
    return 1 if rep.errors else 0


if __name__ == "__main__":
    sys.exit(main())
