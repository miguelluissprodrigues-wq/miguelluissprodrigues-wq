# MARGINAL — Costa do Sol · Architecture and build plan (v2)

This is the contract every contributor works from. Read all of it before writing code.

Companion documents:

- `docs/GAME_DESIGN.md` — story, cast, missions, activities, vehicles, and the HUD and
  screen mock-ups. Frozen before wave 2 starts.
- `docs/DATA_FORMAT.md` — the exact encoding of every record under `data/`, with one
  worked example per record. It exists before wave 0; the loader, the fixture world and
  the pipeline all implement it. Only the integrator changes it.
- `docs/systems/<system-id>.md` — written by each task for its own system: public API,
  events, debug commands, tier knobs.
- `docs/SYSTEMS.md` — integrator-owned index of the files above, plus the "Hosting"
  record (section 10, wave 1).

Precedence: for something already implemented, the code plus `docs/systems/` win over
this file, and you report the discrepancy under `change_requests`. For everything else
this file wins. Only the integrator edits `DESIGN.md`, `DATA_FORMAT.md` and `SYSTEMS.md`.

## 0. Product

**MARGINAL** is an original third-person open-world driving and crime game set on a
1:1 recreation of the Cascais–Estoril coast (Portugal) built from open map data:
real streets, real building footprints, real terrain, real coastline. The title is the
coast road everyone there drives (Estrada Marginal, N6) and also the Portuguese word for
an outlaw.

Pillars, in priority order:

1. **The place is real.** Geography, street layout, street names, landmarks, light and
   atmosphere of the Costa do Sol. Someone who knows Cascais must recognise where they are.
2. **Driving feels physical.** Weight transfer, grip that depends on surface, believable
   speed, cars that react to kerbs, slopes and impacts.
3. **The town is alive.** Traffic that obeys Portuguese road rules, pedestrians, parked
   cars, sea, weather, day and night.
4. **A sandbox with consequences.** Police heat, missions, money, things to find.

Originality rules (non-negotiable):

- Everything is our own: name, logo, characters, story, vehicle designs and names, UI
  look, icons, music, sound. Do not imitate the look, HUD, fonts, icons, map style,
  mission names, characters or audio of any existing game.
- No existing game is named or referenced anywhere: code, comments, strings, docs,
  commit text, test names.
- Banned patterns: star ratings for heat; full-screen banners announcing an arrest, a
  knock-out or a mission result; a round or rounded-square radar in the bottom-left
  corner; radial weapon or radio wheels; a character-switch wheel; cheat codes;
  comic-panel loading art; lettering that resembles any game logo; parody radio hosts.
- HUD layout, result screens and the heat display are specified by the mock-ups in
  `docs/GAME_DESIGN.md` section 7 and are implemented as specified.
- Real geography and public place names are fine. Landmark labels are limited to natural
  features, beaches, forts, lighthouses, parks, neighbourhoods, streets and stations by
  locality name. Commercial and institutional buildings (casino, hotels, hospital,
  schools, clinics, shops, shopping centre, the circuit) get generic labels only
  ("Casino", "Hospital", "Autódromo") and are never a crime target, employer, villain or
  mission giver. The circuit is used only as a venue for time trials and the duel.
- No real brands, shop names, vehicle makes or models, number plates, people, logos or
  liveries of real organisations. No real radio stations, presenters, songs or jingles.
  No real operator names or liveries for trains, buses, taxis, police or ambulances:
  those liveries are generic designs of our own with generic words ("POLÍCIA",
  "AMBULÂNCIA", "TÁXI").
- Vehicles have no maker names. Vehicle ids are neutral (`hatch_a`, `suv_a`, …;
  section 6.1). Display names live only in `src/content/names.js`; each is checked
  against Portuguese and international companies, products and vehicle models before
  use. No vehicle body may combine the identifying features (grille, lamp shape,
  silhouette) of one real model.
- Plates use a format that cannot be a valid registration: `CS·0000` (two letters, a
  middle dot, four digits).
- Fictional venues are never assigned to a real building. Each is an invented structure
  the game adds on vacant public ground at an anchor chosen by the pipeline (5.7).
  Mission markers and meeting points are public spaces (squares, car parks, viewpoints,
  beaches, quays, lay-bys, gardens, the station forecourt). Missions never point at a
  real private residence or a real business and never use house numbers.
- The pipeline drops every `names` field of `places/place` and of commercial buildings
  before anything is written under `data/`: everyone who can open the page can read
  every file beside it.
- Tone: action-adventure, roughly a 12+ rating. No gore, no sexual content, no slurs,
  no real-world extremist or hateful content. Knocked-out characters fall and fade.
  Missions never present real businesses or institutions as criminal.

Language: every player-facing string exists in English and in European Portuguese
(pt-PT spelling and vocabulary); see 4.9.

Map data credit that must stay visible in the game (first-paint title card, credits
screen and pause menu):
"Map data © OpenStreetMap contributors (ODbL), via Overture Maps Foundation. Elevation:
Mapzen Terrain Tiles on AWS (EU-DEM, SRTM, GMTED, ETOPO1)."

## 1. Platform rules (hard constraints)

1. **Static site, no build step:** `index.html`, ES modules under `src/`, data under
   `data/`. Plain modern JavaScript (ES2022), no TypeScript, no bundler, no minifier, no
   transpiler. Code must be readable by the next editor.

2. **Runtime libraries** come only through an import map, and exactly two are allowed:
   `three` 0.187.0 (`three`, `three/addons/…`) and `@dimforge/rapier3d-compat` 0.21.0.
   Never copy library code into the repo and never add another runtime library. Check
   real APIs in `node_modules` (`.d.ts`, source) instead of trusting memory; three
   changes between releases.

   The import map is created by `src/boot/importmap.js`, a classic script and the only
   place where versions and CDN paths are written:

   ```js
   (function () {
     var VERSIONS = { three: '0.187.0', rapier: '0.21.0' };
     var script = document.currentScript;
     var root = new URL('../../', script.src).href;      // repo root from any page depth
     var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
     var cdn = 'https://cdn.jsdelivr.net/npm/';
     if (local) {                                          // tests only: simulate hosted mode
       var m = /[?&]cdn=([^&]+)/.exec(location.search);
       if (m) { cdn = decodeURIComponent(m[1]); local = false; }
     }
     var beside = script.getAttribute('data-cdn');         // hosted smoke only (section 10)
     if (beside) { cdn = new URL(beside, root).href; local = false; }
     var three = local ? root + 'node_modules/three/' : cdn + 'three@' + VERSIONS.three + '/';
     var rapier = local ? root + 'node_modules/@dimforge/rapier3d-compat/'
                        : cdn + '@dimforge/rapier3d-compat@' + VERSIONS.rapier + '/';
     var el = document.createElement('script');
     el.type = 'importmap';
     el.textContent = JSON.stringify({ imports: {
       'three': three + 'build/three.module.js',
       'three/addons/': three + 'examples/jsm/',
       '@dimforge/rapier3d-compat': rapier + 'dist/rapier.mjs'
     } });
     script.after(el);
     window.__MARGINAL_ROOT__ = root;
   })();
   ```

   Rules:

   1. Every HTML page has `<script src="<rel>/src/boot/importmap.js"></script>` as its
      first script. No `<script type="module">`, `<link rel="modulepreload">` or
      `import()` may appear above it; preloads are injected from JS afterwards.
   2. Unknown hosts default to the CDN. The committed `index.html` never carries a
      `data-cdn` attribute (a unit test checks this); it exists only for the hosted
      smoke of section 10.
   3. `three/webgpu` and `three/tsl` are never mapped. A unit test greps `src/` for
      those specifiers and for any import that is not relative, `three`,
      `three/addons/…` or `@dimforge/rapier3d-compat`. Of the addons, 136 files import
      `three/webgpu` or `three/tsl` (for example `objects/SkyMesh.js`,
      `objects/WaterMesh.js`) and cannot be used; `objects/Sky.js`,
      `objects/Water.js`, `lights/SunLight.js`, `postprocessing/*`, `BufferGeometryUtils`
      and `environments/RoomEnvironment.js` import only `three`.
   4. Own files are never addressed relative to the document or with a leading `/`.
      Use `ctx.assets.url(path)`, which is `new URL(path, window.__MARGINAL_ROOT__)`,
      or `new URL(rel, import.meta.url)`.
   5. Node unit tests resolve the same specifiers through package exports; no extra
      mapping.

   Library facts: Rapier's only ESM entry is `dist/rapier.mjs` (4.34 MB, wasm inlined as
   base64, no imports, no fetch). `build/three.module.js` imports `./three.core.js`
   relatively; there are no minified builds. `tools/serve.mjs` and the e2e server must
   send `.mjs` as `text/javascript` (served as `application/octet-stream` the page
   never finishes loading).

3. **WebGL2 through `THREE.WebGLRenderer` only.** No WebGPU, no TSL/node materials.

4. **No Web Workers, no AudioWorklet, no `eval`, no `new Function`.** Heavy work is
   time-sliced with `ctx.scheduler` (4.6). Audio is synthesised with native WebAudio
   nodes and precomputed `AudioBuffer`s.

5. **The game is hosted in a sandboxed frame** (opaque origin). Therefore:
   - No network access except relative fetches of our own files, with two exceptions:
     the two pinned libraries are loaded as ES modules from `cdn.jsdelivr.net`
     (including the one `.mjs` file), and `index.html` may link Google Fonts
     stylesheets (loaded without blocking, 4.10). Rapier compiles its inlined
     WebAssembly at init, so the host must allow wasm compilation; this is verified on
     the real host at the end of wave 1 before anything else depends on it (section 10).
     No external images, audio, analytics or APIs.
   - Allowed file types for our own files: `.html .js .json .css .png .jpg .webp .svg
     .mp3 .wav`. No other binaries, no archives, no `.wasm`, no `.bin`, no `.mjs` under
     `src/` or `data/`.
   - Own files are loaded only through `ctx.assets`: `url(path)`, `json(path)`,
     `bytes(path)` (ArrayBuffer), `bitmap(path)` (fetch, blob,
     `createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })`).
     No `new Image().src = …`, no `<img src>` pointing at `data/`, no three.js loaders
     for own files. Data is never read back through canvas `getImageData` or
     `gl.readPixels` (in the sandbox a plain image taints the canvas and throws).
   - `alert/confirm/prompt`, downloads, `window.open`, clipboard reads: unavailable.
     Build dialogs in the page.
   - Pointer lock, fullscreen, audio start: only from inside a click/tap/key handler,
     wrapped in try/catch with the returned promise's rejection handled, and the game
     must stay fully playable when refused (drag-to-look instead of pointer lock;
     windowed instead of fullscreen). In the sandbox `requestPointerLock()` and
     `requestFullscreen()` reject and `document.fullscreenEnabled` is false.
   - `localStorage` may be missing; merely reading `window.localStorage` can throw.
     Only `ctx.storage` (4.11) touches it.
   - Query strings exist only in local dev and tests. No player-facing feature may
     depend on a query parameter or on anything but a plain `#name` hash.

6. **Target browsers:** current Chrome, Edge, Firefox, Safari on desktop; iOS Safari and
   Android Chrome at the Low tier with touch controls.

7. **Everything procedural:** geometry, textures (canvas/shader generated), animation,
   audio (WebAudio synthesis). No downloaded art, models, sounds or fonts-as-files.

8. **Publishing.** The published file set is `index.html`, `src/` and `data/` only;
   never `node_modules`, `tests`, `tools` or `docs`. Files are published in batches of
   at most 256 files and 64 MiB. The size and file-count budgets of Appendix A.9 are
   enforced by the pipeline's `assemble` stage (data) and by a unit test (src).

## 2. Repository layout and ownership

```
marginal/
  index.html              page shell: importmap.js, inline first-paint title card, #app
  package.json            pinned deps (three, rapier); scripts serve, test, e2e
  docs/                   DESIGN.md (this), DATA_FORMAT.md, GAME_DESIGN.md, SYSTEMS.md,
                          systems/<system-id>.md
  tools/
    pipeline/             Python world-data pipeline (run with .venv/bin/python)
      overrides/          authored inputs: classes.json, roads.json, autodromo.json,
                          anchors.json, landmarks.json, buildings.json
    preview/              2D map preview renderers for data QA
    serve.mjs             static dev server (and --hosted mode, section 9)
  data/                   GENERATED world data, committed (section 5); written only by
                          the pipeline's assemble stage
  src/
    boot/importmap.js     classic script (1.2)
    main.js               boot (4.10)
    systems.registry.js   every system id of section 6 → path (core-owned)
    systems.manifest.js   ordered ids of the systems that exist (integrator-owned)
    core/                 engine core (section 4); core/input/ holds the three providers
    world/data/           three-free world-data access and geometry builders (Node-testable)
    world/…               terrain, ocean, buildings, flora, streets, landmarks
    physics/  vehicles/  characters/  player/  ai/  gameplay/  ui/  audio/  fx/  env/  gfx/
    content/              missions, dialogue, names.js, vehicle and character catalogues
    dev/                  debugcam.js, debugworld.js, freedrive.js, other debug tools
  tests/
    unit/                 node --test, no browser: <system-id>.<topic>.test.mjs
    e2e/                  Playwright scripts: <system-id>.<topic>.mjs; lib/ and run.mjs
    harness/              harness page for isolated system work
    fixtures/world/       small fixture world in the DATA_FORMAT.md encoding (wave 0)
    out/                  screenshots and logs (git-ignored): out/<system-id>/
  .cache/                 git-ignored: raw/*.parquet, dem/, stage/<stage>/ (pipeline
                          intermediates)
  .venv/                  shared Python environment (git-ignored)
```

Ownership: every task brief lists the paths you own. **Create and edit only files inside
your owned paths.** Other agents are editing the rest of the tree at the same time. If you
need a change outside your paths: work around it locally, and list it under
`change_requests` in your report. Never run git commands that change state (commit,
checkout, stash, reset, clean, add). Never delete or reformat files you do not own.
Stop only processes you started.

Shared name spaces:

- `tests/e2e/lib/`, `tests/e2e/run.mjs` and `tests/harness/` are core-owned;
  `tests/fixtures/world/` and its generator belong to the wave-0 world-data task. Test
  files are named `tests/unit/<system-id>.<topic>.test.mjs` and
  `tests/e2e/<system-id>.<topic>.mjs`; output goes to `tests/out/<system-id>/`.
  Pipeline tests use the id `pipeline`; the world-data loader (`src/world/data`, not a
  registry system) uses the id `world`.
- The system id is the mandatory prefix for debug commands (`'<id>.<name>'`), the i18n
  namespace, config keys (`'<id>.<key>'`), custom events (`'<id>:<name>'`) and
  scheduler labels. Each system adds exactly one root `THREE.Group` named `<id>` to the
  scene and puts everything it draws under it.
- Pipeline stages write only `.cache/stage/<stage>/`. A single `assemble` stage owns
  everything under `data/`, including the manifest (5.10).
- All enumerations live in `manifest.classes` (`surface, buildingKind, roofType, palette,
  style, treeSpecies, propType, barrierType, markType, deckKind, deckEnd, parkingKind,
  roadClass, control, signalKind, pathKind, zoneKind, landmarkKind, facilityKind,
  anchorKind, meetType` and the flag enumerations `edgeFlag, nodeFlag, bldFlag,
  crossingFlag, busStopFlag`, whose ids are bit indices), each entry `{ id, name, … }`.
  Game code refers to names, never to bare numbers: `world.ids.<enum>.<name>` gives the
  id and `world.classes.<enum>[id]` the entry (5.9). The table is one authored file,
  `tools/pipeline/overrides/classes.json` (the tables of `docs/DATA_FORMAT.md` 3.2),
  copied verbatim into every manifest, the fixture's included.

## 3. Conventions

- Units: metres, seconds, kilograms, radians. Speeds shown to the player in km/h.
- World axes: **+X east, +Y up, +Z south** (north is −Z). Sea level is `y = 0`.
- Projection (local tangent plane, constants stored in `data/manifest.json`):
  `x = (lon − lon0)·kx`, `z = −(lat − lat0)·kz`, origin `lat0 = 38.70, lon0 = −9.42`
  (Cascais town centre), `kx = 86 991 m/deg`, `kz = 111 010 m/deg`. World rectangle:
  `x ∈ [−6500, 6000]`, `z ∈ [−7000, 2500]` (12.5 × 9.5 km; lon −9.49472…−9.35103,
  lat 38.67748…38.76306: Guincho and Cabo Raso in the west to São Pedro do Estoril in
  the east, the Autódromo in the north, open Atlantic in the south).
- Entity local frame: **forward = −Z, right = +X, up = +Y**.
- Heading `h` is a compass bearing in radians, clockwise from north:
  `forward = (sin h, 0, −cos h)`, `right = (cos h, 0, sin h)`; for a three.js object
  `rotation.y = −h`. Heading from a direction: `h = atan2(dx, −dz)`. Rapier rotation
  for heading h: `{ x: 0, y: sin(−h/2), z: 0, w: cos(−h/2) }`.
- Never use `Object3D.lookAt` to aim a non-camera object (it points +Z at the target, so
  the object faces backwards); set `rotation.y = −atan2(dx, −dz)`.
- Sun or moon direction from compass azimuth A and elevation e:
  `(sin A cos e, sin e, −cos A cos e)`; at noon `sunDir.z > 0`.
- `wind` is `Vector2(x, z)` in m/s: the world-space velocity of the air.
- Tiles: 500 m squares, 25 × 19. `ix = clamp(floor((x − xMin)/500), 0, 24)`,
  `iz = clamp(floor((z − zMin)/500), 0, 18)`. Tile bounds: `x0 = xMin + 500·ix`,
  `z0 = zMin + 500·iz`. Tile key string: `` `${ix}_${iz}` ``.
- Quadrants: each tile has four 250 m quadrants, `q = (x ≥ x0 + 250 ? 1 : 0) +
  2·(z ≥ z0 + 250 ? 1 : 0)` (0 = west/north, 1 = east/north, 2 = west/south,
  3 = east/south). Render LOD is decided per quadrant (4.8).
- Chunks: 2.5 km squares, 5 × 4, `cx = floor(ix/5)`, `cz = floor(iz/5)`; used by the far
  field (4.8, 5.5).
- Headings stored in data are integer degrees 0–359, same sense as `h`.
- Code style: ES modules, named exports, 2-space indent, semicolons, `const` by default,
  JSDoc on every exported function/class and on every public method of a system.
  No per-frame allocations in hot paths: reuse module-level scratch vectors.
  Dispose geometries, materials and textures you create when a tile leaves.
- Determinism: all procedural variety derives from `ctx.rng` helpers or from hashing
  stable ids/coordinates (`src/core/hash.js`: `hash32(...ints)`, `hashString(s)`,
  `mulberry32(seed)`). No `Math.random()` in world generation, so the town looks the
  same on every visit and tests are reproducible.
- Strings shown to the player go through `t('key')` (4.9), registered in English and
  European Portuguese by the module that owns them.
- Every system file starts with a header comment: purpose, public API, events emitted
  and consumed, quality-tier knobs.

## 4. Engine core (`src/core`, `src/main.js`, `src/boot`, `index.html`)

### 4.1 Context

`ctx` is the single object passed to every system:

```
ctx.game        Game: pause(reason), teleport(x, z, heading), setCameraOwner(id),
                cameraOwner, progress(value, label), reinit(), shell, buildSave(),
                applySave(save)
ctx.canvas      <canvas id="game">        ctx.uiRoot   <div id="ui"> (HUD/menus go here)
ctx.renderer    THREE.WebGLRenderer       ctx.scene    THREE.Scene
ctx.camera      THREE.PerspectiveCamera (the one that renders the frame; owner rule in 4.2)
ctx.events      EventBus: on(type, fn) → off function, once(type, fn), emit(type, payload)
ctx.input       Input (4.5)               ctx.scheduler  JobScheduler (4.6)
ctx.config      Config (4.7)              ctx.time     Time (4.3)
ctx.world       WorldData (5.9)           ctx.stream   tile streaming (4.8)
ctx.assets      own-file loader (1.5)     ctx.storage  persistence (4.11)
ctx.systems     { [id]: system instance } set when that system's init has resolved
ctx.env         shared environment state (4.4)   ctx.gfx  render helpers (4.4)
ctx.rng         seeded RNG helpers (section 3)   ctx.debug  debug/test registry (section 9)
ctx.i18n / t    localisation (4.9)        ctx.flags    { test, dev, mobile, touch }
```

### 4.2 Systems

A system is a module with a default export `create(ctx)` returning an object:

```js
export default function create(ctx) {
  return {
    id: 'terrain',
    async init() {},        // create resources; may await data
    fixedUpdate(h) {},      // optional, 60 Hz, BEFORE the physics step
    postPhysics(h) {},      // optional, 60 Hz, AFTER the physics step
    update(dt) {},          // optional, once per rendered frame
    lateUpdate(dt) {},      // optional, after all update(); the camera owner writes ctx.camera
    frame(rdt) {},          // optional, once per rendered frame, ALWAYS, also while paused;
                            // rdt = unscaled real seconds
    preRender(dt) {},       // optional, also while paused; the camera is final
    serialize() {},         // optional, JSON-safe state (4.11)
    deserialize(data) {},   // optional
    dispose() {},           // mandatory when the system creates GPU resources, physics
                            // bodies, DOM nodes or listeners
  };
}
```

Which hook to use:

- `fixedUpdate` / `postPhysics`: anything that reads or drives physics.
- `update` / `lateUpdate`: simulation-rate visuals and gameplay. Skipped while paused.
- `frame`: UI, menus, phone, map, photo camera, audio mixer, touch overlay — everything
  that must keep running while paused.
- `preRender`: camera-relative followers (sky dome, ocean grid, impostor facing, LOD
  selection). The camera is not modified after this point.

**Registry and manifest.** `src/systems.registry.js` (core-owned, written once) exports
`REGISTRY`, an array of `{ id, path }` for every id of section 6 in the order of the
section 6 table; that order is the init and update order. `src/systems.manifest.js`
(integrator-owned) exports `MANIFEST`, an array of the ids that EXIST, in registry
order; the game imports only those. The harness imports exactly the ids given in
`sys=`, in registry order, and nothing else. Any `import()` rejection is an error: it is
recorded in `ctx.debug.errors` with the id, never skipped (a missing file and a file
broken by a missing transitive import produce the same error and cannot be told apart).

**Errors.** An exception in `init` or in a per-frame hook is caught, recorded in
`ctx.debug.errors`, shown in the debug overlay, and after three consecutive failures of
the same hook the system is disabled so the rest keeps running. Systems must therefore
null-check optional peers: `ctx.systems.audio?.play('horn')`. Rapier misuse is not a JS
exception but a wasm panic (`unreachable`) that keeps recurring; the lifetime rules of
6.3 R9 exist to prevent it.

**Frame order** (one rendered frame):

```
1. input poll
2. ctx.stream.update()                       tile events (4.8); runs while paused too
3. unless ctx.time.paused:
     for each fixed step (h = 1/60, at most 5 per frame):
       all fixedUpdate(h) → ctx.systems.physics?.step() → all postPhysics(h)
     all update(dt)        physics is first and writes interpolated poses (6.3 R12)
     all lateUpdate(dt)
4. all frame(rdt)
5. all preRender(dt)
6. core refreshes ctx.gfx.uniforms and ctx.gfx.lights from ctx.env
7. render (4.4)
8. ctx.scheduler runs queued jobs within its budget (4.6)
```

`ctx.time.alpha` is the interpolation factor between the last two fixed steps.
`physics.step()` performs exactly one `world.step` and then emits contact events
(6.3 R2). While paused only steps 1, 2, 4, 5, 6, 7 and 8 run.

**Camera owner.** `ctx.game.setCameraOwner(id)` names the one module allowed to write
`ctx.camera` (position, quaternion, fov); `ctx.game.cameraOwner` reads it. The owner
writes in `lateUpdate`; an owner that must move the camera while paused (photo mode, the
pause-menu orbit) writes in `frame`. Nobody else writes the camera, and nobody changes
near, far or the projection (4.4). The default owner is core's `debugcam`
(`src/dev/debugcam.js`, a core module, not a registry system): free-fly, plus
`ctx.debug.cam.follow(object3D | null)` chase mode, driven by `__game.view`. The
wave-1 and wave-2 builds drive with debugcam's chase mode and `src/dev/freedrive.js`;
`player` takes ownership in wave 3.

### 4.3 Time and pause

```
ctx.time = { now, dt, realNow, realDt, frame, scale, paused, alpha, clock, day }
```

- `realDt = min(rawDt, 0.1)` in real seconds from `performance.now()` (never
  `THREE.Clock`, which is deprecated in this three release and warns);
  `realNow` accumulates `realDt`.
- `dt = paused ? 0 : realDt · scale`; `now` accumulates `dt` (simulation seconds).
  `scale` is the time scale (slow motion); it never slows `frame(rdt)` consumers.
- `clock` is in-game hours 0–24 and `day` the day counter, owned by the environment
  system (1 game hour = 2 real minutes, so one game day is 48 real minutes).
- Pause is reference-counted. `const release = ctx.game.pause(reason)`; reasons are
  `'menu' | 'map' | 'photo' | 'blur' | 'hidden' | 'loading'`. `ctx.time.paused` is true
  while at least one reason is held. `game:pause { reason }` fires on the 0-to-1
  transition and `game:resume` on the 1-to-0 transition only. The phone does not pause.

### 4.4 Shared graphics state

**Renderer** (created by core, never reconfigured by systems):

```js
renderer = new WebGLRenderer({ canvas, antialias: ctx.flags.mobile, alpha: false,
  stencil: false, powerPreference: 'high-performance', reversedDepthBuffer: true });
renderer.toneMapping = ACESFilmicToneMapping;   // toneMappingExposure = ctx.env.exposure every frame
renderer.shadowMap.type = PCFShadowMap;         // PCFSoftShadowMap no longer exists
renderer.shadowMap.autoUpdate = false;
renderer.info.autoReset = false;
```

sRGB output. The constructor option `outputBufferType` and `renderer.setEffects` are not
used (mixing them with a composer tone-maps twice). `logarithmicDepthBuffer` is not used.

**Render path.**

- Low: `renderer.render(scene, camera)` straight to the canvas. No post-processing.
- Medium and above: core renders the scene into
  `ctx.gfx.sceneRT = WebGLRenderTarget(w, h, { type: HalfFloatType, samples: 0 on medium
  and high, 4 on ultra, depthTexture: new DepthTexture(w, h, FloatType) })`. The `post`
  system builds `EffectComposer(renderer, new WebGLRenderTarget(w, h, { type:
  HalfFloatType, depthBuffer: false }))` with passes in exactly this order:
  `TexturePass(sceneRT.texture)`, `GTAOPass`, `UnrealBloomPass`, grading `ShaderPass`
  (linear), `SMAAPass`, `OutputPass` last. It installs itself with
  `ctx.gfx.setRenderPipeline(fn)`; `fn()` is called by core after the scene has been
  rendered into `sceneRT`. Without a `post` system core draws `sceneRT` to the canvas
  with its own output pass (tone mapping and sRGB, the same result as `OutputPass`).
- AO uses `GTAOPass.setGBuffer(ctx.gfx.sceneRT.depthTexture)` only, at half resolution
  (a `GTAOPass` without a G-buffer re-renders the whole scene every frame).
- Only core's `ctx.gfx.renderScene()` may call `renderer.render(ctx.scene, …)`. Core
  calls `renderer.info.reset()` at frame start, sets
  `renderer.shadowMap.needsUpdate = true` once per frame immediately before the main
  scene render, and renders. A system that needs a secondary render of the scene
  (environment capture, reflections) calls
  `ctx.gfx.requestSceneRender({ camera, target, label })` from `preRender`; core
  executes it after the main scene render of the same frame, reusing that frame's
  shadow map.
- Dynamic render scale changes in steps of 0.1, at most once every 2 s, because each
  change reallocates every target (4.12).

**Camera and depth.** Core owns the projection: `ctx.camera` fov 60, near 0.3, far
60 000, fixed; systems never change near, far or the projection matrix (the shadow range
is `sun.shadow.camera.far`). `reversedDepthBuffer: true` is always requested; on medium
and above the scene target has a `FloatType` depth texture (32-bit float depth; the
backdrop reaches 56.6 km). On Low, and on browsers without `EXT_clip_control`, depth is
24-bit and core sets near to 0.5. These rules hold on every tier:

- Decals and markings exist only in LOD0 and use `material.polygonOffset` with factor
  and units (−2, −2); never a manual clip-space z bias.
- Far-building bases are sunk 2 m into the terrain. No coplanar layers beyond LOD0.
- Shaders that read scene depth branch on `#ifdef USE_REVERSED_DEPTH_BUFFER`.
- Shaders that pin geometry to the far plane (sky, sun, backdrop haze) write
  `gl_Position.z = 0.0` when reversed and `gl_Position.z = gl_Position.w` otherwise;
  `ctx.gfx.glsl.farPlane` provides that snippet.

**Lights are core-owned.** At boot core creates `ctx.gfx.lights = { sun, hemi, pool }`.

- `sun` is exactly one `SunLight` from `three/addons/lights/SunLight.js` (its direction
  is from its position towards the origin; core sets `sun.position` from `ctx.env.key.dir`
  and reuses the same light for the moon at night). `three/addons/csm/` is not used.
  `SunLight` has two cascades in one atlas, texel-snapped and cross-faded, and works
  with `MeshStandardMaterial`, `MeshLambertMaterial` and `BatchedMesh` with no
  per-material setup. The cascade count is fixed at 2 in this three version; changing it
  is a core-only decision.
- `hemi` is a `HemisphereLight` (sky colour `ctx.env.skyColor`, ground colour
  `ctx.env.ambientColor`, intensity `ctx.env.ambientIntensity`).
- Core drives `sun` and `hemi` from `ctx.env` every frame, so any harness is lit. The
  environment system writes `ctx.env` and configures `sun.shadow` (`mapSize` and
  `camera.far` per tier from Appendix A.4; `radius` and bias are its knobs; Low:
  `sun.castShadow = false`); it creates no lights.
- The light set never changes after init (light counts are part of every lit program's
  cache key, so a change recompiles every material). `pool` is a fixed set of spot and
  point lights without shadows (sizes in Appendix A.4), always visible, intensity 0
  when free. Systems call `ctx.gfx.lights.request({ kind: 'spot' | 'point', priority })`
  and get a handle with `set({ position, direction, color, intensity, distance, angle })`
  and `release()`; each frame the allocator gives pool slots to the highest-priority
  requests nearest the camera. A handle without a slot is simply dark.
- No other module may construct a `THREE.Light` or change a light's `visible`. All
  other light sources (street lamps, windows, signals, headlamp and tail-lamp lenses,
  sirens, distant headlights) are emissive materials driven by `uNight` or
  `setLights`, sprites, or additive glow / ground-pool decals.

**Shadow policy.** Shadow distance D per tier is in Appendix A.4. `castShadow` is true
only for geometry in quadrants whose nearest point is within D + 100 m of the focus;
LOD1 geometry beyond that never casts. Terrain receives only. Every merged caster batch
contains a shadow-proxy index range (buildings: plain footprint prism with flat or
hipped top; trees: trunk plus an 8-triangle crown), selected with
`geometry.setDrawRange` in `onBeforeShadow` and restored in `onAfterShadow`. Vehicles
and characters cast within 60 m. Softness comes from `sun.shadow.radius`.

**Fog and environment.** Core creates `scene.fog = new FogExp2(…)` at boot from the
default `ctx.env` and updates it every frame; it is never null. On medium and above core
also creates a default PMREM `scene.environment` at boot, never null, which the
environment system updates; on Low `scene.environment` is null for the whole session
(a change between null and a texture recompiles every lit program). Lit materials never
set `.envMap`; `scene.environment` reaches them automatically.

**`ctx.env`** (plain object, written by the environment system, read by everyone; core
initialises it to a clear summer midday so nothing depends on init order):

```
sunDir: Vector3 (towards the sun), sunColor: Color, sunIntensity,
moonDir: Vector3, moonColor: Color, moonIntensity,
key: { dir: Vector3, color: Color, intensity }   the one directional light of the frame:
                                                 the sun by day, the moon by night; the
                                                 environment system fades intensity
                                                 through zero when it swaps
ambientColor, ambientIntensity, skyColor (horizon), fogColor, fogDensity,
night: 0..1 (0 day, 1 full night), dusk: 0..1, clock (hours),
weather: { kind: 'clear'|'cloudy'|'overcast'|'fog'|'rain', rain: 0..1, fog: 0..1,
           cloud: 0..1, wetness: 0..1, wind: Vector2 (m/s, world x and z) },
exposure
```

**`ctx.gfx`:**

- `ctx.gfx.uniforms` — shared uniform objects to put (by reference) into any custom
  shader: `uTime, uNight, uWetness, uRain, uSunDir, uSunColor, uSunIntensity, uMoonDir,
  uWind, uFogColor, uFogDensity, uSkyColor, uAmbientColor, uCamPos, uEnvMap, uTileMask,
  uWorldMin, uTileSize`. Core updates them every frame from `ctx.env`. `uEnvMap` is a
  `samplerCube`: a 64 px cube of the current sky that core creates from the default
  `ctx.env` and the environment system re-renders when the sky changes; it exists on
  every tier, and on medium and above `scene.environment` is its PMREM.
- `ctx.gfx.glsl` — GLSL snippets: `fog` (defined as
  `color = mix(color, uFogColor, 1.0 - exp(-pow(uFogDensity * distance(worldPos, uCamPos), 2.0)))`)
  and `farPlane`.
- `ctx.gfx.litMaterial(params)` — returns a `MeshLambertMaterial` on Low and a
  `MeshStandardMaterial` otherwise, dropping `roughness`, `metalness` and `normalMap` on
  Low. Systems create their lit materials through it.
- `ctx.gfx.extendMaterial(material, { uniforms, vertexHead, vertexTransform,
  fragmentHead, fragmentColor, fragmentEmissive, replace: [[chunkOrString, code]…],
  key })` — the only way to inject shader code into built-in materials; it chains with
  other extensions instead of overwriting `onBeforeCompile`.
  - `vertexHead` and `fragmentHead` are inserted before `void main()`.
  - `vertexTransform` runs immediately after `#include <begin_vertex>` and may modify
    `vec3 transformed` (object space).
  - `fragmentColor` runs immediately after `#include <color_fragment>` and may modify
    `diffuseColor`; it may touch `roughnessFactor` and `metalnessFactor` only inside
    `#ifdef STANDARD`.
  - `fragmentEmissive` runs after `#include <emissivemap_fragment>` and may modify
    `totalEmissiveRadiance`.
  - `replace` may target only chunks present in both Lambert and Standard shaders:
    `begin_vertex, project_vertex, color_fragment, map_fragment, emissivemap_fragment,
    lights_fragment_begin, opaque_fragment`.
  - `extendMaterial` always provides `varying vec3 vGfxWorldPos` (world position,
    including instancing and batching).
  - `key` is mandatory; the final program key (`customProgramCacheKey`) is the material
    type plus the sorted keys of all extensions.
  - Uniform objects are shared by reference.
  - When `vertexTransform` is given, `extendMaterial` also creates
    `material.userData.depthMaterial` with the same vertex code, and casters set
    `mesh.customDepthMaterial` to it (the shadow pass does not run the material's own
    vertex shader).
- `ctx.gfx.cloneMaterial(m)` — clones and re-applies extensions. Never call
  `material.clone()` on an extended or registered material (it drops the hook and
  resets the defines).
- `ctx.gfx.registerMaterial(material)` — attaches weather and wetness response only.
  Built-in lit materials need no registration for light or shadows.
- `ctx.gfx.setRenderPipeline(fn)`, `ctx.gfx.renderScene()`,
  `ctx.gfx.requestSceneRender(opts)`, `ctx.gfx.sceneRT` — render path above.
- `ctx.gfx.tileMask` — far-field hand-off texture (4.8).
- `ctx.gfx.track(label, bytes)` / `ctx.gfx.untrack(label)` — every texture or render
  target larger than 256 × 256 is announced with `track` (label `'<id>.<name>'`) and
  released with `untrack`; `stats().gpuMB` = tracked bytes + the sum of geometry
  attribute `byteLength` (`renderer.info.memory` holds counts only).
- `ctx.gfx.layers` — render-order constants: `TERRAIN 0, DECAL 10, WATER 20,
  TRANSPARENT 30, FX 40`.

**Material rules.** Lit materials are `MeshStandardMaterial`, `MeshPhysicalMaterial` or
`MeshLambertMaterial` (extended via `extendMaterial` when needed) so lights, fog and
shadows work uniformly; on Low only `MeshLambertMaterial`, with no normal maps. Raw
`ShaderMaterial` only for unlit things (sky, water, particles, impostors): it applies
fog with `ctx.gfx.glsl.fog`, and its fragment shader ends with
`#include <tonemapping_fragment>` then `#include <colorspace_fragment>` (no-ops when
rendering into `sceneRT`, active on Low). `RawShaderMaterial` is not allowed for scene
objects. Geometry batching rules are in section 7.

### 4.5 Input

Systems read **actions**, never keys.

```
ctx.input.axis(name) → number        ctx.input.down(name) → boolean (level)
ctx.input.pressed(name) / released(name) → boolean (edge)
ctx.input.look → { dx, dy }          ctx.input.context    ctx.input.device
ctx.input.setBase(base)              ctx.input.push(context) → pop function
ctx.input.pointerLocked              ctx.input.requestLock() → Promise<boolean>
ctx.input.releaseAll()               ctx.input.glyph(action) → string for HUD prompts
```

Actions — axes: `moveX` (+right), `moveY` (+forward), `steer` (+right), all −1…1;
`throttle` and `brake` 0…1. Buttons: `sprint, jump, crouch, interact, enterExit, attack,
aim, reload, weaponNext, weaponPrev, handbrake, horn, headlights, radioNext, radioPrev,
lookBack, cameraNext, phone, map, pause, confirm, back, menuUp, menuDown, menuLeft,
menuRight, debugToggle`.

Semantics:

- **Edges are latched per phase.** A press or release is visible to all
  `update`/`lateUpdate`/`frame` hooks of the frame it was polled in, and to
  `fixedUpdate`/`postPhysics` of exactly one fixed step: the next one that runs.
  `down()` and `axis()` are level-based and safe anywhere.
- **Context is a stack.** `ctx.input.setBase('foot' | 'vehicle')` is called by `player`
  only (and by `freedrive` before `player` exists).
  `const pop = ctx.input.push('menu' | 'map' | 'phone' | 'photo' | 'dialog')`.
  `ctx.input.context` is the top. Event `input:context { context, prev }`. On every
  change, buttons currently held read as up until physically released, and edges are
  cleared.
- **Look.** `ctx.input.look { dx, dy }` is in radians of requested camera rotation for
  this frame, `dy` positive = up, already scaled. Mouse: movement × 0.0022 ×
  sensitivity. Stick: value (after dead zone) × 2.8 rad/s × `realDt`. Touch: CSS px ×
  0.005. Arrow keys: 2.2 rad/s.
- **Throttle, brake and reverse.** The `throttle` and `brake` actions stay 0…1. The
  layer that drives a vehicle (`player`, `freedrive`, AI) maps brake-when-stopped to a
  negative `vehicle.setInput` throttle (6.1).
- **Keyboard.** Bindings use `KeyboardEvent.code`. Listeners are on `window`. Ignore
  `event.repeat`. Ignore events whose target is `input`, `textarea`, `select` or
  contenteditable. If `ctrlKey`, `metaKey` or `altKey` is set, do not map and do not
  `preventDefault`. In gameplay contexts `preventDefault` every bound code plus Space,
  Arrow keys, Tab, Quote, Slash and Backspace. `wheel` and `contextmenu` on the canvas
  are prevented (`wheel` with `{ passive: false }`).
- `input.releaseAll()` runs on window blur, on `visibilitychange` to hidden, and on
  pointer-lock loss. (Inside the frame no key event arrives until the frame has been
  clicked; 4.12.)
- `ctx.input.device` is `'kbm' | 'gamepad' | 'touch'`, the device used last. Events
  `input:lock { locked }` and `input:device { device }`.

Default keyboard and mouse (codes):

```
ON FOOT
  move            KeyW / KeyA / KeyS / KeyD
  look            mouse (locked), RMB-drag (unlocked), Arrow keys (always)
  sprint ShiftLeft · jump Space · crouch KeyC · interact KeyE · enterExit KeyF
  attack Mouse0 · aim Mouse2 · reload KeyR
  weaponNext KeyQ or WheelDown · weaponPrev WheelUp
VEHICLE
  throttle KeyW / ArrowUp · brake and reverse KeyS / ArrowDown
  steer KeyA / KeyD / ArrowLeft / ArrowRight
  handbrake Space · enterExit KeyF · interact KeyE
  horn KeyH · headlights KeyL · lookBack KeyC (hold)
  radioNext KeyR · radioPrev KeyQ
BOTH
  cameraNext KeyV · phone KeyT · map KeyM
  pause KeyP, and Escape when not locked
  debugToggle Backquote (F3 as alternate)
MENU / MAP / PHONE
  menuUp/Down/Left/Right   Arrows and WASD
  confirm Enter, NumpadEnter, Space · back Escape, Backspace
  KeyM, KeyT and KeyP close their own overlay
NEVER BOUND
  Control, Alt, Meta, Tab, F1, F5, F6, F7, F11, F12, and no modifier chords
```

Photo mode has no key (it is entered from the pause menu or from the phone). There is no
quick-save action (autosave plus a menu item, 4.11).

Pointer rules:

1. Lock is requested only inside click handlers (title Play, Resume, a canvas click in
   foot or vehicle) as
   `try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(refused); } catch (e) { refused(); }`,
   plus a `pointerlockerror` listener. `ctx.input.requestLock()` wraps this, resolves
   true or false and never throws.
2. An unlock the game did not ask for (Esc, focus loss) opens the pause menu. Resume
   re-locks inside its click; on refusal stay in drag mode and retry on the next canvas
   click.
3. Phone and map never release the lock. They are driven by the menu actions, and the
   map cursor moves by look deltas.
4. Drag mode (lock refused): hold RMB and drag to look (aims when armed); LMB always
   attacks; Arrow keys look; the vehicle camera auto-centres.

Gamepad (only `mapping === 'standard'`; poll inside try/catch after `gamepadconnected`):

```
LS (axes 0, 1)   move, or steer on X          RS (axes 2, 3)   look
b7 RT   throttle, or attack on foot           b6 LT   brake/reverse, or aim on foot
b0 A    handbrake / jump / confirm            b1 B    reload on foot / back
b2 X    interact                              b3 Y    enterExit
b4 LB / b5 RB   weaponPrev/Next on foot, radioPrev/Next in vehicle
b10 L3  sprint on foot, horn in vehicle       b11 R3  crouch on foot, lookBack (hold) in vehicle
b12 D-up phone · b13 D-down cameraNext · b14 D-left headlights
b8 View map · b9 Menu pause
```

D-pad and LS drive the menu actions, repeating after 350 ms and then every 120 ms.
Sticks: radial dead zone 0.18, rescaled. Triggers: (value − 0.06) / 0.94. A button
counts as pressed above 0.5.

Touch (owned by `src/core/input/touch.js`, which creates `#touch` inside `ctx.uiRoot`;
shown only when the device is `'touch'` and the context is foot or vehicle):

- Pointer Events tracked by `pointerId` with `setPointerCapture`; canvas and overlay
  have `touch-action: none`; `html` and `body` have `user-select: none;
  -webkit-touch-callout: none; overscroll-behavior: none`.
- Left 45 % of the screen: floating stick, radius 56 CSS px. On foot it is move, with
  sprint above 0.92 deflection. In a vehicle it is steer on X only.
- Any other drag: look.
- Vehicle buttons: ACCEL, BRAKE (reverse when stopped), handbrake, horn, camera,
  enterExit.
- Foot buttons: jump, attack; interact and enterExit appear only while a prompt is
  active.
- Top right, left of the tile map (`docs/GAME_DESIGN.md` 7.17): pause, map. No aim,
  crouch or reload on touch (auto-reload).
- Minimum target 56 CSS px; pad with `env(safe-area-inset-*)`; never show a fullscreen
  control when `!document.fullscreenEnabled`.

The three providers (keyboard/mouse, gamepad, touch) are part of wave-1 core. Rule for
every menu and prompt written later: it works with
`menuUp/Down/Left/Right/confirm/back` and with tap or click; nothing is hover-only.

### 4.6 Scheduler

`ctx.scheduler.add(generatorFunction, { priority, label, tile, q })` → Promise that
resolves with the generator's return value, or with `undefined` when the job was
cancelled. Lower `priority` runs first: 0 colliders, 1 LOD0 visuals, 2 LOD1 visuals,
3 background. `label` starts with the system id.

- The scheduler runs queued generators for `streamBudgetMs` per frame (Appendix A.8:
  4 ms in play, 12 ms while pause reason `'loading'` is held) while the rAF loop keeps
  drawing. Inside the generator, `yield` often: at least once per building and per 2 ms
  of work.
- A job given `{ tile }` is a tile job. The scheduler calls `gen.return()` on tile jobs
  whose tile is no longer alive (4.8 S4); dispose partial results in `finally`.
- `ctx.scheduler.flush()` runs everything to completion synchronously. It is for tests
  and for runs without an rAF loop only; it freezes the page for seconds.
- With `ctx.flags.test` the scheduler runs only inside `settle()` / `flush()`.

All tile mesh and collider generation goes through the scheduler.

### 4.7 Config and quality

`ctx.config.quality` ∈ `'low' | 'medium' | 'high' | 'ultra'`; event `quality:change
{ quality, prev }`. Each system keeps its own table of knobs per tier in its own file.
Core-owned knobs, with values in Appendix A: `renderScale`, `maxPixelRatio`,
`maxPixels`, `streamBudgetMs`, ring radii, far-field steps, shadow and light-pool sizes.
`ctx.config.get(key, fallback)` / `set(key, value)` hold player settings, persisted
under `marginal.settings` through `ctx.storage`.

- Initial tier: `low` if `ctx.flags.touch` or `ctx.flags.mobile`, or if the unmasked
  renderer string matches `/SwiftShader|llvmpipe|Software/`; otherwise `medium`. Core
  then steps the tier down or up from the measured frame time over the first 5 s of
  play. A player-chosen tier disables auto-tiering.
- Dynamic `renderScale` holds the target frame rate (range and step in 4.12).
- With `ctx.flags.test` or an explicit `quality` parameter: no auto-tiering, no dynamic
  render scale, pixel ratio 1.
- A tier change that crosses the Low boundary changes material classes and
  `scene.environment`, so core applies it with `ctx.game.reinit()`: pause with reason
  `'loading'`, `buildSave()`, `dispose()` every system in reverse order, `init()` them
  again in order, `applySave()`, `stream.settle()`, release. Other tier changes are
  applied by each system in its `quality:change` handler.

### 4.8 Tile streaming (`ctx.stream`)

The stream tracks a focus point and keeps two rings, with the radii of Appendix A.1:

- A **tile** (500 m, the data unit) is active while the nearest point of its rectangle
  is within the LOD1 radius of the focus. Active tiles have their data loaded.
- A **quadrant** (250 m, the render-LOD unit) of an active tile is at LOD0 while the
  nearest point of its rectangle is within the LOD0 radius, otherwise at LOD1.
- Hysteresis of 40 m on both radii prevents thrash.

Everything beyond the LOD1 ring is the **far field**: far terrain, far buildings (5.5)
and the backdrop.

API: `ctx.stream.update()` (called by Game only), `ctx.stream.active` → Map key→tile,
`ctx.stream.focus` → `{ x, z }`, `ctx.stream.setFocus(x, z)` / `setFocus(null)`,
`ctx.stream.quadRect(tile, q)` → `{ x0, z0, x1, z1 }`, `ctx.stream.playable`,
`ctx.stream.ready`, `await ctx.stream.settle()`.

Events: `tile:enter { tile }`, `quad:lod { tile, q, lod, prevLod }`,
`tile:exit { tile }`, with
`tile = { ix, iz, key, x0, z0, x1, z1, data, alive, qlod: [lod of q0…q3] }`.
`tile:enter` means the data is available and every quadrant is at LOD1; systems build
their LOD1 representation of the whole tile on it, as four quadrant parts so each can be
hidden while its quadrant shows LOD0. `quad:lod` to 0 means build the LOD0 geometry of
that quadrant; `quad:lod` to 1 means remove it. `tile:exit` means release everything.
Every section of `tile.data` except `surf` is sorted by quadrant, with `qStart` giving
the record range of each quadrant (5.4), so a `quad:lod` handler touches only its own
records.

Protocol:

- **S1.** Events fire for every in-bounds tile in the rings. A tile without a file gets
  an EMPTY `TileData` (all arrays length 0), never null. `tile.data` is shared and
  read-only.
- **S2.** Each activation delivers a NEW tile object with `tile.alive` (true from enter
  until just before `tile:exit` is emitted) and `tile.qlod`. Order per tile is always
  `tile:enter`, then zero or more `quad:lod`, then `tile:exit`; before `tile:exit` the
  stream emits `quad:lod` to 1 for every quadrant still at 0. A tile still fetching
  when it leaves the rings emits nothing.
- **S3.** Events are emitted only from `ctx.stream.update()`, which Game calls once per
  frame after the input poll and before the fixed steps. The stream is frozen until
  every system's `init` has resolved, so subscribing in `init()` never misses a tile.
- **S4.** Tile jobs are queued with `ctx.scheduler.add(gen, { tile, q, label })`. The
  scheduler cancels jobs whose tile is no longer alive (4.6). After every `yield`, a
  job started for a quadrant LOD must also return if `tile.qlod[q]` differs from the
  LOD it started for.
- **S5.** No holes: on `tile:enter` and `quad:lod`, a system keeps drawing its previous
  representation (far field or the other LOD) until the new one is complete, then swaps
  both in the same frame. On `tile:exit` it removes its meshes and re-enables its far
  field synchronously in the handler.
- **S6.** The terrain collider covers the whole world and is not streamed; all other
  static colliders are built per LOD0 quadrant through the scheduler (6.3 R3, R5).
- **S7.** `ctx.stream.ready` is true when no tile in the rings is pending and no tile
  job is queued or running; other jobs do not count. `settle()` loops (await fetches,
  then let the scheduler drain) until that holds, then calls
  `ctx.systems.physics?.sync()` so queries see the new colliders even while the loop is
  paused. With `ctx.flags.test` or no rAF loop it drains with `scheduler.flush()`; in
  the running game it awaits the scheduler draining at the loading budget.
  `ctx.stream.playable` is the weaker gate used for first play: all LOD0 quadrants
  around the focus built and `physics.ensureAround(x, z, 150)` resolved.
- **S8.** The focus follows `ctx.camera` (sampled in `stream.update`) unless
  `ctx.stream.setFocus(x, z)` pins it; `setFocus(null)` unpins.
- **S9.** `await ctx.game.teleport(x, z, heading)` pauses the simulation (reason
  `'loading'`), pins the focus, awaits `stream.settle()`, awaits
  `physics.ensureAround(x, z, 80)`, emits `game:teleport { x, y, z, heading }` (y = the
  ground height; whoever controls the subject — `player`, `freedrive` or `debugcam` —
  moves it synchronously in its handler), then resumes, and unpins the focus only after
  the camera owner's next `lateUpdate`, so the focus never samples the camera's old
  position. Nothing spawns before `game:ready`.

Far-field hand-off:

- Terrain grid steps and skirts per tier are in Appendix A.2. Far terrain is built as
  2.5 km chunks (the same 5 × 4 chunks as far buildings), frustum-culled, all-sea chunks
  skipped. Every terrain mesh (LOD0 quadrant, LOD1 part, far chunk) has a vertical skirt
  on all four borders, so differently sampled neighbours never show a gap.
- `ctx.gfx.tileMask` is a core-owned 25 × 19 (tilesX × tilesZ) RGBA8 NEAREST
  `DataTexture` with uniforms `uTileMask`, `uWorldMin` (xMin, zMin) and `uTileSize` in
  `ctx.gfx.uniforms`. Channel R belongs to terrain, G to buildings, B to flora. A
  system sets its channel to 255 for a tile
  (`ctx.gfx.tileMask.set(channel, ix, iz, on)`) only after its own mesh for that tile
  is in the scene, and clears it before removing that mesh. Far-field shaders discard
  or collapse geometry where their channel is 255: far terrain discards fragments; far
  buildings carry a per-vertex tile index (`ix + 25·iz`) and collapse masked buildings
  in the vertex shader.

### 4.9 Localisation

`ctx.i18n.register(namespace, { en: {...}, pt: {...} })`, `t('namespace.key', vars)`.
The namespace is the system id. Language from the player setting, else
`navigator.language` (`pt*` → `pt`), else `en`. Event `i18n:change`. Each module
registers its own strings in its own files.

Every key is registered in both languages. `pt` is European Portuguese: pt-PT spelling
and vocabulary (for example "ecrã", "definições", "guardar", "telemóvel", "autocarro",
"comboio"), never Brazilian forms. `ctx.i18n.missing()` returns the keys that lack a
language; a unit test and the e2e smoke assert it is empty. Proper names (people,
vehicles, radio stations, venues) are not translated.

### 4.10 Boot and loading

0. `index.html` paints a title card from inline `<style>` and inline SVG with a
   progress bar, a status line and the map credit: no JS, no external request. Fonts
   load without blocking (`<link rel="preload" as="style"
   onload="this.rel='stylesheet'">` with `&display=swap`) and CSS names a system
   fallback stack. Canvas text waits on `document.fonts.load()` for at most 1.5 s.
1. `importmap.js`, then injected `modulepreload` for `three.module.js`, `three.core.js`
   and `rapier.mjs`, then `import(main.js)`.
2. In parallel: core creates renderer (WebGL2 check, error card if absent), scene,
   camera, lights, fog and environment; `RAPIER.init()`; `manifest.json`, then
   `height.png`, `roads.json` and `places.json` (`ctx.world = await loadWorld()`
   completes before any `init`); `Promise.all` over all system imports. Then systems
   are `init()`ed strictly one after another in manifest order, each awaited;
   `ctx.systems[id]` is set when its `init` resolves, so `init` may use peers earlier
   in the manifest only. Then `applySave()` (4.11). Progress 0–50 % (libraries 15,
   data 20, systems 15).
3. Core holds pause reason `'loading'` and focuses the stream on the start point (the
   saved position, else the `spawn.default` anchor; in the harness the `at` point).
   LOD0 quadrants load first, then LOD1 tiles within 400 m. The scheduler runs at the
   loading budget while rAF keeps drawing the title card. Progress 50–90 %, until
   `ctx.stream.playable` (LOD1 building continues after it).
4. `await renderer.compileAsync(scene, camera)` and two hidden frames. Progress
   90–100 %.
5. `game:ready` is emitted (in test mode only after `stream.settle()`); entities may be
   spawned only from then on. The title menu appears; the Play click is the gesture for
   focus, pointer lock and audio, and releases `'loading'`.
6. After play starts, at low priority: the rest of the LOD1 ring, `paths.json`,
   `chart.json`, far-building chunks nearest first, the overview and the backdrop.

Targets (Appendix A.10): title card under 1 s; playable in 6 s or less on desktop at
20 Mbit/s; steps 1–4 transfer at most 8 MB. The new-game start, the station forecourt,
lies about 100 m from a tile border, so a first boot loads four tiles (about 2 350
buildings); the targets assume that.

`ctx.game.progress(value, label)` sets the loading progress (0…1) and status line and
emits `game:progress { value, label }`.

**Shell.** Until the `ui` system exists, core's shell (`src/core/shell.js`) provides the
title card's Play button, the loading progress display, a minimal pause overlay
(Resume, the map credit), the "click to resume" card and the error cards, inside
`#shell` in `ctx.uiRoot`, in both languages, operable by keyboard, gamepad, touch and
click. `ui` calls `ctx.game.shell.release()` in its `init` and from then on owns those
screens; the inline first-paint card of step 0 always stays in `index.html`.

### 4.11 Persistence

Core-owned and built in wave 1.

- `ctx.storage = { available, get(key), set(key, value), remove(key) }` is the only code
  allowed to touch `localStorage` (a unit test greps for it). Keys are prefixed
  `marginal.`. It falls back to an in-memory Map and never throws.
- A system may implement `serialize()` returning a JSON-safe object and
  `deserialize(data)`. From wave 2 on every stateful system does.
- Save object: `{ v: 1, t, systems: { [id]: { v, ... } } }`, at most 64 KB. Keys:
  `marginal.save.auto`, `marginal.save.1`, `marginal.settings`.
  `ctx.game.buildSave()` collects every system's `serialize()`; `ctx.game.applySave(save)`
  calls `deserialize` in manifest order.
- Each part carries its own integer `v` and migrates older versions. Unknown, newer or
  corrupt parts are ignored with one `ui:notify`; nothing crashes.
- Saves contain only content ids that are never renamed (mission, vehicle type,
  collectible, safehouse and anchor ids) and world coordinates. Never tile indices,
  building ids, or road node or edge indices.
- Saved: player position, heading and vehicle type; money; mission flags; collectibles;
  owned vehicles; clock, day and weather; settings. Not saved: traffic, pedestrians,
  physics, heat (resets to 0).
- Autosave on mission end, at a safehouse, every 60 s at heat 0 outside missions, and
  on `visibilitychange` to hidden or `pagehide`. The `save` system (wave 4a) implements
  these triggers, the manual slot `marginal.save.1` and the menu items; before it
  exists core autosaves on `visibilitychange`/`pagehide` only.
- Boot goes through the host hook when present: register
  `window.claude?.hot?.snapshot(() => buildSave())` and start from `hot.data`
  (`window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {})`).
- When `!ctx.storage.available`, the title menu says progress lasts for this session
  only.

### 4.12 Frame behaviour

The game runs as a frame inside another page.

- DOM: `<div id="app">` contains `<canvas id="game" tabindex="0">` and
  `<div id="ui">`. The fullscreen target is `#app`; the pointer-lock target is the
  canvas.
- Focus: every `pointerdown` inside `#app` that is not on a form control calls
  `canvas.focus({ preventScroll: true })`. The title Play click is the mandatory first
  gesture (`document.hasFocus()` is false at load and no key event arrives before it).
- Window blur: `input.releaseAll()` and `game.pause('blur')` in gameplay contexts.
- `visibilitychange` to hidden: `game.pause('hidden')`, `audioContext.suspend()`,
  autosave. There is never an auto-resume; show "Click to resume". Not applied when
  `ctx.flags.test`.
- Size: a `ResizeObserver` on `#app` drives `renderer.setSize(w, h, false)`, the camera
  aspect and event `gfx:resize { w, h, pixelRatio }`. Skip rendering when w < 2 or
  h < 2.
- Pixel ratio: `min(devicePixelRatio, maxPixelRatio, sqrt(maxPixels / (w · h))) ·
  renderScale`, with `maxPixelRatio` and `maxPixels` per tier from Appendix A.3.
  Dynamic `renderScale` runs from 0.6 to 1.0 in steps of 0.1, changing at most once per
  2 s. Re-evaluate when the resolution media query changes.
- On `webglcontextlost`: `preventDefault`, pause, and show a "click to reload graphics"
  card.

## 5. World data (`data/`, `tools/pipeline`, `src/world/data`)

Raw inputs, already cached as `.cache/raw/raw_<theme>_<type>.parquet` (Overture release
2026-12-16.0, bbox lon −9.52…−9.33, lat 38.66…38.80). Counts are for the world
rectangle:

- `buildings/building`: about 92 000 footprints (91 821 by centroid), which form about
  40 000 connected masses. Median area 41 m²; 42 % are under 30 m². Almost no
  attributes: height on 11, `num_floors` on 497, `class` on 5.1 %, `roof_shape` on 13.
- `transportation/segment` and `connector`: about 17 000 segments (17 232 intersect the
  rectangle; 13 442 drivable), with connectors, class, subclass, names, `road_flags`
  (only `is_bridge`, `is_tunnel`, `is_link`, `is_covered`, `is_under_construction`),
  level, surface, access restrictions, speed limits (on 775 drivable segments),
  `width_rules` (on 189), `prohibited_transitions` (on 187). There is no lanes column
  and no roundabout flag. The railway (Linha de Cascais) is two tracks, 20.5 km in
  total with sidings, 6 station points and 18 platform polygons.
- `base/land` (forest, scrub, grass, rock, cliff, beach, sand, shingle; 1371 single
  trees and 45 tree rows), `base/land_use` (gardens, parks, pitches, golf, farmland,
  residential, industrial, …), `base/water` (the ocean polygon, 1183 swimming pools,
  streams, ponds), `base/land_cover` (611 stacked generalised polygons; fallback only).
- `base/infrastructure`: 2870 pedestrian crossings, 531 give-way and 509 stop points,
  53 traffic-signal points, 896 bus stops, 130 street lamps, 170 benches, barrier lines
  (1324 walls, 399 fences, 209 hedges, 124 retaining walls, 80 guard rails), 31 piers,
  power poles, hydrants, recycling points, viewpoints, bridges.
- `divisions/division` (214 points: neighbourhoods, hamlets, localities) and
  `divisions/division_area` (170 polygons).
- `places/place` (6874 POIs): used only for the *kind* of place, never for names.
- `base/bathymetry` and `buildings/building_part` are cached but not used.
- Elevation: Mapzen terrarium PNG tiles from
  `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`
  (`height = R·256 + G + B/256 − 32768`), cached in `.cache/dem/`: the 48 z14 tiles
  x 7759–7766, y 6275–6280 for the world, z10 for the backdrop. z14 is 7.46 m/px
  upsampled from a source of about 30 m; it has no bathymetry (sea cells are 0).

### 5.1 Principles

- The pipeline does all heavy geometry (GEOS/Shapely booleans, grading, inference) and
  ships **compact vector data**; the game builds meshes at runtime.
- **The road surface is the terrain.** Asphalt, pavements, plazas, paths, sand, grass
  are *surface classes* painted on one continuous, graded height field. There are no
  road ribbon meshes on the ground, so there is no z-fighting, no gap, and junctions of
  any shape are correct by construction. Only things with real thickness get geometry:
  kerbs/raised pavements, markings (thin decals), decks.
- One height field is the single source of truth for rendering, physics and AI, with one
  triangulation shared by all three (6.3 R4).
- Everything deterministic; rerunning the pipeline reproduces `data/` byte for byte.
- Much street furniture is not mapped and is synthesised by stated rules (5.4, 5.6).

### 5.2 Files

| file | content |
|---|---|
| `data/manifest.json` | version, projection constants, world rectangle, tile size, grid sizes, `classes` (section 2), counts and per-tile maxima (capacities for batched meshes), attribution, list of non-empty tiles, list of far chunks |
| `data/terrain/height.png` | graded height field, 5 m grid, 2501 × 1901 px (exactly 100 × 100 cells per tile), 8-bit RGB (no alpha: RGBA measured 7 % larger, and this is the largest file loaded at boot). Pixel (i, j) is the grid NODE at `x = xMin + 5i`, `z = zMin + 5j`. `height = (R·256 + G)·0.02 − 100` m. `B` = coarse cover class (5.3) at that node. |
| `data/terrain/overview.webp` | 2500 × 1900 colour map of the whole world (land cover shaded, roads, roofs) for the far-field terrain. Pixel (i, j) is the CELL covering `x ∈ [xMin + 5i, xMin + 5i + 5]`, so `u = (x − xMin)/12500`. The file name and size come from `manifest.terrain.overview` (`.webp` in the real world, a `.png` in the fixture); it is `(gridW − 1) × (gridH − 1)` pixels. |
| `data/terrain/backdrop.png` | 1024 × 1024, 8-bit RGBA with alpha 255, 80 × 80 km centred on the origin (extent in `manifest.terrain.backdrop`), same height encoding, `B` = 255 land / 0 sea: distant hills (Serra de Sintra, Arrábida) and coast. Cell-registered: a pixel is the height at the CENTRE of its 78.125 m cell; sea pixels hold exactly −5.00 m. |
| `data/tiles/t_{ix}_{iz}.json` | everything inside one 500 m tile (5.4). Only tiles with content exist (about 360 of 475). |
| `data/roads.json` | drivable road graph for AI, GPS and maps, plus the railway tracks and stations (5.6) |
| `data/paths.json` | pedestrian graph (5.6); loaded after play starts |
| `data/far/f_{cx}_{cz}.json` | far buildings of one 2.5 km chunk (5.5); 20 files, loaded nearest first after play starts |
| `data/places.json` | zones, landmarks, facilities, anchors (5.7) |
| `data/chart.json` | map base for the tile map and the full map: land rings (coast and islets), beach outlines and sea depth contours at −2, −5 and −10 m, simplified to 2 m; loaded after play starts |

Encoding rules (exact layouts in `docs/DATA_FORMAT.md`):

- Tile-local coordinates are signed decimetres relative to the tile's min corner
  (Int16, about −80…5080 including the 8 m margin; building footprints are not clipped
  and may reach further). Heights are decimetres above sea level. Global files use
  signed world decimetres as Int32, except far-building files, which use integer metres
  relative to the chunk's min corner (heights in integer metres too).
- Positions along an edge (`s`), lateral offsets from a centreline, widths and barrier
  heights are stored in decimetres; headings in integer degrees. Everything the loader
  hands out is decoded to metres and radians.
- Rings and polylines are stored as flat integer arrays with the first vertex absolute
  and all following vertices as deltas; `world.loadTile` decodes to absolute typed
  arrays. In `roads.json` and `paths.json` an edge stores its interior vertices only;
  its two ends are taken from the node table, so edges meet exactly at nodes.
- Bulk data is stored as columns (one flat array per field), not as per-record
  objects.
- Data PNGs are 8-bit RGB or RGBA, non-interlaced, with no `gAMA`, `sRGB` or `iCCP`
  chunks, written with adaptive row filters. A flipped low bit in `R` is a 5.12 m
  height error, so they are decoded only by `src/world/data/png.js` (5.9).
- Size limits are in Appendix A.9; the `assemble` stage fails when one is exceeded.

**Height field construction** (pipeline `terrain` stage):

1. Sea mask = the `base/water` ocean polygon; land = world minus ocean (the two are
   exact complements; the 171 ocean holes are islets). Cover class 1 (sea) is exactly
   the ocean mask.
2. The DEM is used on land only. Smooth it with a mask-normalised Gaussian of sigma
   12 m (sea cells excluded from the kernel). The 5 m grid is a working resolution for
   road grading; real relief is about 30 m.
3. With d = distance to the coastline in metres: on land
   `h = max(h_dem, min(2.0, 0.3 + 0.06·d))`, with at least 2.5 m inside breakwater
   polygons and marina land use; in the sea `h = −min(15, 0.4 + 0.04·d)`, ignoring DEM
   values.
4. Road grading: every drivable, rail and circuit edge has a height profile (5.8). For
   each cell within the fitted half-width + 3 m of a centreline, the height is the
   profile height at the nearest centreline point; it blends linearly to the height of
   step 3 over the next 15 m. Where corridors overlap, the higher road class wins, then
   the lower edge id. Under a deck the terrain is graded to the lower way only.
5. Validation: no land cell ≤ 0 and no sea cell ≥ 0.

### 5.3 Surface classes

One table shared by the coarse raster (`B` channel, `world.coverAt`) and the fine tile
polygons (`world.surfaceAt`):

```
0 ground (dry earth/sparse grass)   1 sea            2 sand (beach)      3 rock/cliff
4 lawn/park grass    5 meadow/dry grass   6 scrub (matos)       7 forest floor
8 farmland           9 dirt/unpaved       10 asphalt            11 pavement (calçada)
12 plaza (patterned calçada)   13 concrete (yards, quays, breakwater)   14 rail ballast
15 garden/yard       16 golf turf         17 sports pitch       18 fresh water
19 dune              20 parking asphalt   21 race-track asphalt 22 bare/construction
23 swimming pool     24 gravel path       25 cobble/sett (old-town streets)
```

Hard-edged classes (10–14, 17, 20, 21, 23, 25) need crisp anti-aliased edges at runtime;
natural classes may blend with noise (6.4).

The coarse cover raster is built from `base/land` and `base/land_use` polygons;
`base/land_cover` is used only as a fallback where nothing else covers a cell, taking
the smallest-area polygon at that point.

### 5.4 Tile content (semantic — encoding in DATA_FORMAT.md)

Every section except `surf` is stored sorted by quadrant, with a four-count table that
the loader exposes as `qStart` (the record range of each quadrant). A point record
belongs to the quadrant of its position and a building to the quadrant of its centroid;
polylines (kerbs, barriers, decks, rail) and line marks are cut by the pipeline at the
tile borders and at the two 250 m quadrant lines, so every record lies in one quadrant.

- **`surf`**: surface polygons (class, outer ring, holes) in painter's order, clipped to
  the tile plus an 8 m margin, simplified to 0.15 m. Painter's order is the `layer` rank
  of the surface class (`manifest.classes.surface`), then the class id. A polygon that
  lies only in the margin is not written. Where no polygon covers a point the surface
  is the coarse cover class (`coverAt`).
  - Asphalt: U = the GEOS union of all drivable carriageways buffered by their fitted
    half-width (5.6). Fillets are applied only at junctions:
    `asphalt = U ∪ (closing(U, 3 m) ∩ J)`, where J is the union of 15 m discs around
    graph nodes of degree ≥ 3. Afterwards every hole of U with area ≥ 8 m² that was
    closed is subtracted again, so medians and islands survive, and every detected
    roundabout keeps a centre island of radius `max(1.5 m, ring radius − carriageway
    width)`.
  - Asphalt minus buildings, except: asphalt is never subtracted inside centreline
    ± 1.4 m. A footprint still intersecting that core is cut by the core strip, or
    dropped if less than 12 m² remains. Canopies are never subtracted from asphalt.
  - Pavement (class 11): nothing maps pavements, so a side of an edge has a raised
    pavement when the edge class is primary…living_street and a building mass ≥ 30 m²
    lies within 25 m on that side in a 50 m window; width = `min(2.0 m, clear distance
    to footprints − 0.2 m)`, omitted below 0.8 m.
  - Also plazas, paths, parking, pools, pitches, sand, rock, gardens, the circuit
    (class 21, 5.7).
- **`kerbs`**: polylines along the asphalt edge wherever a raised pavement exists,
  oriented so the pavement is on the left, with vertices as produced by the 0.15 m
  simplification of the asphalt edge and one pavement width per polyline (split where
  it changes by more than 0.3 m). Runtime subdivides to ≤ 4 m when draping on the
  terrain and builds the 12 cm raised pavement ribbon + kerb face. The raised pavement
  is a physics surface for wheels and feet only; vehicle bodies do not collide with it
  (6.3 R6).
- **`marks`**: road markings: centre dashed, centre solid, double solid, edge line,
  lane dashed, stop line, give-way line, zebra crossing, arrows, bus box. A mark stores
  no geometry: it is `(type, edge, s0, s1, o0, o1, dir)`, a region in the coordinates of
  a road edge (arc length `s` and lateral offset `o`, positive to the right of a→b),
  and the runtime builds its outline with the shared builder `buildMarkOutline` (5.9),
  draped with `roads.heightAlong`. Never inside junction areas. Zebra marks only for
  crossings without `crossing=unmarked`, perpendicular to the edge, length = fitted
  carriageway width. Parking-bay lines are not marks: the runtime paints them around
  `parking` slots whose kind is marked.
- **`bld`**: buildings whose centroid is in the tile. The footprints are building
  fragments, so the pipeline groups them into **masses**: connected components over a
  shared boundary ≥ 0.5 m, dropping the smaller of any pair overlapping > 80 %. Each
  record: footprint ring + holes, base height (ground), eave height, floors, kind,
  roof type, palette index, style id, `mass` (the mass id), a per-edge party-wall
  bitmask, flags (shop fronts at street level, annex, landmark, venue, blank) and, for
  a landmark or venue building, a sparse `ref` (the index of its landmark or of its
  venue anchor in `places.json`). No seed is stored: per-fragment variety is hashed
  from the first vertex in world decimetres, per-mass variety from the mass id.
  - Party walls: the pipeline inserts vertices so that every footprint edge is wholly
    party or wholly free. On a party edge the runtime builds no façade, windows or
    eave; it builds a blank wall there only above the neighbour's eave.
  - A footprint whose bounding box exceeds 240 m is cut along the quadrant lines into
    fragments of one mass (the cut edges are party walls), so no building outreaches
    the LOD0 ring of the quadrant that owns it.
  - Floors, kind, roof type, palette and style are inferred per mass and copied to its
    members. Inference inputs, in priority order: `num_floors`/`height`/`class` where
    present; places inside the mass (shop-front flag, hotel); land use
    industrial/school/commercial/retail/farmyard; mass area, fragment count and
    compactness; a pool or garden polygon within 25 m (villa, 1–2 floors); row
    adjacency (terrace); distance to the coast and to the old centres.
  - A fragment under 12 m² attached to a mass is an annex (1 floor, flat roof, no
    windows); a standalone fragment under 6 m² is dropped.
  - Class `roof`/`shelter`/`carport` becomes kind `canopy` (posts and a slab, no ground
    collider).
  - Passages: where a non-service tunnel or covered road part lies inside a footprint,
    a carriageway-wide passage is cut out of the building (5.8 case 2).
  - Invented venue structures (5.7) are `bld` records with the venue flag.
- **`trees`**: individually placed trees `(x, z, species, scale)` — street trees, parks,
  gardens, mapped trees. Forest and scrub cover is *not* stored: the game scatters it
  deterministically from the cover raster. Procedural scatter runs only inside
  `tile:enter` for that tile and reads only that tile's data plus `coverAt`.
- **`props`**: point props `(type, x, z, heading)`, with a sparse explicit `y` for
  props that stand on a deck (lamps and signs on a bridge) or float (boats, `y = 0`),
  and a sparse `ref` (the signal and phase group of a signal head; the venue anchor of
  a venue prop). The prop table in `manifest.classes.propType` marks which types are
  solid and their collider shape.
  - Mapped: crossings, give-way and stop signs, signals, bus stops (737 with a
    shelter), power poles, recycling points, hydrants, viewpoints.
  - Synthesised by the pipeline: street lamps on every pavement-bearing edge (30 m
    spacing, alternating sides; 40 m single-side on unclassified; motorway central
    reserve 50 m), with mapped lamps within 15 m suppressing synthetic ones; bins and
    benches at bus stops and plazas; bollards at pedestrian-street ends; terrace tables
    and moored boats at venue anchors (5.7).
- **`barriers`**: polylines with type and height: wall, retaining wall, fence, hedge,
  guard rail, garden wall. Mapped barrier lines, plus synthesised garden walls
  1.2–1.8 m on plot frontages of villa-kind masses.
- **`parking`**: parked-car slots `(x, z, heading, kind)` along kerbs and in car parks.
  Slots that lie on a deck carry an explicit `y`.
- **`decks`**: centreline polylines with per-vertex height, one width and a kind `road |
  rail | foot | pier` (5.8). Each end of a record has a state: `cut` (the deck
  continues in another record: build nothing), `abutment` (the runtime builds the
  abutment wall), `stairs` (the elevated end of a foot deck: the runtime builds stairs
  or a ramp) or `free` (end cap and railing: pier heads). A `road` deck names the road
  edge it carries. Pier lines (marina pontoons and jetties, which lie over water)
  become decks of kind `pier`, flat at y = 1.2 m, width 2.5 m; a pier mapped as a
  polygon is converted to a centreline and its width. Piers are not `surf`. Grip on a
  deck is that of `deckKind.surface`, because `world.surfaceAt` reports what lies under
  the deck (6.3 R10d).
- **`rail`**: railway track polylines with per-vertex formation height, cut like other
  polylines; each piece names its track in `roads.json` and its arc length along it.
  Station platforms are surface/barrier/prop data.

Every record that sits on a road refers to it as `(edge id, s in metres)` (5.6).

### 5.5 Far buildings

For the skyline beyond LOD1: one simplified outline per building **mass** (not per
footprint): at most 8 vertices in integer metres relative to the chunk's min corner,
with base height and prism height in integer metres, a tone (the palette id of the
mass) and the footprint area, so the runtime can filter per tier (thresholds in
Appendix A.5). Masses under 20 m² are omitted. One file per 2.5 km chunk,
`data/far/f_{cx}_{cz}.json`; records are sorted by 500 m tile with a flat table `tiles`
of rows `ix, iz, start, count` (stride 4), and within a tile by area descending, so a
tier's area threshold selects a prefix of each tile's range. A far building belongs to
the tile that holds its mass centroid. The runtime draws one mesh per chunk, writes a
per-vertex tile index (`ix + 25·iz`) and collapses masked buildings in the vertex
shader (4.8).
On Low each record is drawn as a 4-vertex oriented box without floor (10 triangles).

### 5.6 Graphs

**`roads.json`** — nodes `(x, z)` with flags (`worldEdge, ring, signal, garage`) and
edges with: end nodes a and b (the edge runs a→b, the digitisation direction),
polyline, class, name index, lanes forward/backward (no backward lane on a one-way
edge), speed limit (km/h), fitted carriageway width, flags (`bridge, tunnel, link,
roundabout, unpaved, private, deadEnd, narrow, garage, worldEdge, circuit, oneway`),
level, the resolved control of each direction (below), and optionally `y`: per-vertex
road-surface height in decimetres (the solved profile of 5.8) for every edge with the
bridge flag or level ≠ 0; absent means `world.heightAt`. Plus the name table, turn
restrictions (from `prohibited_transitions`), signal records, give-way/stop records,
crossing records, bus-stop records, and a `rail` section: the railway as whole tracks
with their heights and the stations along them, for the train and the maps.

There are 13 road classes: `motorway, motorwayLink, primary, secondary, tertiary,
unclassified, residential, livingStreet, service, driveway, parkingAisle, alley,
circuit` (the service subclasses, the motorway link and the circuit are classes of
their own, with the values of the table below in `manifest.classes.roadClass`).

A **directed edge** is `2·edge + dir` (`dir` 0 = travelling a→b, 1 = b→a). Each directed
edge carries one resolved `control`, what a driver meets at its end, so the AI looks up
a single value: `free`, `yieldRight` (junction of equal rank: give way to the right),
`giveWay`, `stop`, `signal`, `roundabout` (entering a ring), `end` (dead end, world
border, garage portal) or `noEntry` (the direction a one-way edge forbids). Turn
restrictions are pairs of directed edges (from, to); a mapped restriction that spans
more than two segments is stored as its last transition only.

Portuguese rules are encoded in the data, not guessed by the AI: drive on the right,
roundabouts anticlockwise with yield on entry, signals, stop and give-way signs,
otherwise the lower road class yields.

*Edge construction.* Take each drivable segment (classes motorway…service, minus the
exclusions in 5.8); clip to the world rectangle (a boundary node gets flag
`worldEdge`); positions are fractions of projected length (use `at`, not the connector
file). Nodes are (a) segment ends and (b) interior connectors referenced by at least
one other drivable segment. Additionally split, with a degree-2 node, at every
`between` boundary of level, `is_bridge`/`is_tunnel`, one-way, and at speed changes
over 10 km/h. Connectors shared only with footways do not split; they become crossing
records `{ edge, s }`. Edge id = index after sorting by (segment id, start fraction);
marks, give-way/stop, signal, crossing and bus-stop records refer to
`(edge id, s in metres)`. This yields about 16 900 edges and 10 000 junction nodes.

*Width, lanes and speed.* The data cannot supply them, so one table is used by both
`surf` and `roads.json` (carriageway width; lanes; default km/h):

- motorway: 9.5 m one-way, 2 lanes, 120
- motorway link: 5.0 m, 1 lane, 60
- primary: 7.0 m two-way 1+1, or 6.5 m one-way 2 lanes, 50
- secondary: 7.0 m 1+1, 50
- tertiary: 6.5 m 1+1, 50
- residential: 6.0 m 1+1, or 4.0 m one-way 1 lane, 40
- unclassified: 5.5 m, 50
- living_street: 4.5 m, 20
- service: 4.0 m (driveway 3.0, parking_aisle 5.0, alley 3.5), 20

Rules:

- Mapped `speed_limits` win. `width_rules` win only when ≥ 4.5 m.
- Per-name overrides live in `tools/pipeline/overrides/roads.json` (for example the
  two-way parts of Avenida Marginal: 2+2 lanes, 13 m).
- Corridor fit per edge: half-width = `clamp(min distance from centreline to non-canopy
  footprints − 0.3 m, 1.4 m, class half-width)`. A two-way edge fitted below 4.8 m total
  is flagged `narrow` (single shared lane).
- `roads.json` stores the fitted width.

*One-way.* One-way = a `denied` access restriction with `when.heading == backward` and
no mode/using/vehicle qualifier (travel allowed only in digitisation direction); split
the edge at `between` when present. Private = an `allowed` rule with
`recognized: ['as_private']`.

*Roundabouts* are detected geometrically. Polygonise drivable edges (split at
connectors); a face is a roundabout if `4πA/P² ≥ 0.85`, `12 m² ≤ A ≤ 12 000 m²`, and
every bounding edge is digitised anticlockwise. Its edges get flag `roundabout` and
one-way = digitisation direction regardless of access restrictions. Every other edge
ending on a ring node gets a give-way record on its approach. A unit test asserts
≥ 170 roundabout rings and zero two-way roundabout edges.

*Control records.*

- A give-way or stop point applies to traffic moving in its direction tag relative to
  segment digitisation (forward = towards the end); if absent, towards the nearer
  junction node. Stored as `{ edge, s, dir }`.
- Signals: cluster the signal points within 45 m; a cluster within 30 m of a node of
  degree ≥ 3 is a junction signal (phase groups by approach bearing, two groups);
  otherwise it is a pedestrian-crossing signal attached to the nearest crossing record.
- Bus stops snap to the nearest edge within 15 m and keep their side.
- Crossing records come from connectors shared with footways (above); the pipeline
  adds synthetic crossing records (flagged as such) at junctions where the pedestrian
  graph links pavements across a street and nothing is mapped.

*Circuit.* The circuit edges of 5.7 carry flag `circuit` and are excluded from traffic
and GPS routing.

**`paths.json`** — pedestrian nodes and edges with kind (`pavement, crossing,
promenade, path, steps, beach, plaza, underpass`) and width; pavements derived for both
sides of urban streets and linked across the street at real crossings and at junctions.
An `underpass` edge is drawn and walked as an at-grade crossing (5.8 case 3).

### 5.7 Places

- **`zones`**: named areas (locality / neighbourhood). `world.zoneAt(x, z)` = the
  containing `division_area` polygon of the smallest area, county polygons excepted;
  else the nearest division point within 800 m; else the containing county polygon
  (a fallback: it contains every land point and would otherwise always win). It
  returns the name shown on the HUD, or null.
- **`landmarks`**: curated list (id, kind, name, x, z, radius), coordinates verified
  against the data. Labels follow the originality rules of section 0: for the
  commercial and institutional kinds the data carries no name and the UI shows its own
  translated generic label. The buildings of a landmark are the `bld` records whose
  `ref` points at it (5.4); curation notes stay in the pipeline's sources.
- **`facilities`**: typed generic points without business names: hospital, police
  station, fire station, fuel, garage, supermarket, hotel, café/restaurant cluster,
  school, church, pharmacy, marina berth, beach, viewpoint, taxi rank, bus stop, train
  station, public square, car park.
- **`anchors`**: gameplay positions `{ id, kind, type, x, z, y?, heading, zone }`
  (`type` is the meeting-point type of a `meet` anchor, else none). Ids are
  stable content ids (4.11) whose prefix is the kind: `spawn.default`,
  `respawn.police`, `venue.nortada`, `meet.station`, `activity.circuit_grid`. Anchors
  that lie on a deck carry an explicit `y`. Kinds: `spawn`, `respawn`, `venue`, `meet`,
  `activity`. Safehouses and purchasable properties are `venue` anchors.
  - Anchors are authored as hints in `tools/pipeline/overrides/anchors.json`
    (`{ id, kind, lat, lon, radius, type, footprint }`, taken from
    `docs/GAME_DESIGN.md` section 9) and resolved by the pipeline against the data; the
    pipeline fails when a hint cannot be resolved.
  - `venue` anchors hold the invented structures of the story. From the hint point the
    pipeline searches within `radius` for the nearest position where the venue's
    footprint rectangle plus a 2 m apron (a) lies on vacant public ground (surface
    classes 0, 5, 6, 9, 11, 12, 13, 20 or 22; never carriageway, garden/yard or water),
    (b) has no real building footprint within 15 m of its outline, and (c) is within
    30 m of a non-private drivable edge, which sets its heading. The structure is
    emitted as a `bld` record with the venue flag (or, for a boat, as a `props` record
    on a `pier` deck) and drawn by the `landmarks` system.
  - `meet` anchors are mission markers and meeting points. `type` is one of `square,
    carpark, viewpoint, beach, quay, layby, garden, forecourt`; the pipeline snaps the
    hint to the nearest public feature of that type (plaza polygon, parking polygon,
    mapped viewpoint, beach polygon, harbour concrete, public park, station forecourt)
    and rejects any position on surface class 15 (garden/yard) or inside a building.
- **Circuit.** The circuit does not exist as a road feature in the data. It is authored
  data: `tools/pipeline/overrides/autodromo.json` holds a closed centreline (lat/lon,
  about 4.2 km, traced between the paired guard rails and around the shingle polygons)
  with width 12 m, plus the pit lane. The pipeline paints it as class 21, grades it
  like a road, emits it in `roads.json` as edges with flag `circuit`, and adds a
  landmark `autodromo` labelled "Autódromo". Service segments inside the fence are kept
  as service roads.

### 5.8 Grade separation

291 crossing points have no shared connector (151 drivable × drivable at 42 sites,
10 road × rail, 81 road × footway, 31 footway × rail). Cases are evaluated per edge part
after splitting at level/flag `between` boundaries:

1. Service-class parts with level < 0 or `is_tunnel`: dropped from surfaces and graphs;
   the edge ends at the portal with flag `garage`.
2. Non-service tunnel/covered parts with nothing above that lie inside a footprint: cut
   a carriageway-wide passage out of the building.
3. Pedestrian tunnels: no geometry; `paths.json` edge kind `underpass`, drawn as an
   at-grade crossing of the road or rail.
4. Bridge spans with nothing crossing beneath: plain graded terrain, no deck — except
   a span over the sea (one case: the avenue across the Santa Marta cove), which gets a
   `road` deck and the `bridge` flag.
5. Footbridges over a way: deck kind `foot` over the `is_bridge` span, 5 m clear,
   runtime stairs/ramps, no terrain change.
6. Drivable or rail crossings (about 44 sites): deck = the `is_bridge` span of the
   upper way (or the part of the upper way over a tunnel span), extended to at least
   lower corridor width + 2 × 8 m. The deck profile is the straight chord between its
   end heights. Terrain under the deck is graded to the lower way only. Abutment walls
   are runtime geometry, never height-field slopes. The upper edge is split at the
   two ends of the deck span (not only at the `is_bridge` boundaries), and the part on
   the deck carries the `bridge` flag and `y`, so `roads.heightAlong` never dips to the
   terrain under a deck.
7. Profiles: solve offsets from the smoothed DEM for both ways on the graph, minimising
   `Σ w·offset²` subject to `z_upper − z_lower ≥ 6.5 m` (3.5 m over footways). Weights:
   motorway and rail 10, primary 3, others 1. Maximum grade: motorway and rail 4 %,
   primary 6 %, others 10 %. Skip where the DEM already gives the clearance.

Deck polylines extend 5 m into each abutment and match the graded terrain there within
± 5 cm. The solved profile is also stored on the road edges (`y`, 5.6), because
`world.heightAt` returns the terrain under a bridge.

### 5.9 `ctx.world` (WorldData) API — three-free, runs in Node

```
world.manifest, world.classes, world.bounds {xMin,xMax,zMin,zMax},
world.tileSize, world.tilesX, world.tilesZ
world.ids.<enum>.<name> → id    for example world.ids.surface.asphalt; the entry is
                                world.classes.<enum>[id]
world.toLocal(lat, lon) → {x, z}            world.toGeo(x, z) → {lat, lon}
world.heightAt(x, z) → m        exact height of the triangulated terrain (two triangles
                                per 5 m cell, diagonal from node (i, j+1) to node
                                (i+1, j), formula in 6.3 R4); negative under the sea
world.normalAt(x, z, out) → [nx, ny, nz]    normal of that same triangle
world.coverAt(x, z) → coarse surface class of the NEAREST 5 m grid node (the cover
                      channel is node-registered: each node owns the 5 m square
                      centred on it)
world.surfaceAt(x, z) → fine surface class (below)
world.heightGrid (Uint16Array, value v ↔ v·0.02 − 100 m, index i + j·gridW),
world.coverGrid (Uint8Array, same index), world.gridW (2501), world.gridH (1901),
world.gridStep (5)
world.tileKey(ix, iz), world.tileAt(x, z) → {ix, iz}, world.hasTile(ix, iz)
world.loadTile(ix, iz) → Promise<TileData>  cached, decoded to absolute typed arrays;
                                            an EMPTY TileData when the tile has no file
world.roads  → RoadGraph: nodes, edges, names, edgesNear(x, z, r), nearestEdge(x, z, opts),
               nodeNear(x, z), route(from, to, opts) (A*), pointAlong(edge, s),
               heightAlong(edge, s) → m (edge.y when present, else heightAt)
world.paths  → PedGraph (same style); null until `await world.loadPaths()` resolves
world.places → zones, landmarks, facilities, anchors
world.zoneAt(x, z), world.streetAt(x, z), world.anchor(id)
world.loadFarChunk(cx, cz) → Promise<FarChunk>     world.loadChart() → Promise<Chart>
world.loadBackdrop() → Promise<Backdrop>           heights and land mask of backdrop.png
```

The decoded shapes (`TileData`, `RoadGraph`, `PedGraph`, `FarChunk`, `Chart`,
`Backdrop`, `places`) are defined in `docs/DATA_FORMAT.md`. The overview picture is not
data: `terrain` loads it with `ctx.assets.bitmap(world.manifest.terrain.overview.file)`.

`loadWorld({ baseUrl, fetchJson, fetchBytes })` builds it from `manifest.json`,
`height.png`, `roads.json` and `places.json`; everything else is loaded lazily by the
methods above. The browser passes `ctx.assets.json` / `ctx.assets.bytes`; Node tests
pass file readers. Tests against the fixture use `baseUrl = tests/fixtures/world/`.

`world.surfaceAt` reads a 1 m class grid per loaded tile (`Uint8Array`, 500 × 500, cell
(i, j) covering `[x0 + i, x0 + i + 1] × [z0 + j, z0 + j + 1]`), rasterised in
`src/world/data`: the grid is initialised with `coverAt` at each cell centre and then
painted with the tile `surf` polygons in painter's order (scanline fill, even-odd
holes). On a raised pavement (class 11) the walking and wheel surface is
`heightAt` + the class's `raise` (0.12 m). The grid is built lazily on the first query inside the tile; the
stream also builds it in a scheduler job right after `tile:enter`, so the per-wheel
path never pays for it. For a tile that is not loaded `surfaceAt` returns `coverAt`.
The terrain renderer plays no part in it, so grip is identical in Node tests, harness
runs and the full game.

PNG decoding is one shared implementation, `src/world/data/png.js`: parse chunks,
concatenate `IDAT`, inflate (browser:
`new Response(blob.stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()`;
Node: `zlib.inflateSync`), undo row filters 0–4. It supports exactly 8-bit RGBA or RGB,
non-interlaced.

`src/world/data/` also holds the three-free geometry builders shared by physics and the
renderers (positions and indices as typed arrays): `buildKerbMesh(tileData, q, world)`
(raised pavement top + kerb face), `buildDeckMesh(tileData, i, world)` and
`buildMarkOutline(tileData, i, world, maxStep)` (the outline or centre line of mark i,
built from its edge coordinates and draped with `roads.heightAlong`).

### 5.10 Pipeline stages and checks

Run with `.venv/bin/python tools/pipeline/run.py <stage…|all>`. Each stage declares its
name, dependencies and outputs, reads raw inputs and earlier stages' outputs, and
writes only `.cache/stage/<stage>/`. The stage protocol, the file layout under
`tools/pipeline/` and each stage's output layout are documented in
`tools/pipeline/README.md` by the first pipeline task. The table lists the work by
group; a group may be split into several stages, as long as the dependencies below
hold and only `assemble` writes under `data/`.

| stage | produces | reads |
|---|---|---|
| `dem` | DEM mosaic on the 5 m grid, sea mask, coast distance, backdrop heights | elevation tiles, `base/water` |
| `roads` | edges, nodes, fitted widths, roundabouts, one-way, control records, grade-separation cases and solved profiles | segments, connectors, infrastructure, buildings, `dem`, overrides |
| `buildings` | masses, party walls, inference, canopies, passages, far outlines | buildings, places, land use, water, `roads` |
| `terrain` | graded height field and cover raster (5.2) | `dem`, `roads`, land, land use, land cover |
| `surfaces` | `surf` polygons, kerbs, marks, decks, rail | `roads`, `buildings`, land, land use, water, infrastructure |
| `furniture` | props, barriers, trees, parking slots | infrastructure, land, `roads`, `buildings`, `surfaces` |
| `paths` | pedestrian graph | segments, `roads`, `surfaces` |
| `places` | zones, landmarks, facilities, anchors, venue records | divisions, places, `surfaces`, `buildings`, `roads`, overrides |
| `assemble` | everything under `data/`, the manifest, `overview.webp`, `chart.json`; enforces Appendix A.9 and strips names (section 0) | all stages |

`tools/pipeline/overrides/autodromo.json` is authored by its own wave-1 task;
`landmarks.json` (the curated landmark list of 5.7) and `buildings.json` (curated
floors and kinds of notable masses, located by coordinate) are authored by the tasks
that own the `places` and `buildings` stages.
`tools/preview/` renders 2D previews of any stage for QA. Pipeline unit tests
(`tests/unit/pipeline.*.test.mjs`, reading `data/`) assert at least: the roundabout
counts of 5.6, no land cell ≤ 0 and no sea cell ≥ 0, every record's `(edge id, s)`
within range, every anchor of `docs/GAME_DESIGN.md` present, and the budgets of
Appendix A.9.

## 6. Systems

Ids and paths are fixed here; `src/systems.registry.js` lists them in this order, which
is the init and update order (4.2).

| id | path | wave | what |
|---|---|---|---|
| `physics` | `src/physics/index.js` | 1 | Rapier world, all static colliders, queries, shared character controller, contact events, interpolation (6.3) |
| `debugworld` | `src/dev/debugworld.js` | 1 | throw-away flat-shaded world view for validating data; off once real renderers exist |
| `freedrive` | `src/dev/freedrive.js` | 1 | integrator-owned drive loop for the wave-1 and wave-2 builds (section 10); removed from the manifest when `player` lands |
| `environment` | `src/env/index.js` | 2 | clock, sun/moon, sky, clouds, weather, fog, environment capture, shadow configuration; writes `ctx.env`, creates no lights |
| `post` | `src/gfx/post.js` | 2 | composer of 4.4: AO, bloom, grading, AA, output |
| `terrain` | `src/world/terrain/index.js` | 2 | LOD0 quadrants (vertices on the 5 m nodes with the R4 diagonal), LOD1 tiles, far terrain chunks, the backdrop (`backdrop.png`, drawn outside the world rectangle and stitched to the far grid at the border), surface maps (6.4) |
| `ocean` | `src/world/ocean/index.js` | 2 | every water surface: the sea at y = 0, shore foam, pool and fresh-water basins and surfaces, wave height query |
| `buildings` | `src/world/buildings/index.js` | 2 | masses: extrusion, roofs, façade shader, canopies, LODs, far buildings |
| `flora` | `src/world/flora/index.js` | 2 | trees (placed + scattered forest), shrubs, grass |
| `vehicles` | `src/vehicles/index.js` | 2 | vehicle entities and dynamics (6.3 R9–R10); visuals in `src/vehicles/visual/` |
| `characters` | `src/characters/index.js` | 2 | procedural people, animation |
| `streets` | `src/world/streets/index.js` | 3 | kerbs, markings, crossings, signs, lamps, signals, shelters, barriers, decks with abutments and stairs, rail |
| `fx` | `src/fx/index.js` | 3 | particles, skid marks, decals, weather particles |
| `player` | `src/player/index.js` | 3 | on-foot and driving control, enter/exit, cameras |
| `traffic` | `src/ai/traffic/index.js` | 3 | moving traffic, parked cars, signal phases, the suburban train on the `roads.json` rail tracks |
| `peds` | `src/ai/peds/index.js` | 3 | pedestrians |
| `audio` | `src/audio/index.js` | 3 | WebAudio engine and synthesised content |
| `ui` | `src/ui/index.js` | 3 | HUD, tile map, menus, notifications, title flow, as specified in `docs/GAME_DESIGN.md` section 7 |
| `landmarks` | `src/world/landmarks/index.js` | 3 | hand-built landmark models and the invented venue structures (5.7) |
| `heat`, `police` | `src/gameplay/heat.js`, `src/ai/police/index.js` | 4a | heat level and police response |
| `combat` | `src/gameplay/combat/index.js` | 4b | health, weapons, damage, respawn, pickups |
| `missions` | `src/gameplay/missions/index.js` | 4a | mission runtime; content in `src/content/missions/` |
| `activities` | `src/gameplay/activities/index.js` | 4b | races, taxi, delivery, collectibles, stunts |
| `economy` | `src/gameplay/economy/index.js` | 4b | money, shops, garage, safehouses |
| `save` | `src/gameplay/save.js` | 4a | autosave triggers, manual slot, menu items (on top of 4.11) |
| `nav` | `src/gameplay/nav.js` | 4a | GPS route, waypoints |
| `map` | `src/ui/map/index.js` | 4a | the full map screen (chart style), legend, waypoint placing |
| `phone` | `src/ui/phone/index.js` | 4b | in-game phone |
| `radio` | `src/audio/radio/index.js` | 4b | generative music stations |

Ownership rules that cross systems:

- **Physics is the only creator of static colliders**: the terrain heightfield, building
  prisms, barriers, decks, kerbs, placed `trees` (trunk cylinder, radius from the
  species table in the manifest) and `props` (shape per type table). Renderers never
  create colliders. Scattered forest trees and shrubs have none. Kerb and deck geometry
  comes from the shared builders of 5.9, used by both `physics` and `streets`.
- **Water.** `ocean` draws every water surface. `terrain` paints class 1 as the sea
  bed. For each class 18 and 23 `surf` polygon in an LOD0 quadrant, `terrain` discards
  its fragments inside the polygon (water coverage channel, 6.4) and `ocean` draws the
  basin (floor 0.6 m below the rim height, vertical walls) and the water surface
  0.15 m below the rim. At LOD1 `terrain` paints those classes as flat water colour and
  `ocean` draws nothing for them. The terrain collider stays at rim height under pools
  and ponds (a 5 m grid cannot hold a basin): a character standing on class 18 or 23
  is drawn wading — its owner lowers the visual by the basin depth and limits it to
  walking speed — and vehicles simply cross at rim height.
- **Buildings and landmarks.** `buildings` skips `bld` records that carry a landmark or
  venue id; `landmarks` draws those. Their colliders are the ordinary building prisms.
- **Lights, renderer, camera projection, fog, environment objects** belong to core
  (4.4).

### 6.1 Cross-system contracts

**Physics (`ctx.systems.physics`)** — rules in 6.3; full API in
`docs/systems/physics.md`:

```
physics.RAPIER, physics.world
physics.GROUPS                     bit constants and packed group values of R6
physics.step()                     called by core only (R2)
physics.sync()                     refresh query state without advancing time (R7)
physics.raycast(origin, dir, maxDist, mask, opts) → { collider, tag, distance, point, normal } | null
physics.shapeCast(shape, pos, rot, dir, maxDist, mask, opts) → hit | null
physics.groundAt(x, z, fromY?) → y (R7)
physics.ensureAround(x, z, r) → Promise, resolved after the colliders exist and
                                   physics.sync() has run
physics.addInterpolated(body, object3D) / physics.removeInterpolated(body)   (R12)
physics.tag(collider, { kind, entity })                                      (R8)
physics.removeBody(body)           deferred to the end of the tick (R9)
physics.controller                 the shared character controller (R11)
physics.events                     EventBus: impact, contact:start, contact:stop (R8)
```

**Vehicle catalogue (`src/content/vehicles.js`).** Before wave 2 the integrator seeds it
with three complete entries (`hatch_a`, `van_a`, `scooter_a`); the vehicle-visual task
owns and extends it. Dynamics-only parameters live in `src/vehicles/tuning.js`
(dynamics-owned), keyed by class with per-id overrides.

```js
export const VEHICLES = {
  hatch_a: {                     // neutral id; display name only in src/content/names.js
    class: 'hatch',              // city | hatch | sedan | estate | suv | coupe | super |
                                 // classic | pickup | van | minibus | tuktuk | bus |
                                 // scooter | moto
    service: null,               // null | 'taxi' | 'police' | 'ambulance'
    base: null,                  // a service variant names the entry it inherits from
    wheels: 4,                   // 2 | 3 | 4 | 6
    dims: { length, width, height, wheelbase, trackF, trackR, wheelRadius, wheelWidth,
            groundClearance, overhangF, comHeight, comZ },
    mass,                        // kg, kerb weight
    power, torque, redline,      // kW, N·m, rpm
    drive: 'fwd',                // 'fwd' | 'rwd' | 'awd'
    gears: [/* forward ratios */], reverse, finalDrive, topSpeed,   // topSpeed in km/h
    seats: [{ x, y, z, door: 'L' }],   // hip points, driver first; door 'L' | 'R'
    spawnWeight, value, colors: [],
  },
};
```

Ids: `city_a, hatch_a, sedan_a, estate_a, suv_a, coupe_a, super_a, classic_a, pickup_a,
van_a, minibus_a, tuk_a, bus_a, scooter_a, moto_a`; service variants `taxi_a` (base
`sedan_a`), `police_a` (base `hatch_a`), `police_b` (base `suv_a`), `ambulance_a` (base
`van_a`). There are no maker names. `src/content/names.js` exports `VEHICLE_NAMES`
(id → display name; a variant shows its base's name) and `STATION_NAMES`; it is the only
file that contains them (the names are listed in `docs/GAME_DESIGN.md`).

**Vehicle frame.** Origin on the tyre contact plane at static ride height (y = 0), on
the centreline, midway between the axles; forward −Z, right +X. Front axle at
z = −wheelbase/2, rear at +wheelbase/2; wheel centres at (±trackF/2 or ±trackR/2, wheelRadius, z); the
nose is at z = −(wheelbase/2 + overhangF). `vehicle.body` translation and rotation equal
this frame (colliders and mass are offset; centre of mass = (0, comHeight, comZ), with
`comZ` negative toward the front). `spawn` and `setPose` x, y, z refer to this origin;
y defaults to the ground height. Wheel order: front to rear, left before right within
an axle: 4 wheels FL FR RL RR; 2 wheels F R; 3 wheels F RL RR; 6 wheels FL FR R1L R1R
R2L R2R.

**Vehicle visual (`src/vehicles/visual/index.js`).**
`createVehicleVisual(ctx, typeId, { color, plate, seed })` → `{ object3D, wheels:
[Object3D ×N] (wheel order above), setWheel(i, { steer, spin, travel }), setLights({
head, brake, reverse, indL, indR, siren }), setDamage(level 0..1), deform(localPoint,
localDir, amount), setOccupants(mask), lod(distance), dispose(), bounds }`.

- `setWheel`: `steer` in radians, positive steers right; `spin` is the accumulated
  rolling angle in radians, positive rolling forward; `travel` is suspension compression
  in metres from static ride height, positive toward the body.
- `setOccupants(mask)` takes a bit mask of seats that show a built-in dummy.
- The vehicles system adds and removes `visual.object3D`, calls `visual.lod(d)` at most
  once per frame and `dispose()` on despawn; the visual never touches the scene.
- The model is built with its nose at −Z.

**Vehicle entity (`ctx.systems.vehicles`).** `spawn(typeId, { x, y?, z, heading, color,
plate, parked })` → Vehicle. Dynamics follow 6.3 R9–R10; Rapier's
`DynamicRayCastVehicleController` is not used.

- `vehicle.setInput({ throttle, brake, steer, handbrake, horn, lights })`: throttle
  −1..1 (negative requests reverse, engaged below 1 m/s), brake 0..1, steer −1 left to
  +1 right, handbrake 0..1. The input is latched and consumed by `vehicles.fixedUpdate`
  (up to one tick, 16.7 ms, of latency).
- `vehicle.state`: `{ speed (m/s, signed), rpm, gear (−1, 0 or 1..n), slip: [per wheel],
  onGround, steerAngle, health 0..1, wrecked, inWater }`.
- `vehicle.body`, `vehicle.object3D`, `vehicle.type`, `vehicle.seats`, `vehicle.driver`,
  `vehicle.alive`, `vehicle.setPose(x, y, z, heading)`, `vehicle.despawn()`.
  `despawn()` is deferred to the end of the tick, emits `vehicle:despawn`, then sets
  `vehicle.body = null` and `vehicle.alive = false`; holders check `vehicle.alive`.
- A seat `{ x, y, z }` is the hip point: the origin of a character playing `sit` or
  `drive`, parented to `vehicle.object3D` with zero rotation.
- `vehicles.list`, `vehicles.nearest(x, z, r, filter)`.
- Events: `vehicle:spawn`, `vehicle:despawn`, `vehicle:wrecked`, and
  `vehicle:impact { vehicle, other, impulse, point, normal }` — impulse in N·s (peak
  per-tick contact impulse), other = tag object (`{ kind: 'vehicle' | 'character' |
  'prop' | 'static', entity }`), point/normal in world space or null, emitted at most
  once per pair per 0.25 s and only above `2·mass·9.81·h`.
- If the visual module is missing, a box stand-in is used so dynamics can be developed
  and tested alone.

**Characters (`ctx.systems.characters`).** `create({ seed, preset, outfit })` →
`{ object3D, height, play(name, { fade, loop, speed }), clipInfo(name),
setLocomotion(speed, turn), setPose(name), lookAt(point | null), attach(object3D, bone),
dispose() }`.

- Character frame: origin on the ground midway between the feet in standing clips, +Y
  up, facing −Z, metres, `object3D.scale` always 1 (size variation is in the skeleton;
  `height` 1.50–1.95 m). In `sit`, `drive`, `lieTowel` and `swim` the origin is the hip
  point.
- Clips are in place: there is no root motion and the caller moves `object3D`.
- `setLocomotion(speed, turn)` takes m/s and rad/s and blends idle, walk, run and sprint
  at reference speeds 0 / 1.4 / 3.5 / 6.0 m/s, scaling playback so feet do not slide.
- `play(name, opts)` returns a Promise resolving true when a non-looping clip ends (it
  then holds the last frame) or false if interrupted; `clipInfo(name)` returns
  `{ duration, loop }`.
- `setPose(name)` applies the clip's first frame immediately, with no blending and no
  per-frame cost (distant or parked figures).
- `lookAt` takes a world-space point. `attach` bones: `head, chest, hips, handL, handR,
  footL, footR`.
- The characters system advances every live character in its own `update` and selects
  LOD itself in `preRender`.
- Physics: character bodies are kinematic; they never exchange solver forces with
  vehicles. The character origin is the bottom of its capsule (6.3 R11).
- Clips: `idle, walk, run, sprint, jump, fall, land, turn, sit, drive, enterCar,
  exitCar, punch, aim, shoot, hit, knockdown, getUp, handsUp, cower, flee, phone,
  lieTowel, swim, tread, wave, talk`.

### 6.2 Events

Core set (fixed names; any other event a system adds is named `'<id>:<name>'` and
documented in its `docs/systems/` file):

`game:ready`, `game:progress { value, label }`, `game:pause { reason }`, `game:resume`,
`game:teleport { x, y, z, heading }`,
`quality:change { quality, prev }`, `i18n:change`, `gfx:resize { w, h, pixelRatio }`,
`input:context { context, prev }`, `input:lock { locked }`, `input:device { device }`,
`tile:enter { tile }`, `quad:lod { tile, q, lod, prevLod }`, `tile:exit { tile }`,
`time:hour { hour }`, `weather:change`, `player:spawn`,
`player:enterVehicle { vehicle }`, `player:exitVehicle { vehicle }`,
`player:zone { name }`, `player:street { name }`, `vehicle:*` (6.1),
`crime { kind, x, z, severity, witnessed }`, `heat:change { level, prev }` (level 0..5),
`mission:*`, `ui:notify { text, kind }`, `money:change`.

HUD and map elements whose data belongs to a system of a later wave (objective card,
heat row with its seen/search state and search bar, police markers and search zone,
weapon chip, station toast, result postcard and paper slips) are fed through setter
methods that `ui` and `map` define and document in `docs/systems/ui.md` and
`docs/systems/map.md`; the later system calls them with a null-check. `ui` and `map`
never import or poll a system that does not exist yet.

### 6.3 Physics rules

Binding for physics, terrain, streets, vehicles, characters, traffic, peds and police.
Every number here was measured against the installed Rapier 0.21.0 build, except the
tyre formulas of R10d, which are the required form with a computed stability bound.

**R1 Boot.** `import RAPIER from '@dimforge/rapier3d-compat'; await RAPIER.init();` (no
arguments; about 50 ms in the browser). The import-map target is in 1.2.

**R2 Step.** Gravity (0, −9.81, 0); `world.timestep = 1/60`; keep Rapier defaults
(`numSolverIterations` 4, `numInternalPgsIterations` 1, `maxCcdSubsteps` 1, `lengthUnit`
1). Per fixed tick the core runs: all `fixedUpdate(h)` → `ctx.systems.physics.step()`
(exactly one `world.step(eventQueue)`, then drain and emit events) → all
`postPhysics(h)`. No world sub-stepping. No CCD on vehicles or characters.

**R3 Terrain collider.** One heightfield for the whole world, created once in
`physics.init`, never streamed (about 150 ms one-off, about 30 MB):
`ColliderDesc.heightfield(gridH-1, gridW-1, heights, {x: xMax-xMin, y: 1, z: zMax-zMin},
HeightFieldFlags.FIX_INTERNAL_EDGES).setTranslation((xMin+xMax)/2, 0, (zMin+zMax)/2)`,
where `heights` is a `Float32Array(gridW*gridH)` with `heights[j + i*gridH]` = height at
pixel (i, j) (i along x, j along z). In Rapier's `heightfield(nrows, ncols, …)`, `nrows`
counts cells along z and `ncols` along x, and `scale` is the total extent centred on the
collider origin: the array is transposed relative to `world.heightGrid`. Never a terrain
trimesh. If the hosted smoke shows that Low-tier phones cannot afford the 30 MB, the
integrator switches physics to one flagged 100 × 100-cell heightfield per active tile
(0.1 ms each, seams verified clean) and records it in `docs/SYSTEMS.md`; nothing else
changes.

**R4 Triangulation**, shared by the collider, the LOD0 terrain mesh, `world.heightAt`
and `world.normalAt`. Cell (i, j) is split along the diagonal from node (i, j+1) to
node (i+1, j): triangles [(i,j),(i,j+1),(i+1,j)] and [(i,j+1),(i+1,j+1),(i+1,j)] (what
`THREE.PlaneGeometry(...).rotateX(-Math.PI/2)` produces). With u, v in [0,1] the
position in the cell along x and z:
`u+v <= 1 ? h00 + u*(h10-h00) + v*(h01-h00) : h11 + (1-u)*(h01-h11) + (1-v)*(h10-h11)`.
LOD0 terrain vertices sit exactly on the 5 m nodes (on Low, on every second node;
Appendix A.2).

**R5 Other static colliders.** Built by physics from tile data when a quadrant reaches
LOD0 (`quad:lod` to 0) and removed when it returns to LOD1, inside scheduler jobs of
priority 0: at most 3000 triangles per `createCollider` call (about 3 ms), one call per
yield. The records of a quadrant are the `qStart` ranges of the tile sections (5.4):
points by position, buildings by centroid, polylines cut at the quadrant lines. Every
trimesh uses `TriMeshFlags.FIX_INTERNAL_EDGES` (never `DELETE_BAD_TOPOLOGY_TRIANGLES`).
Never pass an empty mesh, NaN or an out-of-range index (wasm panic).

- Buildings: wall prisms from 1 m below base to eave plus a flat cap, one trimesh per
  125 m sub-chunk. Canopies have no collider.
- Barriers/walls: one cuboid per segment, thickness ≥ 0.2 m.
- Decks: trimesh ribbon on the deck profile, extended 5 m into each abutment, within
  ± 5 cm of the graded terrain there; in STATIC, tagged
  `physics.tag(collider, { kind: 'static', deck: deckKindId })` so wheels can find the
  deck's surface (R10d).
- Raised pavements/kerbs: trimesh (top + kerb face) in group KERB.
- Poles, trunks, signs: fixed capsules/cylinders in STATIC where the prop table marks
  them solid.

**R6 Groups.** `groups = ((membership << 16) | filter) >>> 0`; two colliders interact
when each one's membership intersects the other's filter. Collision groups and solver
groups are independent. Bits: TERRAIN 0x01, STATIC 0x02, KERB 0x04, VEHICLE 0x08,
CHARACTER 0x10, PROP 0x20, SENSOR 0x40.

- terrain: member TERRAIN; collision and solver filter 0xFFFF
- static: member STATIC; 0xFFFF
- kerb: member KERB; filter CHARACTER|PROP
- vehicle chassis: member VEHICLE; collision filter
  TERRAIN|STATIC|VEHICLE|CHARACTER|PROP|SENSOR; solver filter TERRAIN|STATIC|VEHICLE|PROP
- character capsule: member CHARACTER; collision filter
  TERRAIN|STATIC|KERB|VEHICLE|CHARACTER|PROP|SENSOR; solver filter PROP
- dynamic prop: member PROP; 0xFFFF

Query masks (membership 0xFFFF): wheel rays TERRAIN|STATIC|KERB|VEHICLE|PROP excluding
the own body; `groundAt` TERRAIN|STATIC|KERB; line of sight and shots
TERRAIN|STATIC|VEHICLE|CHARACTER|PROP; character controller
TERRAIN|STATIC|KERB|VEHICLE|PROP.

**R7 Queries.** `castRay`, `castShape`, the character controller and wheel rays see
colliders and body poses only as of the last `world.step()`; `world.timestep = 0` does
not refresh them. `physics.sync()` steps once with `world.timestep = 1e-9` and no event
queue, then restores 1/60. `ensureAround()` resolves after it; `ctx.stream.settle()`,
teleport, `vehicle.setPose` and spawn-on-ground call it.
`physics.groundAt(x, z, fromY = world.heightAt(x, z) + 2.5)` casts along the normalised
direction (1e-4, −1, 1.3e-4) (an exactly vertical ray misses the heightfield at 7.1 % of
the grid nodes) and returns `world.heightAt(x, z)` when nothing is hit. A ray from far
above lands on a building cap or a deck; the default `fromY` returns the road under a
deck. `physics.shapeCast` wraps `world.castShape(pos, rot, vel, shape, targetDistance,
maxToi, stopAtPenetration, flags, groups, ...)`.

**R8 Events.** Vehicle chassis, character capsules and dynamic props set
`ActiveEvents.COLLISION_EVENTS | ActiveEvents.CONTACT_FORCE_EVENTS` and
`setContactForceEventThreshold(2 * mass * 9.81)`. `physics.events` emits
`impact {a, b, impulse, point, normal}`: `impulse = event.totalForceMagnitude() * h`
(N·s); point and normal from `world.contactPair(c1, c2, (m, flipped) => ...)`, first
manifold with `m.numSolverContacts() > 0` (`m.solverContactPoint(0)` may be null;
`m.normal()` negated when flipped). a and b are the tags registered with
`physics.tag(collider, {kind, entity})`, else `{kind: 'static'}`. At most one impact per
collider pair per 0.25 s, keeping the largest (summing events overstates an impact).
Also `contact:start` / `contact:stop {a, b}` from `drainCollisionEvents`.

**R9 Forces, sleep, lifetime.** `addForce`/`addTorque` persist across steps: do not use
them. Apply F·h each fixed tick with `applyImpulse` / `applyImpulseAtPoint` /
`applyTorqueImpulse(..., false)`. `wakeUp = true` every tick prevents sleeping forever;
call `body.wakeUp()` only when an input or event requires it and skip per-body work
while `body.isSleeping()`. Can-sleep is set on the `RigidBodyDesc` only. Use the
`target` argument of `translation`/`rotation`/`linvel`/`angvel`/`worldCom`. Bodies are
removed only through `physics.removeBody`, from physics' deferred queue at the end of
the tick; any call on a removed body is a wasm panic, so holders test `body.isValid()`.

**R10 Vehicles.** Custom raycast-wheel model on one dynamic body.

- a. Chassis collider: convex hull or cuboid of the body shell whose underside is
  ≥ 0.30 m above ground at rest (not the visual floor; with the visual's 0.15 m a
  braking car is stopped dead by a 12 cm kerb);
  `setMassProperties(mass, com, inertia, frame)` with the centre of mass at
  (0, comHeight, comZ).
- b. Per wheel per tick: one `world.castRayAndGetNormal` from the hard point along
  chassis −Y, length rest + travel + radius, wheel-ray mask,
  `filterExcludeRigidBody` = own body. If the wheel had contact last tick and the ray
  returns nothing, reuse last tick's contact for that one tick.
- c. Suspension force along the contact normal:
  `N = clamp(k*x + c*vn, 0, 3 * static wheel load)`; vn is the closing speed along the
  contact normal from `body.velocityAtPoint`, never the per-tick change of ray length.
- d. Tyre forces in the contact plane, limited by mu(surface)·N with mu from
  `world.surfaceAt` at the contact and `ctx.env.weather.wetness` (`mu`/`muWet` of the
  surface class); when the wheel ray hits a deck collider the surface is the deck
  kind's `surface` class instead, because `surfaceAt` reports what lies under the deck
  (the lower road, or the sea under a pier). The forces are applied in
  one-tick-implicit form. Lateral:
  `Fy = -sign(vLat) * min(curve(alpha)*N, |vLat|*mw/h)`,
  `alpha = atan2(vLat, max(|vLong|, 2))`, mw = mass × static load share. Longitudinal,
  with wheel spin w as JS state and inertia Iw:
  `w1 = w + (Tdrive - Tbrake)*h/Iw; Fx = clamp((w1*r - vLong) / (h*(r*r/Iw + 1/mw)), -mu*N, mu*N); w = w1 - Fx*r*h/Iw`.
  `state.slip[i] = (w*r - vLong)/max(|vLong|, 3)`. Explicit integration of slip-ratio or
  slip-angle forces is forbidden (unstable at 60 Hz below 71 m/s).
- e. Acceptance tests (`tests/unit`): braked car on a 15 % slope moves < 2 cm in 10 s;
  no lateral-velocity sign flipping while rolling at 1.5 m/s; 12 cm kerb at 100 km/h
  gives < 1 g vertical; a parked car sleeps within 2 s.
- f. Parked vehicles spawn at their analytic rest height and are put to sleep with
  `body.sleep()`; they wake by contact. A vehicle is dynamic only inside a quadrant at
  stream LOD0; elsewhere traffic moves it on rails along `world.roads`, at
  `world.roads.heightAlong`.

**R11 Characters.** Capsule `ColliderDesc.capsule(height/2 − 0.30, 0.30)` (half-height
of the cylinder part, radius; `capsule(0.55, 0.30)` for a 1.70 m character), offset so
the body translation is the capsule bottom, on a `kinematicPositionBased` body. One
shared controller: `world.createCharacterController(0.02)`,
`enableAutostep(0.35, 0.2, false)`, `enableSnapToGround(0.3)`,
`setMaxSlopeClimbAngle(45 deg)`, `setMinSlopeSlideAngle(50 deg)`. Per tick:
`computeColliderMovement(collider, delta, undefined, characterQueryGroups)`,
`computedMovement()`, `computedGrounded()`, `body.setNextKinematicTranslation(p)`. Only
the player and at most 8 NPCs use the controller (it costs about 40 µs per character
per tick); other pedestrians move along `world.paths` at `world.heightAt` (+0.12 on
raised pavement) with `setNextKinematicTranslation`. Vehicle–character contact never
goes through the solver (R6): on `contact:start` between VEHICLE and CHARACTER above
2 m/s relative speed, the character's owner system knocks it down.

**R12 Interpolation.** `physics.addInterpolated(body, object3D)`: physics stores
previous and current pose in its `postPhysics` and in its `update` (first in the frame)
writes lerp/slerp(prev, curr, `ctx.time.alpha`) to the object; `setPose`/teleport sets
prev = curr. Game logic reads bodies; cameras and visuals read object3Ds.

### 6.4 Surface maps (terrain)

The terrain renders the fine surface classes from textures built at runtime from the
tile `surf` polygons.

- **Unit:** the 250 m quadrant. Resolutions per tier and distance are in Appendix A.6
  (1024 × 1024 = 0.244 m per texel near the focus, 512 × 512 for other LOD0 quadrants,
  one 256 × 256 per LOD1 tile).
- **Coverage texture:** RGBA8, linear with mipmaps, anisotropy 4. R = carriageway
  family (classes 10, 20, 21, 25), G = hardscape family (11, 12, 13, 14, 17, 24),
  B = water and pool (18, 23), A = sand, rock and dune (2, 3, 19).
- **Id texture:** RG8, NEAREST, quarter resolution. R = hard class id, G = natural
  class id. It is filled from the tile's 1 m class grid (5.9) by nearest sampling, never
  from a canvas (anti-aliased fills would blend ids); where the top class is not
  natural, G is the coarse cover class of the cell.
- **Shader:** selects the family with
  `smoothstep(0.5 - fwidth(c), 0.5 + fwidth(c), c)` and takes material parameters from
  a 26-entry class table. Class ids are never linearly filtered. Terrain adds at most
  6 samplers of its own (phones expose 16 texture units).
- **Rasterisation:** Canvas2D path fills in painter's order, one channel colour per
  family, uploaded per quadrant through `ctx.scheduler` (no single upload above
  4.2 MB). A 2D canvas stores premultiplied alpha, so alpha cannot carry data: draw two
  opaque canvases (`getContext('2d', { alpha: false })`) — one with R, G, B for the
  first three families, one with the fourth family in R — filling every polygon on
  both (black where it does not belong, so later polygons erase earlier coverage), and
  merge them into the RGBA8 texture with one GPU copy pass. The canvas is never read
  back.
- **Memory** budget in Appendix A.6.

`world.surfaceAt` (5.9) does not depend on these textures.

## 7. Look and feel

**Realism target:** physically based lighting with a believable Atlantic sky, soft
long shadows, haze towards the horizon, sun glitter on a turquoise-to-deep-blue sea,
wet roads after rain, lit windows and street-lamp pools at night. The built environment
must read as Portuguese: whitewashed and pastel walls (white, cream, pale yellow, pink,
ochre, sky blue), limestone window frames, terracotta tile roofs with hips, azulejo
tiled façades on some old-town buildings, black-and-white calçada pavements (wave
pattern on plazas), umbrella pines, palms, bougainvillea colour, villas behind white
walls, apartment blocks with balconies, modern glass on hotels.

**Performance rules.** The budgets are in Appendix A.7; they are whole-frame
`renderer.info` totals, reported by `stats()` separately for the shadow, main and post
stages.

1. Static merged geometry: each system owns one `THREE.BatchedMesh` per material for
   all active tiles (quadrant or tile enter = `addGeometry` + `addInstance`, leave =
   `deleteInstance` + `deleteGeometry`, `optimize()` run through `ctx.scheduler`;
   `sortObjects = false`; `perObjectFrustumCulled = true`; capacity sized from the
   manifest maxima), not one `Mesh` per tile. A `BatchedMesh` draws all its geometries
   in one call per pass and culls per geometry.
2. Repeated objects: one world-global `InstancedMesh` per (type, LOD) with a capacity
   knob; tiles own slot ranges; never one `InstancedMesh` per tile.
3. Share materials; no unique material per object. Every light source other than the
   sun, the hemisphere light and the pool is emissive or a sprite (4.4).
4. Shadow casters follow the shadow policy of 4.4 (distance limit and proxy ranges).

**UI direction:** our own identity, drawn from the place: cobalt azulejo blue, calçada
black and white, terracotta, sea turquoise, and the flat lithograph style of 1930s
"Costa do Sol" travel posters. Condensed road-sign lettering for numbers and labels.
The signature elements are the **tile map** (a square map panel framed like a cobalt
azulejo tile, drawn in nautical-chart colours), the **heading tape** with the heat row
of blue siren-lamp pips under it, **postcards** for notifications and mission results,
and **paper slips** for arrests and hospital discharges. Exact positions, sizes and
behaviour are in `docs/GAME_DESIGN.md` section 7 and are binding for `ui`, `map` and
`phone`. The HUD and menus are DOM/CSS/SVG inside `ctx.uiRoot` (plus 2D canvases for the
maps); they add no WebGL draw calls.

## 8. Game design

See `docs/GAME_DESIGN.md`: story, cast, missions, activities, economy, heat and police
behaviour, vehicles and their display names, radio stations, and the HUD and screen
mock-ups (the controls are in 4.5). It is frozen before wave 2 starts; later changes go through the
integrator. Missions and activities reference places only by anchor id (5.7); content
lives in `src/content/`.

## 9. Testing and debugging

- **Unit tests** (`tests/unit/<system-id>.<topic>.test.mjs`, run with
  `node --test "tests/unit/*.test.mjs"` or `npm test`; Node 22 does not accept a
  directory argument): pure
  logic — data decoding, graphs and routing, physics invariants (Rapier runs in Node),
  mission state machines, and the repository checks named in this document (import
  specifiers, `localStorage` use, `data-cdn`, i18n completeness, src file count).
- **Harness** (`tests/harness/index.html?sys=a,b,c&…`): boots the core with only the
  listed systems plus `debugcam`. This is how you develop a system without being broken
  by someone else's half-written module. Query parameters (local only): `sys`,
  `quality`, `seed`, `time` (hours), `weather`, `at` (`x,z` or an anchor or landmark
  id), `world` (`data` or `fixture`), `test=1`.
- **E2E** (`tests/e2e/<system-id>.<topic>.mjs`, helpers in `tests/e2e/lib/`). Chromium
  runs WebGL2 on software rendering (ANGLE/SwiftShader, no launch flags): one browser
  at 1280 × 720 needs about 135 ms per frame for a 204 k-triangle scene, and three
  times that when eight browsers run at once. Never wait on wall-clock time: drive
  frames explicitly.
  - `tests/e2e/lib/browser.mjs` obtains Playwright with
    `createRequire(import.meta.url)('playwright')` (it is installed globally and a plain
    `import 'playwright'` fails) and exports `launch()`; test scripts never import
    Playwright themselves.
  - `launch({ task, sys, at, time, quality, viewport })` returns
    `{ page, game, shot(name), close }`. It starts its own server on port 0, holds a
    machine-wide semaphore of 3 browsers (lock directories under
    `os.tmpdir()/marginal-e2e`), defaults to viewport 640 × 360 and `quality=low`, sets
    all Playwright timeouts to 180 s and closes the browser in `finally`.
  - A test fails on `pageerror`, on any `console.error`, and on a non-empty
    `__game.errors`; the lib filters no messages. It fulfils requests to the Google
    Fonts hosts with an empty stylesheet (an aborted request would log a console
    error).
  - Rules for agents: one browser per agent at a time. Functional tests render at most
    20 frames. Look-review screenshots are 1280 × 720, at most 8 per run, saved to
    `tests/out/<system-id>/`. Use `page.screenshot` only; code that reads the canvas
    back (photo mode, pause blur) must render and read in the same task, because the
    drawing buffer is not preserved.
- **Hosted mode.** `tools/serve.mjs --hosted` serves the game the way the host does: it
  sends a Content-Security-Policy modelled on the host's (script sources limited to the
  page's own files, inline scripts and the library root, plus `'wasm-unsafe-eval'`) and
  `Access-Control-Allow-Origin: *`, serves `.mjs` as `text/javascript`, wraps the game
  in an `<iframe sandbox="allow-scripts">` shell (opaque origin: storage throws, pointer
  lock and fullscreen are refused, relative fetches need the CORS header) and exposes
  `node_modules` under a fake `/npm/<pkg>@<ver>/` root addressed with `?cdn=`. One e2e
  test, `tests/e2e/core.hosted-sim.mjs`, boots and drives the game through it.
- **Debug API** `window.__game`: `ready` (Promise), `ctx`, `step(n, dt)`, `render()`,
  `settle()`, `teleport(x, z, heading)`, `view({ x, y, z, yaw, pitch })`, `setTime(h)`,
  `setWeather(kind)`, `setQuality(tier)`, `stats()`, `errors`, `host`, and
  `cmd['<id>.<name>'](…)` for commands that systems register with
  `ctx.debug.register('<id>.<name>', fn)`.
  - `step(n, dt)` runs n frames of the frame order of 4.2 WITHOUT rendering (exactly
    one fixed step per frame when `dt = 1/60`), including `frame` and `preRender`.
    `render()` draws one frame. `await settle()` as in 4.8 S7.
  - `stats()` returns `{ calls: { shadow, main, post }, triangles: { shadow, main,
    post }, programs, textures, geometries, gpuMB, bodies, ms: { [systemId]: … } }`.
  - `host` holds the results of core's host check (`src/core/hostcheck.js`): module
    loading, wasm compilation, relative JSON and PNG fetch, `EXT_clip_control`, and —
    after the first Play click — pointer lock, fullscreen, `AudioContext.resume` and a
    storage write. The debug overlay (`debugToggle`) shows them with `errors` and
    `stats()`.
- **Core delivers in wave 1:**
  1. `tests/harness/index.html` using the same boot code and import map as
     `index.html`.
  2. `sys=` as in 4.2, with `physics` and `debugworld` listed explicitly when needed.
  3. Default lights, fog, environment and a sky-colour background from `ctx.env`, so
     lit materials are visible with no environment system.
  4. `debugcam` as camera owner; `at`, `teleport` and `view` move it and the stream
     focus.
  5. With `test=1` or an explicit `quality`: no auto-tiering, no dynamic render scale,
     pixel ratio 1; with `test=1` also no rAF loop, and the scheduler runs only inside
     `settle()`/`flush()`.
  6. `__game` as above.
  7. `tests/e2e/lib` and `tests/e2e/run.mjs` as above; `tools/serve.mjs` with
     `--hosted`.
- **Look at your output.** Every visual task must render screenshots at several places
  and times of day and inspect them (open the PNG files) before declaring done. Compare
  against what the real place looks like; fix what looks wrong; repeat.
- Software rendering gives no meaningful frame rate. Judge performance by `stats()`
  against Appendix A.

## 10. Build waves

After each wave an integration pass wires the new systems into the manifest, runs the
whole game, fixes cross-system defects, updates `docs/SYSTEMS.md` and republishes
(`index.html`, `src/`, `data/`).

**Wave 0 — data contract.** `docs/DATA_FORMAT.md` already exists. One executor builds
the three-free loader in `src/world/data/` (`loadWorld`, `png.js`, tile decoding,
graphs and routing, `heightAt`/`normalAt`, `zoneAt`, the `surfaceAt` class grid, the
kerb, deck and mark builders), the class table `tools/pipeline/overrides/classes.json`
(section 2: the tables of `docs/DATA_FORMAT.md` 3.2) and a small fixture world in
`tests/fixtures/world/` in exactly that format, as specified in `docs/DATA_FORMAT.md`
section 15: 2 × 2 tiles of which the south-east one is empty sea (no file), a hill and
a slope, two-way and one-way streets, a roundabout, a signal junction, a road deck
over a street, a pier, a footbridge cut at a quadrant line, a rail line, kerbs, 12
building masses in 24 records (party walls, a mass spanning two tiles, a courtyard, a
canopy, a venue kiosk), a pool, trees, props, barriers, parking slots, zones and
anchors, plus `roads.json`, `paths.json`, `places.json`, one far chunk and
`chart.json`. All code
takes world sizes from `world.manifest`, never from the constants of section 3, so the
same code runs on the fixture and on `data/`.
*Exit:* unit tests in Node decode every record type of the fixture, check `heightAt`
against the R4 formula, route across the fixture graph and probe `surfaceAt`.

**Wave 1 — foundation.** In parallel, developed against the fixture:

- pipeline stages of 5.10 (one task per stage or group of stages), the authored
  `overrides/autodromo.json` (its own task), previews;
- core: everything in section 4 (including the three input providers, persistence,
  boot, frame behaviour, shell, i18n), `index.html`, `debugcam`, host check, harness,
  e2e lib, `tools/serve.mjs`;
- `physics`, `debugworld`, and the integrator's `freedrive` (in this wave it drives its
  own box body on the height field).

*Exit:*
1. `data/` is assembled within Appendix A.9; pipeline tests pass; previews reviewed;
   the loader runs on `data/` and on the fixture.
2. Walking skeleton: title card, Play click, a box car on the real height field with
   debugcam's chase camera, a speed readout, pause and resume — on keyboard, gamepad
   and touch, in both languages.
3. `core.hosted-sim.mjs` passes.
4. Hosted smoke, run by the orchestrator: the skeleton is opened in the viewer
   emulator with the two libraries copied beside the page as
   `npm/three@0.187.0/` and `npm/@dimforge/rapier3d-compat@0.21.0/` and
   `data-cdn="npm/"` set on the importmap script (for this check only, in a temporary
   copy; never committed), then published as `index.html`, `src/` and `data/` only. The `host`
   results (section 9) from the emulator and, where available, from the published page
   in Chrome, Safari and Firefox are recorded in `docs/SYSTEMS.md` under "Hosting".
   Wave 2 does not start until module loading and wasm compilation pass on the real
   host; if wasm is blocked the project replans, because there is no fallback physics.

`docs/GAME_DESIGN.md` is frozen and `src/content/vehicles.js` is seeded (6.1) before
wave 2 starts.

**Wave 2 — world and actors.** `environment`, `post`, `terrain`, `ocean`, `buildings`,
`flora`, `vehicles` (dynamics), vehicle visuals, `characters`. Each is developed in the
harness. From this wave on every stateful system implements `serialize`/`deserialize`.
*Exit:* free-drive build — a catalogue vehicle driven through the rendered town with
debugcam's chase camera and `freedrive`, through a full day and night; all four tiers
boot; `stats()` is within Appendix A.7 on High and Low at three reference spots (old
town centre, the Marginal seafront, the hills above the circuit); the R10e acceptance
tests pass; republished.

**Wave 3 — living town.** `streets`, `fx`, `player` and cameras, `traffic`, `peds`,
`audio`, `ui` (HUD and screens exactly as in `docs/GAME_DESIGN.md` section 7),
`landmarks` (first landmarks and all venue structures).
*Exit:* playable sandbox — walk, enter and leave vehicles, drive among traffic and
pedestrians that obey the road rules, with HUD, tile map, pause and settings, audio,
on keyboard, gamepad and touch, in both languages; `player` owns the camera and
`freedrive` is out of the manifest; republished.

**Wave 4a — game spine.** `heat` and `police`, `nav` and `map`, `save`, the `missions`
runtime plus missions 1–3 (chapter 1), which use only the verbs drive-to, escape and
deliver.
*Exit:* a new game plays missions 1–3 start to finish; continue works after a reload;
heat levels 1–3 produce the responses of the game design; GPS routes and the full map
work; republished.

**Wave 4b — full game.** `combat`, missions 4–12 and both endings, `activities`,
`economy`, `phone`, `radio`, more landmarks.
*Exit:* the story is completable to both endings; every side activity and the economy
work; republished.

**Wave 5 — QA and polish.** Scenario tests, performance against Appendix A on every
tier, visual review tours, device passes (a phone on the Low tier with touch; gamepad),
review of both languages, weather polish, onboarding, more landmarks, fixes.
*Exit:* release build published.

**Overrun contingency.** Scope is not reduced in advance. Only when a wave overruns,
cut in this order:

1. On-foot weapons and shooting: `combat` shrinks to health, knock-down and respawn,
   and the actions `aim`, `reload`, `weaponNext` and `weaponPrev` are removed.
2. Photo mode and the `'photo'` context.
3. Economy shops and garage (keep money and one safehouse).
4. The phone (fold contacts and the mission list into the map screen).
5. Activities other than races and delivery.
6. Radio beyond 2 stations.
7. The `ultra` tier.
8. Phones as a release gate: keep touch input working and reword 1.6 to "Low tier boots
   and drives on a recent phone; not a release blocker".

## Appendix A. Budgets

Every numeric budget and per-tier constant. Sections refer here instead of repeating
the numbers.

### A.1 Streaming rings

Distances from the focus to the nearest point of the rectangle; hysteresis 40 m.

| tier | LOD0 (250 m quadrant) ≤ | LOD1 (500 m tile) ≤ |
|---|---|---|
| low | 150 m | 500 m |
| medium | 300 m | 900 m |
| high | 350 m | 1100 m |
| ultra | 500 m | 1500 m |

Boot builds LOD0 quadrants first, then LOD1 tiles within 400 m (4.10). First play
waits only for `ctx.stream.playable` (the LOD0 quadrants and their colliders, 4.8 S7);
LOD1 building continues behind the title menu and after play starts.

### A.2 Terrain grids

| tier | LOD0 step | LOD1 step | far step | far terrain triangles (whole world) |
|---|---|---|---|---|
| low | 10 m | 25 m | 100 m | about 24 k |
| medium | 5 m | 10 m | 50 m | about 95 k |
| high | 5 m | 10 m | 25 m | about 380 k |
| ultra | 5 m | 10 m | 25 m | about 380 k |

Triangles: an LOD0 quadrant is 5 000 at 5 m and 1 250 at 10 m; an LOD1 tile is 5 000
at 10 m and 800 at 25 m. Skirt depth: LOD0 6 m, LOD1 12 m, far 25 m. Far terrain is
20 chunks of 2.5 km, frustum-culled, all-sea chunks skipped (the sea is 30 % of the
rectangle).

### A.3 Pixels and render targets

| tier | maxPixelRatio | maxPixels | scene target samples | post |
|---|---|---|---|---|
| low | 1.5 | 0.9 Mpx | — (direct to canvas) | none (tone mapping only) |
| medium | 1.25 | 1.5 Mpx | 0 | full chain |
| high | 1.5 | 2.3 Mpx | 0 | full chain |
| ultra | 2.0 | 4.2 Mpx | 4 | full chain |

`renderScale` 0.6–1.0 in steps of 0.1, at most one change per 2 s. Post memory at
1080p: about 60 MB without MSAA, about 180 MB with 4×.

### A.4 Shadows and lights

| tier | `sun.shadow.mapSize` | shadow distance D (`sun.shadow.camera.far`) | pool (spot + point) |
|---|---|---|---|
| low | — (`castShadow = false`) | none | 0 |
| medium | 1024 | 200 m | 2 + 2 |
| high | 2048 | 300 m | 4 + 4 |
| ultra | 2048 | 400 m | 4 + 4 |

Two cascades in one atlas; 67 MB at 2048, about 17 MB at 1024. Static geometry casts
only within D + 100 m of the focus; vehicles and characters cast within 60 m. Shadow
pass on High: ≤ 350 k triangles and ≤ 200 draw calls.

### A.5 Far buildings

| tier | minimum mass area | drawn as | masses in the world above the threshold |
|---|---|---|---|
| low | 250 m², and only within 3 km of the focus | 4-vertex oriented box, no floor (10 triangles) | at most about 4 000 in view (40 k triangles) |
| medium | 80 m² | outline prism | about 21 000 |
| high | 40 m² | outline prism | about 25 000 |
| ultra | 20 m² | outline prism | about 29 500 |

An outline prism of n ≤ 8 vertices is 3n − 2 triangles (walls and roof, no floor).

### A.6 Surface maps

Distance = from the focus to the nearest point of the quadrant.

| quadrant or tile | low | medium | high and ultra |
|---|---|---|---|
| LOD0 quadrant, distance ≤ 100 m | 512 × 512 | 1024 × 1024 | 1024 × 1024 |
| LOD0 quadrant, distance 100–150 m | 512 × 512 | 512 × 512 | 1024 × 1024 |
| other LOD0 quadrants | 512 × 512 | 512 × 512 | 512 × 512 |
| LOD1 tile | one 256 × 256 | one 256 × 256 | one 256 × 256 |

Texel sizes: 1024 = 0.244 m, 512 = 0.49 m, 256 per tile = 1.95 m. Memory with mips:
1024² 5.6 MB, 512² 1.4 MB, 256² 0.35 MB. Totals: about 80 MB on High
(9 × 5.6 + 15 × 1.4 + 24 × 0.35), ≤ 30 MB on Low. No single upload above 4.2 MB.

### A.7 Frame budgets

High tier (mid-range laptop GPU, 1080p, 60 fps):

- triangles ≤ 2.2 M in the main pass, ≤ 350 k in the shadow pass;
- draw calls ≤ 450 main + ≤ 200 shadow + ≤ 25 post;
- GPU memory ≤ 450 MB (`stats().gpuMB`);
- CPU ≤ 8 ms per frame for all systems, of which streaming ≤ 4 ms.

High main-pass draw-call allocation (sum 450): terrain 12, buildings 30, flora 30,
streets 45, landmarks 15, ocean + sky + environment 10, vehicles 130, characters 60,
fx 40, reserve 78.

Low tier (phone):

- triangles ≤ 400 k, draw calls ≤ 150, both whole-frame totals;
- GPU memory ≤ 160 MB;
- materials, environment map, shadows and post-processing restricted as stated in 4.4.

Low triangle allocation (sum 400 k): terrain 60 k, far terrain 25 k, buildings 130 k,
far buildings 40 k, flora 40 k, streets 25 k, vehicles 50 k, characters 20 k, other
10 k.

Medium must stay within the High budgets; ultra has no budget of its own.

### A.8 Scheduler and physics

- `streamBudgetMs`: 4 ms per frame in play, 12 ms per frame while loading; a job yields
  at least every 2 ms.
- `createCollider`: at most 3000 triangles per call (about 3 ms), one call per yield.
- Physics tick: ≤ 2 ms per 60 Hz tick with 40 driving cars, 80 sleeping parked cars and
  80 pedestrians (measured 1.55 ms); at most 9 characters on the character controller
  (the player + 8 NPCs).
- CPU memory: terrain heightfield about 30 MB; surface class grid about 250 KB per
  loaded tile.

### A.9 Data sizes and file counts

- `data/`: at most 48 MiB and 420 files; no file over 4 MiB except `height.png`.
- `src/`: at most 220 files.
- Publish batches: at most 256 files and 64 MiB per call.
- Tile files: the pipeline fails if any tile exceeds 600 KB and warns if all tiles
  together exceed 25 MB.
- `height.png` ≤ 6 MiB (warning above 4 MiB); `overview.webp` ≤ 1.2 MB; `chart.json` ≤ 400 KB; far chunks
  ≤ 4 MB in total. Expected: `roads.json` about 2 MB, `paths.json` about 3–4 MB,
  about 360 tile files, 20 far chunks.
- Save object ≤ 64 KB.

### A.10 Load time

- First-paint title card under 1 s.
- Playable in 6 s or less on desktop at 20 Mbit/s.
- Boot steps 1–4 transfer at most 8 MB (the libraries are 314 KB + 1 196 KB with
  brotli).
- Canvas text waits for fonts at most 1.5 s.
