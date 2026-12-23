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
| `create({ seed = 0, preset = 'casual', outfit })` → Character | the person is in the scene at the origin, standing idle, until you move it. Same arguments, same person. Unknown names and words throw here, with the words that exist. `outfit`: a name of `OUTFITS`, or an object whose parts replace those of the preset (`{ hat: { kind: 'cap', color: 0x224466 } }`); `null` takes a part off (every part but `bottom`; without `shoes` or `top` the skin shows); body and face stay |
| `pickPreset(context, u)` → preset | `context`: `street beach promenade oldTownNight quay industrial`; `u` uniform in [0, 1) |
| `presets`, `clips` | names |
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

All are in place. `aim` holds both hands at a pistol on the line of sight; attach the weapon to `handR`. `phone` shows
a handset at the near level (not for people with a trolley or a stick).

## People (`src/content/characters.js`)

- **`CAST`**: `tico mestreZe tiaGraca bia nigel iris quintela caixao rocha donaAmelia`; the seed is ignored.
- **`PRESETS`**: `casual evening beach tourist business worker hivis fisherman waiter mechanic police paramedic jogger
  oldLady oldMan biker guard`. Fields: `female` (probability), `age`, `outfit`, `hair: { m, f }` styles, `beard` (true or a
  probability), and optional `height`, `build` (1 = average girth), `fit`, `tan`, `burn`, `skins`, `hairs`.
- **`OUTFITS`**: `casual evening beach tourist business workwear hivis fisherman waiter mechanic police paramedic jogger
  elder biker guard`. A list is "one of these", `{ min, max }` a uniform draw.
- **`POPULATION`**: weights of the presets per context. Colours are 0xRRGGBB, sRGB.

Words of an outfit, checked by `src/characters/outfit.js` when the person is made. Another part, `kind`, item, `cut` or
pattern throws, and so does a colour that is not a number:

| part | `kind` | other fields |
|---|---|---|
| `top` | `tee polo shirt blouse knit tank bikini swimsuit bare` | `color`, `pattern: { type: stripe pinstripe check dots floral, color, scale }`, `sleeve` 0…1 of the arm, `tuck`, `open`, `badge` |
| `over` | `blazer cardigan overshirt jacket gilet hivis overall tied` | `color`, `trim`, `sleeve` |
| `bottom` | `trousers leggings shorts trunks dungarees skirt dress` | `cut: slim regular wide`, `length` = height of the hem in a 1.75 m person, `flare`, `straps`, `sleeve`, `bands` |
| `apron` | – | `color`, `trim`, `length`, `bib` |
| `shoes` | `sneaker shoe boot sandal flipflop bare` | `color`, `sole`, `sock`, `tall` |
| `hat` | `cap visor straw bucket flatcap police hardhat chef scarf band helmet` | `color`, `trim`, `wide`, `back` |
| `glasses` | `sun clear` | `color`, `lens` |
| `items` | `bag tote briefcase backpack camera towel cloth belt dutybelt radio lanyard tie cravat pocket chain watch earrings headphones gloves stick trolley` | `color`, `tint` |

`trolley` and `stick` are held in the right hand and stand on the ground in locomotion and in the clips `idle walk turn
talk` (`carry` in `clips.js`), up to 2.6 m/s. In every other clip, also with `setPose`, both hands are free: the trolley
stands beside its owner and the stick is not shown. An upper-body clip frees the hand only while the person stands.

## Levels and cost

| | low | medium | high | ultra |
|---|---|---|---|---|
| near: skinned mesh of its own, one draw call each: to, at most | 11 m, 2 | 18 m, 14 | 26 m, 24 | 40 m, 40 |
| triangles of a near mesh, mean (most) | 2.7 k (3.6 k) | 4.7 k (6.3 k) | same | same |
| mid: 1 228 triangles, all in one instanced call: to, at most | 26 m, 5 | 55 m, 40 | 75 m, 60 | 110 m, 100 |
| far: 218 triangles, one call: to, at most | 90 m, 38 | 160 m, 200 | 220 m, 300 | 300 m, 400 |
| shadows to | none | 40 m | 60 m | 60 m |
| poses a second beyond 14 m / mid / far | 30 / 15 / 7 | 30 / 20 / 8 | 30 / 24 / 10 | 60 / 30 / 12 |

The table is `TIERS` in `src/characters/index.js`. The nearest win; whoever is over a limit takes the next level, and nobody
is drawn beyond the far distance (people dissolve over the last 12 %). LOD is chosen in `preRender`, for the camera of the
frame. In the shadow pass people within 8 m cast their own mesh, to 22 m the mid and beyond it the far figure.

80 people walking at 9, 32 and 95 m, fixture, 1280 × 720, what they add to the frame (`characters.crowd` test):

| | calls main + shadow | triangles main + shadow | GPU memory | update + preRender |
|---|---|---|---|---|
| high | 26 + 16 | 148 k + 119 k | 4.8 MB | median 0.4 ms, mean 1.0 to 1.5 ms in software-rendering Chromium on a busy 4-core machine |
| low | 4 | 19.9 k | 0.4 MB | median 0.2 to 0.3 ms |

A pose costs about 6.5 µs. Making a near mesh takes 5 to 8 ms (Node, same busy machine): at most one is made a frame,
except for people within 7 m; until then the person is drawn at the mid level. If a mesh cannot be made, the error is
logged once and that person stays at the mid level. 40 meshes of people who are gone are
kept for the next one with the same preset, seed and outfit: **reuse seeds** in a population.

How it works: `person.js` draws the description, `mesh/dress.js` with `body.js` and `head.js` builds one connected
surface in which clothes are intervals with an offset; `clips.js` holds the clips as control channels, `rig.js` solves (IK
for feet and hands) and bakes them at first use, about 5 ms each; `animator.js` blends, `rest.js` keeps
lying people out of the ground. A fade blends the poses and the turn of the whole body; look, trolley and ground contact
are laid on top afterwards. Mid and far figures share one
geometry and read bones, colours and garment lengths from a float texture with one row per person.

## Events, commands, state

Consumes `quality:change`. Emits none, saves nothing: the owner of a person re-creates it after a re-initialisation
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
  6 m/s). They do not adapt to slopes or steps (lying bodies do adapt to the slope given with `ground`).
- Skirts follow the thighs; there is no cloth simulation. Under somebody who lies on the front or gets up from it, skirt
  and apron go up to 10 cm into the ground, as if pressed flat; so does a rucksack under a person on the back. A hand can touch a wide coat or an apron.
- Fingers are a mitten. Mouths move with `talk` and `phone`, not with speech.
- Mid figures have no face details, patterns or small items; far ones no hat shapes except brims.
- Attached objects are not drawn at the far level and cast shadows only if they are told to.
- `dir` of a knockdown is where the body goes; it does not know about walls or cars.
- The frustum test uses the place of the object: a swimmer or a fallen person at the very edge may show late.

## Tests

`tests/unit/characters.animation.test.mjs`, `tests/unit/characters.people.test.mjs`; `node tests/e2e/run.mjs characters`:
`look` (line-up, cast, clip sheets, gait strips, seats), `crowd` (budgets, life cycle, tier changes),
`pool` (growing population, many ticks between drawings, broken mesh), `data` (real world).
Pictures: `tests/out/characters/`.
