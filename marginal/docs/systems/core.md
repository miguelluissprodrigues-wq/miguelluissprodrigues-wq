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
  auto-tiering. Crossing Low runs `reinit()`; other changes only emit `quality:change`. The tier in effect afterwards may be a lower
  one (`ctx.config.allowed`); when that is the present one nothing is built again. An unknown tier rejects and changes nothing.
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
  - **`shell.page(id, { title, rows }) → { refresh(), remove() }`**: a page of the pause menu, with an entry of its own. `title` is an i18n
    key, `rows()` is asked each time the page opens, and again on `game:ready` when all systems were built anew under the open page (quality across Low, a lost
    context): in `rows()` every system of the manifest is there, and it is never called inside `shell.page`. A row is `{ type, key, note?, id?, … }`, driven by tap, mouse, keys and gamepad alike:
    `action` (`run`, `close`), `choice` and `list` (`options() → [{ value, key | text }]`, `get`, `set`, a list also `close`), `toggle` (`get`, `set`),
    `range` (`min max step big? get set format`). Labels and targets keep to docs/PHONE.md §2. Remove it in `dispose`.
  - `shell.rows() → { quality, language, saver }`: core's own rows, to put into such a page. `shell.busy(key) → release()`: a line at the bottom while something works.
  - Core's pages are "Controls" (`core.controls`: steering scheme and sensitivity, control size, pedals on the left, camera sensitivity, invert) and "Picture"
    (`core.picture`: quality, battery saver, readout); "Device report" opens `showDeviceReport()`.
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

`add(generatorFn, { priority = 3, label, tile, q }) → Promise`. Priorities: 0 colliders;
1 LOD0 visuals, and the LOD1 of a tile within the LOD0 radius; 2 other LOD1 visuals; 3 background. Lower
first, then first come. Resolves with the return value, or `undefined` when cancelled; when the job throws, the
error is recorded under the first part of `label` and the promise rejects (ignoring it is fine).
A plain function counts as a one-slice job. Never poll for an async result inside a job.
A job with `tile` is cancelled when the tile leaves. A job with `tile` and `q` is also cancelled **whenever
that quadrant changes LOD**, right after the `quad:lod` handlers have run, so a quadrant that goes
0 → 1 → 0 between two yields never completes two builds. Hence: give `q` only to work on that
quadrant's LOD0, never to a part of the tile's LOD1. Cancelling runs `gen.return()`: dispose partial
results in `finally`. A job that has not started yet is dropped without running anything.
Also: `quadJobs(tile, q) → jobs` and `cancel(jobs)` (how the stream does it), `pending`, `tileJobs(filter?) → count`, `flush()` (tests), `drain(promise, budgetMs?) → Promise`
(core: awaits a promise while running jobs where no frame loop does). Budget 4 ms per frame, 12 ms
while `'loading'` is held.

### `ctx.config`

`quality`, `knobs` (the current row of `TIER_KNOBS`), `renderScale`,
`get(key, fallback)`, `set(key, value)` (persisted; keys `'<id>.<key>'`), `allowed(tier) → tier`: what would be in effect if this tier were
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
`touch.steer` (1; 0.5…2), `touch.size` (1; 0, 1, 2), `touch.left` (false), `frame.cap30` (false), `hint.landscape` (true once shown), `core.qualityFell` (true while `core.quality` is what the crash
guard made of the player's choice).

Auto-tiering looks at 5 s windows of play: mean frame above 28 ms steps down, below 17.6 ms at
full render scale steps up (never to ultra), at most three windows. That is the rule of computers; phones: next section. Dynamic render scale looks at
2 s windows: above 19.5 ms −0.1, two calm windows +0.1, with a doubling wait after a failed step up.

### Phones: tier, pixels, report

`flags.mobile` outside tests sets `config.phone` (`docs/PHONE.md` §1). Files: `src/core/tierguard.js`, `src/core/gfx/{probe,pace,report}.js`.

- **Start.** `strongPhone`: a pixel ratio of 3 and six logical cores → `high`, else `low`. WebKit on iOS answers 2 cores on every device; there the
  screen decides: an iPhone at least 390 CSS px wide with ratio 3, but not 414 (models before 2020) → `high`.
- **Pixels.** On a phone `config.knobs` has `maxPixelRatio` 3, so `maxPixels` rules: low 0.9 M, medium 1.5 M, high 2.3 M, ultra 2.8 M with `samples` 0
  and the streaming rings and `shadowDistance` of `high` (memory, triangles of the shadow pass). `gfx.setShadow` ends no cascade beyond `shadowDistance`.
  430 × 932 at `high`: ratio 2.40.
- **Pace** (`gfx.pace`, logic in `Pacer`, unit-tested against simulated GPUs). Windows of 2 s; frames over 250 ms and the first seconds after a pause or a
  change of tier do not count. Two windows above 19.5 ms: the scale goes down 0.05 a window; calm windows below 17.6 ms bring it back, with a doubling wait after a
  failed step. Floors (`phoneScaleFloor`): low and medium 0.65, high 0.8 (1.47 Mpx), ultra 0.85 (2.02 Mpx); a tier the player chose: 0.65. At the floor and still slow
  (high 21 ms, ultra 19.5, medium 28): one tier down, not back up in this session. Eight calm windows at full scale: one tier up, to ultra at most.
  A steady 33 ms: the scale goes down to 0.65 to see; when 33 ms stay it is a cap of the system (`pacer.capped`), the scale comes back, the tier stays.
  Steady means: three quarters of the frames of a window last 33 ms, next to none are shorter or last 50 ms (which only a 60 Hz display shows). It takes two
  windows in a row to change that judgement, so hitches of loading do not end the search. Under a cap, a mean above 37 ms in two windows, or 50 ms frames in three,
  count as slow. `pacer.ceiling` is the highest tier the pacer may ask for: from the crash guard at the start, and lowered when a tier is not allowed or did not hold.
- **Device ceiling.** Before a tier above Low is used, `gfx.probe` draws a few pixels into the formats of the chain and looks at them
  (`{ half, halfTwo, blend, depth, compare, samples }`). A wrong pixel: Low, or no multisampling and `high`. `host.targets` tells whether all passed.
- **Crash guard.** `marginal.tierguard` in the storage holds the tier on probation, from its choice until 10 s of play; it goes when the page is hidden or left.
  Found at boot: one tier lower, a line says so, and core does not choose the failed tier for 7 days (`marginal.tierfailed`). A tier the player had chosen is lowered
  in the settings too, at boot and after a lost context, so the menu shows what is in effect. The player's choice in the menu lifts all that, also the same tier again.
- **Something missing** (a limit of `probe.js`, or WebAssembly): boot ends with a card that names it.
- **Device report.** `ctx.game.deviceReport() → string[]`, `'Name: value'` in the language of the game; `ctx.game.showDeviceReport()` shows them as a page over the
  pause menu, with a Close button; it goes by itself on `game:resume`. While it is open it counts callbacks for a second and asks for a WebGPU adapter; it is
  written anew when the phone is turned. Frames of a second and more are counted by themselves, with the longest, beside minute 1, minute 10 and the time played.
  Limits of memory per tier: `PHONE_BUDGETS` in `src/core/config.js`.
  `config.reason`: `'fixed' | 'player' | 'start' | 'raised' | 'lowered' | 'device' | 'crash'`.
- With `flags.test` or an explicit `quality` in the address none of this changes tier, pixels or scale.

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
- Touch button corner (wide layout): `--touch-pause-right` and `--touch-map-right` on `#ui` move the pause and map buttons when `ui` places its tile map there;
  the other buttons of the row follow pause. Default: map 24 px from the edge or the notch, pause 64 px further in, or in its place while there is no map button.

### Phones: view, deck, touch

`src/core/input/{layout,touch,steering}.js`; the contract is docs/PHONE.md §2 and §3.

- `#app` carries `data-layout="wide" | "tall"`, `data-touch` while the device is touch, `--deck-h` (with the inset of the home indicator; `0px` without a deck) and
  `--safe-top`, `-right`, `-bottom`, `-left`, which are `env(safe-area-inset-*)`: use these variables, tests and hosts set them. `#game` and `#ui` end above the deck.
  `#ui` is a size container: `cqw` and `cqh`, never `vw` or `vh`.
- `#deck` is the ground, `#touch` (inside `#ui`, reaching down over the deck) holds the controls: elements `[data-touch=<id>]` with the ids `throttle brake handbrake
  steerL steerR slider horn cameraNext interact enterExit pause map jump attack`. `controlRects(o)` in `layout.js` is the one place that says where they are, the waiting
  stick on foot in the deck (`stick`) included; pure and tested for every size, scheme and hand on 16 screen shapes.
- **Steering** (`STEER`). `easeSteer`: a button runs the wheel to full lock in 0.25 s up to 2 m/s, and 0.013 s longer for each m/s beyond; back to the centre in 0.6
  of that. `steerCurve`: exponent 1 when parking to 1.5 at 25 m/s; from 12 to 35 m/s full lock falls to 80 %. The vehicle's own lock by speed comes after that.
- **Pedals** (`PEDAL`). They have travel, though a thumb only knows down and up: throttle 40 % at once and all after 0.8 s from standing, all at once from 7 m/s;
  brake all in 0.1 s; as reverse 45 % at once and all after 1.6 s, for parking.
- A thumb slides from one steer button or pedal to the next; one that lands beside a driving control takes the nearest (26 px in the wide layout, anywhere below the
  small buttons in the deck); the handbrake only when it is hit. Any other touch is look. On foot a floating stick comes under a thumb in
  the left 45 % of the width; with `touch.left` in the right 45 %, and jump and attack are on the left. Leaving the context, a rotation, or a
  change of size drops all fingers.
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
- `storage.available`, `get(key)`, `set(key, value) → persisted?`, `remove(key)`. Values are JSON;
  the `marginal.` prefix is optional.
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
