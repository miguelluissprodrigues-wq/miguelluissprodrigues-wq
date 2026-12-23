# Stage `buildings`

Footprints cleaned, cut by the streets and grouped into masses, with everything inferred about
them (DESIGN §5.4 `bld`). Depends on `roads` (edges, passages) and `terrain_base` (coast
distance only); reads `overrides/buildings.json`. Heights above the sea are added by
`buildings_heights`, which also hands over the `bld` records.

Tables are read with `common.table.load`. Metres, world frame. Outer rings run anticlockwise
seen from above. **A mass number is a row of `masses.parquet`**; it changes with the data.
`key` is the stable text that records use.

## `footprints.parquet`

| column | meaning |
|---|---|
| `key` | `buildings:<map id>`, `~1`, `~2` … appended for further pieces of a footprint cut in two. The `bld.key` |
| `mass` | row of `masses.parquet` |
| `geom`, `area` | one valid polygon, courtyards as holes |
| `kind`, `floors`, `roof`, `palette`, `style` | class names; those of the mass, except for annexes (1 floor, `flat`, `blank`) |
| `height` | storeys as metres from the ground to the eave, on level ground. Not the final `bld.height` |
| `lift` | −0.5 … 0.5 m: small difference of the eave between the houses of a row or old-town block |
| `flags` | `shop`, `annex`, `blank`, separated by blanks |
| `party` | one boolean per vertex: the wall starting there is shared with the same mass |

Walls shared by two footprints of a mass have identical end vertices in both, so a wall is
party or free as a whole.

## `masses.parquet`

| column | meaning |
|---|---|
| `key` | the key of its largest footprint. The `bld.mass`, for `landmark_link`, `far`, … |
| `geom` | union of its footprints |
| `x`, `z`, `area`, `count` | centroid, m², number of footprints |
| `unit`, `units` | m² of the largest footprint; number of footprints of at least 35 m² and 40 % of that |
| `length`, `width` | sides of the smallest rectangle around the mass |
| `pitch` | short side of the smallest rectangle around the largest footprint: the span of its roof |
| `kind`, `floors`, `height`, `roof`, `palette`, `style` | as above |
| `rule` | the line of the rule table that decided the kind |
| `floors_from` | `map` (mapped storeys), `curated`, `table` (inferred) |
| `district`, `area_name` | `old`, `village`, `apartments`, `villa` from the curated circles, else `suburb` or `rural`; name of the circle |
| `built` | built share of the ground around (Gaussian, sigma 40 m) |
| `repeat` | masses of the same size within 75 m of each other (an estate), itself included |
| `curated` | row in `overrides/buildings.json`, −1 = none |

`stats.json`: counts of every step, histograms of kind, roof, palette, style, floors, and per
district type.

## Geometry

1. Footprints with their centroid outside the world, below ground or listed under `drop` go.
   So do machine-detected ones that lie more than 40 % on a mapped beach, pool, pond, sea or
   sports pitch, or on bare rock within 45 m of the sea: the detector takes pools, beaches and boulders for roofs.
2. Courtyards under 4 m² are filled. Of a pair overlapping by more than 80 % the smaller goes;
   smaller overlaps are taken off the smaller one.
3. Passages (`passages.parquet`) are cut at their width, every drivable centreline at ± 1.6 m
   (the core is ± 1.4 m; the rest keeps welding from bringing a wall back). Less than 12 m²
   left: dropped. Canopies are never cut and may stand over a road.
4. Vertices closer than 0.2 m are welded, vertices within 0.25 m of a neighbour's wall are
   inserted into it, vertices that bend no wall by 0.12 m are removed from all footprints at once.
5. Attached fragments under 3 m² are merged into the neighbour with the longest common wall.
6. Masses: footprints linked by at least 0.5 m of common wall. A canopy is a mass of its own.
   So is an entry marked `own`: its walls towards the neighbours are ordinary façades, hidden
   inside the neighbour. Masses under 6 m² are dropped.

Annex: a fragment under 12 m²; also fragments under 24 m² that are small beside the main house
(60 % of them), and mapped garages and sheds under 60 m².

## Inference

The tables stand at the top of `buildings.py`: `KIND_RULES` (first match wins), `FLOORS`,
`ROOFS`, `PALETTES`, `STYLES` (weights). Order of evidence: curated entry, mapped class, places
inside, land use, shape and surroundings. The dice are hashed from the mass id; the masses of an
estate share the dice of one of them, so equal blocks look equal. Mapped storeys always win over
the table; an unmapped block of flats within 110 m of a mapped one of similar size copies it.

`shop` is set on the footprint nearest (within 6 m) to a mapped place of a shop-like category.
Only the category is read; names are not.

`annex` as a kind is a free-standing garage or shed; it takes the palette of the nearest house.

## `overrides/buildings.json`

- `masses`: `x`, `z` (inside or within 1 m of one footprint), `area` (checked within ± 50 %),
  `kind`, `floors`, `confidence` 0…1, `what`; optional `roof`, `palette`, `style`, `height`
  (ground to eave), `own`. The stage fails when an entry matches nothing, or two share a mass.
- `districts`: circles with a `type` and, for `apartments`, a range of `floors`. The smallest
  distance ÷ radius below 1 wins. They are judgement from the plan and general knowledge of the
  place, not mapped data.
- `drop`: footprints to leave out.

## Checks

Fails on: an invalid footprint; a solid footprint inside a carriageway core; a party wall that is
not shared over 99 % of its length (measured on the geometry, every wall); more than 0.05 % of
walls free although they touch a neighbour of the mass.

## Limits

- Storeys are mapped for 246 masses and curated for 94. All others are guesses.
- A mass has one floor count, palette and roof type (DATA_FORMAT 7.5). An old-town block can be a
  mass of up to 110 footprints; per-house variety has to come from the runtime. `lift` helps.
- Machine-detected rows of houses are one footprint each, without party walls.
