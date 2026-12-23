# Stage `barriers`

Walls, retaining walls, fences, hedges, guard rails and garden walls (DESIGN §5.4 `barriers`). Depends on
`fetch`, `terrain_base`, `roads`, `streets`, `grade`, `buildings`, `parking`, `props`; optionally
`graph_paths` and `places`. Writes the `barriers` records and `stats.json`, nothing else.

**Mapped** lines and outlines (city walls count as `wall`; an area of hedge becomes its middle line).
Height from the map (`height`), else noise barrier 3.5, dry stone 1.2, city wall 5, else the default of the type.

- A stretch that falls on the pavement of `streets` (up to 2.6 m inside its back edge) is moved to 0.2 m behind it: the
  pavement is invented, the wall is not, and it would stand in the walking line.
- Cut out: carriageways, buildings, parking slots, props, rails, decks, gates (3.6 m where vehicles
  pass, else 1.4 m) and 1.1 m on either side of every path that crosses.

**Synthesised** along `parking/frontages.parquet`, 0.25 m behind the pavement, for villas and for detached
houses outside the old town. (DESIGN names villas only; houses are added because every plot in these
suburbs is walled.) Per mass, by hash: 74 % `gardenWall` 1.2–1.8 m, 14 % `hedge` 1.2–1.8 m, 12 % `fence`
1.2–1.6 m. Gaps: the drive, and a 1.1 m garden gate. They give way to bus shelters and posts, and are left out within
2.5 m of a mapped barrier.

Only street frontages are walled; there are no walls between neighbours.

Checks: nothing touches a carriageway or the inside of a building, crosses the centreline of a drive or a
service road, or goes through a slot.
