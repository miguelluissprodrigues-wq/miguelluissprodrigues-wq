"""Decks with their end states and heights; terrain change by grading.

Options (--opt): `change` = colour the height change (blue cut, red fill); `heights` = road heights every 40 m.
"""
import numpy as np
import shapely

from common import geom, raster

ORDER = 45
_KIND = {"road": "#3D4148", "rail": "#6B5B4A", "foot": "#4F7FD0", "pier": "#C99A5B"}
_END = {"abutment": "#E8D44D", "stairs": "#FF7A1A", "free": "#30C0C0"}


def draw(cv, src):
    if "change" in src.options:
        diff = src.array("grade", "height.npy") - src.array("terrain_base", "height.npy")
        x, z = np.meshgrid(*cv.pixel_centres())
        v = np.clip(raster.height_at(diff, x, z) / 5.0, -1, 1)
        rgb = np.full((*v.shape, 3), 255.0)
        rgb[..., 1] -= 215 * np.abs(v)
        rgb[..., 2] -= 215 * np.maximum(v, 0)
        rgb[..., 0] -= 215 * np.maximum(-v, 0)
        cv.raster(rgb.astype(np.uint8), alpha=0.75)
    d = src.table("grade", "decks.parquet")
    k = cv.visible(d["geom"], 10)
    if not len(k):
        return
    shapes = np.array([shapely.buffer(d["geom"][i], d["width"][i] / 2, cap_style="flat") for i in k], dtype=object)
    cv.polygons(shapes, fill=[_KIND[d["kind"][i]] for i in k], outline="#000000")
    if cv.mpp > 1:
        return
    for i in k:
        c = shapely.get_coordinates(d["geom"][i])
        for state, p, y in ((d["end_a"][i], c[0], d["y"][i][0]), (d["end_b"][i], c[-1], d["y"][i][-1])):
            if state in _END:
                cv.points([p], _END[state], 4)
            if d["kind"][i] != "pier" and cv.mpp <= 0.5:
                cv.text([(p[0], p[1], f"{y:.1f}")], size=11)
    if "heights" in src.options:
        h = src.array("grade", "height.npy")
        e = src.table("roads", "edges.parquet")
        items = []
        for i in cv.visible(e["geom"], 0):
            if e["deck"][i] < 0 and e["length"][i] > 15:
                p = geom.point_at(np.asarray(e["geom"][i].coords), np.arange(min(20, e["length"][i] / 2), e["length"][i], 40.0))
                items += [(*q, f"{y:.1f}") for q, y in zip(p, raster.height_at(h, p[:, 0], p[:, 1]))]
        cv.text(items, size=10, color="#7A1010")
