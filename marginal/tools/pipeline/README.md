# World-data pipeline

Turns the raw map extract and elevation tiles into the files under `data/`.

- What the data means: `docs/DESIGN.md` §5. How it is encoded: `docs/DATA_FORMAT.md`.
- What a stage hands to `assemble`: `RECORDS.md`.
- What each stage writes for other stages: `stages/<name>.md`.

## Run

From the project root:

```
.venv/bin/python tools/pipeline/run.py fetch terrain_base roads      named stages
.venv/bin/python tools/pipeline/run.py all --out .cache/out_mine/    everything, own data root
.venv/bin/python tools/pipeline/run.py --list                        stages, dependencies, state
```

| option | effect |
|---|---|
| `--out DIR` | data root that `assemble` writes; default `data/` |
| `--jobs N` | with `all`: that many stages at the same time (default 2), each in its own process; the lines of their logs mix. The output does not depend on it |
| `--force` | run the named stages even when their output is current |
| `--deps` | also refresh dependencies that are out of date |
| `--stage-dir DIR` | keep stage outputs in DIR instead of `.cache/stage` (clean runs, tests) |
| `--overrides DIR` | read authored inputs from DIR instead of `overrides/` |
| `--hashes` | print the output hash of the named stages; runs nothing |

The exit code is 0 on success and 1 on failure.

**Which stages run.** The named ones, in dependency order (`all` = every stage file).
A dependency you did not name runs only if it has no complete output. If it has output
that is out of date it is used as it is and a `WARNING` line says so; `--deps` refreshes
it. An `OPTIONAL` stage never runs unless you name it; a `WARNING` says when its output is
out of date. The output of a stage whose file was renamed or deleted is not read any more.

**When a stage is skipped.** A stage is `current` when nothing it depends on changed:
its own file and every pipeline module it imports (found by reading the import
statements, transitively), `classes.json` and the override files it declares, the raw
files it opened last time, the output hashes of its `DEPS` and `OPTIONAL` stages, and
the versions of Python, numpy, scipy, shapely, GEOS and pyarrow. Editing an output file
by hand also makes it run again. `fetch` and `assemble` always run. What this cannot
see: a module imported by a computed name, and files read by a path you build yourself.
Reach inputs only through `ctx`.

**Several people at once.** Runs lock the stage they write and the stages they read, so
parallel runs on the same stage directory wait for each other. While others work, give
`assemble` your own `--out`, never `data/`, and name only your own stages: `all` and
`--force` on somebody else's stage make everything behind it out of date. To keep apart from
unfinished output of others, copy the finished stages and work there (the copy stays
`current` only with `cp -a`):

```
cp -a .cache/stage .cache/stage_mine
.venv/bin/python tools/pipeline/run.py mystage assemble --stage-dir .cache/stage_mine --out .cache/out_mine/
```

An empty `--stage-dir` works too: missing `DEPS` run first (about 20 s for the first three
stages); `OPTIONAL` ones, `terrain_base` for `assemble` among them, only when named.

## Check the result

```
.venv/bin/python -m tools.pipeline.common.validate data        every rule of DATA_FORMAT 13
node tools/pipeline/check_with_loader.mjs data                 the game's loader and its own validator
.venv/bin/python tools/pipeline/qa.py                          the sections against each other, whole world
node --test tests/unit/pipeline.data.test.mjs                  loader, routes, zones, budgets (MARGINAL_DATA = other root)
.venv/bin/python tools/pipeline/list_names.py                  every string that ships → .cache/review/names.txt
.venv/bin/python tools/preview/render.py --layers data --data data --place all --out DIR     the stored files as pictures
```

`qa.py` looks at what the format does not demand: nothing on a carriageway, in a building or in the sea
that does not belong there, streets on their surface, kerbs on its edge, marks outside junctions, no ground through a deck and no deck in the air, level ground under pools, roads above
the sea, the waterline on the mapped coast. `--all` lists every place, `--json FILE` writes the figures.

Names are corrected or removed in `overrides/names.json` (streets, zones).

## Write a stage

One file `stages/<name>.py`. Nothing else needs editing; files whose name starts with `_`
are helpers, not stages.

```python
"""One line: what it produces. Outputs: streets.md."""
import numpy as np
from common import classes, geom, raster, records, table, world
from common.stage import check

NAME = "streets"                    # equals the file name
DEPS = ["roads", "terrain_base"]    # stages whose output run() reads
OPTIONAL = ["grade"]                # read only if present
OVERRIDES = ["roads.json"]          # override files run() reads; leave out = all of them

def run(ctx):
    edges = table.load(ctx.dep("roads") / "edges.parquet")
    height = np.load(ctx.dep("terrain_base") / "height.npy")
    with ctx.timer("something slow"):
        ...
    table.save(ctx.out / "areas.parquet", {"cls": names, "geom": polygons})
    records.write(ctx, "kerbs", {...})                   # see RECORDS.md
    check(len(polygons) > 0, "no carriageway areas")     # raises StageError
```

`NAME`, `DEPS`, `OPTIONAL`, `OVERRIDES` and `ALWAYS` (default `False`; `True` = never
skipped) must be literals: the runner reads them without importing the file.

| `ctx` member | meaning |
|---|---|
| `ctx.out` | `Path` of `.cache/stage/<NAME>/`, empty when `run` starts |
| `ctx.dep(name)` | output directory of a stage in `DEPS` or `OPTIONAL`; raises for any other, or when it has no output |
| `ctx.has(name)` | whether such a stage has complete output |
| `ctx.raw(key)` | path of `.cache/raw/raw_<key>.parquet`, for example `"base_land_use"` |
| `ctx.overrides` | `Path` of the authored inputs |
| `ctx.dem` | `Path` of the elevation tiles; normally use `common.dem` |
| `ctx.data_out` | the data root; raises unless the stage is `assemble` |
| `ctx.log(msg)`, `with ctx.timer(label):` | one log line; a timed block |

Rules: write only under `ctx.out`; same input, same bytes (no clock, no unseeded random
numbers, sort before iterating over sets); check your own invariants at the end; put no
timings or paths into output files; add `stages/<name>.md` for whatever others read.

Import pipeline modules as `from common import …`: `run.py` puts `tools/pipeline` on the
path. A script of your own does the same with
`sys.path.insert(0, "tools/pipeline")`.

## `common` reference

World frame everywhere: metres, +X east, +Z south, coordinates as `(x, z)`. In shapely
geometries `z` is the second coordinate (shapely calls it `y`). Because +Z points south,
shapely's "counter-clockwise" is clockwise seen from above; `geom.signed_area_xz` is
negative for rings that are anticlockwise seen from above.

| module | contents |
|---|---|
| `world` | `X_MIN X_MAX Z_MIN Z_MAX`, `TILE TILES_X TILES_Z CHUNK_TILES CHUNKS_X CHUNKS_Z`, `STEP GRID_W GRID_H GRID_SHAPE`, `HEIGHT_SCALE HEIGHT_OFFSET`, `LAT0 LON0 KX KZ`; `to_local(lon, lat)`, `to_geo(x, z) → (lon, lat)`, `rect(margin)`, `tile_of`, `tile_origin`, `quadrant_of`, `chunk_of`, `qk(v, k)` (the only rounding rule; `encode` re-exports it) |
| `classes` | `id(enum, name)`, `name(enum, id)`, `names(enum)`, `ids(enum)`, `entry(enum, name_or_id)`, `mask(enum, *flags)`, `flags(enum, value)`, `table()` |
| `geom` | `load_raw(path, columns, margin, subtypes, classes)`: raw features meeting the world, whole, in metres; `project`; polyline helpers `cumlen`, `point_at`, `direction_at`, `substring`; `signed_area_xz`; `polygons(geoms)` flattens to single polygons |
| `table` | `save(path, columns)`, `load(path, columns=None)`, `rows(t)`, `take(t, index)`: parquet tables as dicts of columns, geometry included |
| `raster` | `Grid`, `NODES` (the 5 m node grid), `zero_contour(height)` (the waterline of the triangles), `rasterize(geoms, grid)`, `paint(out, geoms, values, grid)`, `distance_to_mask`, `distance_to_lines(lines, grid, max_distance, mask) → (distance, index)`, `height_at(height, x, z)` (triangulated, DESIGN §6.3 R4), `nearest(raster, x, z)`, `quantise_height(height, sea)` |
| `dem` | `mosaic(14 or 10).sample(x, z)`: raw elevation, bilinear; the z10 mosaic covers the backdrop square |
| `network` | `load(path)` → `Segment` objects with `at(s)` (level, bridge, tunnel, one-way, … at an arc length), `part`, `point`, `direction`, `interval`; `circuit(data)` |
| `separation` | crossings without a connector, decks, site clusters (used by `roads`) |
| `rng` | `hash32(*ints)`, `hash32_array(*columns)`, `unit(*columns)` in 0…1, `hash_string(s)`, `mulberry32(seed)` |
| `stage` | `check(condition, message)`, `StageError`; the runner |
| `paths` | fixed project locations |
| `records`, `encode`, `validate` | task PA: see `RECORDS.md` |

Rasters have shape `(GRID_H, GRID_W)`, row 0 = north, column 0 = west; sample (row j,
column i) lies at `x = X_MIN + 5·i`, `z = Z_MIN + 5·j`. `rasterize` marks samples inside
a polygon. For a cell-registered raster use `Grid.cells(x_min, z_min, step, w, h)`.

Projected raw geometry is cached in `.cache/geom/`; it may be deleted at any time.

## Preview

```
P=".venv/bin/python tools/preview/render.py"
$P --layers terrain,roads --world --out tests/out/pipeline/p1
$P --layers terrain,raw_buildings,ways,roads --place cascais_bay autodromo --mpp 0.25 --out DIR
$P --layers roads --at -120,340 --mpp 0.1 --size 1200x800 --out one.png --opt ids
$P --list-layers        $P --list-places
```

`--place all` renders every place of `tools/preview/gazetteer.json`; `--geo LAT,LON`
centres on degrees; `--stage-dir` and `--data` choose other inputs; `--opt` passes words
to the layers. North is up. The default scale is 0.25 m per pixel (5 for `--world`).

| layer | shows | options |
|---|---|---|
| `terrain` | shaded height field (`grade` if present, else `terrain_base`) and coastline | `base`, `slope`, `contours` |
| `raw_buildings` | raw footprints in grey, canopies lighter | |
| `ways` | footways blue, paths green, steps red, pedestrian light blue, tracks brown, railway black | |
| `roads` | roads by class at fitted width, one-way arrows, roundabout rings teal, deck edges as black lines, separation points (green deck, blue footbridge, violet underpass, red at grade), dropped garage tunnels brown, passages magenta | `ids`, `names`, `nodes`, `width` (orange narrowed, red minimum) |
| `data` | the assembled data root decoded and drawn as one picture; coastline red, stored waterline blue | `heights` (1 m contours, decks coloured by their height above the ground with labels deck/ground, magenta = ground through the deck), `nograph`, `noanchors`, `notrees`, `nobuildings`, `roofs`, `names` |

A layer is one file `tools/preview/layers/<name>.py`, found by its file name:

```python
"""One line for --list-layers."""
ORDER = 30                      # low = drawn first; terrain 0, raw_buildings 20, ways 35, roads 40

def draw(cv, src):
    t = src.table("streets", "areas.parquet")            # stage output, cached
    cv.polygons(t["geom"], fill=[src.color("surface", c) for c in t["cls"]], outline="#333333")
```

`src` (`source.py`): `has(stage)`, `stage(name)` → path, `table(stage, file)`,
`array(stage, file)`, `raw(key, columns=(…), classes=(…))` (tuples, not lists),
`json(file)` from the `--data` root, `data`, `options`, `color(enum, name)`.

`cv` (`canvas.py`), all in world metres: `polygons(geoms, fill, outline, alpha)`,
`lines(geoms, color, width, min_px, alpha)`, `points(xz, color, radius_px)`,
`arrows(xz, direction, color, size_px)`, `text([(x, z, string)], …)`,
`raster(rgb, alpha)`, `pixel_centres()`, `visible(geoms)`, `window`, `mpp`. Colours and
widths may be one value or one per geometry. Skip fine detail when `cv.mpp` is large.
