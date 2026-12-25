# police — patrols, pursuit, officers, arrest

`src/ai/police/`, numbers and lists in `src/content/police.js`; system id `police`. Needs `physics vehicles traffic player heat`; uses `characters combat environment audio ui map` when they are there.
Metres, seconds, m/s, radians (compass bearings). An invented force: white, navy and coral, the word POLÍCIA, no crest of a real one.

| file | what |
|---|---|
| `index.js` | the system: who is sent, who sees, orders at level 1, officers' decisions, arrest |
| `unit.js` | `Unit`: a vehicle with its crew and how it drives |
| `helm.js` | wheel and pedals: along a line, at a point |
| `pursuit.js`, `roads.js` | places round a fugitive, his trail, avoiding, arrest meters; the way he will take, places for blocks and for units to come from. Pure, three-free |
| `officer.js` | `Officer`: a person on foot on the character controller |
| `block.js`, `heli.js` | road block and spike strip; helicopter |
| `kit.js` | what the models of others lack: lamps, band, strip, cones, helicopter |
| `overlay.js`, `strings.js` | debug picture; names and voice lines (`police.say.<kind>.<order warn chase foot lost arrest up>`) in both languages |

## Kinds (`KINDS`)

| kind | vehicle | sees ahead / behind | dress | does |
|---|---|---|---|---|
| `patrol` | `police_a`, `police_b`, two in it | 75 / 36 m | cream shirt, navy trousers, peaked cap | drives about at peace; stops, pursues, pushes from level 3 |
| `traffic` | `moto_a` in the livery `police` | 90 / 40 | white helmet, hi-vis waistcoat, tall boots | from level 2; enters on large streets, stays 12 m behind, never pushes; the rider gets off to grab |
| `foot` | – | 50 / 14 | polo, cap | stands and strolls at public places (`POSTS`, 11 anchors); runs, calls it in |
| `detective` | `sedan_a` `unmarked`, two | 80 / 45 | plain clothes, waistcoat, sun glasses, badge on a cord | from level 3; siren only within 70 m, takes the place beside him |
| `intervention` | `van_a` in the livery `police`, three | 75 / 45 | from `characters`: slate overall, navy plate vest with a white label, helmet with visor, mask, knee pads (without that preset: grey overall, banded vest, coral helmet) | from level 4; van in road blocks, spike strips |

Dress: the preset named in `preset` (`policePatrol policeTraffic policeFoot policeDetective policeIntervention`) as soon as `characters` has it, until then the preset `police` with the parts of `outfit`. Vehicle: `visual.setLivery` where the vehicle models have it
(`LIVERIES`), else lamps and a band of `kit.js`; a type of `prefer` (`police_moto_a police_plain_a police_van_a`) as soon as the catalogue has it.

## Response (`RESPONSE`)

| level | sent, at most | how |
|---|---|---|
| 1 | 1 patrol | orders him to stop. A whistle, "Stop! Police!", and 4 s to choose in which nothing counts against him. He stands: an officer gets out, walks to him, a word, over: the first time free, after that €60; never an arrest, he keeps his weapons. Only after a theft of a car or a threat with a gun does the bar of the arrest fill. Faster than 25 km/h (on foot 3 m/s) for 8 s more, shown as it grows: `failToStop`, level 2 |
| 2 | 2 patrols, 1 motorcycle | behind, beside and before him; every 7 s another; `skill` 0.57: they use so much of the grip in a pursuit, keep further off and go straight at him only from near, so they lose ground in every bend |
| 3 | 2 patrols, 1 motorcycle, 1 detective car | `skill` 0.76; also push at the corner of his car between 9 and 24 m/s, one try of all of them in 14 s; a road block of patrol cars every 38 s; firearms through `combat` |
| 4 | 3 patrols, 2 detective cars, 1 motorcycle, 1 van | `skill` 0.9, a push every 8 s; blocks with the van and a spike strip; helicopter |
| 5 | 4, 2, 2, 2 | full skill, a push every 5 s; two blocks at a time on his way, and the larger streets that lead away from him closed one after the other: 2 on Low, 3 on Medium, 4 above |

- **Coming and going.** From a lane 85 to 260 m away (inside the ring of solid ground), hidden from the camera by its angle or by something solid, never within 160 m before his bumper. Who falls 250 m behind while others are close goes off duty and somebody else is sent.
  Given up, they drive away by the rules and go when nobody can see it. Nothing is ever moved or made faster: they use the vehicles of the catalogue.
- **Rails.** Where the ground is not solid yet (beyond some 200 m) a unit runs on rails. One that comes to a stand on them becomes a real vehicle as soon as the ground is solid: a body on rails that stands is pushed by nothing, and whoever ran into one was flung off at 400 m/s.
- **Driving.** Peace, way off, rails: `traffic.spawnScripted` and `driveTo`. A pursuit: (1) on his trail when within 13 m of it, (2) straight to a place round him when a car could go there and he is within 34 m, (3) else by the streets (`routeTrack`) to where he will be. Speeds from the bends ahead at 5.6 to 6.4 m/s²
  sideways, less in the wet. Seven offsets are tried round what stands or drives in the way. Against something for 1.3 s: back, other wheel.
- **On foot** he is chased on foot and by car: cars pass him and stop before him, somebody gets out. Officers run 5.7 m/s, he 6.4.
- **Sight.** A ray through terrain and buildings, posts and trees do not count; ten looks a second and unit. × 0.72 at night, × 0.65 when he crouches, **× 0.45 when he sits in something they have not seen him get into**, or is on foot after they knew him in a car, or has new paint; within 12 m he is always known.
- **Road block** (`Block`): on the way he will probably take, 130 to 330 m ahead (on Low solid ground ends at 150 to 190 m), on a straight piece away from junctions. It closes **all that can be driven on beside each other, both directions**, with one to four vehicles, up to
  18.5 m; a gap of 3.9 m (some 3 m between the bumper and the edge) at the side where nothing solid stands in it, cones towards it. Refused: wider roads, and places where another street runs on within 6 m behind an island. Every street in it is reserved with `traffic`. The strip lies before the vehicles, not in the gap. Punctured tyres: 62 % of the grip until `vehicle.repair()`.
  At level 5 further ones (`block.exit`), vehicles only, close streets of the classes up to `unclassified` that lead away from him, 130 to 330 m by the lanes; they stay until he is 390 m off or the level falls. Residential streets are not closed.
- **Arrest: nobody is taken by surprise.** One bar (`holding`, 0…1), which he sees (`heat.notice`), stands before each of them, and drains when he breaks away.
  *In a vehicle*: below 1.4 m/s, seen, and boxed in, that is two vehicles within 5 m of his or an officer at the door: 6 s; one vehicle alone: 9 s, but only until its officer has got out and stands at the door (as a rule after some 3 s; a motorcycle's rider does it, too), or when he cannot get there. Empty again after 1.8 s of driving.
  *On foot*: an officer within 1.35 m for 3 s. One of them cannot hold him above 2.4 m/s: who keeps running in the open is free. Two can, up to 4.6 m/s, and against a wall one is enough because he stands. Empty again after 1.3 s. **Nobody is taken lying down**: while he lies there the bar fills at half the pace and not beyond 0.6 (`grab.lying`; what was above it drains to it), and for 0.5 s after he is on his feet (`grab.rise`) it stands still. Who runs then gets away, from two of them as well.
  A blow with the fist at the officer takes half of the bar away and sends him reeling for 1.6 s (level 2, `officerPunch`); getting into a vehicle does it, too. **Officers tire**: after 6 s of running they slow from 5.7 to 3 m/s within 7 s.
  Standing still with empty hands for 2.2 s while any of them has him in sight, at whatever distance, is giving up: hands
  raised, they walk up and the bar begins. **Nobody fires at one who stands (below 1 m/s) with empty hands, lies, swims, or sits in a standing vehicle.** From level 2, while they see him stand with a weapon in his hand, a panel tells him so (`armed`: "Drop the weapon!", put it away and stand still, or run), for 10 s of one alert at most (`POLICE.urge`); the line below it says it as long as it lasts. At others they fire from 6 to 38 m, one shot in some 1.6 s, standing for it 0.55 s, and come nearer in between. Who runs within reach is struck with the baton (6 to 11 health, never below 12; every 1.5 s, by one alone every 2.4 s, and only two of them fell him). **From the hand on his shoulder until he stands before the station he comes to no harm**: `player.hurt` and `knockDown` do nothing, vehicles that drive at him are braked short of him, and a knock-out all the same (a fall, a train) ends in the same slip and the same station. Then: controls away, weapons (`combat.disarm(player, { all: true })`), the slip with the fine (60, 150, 300, 600, 1000), `respawn.police`, four hours later, his car gone.

## API — `ctx.systems.police`

| member | |
|---|---|
| `sees` | does any of them see the player now |
| `units`, `officers`, `blocks`, `helicopter` | live lists, read only. Unit: `kind mode place vehicle driver x z v d sees siren`; Officer: `kind state x y z heading health character position sees down` |
| `holding`, `arresting` | 0…1 towards an arrest; true from then until he stands before the station |
| `unitOf(vehicle)` → Unit \| null, `isOfficer(o)` | |
| `spawnUnit(kind = 'patrol', { x, z, y?, heading? }?)` → Unit \| null | without a place: out of sight. Takes part at once. For a scene of your own set `unit.mode = 'free'` and call `unit.road(x, z, kmh)`, `unit.steer(x, z, mps)`, `unit.stop()` every tick |
| `arrest(kind?)` → Promise | now; nothing while he lies there with health 0 |
| `suspend(reason)` → release() | nobody comes, those who are there leave, until **every** caller has released his own; `stats().suspended` lists the reasons |
| `forget()` | they do not know what he drives |
| `stats()` | |

`officer.hurt(amount, dir?, speed?)` → whether he fell. For `combat`: hit him and call it, or emit `combat:hit { target: officer, amount, by }`; an officer who falls is `officerDown`.

## Events

Emitted: `police:spawn { unit }`, `police:gone { unit }`, `police:order { by }`, `police:block { x, z, level, exit }` (`exit`: one of the closed streets of level 5), `police:arrest { level, fine }`; `vehicle:impact` with an `other` of kind `character` when a vehicle strikes an officer.
Consumed: `game:ready game:teleport heat:change heat:state player:enterVehicle player:attack combat:hit vehicle:despawn`, `contact:start` of physics.

## Needs from others

- `combat.give(officer, 'pistol', 60)` once, `combat.fire(officer, player | his vehicle)`; until then they close in, use the baton and arrest. A shot of an officer must carry `by: officer` in its `crime`.
- `combat` ignores `player:down` while `police.arresting`, and `combat.disarm(player, { all: true })` leaves `player.armed` null.
- `ui.setPolice`, `map.setPolice` get `[{ x, z, heading, sees, kind }]` five times a second. A siren is `vehicle.input.lights.siren`, as for `traffic` and `audio`.

## Tier knobs (`TIERS`)

| | low | medium | high, ultra |
|---|---|---|---|
| vehicles after him at level 1…5 | 2 3 3 5 6 | 2 3 4 6 8 | 2 3 4 7 9 |
| streets closed at level 5 | 2 | 3 | 4 |
| patrols at peace / officers on foot / at a post | 1 / 4 / 1 | 1 / 6 / 2 | 2 / 7 / 2 |
| m from the camera beyond which they come and go in the open | 175 | 240 | 280, 350 |

Vehicles of a road block come on top (1 to 4 each).

On a phone (`config.phone`, `PHONE_TIERS`) fewer at once, all else as above:

| | low | medium | high | ultra |
|---|---|---|---|---|
| vehicles after him at level 1…5 | 2 3 3 4 5 | 2 3 3 5 6 | 2 3 4 5 7 | 2 3 4 6 8 |
| streets closed at level 5 | 2 | 2 | 3 | 3 |
| patrols at peace / officers on foot / at a post | 1 / 3 / 1 | 1 / 4 / 1 | 1 / 5 / 2 | 1 / 6 / 2 |

**Pace.** The knob `police.units` (`ctx.gfx.knobs`, two levels) is there for the pace keeper and on the Advanced page: one vehicle fewer from level 3 (two at level 5, never below three), two officers and one closed street fewer. Those who are too many stand down as when the level falls. `tierRow(quality, phone, shed)` is the row in force.

**What keeps it cheap.** An officer who stands on firm ground goes through the character controller three times a second only; one who is wedged in after three tries waits 1.2 s. A road block comes one vehicle, officer or strip a tick (`block.todo`). One way is planned a tick for all units.

## Debug commands

`police.stats()`, `police.spawn(kind, x?, z?, heading?)`, `police.officer(kind, x, z, heading)`, `police.block(metres?)`, `police.arrest()`, `police.clear()`,
`police.show(on?)`: sight lines (blue: sees him, grey: free, red: not), the way he will probably take (green), his trail (pink), where each driver goes (yellow).

## Measured (25 Dec 2026, `data/`, Chromium with software rendering on a shared 4-core machine)

`heat.pursuit.mjs`: the player's car (a coupé, driven by a scripted driver who does 95 km/h where he can) from place to place through Cascais and Estoril in the traffic of 17:30, a third of the time each at levels 3, 4 and 5.
In both runs no unit moved more than its speed allows, none turned on the spot, none came into being in view, none stood useless for 8 s.

| | 300 s, Low | 120 s, High |
|---|---|---|
| units sent, road blocks, arrests | 65, 12, 4 | 43, 9, 2 |
| `police` a tick, median / 95 % / longest | 0.16 / 0.42 / 6.2 ms | 0.31 / 1.0 / 21 ms (other tests ran beside it) |
| whole tick of the game, median / 95 % | 1.9 / 4.3 ms | 5.3 / 13.6 ms |
| heaviest of the frames drawn | 52 calls, 165 k triangles, 142 MB | 78 + 26 + 36 calls, 1.0 M + 96 k + 88 k triangles, 465 MB |

Garbage of `police` a tick, Node, Low, warm, with that of the physics bindings: 13 KB at level 3 (it was 125), 42 KB at level 5.

Escaping, Node, Low, a scripted driver of middling skill (80 km/h at most, brakes for the bends, goes round what stands in the way) who turns from side street to side street, at most 180 s: free in 8 of 10 runs at level 2, in 17 of 30 at level 3 (5 arrested, the others still pursued). **No person has played it**: how hard it is for a thumb is not known.

## Known limits

- They do not drive through car parks or across lawns except on his trail; who leaves the road on foot is followed on foot only.
- Two or three times in five minutes a unit clips a house corner or a post in a tight bend, and motorcycles fall when a car turns into them.
- Officers go round walls by feeling for a way; in a courtyard they can lose him. They do not swim or climb.
- The people in the vehicles are the plain figures of the vehicle models, not in uniform; doors do not open.
- An officer shows a talk, a run, a blow; there is no clip for handcuffs or for pulling somebody out, and the baton is not drawn.
- The helicopter has no body, casts no shadow, and is one draw call each for hull, rotors and lamps (5, and 2 for the light).
- At level 5 the larger streets round him are closed, not every one: residential streets and those wider than 18.5 m stay open. A road block does not close pavements, lawns or a carriageway behind an island.
- Officers do nothing about crimes of others.
- At night on High the headlamps of several units close behind him burn the road out to white (the lamps of the vehicle models add up; the searchlight, `POLICE.searchlight`, hardly shows in it).
- `game.teleport` waits for solid ground that physics looks for every tenth frame: a test without a frame loop has to step while it waits (see `heat.pursuit.mjs`).

## Tests

`tests/unit/police.rules.test.mjs`, `tests/unit/police.system.test.mjs` (real physics, vehicles, traffic and player on the fixture), `tests/e2e/heat.game.mjs`, `tests/e2e/heat.chance.mjs`, `tests/e2e/heat.pursuit.mjs`, `tests/e2e/heat.look.mjs`. Pictures: `tests/out/heat/`.
