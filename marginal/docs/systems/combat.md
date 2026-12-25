# combat — fists and firearms, being hit, blood

`src/gameplay/combat/`, every number in `src/content/weapons.js`; system id `combat`. Needs `physics player`; uses `vehicles characters traffic peds police heat ui audio environment fx`
when they are there. Metres, seconds, health points of 100; `spread` in degrees (half angle), headings in radians.
Rules of the design: GAME_DESIGN C3.5 and C10. In registry order after `police`: put `heat police combat` into the manifest together, or `combat` alone.

| file | what |
|---|---|
| `index.js` | the system: who holds what, the one path of a shot and of harm, crimes, save, menu, commands |
| `rules.js` | arithmetic without a world: harm by distance and zone, spread, magazine (`Arm`), choice of a target, what a hit does (`reactionTo`, `severs`, `goreLevel`) |
| `hero.js`, `hud.js` | the player's side: raising, assisted and free aim, recoil, trigger, blows, at the wheel; sight, red edge, touch buttons, the row to pick from |
| `lesson.js` | the card that shows how to shoot |
| `fighter.js` | armed people who are not police |
| `cars.js`, `rider.js` | flat tyres, smoke, fire; whoever sits inside a vehicle of others |
| `anatomy.js` | whose body it is, where its bones are, names of limbs |
| `fx.js`, `blood.js` | flash, tracer, casing, dust, sparks, holes, cracks; bursts, spatter, pools, prints, marks on vehicles, the way of a limb that came off |
| `models.js`, `pickups.js`, `strings.js` | the weapons as small models, and how each is held (`gripOf`); what lies about; words in both languages |

## The set

| id | name | harm, from … to | a second | clip, reload | carries | heard | from a car | meets at 5 / 20 / 50 m |
|---|---|---|---|---|---|---|---|---|
| `fists` | – | 13, 13, 24 | 2.2 | | | | | reach 1.25 m |
| `baton` | – | 26, 26, 44 | 1.8 | | | | | reach 1.6 m |
| `pistol` | Lince | 27 to 18 m, 12 from 60 m | 5 (held 2.9) | 12, 1.5 s | 120 | 130 m | yes | .97+ / .88+ / .38–.65 |
| `revolver` | Tágide | 52 to 22 m, 26 from 70 m | 2 | 6, 2.3 s | 48 | 170 m | no | .97+ / .92+ / .55–.85 |
| `smg` | Zangão | 15 to 12 m, 6 from 45 m | 11.8 | 30, 1.9 s | 240 | 130 m | yes | .95+ / .60–.92 / .10–.35 |
| `shotgun` | Trovão | 8 × 13 to 7 m, 2.3 from 30 m | 1.2 | 6, 0.48 s a round, can be broken off | 48 | 190 m | no | .99+ / .75+ / .18–.50 |
| `rifle` | Serra | 34 to 45 m, 20 from 130 m | 7.1 | 20, 2.2 s | 120 | 240 m | no | .97+ / .96+ / .85+ |

The shares are for one who stands, aims at the chest of somebody who stands, and holds the trigger. Zones: head × 1.9, trunk 1, arm 0.7, leg 0.6. Walking (3 m/s) opens the cone 2.1 times, crouching
makes it 0.75. The third blow of a string fells; the button held down pushes (4 points).

## API — `ctx.systems.combat`

An **actor** is the player system, an `Officer`, a `Fighter`, a vehicle (its gunman), or anything with `position` or `x y z` (and `character` or `who` to be seen with a weapon).

| member | |
|---|---|
| `give(actor, id, ammo?)` → boolean | rounds go into the clip first; without `ammo` what a found one holds. The player gets it into the pocket, everybody else into the hand. Unknown id: `RangeError` |
| `arsenal()` | every firearm for the player with all the rounds he can carry; his hands stay as they are. What free roam begins with |
| `disarm(actor, { id?, all? })` → boolean | one, all, or the one in the hand; whether there was any. After `{ all: true }` `player.armed` is null: what an arrest needs |
| `select(actor, id \| null)`, `armed(actor)`, `owned(actor)`, `carries(actor)`, `reload(actor)`, `drop(actor)` | `armed` → `{ id, clip, reserve }` live, null for fists |
| `fire(actor, target \| { x, y, z }, { skill = 0.45, spread? })` → `{ target, zone, distance, what, fell } \| null` | one pull of the trigger; null: nothing went off (between two shots, empty: it loads, outside the window of a vehicle). With a target he aims at the chest and misses by skill, distance and movement; of people on the way only the target and the player can be met. With a stick or fists it is `strike` |
| `strike(actor, target)` → boolean | a blow, which lands after `contact` seconds if the target is still there |
| `damage(target, amount, { source, kind, zone, dir, push, x, y, z })` → boolean | harm from anywhere, before the factor of the zone; whether he fell, or died where he lay. The dead take none: false, and no event. `kind`: `'shot' 'blow' 'explosion' 'fire' …`; `push` m/s, from 3.6 he falls. A vehicle loses `amount` hundredths of its health |
| `flatten(vehicle, wheel)`, `ignite(vehicle, by?)` | `vehicle.repair()` mends tyres, glass, fire and blood |
| `enemies.spawn({ x, z, y?, heading?, preset = 'guard', outfit?, seed?, weapon = 'pistol', ammo?, health = 80, skill = 0.45, hostile = true, post?, name? })` → `Fighter \| null` | null: eight are up already. `post`: points of his round. `hostile: false`: leaves everybody alone until he is hurt or a shot falls within 10 m |
| `enemies.list`, `enemies.clear()` | a `Fighter`: `state` (`guard notice fight cover seek yield leave down gone`), `health`, `alive`, `down`, `dead`, `threat`, `provoke(from)`, `leave(seconds)` |
| `gunner(vehicle, { weapon = 'smg', ammo, seconds = 60, skill })` → `{ stop() }` | somebody fires at the player from the window; needs `drive: true` |
| `targets.add({ position, height?, threat?, enabled?, character?, down?, hurt(amount, dir, push, by) → fell })` → `{ remove() }` | things of others that rounds and blows meet; `threat` (default true): assisted aim takes them |
| `pickups.add({ item, rounds?, x, z, y?, heading?, seconds?, dropped? })`, `pickups.list` | `item`: a weapon or `'armour'`; `dropped`: counts among those that the fallen let go of (`PICKUP.most`, the oldest goes) |
| `gore`, `setGore('full' \| 'reduced' \| 'off')` | as it is drawn now; the setting `combat.gore` |
| `stats()`, `weapons` | counts; the table |

## In the hands

`point()` in `index.js` tells the person of `characters` every frame what he holds, how far it is up, where it points and how far loading has come (`setHold aimAt loadAt`, docs/systems/characters.md, "Firearms"); the model is fixed to the hand and never turned.

- `gripOf(id, wheel?)`: `smg shotgun rifle` are long guns, carried with both hands and raised to the shoulder; `pistol revolver` hang in the right hand until they are raised in both. Fighters and officers hold them the same way; a fighter raises his weapon as soon as he takes aim, before the first shot.
- **Loading** follows the clock of `Arm`: magazine (pistol, smg, rifle), drum (revolver), shell after shell (shotgun, one movement of 0.48 s each). The rounds are seen in the left hand, and the long magazine is out of the weapon meanwhile.
- **At the wheel** the arm on the side of the target goes out of the window beside him, over the door and between the pillars (`windowOf` in `cars.js`: the belt line and the first side window of the body's design), the left one also for what lies ahead. To the far side he leans over the seat next to him and fires through the window there, from inside: the pane stays in place, and from the camera behind the car little of him is to be seen; the stock of the smg is folded. The weapon is drawn only while he fires and loads. Gunmen in other cars are figures of the vehicle's model and show no arm.
- **Crouched** (the player; a fighter behind what covers him) his eyes and his target are at 72 % of the height: rounds pass over him.
- **It falls** out of the hand to the ground when he is felled, disarmed by a hit, or the arm or hand that holds it comes off, whoever took it.

## Where weapons lie

`PICKUPS` (`src/content/weapons.js`): a case at a public place, back after 1 to 3 days of the game. Baton: station square. Pistols: fish quay, old town square. Revolver: Monte viewpoint. Smg: Estoril gardens. Shotgun: Guincho dunes. Rifle: Boca do Inferno. Vest: Tamariz beach.
**In the story** no firearm lies anywhere before mission 1 (`regresso`) is done (`after`): he comes home unarmed. From then on all of them do, and **the pistol on the fish quay is his first firearm** (`first`): while he has none it is marked on the map (`combat.first`, kind `activity`), and one line tells him of it when he comes within 95 m. Mission 2 begins on that quay, at the store.
Besides, he can take what somebody he has felled lets go of. A mission that wants to hand him his first one itself: take `first` off, or set `after` to that mission. In free roam, and without `missions`, all of them lie there from the start.

## How he learns it

The first time he has a firearm, in the story and in free roam, a card shows with the real pictures of buttons, keys or pad how to choose a weapon, aim, fire and reload; the first time at the wheel with one that can be fired there, a second one: fire, change. Each line is ticked off as he does it;
the card goes 2 s after the last tick, after 75 s, or with its cross, and never stops the game or takes a touch elsewhere. What he has seen is in the setting `combat.taught` (`story.foot roam.foot story.ride roam.ride`); *How to shoot* on the page "Weapons" shows it again.

## Being hit — one path for everybody

`player.hurt` for the player (× 0.36 from people, × 0.55 for blows; at the wheel only what comes through glass or door). `police` takes the health of its officers itself when it hears `combat:hit`.
Pedestrians go through `ped.knock` and `ped.startFlee`; people of `characters` whom nobody looks after are kept lying here. To somebody who is not the player:

| where | what (rounds only) |
|---|---|
| head, from 16 points | dead at once |
| leg, from 9 | it gives way: 1.6 s on his knee (`buckle`), then he limps at half his speed (fighters); pedestrians and officers fall and get up (an officer after some 5 s; `officer.buckle(limb)` is called instead as soon as `police` has it) |
| arm, from 9 | the arm hangs; aims half as well; hit in the right one he lets his weapon fall (fighters and officers; an officer can be given no other gun then: `give` answers false). Without a body of `characters` the side is that of the point of the hit, seen from him |
| glass, or the upper part of a door, of a vehicle of the traffic or of a gunman | 55 % and 30 % of the rounds (half of that for a gunman, who ducks) reach whoever sits nearest to the line (`Rider`: `seated`, `vehicle`, `seat`; 70 points). A dead driver slumps out of sight, `traffic.release`, the car rolls out; a dead gunman stops firing |
| a limb goes | only of one who dies of it: a shotgun nearer than 6 m with 26 points in that limb, or in 60 % of the cases with a killing shot in the trunk; `kind: 'explosion'` from 60 points |

A limb comes off at the shoulder, elbow, hip or knee, the joint above the hit (`character.sever`); the piece flies with the shot and lies there. Never the player's, never a head. Who dies of the head drops where he stands (`collapse`).
Wounds, the hanging arm and the failing leg are drawn by `characters` (`hurt`, `setInjury`); the player's own go when he is whole again (95 health, or `player:respawn`). **The dead** lie 75 s, or until he is 90 m away, at most 4, 7, 10, 12 by tier (the oldest goes); pedestrians as `peds` has it (30 s).
Below 30 health the edge of the picture stays faintly red.

## Blood and gore

| `combat.gore` | |
|---|---|
| `full` | burst, spatter, wounds on the body that darken, limbs, pools that spread for some 14 s, prints of soles (9 m) and tyres (14 m) after a pool, the mark on a vehicle |
| `reduced` | burst, falls, spatter; nothing new on or under the body (the arm hangs all the same) |
| `off` | dust and sparks |

**Full stays full.** The knob `combat.blood` of the pace keeper takes no kind of it away, on no tier: it thins the amount (`BLOOD.thin`: 70 % of the drops, 55 % of the marks and 60 % of the pools at once, pools wet half as long). Only the setting changes the level.
A burst is a mist out of the front, one out of the back with the shot, and drops both ways, drawn up to 2.6 times as large with distance so that it shows round the mark on a phone; clouds are drawn 0.35 m nearer to the eye, or a body leaning forward hides them.
The setting is on the page "Weapons" of the pause menu, with "Assisted aim".

## Events

| emitted | |
|---|---|
| `combat:shot { x, y, z, loudness, by, weapon }` | `loudness`: m |
| `combat:hit { target, amount, by, kind, zone, limb, weapon, point, normal, dir, energy, x, y, z }` | `zone`: `head torso arm leg`, of a vehicle `body engine glass tyre`, or null; `limb`: a name of `characters.limbs` (`armL foreL thighL shinL`, the same with R) or null; `dir` the way of the round, `normal` out of the body, both unit; `energy` 0…1; `x y z` = `point` |
| `combat:down { target, by, kind, stay, limb, x, y, z }` | `stay`: he will not get up; `limb`: the one that was hit or is off |
| `crime` | the player's: `gunfire` a shot (every 0.25 s at most), `punch`, `assault` (hurt by a round, a blast or fire, or felled, and he gets up again), `killing` (he stays down, whatever the weapon), `officerDown` (an officer whose leg gave way; the others `police` tells itself), `threat` (aimed at a bystander within 11 m), `policeHit`. Harm that is neither round nor blow is told at most every 2 s for each victim, unless it gets worse. Against a fighter who had begun: none but the shot. Of others `gunfire` with `by` and `npc: true`, which `heat` leaves out. Nothing pays |

Consumed: `game:ready game:teleport player:attack player:hurt player:down player:heal player:respawn heat:change vehicle:despawn vehicle:impact ped:knockdown i18n:change`.
`player:down`: the bill of the hospital through `heat.paper`, then `player.respawn('respawn.hospital')`; not while `police.arresting`.

## Controls

| | keys | pad | touch |
|---|---|---|---|
| fire, strike | left button | RT | the core's attack button; moving the thumb on it aims |
| aim | right button; draws the last firearm when the hands are empty | LT | `aim` (on and off); firing raises the weapon by itself |
| next weapon | Q, wheel | RB, LB | `weapon`, or the box with weapon and rounds: a row of all he has with their rounds, a tap picks, the fist puts away. It closes with a tap elsewhere or after 6 s |
| reload | R; by itself when empty | B | `reload`, when the clip is not full |
| at the wheel: fire / weapon out / next weapon | left button / right button / X | B / – / right | `fire` / – / `weapon` (the row) |

The button `weapon` is there on foot as long as he owns anything but his fists, and at the wheel, with `fire`, as long as he owns a firearm that can be fired there; it shows what he holds.

All of them are actions of `ctx.input`; the button `fire` holds `Touch:attack`. At the wheel every button of a pad has its work already, so there is none for `aim`: `attack` raises the weapon too.

**Assisted aim** (touch and pad, setting `combat.assist`): the nearest threat within 34° and 70 m is held while the button is down; a flick (34 px in 0.2 s) takes the next one on that side; a slow drag
lets go and aims freely. Bystanders are never taken. The line to him is looked at four times a second: while he is behind a wall no round is fired, after 0.5 s he is let go of for the next one in the open; with nobody there
the weapon waits until somebody shows himself, or fires where he looks when the button is pressed anew. A tap from a lowered weapon, of any kind, is remembered until it is up and lies on its target. From the wheel up to 120° to either side of the nose, 55 m.

## Cost and tiers

| | low | medium | high | ultra |
|---|---|---|---|---|
| particles, casings, holes | 130, 8, 14 | 220, 20, 40 | 320, 32, 64 | 420, 40, 90 |
| drops of a burst | 12 | 15 | 16 | 20 |
| pools, other marks | 5, 44 | 9, 100 | 14, 180 | 18, 240 |
| stained vehicles | 2 | 4 | 6 | 8 |
| light of the flash | no | yes | yes | yes |
| weapons that the fallen dropped | 5 | 9 | 14 | 18 |

Draw calls: one for each weapon that is seen, one for the rounds in the hand of whoever loads, and at most one each for particles, casings, holes, blood on the ground and walls; one for each crack, stained vehicle and limb that lies there. Nothing of it is drawn, and
next to nothing computed, while nobody fights. The list of who can be hit is made at most once a tick and only when somebody aims or fires. 
Measured on the real map, Low, in software-rendering Chromium: idle 38 calls and 108 k triangles in all, with four gunmen firing 48 and 113 k, with four dead on the ground 45 and 113 k; the three hooks of `combat`
together, median, under 0.05 ms idle, 0.2 ms in that fight, under 0.05 ms afterwards. The picture of the blood is 0.6 MB on Low, 2.4 MB elsewhere.

## Commands

`combat.kit()`, `combat.give(id, ammo?)`, `combat.select(id)`, `combat.disarm()`, `combat.spar(n?, o?)` two guards before him, `combat.enemy(o)`, `combat.gunner(vehicleId, o?)`, `combat.flatten(vehicleId, wheel)`,
`combat.ignite(vehicleId)`, `combat.clear()`, `combat.state()`,
`combat.seed(n?)` (the same random numbers again, for tests). In free roam the page "Weapons" has all weapons and the two guards.

## Save

`{ v: 1, weapons: { id: [clip, reserve] }, now, taken: { pickupId: day } }`. Unknown ids and nonsense are left out. The two settings are `ctx.config`'s.

## Needs from others

- `ui`: with all six weapons the strip on a desktop reaches under a long subtitle for its 1.5 s, and free roam always starts with six. `tests/e2e/combat.guns.mjs` lets this one pair through until it is mended.
- `core`: `combat.blood:1` belongs at the end of `ORDER` (`src/core/gfx/knobs.js`); it is still the eighth step.
- `police`: `Officer.buckle(limb)`: on one knee for a moment, then a limp; until then a round in the leg fells him through `officer.hurt(0, way, 3.6)`. A way to have the driver of a police vehicle hit.
- `traffic`: drivers of `spawnScripted` that can be hit (now only its own, `agentOf(vehicle)`); a figure that leans over in the seat (`vehicles`).
- `fx`, when it exists: it can listen to the same events; then `blood.js` and `fx.js` here have to go quiet (now they always draw; `Blood` and `Effects` are made in one line of `init`).
- `vehicles`: a way to lower or break the pane beside a seat, so that he does not fire through glass.

A limb that is off is drawn there with matrices of zeros, on the stump (`collapse()`) **and** on the piece (`pieceOf()`): both need a normal of their own from the shader (`markCut`), or they glow white on Medium and above.
Seen right on Medium, by day and by night, on 25 December.

## Known limits

- No mission hands him a firearm and nothing sells one: see "Where weapons lie".
- Nobody crawls. The bolt, the drum and the pump of the models do not move.
- In the first-person view on foot a carried weapon and his arms are not seen; while he aims with one, the view is that over the shoulder (docs/systems/player.md).
- Aiming down steeply while crouched, the muzzle can touch his knee.
- Those inside police vehicles, buses' passengers without a figure, vehicles with a driver under orders and riders of two-wheelers cannot be hit in their seats. A driver who is hit and lives does not react beyond what `traffic` does at a shot.
- Blood on vehicles is a flat picture just off the hull.
- Rain does not wash blood away; a mark goes when newer ones need its place, or with a teleport.
- Fighters know no paths: they go straight, round what a ray meets, and look for cover within 9 m.
- Rounds do not break the windows of houses; they leave a hole.
- Rounds meet upright cylinders: who lies on the ground cannot be hit again.

## Tests

`tests/unit/combat.{rules,system,gore}.test.mjs`; `tests/e2e/combat.game.mjs` (the game, by mouse and by thumb; parts by `COMBAT_GAME`), `tests/e2e/combat.look.mjs` (pictures), `tests/e2e/combat.guns.mjs` (free roam from the title: card, row, each firearm by touch on both layouts and by mouse, from the wheel; parts by `GUNS`), `tests/e2e/combat.blood.mjs` (Low, both phone layouts, with the keeper's knob down: burst, ground, wall behind, wound, pool, prints, a limb by the shotgun), `tests/e2e/combat.hands.mjs` (what he holds, on foot, at the wheel and falling; parts by `COMBAT_HANDS`). Pictures: `tests/out/combat/`.
