"""The coarse cover raster: one surface class per 5 m height node. Outputs: cover.md."""
import json

import numpy as np
import shapely

from common import classes, geom, raster, table
from common.stage import check
from stages.surfaces import FALLBACK

NAME = "cover"
DEPS = ["fetch", "terrain_base", "surfaces"]
OPTIONAL = ["grade"]
OVERRIDES = []

ROCK_SLOPE, ROCK_COAST = 0.7, 150.0      # unmapped ground this steep, this near the sea is cliff


def run(ctx):
    tb = ctx.dep("terrain_base")
    sea = np.load(tb / "sea.npy").astype(bool)
    coast = np.load(tb / "coast_dist.npy")
    height = np.load((ctx.dep("grade") if ctx.has("grade") else tb) / "height.npy")
    cover = np.full(sea.shape, 255, np.uint8)

    lc = geom.load_raw(ctx.raw("base_land_cover"), ["subtype"])
    order = np.argsort(-shapely.area(lc["geometry"]), kind="stable")           # the smallest polygon wins
    known = [i for i in order if lc["subtype"][i] in FALLBACK]
    raster.paint(cover, lc["geometry"][known], [classes.id("surface", FALLBACK[lc["subtype"][i]]) for i in known])
    dz, dx = np.gradient(height.astype(np.float64), 5.0)
    steep = (np.hypot(dx, dz) > ROCK_SLOPE) & (coast < ROCK_COAST) & ~sea
    cover[steep] = classes.id("surface", "rock")
    fallback = cover.copy()

    # The natural ground of `surfaces`. Hard surfaces and water always have their own polygon; the
    # raster holds what lies under and around them, so that nothing hard bleeds past its edge.
    t = table.load(ctx.dep("surfaces") / "areas.parquet")
    natural = [e for e in classes.table()["surface"] if e["layer"] <= 2 and e["name"] != "sea"]
    seen = np.zeros(sea.shape, bool)
    for e in sorted(natural, key=lambda e: (e["layer"], e["id"])):
        g = t["geom"][t["cls"] == e["name"]]
        raster.paint(cover, g, [e["id"]] * len(g))
        seen |= raster.rasterize(g)
    cover[(cover == 255) & ~sea] = classes.id("surface", "ground")
    cover[sea] = classes.id("surface", "sea")

    check(not ((cover == classes.id("surface", "sea")) != sea).any(), "class sea differs from the sea mask")
    check(cover.max() < len(classes.names("surface")), "unknown class id")
    np.save(ctx.out / "cover.npy", cover)
    land = ~sea
    stats = {"land_nodes": int(land.sum()), "from_surfaces": round(float(seen[land].mean()), 4),
             "from_land_cover": round(float((~seen & (fallback != 255))[land].mean()), 4),
             "share": {classes.name("surface", k): round(float((cover[land] == k).mean()), 4) for k in np.unique(cover[land])}}
    (ctx.out / "stats.json").write_text(json.dumps(stats, indent=1, sort_keys=True), encoding="utf-8")
    ctx.log(f"{stats['from_surfaces'] * 100:.1f} % of the land from surfaces, {stats['from_land_cover'] * 100:.1f} % from land cover")
