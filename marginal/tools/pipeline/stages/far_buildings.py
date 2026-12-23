"""One simplified prism per building mass for the skyline. Hands over `far`. Outputs: far_buildings.md."""
import json

import numpy as np
import shapely

from common import classes, records, table, world
from common.stage import check

NAME = "far_buildings"
DEPS = ["buildings", "buildings_heights"]
OPTIONAL = []
OVERRIDES = []

MIN_AREA = 20.0            # m2 (constants.farMinArea)
MAX_VERTS = 8
CLOSE = 2.0                # m: notches and gaps narrower than twice this are filled first
PITCHED = {"hip": 0.5, "gable": 0.5, "pyramid": 0.5, "shed": 1.0}   # rise = tan(pitch) x width x this


def simplify(g):
    """Outline of at most MAX_VERTS vertices with about the same shape and area; None if the shape breaks."""
    c = np.asarray(g.simplify(0.6).exterior.coords)[:-1]
    keep = list(range(len(c)))
    while len(keep) > 3:
        p = c[keep]
        a, b = np.roll(p, 1, axis=0), np.roll(p, -1, axis=0)
        tri = np.abs((b[:, 0] - a[:, 0]) * (p[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (p[:, 0] - a[:, 0])) / 2
        for k in np.argsort(tri, kind="stable"):                    # Visvalingam: the least triangle goes first
            if len(keep) <= MAX_VERTS and tri[k] > max(2.0, 0.01 * g.area):
                return shapely.Polygon(p)
            rest = keep[:k] + keep[k + 1:]
            if shapely.is_valid(shapely.Polygon(c[rest])):
                keep = rest
                break
        else:
            return None
    return shapely.Polygon(c[keep])


def outline(g):
    """Best outline of a mass on the 1 m grid of the file, and its overlap (IoU) with the mass."""
    solid = shapely.Polygon(g.exterior)
    closed = solid.buffer(CLOSE, join_style="mitre").buffer(-CLOSE, join_style="mitre")
    if closed.geom_type != "Polygon" or closed.is_empty:
        closed = solid
    box = shapely.oriented_envelope(solid)
    best, score = None, -1.0
    for cand in (simplify(shapely.Polygon(closed.exterior)), simplify(solid), box, simplify(shapely.convex_hull(solid))):
        if cand is None:
            continue
        r = shapely.Polygon(np.floor(np.asarray(cand.exterior.coords) + 0.5))
        if not r.is_valid or r.area < 4:
            continue
        s = shapely.intersection(r, solid).area / shapely.union(r, solid).area
        if s > score + 0.02:
            best, score = cand, s
    return (box, 0.0) if best is None else (best, score)


def run(ctx):
    m = table.load(ctx.dep("buildings") / "masses.parquet")
    g = table.load(ctx.dep("buildings_heights") / "ground.parquet")
    f = table.load(ctx.dep("buildings") / "footprints.parquet", ["area", "flags", "mass"])
    check(np.array_equal(f["mass"], g["mass"]), "buildings_heights belongs to another run of buildings")
    n = len(m["key"])
    body = np.array(["annex" not in v.split() for v in f["flags"]], bool)
    low = np.full(n, np.inf)
    np.minimum.at(low, g["mass"], g["low"])
    w = f["area"] * body
    eave = np.bincount(g["mass"], weights=g["eave"] * w, minlength=n) / np.maximum(np.bincount(g["mass"], weights=w, minlength=n), 1e-9)
    pitch = {e["name"]: np.tan(np.radians(e["pitch"])) for e in classes.table()["roofType"]}
    rise = np.array([pitch[r] * p * PITCHED.get(r, 0) for r, p in zip(m["roof"], m["pitch"])])
    top = eave + np.minimum(rise, 8) / 2
    # a canopy is a slab on posts: a solid prism would block the road under it
    use = np.flatnonzero((m["area"] >= MIN_AREA) & (m["kind"] != "canopy"))
    with ctx.timer("outlines"):
        shape, iou = zip(*(outline(p) for p in m["geom"][use]))
    iou = np.array(iou)
    base = np.floor(low[use])
    records.write(ctx, "far", {"mass": m["key"][use], "geom": list(shape), "base": base,
                               "height": np.clip(top[use] - base, 2, 255), "tone": m["palette"][use], "area": m["area"][use]})
    nv = shapely.get_num_coordinates(np.array(shape, dtype=object)) - 1
    check(nv.max() <= MAX_VERTS, "outline with too many vertices")
    area = m["area"][use]
    tiers = {t: int((area >= a).sum()) for t, a in (("ultra_20", 20), ("high_40", 40), ("medium_80", 80), ("low_250", 250))}
    tri = {t: int((3 * nv[area >= a] - 2).sum()) for t, a in (("ultra_20", 20), ("high_40", 40), ("medium_80", 80))}
    near, where = busiest(m["x"][use][area >= 250], m["z"][use][area >= 250], 3000.0)
    stats = {"outlines": len(use), "left_out_small": int((m["area"] < MIN_AREA).sum()),
             "left_out_canopies": int(((m["area"] >= MIN_AREA) & (m["kind"] == "canopy")).sum()),
             "masses_at_or_above": tiers, "prism_triangles": tri,
             "low_tier_within_3km": {"most": near, "at": where, "triangles": near * 10},
             "vertices_mean": round(float(nv.mean()), 2),
             "iou": {p: round(float(np.percentile(iou, q)), 3) for p, q in (("p1", 1), ("p10", 10), ("p50", 50))}}
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1) + "\n", encoding="utf-8")
    ctx.log(json.dumps(stats))


def busiest(x, z, radius):
    """Most points within `radius` of any place of the world (100 m grid of centres)."""
    cx, cz = np.arange(world.X_MIN, world.X_MAX + 1, 100.0), np.arange(world.Z_MIN, world.Z_MAX + 1, 100.0)
    best, at = 0, None
    for a in cx:
        near = np.abs(x - a) <= radius
        dx, zz = (x[near] - a) ** 2, z[near]
        c = ((zz[None, :] - cz[:, None]) ** 2 + dx[None, :] <= radius * radius).sum(axis=1)
        if len(c) and c.max() > best:
            best, at = int(c.max()), [float(a), float(cz[c.argmax()])]
    return best, at
