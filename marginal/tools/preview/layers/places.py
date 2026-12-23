"""Anchors with structures, landmarks, facilities and zones.

Options: `zones` colours the zones; `landmarks`, `facilities`, `anchors` show only the named ones (all but zones
by default); `near` tints the ground within 15 m of a building (no venue there); `hints` marks the authored hints.
"""
import colorsys
import math

import numpy as np
import shapely

from common import records

ORDER = 80
_COLOR = {"venue": "#D81B60", "meet": "#1565C0", "spawn": "#2E7D32", "respawn": "#EF6C00", "activity": "#6A1B9A"}


def draw(cv, src):
    o = src.options
    everything = not {"zones", "landmarks", "facilities", "anchors"} & o
    rec = lambda n: records.read(src.stage("places"), n)
    if "near" in o:
        g = src.table("buildings", "footprints.parquet")["geom"]
        cv.polygons([shapely.union_all(shapely.buffer(g[cv.visible(g, 20)], 15, quad_segs=3))], fill="#FF0000", alpha=0.18)
    if "zones" in o:
        z = rec("zones")
        rank = {"county": 0, "locality": 1, "district": 2, "neighbourhood": 3, "quarter": 4}
        big = [i for i in range(len(z["name"])) if z["geom"][i] is not None]
        for i in sorted(big, key=lambda i: (rank[z["kind"][i]] > 0, -z["geom"][i].area)):
            c = colorsys.hsv_to_rgb(sum(map(ord, z["name"][i])) * 0.618 % 1, 0.25 if rank[z["kind"][i]] == 0 else 0.55, 0.95)
            cv.polygons([z["geom"][i]], fill=tuple(int(v * 255) for v in c), outline="#444444", alpha=0.25 if rank[z["kind"][i]] == 0 else 0.6)
        cv.text([(z["x"][i], z["z"][i], z["name"][i]) for i in range(len(z["name"])) if z["kind"][i] != "county" and z["geom"][i] is not None], size=10)
        cv.text([(z["x"][i], z["z"][i], z["name"][i]) for i in range(len(z["name"])) if z["geom"][i] is None], size=10, color="#8A1C1C")
    if everything or "facilities" in o:
        f = rec("facilities")
        kinds = sorted(set(f["kind"]))
        for n, k in enumerate(kinds):
            c = tuple(int(v * 255) for v in colorsys.hsv_to_rgb(n / len(kinds), 0.85, 0.85))
            m = f["kind"] == k
            cv.points(np.column_stack([f["x"], f["z"]])[m], c, 3 if k != "busStop" else 2)
        if cv.mpp <= 0.5:
            cv.text([(x, z, k) for k, x, z in zip(f["kind"], f["x"], f["z"]) if k != "busStop"], size=9, color="#404040", offset=(0, 9))
    if everything or "landmarks" in o:
        t = rec("landmarks")
        cv.points(np.column_stack([t["x"], t["z"]]), "#FFD600", 5)
        cv.text([(x, z, n or i) for i, n, x, z in zip(t["id"], t["name"], t["x"], t["z"])], size=11, color="#5D4300", offset=(0, -11))
    if everything or "anchors" in o:
        p, b, w, q = src.table("places", "plots.parquet"), rec("bld"), rec("barriers"), rec("props")
        cv.polygons(p["geom"], fill="#F8BBD0", outline="#D81B60", alpha=0.35)
        cv.polygons(b["geom"], fill="#D81B60", outline="#5A0A28", alpha=0.7)
        cv.lines(w["geom"], "#5A0A28", 0.3, 2)
        a = rec("anchors")
        at = np.column_stack([a["x"], a["z"]])
        boats = q["type"] == "venueBoat"
        cv.points(np.column_stack([q["x"], q["z"]])[~boats], "#5A0A28", 2)
        for x, z, h in zip(q["x"][boats], q["z"][boats], q["heading"][boats]):
            u = np.array([math.sin(math.radians(h)), -math.cos(math.radians(h))])
            s = np.array([-u[1], u[0]])
            c = np.array([x, z])
            cv.polygons([shapely.Polygon([c + s * 2 + u * 6, c - s * 2 + u * 6, c - s * 2 - u * 6, c + s * 2 - u * 6])], fill="#D81B60")
        kind = [i.split(".")[0] for i in a["id"]]
        if cv.mpp <= 0.6:
            cv.polygons([shapely.Point(v).buffer(2) for v in at], fill=[_COLOR[k] for k in kind], alpha=0.5)
        cv.points(at, [_COLOR[k] for k in kind], 3 if cv.mpp > 0.6 else 2)
        h = np.radians(a["heading"])
        cv.arrows(at + np.column_stack([np.sin(h), -np.cos(h)]) * max(2.5, 8 * cv.mpp), np.column_stack([np.sin(h), -np.cos(h)]), [_COLOR[k] for k in kind], 9)
        cv.text([(x, z, i) for i, (x, z) in zip(a["id"], at)], size=11, color="#102040", offset=(0, 15))
