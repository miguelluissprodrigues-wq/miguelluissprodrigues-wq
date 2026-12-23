"""Rasters on regular grids; by default the 5 m node grid of the height field.

A `Grid` is a set of sample points: column i is at x = x0 + i*step, row j at
z = z0 + j*step, arrays have shape (h, w), row 0 is the north edge. `NODES` is the
height grid. For a cell-registered raster use sample points at the cell centres:
`Grid.cells(x_min, z_min, step, w, h)`.
"""
import dataclasses

import numpy as np
import scipy.ndimage as ndi
import shapely

from . import world


@dataclasses.dataclass(frozen=True)
class Grid:
    x0: float
    z0: float
    step: float
    w: int
    h: int

    @staticmethod
    def cells(x_min, z_min, step, w, h):
        """Grid whose samples are the centres of w x h cells of size step."""
        return Grid(x_min + step / 2, z_min + step / 2, step, w, h)

    @property
    def shape(self):
        return self.h, self.w

    def padded(self, n):
        """The same grid with n more samples on every side."""
        return Grid(self.x0 - n * self.step, self.z0 - n * self.step, self.step, self.w + 2 * n, self.h + 2 * n)

    def xs(self):
        return self.x0 + self.step * np.arange(self.w)

    def zs(self):
        return self.z0 + self.step * np.arange(self.h)

    def points(self, mask=None):
        """(n, 2) coordinates of all samples, or of those set in a boolean raster."""
        j, i = np.nonzero(np.ones(self.shape, bool) if mask is None else mask)
        return np.column_stack([self.x0 + self.step * i, self.z0 + self.step * j])


NODES = Grid(world.X_MIN, world.Z_MIN, world.STEP, world.GRID_W, world.GRID_H)


def _parity(geom, grid):
    """(row slice, column slice, bool window) of the samples inside a polygonal geometry."""
    x1, z1, x2, z2 = shapely.bounds(geom)
    if not np.isfinite(x1):
        return None
    j0 = max(0, int(np.ceil((z1 - grid.z0) / grid.step)))
    j1 = min(grid.h, int(np.floor((z2 - grid.z0) / grid.step)) + 1)
    i0 = max(0, int(np.ceil((x1 - grid.x0) / grid.step)))
    i1 = min(grid.w, int(np.floor((x2 - grid.x0) / grid.step)) + 1)
    if j0 >= j1 or i0 >= i1:
        return None
    # get_rings ignores multipolygons, so split them first; lines and points have no rings
    rings = shapely.get_rings(shapely.get_parts(shapely.get_parts([geom])))
    if not len(rings):
        return None
    c, ring = shapely.get_coordinates(rings, return_index=True)
    same = ring[1:] == ring[:-1]
    ax, az = c[:-1][same].T
    bx, bz = c[1:][same].T
    # rows crossed by each edge, half-open: z_low <= row z < z_high
    r0 = np.maximum(np.ceil((np.minimum(az, bz) - grid.z0) / grid.step), j0).astype(np.int64)
    r1 = np.minimum(np.ceil((np.maximum(az, bz) - grid.z0) / grid.step), j1).astype(np.int64)
    n = np.maximum(r1 - r0, 0)
    e = np.repeat(np.arange(len(n)), n)
    row = np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n) + r0[e]
    x = ax[e] + (grid.z0 + row * grid.step - az[e]) * (bx[e] - ax[e]) / (bz[e] - az[e])
    col = np.clip(np.ceil((x - grid.x0) / grid.step), i0, i1).astype(np.int64) - i0
    width = i1 - i0 + 1
    count = np.bincount((row - j0) * width + col, minlength=(j1 - j0) * width).reshape(j1 - j0, width)
    inside = (np.cumsum(count, axis=1) & 1).astype(bool)[:, :-1]
    return slice(j0, j1), slice(i0, i1), inside


def rasterize(geoms, grid=NODES):
    """Boolean raster: samples inside any of the (multi)polygons (holes respected)."""
    out = np.zeros(grid.shape, dtype=bool)
    for g in np.atleast_1d(np.asarray(geoms, dtype=object)):
        w = _parity(g, grid)
        if w:
            out[w[0], w[1]] |= w[2]
    return out


def paint(out, geoms, values, grid=NODES):
    """Paint polygons into an existing raster in the given order (later wins)."""
    for g, v in zip(geoms, values):
        w = _parity(g, grid)
        if w:
            out[w[0], w[1]][w[2]] = v
    return out


def distance_to_mask(mask, step=world.STEP):
    """Distance in metres from every sample to the nearest True sample (0 on it)."""
    return ndi.distance_transform_edt(~mask) * step


def distance_to_lines(lines, grid=NODES, max_distance=100.0, mask=None):
    """Exact distance from samples to line work, inf beyond max_distance.

    Also returns the index of the nearest geometry (-1 beyond). `mask` limits the samples.
    """
    lines = np.asarray(lines, dtype=object)
    dist = np.full(grid.shape, np.inf, dtype=np.float64)
    near = np.full(grid.shape, -1, dtype=np.int64)
    cand = rasterize(shapely.buffer(lines, max_distance + grid.step, quad_segs=4), grid)
    if mask is not None:
        cand &= mask
    if not cand.any():
        return dist, near
    pts = shapely.points(grid.points(cand))
    tree = shapely.STRtree(lines)
    (pi, li), d = tree.query_nearest(pts, max_distance=max_distance, return_distance=True, all_matches=False)
    j, i = np.nonzero(cand)
    dist[j[pi], i[pi]] = d
    near[j[pi], i[pi]] = li
    return dist, near


def height_at(height, x, z, grid=NODES):
    """Height of the triangulated terrain (DESIGN 6.3 R4) at world points (vectorised)."""
    fx = (np.asarray(x, dtype=np.float64) - grid.x0) / grid.step
    fz = (np.asarray(z, dtype=np.float64) - grid.z0) / grid.step
    i = np.clip(np.floor(fx), 0, grid.w - 2).astype(np.int64)
    j = np.clip(np.floor(fz), 0, grid.h - 2).astype(np.int64)
    u, v = np.clip(fx - i, 0, 1), np.clip(fz - j, 0, 1)
    h00, h10 = height[j, i].astype(np.float64), height[j, i + 1].astype(np.float64)
    h01, h11 = height[j + 1, i].astype(np.float64), height[j + 1, i + 1].astype(np.float64)
    return np.where(u + v <= 1, h00 + u * (h10 - h00) + v * (h01 - h00),
                    h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11))


def zero_contour(height, grid=NODES):
    """The y = 0 line of the triangulated field as (n, 2, 2) segments, x and z."""
    h = height.astype(np.float64)
    out = []
    j, i = np.nonzero(ndi.maximum_filter(h > 0, 3) & ndi.maximum_filter(h <= 0, 3))
    ok = (j < grid.h - 1) & (i < grid.w - 1)
    j, i = j[ok], i[ok]
    for tri in (((0, 0), (1, 0), (0, 1)), ((1, 1), (0, 1), (1, 0))):          # (di, dj) of the corners
        p = np.stack([np.column_stack([grid.x0 + (i + a) * grid.step, grid.z0 + (j + b) * grid.step]) for a, b in tri], axis=1)
        v = np.stack([h[j + b, i + a] for a, b in tri], axis=1)
        n = (v > 0).sum(1)
        for k in range(3):                                                    # corner k alone on its side
            one = v[:, k] > 0
            m = np.where(one, n == 1, n == 2)
            q = []
            for o in ((k + 1) % 3, (k + 2) % 3):
                t = v[m, k] / (v[m, k] - v[m, o])
                q.append(p[m, k] + t[:, None] * (p[m, o] - p[m, k]))
            out.append(np.stack(q, axis=1))
    out = np.concatenate(out)
    return out[np.hypot(*(out[:, 1] - out[:, 0]).T) > 1e-6]


def nearest(raster, x, z, grid=NODES):
    """Value of the nearest sample (the rule of world.coverAt)."""
    i = np.clip(np.floor((np.asarray(x) - grid.x0) / grid.step + 0.5), 0, grid.w - 1).astype(np.int64)
    j = np.clip(np.floor((np.asarray(z) - grid.z0) / grid.step + 0.5), 0, grid.h - 1).astype(np.int64)
    return raster[j, i]


def quantise_height(height, sea, scale=world.HEIGHT_SCALE, offset=world.HEIGHT_OFFSET):
    """Height field to the uint16 values of height.png, keeping the sea rule of the format.

    Land nodes get at least v0 + 1 and sea nodes at most v0 - 1 (v0 = height 0).
    `value * scale + offset` is what the game sees. ValueError when a height does not fit.
    """
    v = world.qk(height.astype(np.float64) - offset, 1 / scale)
    v0 = round(-offset / scale)
    v = np.where(sea, np.minimum(v, v0 - 1), np.maximum(v, v0 + 1))
    if v.min() < 0 or v.max() > 65535:
        raise ValueError(f"heights {height.min():.1f}…{height.max():.1f} m do not fit the encoding")
    return v.astype(np.uint16)
