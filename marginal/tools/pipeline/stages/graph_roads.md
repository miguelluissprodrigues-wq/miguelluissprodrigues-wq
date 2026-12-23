# Stage `graph_roads`

The content of `roads.json` except the railway: DESIGN §5.6, DATA_FORMAT §8. Depends on `fetch`,
`roads`, `streets`, `grade`.

Records: `road_nodes`, `road_edges`, `road_turns`, `road_controls`, `road_signals`,
`road_signal_approaches`, `road_crossings`, `road_bus_stops`. Edges and nodes are those of `roads`,
under the same keys. `geom`, `y` and the flag `bridge` come from `grade/edge_heights.parquet` where
an edge is listed there; arc lengths `s` are the same on both lines.

Tables for other stages (`common.table.load`; `edge`, `node` = row numbers of `roads/edges.parquet`,
`roads/nodes.parquet`; `dir` 0 = travelling a→b, 1 = b→a; `s` = metres from node a):

| file | columns |
|---|---|
| `crossings.parquet` | in the order of the records: `key`; `edge`, `s`, `x`, `z`; `connectors` (map connectors of the footways that cross there); `source` = `mapped`, `underpass`, `synthetic`; `flags` = `marked`, `island`, `synthetic`, `signal`; `signal` = `crossing` (has a pedestrian signal of its own), `junction` (governed by the signalled junction beside it), None |
| `controls.parquet` | the `road_controls` records: `edge`, `dir`, `s`, `x`, `z`, `kind` (`giveWay`, `stop`), `source` (`mapped`, `roundabout`) |
| `signal_junctions.parquet` | one row per junction signal: `node`, `signal` (record key), `junction` (number: nodes of one junction share it), `x`, `z` |
| `control.parquet` | the resolved control of every edge: `f` at node b for a→b traffic, `r` at node a for b→a traffic, by the rule `assemble` uses |
| `stats.json` | counts, controls without a line, junctions where every approach gives way, and `signal list`: every signal junction with the approaches of its two phase groups, every pedestrian signal, every mapped point that was left out and why |

Street names are corrected, or left out, by the table `streets` of `overrides/names.json`.

## Positions along the edge

`streets/edges.parquet` gives the junction area of each end (`clear0`, `clear1`). Going away from the
junction area the order is: line of a control record 1.0 m outside it, zebra (4 m deep, centre at
least 3.8 m outside it).

- **Control records.** `s` is the edge of the line nearer to the junction; the band lies behind it,
  away from the junction, 0.5 m (stop) or 0.6 m (give way) deep. It is the first place, seen from the junction, that is
  free of every junction area (also those of other nodes) and of marked crossings, 1 m clear where there is room, and
  not nearer than the mapped point.
- **Controls inside junction areas.** Where an edge has no such place within 20 m of its end, the record belongs to
  the street before it: the straightest permitted one that leads into this edge (up to three edges back). Then the
  record, the resolved control, the line and the sign are all on that street. Not moved: a branch off a
  street that runs on past it (that street keeps its right of way), one that starts at a roundabout or a signal, an unpaved
  street. `stats.json` lists these under `controls without a place for a line`; a driver stops where the junction
  area begins. An entry of a ring keeps the control `roundabout` when its record has moved.
- **Crossings.** `s` is the centre. A crossing mapped inside a junction area is moved out of it; an
  unmarked one that would move more than 9 m is dropped. Crossings of one edge closer than 4 m are
  one. On an edge too short for all this a marked crossing stays in the middle.

## Rules

- **Turns.** The last transition of every mapped restriction. Those limited to some vehicles, or
  against a one-way edge, are left out.
- **Give way and stop.** A point belongs to a street within 3 m and to the direction in its tag; with
  no tag, to the nearer junction. It applies to the next junction ahead, through plain joins (nodes of
  degree 2) and within 60 m. Stop wins over give way. At a roundabout a stop becomes a give way.
  Points at signals and dead ends are dropped. Every entry of a ring gets a give-way record.
- **Signals.** Vehicle signal points within 30 m of a junction (three or more arms of class primary to
  livingStreet) make it a signal junction, with the node on the opposite carriageway if an edge of
  22 m or less joins them. This departs from the letter of DESIGN 5.6: points tagged as
  pedestrian-crossing signals never make a junction signal, and driveways do not count as arms.
  Otherwise nearly every signalled crossing would stop the drive next to it.
  Group 0 is the best-ranked approach and whoever meets it head-on (within 45°); everybody else is
  group 1. Nodes of one `junction` should run on one clock.
- **Signals at a roundabout** are left out: its entries give way (four points at the station
  roundabout in Cascais).
- **Pedestrian signals.** One per crossing record; on a dual carriageway each carriageway has its own.
  A crossing within 25 m of a signalled node belongs to the junction and gets none. A driver stops
  2 m before the crossing: at `s − 4` going a→b, `s + 4` going b→a.
- **Underpasses** (DESIGN 5.8 case 3) under a road are `marked` crossings, because they are drawn and
  walked at grade. None on the motorway and the circuit.
- **Synthetic crossings** stand where a side street meets a through street and has a pavement on at
  least one side, unless something is mapped within 22 m. A through street gets one at a junction only
  if no crossing is near (40 m on residential streets … 250 m on primary ones). They are unmarked.
- **Bus stops** snap to the nearest kerb within 15 m, on the side of the point.

## Checks

The stage fails when heights, bridge flag and level disagree, on a two-way ring edge, on a turn whose
edges do not meet, and when an entry of a ring does not resolve to `roundabout`.
