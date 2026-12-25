# landmarks

Hand-made models of the coast's landmarks and of the invented venues of the story (DESIGN 0, 5.7, 6; GAME_DESIGN 9). It draws what
`buildings` skips: every `bld` record with the flag `landmark` or `venue`, Nigel's boat (prop `venueBoat`), the light on the breakwater, and
the far silhouettes and turning beams of the three lighthouses. Walls are solid through the prisms that `physics` builds from the same records; the heavy things in
the yards of the venues through one fixed body a venue ("What is solid in the yards").

Files, all in `src/world/landmarks/`: `index.js` (system: streaming, swaps, API), `site.js` (data → frame, footprint, ground, points),
`registry.js` (**which builder draws what**), `kit.js` (writes boxes, prisms, tubes, roofs into packed vertices), `parts.js` (doors, roofs,
awnings, railings, tables…), `churches.js`, `civic.js`, `forts.js` (also lighthouses), `venues.js` (also **the table of named points**), `signs.js`
(lettering, one canvas atlas), `looks.js` (surface codes and window patterns), `material.js`, `lights.js` (glows and beams), `pieces.js`,
`shape.js` (plane geometry). `kit.js`, `site.js`, the builders and `shape.js` have no three in them and run in Node.

## API

`ctx.systems.landmarks`. Metres, world coordinates; `heading` in radians, 0 = north (−z), clockwise.

| call | result |
|---|---|
| `get(id)` | `{ id, kind, position, bounds: { min, max }, entrance: { x, y, z, heading }, exact }` of a landmark of `world.places.landmarks`, or null. `entrance` is a clear spot 1.6 to 4 m before the door that is drawn there, `heading` leads in (only the stands of the Autódromo have no door: there it is the middle of the front). `exact` is false until a tile with its building has been built once: then `bounds` is the circle of the data and `entrance` its centre. Of a landmark with several houses it is the one with the gate, else the largest |
| `venue(anchorId)` | `{ id, position, heading, bounds, entrance, points: { name: { x, y, z, heading } }, exact: true }`, or null. From the anchor alone, valid anywhere, no tile needed |
| `solids(anchorId)` | boxes `{ x, y (middle), z, w, h, d, heading }[]` in the yard of a venue that are solid besides its walls; empty where there are none. From the anchor alone |
| `label(id)` | name for the player: the place name of the map, else the word for its kind ("Casino", "Hotel", "Hospital", "Igreja"…) in his language |
| `list()` | `{ id, kind, source, tile, q }[]` of the active tiles; `source`: `dedicated`, `kind` or `generic` |
| `ownsProp(type, ref, x, z, heading)` | true for props of the data that nobody else shall draw: venue boats; venue tables only while there is no `streets`; and, when the place is given (metres, radians), ordinary boats whose berth Nigel's yacht takes (three on the map, see "Needs from others") |
| `count()` / `check()` | counts of the batches and the longest job slice / breaches of the streaming contract, empty when all is well |

Commands: `landmarks.get`, `.venue`, `.solids`, `.list`, `.count`, `.check`, `.label`. Events consumed: `tile:enter`, `quad:lod`, `tile:exit`, `quality:change`; none
emitted. No saved state. The mesh name `landmarks.main` is part of the reflection contract (`docs/SYSTEMS.md`).

### Points of the venues

`[right, forward]` in metres from the anchor, in the frame of the anchor (forward = its heading, the front): the frame that `missions` uses for its
places. A trailing `in` means inside the outline: the collider of the venue is solid there, so nobody can walk to it (but for the spray tents, which are open). Heights: the ground at the point, plus what is noted.

| anchor | what stands there | points |
|---|---|---|
| `venue.nortada` | cobalt and white kiosk 6 × 4 m, counters in front and on the terrace side, striped awnings to 1.5 m, name board on the roof, string of bulbs over the terrace | door −1.6, −2.7 (behind, where the staff go in) · counter 0, 3.4 · server 0, 0.6 in, +0.5 · terrace 7.5, 1.2 |
| `venue.mare_store` | whitewashed shed 6 × 12 m with loft window and hoist, nets, crates, floats, pots; dinghy on a trailer at its right side | door 0, 7.1 · loft 0, 5.4 in, +3.9 · load −1.8, 9.2 · bench 2.45, 6.7 · parking −3.4, 12.5 |
| `venue.nigel_boat` | 12 m motor yacht at its berth; rides on the drawn sea | gangway 3.1, 0 · berth −0.1, 3.3 (the middle of the hull) · deck 3.5, 3.3, +0.05 · mooring −4.2, 0. Heights count from the anchor (the pontoon) |
| `venue.bia_yard` | corrugated shed 12 × 18 m, roller door up, two-post lift with a car, benches, tyres, container | door −4.4, 10 · garage 0, 11.6 · lift 0, 4.6 in · gate −0.1, 18 · parking 6.8, 13.2 |
| `venue.quintela` | white and glass villa 22 × 14 m on a plinth, pool, clipped hedges, wall, gate | door 0, 8 · terrace −5, 10.5 · pool −2.4, 20 · gate 0.3, 40 · parking 6.5, 33 · garage 8.2, 8.6 |
| `venue.site_cabin` | site cabin 8 × 3 m, hoarding, materials | door −2.2, 2.6 · desk 1.6, 0.2 in, +0.2 · gate 0, 15.5 · parking 5.4, 9 |
| `venue.spray_west`, `venue.spray_east` | canopy 6 × 9 m to drive into, compressor, paint, lamps | entrance 0, 7.5 · bay 0, 0 in · exit 0, −7.5 · counter −3.9, 5.2 |
| `venue.garage_monte` | hillside garage 7 × 9 m, two doors | garage −0.7, 6.6 · door 2.6, 5.3 · parking −0.7, 7.6 |
| `venue.boat_shed` | boat shed 8 × 14 m with a wicket door, slip behind | door 3.05, 7.9 (the wicket) · garage −0.7, 9.6 · slip 0, −8.6 · parking −0.7, 11.5 |
| `venue.kiosk` | the kiosk of the fixture world | door, counter, server, terrace |

`entrance` is `door`, else `entrance`, else `gangway`. A new venue: a row in `VENUES` of `venues.js` (size and points) and one in `VENUES` of `registry.js`.

### What is solid in the yards

`SOLIDS` in `venues.js` lists the boxes, from the same places (`YARD`) as the models: container, covered car, wreck, stacks of tyres and drums (Bia); boat on its trailer,
crates, drum (Maré, boat shed); pool with its rim, gate pillars, steel leaf (Quintela); toilet, pipes, bricks, sand, mixer, hoarding (site cabin); trestle and compressor (spray
tents). While the quadrant of a venue is at LOD0, `landmarks` holds one fixed body for it, made with `physics.createBody({ kind: 'prop', type: 'fixed' })` and tagged
`{ kind: 'static', source: 'venue' }`: it stops cars, people and lines of sight. It exists from the event `quad:lod` on, not from `ensureAround`. Not solid: plants, posts under 0.2 m, stools, pots, small gear, and what stands on the
terrace of the kiosk except the tables, which `physics` has from the data.

### Needs from others

- `streets`: boats of the data lie across Nigel's yacht (tile 13_15, props 174, 176, 179) until its loop over the props (`furnish` in `streets/index.js`) begins with
  `if (ctx.systems.landmarks?.ownsProp(p.type[i], p.ref[i], x, z, p.heading[i])) continue;`, or until `boats()` of the pipeline keeps the berth of a `venueBoat` clear. Boats have no colliders, so `physics` needs nothing.

## Who draws what

**Every one of the 33 landmarks with buildings on the map has a builder of its own** (43 footprints and the citadel's houses), and all ten venues. The other
67 landmarks of `places.json` (beaches, capes, parks, viewpoints, harbours) have no building record: nothing is drawn for them, except the light on the breakwater of
the marina (`EXTRAS` in `registry.js`).

- Lighthouses: Santa Marta (square, blue and white bands), Guia (white octagon, red lantern, low house), Cabo Raso (red iron tower on the fort of São Brás).
- Forts: citadel (ramparts, one gate on the forecourt at the street, `gateAt` in `registry.js`, sentry boxes, houses inside), Cadaveira, Guia, Oitavos, Santo António da Barra, São Pedro, São Brás, Guincho, the hotel in the fort at Guincho.
- Churches: matriz, Misericórdia, Navegantes, Parede, parque, Piedade, Malveira, Boa Nova. Stations: Cascais, Monte Estoril, Estoril, São João, São Pedro, Parede.
- Casino (glazed front towards the gardens, canopy, carpet, letters on the roof), two hotels, two hospitals, market hall, shopping centre, Autódromo (stands, pits, control tower).

`KINDS` holds a fallback for every kind of landmark, `GENERIC` one for anything else: a new flagged record never draws a box. Commercial and institutional
places carry only the word for what they are. Fitting: each model stands in the frame of the minimum-area rectangle of its footprint, turned to its `front` (or to the
nearest street), follows the real outline, goes 0.6 to 1 m into the ground at its lowest side, and keeps to the outline but for porches and awnings (`OVERHANG` in the unit test). Venues stand in the frame of their anchor. Along a wall `u` starts again at a corner before 300 m, because the buffer holds 327.67 m (`kit.clamped` counts what did not fit; the tests want 0).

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

- Triangles drawn, fullest place met (marina and citadel): 23.1 k on High, and 11.8 k in the shadow maps. Most that can be in the buffers at once, searched on a grid of 60 m over the whole map (vertices / indices, thousands):
  low 47 / 80, medium 53 / 90, high 62 / 105, ultra 67 / 114; the buffers (`KNOBS.room`) are a sixth larger. After a jump across the map the tiles that leave and those that come are in them together for a moment.
- GPU memory: about 8.5 MB on High (models 2.6, shadow 0.6, sign atlas 5.3), 7.3 MB on Low.
- Job slices, target 2 ms: **not shown to be met.** In Node each of the 2328 slices that build every model at LOD1 and LOD0 (`siteSteps` included) takes 1.3 ms or less in the best of five runs, so none is too long by its work. But the first run of a
  slice is over 2 ms for about 50 of them even after the rehearsal, up to 18 ms, and in play a model is built only once or twice. These numbers come from a machine with a load of 19 on four cores, where most of it is waiting for the processor; nobody has measured
  on a quiet one. `init` runs the common builders over a made-up house (`rehearse` in `registry.js`, about 0.15 s behind the loading screen) against the cost of code that has never run.

## Tests

- `tests/unit/landmarks.models.test.mjs`: every model on its real footprint at three levels of detail (outline and plot, height, walls reach into the ground all along the outline, winding, `u` and `v` within the buffer, triangles), no model inside a neighbour, the berth, what is solid in the yards, made-up footprints (L, U, turned, triangle), registry, signs.
- `tests/unit/landmarks.places.test.mjs`: points of the venues (inside or before their walls, in no other house), gates in their fences, a door drawn at every `entrance` and `door`, one gate in the citadel, the ways into the landmarks.
- `tests/e2e/landmarks.tour.mjs`: every landmark and venue of the real map from a pedestrian's eye and from 300 m, lighthouses by night (`LANDMARKS_ONLY`, `_SETS`, `_TIER`, `_SIZE`).
- `tests/e2e/landmarks.solid.mjs`: the solid things of the yards: rays, a car against the container, gone with the quadrant.
- `tests/e2e/landmarks.fixture.mjs`: the kiosk of the fixture world, API, streaming away and back, knob, budgets.

## Known limits

- Plants do not know the plots of the venues: scrub stands before the spray tents and in the garden of Quintela's compound, tall grass in Bia's yard. `flora`.
- The citadel's wall is a 5 m barrier of the map that runs along the same line as these models; `streets` draws it, in white render where its number says so. `streets`.
- Until `streets` asks `ownsProp`, three moored boats are drawn through Nigel's yacht ("Needs from others").
- Walls are full prisms: Bia's workshop and the boat shed look open and cannot be entered. The spray tents are canopies in the data and are not solid: a car drives through, their panels stop nobody.
- On Low there is no lamp light at the venues, only their glowing surfaces and glows.
- Of the landmarks only the lighthouses have a far model of their own; beyond the tiles `buildings.far` shows the plain mass.
- Forte de Santo António da Barra stands behind high terrace walls of the map and is hardly seen from the street.
