# Stage `assemble`

The only writer of the data root. Collects the record tables (`RECORDS.md`) and rasters of
every stage, writes the files of `docs/DATA_FORMAT.md`, reads them back and validates them.
The stages it reads are the literal list `OPTIONAL` in `assemble.py`; a new stage that writes
records must be added there. It depends on no stage: any subset assembles, missing sections are empty, and the log says
`PARTIAL RUN` for everything it had to fill in.

```
.venv/bin/python tools/pipeline/run.py assemble --out .cache/out_x/
.venv/bin/python -m tools.pipeline.common.validate <data root>     exit 1 on any violation
node tools/pipeline/check_with_loader.mjs <data root>              the game's loader + tests/lib/validate-world.mjs
.venv/bin/python tools/pipeline/assemble/selftest.py [case …]      also run by tests/unit/pipeline.assemble.test.mjs
.venv/bin/python -m tools.pipeline.common.records                  refresh the tables of RECORDS.md
```

The files are built in memory, written to `.cache/stage/assemble/root/`, validated there and
only then copied to the data root (manifest removed first, written last). A failed run does
not touch the data root. The stage refuses a data root that holds foreign files.

| module | does |
|---|---|
| `common/records.py` | schemas, checks, reading and writing of tables |
| `common/encode.py` | rounding rule, canonical rings, delta columns, party words, JSON, PNG, build hash |
| `common/validate.py` | independent decoder and all rules of DATA_FORMAT §13; shares no code with the encoder |
| `assemble/spec.py` | world size; tests pass a smaller `Spec` |
| `assemble/inputs.py` | merging of tables, resolution of references |
| `assemble/geometry.py` | the one clip / simplify / cut / round helper set |
| `assemble/tiles.py`, `graphs.py`, `places.py`, `chart.py`, `rasters.py` | the files |
| `assemble/build.py` | order of work, manifest, publishing |
| `assemble/synthetic.py`, `selftest.py` | invented test world and its checks |

## Rules it applies

- Everything is rounded once, in world decimetres; a tile only subtracts its origin, so two
  tiles hold the same integers for a shared vertex.
- Polygons are simplified whole (0.15 m; chart and zones 2 m) before they are cut. Where
  rounding breaks a polygon it is snap-rounded on the same grid; a hole that then touches
  something is pulled back by 0.12–0.5 m or, if that fails, dropped. Rings below 0.05 m²
  vanish.
- The arc length `s` of marks, controls, crossings and stops is measured by the stage on the
  unrounded edge and mapped vertex by vertex to the stored one.
- `ctlF` / `ctlR`, in this order: forbidden direction `noEntry`; dead end, world border or
  garage portal `end`; junction signal `signal`; ring edge `free`; entry of a ring
  `roundabout`; control record `giveWay` / `stop`; degree 2 `free`; otherwise by class rank.
- Node flags `worldEdge` (on the border), `ring`, `signal` and edge flags `oneway`
  (`lanes_b` 0), `worldEdge` (an end on the border), and crossing flag `signal` are derived.

## Readings of DATA_FORMAT where it leaves room

| passage | reading |
|---|---|
| 13.2 `world` bounds multiples of `tileSize` | the fixture's bounds are not; the world's SIZE must be a multiple |
| 7.5 [D 6] against 13.5 "no bounding box above 240 m" | a cut along quadrant lines leaves pieces of 250 m; such a piece is cut again half way |
| 2.7 pieces under 0.3 m dropped | also uncut lines that short. A dropped end piece of a deck passes its end state on |
| 2.7 cut at the world border | the end of a deck there is `cut` and needs no matching piece |
| 8.2 "crossing approach" (`yieldRight`) | another arriving approach of the same best rank that is more than 45° away from head-on; the direction is taken over the last 10 m |
| 8.2 "other approach" | only permitted arriving directions count, not one-way edges that leave |
| 8.2 signal at a node of a ring | `signal` wins over `roundabout` and `free` |
| 8.3 order of `names` | first use by edges in id order, then by stations |
| 8.5, 8.8 order of signals, approaches, tracks, stations | (kind, ref); directed edge; canonical by first vertex; (track, s) |
| 9 direction of a path edge | stored from the lower to the higher node id |
| 10 `height` with `base` rounded down | rounded top minus stored base, so the top is right |
| 11.1 "then `label`" | X, then Z. Polygons of a zone: by first vertex, z then x |
| 11.1 area of a small polygon zone | at least 1, because 0 means point zone |
| 12 beaches | `sand` and `dune` polygons within 40 m of a sea node, 100 m² and more; islets from 25 m², contours from 20 m |
| 13.5 abutment ± 0.05 m | on the stored values, plus 0.01 m for the height raster |
| 13.5 party edge within 0.3 m | on the stored values. An edge that rounding pushes out becomes free; more than 0.45 m is an error |
| 14.4 "by their vertex count" for polygons | all rings together |
| 14.6 centroid of a mass | area-weighted over its stored footprints, holes subtracted, rounded to 1 dm |

## Known limits

- `tests/lib/validate-world.mjs` (called by `check_with_loader.mjs`) reports `13.8 geometry …
  deck … off edge` falsely where a quadrant line cuts a deck inside its 5 m abutment: the
  piece that starts past the end of the edge is measured against the edge. The deck of
  edge `b71b3cdf-…@0.246777` near (2750, -5795) is such a case. `common/validate.py` checks
  these metres against the terrain instead.
- A mark, control or stop on an edge is only checked against that edge, not against
  junction areas.
- That no business name ships (13.1) cannot be seen in the files; the schemas only offer
  text columns for street, zone, station and landmark names.
- At exact ties (a footprint whose centroid lies on a quadrant line to the last bit) another
  implementation may round the centroid to the other side; the validator accepts both.
