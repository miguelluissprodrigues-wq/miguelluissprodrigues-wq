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
| `patrol` | `police_a`, `police_b`, two in it | 85 / 45 m | cream shirt, navy trousers, peaked cap | drives about at peace; stops, pursues, pushes from level 3 |
| `traffic` | `moto_a` in the livery `police` | 90 / 40 | white helmet, hi-vis waistcoat, tall boots | from level 2; enters on large streets, stays 12 m behind, never pushes; the rider gets off to grab |
| `foot` | – | 50 / 14 | polo, cap | stands and strolls at public places (`POSTS`, 11 anchors); runs, calls it in |
| `detective` | `sedan_a` `unmarked`, two | 80 / 45 | plain clothes, waistcoat, sun glasses, badge on a cord | from level 3; siren only within 70 m, takes the place beside him |
| `intervention` | `van_a` in the livery `police`, three | 75 / 45 | dark overall, vest, helmet | from level 4; van in road blocks, spike strips |

Dress: the preset named in `preset` (`policePatrol policeTraffic policeFoot policeDetective policeIntervention`) as soon as `characters` has it, until then the preset `police` with the parts of `outfit`. Vehicle: `visual.setLivery` where the vehicle models have it
(`LIVERIES`), else lamps and a band of `kit.js`; a type of `prefer` (`police_moto_a police_plain_a police_van_a`) as soon as the catalogue has it.

## Response (`RESPONSE`)

| level | sent, at most | how |
|---|---|---|
| 1 | 1 patrol | orders him to stop. He stands: an officer gets out, walks to his door, a word, €60, over (after a theft or a blow: an arrest). Faster than 25 km/h for 8 s: `failToStop`, level 2 |
| 2 | 2 patrols, 1 motorcycle | behind, beside and before him |
| 3 | 3 patrols, 1 motorcycle, 1 detective car | also push at the corner of his car between 9 and 24 m/s, one try in 7 s; a road block of patrol cars every 38 s; firearms through `combat` |
| 4 | 3, 2 detective cars, 1 motorcycle, 1 van | blocks with the van and a spike strip; helicopter |
| 5 | 4, 2, 2, 2 | two blocks at a time |

- **Coming and going.** From a lane 85 to 260 m away (inside the ring of solid ground), hidden from the camera by its angle or by something solid, never within 160 m before his bumper. Who falls 250 m behind while others are close goes off duty and somebody else is sent.
  Given up, they drive away by the rules and go when nobody can see it. Nothing is ever moved or made faster: they use the vehicles of the catalogue.
- **Driving.** Peace, way off, rails: `traffic.spawnScripted` and `driveTo`. A pursuit: (1) on his trail when within 13 m of it, (2) straight to a place round him when a car could go there and he is within 34 m, (3) else by the streets (`routeTrack`) to where he will be. Speeds from the bends ahead at 5.6 to 6.4 m/s²
  sideways, less in the wet. Seven offsets are tried round what stands or drives in the way. Against something for 1.3 s: back, other wheel.
- **On foot** he is chased on foot and by car: cars pass him and stop before him, somebody gets out. Officers run 5.7 m/s, he 6.4.
- **Sight.** A ray through terrain and buildings, posts and trees do not count; ten looks a second and unit. × 0.72 at night, × 0.65 when he crouches, **× 0.45 when he sits in something they have not seen him get into**, or is on foot after they knew him in a car, or has new paint; within 12 m he is always known.
- **Road block** (`Block`): on the way he will probably take, 130 to 330 m ahead, on a straight piece away from junctions, a gap of 3 to 3.4 m at one side, cones towards it. The strip lies before the vehicles, not in the gap. Punctured tyres: 62 % of the grip until `vehicle.repair()`.
- **Arrest in a vehicle**: he stands and is seen, two vehicles within 5 m of his or an officer at the door: 3.6 s; one vehicle: 5 s. **On foot**: a hand within 1.35 m for 0.9 s while he goes slower than 4.6 m/s, or lying before an officer. Standing still with empty hands for 1.4 s with an officer within 16 m is giving up: hands
  raised, nobody strikes or fires. Who runs within reach is struck with the baton (6 to 11 health, never below 12). Then: controls away, weapons (`combat.disarm(player, { all: true })`), the slip with the fine (60, 150, 300, 600, 1000), `respawn.police`, four hours later, his car gone.

## API — `ctx.systems.police`

| member | |
|---|---|
| `sees` | does any of them see the player now |
| `units`, `officers`, `blocks`, `helicopter` | live lists, read only. Unit: `kind mode place vehicle driver x z v d sees siren`; Officer: `kind state x y z heading health character position sees down` |
| `holding`, `arresting` | 0…1 towards an arrest; true from then until he stands before the station |
| `unitOf(vehicle)` → Unit \| null, `isOfficer(o)` | |
| `spawnUnit(kind = 'patrol', { x, z, y?, heading? }?)` → Unit \| null | without a place: out of sight. Takes part at once. For a scene of your own set `unit.mode = 'free'` and call `unit.road(x, z, kmh)`, `unit.steer(x, z, mps)`, `unit.stop()` every tick |
| `arrest(kind?)` → Promise | now |
| `suspend(reason)` → release() | nobody comes, those who are there leave |
| `forget()` | they do not know what he drives |
| `stats()` | |

`officer.hurt(amount, dir?, speed?)` → whether he fell. For `combat`: hit him and call it, or emit `combat:hit { target: officer, amount, by }`; an officer who falls is `officerDown`.

## Events

Emitted: `police:spawn { unit }`, `police:gone { unit }`, `police:order { by }`, `police:block { x, z, level }`, `police:arrest { level, fine }`; `vehicle:impact` with an `other` of kind `character` when a vehicle strikes an officer.
Consumed: `game:ready game:teleport heat:change heat:state player:enterVehicle player:attack combat:hit vehicle:despawn`, `contact:start` of physics.

## Needs from others

- `combat.give(officer, 'pistol', 60)` once, `combat.fire(officer, player | his vehicle)`; until then they close in, use the baton and arrest. A shot of an officer must carry `by: officer` in its `crime`.
- `ui.setPolice`, `map.setPolice` get `[{ x, z, heading, sees, kind }]` five times a second. A siren is `vehicle.input.lights.siren`, as for `traffic` and `audio`.

## Tier knobs (`TIERS`)

| | low | medium | high, ultra |
|---|---|---|---|
| vehicles after him at level 1…5 | 2 3 4 5 6 | 2 3 5 6 8 | 2 3 5 7 9 |
| patrols at peace / officers on foot / at a post | 1 / 4 / 1 | 1 / 6 / 2 | 2 / 7 / 2 |
| m from the camera beyond which they come and go in the open | 175 | 240 | 280, 350 |

Vehicles of a road block come on top (1 to 3).

## Debug commands

`police.stats()`, `police.spawn(kind, x?, z?, heading?)`, `police.officer(kind, x, z, heading)`, `police.block(metres?)`, `police.arrest()`, `police.clear()`,
`police.show(on?)`: sight lines (blue: sees him, grey: free, red: not), the way he will probably take (green), his trail (pink), where each driver goes (yellow).

## Measured (24 Dec 2026, `data/`, Chromium with software rendering on a shared 4-core machine)

`heat.pursuit.mjs`: the player's car (a coupé, driven by a scripted driver who does 95 km/h where he can) from place to place through Cascais and Estoril in the traffic of 17:30, first half at level 3, second at level 4.
In all runs: no unit moved more than its speed allows, none turned on the spot, none came into being in view, none stood useless for 8 s.

| | 300 s, Low | 120 s, High |
|---|---|---|
| units sent, road blocks, arrests (with 3.2 s in place of 3.6) | 55, 7, 6 | 31, 4, 3 |
| `police` a tick, median / 95 % / longest | 0.34 / 1.1 / 7.5 ms | 0.69 / 1.7 / 14 ms |
| whole tick of the game, median / 95 % | 3.7 / 11 ms | 6.4 / 17 ms |
| heaviest of the frames drawn | 55 calls, 163 k triangles, 128 MB | 87 + 41 + 22 calls, 850 k + 105 k triangles, 442 MB |

The longest ticks are those in which a way is planned (one a tick at most). By the streets at any speed they average 40 to 45 km/h in town, bends and traffic included (Node, twelve ways, car and motorcycle).
Escaping, Node, Low, a scripted driver who runs 220 m or more to a side street and stays there: 3 of 5 at level 2, 1 of 5 at level 3. **No person has played it**: how hard it is for a thumb is not known.

## Known limits

- They do not drive through car parks or across lawns except on his trail; who leaves the road on foot is followed on foot only.
- Two or three times in five minutes a unit clips a house corner or a post in a tight bend, and motorcycles fall when a car turns into them.
- Officers go round walls by feeling for a way; in a courtyard they can lose him. They do not swim or climb.
- The people in the vehicles are the plain figures of the vehicle models, not in uniform; doors do not open.
- An officer shows a talk, a run, a blow; there is no clip for handcuffs or for pulling somebody out, and the baton is not drawn.
- The helicopter has no body, casts no shadow, and is one draw call each for hull, rotors and lamps (5, and 2 for the light).
- At level 5 streets are closed by two blocks at a time, not all round.
- Officers do nothing about crimes of others.

## Tests

`tests/unit/police.rules.test.mjs`, `tests/unit/police.system.test.mjs` (real physics, vehicles, traffic and player on the fixture), `tests/e2e/heat.game.mjs`, `tests/e2e/heat.pursuit.mjs`, `tests/e2e/heat.look.mjs`. Pictures: `tests/out/heat/`.
