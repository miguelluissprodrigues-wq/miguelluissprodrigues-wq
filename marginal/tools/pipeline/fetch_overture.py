#!/usr/bin/env python
"""Extract the map data around the world rectangle from the public Overture Maps release.

    .venv/bin/python tools/pipeline/fetch_overture.py [theme/type ...] [--dest DIR]

Writes `.cache/raw/raw_<theme>_<type>.parquet`: every row whose bbox meets BBOX, all
columns, geometry as WKB in lon/lat. Files that exist are left alone, so with a complete
`.cache/raw` nothing is read from the network. Row groups are selected from the parquet
footers' bbox statistics and read with HTTPS range requests; a full extraction transfers
a few hundred megabytes. Output row order is that of the release (file, row group, row).
"""
import argparse
import io
import os
import pathlib
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
import requests

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from common import paths  # noqa: E402

RELEASE = "2026-12-16.0"
BUCKET = "https://overturemaps-us-west-2.s3.amazonaws.com/"
BBOX = (-9.52, 38.66, -9.33, 38.80)          # west, south, east, north; a generous superset
TYPES = [
    "base/bathymetry", "base/infrastructure", "base/land", "base/land_cover", "base/land_use",
    "base/water", "buildings/building", "buildings/building_part", "divisions/division",
    "divisions/division_area", "places/place", "transportation/connector", "transportation/segment",
]
_local = threading.local()


def out_path(typ, dest=paths.RAW):
    """`theme/type` -> path of its extract."""
    return pathlib.Path(dest) / f"raw_{typ.replace('/', '_')}.parquet"


def _get(url, **kw):
    if not hasattr(_local, "session"):
        _local.session = requests.Session()
    for attempt in range(5):
        try:
            r = _local.session.get(url, timeout=120, **kw)
            if r.status_code in (200, 206):
                return r
            error = f"HTTP {r.status_code}"
        except requests.RequestException as e:
            error = str(e)
        time.sleep(1.5 * (attempt + 1))
    raise IOError(f"{url}: {error}")


def list_files(typ):
    """[(key, size)] of the release files of one type, sorted by key."""
    theme, name = typ.split("/")
    params = {"list-type": "2", "prefix": f"release/{RELEASE}/theme={theme}/type={name}/"}
    keys = []
    while True:
        text = _get(BUCKET, params=params).text
        keys += [(k, int(s)) for k, s in re.findall(r"<Contents><Key>([^<]+)</Key>.*?<Size>(\d+)</Size>", text)]
        more = re.search(r"<NextContinuationToken>([^<]+)</NextContinuationToken>", text)
        if not more:
            break
        params["continuation-token"] = more.group(1)
    if not keys:
        raise IOError(f"release {RELEASE} has no files for {typ} (releases are removed after some months)")
    return sorted(k for k in keys if k[0].endswith(".parquet"))


class _RangeFile(io.RawIOBase):
    """A read-only, seekable file over HTTPS range requests."""

    def __init__(self, key, size):
        self.url, self.size, self.pos = BUCKET + key, size, 0

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = offset + (0, self.pos, self.size)[whence]
        return self.pos

    def read(self, n=-1):
        n = self.size - self.pos if n < 0 else min(n, self.size - self.pos)
        if n <= 0:
            return b""
        data = _get(self.url, headers={"Range": f"bytes={self.pos}-{self.pos + n - 1}"}).content
        if len(data) != n:
            raise IOError(f"{self.url}: short read")
        self.pos += n
        return data

    def readinto(self, b):
        d = self.read(len(b))
        b[:len(d)] = d
        return len(d)


def _row_groups(file):
    """Row groups whose bbox statistics meet BBOX."""
    key, size = file
    md = pq.ParquetFile(_RangeFile(key, size), pre_buffer=False).metadata
    col = {md.schema.column(i).path: i for i in range(md.num_columns)}
    hits = []
    for g in range(md.num_row_groups):
        st = [md.row_group(g).column(col[f"bbox.{c}"]).statistics for c in ("xmin", "ymin", "xmax", "ymax")]
        if any(s is None or not s.has_min_max for s in st) or (
                st[0].min <= BBOX[2] and st[1].min <= BBOX[3] and st[2].max >= BBOX[0] and st[3].max >= BBOX[1]):
            hits.append(g)
    return key, size, hits


def _load(hit):
    key, size, groups = hit
    t = pq.ParquetFile(_RangeFile(key, size), pre_buffer=True).read_row_groups(groups)
    b = t.column("bbox").combine_chunks()
    f = {c: pc.struct_field(b, c) for c in ("xmin", "ymin", "xmax", "ymax")}
    keep = pc.and_(pc.and_(pc.less_equal(f["xmin"], BBOX[2]), pc.greater_equal(f["xmax"], BBOX[0])),
                   pc.and_(pc.less_equal(f["ymin"], BBOX[3]), pc.greater_equal(f["ymax"], BBOX[1])))
    return t.filter(keep)


def extract(typ, dest=paths.RAW, log=print):
    """Extract one type; returns its row count."""
    with ThreadPoolExecutor(8) as ex:
        hits = [h for h in ex.map(_row_groups, list_files(typ)) if h[2]]
    with ThreadPoolExecutor(4) as ex:
        parts = [t for t in ex.map(_load, hits) if t.num_rows]
    if not parts:
        raise IOError(f"{typ}: no rows inside {BBOX}")
    t = pa.concat_tables(parts, promote_options="default")
    out = out_path(typ, dest)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(f".{os.getpid()}.tmp")
    pq.write_table(t, tmp, compression="zstd")
    os.replace(tmp, out)
    log(f"{typ}: {t.num_rows} rows from {len(hits)} files")
    return t.num_rows


def ensure(types=TYPES, dest=paths.RAW, log=print):
    """Extract the types that have no file yet; returns the list of those."""
    missing = [t for t in types if not out_path(t, dest).exists()]
    for t in missing:
        extract(t, dest, log)
    return missing


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("types", nargs="*", default=TYPES)
    p.add_argument("--dest", default=paths.RAW)
    a = p.parse_args()
    done = ensure(a.types, a.dest)
    print(f"extracted {len(done)}" if done else "complete; nothing to do")
