# Records: what a stage hands to `assemble`

A stage computes in world metres and hands over plain tables. `assemble` does everything
the data format asks for: tiles, quadrants, cutting, clipping, rounding, sorting, ids,
encoding, validation. This file is the contract between the two. The column tables are
printed from the schemas in `common/records.py`, which also check every table when it is
written.

## Writing a table

```python
from common import records

def run(ctx):
    ...
    records.write(ctx, "barriers", {
        "geom": lines,                          # shapely LineStrings, coordinates (x, z)
        "type": ["wall"] * len(lines),          # class NAMES of overrides/classes.json
        "height": heights,                      # metres
    })
```

- A table is a dict of columns, all equally long: lists or numpy arrays. Rows may be in any
  order. An empty table is fine. Each stage writes a section at most once.
- `write` checks names, types, ranges, class names, missing values and geometry, and raises
  `records.RecordError` with section, column and first rows. It writes
  `<stage out>/records/<section>.parquet`.
- `records.read(ctx.dep("graph_roads"), "road_edges")` returns another stage's table as a
  dict of numpy arrays. Missing text and lists are `None`, missing numbers NaN; an optional
  column that was not written is absent. `records.has(dir, section)` and
  `records.sections(dir)` tell what is there. `records.check(section, table)` checks without
  writing.

## Conventions

- **Units.** Metres; world frame of DESIGN §3. Heights are metres above sea level. In
  shapely geometry the second coordinate is **z (south)**, and geometry is always 2D:
  heights go in a separate column `y`, one list per line with one value per vertex.
- **Headings** are compass bearings in **degrees**, clockwise from north, any range:
  `degrees(atan2(dx, −dz))`. Nothing is in radians.
- **Classes and flags** are names. A flag column holds names separated by blanks or a list
  of names; empty or None = no flag.
- **Optional** columns may be left out, and may hold None (NaN for numbers) in single rows.
- **Do not** round, clip to the world, cut at tile or quadrant lines, orient or close
  rings, sort, or number anything. Polygons must be valid (`shapely.make_valid`).
- What lies outside the world rectangle is cut off or dropped by `assemble` and counted in
  its log: `surf`, `kerbs`, `barriers`, `decks`, `trees`, `props`, `parking`, `bld`,
  `facilities`. For graphs, rail, landmarks and anchors it is an error.

## References

A record names another by a text key, because indices exist only after sorting:

| to | key | defined in |
|---|---|---|
| road edge | the `key` of `edges.parquet` of the `roads` stage | `road_edges.key` |
| road node, crossing, signal | any unique text | `road_nodes.key`, `road_crossings.key`, `road_signals.key` |
| direction on an edge | a column `dir`: 0 = travelling a→b, 1 = b→a | |
| railway track | any unique text | `rail_tracks.key` |
| footprint, mass | `<stage>:<id>` | `bld.key`, `bld.mass` |
| landmark, anchor | the content id | `landmarks.id`, `anchors.id` |

A key that the target section does not have is an error. When no stage has written the
target section at all (a partial run), the reference is dropped and the log says
`PARTIAL RUN`: marks without a road graph are left out, decks and props keep their place
and lose the reference.

## How tables of several stages merge

- Any stage may write any section; `assemble` stacks the tables of all stages. So `streets`,
  `surfaces` and `rail` all write `surf`, and `places` writes `bld` and `props` records for
  the invented venues.
- `surf` needs no order between stages: polygons are painted by `layer` of their class, then
  class id. Within one class the order does not matter.
- Keys are unique over all stages, and a mass comes from one stage; a clash is an error that
  names both. Prefix with the stage name.
- Two sections are overlays, joined by key to a table of another stage: `bld_base` to
  `bld.key` and `bld_link` to `bld.mass`.
- The same thing handed over twice under different keys is stored twice. Nothing is
  deduplicated.

`assemble` knows the stages listed in `OPTIONAL` of `stages/assemble.py` (all stages of the
plan). A stage with records that is not in that list is an error, never silently left out.

## Rasters and images

Not tables but files in the stage's output directory. Grid rasters have shape
`(gridH, gridW)`, row 0 = north, sampled at the 5 m nodes.

| file | type | content | when absent |
|---|---|---|---|
| `terrain_base/height.npy` | float | metres; land > 0, sea < 0 | flat land at 1 m |
| `terrain_base/sea.npy` | bool | sea mask; decides the sign of every node | sign of the height |
| `terrain_base/land.parquet` | `common.table` | land polygons of the map | contour of the height grid |
| `grade/height.npy` | float | final graded heights; replaces `terrain_base/height.npy` | |
| `cover/cover.npy` | uint8 | `surface` class id; `sea` exactly where the sea mask is set | `ground` and `sea` |
| `backdrop/height.npy` | float (1024, 1024) | metres at the cell CENTRES of the 80 km square; sea values are ignored | open sea |
| `backdrop/land.npy` | bool (1024, 1024) | land mask of the same cells | |
| `overview/overview.webp` | image, 2500 × 1900 | the finished picture, copied byte for byte (`.jpg`, `.png` also accepted). Lossy WebP: `quality=80, method=6`, no alpha, no metadata, ≤ 1.2 MB | plain picture of the cover classes |

## Tile sections

### `surf` — surface polygons

<!-- table:surf -->
Supplied by: `streets` (carriageway, pavement), `surfaces`, `rail`, any other. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `geom` | Polygon | world m | Polygon or MultiPolygon, holes allowed |
| `cls` | name in `surface` |  | surface class; never `sea` |
| `exact` *optional* | boolean |  | true = already simplified, keep the vertices; default false = `assemble` simplifies to 0.15 m |
<!-- end -->

### `kerbs` — raised-pavement edges

<!-- table:kerbs -->
Supplied by: `streets`. Merge: all tables are concatenated. The pavement ribbon itself is handed over too, as `surf` of class `pavement`.

| column | type | unit | meaning |
|---|---|---|---|
| `geom` | LineString | world m | the asphalt edge, **pavement on the left** of its direction `(dz, −dx)`; a kerb around an island is a closed line, counter-clockwise seen from above |
| `width` | number (0.8…4) | m | pavement width |
<!-- end -->

`assemble` cuts the lines; do not split them except where the width changes.

### `marks` — road markings

<!-- table:marks -->
Supplied by: `marks`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `type` | name in `markType` |  | class |
| `edge` | text |  | `road_edges.key` |
| `s0` | number (0…) | m | start, arc length from node a |
| `s1` | number (0…) | m | end; equal to `s0` for a symbol |
| `o0` | number (-20…20) | m | lateral offset, positive right of a→b. line: offset at `s0`; band: left edge |
| `o1` | number (-20…20) | m | line: offset at `s1`; band: right edge; symbol: equal to `o0` |
| `dir` *optional* | integer (0…1) |  | travel direction: 0 = a→b, 1 = b→a; default 0; always 0 for lines |
<!-- end -->

`s` is measured on the `geom` you read from `road_edges`; `assemble` maps it to the stored,
rounded polyline. Stop lines are 0.5 m deep, give-way lines 0.6 m (`s1 − s0`).

### `bld` — building footprints

<!-- table:bld -->
Supplied by: `buildings` or `buildings_heights`; venue structures from `places`. Key: `key`, unique over all stages. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `key` | text |  | unique id of the footprint, `<stage>:<anything stable>` |
| `mass` | text |  | id of the mass it belongs to, `<stage>:<anything stable>`; a mass comes from one stage |
| `geom` | Polygon | world m | one Polygon, holes allowed, not cut, not clipped |
| `kind` | name in `buildingKind` |  | class |
| `floors` | integer (0…40) |  | storeys above ground; 0 exactly for `canopy` |
| `height` | number (2…150) | m | base to eave (canopy: to the underside of the slab) |
| `roof` | name in `roofType` |  | class |
| `palette` | name in `palette` |  | class |
| `style` | name in `style` |  | class |
| `flags` *optional* | names in `bldFlag` |  | `shop annex blank`; `landmark` and `venue` follow from the two columns below |
| `party` *optional* | list of booleans |  | one per distinct vertex, exterior then interiors in the order of `geom`: the edge STARTING there is a party wall. May be omitted only when no mass has two footprints |
| `base` *optional* | number (-10…1200) | m above sea | ground height; default: `bld_base`, else the lowest graded terrain under the footprint, computed by `assemble` |
| `landmark` *optional* | text |  | `landmarks.id` |
| `venue` *optional* | text |  | `anchors.id` |
<!-- end -->

- A footprint wider than 240 m is cut by `assemble`; hand it over whole.
- Insert the vertices at the ends of every shared wall yourself: an edge is wholly party or
  wholly free. A party edge needs another footprint of the same mass within 0.3 m of its
  midpoint, otherwise the assembly fails. (A wall that only rounding pushes past 0.3 m is
  turned into a free edge and counted in the log.)
- All records of a mass agree in `kind` and `palette` and, annexes aside, in `floors`,
  `roof`, `style`.
- A mass belongs to one stage. The number a mass gets in the data is assigned later;
  other stages name masses by the text id.
- Two ways to hand over buildings, not both (the keys would clash): `buildings` writes `bld`
  and `buildings_heights` adds the heights with `bld_base`; or `buildings` keeps its result
  as an intermediate table and `buildings_heights` writes the complete `bld`.

### `bld_base` — heights of footprints, once the graded terrain exists

<!-- table:bld_base -->
Supplied by: `buildings_heights`. Key: `key`, unique over all stages. Merge: joined to `bld` by `key`; wins over the columns of `bld`.

| column | type | unit | meaning |
|---|---|---|---|
| `key` | text |  | `bld.key` |
| `base` | number (-10…1200) | m above sea | ground height |
| `height` *optional* | number (2…150) | m | replaces `bld.height` |
<!-- end -->

### `bld_link` — masses that belong to a landmark

<!-- table:bld_link -->
Supplied by: `landmark_link`. Key: `mass`, unique over all stages. Merge: joined to `bld` by `mass`: every footprint of the mass gets flag and reference.

| column | type | unit | meaning |
|---|---|---|---|
| `mass` | text |  | `bld.mass` |
| `landmark` | text |  | `landmarks.id` |
<!-- end -->

### `trees` — placed trees

<!-- table:trees -->
Supplied by: `trees`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `x` | number | world m | position, east |
| `z` | number | world m | position, south |
| `species` | name in `treeSpecies` |  | class |
| `scale` | number (0.4…2.5) | ratio | size relative to the species' table, 1 = 100 % |
<!-- end -->

### `props` — point props

<!-- table:props -->
Supplied by: `props`; venue tables and boats from `places`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `type` | name in `propType` |  | class |
| `x` | number | world m | position, east |
| `z` | number | world m | position, south |
| `heading` | number | degrees | compass bearing, clockwise from north; any range |
| `y` *optional* | number (-10…1200) | m above sea | only for props on a deck or afloat (boats: 0) |
| `signal` *optional* | text |  | `road_signals.key`, for `signal` and `signalPed` |
| `group` *optional* | integer (0…2) |  | phase group shown: 0 or 1 vehicles, 2 pedestrians |
| `anchor` *optional* | text |  | `anchors.id` of the venue, for `table` and `venueBoat` |
<!-- end -->

The front of a prop looks along `heading`: a sign faces the driver it is meant for.

### `barriers` — walls, fences, hedges, rails

<!-- table:barriers -->
Supplied by: `barriers`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `geom` | LineString | world m | centre line; a closed line stays closed |
| `type` | name in `barrierType` |  | class |
| `height` | number (0.3…12) | m | above the terrain |
<!-- end -->

### `parking` — parked-car slots

<!-- table:parking -->
Supplied by: `parking`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `kind` | name in `parkingKind` |  | class |
| `x` | number | world m | position, east |
| `z` | number | world m | position, south |
| `heading` | number | degrees | where the nose points; compass bearing |
| `y` *optional* | number (-10…1200) | m above sea | only for slots on a deck |
<!-- end -->

### `decks` — bridge slabs, footbridges, piers

<!-- table:decks -->
Supplied by: `grade`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `geom` | LineString | world m | centreline, abutment extensions included; one road edge per `road` deck |
| `y` | list of numbers | m above sea | top surface, one per vertex |
| `kind` | name in `deckKind` |  | class |
| `width` | number (1…40) | m | full width |
| `end_a` | name in `deckEnd` |  | state of the first vertex's end. `cut` only where the deck goes on in another record (at a road node) |
| `end_b` | name in `deckEnd` |  | state of the last vertex's end |
| `edge` *optional* | text |  | `road_edges.key`, for every `road` deck |
<!-- end -->

- Draw the line `deckAbutment` (5 m) past each abutment, along the edge that follows (straight
  on where the turn is sharp). On those metres the deck must lie on the graded terrain: the
  check on the stored files allows 0.06 m, and rounding `y` to decimetres already uses up to
  0.05. Grade the terrain to the deck's own profile there: every grid node within about 9 m of
  those metres, because the terrain is interpolated between nodes 5 m apart. A trial with
  every road deck of the `roads` stage passed that way, with level abutments.
- One `road` record per road edge: cut at road nodes, `cut` on both sides, and give both
  pieces the same vertex and height. Cuts at quadrant lines are not yours.
- A pier is flat at 1.2 m. The heights of a road deck equal `road_edges.y` of its edge. That
  column is written by `graph_roads`, not by `grade`: `grade` passes the heights on in a table
  of its own (edge key, one value per vertex of `geom` in `edges.parquet`; see `grade.md`).
- In a run without `road_edges` the reference is dropped, and nothing compares a deck with
  its edge (position, heights, flag, cuts at nodes). A stage that runs before `graph_roads`
  exists checks that itself.

### `rail` (tile section)

No table. The pieces are cut from `rail_tracks`.

## `roads.json`

`names` has no table: it is collected from `road_edges.name` and `rail_stations.name`.

### `road_nodes` — nodes of the road graph

<!-- table:road_nodes -->
Supplied by: `graph_roads`. Key: `key`, unique over all stages. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `key` | text |  | unique id |
| `x` | number | world m | position, east |
| `z` | number | world m | position, south |
| `flags` *optional* | names in `nodeFlag` |  | only `garage` matters; `worldEdge`, `ring`, `signal` are derived |
<!-- end -->

### `road_edges` — edges of the road graph

<!-- table:road_edges -->
Supplied by: `graph_roads`. Key: `key`, unique over all stages. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `key` | text |  | the edge key of the `roads` stage; every other section refers to it |
| `seg` | text |  | source segment id; first sort key of the edge order |
| `t0` | number (0…1) | 0…1 | start fraction on the segment; second sort key |
| `a` | text |  | `road_nodes.key` |
| `b` | text |  | `road_nodes.key` |
| `geom` | LineString | world m | from a to b, both ends included (within 0.1 m of the nodes) |
| `cls` | name in `roadClass` |  | class |
| `name` *may be None* | text |  | street name, or None |
| `lanes_f` | integer (1…4) |  | lanes a→b |
| `lanes_b` | integer (0…4) |  | lanes b→a; 0 = one-way |
| `speed` | integer (0…120) | km/h | limit; 0 = none |
| `width` | number (2.8…20) | m | fitted carriageway width |
| `flags` | names in `edgeFlag` |  | `bridge tunnel link roundabout unpaved private deadEnd narrow garage circuit`; `oneway` and `worldEdge` are derived |
| `level` | integer (-3…3) |  | 0 = ground |
| `y` *optional* | list of numbers | m above sea | road surface, one per vertex of `geom`; exactly for edges with flag `bridge` or level ≠ 0 |
<!-- end -->

- Take the columns from `edges.parquet` of the `roads` stage as they are and add `y` for
  bridges and every edge with level ≠ 0, also those below ground level or without a deck.
  Where `grade` built a deck on an edge that has neither (stages/roads.md, plain bridges),
  add the flag `bridge` too: a road deck is only valid on an edge with flag or level.
- The control a driver meets at each end (`ctlF`, `ctlR`) is not handed over: `assemble`
  derives it from signals, `road_controls`, flags and class ranks (stages/assemble.md).

### `road_turns` — forbidden transitions

<!-- table:road_turns -->
Supplied by: `graph_roads`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `from_edge` | text |  | `road_edges.key` |
| `from_dir` | integer (0…1) |  | travel direction: 0 = a→b, 1 = b→a |
| `to_edge` | text |  | `road_edges.key` |
| `to_dir` | integer (0…1) |  | travel direction: 0 = a→b, 1 = b→a |
<!-- end -->

### `road_controls` — give-way and stop points

<!-- table:road_controls -->
Supplied by: `graph_roads`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `edge` | text |  | `road_edges.key` |
| `dir` | integer (0…1) |  | direction that must obey; travel direction: 0 = a→b, 1 = b→a |
| `s` | number (0…) | m | position of the line, from node a in both directions |
| `kind` | name in `control` |  | `giveWay` or `stop` |
<!-- end -->

A record is only allowed where the rule of the road can be give-way or stop: not on a
forbidden direction, at a dead end, on a ring edge or at a junction with a signal; at the
entry of a ring only `giveWay`. One kind per direction of an edge. Anything else fails with the
edge key: drop such points in the stage.

### `road_signals` — traffic signals

<!-- table:road_signals -->
Supplied by: `graph_roads`. Key: `key`, unique over all stages. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `key` | text |  | unique id; signal props refer to it |
| `kind` | name in `signalKind` |  | class |
| `node` *optional* | text |  | `road_nodes.key`, for `junction` |
| `crossing` *optional* | text |  | `road_crossings.key`, for `crossing` |
<!-- end -->

### `road_signal_approaches` — phase groups of junction signals

<!-- table:road_signal_approaches -->
Supplied by: `graph_roads`. Merge: all tables are concatenated. Exactly every permitted directed edge arriving at the node, once. Crossing signals need no rows.

| column | type | unit | meaning |
|---|---|---|---|
| `signal` | text |  | `road_signals.key` of a junction signal |
| `edge` | text |  | `road_edges.key` |
| `dir` | integer (0…1) |  | travel direction: 0 = a→b, 1 = b→a |
| `group` | integer (0…1) |  | phase group |
<!-- end -->

### `road_crossings` — pedestrian crossings of a road

<!-- table:road_crossings -->
Supplied by: `graph_roads`. Key: `key`, unique over all stages. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `key` | text |  | unique id; path edges and signals refer to it |
| `edge` | text |  | `road_edges.key` |
| `s` | number (0…) | m | from node a |
| `flags` *optional* | names in `crossingFlag` |  | `marked island synthetic`; `signal` is derived |
<!-- end -->

### `road_bus_stops` — bus stops

<!-- table:road_bus_stops -->
Supplied by: `graph_roads`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `edge` | text |  | `road_edges.key` |
| `s` | number (0…) | m | from node a |
| `flags` *optional* | names in `busStopFlag` |  | `left` of a→b (default right), `shelter` |
<!-- end -->

### `rail_tracks` — whole railway tracks

<!-- table:rail_tracks -->
Supplied by: `rail` (heights from `grade`). Key: `key`, unique over all stages. Merge: all tables are concatenated. `assemble` cuts the tile section `rail` from these; nothing else to hand over.

| column | type | unit | meaning |
|---|---|---|---|
| `key` | text |  | unique id |
| `geom` | LineString | world m | whole track inside the world rectangle |
| `y` | list of numbers | m above sea | formation level, one per vertex |
<!-- end -->

### `rail_stations` — stopping points

<!-- table:rail_stations -->
Supplied by: `rail`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `track` | text |  | `rail_tracks.key` |
| `s` | number (0…) | m | platform centre, along the track |
| `name` | text |  | station name by locality |
<!-- end -->

## `paths.json`

### `path_nodes` — nodes of the pedestrian graph

<!-- table:path_nodes -->
Supplied by: `graph_paths`. Key: `key`, unique over all stages. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `key` | text |  | unique id |
| `x` | number | world m | position, east |
| `z` | number | world m | position, south |
<!-- end -->

### `path_edges` — edges of the pedestrian graph

<!-- table:path_edges -->
Supplied by: `graph_paths`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `a` | text |  | `path_nodes.key` |
| `b` | text |  | `path_nodes.key` |
| `geom` | LineString | world m | from a to b, both ends included |
| `kind` | name in `pathKind` |  | class |
| `width` | number (0.8…12) | m | walkable width |
| `crossing` *optional* | text |  | `road_crossings.key`; required for kind `crossing`, allowed for `underpass` |
| `y` *optional* | list of numbers | m above sea | walking height, one per vertex; only for edges on a deck or leading up to one |
<!-- end -->

Hand over each edge once, in either direction.

## Far buildings

### `far` — one simplified outline per mass

<!-- table:far -->
Supplied by: `far_buildings`. Key: `mass`, unique over all stages. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `mass` | text |  | `bld.mass` |
| `geom` | Polygon | world m | outline, 3…8 vertices, no holes |
| `base` | number (-10…1200) | m above sea | ground height (rounded down) |
| `height` | number (0…255) | m | base to the top of the prism: eave plus half the roof rise |
| `tone` | name in `palette` |  | palette of the mass |
| `area` | number (0…) | m² | footprint area of the mass; under 20 m² the record is not written |
<!-- end -->

Only for masses that `bld` has; others are dropped and logged.

## `places.json`

### `zones` — named areas

<!-- table:zones -->
Supplied by: `places`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `name` | text |  | shown on the HUD |
| `kind` | name in `zoneKind` |  | class |
| `x` | number | world m | label point, east |
| `z` | number | world m | label point, south |
| `geom` *may be None* | Polygon | world m | the FULL division polygon, neither clipped nor simplified; None = point zone |
<!-- end -->

The area that decides which zone wins is that of the full polygon, so do not clip it.

### `landmarks` — curated landmarks

<!-- table:landmarks -->
Supplied by: `places`. Key: `id`, unique over all stages. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `id` | text |  | stable content id, `[a-z0-9_]+` |
| `kind` | name in `landmarkKind` |  | class |
| `name` | text |  | public place name; `''` exactly for generic kinds |
| `x` | number | world m | position, east |
| `z` | number | world m | position, south |
| `radius` | number (1…65535) | m | extent |
<!-- end -->

### `facilities` — typed public points

<!-- table:facilities -->
Supplied by: `places`. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `kind` | name in `facilityKind` |  | class |
| `x` | number | world m | position, east |
| `z` | number | world m | position, south |
| `heading` | number | degrees | from the access point towards the facility; compass bearing |
<!-- end -->

### `anchors` — gameplay positions

<!-- table:anchors -->
Supplied by: `places`. Key: `id`, unique over all stages. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `id` | text |  | `<anchorKind>.<name>` |
| `type` *optional* | name in `meetType` |  | for `meet` anchors |
| `x` | number | world m | position, east |
| `z` | number | world m | position, south |
| `heading` | number | degrees | compass bearing, clockwise from north; any range |
| `y` *optional* | number (-10…1200) | m above sea | only for anchors on a deck |
<!-- end -->

The kind is the prefix of the id; the zone is computed by `assemble`.

## `chart.json`

All three are optional; the defaults need no work from any stage.

### `chart_land` — land polygons of the map

<!-- table:chart_land -->
Supplied by: `chart` (optional); default: `land.parquet` of `terrain_base`, else derived from the height grid. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `geom` | Polygon | world m | mainland and islets |
<!-- end -->

### `chart_beach` — beach polygons of the map

<!-- table:chart_beach -->
Supplied by: `chart` (optional); default: `sand` and `dune` of `surf` within 40 m of the sea. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `geom` | Polygon | world m | class |
<!-- end -->

### `chart_depth` — depth contours

<!-- table:chart_depth -->
Supplied by: `chart` (optional); default: contours of the height grid. Merge: all tables are concatenated.

| column | type | unit | meaning |
|---|---|---|---|
| `geom` | LineString | world m | a closed contour is a closed line |
| `level` | integer (-10…-2) | m | −2, −5 or −10 |
<!-- end -->

## Trying it

```
.venv/bin/python tools/pipeline/run.py <your stages> assemble --out .cache/out_<task>/
.venv/bin/python -m tools.pipeline.common.validate .cache/out_<task>
node tools/pipeline/check_with_loader.mjs .cache/out_<task>
```

The first command already validates; a failed run leaves the data root as it was and the
rejected files in `.cache/stage/assemble/root/`, until the next `assemble` of anybody on
the same stage directory. `assemble` reads whatever every stage last wrote there, so a bad
table of another stage makes your run fail too; the message names stage and section. To work
apart, use a stage directory of your own (README, "Several people at once"). Missing sections
are fine: the log says `PARTIAL RUN` or `PARTIAL DATA`, and both checks leave out the rules
that need them.
A complete example of every section is `assemble/synthetic.py`.
