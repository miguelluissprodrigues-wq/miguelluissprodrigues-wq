# peds — the people of the town

`src/ai/peds/`, system id `peds` (`index.js`), registry place after `traffic`. Needs `physics` and `characters`; reads `world.paths` (after `await world.loadPaths()`), tiles, `world.places`,
`ctx.time.clock`, `ctx.env.weather`. Null-checked peers: `vehicles traffic player ui audio`. Metres, seconds, radians, m/s; headings are compass bearings.

| file | what |
|---|---|
| `population.js` | how many people, where, when, in which clothes: tables and pure functions |
| `places.js` | what kind of place a point is: `centre station promenade beach viewpoint quay park industrial suburb coast rural` |
| `spots.js` | places where people stay, found tile by tile from the world data |
| `net.js` | the path graph as people use it: connected parts, closed paths, the choice of the next edge |
| `crossings.js` | may one step off the kerb; who is on which crossing |
| `walls.js` | walls, barriers, posts, trunks and furniture of a tile in a grid |
| `steer.js` | who is near, choice of a heading that hits nothing |
| `person.js` | one pedestrian: states, movement, reactions |
| `scripted.js` | people under orders (`Actor`) |
| `things.js`, `strings.js`, `debug.js` | towels, parasols, rods; words; commands and overlay |
| `tiers.js`, `pause.js` | tier tables; when a slice of a job ends (0.8 ms) |

All but `index.js`, `things.js` and `debug.js` are three-free.

## API — `ctx.systems.peds`

| member | |
|---|---|
| `list` | everybody alive, no order, read only: `Ped`s (below) |
| `nearest(x, z, r = 20, filter?)` → `Ped \| null` | `filter(ped) → boolean` |
| `onCrossing(i)` → number | people a driver has to stop for at crossing `i` of `world.roads.crossings`: on the carriageway, plus, at a zebra without a signal, those who wait (not while they wait for the signal of a junction close by) |
| `waitingAt(i)` → number | who waits at the kerb there |
| `density(k?)` → number | factor on the number of people, 0…4, 1 = the table; without argument the present one. Negative or no number: `RangeError`. The cap of the tier holds |
| `clearArea(x, z, r, seconds = 0)` → number | takes ambient people out of a circle now, seen or not, and keeps it empty for `seconds`; scripted ones stay |
| `spawnScripted(preset, { x, z, y?, heading = 0, seed?, outfit?, name? })` → `Actor` | somebody who obeys. `preset`: a preset or a name of the cast. `y` is needed on a deck only. No numbers: `TypeError` |
| `alarm(x, z, { severity = 3, radius?, except? })` → number | something frightening there: 1 within 4 m they run, others look; 2 within 16 m; 3 and more within 45 m they run, some cower. @returns how many ran |
| `threaten(ped, { x, z })` | somebody aims at a person: hands up, as soon as he stands. Call it again at least every 2 s while it lasts; then he runs (a scripted one stays, see `Actor`). No person or no numbers: `TypeError` |
| `knockDown(ped, { dx, dz, speed = 4, by?, stay? })` → boolean | falls that way; `stay` (default: above 11 m/s): does not get up. No person, or `dx`, `dz`, `speed` no numbers: `TypeError` |
| `stats()` | `count scripted goal walk stay total states spots bodies steered stuck spawned removed knocked fled ms last` |

`sim` is for tests only.

### `Ped`

Read: `x y z` (feet), `position` (live, keep it), `h` = `heading`, `speed`, `height`, `state`, `preset`, `seed`, `alive`, `scripted`, `stays` (dead), `character`, `body` (capsule near the player, else null), `vehicle`, `health` 0…1.
States: `walk kerb goto settle stay dodge cower hands call down rise ride busy`. Call: `knock(o)` (as `knockDown`), `startFlee({ x, z }, seconds?)`, `threatened(from)`, `glance(x, y, z, seconds)`.
`object3D` is moved here: do not move it. Nobody but `peds` disposes them.

### `Actor`

```js
const a = peds.spawnScripted('waiter', { x, z, name: 'mission.waiter' });
if (await a.walkTo('spawn.default')) a.say('m1.hello');       // true on arrival; false when another order came, he fell, or it cannot be reached
await a.runTo({ x, z }); a.follow(player); await a.face({ x, z }); await a.play('wave');
await a.enterVehicle(vehicle, 1); await a.exitVehicle(); a.guard([{ x, z, heading }, …], { pause: 4 }); a.canSee(player, { range: 25, angle: 1.9 });
a.release();                                                     // mingles with the others
```

One order at a time: a new one ends the last, whose promise gives false. A fall, a gun aimed at him, `startFlee` (combat calls it when he is hit) or no way through ends `walkTo`, `runTo`, `face`, `play`, `enterVehicle` and
`exitVehicle` with false too; `guard` and `follow` go on when it is over and end only with another order, `stop()`, `release()` or his death. Somebody under orders never runs with the crowd: he stops, and who gave the order decides.
`release()` at once after a fright and he runs; `release()` while he lies, gets up or holds up his hands lets that take its course. People nobody releases or disposes of stay for ever.
 Goals: `{ x, z }`, an anchor id (unknown: `RangeError`) or anything with `position`.

| member | |
|---|---|
| `walkTo(goal, { speed = 1.45, near = 0.25 })`, `runTo(goal, { speed = 3.8, near = 0.4 })` → Promise | straight when nearer than 14 m with nothing between, else along the paths, crossings obeyed |
| `follow(target, { distance = 1.8, run = 3.8 })`, `guard(route, { speed = 1.2, pause = 4 })` | until another order |
| `face(heading \| goal)`, `play(clip, opts)` → Promise | `opts` as `characters`; with `layer: 'upper'` he goes on with what he does |
| `say(key, { seconds = 3, speaker = name })` | `ui.subtitle(speaker, key, seconds)` and gestures; both are i18n keys |
| `enterVehicle(vehicle, seat = 0)`, `exitVehicle()` → Promise; `sitIn(vehicle, seat)` at once | walks round it to the door |
| `canSee(target, { range = 25, angle = 1.9 })` → boolean | cone of the head (whole opening), nothing solid between |
| `stop()`, `release()`, `dispose()` | |
| `position heading character alive down vehicle ped name` | |

## Events

| emitted | |
|---|---|
| `ped:knockdown { ped, by, speed }` | `by`: the vehicle, or what the caller of `knock` gave |
| `ped:flee { ped, from: { x, z } }` | once for each flight |
| `vehicle:impact { vehicle, other: { kind: 'character', entity: ped }, impulse, point, normal }` | a person was hit |
| `crime { kind: 'hitAndRun', severity: 2, witnessed: false, victim, vehicle, x, z }` | hit by the vehicle the player drives |
| `crime { …, witnessed: true, by: ped }` | somebody who saw a crime has phoned: the same payload again |

Consumed: `game:ready game:teleport tile:enter tile:exit quality:change crime vehicle:wrecked vehicle:impact`, `contact:start` of physics.

**Telling the police.** The nearest person who sees the place (within 60 m for severity 3, else 38) becomes the caller. He runs first if he is afraid, then stands and phones for 5.5 s; if he is stopped somebody else does it. Crimes of one kind
within 45 m of each other are one incident until 30 s after the first: one call. A `crime` with `npc: true` (shots of others) frightens and is not reported.

## What people do

- **How many**: walkers per 100 m of path × hour × weather (`WALKERS`, `HOURS`, `WEATHER`), and the share of each kind of place that is taken (`SPOTS`), together at most `cap`. Rain takes its share of the people one would see in fair weather, `cap` included: in heavy rain about a tenth (a sixth to a quarter at a station); at 04:00 likewise.
  Where the table asks for more than 1.5 × `cap`, the populated circle shrinks (not below `hidden` − 25 m) and its middle fills first: Largo Luís de Camões at 21:00 has 10 people within 20 m on High, 9 on a phone at Medium. In rain most wear a hooded jacket.
- **Coming and going**: out of sight (view cone and two rays), or beyond `hidden` metres, dissolving. Behind the loading screen everybody at once; when the paths arrive after play has begun, people dissolve in, 9 m away or more, within 5 s.
  At speed the circle lies up to 55 m ahead of the player.
- **Walking**: on the edges of the graph, keeping right, at speeds of their own; at a node the next edge is drawn by direction, kind and context. Commuters walk to the station in the morning and away from it later.
- **Not used**: parts of the network under 300 m; paths that run through a wall or the sea; underpasses (they have no geometry, people would walk over the rails); a path on which two people got wedged. A path that lies in a carriageway for more than 14 m is
  avoided (× 0.03). Before a short one over a street without a crossing record they look, as at a kerb.
- **Crossing**: with a signal on green only (`flash` counts as red); at a zebra when every driver can still stop at 2.5 m/s²; elsewhere in a gap, after 12 s of waiting in a smaller one, never before a vehicle that would be there first. Patience starts anew at every kerb. Vehicles on rails are asked for with `traffic.carsNear`, five times a second. Whoever flees does not wait for signals.
- **Staying**: benches, terrace tables with a waiter, bus stops, shop windows, viewpoints, towels (who lies there goes to the water now and then), the shallows, talk in twos and threes, a look at the phone, fishing.
- **Reactions**: who would walk into the way of a vehicle stands and lets it pass; who is in its way jumps out of it once it cannot stop any more (12 % do not see the player's coming), never off the pavement into the street, and on the
  pavement only when a vehicle really comes up; a slow flank (under 6 m/s), or a driver of the traffic creeping round a corner (under 3 m/s), pushes aside and does not knock down; a look and a word when bumped into; flight, cowering, hands up; down above 2 m/s; up again after 2.5 to 5.5 s and away with a limp.
- **The dead** (`stays`) lie 75 s, or until nobody sees them after the first 15 s; the oldest goes when there are more than `dead`.

## Tiers (`tiers.js`)

| | low | medium | high | ultra |
|---|---|---|---|---|
| `cap` people | 32 | 60 | 80 | 110 |
| `radius` / `hidden` | 85 / 70 | 135 / 105 | 170 / 120 | 210 / 150 |
| `bodies` to | 32 | 45 | 60 | 70 |
| `steered` by the character controller | 1 | 2 | 4 | 6 |
| `faces` per preset, `dead` | 10, 4 | 14, 7 | 20, 10 | 30, 12 |
| on a phone: `cap`, `radius`, `bodies`, `steered` | 22, 75, 22, 0 | 36, 110, 28, 0 | 48, 135, 32, 1 | 60, 160, 36, 1 |

Knob of the pace keeper: `peds.people` (full, 62 %, 35 % of `cap`, nobody steered); those too many go when nobody looks. Beyond `bodies` a person is moved every second step, beyond 90 m every third (`stride`), and drawn in between.

**Cost**, real map, rows of a phone, the player's figure included (`peds.phone.mjs`): Low, 22 people: 1 to 7 calls, 2 to 11 k triangles; Medium, 37 in the old town at 21:00: 13 and 71 k; High, 48: 13 and 64 k, shadows included. Figures and their memory belong to
`characters` (its document has the numbers for 80). Here: two instanced meshes on beaches, a mesh for each rod in sight. A step, desktop High with 80 people: median 0.3 ms at the station with four of them on the controller, 0.05 to 0.2 elsewhere (Node, busy machine);
in Chromium 0.1 to 0.2 ms, 95 % under 0.3 on the rows of a phone. The character controller is the dearest part. Garbage a step, by the sampling profiler: about 10 kB on a phone at Medium, 40 kB on desktop High at the station with four people on the controller, a third of it inside the physics library and most of the rest numbers passed between functions.
Jobs: `peds.graph` once (11 to 60 ms in all), `peds.tile` (walls, closed paths, places), in pieces that end after 0.8 ms.

## Commands

`peds.stats()`, `peds.list()`, `peds.overlay(on?)` (graph, targets, states, places), `peds.fill()`, `peds.density(k?)`, `peds.clear(x?, z?, r?, seconds?)`, `peds.alarm(x, z, o?)`, `peds.spawn(preset, o)`, `peds.contexts()` (metres of path by context), `peds.spots()`.

## Needs from others

- `traffic.signalState(signal, 2)`, `traffic.carsNear(x, z, r, out)`; `player.position`, `.state` (`'foot'`), `.vehicle`; `ui.subtitle(speakerKey, key, seconds)`; `audio.play('shout', { position, pitch })`.
- `core`: `'peds.people:1'` (after `traffic.cars:1`) and `'peds.people:2'` in `ORDER` of `src/core/gfx/knobs.js`; without them the steps come last.

Nothing is saved: the town fills up again.

## Known limits

- The player walks through people: his controller does not see them. They step aside.
- People do not see parked cars that are drawn only (no body in `vehicles.list`); on the pavement there are none.
- Some paths of the map lie in service roads of the station and in car parks; people use them.
- Nobody walks where the data have no path (three footbridges between buildings, crossings on road bridges).
- They do not open doors, do not get on buses or trains and carry no umbrellas.

## Tests

`tests/unit/peds.{population,steer,walk,react,orders,town}.test.mjs` (the real system on the real physics with stand-in figures; `walk` holds ten minutes on the fixture, `orders` reactions with the real animator and what they do to orders, `town` the real map with its real traffic: casualties and crowding; rig: `tests/lib/peds-rig.mjs`, which belongs to `peds`); `tests/e2e/peds.look.mjs` (eight pictures of the real map, `PEDS_VIEW`, `PEDS_TIER`),
`peds.soak.mjs` (ten minutes with world and traffic, then a car knocks somebody down), `peds.phone.mjs` (cost on phones, the knob), `peds.game.mjs` (in the game on the owner's phone: people at the start, hands up, a shot).
`game.teleport` never ends in a test when the jump is short: `physics.ensureAround` waits for a frame (see `jump` in `peds.look.mjs`).
