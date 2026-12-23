"""chart.json: from the chart_* sections where a stage wrote them, else derived."""
import contourpy
import numpy as np
import scipy.ndimage as ndi
import shapely

from common import encode, raster, table
from common.encode import q10

from . import geometry
from .spec import MIN_PIECE, SIMPLIFY_MAP

DEPTHS = (-2, -5, -10)
SHORE = 40.0          # m: sand and dune this near the sea are a beach
MIN_ISLET = 25.0      # m²
MIN_BEACH = 100.0     # m²
MIN_CONTOUR = 20.0    # m


def _rings(geoms, rect, min_area):
    if not len(geoms):
        return [], []
    parts, _ = geometry.explode(shapely.intersection(geometry.simplify(geoms, SIMPLIFY_MAP), rect))
    polys = [p for ps in geometry.round_polygons(parts[shapely.area(parts) >= min_area]) for p in ps]
    polys.sort(key=lambda p: (encode.area2(p[0]), p[0][0, 1], p[0][0, 0], len(p[0]), p[0].tolist()))   # area2 < 0
    return encode.encode_rings(polys)


def chart_json(inp, spec, hf, stages):
    g = hf.grid
    xs, zs = g.xs(), g.zs()
    rect = shapely.box(spec.x_min, spec.z_min, spec.x_max, spec.z_max)
    gen = contourpy.contour_generator(xs, zs, hf.h, name="serial", line_type="Separate", fill_type="OuterOffset")

    if "chart_land" in inp.present:
        land = inp["chart_land"]["geom"]
    elif "terrain_base" in stages and (stages["terrain_base"] / "land.parquet").exists():
        land = table.load(stages["terrain_base"] / "land.parquet")["geometry"]          # the exact coast
    else:
        pts, off = gen.filled(0.0, 1e6)
        land = np.array([shapely.Polygon(p[o[0]:o[1]], [p[a:b] for a, b in zip(o[1:-1], o[2:])])
                         for p, o in zip(pts, off)], dtype=object)
        bad = ~shapely.is_valid(land) if len(land) else np.empty(0, bool)
        land[bad] = shapely.make_valid(land[bad], method="structure", keep_collapsed=False)
    ln, lxz = _rings(land, rect, MIN_ISLET)

    if "chart_beach" in inp.present:
        beach = inp["chart_beach"]["geom"]
    else:
        t = inp["surf"]
        beach, _ = geometry.explode(t["geom"][(t["cls"] == "sand") | (t["cls"] == "dune")])
        if len(beach) and hf.sea.any():
            dist = ndi.distance_transform_edt(~hf.sea) * spec.step
            c, i = shapely.get_coordinates(shapely.segmentize(beach, 10.0), return_index=True)
            near = np.zeros(len(beach), bool)
            near[i[raster.nearest(dist, c[:, 0], c[:, 1], g) <= SHORE]] = True
            beach, _ = geometry.explode([shapely.union_all(beach[near])])
        else:
            beach = beach[:0]
    bn, bxz = _rings(beach, rect, MIN_BEACH)

    if "chart_depth" in inp.present:
        t = inp["chart_depth"]
        lines = [(int(v), geom) for v, geom in zip(t["level"], t["geom"])]
    else:
        lines = [(v, shapely.LineString(p)) for v in DEPTHS for p in gen.lines(float(v)) if len(p) > 1]
    rows = []
    for level, geom in lines:
        geom = shapely.intersection(geom, rect)
        for part in shapely.get_parts(shapely.line_merge(geom) if geom.geom_type == "MultiLineString" else geom):
            if part.geom_type != "LineString" or part.length < MIN_CONTOUR:
                continue
            p, _ = encode.drop_repeats(q10(shapely.get_coordinates(part.simplify(SIMPLIFY_MAP))), False)
            if len(p) < 2:
                continue
            whole = geometry.Piece((0, 0, 0), p, np.zeros((len(p), 0)), np.zeros(len(p)), True, True)
            for pc in geometry.split_repeats_of(whole):
                if geometry.cumlen(pc.pts.astype(float))[-1] >= MIN_PIECE:
                    rows.append((-level, int(pc.pts[0, 1]), int(pc.pts[0, 0]), len(pc.pts), pc.pts.tolist()))
    rows.sort()
    dn, dxz = encode.encode_lines([np.array(r[4]) for r in rows])
    return {"v": 1, "land": {"n": ln, "xz": lxz}, "beach": {"n": bn, "xz": bxz},
            "depth": {"level": [-10 * r[0] for r in rows], "n": dn, "xz": dxz}}
