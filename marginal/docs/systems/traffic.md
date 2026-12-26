# traffic — moving vehicles, parked cars, signals, the train

`src/ai/traffic/`, system id `traffic` (`index.js`). Needs `physics` and `vehicles` for everything solid, `environment` for lamps and
weather; reads `world.roads`, tile `parking`, `world.places`. Null-checked peers: `peds`, `player`, `audio`. Metres, seconds, radians, m/s; headings are compass bearings.

| file | what |
|---|---|
| `network.js` | lanes, ways across junctions ("moves"), junctions ("clusters"), shared narrow stretches; three-free |
| `sim.js` | the drivers' rules: following, right of way, stops, jams; three-free |
| `passing.js` | past what stands in the way: tested manoeuvres, room on the lanes of others, backing up; three-free |
| `signals.js` | signal controller; three-free |
| `track.js` | driving lines with a speed profile |
| `wheelman.js` | steering and pedals of a real vehicle |
| `fleet.js` | which type, colour and plate, where and when; which slot is taken |
| `parking.js` | parked vehicles |
| `driver.js`, `giveway.js` | drivers under orders (`spawnScripted`); who of two of them makes way |
| `train.js`, `trainmodel.js` | timetable and poses; the picture |
| `knobs.js`, `overlay.js` | tier table; debug picture |

## API — `ctx.systems.traffic`

| member | |
|---|---|
| `signalState(signal, group)` → `'green' \| 'amber' \| 'red' \| 'flash'` | `signal`: index into `world.roads.signals`; `group` 0, 1 vehicles, 2 pedestrians. `flash` only for group 2: finish crossing, do not start. Unknown signal: `RangeError` |
| `signalRemaining(signal, group)` → s | until that lamp changes. Unknown signal: `RangeError` |
| `density(k?)` → number | factor on the number of driving vehicles, 0…4, 1 = normal; without argument the present one. Put it back yourself. No finite number: `RangeError` |
| `clearArea(x, z, r)` → count | removes driving and parked vehicles of traffic now, seen or not. Slots stay empty until the player has been away from them. A vehicle that was ours but has an `owner` or a `driver` now stays. No finite numbers: `RangeError` |
| `reserve({ edges?, x?, z?, r? })` → `release()` | nobody starts on these streets (edge ids, or all within a circle) or turns into them unless his lane leads nowhere else; who is there drives on; slots in the circle are not filled. Call `clearArea` too for an empty street now. No finite numbers: `RangeError` |
| `spawnScripted(type \| vehicle, { x, z, y?, heading, color?, plate?, seed?, driver? })` → `Driver` | below |
| `release(vehicle)` | gives a vehicle of the traffic away: `owner` and our stand-in driver (`'dummy'`) become null. See "Vehicles nobody owns": **set `owner` or `driver` to keep it** |
| `carsNear(x, z, r, out?)` → `[{ x, z, heading, speed, length, width, type, vehicle }]` | driving vehicles, **also those on rails**, which are not in `vehicles.list` (`vehicle` null). With `out`, an array of an earlier call, its entries are written over: do not keep them |
| `knockOut(vehicle)` → boolean | the driver is hit and lets go: works for the traffic, for drivers under orders (their promise gives false, `alive` ends) and for any other figure at a wheel; not for the player (false). He lies over the wheel, the vehicle rolls out and belongs to nobody. Emits `traffic:driverDown { vehicle }` |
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

- `driveTo(point | { edges, s0?, s1? }, { speed?, lawful = true })`: `speed` km/h at most; `lawful` keeps limits and signals. He stops behind others who drive.
- `siren` (get, set): the siren of his vehicle, the same as `vehicle.input.lights.siren`. Whatever somebody else puts into `vehicle.input.lights` (`siren`, `head`, `left`, `right`,
  `hazard`) stays on beside the driver's own lamps until something else is put there.
- `follow` and `ram` need a vehicle or `{ x, z }`, `driveTo` a point or a route, `flee` takes either or nothing: a missing one is a `TypeError`, coordinates, `speed` or `gap` that are no
  numbers a `RangeError`, at the call. When the target despawns, the promise gives false and he is `idle` (`flee`: he goes on). A released driver answers every order with false.
- `follow`, `flee`, `ram` ignore limits and lamps, pass others where there is space and use the horn.
- Fields: `vehicle`, `order` (`idle drive follow flee ram`), `arrived`, `alive`. `release()` leaves the vehicle standing; it is despawned later out of sight.
- He drives a real vehicle where `vehicles.solidAt` holds, and the same vehicle in rails mode elsewhere; idle, too, it becomes a real one again as soon as the ground is solid. Stuck: he backs out at a walk
  (1.5 m/s) and plans again. He never backs into anybody, nor into walls, posts and trees (two rays from the corners of his tail): with less than 1.6 m free behind him (1.2 before a wall) he stays, and he
  stops 0.7 m before whoever stands or comes up there, 0.3 m before a wall.
- **Nose to nose** with another driver under orders for 2 s where neither gets past: one of the two backs up (at most 2.7 m/s) and lets the other one by. It is the one with the shorter way back; when that is the same, the younger.
  His way back (`wayBack` in `giveway.js`, up to 420 m, over any number of nodes) ends at the first place where the street is wide enough for both, at its edge, or round a corner in a side street that
  is not on the way of the other one, deep enough to be clear of that way. A side street counts as 10 m more, a sharp corner as 20 m, a road faster than 45 km/h as 70 m. A place he could not get to, or
  where the other one stood for 6 s all the same, is not tried again; who has something right behind him is not asked for 25 s. No way back for either (0.5 % of the narrow streets: closed at both ends):
  they back out as from any obstacle, by turns of 12 s. While it is settled who backs up, those older ways out (`shut`, `stuck`) are off.
- Lawful too, he drives slowly round what stands in his lane (parked, broken down, left): the least of six offsets that is free, 3.4 m to the left at most; too close to turn out,
  he backs up first. Behind somebody who drives, or a person, he stops; when one of the traffic has stood nose to nose with him for 8 s, he makes space, too.
- He does not take part in the right of way of junctions; ordinary traffic treats him as an obstacle and brakes.

### Vehicles nobody owns

A vehicle of the traffic or a parked car that was wrecked, released, or taken by the player belongs to nobody afterwards (`owner` null). It is despawned once it has neither `owner` nor
`driver` and is more than 260 m from the player, or 130 m and out of sight, or 90 m when more than ten lie about. While somebody owns or drives it, it stays. A system
that wants to keep such a vehicle (a garage, the player's own car) sets `vehicle.owner`.

## Events

Emitted: `traffic:driverDown { vehicle }` (`knockOut`), `traffic:spawn { car, vehicle }` (`vehicle` null on rails; sent again with the vehicle when it becomes a real one), `traffic:despawn { car }`,
`traffic:horn { x, z, type }`, `traffic:crossing { x, z, closed }` (bell of the level crossing; also `audio.play('bell', { x, z })`). A `car` has `id`, `type`, `v`.

Consumed: `game:ready`, `game:teleport`, `tile:enter`, `tile:exit`, `quality:change`, `config:change` (`traffic.density` 0…2, the player's setting),
`crime` (gunfire or severity ≥ 2 within 90 m, others 45 m: drivers flee), `vehicle:impact` (stop, hazard lamps, on after 4–9 s; after the third hit they flee),
`player:enterVehicle` (the vehicle is no longer ours), `contact:start` of physics.

## Needs from others

- `peds.onCrossing(crossingIndex)` → number of people drivers must let pass there: on the carriageway, plus those waiting at a zebra without a signal. As `peds` has it.
- `peds.list` with `x, z, h, speed, state`: who is on asphalt or cobble outside `stay settle busy kerb` is braked for.
- `player.vehicle`: null means on foot; then the player is braked for and parked cars within 5 m become real ones to get into.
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
  Who has waited long is let in. Stretches with parked cars and streets marked `narrow` are gates for one direction at a time, shut as well while the player or a scripted driver comes through the other way or drives up to the far end (35 m); lanes under 2.9 m for one long vehicle.
- **Rails and bodies.** Outside `real` metres of the player, or without colliders, a vehicle runs on its line and is drawn by the vehicle batch;
  inside it is a `Vehicle` driven through `setInput`. At most `dynamic` at once, two get one in a frame, the nearest first: when all are taken, the farthest gives its body up to whoever is at least 4 m nearer.
  Whoever is within 15 m of the player, or will be within 8 m of him in the next 1.2 s if both go on as they do, always has a body and waits for no turn, also beyond `dynamic` (up to 5 more in the longest queues of Estoril).
- **Coming and going.** New vehicles start where the camera cannot see: beyond `appear`, outside the view cone or behind buildings; they go beyond 1.25 × `radius`. On roads faster than 50 km/h more of them start (by the square of the limit, five times at most), because who drives fast is soon gone: twice as many are on the A5 as before. At junctions
  drivers prefer ways towards the player (× 1.8), so his surroundings stay busy. Nobody plans a way that comes back to the lane he is in: his own followers stand there.
- **Beside his line.** A real vehicle that is more than 0.7 m off its line, drives round something or backs up is an obstacle to all others where it really is, not where its lane says.
  Nobody backs up into the way of somebody who will be there within 3 s, and he stops when one comes up.
  Who was spun round turns at walking pace (1.2 m/s) until he faces his way again.
- **Round an obstacle** (`passing.js`). How far beside his line a driver is depends on where he is, not on time: a profile over metres of way. Before he starts, the whole body is driven
  along that profile in the mind, past every standing thing, with the wheel angle he has; what was tested is what he drives and what he looks out along. He starts when the vehicle in
  front has stood for 4 s (10 s where it may be waiting for its turn at a junction, 6 s for a person), never while it waits at a red lamp or a closed crossing; when it has stood for long he does not
  stop at all. Nobody changes lanes in front of the player or anybody else who is not ours and comes up in that lane. First choice is the next lane of his road; else past it and back, beside it in his own lane, through a neighbouring or the oncoming one, as far as the kerb and parked
  cars leave room (`Network.room`). Lanes of others are taken only when free; after 5 s of waiting also when those who come have to brake gently, and one of them stops to let him through (reason `let`; at most
  9 s, then not again for 15 s). Too close to turn out: he backs up, and those behind him make room, the last one first. No room at all: he waits, and others avoid that street.
- **Jams.** Standing 28 s without a lamp or a stop as reason: another way, at this junction or a later one (he keeps his turn); after 55 s (behind somebody: 100 s) go, if unseen.
  Pushing against something solid for 4 s: back 3 m and again; then the street counts as walled (also after two hard hits on something static): others avoid it for 15 minutes, and those who have to pass
  do it on rails while the player is more than 22 m away. Close to him they stay real vehicles and go through the map's walls and posts (`vehicle.ghost`) until 8 m further on: a sign in a lane does not shut the street.
- **Signals.** Junction signals joined by an edge of 30 m or less share a clock. Green 26 s, 16 s for group 1, 8 s for pedestrians in a phase of their own; amber 3 s, all red 2 s. Crossing signals:
  34 s vehicles, 9 s pedestrians. All follow from the game clock alone.
- **Parked cars.** `taken()` depends on slot, day and part of the day: fuller at night along homes, by day in town and, in fair weather, at beaches. All drawn by the batch, the nearest have a
  sleeping body; about to be hit, or with somebody on foot beside it, one becomes a vehicle of the same type, colour, plate and seed.
  A slot in which another vehicle stands stays empty, and so does a `private` one that the map puts on a public carriageway. Kerb slots, taxi ranks and motorcycle slots on the carriageway narrow it: the lanes lead round them.
  Inside 0.8 × `reach` one comes or goes only where nobody looks: when more slots are taken than the tier draws, up to 10 more stay until then.
- **Shadows.** Vehicles cast up to 50 m from the camera (medium 60); a cascade of the sun's shadow that begins there gets none of them, the first only those that can throw one into it.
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

On a phone (`config.phone`, `PHONE_KNOBS`; `tableOf(config)` is the table in force):

| | low | medium | high | ultra |
|---|---|---|---|---|
| `cars` | 18 | 30 | 42 | 54 |
| `dynamic` / `real` (m) | 6 / 34 | 8 / 40 | 8 / 42 | 12 / 52 |
| `radius` / `appear` (m) | 210 / 150 | 270 / 220 | 300 / 230 | 340 / 260 |
| `parked` / `bodies` / `reach` (m) | 30 / 18 / 90 | 70 / 34 / 130 | 110 / 44 / 160 | 150 / 60 / 190 |

`dynamic` does not count those the player may touch ("Rails and bodies"). Given up there: a third of the cars, and that somebody else than the player can push a car beyond 42 m. The pace keeper sheds more (`traffic.bodies`, `traffic.parked`, `traffic.cars`; `core.md`).
Everywhere, what is done less often than every tick (since 25 December):

| | how often |
|---|---|
| wheels of a real vehicle look at the ground (`vehicle.distant`) | every other tick; every fourth beyond 28 m |
| hands, feet and eyes of its driver (`measure`, `drive`) | every tick; every other beyond 28 m |
| a driver decides, and the lists of who is where follow | every third tick; every sixth beyond `real` + 25 m (`agent.lazy`) |
| what is no agent (`gather`), parked cars that may be hit | every third tick; in between things go on as they went |
| trains | when the clock has moved; a quarter of that with none within 320 m |
| a driver under orders looks at the road ahead | every third tick |
| pose of a vehicle on rails that is not in the picture (`batch.seen`) | every fourth frame |

Nothing new starts within 5 m of a pedestrian.

**What is kept.** The ways across a junction, with their tables, are let go beyond 2 × `radius` + 400 m from the player (`net.forget`, when he has moved 40 m) unless somebody uses them; lanes stay. The way of a
bus is kept only where it sweeps over others.

**Junctions** (`net.open`) are worked out by a job (`traffic.junctions`, nearest first, everything within `radius`) before a driver comes to them; who meets one that is not open yet opens it in his tick. The dearest, two on the A5 near (390, −2862),
took 260 ms each and take 20 now; every pair of ways is first tested by bounding boxes (`track.js` `overlap`, `_strip`), and the way of a bus is one array of doubles instead of an object a metre.

DESIGN A.8's 40 driving cars are kept as the number of dynamic bodies; the others on High are on rails, because the owner asked for busier streets.

## Measured (23 Dec 2026, `data/` build of that day, busy 4-core machine, software GL)

Soak with the world systems, `streets` included (`traffic.soak.mjs`, High):

| | time | driving | contacts | mean speed | slowest 30 s | longest stand | stuck handled / rerouted / vanished |
|---|---|---|---|---|---|---|---|
| fixture, 160 cars forced | 10 min | 159 (34 real) | 0 | 9.7 km/h | 2.0 m/s | 100 s (at a lamp) | 58 / 1 / 70 (at its edge) |
| centre of Cascais | 5 min | 60 (13) | 0 | 19.5 km/h | 4.7 m/s | 91 s | 58 / 34 / 0 |
| Marginal, signals at (1505, −486) | 5 min | 60 (14) | 0 | 19.4 km/h | 4.6 m/s | 45 s | 5 / 2 / 0 |
| roundabout (−1990, −2700) | 5 min | 60 (26) | 0 | 14.8 km/h | 2.6 m/s | 92 s | 102 / 55 / 4 |
| Marginal, a van left standing in a lane near (1750, −345) | 5 min | 60 (15) | 0 | 21.6 km/h | 5.2 m/s | 44 s (17 s behind the van) | 23 / 0 / 0; 26 drove round it |

Change between rails and body, 1 026 times: at most 0.28 m in place, 0.23 m/s in speed.

Vehicles in view up to 200 m, High, 1280 × 720 (`traffic.look.mjs`): moving, mean of 12 looks in 30 s; moments without any; parked at the last look.

| Marginal 18:30 | station 18:30 | Estoril signals 18:00 | roundabout 17:36 | old town 11:00 | suburb 19:00 | A5 08:30 | Marginal 21:30 |
|---|---|---|---|---|---|---|---|
| 16.0, 0, 9 | 2.3, 0, 9 | 20.3, 0, 0 | 11.5, 0, 58 | 4.4, 0, 0 | 5.0, 0, 3 | 12.3, 0, 0 | 7.3, 0, 3 |

Cost of traffic (whole frame with − without vehicles, `traffic.phone.mjs`):

| | calls | triangles | GPU memory | whole frame |
|---|---|---|---|---|
| Low, 390 × 844 and 844 × 390, three places | 6–8 | 2 000–6 500 | 0.3–0.5 MB | 48–57 calls, 127–158 k triangles, 122–124 MB |
| High, reference phone, Marginal | 95 with shadows | 327 k | 6.6 MB | 195 calls, 1.37 M, 424 MB |

CPU (Node, `data/`, High, on a machine with a load of 8 on 4 cores): whole tick with **40 real driving cars and 80 bodies of parked ones**, forced at (−1990, −2700): median 1.5 ms, 95 % below 2.6 ms, of which
physics 0.64 (1.2), vehicles 0.64 (1.1), traffic 0.25 (0.4). The median keeps the 2 ms of the budget, the slowest ticks do not on that machine; nobody has measured on a quiet one. In play 30 to 55
parked bodies are the most that occur in the centre. Garbage at 64 vehicles in the centre of Cascais: about 15 KB a tick and 15 KB a frame, nearly all numbers that the engine boxes, no objects per vehicle.

A van left standing for five minutes, 64 vehicles, longest wait right behind it / vehicles standing longer than 30 s at the end (worst moment), Node:

| | Marginal (1664, −397), 2 lanes | Marginal (1388, −501), 2 lanes | Cascais (113, −189), 2 lanes | (2093, −384), 2 lanes | Cascais (192, −243), two-way | (2326, −462), two-way | (1487, −587), two-way |
|---|---|---|---|---|---|---|---|
| before | 297 s / 26 | 170 s / 9 | not taken | 219 s / 20 | not taken | not taken | not taken |
| now, two runs | 8 / 0 (10) | 3 / 0 (7) | 0 / 6 (12) | 3 / 2 (13) | 60 / 12 (12) | 29 / 0 (7) | 10 / 1 (11) |

No contact between two of ours and none with the van in these 14 runs. The street near (58, −116) is one lane of 4.5 m: there is no way past, 288 s / 20 as before.

## Debug

`traffic.stats()`, `traffic.show(on?)` (lanes white, ways across junctions blue, one-at-a-time stretches orange, waiting lines red, each driver's way in the colour of what holds him),
`traffic.at(x, z, r)`, `traffic.agents()`, `traffic.visible(reach = 200)` → `{ moving, parked, within25 }` in the camera's view, `traffic.signals()`, `traffic.train()`, `traffic.density(k)`,
`traffic.force(n | null)` (fixed number of driving vehicles), `traffic.clear(x, z, r)`, `traffic.collisions(slack)`.

## Known limits

- Single drivers wait up to about a minute and a half at the busiest junctions; the streets as a whole keep moving. In a Node run one did for 130 s before the last changes.
- A one-way street with one lane of 4 to 4.5 m is too narrow to pass a van that stands in its middle: those behind it wait as long as it stands there.
- `spawnScripted` in a car park: a turn between two aisles that is tighter than the vehicle can steer ends wide of the line; a wall can be touched (hatchback at (2595, −195), 5 m/s, once a lap of `traffic.game.mjs`).
- (2215.4, −370.8): a sign stands in the turn from edge 17234 into 14661. The first two who come touch it, those after them go through it (below). The parapets at the fork (2232, −341) no longer do.
- A long vehicle turning at the Marginal's signals near (1510, −480) can still brush one that is rolling up to the line beside it (seen once in about 20 runs of five minutes, 0.7 m/s).
- Slots are few in the centre: 30 to 55 parked vehicles stand within 210 m there, not the 80 of A.8; about 130 at the shopping area by the roundabout.
- Near (190, 9) in Cascais a building stands in the carriageway edge: cars brush along it (up to 1.2 m/s, no damage).
- Vehicles on rails do not bounce: what hits them is what `modes` made real before, within 45 m of any moving foreign vehicle.
- A driver whose only way on is a reserved street takes it.
- A bus or minibus does not go where a corner of it would leave the carriageway by more than 0.5 m in a bend (`Network.fits`, `overrun`): the street near (112, 250), by 2.6 and 0.7 m, and four more
  for the bus. Junction corners are not part of this.
- Two scripted drivers in a street that is closed at both ends and too narrow for two stay there: edge 2781 near (138, 310) with vans.
- A scripted driver who has arrived stands in the road. In a street of 3 m nobody gets past him.
- Buses stop at bus stops but have no lines and no passengers; taxis wait at ranks (`taxi` slots) and do not pick up.
- The train does not react to anything on the rails.

## Requests of other builders, and what proves them

| Asked for by | Request | Proof |
|---|---|---|
| HP1 | a driver who idles on rails goes back to real physics | `traffic.driver.test.mjs`, "idle on rails" |
| CB1 | a driver who is hit lets go of the wheel (`knockOut`) | `traffic.driver.test.mjs`, "a driver who is hit"; nothing in the game calls it yet |
| PD1 | `carsNear` uses its entries again | `traffic.driver.test.mjs`, "the list of vehicles near a place" |
| PD1 | large vehicles cut the bend near (112, 250) | `traffic.network.test.mjs`, "buses and minibuses stay out" |
| MS1 | he backs into walls at 9 m/s | `traffic.driver.test.mjs`, "backs up at a walk" |
| MS1 | two scripted drivers nose to nose | `traffic.driver.test.mjs`, "nose to nose" (two places of the request and four streets without room), "there is a way back" |
| I3p | two of the traffic touch | `TRAFFIC_GAME=meet TRAFFIC_TIER=low node tests/e2e/traffic.game.mjs` |
| I3a | the lap on High | `TRAFFIC_GAME=lap TRAFFIC_TIER=high node tests/e2e/traffic.game.mjs` |

## Tests

`tests/unit/traffic.{network,rules,signals,system,passing,upkeep,walled,bodies,driver}.test.mjs`; the rig is `tests/lib/traffic-rig.mjs` (`simRig`, `trafficRig`), which belongs to this system. `tests/e2e/traffic.soak.mjs` (long runs),
`traffic.look.mjs` (pictures and vehicles in view), `traffic.phone.mjs` (cost on phones), `traffic.game.mjs` (the game itself, on Low and High with the table of a phone and on High of a desktop: two laps in the traffic, the player's car in their way, pictures), `tests/unit/traffic.walled.test.mjs`. Pictures: `tests/out/traffic/`.
