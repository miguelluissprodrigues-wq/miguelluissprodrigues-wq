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
MIN = 0.02                       # m: least height of a land node, least depth of a sea node
FORESHORE = 0.06                 # slope of land and sea bed at the coastline
BERM, BERM_SLOPE = 1.5, 0.004    # the beach profile above the foreshore
SEA_NEAR, SEA_AT, SEA_SLOPE, SEA_CAP = 5.0, 0.3, 0.04, 15.0
FADE, FADE_BEACH = 10.0, 40.0    # m from the coastline over which the elevation source takes over
HARBOUR_MIN, HARBOUR_EDGE = 2.5, 5.0
FOOT = 7.1                       # m: the diagonal of a cell: sea nodes that share a triangle edge with land
WALL_CAP = 2.5                   # m: greatest depth of the sea nodes at the foot of a steep shore
ROAD_MIN, ROAD_SLOPE, ROAD_CAP = 1.2, 0.04, 2.0      # level that ways along the water start from
PAD = 80                         # nodes (400 m) computed outside the rectangle, then cropped
EXACT = 400.0                    # m: exact distance to the coastline up to here


def run(ctx):
    grid = raster.NODES.padded(PAD)
    crop = (slice(PAD, -PAD), slice(PAD, -PAD))

    with ctx.timer("sea mask"):
        t = geom.load_raw(ctx.raw("base_water"), ["class", "subtype"])
        shapes = shapely.make_valid(t["geometry"])
        water = shapes[t["subtype"] == "ocean"]
        area = world.rect(1000.0)
        # a mapped piece of water that touches the sea is an arm of it (the chasm of Boca do Inferno), not a pond on a cliff
        rest = (t["class"] == "water") & (shapely.get_dimensions(shapes) == 2)
        inlets = shapes[rest][shapely.dwithin(shapes[rest], shapely.union_all(water), 0.01)]
        ocean = shapely.union_all(shapely.intersection(np.concatenate([water, inlets]), area))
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

    # the height passes through zero at the coastline (DESIGN 5.2 step 3)
    base = geom.load_raw(ctx.raw("base_land"), classes=["beach", "sand"], margin=500)["geometry"]
    beach = raster.rasterize(geom.polygons(base), grid).astype(np.float64)
    beach = ndi.gaussian_filter(beach, 2.0, mode="nearest")
    t = np.clip(dist / (FADE + (FADE_BEACH - FADE) * beach), 0, 1)
    # smooth on beaches; straight up elsewhere: only a height proportional to the distance puts
    # the zero between two nodes where the coast is
    t = beach * t * t * (3 - 2 * t) + (1 - beach) * t
    profile = np.maximum(MIN, np.minimum(FORESHORE * dist, BERM + BERM_SLOPE * dist))
    height = profile + (np.maximum(smooth, profile) - profile) * t

    infra = geom.load_raw(ctx.raw("base_infrastructure"), classes=["breakwater"], margin=500)["geometry"]
    use = geom.load_raw(ctx.raw("base_land_use"), classes=["marina"], margin=500)["geometry"]
    breakwaters, marinas = geom.polygons(infra), geom.polygons(use)
    harbour = raster.rasterize([*breakwaters, *marinas], grid) & ~sea
    height[harbour] = np.maximum(height, HARBOUR_MIN * np.clip(dist / HARBOUR_EDGE, 0, 1))[harbour]

    # sea bed; at the foot of a steep shore as steep as the land above, so that the line where
    # the triangles pass through zero stays on the coastline there too
    steep = ndi.maximum_filter(np.where(sea, 0.0, height / np.maximum(dist, 0.5)), 3, mode="nearest")
    wall = np.where(dist <= FOOT, np.minimum(WALL_CAP, steep * dist), 0.0)
    far = SEA_AT + SEA_SLOPE * (dist - SEA_NEAR)
    height = np.where(sea, -np.maximum(MIN, np.where(dist <= SEA_NEAR, np.maximum(FORESHORE * dist, wall), np.maximum(np.minimum(SEA_CAP, far), wall))), np.maximum(height, MIN))

    # where a road or track along the water would lie: `grade` starts from this instead of the shore slope
    shelf = np.where(harbour, HARBOUR_MIN, np.minimum(ROAD_CAP, ROAD_MIN + ROAD_SLOPE * dist))

    height, sea, dist = height[crop].astype(np.float32), sea[crop], dist[crop].astype(np.float32)
    np.save(ctx.out / "shelf.npy", shelf[crop].astype(np.float32))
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
    line = _waterline(height, shore)
    check(np.isfinite(height).all() and np.isfinite(dist).all(), "height or coast distance not finite")
    for bad, what in ((~sea & (height <= 0), "land node(s) at or below 0"), (sea & (height >= 0), "sea node(s) at or above 0")):
        j, i = np.nonzero(bad)
        check(len(j) == 0, f"{len(j)} {what}, first at (i, j) = {(int(i[0]), int(j[0])) if len(j) else None}")
    stats = {
        "nodes": int(height.size), "sea_share": round(float(sea.mean()), 4),
        "height_max": round(float(height.max()), 2), "height_min": round(float(height.min()), 2),
        "land_mean": round(float(height[~sea].mean()), 2),
        "coastline_km": round(float(shapely.length(shore).sum()) / 1000, 2),
        "land_polygons": int(len(land_in)), "harbour_nodes": int(harbour[crop].sum()), "inlets": len(inlets),
        "land_nodes_above_the_source": int((~sea & (height > smooth[crop] + 1e-4)).sum()),
        "waterline_to_coast_m": line,
    }
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1) + "\n")
    ctx.log(json.dumps(stats))


def _waterline(height, shore):
    """Distance from the mapped coast, sampled every 5 m, to the y = 0 contour of the triangles."""
    lines = shapely.linestrings(raster.zero_contour(height))
    pts = np.concatenate([shapely.line_interpolate_point(g, np.arange(0.0, g.length, 5.0)) for g in shore])
    _, d = shapely.STRtree(lines).query_nearest(pts, return_distance=True, all_matches=False)
    return {"samples": len(pts), "mean": round(float(d.mean()), 3), "p95": round(float(np.percentile(d, 95)), 3),
            "max": round(float(d.max()), 2)}


def _segments(line):
    """Two-vertex pieces of (multi)line work, for a tight spatial index."""
    c, part = shapely.get_coordinates(shapely.get_parts(line), return_index=True)
    same = part[1:] == part[:-1]
    return shapely.linestrings(np.stack([c[:-1][same], c[1:][same]], axis=1))
