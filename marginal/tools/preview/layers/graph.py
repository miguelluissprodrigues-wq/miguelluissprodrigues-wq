"""Road graph: control at every edge end, signs, signals, crossings, bus stops, forbidden turns.

Colours at edge ends: green free, yellow yieldRight, orange giveWay, red stop, black ring entry, blue signal,
grey end. White bars: crossings (dashed blue = synthetic, red frame = pedestrian signal). Options: `quiet` hides
free and yieldRight.
"""
import numpy as np
import shapely

from common import geom

ORDER = 45
COLOR = {"free": "#35A853", "yieldRight": "#F2D21B", "giveWay": "#F08A1C", "stop": "#D81E1E", "roundabout": "#111111",
         "signal": "#2458E0", "end": "#9A9A9A"}


def draw(cv, src):
    e = src.table("roads", "edges.parquet")
    xy = np.column_stack
    if cv.mpp > 3:
        n = src.table("graph_roads", "signal_junctions.parquet")
        c = src.table("graph_roads", "crossings.parquet")
        m = np.array(["marked" in f for f in c["flags"]])
        cv.points(xy([c["x"], c["z"]])[m], "#7A4FD0", 1.6, None)
        k = src.table("graph_roads", "controls.parquet")
        cv.points(xy([k["x"], k["z"]]), [COLOR[v] for v in k["kind"]], 1.8, None)
        s = np.array([v == "crossing" for v in c["signal"]])
        cv.points(xy([c["x"], c["z"]])[s], "#19B5FE", 4)
        cv.points(xy([n["x"], n["z"]]), COLOR["signal"], 5)
        return
    ctl = src.table("graph_roads", "control.parquet")
    pts, col = [], []
    for i in cv.visible(e["geom"], 5):
        c = np.asarray(e["geom"][i].coords)
        L, h = e["length"][i], e["width"][i] / 4
        for d, v in ((0, ctl["f"][i]), (1, ctl["r"][i])):
            if v == "noEntry" or ("quiet" in src.options and v in ("free", "yieldRight")):
                continue
            back = min(6.0, L * 0.4)
            s = L - back if d == 0 else back
            t = geom.direction_at(c, s) * (1 if d == 0 else -1)
            side = 0 if e["lanes_b"][i] == 0 else h
            pts.append(geom.point_at(c, s) + side * np.array([-t[1], t[0]]))
            col.append(COLOR[v])
    if pts:
        cv.points(pts, col, max(2.5, 0.9 / cv.mpp))
    c = src.table("graph_roads", "crossings.parquet")
    for i in np.flatnonzero((c["x"] > cv.bounds[0]) & (c["x"] < cv.bounds[2]) & (c["z"] > cv.bounds[1]) & (c["z"] < cv.bounds[3])):
        k = c["edge"][i]
        t = geom.direction_at(np.asarray(e["geom"][k].coords), c["s"][i])
        n = np.array([-t[1], t[0]]) * e["width"][k] / 2
        p = np.array([c["x"][i], c["z"][i]])
        line = shapely.LineString([p - n, p + n])
        if c["signal"][i] == "crossing":
            cv.lines([line], "#D81E1E", 5.0)
        cv.lines([line], "#6FA8FF" if "synthetic" in c["flags"][i] else "#FFFFFF" if "marked" in c["flags"][i] else "#C8B090", 3.0, 2)
    k = src.table("graph_roads", "controls.parquet")
    for i in np.flatnonzero((k["x"] > cv.bounds[0]) & (k["x"] < cv.bounds[2]) & (k["z"] > cv.bounds[1]) & (k["z"] < cv.bounds[3])):
        j, d = k["edge"][i], k["dir"][i]
        t = geom.direction_at(np.asarray(e["geom"][j].coords), k["s"][i]) * (1 if d == 0 else -1)
        r = np.array([-t[1], t[0]]) * e["width"][j] / 2
        p = np.array([k["x"][i], k["z"][i]])
        cv.lines([shapely.LineString([p if e["lanes_b"][j] else p - r, p + r])], COLOR[k["kind"][i]], 0.7, 2)
    n = src.table("graph_roads", "signal_junctions.parquet")
    cv.points(xy([n["x"], n["z"]]), COLOR["signal"], 7)
    b = src.table("graph_roads", "records/road_bus_stops.parquet")
    index = {v: i for i, v in enumerate(e["key"])}
    at, inside = [], []
    for key, s, f in zip(b["edge"], b["s"], b["flags"]):
        j = index[key]
        c = np.asarray(e["geom"][j].coords)
        t = geom.direction_at(c, s) * (-1 if "left" in (f or "") else 1)
        at.append(geom.point_at(c, s) + np.array([-t[1], t[0]]) * (e["width"][j] / 2 + 1))
        inside.append("shelter" in (f or ""))
    cv.points(at, ["#0AA06E" if s else "#9BE3C6" for s in inside], 5)
