# freedrive — the drive loop of the wave-2 build

`src/dev/freedrive.js`, system id `freedrive`, needs `physics` and `vehicles`; `characters` when it is there. After
`game:ready` it puts one vehicle of the catalogue (`hatch_a`, or the one of the save) with a driver at `ctx.game.start` and
lets the player drive it. It leaves the manifest when `player` lands.

It owns the input base context (`'vehicle'`), the subject (`ctx.game.setSubject`: the save remembers where the vehicle is) and
what `ctx.debug.cam` follows. The camera itself belongs to core's debug camera.

Open it alone: `tests/harness/index.html?sys=physics,debugworld,freedrive,vehicles,characters&at=spawn.default`.

## Controls

The `vehicle` context of DESIGN 4.5, on keyboard, gamepad and touch.

| action | effect |
|---|---|
| `throttle`, `brake`, `steer`, `handbrake`, `horn` | to `vehicle.setInput`; the brake reverses once the vehicle stands, the throttle brakes one that rolls back |
| `interact` (E, X, the road button) | back to the nearest public road, upright, repaired, in the right-hand lane |
| `enterExit` (F, Y, the car button) | the next vehicle of the catalogue in place of this one, at the same pose |
| `headlights` | head lamps on or off; until it is pressed they follow the night |
| `cameraNext` | next of three chase distances |
| look, `lookBack` | orbit (swings back after 2 s); view from the front |

While a driver under orders has the vehicle (`owner` is `'traffic.driver'`, after `traffic.spawnScripted(car)`), the controls do nothing.

The vehicle is also brought back by itself when it sinks (origin below −0.5 m in the sea), within 3 m of the world border or
beyond, or, with three wheels or more, after 1.5 s on its side or roof. A road more than 80 m away is reached with
`ctx.game.teleport`, so that its surroundings are loaded.

**The "Free drive" page** of the pause menu (`ctx.game.shell.page`) has everything by touch: vehicle (a list of all; choosing one goes back to the game), back to the
road, time of day (quarter hours), weather (instantly, held for 12 game hours), camera (near, normal, far), quality, language, battery saver. The map button is taken away
(`ctx.input.offer('map', false)`): nothing answers it yet.

Readout: three lines at the top left through `ctx.game.shell.line`: speed and gear (`R`, `N`, `1`…), street and zone (looked up every
0.25 s), the two keys and the name of the vehicle (on touch the name alone). Strings: namespace `freedrive`, both languages.

The very first start (anchor `spawn.default`, no save) is moved to the lane beside the forecourt, at most 40 m away; a saved place is
taken as it is.

## The street sketch (`src/dev/streetsketch.js`)

`physics` has colliders for kerbs, decks, barriers and props, but nothing in this wave draws them. Until a system `streets` exists,
freedrive draws them for the LOD0 quadrants with the builders of `debugworld`: raised pavements and deck tops in
`terrain.surfaceMaterial(null)`, deck sides, walls, fences and hedges as plain prisms, rails, road marks, the lines of marked bays, and the
19 kinds of props. Job label `freedrive.streets` (priority 1). Three meshes per quadrant and one instanced mesh per kind of prop. Beyond LOD0 there are no
bridges, walls or marks; lamps and signals give no light; fences are opaque. It does nothing as soon as `ctx.systems.streets` is there.

## What stands around

When `traffic` is there it parks the cars and free drive places none. Otherwise, at the start and again after a teleport of more than 150 m: parked vehicles in free `parking` slots within 140 m (real entities, asleep,
models that fit the bay, by `spawnWeight`). In both cases people on pavement, plaza, sand or lawn 6 to 24 m away. The same place gives the same scene.
At most, per tier (`SCENE`): 6 cars and 5 people on Low, 12 and 8, 14 and 10, 18 and 12 on Ultra. Driving away does not bring new ones.

The driver is a character with the `drive` clip, hands and feet placed by `cockpitOf` of the vehicle models; a helmet on two wheels,
a uniform in police cars and ambulances. On Low closed cars have the built-in figure instead, which cannot be seen: windows are opaque there.

## API

`ctx.systems.freedrive`: `car` (the `Vehicle`, null before `game:ready` and for two frames during a change), `object3D`, `reset({ heading?, sunk? })`,
`change(typeId?)` (default the next of the catalogue; there two frames later).

Exports of the module:

- **`driveInput(input, speed, out?) → { throttle −1…1, brake, steer, handbrake }`** — the one mapping from actions to
  `vehicle.setInput` (DESIGN 6.1); `input` is `ctx.input`, `speed` signed m/s. Reverse starts below 0.5 m/s. It also calls `input.setVehicleSpeed(speed)`, which the touch steering needs. Use it unchanged in `player`.
- **`roadSpot(world, x, z, heading, y?) → { x, y, z, heading } | null`** — a place in the right-hand lane of the nearest public road, in the
  permitted direction closest to `heading`, at least 6 m from the ends of the edge. Edges flagged `private` or `garage`, driveways,
  parking aisles, alleys and roads without a way back (`connected`) count only when there is nothing else. `y` chooses between a deck and
  the street below it, among roads within 30 m. Null in a world without roads.
- **`freeSpot(world, x, z, heading, y, free) → as roadSpot`** — the same, moved along the street in steps of 10 m, up to 60 m, to the first place for which
  `free(x, z)` holds; the first spot when none does. The way back to the road uses it, so that the car is not put into the traffic.
- **`standHeight(physics, world, x, z, y?) → metres`** — what is solid at a point: the deck at height `y`, without `y` the street below a
  bridge, and over the sea a pier deck up to 30 m high when there is one.
- **`framing(dims, view = 0) → { distance, height, pitch }`** — chase camera for a vehicle of this size, for `ctx.debug.cam.follow`; views 0
  normal, 1 far, 2 close. Distance 2.6 m + 1.2 × length: 7.5 m behind the hatchback, 15.7 m behind the bus, 4.8 m behind the scooter.

Debug commands: `freedrive.state()` → position, heading, `id`, `type`, `upright` and the vehicle's `state`; `freedrive.reset()`;
`freedrive.vehicle(type?)`; `freedrive.scene()` → `{ parked, people }`; `freedrive.follow()` — back to the chase camera after `__game.view(…)`.

Events consumed: `game:ready`, `game:teleport` (moves and repairs the vehicle, on to a deck when `y` is its height), `i18n:change`. Emitted: none.
Save part `{ v: 1, type, color, view }` (`view`: chase distance, index as in `framing`, 0 when it is missing); place and heading are core's part, clock and weather those of `environment`.

## Known limits

- A teleport puts the vehicle exactly where it is asked to, even into a tree or a building, and so does a change to a longer vehicle in a
  narrow place. Anchors meant for people (`respawn.*`) may be too narrow for a car.
- People do not react: a car drives through them.
- Radio, map and phone have no effect yet; head lamps, radio and phone have no touch control (lamps follow the night).
- Two-wheelers are pushed backwards at 8.6 km/h at most.

## Tests

`tests/unit/game.freedrive.test.mjs` (mapping, `roadSpot`, `standHeight`, `framing`), `tests/e2e/game.skeleton.mjs` (controls, touch, gamepad, pause,
rescue), `tests/e2e/game.freedrive.mjs` (the build on the real world: lap, day, tiers, every vehicle, reload, budgets). Pictures: `tests/out/game/`.
By touch: `tests/e2e/phone.drive.mjs` (300 m of street on four profiles, the slider, and slalom, roundabout, lane change, three-point turn and parking bay with four vehicles).
