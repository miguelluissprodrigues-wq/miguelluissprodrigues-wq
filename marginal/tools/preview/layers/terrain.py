"""Height field as shaded relief with the coastline (grade if present, else terrain_base).

Options (--opt): `base` = always terrain_base; `slope` = colour by slope; `contours`.
"""
import cv2
import numpy as np

from common import raster

ORDER = 0
_LAND = np.array([[0, 214, 219, 196], [30, 222, 221, 190], [80, 214, 203, 164], [150, 196, 178, 138],
                  [250, 176, 156, 124], [400, 150, 134, 116]], dtype=float)
_SEA = np.array([[-15, 104, 150, 178], [-6, 128, 172, 196], [-0.3, 166, 203, 214]], dtype=float)


def _ramp(h, table):
    return np.stack([np.interp(h, table[:, 0], table[:, c]) for c in (1, 2, 3)], axis=-1)


def draw(cv, src):
    graded = src.has("grade") and "base" not in src.options and (src.stage("grade") / "height.npy").exists()
    height = src.array("grade" if graded else "terrain_base", "height.npy")
    xs, zs = cv.pixel_centres()
    x, z = np.meshgrid(xs, zs)
    inside = (x >= raster.NODES.x0) & (x <= raster.NODES.xs()[-1]) & (z >= raster.NODES.z0) & (z <= raster.NODES.zs()[-1])
    h = raster.height_at(height, x, z)
    # slope over at least one grid cell, so facets do not dominate close views
    d = max(raster.NODES.step / 2, cv.mpp / 2)
    gx = (raster.height_at(height, x + d, z) - raster.height_at(height, x - d, z)) / (2 * d)
    gz = (raster.height_at(height, x, z + d) - raster.height_at(height, x, z - d)) / (2 * d)
    if "slope" in src.options:
        s = np.clip(np.hypot(gx, gz) / 0.5, 0, 1)
        color = cv2.applyColorMap((s * 255).astype(np.uint8), cv2.COLORMAP_VIRIDIS)[..., ::-1].astype(float)
    else:
        n = np.stack([-gx * 2, np.ones_like(gx), -gz * 2], axis=-1)
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
        light = np.array([-0.55, 0.65, -0.55]) / np.linalg.norm([0.55, 0.65, 0.55])
        shade = np.clip(0.45 + 0.75 * (n @ light), 0.35, 1.25)[..., None]
        color = np.where((h < 0)[..., None], _ramp(h, _SEA), _ramp(h, _LAND) * shade)
    if "contours" in src.options:
        band = np.floor(h / 5)
        edge = (band != np.roll(band, 1, 0)) | (band != np.roll(band, 1, 1))
        color[edge] *= 0.75
    color[~inside] = 255
    cv.raster(np.clip(color, 0, 255).astype(np.uint8))
    coast = src.table("terrain_base", "coastline.parquet")["geometry"]
    cv.lines(coast, "#1E4F73", min_px=1.4)
