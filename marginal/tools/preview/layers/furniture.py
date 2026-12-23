"""Parked-car slots, barriers, props and trees (stages parking, barriers, props, trees).

Options (--opt): `notrees`, `noprops`, `nobarriers`, `noparking`; `walks` = walking lines;
`labels` = prop types as text; `solid` = colliders at true size only.
"""
import numpy as np
import shapely

from common import classes, records

ORDER = 60
_SLOT = {"kerb": "#3D6FB6", "bay": "#7FB2E5", "taxi": "#F2D21B", "private": "#B07CC6", "moto": "#2CB5A0"}
_BAR = {"wall": "#5A2D0C", "retainingWall": "#000000", "fence": "#D2691E", "hedge": "#1F7A1F", "guardRail": "#8A2BE2",
        "gardenWall": "#A0522D"}
_PROP = {"lamp": "#FFD400", "lampDouble": "#FF9D00", "signal": "#FF0000", "signalPed": "#FF69B4", "signStop": "#B00020",
         "signGiveWay": "#FF5A36", "signCrossing": "#1565FF", "busStopPole": "#00C2FF", "busShelter": "#00A0C8",
         "powerPole": "#4B3621", "recycling": "#00A651", "hydrant": "#E00000", "viewpoint": "#8E24AA", "bin": "#2E7D32",
         "bench": "#6D4C41", "bollard": "#111111", "table": "#FFFFFF", "boat": "#FFFFFF", "venueBoat": "#FFE0B2"}
_TREE = {"umbrellaPine": "#2E6B2E", "maritimePine": "#1F5130", "datePalm": "#C0A000", "fanPalm": "#E0B010", "plane": "#7DBB42",
         "jacaranda": "#8E6BC8", "olive": "#8A9A5B", "cypress": "#0B3D20", "eucalyptus": "#5F9EA0", "oak": "#556B2F",
         "citrus": "#FFA500", "araucaria": "#004D40", "tamarisk": "#C48793", "bougainvillea": "#D5006D"}


def _boxes(x, z, h, ahead, across):
    h = np.radians(h)
    f = np.stack([np.sin(h), -np.cos(h)], -1) * np.asarray(ahead)[:, None]
    r = np.stack([np.cos(h), np.sin(h)], -1) * np.asarray(across)[:, None]
    c = np.column_stack([x, z])
    return shapely.polygons(np.stack([c + f + r, c + f - r, c - f - r, c - f + r, c + f + r], axis=1))


def _table(src, stage, section):
    return records.read(src.stage(stage), section) if src.has(stage) and records.has(src.stage(stage), section) else None


def _window(cv, x, z, m=6):
    x0, z0, x1, z1 = cv.window.bounds
    return np.flatnonzero((x > x0 - m) & (x < x1 + m) & (z > z0 - m) & (z < z1 + m))


def draw(cv, src):
    opt = src.options
    if "walks" in opt:
        t = _table(src, "graph_paths", "path_edges")
        if t is not None:
            cv.lines(t["geom"][cv.visible(t["geom"], 2)], "#4060FF", 0.1, 1)
    if "noparking" not in opt and src.has("parking"):
        s = _table(src, "parking", "surf")
        k = cv.visible(s["geom"], 2)
        if len(k):
            cv.polygons(s["geom"][k], fill=[src.color("surface", c) for c in s["cls"][k]])
        t = src.table("parking", "slots.parquet")
        k = cv.visible(t["geom"], 2)
        if len(k):
            cv.polygons(t["geom"][k], fill=[_SLOT[v] for v in t["kind"][k]], outline="#FFFFFF" if cv.mpp < 0.3 else None)
            if cv.mpp <= 0.15:
                c = shapely.get_coordinates(shapely.centroid(t["geom"][k]))
                h = np.radians(t["heading"][k])
                cv.arrows(c, np.column_stack([np.sin(h), -np.cos(h)]), "#FFFFFF", 7)
    t = _table(src, "barriers", "barriers") if "nobarriers" not in opt else None
    if t is not None:
        k = cv.visible(t["geom"], 2)
        thick = np.array([classes.entry("barrierType", v)["thickness"] for v in t["type"][k]])
        if len(k):
            cv.lines(t["geom"][k], [_BAR[v] for v in t["type"][k]], thick, 1.2)
    t = _table(src, "trees", "trees") if "notrees" not in opt else None
    if t is not None:
        k = _window(cv, t["x"], t["z"])
        if len(k):
            sp = t["species"][k]
            crown = np.array([classes.entry("treeSpecies", v)["crownR"] for v in sp]) * t["scale"][k]
            p = shapely.points(np.column_stack([t["x"], t["z"]])[k])
            if "solid" not in opt:
                cv.polygons(shapely.buffer(p, crown, quad_segs=4), fill=[_TREE[v] for v in sp], alpha=0.45)
            if cv.mpp < 0.5:
                trunk = np.array([classes.entry("treeSpecies", v)["trunkR"] for v in sp]) * t["scale"][k]
                cv.polygons(shapely.buffer(p, np.maximum(trunk, cv.mpp)), fill="#3B2200")
    t = _table(src, "props", "props") if "noprops" not in opt else None
    if t is not None and cv.mpp < 1.5:
        k = _window(cv, t["x"], t["z"])
        x, z, h, ty = t["x"][k], t["z"][k], np.asarray(t["heading"][k], float), t["type"][k]
        ent = [classes.entry("propType", v) for v in ty]
        box = np.array([e["shape"] == "box" for e in ent]) if len(k) else np.zeros(0, bool)
        boat = ty == "boat"
        if box.any():
            cv.polygons(_boxes(x[box], z[box], h[box], [e["hz"] for e, b in zip(ent, box) if b],
                               [e["hx"] for e, b in zip(ent, box) if b]), fill=[_PROP[v] for v in ty[box]], outline="#000000")
        if boat.any():
            cv.polygons(_boxes(x[boat], z[boat], h[boat], np.full(boat.sum(), 4.0), np.full(boat.sum(), 1.35)),
                        fill="#FFFFFF", outline="#335577")
        pt = ~box & ~boat
        if pt.any():
            c = np.column_stack([x, z])
            v = np.column_stack([np.sin(np.radians(h)), -np.cos(np.radians(h))])
            if cv.mpp < 0.3:
                arm = np.where(np.isin(ty, ("lamp", "lampDouble")), 1.6, 0.9)
                has = pt & ~np.isin(ty, ("bin", "bollard", "hydrant"))
                if has.any():
                    cv.lines(shapely.linestrings(np.stack([c[has], c[has] + v[has] * arm[has, None]], 1)),
                             [_PROP[q] for q in ty[has]], 0.12, 2)
            cv.points(c[pt], [_PROP[q] for q in ty[pt]], 3 if cv.mpp < 0.3 else 1.5)
        if "labels" in opt and cv.mpp < 0.3:
            cv.text([(a, b, q) for a, b, q in zip(x, z, ty) if q != "lamp"])
