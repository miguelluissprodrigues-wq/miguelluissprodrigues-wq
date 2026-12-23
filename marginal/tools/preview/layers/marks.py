"""Road markings of stage `marks`, built from the edge regions as the game does."""
import pathlib
import sys

import numpy as np
import shapely

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "pipeline"))
from common import classes, geom, records  # noqa: E402

ORDER = 45
_T = {m["name"]: m for m in classes.table()["markType"]}


def _p(c, cum, s, o):
    q, d = geom.point_at(c, s, cum), geom.direction_at(c, s, cum)
    return q + o * np.array([-d[1], d[0]])


def draw(cv, src):
    if cv.mpp > 1:
        return
    m = records.read(src.stage("marks"), "marks")
    e = src.table("roads", "edges.parquet")
    index = {k: i for i, k in enumerate(e["key"])}
    see = set(cv.visible(e["geom"], 5).tolist())
    for k in range(len(m["edge"])):
        i = index[m["edge"][k]]
        if i not in see:
            continue
        t, c = _T[m["type"][k]], np.asarray(e["geom"][i].coords)
        cum = geom.cumlen(c)
        s0, s1, o0, o1, d = (float(m[x][k]) for x in ("s0", "s1", "o0", "o1", "dir"))
        s1 = min(s1, cum[-1])
        if t["shape"] == "line":
            spans = [(s0, s1)]
            if t["dash"]:
                p = t["dash"] + t["gap"]
                spans = [(max(s0, q * p), min(s1, q * p + t["dash"])) for q in range(int(s0 // p), int(s1 // p) + 1)]
            for a, b in spans:
                if b - a < 0.05:
                    continue
                part = shapely.LineString(geom.substring(c, a, b, cum))
                for off in ((o0 - 0.12, o0 + 0.12) if t["double"] else (o0,)):
                    q = part.parallel_offset(off, "left") if abs(off) > 1e-6 else part       # shapely's left is right in (x, z)
                    if not q.is_empty:
                        cv.lines([q], t["color"], t["width"], 1.0)
        elif t["shape"] == "band":
            cells = [(o0, o1)]
            if t["dash"]:
                cells = [(o, min(o + t["dash"], o1)) for o in np.arange(o0, o1, t["dash"] + t["gap"])]
            for a, b in cells:
                ring = [_p(c, cum, s, o) for s, o in ((s0, a), (s1, a), (s1, b), (s0, b))]
                cv.polygons([shapely.Polygon(ring)], fill=None if m["type"][k] == "busBox" else t["color"], outline=t["color"])
        else:
            f = geom.direction_at(c, s0, cum) * (1 if d == 0 else -1)
            q, r = _p(c, cum, s0, o0), np.array([-f[1], f[0]])
            cv.lines([shapely.LineString([q - 2.5 * f, q + 1.2 * f])], t["color"], 0.2, 1.0)
            name = m["type"][k]
            for on, v in (("Straight" in name, f), ("Right" in name, r), ("Left" in name, -r)):
                if on:
                    n = np.array([-v[1], v[0]])
                    tip = q + 1.2 * f + 1.3 * v
                    cv.polygons([shapely.Polygon([tip, tip - 1.3 * v + 0.5 * n, tip - 1.3 * v - 0.5 * n])], fill=t["color"])
