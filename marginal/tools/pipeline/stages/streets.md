# Stage `streets`

Carriageway and raised-pavement surfaces, kerb lines, junction areas: DESIGN §5.4. Depends on
`fetch`, `roads`, `terrain_base`; reads the `fit: false` rules of `overrides/roads.json`.

Records written: `surf` (classes `asphalt`, `cobble`, `parking`, `dirt`, `gravel`, `track`,
`pavement`, already simplified, `exact`) and `kerbs`.

All other files are tables (`common.table.load`) in world metres. **`edge` is the row number of
`roads/edges.parquet`.**

| file | columns |
|---|---|
| `edges.parquet` | one row per road edge, same order as `roads/edges.parquet`: `half` = carriageway half-width; `raised` = the whole edge is on a deck, so it has no surface on the ground; `surface`; `clear0`, `clear1` = metres from node a / node b taken up by the junction there. `clear0 + clear1 ≥ length`: the edge lies inside junctions. Where the mapped streets only touch, 0 |
| `blocked.parquet` | `edge`, `s0`, `s1`: every stretch where no mark may be painted, that is where another street's carriageway or a fillet widens the cross-section. Includes the two ends above |
| `junctions.parquet` | `node` (row of `roads/nodes.parquet`), `degree` (at-grade edge ends), `geom`: the junction area of every node with three or more arms, for tests by position |
| `areas.parquet` | `cls`, `area`, `geom`: the surface polygons of the `surf` records |
| `sides.parquet` | where streets have a raised pavement: `edge`, `side` (`left` / `right` of a→b), `s0`, `s1`, `width` (median). Several rows per side when a side street, drive or narrow place interrupts it. Islands are not in it |
| `kerbs.parquet` | `geom`, `width` as in the records, and `island` = row of `islands.parquet`, −1 for street sides |
| `islands.parquet` | `kind` = `roundabout` or `median` (any narrow hole in the carriageway: medians, splitter islands), `ring` (row of `roundabouts.parquet` or −1), `kerb` = width of the raised ribbon round it, 0 = none, `area`, `geom`. Not painted by this stage: the inside shows the cover raster until `surfaces` paints it |
| `carriageway.npy`, `pavement.npy` | uint8 on the 5 m nodes: share (0…255) of the 5 × 5 m square centred on the node that is carriageway (circuit included) or pavement |
| `stats.json` | areas, lengths, counts |

## Rules, and where DESIGN left room

- **Union.** Edges are buffered with flat ends; a disc at every node joins them, as wide as the
  second-widest street there. Where a street goes on with another width it tapers over 3–12 m.
  Edges on decks are left out. Holes under 8 m² are closed.
- **Fillets**: closing by 3 m, within 15 m of nodes with three or more arms.
- **Islands.** A hole with `2·area/perimeter < 8 m` and at least 8 m² is a median or island and
  is cut out again after the fillets, its tips rounded with 0.5 m. Every roundabout not flagged
  `built` keeps a centre island of radius `max(1.5, ring radius − carriageway width)`. Where a
  ring stands on bridges its island is the inside of the ring, without a kerb.
- **Buildings** win over the carriageway except within 1.4 m of a centreline, and except on
  covered edges and those with `fit: false`, which keep their full width.
- **Classes.** Carriageways do not overlap: at a junction the better-ranked street runs through,
  asphalt before cobble at equal rank. A class painted below another reaches 0.25 m under it, so
  that no gap shows.
- **Which sides have a pavement**: class primary to livingStreet, and a footprint of a mass of
  30 m² or more within 25 m on that side and within 25 m along the street. Tested every 2 m.
- **Width**: 2.0 m less what a building (0.2 m gap), a track (2.2 m from its centreline), the
  coastline or the next carriageway (half of the gap) takes, in steps of 0.3 m: 0.8, 1.1, 1.4,
  1.7, 2.0. Below 0.8 m there is none. The narrowest place within 4 m decides.
- Kerbs run round corners and stop at the mouths of drives, service roads and parking aisles,
  and at dead ends and bridges.
- **Kerbs of islands**: when they are bounded by streets of those classes in a built-up place
  (roundabouts: always), 0.8–1.4 m wide, and left out round tips too thin for the ribbon.
- Kerb vertices are vertices of the carriageway polygon, simplified by 0.15 m.

Checks: every edge keeps its core strip; every roundabout not `built` has its island; valid
polygons.

Run time about 160 s.
