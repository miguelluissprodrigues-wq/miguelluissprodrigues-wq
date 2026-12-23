# Stage `places`

Zones, landmarks, facilities, anchors and the invented venues: DESIGN §5.7, DATA_FORMAT §11.
Depends on `fetch`, `roads`, `streets`, `grade`, `buildings`, `graph_roads`, `graph_paths`, `surfaces`,
`terrain_base`; reads `landmarks.json`, `anchors.json`, `autodromo.json`.

Records: `zones`, `landmarks`, `facilities`, `anchors`; for the venues `bld`, `barriers`, `props`.
Other files: `plots.parquet` (`id`, `geom`: the whole plot of every venue; keep trees, props and
parked cars off it) and `stats.json` (for every anchor: distance from its hint, clear ground, street).

## Zones

Division areas are polygons, divisions without an area are points. Parish polygons (Cascais e
Estoril, Alcabideche, …) have kind `county`: they cover several towns, and by the rule of
`zoneAt` they would hide every point zone such as Cascais or Malveira da Serra. As fallback they
show only where nothing else has a name. Polygons of an old village core (`Núcleo Urbano
Histórico de X`) are left out, because X is a zone already.

## `overrides/landmarks.json`

`id`, `kind`, `name` (`""` for generic kinds), `lat`, `lon`, `radius` (m), `source` (raw layer, feature
id, class), `verified` (how), optional `buildings` (map ids of footprints; `landmark_link` turns them into
masses). The stage fails when the source feature is gone or further than 60 m (half the radius, if that
is more) from the position, when a name is on a generic kind, or when a footprint is not in the data.

## `overrides/anchors.json`

`id`, `kind`, `lat`, `lon`, `radius` (m), `what`, and
- `type` (meet anchors): the meeting-point type; `on`: the kind of ground, where it differs from
  `type` or the kind is `spawn`, `respawn`, `activity`;
- `footprint` [width, depth], `plot` or `terrace` [width, depth]: venues;
- `street`: the anchor must lie at a street of this name; `look` [lat, lon]: a point it faces.

**Meeting points.** Inside `radius`, on a public feature of the kind: car park, square, mapped viewpoint
(18 m around it), beach, park, station forecourt (40 m, on the station's side of the street), verge of a
main street (`layby`), hard ground within 60 m of the sea (`quay`), `pavement`. Never on a carriageway,
an island, garden, or steep ground. At least 2.35 m from walls, mapped barriers, trees, poles and
venues; a footway within 40 m; a street that leads both ways to the rest of the network within 45 m
in a straight free line. Viewpoints and beaches may instead have the street up to 130 m away. The
nearest such place to the hint wins; up to 5 m of free room counts 3 m per metre.

**Venues.** By the rules of DESIGN 5.7: rectangle plus 2 m apron on vacant classes, 15 m from every
footprint, 30 m from an open street that it faces; also clear of path lines and mapped barriers. The
anchor is the centre of the structure, its heading is the front. Structures are one `bld` each, key and
mass `places:<anchor id>`. The spray tents are canopies, so cars drive in. Yards are open barrier lines with
a gate gap in the middle of the front (6 m, 5 m, 5 m). The kiosk has its terrace beside it, five tables.
The boat is a `venueBoat` prop with `y` 0 alongside a pontoon joined to the land; its anchor is on
the pontoon, `y` 1.2, facing the boat.

`activity.circuit_grid` is `start` of `autodromo.json`.

## Facilities

From the places data (category and confidence only; names are never read), land use, building kinds, the
map's car parks and viewpoints, and the bus-stop records. The point is on the nearest footway, the
heading points at the facility. `cafe` = a cluster of three or more places to eat or drink within 45 m.
`taxiRank` = the `activity.taxi_*` anchors; the map has no taxi ranks.

Zone names are corrected, or left out, by the table `zones` of `overrides/names.json`.
