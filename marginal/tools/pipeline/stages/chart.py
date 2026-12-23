"""Map base: land, beaches, depth contours. Outputs: chart.md."""
import contourpy
import numpy as np
import scipy.ndimage as ndi
import shapely

from common import geom, raster, records, table
from common.stage import check

NAME = "chart"
DEPS = ["terrain_base", "surfaces"]
OPTIONAL = ["grade"]
OVERRIDES = []

SHORE, MIN_BEACH = 40.0, 100.0
MIN_ISLET = 25.0
LEVELS = (-2, -5, -10)


def run(ctx):
    tb = ctx.dep("terrain_base")
    land = shapely.make_valid(table.load(tb / "land.parquet")["geometry"])
    land = geom.polygons(land)
    land = land[shapely.area(land) >= MIN_ISLET]
    records.write(ctx, "chart_land", {"geom": land})

    sea = np.load(tb / "sea.npy").astype(bool)
    t = table.load(ctx.dep("surfaces") / "areas.parquet")
    sand = t["geom"][np.isin(t["cls"].astype(str), ("sand", "dune"))]
    whole = shapely.union_all(land)
    dry = geom.polygons([shapely.intersection(shapely.union_all(shapely.buffer(sand, 0.6)), whole)])      # beach and dune meet
    dist = raster.distance_to_mask(sea)
    c, i = shapely.get_coordinates(shapely.segmentize(dry, 10.0), return_index=True)
    near = np.zeros(len(dry), bool)
    near[i[raster.nearest(dist, c[:, 0], c[:, 1]) <= SHORE]] = True
    beach = dry[near & (shapely.area(dry) >= MIN_BEACH)]
    records.write(ctx, "chart_beach", {"geom": beach})

    height = np.load((ctx.dep("grade") if ctx.has("grade") else tb) / "height.npy").astype(np.float64)
    # the corners of a distance field, rounded: a chart shows depth, not the shape of every rock
    smooth = np.where(sea, ndi.gaussian_filter(np.minimum(height, 0.0), 2.0), height)
    g = raster.NODES
    gen = contourpy.contour_generator(g.xs(), g.zs(), smooth, name="serial", line_type="Separate")
    lines, level = [], []
    for v in LEVELS:
        for p in gen.lines(float(v)):
            q = shapely.LineString(p)
            if q.length >= 60:
                lines.append(q)
                level.append(v)
    check(len(set(level)) == len(LEVELS), "a depth contour is missing")
    records.write(ctx, "chart_depth", {"geom": lines, "level": level})
    ctx.log(f"{len(land)} land polygons, {len(beach)} beaches of {shapely.area(beach).sum() / 1e4:.1f} ha, {len(lines)} contours")
