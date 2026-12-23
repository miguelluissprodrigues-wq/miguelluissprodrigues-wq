# traffic — moving vehicles, parked cars, signals, the train

`src/ai/traffic/`, system id `traffic` (`index.js`). Needs `physics` and `vehicles` for everything solid, `environment` for lamps and
weather; reads `world.roads`, tile `parking`, `world.places`. Null-checked peers: `peds`, `player`, `audio`. Metres, seconds, radians, m/s; headings are compass bearings.

| file | what |
|---|---|
| `network.js` | lanes, ways across junctions ("moves"), junctions ("clusters"), shared narrow stretches; three-free |
| `sim.js` | the drivers' rules: following, right of way, stops, jams; three-free |
| `signals.js` | signal controller; three-free |
| `track.js` | driving lines with a speed profile |
| `wheelman.js` | steering and pedals of a real vehicle |
| `fleet.js` | which type, colour and plate, where and when; which slot is taken |
| `parking.js` | parked vehicles |
| `driver.js` | drivers under orders (`spawnScripted`) |
| `train.js`, `trainmodel.js` | timetable and poses; the picture |
| `knobs.js`, `overlay.js` | tier table; debug picture |

## API — `ctx.systems.traffic`

| member | |
|---|---|
| `signalState(signal, group)` → `'green' \| 'amber' \| 'red' \| 'flash'` | `signal`: index into `world.roads.signals`; `group` 0, 1 vehicles, 2 pedestrians. `flash` only for group 2: finish crossing, do not start. Unknown signal: `RangeError` |
| `signalRemaining(signal, group)` → s | until that lamp changes |
| `density(k?)` → number | factor on the number of driving vehicles, 0…4, 1 = normal; without argument the present one. Put it back yourself |
| `clearArea(x, z, r)` → count | removes driving and parked vehicles of traffic now, seen or not. Slots stay empty until the player has been away from them |
| `reserve({ edges?, x?, z?, r? })` → `release()` | nobody starts on these streets (edge ids, or all within a circle) or turns into them unless his lane leads nowhere else; who is there drives on; slots in the circle are not filled. Call `clearArea` too for an empty street now |
| `spawnScripted(type \| vehicle, { x, z, y?, heading, color?, plate?, seed?, driver? })` → `Driver` | below |
| `release(vehicle)` | gives a vehicle of the traffic away: its driver of ours is gone, nobody despawns it while it has an `owner` or a `driver` |
| `carsNear(x, z, r, out?)` → `[{ x, z, heading, speed, length, width, type, vehicle }]` | driving vehicles, **also those on rails**, which are not in `vehicles.list` (`vehicle` null) |
| `agentOf(vehicle)` | our driver of it, or null |
| `levelCrossings` → `[{ x, z, edge, s, closed }]` | live; 1 in the data |
| `trains()` → `[{ id, x, y, z, heading, speed, stopped, station, shown }]` | front carriage |
| `stats()` | counts, `meanSpeed`, `spawned`, `removed`, `stuck`, `rerouted`, `vanished`, `tickMs`, `frameMs` |

`_sim`, `_net`, `_parking` are for tests only.

### `Driver` (missions, police)

```js
const d = traffic.spawnScripted('sedan_a', { x, z, heading });
if (await d.driveTo({ x, z }, { speed: 50 })) …      // true on arrival, false when another order came or he is gone
d.follow(vehicle, { gap: 12 }); d.ram(vehicle); d.flee(fromVehicleOrPoint); d.stop(); d.release();
```

- `driveTo(point | { edges, s0?, s1? }, { speed?, lawful = true })`: `speed` km/h at most; `lawful` keeps limits and signals. He stops behind others.
- `follow`, `flee`, `ram` ignore limits and lamps, pass others where there is space and use the horn.
- Fields: `vehicle`, `order` (`idle drive follow flee ram`), `arrived`, `alive`. `release()` leaves the vehicle standing; it is despawned later out of sight.
- He drives a real vehicle where `vehicles.solidAt` holds, and the same vehicle in rails mode elsewhere. Stuck: he backs out and plans again.
- He does not take part in the right of way of junctions; ordinary traffic treats him as an obstacle and brakes.

## Events

Emitted: `traffic:spawn { car, vehicle }` (`vehicle` null on rails; sent again with the vehicle when it becomes a real one), `traffic:despawn { car }`,
`traffic:horn { x, z, type }`, `traffic:crossing { x, z, closed }` (bell of the level crossing; also `audio.play('bell', { x, z })`). A `car` has `id`, `type`, `v`.

Consumed: `game:ready`, `game:teleport`, `tile:enter`, `tile:exit`, `quality:change`, `config:change` (`traffic.density` 0…2, the player's setting),
`crime` (gunfire or severity ≥ 2 within 90 m, others 45 m: drivers flee), `vehicle:impact` (stop, hazard lamps, on after 4–9 s; after the third hit they flee),
`player:enterVehicle` (the vehicle is no longer ours), `contact:start` of physics.

## Needs from others

- `peds.onCrossing(crossingIndex)` → number of people drivers must let pass there: on the carriageway, plus those waiting at a zebra without a signal. As `peds` has it.
- `peds.list` with `x, z, h, speed, state`: who is on asphalt or cobble outside `stay settle busy kerb` is braked for.
- `player.vehicle`: null means on foot; then the player is braked for and parked cars within 7 m become real ones to get into.
- A siren is `vehicle.input.lights.siren` on a moving vehicle: drivers within 65 m ahead of it move right and slow down. Nothing else is asked of `police`.
- Who wants to see vehicles on rails (pedestrians before they cross, the map) must use `carsNear`: `vehicles.list` holds the real ones only.
- `streets` shows the lamps from `signalState`.

## How it works

- **Network.** Junction areas come from the widths and angles of the arms and from the control records; nodes with less than 7 m between them are one junction.
  A driver waits at the control record's line, else where his way enters the junction. Streets that lead only into dead ends, private roads, unpaved
  tracks, garages and the circuit are left out. Two carriageways drawn over each other share the width.
- **Right of way.** A junction is a gate. A driver gets a grant when nobody inside crosses his way, those who have priority would not have to brake
  (gap by time), and there is room behind it. Everything between two places where he can stand without being in the way is granted at once.
  Order: signal; free over yield-to-the-right over give way and roundabout over stop; equal: the right, then who goes straight on; all-way signs: first to arrive.
  Who has waited long is let in. Stretches with parked cars and streets marked `narrow` are gates for one direction at a time; lanes under 2.9 m for one long vehicle.
- **Rails and bodies.** Outside `real` metres of the player, or without colliders, a vehicle runs on its line and is drawn by the vehicle batch;
  inside it is a `Vehicle` driven through `setInput`. At most `dynamic` at once, two changes a frame.
- **Coming and going.** New vehicles start where the camera cannot see: beyond `appear`, outside the view cone or behind buildings; they go beyond 1.25 × `radius`. At junctions
  drivers prefer ways towards the player (× 1.8), so his surroundings stay busy.
- **Jams.** Standing 28 s without a lamp or a stop as reason: drive round an obstacle, or take another way (he keeps his turn); after 55 s (behind somebody: 100 s) go, if unseen.
- **Signals.** Junction signals joined by an edge of 30 m or less share a clock. Green 26 s, 16 s for group 1, 8 s for pedestrians in a phase of their own; amber 3 s, all red 2 s. Crossing signals:
  34 s vehicles, 9 s pedestrians. All follow from the game clock alone.
- **Parked cars.** `taken()` depends on slot, day and part of the day: fuller at night along homes, by day in town and, in fair weather, at beaches. All drawn by the batch, the nearest have a
  sleeping body; about to be hit, or with somebody on foot beside it, one becomes a vehicle of the same type, colour, plate and seed.
  A slot in which another vehicle stands stays empty.
- **Train.** Four carriages, cream over cobalt; one every 5 minutes of play each way from 05:24 to 00:54 (game time), 22 s at stations. A pure function of the clock; kinematic bodies within 160 m; windows lit at night.

Nothing is saved: the town fills up again.

## Tier knobs (`knobs.js`)

| | low | medium | high | ultra |
|---|---|---|---|---|
| `cars` driving at rush hour, at most | 22 | 36 | 64 | 84 |
| `dynamic` of them real bodies, at most | 14 | 26 | 40 | 48 |
| `real` (m) | 45 | 85 | 120 | 150 |
| `radius` / `appear` (m) | 210 / 150 | 300 / 220 | 360 / 270 | 450 / 350 |
| `parked` drawn / with `bodies` | 34 / 24 | 90 / 50 | 170 / 80 | 260 / 100 |
| `reach` of parked cars (m) | 95 | 160 | 210 | 280 |
| `variety` of private cars | 4 types | all | all | all |

DESIGN A.8's 40 driving cars are kept as the number of dynamic bodies; the others on High are on rails, because the owner asked for busier streets.

## Measured (23 Dec 2026, `data/` build of that day, busy 4-core machine, software GL)

Soak with the world systems, `streets` included (`traffic.soak.mjs`, High):

| | time | driving | contacts | mean speed | slowest 30 s | longest stand | stuck handled / rerouted / vanished |
|---|---|---|---|---|---|---|---|
| fixture, 160 cars forced | 10 min | 159 (35 real) | 0 | 9.8 km/h | 1.9 m/s | 71 s | 58 / 0 / 87 (at its edge) |
| centre of Cascais | 5 min | 60 (17) | 0 | 20.5 km/h | 4.7 m/s | 64 s | 33 / 7 / 3 |
| Marginal, signals at (1505, −486) | 5 min | 60 (14) | 0 | 19.8 km/h | 4.0 m/s | 41 s | 4 / 0 / 0 |
| roundabout (−1990, −2700) | 5 min | 61 (26) | 0 | 13.8 km/h | 2.2 m/s | 61 s | 85 / 8 / 5 |

Change between rails and body, 750 times: at most 0.23 m in place, 0.15 m/s in speed.

Vehicles in view up to 200 m, High, 1280 × 720 (`traffic.look.mjs`): moving, mean of 12 looks in 30 s; moments without any; parked at the last look.

| Marginal 18:30 | station 18:30 | Estoril signals 18:00 | roundabout 17:36 | old town 11:00 | suburb 19:00 | A5 08:30 | Marginal 21:30 |
|---|---|---|---|---|---|---|---|
| 15.3, 0, 2 | 2.8, 0, 19 | 12.3, 0, 1 | 17.2, 0, 58 | 3.4, 1 of 12, 6 | 8.6, 0, 4 | 13.8, 0, 0 | 3.4, 1 of 12, 2 |

Cost of traffic (whole frame with − without vehicles, `traffic.phone.mjs`):

| | calls | triangles | GPU memory | whole frame |
|---|---|---|---|---|
| Low, 390 × 844 and 844 × 390, three places | 6–8 | 2 000–6 500 | 0.3–0.5 MB | 42–52 calls, 117–151 k triangles, 118–129 MB |
| High, reference phone, Marginal | 67 with shadows | 234 k | 6.5 MB | 139 calls, 1.23 M, 368 MB |

CPU: traffic's own work 0.1–0.35 ms a tick and 0.05–0.2 ms a frame. Whole tick (physics, vehicles, traffic) with 40 real driving cars and 38 bodies of
parked ones in Node: median 1.8 ms, 95 % below 3.2 ms. Eighty parked bodies did not occur at any place tried.

## Debug

`traffic.stats()`, `traffic.show(on?)` (lanes white, ways across junctions blue, one-at-a-time stretches orange, waiting lines red, each driver's way in the colour of what holds him),
`traffic.at(x, z, r)`, `traffic.agents()`, `traffic.visible(reach = 200)` → `{ moving, parked, within25 }` in the camera's view, `traffic.signals()`, `traffic.train()`, `traffic.density(k)`,
`traffic.force(n | null)` (fixed number of driving vehicles), `traffic.clear(x, z, r)`, `traffic.collisions(slack)`.

## Known limits

- Single drivers wait up to about a minute and a half at the busiest junctions; the streets as a whole keep moving. In a Node run one did for 130 s before the last changes.
- Slots are few in the centre: 30 to 55 parked vehicles stand within 210 m there, not the 80 of A.8; about 130 at the shopping area by the roundabout.
- Near (190, 9) in Cascais a building stands in the carriageway edge: cars brush along it (up to 1.2 m/s, no damage).
- Vehicles on rails do not bounce: what hits them is what `modes` made real before, within 45 m of any moving foreign vehicle.
- A driver whose only way on is a reserved street takes it.
- Buses stop at bus stops but have no lines and no passengers; taxis wait at ranks (`taxi` slots) and do not pick up.
- The train does not react to anything on the rails.

## Tests

`tests/unit/traffic.{network,rules,signals,system}.test.mjs`; the rig is `tests/lib/traffic-rig.mjs` (`simRig`, `trafficRig`). `tests/e2e/traffic.soak.mjs` (long runs),
`traffic.look.mjs` (pictures and vehicles in view), `traffic.phone.mjs` (cost on phones). Pictures: `tests/out/traffic/`.
