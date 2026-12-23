"""places.json, and the far chunks."""
import math

import numpy as np
import shapely

from common import classes, encode
from common.encode import q1, q10, qk

from . import geometry
from .inputs import AssembleError, first
from .spec import SIMPLIFY_MAP


def _inside_ring(ring, x, z):
    """Even-odd test, world dm."""
    a, b = ring, np.roll(ring, -1, axis=0)
    up = (a[:, 1] > z) != (b[:, 1] > z)
    if not up.any():
        return False
    a, b = a[up], b[up]
    return bool(np.count_nonzero(x < a[:, 0] + (z - a[:, 1]) * (b[:, 0] - a[:, 0]) / (b[:, 1] - a[:, 1])) & 1)


class Places:
    """json: the places.json object; landmark_id, anchor_id: content id → index."""

    def __init__(self, inp, spec, height, log):
        self.spec = spec
        self._zones(inp, log)
        world_rows = lambda sec: spec.inside_dm(*q10(np.column_stack([inp[sec]["x"], inp[sec]["z"]])).reshape(-1, 2).T)
        for sec in ("landmarks", "anchors"):
            bad = [k for k, ok in zip(inp[sec]["id"], world_rows(sec)) if not ok]
            if bad:
                raise AssembleError(f"section {sec}: outside the world rectangle: {first(bad)}")
        t = inp["landmarks"]
        kind = inp.ids("landmarks", "kind", "landmarkKind")
        o = sorted(range(inp.count("landmarks")), key=lambda i: t["id"][i])
        self.landmark_id = {t["id"][i]: k for k, i in enumerate(o)}
        landmarks = {"id": [t["id"][i] for i in o], "kind": [kind[i] for i in o], "name": [t["name"][i] for i in o],
                     "xz": [v for i in o for v in (q10(t["x"][i]), q10(t["z"][i]))],
                     "radius": [q1(t["radius"][i]) for i in o]}
        t, ok = inp["facilities"], world_rows("facilities")
        if not all(ok):
            log(f"facilities: {int((~ok).sum())} points outside the world rectangle dropped")
        kind = inp.ids("facilities", "kind", "facilityKind")
        f = sorted((int(kind[i]), q10(t["z"][i]), q10(t["x"][i]), encode.heading_deg(t["heading"][i]))
                   for i in np.nonzero(ok)[0])
        facilities = {"kind": [r[0] for r in f], "xz": [v for r in f for v in (r[2], r[1])], "heading": [r[3] for r in f]}
        t = inp["anchors"]
        o = sorted(range(inp.count("anchors")), key=lambda i: t["id"][i])
        self.anchor_id = {t["id"][i]: k for k, i in enumerate(o)}
        xz = [(q10(t["x"][i]), q10(t["z"][i])) for i in o]
        y = t["y"].astype(float)
        anchors = {"id": [t["id"][i] for i in o],
                   "kind": [classes.id("anchorKind", t["id"][i].split(".")[0]) for i in o],
                   "type": [classes.id("meetType", t["type"][i] or "none") for i in o],
                   "xz": [v for p in xz for v in p],
                   "heading": [encode.heading_deg(t["heading"][i]) for i in o],
                   "zone": [self.zone_at(*p) for p in xz],
                   "y": encode.sparse([None if math.isnan(y[i]) else q10(y[i]) for i in o])}
        self.json = {"v": 1, "zones": self.zones, "landmarks": landmarks, "facilities": facilities, "anchors": anchors}

    def _zones(self, inp, log):
        t, spec = inp["zones"], self.spec
        kind = inp.ids("zones", "kind", "zoneKind")
        rect = shapely.box(spec.x_min, spec.z_min, spec.x_max, spec.z_max)
        rows, gone = [], []
        for i in range(inp.count("zones")):
            g, polys, area = t["geom"][i], [], 0
            label = (q10(t["x"][i]), q10(t["z"][i]))
            if g is not None:
                area = max(1, qk(shapely.area(g), 0.01))
                # simplify before clipping: the world border stays straight
                parts, _ = geometry.explode(shapely.intersection(geometry.simplify([g], SIMPLIFY_MAP), rect))
                polys = [p for ps in geometry.round_polygons(parts) for p in ps]
                polys.sort(key=lambda p: (p[0][0, 1], p[0][0, 0], len(p[0]), p[0].tolist()))
                if not polys:
                    gone.append(t["name"][i])
                    continue
            rows.append((int(kind[i]), t["name"][i], label, area, [r for p in polys for r in p],
                         [n for p in polys for n in encode.encode_rings([p])[0]]))
        if gone:
            log(f"zones: {len(gone)} polygons that do not reach the world rectangle dropped: {first(gone)}")
        rows.sort(key=lambda r: (r[:4], r[5], [k.tolist() for k in r[4]]))
        self._rows = rows
        self.zones = {"name": [r[1] for r in rows], "kind": [r[0] for r in rows],
                      "label": [v for r in rows for v in r[2]], "area": [r[3] for r in rows],
                      "rings": [len(r[4]) for r in rows], "n": [n for r in rows for n in r[5]],
                      "xz": [v for r in rows for k in r[4] for v in encode.delta(k)]}

    def zone_at(self, x, z):
        """DATA_FORMAT 11.1 on the stored polygons; world dm."""
        fallback = [e["fallback"] for e in classes.table()["zoneKind"]]
        best = {False: (math.inf, -1), True: (math.inf, -1)}
        near = (math.inf, -1)
        for i, (k, _, label, area, rings, _) in enumerate(self._rows):
            if rings:
                if sum(_inside_ring(r, x, z) for r in rings) & 1:
                    best[fallback[k]] = min(best[fallback[k]], (area, i))
            else:
                near = min(near, (math.hypot(label[0] - x, label[1] - z), i))
        if best[False][1] >= 0:
            return best[False][1]
        if near[0] <= 8000:
            return near[1]
        return best[True][1]


def far_chunks(inp, spec, tiles, log):
    """{(cx, cz): far object}."""
    t = inp["far"]
    tone = inp.ids("far", "tone", "palette")
    if "bld" in inp.present:
        gone = [m for m in t["mass"] if m not in tiles.mass_id]
        if gone:
            log(f"far: {len(gone)} masses without a building record dropped: {first(gone)}")
    span, rows, small = spec.chunk_tiles * spec.tile, {}, 0
    for i, m in enumerate(t["mass"]):
        if "bld" in inp.present and m not in tiles.mass_id:
            continue
        if t["area"][i] < 20:
            small += 1
            continue
        g = t["geom"][i]
        c = tiles.mass_centroid.get(m)
        if c is None:
            c = (q10(g.centroid.x), q10(g.centroid.y))
            if not spec.inside_dm(*c):
                continue
        ix, iz, _ = spec.cell_of_dm(*c)
        ix, iz = int(ix), int(iz)
        cx, cz = ix // spec.chunk_tiles, iz // spec.chunk_tiles
        ring = _outline(g) - (spec.x_min + span * cx, spec.z_min + span * cz)
        base = math.floor(t["base"][i])
        height = min(255, max(2, q1(t["base"][i] + t["height"][i]) - base))
        area = min(65535, q1(t["area"][i]))
        xz = encode.delta(ring)
        rows.setdefault((cx, cz), []).append((iz, ix, -area, xz[1], xz[0], len(ring), xz, base, height, int(tone[i])))
    if small:
        log(f"far: {small} masses under 20 m² omitted")
    out = {}
    for (cx, cz), r in sorted(rows.items(), key=lambda kv: kv[0][::-1]):
        r.sort()
        table, start = [], 0
        for iz, ix in sorted({x[:2] for x in r}):
            n = sum(1 for x in r if x[:2] == (iz, ix))
            table += [ix, iz, start, n]
            start += n
        out[cx, cz] = {"v": 1, "cx": cx, "cz": cz, "tiles": table, "n": [x[5] for x in r],
                       "xz": [v for x in r for v in x[6]], "base": [x[7] for x in r], "height": [x[8] for x in r],
                       "tone": [x[9] for x in r], "area": [-x[2] for x in r]}
    return out


def _outline(g):
    """Far outline on the metre grid. Where rounding breaks a small one: its smallest
    rectangle, then its bounding box, at least 1 m wide."""
    x0, z0, x1, z1 = g.bounds
    a, b = q1(x0), q1(z0)
    box = shapely.box(a, b, max(q1(x1), a + 1), max(q1(z1), b + 1))
    for c in (g, shapely.minimum_rotated_rectangle(g), box):
        if c.geom_type != "Polygon":
            continue
        r = encode.canonical_ring(q1(shapely.get_coordinates(c)[:-1]))
        if r is not None and shapely.Polygon(r).is_valid:
            return r
    raise AssembleError("far: outline cannot be stored")
