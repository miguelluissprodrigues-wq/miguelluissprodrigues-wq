# landmarks

Hand-made models of the coast's landmarks and of the invented venues of the story (DESIGN 0, 5.7, 6; GAME_DESIGN 9). It draws what
`buildings` skips: every `bld` record with the flag `landmark` or `venue`, Nigel's boat (prop `venueBoat`), the light on the breakwater, and
the far silhouettes and turning beams of the three lighthouses. Colliders are those of `physics` (plain prisms from the same records).

Files, all in `src/world/landmarks/`: `index.js` (system: streaming, swaps, API), `site.js` (data → frame, footprint, ground, points),
`registry.js` (**which builder draws what**), `kit.js` (writes boxes, prisms, tubes, roofs into packed vertices), `parts.js` (doors, roofs,
awnings, railings, tables…), `churches.js`, `civic.js`, `forts.js` (also lighthouses), `venues.js` (also **the table of named points**), `signs.js`
(lettering, one canvas atlas), `looks.js` (surface codes and window patterns), `material.js`, `lights.js` (glows and beams), `pieces.js`,
`shape.js` (plane geometry). `kit.js`, `site.js`, the builders and `shape.js` have no three in them and run in Node.

## API

`ctx.systems.landmarks`. Metres, world coordinates; `heading` in radians, 0 = north (−z), clockwise.

| call | result |
|---|---|
| `get(id)` | `{ id, kind, position, bounds: { min, max }, entrance: { x, y, z, heading }, exact }` of a landmark of `world.places.landmarks`, or null. `entrance` is a clear spot 1.6 to 4 m before the door, `heading` leads in. `exact` is false until a tile with its building has been built once: then `bounds` is the circle of the data and `entrance` its centre. Of a landmark with several houses it is the one with the gate, else the largest |
| `venue(anchorId)` | `{ id, position, heading, bounds, entrance, points: { name: { x, y, z, heading } }, exact: true }`, or null. From the anchor alone, valid anywhere, no tile needed |
| `label(id)` | name for the player: the place name of the map, else the word for its kind ("Casino", "Hotel", "Hospital", "Igreja"…) in his language |
| `list()` | `{ id, kind, source, tile, q }[]` of the active tiles; `source`: `dedicated`, `kind` or `generic` |
| `ownsProp(type, ref)` | true for props of the data that this system draws (venue boats; venue tables only while there is no `streets`) |
| `count()` / `check()` | counts of the batches and the longest job slice / breaches of the streaming contract, empty when all is well |

Commands: `landmarks.get`, `.venue`, `.list`, `.count`, `.check`, `.label`. Events consumed: `tile:enter`, `quad:lod`, `tile:exit`, `quality:change`; none
emitted. No saved state. The mesh name `landmarks.main` is part of the reflection contract (`docs/SYSTEMS.md`).

### Points of the venues

`[right, forward]` in metres from the anchor, in the frame of the anchor (forward = its heading, the front): the frame that `missions` uses for its
places. A trailing `in` means inside the outline: the collider of the venue is solid there, so nobody can walk to it (but for the spray tents, which are open). Heights: the ground at the point, plus what is noted.

| anchor | what stands there | points |
|---|---|---|
| `venue.nortada` | cobalt and white kiosk 6 × 4 m, counters in front and on the terrace side, striped awnings to 1.5 m, name board on the roof, string of bulbs over the terrace | door −1.6, −2.7 (behind) · counter 0, 3.4 · server 0, 0.6 in, +0.5 · terrace 7.5, 1.2 |
| `venue.mare_store` | whitewashed shed 6 × 12 m with loft window and hoist, nets, crates, floats, pots; dinghy on a trailer at its right side | door 0, 7.1 · loft 0, 5.4 in, +3.9 · load −1.8, 9.2 · bench 2.45, 6.7 · parking −3.4, 12.5 |
| `venue.nigel_boat` | 12 m motor yacht at its berth; rides on the drawn sea | gangway 3.1, 0 · berth −0.1, 3.3 (the middle of the hull) · deck 3.5, 3.3, +0.05 · mooring −4.2, 0. Heights count from the anchor (the pontoon) |
| `venue.bia_yard` | corrugated shed 12 × 18 m, roller door up, two-post lift with a car, benches, tyres, container | door −4.4, 10 · garage 0, 11.6 · lift 0, 4.6 in · gate −0.1, 18 · parking 6.8, 13.2 |
| `venue.quintela` | white and glass villa 22 × 14 m on a plinth, pool, clipped hedges, wall, gate | door 0, 8 · terrace −5, 10.5 · pool −3, 20 · gate 0.3, 40 · parking 6.5, 33 · garage 8.2, 8.6 |
| `venue.site_cabin` | site cabin 8 × 3 m, hoarding, materials | door −2.2, 2.6 · desk 1.6, 0.2 in, +0.2 · gate 0, 15.5 · parking 5.4, 9 |
| `venue.spray_west`, `venue.spray_east` | canopy 6 × 9 m to drive into, compressor, paint, lamps | entrance 0, 7.5 · bay 0, 0 in · exit 0, −7.5 · counter −3.9, 5.2 |
| `venue.garage_monte` | hillside garage 7 × 9 m, two doors | garage −0.7, 6.6 · door 2.6, 5.3 · parking −0.7, 7.6 |
| `venue.boat_shed` | boat shed 8 × 14 m with a wicket door, slip behind | door 3.05, 7.9 · garage −0.7, 9.6 · slip 0, −8.6 · parking −0.7, 11.5 |
| `venue.kiosk` | the kiosk of the fixture world | door, counter, server, terrace |

`entrance` is `door`, else `entrance`, else `gangway`. A new venue: a row in `VENUES` of `venues.js` (size and points) and one in `VENUES` of `registry.js`.

## Who draws what

**Every one of the 33 landmarks with buildings on the map has a builder of its own** (43 footprints and the citadel's houses), and all ten venues. The other
67 landmarks of `places.json` (beaches, capes, parks, viewpoints, harbours) have no building record: nothing is drawn for them, except the light on the breakwater of
the marina (`EXTRAS` in `registry.js`).

- Lighthouses: Santa Marta (square, blue and white bands), Guia (white octagon, red lantern, low house), Cabo Raso (red iron tower on the fort of São Brás).
- Forts: citadel (walls, gate, sentry boxes, houses inside), Cadaveira, Guia, Oitavos, Santo António da Barra, São Pedro, São Brás, Guincho, the hotel in the fort at Guincho.
- Churches: matriz, Misericórdia, Navegantes, Parede, parque, Piedade, Malveira, Boa Nova. Stations: Cascais, Monte Estoril, Estoril, São João, São Pedro, Parede.
- Casino (glazed front towards the gardens, canopy, carpet, letters on the roof), two hotels, two hospitals, market hall, shopping centre, Autódromo (stands, pits, control tower).

`KINDS` holds a fallback for every kind of landmark, `GENERIC` one for anything else: a new flagged record never draws a box. Commercial and institutional
places carry only the word for what they are. Fitting: each model stands in the frame of the minimum-area rectangle of its footprint, turned to its `front` (or to the
nearest street), follows the real outline, goes 0.6 to 1 m into the ground at its lowest side, and keeps to the outline but for porches and awnings (`OVERHANG` in the unit test).

## Streaming and cost

One job a tile builds all its models at LOD1; one job a quadrant builds LOD0 (`near` detail); both yield between parts. A quadrant changes from LOD1 to LOD0 in one frame and never shows both or
neither. The pieces live in two of the batches of `buildings/batch.js`: `landmarks.main` (all of them, one material, one draw call) and `landmarks.shadow` (bare positions, drawn in the shadow maps only,
within the shadow distance + 100 m). The boat is a mesh of its own because it moves. `landmarks.shine` draws all glows and beams in one instanced call, at night only. Beams turn in the shader:
nothing is uploaded for them. Programs are compiled behind the loading screen with all others.

| | low | medium | high | ultra |
|---|---|---|---|---|
| detail of LOD0 | near | near | full | full |
| relief of walls, depth of windows | no | yes | yes | yes |
| glows at once | 60 | 120 | 160 | 200 |
| shadows | no | yes | yes | yes |

Knob for the pace keeper: `landmarks.detail` (`full`, `less`, `least`; about 9 k and 7 k triangles): LOD0 models stand everywhere in the ring of core, within 110 m, within 45 m of the player's quadrant; beyond that LOD1.
Silhouettes, lights and signs stay on every level.

**Texture reads of a pixel**: at most **one** of its own on every tier (the captured sky in glass and paint, *or* the sign atlas); everything else on a wall is computed. With the light of core (at most 8 + 3 on High and
Medium) 12 of 22 on High. No reads in the vertex shader. Wire, nets, railings and letters are cut out with `discard` in the one shared program.

**Measured** (real map, 1 draw call for all landmarks, +1 for the boat near the marina, +1 at night for glows and beams, +1 in every shadow map that holds one):

- Triangles drawn, fullest place met (marina and citadel): 18.7 k on High, and 9.5 k in the shadow maps. Most that can be in the buffers at once, searched on a grid of 60 m over the whole map (vertices / indices, thousands):
  low 49 / 84, medium 53 / 90, high 63 / 108, ultra 70 / 118; the buffers (`KNOBS.room`) are a sixth larger and never grew in the tour.
- GPU memory: about 8.5 MB on High (models 2.6, shadow 0.6, sign atlas 5.3), 7.3 MB on Low.
- Job slices: warm, every part of every model takes under 2 ms in Node. The first run of a piece of code is slower, so `init` runs the common builders once over a made-up house (`rehearse` in `registry.js`, about 0.1 s behind the
  loading screen). First sight of a large footprint may still cost 3 to 6 ms (ground samples, roof). In the browser on a machine with a load of 13 on 4 cores, before the rehearsal, the longest slice was 6 ms on Low and 11 to 18 ms on High.

## Tests

- `tests/unit/landmarks.models.test.mjs`: every model on its real footprint at three levels of detail (outline, height, stands on the ground, winding, triangles), made-up footprints (L, U, turned, triangle), registry, signs.
- `tests/unit/landmarks.places.test.mjs`: points of the venues (inside or before their walls, in no other house), gates in their fences, the berth, the ways into the landmarks.
- `tests/e2e/landmarks.tour.mjs`: every landmark and venue of the real map from a pedestrian's eye and from 300 m, lighthouses by night (`LANDMARKS_ONLY`, `_SETS`, `_TIER`, `_SIZE`).
- `tests/e2e/landmarks.fixture.mjs`: the kiosk of the fixture world, API, streaming away and back, knob, budgets.

## Known limits

- Plants do not know the plots of the venues: scrub stands before the spray tents and in the garden of Quintela's compound, tall grass in Bia's yard. `flora`.
- The citadel's wall is a 5 m barrier of the map that runs along the same line as these models; `streets` draws it, in white render where its number says so. `streets`.
- Colliders are full prisms: Bia's workshop and the boat shed look open and cannot be entered. The spray tents are canopies in the data and are not solid: a car drives through, their panels stop nobody.
- On Low there is no lamp light at the venues, only their glowing surfaces and glows.
- Of the landmarks only the lighthouses have a far model of their own; beyond the tiles `buildings.far` shows the plain mass.
- Forte de Santo António da Barra stands behind high terrace walls of the map and is hardly seen from the street.
