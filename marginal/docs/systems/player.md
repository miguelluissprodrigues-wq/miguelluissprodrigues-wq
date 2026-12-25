# player — on foot, at the wheel, and the cameras

`src/player/`, system id `player`. Needs `physics` and `vehicles`; uses `characters`, `traffic`, `ocean`, `peds`, `audio`, `combat`, `map`, `ui` when they are there.
Metres, seconds, radians, m/s; headings are compass bearings. Owns the input base context, `ctx.camera` (`setCameraOwner('player')`) and the subject
(`ctx.game.setSubject`). Replaces `freedrive`: never put both in one manifest.

| file | what |
|---|---|
| `index.js` | the system: state, health, prompts, animation, events, save, menu page |
| `walker.js` | the body on foot: `Walker`, numbers in `GAIT`; no input, no picture |
| `cabin.js` | getting in and out: `Cabin`, numbers in `CABIN`; `doorsOf`, `wayRound` |
| `drive.js` | `driveInput`, `SteerAssist`, `roadSpot`, `standHeight` |
| `cameras.js` | `CameraRig`, numbers in `LENS` |
| `evicted.js` | drivers who were pulled out |
| `interact.js`, `places.js` | prompts of others; street and zone |

Alone: `tests/harness/index.html?sys=physics,debugworld,vehicles,characters,player&at=spawn.default`.

## API — `ctx.systems.player`

| member | |
|---|---|
| `position` | live `{ x, y, z }`: his feet, or the origin of his vehicle. Read only, one shared object: copy it to keep it |
| `heading`, `speed` | of him or his vehicle; the speed of a vehicle is signed |
| `state` | `'foot'`, `'vehicle'`, `'swim'`, `'down'` (knocked down or out), `'busy'` (getting in or out, climbing, respawning, locked on foot) |
| `phase` | on foot in detail: `'ground' 'air' 'swim' 'climb' 'thrown'` |
| `vehicle` | the Vehicle he drives; null on foot **and until he sits**. `lastVehicle`: the one before, while it exists |
| `character`, `body` | his Character (preset `tico`), or null; the capsule, null in a vehicle |
| `health`, `armour` | 0…100. After 8 s without harm health below 50 comes back by 1 a second, up to 50, without an event: read it every frame |
| `hurt(amount, { cause, by })` → health | armour takes two thirds, except of a `'fall'`. At 0: `player:down` |
| `heal(amount = 100)`, `addArmour(amount = 100)` | → the new value; `heal` does nothing at 0 health. These, `hurt`, `shake` and `knockDown` throw a TypeError that names the method for anything but finite numbers |
| `knockDown({ x, z }, { speed = 3.5, up = 1.2, damage = 0, cause, by })` → boolean | falls that way, slides, lies, gets up after about 0.7 s of rest + 1.25 s. In a vehicle: false. In the water only the damage counts |
| `respawn(anchorId \| { x, z, y?, heading? }, { health = 100, armour = 0, keepHealth })` → Promise | on foot, whole, somewhere else. `keepHealth` does not count when he has none |
| `autoRespawn` | true: 4.5 s after `player:down` he wakes at `respawn.hospital`. Not while a system `combat` exists, nor when somebody sets it false; then call `respawn` |
| `lock(reason)` → `unlock()`, `unlock(reason)`, `locked` | takes the controls away for a scene; he stands, a vehicle brakes. Whoever is on his way to a door, or forcing it, gives up (out of a narrow gap he walks first, under 1 s); once it is open he gets in and the vehicle stands. The camera stays his unless another owner is set |
| `enter(vehicle, { now })` → boolean | goes to it and gets in, or sits in it at once (whole again when he had no health). False: no door can be reached |
| `leave()` → boolean | as the button |
| `reset({ heading?, sunk? })` | his vehicle back on the nearest public road |
| `interactables.add(o)` → `{ remove() }` | below |
| `prompt` | `{ action: 'interact' \| 'enterExit', key, vars, also } \| null` for the HUD: text `t(key, vars)`, button `ctx.input.glyph(action)`; `also`: a second one. Changes: `player:prompt` |
| `setArmed(weapon \| null)`, `armed`, `aiming` | see "For combat" |
| `aim(out?)` → `{ origin, dir, yaw, pitch }` | from the camera, for shots; written into `out` when it is given: whoever asks every frame passes the same object |
| `leanOut(on)` | `combat`: he holds a weapon out of the window; on Low he is drawn while it is so |
| `crouching` | he goes bent low: on foot, on the ground and in control of himself; false at the wheel, on the way in or out, in the air, lying and in scenes. Also true, with `crouch` let go, while there is no room to stand up |
| `view({ foot?, vehicle? })` → `{ foot, vehicle }` | `'near' 'wide' 'first'`; `'chase' 'close' 'bonnet' 'cinema'` |
| `shake(0…1)` | a blow to the camera |

Exports of the module: `driveInput(input, speed, out?)`, `roadSpot(world, x, z, heading, y?)`, `freeSpot(world, x, z, heading, y, free)`, `standHeight(physics, world, x, z, y?)`, all as `docs/systems/freedrive.md` describes them.

### Something to use

```js
const plaque = ctx.systems.player.interactables.add({
  position: { x, y, z }, radius: 2, prompt: 'archive.read', onUse: (player) => open(),
  priority: 0, facing: false, vehicle: false, enabled: () => !read, icon: undefined,
});
plaque.remove();
```

`position` is kept by reference: it may move. `y` = height of the feet there, tolerated ± `height` (2.5 m). The nearest wins, what lies ahead before what lies behind; each whole step
of `priority` beats any distance. `facing: true`: only while he looks at it. `vehicle: true`: also from the wheel below 3 m/s. `prompt` may be `{ key, vars }`.

### For combat

`setArmed(anything)` means: while he aims (`aim` held) he takes the stance (`aim` clip, upper body; the hands follow the weapon that `combat` gave to `character.setHold`) and faces where the camera looks, and `attack` does nothing here but
`player:attack`. The object is not looked at; attach its model to `character` yourself. Unarmed, `attack` plays the punch and emits the same event; whom it hits is up to combat.
Aiming works unarmed too: camera over the shoulder.

### Marks on vehicles

`vehicle.free = true`: no lock and no crime when he takes it (mission and garage vehicles). `vehicle.locked = true | false` overrides the draw. His own has `vehicle.owner === 'player'`, until
he takes another one; `traffic` therefore keeps it. While its owner is `'traffic.driver'` (`traffic.spawnScripted(player.vehicle)`) his controls do nothing. `vehicle.driver` is his Character (without characters: the player system).

## Events

Emitted: `player:spawn { x, y, z, heading }`, `player:enterVehicle { vehicle }` (he sits), `player:exitVehicle { vehicle }`, `player:state { state, prev }`, `player:zone { name }`, `player:street { name }` (null: none;
a new name has to last 0.7 s, the first after a start or teleport comes at once), `player:hurt { amount, cause, by, health, armour }`, `player:down { cause, by, x, y, z }`, `player:respawn { x, y, z, health }` (also when a teleport or `enter(…, { now: true })` finds him with no health: he is whole again there),
`player:heal { amount, health, armour }`, `player:knockdown { cause, by, speed }`, `player:land { speed, water }`, `player:attack { armed, x, y, z, heading }`, `player:prompt { prompt }`,
`player:alarm { vehicle, x, z }`. Causes: `vehicle fall jump crash debug other` and whatever others pass.

Also `crime { kind: 'carjack', severity: 2 }` or `{ kind: 'carTheft', severity: 1 }` with `x z vehicle witnessed: false` when he opens the door (`witnessed` is for who saw it to say; a vehicle he has had before is no new theft), and
`vehicle:impact` with `other: { kind: 'character', entity: player }` when a vehicle hits him.

Consumed: `game:ready`, `game:teleport`, `vehicle:impact`, `vehicle:despawn` (his vehicle is taken away: he stands there), `game:teleport` (at the wheel the vehicle goes with him; on the way in or out he goes alone, and the vehicle has no driver), `i18n:change`, `contact:start` of physics (the train).

## On foot — measured (`player.walker.test.mjs`, real physics, 60 Hz)

| | |
|---|---|
| walk / run / sprint / crouch | 1.5 / 3.8 / 6.4 / 1.1 m/s, exact to 2 %. Stick: walk up to 0.55, run from 0.9; keys run; touch sprints at the brim |
| crouched | his body is 78 % as high, feet in place (`Walker.low`): he goes under a beam at 1.45 m. It is held by key and pad, on and off by the touch button. He stands up by himself as soon as there is room over him; until then no jump and no more than 1.1 m/s |
| standing → running | 0.43 s to 95 %: the push grows (`ease`, `jerk` of `GAIT`), it is not there at once; stops within 0.85 m |
| turn about | under 0.45 s to within 11°, at most 9.5 rad/s standing and 5 at a sprint, beginning and ending softly (`turnAccel`); while he aims up to 14. He goes where he faces, sideways slip under 1.4 m/s while turning; what is left of walking aside when he stops aiming runs out at 13 m/s² |
| aside, back | while he aims, 1.9 m/s, straight back 1.3; `Walker.way`: rad from where he faces to where he goes, for `setLocomotion` |
| people | he does not walk through them (`PERSON`, 0.58 m between the middles): from 1.2 m on he goes towards them no faster than 10 m/s for every metre that is left until 0.44 m (`TOUCH`), so that a sprint ends there too; he slides round, they are not pushed. When he stands and somebody comes within half a metre he gives way, at most 1.6 m/s, to the side of whoever walks. Not on his way to a door |
| jump | 0.66 m high, 0.6 s in the air, 3 to 4.6 m at a sprint; leaves the ground 0.085 s after the button; asked for 0.13 s too early or 0.1 s too late it still counts |
| steps, slopes | 0.35 m; up to 45°, slides from 47°; stands on 35 % without creeping (under 5 mm in 8 s). Uphill he has what the controller leaves of the move: at 8 to 30 % at least 1 − 0.9 · slope of his speed, evenly (`Walker.keeps`; what is missing beyond that is a kerb or a wall) |
| stairs of the footbridge | no tick in the air. The figure as drawn, per frame at 60 Hz with any share between two ticks: at most 4.3 cm up at a run, 6.8 cm at a sprint, never more than 0.6 cm down; at 120 Hz 2.1 and 3.4 cm |
| climbing | jump at a wall up to 1.35 m; out of the water up to 2.4 m above his feet (about 1.2 m above the sea), by itself |
| falls | hurt from 3.3 m: 5 m about 20, 8 m about 55, 14 m all |
| water | wading slows him with the depth; swims from 1.08 m of water, stands again at 0.92 m; 1.5 m/s, 2.5 m/s with sprint. Pools and ponds: drawn 0.6 m lower, 1.4 m/s |

Steps are taken out of the picture and fade in (`Walker.lift`, m to add to the height of the body; `liftBefore`: of the tick before). Whoever draws him takes `liftBefore + (lift − liftBefore) · ctx.time.alpha`, as
the body itself is interpolated. A step is what a move goes up or down beside the slope of the ground under him.
`Walker.ride` is what his body really keeps above the ground under its middle (1 to 3 cm, by slope); he is drawn that much lower.

Gravity on foot is 14 m/s²: with 9.81 a jump of this height hangs in the air. `Walker._move` repeats a move 5 cm higher when the controller stops dead on a seam between ground triangles, and keeps
of that lift what the ground there really rises: walked in twelve directions from the fifteen places of free roam, and up, down and across 21° to 40°, he is never more than 2 cm (made ground: 9 cm) under it, and the safety net of `freedrive` has nothing to do.

**What a kerb costs.** The controller holds the body up for a few ticks at a kerb. `leadX`, `leadZ` (and `…Before`), m to add to the drawn place like `lift`, take that out of the picture: at a kerb his drawn speed falls by 8 % instead of 32 %. At most 12 cm, not at walls (more than 7 ticks).

## What is drawn — measured (`player.motion.test.mjs`, the frame loop with drawn frames of any length)

Place and heading of the figure, `lift`, `lead`, the vehicle and his way into it (`Cabin.show(alpha)`) are all taken between the last two ticks by `ctx.time.alpha`.

| at 30, 45, 60, 90 and 120 frames a second | before | now |
|---|---|---|
| steady walk, run, sprint: speed per drawn frame off its mean | 0.5 % | 0.3 % |
| camera against him from frame to frame | 0.6 mm | 2.2 mm (it has a damped arm now) |
| a foot that is down slips, most of all stances, at a steady walk / run / sprint | 4.4 / 2.9 / 4.6 cm | 0.4 / 0.1 / 0.3 cm |
| the same, the worst of 24 phases of the stride: he starts, walk / run / sprint / aiming | – | 0.9 / 1.3 / 2.8 / 0.7 cm |
| … stops | 57 cm (one phase) | 0.9 / 1.0 / 1.3 / 0.6 cm |
| … turns about | 27 cm (one phase) | 1.5 / 1.1 / 1.0 / 0.4 cm |
| … turns aside | – | 1.4 / 2.3 / 0.3 / 1.5 cm |
| jerk of the head in a turn (change of its speed in one frame) | 13 m/s | under 1.6 m/s |
| fastest turn | 13.7 rad/s | 8.7 rad/s |
| getting off a motorcycle: hips in one frame | 0.93 m | 0.08 m |
| getting into a car, 120 Hz: hips in one frame | 0.12 m | 0.04 m |
| camera in one frame at 60 Hz: knocked down / up again / out of the water | 0.43 m | 0.08 / 0.06 / 0.13 m |
| out of a van / minibus / bus: camera in one frame at 60 Hz | 7.1 / 10.2 / 18.1 m (a cut) | 0.25 / 0.24 / 0.27 m |
| into a bus: camera, hips in one frame at 60 Hz (hips on the way out) | 1.34, 0.21 (0.25) m | 0.29, 0.11 (0.16) m |
| phone: change of the rate at which the view comes round, in one frame at 60 Hz | 96 °/s | 3.5 °/s |

In the page itself, in real time (`player.motion.mjs live`, Low, software rendering): 108 to 128 drawn frames of 17 to 100 ms, uneven by 0.4 %; with the processor slowed four times 60 to 70 frames, 0.4 %.

## Vehicles

- **Offered** (`enterExit`, prompt): the nearest within 4.2 m of its body, slower than 3 m/s (with a driver 4.5), upright, not wrecked, not in the water, **and with a door that he can walk to**: `enter`
  takes whatever is offered. A two-wheeler that lies is picked up.
- **Doors.** Driver's side, else through the passenger's door and across; two-wheelers and the three-wheeler from both sides. A door counts when there is 0.66 m to the next vehicle or wall, nothing solid between, and a free way there.
  He walks round the vehicle; pushing the stick or the button again gives the way up. On a slope he stands further from the side that leans towards him.
- **Car parks.** Where no door has that room, 0.2 m beside the vehicle are enough: he goes in sideways from its nose or tail (3 m/s, `squeeze`), without collisions there, and out again the same way. Less than that on both sides: not offered.
  Tested in rows at 2.3 and 2.4 m with every type but the bus, which does not fit into one: from behind the car to driving in 1.7 to 3.1 s.
- **Times**, all 19 vehicles, from beside the door (0.35 m), either side, flat or on slopes across and along of up to 28 %: at most 1.2 s to driving (driver's side 1.15, across from the passenger's seat 1.13, two wheels 0.8), out in at most 0.9 s, from a narrow gap up to 2.6 s until he is free. With a driver to pull out about 1.9 s; a locked door 0.7 s more. The base context changes when the door opens:
  a pedal pressed while he gets in counts at once.
- **Locks.** 28 % of parked cars of four wheels, the same ones each time; 45 % of the forced ones sound an alarm for 13 s (horn and hazard lamps, `audio.play('alarm', { x, y, z, vehicle })`).
- **The driver pulled out** stumbles aside, then runs (65 %) or walks; as a person of `peds` when it exists (`spawnScripted`, `runTo`, `release`), else here, until 55 m away.
- **Out**: below 1.3 m/s by the door where there is room, away from traffic that comes within 1.6 s (either door, behind, in front); below 4.2 m/s he runs on; above that he rolls, with 1.5 health per m/s
  beyond 7: below 13 m/s (`HARM.tumble`) once over the shoulder and on his feet again after 0.9 s, at a run (clip `roll`); faster he is thrown down and lies. Walled in on both sides: the vehicle brakes first.
- **On two wheels** he leans 0.4 rad forward about the hip and sits 6 cm further back than the seat point (`RIDE` in `cabin.js`), so that his fists reach the grips; the `drive` clip alone leans back as in a car.
- **Thrown off** two wheels when they fall or lose more than 5 m/s in a tick. **Sinking**: he comes up after 1.1 s. **On its roof or side**: he can get out, and `interact` puts it back on the road.
- **Run over**: 1.55 · (closing speed − 2)^1.5 health: 30 km/h 25, 50 km/h 64, 70 km/h all. Below 2 m/s it pushes him aside.
- `driveInput` is the one mapping of the pedals. `SteerAssist`, keyboard and three wheels or more only: beyond a slide of 0.1 rad it gives way to the slide by up to 0.4 of the wheel, never with the handbrake. The setting `drive.assist` (default true, "Controls" of the pause menu) turns it off.
- At the world border the vehicle goes back to the nearest road.

## Cameras

`cameraNext` cycles; both choices are saved. All are cast free with a ball a little larger than the near plane, stay 0.35 m above ground and sea, ease in when the casts 17° to each side are blocked, are in front of a wall at once and go out slowly.
On foot a standing vehicle higher than 1.75 m brings the camera closer, with his back against it into his head (he is not drawn then); over lower ones it rises. With something at his right it looks over his left shoulder. From one to another 0.7 s, except to and from the roadside. Such a vehicle takes its room from the camera on a spring (`veil` of `CameraRig`), walls at once. Angles pass through `gfx.fovFor`.

- **The arm** (`LENS.foot.arm`): on foot the point the camera turns about follows him as if damped, 11 /s (30 while he aims): at a steady run it is 0.35 m behind, and evenly so whatever the length of the frames. A look by thumb is spread over the frames (`thumb`, 38 /s; not while he aims), its speed is the setting `core.sensitivity`. One camera goes over to another in 0.7 s, on longer ways at about 9 m/s, 2.1 s at most.
- **Round a high vehicle** (`LENS.over`, 2.5 m: vans, minibuses, buses): between the chase camera and him it goes beside the vehicle and then along it, over the roof when he is on the other side, and keeps him in view. While he walks to the door of anything higher than 1.75 m by himself the view goes with him (`led`).
- **Springs** (`follow` of util.js, no edge at either end): bending low, the way out to the shoulder and to which, a high vehicle in the way, and the rate at which the view comes round by itself (`swing`); that ends between 2.1 and 2.9 rad from where he goes, and at once with a look.
- **On foot**: 3.1 m or 5.2 m behind, over the right shoulder; aiming 1.55 m. **First person** shows no arms and no weapon; while he aims with something in his hands (`setArmed`) the view goes over the shoulder and comes back afterwards, the choice stays. While the pointer is not locked (touch, pad, drag mode) the view comes round behind him as he goes.
- **Chase**: 2.6 m + 1.2 × length; from 6 to 40 m/s up to 24 % further and 8° wider; looks into the bend and along a slide, takes up half the slope, shows the ground when reversing, swings back 2 s after a look-drag. `lookBack` turns it.
  Below 7 m/s it steps up to 18° aside for posts and trunks; faster, they pass. On foot he gets the same at any speed, but not while he aims; walking goes by `rig.yaw` as before, `aim()` along the picture.
- **Bonnet** (at the front of vans and buses, at the eyes of a rider), **roadside** (new place every 9 s, or when the vehicle has passed or is hidden).

## Touch

Everything through the layouts of core: stick (sprint at the brim), jump, attack, `enterExit` and `interact` while offered; at the wheel all of `docs/PHONE.md` §3. The map button is offered only when `map` or `ui` exists. What has no
button is on the page "Playing" of the pause menu: both cameras, head lamps, back on the road.

## Until `ui` exists

Three lines at the top left (`shell.line`): speed and gear, street and zone, the prompt with its key (not on touch). They are empty as soon as `ctx.systems.ui` is there.

## Save

`{ v: 1, x, y, z, heading, health, armour, views, vehicle, left }`: `vehicle` = type, colour, plate of the one he drives (it stands at the start place with him in it); `left` the same with its place for one he left within 90 m. The place itself is
core's part.

## Tiers and cost

On Low the driver of a closed car is not drawn (opaque windows), but while he fires out of its window. One knob, `vehicles.light` (`lamps.js`): the light of head lamps on the road ends at 55 % of the distance of the tier (`beam` of `VEHICLE_KNOBS`:
39, 50, 66, 83 m). It is registered here until core wires it. Measured on the reference phone at the station with traffic, with and without `player`: low +1 call, +2.8 k triangles (43 calls, 109 k, 124 MB in all);
high +2 main calls and 0.5 MB (167 calls, 1.04 M + 237 k, 416 MB in all; the traffic differs between the two runs). `player` 0.2 to 0.3 ms a frame in software-rendering Chromium; the walker about 80 µs a tick, up to four shape casts a frame for the camera.

## Debug commands

`player.state()`, `player.enter(id, now?)`, `player.leave()`, `player.place(x, z, heading?, y?)` (no loading), `player.look(yaw, pitch?)`, `player.view(o)`, `player.hurt(n)`, `player.knock(x, z, speed?)`, `player.respawn(id)`, `player.reset()`.

## Needs from others

- `combat`: calls `hurt`, `setArmed`, listens to `player:attack` and `player:down`, and then respawns him itself.
- `audio.play('alarm', { x, y, z, vehicle })`; steps, landings, water: `player:land`, `speed`, `phase`.
- `peds.spawnScripted(preset, { x, y, z, heading, seed })` → `runTo`, `walkTo`, `release`.

## Known limits

- Crouched he is drawn low and rounds pass over him, but the capsule keeps its height: he does not fit under anything.
- Doors do not open in the picture: the models have none, the panels belong to the body. He goes through the closed door.
- Posts and trunks are avoided on foot and below 7 m/s, never faded: neither `streets` nor `flora` can fade one. From a fast vehicle they flick past.
- The `drive` clip has no setting for how far ahead the feet are: on the scooter his toes come through the foot of the shield.
- On a slope the soles stay level: at 10 % the lower edge of one is 1.7 cm in the ground, at 30 % 4.1 cm.
- Head lamps and radio have no button in the touch layouts, nor has the camera on foot.
- In a narrow gap between two parked cars his shoulders may touch them in the picture.
- He does not ride along on top of a moving vehicle.

## Tests

`tests/unit/player.{walker,vehicle,logic,crouch,motion}.test.mjs`; `motion` with `tests/lib/motion-rig.mjs` (`motionRig`: loop, physics, vehicles, characters, player and cameras in Node with frames of any length; `film`, `steady`, `slips`, `pops`, `leap`); rig `tests/lib/player-rig.mjs` (`playerRig`: real physics, vehicles and player, input set by the test). `tests/e2e/player.town.mjs` (fixture, keyboard), `player.phone.mjs` (thumbs, both layouts),
`player.data.mjs` (real town with traffic; parts `street carpark oldtown views`), `player.frames.mjs` (the chase camera on seven types at 0, 60 and 150 km/h or 95 % of the top speed, him in the seat of seven, the camera under the footbridge;
parts `speed seat bridge`), `player.motion.mjs` (strips of consecutive frames; parts `walk run turn stop aim kerb door idle bail live`), `player.game.mjs` (`index.html`: title, menu, save). Pictures: `tests/out/player/`.
