# Stage `props`

Street furniture and boats (DESIGN §5.4 `props`). Depends on `fetch`, `terrain_base`, `roads`, `streets`,
`grade`, `buildings`, `parking`; reads `graph_roads`, `graph_paths` and `places` when they have output. Without
`graph_roads`, signs, crossings and stops are derived from the map with simpler rules and there are **no signal
heads**: always run it after `graph_roads`.

Records: `props`. `footprints.parquet`: `type`, `geom` (collider outline), `deck` (stands on a bridge) of everything but
boats, for `barriers` and `trees`. `stats.json`: placed and wanted counts per kind, lamp spacing, most
per 250 m quadrant.

## Where things stand

Lateral position of posts beside a street: 0.38 m from the kerb on a pavement of 2 m; behind the walking line
(half the pavement width + 0.62 m) on narrower ones; 0.6 m from the carriageway where there is no pavement.
DATA_FORMAT 7.7 asks for 0.6 m for control signs everywhere, but the walking line runs 1.0 m from the
kerb and posts must keep 0.6 m from it: both cannot hold, and the walking line wins.

| type | rule | heading |
|---|---|---|
| `signal` | junctions: every approach, driver's right, before the junction area and any zebra there; crossings: 3.6 m before the middle of the crossing, where drivers stop. `signal`, `group` set | against the traffic it governs |
| `signalPed` | crossing signals: each side, 2.3 m beside the middle; not on a refuge too narrow for a post, as long as the crossing keeps one | across the street |
| `signStop`, `signGiveWay` | one per `road_controls` record, driver's right, going back up to 25 m until clear | against the traffic |
| `signCrossing` | marked crossings no signal governs, each arriving direction, 2.4 m or more before the middle | against the traffic |
| `busStopPole`, `busShelter` | every stop; shelters behind the walking line, 3 m or more beside the pole | street |
| `lamp` | mapped; every pavement-bearing street, 30 m apart on alternate sides (40 m on one side for `unclassified`; 35 m on primary and secondary streets near houses without a pavement), counted along whole streets, moved up to 10 m; bridges, on the edge beam, with `y`; pedestrian streets and the promenade, 28 m. A mapped lamp within 15 m replaces a synthetic one; lamps of different streets keep 13 m | street |
| `lampDouble` | centre of the motorway reserve, 50 m | across |
| `bench`, `bin` | mapped; paths in parks every 48 m, promenade 34 m, round squares 14 m; half of the stops without shelter. A bin at every shelter and at half of the benches | the sea within 90 m, else the path or square |
| `bollard` | a row 1.5 m apart where a pedestrian street opens onto a street, behind the pavement, the middle free for walkers; two posts at mapped bollards | out of the street |
| `hydrant`, `recycling`, `powerPole`, `viewpoint` | mapped; moved by up to 3–5 m off carriageways, walls and paths | street; street; along the line; the sea or the mapped direction |
| `boat` | `y` 0. Marina: along pontoons of 28 m or more, 4.6 m apart, 80 % taken, bow in or out. Bay: moorings 70 m off the shore, bows to the north-west. Size assumed: 8.5 × 3 m | |

`table` and `venueBoat` belong to `places`.

Checks: no prop on a carriageway, in a building, in the sea (boats and bridge lamps apart) or within 0.6 m of a walking
line; every signal has its heads.

## Limits

- Some mapped points find no place (see `stats.json`: `no place`, `x of y`), mostly signs in old streets
  between a wall and the walking line.
- The 127 pylons of the high-voltage lines have no prop type and are left out.
- Junction signals have one head per approach; none is repeated on the left or overhead.
