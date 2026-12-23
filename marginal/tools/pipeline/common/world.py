"""The projection, the world rectangle and every grid derived from them (DESIGN §3).

This is the only place in the pipeline where these numbers are written down.
World frame: metres, +X east, +Z south (north is -Z), sea level y = 0.
"""
import math

import numpy as np
import shapely

LAT0, LON0 = 38.70, -9.42
KX, KZ = 86991.0, 111010.0                    # metres per degree of longitude / latitude
X_MIN, X_MAX, Z_MIN, Z_MAX = -6500.0, 6000.0, -7000.0, 2500.0

TILE = 500.0
TILES_X, TILES_Z = int((X_MAX - X_MIN) / TILE), int((Z_MAX - Z_MIN) / TILE)
CHUNK_TILES = 5
CHUNKS_X, CHUNKS_Z = math.ceil(TILES_X / CHUNK_TILES), math.ceil(TILES_Z / CHUNK_TILES)

STEP = 5.0                                    # height grid: node-registered, metres
GRID_W, GRID_H = int((X_MAX - X_MIN) / STEP) + 1, int((Z_MAX - Z_MIN) / STEP) + 1
GRID_SHAPE = (GRID_H, GRID_W)                 # numpy shape: [row j (z), column i (x)], row 0 = north
HEIGHT_SCALE, HEIGHT_OFFSET = 0.02, -100.0    # encoding of terrain/height.png


def to_local(lon, lat):
    """Degrees (scalars or arrays, LON FIRST) to world metres (x, z)."""
    return (np.asarray(lon) - LON0) * KX, -(np.asarray(lat) - LAT0) * KZ


def to_geo(x, z):
    """World metres to degrees (lon, lat)."""
    return np.asarray(x) / KX + LON0, -np.asarray(z) / KZ + LAT0


def rect(margin=0.0):
    """The world rectangle as a shapely polygon, grown by `margin` metres."""
    return shapely.box(X_MIN - margin, Z_MIN - margin, X_MAX + margin, Z_MAX + margin)


def tile_of(x, z):
    """Tile indices (ix, iz) of world points, clamped to the world."""
    ix = np.clip(np.floor((np.asarray(x) - X_MIN) / TILE), 0, TILES_X - 1).astype(np.int64)
    iz = np.clip(np.floor((np.asarray(z) - Z_MIN) / TILE), 0, TILES_Z - 1).astype(np.int64)
    return ix, iz


def tile_origin(ix, iz):
    """World position of a tile's north-west corner."""
    return X_MIN + TILE * np.asarray(ix), Z_MIN + TILE * np.asarray(iz)


def quadrant_of(x, z):
    """Quadrant 0..3 of world points inside their tile (0 NW, 1 NE, 2 SW, 3 SE)."""
    x0, z0 = tile_origin(*tile_of(x, z))
    half = TILE / 2
    return (np.asarray(x) >= x0 + half).astype(np.int64) + 2 * (np.asarray(z) >= z0 + half).astype(np.int64)


def chunk_of(x, z):
    """Far-chunk indices (cx, cz) of world points."""
    ix, iz = tile_of(x, z)
    return ix // CHUNK_TILES, iz // CHUNK_TILES


def qk(v, k):
    """The single rounding rule of the data format: floor(v*k + 0.5), as int64 for arrays
    and int for scalars. Raises ValueError on NaN or infinite values."""
    r = np.floor(np.asarray(v, dtype=np.float64) * k + 0.5)
    if not np.all(np.isfinite(r)):
        raise ValueError("qk: NaN or infinite value")
    r = r.astype(np.int64)
    return int(r) if r.ndim == 0 else r
