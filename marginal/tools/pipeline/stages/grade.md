# Stage `grade`

Heights of all roads, the railway and the circuit, the graded terrain, and every deck: DESIGN
§5.8 and §5.2 step 4. Depends on `fetch`, `roads`, `terrain_base`, `streets`.

Records written: `decks` (road, rail, foot, pier). Raster: `height.npy`, float32 on the 5 m nodes,
the final height field (land > 0, sea < 0; sea nodes unchanged but for those within 7 m of a quay or bank that a
road raised, which are lowered so that the waterline stays on the coast).

Tables, in world metres; `edge` is the row number of `roads/edges.parquet`:

| file | columns |
|---|---|
| `edge_heights.parquet` | **for `graph_roads`**: exactly the edges that need `y`: `edge`, `key`, `bridge` (carries a deck: the edge needs the flag `bridge`), `geom`, `y` (one value per vertex of **this** `geom`). Take `geom` from here instead of `edges.parquet` for these edges: it is the same line, with more vertices where only a part of the edge is on a deck, so arc lengths `s` do not change. With `bridge` false: level ≠ 0 without a deck, `y` is the terrain |
| `profiles.parquet` | every edge: `s`, `y` = the solved profile every 5 m or less, decks included. The terrain follows it within centimetres; `heightAt` stays the truth on the ground |
| `rail.parquet` | the railway pieces not `abandoned`: `row` and `key` of `roads/rail.parquet`, `deck` (bool), `geom` (vertex every 5 m or less), `y` = formation level. Pieces meet with equal heights; join them into the two tracks for `rail_tracks` |
| `decks.parquet` | the `decks` records plus `row` = row of `roads/decks.parquet` (−1: pier or a deck made here). Foot decks: `y` is the walking height for path edges |
| `stats.json` | flatness, grades with the worst 20 places, every deck site with clearance, deck and approach grades (%), footbridges with clearance and height of their stairs, offsets |

## Decks that `roads` does not know

- **Over the sea** (plain bridge on sea nodes): the coast road at the Santa Marta cove.
- **Quay roads** so close to the water that the triangles under them reach sea nodes: three
  service roads (the fishing quay, the mole of the bay, the marina) get a slab along that stretch. Nothing passes
  under it, so it is drawn to the height that the road on the ground would have, and a free end is held there:
  a mole ends 1.2 to 2.5 m above the sea. The stage fails when such a slab stands 4 m over its quay.
- **Past a junction**: where a bridge ends at a junction less than 4 m from the road below, the slab runs on into the
  arms. `roads` makes these decks itself now, so this is a safeguard that finds nothing in this release.

These edges have no `bridge` flag in `edges.parquet`; `edge_heights.bridge` says so.
Ends: `cut` where all arms of the node are on decks, `abutment` where the ground takes over, and
`free` where a road deck ends with nothing beyond it, allowed only for a slab along the water (the head of a mole).
A bridge in the map that leads to nothing ends in the air: drop it in `overrides/roads.json` (`drop`).

## Profiles

One height per point every 5 m along every way, one per node. The base of a way is the base terrain, but
never below `terrain_base/shelf.npy`: near the water the ground itself slopes down to zero. Minimised:
`Σ w·offset²·length` from the base terrain, a curvature term on the offset that spreads a change
over about 10 m, and "level with each other" for carriageways that touch or run closer than about
5 m side by side, and for the first 15 m of a deck with another deck beside it (twin bridges start at one height, because
the grid cannot hold a step between them). An approach within 60 m of a bridge is not levelled with the way below.
Weights: motorway, rail and circuit 10, primary 3, others 1. A deck is the straight chord between
its ends, across plain joins too.

Limits: `gradeMax` of the road class, rail 4 %, footways under a bridge 12 %. The limit carries a
finite price: where the ground is steeper over hundreds of metres (Malveira da Serra) a road
exceeds it a little over a longer stretch instead of being cut 20 m deep. Clearances are
unconditional: 6.5 m, 3.5 m over footways, plus 0.2 m reserve, at the crossing and wherever the
lower way is under the slab. The problem is solved with ADMM on one sparse factorisation. If the
grid cannot hold an abutment and a clearance is missed, the clearance asked for is raised and the
solution repeated.

Footbridges take no part in the solution: afterwards each gets the lowest straight chord with 5 m
clearance over the ways below and 0.2 m over the ground, at most 8 % steep.

## Terrain

1. Target per node: the profile heights of the carriageways near it, weighted by
   1/(distance + 0.5)², full within **3 m** of the carriageway edge, then blending to the base over
   a width of **twice the height difference, 12 to 32 m**. (DESIGN proposed the nearest centreline
   and a fixed 15 m: that leaves ridges between parallel streets and walls beside high banks.)
2. The nodes under carriageways are then fitted by least squares so that the triangles of the
   terrain carry the carriageway level across its whole width: samples every 2.5 m at five
   offsets. Within a better-ranked carriageway that one alone counts. The metres shared with a
   deck count most, then the way below a deck within 20 m of its abutment.
3. Under a deck only the lower way and the approaches count.
4. No terrain above the surface of a deck, over its whole width and length and in the metres of its abutments: the
   least change of step 2 that achieves it, solved on the nodes round the decks (ADMM, `_keep_under_slabs`). The
   surface is the chord between the terrain at the two abutments, so both move together.
5. Level ground under every pool, pond, basin and fountain: the corners of all triangles it touches get one height.
   The ground round it follows and returns to its own height at a slope of 10 %.
   Nodes that a carriageway or a deck rests on keep theirs; pools that share a node share a height. Where that leaves
   the rim more than 0.5 m out of level, `surfaces` leaves the pool out.

Decks extend 5 m along the way that continues straightest; their heights there are read from the
finished terrain at every triangle edge, at the decimetre positions that will be stored.

Piers: mapped lines (2.5 m wide) and polygons (centreline and mean width), flat at 1.2 m, cut to
the water plus 1.5 m of landing. A finger starts at the edge of the pier it branches from.
Road slabs are 1 m wider than the carriageway unless another deck is next to them.

## Checks

The stage fails when: a land node is ≤ 0 or a sea node ≥ 0; a deck misses its clearance; a deck
is more than 3.5 cm off the terrain at an abutment, off its edge, or differs from the edge's
heights; a cut end has no matching piece; terrain stands more than 0.15 m above a deck; a road deck
ends in the air; a deck is steeper than its class allows by more than 2 points (5 points for decks under 15 m).

Known limits: the elevation source has no finer relief than about 30 m, so retaining walls between
streets are slopes. Side streets that leave a steep street are tilted at the mouth, because the
main carriageway decides there. Embankments may reach under buildings: `buildings_heights` must
read `grade/height.npy`.
