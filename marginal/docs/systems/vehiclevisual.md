# vehiclevisual — vehicle models and the vehicle catalogue

`src/vehicles/visual/` (procedural models), `src/content/vehicles.js` (catalogue), `src/content/names.js`.
Not a registry system: `vehicles` creates the visuals, `traffic` the batch of parked cars. Metres, radians;
vehicle frame of DESIGN 6.1: origin on the ground midway between the axles, forward −Z, right +X.

## API (`src/vehicles/visual/index.js`)

**`createVehicleVisual(ctx, typeId, { color, plate, seed = 0, dirt, distance }?) → visual`.** `color` 0xRRGGBB in sRGB;
`plate` `'CS·0000'` (any two letters A–Z, four digits; anything else is replaced); `dirt` 0…1. What is left out
follows from `seed`: a colour of the catalogue's list, a plate, a little dirt. `distance`: metres to the
camera, for the level it starts with; **without it the `far` model stands in until the first `lod(d)`**, so a vehicle that
appears far away never has its near model built. Unknown types throw a `RangeError`.

| member | what |
|---|---|
| `object3D` | add it to the scene and pose it; its parent may be transformed. Removing it is up to you |
| `wheels` | one `Object3D` per wheel in the catalogue's wheel order, posed by `setWheel`. Empty handles for effects: the visible wheels are part of the body mesh and posed in the shader |
| `setWheel(i, { steer, spin, travel })` | `steer` + right, `spin` accumulated + forward, `travel` + towards the body, from static ride height. Fields may be left out. `steer` counts on the front axle only (within ±1.2 rad, in steps of 0.03°). Every wheel shows its own spin, travel and steering angle |
| `setLights({ head, brake, reverse, indL, indR, siren })` | 0…1 or booleans; a field that is left out keeps its value. `head` lights the tail lamps and the plate too. Indicators are shown as given: **the caller blinks them**. A siren above 0 flashes by itself |
| `setDamage(level)` | 0…1: scratches and dull paint from the start, cracked glass from about 0.5, a bumper hanging from one side from 0.65 (the end with the deeper dents). **0 is a full repair and also removes the dents** |
| `deform(localPoint, localDir, amount)` | dent: `localDir` is the direction of the push, into the body; `amount` its depth in metres (below 2 mm ignored, one dent at most 0.32, sum at one place at most 0.32). Radius 0.28 + 1.3 × amount, at most 0.75 m. The last 24 dents are kept and shown on every level but `box`. Only the level in view is rebuilt at once, the others when `lod` picks them |
| `setOccupants(mask)` | bit i shows the built-in dummy on seat i (every seat of the catalogue, at most 16). Default none. Inside closed bodies they are drawn on the `near` level only |
| `lod(distance)` | metres to the camera, at most once a frame, from `preRender`: picks the level (kept 10 % longer than chosen), shadow casting, visibility, blur of the wheels, the daytime lamps (lit until 20 s after the wheels last turned), asks the core pool for lamps and draws one face of the reflection cube. Call it every frame |
| `level` | 0 near, 1 mid, 2 far, 3 box. The one single visual that the camera follows is drawn with a finer `near` and mirrors its street (see "The followed car"); its `level` is 0 |
| `followed` | `false`. Set it to `true` on the vehicle that is driven, if you know which one it is: within the range it is then the followed one at once, whatever the camera looks at. Not needed for the chase camera |
| `bounds` | `Box3`, local, mirrors included; from the table in `bounds.js`, the same at every level and tier |
| `dispose()` | frees what is its own. Shared geometry stays |

**`createVehicleBatch(ctx) → batch`** — many vehicles, one draw call per (type, level) in view,
a second one for all that is blended (`near`), for see-through glass (open vehicles at `mid`) and while lamps light the road.
The same `near` models and materials as single visuals; never the finer model of the followed car.
Add `batch.object3D` to the scene at the origin. Levels, culling and shadow casters are chosen per vehicle.

- `add({ type, x, y, z, heading | quaternion, color, plate, seed, dirt }) → id`; `RangeError` for an unknown type,
  `TypeError` for a coordinate that is not a finite number (`setPose` too)
- `setPose(id, { x, y, z, heading | quaternion })`, `setWheels(id, steer, spin)`,
  `setLights(id, lights)` (all fields: missing ones are off), `setOccupants(id, mask)`, `remove(id) → boolean`, `size`
- `update(camera = ctx.camera)` — once a frame, from `lateUpdate` or `preRender`, after the camera moved.
  Nothing appears before the first call.
- `dispose()`

No damage and no real lamps in the batch: lamps lighten the road with a drawn pool of light. Same look and levels as the single visuals: when a parked car is
hit or taken, `remove` it and spawn a vehicle with the same `type`, `seed`, `color` and `plate` at its pose.
Moving far traffic may live in the batch too (`setPose`, `setWheels`).

**`warmVehicleVisuals(ctx, ids?, levels?) → Promise`** builds geometry in a scheduler job (priority 3) that
yields between parts. Without it a type is built in the frame that first needs it: measured in the browser on the busy
build machine about 110 ms for `near`, 37 ms for `mid`, 8–37 ms for the first `far`. The `vehicles` system calls it once in its `init`, without awaiting it. Of its 8 000 slices 7 last longer than 2 ms once the code is optimised (5 ms at most); in the first
seconds, before that, 2 % do (measured in Node).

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
main, split, layered, beam, glass, proxy, bounds }`, `buildShell(id, level)`; levels `hero near mid far box`.

## Events and debug commands

Events: none. `turntable.js` is a stage for the harness that no manifest lists: serve it under a registered id
(`tests/e2e/vehiclevisual.turntable.mjs`); command `vehiclevisual.show({ vehicles, parked, camera })`.

The real head lamp of a single visual is one spot light of 240 cd × night (0.35 of it at dusk) at 1.9 m, a metre inside the nose, tilted 5° down: higher
than the lamps, because a matt road lit at their height stays black.

## Tier knobs (`VEHICLE_KNOBS`, `library.js`)

| | low | medium | high | ultra |
|---|---|---|---|---|
| `hero`: finer model for the followed visual, within so many chase distances (2.6 m + 1.2 × length) | — | — | 2.2 | 2.6 |
| `near` / `mid` / `far` / `box` up to (m) | — / 15 / 70 / 320 | 14 / 50 / 220 / 550 | 27 / 75 / 320 / 800 | 35 / 110 / 450 / 1100 |
| `cube`: reflection cube of that vehicle, pixels per face | — | — | 256 | 256 |
| `spot`: real head lamps within (m) | none | 35 | 45 | 45 |
| `beam`: drawn light on the road within (m) | 60 | 90 | 120 | 150 |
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

Two draw calls for a vehicle at `near` (solid; blended), one at the other levels (two for the convertible at `mid`, the
three-wheeler at `mid` and `far`, and for any vehicle whose lamps light the road), plus one per shadow cascade at `near` and `mid`
within 60 m.

| level | triangles, cars and vans | minibus, bus | three-wheeler | two-wheelers | service variants |
|---|---|---|---|---|---|
| hero | 31 800–40 700 | 40 000, 47 000 | 21 900 | 7 600–8 100 | up to 40 300 |
| near | 12 600–15 700 | 16 100, 15 500 | 11 100 | 5 000–5 500 | up to 16 400 |
| mid | 3 600–4 000 | 4 300–4 500 | 3 400 | 1 400–1 600 | up to 4 200 |
| far | 530–750 | 610–770 | 660 | 450–480 | up to 710 |
| box | 74–86 | 86 | 86 | 38 | 86 |

Limits per class, close to these figures, are in `tests/unit/vehiclevisual.models.test.mjs`. People are part of `near`, seat taken or not.

The reflection cube costs one more render a frame while the followed car moves (every twelfth frame when it stands): on the real map
11 draw calls and 48 000 to 124 000 triangles (stage `aux` of `stats()`), all six faces in the frame in which another vehicle becomes the followed one or it
jumps more than 8 m. It takes 6 MB (`vehicles.street`), the lettering 2.7 MB (0.7 on Low).

120 vehicles in view (40 single ones driving, 80 parked in a batch, along a 300 m street, eye at 3 m;
`tests/e2e/vehiclevisual.street.mjs`, 1280 × 720), against the shares of DESIGN A.7:

| tier | main calls | main triangles | shadow calls, triangles | GPU memory | `lod` + `update` |
|---|---|---|---|---|---|
| high | 78 (budget 130) | 250 300 | 40, 109 700 | 10 MB | 0.3 ms |
| low | 68, 3 of them glass | 34 000 (budget 50 000) | none | 1.9 MB | 0.3 ms |

No budget exists for vehicle draw calls on Low (150 for the whole frame): 68 is a large part of it. Traffic
that needs no dents should live in the batch there.

## How it works

- `designs.js` has the parameters of each body, `shell.js` lofts them into one closed skin (profile, plan and
  section curves, wheel wells, greenhouse, open beds), `car.js` puts the parts on it by projection
  (`details.js`), `machines.js` builds the scooter, the motorcycle and the three-wheeler.
- **Materials** (`material.js`; the GLSL is in `surfaces.js`). Two programs: `solid` for near models, neither blended nor with `discard`,
  so that a phone's GPU skips hidden fragments; and a blended one for coarse models in one call and for the second call of near ones. What a
  surface is made of is a vertex attribute; paint, dirt, lamps, wheel pose, seats, plate and damage are instance attributes (24 floats, all used).
  12 attribute slots and 7 samplers are active, shadow and environment maps included; no float texture is required on Low or medium.
- **Draped parts** (`drape.js`). On `near` and `hero`, panel gaps, stripes, lettering, chrome lines, grilles and intakes are laid on the finished triangles of the
  shell, the bumpers and the arch lips below them: `b.chunk().skin` marks those, `drape` (metres above; option of `patch` and `ribbon`) what is laid. A face stays
  whole where the skin is flat to 1 mm, else it is cut along the skin's edges, and takes the skin's normals. Bands lie 2 mm up, gaps 4, lettering 6. It adds about half to the
  time a `near` or `hero` model takes to build. A part more than 35 mm from its skin is dropped: subdivide it, or give `off`.
- **Hand-over.** Over the last quarter of the `near` range windows darken to the opaque glass of `mid` (`uVehNear`), except on open vehicles and the followed car; the wheels of `mid` have
  their spokes from the shader, by number and width in the shade of the style.
- **Two calls.** Near models are sorted solid first; from `split` on: contact shadow, lettering and panel gaps, discs of fast wheels, light on the road,
  see-through glass. Coarse ones: contact shadow, solid, lettering, opaque glass; behind `split` the light on the road and see-through glass.
- **Render order.** The body is drawn at 15, before the sea (`layers.WATER`), and writes depth: wheels standing in shallow water are seen through
  it. The second mesh is drawn at `layers.TRANSPARENT` (30) and writes **no** depth: the sea shows in the windows, and so does what
  is drawn later (`layers.FX`), untinted when it is behind the car. Something transparent between 20 and 30 shows as well.
  Effects between the camera and a window must be drawn after 30.
- **Paint** (`paint.js`): solid, metallic (flakes while a pixel can show them), pearl or matt, by type, colour and seed; some types have a white or black roof. Over it
  lies a clear coat of its own roughness. Its reflectance is 0.095 head-on, about twice that of real lacquer, by choice. Rain puts drops on it, dirt dulls it.
- **Reflections.** Paint, glass and chrome mirror `vehStreet()`: the sky's cube, and in front of it a made-up skyline and the road. The followed
  car mirrors the cube of `street.js` instead: sky, near ground, paving, buildings and landmarks, found **by the names of the scene's children** (`SEEN`); a mesh
  that is renamed drops out of the reflections. Other vehicles, people, plants, far terrain and the sea are not in it.
- Highlights widen where normals vary within a pixel, and normals that look away from the eye are turned back: both against sparkling edges.
- Everything on lamps, dials, grilles, tyres and panel gaps is computed in the shader, so it has no texels. Lettering has: see "Sharpness".
- A vehicle with 6 wheels would need `iTravel`, `iPose` and `iMisc` slots for two more wheels; there is none in the
  catalogue. Until then its third axle would have to copy the second one (`MOVE` ids 3 and 4 in the model).
- The shadow pass draws a simplified body from the end of the same index (`onBeforeShadow`). Two-wheelers and
  the three-wheeler cast their `mid` model.
- Damage copies the positions and normals of a level the first time it is needed (about 330 KB for `near`, 670 KB for the followed car, where one dent costs 0.5 ms in Node against 0.3). Measured in the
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

- Reflections of the followed car lag by up to ten frames, and distances in them are guessed (14 m), so that they slide a little against the street.
- The light on the road is a flat strip: where the road bends upward within 17 m it sinks in, and it lies over the lowest 13 cm of what stands in it.

- In the batch all wheels of a vehicle share one spin and one steering angle (`setWheels`).
- Dummies are simple figures, all but the driver with few triangles; hands do not follow the steering, riders do not lean by themselves.
- Doors, bonnets and windows do not open; no wipers in motion; glass cracks but does not fall out.
- `box` levels neither dent nor scratch their shape, only their paint.
- Side and rear windows of the panel van's load area and the rear doors' windows are opaque.
- The lettering uses the system's sans-serif font, stretched into fixed cells; a Q with a long tail is smaller than its neighbours.
- Dents move the points of gaps and lettering like those of the skin, but between the points the two may part by some millimetres.

## Tests

`tests/unit/vehiclevisual.catalogue.test.mjs`, `tests/unit/vehiclevisual.models.test.mjs`,
`tests/unit/vehiclevisual.followed.test.mjs`, `tests/unit/vehiclevisual.drape.test.mjs`;
`tests/e2e/vehiclevisual.sheets.mjs` (all 19 under the real sky at noon, late afternoon, night, rain: `sheet-*.png`; samplers and programs),
`tests/e2e/vehiclevisual.close.mjs` (empty borders in the lettering, the followed car in a queue and at speed, near beside mid at 27 m, twelve cars from a few metres: `lettering.png`, `handover-*.png`, `close-*.png`),
`tests/e2e/vehiclevisual.scenes.mjs` (three streets of the real map on High, a phone on High, Low: `scene-*.png`; needs `data/`),
`tests/e2e/vehiclevisual.turntable.mjs` (pictures `day-*.png`, `mid-*.png`, `far.png`, `night.png`; each wheel by itself),
`tests/e2e/vehiclevisual.sea.mjs` (sea behind windows, single and batched; wheels in shallow water; `sea-*.png`),
`tests/e2e/vehiclevisual.street.mjs` (cost of 120 vehicles, `street-*.png`; refusals of the batch). `before-*.png` are the pictures before the showroom pass.
A test that wants the reflections calls `render()` twice: the first fills the cube.
