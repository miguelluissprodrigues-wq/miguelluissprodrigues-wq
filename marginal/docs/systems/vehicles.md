# vehicles — vehicle entities and dynamics

`src/vehicles/` except `visual/`, system id `vehicles`, needs `physics`. Implements "Vehicle entity" of
DESIGN 6.1 and R6, R8–R10, R12 of 6.3. Models: `visual/index.js` (`systems/vehiclevisual.md`); when that
module is missing or throws, a box with wheels stands in. Runs in Node without pictures.

Units: metres, seconds, kilograms, radians, newtons, N·m; speeds in m/s, only the catalogue's `topSpeed`
in km/h. Headings are compass bearings. The vehicle frame, wheel order and seats are those of DESIGN 6.1.

## Example

```js
const { vehicles } = ctx.systems;
const car = vehicles.spawn('hatch_a', { x, z, heading, color: 0x27456E });   // after game:ready; streamed: see "Where vehicles can move"
car.driver = person;                                  // anything; 'dummy' shows the built-in figure

// fixedUpdate, or whenever the input changes: it stays latched
if (car.alive) car.setInput(driveInput(ctx.input, car.state.speed, scratch));

ctx.events.on('vehicle:impact', ({ vehicle, other, impulse }) => {
  if (vehicle === car && other.kind === 'vehicle') complain(impulse / car.mass);   // m/s
});
car.despawn();                                        // at the end of the tick; then car.alive === false
```

## System API — `ctx.systems.vehicles`

| member | |
|---|---|
| `spawn(typeId, { x, y?, z, heading = 0, color?, plate?, parked?, seed?, dirt?, speed?, rails? })` → Vehicle | `y` defaults to `physics.groundAt`. With ground within 0.6 m of `y` the wheels stand on it, so the body follows the slope (to 30 %) and kerbs; higher up it drops. `parked`: asleep, hand brake on, until hit or given throttle. `speed`: m/s forward, wheels and gear to match. `rails`: starts kinematic. Unknown id: `RangeError`; NaN: `TypeError` |
| `list` | every living vehicle, read only |
| `nearest(x, z, r, filter?)` → Vehicle or null | by origin, horizontal distance |
| `solidAt(x, z)` → boolean | the quadrant there is at LOD0 **and** its colliders exist: a dynamic vehicle can move |
| `specOf(typeId)` | catalogue entry with what it inherits from `base` |
| `stats()` | `{ count, awake, rails, tickMs }` |

New bodies are seen by queries after the next step of physics (spawning costs no `physics.sync()` any more: it was 81 ms on a slow phone). Who needs them
at once calls `physics.sync()`, which costs as much as a step.

## Vehicle

Fields: `id` (number, unique), `type`, `spec`, `tuning`, `mass`, `body`, `object3D`, `visual`, `color`,
`plate`, `alive`, `parked`, `mode` (`'dynamic' | 'rails'`), `frozen`, `state`, `input`, `wheels`, `seats`, `driver`.

- **`setInput({ throttle, brake, steer, handbrake, horn, lights })`** — absent fields keep their value.
  Throttle −1…1: negative asks for reverse, and brakes above 1 m/s; positive brakes a car that rolls back
  faster than 1 m/s. Without a reverse gear (`reverse: 0`) the rider pushes back at up to 2.4 m/s (8.6 km/h), `gear` 0.
  Steer of exactly −1, 0 or 1 counts as keys and is rate-limited; any value between passes through (and
  so does ±1 for 0.4 s after such a value).
  `lights`: `undefined` = head lamps at night, in rain (> 0.15) and in fog (> 0.4) while occupied or moving; `true`/`false`; or
  `{ head?, left?, right?, hazard?, siren? }`. Brake and reverse lamps follow the pedals, indicators blink at 1.4 Hz.
- **`state`** `{ speed (signed), rpm (0 = engine off), gear (−1, 0, 1…n), slip: [per wheel], onGround (wheels
  touching: 0…n), steerAngle (+ right), health 0…1, wrecked, inWater, upsideDown }` as in the contract, plus
  `throttle` (as filtered, negative in reverse), `brake`, `horn`, `lean` (two wheels, + right), `stalled` (drowned),
  `fallen` (two wheels, on its side). `slip` is `(ω·r − v) / max(|v|, 3)`.
- **`followed`** (get, set): the player drives this one, so its model keeps the finest level and mirrors the street whatever the camera
  does. Set by `vehicles` itself on `player:enterVehicle` / `player:exitVehicle` (`{ vehicle }`), and by `freedrive`; anybody else who gives the player a vehicle sets it.
- **`ghost`** (get, set): goes through everything static but the terrain (walls, posts, trees), stands on decks and pavements all the same, and
  is solid for other vehicles. For the traffic, where the map has something in a lane.
- `setPose(x, y, z, heading)` — standing still, upright, engine on, dry; `y` undefined = ground; ends rails;
  calls `sync()`. Damage stays. `setSpeed(v)`. `forward` → unit vector of the nose (allocates).
- `despawn()` — deferred to the end of the tick, twice is harmless. While paused it happens in the same frame.
- `damage(amount)`, `repair()`. `hit()` is internal.
- `setOccupant(seat, who | null)`; `driver` reads and writes seat 0. `'dummy'` = the visual's figure.
- `wheels[i]`: `{ x, z, front, driven, load (N), load0, fx, fy (N, + ahead, + right), slip, slide (≥ 1: past the
  peak), sliding, steer, spin, omega, travel, mu, surface (class id), on, hit }`. For skid marks: `on`, `slide > 1`,
  `hit.point`, `hit.normal`, `surface`.

### Where vehicles can move (R10f)

`solidAt` asks `physics.isBuilt`. `quad:lod 0` is sent *before* physics has built the decks, kerbs and walls of the quadrant (0 to some 35 frames
earlier). A **dynamic** vehicle therefore moves only while `solidAt` is true under its origin and both axles.
Otherwise it is put to sleep where it is (`frozen`, speed 0) and goes on by itself once the colliders exist. So a
car spawned too early on a bridge does not fall, but the default `y` is wrong there: until the colliders exist
`physics.groundAt` knows neither pavements nor decks. To spawn in a quadrant that has just come to LOD0:

```js
ctx.events.on('quad:lod', async ({ tile, q, lod }) => {
  if (lod !== 0) return;
  const r = ctx.stream.quadRect(tile, q);
  const complete = await physics.ensureAround((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, 0);
  if (complete && tile.alive && tile.qlod[q] === 0) spawnParked(r);
});
```

Sleeping parked cars cost nothing and may stay outside.

### Rails (R10f)

For traffic outside LOD0. `setRails(true)` makes the body kinematic; then once per tick
`rail(x, y, z, heading, pitch = 0, speed = 0, steer = 0)` from `fixedUpdate` (pitch: nose up, rad).
It pushes dynamic bodies and is not pushed. `state.gear` and `state.rpm` follow the speed (changes up at 38 % of the
redline in the new gear, down at 30 %), `throttle` stays as it was. `setRails(false)` hands over at that speed in a matching
gear. Do that only where `vehicles.solidAt` is true at the vehicle and both its axles, not at `quad:lod 0`: elsewhere it freezes and loses its speed.

## Events

- `vehicle:spawn { vehicle }`, `vehicle:despawn { vehicle }` (body still valid in the handler), `vehicle:wrecked { vehicle }`.
- `vehicle:impact { vehicle, other, impulse, point, normal }` — once for each vehicle involved, not for a blow with a vehicle that was despawned in the same tick; `other` is the tag
  of the other side; `normal` points **out of `vehicle`**; point and normal may be null. Above
  `2·mass·9.81/60` only, at most once per pair per 0.25 s. Landing hard on the ground counts.
- Characters give no impulse, so no `vehicle:impact`: use `contact:start` of the physics bus (R8).

Consumed: `impact` of `physics.events`; `player:enterVehicle`, `player:exitVehicle`. Nothing is saved. Everything is gone after a re-initialisation.

## Model

- **Chassis**: convex hull (body and narrower cabin), underside 0.32 m; mass and centre of mass from the
  catalogue, inertia from `tuning`. A rider of 70–75 kg is added on two wheels.
- **Suspension**: one `physics.raycast` per wheel; spring, damper on the contact speed, anti-roll, bump stop,
  `0…3 ×` static load. A step in the ground is taken up at 1.2 m/s. One missed ray is bridged.
  With `vehicle.distant` 1 the ray is cast every other tick, with 2 every fourth, and in between the plane of the last contact counts, if it was static. `traffic` sets 1 on every
  vehicle that one of its drivers drives, 2 beyond 28 m; the player's own always looks (0). Rays go through `physics.wheelRay`. A tick costs 13 µs a car near the player, 7 far off (Node).
- **Tyres**: R10d in implicit form, with the friction curve of `tyres.js`. Grip = surface `mu`/`muWet` × class factor. Gravity
  along the contact plane is part of the implicit solution, so nothing creeps on a slope. A sliding wheel pushes against
  its slip, so a locked axle has little side force. Traction control and ABS are caps on torque.
  Stability control damps yaw beyond the turn asked for and cuts the engine; off with the handbrake.
- **Drivetrain**: torque curve from `power`, `torque`, `redline`; clutch slip at launch; automatic with early
  changes on a light foot and kick-down; equal torque left and right (open differential); engine drag.
  **The drag area is computed so that the catalogue's `topSpeed` is reached exactly**: change that number to change it.
- **Steering**: full lock asks for about the grip of dry asphalt at any speed; Ackermann; wheels turn into a slide by
  themselves (`counter`). In reverse full lock asks for 45 % less side force above some 6 m/s, because the steered axle comes
  last and a car at its limit would swap ends; stability control starts at 2 m/s instead of 4.
- **Two wheels**: the rider leans, the front wheel follows the lean. Falls on a speed change of 4 m/s in one tick
  or beyond about 70° of tilt; 1.2 s after it lies still, throttle picks it up. Drive and brakes ease off before a wheel lifts.
- **Damage**: `((Δv − 1.2) / tough)^1.25` per impact, Δv = impulse ÷ mass. Hatchback into a wall: 5 km/h nothing, 30 km/h
  0.77 left, 50 km/h 0.48, 80 km/h wrecked. Below 0.6 the engine weakens (to 45 %), below 0.5 it pulls to one side.
- **Water**: origin below −0.15 m where the terrain is below 0. At 0.55 m the engine stalls until `setPose`; it floats,
  fills in 10 s and sinks; wrecked when full and under. Pools and ponds are ordinary ground.
- A tick reads the velocity with a correction (`LAG`): Rapier adds gravity in 4 solver iterations but impulses at once.
  It depends on `numSolverIterations = 4` (R2).

Tuning: `tuning.js`, meaning and unit of every number in its header; `BASE` < class < id. Upgrades can
write to `vehicle.tuning` (`grip`, `gripR`, `brakeG`; others are read at spawn).

## Measured

Flat dry asphalt, in Node (`vehicles.performance.test.mjs` prints this table). Braking from 100 km/h.

| id | 0–50 | 0–100 km/h, s | top speed (catalogue) | braking, dry | wet | cornering |
|---|---|---|---|---|---|---|
| `city_a` | 4.6 | 14.0 | 160 (160) km/h | 40.2 m | 54.9 m | 0.94 g |
| `hatch_a` | 3.6 | 11.0 | 180 (180) km/h | 40.0 m | 54.9 m | 0.95 g |
| `sedan_a` | 3.4 | 8.6 | 215 (215) km/h | 39.9 m | 54.8 m | 0.96 g |
| `estate_a` | 3.5 | 9.0 | 210 (210) km/h | 39.9 m | 54.7 m | 0.96 g |
| `suv_a` | 2.8 | 8.7 | 195 (195) km/h | 41.1 m | 56.2 m | 0.91 g |
| `coupe_a` | 2.5 | 5.9 | 250 (250) km/h | 37.9 m | 52.0 m | 0.99 g |
| `super_a` | 1.5 | 3.2 | 320 (320) km/h | 36.8 m | 50.5 m | 0.99 g |
| `classic_a` | 3.6 | 10.5 | 170 (170) km/h | 42.1 m | 58.0 m | 0.87 g |
| `pickup_a` | 3.0 | 9.8 | 180 (180) km/h | 42.6 m | 58.4 m | 0.88 g |
| `van_a` | 4.0 | 13.0 | 158 (158) km/h | 43.3 m | 59.1 m | 0.87 g |
| `minibus_a` | 4.1 | 15.9 | 150 (150) km/h | 43.6 m | 59.7 m | 0.82 g |
| `tuk_a` | 13.5 | – | 70 (70) km/h | 12.2 m from 50 | 16.7 m | 0.77 g |
| `bus_a` | 13.0 | 79.9 | 110 (110) km/h | 48.8 m | 66.9 m | 0.65 g |
| `scooter_a` | 4.2 | – | 98 (98) km/h | 11.2 m from 50 | 15.3 m | 0.77 g |
| `moto_a` | 2.2 | 4.7 | 225 (225) km/h | 38.8 m | 52.5 m | 0.86 g |
| `taxi_a` | 3.4 | 8.6 | 215 (215) km/h | 39.9 m | 54.8 m | 0.96 g |
| `police_a` | 3.0 | 9.3 | 194 (194) km/h | 38.2 m | 52.3 m | 0.99 g |
| `police_b` | 2.7 | 8.1 | 205 (205) km/h | 39.2 m | 53.7 m | 0.95 g |
| `ambulance_a` | 4.2 | 14.1 | 160 (160) km/h | 42.0 m | 57.5 m | 0.89 g |

- Steady cornering of `hatch_a`: 0.96 g dry asphalt; 0.49 g wet cobble; 0.42 g sand.
- 40 driving and 80 sleeping parked cars: 0.8 to 0.9 ms (median) per tick in Node, physics step included.
- Reverse, dry and wet, every vehicle: a 0.4 s tap at 6 m/s changes the heading by at most 27° in all, at 9 m/s by 16°; no yaw left after 2 s.
- `tuk_a`: 0–30 km/h 4.9 s; 21 km/h after 6 s up a 15 % slope.
- 15 % slope, held awake: under 2 cm in 10 s at four headings, every vehicle. Put down without input, they hold on 30 %. 12 cm kerb at 100 km/h: at most 0.7 g up.

## Debugging

| command | |
|---|---|
| `vehicles.spawn(type = 'hatch_a', x?, z?, heading?, options?)` → id | default: in front of the camera |
| `vehicles.despawn(id)`, `list()`, `state(id)`, `stats()` | without id: the newest |
| `vehicles.drive(id, inputs, seconds = 1)` → ticks | or a list `[{ seconds, throttle, … }]` as `inputs`; the last input stays latched |
| `vehicles.driveTo(id, x, z, { speed = 40, analogue })` → number of points, null without a way | starts in the direction the vehicle faces; drives the right-hand lanes with keys only (`autodrive.js`); ignores traffic and signals |
| `vehicles.follow(id, [[x, z, km/h?], …], options)`, `vehicles.progress(id)` | the same along given points; `{ done, next, off, worst }` in m |
| `vehicles.telemetry(id \| null)` | text per wheel (load, slip, force, travel, surface) and lines: load blue, drive yellow, side pink, 4 kN per metre |

Tier knobs: none. The physics is the same on every tier; the visual has the knobs.

At `init` the geometry of all models is queued with `warmVehicleVisuals` (background jobs, not awaited).

## Known limits

- One visual object per vehicle. For many parked cars use the batch of the visual module.
- Six wheels: no catalogue entry uses them. The rear pair is centred on `+wheelbase/2`, 2.6 wheel radii apart, or where
  the visual puts its wheels.
- A wheel is one ray: it does not feel a wall or a kerb face from the side, and narrow gaps swallow it.
- The weight of a wheel presses on a dynamic body under it, but its tyre forces do not, and the speed of that body
  is not seen.
- The classic has weak stability control on purpose: full throttle and full lock held together make it slide out after some 3 s.
- The scripted driver follows lanes to about 1.5 m, 2 m with the bus, up to 6 m in the tightest junctions; it cannot free itself
  once stuck. It ignores bridge parapets.
- Beyond the world rectangle there is no ground; whoever drives keeps the vehicle inside.
- Damage looks at the impulse only, not at what was hit.

## Tests

`tests/unit/vehicles.{dynamics,performance,entity}.test.mjs`; the rig is `tests/lib/vehicles-rig.mjs` (`vehiclesRig`,
`provingGround(height, surface)`). `tests/e2e/vehicles.drive.mjs` (fixture), `tests/e2e/vehicles.data.mjs` (real town).
Pictures: `tests/out/vehicles/`.

## Added on 25 December

- `lights.fog`: fog lamps, front and rear. Left out, they burn with the head lamps in heavy rain (`rain` > 0.45) and fog (> 0.4), for the player's car as for the traffic (`isMurky`,
  `isFoggy` of `vehicle.js`).
- `vehicle.slump()`: whoever drives is hit and lets go: `driver` null, the figure lies over the wheel (`vehicle.slumped`), the engine idles, the vehicle rolls out along the bend it was in and
  stops. Whoever is seated on seat 0 next takes the place. Call `traffic.knockOut(vehicle)` for a driver of the traffic or one under orders.
- `vehicle.setDoor(side, amount)`: front door, side −1 left, 1 right, amount 0 shut … 1 wide open (62°). Call it every frame of the movement; false without such a door (two wheels, the bus,
  the three-wheeler). Details in `vehiclevisual.md`, "Doors".
- **Wheels and overhangs**, decided per type for the car look: radius hatch 0.31 → 0.33, sedan and estate 0.325 → 0.345, SUV 0.36 → 0.385, coupé 0.335 → 0.35, super car 0.345 → 0.355; the
  axles 4 cm further out at both ends (SUV 2 cm, super car not), so that nose, tail, seats and origin stay. `finalDrive` grew with the radius: speed per gear is unchanged. The city car, the
  classic, pickup, vans and bus were right and stay. The handling, performance and catalogue tests hold with the new numbers.
