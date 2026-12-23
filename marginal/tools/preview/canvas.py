"""Drawing surface of the preview renderer: world metres in, anti-aliased pixels out.

Colours are "#RRGGBB" strings or (r, g, b) tuples, 0-255. `alpha` is 0..1. A width is
given in metres (`width`) and/or as a minimum in pixels (`min_px`).
"""
import functools

import cv2
import numpy as np
import shapely
from PIL import Image, ImageDraw, ImageFont

_SHIFT = 4                                     # sub-pixel bits of the OpenCV rasteriser


def rgb(color):
    if isinstance(color, str):
        return tuple(int(color[i:i + 2], 16) for i in (1, 3, 5))
    return tuple(int(c) for c in color)


@functools.lru_cache(maxsize=16)
def _font(size, bold):
    import matplotlib
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    return ImageFont.truetype(f"{matplotlib.get_data_path()}/fonts/ttf/{name}", size)


class Canvas:
    """w x h pixels centred on (x, z) at `mpp` metres per pixel; north is up."""

    def __init__(self, x, z, mpp, w, h, background="#FFFFFF"):
        self.mpp, self.w, self.h = mpp, w, h
        self.x0, self.z0 = x - w * mpp / 2, z - h * mpp / 2
        self.bounds = (self.x0, self.z0, self.x0 + w * mpp, self.z0 + h * mpp)
        self.image = np.empty((h, w, 3), np.uint8)
        self.image[:] = rgb(background)

    # ---- helpers for layers

    @property
    def window(self):
        """The visible area as a shapely box."""
        return shapely.box(*self.bounds)

    def visible(self, geoms, margin=0.0):
        """Indices of the geometries whose bounds meet the window (grown by margin m)."""
        b = shapely.bounds(np.asarray(geoms, dtype=object)).reshape(-1, 4)
        x0, z0, x1, z1 = self.bounds
        return np.flatnonzero((b[:, 0] <= x1 + margin) & (b[:, 2] >= x0 - margin) &
                              (b[:, 1] <= z1 + margin) & (b[:, 3] >= z0 - margin))

    def px(self, coords):
        """World (n, 2) coordinates to float pixel coordinates."""
        return (np.asarray(coords, dtype=np.float64) - (self.x0, self.z0)) / self.mpp

    def pixel_centres(self):
        """World x of every column and z of every row (for layers that sample a field)."""
        return self.x0 + (np.arange(self.w) + 0.5) * self.mpp, self.z0 + (np.arange(self.h) + 0.5) * self.mpp

    # ---- drawing

    def _fixed(self, coords):
        return np.round((self.px(coords) - 0.5) * (1 << _SHIFT)).astype(np.int32).reshape(-1, 1, 2)

    def _blend(self, contours, color, alpha):
        if alpha >= 1:
            cv2.fillPoly(self.image, contours, rgb(color), cv2.LINE_AA, _SHIFT)
            return
        pts = np.concatenate(contours).reshape(-1, 2) / (1 << _SHIFT)
        i0, j0 = np.clip(np.floor(pts.min(0)).astype(int) - 1, 0, (self.w, self.h))
        i1, j1 = np.clip(np.ceil(pts.max(0)).astype(int) + 2, 0, (self.w, self.h))
        if i0 >= i1 or j0 >= j1:
            return
        mask = np.zeros((j1 - j0, i1 - i0), np.uint8)
        off = np.array([i0, j0]) * (1 << _SHIFT)
        cv2.fillPoly(mask, [c - off.astype(np.int32) for c in contours], 255, cv2.LINE_AA, _SHIFT)
        a = mask[..., None] * (alpha / 255.0)
        view = self.image[j0:j1, i0:i1]
        view[:] = np.round(view * (1 - a) + np.array(rgb(color)) * a).astype(np.uint8)

    def polygons(self, geoms, fill=None, outline=None, alpha=1.0, min_px=1):
        """Fill and/or outline polygons. fill/outline: one colour or one per geometry."""
        geoms = np.atleast_1d(np.asarray(geoms, dtype=object))
        for k in self.visible(geoms):
            for p in shapely.get_parts(geoms[k]):
                if p.geom_type != "Polygon" or p.is_empty:
                    continue
                rings = [self._fixed(np.asarray(r.coords)) for r in (p.exterior, *p.interiors)]
                if fill is not None:
                    self._blend(rings, _pick(fill, k), alpha)
                if outline is not None:
                    cv2.polylines(self.image, rings, True, rgb(_pick(outline, k)), min_px, cv2.LINE_AA, _SHIFT)

    def lines(self, geoms, color, width=0.0, min_px=1.0, alpha=1.0):
        """Draw polylines. color and width: one value or one per geometry."""
        geoms = np.atleast_1d(np.asarray(geoms, dtype=object))
        for k in self.visible(geoms, 20):
            wpx = max(float(_pick(width, k)) / self.mpp, min_px)
            if wpx <= 1.6 and alpha >= 1:
                for p in shapely.get_parts(geoms[k]):
                    cv2.polylines(self.image, [self._fixed(np.asarray(p.coords))], False, rgb(_pick(color, k)),
                                  1, cv2.LINE_AA, _SHIFT)
            else:
                area = shapely.buffer(geoms[k], wpx * self.mpp / 2, quad_segs=4, cap_style="flat")
                self.polygons([area], fill=_pick(color, k), alpha=alpha)

    def points(self, xz, color, radius_px=4, outline="#202020"):
        """Discs at world points."""
        for k, c in enumerate(np.round(self.px(np.asarray(xz).reshape(-1, 2)) * 16).astype(int)):
            if -500 < c[0] / 16 < self.w + 500 and -500 < c[1] / 16 < self.h + 500:
                r = int(round(radius_px * 16))
                cv2.circle(self.image, tuple(map(int, c)), r, rgb(_pick(color, k)), -1, cv2.LINE_AA, _SHIFT)
                if outline:
                    cv2.circle(self.image, tuple(map(int, c)), r, rgb(outline), 1, cv2.LINE_AA, _SHIFT)

    def arrows(self, xz, direction, color, size_px=7):
        """Small triangles at world points along unit directions (n, 2)."""
        p, d = self.px(np.asarray(xz).reshape(-1, 2)), np.asarray(direction).reshape(-1, 2)
        n = np.column_stack([-d[:, 1], d[:, 0]])
        tri = np.stack([p + d * size_px * 0.6, p - d * size_px * 0.4 + n * size_px * 0.4,
                        p - d * size_px * 0.4 - n * size_px * 0.4], axis=1)
        for k, t in enumerate(tri):
            if -50 < p[k, 0] < self.w + 50 and -50 < p[k, 1] < self.h + 50:
                cv2.fillPoly(self.image, [np.round(t * 16).astype(np.int32)], rgb(_pick(color, k)), cv2.LINE_AA, _SHIFT)

    def text(self, items, color="#101010", size=12, bold=False, halo="#FFFFFF", offset=(0, 0)):
        """Write [(x, z, string), ...] centred at world points."""
        image = Image.fromarray(self.image)
        draw = ImageDraw.Draw(image)
        for x, z, s in items:
            px, py = self.px([[x, z]])[0] + offset
            if -200 < px < self.w + 200 and -50 < py < self.h + 50:
                draw.text((px, py), str(s), fill=rgb(color), font=_font(size, bold), anchor="mm",
                          stroke_width=2 if halo else 0, stroke_fill=rgb(halo) if halo else None)
        self.image = np.asarray(image).copy()

    def raster(self, colors, alpha=None):
        """Blend a full-size (h, w, 3) uint8 image, with an optional (h, w) alpha 0..1."""
        if alpha is None:
            self.image[:] = colors
        else:
            a = np.asarray(alpha, dtype=np.float32)[..., None]
            self.image = np.round(self.image * (1 - a) + colors * a).astype(np.uint8)

    def frame(self, title):
        """Title and a scale bar."""
        length = next(l for l in (5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5) if l / self.mpp < self.w * 0.3 or l == 5)
        n = int(length / self.mpp)
        y = self.h - 14
        cv2.rectangle(self.image, (8, y - 16), (n + 22, self.h - 6), (255, 255, 255), -1)
        cv2.rectangle(self.image, (14, y - 3), (14 + n, y), (20, 20, 20), -1)
        image = Image.fromarray(self.image)
        draw = ImageDraw.Draw(image)
        draw.text((14 + n / 2, y - 9), f"{length} m", font=_font(10, False), fill=(20, 20, 20), anchor="mm")
        draw.text((10, 8), title, font=_font(13, True), fill=(20, 20, 20), stroke_width=3, stroke_fill=(255, 255, 255))
        self.image = np.asarray(image).copy()

    def save(self, path):
        Image.fromarray(self.image).save(path)


def _pick(v, k):
    return v if isinstance(v, (str, tuple, int, float)) else v[k]
