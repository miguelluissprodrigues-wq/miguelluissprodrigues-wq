"""Base height field on the 5 m node grid: DESIGN §5.2 steps 1-3 and 5 (no road grading).

Sea mask from the ocean polygon, elevation on land only, coast and sea-bed formulas,
minimum height on breakwaters and in the marina. Outputs: terrain_base.md.
"""
import json

import numpy as np
import scipy.ndimage as ndi
import shapely

from common import dem, geom, raster, table, world
from common.stage import check

NAME = "terrain_base"
DEPS = ["fetch"]
OVERRIDES = []

SIGMA = 12.0                     # m, mask-normalised Gaussian
COAST_MIN, COAST_SLOPE, COAST_CAP = 0.3, 0.06, 2.0
SEA_MIN, SEA_SLOPE, SEA_CAP = 0.4, 0.04, 15.0
HARBOUR_MIN = 2.5
PAD = 80                         # nodes (400 m) computed outside the rectangle, then cropped
EXACT = 400.0                    # m: exact distance to the coastline up to here


def run(ctx):
    grid = raster.NODES.padded(PAD)
    crop = (slice(PAD, -PAD), slice(PAD, -PAD))

    with ctx.timer("sea mask"):
        water = geom.load_raw(ctx.raw("base_water"), subtypes=["ocean"])["geometry"]
        area = world.rect(1000.0)
        ocean = shapely.union_all(shapely.intersection(shapely.make_valid(water), area))
        land = shapely.difference(area, ocean)
        sea = raster.rasterize([ocean], grid)

    with ctx.timer("coast distance"):
        # the coastline is the ocean boundary, without the edges of the clipping rectangle
        coast = shapely.line_merge(shapely.difference(shapely.boundary(ocean), shapely.buffer(shapely.boundary(area), 0.01)))
        segments = _segments(coast)
        exact, _ = raster.distance_to_lines(segments, grid, EXACT)
        # farther out: distance to the nearest node of the other kind, minus half a step
        coarse = np.where(sea, raster.distance_to_mask(~sea), raster.distance_to_mask(sea)) - world.STEP / 2
        dist = np.where(np.isfinite(exact), exact, np.maximum(coarse, EXACT))

    with ctx.timer("elevation"):
        x, z = np.meshgrid(grid.xs(), grid.zs())
        raw = dem.mosaic(14).sample(x, z)
        weight = (~sea).astype(np.float64)
        sigma = SIGMA / world.STEP
        total = ndi.gaussian_filter(weight, sigma, mode="nearest", truncate=4)
        smooth = ndi.gaussian_filter(raw * weight, sigma, mode="nearest", truncate=4) / np.maximum(total, 1e-9)

    height = np.where(sea, -np.minimum(SEA_CAP, SEA_MIN + SEA_SLOPE * dist),
                      np.maximum(smooth, np.minimum(COAST_CAP, COAST_MIN + COAST_SLOPE * dist)))

    infra = geom.load_raw(ctx.raw("base_infrastructure"), classes=["breakwater"], margin=500)["geometry"]
    use = geom.load_raw(ctx.raw("base_land_use"), classes=["marina"], margin=500)["geometry"]
    breakwaters, marinas = geom.polygons(infra), geom.polygons(use)
    harbour = raster.rasterize([*breakwaters, *marinas], grid) & ~sea
    height[harbour] = np.maximum(height[harbour], HARBOUR_MIN)

    height, sea, dist = height[crop].astype(np.float32), sea[crop], dist[crop].astype(np.float32)
    np.save(ctx.out / "height.npy", height)
    np.save(ctx.out / "sea.npy", sea)
    np.save(ctx.out / "coast_dist.npy", dist)

    rect = world.rect()
    land_in = geom.polygons([shapely.intersection(land, rect)])
    land_in = land_in[np.argsort(-shapely.area(land_in), kind="stable")]
    shore = shapely.get_parts(shapely.line_merge(shapely.intersection(coast, rect)))
    shore = shore[np.argsort(-shapely.length(shore), kind="stable")]
    table.save(ctx.out / "coastline.parquet", {
        "closed": shapely.is_closed(shore), "length": shapely.length(shore), "geometry": shore})
    table.save(ctx.out / "land.parquet", {"area": shapely.area(land_in), "geometry": land_in})

    # step 5 and general sanity
    check(height.shape == world.GRID_SHAPE, f"height grid has shape {height.shape}")
    check(np.isfinite(height).all() and np.isfinite(dist).all(), "height or coast distance not finite")
    for bad, what in ((~sea & (height <= 0), "land node(s) at or below 0"), (sea & (height >= 0), "sea node(s) at or above 0")):
        j, i = np.nonzero(bad)
        check(len(j) == 0, f"{len(j)} {what}, first at (i, j) = {(int(i[0]), int(j[0])) if len(j) else None}")
    stats = {
        "nodes": int(height.size), "sea_share": round(float(sea.mean()), 4),
        "height_max": round(float(height.max()), 2), "height_min": round(float(height.min()), 2),
        "land_mean": round(float(height[~sea].mean()), 2),
        "coastline_km": round(float(shapely.length(shore).sum()) / 1000, 2),
        "land_polygons": int(len(land_in)), "harbour_nodes": int(harbour[crop].sum()),
        "land_nodes_on_coast_formula": int((~sea & (height > smooth[crop] + 1e-4)).sum()),
    }
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1) + "\n")
    ctx.log(json.dumps(stats))


def _segments(line):
    """Two-vertex pieces of (multi)line work, for a tight spatial index."""
    c, part = shapely.get_coordinates(shapely.get_parts(line), return_index=True)
    same = part[1:] == part[:-1]
    return shapely.linestrings(np.stack([c[:-1][same], c[1:][same]], axis=1))
