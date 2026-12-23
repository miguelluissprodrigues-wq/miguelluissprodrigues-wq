# Stage `roads`

The road network and everything decided about it before heights are solved: DESIGN §5.6
and §5.8. Depends on `fetch`; reads `overrides/roads.json` and, if present,
`overrides/autodromo.json`.

All files are tables (`common.table.load`). Lengths are metres, `geom` columns are
shapely lines in world metres. **An edge id or node id is a row number** of
`edges.parquet` / `nodes.parquet`; it changes when the network changes. `key` is the
stable string that `RECORDS.md` asks for. Flag columns are names from `classes.json`
separated by blanks (`"link oneway"`), empty for none.

## `edges.parquet`

Sorted by segment id and start; the four circuit edges are last.

| column | meaning |
|---|---|
| `key` | `<segment id>@<start fraction>`, unique |
| `seg`, `t0`, `t1` | source segment and the fractions of its length where the edge starts and ends |
| `a`, `b` | keys of the end nodes; the edge runs a→b, as digitised |
| `ai`, `bi` | the same as node ids |
| `cls` | `roadClass` name |
| `name` | street name or None |
| `lanes_f`, `lanes_b` | lanes a→b and b→a; `lanes_b` 0 = one-way |
| `speed` | km/h, 0 on the circuit |
| `width` | fitted carriageway width |
| `class_width` | width before the corridor fit |
| `flags` | `edgeFlag` names, `oneway` and `worldEdge` included |
| `level` | 0 on the ground, 1 or 2 on a deck, −1 for a lower way mapped below ground under a deck |
| `surface` | `surface` class name: `asphalt`, `cobble`, `parking` (parking aisles), `gravel`, `dirt`, `track` (circuit) |
| `covered` | the street is roofed over (arcade, passage) |
| `deck` | row of `decks.parquet`, or −1. Flag `bridge` is set exactly when this is ≥ 0 |
| `ring` | row of `roundabouts.parquet`, or −1 |
| `length`, `geom` | from node a to node b, both ends included |

For `road_edges` records take `key, seg, t0, a, b, geom, cls, name, lanes_f, lanes_b,
speed, width, flags, level` as they are and add `y` for edges with flag `bridge` or level
≠ 0.

Rules beyond DESIGN §5.6, or where it left room:

- **Splits.** Edges also end where class, link state, covered state, private state or
  paved/unpaved changes. A boundary within 0.5 m of a connector moves onto it.
- **Contraction.** An edge under 0.5 m is removed and its end nodes merged. Vertices less
  than 0.15 m from their neighbour are dropped, so no two are equal in decimetres.
- **`private`** also covers streets closed to all motor traffic, not only
  `as_private` ones: no through traffic belongs there.
- **`garage`** marks a node only where a dropped tunnel leaves a dead end. Where a tunnel
  opened directly onto a street the street node keeps its normal rules; see
  `garages.parquet`.
- **`deadEnd`**: one end has no other edge and is neither at the world border nor a
  garage portal.
- **Widths.** Class width from `classes.roadClass`; a mapped width of at least 4.5 m
  replaces it; `overrides/roads.json` replaces both. Then
  `half = clamp(clear distance − 0.3, 1.4, class half)`, measured to footprints that are
  not canopies, not underground and at least 6 m². Decks, tunnels, covered stretches and
  the circuit are not fitted.
- **Lanes.** The table's, lowered until every lane is at least 2.5 m. A motorway with a
  mapped width gets one lane per 3.5 m (up to 4). Two-way under 4.8 m is `narrow`, 1 + 1.

`overrides/roads.json` is `{"rules": [...]}`. A rule selects by `name`, `segment` (id),
`classes` (list) and `oneway` (bool), and sets any of `width`, `lanesF`, `lanesB`,
`speed`, `fit` (`false` = no corridor fit). `why` is required. All matching rules apply,
later ones win. A rule that matches nothing fails the stage unless it says
`"optional": true`. Beside `rules` stands `"drop": [{"segment", "why"}]`: segments of the map that are left out
altogether, today the two ramps to the roof car park of the shopping centre, which is not mapped, so that the ramps
end 6 m above the ground at (1862, −4399) and (1804, −4380).

## `nodes.parquet`

`key` (connector id, or `<segment id>#<fraction>` where no connector exists), `x`, `z`,
`flags` (`worldEdge`, `ring`, `garage`; `signal` is not set here), `degree` (edge ends).
Sorted by z, then x.

## `roundabouts.parquet`

| column | meaning |
|---|---|
| `x`, `z` | centroid |
| `radius` | radius of the circle with the ring's area, on the centreline |
| `area`, `perimeter` | of the centreline polygon |
| `width` | widest carriageway of the ring |
| `name`, `cls` | street name of the ring if any; its best-ranked class |
| `built` | a footprint of 20 m² or more stands inside: a one-way loop around a building, not a traffic island |
| `edges` | edge ids in driving order (anticlockwise seen from above) |

`ring_approaches.parquet`: `edge`, `dir` (0 = arrives at b, 1 = arrives at a), `node`,
`ring` for every permitted direction that enters a ring from outside. Each one gives way.

## Connectors and pedestrian crossings

`connectors.parquet`: `connector` (id), `edge`, `s`: every connector that lies on an
edge. A connector at a node is listed once per edge that ends there. Join it with the
`connectors` lists of `ways.parquet` to tie paths to streets.

`crossings.parquet`: places where people cross a carriageway, sorted by edge and `s`.

| column | meaning |
|---|---|
| `edge`, `s`, `x`, `z` | position |
| `connector` | id when a non-drivable way shares a connector with the inside of the edge, else None |
| `point` | id of the mapped crossing point, else None. Points within 3 m along the edge of a connector are merged with it |
| `flags` | `crossingFlag` names: `marked` (a mapped point that is not tagged unmarked), `signal`, `island`; empty when only a way is mapped |
| `crosses` | True when ways leave on both sides, or a crossing point is mapped. False: a footway that only ends at the street |

Mapped points at a junction are given to the best-ranked edge there, with `s` at its end.

## Grade separation

`separation.parquet`: one row per point where two ways cross without a common connector.

| column | meaning |
|---|---|
| `case` | see below |
| `site` | number of the cluster (points linked by gaps up to 40 m) |
| `x`, `z`, `angle` | position; crossing angle in degrees, 90 = square |
| `upper_kind`, `lower_kind` | `road`, `rail` or `walk` |
| `upper_seg`, `upper_s`, `lower_seg`, `lower_s` | segment and metres from its start |
| `upper_edge`, `lower_edge` | edge id, −1 for rail and walk |
| `lower_width` | corridor width of the lower way (class width; rail 4.0, walk 2.5) |
| `clearance` | required `y_upper − y_lower`; 0 = none |
| `deck` | row of `decks.parquet`, or −1 |

| `case` | DESIGN §5.8 | what to build |
|---|---|---|
| `over` | 6 | road or rail deck over a road or the railway, 6.5 m clear |
| `over_walk` | 6 | road or rail deck over an open footway, 3.5 m clear |
| `footbridge` | 5 | foot deck, 5 m clear, no terrain change |
| `underpass` | 3 | nothing; the pedestrian graph crosses at grade |
| `at_grade` | – | equal levels; service roads and paths that meet the circuit, one path at the railway |

The upper way is the one with the higher `level + ½ bridge − ½ tunnel`.

`decks.parquet`:

| column | meaning |
|---|---|
| `kind` | `road`, `rail`, `foot` |
| `site`, `crossings` | site number; rows of `separation.parquet` (empty for a piece that only continues a neighbouring deck) |
| `edges`, `reversed` | road decks: edge ids in the direction of `geom`, and whether each edge runs against it |
| `segs`, `seg_s0`, `seg_s1` | the source segments and stretches covered |
| `width`, `length`, `geom` | slab width (rail 4.0 and foot 2.5 per track or path), length, centreline |
| `clearance` | the largest one required |
| `end_a`, `end_b` | `deckEnd` name: `cut` = goes on in another deck at that node; else `abutment`, or `stairs` for foot decks |
| `shortfall` | metres by which a junction kept an end short of the wanted 8 m past the lower corridor |

A road or rail deck covers the mapped bridge span and at least the lower corridor (for a street with 4 m for its
pavements) plus 11 m on each side, measured along the deck, or more where it takes that to be 8 m clear at right
angles. The reason is the wall that the game builds: it stands at the foot of the bank, up to 10 m in from the end of
the span, and a 5 m grid needs 7 to 8 m between the height of the deck and a level street. The deck runs on
into the next segment at a plain join. At a junction it ends, and every other arm of the junction starts with a short
deck of its own (the length that was missing, at least 6 m). A footbridge within 9 m of a road deck is as
long as that deck. `geom` has no 5 m abutment extension yet: that
belongs to the deck records of `grade`.

- `garages.parquet` (case 1): dropped service parts below ground: `seg`, `s0`, `s1`,
  `node_a`, `node_b` (node id of the portal on each side, −1 = no edge left there), `geom`.
- `passages.parquet` (case 2): covered or tunnel edges with no way above that run through
  footprints: `edge`, `width` to cut out, `inside` (metres inside), `buildings` (ids),
  `geom`. Covered service roads are included; the edge's flags tell.
- `plain_bridges.parquet` (case 4): `edge`, `geom` of mapped bridges that cross nothing
  known (mostly streams). They have no `bridge` flag and level 0. One of them spans the sea:
  the coast road over the Santa Marta cove, near (-125, 918), edge
  `8089c88a-e121-4ff7-b48b-174447e0e009@0.696219`. It is the only road (8 m) on sea nodes,
  which grading may not lift, so it needs a deck: `grade` makes the deck record and the
  heights, `graph_roads` adds the flag (RECORDS.md, `road_edges`).
- `sites.json`: readable list of the sites with position, cases and way names.

## `ways.parquet` and `rail.parquet`

Non-drivable ways (`footway, path, steps, pedestrian, cycleway, track, bridleway,
unknown`) and railway tracks, clipped to the world and split where level, structure or
subclass changes.

| column | meaning |
|---|---|
| `key`, `seg`, `s0`, `s1` | piece, source segment, stretch of it in metres |
| `cls` | Overture class (rail: `standard_gauge`, `unknown`) |
| `sub`, `surface` | ways only: subclass (`sidewalk`, `crosswalk`) and raw surface |
| `name` | street or line name, or None |
| `level`, `bridge`, `tunnel` | as mapped; `covered` for ways only |
| `underpass` | ways only: the piece passes under a road or the railway (case 3) |
| `abandoned` | rail only: disused track, not part of the line |
| `deck` | row of `decks.parquet`, or −1 |
| `connectors`, `connector_s` | connector ids on the piece and their distance from its start |
| `length`, `geom` | |

The two running tracks are the rail segments named `Linha de Cascais - …`; join their
pieces through shared connectors, or with `shapely.line_merge` over the pieces that are not
`abandoned`: that gives two tracks of 6.43 km. The level crossing at São João do Estoril is a pair of
connectors shared by the tracks and a primary road (x 2914, z −161), not a separation
site.

## The circuit

`overrides/autodromo.json` becomes four one-way edges of class `circuit`: the lap in
three pieces (start line → pit exit → pit entry → start line) and the pit lane. The node
`circuit_start` is the start line, so the edge `circuit@0.000000` begins on it. The
circuit shares no node with the road network; where service roads meet it there are
`at_grade` rows. It is left out of every connectivity figure.

## `stats.json` and checks

Counts by class, flags, cases, component sizes. The stage fails on: fewer than 170
roundabouts or a two-way roundabout edge; a largest component under 97 % of the drivable
length; an edge outside the rectangle; a width out of bounds; NaN; two nodes on the same
decimetre; one-way, narrow or bridge flags that disagree with lanes or decks; an unused
override.

Figures of release 2026-12-16.0: 17 379 edges, 14 034 nodes, 1 074 km drivable, 208
roundabouts. The largest component holds 98.26 %. The rest is 48 fragments; the largest are
the service roads inside the circuit fence (4.8 km), two estates at the northern border
and private estates whose links lie outside the rectangle or are mapped as tracks.
