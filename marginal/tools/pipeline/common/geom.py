"""Raw map data in world metres, and small polyline helpers.

    t = geom.load_raw(ctx.raw("base_water"), columns=["subtype", "class"])
    t["geometry"]     -> shapely geometries in world metres (x, z), clipped to nothing:
                         every feature whose geometry intersects the world rectangle
                         grown by `margin`, whole, in file order
"""
import hashlib
import os
import pathlib

import numpy as np
import pyarrow.parquet as pq
import shapely

from . import paths, table, world

_VERSION = b"geom-1"


def project(geoms):
    """Lon/lat geometries to world metres."""
    return shapely.transform(geoms, lambda c: np.column_stack(world.to_local(c[:, 0], c[:, 1])))


def load_raw(path, columns=(), margin=0.0, subtypes=None, classes=None):
    """Load one raw parquet file as a table (common.table) in world metres.

    columns   attribute columns to keep besides `id` and `geometry`; nested values come
              back as lists and dicts
    margin    metres added around the world rectangle for the intersection test
    subtypes, classes   keep only rows whose `subtype` / `class` is in the collection

    The projected geometry of the whole file is cached in `.cache/geom/`, keyed by the
    file's name, size and modification time and by the projection constants.
    """
    path = pathlib.Path(path)
    geoms = _projected(path)
    want = list(dict.fromkeys(["id", *columns, *(["subtype"] if subtypes else []), *(["class"] if classes else [])]))
    attrs = pq.read_table(path, columns=want)
    keep = shapely.intersects(geoms, world.rect(margin))
    for col, allowed in (("subtype", subtypes), ("class", classes)):
        if allowed:
            allowed = set(allowed)
            keep &= np.array([v in allowed for v in attrs.column(col).to_pylist()], dtype=bool)
    index = np.flatnonzero(keep)
    out = {}
    for k in want:
        col = np.empty(len(index), dtype=object)
        for i, v in enumerate(attrs.column(k).take(index).to_pylist()):
            col[i] = v
        out[k] = col
    out["geometry"] = geoms[index]
    return out


def _projected(path):
    st = path.stat()
    key = hashlib.sha256(b"|".join([
        _VERSION, path.name.encode(), str(st.st_size).encode(), str(st.st_mtime_ns).encode(),
        repr((world.LAT0, world.LON0, world.KX, world.KZ)).encode()])).hexdigest()[:16]
    cached = paths.GEOM_CACHE / f"{path.stem}.{key}.parquet"
    if cached.exists():
        return table.load(cached)["geometry"]
    raw = pq.read_table(path, columns=["geometry"]).column("geometry").to_pylist()
    geoms = project(shapely.from_wkb(np.array(raw, dtype=object)))
    paths.GEOM_CACHE.mkdir(parents=True, exist_ok=True)
    tmp = cached.with_suffix(f".{os.getpid()}.tmp")
    table.save(tmp, {"geometry": geoms})
    os.replace(tmp, cached)
    return geoms


def cumlen(coords):
    """Arc length at each vertex of an (n, 2) array, starting with 0."""
    return np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(coords, axis=0).T))])


def point_at(coords, s, cum=None):
    """Points at arc lengths `s` (scalar or array) along a polyline."""
    cum = cumlen(coords) if cum is None else cum
    return np.stack([np.interp(s, cum, coords[:, 0]), np.interp(s, cum, coords[:, 1])], axis=-1)


def substring(coords, s0, s1, cum=None):
    """The part of a polyline between arc lengths s0 < s1, original vertices kept."""
    cum = cumlen(coords) if cum is None else cum
    inside = (cum > s0 + 1e-6) & (cum < s1 - 1e-6)
    ends = point_at(coords, np.array([s0, s1]), cum)
    return np.vstack([ends[:1], coords[inside], ends[1:]])


def direction_at(coords, s, cum=None):
    """Unit direction of the segment containing arc length s."""
    cum = cumlen(coords) if cum is None else cum
    i = int(np.clip(np.searchsorted(cum, s, side="right") - 1, 0, len(coords) - 2))
    d = coords[i + 1] - coords[i]
    return d / max(np.hypot(*d), 1e-12)


def signed_area_xz(coords):
    """1/2 sum(x_i z_i+1 - x_i+1 z_i): NEGATIVE for rings anticlockwise seen from above."""
    x, z = coords[:, 0], coords[:, 1]
    return 0.5 * float(np.sum(x * np.roll(z, -1) - np.roll(x, -1) * z))


def polygons(geoms):
    """Flatten any mix of (multi)polygons and collections to an array of polygons."""
    parts = shapely.get_parts(np.asarray(geoms, dtype=object))
    if (shapely.get_type_id(parts) >= 4).any():
        parts = shapely.get_parts(parts)
    return parts[shapely.get_type_id(parts) == 3]
