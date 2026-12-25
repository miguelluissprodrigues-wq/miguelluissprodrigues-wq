# physics — Rapier world, static colliders, queries, contacts, characters

`src/physics/`, system id `physics`, first in the registry. Implements DESIGN 6.1 and 6.3 except
the vehicle model (R10). `ctx.systems.physics` is set before any other system's `init` runs.

Units: metres, seconds, kilograms, radians, newtons, N·s. Headings are compass bearings. Vectors are
plain `{ x, y, z }`, rotations `{ x, y, z, w }`; three.js vectors work too.

## Example: a body with impact events

```js
export default function create(ctx) {
  let physics; let off; const crates = [];
  function spawn(x, z) {
    const { RAPIER } = physics;
    const body = physics.createBody({
      kind: 'prop', x, y: physics.groundAt(x, z) + 0.5, z, heading: 0,
      colliders: RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5).setMass(80).setFriction(0.6),
      entity: null,                                      // set below: the tag is a live object
    });
    const crate = { body, object3D: new Mesh(geometry, material), health: 1 };
    physics.tagOf(body.collider(0)).entity = crate;
    ctx.scene.add(crate.object3D);
    physics.addInterpolated(body, crate.object3D);       // position and quaternion from now on
    crates.push(crate);
    return crate;
  }
  function destroy(crate) {
    physics.removeBody(crate.body);                      // safe here, in handlers, twice
    crate.body = null;
    ctx.scene.remove(crate.object3D);
  }
  return {
    id: 'fx',
    init() {
      physics = ctx.systems.physics;
      off = physics.events.on('impact', ({ a, b, impulse }) => {
        for (const tag of [a, b]) {
          if (tag.kind !== 'prop' || !tag.entity?.body) continue;
          tag.entity.health -= impulse / 2000;
          if (tag.entity.health <= 0) destroy(tag.entity);
        }
      });
      ctx.events.on('game:ready', () => spawn(ctx.game.start.x, ctx.game.start.z));
    },
    fixedUpdate() {                                      // 200 N of wind on whatever is awake
      for (const c of crates) if (physics.isAlive(c.body)) physics.pushForce(c.body, { x: 200, y: 0, z: 0 });
    },
    dispose() { off(); for (const c of crates) if (c.body) destroy(c); },
  };
}
```

## Example: a character

```js
const walker = { fall: 0, out: { x: 0, y: 0, z: 0, grounded: false }, body: null };
walker.body = physics.createCharacterBody(1.75, { x, y: physics.groundAt(x, z), z, entity: walker });
physics.addInterpolated(walker.body, person.object3D);

// fixedUpdate(h): vx, vz = wanted velocity in m/s
walker.fall -= 9.81 * h;
physics.moveCharacter(walker.body, { x: vx * h, y: walker.fall * h, z: vz * h }, walker.out);
if (walker.out.grounded) walker.fall = 0;                // jump: walker.fall = 4.5
walker.body.setNextKinematicRotation(physics.headingQuat(heading));
```

## API

`physics.RAPIER`, `physics.world` (null before `init`, after `dispose`), `physics.controller`,
`physics.headingQuat(heading, pitch = 0)`.

### Groups

`physics.GROUPS`:

- bits `TERRAIN STATIC KERB VEHICLE CHARACTER PROP SENSOR`, `ALL`;
- `body.<terrain|static|kerb|vehicle|character|prop|sensor>` = `{ collision, solver }`, packed words
  of R6. `createBody` and `setupBody` apply them for you. `sensor` is not in R6: member SENSOR,
  filter VEHICLE | CHARACTER;
- `mask.<wheel|ground|sight|character|things|all>`, packed query masks of R6; `things` is `character` without the terrain. `body.walker`: groups of a kinematic character
  (`setupBody` gives them): no pairs with terrain, kerbs and static things, which Rapier would look after in every step without ever using them. Rays and `contact:start` with vehicles and props are as before.

A `mask` argument is a packed word or plain bits (`GROUPS.TERRAIN | GROUPS.STATIC`); omitted = all.
Kinematic–kinematic and kinematic–fixed pairs are ignored by Rapier unless asked for. We ask for
character–character and character–sensor. A character touching static geometry emits no events.

### Queries

They see the world as of the last `step()` or `sync()`.

| call | result |
|---|---|
| `raycast(origin, dir, maxDist, mask?, opts?)` | hit or null |
| `wheelRay(origin, dir, maxDist, { exclude?, out })` | the ground under a wheel: as `raycast` with `mask.wheel`, for a unit `dir` that points roughly down and an `out` with all its fields. The terrain comes from `world.heightAt`, only what stands on it is asked of Rapier: about a third cheaper |
| `shapeCast(shape, pos, rot \| null, dir, maxDist, mask?, opts?)` | hit or null; `distance` = travel of the shape |
| `groundAt(x, z, fromY = heightAt + 2.5)` | y of terrain, pavement, deck or roof below `fromY` |
| `sync()` | makes new and moved bodies and colliders visible now, no time passes |
| `isBuilt(tile, q)` | boolean, synchronous, no allocation: the static colliders of that quadrant of an active tile exist **and** queries see them (a step or `sync` has run since) |
| `ensureAround(x, z, r)` | `Promise<boolean>`, resolved when colliders within r exist and `sync()` has run (always, also when nothing new was built). It asks for the quadrants at once and needs no frame of the loop: `game.teleport` ends in test mode on every tier |

- Hit: `{ collider, tag, distance, point, normal }`. `dir` may have any length; distances are metres.
  `normal` is that of the surface hit. `tag` is never null.
- `opts`: `exclude` (a body, for example your own), `excludeCollider`, `solid` (default true: starting
  inside a shape hits at distance 0), `sensors` (default false), `filter(collider) → boolean`,
  `out` (a result object to reuse; give each caller its own).
- `maxDist` is required and may be `Infinity`; NaN or a missing value throws.
- **Use `raycast` for wheel rays too.** A raw `castRay` can slip between two terrain cells: 13 % of
  tested grid nodes when exactly vertical, 0.5 to 11 % of tilted rays that start on a grid line, 3 in
  100 000 of random wheel rays at the real world size. `raycast` starts every ray that lies within 2 mm
  of a grid line 4 mm beside it (so `distance` can be off by up to 4 mm there), and casts again from
  a few millimetres away when a ray ends below the terrain without having hit it. In 3 000 000 random
  wheel rays on the 2501 × 1901 grid it missed none. Not detected: a ray that slips into a hill and
  comes out again, or one that ends outside the world. About 1 µs per call (Node).
- With a reused `out` and `opts` a `raycast` allocates only what Rapier's binding makes for its hit, about 200 bytes (385 before,
  in the same measurement); it calls `world.broadPhase.raw` with two vectors that live in Rapier's memory. A `filter` adds a closure.
- Terrain hits equal `heightAt` to 1 mm, plus 0.5 mm per unit of slope (f32 coordinates at 6 km): up to
  2.1 mm on the steepest cliffs of the real terrain.
- `groundAt` is exact on terrain. For the top of a deck pass a `fromY` above it: on a pier or bridge the
  default starts below the deck and returns the ground or sea bed underneath.
- `ensureAround` resolves `false` when part of the circle is beyond the reach of colliders or the LOD0 ring: no colliders exist
  there. It waits for quadrants the stream is still loading. After `stream.setFocus` await
  `stream.settle()` first, as `game.teleport` does.
- `sync()` costs about as much as a step (0.1 ms with 25 awake boxes): call it once after moving a
  group, not per body. Contacts it finds are reported by the next `step()`; kinematic targets already
  set in this tick are kept for the real step.

### Bodies

- **`createBody({ kind, type, x, y, z, heading | rotation, colliders, linvel, angvel, canSleep, sleeping,
  entity | tag })` → RigidBody.** `kind`: `'vehicle' | 'character' | 'prop' | 'sensor'`; `type`:
  `'dynamic'` (default), `'kinematic'`, `'fixed'` (default for sensors). `colliders`: one
  `RAPIER.ColliderDesc` or several, with shape, offset, mass and friction only.
- `setupBody(body, kind, tag)` — the same groups, events, thresholds and tag for a body you made with
  raw Rapier calls. Call it again after changing mass or colliders: the impact threshold is 2·m·g.
- `removeBody(body)` — at the end of the tick, or in the same frame while paused. Until then the body is
  usable. Later every call except `isValid()` is a wasm panic. Also ends tags and interpolation.
  `isAlive(body)` is false as soon as removal is asked for; it accepts null.
- `setPose(body, { x, y, z, heading | rotation, keepVelocity })` — teleport: zero velocity, no
  interpolation sweep, the object3D moves at once. Does not `sync()`.
- `sleep(body)` — **use it instead of `body.sleep()` for bodies just created or moved**: Rapier wakes
  those in the next step whatever they were told. `createBody({ sleeping: true })` does it for you.
- `pushForce(body, force, point?)`, `pushTorque(body, torque)` — newtons and N·m for one tick, from
  `fixedUpdate`, every tick. No effect on sleeping bodies, never wake; call `body.wakeUp()` on input.
- `tag(collider, tag)`, `tagOf(collider)`.

A panic in Rapier loses the world for good, so these calls throw `TypeError` first: on NaN or infinite
numbers (pose, velocity, force, collider description, character height), and — `pushForce`,
`pushTorque`, `setPose`, `sleep`, `setupBody`, `moveCharacter`, `addInterpolated` — on a body that was
removed or is null. `isAlive`, `removeBody`, `removeInterpolated` and `tagOf` accept removed bodies and
colliders. Raw Rapier calls have no such guard: test `isAlive(body)` before them.

### Tags

`{ kind, entity }` for bodies. Static colliders are tagged by physics with shared, frozen objects
`{ kind: 'static', source, type }`:

| `source` | `type` |
|---|---|
| `terrain`, `building`, `kerb`, `column` (under a bridge) | −1 |
| `prop` with −1 | a mast of the railway |
| `deck` | `deckKind` id, also as `deck` (R10d) |
| `barrier`, `prop`, `tree` | `barrierType`, `propType`, `treeSpecies` id |

A collider without a tag reads `{ kind: 'static' }`.

### Events: `physics.events.on(type, fn) → off`

The bus is new after a re-initialisation; subscribe in `init`. Handlers run after the step, inside
`physics.step()`, and may create, move and remove bodies.

- `impact { a, b, impulse, point, normal }` — `impulse` = largest per-tick contact impulse, N·s;
  `point` = mean contact point, `normal` points from a to b; both may be null. Above the threshold
  2·m·g·h only, so resting contact is silent; m is the mass of the lighter dynamic body, kinematic bodies
  do not count. Sent one tick after the peak (at most three after the first
  contact), then the pair is quiet for 0.25 s; a stronger hit in that time follows at its end.
- `contact:start { a, b }`, `contact:stop { a, b }` — per collider pair. `stop` also comes when a body
  is removed, with its tag (`entity` may be dead by then).
- In all three, `b` is the static side when there is one.

### Characters

- `createCharacterBody(height, { x, y, z, heading, entity | tag })` — kinematic capsule, radius 0.30;
  the body origin is the feet. Nominal mass 75 kg, without effect on motion.
- `moveCharacter(body, delta, out?)` → `{ x, y, z, grounded }` — once per tick, from `fixedUpdate`; sets
  the next kinematic translation. Kerbs and steps to 0.35 m, slopes to 45°. `grounded` is false on
  ground steeper than 50°, so accumulated gravity slides the character down. 70 µs per call (Node):
  the player and at most 8 others.
  The terrain is not asked of Rapier where it is flatter than 43°: its height is known, so it is put under his feet here (1 cm of air, plus what his round foot stands
  off a slope) and the controller sees kerbs, decks, walls, vehicles and props only. A move costs 13 µs instead of 64 in Node, and nobody can stop at a seam of the ground or fall
  through it. On steeper ground Rapier does all of it as before. Who stands goes down with the ground by up to 0.3 m, from a step only when nothing holds him. A move never goes
  against the direction asked for (the controller backs off from a wall by its gap of 2 cm; that is dropped).
- The capsule rides 2 cm above the ground (controller offset).
- Other pedestrians: `body.setNextKinematicTranslation` along `world.paths`.
- Vehicle against character: `contact:start` only, no push and no `impact`.

### Interpolation

`addInterpolated(body, object3D)`, `removeInterpolated(body)`. Written in `physics.update`, before every
other system's `update`. The object must be a child of the scene or of a group that never moves.

## Static colliders

Built per LOD0 quadrant **within 200 m of the focus** (`REACH`, setting `physics.reach`) in jobs `physics.quad` (priority 0), one `createCollider` of about 600
triangles per slice, and removed when the quadrant leaves LOD0 or lies 60 m beyond that reach. Houses that touch stay in one mesh, a pavement line with its island floor, too, however large:
only a deck, or a pavement of more than 1,800 triangles, is cut where nobody asked. Ask `isBuilt` (or `vehicles.solidAt`), never `qlod`, whether something is solid.

- **Buildings**: prisms, one trimesh per 125 m sub-chunk, non-solid kinds skipped. Party walls exist
  only above the eave of the neighbour behind them, and at least 2.5 m above the base. When that
  neighbour is in another tile its eave is unknown and the wall starts at 2.5 m. So a body taller than
  2.5 m can still catch on a hidden party wall.
- **Barriers**: one closed trimesh prism per polyline, 0.2 m or thicker, `height` above the terrain,
  0.5 m into it, split where the terrain bends by over 0.1 m. End walls on a quadrant or tile line stand
  5 cm back from the faces: the prism is closed, and a vehicle sliding over the joint does not catch.
- **Decks**: `buildDeckMesh` complete: slab, abutments, stairs, parapets. **Kerbs**: `buildKerbMesh`.
- **Props**: shape from the class table, at `y`, plus `raise` on a pavement. **Trees**: trunk
  cylinder of 60 % of the tree height. Both reach 0.3 m into the ground.

Two deliberate differences from R5, both measured with a 1.2 t box sliding at 25 m/s: a row of cuboids
stops it at the joints (to under 2 m/s in 8 of 8 runs) while one mesh costs only friction, and so do
party walls that end in a façade line.

**Rapier's bookkeeping.** `World.step` of Rapier 0.21 ends with a search for soft bodies through every collider, a call out of WebAssembly for each; with 3,000 colliders that was more than half of the step
and most of a frame's garbage. `dropSoftBodies` in `index.js` turns it off, and takes the colliders of a removed body off Rapier's list by hand. So: no soft bodies, and remove bodies through `physics.removeBody` or
`world.removeRigidBody`. After an update of Rapier the test "Rapier's own lists agree with its world" says whether this still holds.

## Terrain mode

`ctx.config` key `physics.terrain`, read at `init`: `'world'` (default, one heightfield) or `'tiles'`
(R3 fallback: one per active tile, made in `tile:enter`). In `'tiles'` mode there is no ground beyond the
LOD1 ring. For the real size, 2501 × 1901 nodes on synthetic heights, in Node:

| | create | memory (RSS) |
|---|---|---|
| `world` | 70 ms, + about 60 ms in the first step | 31 MB |
| `tiles`, 9 tiles | 5 ms, + about 60 ms in the first step | not more than 8 MB |

## Debugging

- `debugDraw(on = true)` — wireframes: buildings orange, barriers pink, decks blue, kerbs yellow, props
  violet, trunks green, bodies in the colour of their kind, terrain triangles grey within 60 m.
- `stats()` → `{ bodies, awake, colliders, statics, quadrants, interpolated, stepMs (smoothed),
  lastStepMs, steps, syncs, terrain: { mode, colliders, createMs } }`.
- Commands: `physics.stats`, `physics.debugDraw(on?)` (toggles), `physics.groundAt(x, z, fromY?)`,
  `physics.dropBoxes(x, z, n = 1, height = 3)`.

Events consumed: `quad:lod`; `tile:enter`, `tile:exit` in `'tiles'` mode. Tier knobs: none of its own
(`lod0Radius` sets the reach of static colliders). Nothing is saved.

Step time (median), fixture: 62 colliders and no body 0.011 ms in Node 22; 25 boxes on the ground, kept
awake, 0.12 ms in Node, 0.1 ms in Chromium (its clock has 0.1 ms steps; 95th percentile 0.3 ms).

## Known limits

- Outside the world rectangle there is no ground, and nothing stops a body from leaving it.
- Beyond LOD0 only the terrain is solid: a body that leaves the ring falls through decks. Freeze or
  remove it (R10f).
- `ctx.time.scale` changes how often steps run, never their length.
- Roofs are flat caps at the eave; pitched roofs and canopies are not solid.
- A dynamic prop that is spawned inside a pavement (at terrain height) is thrown out of it: use
  `groundAt`.
- Two seams keep their edges: long decks and pavements split by triangles, and decks cut at quadrant lines.
- `buildKerbMesh` for a whole quadrant is one slice (under 1.5 ms on the fixture, unknown on dense
  real tiles).
## Tests

`tests/unit/physics.*.test.mjs`, `tests/e2e/physics.world.mjs`. The rig — the real system, stream and
scheduler in Node on a world from disk — is `tests/lib/physics-rig.mjs`: `rig({ at, settings, lod0, lod1, root,
given }) → { ctx, world, physics, errors, R, go(x, z), tick(n, fixed, post), box(x, y, z, options), done() }`,
`numbers(seed)`, `H` (the fixed step).
