# core — engine core, page shell, harness, test library

Everything in `src/main.js`, `src/boot/`, `src/core/`, `src/world/stream.js` and
`src/dev/{debugcam,debugground,overlay,gameapi}.js`. Core is not a registry system: it builds
`ctx`, the single object every system receives, and drives the systems.

Units: metres, seconds, radians. Headings are compass bearings (0 = north = −Z, clockwise).

## How to write a system

Put the module at its path in `src/systems.registry.js`, open
`tests/harness/index.html?sys=<id>`, and you run alone with the core.

```js
/** Spinning marker on every LOD0 quadrant. Events consumed: quad:lod. Knobs: none. */
import { BoxGeometry, Group, Mesh } from 'three';

export default function create(ctx) {
  const root = new Group();
  root.name = 'fx';                                   // the system id; one root per system
  const marks = new Map();
  let geometry; let material;
  return {
    id: 'fx',
    init() {                                          // may be async; earlier systems are in ctx.systems
      geometry = new BoxGeometry(2, 2, 2);
      material = ctx.gfx.registerMaterial(ctx.gfx.litMaterial({ color: 0xc4683f, roughness: 0.7 }));
      ctx.scene.add(root);
      ctx.events.on('quad:lod', ({ tile, q, lod }) => {
        const key = tile.key + '.' + q;
        if (lod === 1) { root.remove(marks.get(key)); marks.delete(key); return; }
        ctx.scheduler.add(function* () {
          yield;                                      // heavy work: yield every 2 ms
          const r = ctx.stream.quadRect(tile, q);
          const x = (r.x0 + r.x1) / 2; const z = (r.z0 + r.z1) / 2;
          const mesh = new Mesh(geometry, material);
          mesh.position.set(x, ctx.world.heightAt(x, z) + 2, z);
          marks.set(key, mesh);
          root.add(mesh);
        }, { priority: 1, label: 'fx.mark', tile, q });
      });
      ctx.debug.register('fx.count', () => marks.size);
    },
    update(dt) { for (const m of root.children) m.rotation.y += dt; },
    dispose() { ctx.scene.remove(root); geometry.dispose(); material.dispose(); },
  };
}
```

(`root.remove(undefined)` is harmless; a job cancelled by the scheduler never gets that far.)

**Hooks**, all optional: `init()`, `fixedUpdate(h)`, `step()` (physics only), `postPhysics(h)`,
`update(dt)`, `lateUpdate(dt)`, `frame(rdt)`, `preRender(dt)`, `serialize()`,
`deserialize(data)`, `dispose()`. Order in a frame (DESIGN 4.2, unit-tested in
`core.loop.test.mjs`): input → stream → [n × (fixedUpdate, physics.step, postPhysics)] → update
→ lateUpdate → frame → camera matrices → preRender → uniforms and lights → render → scheduler.
The part from the fixed steps to `lateUpdate` is skipped while paused; `preRender` then gets 0.
A pause taken during a frame takes effect in the next one.
**At most three fixed steps a frame** (`MAX_FIXED_STEPS`), on every tier, and `time.dt` never spans more than those three. Below 20 frames a second the
whole game therefore runs slower than the clock instead of making a late frame later. Behind the title `loop.warm` runs 40 frames of the game and draws them, so
that the code, uploads and shaders of the first seconds have been through once; systems see an ordinary running game then, with `game.phase` `'title'`.

- `ctx.systems[id]` is set when that system's `init` has resolved. Null-check peers.
- **`init` and the scheduler.** `init` may await its own `ctx.scheduler.add(…)` jobs: core runs jobs
  while an asynchronous `init` is pending, also with `test=1`. Such jobs run before later systems
  exist and before any tile. Everything that needs tiles comes later: never await
  `ctx.stream.settle()`, `ctx.game.teleport()` or `game:ready` in `init`; the stream is frozen until
  every `init` has resolved, so the boot would wait for itself for ever.
- A failing `import` or `init` is recorded in `ctx.debug.errors`; the system is absent. A hook
  that throws three times in a row disables all hooks of its system; its instance stays in
  `ctx.systems`.
- Handlers registered through your `ctx.events`, at any time, belong to your system and are removed
  for you after `dispose()` or a failed `init`. For that, each system's `ctx` is an object of its own
  that inherits everything from the shared one and has its own `events` view of the one bus. Use the
  `ctx` you were given; do not compare it, spread it or assign to its members.
- `ctx.systems.audio` must expose its `AudioContext` as **`context`**: core calls `context.suspend()`
  when the page is hidden and `context.resume()` when the player resumes. It is optional until then.
- `dispose()` really is called: a quality change across the Low boundary re-creates every system
  (`create` → `init` → `deserialize` → `game:ready` again).

## `ctx`

| member | what |
|---|---|
| `game` | pause, teleport, quality, saves, screens (below) |
| `canvas`, `uiRoot` | `#game`, `#ui` (`pointer-events: none`; set `auto` on your own elements) |
| `renderer`, `scene`, `camera` | three objects; reconfigured by core only |
| `events`, `scheduler`, `config`, `time`, `input`, `stream`, `assets`, `storage`, `i18n`, `rng`, `gfx`, `env`, `debug` | below |
| `world` | WorldData, `docs/systems/world.md` |
| `systems` | id → system instance |
| `t` | `ctx.i18n.t`, callable on its own |
| `flags` | `{ test, dev, mobile, touch }`; `dev` = served from localhost |

### `ctx.game`

- `pause(reason) → release()` — reasons `'menu' 'map' 'photo' 'blur' 'hidden' 'loading'`, others
  throw. Reference-counted; `release` may be called twice. `isPausedFor(reason) → boolean`.
- `teleport(x, z, heading = 0, y?) → Promise` — S9. Pauses, streams, emits `game:teleport`, resumes.
  `y` is the height to stand at, in the payload as given: pass `anchor.y` along with an anchor, or
  one on a bridge ends in the street below. Default: the ground height.
  If a second teleport starts meanwhile, only the last one emits.
- `cameraOwner`, `setCameraOwner(id)` — default `'debugcam'`. Owners write position, quaternion
  and `fov`; core updates the projection.
- `setSubject(fn)` — `() => ({ x, z, heading, y? })`: where the player is. Whoever controls the player
  sets it (`freedrive`, later `player`); it becomes the start position of the next session and of
  a re-initialisation. `subject()` reads it (default: the debug camera).
- `start → { x, z, heading, y? }` — the start place, valid from `init` on. Spawn there on `game:ready`.
  `y` is there when the place is an anchor (its deck, or the ground) and when it comes from a subject
  that gave one (save, re-initialisation); it is absent for `at=x,z`, a landmark, and a world without
  `spawn.default`. Stand at `y` when it is given.
- `phase` — `'loading' | 'title' | 'play' | 'failed'`. The harness has no title.
- `progress(value 0…1, labelKey)` — loading display; `labelKey` is an i18n key.
- `setQuality(tier) → Promise` — use this, not `ctx.config`. Remembers the choice and ends
  auto-tiering. Crossing Low runs `reinit()`; other changes only emit `quality:change`, on which the systems of the world build anew. Core's own
  choice (`{ auto: true }`) never stops a running game: see "Changes of tier in play". The tier in effect afterwards may be a lower
  one (`ctx.config.allowed`); when that is the present one nothing is built again. An unknown tier rejects and changes nothing.
- `offer` — a tier that would run better but needs a loading pause, or null; event `quality:offer { tier }`. `offerQuality(tier | null)` sets it,
  `takeOffer() → Promise` changes to it now (the page "Lower quality now" of the pause menu). `takeTurn()`, `addTurn(fn) → boolean` (core): the frames of a light change, see there.
- `reinit() → Promise` — dispose and create all systems, state kept through save parts.
- `buildSave()`, `applySave(save)`, `loadSave() → save | null`, `autosave() → boolean`.
- `play()` — leaves the title; call inside a click or key handler. `hideCard()` wipes the poster,
  `showCard()` brings it back. `covered` — while true the scene is not drawn.
- `autoQuality()` — gives the choice of the tier back to core.
- `resumeInterrupted()` — releases the pauses of `core:interrupted`; call it from the click.
- `toggleFullscreen() → Promise<boolean>`, `focusCanvas()`.
- `shell` — core's screens until `ui` exists:
  - **`shell.line(id) → { set(text), remove() }`**: a line of text at the top left of the game, for
    a readout; hidden under the title and while a menu or overlay is open. `const speed = ctx.game.shell.line('freedrive'); speed.set('83 km/h');`
  - **`shell.page(id, { title, rows, under? }) → { refresh(), remove() }`**: a page of the pause menu, with an entry of its own. `title` is an i18n
    key, `rows()` is asked each time the page opens, and again on `game:ready` when all systems were built anew under the open page (quality across Low, a lost
    context): in `rows()` every system of the manifest is there, and it is never called inside `shell.page`. A row is `{ type, key, note?, id?, … }`, driven by tap, mouse, keys and gamepad alike:
    `action` (`run`, `close`), `choice` and `list` (`options() → [{ value, key | text }]`, `get`, `set`, a list also `close`), `toggle` (`get`, `set`),
    `range` (`min max step big? get set format`), `link` (`page`: id of a page that then stands below this one; give that page `under`, and it has no entry of its own). Labels and targets keep to docs/PHONE.md §2. Remove it in `dispose`.
  - `shell.rows() → { quality, goal, counter, language, saver }`: core's own rows (`goal` is null but on a phone), to put into such a page. `shell.busy(key) → release()`: a line at the bottom while something works.
  - Core's pages are "Controls" (`core.controls`: steering scheme and sensitivity, control size, pedals on the left, camera sensitivity, invert) and "Picture"
    (`core.picture`: Smooth or Sharp, quality, frame-rate counter, battery saver, readout, and a link to "Advanced", id `advanced`: every knob, automatic or a level); "Device report" opens `showDeviceReport()`.
  - `shell.release()`: call in `ui.init`. The pages registered with `shell.page` go with it; `ui` must offer the same settings. The title, pause and resume screens and their input
    handling are gone from then on. `ui` must then, itself: show the title menu when
    `game.phase === 'title'` (push the `'menu'` context) and call `game.play()` + `hideCard()`;
    open its pause menu on the `pause` action and on `input:lock { locked: false, expected: false }`;
    show "click to resume" on `core:interrupted`. Play and Resume must run inside a browser event:
    for clicks that is natural, for keys use `input:key` (see `ctx.input`), not `pressed('confirm')`
    in `frame`, or some browsers refuse the pointer and the sound. The poster's progress strip and the error cards
    stay with core.

### `ctx.events`

`on(type, fn) → off`, `once(type, fn) → off`, `emit(type, payload)`. Synchronous, in
subscription order; a handler that throws is recorded and does not stop the others.
`turns(type, payload, accept?(owner)) → (() => void)[]` (core): the same event in pieces, one function for every handler, to be called in turn.

Events emitted by core: `game:ready {}`, `game:progress { value, label }`, `game:pause { reason }`,
`game:resume {}`, `game:teleport { x, y, z, heading }`, `quality:change { quality, prev }`,
`i18n:change {}`, `gfx:resize { w, h, pixelRatio }`, `input:context { context, prev }`,
`input:lock { locked, expected }`, `input:device { device }`, `input:key { code }`, `tile:enter { tile }`,
`quad:lod { tile, q, lod, prevLod }`, `tile:exit { tile }`, `ui:notify { text, kind: 'warning' }`
(unreadable save part), and core's own `core:play {}` (Play was chosen),
`core:interrupted { reason: 'blur' | 'hidden' }`, `config:change { key, value, prev }`.

### `ctx.time`

`{ now, dt, realNow, realDt, frame, scale, paused, alpha, clock, day }` as in DESIGN 4.3. Only
`scale` (anyone), `clock` and `day` (environment) are written outside core.

### `ctx.scheduler`

`add(generatorFn, { priority = 3, label, tile, q, after = 0 }) → Promise`. Priorities: 0 colliders;
1 LOD0 visuals, and the LOD1 of a tile within the LOD0 radius; 2 other LOD1 visuals, and of a quadrant's work what can come late (decals); 3 background; 4 only nice to have: never while the world waits.
**Order.** The *world* (tile jobs, and jobs of priority 0 and 1) goes by rank, in metres: the distance of the tile or quadrant from the player, up to 35 % less
ahead and more behind at speed. Colliders count 60 m nearer. Of a whole tile half the distance counts, so it comes before its first quadrant, which is hidden
without it (S5). While he moves, what lies behind him and is farther than 120 m counts 300 m more, so that it comes after all that lies ahead; it stays queued and is finished later. Priority 2 with `q`: 150 m farther; `after`: that many metres farther (give it to second versions). Jobs of no tile: priority 0 before all, 1 at 60 m. What is begun counts
40 m nearer. The stream ranks anew every 10 m (`focus(x, z, vx, vz)`). The *background* (all others) goes by priority, one better for every 20 s of waiting, and among equals the
system that has had the least time is next; it gets 20 % of the time while something within a rank of 350 m waits, 50 % while only farther work does, so that sounds and the far field
always arrive. Without a focus (tests that set none) the priority decides, then who came first. Do not rely on the order of two jobs: await one in the other.
Resolves with the return value, or `undefined` when cancelled; when the job throws, the
error is recorded under the first part of `label` and the promise rejects (ignoring it is fine).
A plain function counts as a one-slice job. Never poll for an async result inside a job.
A job with `tile` is cancelled when the tile leaves. A job with `tile` and `q` is also cancelled **whenever
that quadrant changes LOD**, right after the `quad:lod` handlers have run, so a quadrant that goes
0 → 1 → 0 between two yields never completes two builds. Hence: give `q` only to work on that
quadrant's LOD0, never to a part of the tile's LOD1. Cancelling runs `gen.return()`: dispose partial
results in `finally`. A job that has not started yet is dropped without running anything.
Also: `quadJobs(tile, q) → jobs` and `cancel(jobs)` (how the stream does it), `pending`, `tileJobs(filter?) → count`, `flush()` (tests), `drain(promise, budgetMs?) → Promise`
(core: awaits a promise while running jobs where no frame loop does), `waiting(radius)`: seconds the oldest tile job within so many metres has waited, without those he has passed and those of a quadrant with priority 2 (decals), `begun(tile, q?)`: has any job of it run, `nearest`: lowest rank of
the world's work, Infinity without any. **Budget** (`jobBudget`): a share of time and not of frames, or a slow phone never finishes the map: 25 % of the usual frame and at most 16 ms while
something within a rank of 150 m waits, 16 % and 10 ms within 350 m, else 10 % and 8 ms; never less than 4. While `'loading'` is held 28 ms a frame, and only every tenth frame is drawn: the picture stands still.

### `ctx.config`

`quality`, `knobs` (the current row of `TIER_KNOBS`), `renderScale`,
`built` (the tier the world was built for: another one than `quality` after a change in play), `get(key, fallback)`, `set(key, value)` (persisted; keys `'<id>.<key>'`), `allowed(tier) → tier`: what would be in effect if this tier were
asked for, after the crash guard and the test drawings.

| knob | low | medium | high | ultra |
|---|---|---|---|---|
| `lod0Radius`, `lod1Radius` (m) | 150, 500 | 300, 900 | 350, 1100 | 500, 1500 |
| `terrainStep1`, `terrainStepFar` (m) | 25, 125 | 10, 50 | 10, 25 | 10, 25 |
| `maxPixelRatio`, `maxPixels` | 1.5, 0.9 M | 1.25, 1.5 M | 1.5, 2.3 M | 2, 4.2 M |
| `sceneTarget`, `samples` | false, 0 | true, 0 | true, 0 | true, 4 |
| `shadowMapSize`, `shadowDistance` (m) | 0, 0 | 1024, 160 | 1024, 260 | 1536, 320 (260 on a phone) |
| `spotLights`, `pointLights` | 0, 0 | 2, 2 | 4, 4 | 4, 4 |

The LOD0 terrain step is no knob: it is the 5 m grid (`world.gridStep`) on every tier. Both steps
divide the 500 m tile.

Core settings keys: `core.quality`, `core.language`, `core.sensitivity` (1), `core.invertY` (false), `touch.scheme` (`'buttons'` | `'stick'`),
`touch.steer` (1; 0.5…2), `touch.size` (1; 0, 1, 2), `touch.left` (false), `frame.cap30` (false), `hint.landscape` (true once shown), `gfx.goal`, `gfx.counter`, `gfx.knob.<id>` (next but one section), `core.qualityFell` (true while `core.quality` is what the crash
guard made of the player's choice).

Auto-tiering looks at 5 s windows of play: mean frame above 28 ms steps down, below 17.6 ms at
full render scale steps up (never to ultra), at most three windows. That is the rule of computers; phones: next section. Dynamic render scale looks at
2 s windows: above 19.5 ms −0.1, two calm windows +0.1, with a doubling wait after a failed step up.

### Phones: tier, pixels, report

`flags.mobile` outside tests sets `config.phone` (`docs/PHONE.md` §1). Files: `src/core/tierguard.js`, `src/core/gfx/{probe,pace,knobs,wiring,hitches,counter,report}.js`.

- **Start.** `strongPhone`: a pixel ratio of 3 and six logical cores → `high`, else `low`. WebKit on iOS answers 2 cores on every device; there the
  screen decides: an iPhone at least 390 CSS px wide with ratio 3, but not 414 (models before 2020) → `high`.
- **Pixels.** On a phone `config.knobs` has `maxPixelRatio` 3, so `maxPixels` rules: low 0.9 M, medium 1.5 M, high 2.3 M, ultra 2.8 M with `samples` 0
  and the streaming rings and `shadowDistance` of `high` (memory, triangles of the shadow pass). `gfx.setShadow` ends no cascade beyond `shadowDistance`.
  430 × 932 at `high`: ratio 2.40.
- **Pace** (`gfx.pace`): see "Pace: the ladder and the knobs" below. `pacer.ceiling` is the highest tier it may ask for: from the crash guard at the start, and lowered
  when a tier is not allowed or did not hold.
- **Device ceiling.** Before a tier above Low is used, `gfx.probe` draws a few pixels into the formats of the chain and looks at them
  (`{ half, halfTwo, blend, depth, compare, samples }`). A wrong pixel: Low, or no multisampling and `high`. `host.targets` tells whether all passed.
- **Crash guard.** `marginal.tierguard` in the storage holds the tier on probation, from its choice until 10 s of play; it goes when the page is hidden or left.
  Found at boot: one tier lower, a line says so, and core does not choose the failed tier for 7 days (`marginal.tierfailed`). A tier the player had chosen is lowered
  in the settings too, at boot and after a lost context, so the menu shows what is in effect. The player's choice in the menu lifts all that, also the same tier again.
- **Something missing** (a limit of `probe.js`, or WebAssembly): boot ends with a card that names it.
- **Device report.** `ctx.game.deviceReport() → string[]`, `'Name: value'` in the language of the game; `ctx.game.showDeviceReport()` shows them as a page over the
  pause menu, with a Close button; it goes by itself on `game:resume`. While it is open it counts callbacks for a second and asks for a WebGPU adapter; it is
  written anew when the phone is turned. It tells the median frame rate and the worst hundredth of the last 3,600 frames, hitches a minute with their three commonest labels, script time a frame, the level of every knob, and
  what the pace keeper did, in the order of time, with the reason and the frame time that led to it: the jump at the start and the changes of tier (first two, last three), and the last three rows of steps, each row counted. Frames of a second and more are counted by themselves, with the longest, beside minute 1, minute 10 and the time played.
  Limits of memory per tier: `PHONE_BUDGETS` in `src/core/config.js`.
  `config.reason`: `'fixed' | 'player' | 'start' | 'held' | 'raised' | 'lowered' | 'device' | 'crash'`.
- With `flags.test` or an explicit `quality` in the address none of this changes tier, pixels or scale.

### Pace: the ladder and the knobs

Files: `src/core/gfx/{pace,knobs,wiring,hitches,counter}.js`. On a phone, in play, `Pace` gives every frame time to `Pacer`, puts its scale and levels into effect and
keeps the book of hitches. Computers keep the older rule of `main.js` (scale and tier); there the knobs move only by hand.

**The ladder** of a tier, first to go first. *Smooth* (setting `gfx.goal`, the default): render scale 0.95 and 0.90; the knobs in the order of the table; the scale in steps of 0.05 to
the floor of the tier (`phoneScaleFloor`: Low and Medium 0.65, High 0.80; 0.65 on a tier the player chose); the tier below. *Sharp*: the knobs first, then the scale. Ultra
has no knobs in its ladder: it is more pixels and little else, and is left before anything is shed for it.

| # | step | what goes | tiers | reads a pixel | triangles | calls | share |
|---|---|---|---|---|---|---|---|
| | `scale:0.95`, `scale:0.90` | 10 %, 19 % of the pixels | all | | | | 8 %, 8 % |
| 1 | `shadow.soft:1` | beyond the first cascade one comparison instead of four (on Medium the tier has that already) | H U | 3 | – | – | 3 % |
| 2 | `sky.detail:1` | the finest layer of the clouds | H U | 5 | – | – | 2 % |
| 3 | `flora.taps:1` | plants read one comparison of the shadow | H U | 3 | – | – | 2 % |
| 4 | `vehicles.near:1` | fine cars to 14 m instead of 27 | H U | – | 11 k | 1 | 1 % |
| 5 | `traffic.bodies:1` | 60 % of the cars with real physics, to 70 % of the distance; script, not drawing: its calls are that script counted in calls | L M H U | – | – | 8 | 0.5 % |
| 6 | `traffic.parked:1` | 55 % of the parked cars, to 75 % of the distance | L M H U | – | 60 k | 12 | 2 % |
| 7 | `shadow.far:1` | two cascades to 160 m instead of three to 260 | M H U | – | 30 k | 12 | 3 % |
| 8 | `combat.blood:1` | no pools and prints under the hurt (as with the setting "reduced"); registered by `combat` | L M H U | – | 2 k | 3 | 0.5 % |
| 9 | `post.ao:1` | no shade in corners | M H U | 25 | – | 2 | 10 % |
| 10 | `flora.near:1` | plants are meshes to 56 m (Medium 44, Low 38), then pictures | L M H U | – | 25 k | – | 2 % |
| 11 | `characters.fine:1` | no weave on cloth and skin; `characters` | H U | 1 | – | – | 0.5 % |
| 12 | `vehicles.shadow:1` | cars cast to 30 m | M H U | – | 20 k | 8 | 1 % |
| 13 | `flora.fine:1` | no relief and gloss on leaves | H U | 1 | – | – | 0.5 % |
| 14 | `vehicles.rich:1` | no second sky under the lacquer | H U | 1 | – | – | 0.5 % |
| 15 | `vehicles.light:1` | the light of head lamps on the road to 55 % of the distance; `player` | L M H U | 1 | 1.5 k | – | 1 % |
| 16 | `streets.reach:1` | street furniture to 70 % of the distance; `streets` | M H U | – | 12 k | 3 | 1.5 % |
| 17 | `landmarks.detail:1` | full models of landmarks to 110 m; `landmarks` | L M H U | – | 9 k | – | 0.6 % |
| 18 | `flora.grass:1` | no blades of grass; `flora` | M H U | – | 25 k | 2 | 1.5 % |
| 19 | `shadow.size:1` | cascades of 768² texels | M H U | – | – | – | 1 % |
| 20 | `vehicles.cube:1` | the paint mirrors the made-up street, not the real one | H U | – | 60 k | 15 | 3 % |
| 21 | `vehicles.hero:1` | your car is the `near` model | H U | – | 27 k | – | 1.5 % |
| 22 | `characters.near:1` | people in full detail: 60 % of the distance and number; `characters` | M H U | – | 45 k | 10 | 2 % |
| 23 | `traffic.cars:1` | 65 % of the driving cars | L M H U | – | 40 k | 8 | 1 % |
| 24 | `police.units:1` | fewer units and officers; script counted in calls; `police` | L M H U | – | 15 k | 8 | 0.5 % |
| 25 | `peds.people:1` | fewer people on the pavements; `peds` | L M H U | – | 20 k | 6 | 1 % |
| 26 | `activities.cast:1` | happenings with three people and a vehicle at most; `activities` | L M H U | – | 8 k | 3 | 0.4 % |
| 27 | `world.far:1` | tiles (houses, trees and streets of the outer ring) come from 75 % of the distance; those that stand stay | L M H U | – | 40 k | 6 | 1 % |
| 28 | `world.near:1` | LOD0 comes from 72 % of the distance, never less than 200 m; what stands stays | M H U | – | 25 k | 4 | 1 % |
| 29 | `post.bloom:1` | no glow round lights | M H U | 2 | – | 2 | 1 % |
| 30 | `shadow.soft:2` | one comparison everywhere | M H U | 3 | – | – | 2 % |
| 31 | `sky.detail:2` | the second one, too | M H U | 1 | – | – | 0.5 % |
| 32 | `world.far:2` | … from 55 %, never less than 350 m: less work far away on a slow processor | L M H U | – | 30 k | 5 | 1 % |
| 33 | `streets.reach:2` | … to 45 % | M H U | – | 8 k | 3 | 1 % |
| 34 | `landmarks.detail:2` | … to 45 m | L M H U | – | 7 k | – | 0.5 % |
| 35 | `traffic.parked:2` | 30 %, to 60 % | L M H U | – | 30 k | 8 | 1 % |
| 36 | `peds.people:2` | … fewer still | L M H U | – | 15 k | 4 | 1 % |
| 37 | `activities.cast:2` | … none at all | L M H U | – | 12 k | 4 | 0.4 % |
| 38 | `characters.near:2` | … 36 % | M H U | – | 20 k | 5 | 1 % |
| 39 | `vehicles.near:2` | … to 8 m | M H U | – | 11 k | 1 | 1 % |
| 40 | `shadow.far:2` | two to 90 m | M H U | – | 10 k | 4 | 1 % |
| 41 | `world.near:2` | … to 50 % | M H U | – | 70 k | 4 | 2 % |
| 42 | `post.smaa:1` | edges are not smoothed | M H U | 11 (M 4) | – | 2 (M 0) | 5 % |
| | `scale:0.85`, `scale:0.80` … | 28 %, 36 % of the pixels | all | | | | 8 %, 9 % |

Tiers: those where the step is one (L M H U; those of Ultra are open to the player only). Reads count where the step acts, on High; triangles and calls are those of a busy view. **`share` is the part of the time of a frame on High
that the step is estimated to save. Nobody has measured it**: there is no GPU here, and the phone has no timer for one. It only decides how far the quick start jumps; whether a rung holds is always measured.

- **Judgement.** Windows of 2 s; the mean of the frames without hitches, and only when both halves of the window agree. Hitches are left out only while they are rare: at most 5 % of the frames of the window (or two). With more of them the
  game is slow, and the plain mean counts. Smooth: long above 18 ms, calm below 17.1. Sharp: 25 and 20. No window whose mean with everything in it is above the goal gives a step back or raises the tier. Two long windows: one step a
  window; more than 1.35 times too long: windows of 1 s.
- **Frames over 250 ms** are loading when they come alone: no window's mean has them. Four or more in a window, for 2 s and longer than all its other frames together, are the pace of the game (`SWAMP`): the second time in a row
  the tier goes down at once, or, where it may not, every step that is left. Frames of a second and more are freezes and do not count towards the four.
- **Quick start.** For 3 s after Play, and after a tier the player chose or one that is tried again: windows of 1 s, and a jump over as many steps as the estimates ask for.
- **The tier** goes down at the end of the ladder (High above 18 ms, Medium only above 28; Sharp 28 and 34), or at once when High would have to shrink to under 55 % of itself (`BARE`): whole Medium looks better than bare High.
  In the quick start scale and knobs go first, down to those 55 %, and two more windows must confirm it, about 4 s after Play: the first seconds are uploads. Later four windows. Knobs shed on the way stay shed; the scale is full again.
- **Changes of tier in play** never stop the game. *Medium ↔ High ↔ Ultra* are **light** (`config.applyQuality(tier, { light: true })`): pixels, passes, shadows, clouds, cars, people and
  sounds change; the world stays as it was built (`config.built`) and `terrain`, `buildings`, `streets`, `flora`, `landmarks` and `ocean` are not told (they do not get `quality:change`: the list is `BUILDERS` in `config.js`, and a unit test fails when a system under
  `src/world` that listens is not on it). `config.quality` is the new tier at once; the others are told **one system a frame** (`game.takeTurn`, before the frame is drawn), about a dozen frames. No pass rests meanwhile: `post` makes the programs of all tiers above Low while the game loads. Measured at 4×: the longest
  frame of the change has 117 ms of script where it had 247 to 376. A handler of `quality:change` must therefore not count on another system having heard it, too. `config.knobs` is then a mixture (`lightKnobs`):
  light counts and terrain steps are those of `built`, rings and shadows reach no farther than either tier, and `keep0`, `keep1` say to where tiles that stand may stay. Given up until the next start: the
  plainer shaders of façades and ground, which only a rebuild brings. *Across Low* every system is made anew, 5 to 20 s on a slow phone. The pacer only **wishes** for it (`pacer.wish`, a row with `later` in its log), once, and goes on with the steps of its tier. The wish is stored for the next start and
  offered in the pause menu (`game.offer`; page `quality-now` through `ui.addPage`, which says that everything is loaded again, with one row "Change now"). It goes, and the loss with it, when the tier has run for 30 s in a row at no more than nine tenths of the frame time at which it is given up, with whatever steps
  it has taken (`KEPT`): one heavy place costs nobody his tier at the next start; what is stored then is the rung that holds.
  Only a game that **crawls**, under 12 frames a second in every second for ten seconds (`Crawl`), is brought to Low while he plays, and only as the last resort: the first 15 s after Play and after a teleport do not count, nor 3 s after a pause or after whatever was done against it. A crawling High or Ultra first gets
  the light change to Medium; a crawling Medium gives up every step that is left (on a phone); Low comes when it still crawls ten seconds after the last of these. The same holds on computers, where the rule of `main.js` makes the wish.
  So Low is left or reached by itself once a session at most: a phone that could do more climbs at its next start. The player's own choice in the menu is always carried out whole and at once.
- **A lost tier** is tried once more. After 120 s with room and nothing shed the scale goes to that which draws the pixels of the tier above (`TIER_PIXELS`; Medium 1.24) for one second. Does that hold the goal, the tier comes back, measured
  as at the start; else, or when it is lost a second time, it is left alone (`pacer.losses`).
- **Up again.** After four calm windows the last step comes back; one that makes a long window within four windows is taken again at once, within 40 s counts as failed, too, and doubles the wait (64 windows at most). Failed twice:
  it stays down for the session (`pacer.left`). With nothing shed for 8 calm windows: the tier above.
- **Our own script.** It counts in whole beats of the display: 18 ms of script make a frame of 33 ms, however fast the GPU is. When that explains more than 60 % of the time by which frames are too long, only steps with four calls or more go
  (three a window when frames are far too long), not the scale. When they are used up and frames stay above 28 ms (Sharp 34) for four windows, the tier goes down: it has fewer cars and people and shorter rings. If that saved less than a
  tenth of the script, it does not go down again for it. Script is the time from `gfx.beginFrame` to `Pace.frame`: simulation, streaming, jobs and the calls to WebGL; not the browser's own work.
- **30 Hz of the system** (low power mode). On the title nothing is drawn: a steady 33 ms there is the display's own beat, and the cap is known. In play the scale goes to 0.65 for one second; frames that stay at 33 ms mean a cap
  (`pacer.capped`), and nothing is shed. Steady means: three quarters of the frames last 33 ms, next to none are shorter or last 50 ms. Under a cap, and with the battery saver, half of a frame's time is judged and the tier does not go up.
- **Memory.** A rung that held for four windows is stored (`marginal.pace`: tier, goal, steps, `lost`, `losses: { tier, n, t, all }`) and used at the next start, for three days; `config.reason` is then `'held'`. Three days after a tier was **lost**
  (`losses.t`, which later sessions leave as it is) everything is measured afresh, however often one plays. The memory belongs to one build: `buildOf()`, which is `data-build` of `<html>` if the page has it, which the package tool writes (`docs/systems/publish.md`), else the lines where the core stands in `src/app.js` and, where the browser tells it, the size of that file; another build is
  measured afresh from the first frame. A build that moves no line above the core is not told apart in a sandboxed frame. Another map (`manifest.build`), which is known only at Play, forgets what was lost: the tier then climbs after 16 s. Served from the sources there is no build to tell apart.
- **Hitches** (`gfx.pace.hitches`: `list`, `count`, `commonest(n)`). A single frame of more than 40 ms and 2.4 times the median of the last 31. Its label is that of the longest slice of the scheduler when that explains a third of
  it, else `shaders` (more programs than before), `uploads` (more textures or geometries), `script` (our own code outside jobs), or `other` (browser, system, driver). They shed nothing while they are rare.
- **Hand.** Setting `gfx.knob.<id>` (a level) keeps a knob where it is; the ladder does without it. `gfx.counter`: the frame-rate counter at the top of the view, the median of a second.

**`ctx.gfx.knobs`**, for systems:

```js
const remove = ctx.gfx.knobs.register({
  id: 'ocean.waves', system: 'ocean', label: 'ocean.knobs.waves',      // an i18n key of yours
  levels: ['knobs.level.full', 'knobs.level.less'],                     // finest first; core has all near off on full less least soft hard
  start: { medium: 1, high: 0, ultra: 0 },                              // the level a tier has by itself; a tier not named has no such knob
  saves: [null, { reads: 0, triangles: 90000, calls: 0, share: 0.02 }], // each level over the one before it; `calls` may be tier → number
  apply(level, tier) { … },                                             // now, without a rebuild, harmless when repeated
});                                                                     // also: ready(), raise, hold, release(tier); see knobs.js
```

Register in `init`, remove in `dispose`. An id of the table takes the wired one over; a new id goes to the end of the ladder until `ORDER` in `knobs.js` names it, and `tests/unit/core.ladder.test.mjs` fails until it does. `apply` runs on `game:ready`, after `quality:change`, and when the level changes.
Also: `list(tier?)`, `level(id)`, `hand(id)`, `setHand(id, level | null)`, `choices(id)`, `steps(tier?)`.

The renderer's own share: `node tests/perf/gfx.frame.mjs [--tier high] [--places town,avenue] [--list] [--heap] [--check]` counts what a parked frame gives WebGL, by name, and with `--check` fails when a program is looked up, more than 200 uniform calls are made, the block of the frame lies otherwise than WebGL
says, or a material has a value of its own under a shared name; `node tests/perf/gfx.start.mjs [--throttle 4]` lists every long frame of the first twenty seconds with the programs made and the pictures sent in it (processor time, not time by the clock: it must be repeated on a quiet machine before a frame over the limit is believed).
`node tests/perf/gfx.garbage.mjs [--tier high]` names who makes the garbage of a frame.
At full speed (25 December, evening) no frame of the first twenty seconds on High takes over 50 ms of processor (p50 15, p95 21, max 36 after the first second); on Low in the afternoon p95 7, max 17. No program is made after Play. **Slowed four times the limit of 120 ms is missed**: three frames in the best run of the
afternoon (184, 258 and 127 ms, at 1.8, 2.3 and 13 s), 13 in its repetition, 6 in the evening (122 to 206 ms) with the main thread waiting for a processor 70 % of the time: figures built by `characters.near`, simulation and drawing together.

**The session of `tests/perf`, slowed four times** (`session.mjs --short --trace`, a tenth of the owner's session: walk, lap, walk, motorway, back; evening of 25 December, processor time; K3 from `stream.drive.mjs`, K4 from `growth.mjs`):

| | wanted | High, keeper off / on | Medium, off / on | Low, off / on | |
|---|---|---|---|---|---|
| K1 script a frame, median, ms | 6 | 59 / 40 | 61 / 55 | 33 / 53 | missed |
| K1 95th percentile, ms | 10 | 100 / 85 | 147 / 156 | 72 / 181 | missed |
| K1 frames over 50 ms after 5 s | 0 | 69 / 30 % | 65 / 57 % | 20 / 58 % | missed |
| K2 most fixed steps in a frame | 3 | 3 / 3 | 3 / 3 | 3 / 3 | met |
| K3 the map is there | | see below | not measured | not measured | town in part, motorway missed |
| K4 nothing grows | | @K4@ | not measured | not measured | @K4V@ |
| K5 growth of the heap a frame, kB | 50 | 1118 / 894 | 1001 / 806 | 562 / 636 | missed |
| K6 Play to control, s | 3 | 1.8 / 4.0 | 2.9 / 2.3 | 1.0 / 1.6 | met but for one run of six |

The machine was shared: the main thread waited 6 to 27 % of its time in the runs of High, about half in both of Medium and 30 and 68 % in those of Low, which spoils their caches, too. So do not compare the tiers or the keeper by the columns; Low with the keeper is no slower than without. The keeper kept the tier in all three.
- **K1.** Drawing (the scene, its shadows and the post chain, without the driver's work) is 17 of 63 ms on the lap on High. The rest is simulation, three steps in nearly every frame, and jobs: no saving in the renderer alone can reach 6 ms.
- **K3, High.** Town at 50 km/h: every tile was whole when the player came within 150 m (0 of 6 late) and none was missing within 120 m, but the oldest open job ahead of him was 16 s old and jobs over 2 s old waited in 20 % of the frames. Motorway at 120 km/h: 11 of 16 tiles were not whole within 250 m, and work was open within
  120 m for 93 % of the time; none was missing altogether.
- **K5.** The test's own part is small (5 to 8 kB a frame by the engine's allocation samples). While he drives, the game itself makes 1.6 MB a frame on High, 1.6 on Medium and 0.9 on Low: far houses (`buildings/far.js`), figures being built (`characters/mesh`), the radio's instruments, cars, traffic and people; three.js, with all of drawing, 30, 27 and less. Parked, a frame on High makes 38 kB.

Unit: `core.frameblock`, `core.still`, `core.newcomers`.

`node tests/perf/pace.mjs` drives three minutes on a slowed processor with the keeper on and lists what it did and every frame over 250 ms; `tests/e2e/core.pace.mjs` is one minute of it.

Tests: `phoneperf.pace`, `phoneperf.ladder`, `phoneperf.steady` (unit: simulated GPUs, hitches, caps; steady patterns, script, memory); `phoneperf.pages.mjs` (the pages, counter and report by touch); `phoneperf.knobs.mjs` (every step on the real map and back). On a small view the report leaves out
what never changes on a phone until it fits one screenshot, and names what is missing; `deviceReport()` has every line.

`wiring.js` holds the knobs of systems that register none, through what they have: `gfx.setShadow` (core trims what `environment` asks for: `trimmedShadow`), `post.toggle`, the command `flora.lod`, the uniforms `uDetail`, `uFloraTaps`, `uFloraFine`,
the tables `VEHICLE_KNOBS` and, of traffic, `KNOBS` or on a phone `PHONE_KNOBS`, which are read every frame, and the rings of the stream. Before systems are built again the tables hold their own numbers (`Knobs.release`), because buffers are sized by them.
Not wired, though it can change in play: `shader` 3 → 2 of buildings (3 to 5 reads a pixel on façades). It is compiled beside the game, but only a change of tier reaches it; it needs a public setter, and belongs near the top of the ladder.
Named in the systems' documents but **not** wired, since they are fixed when the system is built: `kit`, `REACH` and `near.balconies` of buildings; `rich`, `stones`, `rings`, `relief`, `decals`, `near1024` of terrain; `close`, `grass`, `cover`, `leafy`,
`casters`, `dress` of flora; `clouds`, `captureEvery`, `cloudShade` of environment; the occlusion's directions and steps; the grid of the ocean; everything of streets.

### `ctx.input`

- `axis(name)`, `down(name)`, `pressed(name)`, `released(name)`, `look { dx, dy }`, `context`,
  `base`, `device`, `pointerLocked`, `glyph(action)`; actions and bindings: DESIGN 4.5 and
  `src/core/input/bindings.js`. Unknown names throw, and so do `pressed` and `released` of an axis.
- **Keys that need a user gesture** (pointer lock, sound, fullscreen from a menu entry): event
  `input:key { code }` is emitted inside the browser's keydown event, after the usual filters (no
  repeats, no modifiers, no form fields). `does(code, action) → boolean` tells what the key means in
  the current context; `consume(code)` after acting on it, so that `pressed` does not report it again:
  `ctx.events.on('input:key', ({ code }) => { if (menuOpen && ctx.input.does(code, 'confirm')) { ctx.input.consume(code); play(); } })`.
  Gamepad and touch input arrive through `pressed` as usual.
- `setBase('foot' | 'vehicle')`, `push('menu' | 'map' | 'phone' | 'photo' | 'dialog') → pop`
  (pops may come in any order), `releaseAll()`.
- `requestLock() → Promise<boolean>` (inside a click handler, never throws), `releaseLock()` (an
  unlock you ask for: `expected: true`).
- `setPrompt('interact' | 'enterExit', active, { icon?: 'road' | 'car', label?: i18nKey }?)` — tell core that a prompt is on screen; on foot the
  touch button appears only then (`interact` in a vehicle too). The third argument dresses the button while the prompt lasts.
- `offer(action, on)` — `offer('map', false)` takes a touch button away while nothing answers it; the others close up. `offered(action)`.
- `setVehicleSpeed(mps)` — whoever drives a vehicle says how fast it goes, every fixed step (`driveInput` of `freedrive` does). The touch steering depends on
  it: without it the buttons steer as if parking, at any speed.
- `view` — the layout: `{ w, h, layout: 'wide' | 'tall', deck, inset: { top, right, bottom, left }, version }`, CSS px. See "Phones: view, deck, touch".
- An overlay closes on `pressed('back')` and on its own key: `map` in the map, `phone` in the
  phone, `pause` in the menu. These actions exist in those contexts.
- `photo` context (not specified in DESIGN): move, look, `jump`/`crouch` = up/down (LB/RB on a
  pad), `confirm` Enter, `back`.
- While the pointer is free and has not been refused, the first canvas click only takes the
  pointer: it is not an `attack`.
- At the wheel: `attack` (left button, B), `aim` (right button; no button of a pad is left for it) and `weaponNext` (X, D-pad right) for `combat`. A button held through the door counts for nothing until it is pressed anew.
- Touch button corner (wide layout): `--touch-pause-right` and `--touch-map-right` on `#ui` move the pause and map buttons when `ui` places its tile map there;
  the other buttons of the row follow pause. Default: map 24 px from the edge or the notch, pause 64 px further in, or in its place while there is no map button.

### Phones: view, deck, touch

`src/core/input/{layout,touch,steering}.js`; the contract is docs/PHONE.md §2 and §3.

- `#app` carries `data-layout="wide" | "tall"`, `data-touch` while the device is touch, `--deck-h` (with the inset of the home indicator; `0px` without a deck) and
  `--safe-top`, `-right`, `-bottom`, `-left`, which are `env(safe-area-inset-*)`: use these variables, tests and hosts set them. `#game` and `#ui` end above the deck.
  `#ui` is a size container: `cqw` and `cqh`, never `vw` or `vh`.
- `#deck` is the ground, `#touch` (inside `#ui`, reaching down over the deck) holds the controls: elements `[data-touch=<id>]` with the ids `throttle brake handbrake
  steerL steerR slider horn cameraNext interact enterExit pause map jump attack crouch`. `controlRects(o)` in `layout.js` is the one place that says where they are, the waiting
  stick on foot in the deck (`stick`) included; pure and tested for every size, scheme and hand on 16 screen shapes.
- **Steering** (`STEER`). `easeSteer`: a button runs the wheel to full lock in 0.25 s up to 2 m/s, and 0.013 s longer for each m/s beyond; back to the centre in 0.6
  of that. `steerCurve`: exponent 1 when parking to 1.5 at 25 m/s; from 12 to 35 m/s full lock falls to 80 %. The vehicle's own lock by speed comes after that.
- **Pedals** (`PEDAL`). They have travel, though a thumb only knows down and up: throttle 40 % at once and all after 0.8 s from standing, all at once from 7 m/s;
  brake all in 0.1 s; as reverse 45 % at once and all after 1.6 s, for parking.
- A thumb slides from one steer button or pedal to the next; one that lands beside a driving control takes the nearest (26 px in the wide layout, anywhere below the
  small buttons in the deck); the handbrake only when it is hit. Any other touch is look. On foot a floating stick comes under a thumb in
  the left 45 % of the width; with `touch.left` in the right 45 %, and jump, attack and crouch are on the left. Leaving the context, a rotation, or a
  change of size drops all fingers.
- `crouch` is a switch: one tap holds `Touch:crouch`, the next lets go, and so does a jump. It is there while `setPrompt('crouch', true, look)` says so (`player`: on foot, on the ground, in control), outlasts the finger, the map and the menu, and ends with another device or when the
  prompt goes. Wide: beside `attack`; tall: in the row of small buttons. `look.on` shows it as switched on, `look.icon` `'stand'` as what the next tap does.
- Wide layout: 55 % opacity after 3 s without a finger. Tall: the hint about the wider view, once, at the bottom of the view above the deck, the first time
  there is a deck: from the start or after turning the phone.
- Narrowest supported view: 360 px upright.

### `ctx.stream`

`active` (Map key → tile), `focus`, `setFocus(x, z)`, `setFocus(null)`, `pinned`,
`quadRect(tile, q) → { x0, z0, x1, z1 }`, `tileAt(x, z) → tile | null`, `playable`, `ready`,
`settle() → Promise`, `hold(label) → release()`, `holds → string[]`.
`tile = { ix, iz, key, x0, z0, x1, z1, data, alive, qlod }`.

- **`ready`**: no tile pending, no tile job queued, no hold. **`settle()`** waits for it, then runs
  `physics.sync()`.
- **`hold('<id>.<what>')`** keeps `ready` false and `settle()` (so also a teleport, a re-initialisation and
  every test) waiting for work that is no tile job, such as far-field files. The scheduler goes on
  meanwhile. Release in a `finally`; releasing twice is harmless. A hold taken in `init` must not wait for
  `game:ready`, which comes after `settle()` in tests and re-initialisations. `holds` lists the labels in
  force: look there when `settle()` never ends. A re-initialisation drops all holds.
  `const release = ctx.stream.hold('terrain.far'); loadFar().catch(report).finally(release);`
- **`playable`**, the weaker gate of first play, does not wait for holds. Every tile job of the tiles that
  hold LOD0 quadrants is done, their LOD1 included, and the colliders are in place. It stays true until
  the focus is pinned to another place; unpinning keeps it.
- **How far tiles come from** (`reach`: `near`, `far`, m; `Reach` in `stream.js`). On foot and in slow traffic: the radii of the tier. From 61 to 90 km/h they shrink to 200 and 700 m, and the
  circles lie up to two seconds of driving ahead (quadrants within 120 m come from every side). When a job within 300 m that he has not passed, decals aside, has waited for more than 2 s they shrink step by step, to 130 and 500 m
  after one second, and grow back while nothing near waits longer than 0.7 s. While the game waits for the surroundings: 130 and 500 m at once. **Tiles that are there stay** until the full radius of the tier plus 40 m, and what was begun is finished, so
  no job of a tile runs twice in a pass. What lies ahead waits for its turn, however far; what he has passed comes last, and what nobody had begun with is taken off the list. Given up: fine detail beyond 200 m, and houses beyond 700, on a motorway. Not in manual mode (tests). `node tests/perf/stream.virtual.mjs` drives the real stream and scheduler on a virtual clock and tells how late tiles are, without a browser and without noise (the same numbers every time; one tile more or less can change them a lot, so compare several values of `--cost`): use it when you change any of this. The pace keeper can draw the circles in, too (`trim`, set by `world.near`, `world.far`): fewer come, none goes.
- **The oldest-job rule** (K3) counts work within 300 m of the player that he has not passed, without decals (jobs of a quadrant with priority 2), which wait for all others by design. **Two seconds are not reached on High at 4×**: one quadrant is about 0.5 s of work there, jobs get 15 to 20 % of the time, so it alone
  takes about three. Share of a drive in which the oldest was over 2 s old, `stream.virtual.mjs`, mean of costs 0.8, 0.9, 1 and 1.1: Medium 38 % in town, 29 % on the A5; High 41 and 30 %. With jobs at half the cost 6, 4, 22 and 7 %. What he sees is better than that: something missing within 120 m in 0 % of the time in town, 5 % on the A5. The price: what he passed half done is finished only when he stops, so the queue is then empty after 15 s (Medium in town) to a minute (High), not after three. A tile is held in the loader's cache (`world.retainTile`) from the moment it is asked for: with 24 tiles in play the cache used to
  throw a new one away before it was in play, and a tile without data has no surface classes (grass in the middle of its roads).
- `game.teleport` waits for `playable` and not for `ready` (in manual mode for `settle()` as before): the rest comes while he plays.
- **LOD0 waits for LOD1 (S5).** The tile mask has one bit per tile, so an LOD0 quadrant may be shown only
  when the LOD1 of its whole tile is in the scene. Queue the LOD1 of such a tile with priority 1. In
  `tile:enter` every quadrant is still at LOD1; tell by the distance, as `debugworld` does:
  `rectDistance(focus.x, focus.z, tile.x0, tile.z0, tile.x1, tile.z1) <= ctx.config.knobs.lod0Radius ? 1 : 2`.

Public exports of `src/world/stream.js`, pure functions:

- `quadRect(tile, q, out?) → { x0, z0, x1, z1 }` — quadrant 0 NW, 1 NE, 2 SW, 3 SE; `tile` needs only
  `x0, z0, x1, z1`.
- `rectDistance(x, z, x0, z0, x1, z1) → metres` — from a point to a rectangle, 0 inside.
- `tilesWithin(world, x, z, radius, out?, cell?) → [{ ix, iz, dist }]` — in-bounds tiles whose rectangle is
  within `radius`, nearest first, then by `iz`, `ix`. `out` is refilled; `cell(ix, iz)` may supply the entries.

Within one update all exits come first, then tiles enter nearest first, each followed by its
`quad:lod` events. `quad:lod` to 0 may follow `tile:enter` at once. After `tile:enter` of a tile
with data core queues `core.surfaceGrid` (priority 0). Active tiles are retained in the loader's
cache. A tile file that fails three times is recorded as an error and delivered EMPTY.
`physics` contributes `ensureAround(x, z, r)` and `sync()`; both are optional.

### `ctx.assets`, `ctx.storage`, `ctx.i18n`, `ctx.rng`

- `assets.url(path)`, `json(path)`, `bytes(path)`, `bitmap(path)`. Paths are relative to the
  repository root, except that `terrain/…`, `tiles/…` and `far/…` (as the data manifest writes
  them) resolve against the data root, so
  `ctx.assets.bitmap(ctx.world.manifest.terrain.overview.file)` works. `dataRoot` reads it.
- `storage.available`, `get(key)`, `has(key)` (something is there, also when `get` cannot read it and says undefined), `set(key, value) → persisted?`, `remove(key)`. Values are JSON;
  the `marginal.` prefix is optional. `watch(fn) → off`: `fn(full key, value, persisted?)` after every `set`, whoever called it; the value is the caller's object, not a copy.
  `gameplay/save.js` follows the saves with it, to copy them to the player's store on the hosting page (`docs/systems/save.md`).
- `i18n.register(id, { en, pt })` (nested objects become dotted keys), `t(key, vars)`,
  `number(value, digits)`, `lang`, `setLanguage(lang)`, `has(key)`, `missing()`. `missing()` also
  lists keys that were asked for and never registered (`'?:…'`).
- `rng.stream(...keys) → { next(), range(a, b), int(a, b), chance(p), pick(list), weighted(weights),
  gauss(mean, dev), shuffle(list) }`, `rng.value(...keys)` in [0, 1), `rng.hash(...keys)`; keys are
  integers or strings. Pure functions in `src/core/hash.js`. A value depends only on seed and keys.

### `ctx.gfx`

- `litMaterial(params)` — Lambert on Low; Standard otherwise; Physical when a parameter needs it
  (`clearcoat`, `transmission`, `sheen`, `ior`, …).
- `extendMaterial(material, ext) → material` — DESIGN 4.4. Extensions apply in key order. A key may
  be used once per material. `roughnessFactor` and `metalnessFactor` can be changed in
  `fragmentColor` inside `#ifdef STANDARD`. Each `replace` target must still be present, so include
  the chunk again in your code if another extension may need it. The depth variant is in
  `material.userData.depthMaterial`; `vertexTransform` must then not use normals.
- `cloneMaterial(m)`, `registerMaterial(m) → m` (wetness: darker and glossier, more on flat faces).
- `uniforms` — the list of DESIGN 4.4, plus `uKeyDir` (unit, towards the sun or the moon) and `uKeyColor` (`env.key`
  colour × intensity), written once a frame before the render. `glsl.fogPars` declares the uniforms `glsl.fog` needs;
  `glsl.farPlane` is the last statement of a vertex shader:

```js
new ShaderMaterial({
  uniforms: { uFogColor: u.uFogColor, uFogDensity: u.uFogDensity, uCamPos: u.uCamPos },   // u = ctx.gfx.uniforms
  fragmentShader: `${glsl.fogPars} varying vec3 worldPos; void main() { vec3 color = vec3(1.0);
    ${glsl.fog} gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`, …
```

- Every material with three's `fog_vertex` chunk (all built-in and `extendMaterial` ones) moves vertices that lie within 2 cm of the camera's
  plane (clip w ≈ 0) to w = 0.02: software rasterisers lose the varyings of such triangles, which showed as flat, dark
  ground when the camera stood on a tile border.
- `applyTier` sets bias, normal bias and radius of the sun's shadow only without an `environment` system.
- **Fog.** Core rewrites three's fog chunks once at boot: fog is mixed before tone mapping, in
  linear light, by true distance — the same formula as `glsl.fog` on every tier. Leave
  `ShaderMaterial.fog` false and use `glsl.fog`.
- `lights.sun`, `lights.hemi`, `lights.pool`; `lights.request({ kind: 'spot' | 'point', priority })
  → { lit, set({ position, direction, color, intensity, distance, angle }), release() }`. Vectors and
  colours are copied. Intensity in candela, `angle` = half cone.
- **What all programs share** is in one uniform block, sent once for each camera of a frame (`src/core/gfx/frameblock.js`, `gfx.block`): the matrices of the camera, fog, haze and cloud shade, exposure, the
  sun, the hemisphere light, the lamps of the pool and the cascades, and of `uniforms` all that is no texture. **You need not do anything**: declare and use the names as uniforms, as before. `shareFrame` takes the
  declarations out of every source (GLSL 3.00) before WebGL sees it, and three, which finds no uniform of that name, sets none. So **a name of `FIELDS` means the same in every shader**: `uTime`, `uNight`, `fogColor`, `viewMatrix`, `sunLights` … are the values of the
  frame, whatever a material has under that name; call a value of your own differently. A material that does not is named in a console error at its first draw (`sharednames.js`). A new value that every program needs goes into `FIELDS` and `_fill`. The values are read when a camera is used (`block.use`), the last time before the scene is drawn: one written later counts in the next frame.
  Arrays that only your materials have are still sent for every material (three keeps no copy of arrays): keep them few, or put them into a texture.
  Measured with `gfx.frame.mjs` (a parked frame in town, draw calls muted, processor time of the main thread), before and now: High 297 and 92 uniform calls, 8.75 and 0 programs looked up, 7.5 and 2.3 ms, 111 and 38 kB of garbage, none of it from uploads any more; Medium 271 and
  84 calls; Low 84 and 49 calls, 1.5 and 1.1 ms. On a drive slowed four times `setProgram` is 1.3 % of the script time, where it was 27 %, and drawing takes 17 to 25 % less.
- `still(root) → wake()`: nothing below this object moves; the matrix walk of every frame stops there. What is added below later, at any depth, is seen by itself in the next frame; after moving something below by hand call `wake()`. The scene and what lies
  directly in it work out their matrices only when moved: before, all matrices of all objects were multiplied anew in every frame. Set `matrixAutoUpdate = false` on what never moves, too.
  **A matrix written by hand** (`matrixAutoUpdate = false` and `object.matrix.…`) is seen by itself only on what lies directly in the scene. Further down set `object.matrixWorldNeedsUpdate = true` after writing it, and after putting such an object below another parent: stock three gets there without, because it
  multiplies everything in every frame. `updateMatrix()` sets the mark itself. What has its matrix worked out (the default) may be written, moved and hung anywhere without a thought.
- **Casters** need no depth material: plain, instanced, skinned and batched ones each get a shared one (`casters.js`). An object with an `onBeforeShadow` of its own calls `super`'s, or sets `customDepthMaterial` itself; else three looks its program up anew in every frame. They are compiled with the side and the pictures that three gives them before a draw, which are part of a program's key. The same holds
  for one material on objects of two kinds (a mesh and a batch): make two. `node tests/perf/gfx.frame.mjs` names what is looked up; the number must be 0.
- **Behind the loading screen** (`compile`): the programs of everything in the scene, hidden or not, and of its casters are compiled at once, in the driver's own time, then everything is drawn once into 16 × 16 pixels, because a program is
  finished, and a buffer or picture sent, only by a draw (not in tests). So put into the scene in `init` what the first minutes may show, if only hidden.
  **In the middle of play** `compile(root = null)` compiles only what has no program yet, below `root` or in the whole scene, and draws nothing: hide the new things, await it, show them. The post chain has the programs of all tiers from the start; a system whose shaders differ from tier to tier
  (the ground, the paving, the houses, the lights of the landmarks) has new ones made during a change of tier, in the driver's own time: seven from High to Medium, five back (`tests/e2e/core.tiers.mjs play`), no depth program among them and none asked for in the middle of a frame. (The first drawing after it still took 1 to 2 s in software: the first question put to WebGL about a program waits until the browser's own
  drawing process has worked off everything before it. What a phone's makes of it has not been measured.)
- **What comes later** (`newcomers.js`, not in tests): a mesh that is added with a material nobody has drawn is looked at once. If it needs a new program, that is made in the driver's own time, and the mesh, whose `layers` are empty until then, appears when it is ready, usually after a few
  frames. A material of a known kind costs no wait. For 45 frames after `quality:change` the whole scene is looked at, so that a new material on a mesh that is there already waits in the same way. Not caught: a geometry or material that is set at another time after the mesh was added; its first draw makes the program in the middle of the frame.
- `setRenderPipeline(fn | null)`, `sceneRT` (null on Low; a new object after a change of samples:
  re-read it on `gfx:resize` and `quality:change`), `renderScene()`.
- `requestSceneRender({ camera, target, label, face, before, after })` — from `preRender`, every
  frame it is needed.
- `captureEnvironment(object3D, { stepped = false })` — for the environment system: renders its sky (linear output,
  around the origin) into `uEnvMap` and, except on Low, refreshes `scene.environment`. `stepped`: one cube face a frame,
  then the prefilter, into a second pair of targets; `uEnvMap.value` and `scene.environment` change in the frame in which the
  new picture is complete. So share the uniform OBJECT `uniforms.uEnvMap`, never keep its value. An unstepped capture
  ends one under way. On Low the cube has 8 bits with the sRGB curve, not half floats: light above 1 is cut off, and a test that reads it needs a `Uint8Array`.
- Flat varyings take the FIRST corner of a triangle where `WEBGL_provoking_vertex` exists (Metal is slow otherwise): give all three corners the same value.
  `phoneperf.compat.mjs`, part `corner`, checks it.
- **Uniform vectors.** WebGL 2 promises a fragment shader 224 of them and a phone may have no more; a program above that does not compile and its
  surface is missing. Every program of the game stays at or below **200** in either shader. `phoneperf.compat.mjs`, part `uniforms` (`PHONEPERF_PART=uniforms`),
  counts them from the sources WebGL was given, on every tier, by day, by night and in rain and with all that the scene holds compiled, prints the table
  and fails above the limit with the names of the largest uniforms; part `draws` holds the same limit. The counter is `tests/lib/uniforms.mjs`: it counts what is
  declared after the preprocessor, used or not, and never too little. Tables go into 16-bit floats, two to a number (`packHalves` in `terrain/looks.js`),
  or into a texture; a uniform that a tier does not use stands inside an `#ifdef`. A plain lit material takes 3 rows on low and 7 above
  before a system adds its own (19, 53 and 66 until the values of the frame went into the shared block, which has a limit of its own: 1.3 of 16 kB). Fragment + vertex vectors on 25 December, the largest variant of each. Not listed: the captured sky (45 + 11), `landmarks` (28 + 12) and
  other small programs.
  A program without a name is called after the mesh it is on or its nearest named parent; `(shadow)` marks the one that draws the mesh into the shadow maps:

  | program | low | medium | high | ultra |
  |---|---|---|---|---|
  | `terrain.lod0` | 75 + 79 | 79 + 79 | 79 + 79 | 79 + 79 |
  | `terrain.lod0.holes` | 75 + 79 | 79 + 79 | 79 + 79 | 79 + 79 |
  | `terrain.look.vertex` | 63 + 12 | 67 + 12 | 67 + 12 | 67 + 12 |
  | `buildings.near.wall` | 37 + 12 | 41 + 12 | 41 + 12 | 41 + 12 |
  | `buildings.mid.wall` | 37 + 12 | 41 + 12 | 41 + 12 | 41 + 12 |
  | `vehicles.body` | 4 + 12 | 23 + 12 | 23 + 12 | 23 + 12 |
  | `vehicles.solid` |  | 23 + 12 | 23 + 12 | 23 + 12 |
  | `streets.lamp.near` | 6 + 11 | 11 + 12 | 11 + 12 | 11 + 12 |
  | `streets.busShelter.glass` | 6 + 11 | 11 + 12 | 11 + 12 | 11 + 12 |
  | `terrain.look.lawn` |  | 63 + 11 | 63 + 11 | 63 + 11 |
  | `terrain.far` | 6 + 12 | 10 + 13 | 10 + 13 | 10 + 13 |
  | `streets.solid` | 6 + 12 | 11 + 12 | 11 + 12 | 11 + 12 |
  | `streets.panel` | 6 + 12 | 11 + 12 | 11 + 12 | 11 + 12 |
  | `streets.mid` | 6 + 12 | 11 + 12 | 11 + 12 | 11 + 12 |
  | `streets.gutter` |  | 11 + 13 | 11 + 13 | 11 + 13 |
  | `flora.plants` | 5 + 71 | 9 + 72 | 9 + 72 | 9 + 72 |
  | `terrain.backdrop` | 4 + 11 | 9 + 12 | 9 + 12 | 9 + 12 |
  | `ocean.basins` | 4 + 12 | 8 + 12 | 8 + 12 | 8 + 12 |
  | `buildings.near.solid` | 4 + 12 | 8 + 12 | 8 + 12 | 8 + 12 |
  | `buildings.mid.solid` | 4 + 12 | 8 + 12 | 8 + 12 | 8 + 12 |
  | `flora.near.umbrellaPine0` | 4 + 11 | 9 + 12 | 9 + 12 | 9 + 12 |
  | `flora.cover` | 4 + 27 | 8 + 28 | 8 + 28 | 8 + 28 |
  | `characters.mid` | 4 + 12 | 8 + 12 | 8 + 12 | 8 + 12 |
  | `characters.near` | 5 + 20 | 9 + 20 | 9 + 20 | 9 + 20 |
  | `terrain.decals` | 3 + 12 | 8 + 12 | 8 + 12 | 8 + 12 |
  | `buildings.near.bars` | 3 + 12 | 7 + 12 | 7 + 12 | 7 + 12 |
  | `traffic.train` | 3 + 11 | 7 + 12 | 7 + 12 | 7 + 12 |
  | `flora.grass` |  | 8 + 23 | 8 + 23 | 8 + 23 |
  | `buildings.kit.shutter` |  |  | 7 + 12 |  |
  | `buildings.kit.roller` |  |  |  | 7 + 12 |
  | `buildings.kit.surround` | 3 + 11 | 7 + 12 |  |  |
  | `ocean.sea` | 21 + 29 | 21 + 29 | 21 + 29 | 21 + 29 |
  | `flora.blobs` | 3 + 95 |  |  |  |
  | `flora.leafy.umbrellaPine0 (shadow)` |  | 1 + 55 | 1 + 55 | 1 + 55 |
  | `flora.casters (shadow)` |  | 1 + 95 | 1 + 95 | 1 + 95 |
- `tileMask.set('terrain' | 'buildings' | 'flora', ix, iz, on)`, `get(channel, ix, iz) → boolean` (false
  outside the world), `texture`. Unknown channels throw.
- `stats() → { calls, triangles, programs, textures, geometries, gpuMB, canvasMB, extensions }` of the last drawn frame; `calls`
  and `triangles` are `{ shadow, main, post, aux }`. `__game.stats()` adds `bodies` and `ms`. It walks the
  scene: for tests and the overlay, not for every frame. Stage `aux` = `requestSceneRender` and
  `captureEnvironment`, draws that belong to no other stage. `canvasMB` is an estimate for the canvas, not in `gpuMB`;
  `extensions` is `{ multiDraw, clipControl, colorBufferFloat, … }`, each boolean; limits are in `gfx.capabilities.limits`.
- **`fovFor(verticalDegrees) → degrees`**: the vertical angle for the present view: as given from an aspect of 1.5 up; below, the one that keeps the width of a
  16:9 picture, at most 80°. Every camera owner passes its angle through it, and again on `gfx:resize`. `lost`: the context is away.
- `track(label, bytes)`, `untrack(label)`, `layers`, `width`, `height`, `pixelRatio`,
  `reversedDepth`.
- `scene.background` is core's sky colour. An environment system with a sky dome sets
  `ctx.scene.background = null`; core then leaves it alone.

`ctx.env` has the fields of DESIGN 4.4 and starts as a clear midday. Core reads it every frame.
While `ctx.systems.environment` does not exist, the hemisphere light and core's own gradient sky
(`uEnvMap`, `scene.environment`) take the brightness of `skyColor` with a twentieth of its colour, so that
shadows are neutral. With an environment system the hemisphere light has `env.skyColor` itself, and the
captured sky is the system's.

### `ctx.debug`

`errors` (`{ id, where, message, stack, count }`), `error(id, error, where)`,
`register('<id>.<name>', fn)`, `host`, and `cam`: `follow(object3D | null, { distance, height,
pitch })`, `following`, `place(x, z, heading)`, `set({ x, y, z, yaw, pitch })`, `pose`.
`follow` also takes `motion: () => { speed, turn }` (m/s, negative backwards; rad/s, + right): the camera then draws back up to 28 % and opens 7° with speed (6 to 38 m/s), looks
into the bend (at most 0.34 rad), and rises to show the ground behind a vehicle that reverses. A look-drag holds for 2 s, then it swings back. In a view higher than wide it stands closer.
The chase camera stays 0.45 m in front of buildings, decks and terrain (one `physics.raycast` a frame) and goes back out
slowly; poles, trees, walls and fences do not stop it. Free flight: move, look, Shift × 6, Space up, C down; foot context. Chase mode: look orbits, and
`lookBack` works in the vehicle context.

## Persistence

`{ v: 1, t, systems: { [id]: { v, … } } }`. A part needs an integer `v`. `deserialize` migrates old
versions and throws on one it does not know; the part is then skipped with one `ui:notify`. Core's
own part is the start position `{ v, x, z, heading, y? }`. Core autosaves on page hide until a system `save` exists. The
harness never reads or writes saves or settings.

## Life of the page

- Hidden, `pagehide`, blur: pause, release of all input, autosave; `core:interrupted`; it goes on only by the player's tap.
- `webglcontextlost`: pause, save, a card that cannot be tapped. `webglcontextrestored`: `gfx.contextRestored()`, `game.reinit()`, then "Tap to continue".
  Three seconds of a visible page without a context: the reload card (it goes again if the context comes later). A loss while loading gives the reload card at once.
  `__game.restoring` is the promise of the rebuild. For systems: make every GPU object in `init` and free it in `dispose`; nothing else is needed.
- Wake lock while playing, released on pause; refusal is silent.
- `FrameCap` (`src/core/loop.js`): on touch Low draws at most 60 frames a second, with `frame.cap30` every tier 30. Automatic quality rests under the saver.

## Pages and parameters

Boot scripts: `src/boot/importmap.js`, then `src/boot/start.js` (`data-mode="game" | "harness"`),
which imports `src/main.js`. Parameters work on localhost only:

| parameter | page | meaning |
|---|---|---|
| `world` | both | `data`, `fixture`; default: `data/` if it exists, else the fixture |
| `quality` | both | tier; also fixes pixel ratio 1 and stops auto-tiering |
| `seed`, `lang` | both | world seed, a number (0 counts; default 20260); `en`, `pt` |
| `ground` | both | `1`/`0`: the plain debug ground; default on only when no system is loaded |
| `test=1` | both | no animation loop, scheduler only in `settle()`/`flush()`, no blur or hidden pause |
| `sys` | harness | comma-separated system ids, nothing else is imported |
| `at` | harness | `x,z`, `x,z,heading`, an anchor id or a landmark id |
| `time`, `weather` | harness | hours; weather kind |

`node tools/serve.mjs [--port 8080] [--hosted]` serves the repository. It answers 204 for a missing
`data/manifest.json` so that the check for real data logs no error.

## `window.__game`

`ready`, `ctx`, `step(n = 1, dt = 1/60)`, `render()` (runs `preRender(0)` first), `settle()`,
`teleport(x, z, heading, y?)`, `view({ x, y, z, yaw, pitch })` (makes `debugcam` the owner; `view(null)`
gives the camera back), `setTime(h)`, `setWeather(kind)`, `setQuality(tier)`, `stats()`, `errors`,
`host`, `cmd`. After `view` call `settle()`, `step(1)`, `render()`.

`setTime` and `setWeather` write `ctx.time.clock` / `ctx.env` and call
`ctx.systems.environment.setTime(h)` / `.setWeather(kind)` when they exist.

`stats().calls` and `.triangles` have a fourth entry `aux`: requested scene renders and captures.
`gpuMB` counts tracked targets and geometry of the scene, not small textures.

`host.fullscreen` is `document.fullscreenEnabled` at Play, not a real request (Play must not force
fullscreen); `toggleFullscreen()` replaces it with the outcome.

The overlay (Backquote or F3) shows all of this. On localhost it opens by itself on an error.

## E2E library

`tests/e2e/lib/browser.mjs`: `run(options, async (session) => …)` launches, checks and always closes;
`launch(options)` leaves closing to you. Options: `task` (`'<id>.<topic>'`, required), `sys`, `at`,
`time`, `weather`, `quality` (low), `viewport` (640 × 360), `page` (`'harness'` | `'index'`), `world`
(fixture), `lang` (en), `test` (true), `touch`, `hosted`, `params`, `init` (runs in the page before any
script), `files` (repository path → JavaScript served instead), `manifest` (system ids that `index.html`
starts instead of the real manifest; default null: the real one, whatever the task is called; `[]`:
none, for tests of core by itself), `wait` (true).

Session: `page` (Playwright), `frame` (the game's frame), `game` (`step render settle teleport view
setTime setWeather setQuality stats errors host cmd(name, …args) eval(fn, arg)`, all async),
`shot(name)` → `tests/out/<id>/<name>.png`, `problems`, `origin`, `close()` (throws on any page
error, console error or `__game.errors` entry), `abort()` (closes without checking).

`lib/phone.mjs`: `PHONES.{iphone,android,pro,browser}.{tall,wide}` (`pro` is the owner's 430 × 932, `browser` 390 × 664 and 750 × 342), `runPhone(phone, options, fn)`,
`launchPhone`. The session has also `touch` and `rotate(phone)`. `touch`: `down(place) → { move(place, steps), by(dx, dy, steps), up() }`, `tap(place)`,
`drag(from, to, steps)`, `reach(selector)` (scrolls a list by finger; `tap` does it by itself), `cancel()`; real touches of the browser, any number at once; a place is
`[x, y]` or a selector. The insets are the variables `--safe-*`.
`lib/thumbs.mjs`: `new Thumbs(session)` drives the free-drive vehicle with two thumbs: `hold(ids)`, `state()`, `route(from, to)`,
`follow(points, { speed, seconds, metres, each }) → { worst, mean, metres, seconds, presses, top, done }`, `stop()`.

`lib/recorder.mjs`: `recorderSource(id, extra)` — a system that logs hooks and events to
`window.__log`; inject it with `files`. Run tests with `node tests/e2e/run.mjs [prefix…]`.

## Known limits

- The light pool keeps the size of the tier it was built for until the next boot or `reinit()`:
  medium ↔ high ↔ ultra changes the shadow map and targets but not the number of pool lights,
  because light counts are compiled into every lit shader.
- Teleports in play show the frozen last view while loading; there is no fade.
- `glyph()` returns text only.
- The test of the hosted page (`core.hosted-sim`) ignores exactly one console error: Chromium's
  "Blocked pointer lock…", which it logs whenever a sandboxed frame asks for the pointer. The game has
  to ask, because other hosts allow it.
- Gamepad input gives no user activation: audio and pointer lock wait for a click or key.
- No frame rate has been measured on a real GPU. Auto-tiering and render scale are tested as logic.
