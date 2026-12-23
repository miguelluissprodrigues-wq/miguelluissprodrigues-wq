"""Base and eave heights of every footprint on the final terrain; hands over `bld`. Outputs: buildings_heights.md."""
import numpy as np
import shapely

from common import classes, raster, records, table, world
from common.stage import check

NAME = "buildings_heights"
DEPS = ["buildings", "terrain_base"]
OPTIONAL = ["grade"]
OVERRIDES = []

STEP_UP = 1.5              # m: eaves along a slope rise in steps of this
MIN_HEIGHT = 2.2


def ground(height, polys):
    """(lowest, highest) terrain under each polygon: at its outline every 2 m and at grid nodes inside."""
    n = len(polys)
    lo, hi = np.full(n, np.inf), np.full(n, -np.inf)
    xy, i = shapely.get_coordinates(shapely.segmentize(polys, 2.0), return_index=True)
    y = raster.height_at(height, xy[:, 0], xy[:, 1])
    np.minimum.at(lo, i, y)
    np.maximum.at(hi, i, y)
    for k in np.flatnonzero(shapely.area(polys) >= 25):             # the terrain bends only at nodes and cell edges
        x0, z0, x1, z1 = polys[k].bounds
        a = np.arange(np.ceil((x0 - world.X_MIN) / world.STEP), np.floor((x1 - world.X_MIN) / world.STEP) + 1).astype(int)
        b = np.arange(np.ceil((z0 - world.Z_MIN) / world.STEP), np.floor((z1 - world.Z_MIN) / world.STEP) + 1).astype(int)
        a, b = a[(a >= 0) & (a < world.GRID_W)], b[(b >= 0) & (b < world.GRID_H)]
        if not len(a) or not len(b):
            continue
        a, b = (v.ravel() for v in np.meshgrid(a, b))
        m = shapely.contains_xy(polys[k], world.X_MIN + world.STEP * a, world.Z_MIN + world.STEP * b)
        if m.any():
            y = height[b[m], a[m]]
            lo[k], hi[k] = min(lo[k], y.min()), max(hi[k], y.max())
    return lo, hi


def eaves(f, lo, hi):
    """Eave level (m above the sea) of every footprint.

    A mass shares one eave as long as the ground under it is nearly level. Down a slope it steps
    by STEP_UP. No eave comes nearer than one storey to the highest ground at the footprint.
    """
    mass = f["mass"]
    annex = np.array(["annex" in v.split() for v in f["flags"]], bool)
    canopy = f["kind"] == "canopy"
    body = ~annex
    foot = np.full(mass.max() + 1, np.inf)
    np.minimum.at(foot, mass[body], lo[body])
    steps = np.floor(np.maximum(lo - foot[mass], 0) / STEP_UP) * STEP_UP
    y = foot[mass] + steps + f["height"] + f["lift"]
    first = np.array([classes.entry("buildingKind", k)["groundH"] for k in f["kind"]])
    first = np.where(canopy, f["height"], np.minimum(first, f["height"]) * 0.85)
    short = np.maximum(hi + first - y, 0)
    y = y + np.ceil(short / (STEP_UP / 2)) * (STEP_UP / 2)
    # an annex stands on its own ground
    y[annex] = np.maximum(lo + f["height"], hi + 2.0)[annex]
    return y


def run(ctx):
    f = table.load(ctx.dep("buildings") / "footprints.parquet")
    src = "grade" if ctx.has("grade") else "terrain_base"
    height = np.load(ctx.dep(src) / "height.npy").astype(np.float64)
    with ctx.timer(f"ground from {src}"):
        lo, hi = ground(height, f["geom"])
    y = eaves(f, lo, hi)
    tall = np.maximum(y - lo, MIN_HEIGHT)
    check(np.isfinite(tall).all(), "footprints without a height")
    check(tall.max() <= 150, f"eave more than 150 m up: {f['key'][int(tall.argmax())]}")
    mkey = table.load(ctx.dep("buildings") / "masses.parquet", ["key"])["key"]
    records.write(ctx, "bld", {
        "key": f["key"], "mass": mkey[f["mass"]], "geom": f["geom"], "kind": f["kind"], "floors": f["floors"],
        "height": tall, "roof": f["roof"], "palette": f["palette"], "style": f["style"], "flags": f["flags"],
        "party": f["party"], "base": lo})
    table.save(ctx.out / "ground.parquet", {"key": f["key"], "mass": f["mass"], "low": lo, "high": hi, "eave": y})
    s = hi - lo
    ctx.log(f"{len(lo)} footprints on {src}; ground falls more than 3 m under {(s > 3).sum()}, worst {s.max():.1f} m; "
            f"{(lo <= 0).sum()} reach the sea; tallest {tall.max():.1f} m")
