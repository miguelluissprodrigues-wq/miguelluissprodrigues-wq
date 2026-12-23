"""height.png, backdrop.png, the overview picture, and the decoded height field."""
import io

import numpy as np
import shapely

from common import classes, encode, raster

from .inputs import AssembleError


def _npy(stages, stage, name, shape, log=None):
    d = stages.get(stage)
    if d is None or not (d / name).exists():
        return None
    a = np.load(d / name)
    if a.shape != shape:
        raise AssembleError(f"{stage}/{name}: shape {a.shape}, expected {shape}")
    if a.dtype.kind == "f" and not np.isfinite(a).all():
        raise AssembleError(f"{stage}/{name}: NaN or infinite values")
    return a


class HeightField:
    """v: uint16 as stored; h: metres as every consumer decodes them; cover: uint8."""

    def __init__(self, stages, spec, log):
        self.spec, self.grid = spec, spec.grid
        shape = self.grid.shape
        h, src = _npy(stages, "grade", "height.npy", shape), "grade"
        if h is None:
            h, src = _npy(stages, "terrain_base", "height.npy", shape), "terrain_base"
        if h is None:
            log("PARTIAL RUN: no height field; flat land at 1 m")
            h, src = np.ones(shape, np.float32), "none"
        sea = _npy(stages, "terrain_base", "sea.npy", shape)
        if sea is None:
            sea = h < 0
        sea = sea.astype(bool)
        # the sea rule holds on the source: rounding may not hide a wrong sign
        wrong = (sea & (h >= 0)) | (~sea & (h <= 0))
        if wrong.any():
            j, i = np.argwhere(wrong)[0]
            raise AssembleError(f"{src}/height.npy: {int(wrong.sum())} nodes break 'land > 0, sea < 0' against the "
                                f"sea mask, first at x = {self.grid.x0 + i * self.grid.step:.0f}, "
                                f"z = {self.grid.z0 + j * self.grid.step:.0f} ({h[j, i]:.3f} m)")
        try:
            v = raster.quantise_height(h, sea, spec.scale, spec.offset)
        except ValueError as e:
            raise AssembleError(f"{src}/height.npy: {e}") from None
        self.source, self.sea, self.v = src, sea, v
        self.h = self.v * spec.scale + spec.offset
        cover = _npy(stages, "cover", "cover.npy", shape)
        S = classes.ids("surface")
        if cover is None:
            log("PARTIAL RUN: no cover raster; land is class ground")
            cover = np.where(sea, S["sea"], S["ground"])
        if cover.min() < 0 or cover.max() >= len(S):
            raise AssembleError(f"cover/cover.npy: class ids {cover.min()}…{cover.max()}")
        wrong = (cover == S["sea"]) != sea
        if wrong.any():
            j, i = np.argwhere(wrong)[0]
            raise AssembleError(f"cover/cover.npy: class sea differs from the sea mask at {int(wrong.sum())} nodes, "
                                f"first at x = {self.grid.x0 + i * self.grid.step:.0f}, "
                                f"z = {self.grid.z0 + j * self.grid.step:.0f}")
        self.cover = cover.astype(np.uint8)

    def at(self, x, z):
        return raster.height_at(self.h, x, z, self.grid)

    def lowest(self, polys):
        """Lowest terrain under each polygon: its outline every metre and the grid nodes inside."""
        if not len(polys):
            return []
        polys = np.array(polys, dtype=object)
        c, own = shapely.get_coordinates(shapely.segmentize(polys, 1.0), return_index=True)
        low = np.full(len(polys), np.inf)
        np.minimum.at(low, own, self.at(c[:, 0], c[:, 1]))
        g, b = self.grid, shapely.bounds(polys)
        i0 = np.maximum(np.ceil((b[:, 0] - g.x0) / g.step), 0).astype(int)
        i1 = np.minimum(np.floor((b[:, 2] - g.x0) / g.step), g.w - 1).astype(int)
        j0 = np.maximum(np.ceil((b[:, 1] - g.z0) / g.step), 0).astype(int)
        j1 = np.minimum(np.floor((b[:, 3] - g.z0) / g.step), g.h - 1).astype(int)
        for k in np.nonzero((i1 >= i0) & (j1 >= j0))[0]:
            j, i = np.mgrid[j0[k]:j1[k] + 1, i0[k]:i1[k] + 1]
            h = self.h[j, i]
            if h.min() < low[k]:                               # only then the exact test matters
                m = shapely.contains_xy(polys[k], g.x0 + g.step * i, g.z0 + g.step * j)
                if m.any():
                    low[k] = min(low[k], h[m].min())
        return low.tolist()

    def png(self):
        return encode.png_bytes(np.dstack([self.v >> 8, self.v & 255, self.cover]).astype(np.uint8))


def backdrop_png(stages, spec, hf, log):
    n, x0, z0, size = spec.backdrop
    h, land = _npy(stages, "backdrop", "height.npy", (n, n)), _npy(stages, "backdrop", "land.npy", (n, n))
    if (h is None) != (land is None):
        raise AssembleError("stage backdrop must write both height.npy and land.npy")
    if h is None:
        log("PARTIAL RUN: no backdrop stage; open sea outside the world rectangle")
        c = (np.arange(n) + 0.5) * size / n
        X, Z = np.meshgrid(x0 + c, z0 + c)
        h = hf.at(X, Z)
        land = (h > 0) & (X > spec.x_min) & (X < spec.x_max) & (Z > spec.z_min) & (Z < spec.z_max)
    land = land.astype(bool)
    v = encode.qk(h.astype(np.float64) - spec.offset, 1 / spec.scale)
    v0, vs = round(-spec.offset / spec.scale), round((-5 - spec.offset) / spec.scale)
    v = np.where(land, np.clip(v, v0 + 1, 65535), vs)
    return encode.png_bytes(np.dstack([v >> 8, v & 255, np.where(land, 255, 0), np.full(v.shape, 255)]).astype(np.uint8))


def overview(stages, spec, hf, log):
    """(file name, bytes, w, h)."""
    from PIL import Image
    w, h = hf.grid.w - 1, hf.grid.h - 1
    d = stages.get("overview")
    if d is not None:
        for ext in ("webp", "jpg", "png"):
            p = d / f"overview.{ext}"
            if p.exists():
                data = p.read_bytes()
                size = Image.open(io.BytesIO(data)).size
                if size != (w, h):
                    raise AssembleError(f"overview/{p.name}: {size[0]} × {size[1]} px, expected {w} × {h}")
                return f"terrain/overview.{ext}", data, w, h
    log("PARTIAL RUN: no overview stage; plain picture from the cover raster")
    rgb = np.array([[int(e["color"][k:k + 2], 16) for k in (1, 3, 5)] for e in classes.table()["surface"]], float)
    pic = rgb[hf.cover[:-1, :-1]]
    dx = (hf.h[:-1, 1:] - hf.h[:-1, :-1]) / spec.step
    dz = (hf.h[1:, :-1] - hf.h[:-1, :-1]) / spec.step
    shade = np.where(hf.sea[:-1, :-1], 1.0, np.clip(1 + 0.8 * (dx + dz), 0.6, 1.3))
    img = Image.fromarray(np.clip(pic * shade[..., None], 0, 255).astype(np.uint8), "RGB")
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=80, method=6)
    return "terrain/overview.webp", buf.getvalue(), w, h
