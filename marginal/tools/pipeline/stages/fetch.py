"""Inputs from the network: elevation tiles, and the map extract when it is missing.

Nothing that exists is downloaded again. The output is one index of the inputs with
their hashes, so stages that read them become stale when an input changes.
Outputs and formats: fetch.md.
"""
import io
import json
import os
from concurrent.futures import ThreadPoolExecutor

import requests
from PIL import Image

import fetch_overture
from common import dem
from common.stage import check, sha_file

NAME = "fetch"
DEPS = []
OVERRIDES = []
ALWAYS = True                         # cheap, and it verifies that the inputs are there


def _download(tile):
    path = dem.tile_path(*tile)
    if path.exists():
        return False
    z, x, y = tile
    for attempt in range(4):
        try:
            r = requests.get(dem.URL.format(z=z, x=x, y=y), timeout=60)
            if r.status_code == 200 and Image.open(io.BytesIO(r.content)).size == (256, 256):
                tmp = path.with_suffix(f".{os.getpid()}.tmp")
                tmp.write_bytes(r.content)
                os.replace(tmp, path)
                return True
        except requests.RequestException:
            if attempt == 3:
                raise
    raise IOError(f"elevation tile {tile}: HTTP {r.status_code}")


def run(ctx):
    done = fetch_overture.ensure(log=ctx.log)
    ctx.log(f"map extract: {len(fetch_overture.TYPES)} files, {len(done)} downloaded")

    ctx.dem.mkdir(parents=True, exist_ok=True)
    tiles = dem.tiles(14) + dem.tiles(10)
    with ThreadPoolExecutor(8) as ex:
        new = sum(ex.map(_download, tiles))
    ctx.log(f"elevation: {len(dem.tiles(14))} z14 tiles and {len(dem.tiles(10))} z10 tiles, {new} downloaded")

    index = {
        "overture": fetch_overture.RELEASE,
        "raw": {t: sha_file(fetch_overture.out_path(t)) for t in fetch_overture.TYPES},
        "dem": {dem.tile_path(*t).name: sha_file(dem.tile_path(*t)) for t in tiles},
    }
    for t in tiles:
        check(dem.decode(dem.tile_path(*t)).shape == (256, 256), f"elevation tile {t} is not 256 x 256")
    (ctx.out / "index.json").write_text(json.dumps(index, indent=1, sort_keys=True) + "\n")
