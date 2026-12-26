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
| `stop.js` | `Stop`: one stop, from the order to the patrol driving off (GAME_DESIGN C11). Three-free |
| `temper.js` | who an officer is, what comes of an answer; how people answer the player's lamp and what they carry. Pure |
| `memory.js` | `Memory`: what the force remembers. Pure |
| `plan.js` | `Plan`: the ways he can take, who can be before him, the two ways out; `against`. Three-free |
| `squad.js`, `foot.js` | those on foot: spreading, search, fight, giving up; the arithmetic of it (pure) |
| `powers.js`, `pullover.js` | the same powers for the player with the badge; a driver of the town who answers his lamp |
| `block.js`, `heli.js` | road block and spike strip; helicopter |
| `kit.js` | what the models of others lack: lamps, band, strip, cones, helicopter; a blue lamp without a siren (`beacon`) |
| `overlay.js`, `strings.js` | debug picture; names and voice lines (`police.say.<kind>.<order warn chase foot lost arrest up>`) in both languages. By temper: `src/content/dialogue/police.js` (`police.talk.<temper>.<what>.<n>`, `police.talk.<temper>.foot.<what>.<n>` instead while he is not at the wheel, where there is one: nothing drawn on foot speaks of a car, and no line names an hour; `police.call`, `police.badge`, `police.reason`) |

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
| 1 | 1 patrol | orders him to stop; see "The stop". Never an arrest for a small offence, he keeps his weapons. Only after a theft of a car, a threat with a gun, or when he is wanted does the bar of the arrest fill |
| 2 | 2 patrols, 1 motorcycle | behind, beside and before him; every 7 s another; `skill` 0.57: they use so much of the grip in a pursuit, keep further off and go straight at him only from near, so they lose ground in every bend |
| 3 | 2 patrols, 1 motorcycle, 1 detective car | `skill` 0.76; also push at the corner of his car between 9 and 24 m/s, one try of all of them in 14 s; a road block of patrol cars every 38 s; firearms through `combat` |
| 4 | 3 patrols, 2 detective cars, 1 motorcycle, 1 van | `skill` 0.9, a push every 8 s; blocks with the van and a spike strip, two at a time, on his two likeliest ways out (the second 2 s after the first, `POLICE.block.pair`, when there is room out of sight), a new pair after 30 s; helicopter |
| 5 | 4, 2, 2, 2 | full skill, a push every 5 s; two blocks at a time as at level 4, every 20 s, and the larger streets that lead away from him closed one after the other: 2 on Low, 3 on Medium, 4 above |

- **The year** (`ctx.era`): `police.units` is added to the units of a level (at least one stays), `police.delay` stretches the time between two, `police.helicopter` 0: none; fines and what a bent officer takes are `money('fines')` and `money('patrol')`. Without the system today's numbers.
- **The plan** (`PLAN`). Twice a second `Plan.look` spreads his chances over the street graph: at each junction by how sharp the turn is and how large the street, down to 7 %, 900 m. The likeliest way is where units go to meet him. Once a second, one unit a tick: the nearest stays with him, every other one farther than 40 m asks `Plan.cut` for a junction that it reaches by the lanes 1.5 s or more before him (70 m from him at least, 60 m between two units), drives there (`how` `'cut'`), waits with its lamps on (`'wait'`) and comes out when he is within 34 m. A place that his way no longer leads to is dropped at the next look.
  Blocks go on the first of his two likeliest ways that has none, then on the other.
- **People first.** Whoever walks in the way, or will, is braked for before anything else, also before a push (`yieldTo`, the last word on the pedals); past those close to the line slowly (`avoid`); nobody moves over into somebody beside him (`touching`). In a test: 1000 seeded pursuits on the real lanes, ten people crossing without looking in each, none run over. The test moves a point with the brakes of a car, not the vehicle of the physics.
- **Never against the traffic of a fast road** (limit 80 and more): when he drives there on the wrong side, or a unit finds itself there, nobody follows his trail or takes a place round him; they go by the lanes to where he can come off it (`how` `'right'`).
- **Coming and going.** From a lane 85 to 260 m away (inside the ring of solid ground), hidden from the camera by its angle or by something solid, never within 160 m before his bumper. Who falls 250 m behind while others are close goes off duty and somebody else is sent.
  Given up, they drive away by the rules and go when nobody can see it. Nothing is ever moved or made faster: they use the vehicles of the catalogue.
- **Rails.** Where the ground is not solid yet (beyond some 200 m) a unit runs on rails. One that comes to a stand on them becomes a real vehicle as soon as the ground is solid: a body on rails that stands is pushed by nothing, and whoever ran into one was flung off at 400 m/s.
- **Driving.** Peace, way off, rails: `traffic.spawnScripted` and `driveTo`. A pursuit: (1) on his trail when within 13 m of it, (2) straight to a place round him when a car could go there and he is within 34 m, (3) else by the streets (`routeTrack`) to where he will be. Speeds from the bends ahead at 5.6 to 6.4 m/s²
  sideways, less in the wet. Seven offsets are tried round what stands or drives in the way. Against something for 1.3 s: back, other wheel.
- **On foot** he is chased on foot and by car: cars pass him and stop before him, somebody gets out. Officers run 5.7 m/s, he 6.4. The nearest runs straight at him, the others beside his way (`fanned`). Up to level 2 each lets him go after so many metres (`TEMPERS.far`: 70 to 190), and says so.
  *Out of sight* (`Rounds`): the way he went for 2.5 s, then behind the vehicles and round the corners within 24 m of the last place, then rounds that widen; nobody is sent twice to one place; with a third of the search left they get in again. They call to each other (`police.call.*`: spread, hide, clear, found, side, cover, cut, help, enough), each at most every 6 to 30 s.
  *When he has a firearm in his hand and they may fire*: each looks for a vehicle to stand behind (within 14 m, crouched), fires from there, and after two shots one of them at a time goes 63° round his side at 13 to 24 m. Nobody walks nearer than 10 m. Somebody hurt or down calls for help: the next unit is sent within half a second.
- **Sight.** A ray through terrain and buildings, posts and trees do not count; ten looks a second and unit, five in a town at peace. × 0.72 at night, × 0.65 when he crouches, **× 0.45 when he sits in something they have not seen him get into**, or is on foot after they knew him in a car, or has new paint; within 12 m he is always known.
- **Road block** (`Block`): on the way he will probably take, 130 to 330 m ahead (on Low solid ground ends at 150 to 190 m), on a straight piece away from junctions. It closes **all that can be driven on beside each other, both directions**, with one to four vehicles, up to
  18.5 m; a gap of 3.9 m (some 3 m between the bumper and the edge) at the side where nothing solid stands in it, cones towards it. Refused: wider roads, and places where another street runs on within 6 m behind an island. Every street in it is reserved with `traffic`. The strip lies before the vehicles, not in the gap. Punctured tyres: 62 % of the grip until `vehicle.repair()`.
  At level 5 further ones (`block.exit`), vehicles only, close streets of the classes up to `unclassified` that lead away from him, 130 to 330 m by the lanes; they stay until he is 390 m off or the level falls. Residential streets are not closed.
- **Arrest: nobody is taken by surprise.** One bar (`holding`, 0…1), which he sees (`heat.notice`), stands before each of them, and drains when he breaks away.
  *In a vehicle*: below 1.4 m/s, seen, and boxed in, that is two vehicles within 5 m of his or an officer at the door: 6 s; one vehicle alone: 9 s, but only until its officer has got out and stands at the door (as a rule after some 3 s; a motorcycle's rider does it, too), or when he cannot get there. Empty again after 1.8 s of driving.
  *On foot*: an officer within 1.35 m for 3 s. One of them cannot hold him above 2.4 m/s: who keeps running in the open is free. Two can, up to 4.6 m/s, and against a wall one is enough because he stands. Empty again after 1.3 s. **Nobody is taken lying down**: while he lies there the bar fills at half the pace and not beyond 0.6 (`grab.lying`; what was above it drains to it), and for 0.5 s after he is on his feet (`grab.rise`) it stands still. Who runs then gets away, from two of them as well.
  A blow with the fist at the officer takes half of the bar away and sends him reeling for 1.6 s (level 2, `officerPunch`); getting into a vehicle does it, too. **Officers tire**: after 6 s of running they slow from 5.7 to 3 m/s within 7 s.
  Standing still with empty hands for 2.2 s while any of them has him in sight, at whatever distance, is giving up: hands
  raised, they walk up and the bar begins. **Nobody fires at one who stands (below 1 m/s) with empty hands, lies, swims, or sits in a standing vehicle.** From level 2, while they see him stand with a weapon in his hand, a panel tells him so (`armed`: "Drop the weapon!", put it away and stand still, or run), for 10 s of one alert at most (`POLICE.urge`); the line below it says it as long as it lasts. At others they fire from 6 to 38 m, one shot in some 1.6 s, standing for it 0.55 s, and come nearer in between. Who runs within reach is struck with the baton (6 to 11 health, never below 12; every 1.5 s, by one alone every 2.4 s, and only two of them fell him). **From the hand on his shoulder until he stands before the station he comes to no harm**: `player.hurt` and `knockDown` do nothing, vehicles that drive at him are braked short of him, and a knock-out all the same (a fall, a train) ends in the same slip and the same station. Then: controls away, weapons (`combat.disarm(player, { all: true })`), the slip with the fine (60, 150, 300, 600, 1000), `respawn.police`, four hours later, his car gone.

## The stop

At level 1, or at level 0 as a check. `STOP`, `CHECK`, `TEMPERS` in `src/content/police.js`.

1. **The order.** "Stop! Police!", a whistle; a patrol gives one burst of the siren (1.3 s), flashes its head lamps and keeps the blue lamp on without the siren. The panel says how far it is to the place at the kerb, which is a diamond on the map and the tape; he may stand anywhere. 4 s in which nothing counts, then 8 s faster than 25 km/h (on foot 3 m/s), shown as they fill: `failToStop`, level 2.
   In the lane of a road with a limit of 80 or more he is told once to roll to the edge and has 10 s; then it is flight, too. The line under the panel says why: the offence, or "A routine check".
2. **At the window.** The patrol stands 2.6 m behind his bumper, its nose out to the left. One gets out and walks to the driver's door, by the end of the car that is nearer; the other stays at the wheel. A line by temper, then the card (`heat.ask`): **papers, talk, money**, each with what to expect. The game goes on under it: he can drive off. Keys 1 to 3, a tap, or on a pad `radioNext`/`reload` and `interact`.
   No answer within the officer's patience (9 to 18 s, the bar on the card; he asks once more) counts as papers.
3. **What comes of it** (`judge`):

| answer | |
|---|---|
| papers | nothing against him: "drive safely". An offence: the first of a session a word, then the fine (`easy` 35 %, `nervous` 10 % a word all the same). A stolen vehicle: `stolen`, the bar of an arrest |
| talk | by chance: `easy` 0.78, `nervous` 0.42, `bent` 0.3, `book` 0.2, less by the offence (`WORDS`), when the force knows him, when he has got out. It never makes things worse than the papers |
| money | `bent` takes it (€30 to €50) and knows the giver the next time: 40 % off. All others: `bribe`, level 2 |

4. **Meanwhile.** More than 6 m at more than 2 m/s: flight (on foot 9 m). He gets out: `book` and `nervous` order him back (6 s), then words help less. A weapon in his hand (at the wheel: while he aims): 5 s to put it away, else `weapon`, level 2; put away in time, with an offence, before `book` or `nervous`: `carried`, the bar. `vehicle.load = { body: true }` or a dead occupant: `body`, level 3.
5. **On foot** the same with a look into his pockets (2.2 s): a firearm that is put away is a fine at the most (twice the sum with an offence; found by chance `look`, 0.15 to 0.75), nothing is a word. The card says so before he answers: "he may search you: up to {sum}", and with "Talk" how likely words are to help and the same sum (`worst` in `temper.js`); what is charged is never more than that.
6. Afterwards the officer gets in and they drive off; the patrol waits up to 14 s for him.

**Tempers** `book easy nervous bent`: 36, 32, 18, 14 % of the force, fixed by kind and seed (`temperOf`); two dozen faces of each kind, so one meets them again. `officer.temper`, `officer.seed`, `unit.crew` (seeds by seat).

**Checks.** Never within 600 s of the last, none in the first 240 s, none while `missions.current` is set or anybody holds `suspend`. 0.8 % a second while a patrol has him in sight within 60 m, 14 times that when they remember him. A weapon in the hand before an officer on foot (22 m) is an order to put it away, once a minute.
**Memory.** Every offence they know of leaves plate, kind and colour, and his clothes when somebody was within 22 m: 150, 330, 600, 900, 1200 s by level. Twice as fast in another vehicle, twice in other clothes, both together four times; new paint (`forget`, which `heat.respray` and the spray of `activities` call) ends what they know of the vehicle and halves the rest; an arrest ends all; a stop without an alert ends the record it was for.
From level 2 on he is told that they remember him, and when they no longer do (`ui.notify`, `police.mind.*`). A record of level 3 or more: whoever looks at the plate within 45 m or at him within 16 m for 2.5 s recognises him: `wanted`, level 1, the bar. Not saved.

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
| `forget()` | they do not know what he drives, and what they remember of the vehicle is gone |
| `remembers` | `{ by: 'plate' \| 'car' \| 'face', kind, level, seconds } \| null`: as he looks now |
| `stop` | the `Stop` under way, read only (`phase` `order ask look line`, `temper offence record officer unit`), or null |
| `check()`, `answer(id)` → boolean | a check now by the nearest who sees him; an answer on the card. For missions and tests |
| `stats()` | |

### For whoever plays the badge (C12, C18, STORY 6)

They work while `heat.badge` is set and not suspended (`heat.setBadge({ standing })`), else they answer `'badge'`. No cards, no words of the people: those are the business of `social`. A **target** is a vehicle with a driver, a record of `traffic.carsNear`, a `Ped`, an `Actor`, a `Person` of ours, or nothing: the vehicle ahead within 40 m (at the wheel), the nearest person or window (on foot).

| member | |
|---|---|
| `stopByPlayer(target?, { cause? })` → Promise `{ ok, how, person }` | `how`: `stopped ran gone nobody badge`. At a driver: the lamp, one burst; most roll to the kerb within 4 s, some wait up to 7, some run (`answerLamp`: temper, what they carry, how boxed in they are, his standing). On foot: his voice. Who ran and is stopped later (stands 3.5 s with him near, or is caught up with on foot): `badge:caught`, state `stopped`. `cause`: why; without one it is a check |
| `search(target, { seconds = 6, held? })` → Promise `{ ok, found }` | he has to stay within 2.3 m (a driver at the wheel 4.2); `held()`: is the button down |
| `arrestByPlayer(target, { report = 'true' \| 'false', seconds = 3 })` → Promise `{ ok, how, person }` | `held ran gone badge`. A driver gets out first. Hands up; some run while the bar fills. Then he follows, gets into the back of the player's vehicle, out again, and is **booked** within 16 m of `respawn.police` |
| `fine(target, { pocket = false, sum? })`, `letGo(target, { price = 0 })`, `seize(target, { share = 1 })` | `{ ok, sum, seen }`, `{ ok, seen }`, `{ items, kept }`. `sum` in the money of the year, default the smallest fine. Money to him through `economy.add(…, 'bribe')`. A share outside 0…1, a sum or a price that is negative or no finite number: `RangeError`, nothing changes. Each thing is seized once: a second call gives `{ items: [], kept: 0 }`, a new find after another search is taken on its own; `person.seized` and `person.kept` hold the sum, `person.found` keeps what was taken as evidence |
| `loadOf(target)` | live list `[{ id: 'goods' \| 'cash' \| 'blade' \| 'firearm', worth 0…1, planted? }]`: the same for a person in the same six hours; push `{ …, planted: true }` before a search to have it found. A mission sets `vehicle.load = { items: [...] }` before the first look; the list is copied, `seize` does not empty the mission's own (listen for `badge:seize`) |
| `personOf(target)`, `held` | the `Person` (`state coming stopped ran held free gone`, `temper kind vehicle actor found cause report`), and all he deals with |
| `callColleagues({ block })` → `{ ok, why, unit }` | from standing 30 the nearest patrol comes; `block` from 60: a road block before one who runs. `why`: `badge standing busy nobody`. The one with the shortest way by the streets; he has 180 s to get there (`BADGE.come`), and they stay 90 s |
| `handOver(target)` → boolean | whom he holds goes with the patrol that is there: half the standing |
| `witness()` | an honest officer or a unit that sees him now (32 m), or null: bent ones look elsewhere |
| `lamp(on?)` → boolean | the magnetic lamp on the roof of his plain car; taken away with the fourth eye |

What each act is worth: `DEEDS`. Units treat him as a colleague until he is suspended: no order, no check, a greeting; with three eyes open a plain car stays 38 m behind him.
**Events:** `badge:stop run caught search seize arrest lost fine letGo booked { person, … }`, `badge:lamp { on }`, `badge:help { unit }`; `badge:booked` carries `deed report planted kept handed`. Suspicion and standing themselves: `docs/systems/heat.md`.

`officer.hurt(amount, dir?, speed?)` → whether he fell. For `combat`: hit him and call it, or emit `combat:hit { target: officer, amount, by }`; an officer who falls is `officerDown`.

## Events

Emitted: `police:spawn { unit }`, `police:gone { unit }`, `police:order { by, check, temper }`, `police:stop { answer, act, temper, offence, foot, sum }` (`act`: `pass warn fine bribed raise hold`), `police:cut { unit, x, z, spare }`, `speech` with `body` (the officer, when he is on foot), `temper`, `seed`, `police:block { x, z, level, exit }` (`exit`: one of the closed streets of level 5), `police:arrest { level, fine }`; `vehicle:impact` with an `other` of kind `character` when a vehicle strikes an officer.
Consumed: `game:ready game:teleport heat:change heat:state player:enterVehicle player:attack combat:hit vehicle:despawn`, `contact:start` of physics.

## Needs from others

- `combat.give(officer, 'pistol', 60)` once, `combat.fire(officer, player | his vehicle)`; until then they close in, use the baton and arrest. A shot of an officer must carry `by: officer` in its `crime`.
- `combat` ignores `player:down` while `police.arresting`, and `combat.disarm(player, { all: true })` leaves `player.armed` null.
- `traffic`: drivers who answer a blue lamp on the player's vehicle by themselves. Until then `pullover.js` takes the vehicle over (`release`, `spawnScripted(vehicle)`) and works its wheel; he drives on for a moment, rolls to the kerb, stands with hazard lamps, and is despawned out of sight 160 m away. Wanted: `traffic.answerLamp(vehicle, { how, after }) → { state, go() }`, with the agent kept.
- `peds`: a way to take somebody of the crowd under orders (`peds.script(ped) → Actor`). Until then he is taken out and made again with the same preset and seed in the same place.
- `vehicles`, `audio`: lamps without the sound of the siren (`input.lights.beacon`). Until then `kit.beacon` draws two boxes on the roof, or a small lamp on a plain car.
- `missions`, `combat`: `vehicle.load = { body: true }` for somebody dead in the back.
- `ui.setPolice`, `map.setPolice` get `[{ x, z, heading, sees, kind }]` five times a second. A siren is `vehicle.input.lights.siren`, as for `traffic` and `audio`.

## Tier knobs (`TIERS`)

| | low | medium | high, ultra |
|---|---|---|---|
| vehicles after him at level 1…5 | 2 3 3 5 6 | 2 3 4 6 8 | 2 3 4 7 9 |
| streets closed at level 5 | 2 | 3 | 4 |
| patrols at peace / officers on foot / at a post | 1 / 4 / 1 | 1 / 6 / 2 | 2 / 7 / 2 |
| m from the camera beyond which they come and go in the open | 175 | 240 | 280, 350 |

Vehicles of a road block come on top (1 to 4 each), but those of a second block are taken from the vehicles after him (never below three): closing both ways costs no more bodies than the tier allows.

On a phone (`config.phone`, `PHONE_TIERS`) fewer at once, all else as above:

| | low | medium | high | ultra |
|---|---|---|---|---|
| vehicles after him at level 1…5 | 2 3 3 4 5 | 2 3 3 5 6 | 2 3 4 5 7 | 2 3 4 6 8 |
| streets closed at level 5 | 2 | 2 | 3 | 3 |
| patrols at peace / officers on foot / at a post | 1 / 3 / 1 | 1 / 4 / 1 | 1 / 5 / 2 | 1 / 6 / 2 |

**Pace.** The knob `police.units` (`ctx.gfx.knobs`, two levels) is there for the pace keeper and on the Advanced page: one vehicle fewer from level 3 (two at level 5, never below three), two officers and one closed street fewer. Those who are too many stand down as when the level falls. `tierRow(quality, phone, shed)` is the row in force.

**What keeps it cheap.** A driver of a pursuit decides thirty times a second within 70 m of him, fifteen beyond; between that wheel and pedals are held (`Unit.hold`). Beyond 90 m, and at peace, a unit is looked at every other tick. An officer farther than 26 m moves thirty times a second. The plan costs 0.13 ms twice a second and 0.05 ms for each unit once a second. The knob for all of it is `police.units`. An officer who stands on firm ground goes through the character controller three times a second only; one who is wedged in after three tries waits 1.2 s. A road block comes one vehicle, officer or strip a tick (`block.todo`). One way is planned a tick for all units.

## Debug commands

`police.check()`, `police.answer(id)`, `heat.badge({ standing })`, `police.stats()`, `police.spawn(kind, x?, z?, heading?)`, `police.officer(kind, x, z, heading)`, `police.block(metres?)`, `police.arrest()`, `police.clear()`,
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

**Round of POL2** (Node, real map, Low on a phone, he on the run at 70 km/h; ms a tick without the longest 1 %, three runs before and after in turn on the loaded machine): 

| level | 0 | 2 | 3 | 5 |
|---|---|---|---|---|
| mean, before → after | 0.022 → 0.025 | 0.122 → 0.075 | 0.125 → 0.102 | 0.138 → 0.090 |
| median | 0.015 → 0.016 | 0.069 → 0.027 | 0.084 → 0.064 | 0.090 → 0.031 |
| vehicles there on average | 1.0 → 1.0 | 2.6 → 2.4 | 3.2 → 3.0 | 4.6 → 3.8 |

Level 4 with one block and with two (same drive, 60 s, three runs each in turn, 25 Dec, browsers beside it): median 0.037 → 0.041 ms, mean 0.16 → 0.19 ms with runs of 0.13 to 0.25 on both sides, vehicles there 2.6 → 3.3 on average.

At peace it costs what it did (the difference is within the noise); the two runs of a level do not drive the same way.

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
- The other officer of a patrol stays at the wheel during a stop; he does not get out. Papers and money are words, no hand takes anything: there is no clip for it.
- A drive of the player's car against a fast road is told from the lane under it every 0.5 s: a short stretch passes unnoticed.
- Corners in a search are found by twelve rays round the last place; a doorway or a low wall is none.
- After a stop the patrol first backs away from his bumper: some 5 s until it drives past him.
- At night on High the headlamps of several units close behind him burn the road out to white (the lamps of the vehicle models add up; the searchlight, `POLICE.searchlight`, hardly shows in it).
- `game.teleport` waits for solid ground that physics looks for every tenth frame: a test without a frame loop has to step while it waits (see `heat.pursuit.mjs`).

## Tests

`tests/unit/police.rules.test.mjs`, `tests/unit/police.mind.test.mjs` (tempers, answers, memory, plan on the real graph, search, cover, the thousand pursuits, suspicion), `tests/unit/police.stop.test.mjs` (each beat of a stop, checks, the year, the powers with a stand-in for `peds`), `tests/unit/police.system.test.mjs` (real physics, vehicles, traffic and player on the fixture; rig in `tests/lib/police-rig.mjs`), `tests/e2e/police.badge.mjs` (the powers with the real people and traffic), `tests/e2e/police.stop.mjs` (the stop by keys and by thumb on both phone layouts, a pursuit cut off; pictures in `tests/out/police/`), `tests/e2e/heat.game.mjs`, `tests/e2e/heat.chance.mjs`, `tests/e2e/heat.pursuit.mjs`, `tests/e2e/heat.look.mjs`. Pictures: `tests/out/heat/`.
