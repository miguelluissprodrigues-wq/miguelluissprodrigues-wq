# vehiclevisual — vehicle models and the vehicle catalogue

`src/vehicles/visual/` (procedural models), `src/content/vehicles.js` (catalogue), `src/content/names.js`.
Not a registry system: `vehicles` creates the visuals, `traffic` the batch of parked cars. Metres, radians;
vehicle frame of DESIGN 6.1: origin on the ground midway between the axles, forward −Z, right +X.

## API (`src/vehicles/visual/index.js`)

**`createVehicleVisual(ctx, typeId, { color, plate, seed = 0, dirt, distance, livery, ground }?) → visual`.** `color` 0xRRGGBB in sRGB;
`plate` `'CS·0000'` (any two letters A–Z, four digits; anything else is replaced); `dirt` 0…1. What is left out
follows from `seed`: a colour of the catalogue's list, a plate, a little dirt. `distance`: metres to the
camera, for the level it starts with; **without it the `far` model stands in until the first `lod(d)`**, so a vehicle that
appears far away never has its near model built. `livery`: see "Liveries". `ground(x, z, y) → height`: what lies below a place of the world
at the height `y`, for the light on the road and a bumper that falls; without it the terrain, or the deck that `physics.groundAt` knows of. Unknown types and liveries throw a `RangeError`.

| member | what |
|---|---|
| `object3D` | add it to the scene and pose it; its parent may be transformed. Removing it is up to you |
| `wheels` | one `Object3D` per wheel in the catalogue's wheel order, posed by `setWheel`. Empty handles for effects: the visible wheels are part of the body mesh and posed in the shader |
| `setWheel(i, { steer, spin, travel })` | `steer` + right, `spin` accumulated + forward, `travel` + towards the body, from static ride height. Fields may be left out. `steer` counts on the front axle only (within ±1.2 rad, in steps of 0.03°). Every wheel shows its own spin, travel and steering angle |
| `setLights({ head, brake, reverse, indL, indR, fog, siren, beacon })` | 0…1 or booleans; a field that is left out keeps its value. `head` lights the tail lamps and the plate too. `fog`: two lamps low in front, a red strip at each end of the rear bumper and a short, wide light on the road (all cars, vans and the bus; the convertible, the three-wheeler and the two-wheelers have none). Indicators are shown as given: **the caller blinks them**. A siren above 0 flashes by itself: every blue lamp of the vehicle, the two sides in turn. `beacon`: the same lamps burn steadily, for a patrol that shows itself; the siren wins |
| `setLivery('police' \| 'unmarked' \| null)` | puts the clothes of a service on or takes them off, at any time ("Liveries") |
| `model` | name of its model: the type, or `type:livery` |
| `setDamage(level)` | 0…1: scratches and dull paint from the start; from 0.35 the lamps of the four corners fail one after the other (dark, cracked cover; `lampFails` in `damage.js` says which when), and a dead head lamp lights the road no more: with one left the light is half as strong, with none there is none; cracked glass from about 0.5; a bumper hanging from one side from 0.65 (the end with the deeper dents), which falls off at 0.88, bounces and slides over the ground as it is there (slopes, decks) and lies for 30 s. **0 is a full repair, removes the dents and brings the bumper back** |
| `deform(localPoint, localDir, amount)` | dent: `localDir` is the direction of the push, into the body; `amount` its depth in metres (below 2 mm ignored, one dent at most 0.32, sum at one place at most 0.32). Radius 0.28 + 1.3 × amount, at most 0.75 m. The paint is scratched and dull where the dents are. Plates, grilles, lamps, gaps and lettering follow the bent paint and stay on it (`settle.js`). The last 24 dents are kept and shown on every level but `box`. Only the level in view is rebuilt at once, the others when `lod` picks them |
| `setOccupants(mask)` | bit i shows the built-in dummy on seat i (every seat of the catalogue, at most 16), bit 16 (65536): the one on seat 0 lies over the wheel. Default none. Inside closed bodies they are drawn on the `near` level only |
| `setDoor(side, amount)`, `doors` | opens a front door: "Doors" |
| `lod(distance)` | metres to the camera, at most once a frame, from `preRender`: picks the level (kept 10 % longer than chosen), shadow casting, visibility, blur of the wheels, the daytime lamps (lit until 20 s after the wheels last turned), asks the core pool for lamps and draws one face of the reflection cube. Call it every frame |
| `level` | 0 near, 1 mid, 2 far, 3 box. The one single visual that the camera follows is drawn with a finer `near` and mirrors its street (see "The followed car"); its `level` is 0 |
| `followed` | `false`. Set it to `true` on the vehicle that is driven, if you know which one it is: within the range it is then the followed one at once, whatever the camera looks at. Not needed for the chase camera |
| `bounds` | `Box3`, local, mirrors included; from the table in `bounds.js`, the same at every level and tier |
| `dispose()` | frees what is its own. Shared geometry stays |

**`createVehicleBatch(ctx) → batch`** — many vehicles, one draw call per (type, level) in view,
a second one for all that is blended (`near`) and for see-through glass (open vehicles at `mid`).
The same `near` models and materials as single visuals; never the finer model of the followed car.
Add `batch.object3D` to the scene at the origin. Levels, culling and shadow casters are chosen per vehicle.
Only what has changed is copied and sent to the GPU: each pool remembers which vehicle, in which state, stands at each place, and uploads the stretch from the first change to the last. Saying the same pose, wheels or
lamps again costs nothing. A pool that has been empty for 40 s is given back.

- `add({ type, x, y, z, heading | quaternion, color, plate, seed, dirt, livery }) → id`; `RangeError` for an unknown type,
  `TypeError` for a coordinate that is not a finite number (`setPose` too)
- `setPose(id, { x, y, z, heading | quaternion })`, `setWheels(id, steer, spin)`,
  `setLights(id, lights)` (all fields: missing ones are off), `setOccupants(id, mask)`, `remove(id) → boolean`, `size`
- `update(camera = ctx.camera)` — once a frame, from `lateUpdate` or `preRender`, after the camera moved.
  Nothing appears before the first call.
- `dispose()`

No damage and no real lamps in the batch; its lamps light the road like all others ("Light on the road"). Same look and levels as the single visuals: when a parked car is
hit or taken, `remove` it and spawn a vehicle with the same `type`, `seed`, `color` and `plate` at its pose.
Moving far traffic may live in the batch too (`setPose`, `setWheels`).

**`warmVehicleVisuals(ctx, ids?, levels?) → Promise`** starts to compile the programs (two for the picture, one for the shadows, one for the light on the road; nothing is compiled at
first sight any more) and builds geometry in a scheduler job (priority 3) that
yields between parts. `ids` may be model names: `['van_a:police']` before a van is dressed. `levels`: names or indices of `LEVELS`, `'near'` 0,
`'mid'` 1, `'far'` 2, `'box'` 3, `'hero'` 4; without them those that the tier draws, but for `hero`, which a followed car asks for itself. An unknown id or level throws a `RangeError` before anything is built. Without it a type is built in the frame that first needs it: measured in the browser on the busy
build machine about 110 ms for `near`, 37 ms for `mid`, 8–37 ms for the first `far`. The `vehicles` system calls it once in its `init`, without awaiting it. Of the slices of five types at all levels
(22 800; Node, optimised code, the busy build machine) 12 last longer than 2 ms and 2 longer than 4 ms, both in the finest models (5.4 ms at most); before this pass 67 and 20.

**`cockpitOf(typeId) → { hip: { x, y, z }, floor, wheel: { x, y, z, radius, tilt } }`** — where a driver sits, vehicle frame, metres and
radians: hip point of seat 0, height of the floor or the foot rests, hub of the steering wheel. For two- and three-wheelers `wheel` is the circle
whose upper sides are the grips. Shared, read-only, three-free. For the `drive` clip of `characters`, whose numbers count from the hip point:

```js
const { hip, floor, wheel } = cockpitOf(car.type);
car.object3D.add(who.object3D);
who.object3D.position.set(hip.x, hip.y, hip.z);
who.play('drive', { fade: 0, floor: hip.y - floor,
  wheel: { ...wheel, x: wheel.x - hip.x, y: wheel.y - hip.y, z: wheel.z - hip.z } });
```

**`disposeVehicleVisuals(ctx)`** frees material, lettering and geometry; only after every visual and batch is
disposed. **`plateFor(seed)`**, **`VEHICLE_KNOBS`**, **`LEVELS`**.

For another instanced batch of your own: `libraryOf(ctx).model(type, level)` in `library.js` gives the shared
attributes and index, `makeMeshes` the pair of meshes with the right materials (`dress` changes them with the level), `hasOverlay` whether the second one draws,
`instanceBuffer(n)` and `wrapGeometry(model, data)` the instance attributes; `batch.js` is the example.

Three-free, for Node: `models.js` `buildModel(id, level) → { position, normal, mat, col, extra, tags, index,
part, skins, main, split, layered, glass, proxy, bounds }`, `buildShell(id, level)`; levels `hero near mid far box`.

## Liveries

The game's police is invented: white, a navy field that climbs towards the rear, a coral line on its edge, slanted bars at the tail, `POLÍCIA`, and a
crest (a light tower with two beams over waves). `police_a` and `police_b` wear it by themselves. `LIVERIES` lists what else can be worn:

| livery | types | what |
|---|---|---|
| `police` | `moto_a`, `van_a`, `hatch_a`, `suv_a`, `sedan_a`, `estate_a` | the same clothes, white unless a `color` was given; roof bar and two lamps in the grille; the motorcycle has cases, blue lamps at the fork and one on a pole, its rider a white helmet |
| `unmarked` | `sedan_a`, `estate_a`, `suv_a`, `hatch_a` | any colour; blue lamps behind grille, windscreen and rear window that are black until `siren` or `beacon` lights them; two thin aerials |

No catalogue entry is needed: `const v = vehicles.spawn('van_a', pose); v.visual.setLivery('police')`. Dents survive the change. A livery is one more model per
type and level: warm it first, or the frame that needs it builds it. The finest model is never built at once: a followed car shows `near` until it is there.

## Events and debug commands

Events: none. `turntable.js` is a stage for the harness that no manifest lists: serve it under a registered id
(`tests/e2e/vehiclevisual.turntable.mjs`); command `vehiclevisual.show({ vehicles, parked, camera })`.

Smoke is not drawn here. An effects system finds the bonnet at `(0, height · 0.6, −wheelbase / 2 − overhangF · 0.3)` of the vehicle's frame.

## Light on the road (`roadlight.js`)

What head and fog lamps throw on the road is drawn by **one mesh, one call, for all vehicles** of a scene, single and batched, on every tier (`vehicles.light`, a child of the scene). Each lit
vehicle has a strip of 44 triangles, 44 m long, 5.6 m wide at the nose and 29 m at the end, laid on the ground at 23 measured places, read in every frame for the followed vehicle and in every fourth for the others. It is moved up to 2.2 m towards the
eye along the line of sight, which changes nothing in the picture but lets it pass over bumps between those places. A pixel of it reads **no texture**. On medium and up it adds
light and brings out what is painted on the road (`GLOW`, `GAIN`); on Low it adds to the finished picture. No shadows: it also lies under and behind a car ahead, and over the lowest
20 cm of what stands in it. Seen from the chase camera over the roof it begins some 3 m ahead of the nose.

The real head lamp of a single visual is one spot light of 240 cd × night (0.35 of it at dusk) at 1.9 m, a metre inside the nose, tilted 5° down: higher
than the lamps, because a matt road lit at their height stays black.

## Tier knobs (`VEHICLE_KNOBS`, `library.js`)

| | low | medium | high | ultra |
|---|---|---|---|---|
| `hero`: finer model for the followed visual, within so many chase distances (2.6 m + 1.2 × length) | — | — | 2.2 | 2.6 |
| `near` / `mid` / `far` / `box` up to (m) | — / 15 / 70 / 320 | 14 / 50 / 220 / 550 | 27 / 75 / 320 / 800 | 35 / 110 / 450 / 1100 |
| `cube`: reflection cube of that vehicle, pixels per face | — | — | 320 | 320 |
| `rich`: the metal under the lacquer mirrors a blurred sky of its own | 0 | 0 | 1 | 1 |
| `spot`: real head lamps within (m) | none | 35 | 45 | 45 |
| `beam`: light on the road within (m) | 70 | 90 | 120 | 150 |
| `shadow`: casts within (m) | none | 60 | 60 | 60 |
| `blob`: contact shadow in sunshine | 0.75 | 0.45 | 0.45 | 0.45 |

The contact shadow rises to 0.8–0.85 where the shadow map gives none: far away, under cloud, at night.
Knobs are read at `lod` and `update`, so changes between medium, high and ultra need nothing. Crossing Low
needs new visuals (`ctx.game.reinit()` does that).

## The followed car (`followed.js`)

Once a frame every single visual within reach says how well it fits: its distance plus six times the metres between the middle of its body and the
axis of the view; a middle outside the picture or behind the eye cannot be chosen; the eye inside the body (bonnet, driver's seat) wins. The best
one of the frame before has the finest model and the reflection cube. Another one takes over only after it has been better by a tenth, or some
other one has, for 2 s without a break. The range grows with the vehicle: on High 17 m for the hatchback, 38 m for the bus, which covers the chase camera
at full speed in its far view (1.92 chase distances); the owner keeps it to 1.15 times the range. One `lod` call a frame and visual, `ctx.camera` up to date.

## Cost

**Texture reads of a pixel**, worst case, shadows counted with core's filter (4 taps in a cascade on high, 8 in the band where two meet; on medium 4 in the first
and 1 in the others, 5 in the band; none on Low). Before is the state of 24 December.

| surface | high before | high now | medium before | medium now | Low before | Low now |
|---|---|---|---|---|---|---|
| metallic or pearl paint | 11, band 15 | 6, band 10 | 11, band 12 | 5, band 6 | 3 | 1 |
| solid paint, glass, chrome, rims | 9, band 13 | 5, band 9 | 9, band 10 | 5, band 6 | 3 | 1 |
| the same on the followed car | 9, band 13 | the same as above; 1 more for 0.35 s while the cube fades in | — | — | — | — |
| number plate, lettering | 10, band 14 | 6, band 10 | 10, band 11 | 6, band 7 | 4 | 2 |
| tyres, trim, cloth, cabin | 6, band 10 | 4, band 8 | 6, band 7 | 4, band 5 | 0 | 0 |
| vertex | 1 | 3 | 1 | 3 | 0 | 2 |

Budgets: 22, 13 and 8. Medium stays above the wished 60 % of high outside the band (5 reads to 6): four of the five are core's shadow filter. It saves the flakes' metal read. What went: the reads of the prefiltered sky that `vehStreet` threw away, the light of the sky per pixel (from the vertices now: `vVehSky`), the
second made-up street under the lacquer (a blurred sky instead, `vehHaze`), and the hashed noise of dirt, 8 hashes on every pixel (`vehSoft`: four sines).
The light on the road reads nothing. No read depends on another one inside a loop. Samplers: 6 (lettering, sky, cube, shadow and two of core's); limit 8.
**Agreed exception, for core:** medium's share of high (83 % on metallic paint, all of it on solid paint) falls only when core's filter takes fewer than four taps in the first cascade there.

**Overdraw** (`overdraw.png`, three near cars with every lamp lit and every wheel at speed): what is blended covers a pixel 1.5 times on average where it
covers any, 5 at most. Near models are solid without `discard`; `mid` and coarser ones are one blended call with `discard`, on a small part of the picture
(a car at 27 m is 60 pixels high on the phone).

**Calls.** Two for a vehicle at `near` (solid; blended), one at the other levels (two for the convertible at `mid` and the
three-wheeler at `mid` and `far`), one more for the light of all lamps together, plus one per shadow cascade at `near` and `mid`
within 50 m (medium 60), and in the first cascade of the sun only those within 20 m of its end (`mesh.userData.close` of a batch, used by `traffic`), plus one for a bumper that has fallen off.

| level | triangles, cars and vans | minibus, bus | three-wheeler | two-wheelers | service variants |
|---|---|---|---|---|---|
| hero | 30 300–43 400 | 40 000, 45 400 | 22 500 | 7 800–8 300 | up to 43 700 |
| near | 11 500–15 800 | 15 300, 14 500 | 10 500 | 4 800–5 300 | up to 16 000 |
| mid | 3 600–4 000 | 4 350–4 490 | 3 400 | 1 400–1 600 | up to 4 300 |
| far | 570–720 | 610–770 | 670 | 450–480 | up to 720 |
| box | 74–86 | 86 | 86 | 38 | 86 |

Limits: 60 000, 16 000, 4 500, 800 (`tests/unit/vehiclevisual.models.test.mjs` holds each class close to its figure). People are part of `near`, seat taken or not.

**The reflection cube** costs one more render a frame while the followed car moves (on a phone, `config.phone`, one in every third frame, and only the car that is driven has it: it was 6 to 7 % of the script of a frame) (every twelfth frame when it stands): on the real map
5 to 8 draw calls and 59 000 to 78 000 triangles (stage `aux` of `stats()`). It draws what lies within 140 m, and never more than two faces a frame: when another vehicle becomes the
followed one, or it jumps more than 8 m, the made-up street stands in for three frames and the cube fades in over 0.35 s. It takes 9 MB (`vehicles.street`; 5.8 before), the
lettering 2.7 MB (0.7 on Low).

120 vehicles in view (40 single ones driving, 80 parked in a batch, along a 300 m street, eye at 3 m;
`tests/e2e/vehiclevisual.street.mjs`, 1280 × 720), against the shares of DESIGN A.7:

| tier | main calls | main triangles | shadow calls, triangles | GPU memory | `lod` + `update` |
|---|---|---|---|---|---|
| high | 78 (budget 130) | 247 000 | 40, 110 200 | 10 MB | 0.2 ms |
| low | 68, 3 of them glass | 34 200 (budget 50 000) | none | 1.9 MB | 0.3 ms |

No budget exists for vehicle draw calls on Low (150 for the whole frame): that is a large part of it. Traffic
that needs no dents should live in the batch there.

**Knobs to shed, dearest first:** `cube` 0 saves one scene render a frame and 9 MB; `hero` 0 some 27 000 triangles and the cube; `near` 27 → 14 about 11 000 triangles and one
call for every vehicle between the two; `rich` 0 one read on metallic paint; `shadow` 60 → 30 the shadow calls of the cars between.

## How it works

- `designs.js` has the parameters of each body, `shell.js` lofts them into one closed skin (profile, plan and
  section curves, wheel wells, greenhouse, open beds), `car.js` puts the parts on it by projection
  (`details.js`), `machines.js` builds the scooter, the motorcycle and the three-wheeler.
- **Materials** (`material.js`; the GLSL is in `surfaces.js`). Two programs: `solid` for near models, neither blended nor with `discard`,
  so that a phone's GPU skips hidden fragments; and a blended one for coarse models in one call and for the second call of near ones. What a
  surface is made of is a vertex attribute; paint, dirt, lamps, wheel pose, seats, plate and damage are instance attributes (24 floats, all used).
  12 attribute slots and 6 samplers are active, shadow and environment maps included; no float texture is required on Low or medium.
- **Draped parts** (`drape.js`). On `near` and `hero`, panel gaps, stripes, lettering, chrome lines, grilles and intakes are laid on the finished triangles of the
  shell, the bumpers and the arch lips below them: `b.chunk().skin` marks those, `drape` (metres above; option of `patch` and `ribbon`) what is laid. A face stays
  whole where the skin is flat to 1 mm, else it is cut along the skin's edges, and takes the skin's normals. Bands lie 2 mm up, gaps 4, lettering 6. The solid faces of a part reach 1.5 mm over each other: some are cut and their neighbours are not, and paint would show through the cracks as single bright pixels. It adds about half to the
  time a `near` or `hero` model takes to build. A part more than 35 mm from its skin is dropped: subdivide it, or give `off`.
- **Hand-over.** Over the last quarter of the `near` range windows darken to the opaque glass of `mid` (`uVehNear`), except on open vehicles and the followed car; the wheels of `mid` have
  their spokes from the shader, by number and width in the shade of the style.
- **Two calls.** Near models are sorted solid first; from `split` on: contact shadow, lettering and panel gaps, discs of fast wheels,
  see-through glass. Coarse ones: contact shadow, solid, lettering, opaque glass; behind `split` see-through glass.
- **Render order.** The body is drawn at 15, before the sea (`layers.WATER`), and writes depth: wheels standing in shallow water are seen through
  it. The second mesh is drawn at `layers.TRANSPARENT` (30) and writes **no** depth: the sea shows in the windows, and so does what
  is drawn later (`layers.FX`), untinted when it is behind the car. Something transparent between 20 and 30 shows as well.
  Effects between the camera and a window must be drawn after 30.
- **Paint** (`paint.js`): solid, metallic (flakes, never smaller than a pixel, one in forty flat enough to flash; gone where a pixel is 7 mm), pearl or matt, by type, colour and seed; some types have a white or black roof. Over it
  lies a clear coat of its own roughness. Its reflectance is 0.095 head-on, about twice that of real lacquer, by choice. Rain puts drops on it, dirt dulls it.
- **Reflections.** Each face of the cube knows where it was drawn (`uVehCubeAt[6]`, set when it has been drawn: the picture of a frame comes before the faces it asks for) and how far the houses
  on its side are (`uVehCubeFar[6]`: one ray of physics per face drawn, smoothed; 14 m without physics), so that faces of different age show the street in the same place: past a wall 9, 14 or 25 m away the image moves 7 to 9, 5 to 6, 2 to 4 pixels a frame, never back (`vehiclevisual.motion.mjs`). Paint, glass and chrome mirror `vehStreet()`: the sky's cube, and in front of it a made-up skyline and the road. The followed
  car mirrors the cube of `street.js` instead: sky, near ground, paving, buildings and landmarks, found **by the names of the scene's children** (`SEEN`); a mesh
  that is renamed drops out of the reflections. Other vehicles, people, plants, far terrain and the sea are not in it.
- Highlights widen where normals vary within a pixel, and normals that look away from the eye are turned back: both against sparkling edges.
- Everything on lamps, dials, grilles, tyres and panel gaps is computed in the shader, so it has no texels. A gap is a dark line between two folded edges, one in the shade and one in the light; from close by the edge of the panel beyond shows in it, by parallax. Its band carries the direction across it (`aCol`) and is widened in the vertex shader to 2.5 pixels at least; the line fades instead of breaking up. The folded rim of a bumper or a strip (`S.lip`, `S.edge`) is less than a pixel high from 10 m on and mirrors nothing, or it would stand out from the black beside it in dashes. The rings of a head lamp are shifted by the smooth normal and the height of the lamp, which is in the red of its colour. Lettering has: see "Sharpness".
- A vehicle with 6 wheels would need `iTravel`, `iPose` and `iMisc` slots for two more wheels; there is none in the
  catalogue. Until then its third axle would have to copy the second one (`MOVE` ids 3 and 4 in the model).
- The shadow pass draws a simplified body from the end of the same index (`onBeforeShadow`). Two-wheelers and
  the three-wheeler cast their `mid` model.
- **A bumper that falls** (`shed.js`) is cut out of the model as it hangs, becomes a mesh of its own beside the vehicle, drops, bounces and slides at the vehicle's speed; it is a picture without a collider.
- **Dents and parts** (`settle.js`). The skin is bent by the field of `applyDent`. Each vertex of a part then follows the triangle of the skin it lies on, and is lifted wherever a layer
  below would come through: checked at the corners of what two triangles share, which is where two flat things are furthest apart. `part` of a vertex is its layer: skin first (`skins`), then
  the parts in the order in which `car.js` makes them, so **make first what lies below**. The table of what lies on what (0.9 MB for `near`, 2.4 for `hero`, 0.25 for `mid`) is
  made in slices after the first dent of a vehicle, and ahead of it only for the one that is driven, 1 ms a frame while the scheduler has nothing to do and without standing in its queue (`settled.js`): it is 40 ms of work for `near`, 120 to 230 for `hero` in Node. A vehicle hit before that has a table for the zone of its dents alone first (10 ms and 15 to 70; at priority 1 for the driven one), so its plate is straight again within a few frames. The last three
  models keep theirs, the rest is dropped and made again for another dent; until then a dented vehicle shows the field alone. Putting the parts back costs 0.6 ms (`near`) and 1 ms (`hero`) in Node.
- `aExtra.z` of painted parts is how hard a spot was hit (`damage.js`), in the copy that a dented vehicle has of its own.
- Damage copies the positions, normals and `aExtra` of a level the first time it is needed (about 330 KB for `near`, 670 KB for the followed car, where one dent costs 0.5 ms in Node against 0.3). Measured in the
  browser on the SUV with 24 dents: crossing a bumper step 9–21 ms, one more dent 6 ms, `lod` to a stale level 7 ms.
- Low: Lambert; the shader adds a reflection of sky and street that grows as a panel turns away, and lets the same image lighten and darken the paint; glass is opaque except the
  windscreens of open vehicles.
- The front wheel, fork and handlebar of two-wheelers turn about a raked axis (`RAKE`).

## Catalogue

All 19 entries are complete; a service variant is a copy of its base with changes, so readers need not follow
`base`. `trackF` of the three-wheeler is 0: its front wheel is on the centreline. `width` is without mirrors,
`height` without light bars and signs. A repeated colour is that much more frequent. The bus has 2 axles with a
wide rear tyre (`wheels: 4`); no entry uses 6.

## Sharpness

The only pictures are the lettering (`atlas.js`: 2048 × 1024 with mips, 8 × anisotropic; 1024 × 512 on Low). Texels per screen pixel at 5 m, facing the
camera, 60° vertical field: 178 px/m at 2233 × 1030, 402 px/m if 2 000 pixels show 5 m.

| surface | texels per metre | at 178 px/m | at 402 px/m |
|---|---|---|---|
| plate characters (width) | 1 990 | 11 | 5.0 |
| plate characters (height) | 2 380 | 13 | 5.9 |
| POLÍCIA on the doors | 985 | 5.5 | 2.4 |
| TÁXI on the doors | 2 220 | 12 | 5.5 |
| AMBULÂNCIA on the sides | 445 | 2.5 | 1.1 |
| destination of the bus | 825 | 4.6 | 2.1 |

## Known limits

- The reflections of the followed car take every side for a wall at one distance: what stands nearer or further slides a little against it when its face is redrawn; what moves by itself (a lamp that goes on) shows up to ten frames late.
- The wheels keep the radius of the catalogue; larger ones would change the physics.
- Doors and bonnets do not come loose; only the bumpers do.
- The light on the road has no shadows and does not climb walls (the real lamps of medium and up do).
- Shut lines are drawn, with depth by parallax: no groove is cut into the skin, not in the finest model either.
- In the batch all wheels of a vehicle share one spin and one steering angle (`setWheels`).
- Dummies are simple figures, all but the driver with few triangles; hands do not follow the steering, riders do not lean by themselves.
- Only the front doors open; rear doors, bonnets, boots and windows do not; no wipers in motion; glass cracks but does not fall out.
- `box` levels neither dent nor scratch their shape, only their paint.
- Side and rear windows of the panel van's load area and the rear doors' windows are opaque.
- The lettering uses the system's sans-serif font, stretched into fixed cells; a Q with a long tail is smaller than its neighbours.

## Tests

`tests/unit/vehiclevisual.catalogue.test.mjs`, `tests/unit/vehiclevisual.models.test.mjs`,
`tests/unit/vehiclevisual.followed.test.mjs`, `tests/unit/vehiclevisual.drape.test.mjs`, `tests/unit/vehiclevisual.damage.test.mjs` (parts on dented paint, with the table of the whole model and with that of the dent alone, failing lamps, the bumper on slopes and decks, fog lamps, the light on the road, names of levels), `tests/unit/vehiclevisual.upkeep.test.mjs` (tables for dents, slices of the builders, uploads and pools of the batch), `tests/unit/vehiclevisual.polish.test.mjs` (liveries, pace of the cube, dents, the falling bumper);
`tests/e2e/vehiclevisual.sheets.mjs` (all 19 under the real sky at noon, late afternoon, night, rain: `sheet-*.png`; samplers and programs),
`tests/e2e/vehiclevisual.close.mjs` (empty borders in the lettering, the followed car in a queue and at speed, near beside mid at 27 m, twelve cars from a few metres: `lettering.png`, `handover-*.png`, `close-*.png`),
`tests/e2e/vehiclevisual.scenes.mjs` (three streets of the real map on High, a phone on High, Low: `scene-*.png`; needs `data/`),
`tests/e2e/vehiclevisual.turntable.mjs` (pictures `day-*.png`, `mid-*.png`, `far.png`, `night.png`; each wheel by itself),
`tests/e2e/vehiclevisual.sea.mjs` (sea behind windows, single and batched; wheels in shallow water; `sea-*.png`),
`tests/e2e/vehiclevisual.motion.mjs` (the reflection of a wall from frame to frame), `tests/e2e/vehiclevisual.rims.mjs` (what crawls along the edge of a bumper: sixteen pictures shifted by parts of a pixel, `rims.png`), `tests/e2e/vehiclevisual.night.mjs` (the light on three real roads from the chase camera on Low, medium and high, a dead lamp, fog lamps: `night-*.png`; needs `data/`),
`tests/e2e/vehiclevisual.street.mjs` (cost of 120 vehicles, `street-*.png`; refusals of the batch). `before-*.png` are the pictures before the showroom pass.
`tests/e2e/vehiclevisual.polish.mjs` (police by day, night and on patrol, details of the followed car, damage and the falling bumper, programs compiled ahead, overdraw: `police-*.png`, `detail-*.png`, `damage.png`,
`overdraw.png`). `scenes` also saves ten frames of a drive past lit windows, `clip-0…9.png`. `qv1-*.png` are the pictures before this pass.
A test that wants the reflections calls `render()` three times, steps 26 frames and renders again: the cube fills with two faces a frame and fades in.

## Doors (`doors.js`)

The skin, window (with its frame where the door has one), handle, mirror, chrome and shut lines of the front doors are tagged in the model (`TAG.doorL`, `TAG.doorR`), on `mid`, `near` and `hero`. The
edges of the door lie on a row of corners of the shell: `Shell.stations` moves one there, or `Shell.snap` moves the edge by up to 5.5 cm (9 on `mid`). Behind it are a card on the inner side, the
thickness of the door, two posts and a sill; on `mid`, which has no inside, a dark pane.
While both doors are shut the vehicle is drawn as ever, in one piece: no cost. `visual.setDoor(-1 | 1, amount)` draws the body without the open door and the door as a mesh of its own that turns about
its hinge (`hingesOf(model)`), front edge, upright axis. Both share the vertices of the model or of its dented copy; what is made is one index per model and pair of doors, about 1 ms the first
time. An open door costs two draw calls. It casts no shadow; the closed car's shadow stays. On Low there are no figures in the cars: behind an open door the seats are dark, and a slumped driver is
not seen. Nothing in the game calls `setDoor` yet (`player` and `combat` are to). Bonnet and boot do not open: there is nothing under them.

## Lamps in a bunch

Four cars close behind the player burnt the road out to white: 69 % of the lower half of the picture in `vehiclevisual.convoy.mjs` on High. Two things added up. The real spots (240 cd each) now share
a budget (`Glare` in `library.js`): the driven car has all of its own, the others 100 cd together, or 280 when nobody drives. The strips of light on the road brighten the ground one after the
other, so a vehicle with lit neighbours within 32 m along the road gives less, by (1 + 0.9 × neighbours)^−1.8; the followed one keeps nearly all of its light. Now 4.5 % (2.4 % with his lamps alone:
the white of the markings). Both glide, no lamp jumps.
On a wet road the spots and the strips give 55 % less (by `wetness`): it throws the light on, away from the driver, and would be white from the chase camera.

## On a phone

`config.phone` with a `player` system: only the vehicle that is driven gets `hero` and the cube. On foot every car he walked past was built in the finest detail, 0.1 s of work each at full speed.
