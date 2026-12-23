"""Tables on disk: one parquet file of equally long columns, some of them geometry.

    table.save(path, {"id": ids, "name": names, "geometry": geoms, "nodes": list_of_lists})
    t = table.load(path)          t["geometry"] -> numpy array of shapely geometries

In memory a table is a dict of columns: numpy arrays for numbers and booleans, object
arrays for strings (None allowed) and per-row lists (each a numpy array or list),
object arrays of shapely geometries for geometry columns (stored as WKB, listed in the
file's metadata). The bytes are a function of the content only.
"""
import json

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import shapely


def save(path, columns):
    """Write a dict of columns. Raises ValueError when the lengths differ."""
    n = {k: len(v) for k, v in columns.items()}
    if len(set(n.values())) > 1:
        raise ValueError(f"{path}: column lengths differ: {n}")
    arrays, geometry = {}, []
    for k, v in columns.items():
        first = next((x for x in v if x is not None), None)
        if isinstance(first, shapely.Geometry):
            geometry.append(k)
            arrays[k] = pa.array(shapely.to_wkb(np.asarray(v, dtype=object)), type=pa.binary())
        elif isinstance(v, np.ndarray) and v.dtype != object:
            arrays[k] = pa.array(v)
        else:
            arrays[k] = pa.array(list(v))
    t = pa.table(arrays).replace_schema_metadata({b"geometry": json.dumps(geometry).encode()})
    pq.write_table(t, path, compression="zstd")


def load(path, columns=None):
    """Read a table written by `save` (optionally only some columns)."""
    t = pq.read_table(path, columns=columns)
    geometry = json.loads((t.schema.metadata or {}).get(b"geometry", b"[]"))
    out = {}
    for k in t.column_names:
        c = t.column(k)
        if k in geometry:
            out[k] = shapely.from_wkb(np.array(c.to_pylist(), dtype=object))
        elif pa.types.is_primitive(c.type) and c.null_count == 0:
            out[k] = c.to_numpy()
        else:
            out[k] = np.empty(len(c), dtype=object)
            rows = c.to_pylist()
            for i, x in enumerate(rows):
                out[k][i] = x
    return out


def rows(t, names=None):
    """Iterate a table as dicts (for small tables)."""
    names = names or list(t)
    for i in range(len(next(iter(t.values()), []))):
        yield {k: t[k][i] for k in names}


def take(t, index):
    """The rows selected by a boolean mask or index array, as a new table."""
    index = np.asarray(index)
    return {k: v[index] for k, v in t.items()}
