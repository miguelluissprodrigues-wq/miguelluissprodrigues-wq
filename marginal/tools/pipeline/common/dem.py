"""Elevation tiles (terrarium PNG, `.cache/dem/{z}_{x}_{y}.png`) as one mosaic per zoom.

    m = dem.mosaic(14)                       heights in metres; sea cells are 0
    h = m.sample(x, z)                       bilinear at world points
"""
import math

import numpy as np
from PIL import Image

from . import paths, world

URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
BACKDROP_HALF = 40000.0                      # the backdrop is 80 x 80 km around the origin


def _pixel(zoom, lon, lat):
    n = 256 * 2 ** zoom
    lat = np.radians(lat)
    return ((np.asarray(lon) + 180) / 360 * n,
            (1 - np.arcsinh(np.tan(lat)) / math.pi) / 2 * n)


def _tiles_for(zoom, x1, z1, x2, z2):
    lon, lat = world.to_geo(np.array([x1, x2]), np.array([z1, z2]))
    px, py = _pixel(zoom, lon, lat)
    # one pixel of slack for bilinear sampling
    return (int((px[0] - 1) // 256), int((px[1] + 1) // 256), int((py[0] - 1) // 256), int((py[1] + 1) // 256))


def tile_range(zoom):
    """(x0, x1, y0, y1) inclusive tile range fetched at a zoom: 14 = world, 10 = backdrop."""
    if zoom == 14:
        x0, x1, y0, y1 = _tiles_for(14, world.X_MIN - 300, world.Z_MIN - 300, world.X_MAX + 300, world.Z_MAX + 300)
        return x0, x1, y0, y1
    b = BACKDROP_HALF + 200
    return _tiles_for(zoom, -b, -b, b, b)


def tiles(zoom):
    """All (zoom, x, y) of tile_range in row order."""
    x0, x1, y0, y1 = tile_range(zoom)
    return [(zoom, x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]


def tile_path(zoom, x, y):
    return paths.DEM / f"{zoom}_{x}_{y}.png"


def decode(path):
    """One terrarium tile as float64 metres (256 x 256)."""
    a = np.asarray(Image.open(path).convert("RGB"), dtype=np.float64)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


class Mosaic:
    def __init__(self, zoom):
        x0, x1, y0, y1 = tile_range(zoom)
        self.zoom, self.px0, self.py0 = zoom, x0 * 256, y0 * 256
        self.height = np.block([[decode(tile_path(zoom, x, y)) for x in range(x0, x1 + 1)] for y in range(y0, y1 + 1)])

    def sample(self, x, z):
        """Bilinear height at world points; raises when a point is outside the mosaic."""
        px, py = _pixel(self.zoom, *world.to_geo(x, z))
        fx, fy = px - self.px0 - 0.5, py - self.py0 - 0.5          # pixel centres
        h, w = self.height.shape
        if np.min(fx) < 0 or np.min(fy) < 0 or np.max(fx) > w - 1 or np.max(fy) > h - 1:
            raise ValueError(f"points outside the z{self.zoom} elevation mosaic")
        i, j = np.minimum(fx.astype(np.int64), w - 2), np.minimum(fy.astype(np.int64), h - 2)
        u, v = fx - i, fy - j
        a = self.height
        return (a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v


def mosaic(zoom):
    """The mosaic of one zoom level (14 or 10); the `fetch` stage must have run."""
    return Mosaic(zoom)
