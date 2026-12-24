# characters — procedural people, clothes and animation

`src/characters/`, content in `src/content/characters.js`, system id `characters`. Implements DESIGN 6.1
"Characters". Needs no other system and no tiles; `ctx.systems.characters` can make people from its `init` on.

Units: metres, seconds, radians. Character frame: origin on the ground midway between the feet, +Y up, facing
−Z, right = +X. In `sit`, `drive`, `lieTowel`, `swim` and `tread` the origin is the **hip point**.

```js
const C = ctx.systems.characters;
const who = C.create({ seed: 17, preset: C.pickPreset('promenade', ctx.rng.value('peds', 17)) });
who.object3D.position.set(x, y, z);
who.object3D.rotation.y = -heading;              // or physics.addInterpolated(body, who.object3D)
who.setLocomotion(1.4, 0);                       // each tick, or when it changes
await who.play('wave');                          // true when it ended, false when interrupted
who.dispose();
```

## System

| member | what |
|---|---|
| `create({ seed = 0, preset = 'casual', outfit, hero })` → Character | the person is in the scene at the origin, standing idle, until you move it. Same arguments, same person. Unknown names and words throw here, with the words that exist. `outfit`: a name of `OUTFITS`, or an object whose parts replace those of the preset (`{ hat: { kind: 'cap', color: 0x224466 } }`); `null` takes a part off (every part but `bottom`; without `shoes` or `top` the skin shows); body and face stay. `hero` (default: the preset `tico`): the finest mesh, made at once and ahead of others, drawn as near to 40 m; his head turns half-way to where the camera looks while he stands, walks, sits or drives and nobody calls `lookAt` |
| `pickPreset(context, u)` → preset | `context`: `street beach promenade oldTownNight quay industrial`; `u` uniform in [0, 1) |
| `presets`, `clips`, `limbs` | names; `limbs`: those of `sever` |
| `clipInfo(name)` → `{ duration, loop, origin }` | `origin`: `'ground'` or `'hip'` |
| `root` | the group everybody is in |
| `list`, `count()` | live characters; `{ total, near, mid, far, meshes }` drawn last |

## Character

| member | what |
|---|---|
| `object3D`, `height`, `preset`, `seed`, `person`, `alive`, `lod` | `object3D.scale` stays 1. `person` = the drawn description (`name` for the cast, `female`, `age`, `outfit`, …), read-only |
| `setLocomotion(speed, turn = 0)` | m/s, rad/s with **+ to the right** (heading grows). Blends idle, walk, run, sprint (0 / 1.4 / 3.5 / 6 m/s), steps at the rate at which the feet stand still, leans into turns; the speed is clamped to 0…12 m/s, the turn to ±12 rad/s, and what is not a number counts as 0; on the spot it makes small steps when `turn` exceeds about 0.25 |
| `play(name, opts)` → Promise\<boolean> | true when a non-looping clip ended (it holds its last frame), false when something else took over, also `dispose` |
| `stop({ fade = 0.25, layer })` | end a clip, back to locomotion |
| `setPose(name)` | first frame at once, no blending, no cost per frame; ends with the next `play` or `stop` (which fade from the pose as from any other), or a `setLocomotion` that moves (see "who has the body") |
| `lookAt(point \| null)` | world space, kept by reference. Head up to 1.3 rad, eyes lead; ignores what is behind |
| `attach(object3D, bone)` → anchor | `head chest hips handL handR footL footR`. Axes: those of the person when standing with hanging arms (so a hand's −Y runs to the fingers, −Z to the thumb). Origin at the joint, for hands in the palm. Seen at the near and middle level only. Remove with `object3D.removeFromParent()`; attached objects are not disposed |
| `clipInfo(name)` | as above |
| `setSteer(angle)` | turns the hands on the wheel during `drive`, + to the right, clamped at 1.6 |
| `wound({ x, y, z, radius = 0.045, zone })` → `{ bone, side }` | a wound where something hit him; world space, `zone` `'head' 'torso' 'arm' 'leg'` or null. It moves with the body, runs down a little, is bright for 3 s and brown after 75. The latest four are shown (near), two of them on the middle figure |
| `hurt(hit)` → same | takes the event `combat:hit` as it is (`x y z amount zone`): a wound of the size of the harm; from 14 on the arm hangs or the leg fails |
| `setInjury({ armL, armR, legL, legR })` | 0…1, what is not named stays: the arm hangs from the shoulder whatever the clip wants of it; on the leg he sinks and leans while he stands on it |
| `sever(limb)` → piece or null | `armL` at the shoulder, `foreL` elbow, `thighL` hip, `shinL` knee, the same with R. The surface closes over the joint and is bloody there. The piece `{ object3D, length, radius, axis, dispose() }` stands in the scene where the limb was (origin in the joint, `axis` along the limb in its frame): move it with a body of your own. Null: it is off already, he was only a distant figure (the limb is gone all the same), or the setting forbids it. 2 / 4 / 6 / 8 pieces by tier, the oldest goes |
| `heal()` | whole again |
| `fadeOut(seconds = 1)`, `fadeIn(seconds = 0.5)` → Promise | dissolve (screen door, no blending). At 0 nothing is drawn; dispose it yourself |
| `dispose()` | may be called twice |

`play` options: `fade` 0.2 s, `loop` (default: the clip's), `speed` 1, `time` 0 (start), and

- `layer: 'upper'` — arms, chest and head only, over locomotion or another clip; good for `aim shoot phone talk
  wave handsUp`. Ends by itself when the clip ends, else with `stop({ layer: 'upper' })`.
- `side: 'L' | 'R'` — mirrors any clip. For `enterCar`/`exitCar`: the door side (`seat.door`).
- `seat: { x, y, z }` — `enterCar`, `exitCar`: hip point in the character's frame.
- `floor`, `wheel: { x, y, z, radius, tilt }` — `sit`, `drive`: depth of the floor below the hip point (0.33 in
  cars, 0.45 on a bench), and the steering wheel from the hip point (default hub (0, 0.40, −0.42), radius 0.18, tilt
  0.42: what the vehicle visuals use). Feet and hands are placed by IK, so all heights fit.
- `dir: { x, z }`, `ground: { x, y, z }` — `knockdown`: the way the push goes in world space and the ground normal.
  The person falls that way, on back or front, and lies on the slope. `getUp` continues from there, without a jump.
  In `knockdown`, `getUp` and `lieTowel` the body is lifted onto the ground plane according to its real girth.

**Who has the body.** A clip keeps it until it ends. `setLocomotion` may be called all the time:

| clips | locomotion takes over |
|---|---|
| `jump land exitCar punch shoot hit getUp wave` | at the first call after the end |
| `idle walk run sprint flee turn aim handsUp cower phone talk` | at the first call with a speed (> 0.05 m/s) or turn |
| `sit drive enterCar knockdown fall lieTowel swim tread` | never: `play` something else or `stop()` |

**Getting into a car.** Put the character beside the seat, on the door side, **facing as the car does**, about
0.8 m from the hip point, with `y` on the ground:

```js
const s = vehicle.seats[0];                                     // hip point in the vehicle's frame
const out = s.door === 'L' ? -0.8 : 0.8;                        // stand at (s.x + out, ground, s.z)
await who.play('enterCar', { side: s.door, seat: { x: -out, y: s.y - groundInVehicleFrame, z: 0 } });
vehicle.object3D.add(who.object3D); who.object3D.position.set(s.x, s.y, s.z); who.object3D.rotation.set(0, 0, 0);
who.play('drive', { fade: 0 });                                 // continues from the same pose
```

`exitCar` is the way back: `characters.root.add(who.object3D)`, place it as above, play with the same `side` and `seat`.
For a two-wheeler give `drive` the handlebar as `wheel` and the foot-rest depth as `floor`; there is no mounting clip.

Physics: the system makes no bodies. The origin is the bottom of the capsule (`physics.createCharacterBody(who.height)`).
For `swim` and `tread` raise the object to hip height near the surface.

**Wounds and the setting.** `combat.gore` = `'full'` shows wounds and lets limbs go; with `'reduced'` and `'off'` `wound` still answers what was hit but nothing is drawn, and
`sever` does nothing. The system does not listen to `combat:hit` by itself: whoever owns combat calls `hurt` (or `wound`), or draws wounds of his own.
Clips for harm: `buckle` (a leg gives way: down on the knee of the `side`, up again) and `collapse` (drops where he stands, for a head shot; lies like after `knockdown`, takes `dir` and `ground`, and `getUp` continues from it).

## Clips

| clip | s | | clip | s | | clip | s |
|---|---|---|---|---|---|---|---|
| `idle` | 7.2 loop | | `drive` | 5 loop | | `handsUp` | 3 loop |
| `walk` | 0.99 loop | | `enterCar` | 1.7 | | `cower` | 2 loop |
| `run` | 0.72 loop | | `exitCar` | 1.5 | | `flee` | 0.62 loop (made for 5 m/s) |
| `sprint` | 0.6 loop | | `punch` | 0.56 (hits at 0.24) | | `phone` | 6 loop |
| `jump` | 0.5 (leaves the ground at 0.27) | | `aim` | 3.6 loop | | `lieTowel` | 7 loop |
| `fall` | 0.9 loop | | `shoot` | 0.32 | | `swim` | 1.5 loop |
| `land` | 0.45 | | `hit` | 0.5 | | `tread` | 1.8 loop |
| `turn` | 0.96 loop | | `knockdown` | 1.25 (front 1.2) | | `wave` | 1.9 |
| `sit` | 6 loop | | `getUp` | 1.9 (front 1.8) | | `talk` | 5 loop |


`buckle` 1.6 (on the knee at 0.42), `collapse` 1.15.

All are in place. `aim` holds both hands at a pistol on the line of sight; attach the weapon to `handR`. `phone` shows
a handset at the near level (not for people with a trolley or a stick).

## People (`src/content/characters.js`)

- **`CAST`**: `tico mestreZe tiaGraca bia nigel iris quintela caixao rocha donaAmelia`; the seed is ignored.
- **`PRESETS`**: `casual evening beach tourist business worker hivis fisherman waiter mechanic police paramedic jogger
  oldLady oldMan biker guard`, and the kinds of officer `policePatrol policeTraffic policeFoot policeDetective policeIntervention policeMaritime`. Fields: `female` (probability), `age`, `outfit`, `hair: { m, f }` styles, `beard` (true or a
  probability), and optional `height`, `build` (1 = average girth), `fit`, `tan`, `burn`, `skins`, `hairs`.
- **`OUTFITS`**: `casual evening beach tourist business workwear hivis fisherman waiter mechanic police paramedic jogger
  elder biker guard policeTraffic policeFoot policeDetective policeIntervention policeMaritime rain`. `rain`: a hooded jacket over anything, for `create({ outfit: 'rain' })`. A list is "one of these", `{ min, max }` a uniform draw.
- **`POPULATION`**: weights of the presets per context. Colours are 0xRRGGBB, sRGB.

Words of an outfit, checked by `src/characters/outfit.js` when the person is made. Another part, `kind`, item, `cut` or
pattern throws, and so does a colour that is not a number:

| part | `kind` | other fields |
|---|---|---|
| `top` | `tee polo shirt blouse knit tank bikini swimsuit bare` | `color`, `pattern: { type: stripe pinstripe check dots floral, color, scale }`, `sleeve` 0…1 of the arm, `tuck`, `open`, `badge` |
| `over` | `blazer cardigan overshirt jacket gilet hivis overall tied plate parka` | `color`, `trim`, `sleeve`, `bands` (the trim reflects), `badge` |
| `bottom` | `trousers leggings shorts trunks dungarees skirt dress` | `cut: slim regular wide`, `length` = height of the hem in a 1.75 m person, `flare`, `straps`, `sleeve`, `bands` |
| `apron` | – | `color`, `trim`, `length`, `bib` |
| `shoes` | `sneaker shoe boot sandal flipflop bare` | `color`, `sole`, `sock`, `tall` |
| `hat` | `cap visor straw bucket flatcap police hardhat chef scarf band helmet beret tactical` | `color`, `trim`, `wide`, `back` |
| `glasses` | `sun clear` | `color`, `lens` |
| `items` | `bag tote briefcase backpack camera towel cloth belt dutybelt radio lanyard tie cravat pocket chain watch earrings headphones gloves stick trolley holster kneepads balaclava patch epaulettes sash` | `color`, `tint` |

Any garment may say what it is made of: `fabric: jersey poplin denim wool nylon leather knit canvas lycra`; left out, what its kind is usually made of.

`trolley` and `stick` are held in the right hand and stand on the ground in locomotion and in the clips `idle walk turn
talk` (`carry` in `clips.js`), up to 2.6 m/s. In every other clip, also with `setPose`, both hands are free: the trolley
stands beside its owner and the stick is not shown. An upper-body clip frees the hand only while the person stands.

@@LEVELS@@
## Events, commands, state

Consumes `quality:change`; reads the setting `combat.gore`. Emits none, saves nothing: the owner of a person re-creates it after a re-initialisation
(a change across the Low boundary), as with every system. No player-facing strings.

| command | effect |
|---|---|
| `characters.lineup({ who, n, x, z, heading, gap, perRow, depth, seed, clip, outfit, turn })` | `who`: context, preset or list of presets |
| `characters.cast({ x, z, heading, gap })` | the ten named people |
| `characters.sheet({ clips, at, preset, x, z, heading, turn, gap, perRow })` | one person per clip, held at the share `at` |
| `characters.crowd({ n, x, z, radii, speed, who, from, arc })` | people walking in circles |
| `characters.clip(name, opts)`, `.pose(name)`, `.move(speed, turn)` | on everybody |
| `characters.skeleton(on?)`, `.lod(on?)` | bones within 40 m; tint near green, mid yellow, far red |
| `characters.count()`, `.clear()` | `clear` removes what these commands made |

## Known limits

- Feet: the standing foot moves at most 6 % of the speed + 3 cm/s (median over a stance, heights 1.50 to 1.95 m, 0.8 to
  6 m/s). In locomotion the feet of the player, and now and then of others within 9 m, stand on what is under them, up to 24 cm above or below the origin
  (`physics.groundAt`); the soles stay level on a slope.
- Everybody has the same skull under different measures; brows, stubble and blush are painted, wrinkles are missing: the old have grey hair, a stoop and hollow cheeks, not old skin.
- Hair is a cap with locks that taper: no single hairs, and it does not swing. Under a metre and a half a face is a doll's.
- Folds are drawn, not simulated: they do not change as a joint bends.
- Skirts follow the thighs; there is no cloth simulation. Under somebody who lies on the front or gets up from it, skirt
  and apron go up to 10 cm into the ground, as if pressed flat; so does a rucksack under a person on the back. A hand can touch a wide coat or an apron.
- Mouths move with `talk` and `phone`, not with speech.
- Mid figures have no face details, patterns or small items; far ones no hat shapes except brims.
- Attached objects are not drawn at the far level and cast shadows only if they are told to.
- `dir` of a knockdown is where the body goes; it does not know about walls or cars.
- The frustum test uses the place of the object: a swimmer or a fallen person at the very edge may show late.

## Tests

`tests/unit/characters.{animation,people,injury,system}.test.mjs` (`system`: the whole system without a browser); `node tests/e2e/run.mjs characters`:
`look` (parts `sheets people harm seat`: line-ups, cast, officers, clip sheets, gait strips, wounds), `crowd` (budgets, life cycle, tier changes),
`pool` (growing population, many ticks between drawings, broken mesh), `data` (real world), `scene` (parts `player crowd car cost`: the player from the chase
camera, twenty people on the forecourt, cost of sixty; with `CHARACTERS_BEFORE` the same pictures from an older source).
Pictures: `tests/out/characters/`.
