# pipeline — how `data/` is made

`tools/pipeline/` turns the cached map extract and elevation tiles into the files under `data/`. It is
not part of the game: nothing in `src/` imports it. What the data means is in DESIGN §5, the encoding
in `docs/DATA_FORMAT.md`, the use from code in `docs/systems/world.md`.

| read | for |
|---|---|
| `tools/pipeline/README.md` | commands, options, writing a stage, the `common` modules, preview layers |
| `tools/pipeline/RECORDS.md` | the tables a stage hands to `assemble` |
| `tools/pipeline/stages/<name>.md` | what a stage writes, its rules and limits |

## Build and check

```
.venv/bin/python tools/pipeline/run.py all                    only what is out of date → data/
.venv/bin/python tools/pipeline/run.py all --force            everything, 12 to 15 minutes (two stages at a time; `--jobs 1` = one after the other)
.venv/bin/python -m tools.pipeline.common.validate data       every rule of DATA_FORMAT 13
node tools/pipeline/check_with_loader.mjs data                the game's loader and its own validator
.venv/bin/python tools/pipeline/qa.py                         sections against each other, whole world (20 s)
node --test tests/unit/pipeline.data.test.mjs                 loader, routes, zones, anchors, budgets (skipped without data/)
.venv/bin/python tools/pipeline/list_names.py                 every string that ships → .cache/review/names.txt
.venv/bin/python tools/preview/render.py --layers data --data data --place all --out DIR
```

`assemble` is the only writer of `data/`; it validates before it publishes, and a failed run leaves the old
files. The inputs are `.cache/raw/` (Overture Maps 2026-12-16.0) and `.cache/dem/`. **Keep a copy of `.cache/raw`:
the release disappears from its bucket after some months, and without it the world cannot be rebuilt.**
Two runs in one environment give the same bytes (DATA_FORMAT 14).

## Stages

In dependency order; times are from cache on the 4-core build machine. `all` runs two at a time, each in its own process.

| stage | makes | reads (optional) | s |
|---|---|---|---|
| `fetch` | checks the cached inputs, downloads what is missing | — | 1 |
| `backdrop` | distant hills and coast | fetch | 2 |
| `roads` | network, fitted widths, crossings, deck spans, circuit | fetch | 10 |
| `terrain_base` | height field before grading, coast | fetch | 13 |
| `buildings` | footprints, masses, all inference | roads, terrain_base | 62 |
| `streets` | carriageways, pavements, kerbs, junction areas | fetch, roads, terrain_base | 179 |
| `grade` | road and rail profiles, final terrain, decks | fetch, roads, terrain_base, streets | 132 |
| `buildings_heights` | base and eaves on the final terrain (`bld`) | buildings, terrain_base (grade) | 6 |
| `far_buildings` | outlines for the skyline | buildings, buildings_heights | 41 |
| `graph_roads` | `roads.json`: nodes, edges, controls, signals, crossings, stops | fetch, roads, streets, grade | 3 |
| `graph_paths` | `paths.json` | fetch, roads, streets, grade, graph_roads, buildings, terrain_base | 25 |
| `marks` | road markings | roads, streets, graph_roads | 2 |
| `rail` | tracks, stations, ballast, platforms | fetch, roads, grade, buildings | 3 |
| `surfaces` | all other ground | fetch, roads, terrain_base, streets, buildings, rail, grade | 175 |
| `chart` | beaches and depth lines of the maps | terrain_base, surfaces (grade) | 1 |
| `cover` | 5 m cover raster | fetch, terrain_base, surfaces (grade) | 3 |
| `overview` | far-field picture | terrain_base, surfaces, streets, cover, grade, buildings, roads | 7 |
| `places` | zones, landmarks, facilities, anchors, venues | fetch, roads, streets, grade, buildings, graph_roads, graph_paths, surfaces, terrain_base | 25 |
| `landmark_link` | buildings that belong to a landmark | places, buildings | 1 |
| `parking` | parked-car slots, frontages | fetch, terrain_base, roads, streets, grade, buildings (graph_roads, graph_paths, places) | 43 |
| `props` | street furniture, boats | fetch, terrain_base, roads, streets, grade, buildings, parking (graph_roads, graph_paths, places) | 35 |
| `barriers` | walls, fences, hedges, rails | fetch, terrain_base, roads, streets, grade, buildings, parking, props (graph_roads, graph_paths, places) | 28 |
| `trees` | placed trees | fetch, terrain_base, roads, streets, grade, buildings, parking, props, barriers (graph_roads, graph_paths, places) | 19 |
| `assemble` | tiles, cutting, rounding, ids, encoding, validation | every stage above | 77 |

Wall time 12 min 20 s on a quiet machine, 14 min 46 s with other work on it; the stage seconds add up to 14 min 50 s.
The longest chain is `streets`, `grade`, `surfaces`, `places`, `parking`, `props`, `barriers`, `trees`, `assemble`.

## Authored inputs (`tools/pipeline/overrides/`)

| file | content | read by |
|---|---|---|
| `classes.json` | every class table; copied into the manifest | all |
| `roads.json` | lanes and widths by street name or segment; `drop`: segments left out (two ramps that end in the air) | `roads`, `streets` |
| `autodromo.json` (`.md`) | centreline of the circuit, pit lane, start line | `roads`, `places` |
| `buildings.json` | floors and kind of notable masses, district types, drops | `buildings` |
| `landmarks.json` | curated landmarks with the map feature each was checked against | `places`, `landmark_link` |
| `anchors.json` | hints of the gameplay anchors | `places` |
| `names.json` | street and zone names repaired or left out; an unused entry fails the stage | `graph_roads`, `places` |

To change something, edit the override or the rule table at the top of the stage, never a file in `data/`.

## What is in it

389 files, 29.3 MB (limits 420 files, 48 MiB); build `5d4c8a7414eb0ff4`.

| file | MB | | tile section | MB | records |
|---|---|---|---|---|---|
| tiles (363) | 19.14 | | `surf` | 7.28 | 45512 |
| `terrain/height.png` | 3.07 | | `bld` | 6.84 | 88184 in 36983 masses |
| `paths.json` | 2.66 | | `barriers` | 1.27 | 43200 |
| far (18) | 1.50 | | `kerbs` | 1.04 | 24744 |
| `roads.json` | 1.42 | | `trees` | 1.02 | 66975 |
| `terrain/overview.webp` | 0.66 | | `parking` | 0.62 | 39094 |
| `terrain/backdrop.png` | 0.63 | | `props` | 0.53 | 32840 |
| `places.json` | 0.14 | | `marks` | 0.42 | 16864 |
| `chart.json` | 0.04 | | `rail` | 0.05 | 79 |
| `manifest.json` | 0.02 | | `decks` | 0.04 | 199 |

Heaviest tile: `t_12_14` 200 KB, limit 600 KB. Graphs: 14028 road nodes, 17373 edges (1 079 km),
208 roundabouts; 58673 path nodes, 70213 edges. Places: 235 zones, 100 landmarks,
1839 facilities, 74 anchors (the 33 of GAME_DESIGN 9 and 41 for side activities). Far buildings: 30387.
Most per tile and quadrant are in `manifest.max`; one quadrant holds 659 slots and one 205 boats: cap them at runtime.

## Checked over the whole world

`qa.py` finds none of these: a solid building in the 2.8 m core of a street; a tree, prop or barrier on a
carriageway (the buffered edges, and the painted asphalt, cobble and track with their fillets) or in a building; a tree,
prop or slot in the sea; a bay on a street; a slot in a building; a mark in a junction area; a road or rail point at or
below sea level off a deck; ground more than 0.15 m above the surface of a road or rail deck, looked at every metre in the
middle and 0.3 m inside both edges; a road deck that ends more than 3 m above the ground or the sea; a deck 2 points
steeper than its class allows; a pool or pond whose rim falls more than 0.6 m. Other limits: 0.15 m for what may reach into
a carriageway (rounding), 0.4 m for walls that run along the inside of a house wall.

Measured on the present data: 99.994 % of street centreline on a carriageway polygon of its own sort (dirt and gravel
count for unpaved streets only); 99.904 % of kerb vertices on a carriageway edge, the rest are platform edges of the
railway, so the limit is 99.9 %; ground above a deck 0.11 m at most over 5 743 m; lowest road point 2.29 m above the
sea; waterline to the mapped coast, sampled every 5 m: mean 0.39 m, 95th percentile 1.58 m; on sand 0.15 m and 0.49 m.

The preview layer `data` with the option `heights` shows decks by their height above the ground, with labels.

## Known weaknesses

**Inferred, not mapped.** Floor counts (storeys are mapped for 246 masses of about 37 000), kinds, roofs, colours;
pavements; garden walls; kerb parking; lamps; street trees and garden trees; ground cover between the mapped
polygons; most centre lines. Speed limits are mapped on 775 segments only.

**Terrain.** The source has about 30 m resolution. Retaining walls between streets are slopes; cliffs are softer
than the real ones. About 1 % of road length exceeds its grade limit, nearly all round Malveira da Serra (worst 14.6 %
near (−2444, −5943)). The waterline misses islets and spikes narrower than a 5 m cell, by up to 14 m; along quay
walls that run north-west to south-east it wavers by a metre or two (marina basin, (150, 900) and (500, 700)).

**Town beaches are slopes.** Every beach meets the water gently (0.1 m half a metre in), then climbs to the promenade as
the elevation source does, instead of lying flat below a sea wall. Highest sand and share of the sand steeper than 25 %:
Conceição 11.4 m, 32 %; Duquesa 12.1 m, 56 %; Rainha 13.9 m, 80 %; Ribeira 10.9 m, 44 %; Moitas 11.1 m, 71 %; Poça 8.4 m,
64 %; Azarujinha 8.5 m, 100 %; Tamariz 8.4 m, 9 %; São Pedro 8.6 m, 27 %; Baforeira 8.6 m, 55 %; Avencas 11.9 m, 46 %;
Parede 10.6 m, 28 %; Santa Marta 15.5 m, 45 %; Guincho 11.1 m, 0 %; Cresmina 18.3 m, 19 %; Abano 14.8 m, 79 %; Arriba 12 m,
63 %; Porto do Touro 9.1 m, 27 %. A flat beach with the step at its back was left out on purpose: the step would be a bank
of about 45° in a 5 m grid, and nobody could walk off the sand.

**Streets under bridges.** A 5 m grid cannot hold a street and an abutment 6.5 m higher 3 to 9 m beside it: the foot
of the bank reaches into the lower street. Within 12 m of decks its edge stands more than 0.4 m above its middle on
218 m of street in all, most at (1051, −3203) 2.8 m, (2675, −1959) and (2680, −1945) 2.7 and 2.2 m (motorway link), (2216, −2100)
2.5 m, (1390, −4296) 2.1 m, (−2075, −2422) 2.0 m (Rua das Violetas). Making the lower
street level by force sinks the abutments by up to 2.4 m, so it was not done.

**Pools and streams.** `grade` levels the ground under every pool and pond. 48 where a street or the shore forbids it are left
out (the log of `surfaces` lists them). The rims of the other 1 403 polygons fall 0.5 m at most, 66 of them more than 0.2 m.
Rivers and streams are dry beds of rock and gravel, not water: a stream falls, and the game builds water as a level basin.
The chasm of Boca do Inferno (−936, 977) is sea.

**Road network.**
- About 46 km of 1 079 km cannot be reached there and back: the A5 and other one-way roads that leave the world, the
  circuit, and courtyards and private drives whose way out is not mapped. `route` to the nearest edge of these places
  gives null: inside the citadel (55, 700), the ramp at Praia da Ribeira (25, 364), the circuit's inner roads
  (2290, −5590), and the way out of the shopping centre at (1786, −4206), whose two ramps to a roof car park that is not
  mapped are left out. Snap a destination to an edge
  that has a route, not blindly to the nearest one. The street nearest to every anchor has one.
- One-way bay front: from the station to the marina a car goes round the old town (2.96 km, back 1.68 km).
- 28 of 1 296 stop and give-way controls have no painted line, because no straight street before them is free of
  junction areas. At 7 junctions every approach has a sign: the AI needs a tie-break.
- Street stretches with kerb slots leave about 3.95 m free: one shared lane.
- Nodes of one signalled junction are separate signals; run those joined by an edge of 30 m or less on one clock.

**Buildings.** One floor count, palette and roof per mass: an old-town block looks uniform unless the renderer varies it
per footprint. The ground falls more than 3 m under about 3 400 footprints, so `height` can exceed what `floors` implies.
Two mapped footprints at Cabo Raso, (−5788, −1049) and (−5787, −1061), and one at (−4867, −194) stand mostly over the
water. 23 walls that touch a neighbour for less than 0.8 m count as free.

**Ground and furniture.** Boardwalks are concrete (no timber class); platforms are 12 cm high; the Guincho stream is a
constant 3 m strip. Car parks without mapped aisles, or with trees, have few bays (for example (4560, 740) and the station
forecourt (240, −90)). No walls between neighbouring plots. 251 of 4 399 crossing-sign approaches, 19 of 353 shelters and 15 control
signs found no free place. 127 high-voltage pylons are left out: there is no type for them. Seven pieces of sea wall
stand in the water on purpose (tidal pools at Tamariz).

**Names.** `list_names.py` cannot tell a business from a place. The zones `Bairro J. Pimenta`, `Bairro Chesol`,
`Bairro da Tabaqueira` and `Terplana` are neighbourhoods named after a developer, a cooperative or a factory; street names honour
real people, as in the map. Six street names are left out because they name a development, a club or just a person:
`Urbanização Village do Alto`, `Vila Internacional`, `Arcadas do Parque Nascente`, `Rotunda Grupo Desportivo Estoril Praia`,
`Eduardo Schwalbach`, `José Inácio Roquete`. Kept as place names: `Quinta da Carolina`, `Quinta das Patinhas`, `Quinta da
Charneca`, and `Rua Grande Hotel`.
