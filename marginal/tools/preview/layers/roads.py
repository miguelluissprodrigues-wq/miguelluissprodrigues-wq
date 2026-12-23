"""Road network by class: one-way arrows, roundabouts, decks and separation sites.

Options (--opt): `ids` = edge ids; `width` = colour by narrowing; `nodes`; `names`.
"""
import numpy as np
import shapely

from common import geom

ORDER = 40
COLOR = {
    "motorway": "#C2476A", "motorwayLink": "#DB7F99", "primary": "#E3683C", "secondary": "#EFA13A",
    "tertiary": "#E8D34A", "unclassified": "#FFFFFF", "residential": "#FFFFFF", "livingStreet": "#CDE8F2",
    "service": "#D7D7DB", "driveway": "#C4C4CC", "parkingAisle": "#BFD0E8", "alley": "#C9B8DE", "circuit": "#30323A",
}
CASE = {"over": "#0B6E4F", "over_walk": "#48A985", "footbridge": "#2E6BD6", "underpass": "#7A4FD0", "at_grade": "#E01E1E"}
_BACK = ("driveway", "parkingAisle", "alley", "service", "livingStreet", "residential", "unclassified", "tertiary",
         "secondary", "primary", "motorwayLink", "motorway", "circuit")


def draw(cv, src):
    e = src.table("roads", "edges.parquet")
    order = [i for i in cv.visible(e["geom"], 20)]
    order.sort(key=lambda i: (e["deck"][i] >= 0, _BACK.index(e["cls"][i])))
    if cv.mpp > 3:                                  # overview: important roads only get weight
        order = [i for i in order if _BACK.index(e["cls"][i]) >= 4]
    lines, width = e["geom"][order], e["width"][order]
    color = [COLOR[e["cls"][i]] for i in order]
    if "width" in src.options:
        color = ["#E01E1E" if e["width"][i] < 2.81 else "#F2A03D" if e["width"][i] < e["class_width"][i] - 0.01 else "#FFFFFF"
                 for i in order]
    thin = [2.4 if _BACK.index(e["cls"][i]) >= 8 else 1.4 if _BACK.index(e["cls"][i]) == 7 else 1.0 for i in order]
    if cv.mpp < 3:
        cv.lines(lines, "#54504C", width + 3 * cv.mpp, 2.6)
    for g, c, w, m in zip(lines, color, width, thin):
        cv.lines([g], c, float(w), m)
    rings = src.table("roads", "roundabouts.parquet")
    if cv.mpp > 3:
        cv.points(np.column_stack([rings["x"], rings["z"]]), "#17A2A2", 3.0, None)
        return

    ring = [i for i in order if e["ring"][i] >= 0]
    cv.lines(e["geom"][ring], "#17A2A2", 0, 2.0)
    decks = src.table("roads", "decks.parquet")
    for g, w in zip(decks["geom"], decks["width"]):
        cv.lines([shapely.offset_curve(g, w / 2 + 0.4), shapely.offset_curve(g, -w / 2 - 0.4)], "#101010", 0, 2.4)
    if cv.mpp <= 0.8:
        xz, d = [], []
        for i in order:
            if e["lanes_b"][i] == 0 and e["length"][i] > 6:
                c = np.asarray(e["geom"][i].coords)
                step = max(12, 90 * cv.mpp)
                for s in np.arange(min(step, e["length"][i]) / 2, e["length"][i], step):
                    xz.append(geom.point_at(c, s))
                    d.append(geom.direction_at(c, s))
        if xz:
            cv.arrows(xz, d, "#2B2B2B", min(9, 2.2 / cv.mpp))
    sep = src.table("roads", "separation.parquet")
    cv.points(np.column_stack([sep["x"], sep["z"]]), [CASE[c] for c in sep["case"]], 4 if cv.mpp <= 1 else 3)
    for name, c in (("garages", "#8A5A2B"), ("passages", "#D81B9A")):
        t = src.table("roads", f"{name}.parquet")
        cv.lines(t["geom"], c, 0, 2.5) if len(t["geom"]) else None
    n = src.table("roads", "nodes.parquet")
    dead = [i for i, f in enumerate(n["flags"]) if "garage" in f]
    cv.points(np.column_stack([n["x"], n["z"]])[dead], "#8A5A2B", 4)
    if "nodes" in src.options:
        cv.points(np.column_stack([n["x"], n["z"]]), "#FFFFFF", 2.5)
    if "ids" in src.options:
        cv.text([(*e["geom"][i].interpolate(0.5, normalized=True).coords[0], i) for i in order if e["length"][i] / cv.mpp > 30], size=10)
    if "names" in src.options:
        done, items = set(), []
        for i in sorted(order, key=lambda i: -e["length"][i]):
            if e["name"][i] and e["name"][i] not in done and e["length"][i] / cv.mpp > 60:
                done.add(e["name"][i])
                items.append((*e["geom"][i].interpolate(0.5, normalized=True).coords[0], e["name"][i]))
        cv.text(items, size=11, color="#3A2A1A")
