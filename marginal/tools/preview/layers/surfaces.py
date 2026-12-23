"""Ground surfaces of stages `surfaces`, `rail` and `streets` in painter's order, cover raster beneath.

Options (--opt): `nostreets`; `cover` = only the cover raster; `buildings` = footprints on top; `kerbs`.
"""
import sys
import pathlib

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "pipeline"))
from common import classes, raster, records  # noqa: E402

ORDER = 10
_order = {e["name"]: (e["layer"], e["id"]) for e in classes.table()["surface"]}


def draw(cv, src):
    rgb = np.array([[int(e["color"][k:k + 2], 16) for k in (1, 3, 5)] for e in classes.table()["surface"]], np.uint8)
    if src.has("cover"):
        xs, zs = cv.pixel_centres()
        cov = src.array("cover", "cover.npy")
        cv.raster(rgb[raster.nearest(cov, xs[None, :], zs[:, None])])
        if "cover" in src.options:
            return
    stages = [s for s in ("surfaces", "rail", "streets") if src.has(s) and not (s == "streets" and "nostreets" in src.options)]
    todo = []
    for s in stages:
        t = records.read(src.stage(s), "surf") if s == "rail" else src.table(s, "areas.parquet")
        for i in cv.visible(t["geom"], 5):
            todo.append((_order[t["cls"][i]], t["geom"][i], src.color("surface", t["cls"][i])))
    todo.sort(key=lambda r: r[0])
    for _, g, color in todo:
        cv.polygons([g], fill=color)
    if "kerbs" in src.options and src.has("streets"):
        k = src.table("streets", "kerbs.parquet")
        cv.lines(k["geom"], "#FFFFFF", 0.15, 1.0)
    if "buildings" in src.options and src.has("buildings"):
        t = src.table("buildings", "footprints.parquet")
        v = cv.visible(t["geom"], 5)
        cv.polygons(t["geom"][v], fill="#C77F5E", outline="#8A5038")
