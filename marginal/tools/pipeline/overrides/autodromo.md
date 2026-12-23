# autodromo.json — circuit centreline and pit lane

The racing circuit is not a road in the map data. This file is a reconstruction from what
the map does contain inside the fence polygon: 77 guard-rail lines (9.3 km), 14 gravel-trap
polygons (class `shingle`), the pit wall (one 368 m `wall` line) and building footprints.

## Format

All positions are `[lat, lon]` degrees (7 decimals, about 1 cm), listed in the direction of travel.

| field | meaning |
|---|---|
| `width` | carriageway width of the circuit, 12 m |
| `closed` | true: the last vertex of `centreline` repeats the first (DATA_FORMAT 2.5) |
| `direction` | `clockwise`, seen from above |
| `centreline` | closed line, a vertex every 4 m; vertex 0 is the start/finish |
| `start` | `lat`, `lon`, `heading` (integer degrees, compass) and `vertex` (0) of the start/finish |
| `pitLane.width` | 6 m |
| `pitLane.centreline` | open line, entry to exit; its first and last vertices are exactly the circuit vertices `entryVertex` and `exitVertex`, and it is tangent to the circuit there |

`entryVertex` (953) is greater than `exitVertex` (141): the pit lane passes the start/finish.
Near both joins the pit lane overlaps the circuit carriageway while the two diverge.

## How it was traced

Script: `tests/out/pipeline/pc/trace_autodromo.py` (loader `load_autodromo.py`; deterministic,
two runs give an identical file).

1. Obstacles are the rails, the traps and the pit wall, in world metres.
2. The only hand-made input is an ordered list of about 65 rough points saying which corridor
   follows which.
3. Every 4 m the script casts a ray to each side. The line is pulled to the middle of the
   free corridor, held at least about 8 m from any obstacle, and smoothed by penalising change of
   curvature (sparse least squares, 190 iterations; last lateral move 0.25 m).
4. Where the corridor is open on one side (asphalt run-off), it stays 11.5 m from the nearer
   rail, about the distance found where both sides are bounded.
5. The pit lane is solved the same way, between the rails at entry and exit, 8 m from the pit wall
   along the garages, and midway where wall and building are less than 16 m apart.

Direction: clockwise puts the pit building on the inside of the lap, and the pit lane then
leaves the circuit before the straight and rejoins after the first bend, as the rail
mouths at both ends require.

## Checks

`tests/out/pipeline/pc/check_autodromo.py`; full output in `check.txt` beside it, renders at
2 and 4 pixels per metre in the same folder (`circuit.png`, `turn1.png`, `chicane.png`, `pit_entry.png`).

| check | result |
|---|---|
| closed, not self-intersecting, clockwise | yes |
| length 3.9–4.5 km | 4175 m |
| inside the fence | yes, nearest 14.0 m |
| nearest building / rail or pit wall / gravel | 9.1 / 6.7 / 6.2 m (half width 6 m) |
| minimum radius ≥ 12 m | 12.7 m (over ±8 m of line), at the chicane's left-hander |
| traps within 40 m | 14 of 14, farthest 20.6 m |
| traps on the outside of a bend | **12 of 14** |
| pit lane | 868 m, minimum radius 23.8 m, clears everything by more than 3 m |

The two exceptions are small apex traps: 554 m² at (2150, −5082), inside the first bend, between
the circuit and the pit exit, and 261 m² at (2144, −5963), inside the chicane's second bend. Rails
back both on the side away from the track, so no other route would put them on the outside.
Traps 6 and 7 in `check.txt` lie between two opposite bends: outside one, inside the other.
The check script therefore exits with status 1.

## What is inferred, not mapped

- **Start/finish**: nothing marks it. It is placed abreast of the middle of the pit building.
- **Position across the corridor**: the asphalt edge is not mapped. The corridor is typically
  18–28 m wide for a 12 m track, so expect errors of a few metres, and up to about 10 m at the first
  bend, the chicane, the pit entry and the bend at (2122, −5659), where the corridor is widest.
- **Bend radii** in those wide places follow from the smoothing.
- **Widths**: 12 m is given by the design. The pit lane is 6 m because the rails at its
  exit are only 6.9 m apart at (2216, −5195).

## Mapped ways that cross the trace

Five of the eight are grade-separated in the map, which independently supports the trace:

| way | crossing (x, z) | mapped as |
|---|---|---|
| service | (2280, −6019) | tunnel, level −1 |
| service | (2226, −5186) | tunnel, level −1 |
| footway | (2418, −5609) | tunnel, level −3 |
| footway | (2176, −5435) | bridge, level 1 |
| footway | (1983, −5220) | bridge, level 1 |
| service | (2577, −6077) | at grade: access spur ending on the track side |
| service | (2091, −5851) | at grade: access spur ending on the track side |
| unknown class | (2504, −5804), (2518, −5837) | at grade: open loop on the paved area before the pit entry |

DESIGN 5.8 drops service tunnels, so the first two should not cut the circuit. The `roads` stage
should make no junction with the three at-grade ways.
