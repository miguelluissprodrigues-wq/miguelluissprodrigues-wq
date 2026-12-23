"""Encoding primitives of docs/DATA_FORMAT.md, shared by the `assemble` stage.

Nothing here knows about stages, tiles or files: integers in, integers out.
Coordinates are 2-column arrays (x, z); shapely geometries carry z in their y slot.

    qk(v, k)             the one rounding rule, defined in common.world
    canonical_ring       2.4: no repeats, orientation, start vertex
    delta / encode_rings / encode_lines / encode_runs      columns of 2.4 and 2.5
    party_words          7.5
    json_bytes           2.3
    png_bytes            4 and 14.8
    build_hash           14.10
"""
from __future__ import annotations

import hashlib
import json
import struct
import zlib

import numpy as np

from .world import qk


# ---------------------------------------------------------------- integers

def q10(v):
    return qk(v, 10)


def q1(v):
    return qk(v, 1)


def heading_deg(v):
    """Degrees (any range) → integer 0…359."""
    r = qk(v, 1) % 360
    return r


# ---------------------------------------------------------------- rings and lines

def area2(ring):
    """Twice A_xz of 2.4 of an open integer ring, exact."""
    x, z = ring[:, 0], ring[:, 1]
    # relative to the first vertex: keeps products small
    x = x - x[0]
    z = z - z[0]
    return int(np.sum(x * np.roll(z, -1) - np.roll(x, -1) * z))


def drop_repeats(pts, closed):
    """Remove consecutive equal vertices. Returns (points, kept indices)."""
    keep = np.ones(len(pts), bool)
    keep[1:] = np.any(pts[1:] != pts[:-1], axis=1)
    idx = np.nonzero(keep)[0]
    if closed:
        while len(idx) > 1 and np.array_equal(pts[idx[-1]], pts[idx[0]]):
            idx = idx[:-1]
    return pts[idx], idx


def canonical_ring(ring, hole=False, edge_flags=None):
    """Open integer ring → canonical orientation and start vertex (2.4).

    `edge_flags[k]` belongs to the edge starting at vertex k and is carried along.
    Returns the ring, or (ring, flags) when flags are given. None when degenerate.
    """
    ring = np.asarray(ring, dtype=np.int64)
    pts, idx = drop_repeats(ring, True)
    fl = None
    if edge_flags is not None:
        # edges that collapsed to a point vanish; an edge that survives is the last
        # one of its run of equal start vertices
        ef = np.asarray(edge_flags, dtype=bool)
        nxt = np.roll(ring, -1, axis=0)
        alive = np.nonzero(np.any(nxt != ring, axis=1))[0]
        fl = ef[alive]
        pts = ring[alive]
    if len(pts) < 3:
        return None if edge_flags is None else (None, None)
    a = area2(pts)
    if a == 0:
        return None if edge_flags is None else (None, None)
    if (a > 0) != bool(hole):
        pts = pts[::-1]
        if fl is not None:
            fl = np.roll(fl[::-1], -1)
    s = int(np.lexsort((pts[:, 0], pts[:, 1]))[0])
    pts = np.roll(pts, -s, axis=0)
    if fl is None:
        return pts
    return pts, np.roll(fl, -s)


def delta(pts):
    """First vertex absolute, then differences; flat list of ints."""
    d = np.array(pts, dtype=np.int64)
    d[1:] -= np.asarray(pts, dtype=np.int64)[:-1]
    return d.reshape(-1).tolist()


def encode_rings(polys, ox=0, oz=0):
    """polys: list of [outer, hole, …] canonical integer rings → (n, xz) columns."""
    n, xz = [], []
    o = np.array([ox, oz], dtype=np.int64)
    for rings in polys:
        for i, r in enumerate(rings):
            n.append(len(r) if i == 0 else -len(r))
            xz.extend(delta(r - o))
    return n, xz


def encode_lines(lines, ox=0, oz=0):
    n, xz = [], []
    o = np.array([ox, oz], dtype=np.int64)
    for p in lines:
        n.append(len(p))
        xz.extend(delta(p - o))
    return n, xz


def encode_runs(runs):
    """Per-polyline scalar: first absolute, then deltas (2.5)."""
    out = []
    for y in runs:
        y = np.asarray(y, dtype=np.int64)
        out.append(int(y[0]))
        out.extend((y[1:] - y[:-1]).tolist())
    return out


def party_words(flags):
    """Boolean per vertex (outer ring, then holes) → 32-bit words, low bit first."""
    words = [0] * ((len(flags) + 31) // 32)
    for k in np.nonzero(np.asarray(flags, dtype=bool))[0].tolist():
        words[k >> 5] |= 1 << (k & 31)
    return words


def sparse(values, default=None):
    """List with `default` where nothing is stored → flat [index, value, …]."""
    out = []
    for i, v in enumerate(values):
        if v is not None and v != default:
            out += [i, int(v)]
    return out


def ring_centroid(ring):
    """Centroid of an integer ring, in the same units (float)."""
    p = np.asarray(ring, dtype=np.int64)
    o = p[0]
    x, z = p[:, 0] - o[0], p[:, 1] - o[1]
    xn, zn = np.roll(x, -1), np.roll(z, -1)
    c = x * zn - xn * z
    s = int(c.sum())
    return float(o[0]) + int(((x + xn) * c).sum()) / (3 * s), \
        float(o[1]) + int(((z + zn) * c).sum()) / (3 * s)


# ---------------------------------------------------------------- JSON

def _plain(v):
    if isinstance(v, dict):
        return {k: _plain(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_plain(x) for x in v]
    if isinstance(v, np.ndarray):
        return _plain(v.tolist())
    if isinstance(v, (bool, str)) or v is None:
        return v
    if isinstance(v, np.bool_):
        return bool(v)
    if isinstance(v, (int, np.integer)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        v = float(v)
        if v != v or v in (float("inf"), float("-inf")):
            raise ValueError("JSON: NaN or infinite value")
        return int(v) if v.is_integer() and abs(v) < 2**53 else v
    raise TypeError(f"JSON: {type(v)}")


def json_bytes(obj):
    """2.3: no whitespace, UTF-8, minimal numbers, no trailing newline."""
    return json.dumps(_plain(obj), ensure_ascii=False, separators=(",", ":"),
                      allow_nan=False).encode("utf-8")


# ---------------------------------------------------------------- PNG

def _chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


def png_bytes(img):
    """uint8 array (h, w, 3 | 4) → PNG exactly as sections 4 and 14.8 ask."""
    img = np.asarray(img)
    if img.dtype != np.uint8 or img.ndim != 3 or img.shape[2] not in (3, 4):
        raise ValueError("png_bytes: need uint8 (h, w, 3|4)")
    h, w, c = img.shape
    raw = img.reshape(h, w * c)
    out = np.empty((h, 1 + w * c), dtype=np.uint8)
    up_row = np.zeros(w * c, dtype=np.int16)
    for j in range(h):
        cur = raw[j].astype(np.int16)
        left = np.zeros_like(cur)
        left[c:] = cur[:-c]
        ul = np.zeros_like(cur)
        ul[c:] = up_row[:-c]
        p = left + up_row - ul
        pa, pb, pc = np.abs(p - left), np.abs(p - up_row), np.abs(p - ul)
        paeth = np.where((pa <= pb) & (pa <= pc), left, np.where(pb <= pc, up_row, ul))
        cand = np.stack([cur, cur - left, cur - up_row, cur - ((left + up_row) >> 1),
                         cur - paeth]).astype(np.uint8)
        cost = np.abs(cand.view(np.int8).astype(np.int32)).sum(axis=1)
        f = int(np.argmin(cost))            # first minimum = lowest filter type
        out[j, 0] = f
        out[j, 1:] = cand[f]
        up_row = cur
    comp = zlib.compressobj(9, zlib.DEFLATED, 15)
    data = comp.compress(out.tobytes()) + comp.flush()
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2 if c == 3 else 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", data) + _chunk(b"IEND", b"")


# ---------------------------------------------------------------- build id

def build_hash(files):
    """files: {relative path: bytes}, manifest.json ignored → 16 hex digits (14.10)."""
    text = b""
    for path in sorted((p for p in files if p != "manifest.json"), key=lambda p: p.encode()):
        text += path.encode() + b"\n" + hashlib.sha256(files[path]).hexdigest().encode() + b"\n"
    return hashlib.sha256(text).hexdigest()[:16]
