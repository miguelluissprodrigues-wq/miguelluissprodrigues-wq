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
| `grip` | `{ long, short, rounds }`, turns `[x, y, z, w]` for things in a hand: see "Firearms" |
| `root` | the group everybody is in |
| `list`, `count()` | live characters; `{ total, near, mid, far, meshes }` drawn last |

## Character

| member | what |
|---|---|
| `object3D`, `height`, `preset`, `seed`, `person`, `alive`, `lod` | `object3D.scale` stays 1. `person` = the drawn description (`name` for the cast, `female`, `age`, `outfit`, …), read-only |
| `setLocomotion(speed, turn = 0, way = 0)` | m/s, rad/s with **+ to the right** (heading grows). `way`: rad from where he faces to where he goes, + to the right: aside the pelvis turns two thirds of it and the feet the rest, beyond about 100° he steps back; the chest stays. Blends idle, walk, run, sprint (0 / 1.4 / 3.5 / 6 m/s), steps at the rate at which the feet stand still, leans into turns (at most 0.2 rad) and into starts and stops, on a spring; the speed is clamped to 0…12 m/s, the turn to ±12 rad/s, and what is not a number counts as 0; on the spot it makes small steps when `turn` exceeds about 0.25 |
| `play(name, opts)` → Promise\<boolean> | true when a non-looping clip ended (it holds its last frame), false when something else took over, also `dispose` |
| `stop({ fade = 0.25, layer })` | end a clip, back to locomotion |
| `nudge` | `{ x, z }`, m: whoever draws the player beside the place that his body gives writes it here, so that his feet are kept with him |
| `setPose(name)` | first frame at once, no blending, no cost per frame; ends with the next `play` or `stop` (which fade from the pose as from any other), or a `setLocomotion` that moves (see "who has the body") |
| `lookAt(point \| null)` | world space, kept by reference. Head up to 1.3 rad, eyes lead; ignores what is behind |
| `attach(object3D, bone)` → anchor | `head chest hips handL handR footL footR`. Axes: those of the person when standing with hanging arms (so a hand's −Y runs to the fingers, −Z to the thumb). Origin at the joint, for hands in the palm. Seen at the near and middle level only, and not while the hand it is fixed to is gone (it stays attached and comes back with `heal()`; to let a weapon fall, take it off the anchor before or after `sever`). Remove with `object3D.removeFromParent()`; attached objects are not disposed |
| `clipInfo(name)` | as above |
| `setSteer(angle)` | turns the hands on the wheel during `drive`, + to the right, clamped at 1.6 |
| `setCrouch(0…1)` | bent low, standing (`crouch`) and going (`sneak`, made for 1.1 m/s), blended with the gaits in about 0.25 s; any clip of the whole body goes before it. The head is then at 65 to 75 % of its height |
| `setHold(what \| null)`, `aimAt(…)`, `loadAt(share)` | a firearm in his hands: see "Firearms" |
| `wound({ x, y, z, radius = 0.045, zone })` → `{ bone, side }` | a wound where something hit him; world space, `zone` `'head' 'torso' 'arm' 'leg'` or null. It moves with the body, runs down a little, is bright for 3 s and brown after 75. The latest four are shown (near; two on Low and Medium), two of them on the middle figure. A place that is not a number, an unknown zone or a radius outside 0…1 m throws |
| `hurt(hit)` → same | takes the event `combat:hit` as it is (`x y z amount zone`): a wound of the size of the harm; from 14 on the arm hangs or the leg fails |
| `setInjury({ armL, armR, legL, legR })` | 0…1, clamped; what is not named stays, an unknown name or what is not a number throws: the arm hangs from the shoulder whatever the clip wants of it; on the leg he sinks and leans while he stands on it |
| `sever(limb)` → piece or null | `armL` at the shoulder, `foreL` elbow, `thighL` hip, `shinL` knee, the same with R. The surface closes over the joint in a cap that the shader paints as wound. What the hand held goes out of sight: a stick and the telephone are gone, a trolley stands on the ground by itself. The piece `{ object3D, length, radius, axis, dispose() }` stands in the scene where the limb was (origin in the joint, `axis` along the limb in its frame): move it with a body of your own. Null: it is off already, he was only a distant figure (the limb is gone all the same), or the setting forbids it. 2 / 4 / 6 / 8 pieces by tier, the oldest goes |
| `heal()` | whole again |
| `fadeOut(seconds = 1)`, `fadeIn(seconds = 0.5)` → Promise | dissolve (screen door, no blending). At 0 nothing is drawn; dispose it yourself |
| `dispose()` | may be called twice |

`play` options: `fade` 0.2 s, `loop` (default: the clip's), `speed` 1, `time` 0 (start), and

- `layer: 'upper'` — arms, chest and head only, over locomotion or another clip; good for `aim shoot phone talk
  wave handsUp`. Ends by itself when the clip ends, else with `stop({ layer: 'upper' })`.
- `side: 'L' | 'R'` — mirrors any clip. For `enterCar`/`exitCar`: the door side (`seat.door`).
- `seat: { x, y, z }` — `enterCar`, `exitCar`: hip point in the character's frame.
- `floor`, `wheel: { x, y, z, radius, tilt }` — `sit`, `drive`, and `enterCar`, `exitCar` for the driver's seat, where they end or begin as `drive` has them: depth of the floor below the hip point (0.33 in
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

**Firearms** (`src/characters/hold.js`). The hands go to the weapon, not the weapon to the hands: it is placed first and both arms follow by IK, in every gait, on slopes, in the air, crouched.

```js
const { grip } = ctx.systems.characters; const gun = new Group(); gun.add(model);        // palm of the right hand at the origin, barrel −Z, up +Y
gun.quaternion.fromArray(grip[what.long ? 'long' : 'short']); who.attach(gun, 'handR');  // once; it never has to be turned again
who.setHold(what);                                              // null when it is put away
who.aimAt(up, x, y, z, kick, side, pane, sill, front, rear);     // each frame while it is up, or on its way
who.loadAt(1 - left / reloadTime);                              // each frame while he loads, else −1
```

- `what`, kept by reference, metres in the frame of the weapon: `long` (a stock: carried with both hands; without it a lowered weapon leaves the arms to the walk), `fore: [x, y, z]` palm of the left hand, `butt: [y, z]` end of the stock,
  `well: [x, y, z]` where rounds go in, `load: 'magazine' | 'cylinder' | 'shells'`. `combat` has them in `gripOf(id)` of `src/gameplay/combat/models.js`.
- `aimAt`: `up` 0…1 is the caller's ramp (0.15 s looks right); `x y z` the way of the barrel in the world, any length; `kick` 0…1 the blow of the last shot, which the caller lets die away. Raised, the barrel is within 0.03 rad of that line, the
  stock at the right shoulder, the sights no more than 13 cm under the eye; the trunk turns and leans for it. The pose of a frame shows what was said in the frame before.
- Lowered: across the body, muzzle down, while he stands and walks; muzzle up at a run and in the crouch.
- `loadAt(0…1)` drives the left hand: `magazine` (old one out, belt, new one in, bolt), `cylinder` (muzzle up, belt, muzzle down, in), `shells` (belt, in; one turn from 0 to 1 for each shell). He looks down at it. `CARRIED` in `hold.js` says when the
  hand has the old and the new rounds; a model of them goes on `'handL'`, turned by `grip.rounds`: a magazine then slides into its well.
- **At the wheel** (clip `drive`): `side` `'L'` or `'R'` is the arm that goes out, the weapon attached to that hand; `pane` m from the seat to the window on that side (0: none in the way, the arm goes along the line); `sill` m from his hips up to its lower edge (default 0.44): the arm lies over the door, not through it; `front`, `rear` where the window begins and ends, m behind his hips (negative: before them; default: no limits): the arm crosses the pane at least 5 cm inside them, for which he bends forward where the window begins before his shoulder (vans, minibus). `pane` over 0.75 m is out of reach: he leans over to it by half a radian and the arm stays inside. The other hand stays on the rim. To load, both hands
  come before the chest: first `up` to 0, then the weapon to `'handR'`.
- Clips in which the weapon stays in the hands have `hold: true` in `clips.js` (gaits, `idle turn jump fall land aim shoot hit buckle crouch sneak flee drive`); in all others, and under an upper-body clip without it, the arms belong to the clip.
- An arm that hangs hangs; the hand of a lost arm is left alone. `combat` lets the weapon fall when the hand that has the grip goes (`handGone` of `injury.js`).

**Wounds and the setting.** `combat.gore` = `'full'` shows wounds and lets limbs go; with `'reduced'` and `'off'` `wound` still answers what was hit but nothing is drawn, and
`sever` does nothing. Turned down during play, the pieces that lie about go and people are drawn whole; turned up again, what was lost is missing again (the pieces do not come back). The system does not listen to `combat:hit` by itself: whoever owns combat calls `hurt` (or `wound`), or draws wounds of his own.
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


`roll` 0.95 (forward over the shoulder, once round, up again on the run; the way of it is the caller's), `buckle` 1.6 (on the knee at 0.42), `collapse` 1.15, `crouch` 5 loop, `sneak` 0.95 loop (1.1 m/s; use `setCrouch`).

All are in place. `aim` is the stance; with `setHold` the hands go to the weapon itself, without it both hold a pistol on the line of sight. `phone` shows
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

## Levels and cost

| | low | medium | high | ultra |
|---|---|---|---|---|
| near: skinned mesh of its own, one draw call each: to, at most | 11 m, 2 | 18 m, 14 | 26 m, 24 | 40 m, 40 |
| triangles of a near mesh, mean (most) | 2.3 k (2.8 k) | 4.2 k (5.0 k) | same | same |
| the player, in the outfit with the most | 2.2 k | 13.9 k | same | same |
| mid: at most 1 200 triangles, all in one instanced call: to, at most | 26 m, 5 | 55 m, 40 | 75 m, 60 | 110 m, 100 |
| far: 218 triangles, one call: to, at most | 90 m, 38 | 160 m, 200 | 220 m, 300 | 300 m, 400 |
| shadows to | none | 40 m | 60 m | 60 m |
| cast their own mesh, at most (within 5 m, the player 12 m) | – | 2 | 3 | 4 |
| poses a second beyond 14 m / mid / far | 30 / 15 / 7 | 30 / 20 / 8 | 30 / 24 / 10 | 60 / 30 / 12 |

The table is `TIERS` in `src/characters/index.js`. The nearest win; whoever is over a limit takes the next level, and nobody
is drawn beyond the far distance (people dissolve over the last 12 %). LOD is chosen in `preRender`, for the camera of the
frame. Whoever does not cast his own mesh casts the middle figure to 14 m and the far one beyond. The far figure is a body of 218 triangles that moves, not a flat picture: two hundred
of them are one call and 44 k triangles.
The means are over all presets; the most is 4 974 (150 seeds of every preset). The player stays under 14 000 in every outfit of `OUTFITS`, which a unit test holds; under an apron his hair has fewer locks for it. The brief asked for a flat picture far away: this body costs less than a picture would save, needs no texture and keeps walking; the
owner of the brief has to accept it. Who dissolves at the middle or far level is drawn by a second instanced call with the screen door (`characters.mid.fading`, `characters.far.fading`): one call more while somebody stands in
the last 12 % of the far distance, one more while somebody at the middle level fades. All others are opaque without `discard`.

What people add to a frame:

| | calls main + shadow | triangles main + shadow | GPU memory |
|---|---|---|---|
| 60 walking at 6 to 45 m, high (`characters.scene cost`) | 25 + 4 | 138 k + 69 k | 3.2 MB |
| the same, medium | 16 + 4 | 104 k + 63 k | 1.9 MB |
| the same, low (45 of them drawn) | 4 | 18.4 k | 0.1 MB |
| 80 at 9, 32 and 95 m, high (`characters.crowd`) | 26 + 4 (was 26 + 16) | 138 k + 76 k (was 148 k + 119 k) | 3.2 MB (was 4.8) |
| 20 and the player on the forecourt of the station, high, whole frame | 64 + 17 | 844 k + 141 k (was 845 k + 179 k) | 441 MB in all (was 451) |

Besides, once: the detail texture, 13 layers of 256² with mips, 4.5 MB (not on Low). A vertex takes 40 bytes (it was 72).

**Texture reads of a pixel**, the light of `environment.md` at its worst (a border of two shadow cascades, mirror image) included:

| near mesh | ultra, high | medium | low |
|---|---|---|---|
| light and shadow | 11 | 8 | 0 |
| cloth, leather: folds + weave | 1 + 1 | 1 + 0 | 0 |
| face: its colours + its relief / other skin, hair | 1 + 1 / 1 | 1 + 0 / 0 | 0 |
| the eye, the edge where hair thins out | 0 | 0 | 0 |
| **unhurt, worst** (before G8: 11 / 8 / 0, no relief) | 13 | 9 (was 10) | 0 |
| wounds, on any pixel of a wounded person | 4 | 2 (was 4) | 2 |
| **wounded, worst**, limit 22 / 13 / 8 | **17** | **11** (was 14) | **2** |
| middle and far figures: light only | 11 | 8 | 0 |

Of its own Medium pays half of what High pays (1 against 2, 3 against 6 when wounded); with the light 69 % and 65 %, above the 60 % asked for, because the light alone is 73 %. Medium cannot come to 60 % from here: with nothing of its own at all it would still stand at 8 of 13, 62 %; the last step
has to come out of the light (`environment.md`). The weave is not read where a pixel covers more than a twentieth of its pattern, and is read 0.85 of a mip level coarser than its size asks, or threads two pixels wide shimmer. The cap over a cut reads nothing. Samplers of its own: 2 (detail, and the bone texture for the wounds). Overdraw: a near mesh is one closed skin with hidden cloth left out, opaque and
tested by depth; no layer is blended. No overdraw picture has been made. A solid near mesh has no `discard`; whoever dissolves gets the second material `characters.near.fading`.

**Knobs** (pace keeper): `characters.near` (full, 60 %, 36 % of the near distance and number; about 45 k + 20 k triangles and 10 + 5 calls), `characters.fine` (the weave, and pores, lines and brow hairs of the face: 1 read a pixel; off on Medium from the start, the player may turn it on). Not on Low, which has
nothing left to shed. Their places are in `ORDER` of `src/core/gfx/knobs.js`: `fine:1` after `flora.near:1`, `near:1` before `traffic.cars:1`, `near:2` among the last.

**Firearms and the crouch, per tier.** No draw call, triangle, texture read or byte of GPU memory on any tier: they only move bones. Processor, one pose in Node on a busy machine, best of 30: 4.9 µs with free hands, 5.9 with a rifle carried, 6.4 aimed, 6.2 loaded, 4.2
crouched; about 0.7 kB more short-lived garbage a pose (numbers that the engine boxes, no objects). At most what is posed counts: on Low two near people at 30 to 60 poses a second and five at the middle level, that is under 0.02 ms a frame with everybody armed; on Medium
14 and 40: under 0.1 ms; High 24 and 60, Ultra 40 and 100: under 0.2 ms. The weapon itself is one call of `combat`, and one more for the rounds in the left hand during a reload.

**Processor.** A pose costs about 4.4 µs, the bones that round the joints 1.1 more for a near person (Node, busy machine). A near mesh takes 5 to 7 ms in some 25 pieces of at most 1.3 ms, the
player's 18 ms in 63 of at most 0.9 ms (Node, best of 40); he is ordered first and is ready when the loading screen goes. The detail texture takes about 460 ms in 540 pieces of at most 1.8 ms, during loading (before: 230 ms in 200, up to 4.4).
In the running game a job makes the mesh (`characters.near`, `personSteps`), in manual mode one is made a frame and those within 7 m at once; until then the person is drawn at the mid level. If a mesh cannot be made, the error is
logged once and that person stays at the mid level. 40 meshes of people who are gone are
kept for the next one with the same preset, seed and outfit: **reuse seeds** in a population. The ground under the feet: two `physics.groundAt` a tick for the player, two every eighth tick for others within 9 m; beyond that the feet go back to level.

**Close up** (`head.js`, `limbs.js`, `materials.js`; all of it at the near level only, nothing further out has changed).
- *Face.* One grid whose rows bend along lips, lids and the crease above them (`Lines`), so that mouth and eyes are openings in the skin. `HeadShape.relief` shapes brow, nose with wings, lips, chin, cheeks; the measures are those of
  `person.face`. The layers `face` (brow, blush, lightness, ground of a beard) and `relief` (pores, brow hairs, lines of the lips, lines of age, scaled by `mat.y`) use the coordinates of a reference face, the same for everybody.
- *Eyes.* Balls behind the lids. The opening is wider than the ball (15 mm to either side of its middle, the ball has 12): its last row runs on behind the edges of the lids to both corners, where the shader turns the white to the pink of the corner, so that nothing can be seen
  through from any side. The shader draws white, iris, pupil (wider at night) and glint, moved by how far the bone `eyes` has shifted in the head. The upper lid is dark with lashes, the edge of the lower one wet.
- *Skin in the light.* A face stands upright or looks down, so at noon it got less light than the neck and the chest under it. `RE_IndirectDiffuse_Ch` gives skin that does not look up as much as 2.7 times the light of the surroundings, for what ground and chest throw back; it needs no texture read. The neck and the skin before it are darker
  the nearer they are to the jaw (`chin` in `torso`). Low has only the second. The corners of the mouth have a column of vertices of their own (`gape`), where line, lips and dent end.
- *Hair.* 20 styles (`HAIR_STYLES`). `styleOf(person)` may turn a word of a preset into a relative of it by the seed; the cast keeps its own. At the hairline the shader thins the cap out to strands on skin, without `discard`. Locks reach down
  into the cap at both edges, so that no sky shows under them, and their tips dive into the skin; those that hang free end 4 mm wide, because a tip under a pixel flickers. On Low long hair has a coarse inside and a thickness at its two edges. Beards and moustaches are shapes that thin out the same way.
- *Hands.* Palm with the balls of the thumb and the little finger, fingers that begin inside the hand, a thumb of its own bone. The first ring of the hand is the last one of the forearm (`b.wrists`), in one smooth surface; relief runs round both without a seam (`SKIN_LIMB`: rings end with their first place once more). Nails: three facets
  across on the player, three triangles on near people, whose fingers have six sides. None on Low.
- *Collars.* `collarOf`: a fold round the neck, a leaf that falls over it 12 mm off the cloth to two points in front (`open`, `point`, `splay` by the kind of top), and a strip of the shirt below its edge that goes from dark to as it is, the shadow of the leaf. A tie takes its steps from the rows of the shirt (`torso` returns `heights`).
- *Cloth.* The sleeve starts above the joint of the shoulder, which rounds it; in the armpit there is no fold any more. In the middle of a knee a band of skin follows the half turn alone (`JOINT` in `body.js`), with two rings on it for near people: seen from the side a knee in a crouch nowhere turns by more than 60 degrees at one place.
- *Officers.* What is worn under a vest is mixed with light grey until it is 4.6 times as light as the vest (`outfit.js`); the panel POL is 28 × 15 cm, letters 12 cm high, front and back. In the phone's picture it is about 28 pixels wide at 10 m and reads clearly; at 20 m it is 14 and shows as a lettered white panel, no more.

How it works: `person.js` draws the description. `mesh/dress.js` composes it: `body.js` (trunk, sleeves, trouser legs as one connected surface in which clothes are intervals with an offset; what a coat or a shirt covers is
left out; `shell` for what hangs; trousers go on 4 cm under the lower edge of whatever hangs over them; where a garment has no sleeve the shoulder below it is drawn from the foot of its armhole; collar, placket and tie follow the neckline and end where a coat closes), `head.js`, `hats.js`, `limbs.js`. `mesh/detail.js` draws the array texture: folds, painted face, relief of the face, and the relief of ten materials. `clips.js` holds the clips as control channels, `rig.js` solves (IK
for feet and hands) and bakes them at first use, about 5 ms each; `animator.js` blends, `rest.js` keeps
lying people out of the ground, `injury.js` keeps wounds and lost limbs. Behind the 27 bones of the clips stand 12 helpers that no clip knows (`Animator.helpers`): half turns over shoulder, elbow, hip and knee, so that joints keep their
volume, the outer finger joints and the thumb, which follow the fist. A fade blends the poses and the turn of the whole body; look, blink, trolley and ground contact
are laid on top afterwards. Mid and far figures share one
geometry and read bones, colours, garment lengths and two wounds from a float texture with one row per person.

**The player's feet and joints** (`footwork.js`, for a `hero` near or middle, while he stands in `characters.root`). The ball of a foot that is down keeps its place in the world until the clip lifts it; what it differs by then dies away on a spring while it is in the air. A
foot that goes over the ground without being held is lifted 1 to 5 cm, one that the clip has left more than 24 cm behind takes a step after it, and while a foot turns on its ball the heel is off the ground. Standing with a foot more than 4.5 cm or 0.4 rad off, he takes a step with it (0.26 s, one after the other). When a clip begins or ends the legs go on from where they were seen last, also into a seat. His tracks are read through four
frames (`sampleFine`), so that joints do not change speed 30 times a second. A pose that a clip has changed after `update` is made again in `preRender`: place and pose belong to the same frame. Standing he breathes, his fingers move and every nine seconds he looks round (`_alive`).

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
- Everybody has the same skull under different measures; brows, stubble, blush and wrinkles are painted and in the relief, not in the shape. Faces show one expression, apart from blinking, talking and the look.
- Hair is a cap with locks that taper: single strands only at the hairline, and it does not swing. Under a metre the cap reads as a moulded shell, curls and long hair most.
- Under a metre skin is still smooth plastic in grazing light; the back of a near person's hand is one smooth form without knuckles. The player's are finer.
- A shoulder of a near person is four straight lines against the sky.
- Folds are drawn, not simulated: they do not change as a joint bends.
- Skirts follow the thighs; there is no cloth simulation. Under somebody who lies on the front or gets up from it, skirt
  and apron go up to 10 cm into the ground, as if pressed flat; so does a rucksack under a person on the back. A hand can touch a wide coat or an apron.
- Mouths move with `talk` and `phone`, not with speech.
- Mid figures have no face details, patterns or small items; far ones no hat shapes except brims.
- Attached objects are not drawn at the far level and cast shadows only if they are told to.
- `dir` of a knockdown is where the body goes; it does not know about walls or cars.
- The frustum test uses the place of the object: a swimmer or a fallen person at the very edge may show late.

## Tests

`tests/unit/characters.{animation,people,injury,hold,system}.test.mjs` (`people` sends rays through the trunk of everybody and through the eyes, the latter at every detail from three sides, measures the outline of a bent knee, and holds the limits of triangles, the player's in every outfit; `system`: the whole system without a browser); `node tests/e2e/run.mjs characters`:
`look` (parts `sheets people harm seat`: line-ups, cast, officers, clip sheets, gait strips, wounds), `crowd` (budgets, life cycle, tier changes),
`pool` (growing population, many ticks between drawings, broken mesh), `data` (real world), `scene` (parts `player crowd car cost`: the player from the chase
camera, twenty people on the forecourt, cost of sixty; with `CHARACTERS_BEFORE` the same pictures from an older source),
`close` (faces, hair, hands at 0.8, 1.5 and 3 m, by hour and tier; its head says how to choose; `contact-*.png` are before over after),
`hold` (firearms and the crouch in rows and from two metres; parts `carry aim load crouch seat close`).
Pictures: `tests/out/characters/`.
