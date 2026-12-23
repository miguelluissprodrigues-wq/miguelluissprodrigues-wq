# freedrive — the drive loop of the wave-1 and wave-2 builds

`src/dev/freedrive.js`, system id `freedrive`, needs `physics`. After `game:ready` it puts one box car
(4.2 × 1.8 × 1.4 m, 1200 kg) at `ctx.game.start` (the `spawn.default` anchor, the saved position, or
`at` in the harness) and lets the player drive it. It leaves the manifest when `player` lands.

It owns the input base context (`'vehicle'`), the subject (`ctx.game.setSubject`: the save remembers
where the car is) and what `ctx.debug.cam` follows. The camera itself belongs to core's debug camera.

Open it alone: `tests/harness/index.html?sys=physics,debugworld,freedrive&at=spawn.default`.

## Controls

The `vehicle` context of DESIGN 4.5, on keyboard, gamepad and touch.

| action | effect |
|---|---|
| `throttle`, `brake`, `steer`, `handbrake` | drive; the brake reverses once the car stands, the throttle brakes a car that rolls back |
| `interact` (E, X, the "!" button) | back to the nearest public road, upright, in the right-hand lane |
| `cameraNext` | next of three chase distances: 7.5, 11, 5 m |
| look | orbits the camera; it swings back 1.5 s after the last movement |
| `lookBack` | camera from the front |

The car is also brought back by itself when it is in the sea (origin below −0.2 m), within 3 m of the
world border or beyond, or has lain on its side or roof for 1.5 s. A road more than 80 m away is reached
with `ctx.game.teleport`, so that its surroundings are loaded.

Readout: three lines at the top left through `ctx.game.shell.line`: speed in km/h, street and zone
(looked up every 0.25 s), and the key of the reset. Strings: namespace `freedrive`, both languages.

## API

`ctx.systems.freedrive`: `car` (a `BoxCar`, null before `game:ready`), `object3D`, `reset()`.

Exports of the module:

- **`driveInput(input, speed, out?) → { throttle −1…1, brake, steer, handbrake }`** — the one mapping
  from actions to `vehicle.setInput` (DESIGN 6.1); `input` is `ctx.input`, `speed` signed m/s. Reverse
  starts below 0.5 m/s. Use it unchanged for catalogue vehicles, and later in `player`.
- **`roadSpot(world, x, z, heading, y?) → { x, y, z, heading } | null`** — a place in the right-hand
  lane of the nearest public road, in the permitted direction closest to `heading`, at least 6 m from the
  ends of the edge. Edges flagged `private` or `garage`, driveways, parking aisles and alleys count only
  when there is nothing else: they may have no way out. `y` chooses between a deck and the street below it,
  among roads within 30 m. Null in a world without roads.
- **`standHeight(physics, world, x, z, y?) → metres`** — what is solid at a point: the deck at height `y`,
  without `y` the street below a bridge, and over the sea a pier deck up to 30 m high when there is one.
- **`BoxCar(ctx, { x, y, z, heading })`** — the vehicle model without a visual: `setInput(input)`,
  `tick(h)` from `fixedUpdate`, `setPose(x, y, z, heading)`, `despawn()`, `body`, `wheels`, `state`
  `{ speed, onGround (wheels touching, 0–4), steerAngle (rad, + right), upright (up.y) }`. `BOX` holds
  its numbers. Runs in Node (`tests/unit/game.freedrive.test.mjs`).

**Swapping in a catalogue vehicle** (wave 2): replace the `BoxCar` and `createVisual` in `spawn()` with
`ctx.systems.vehicles.spawn(id, …)`, drop `car.tick(h)` and `visual.update(car)`, and take
`upright` from the body's rotation: it is the only field of `state` that the contract lacks.

Debug commands: `freedrive.state()` → position, heading and `state`; `freedrive.reset()`;
`freedrive.follow()` — back to the chase camera after `__game.view(…)`.

Events consumed: `game:ready`, `game:teleport` (moves the car, on to a deck when `y` is its height; see
`standHeight`), `i18n:change`. Emitted: none. Tier knobs: none; a dark
patch under the car replaces its shadow where there are no shadow maps.

## The model

A cuboid chassis with its underside at 0.32 m (R10a), so kerbs pass under it, and four rays.

- Suspension: spring from the static load over 0.11 m of sag, damping from the point velocity, clamped
  to 0…3 × static load.
- Tyres in one-tick-implicit form (R10d): lateral force rises to the friction limit at a slip angle of
  0.07 rad; below 3 m/s it holds fully. The pull of the slope is cancelled within that limit: no drift on
  cross-fall. Drive, brake and lateral force share one friction circle. There is no wheel-spin state.
- Friction from `world.surfaceAt`, wetness included, or from `deckKind.surface` on decks. Rolling
  resistance from the surface class.
- Steering lock falls with speed so that full lock asks for 7.5 m/s² (2.5 × that with the handbrake),
  and takes about 0.3 s to build up.
- 75 kW on all four wheels: 0–100 km/h in 8.7 s on the fixture (measured in Node), 130 km/h reached on
  the real terrain. A tick costs about 0.1 ms. A standing car without throttle holds itself on slopes, and sleeps.
- In a quadrant that is not at LOD0 the car stops and waits, because only the terrain is solid there
  (R10f). This happens when `__game.view` takes the camera far away.

## Known limits

- The chase camera avoids the terrain only: walls and trees can come between it and the car.
- A teleport puts the car exactly where it is asked to, even into a tree or a building. Anchors meant for
  people (`respawn.*`) may be too narrow for a car.
- Forces on dynamic bodies under a wheel are not returned to them.
- Horn, headlights, radio, map, phone and `enterExit` have no effect yet; their touch buttons are shown.
- The tail lamps do not light up.

## Tests

`tests/unit/game.freedrive.test.mjs` (model, mapping, `roadSpot`), `tests/e2e/game.skeleton.mjs` (the build).
Pictures: `tests/out/game/`.
