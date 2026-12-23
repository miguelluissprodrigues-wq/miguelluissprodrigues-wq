# Stage `marks`

`marks` records (DESIGN §5.4, DATA_FORMAT §7.4). Depends on `roads`, `streets`, `graph_roads`.
Nothing is painted inside a junction area (`clear0`, `clear1` of `streets/edges.parquet`, and
`junctions.parquet` of other nodes), nor on unpaved streets; no lines run along narrow, cobbled,
covered or shared streets (living street, service, driveway, parking aisle, alley).

| mark | rule |
|---|---|
| `zebra` | every crossing record flagged `marked`: `s` ± 2 m over the whole carriageway, moved up to 6 m out of a junction area |
| `stopLine`, `giveWayLine` | every control record. The edge nearer to the junction is at the record's `s`; 0.5 / 0.6 m deep over the lanes of `dir` (the whole width on one-way and narrow streets). Without room it moves up to 8 m back; `graph_roads` has put the record on a street with room where there is one |
| `stopLine` at signals | junction: 1 m before the junction area, or before the zebra there. Pedestrian signal: 2 m before the zebra, each permitted direction. Without room on the edge the line goes onto the street that leads straight into it |
| `centreDashed`, `centreSolid` | two-way, class motorway … unclassified. Solid within 20 m of a stop or give-way line, 12 m of a zebra, and where the street turns more than 28° in 40 m. Residential: only a solid stretch of 10 m before a line |
| `doubleSolid` | two-way with four or more lanes |
| `laneDashed` | between lanes of one direction, not on roundabouts |
| `edgeLine` | 0.3 m inside the edge: motorway, link and primary on both sides; secondary, tertiary, unclassified on sides without a raised pavement |
| arrows | 9 m and 27 m before the stop line of a signalled junction, one per lane, from the turns that are permitted. A single lane with every turn or only straight on gets none |
| `busBox` | 12 m, up to 2.8 m wide, in the kerb lane at a stop; lanes of 2.9 m and more; not on crossings or junctions |
| circuit | edge lines, start line, 20 staggered grid places (a `stopLine` 0.2 m deep with two side ticks) 8 m apart |

Edge lines are also cut where the side of the street lies in the junction area of a carriageway beside it.

`stats.json`: counts, km per type, everything left out with the reason.

The stage fails when a mark leaves its edge or carriageway or lies in a junction area.
