"""Street surfaces by class, pavements, kerb lines, islands.

Options (--opt): `junctions` = junction areas; `kerbwidth` = kerbs coloured by pavement width; `nokerbs`.
"""
import numpy as np

ORDER = 30
_WIDTH = {0.8: "#D62728", 1.1: "#FF7F0E", 1.4: "#C9B400", 1.7: "#2CA02C", 2.0: "#1F5FBF"}


def draw(cv, src):
    t = src.table("streets", "areas.parquet")
    order = {"dirt": 0, "gravel": 1, "parking": 2, "pavement": 3, "asphalt": 4, "cobble": 5, "track": 6}
    pick = sorted(cv.visible(t["geom"], 5), key=lambda i: (order[t["cls"][i]], i))
    for cls in order:
        k = [i for i in pick if t["cls"][i] == cls]
        if k:
            cv.polygons(t["geom"][k], fill=src.color("surface", cls))
    if cv.mpp > 1.5:
        return
    isl = src.table("streets", "islands.parquet")
    for kind, color in (("roundabout", "#8FBF6A"), ("median", "#B7C98F")):
        k = [i for i in cv.visible(isl["geom"], 5) if isl["kind"][i] == kind]
        if k:
            cv.polygons(isl["geom"][k], fill=color, alpha=0.55)
    if "junctions" in src.options:
        j = src.table("streets", "junctions.parquet")
        k = cv.visible(j["geom"], 5)
        cv.polygons(j["geom"][k], fill="#E0218A", alpha=0.35)
    if "nokerbs" not in src.options:
        k = src.table("streets", "kerbs.parquet")
        v = cv.visible(k["geom"], 5)
        color = [_WIDTH[round(float(k["width"][i]), 1)] for i in v] if "kerbwidth" in src.options else "#FFFFFF"
        cv.lines(np.asarray(k["geom"])[v], color, 0.15, 1.6 if "kerbwidth" in src.options else 1.0)
