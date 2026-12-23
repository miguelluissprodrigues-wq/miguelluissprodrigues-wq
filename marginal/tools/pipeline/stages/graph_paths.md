# Stage `graph_paths`

The pedestrian graph, `paths.json`: DESIGN §5.6, DATA_FORMAT §9. Depends on `fetch`, `roads`,
`streets`, `grade`, `graph_roads`, `buildings`, `terrain_base`. Records: `path_nodes`, `path_edges`.

`edges.parquet` (`common.table.load`), in the order of the records: `geom`, `kind`, `width`, `a`, `b`
(node numbers; the record key is `p<number>`), `component` (number of the connected part), `source`:

| `source` | what it is | `kind` |
|---|---|---|
| `pavement` | the middle line of a raised pavement of `streets` | pavement |
| `mouth` | its straight continuation across a drive, a service road or a car-park entry, up to 20 m | pavement |
| `crossing` | one straight edge per crossing record, square to the street, kerb to kerb | crossing, underpass |
| `way` | a mapped footway, path, steps, pedestrian street, cycleway or track | path, steps, plaza, promenade, pavement, underpass |
| `around` | a detour 0.8 m off the walls where a mapped way runs through a building | as the way |
| `roadside` | a line beside (or just inside) the carriageway where a street has no pavement on either side | path |
| `bridge`, `flight` | footbridge with the heights of its deck; its stairs (DESIGN 5.4: 0.17 m risers, 0.30 m treads) | path, steps |
| `pier` | pontoons of the marina, at 1.2 m | path |
| `beach`, `plaza` | a line along each beach; a star over squares nothing crosses | beach, plaza |
| `link` | short joins between all of these | path, beach |

- Mapped ways are cut out of carriageways and pavements; the crossing edge takes their place, so a
  crossing is where its record is. Mapped sidewalks beside a derived pavement are left out.
- `promenade`: footways named Paredão, inside the mapped promenade area, or over 40 m long within 30 m
  of the sea.
- `y` is present on bridges, flights, piers and the links up to them, and on walks that lie on the slab of a quay road
  (`grade`: the ground under it falls to the water).
- Links may cross a quiet street at a corner without a crossing record, never a primary or secondary
  one, the motorway, the circuit or the railway.
- Crossing records on bridges have no path edge.
- Separate parts under 60 m are dropped.

`stats.json`: lengths by kind, share of pavement sides walked, components, shares per town.

Checks: no edge is inside a solid building for more than 0.8 m; over 97 % of the pavement sides
have a path.

Limits: the network is one piece in the towns, but private estates, hill tracks that end at the
world border and roads across the motorway leave separate parts. Three footbridges run from building
to building and are left out. Free pontoons in the marina that touch nothing are separate or dropped.
