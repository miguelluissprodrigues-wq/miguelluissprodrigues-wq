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
| `lod(distance)` | metres to the camera, at most once a frame: picks the level (kept 10 % longer than chosen), shadow casting, visibility, and asks the core pool for lamps. Call it every frame while the lights are on: the real lamps follow the body here |
| `level` | 0 near, 1 mid, 2 far, 3 box |
| `bounds` | `Box3`, local, mirrors included; from the table in `bounds.js`, the same at every level and tier |
| `dispose()` | frees what is its own. Shared geometry stays |

**`createVehicleBatch(ctx) → batch`** — many vehicles, one draw call per (type, level) in view,
a second one for see-through glass (`near`; open vehicles at `mid` too).
Add `batch.object3D` to the scene at the origin. Levels, culling and shadow casters are chosen per vehicle.

- `add({ type, x, y, z, heading | quaternion, color, plate, seed, dirt }) → id`; `RangeError` for an unknown type,
  `TypeError` for a coordinate that is not a finite number (`setPose` too)
- `setPose(id, { x, y, z, heading | quaternion })`, `setWheels(id, steer, spin)`,
  `setLights(id, lights)` (all fields: missing ones are off), `setOccupants(id, mask)`, `remove(id) → boolean`, `size`
- `update(camera = ctx.camera)` — once a frame, from `lateUpdate` or `preRender`, after the camera moved.
  Nothing appears before the first call.
- `dispose()`

No damage and no real lamps in the batch. Same look and levels as the single visuals: when a parked car is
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
attributes and index, `.material` and `.glass` the shared materials, `makeMeshes` the pair of meshes, `instanceBuffer(n)` and `wrapGeometry(model, data)` the
instance attributes; `batch.js` is the example.

Three-free, for Node: `models.js` `buildModel(id, level) → { position, normal, mat, col, extra, tags, index,
main, glass, proxy, bounds }`, `buildShell(id, level)`.

## Events and debug commands

Events: none. `turntable.js` is a stage for the harness that no manifest lists: serve it under a registered id
(`tests/e2e/vehiclevisual.turntable.mjs`); command `vehiclevisual.show({ vehicles, parked, camera })`.

The real head lamp of a single visual is one spot light of 240 cd × `uNight` at 1.9 m, a metre inside the nose, tilted 5° down: higher
than the lamps, because a matt road lit at their height stays black.

## Tier knobs (`VEHICLE_KNOBS`, `library.js`)

| | low | medium | high | ultra |
|---|---|---|---|---|
| near / mid / far / box up to (m) | — / 15 / 70 / 320 | 14 / 50 / 220 / 550 | 22 / 75 / 320 / 800 | 35 / 110 / 450 / 1100 |
| real headlamps within (m) | none | 35 | 45 | 45 |
| casts shadows within (m) | none | 60 | 60 | 60 |
| contact shadow under the car | 0.75 | 0.45 | 0.45 | 0.45 |

Knobs are read at `lod` and `update`, so changes between medium, high and ultra need nothing. Crossing Low
needs new visuals (`ctx.game.reinit()` does that).

## Cost

Every vehicle is **one draw call, two while its glass is see-through** (`near`; the convertible at `mid` and the
three-wheeler at `mid` and `far` too; never the two-wheelers), plus one per shadow cascade at `near` and `mid` within 60 m.

| level | triangles, cars and vans | minibus, bus | three-wheeler | two-wheelers | service variants |
|---|---|---|---|---|---|
| near | 11 800–13 700 | 15 100 | 11 300 | 4 500–5 000 | up to 14 300 |
| mid | 3 500–3 950 | 4 300–4 450 | 3 300 | 1 300–1 500 | up to 4 100 |
| far | 530–750 | 610–770 | 660 | 440–480 | up to 710 |
| box | 74–86 | 86 | 86 | 38 | 86 |

The guide of the brief is about 12 000, 3 000 and 600 for a car. Limits per class, close to these figures, are in
`tests/unit/vehiclevisual.models.test.mjs`. People (driver about 580, each passenger 86) are part of `near`, seat taken or not.

120 vehicles in view (40 single ones driving, 80 parked in a batch, along a 300 m street, eye at 3 m;
`tests/e2e/vehiclevisual.street.mjs`, 1280 × 720), against the shares of DESIGN A.7:

| tier | main calls | main triangles | shadow calls, triangles | GPU memory | `lod` + `update` |
|---|---|---|---|---|---|
| high | 74 (budget 130), 8 of them glass | 203 600 | 38, 106 400 | 7 MB | 0.1 ms |
| low | 68, 3 of them glass | 33 700 (budget 50 000) | none | 1.8 MB | 0.1 ms |

No budget exists for vehicle draw calls on Low (150 for the whole frame): 68 is a large part of it. Traffic
that needs no dents should live in the batch there.

## How it works

- `designs.js` has the parameters of each body, `shell.js` lofts them into one closed skin (profile, plan and
  section curves, wheel wells, greenhouse, open beds), `car.js` puts the parts on it by projection
  (`details.js`), `machines.js` builds the scooter, the motorcycle and the three-wheeler.
- One program (`material.js`) for all vehicles, blended; `forceSinglePass`. The index is sorted: solid parts,
  lettering and panel gaps, opaque glass, see-through glass. What a surface is made of is a vertex attribute; paint, dirt,
  lamps, wheel pose, seats, plate and damage are instance attributes (24 floats, all used). 15 of the 16 guaranteed
  attribute slots are used. Steering angles and indicators are packed two to a float (`packSteer`, `packPair`).
- **Render order.** Two meshes share geometry and instances. The body is drawn at 15, after the road markings
  (`layers.DECAL`) and before the sea (`layers.WATER`), and writes depth: wheels standing in shallow water are seen through it.
  See-through glass is drawn at `layers.TRANSPARENT` (30) and writes **no** depth: the sea shows in the windows, and so does what
  is drawn later (`layers.FX`), untinted when it is behind the car. Something transparent between 20 and 30 shows as well.
  Only glass is see-through that way: effects between the camera and a window must be drawn after 30.
- A vehicle with 6 wheels would need `iTravel`, `iPose` and `iMisc` slots for two more wheels; there is none in the
  catalogue. Until then its third axle would have to copy the second one (`MOVE` ids 3 and 4 in the model).
- The shadow pass draws a simplified body from the end of the same index (`onBeforeShadow`). Two-wheelers and
  the three-wheeler cast their `mid` model.
- Damage copies the positions and normals of a level the first time it is needed (about 300 KB for `near`). Measured in the
  browser on the SUV with 24 dents: crossing a bumper step 9–21 ms, one more dent 6 ms, `lod` to a stale level 7 ms.
- Low: Lambert; the sky's reflection is added from `uEnvMap` in the shader; glass is opaque except the
  windscreens of open vehicles.
- The front wheel, fork and handlebar of two-wheelers turn about a raked axis (`RAKE`).

## Catalogue

All 19 entries are complete; a service variant is a copy of its base with changes, so readers need not follow
`base`. `trackF` of the three-wheeler is 0: its front wheel is on the centreline. `width` is without mirrors,
`height` without light bars and signs. A repeated colour is that much more frequent. The bus has 2 axles with a
wide rear tyre (`wheels: 4`); no entry uses 6.

## Known limits

- In the batch all wheels of a vehicle share one spin and one steering angle (`setWheels`).
- Dummies are simple figures, all but the driver with few triangles; hands do not follow the steering, riders do not lean by themselves.
- Doors, bonnets and windows do not open; no wipers in motion; glass cracks but does not fall out.
- `box` levels neither dent nor scratch their shape, only their paint.
- Side and rear windows of the panel van's load area and the rear doors' windows are opaque.
- The lettering uses the system's sans-serif font, stretched into fixed cells.

## Tests

`tests/unit/vehiclevisual.catalogue.test.mjs`, `tests/unit/vehiclevisual.models.test.mjs`,
`tests/e2e/vehiclevisual.turntable.mjs` (pictures `day-*.png`, `mid-*.png`, `far.png`, `night.png`; each wheel by itself),
`tests/e2e/vehiclevisual.sea.mjs` (sea behind windows, single and batched; wheels in shallow water; `sea-*.png`),
`tests/e2e/vehiclevisual.street.mjs` (cost of 120 vehicles, `street-*.png`; refusals of the batch).
