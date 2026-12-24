# combat — fists and firearms, being hit, blood

`src/gameplay/combat/`, every number in `src/content/weapons.js`; system id `combat`. Needs `physics player`; uses `vehicles characters traffic peds police heat ui audio environment fx`
when they are there. Metres, seconds, health points of 100; `spread` in degrees (half angle), headings in radians.
Rules of the design: GAME_DESIGN C3.5 and C10. In registry order after `police`: put `heat police combat` into the manifest together, or `combat` alone.

| file | what |
|---|---|
| `index.js` | the system: who holds what, the one path of a shot and of harm, crimes, save, menu, commands |
| `rules.js` | arithmetic without a world: harm by distance and zone, spread, magazine (`Arm`), choice of a target, what a hit does (`reactionTo`, `severs`, `goreLevel`) |
| `hero.js`, `hud.js` | the player's side: raising, assisted and free aim, recoil, trigger, blows, at the wheel; sight, red edge, touch buttons |
| `fighter.js` | armed people who are not police |
| `cars.js` | flat tyres, smoke, fire |
| `anatomy.js` | whose body it is, where its bones are, names of limbs |
| `fx.js`, `blood.js` | flash, tracer, casing, dust, sparks, holes, cracks; bursts, spatter, pools, prints, marks on vehicles, the way of a limb that came off |
| `models.js`, `pickups.js`, `strings.js` | the weapons as small models; what lies about; words in both languages |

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
| `disarm(actor, { id?, all? })` → boolean | one, all, or the one in the hand; whether there was any. After `{ all: true }` `player.armed` is null: what an arrest needs |
| `select(actor, id \| null)`, `armed(actor)`, `owned(actor)`, `carries(actor)`, `reload(actor)`, `drop(actor)` | `armed` → `{ id, clip, reserve }` live, null for fists |
| `fire(actor, target \| { x, y, z }, { skill = 0.45, spread? })` → `{ target, zone, distance, what, fell } \| null` | one pull of the trigger; null: nothing went off (between two shots, empty: it loads, outside the window of a vehicle). With a target he aims at the chest and misses by skill, distance and movement; of people on the way only the target and the player can be met. With a stick or fists it is `strike` |
| `strike(actor, target)` → boolean | a blow, which lands after `contact` seconds if the target is still there |
| `damage(target, amount, { source, kind, zone, dir, push, x, y, z })` → boolean | harm from anywhere, before the factor of the zone; whether he fell. `kind`: `'shot' 'blow' 'explosion' 'fire' …`; `push` m/s, from 3.6 he falls. A vehicle loses `amount` hundredths of its health |
| `flatten(vehicle, wheel)`, `ignite(vehicle, by?)` | `vehicle.repair()` mends tyres, glass, fire and blood |
| `enemies.spawn({ x, z, y?, heading?, preset = 'guard', outfit?, seed?, weapon = 'pistol', ammo?, health = 80, skill = 0.45, hostile = true, post?, name? })` → `Fighter \| null` | null: eight are up already. `post`: points of his round. `hostile: false`: leaves everybody alone until he is hurt or a shot falls within 10 m |
| `enemies.list`, `enemies.clear()` | a `Fighter`: `state` (`guard notice fight cover seek yield leave down gone`), `health`, `alive`, `down`, `dead`, `threat`, `provoke(from)`, `leave(seconds)` |
| `gunner(vehicle, { weapon = 'smg', ammo, seconds = 60, skill })` → `{ stop() }` | somebody fires at the player from the window; needs `drive: true` |
| `targets.add({ position, height?, threat?, enabled?, character?, down?, hurt(amount, dir, push, by) → fell })` → `{ remove() }` | things of others that rounds and blows meet; `threat` (default true): assisted aim takes them |
| `pickups.add({ item, rounds?, x, z, y?, heading?, seconds? })`, `pickups.list` | `item`: a weapon or `'armour'` |
| `gore`, `setGore('full' \| 'reduced' \| 'off')` | as it is drawn now; the setting `combat.gore` |
| `stats()`, `weapons` | counts; the table |

## Being hit — one path for everybody

`player.hurt` for the player (× 0.36 from people, × 0.55 for blows; at the wheel only what comes through glass or door). `police` takes the health of its officers itself when it hears `combat:hit`.
Pedestrians go through `ped.knock` and `ped.startFlee`; people of `characters` whom nobody looks after are kept lying here. To somebody who is not the player:

| where | what (rounds only) |
|---|---|
| head, from 16 points | dead at once |
| leg, from 9 | it gives way: 1.6 s on his knee (`buckle`), then he limps at half his speed (fighters); pedestrians fall and get up |
| arm, from 9 | the arm hangs; aims half as well; hit in the right one he lets his weapon fall (fighters) |
| a limb goes | only of one who dies of it: a shotgun nearer than 6 m with 26 points in that limb, or in 40 % of the cases with a killing shot in the trunk; `kind: 'explosion'` from 60 points |

A limb comes off at the shoulder, elbow, hip or knee, the joint above the hit (`character.sever`); the piece flies with the shot and lies there. Never the player's, never a head. Who dies of the head drops where he stands (`collapse`).
Wounds, the hanging arm and the failing leg are drawn by `characters` (`hurt`, `setInjury`); the player's own go when he is whole again (95 health, or `player:respawn`). **The dead** lie 75 s, or until he is 90 m away, at most 4, 7, 10, 12 by tier (the oldest goes); pedestrians as `peds` has it (30 s).
Below 30 health the edge of the picture stays faintly red.

## Blood and gore

| `combat.gore` | |
|---|---|
| `full` | burst, spatter, wounds on the body that darken, limbs, pools that spread for some 14 s, prints of soles (9 m) and tyres (14 m) after a pool, the mark on a vehicle |
| `reduced` | burst, falls, spatter; nothing on or under the body. Also what the pace keeper goes back to (knob `combat.blood`; what is there stays) |
| `off` | dust and sparks |

The setting is on the page "Weapons" of the pause menu, with "Assisted aim".

## Events

| emitted | |
|---|---|
| `combat:shot { x, y, z, loudness, by, weapon }` | `loudness`: m |
| `combat:hit { target, amount, by, kind, zone, limb, weapon, point, normal, dir, energy, x, y, z }` | `zone`: `head torso arm leg`, of a vehicle `body engine glass tyre`, or null; `limb`: a name of `characters.limbs` (`armL foreL thighL shinL`, the same with R) or null; `dir` the way of the round, `normal` out of the body, both unit; `energy` 0…1; `x y z` = `point` |
| `combat:down { target, by, kind, stay, limb, x, y, z }` | `stay`: he will not get up; `limb`: the one that was hit or is off |
| `crime` | the player's: `gunfire` a shot (every 0.25 s at most), `punch`, `assault` (hurt by a round, felled by a blow), `killing`, `threat` (aimed at a bystander within 11 m), `policeHit`. Against a fighter who had begun: none but the shot. Of others `gunfire` with `by` and `npc: true`, which `heat` leaves out. Nothing pays |

Consumed: `game:ready game:teleport player:attack player:hurt player:down player:heal player:respawn heat:change vehicle:despawn vehicle:impact ped:knockdown input:key i18n:change`.
`player:down`: the bill of the hospital through `heat.paper`, then `player.respawn('respawn.hospital')`; not while `police.arresting`.

## Controls

| | keys | pad | touch |
|---|---|---|---|
| fire, strike | left button | RT | the core's attack button; moving the thumb on it aims |
| aim | right button | LT | `aim` (on and off); firing raises the weapon by itself |
| next weapon | Q, wheel | RB, LB | `weapon`; held 0.45 s: put away |
| reload | R; by itself when empty | B | `reload`, when the clip is not full |
| at the wheel: fire / weapon | left button / X | B / right | `fire`, `weapon` |

**Assisted aim** (touch and pad, setting `combat.assist`): the nearest threat within 34° and 70 m is held while the button is down; a flick (34 px in 0.2 s) takes the next one on that side; a slow drag
lets go and aims freely. Bystanders are never taken. From the wheel up to 120° to either side of the nose, 55 m.

## Cost and tiers

| | low | medium | high | ultra |
|---|---|---|---|---|
| particles, casings, holes | 110, 8, 14 | 220, 20, 40 | 320, 32, 64 | 420, 40, 90 |
| drops of a burst | 7 | 12 | 16 | 20 |
| pools, other marks | 5, 44 | 9, 100 | 14, 180 | 18, 240 |
| stained vehicles | 2 | 4 | 6 | 8 |
| light of the flash | no | yes | yes | yes |

Draw calls: one for each weapon that is seen, and at most one each for particles, casings, holes, blood on the ground and walls; one for each crack, stained vehicle and limb that lies there. Nothing of it is drawn, and
next to nothing computed, while nobody fights. The list of who can be hit is made at most once a tick and only when somebody aims or fires. 
Measured on the real map, Low, in software-rendering Chromium: idle 38 calls and 108 k triangles in all, with four gunmen firing 48 and 113 k, with four dead on the ground 45 and 113 k; the three hooks of `combat`
together, median, under 0.05 ms idle, 0.2 ms in that fight, under 0.05 ms afterwards. The picture of the blood is 0.6 MB on Low, 2.4 MB elsewhere.

## Commands

`combat.kit()`, `combat.give(id, ammo?)`, `combat.select(id)`, `combat.disarm()`, `combat.spar(n?, o?)` two guards before him, `combat.enemy(o)`, `combat.gunner(vehicleId, o?)`, `combat.flatten(vehicleId, wheel)`,
`combat.ignite(vehicleId)`, `combat.clear()`, `combat.state()`. In free roam without `missions` the page "Weapons" has the kit and the two guards.

## Save

`{ v: 1, weapons: { id: [clip, reserve] }, now, taken: { pickupId: day } }`. Unknown ids and nonsense are left out. The two settings are `ctx.config`'s.

## Needs from others

- `characters`: `collapse()` in `injury.js` scales a lost limb to 0, so its normals are not a direction: a white, glowing cap on Medium and above (seen 24 December); 0.001 instead of 0 cures it. Clips for a long gun and for one hand,
  a movement for loading, a pose for crawling and crouching.
- `police`: officers take only the amount from `combat:hit`; `zone` and `limb` are there for a leg that gives way.
- `peds`: people hit in the leg go down and get up as after a push, and do not limp afterwards.
- `fx`, when it exists: it can listen to the same events; then `blood.js` and `fx.js` here have to go quiet (now they always draw; `Blood` and `Effects` are made in one line of `init`).
- core: `attack`, `aim` and `weaponNext` in the vehicle layouts, so that `wheelInput`, `padInput` and the key X here can go; `combat.blood:1` in `ORDER` of `knobs.js` before `post.ao:1` (until then it goes last).

## Known limits

- Every weapon is held as a pistol, with both hands at the grip: long guns have no hand at the fore-end, and there is no movement for loading.
- Nobody crawls.
- Blood on vehicles is a flat picture just off the hull.
- Rain does not wash blood away; a mark goes when newer ones need its place, or with a teleport.
- Fighters know no paths: they go straight, round what a ray meets, and look for cover within 9 m.
- Rounds do not break the windows of houses; they leave a hole.
- Rounds meet upright cylinders: who lies on the ground cannot be hit again.

## Tests

`tests/unit/combat.{rules,system,gore}.test.mjs`; `tests/e2e/combat.game.mjs` (the game, by mouse and by thumb; parts by `COMBAT_GAME`), `tests/e2e/combat.look.mjs` (pictures). Pictures: `tests/out/combat/`.
