"""Distant relief: 1024 x 1024 cells over 80 x 80 km. Outputs: backdrop.md."""
import numpy as np
import scipy.ndimage as ndi
import shapely

from common import dem, geom, raster
from common.stage import check

NAME = "backdrop"
DEPS = ["fetch"]
OPTIONAL = []
OVERRIDES = []

N, HALF = 1024, dem.BACKDROP_HALF


def run(ctx):
    step = 2 * HALF / N
    grid = raster.Grid.cells(-HALF, -HALF, step, N, N)
    m = dem.mosaic(10)
    # mean of 3 x 3 samples per cell: a cell is about half a source pixel
    X, Z = np.meshgrid(grid.xs(), grid.zs())
    h = np.zeros((N, N))
    for dx in (-step / 3, 0, step / 3):
        for dz in (-step / 3, 0, step / 3):
            h += m.sample(X + dx, Z + dz)
    h /= 9

    water = geom.load_raw(ctx.raw("base_water"), ["class"], classes=["ocean"])
    ocean = raster.rasterize(water["geometry"], grid)
    x1, z1, x2, z2 = shapely.total_bounds(water["geometry"])
    known = (X > x1) & (X < x2) & (Z > z1) & (Z < z2)          # where the map tells sea from land
    # elsewhere: flat cells at sea level that hang together with the sea (the source is 0 there)
    flat = h < 0.6
    label, n = ndi.label(flat)
    touching = np.unique(label[ocean & flat])
    size = np.bincount(label.ravel(), minlength=n + 1)
    big = np.isin(label, [k for k in touching if k] + [k for k in range(1, n + 1) if size[k] > 400])
    land = np.where(known & ~big, ~ocean, ~big & ~ocean)
    # single cells of land or water are noise of the source
    label, n = ndi.label(land)
    size = np.bincount(label.ravel(), minlength=n + 1)
    land &= size[label] >= 3
    height = np.where(land, np.maximum(h, 1.0), -5.0).astype(np.float32)
    check(0.2 < land.mean() < 0.8, f"land share {land.mean():.2f}")
    check(400 < height.max() < 620, f"highest point {height.max():.0f} m")     # the Sintra hills reach 528 m
    np.save(ctx.out / "height.npy", height)
    np.save(ctx.out / "land.npy", land)
    ctx.log(f"land {land.mean() * 100:.1f} %, highest {height.max():.0f} m")
