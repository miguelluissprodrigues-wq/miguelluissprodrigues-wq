# MARGINAL — Costa do Sol · Architecture and build plan (v2)

This is the contract every contributor works from. Read all of it before writing code.

Companion documents:

- `docs/GAME_DESIGN.md` — story, cast, missions, activities, vehicles, and the HUD and
  screen mock-ups. Frozen before wave 2 starts.
- `docs/DATA_FORMAT.md` — the exact encoding of every record under `data/`, with one
  worked example per record. It exists before wave 0; the loader, the fixture world and
  the pipeline all implement it. Only the integrator changes it.
- `docs/PHONE.md` — what running on a phone asks of every system. Where it differs from
  this file or from `GAME_DESIGN.md`, it wins.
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
   `data/`. Plain modern JavaScript (ES2022), no TypeScript, no transpiler. The
   repository runs from `index.html` as it is, for development and for every test. Only
   the published page differs: it loads the code as a bundle that `tools/publish` makes
   from the same files (rule 8). Code must be readable by the next editor.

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
      `import()` may appear above it; preloads are injected from JS afterwards, by the
      page's second and last script, the classic `src/boot/start.js`
      (`data-mode="game"`, the default, or `"harness"`), which then imports
      `src/main.js`.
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
     Paths are relative to the repository root, except that paths beginning with
     `terrain/`, `tiles/` or `far/` — the form in which the data manifest writes file
     names — resolve against the data root (`ctx.assets.dataRoot`: `data/`, or the
     fixture). No `new Image().src = …`, no `<img src>` pointing at `data/`, no three.js
     loaders for own files. Data is never read back through canvas `getImageData` or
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

6. **Target browsers:** current Chrome, Edge, Firefox, Safari on desktop; on phones and
   tablets iOS 16.4 or later (Safari and in-app web views) and Android with Chrome 110 or
   later, with touch controls, in portrait and in landscape. The phone target binds in
   every wave. A phone starts on `low` or `high` (4.7). Reference device, budgets,
   layouts and the list of browser features to avoid: `docs/PHONE.md`, which is the
   contract.

   The phone parts of this document are built; `docs/systems/core.md` describes them.

7. **Everything procedural:** geometry, textures (canvas/shader generated), animation,
   audio (WebAudio synthesis). No downloaded art, models, sounds or fonts-as-files.

8. **Publishing.** One version of the hosted page may hold at most 512 files, so the code
   is published as a bundle. The package that `tools/publish` builds holds `index.html`,
   the import-map script, the bundled code and `data/` unchanged; never `node_modules`,
   `tests`, `tools` or `docs`. The two libraries stay external imports from the CDN
   (rule 2). Files are published in batches of at most 256 files and 64 MiB. The budgets
   of Appendix A.9 are enforced by the pipeline's `assemble` stage (data) and by the
   package build (the whole package). `docs/systems/publish.md` describes the build and
   the republish procedure once the tool exists.

## 2. Repository layout and ownership

```
marginal/
  index.html              page shell: importmap.js, inline first-paint title card, #app
  package.json            pinned deps (three, rapier); scripts serve, test, e2e
  docs/                   DESIGN.md (this), DATA_FORMAT.md, GAME_DESIGN.md, PHONE.md,
                          SYSTEMS.md, systems/<system-id>.md
  tools/
    pipeline/             Python world-data pipeline (run with .venv/bin/python)
      overrides/          authored inputs: classes.json, roads.json, autodromo.json,
                          anchors.json, landmarks.json, buildings.json, names.json
      qa.py               checks the sections of a data root against each other (5.10)
      list_names.py       lists every string that ships in a data root (5.10)
    preview/              2D map preview renderers for data QA; layer `data` draws an
                          assembled data root
    publish/              builds the package of the published page: the code as a bundle,
                          data/ copied (1.8, Appendix A.9)
    fixture/              generator of the fixture world (DATA_FORMAT.md section 15)
    serve.mjs             static dev server (and --hosted mode, section 9)
  data/                   GENERATED world data, committed (section 5); written only by
                          the pipeline's assemble stage
  src/
    boot/importmap.js     classic script (1.2)
    boot/start.js         classic script: preloads, then imports main.js (1.2, 4.10)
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
    lib/                  Node helpers shared by tests: node-world.mjs (loader from disk),
                          validate-world.mjs (DATA_FORMAT.md 13), physics-rig.mjs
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
  registry system) uses the id `world`; tests of the integrated build (the manifest,
  the catalogue, `freedrive`, the walking skeleton) use the id `game`. A helper that
  several test files share lives in `tests/lib/`, never in a `.test.mjs` file; each
  file there belongs to the task that owns its system.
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
ctx.game        Game: pause(reason), teleport(x, z, heading, y?), start, setSubject(fn),
                setCameraOwner(id), cameraOwner, phase, setQuality(tier),
                progress(value, label), reinit(), shell, buildSave(), applySave(save)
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

Every member, with signatures and examples, is documented in `docs/systems/core.md`;
this section fixes the contract and names what later sections rely on.

Each system receives a `ctx` object of its own. It inherits every member of the shared
one and has its own view of the one event bus, so that the handlers a system registers
through its `ctx.events`, at any time, are removed for it after `dispose()` or a failed
`init`. A system uses the `ctx` it was given: it does not compare it with another,
spread it or assign to its members. `ctx.flags.dev` is true when the page is served
from localhost.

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

**`init` and the scheduler.** `init` may await jobs it queued itself with
`ctx.scheduler.add(…)`: core runs the scheduler while an asynchronous `init` is pending,
also in test mode. Such jobs run before later systems exist and before any tile.
`init` never awaits `ctx.stream.settle()`, `ctx.game.teleport()` or `game:ready`: the
stream is frozen until every `init` has resolved (4.8 S3), so the boot would wait for
itself for ever. Everything that needs tiles is done in the tile events or after
`game:ready`.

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
the same hook every hook of that system is disabled so the rest keeps running (its
instance stays in `ctx.systems`; a system whose `import` or `init` failed is absent).
Systems must therefore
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
(6.3 R2). While paused only steps 1, 2, 4, 5, 6, 7 and 8 run, and `preRender` receives
`dt = 0`. A pause taken during a frame takes effect in the next frame.

**Camera owner.** `ctx.game.setCameraOwner(id)` names the one module allowed to write
`ctx.camera` (position, quaternion, fov); `ctx.game.cameraOwner` reads it. The owner
writes in `lateUpdate`; an owner that must move the camera while paused (photo mode, the
pause-menu orbit) writes in `frame`. Nobody else writes the camera, and nobody changes
near, far or the projection (4.4). The default owner is core's `debugcam`
(`src/dev/debugcam.js`, a core module, not a registry system): free-fly, plus
`ctx.debug.cam.follow(object3D | null)` chase mode, driven by `__game.view`. The
wave-1 and wave-2 builds drive with debugcam's chase mode and `src/dev/freedrive.js`;
`player` takes ownership in wave 3.

**Subject and start.** Whoever controls the player (`freedrive`, later `player`) calls
`ctx.game.setSubject(fn)` with a function returning `{ x, z, heading, y? }`: where the
player is. Core saves it as the start position of the next session and of a
re-initialisation (4.7, 4.11); without a subject it is the debug camera.
`ctx.game.start` → `{ x, z, heading, y? }` is the start place of this session, valid from
`init` on: the saved position, else the `spawn.default` anchor, in the harness the `at`
point. `y` is present when the place is an anchor (its deck height, or the ground) or a
saved subject that gave one, and absent for a bare `x,z` or a landmark. The controlling
system spawns there on `game:ready` and stands at `y` when it is given.
`ctx.game.phase` is `'loading' | 'title' | 'play' | 'failed'`.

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
  system (1 game hour = 2 real minutes, so one game day is 48 real minutes). A new game
  starts on day 1 at 18:30 in late June: late afternoon, the sun 28° high, the light
  graded warm.
- Pause is reference-counted. `const release = ctx.game.pause(reason)`; reasons are
  `'menu' | 'map' | 'photo' | 'blur' | 'hidden' | 'loading'`. `ctx.time.paused` is true
  while at least one reason is held. `game:pause { reason }` fires on the 0-to-1
  transition and `game:resume` on the 1-to-0 transition only. The phone does not pause.
  Any other reason throws; `release` may be called more than once;
  `ctx.game.isPausedFor(reason)` tells whether a reason is held.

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
  `TexturePass(sceneRT.texture)`, ambient occlusion, bloom, grading (linear),
  antialiasing, output last. Only the first is the library's own pass. The others are
  subclasses of `GTAOPass`, `UnrealBloomPass`, `ShaderPass`, `SMAAPass` and `OutputPass`
  with patched or replaced shaders; what was changed and why is in
  `docs/systems/post.md`. A patch throws when the library's text it expects is gone. The
  system installs itself with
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
  shadow map. The vehicle models use it from medium up for the reflection cube of the
  car the player drives: one small cube face a frame, of the street around it, counted
  as stage `aux` of `stats()`; which meshes it draws is a contract of names
  (`docs/SYSTEMS.md`, "Mesh names").
- Dynamic render scale changes in steps of 0.1, at most once every 2 s, because each
  change reallocates every target (4.12).

**Camera and depth.** Core owns the projection: `ctx.camera` near 0.3, far 60 000, fixed,
and fov 60 until the camera owner writes another (4.2; through `ctx.gfx.fovFor`, 4.12);
systems never change near, far or the projection matrix (the shadow range is
`sun.shadow.camera.far`). `reversedDepthBuffer: true` is always requested; on medium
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
  `ctx.env.ambientColor`, intensity `ctx.env.ambientIntensity`). While no `environment`
  system exists, core gives the hemisphere light, and its own gradient sky (`uEnvMap`,
  `scene.environment`), the brightness of `ctx.env.skyColor` with one twentieth of its
  colour, on every tier, so that the default shadows are neutral grey and not blue.
  With an environment system the hemisphere light takes `ctx.env.skyColor` itself and
  the captured sky is that system's.
- Core drives `sun` and `hemi` from `ctx.env` every frame, so any harness is lit. The
  environment system writes `ctx.env` and configures `sun.shadow` (`mapSize` and
  `camera.far` per tier from Appendix A.4; `radius` and bias are its knobs; Low:
  `sun.castShadow = false`); it creates no lights.
- The light set is fixed when the systems are initialised and changes only in
  `ctx.game.reinit()` (light counts are part of every lit program's cache key, so a
  change recompiles every material). `pool` is a fixed set of spot and point lights
  without shadows, always visible, intensity 0 when free. Its size is that of the tier
  the session booted in, or was last re-initialised in (Appendix A.4): a change between
  medium, high and ultra in play changes the shadow map and the render targets but
  keeps the pool. Systems call
  `ctx.gfx.lights.request({ kind: 'spot' | 'point', priority })` and get a handle with
  `set({ position, direction, color, intensity, distance, angle })` (vectors and
  colours are copied; intensity in candela, `angle` the half cone), `lit` (whether it
  holds a slot now) and `release()`; each frame the allocator gives pool slots to the
  highest-priority requests nearest the camera. A handle without a slot is simply dark.
- No other module may construct a `THREE.Light` or change a light's `visible`. All
  other light sources (street lamps, windows, signals, headlamp and tail-lamp lenses,
  sirens, distant headlights) are emissive materials driven by `uNight` or
  `setLights`, sprites, or additive glow / ground-pool decals.

**Shadow policy.** Shadow distance D per tier is in Appendix A.4. `castShadow` is true
only for geometry in quadrants whose nearest point is within D + 100 m of the focus;
LOD1 geometry beyond that never casts. Terrain receives only. Dense casters draw a
simpler shadow proxy instead of their visible triangles, in one of two ways:

- A mesh with a geometry of its own (instanced or not) keeps the proxy as an index range
  behind the visible triangles, selected with `geometry.setDrawRange` in `onBeforeShadow`
  and restored in `onAfterShadow` (vehicles).
- A draw range has no effect inside a `BatchedMesh`. Its proxies are a separate batch or
  pool that draws in the shadow pass only and makes no draw call in the main pass:
  buildings (walls, roof planes, balcony slabs) and trees (trunk plus an 8-triangle
  crown) do this.

Vehicles and characters cast within 60 m. Softness comes from `sun.shadow.radius`.

**Fog and environment.** Core creates `scene.fog = new FogExp2(…)` at boot from the
default `ctx.env` and updates it every frame; it is never null. Core rewrites three's
fog shader chunks once at boot, so that built-in materials mix fog before tone mapping,
in linear light and by true distance: the formula of `ctx.gfx.glsl.fog`, identical on
every tier (stock three applies fog after tone mapping, which on Low would not match
the custom shaders). On medium and above core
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
  `color = mix(color, uFogColor, 1.0 - exp(-pow(uFogDensity * distance(worldPos, uCamPos), 2.0)))`),
  `fogPars` (the uniform declarations `fog` needs) and `farPlane` (the last statement
  of a vertex shader).
- `ctx.gfx.litMaterial(params)` — returns a `MeshLambertMaterial` on Low and a
  `MeshStandardMaterial` otherwise (a `MeshPhysicalMaterial` when a parameter such as
  `clearcoat` or `transmission` needs it), dropping `roughness`, `metalness` and
  `normalMap` on Low. Systems create their lit materials through it.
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
    lights_fragment_begin, opaque_fragment`. Any other bare chunk name is refused. A
    target that is not a bare name is replaced as literal text; it must occur in one of the
    two shaders, otherwise compiling the material throws. This is how a material changes
    its normals (`'#include <beginnormal_vertex>'`).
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
  `ctx.gfx.requestSceneRender(opts)`, `ctx.gfx.sceneRT` — render path above. `sceneRT`
  is null on Low and a new object after a change of samples: re-read it on `gfx:resize`
  and `quality:change`. `requestSceneRender` is called from `preRender` in every frame
  the render is needed.
- `ctx.gfx.captureEnvironment(object3D)` — for the environment system: renders its sky
  into `uEnvMap` and, except on Low, refreshes `scene.environment`.
- `scene.background` is core's sky colour until an environment system with a sky dome
  sets `ctx.scene.background = null`; core then leaves it alone.
- `ctx.gfx.tileMask` — far-field hand-off texture (4.8): `set(channel, ix, iz, on)`,
  `get(channel, ix, iz)`, `texture`; `channel` is `'terrain' | 'buildings' | 'flora'`.
- `ctx.gfx.track(label, bytes)` / `ctx.gfx.untrack(label)` — every texture or render
  target larger than 256 × 256 is announced with `track` (label `'<id>.<name>'`) and
  released with `untrack`; `stats().gpuMB` = tracked bytes + the sum of geometry
  attribute `byteLength` (`renderer.info.memory` holds counts only).
- `ctx.gfx.stats()` — the render counters of the last drawn frame (section 9).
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

**Conventions between systems** (render order, light, height). They hold in the build and
every later system follows them:

- Transparent objects use a `renderOrder` of −99 or more, so that they draw after the sky
  (−100 and −101), and of 30 or more to show in front of vehicle glass, which draws at
  `TRANSPARENT` (30).
- Glow sprites use `depthWrite: false` and stay below an exposed brightness (value ×
  `ctx.env.exposure`) of 4 by day; brighter ones are taken for the sun by the bloom.
- `uFogColor` follows the camera: read it from `ctx.gfx.uniforms` at draw time, never
  cache it. Glitter uses `ctx.env.sunDir`, which moves smoothly; the direction of the key
  light moves in steps.
- A system changes the post-processing in a layer named after itself,
  `post.set(values, { layer: '<own system id>' })`, and sets it again on `game:ready` after
  a tier change across Low.
- Boats and everything else that floats and is seen take their height from
  `ocean.drawnHeightAt(x, z)`; game rules take `ocean.heightAt`.
- Street surfaces (raised pavements, decks) use `terrain.surfaceMaterial(…)`. It already
  contains the wetness response: do not pass it to `registerMaterial`.
- Traffic leaves its rails only where `vehicles.solidAt(x, z)` is true under the vehicle and
  under both axles (6.3 R10f).

### 4.5 Input

Systems read **actions**, never keys.

```
ctx.input.axis(name) → number        ctx.input.down(name) → boolean (level)
ctx.input.pressed(name) / released(name) → boolean (edge)
ctx.input.look → { dx, dy }          ctx.input.context    ctx.input.device
ctx.input.setBase(base)              ctx.input.push(context) → pop function
ctx.input.pointerLocked              ctx.input.requestLock() → Promise<boolean>
ctx.input.releaseAll()               ctx.input.glyph(action) → string for HUD prompts
ctx.input.base                       ctx.input.releaseLock()
ctx.input.does(code, action) → boolean      ctx.input.consume(code)
ctx.input.setPrompt('interact' | 'enterExit', active)
```

An unknown action name throws, and so do `pressed` and `released` of an axis. Details
and examples: `docs/systems/core.md`.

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
  `ctx.input.context` is the top and `ctx.input.base` the base; pops may come in any
  order. Event `input:context { context, prev }`. On every change, buttons currently
  held read as up until physically released, and edges are cleared.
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
  `input:lock { locked, expected }` (`expected` is true for a lock or unlock the game
  asked for, through `requestLock()` or `releaseLock()`) and `input:device { device }`.
- **Keys that need a user gesture.** Pointer lock, audio start and fullscreen are
  granted only inside a browser event, and an action read with `pressed()` in a frame
  hook is no longer inside one. For keys core therefore emits `input:key { code }`
  from inside the browser's `keydown` event, after the usual filters (no repeats, no
  modifiers, no form fields). `ctx.input.does(code, action)` tells what the key means
  in the current context, and `ctx.input.consume(code)` after acting on it keeps
  `pressed()` from reporting it again. Menus run keyboard Play and Resume from
  `input:key`; clicks and taps are browser events already; gamepad input gives no
  user activation, so lock and audio then wait for the next click or key.
- `ctx.input.setPrompt('interact' | 'enterExit', active)` tells core that a prompt is
  on screen; on foot the touch button for it appears only then.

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
PHOTO
  move KeyW / KeyA / KeyS / KeyD · look mouse, Arrow keys
  up Space (jump) · down KeyC (crouch) · confirm Enter, NumpadEnter
  back Escape, Backspace · pause KeyP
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
2. An unlock the game did not ask for (Esc, focus loss:
   `input:lock { locked: false, expected: false }`) opens the pause menu. Resume
   re-locks inside its click; on refusal stay in drag mode and retry on the next canvas
   click. While the pointer is free and has not been refused, the first canvas click
   only takes the pointer: it is not an `attack`.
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

In the photo context: sticks move and look, RB up, LB down, A confirm, B back.
D-pad and LS drive the menu actions, repeating after 350 ms and then every 120 ms.
Sticks: radial dead zone 0.18, rescaled. Triggers: (value − 0.06) / 0.94. A button
counts as pressed above 0.5.

Touch (owned by `src/core/input/touch.js`, which creates `#touch` inside `ctx.uiRoot`;
shown only when the device is `'touch'` and the context is foot or vehicle):

- Pointer Events tracked by `pointerId` with `setPointerCapture`; canvas and overlay
  have `touch-action: none`; `html` and `body` have `user-select: none;
  -webkit-touch-callout: none; overscroll-behavior: none`.
- **Where the controls are.** In the wide layout (4.12) they overlay the lower corners of
  the view. In the tall layout they lie in the **deck**, a solid band below the view that
  never covers it: stick or steering on the left, pedals or foot buttons on the right, and
  a row of small buttons (horn, camera, enter or exit, pause, map) along its top edge.
  Sizes and the full arrangement: `docs/PHONE.md` §2, which overrides this section: the
  floating steering stick of earlier versions is replaced by the driving controls of its §3.
- **Driving.** The default scheme `buttons` has two steer buttons under the left thumb,
  with eased steering, and an accelerate and a brake pedal (reverse when stopped) under
  the right one. The scheme `stick`, chosen in the menu, has a fixed horizontal slider for
  analog steering (`docs/PHONE.md` §3).
- **On foot.** A floating stick in the left 45 % of the control area (the right 45 % when
  left-handed), radius 56 CSS px: move, with sprint above 0.92 deflection. Buttons: jump, attack; interact and enterExit
  appear only while a prompt is active.
- Any other drag on the view: look.
- In the wide layout pause and map sit at the top right, left of the tile map
  (`docs/GAME_DESIGN.md` 7.17). No aim, crouch or reload on touch (auto-reload). Until
  `ui` places its tile map the two buttons sit 88 and 24 CSS px from the right edge; `ui`
  moves them with the CSS variables `--touch-pause-right` and `--touch-map-right` on `#ui`.
- Minimum target 48 CSS px, 56 for driving controls, 8 px between them; pad with
  `env(safe-area-inset-*)`. Fullscreen is not offered on touch devices.
- Every player-facing action has an on-screen control or a menu entry.

The three providers (keyboard/mouse, gamepad, touch) are part of wave-1 core. Rule for
every menu and prompt written later: it works with
`menuUp/Down/Left/Right/confirm/back` and with tap or click; nothing is hover-only.

### 4.6 Scheduler

`ctx.scheduler.add(generatorFunction, { priority, label, tile, q })` → Promise that
resolves with the generator's return value, or with `undefined` when the job was
cancelled. Lower `priority` runs first, then first come: 0 colliders; 1 LOD0 visuals,
and the LOD1 of a tile that lies within the LOD0 radius (4.8 S5); 2 other LOD1 visuals;
3 background (the default). `label` starts with the system id. A plain function counts
as a one-slice job. When a job throws, the error is recorded under the first part of
its label and the promise rejects.

- The scheduler runs queued generators for `streamBudgetMs` per frame (Appendix A.8:
  4 ms in play, 12 ms while pause reason `'loading'` is held) while the rAF loop keeps
  drawing. Inside the generator, `yield` often: at least once per building and per 2 ms
  of work. Never poll for an asynchronous result inside a job.
- A job given `{ tile }` is a tile job. The scheduler cancels tile jobs whose tile is no
  longer alive (4.8 S4).
- A job given `{ tile, q }` is a quadrant job: it is also cancelled whenever that
  quadrant changes LOD. The jobs queued for the quadrant before the change are
  cancelled right after the `quad:lod` handlers have run; a job that a handler queues
  for the new LOD stays. So a quadrant that goes 0 → 1 → 0 between two yields never
  completes two builds. `q` is therefore given only to work on that quadrant's LOD0,
  never to a part of the tile's LOD1.
- Cancelling calls `gen.return()` on a job that has started (dispose partial results in
  `finally`) and drops one that has not without running anything.
- `ctx.scheduler.flush()` runs everything to completion synchronously. It is for tests
  and for runs without an rAF loop only; it freezes the page for seconds.
- With `ctx.flags.test` the scheduler runs only inside `settle()` / `flush()`, and while
  an asynchronous `init` is pending (4.2).
- Also: `pending`, `tileJobs(filter?)` → count, `quadJobs(tile, q)` → jobs,
  `cancel(jobs)`, and `drain(promise, budgetMs?)`, which awaits a promise while running
  jobs where no frame loop does (`docs/systems/core.md`).

All tile mesh and collider generation goes through the scheduler.

### 4.7 Config and quality

`ctx.config.quality` ∈ `'low' | 'medium' | 'high' | 'ultra'`; event `quality:change
{ quality, prev }`. Each system keeps its own table of knobs per tier in its own file.
Core-owned knobs, with values in Appendix A: `renderScale`, `maxPixelRatio`,
`maxPixels`, `streamBudgetMs`, ring radii, far-field steps, shadow and light-pool sizes.
`ctx.config.get(key, fallback)` / `set(key, value)` hold player settings, persisted
under `marginal.settings` through `ctx.storage`; a change emits
`config:change { key, value, prev }`. `ctx.config.knobs` is the current tier's row of
core-owned knobs (`lod0Radius`, `lod1Radius`, `terrainStep1`, `terrainStepFar`,
`shadowMapSize`, `shadowDistance`, …; names in `docs/systems/core.md`). The tier is
changed with `await ctx.game.setQuality(tier)`, never by writing `ctx.config`: it
remembers the choice and ends auto-tiering; an unknown tier rejects.

- Initial tier: `low` if the unmasked renderer string matches
  `/SwiftShader|llvmpipe|Software/`; on a phone `high` when it reports six or more
  logical cores and a device pixel ratio of 3 or more, else `low`; otherwise `medium`. A
  crash guard starts the next session one tier lower when a tier just chosen or raised
  ended the last one (`docs/PHONE.md` §1). Core
  then steps the tier down or up from the measured frame time over the first 5 s
  windows of play (at most three windows; never up to `ultra`; thresholds in
  `docs/systems/core.md`). A player-chosen tier disables auto-tiering.
- Dynamic `renderScale` holds the target frame rate (range and step in 4.12).
- With `ctx.flags.test` or an explicit `quality` parameter: no auto-tiering, no dynamic
  render scale, pixel ratio 1.
- A tier change that crosses the Low boundary changes material classes and
  `scene.environment`, so core applies it with `ctx.game.reinit()`: pause with reason
  `'loading'`, `buildSave()`, `dispose()` every system in reverse order, create and
  `init()` them again in order, `applySave()`, `stream.settle()`, emit `game:ready`
  again, release. A re-created system that spawns on `game:ready` therefore spawns
  again, at `ctx.game.start` (the subject's last position, 4.2); `dispose()` really is
  called and must release everything. Other tier changes are applied by each system in
  its `quality:change` handler.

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
`ctx.stream.pinned`, `ctx.stream.quadRect(tile, q)` → `{ x0, z0, x1, z1 }`,
`ctx.stream.tileAt(x, z)` → the active tile or null, `ctx.stream.playable`,
`ctx.stream.ready`, `await ctx.stream.settle()`, `ctx.stream.hold(label)` → release
function, `ctx.stream.holds` → labels in force.

`src/world/stream.js` also exports three pure functions that systems and Node tests
import directly: `quadRect(tile, q, out?)`, `rectDistance(x, z, x0, z0, x1, z1)` →
metres from a point to a rectangle (0 inside) and
`tilesWithin(world, x, z, radius, out?)` → the in-bounds tiles within `radius`, nearest
first (`docs/systems/core.md`).

Events: `tile:enter { tile }`, `quad:lod { tile, q, lod, prevLod }`,
`tile:exit { tile }`, with
`tile = { ix, iz, key, x0, z0, x1, z1, data, alive, qlod: [lod of q0…q3] }`.
`tile:enter` means the data is available and every quadrant is at LOD1; systems build
their LOD1 representation of the whole tile on it, as four quadrant parts so each can be
hidden while its quadrant shows LOD0. `quad:lod` to 0 means build the LOD0 geometry of
that quadrant; `quad:lod` to 1 means remove it. `tile:exit` means release everything.
Within one update all exits come first; then tiles enter nearest first, each followed
at once by its `quad:lod` events.
Every section of `tile.data` except `surf` is sorted by quadrant, with `qStart` giving
the record range of each quadrant (5.4), so a `quad:lod` handler touches only its own
records.

Protocol:

- **S1.** Events fire for every in-bounds tile in the rings. A tile without a file gets
  an EMPTY `TileData` (all arrays length 0), never null; so does a tile whose file has
  failed to load three times, with the error recorded. `tile.data` is shared and
  read-only. The stream retains the data of active tiles in the loader's cache
  (`world.retainTile` / `releaseTile`, 5.9) and, after `tile:enter` of a tile with a
  file, queues the job `core.surfaceGrid` (priority 0) that builds its class grid.
- **S2.** Each activation delivers a NEW tile object with `tile.alive` (true from enter
  until just before `tile:exit` is emitted) and `tile.qlod`. Order per tile is always
  `tile:enter`, then zero or more `quad:lod`, then `tile:exit`; before `tile:exit` the
  stream emits `quad:lod` to 1 for every quadrant still at 0. A tile still fetching
  when it leaves the rings emits nothing.
- **S3.** Events are emitted only from `ctx.stream.update()`, which Game calls once per
  frame after the input poll and before the fixed steps. The stream is frozen until
  every system's `init` has resolved, so subscribing in `init()` never misses a tile;
  for the same reason `init` never awaits the stream, a teleport or `game:ready`
  (4.2).
- **S4.** Tile jobs are queued with `ctx.scheduler.add(gen, { tile, label })`, LOD0 work
  of one quadrant with `{ tile, q, label }`. The scheduler cancels the jobs of a tile
  that is no longer alive, and on every LOD change of a quadrant the jobs that were
  queued for it before the change, after the `quad:lod` handlers have run (4.6): a
  handler queues the new job and the old one never completes. A job needs no LOD
  check of its own after a `yield`. Only a system that rebuilds a quadrant at the same
  LOD (a debug view switching a layer) needs its own turn counter.
- **S5.** No holes: on `tile:enter` and `quad:lod`, a system keeps drawing its previous
  representation (far field or the other LOD) until the new one is complete, then swaps
  both in the same frame. On `tile:exit` it removes its meshes and re-enables its far
  field synchronously in the handler.
  The tile mask (below) has one bit per tile and channel, so the far field covers a
  whole tile until that tile's LOD1 is in the scene. **A system therefore shows an LOD0
  quadrant only when the LOD1 of its tile is in the scene**; a finished LOD0 quadrant
  stays hidden until then, or it would be drawn over the far field. So that LOD0 does
  not wait long, the LOD1 job of a tile within the LOD0 radius gets priority 1, the
  LOD1 of other tiles priority 2. In `tile:enter` every quadrant is still at LOD1; the
  distance tells:
  `rectDistance(focus.x, focus.z, tile.x0, tile.z0, tile.x1, tile.z1) <= ctx.config.knobs.lod0Radius ? 1 : 2`.
- **S6.** The terrain collider covers the whole world and is not streamed; all other
  static colliders are built per LOD0 quadrant through the scheduler (6.3 R3, R5).
- **S7.** `ctx.stream.ready` is true when no tile in the rings is pending, no tile job
  is queued or running and no hold is in force; other jobs do not count. `settle()`
  loops (await fetches, then let the scheduler drain) until that holds, then calls
  `ctx.systems.physics?.sync()` so queries see the new colliders even while the loop is
  paused. With `ctx.flags.test` or no rAF loop it drains with `scheduler.flush()`; in
  the running game it awaits the scheduler draining at the loading budget.
  - **Holds.** Work that is no tile job but that tests, screenshots and teleports must
    wait for — the far-field files of `terrain` and `buildings` above all — takes
    `const release = ctx.stream.hold('<id>.<what>')` and releases it in a `finally`.
    While a hold is in force `ready` is false and `settle()` waits (and with it every
    teleport and re-initialisation); the scheduler goes on. Releasing twice is
    harmless; a re-initialisation drops all holds; `ctx.stream.holds` lists the labels
    in force. A hold taken in `init` must not wait for `game:ready`, which in tests and
    re-initialisations comes after `settle()`.
  - `ctx.stream.playable` is the weaker gate used for first play; it does not wait for
    holds. It is true when every tile job of the tiles that hold an LOD0 quadrant
    around the focus is done — their LOD0 quadrants and, because of S5, their LOD1 —
    and `physics.ensureAround(x, z, 150)` has resolved. It stays true until the focus
    is pinned to another place.
- **S8.** The focus follows `ctx.camera` (sampled in `stream.update`) unless
  `ctx.stream.setFocus(x, z)` pins it; `setFocus(null)` unpins.
- **S9.** `await ctx.game.teleport(x, z, heading = 0, y?)` pauses the simulation (reason
  `'loading'`), pins the focus, awaits `stream.settle()`, awaits
  `physics.ensureAround(x, z, 80)`, emits `game:teleport { x, y, z, heading }` (whoever
  controls the subject — `player`, `freedrive` or `debugcam` — moves it synchronously
  in its handler), then resumes, and unpins the focus only after the camera owner's
  next `lateUpdate`, so the focus never samples the camera's old position. `y` in the
  event is the height to stand at: the `y` given, else the ground height
  `world.heightAt(x, z)`. A caller that teleports to an anchor passes the anchor's `y`
  (`teleport(a.x, a.z, a.heading, a.y)`), or an anchor on a bridge or pier ends on
  the ground below it. When a second teleport starts before the first has finished,
  only the last one emits. Nothing spawns before `game:ready`.

Far-field hand-off:

- Terrain grid steps and skirts per tier are in Appendix A.2. Far terrain is **one
  `BatchedMesh` with one geometry per 2.5 km chunk** (the same 5 × 4 chunks as far
  buildings), so it costs one draw call and is culled chunk by chunk; all-sea chunks have
  no geometry. Each chunk geometry is made of **one patch per 500 m tile, with a
  vertical skirt on all four sides of every patch**, because a masked tile ends inside
  a chunk and would otherwise leave a crack along its border. Every other terrain mesh
  (LOD0 quadrant, LOD1 part) has a skirt on all four borders too, so differently
  sampled neighbours never show a gap.
- `ctx.gfx.tileMask` is a core-owned 25 × 19 (tilesX × tilesZ) RGBA8 NEAREST
  `DataTexture` with uniforms `uTileMask`, `uWorldMin` (xMin, zMin) and `uTileSize` in
  `ctx.gfx.uniforms`. Channel R belongs to terrain, G to buildings, B to flora
  (`'terrain'`, `'buildings'`, `'flora'`). The mask has one bit per tile and channel,
  not per quadrant. A system sets its channel to 255 for a tile
  (`ctx.gfx.tileMask.set(channel, ix, iz, on)`) only after its own LOD1 mesh for the
  whole tile is in the scene, in the same job slice that adds the mesh, and clears it
  before removing that mesh.
- Far-field geometry is hidden per tile in the vertex shader, never by discarding
  fragments by world position (which is ambiguous on a tile border): far terrain and
  far buildings both carry a per-vertex tile index (`ix + 25·iz`, or the pair
  `(ix, iz)`), fetch the mask texel for it with `texelFetch` and collapse the vertices
  of a masked tile to one point.
- `debugworld` follows this protocol and is the worked model for the real renderers:
  "How it follows the tile protocol" in `docs/systems/debugworld.md`. It owns the
  `terrain` and `buildings` channels, so it never runs beside the real `terrain` and
  `buildings` systems.

### 4.9 Localisation

`ctx.i18n.register(namespace, { en: {...}, pt: {...} })`, `t('namespace.key', vars)`.
The namespace is the system id. Language from the player setting, else
`navigator.language` (`pt*` → `pt`), else `en`. Event `i18n:change`. Each module
registers its own strings in its own files. Also `ctx.i18n.lang`,
`setLanguage(lang)`, `has(key)` and `number(value, digits)`; the setting is
`core.language`.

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
1. `importmap.js`, then `start.js`: injected `modulepreload` for `three.module.js`,
   `three.core.js` and `rapier.mjs`, then `import(main.js)`. A module that fails to
   load is reported on the title card by `start.js`, because nothing else is alive.
2. In parallel: core creates renderer (WebGL2 check, error card if absent), scene,
   camera, lights, fog and environment; `RAPIER.init()`; `manifest.json`, then
   `height.png`, `roads.json` and `places.json` (`ctx.world = await loadWorld()`
   completes before any `init`); `Promise.all` over all system imports. Then systems
   are `init()`ed strictly one after another in manifest order, each awaited;
   `ctx.systems[id]` is set when its `init` resolves, so `init` may use peers earlier
   in the manifest only. Then `applySave()` (4.11). Progress 0–50 % (libraries 15,
   data 20, systems 15).
3. Core holds pause reason `'loading'` and focuses the stream on the start point (the
   saved position, else the `spawn.default` anchor; in the harness the `at` point:
   `ctx.game.start`, 4.2). Work runs in scheduler priority order (4.6): colliders, then
   the LOD0 quadrants together with the LOD1 of their tiles, then the LOD1 of the other
   tiles. The scheduler runs at the loading budget while rAF keeps drawing the title
   card. Progress 50–90 %, until `ctx.stream.playable` (4.8 S7; the LOD1 of the farther
   tiles continues after it).
4. `await renderer.compileAsync(scene, camera)` and two hidden frames. Progress
   90–100 %.
5. `game:ready` is emitted (in test mode only after `stream.settle()`); entities may be
   spawned only from then on. The title menu appears; the Play click, tap or key
   (`input:key`, 4.5) is the gesture for focus, pointer lock and audio, emits
   `core:play` and releases `'loading'`. `game:ready` is emitted again after every
   re-initialisation (4.7).
6. After play starts, at low priority: the rest of the LOD1 ring, `paths.json`,
   `chart.json`, far-building chunks nearest first, the overview and the backdrop.

Targets (Appendix A.10): title card under 1 s; playable in 6 s or less on desktop at
20 Mbit/s; steps 1–4 transfer at most 8 MB. The new-game start, the station forecourt,
lies about 100 m from a tile border, so a first boot loads four tiles (about 2 350
buildings); the targets assume that.

`ctx.game.progress(value, label)` sets the loading progress (0…1) and status line and
emits `game:progress { value, label }`; `label` is an i18n key.

**Shell.** Until the `ui` system exists, core's shell (`src/core/shell.js`) provides the
title card's Play button, the loading progress display, a minimal pause overlay
(Resume, the map credit), the "click to resume" card and the error cards, inside
`#shell` in `ctx.uiRoot`, in both languages, operable by keyboard, gamepad, touch and
click. `ui` calls `ctx.game.shell.release()` in its `init` and from then on owns those
screens; the inline first-paint card of step 0, its progress strip and the error cards
always stay with `index.html` and core. After `release()`, `ui` itself shows the title
menu while `ctx.game.phase === 'title'` and starts play with `ctx.game.play()` and
`ctx.game.hideCard()`; opens its pause menu on the `pause` action and on an unexpected
unlock (4.5); and shows "click to resume" on `core:interrupted { reason }`, resuming
with `ctx.game.resumeInterrupted()` from the click. Play and Resume run inside a
browser event (a click, a tap, or `input:key` for keys). The full hand-over list is in
`docs/systems/core.md`.

`ctx.game.shell.line(id)` → `{ set(text), remove() }` is a line of text at the top left
of the game for a readout before the HUD exists (`freedrive` shows speed, street and
zone with it); it is hidden under the title and while a menu or overlay is open.

### 4.11 Persistence

Core-owned and built in wave 1.

- `ctx.storage = { available, get(key), set(key, value), remove(key) }` is the only code
  allowed to touch `localStorage` (a unit test greps for it). Keys are prefixed
  `marginal.` (callers may omit the prefix); values are JSON; `set` returns whether the
  value was persisted. It falls back to an in-memory Map and never throws.
- A system may implement `serialize()` returning a JSON-safe object and
  `deserialize(data)`. From wave 2 on every stateful system does.
- Save object: `{ v: 1, t, systems: { [id]: { v, ... } } }`, at most 64 KB. Keys:
  `marginal.save.auto`, `marginal.save.1`, `marginal.settings`.
  `ctx.game.buildSave()` collects every system's `serialize()`; `ctx.game.applySave(save)`
  calls `deserialize` in manifest order. Core's own part is the start position
  `{ v, x, z, heading, y? }`, taken from the subject (4.2). `ctx.game.loadSave()` and
  `ctx.game.autosave()` read and write the automatic slot. The harness never reads or
  writes saves or settings.
- Each part carries its own integer `v` and migrates older versions; `deserialize`
  throws on a version it does not know. Unknown, newer or corrupt parts are ignored
  with one `ui:notify`; nothing crashes.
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

- DOM: `<div id="app">` (`100dvh` high) contains `<canvas id="game" tabindex="0">` and
  `<div id="ui">`. The fullscreen target is `#app`; the pointer-lock target is the
  canvas.
- Focus: every `pointerdown` inside `#app` that is not on a form control calls
  `canvas.focus({ preventScroll: true })`. The title Play click is the mandatory first
  gesture (`document.hasFocus()` is false at load and no key event arrives before it).
- Window blur: `input.releaseAll()` and `game.pause('blur')` in gameplay contexts.
- `visibilitychange` to hidden: `game.pause('hidden')`, autosave, and
  `ctx.systems.audio?.context.suspend()` (the audio system exposes its `AudioContext`
  as `context`, 6.1; core resumes it when the player resumes). There is never an
  auto-resume: core emits `core:interrupted { reason: 'blur' | 'hidden' }` and "Click to
  resume" is shown; the click calls `ctx.game.resumeInterrupted()`. Not applied when
  `ctx.flags.test`. While the tab is hidden during loading, loading waits, because it
  runs on animation frames.
- **Layout.** Core keeps two attributes on `#app`: `data-layout`, `"wide"` when the app box
  is at least as wide as high, else `"tall"`, and `data-touch`, present while the input
  device is touch. In the tall layout with touch the canvas and `#ui` take the box above
  the control deck (4.5); otherwise the whole box (`docs/PHONE.md` §2).
- Size: a `ResizeObserver` on the canvas `#game`, not on `#app`, drives
  `renderer.setSize(w, h, false)`, the camera aspect and event
  `gfx:resize { w, h, pixelRatio }`, which carries the size of the view. Skip rendering
  when w < 2 or h < 2.
- `#ui` is a size container. Everything in it takes its size from container units (`cqw`,
  `cqh`), never from `vw` or `vh`.
- **Field of view.** `ctx.gfx.fovFor(verticalDegrees)` returns the vertical angle to use in a
  view of the present shape: wider in a narrow view, at most 80°. Every camera owner
  passes its angle through it, and again on `gfx:resize`.
- Pixel ratio: `min(devicePixelRatio, maxPixelRatio, sqrt(maxPixels / (w · h))) ·
  renderScale`, with `maxPixelRatio` and `maxPixels` per tier from Appendix A.3.
  Dynamic `renderScale` runs from 0.6 to 1.0 in steps of 0.1, changing at most once per
  2 s. Re-evaluate when the resolution media query changes. Phones: A.3.
- On `webglcontextlost`: `preventDefault` and pause. On `webglcontextrestored` core runs
  `ctx.game.reinit()` and waits for a tap to continue; a card that offers a reload shows
  only when the context is not back within 3 s (`docs/PHONE.md` §4).
- A screen wake lock is held while playing and released on pause; a refusal is silent.
- Frame cap: on a touch device Low draws at most 60 frames a second; the setting
  `frame.cap30` ("Battery saver") caps at 30.

## 5. World data (`data/`, `tools/pipeline`, `src/world/data`)

Raw inputs, already cached as `.cache/raw/raw_<theme>_<type>.parquet` (Overture release
2026-12-16.0, bbox lon −9.52…−9.33, lat 38.66…38.80). Overture removes old releases
from its bucket after some months, so `.cache/raw` is the only source from which this
world can be rebuilt: keep a copy of it. Counts are for the world rectangle:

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

**Height field construction** (pipeline stages `terrain_base`: steps 1–3 and 5 on the
ungraded field; `grade`: step 4, then step 5 again on the result):

1. Sea mask = the `base/water` ocean polygon; land = world minus ocean (the two are
   exact complements; the 171 ocean holes are islets). Cover class 1 (sea) is exactly
   the ocean mask.
2. The DEM is used on land only. Smooth it with a mask-normalised Gaussian of sigma
   12 m (sea cells excluded from the kernel). The 5 m grid is a working resolution for
   road grading; real relief is about 30 m.
3. With d = distance to the mapped coastline in metres, the height is continuous
   through zero AT the coastline, so that the y = 0 contour of the triangulated field
   follows the real shore instead of stepping along the 5 m grid (mean distance 0.4 m, 95 %
   within 1.6 m; on sand 0.15 m and 0.5 m).
   - Land: the beach profile is `p = max(0.02, min(0.06·d, 1.5 + 0.004·d))` (6 cm per
     metre for the first 27 m, then very gently), and `h = p + (max(h_dem, p) − p)·f(d)`.
     Inside mapped beach and sand polygons `f` is a smoothstep over 40 m (beaches slope
     into the water). Elsewhere it is a **linear** ramp over 10 m (cliffs rise within two
     cells of the water): only a height proportional to d puts the zero between two nodes
     where the coast is.
   - Land inside breakwater polygons and marina land use rises by 0.5 m per metre to at
     least 2.5 m.
   - Sea, ignoring DEM values: `h = −max(0.02, 0.06·d)` for d ≤ 5 m and
     `h = −min(15, 0.3 + 0.04·(d − 5))` beyond. Within about 7 m (the diagonal of a cell)
     of a steep shore the sea bed is as steep as the land beside it, down to 2.5 m of
     depth, so that the waterline stays on the coast there too.
   - A mapped piece of water that touches the ocean (the chasm of Boca do Inferno) is sea.
   - The ground near the water is therefore low. Ways do not start from it but from a
     shelf level, 1.2 m at the coast rising by 4 cm per metre to 2.0 m, and 2.5 m on
     breakwaters and in the marina (step 4, 5.8 case 7).

   The numbers are in `tools/pipeline/stages/terrain_base.md`.
4. Road grading: every drivable, rail and circuit edge has a height profile (5.8), solved
   from the height of step 3 or from the shelf level, whichever is higher.
   - The target of a node is the mean of the profile heights of the carriageways near it,
     each weighted by 1/(d + 0.5 m)². Here d is counted from the outer edge of a flat strip
     3 m wide beside the carriageway and is 0 on the carriageway and on the strip, so every
     way within 3 m of a node weighs the same. A graded footway (one under a bridge) has
     0.3 of that weight. The target holds in full where d = 0; from the edge of the strip
     it blends to the height of step 3 over a width of twice the height difference, at
     least 12 m and at most 32 m.
   - The nodes under carriageways are then fitted by least squares so that the triangles
     are level across the whole width of the carriageway. Inside a better-ranked
     carriageway that one alone counts, so a side street can be tilted at its mouth.
   - Under a deck only the lower way counts. The metres a way shares with the abutment of a
     deck (5.8) weigh most; the deck then takes its heights there from the finished
     terrain, so that it lies on it.
   - The rules in full: `tools/pipeline/stages/grade.md`.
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

The coarse cover raster holds **natural ground only** (classes 0–8, 15, 16, 19 and 22):
streets, paving, pitches and fresh water have fine polygons everywhere, and in the raster
they would bleed up to 3.5 m past their edges. Under a hard surface it holds what lies
around it, so a `forest` node may lie under a street: test `surfaceAt` before planting. It
is built from `base/land` and `base/land_use` polygons; `base/land_cover` is used only as
a fallback where nothing else covers a cell, taking the smallest-area polygon at that
point, and steep unmapped ground by the sea is rock.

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
    width)` — except a ring that is a one-way loop around a building (5.6), which gets
    none.
  - The stretch of an edge that a deck covers paints nothing on the ground: under a deck
    only the lower way paints, so no asphalt strip of a bridge lies on the bank or the
    street beneath its span. The rest of an edge that is only partly covered is painted
    as usual.
  - Asphalt minus buildings, except: asphalt is never subtracted inside centreline
    ± 1.4 m. A footprint still intersecting that core is cut by the core strip, or
    dropped if less than 12 m² remains. Canopies are never subtracted from asphalt.
  - Pavement (class 11): nothing maps pavements, so a side of an edge has a raised
    pavement when the edge class is primary…living_street and a building mass ≥ 30 m²
    lies within 25 m on that side in a 50 m window; width = `min(2.0 m, clear distance
    to footprints − 0.2 m)`, omitted below 0.8 m.
  - Roundabout islands, and medians between streets of those classes in built-up places,
    get a raised kerb ribbon 0.8–1.4 m wide around their edge, where the island is wide
    enough for it.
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
  draped with `roads.heightAlong`. Never inside junction areas and never on unpaved
  streets; these two rules win over the line of a stop or give-way control. Where the edge
  of a control has no room outside the junction area its line moves back, or onto the edge
  before; where that has none either, or the street is unpaved, the control has a sign and
  no line (28 of 1 296 in build `5d4c8a7414eb0ff4`). Traffic therefore reads the control
  record (5.6), never the mark. Narrow, cobbled, covered and shared streets (living street,
  service, driveway, parking aisle, alley) carry no lines along the street, only marks
  across it. Zebra marks
  only for crossings without `crossing=unmarked`, perpendicular to the edge, length =
  fitted carriageway width. Parking-bay lines are not marks: the runtime paints them around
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
    fragments of one mass (the cut edges are party walls), and a fragment that is still
    wider than 240 m (a quadrant is 250 m) is cut again half way, so no building
    outreaches the LOD0 ring of the quadrant that owns it.
  - Floors, kind, roof type, palette and style are inferred per mass and copied to its
    members. Inference inputs, in priority order: `num_floors`/`height`/`class` where
    present; places inside the mass (shop-front flag, hotel); land use
    industrial/school/commercial/retail/farmyard; mass area, fragment count and
    compactness; a pool or garden polygon within 25 m (villa, 1–2 floors); row
    adjacency (terrace); distance to the coast and to the old centres.
  - A fragment under 12 m² attached to a mass is an annex (1 floor, flat roof, no
    windows); a standalone fragment under 6 m² is dropped.
  - Class `roof`/`shelter`/`carport` becomes kind `canopy` (posts and a slab, no ground
    collider). A canopy is a mass of its own, without party walls and without a far
    outline (5.5). A curated building may be a separate mass too, although it touches its
    neighbours.
  - Passages: where a non-service tunnel or covered road part lies inside a footprint,
    a carriageway-wide passage is cut out of the building (5.8 case 2).
  - Invented venue structures (5.7) are `bld` records with the venue flag.
- **`trees`**: individually placed trees `(x, z, species, scale)` — street trees, parks,
  gardens, mapped trees. Forest and scrub cover is *not* stored: the game scatters it
  deterministically from the cover raster. Procedural scatter runs only inside
  `tile:enter` for that tile and reads only that tile's data plus `coverAt`. Street
  trees stand on the kerb side of the pavement, off the walking line of `paths.json`;
  no tree stands on a carriageway.
- **`props`**: point props `(type, x, z, heading)`, with a sparse explicit `y` for
  props that stand on a deck (lamps and signs on a bridge) or float (boats, `y = 0`),
  and a sparse `ref` (the signal and phase group of a signal head; the venue anchor of
  a venue prop). The prop table in `manifest.classes.propType` marks which types are
  solid and their collider shape.
  - Mapped: crossings, give-way and stop signs, signals, bus stops (737 with a
    shelter), power poles, recycling points, hydrants, viewpoints.
  - No solid prop stands on a carriageway. A give-way or stop sign stands beside the
    carriageway of its approach on the driver's right, facing the approaching traffic, set
    back along the approach as far as needed to be clear of every other carriageway and of
    the junction area: never on the crossing road or on a ring. On a pavement of 2 m it
    stands 0.38 m from the kerb and on a narrower one behind the walking line, because the
    walking line of `paths.json` keeps 0.6 m free on both sides; without a pavement 0.6 m
    from the carriageway.
  - Synthesised by the pipeline: street lamps on every pavement-bearing edge (30 m
    spacing, alternating sides; 40 m single-side on unclassified; motorway central
    reserve 50 m), with mapped lamps within 15 m suppressing synthetic ones; bins and
    benches at bus stops and plazas; bollards at pedestrian-street ends; terrace tables
    and moored boats at venue anchors (5.7).
- **`barriers`**: polylines with type and height: wall, retaining wall, fence, hedge,
  guard rail, garden wall. Mapped barrier lines, plus synthesised garden walls (some of
  them hedges or fences) 1.2–1.8 m high on the street frontages of villas and of detached
  houses outside the old town. No barrier crosses a carriageway or
  a driveway opening (a wall that a road passes through is two records with a
  carriageway-wide gap); an enclosure is a closed loop.
- **`parking`**: parked-car slots `(x, z, heading, kind)` along kerbs and in car parks.
  Slots that lie on a deck carry an explicit `y`. A `kerb` slot exists only on
  residential, unclassified and living streets with a raised pavement on that side, where
  the fitted carriageway leaves at least 3.5 m free beside it (3.0 m on a one-way street).
  That is one shared lane: two cars do not pass beside a row of parked ones.
- **`decks`**: centreline polylines with per-vertex height, one width and a kind `road |
  rail | foot | pier` (5.8). Each end of a record has a state: `cut` (the deck
  continues in another record: build nothing), `abutment` (the runtime builds the
  abutment wall), `stairs` (the elevated end of a foot deck: the runtime builds a
  straight flight that continues the deck axis OUTWARDS from the deck end down to the
  ground, in treads of 0.30 m and risers of 0.17 m; the `steps` edges of `paths.json`
  follow that flight, from the deck end to the ground behind the last tread) or `free`
  (end cap and railing: pier heads). A `road` deck names the road
  edge it carries; it may cover only a part of that edge, and the rest lies on the
  ground. Pier lines (marina pontoons and jetties, which lie over water)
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
Appendix A.5). Masses under 20 m² and canopies are omitted. One file per 2.5 km chunk,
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
bridge flag or level ≠ 0; absent means `world.heightAt`. Flag `bridge` means that SOME part
of the edge is on a deck, not all of it: the `decks` records say which stretch, and on the
rest `y` is the terrain and the street is an ordinary one. Plus the name table, turn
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
over 10 km/h, and wherever class, link state, covered state, private state or
paved/unpaved state changes, because an edge holds one value of each. Connectors shared
only with footways do not split; they become crossing records `{ edge, s }`. Edge id =
index after sorting by (segment id, start fraction), the circuit edges last; marks,
give-way/stop, signal, crossing and bus-stop records refer to
`(edge id, s in metres)`. This yields about 17 400 edges and 14 000 nodes (17 379 and
14 034 in this release; 1 074 km drivable). Further rules of the stage (contraction of
edges under 0.5 m, lane counts on narrow fits, the override file format) are in
`tools/pipeline/stages/roads.md`.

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
- Per-name overrides live in `tools/pipeline/overrides/roads.json`. In this data
  release every primary part of Avenida Marginal inside the world is drawn as two
  one-way carriageways, and the override gives each 2 lanes on 6.5 m; the rule for a
  two-way Marginal (2+2 lanes, 13 m) is kept as an optional example that matches
  nothing in this release.
- Corridor fit per edge: half-width = `clamp(min distance from centreline to non-canopy
  footprints − 0.3 m, 1.4 m, class half-width)`. A two-way edge fitted below 4.8 m total
  is flagged `narrow` (single shared lane).
- `roads.json` stores the fitted width.

*One-way.* One-way = a `denied` access restriction with `when.heading == backward` and
no mode/using/vehicle qualifier (travel allowed only in digitisation direction); split
the edge at `between` when present. Private = an `allowed` rule with
`recognized: ['as_private']`, and also every street closed to all motor traffic: no
through traffic belongs on either, and ambient traffic avoids the flag.

*Roundabouts* are detected geometrically. Polygonise drivable edges (split at
connectors); a face is a roundabout if `4πA/P² ≥ 0.85`, `12 m² ≤ A ≤ 12 000 m²`, and
every bounding edge is digitised anticlockwise. Its edges get flag `roundabout` and
one-way = digitisation direction regardless of access restrictions. Every other edge
ending on a ring node gets a give-way record on its approach. The `roads` stage and
the validators assert ≥ 170 roundabout rings and zero two-way roundabout edges (208
rings in this release). Nine of them are one-way loops around a building of 20 m² or
more (`built` in the stage's table): they meet the rule and keep the roundabout flag,
but no centre island is painted in them (5.4).

*Control records.*

- A give-way or stop point applies to traffic moving in its direction tag relative to
  segment digitisation (forward = towards the end); if absent, towards the nearer
  junction node. Stored as `{ edge, s, dir }`; `s` is the edge of the painted line nearer to
  the junction (`docs/DATA_FORMAT.md` 8.4).
- Signals. A vehicle signal point within 30 m of a junction makes it a junction signal; a
  junction here has three or more arms of class primary to livingStreet, so driveways and
  service roads do not count. Except: a point that stands on a mapped crossing away from
  the junction (within 1 m of the crossing and more than 10 m from the junction, or within
  6 m and more than 20 m) belongs to that crossing, whose signal it becomes. The node on
  the opposite carriageway joins the junction when an edge of 22 m or less links the two.
  Phase group 0 is the best-ranked approach and whoever meets it head-on (within 45°); every other approach is group 1. A point tagged as a
  pedestrian-crossing signal never makes a junction signal: it belongs to its crossing
  record, or to the junction when the crossing lies within 25 m of a signalled node.
  Signals at a roundabout are left out; its entries give way. Signal nodes joined by an
  edge of 30 m or less run on one clock; the data does not say so, `traffic` derives it.
  The rule in full: `tools/pipeline/stages/graph_roads.md`.
- Bus stops snap to the nearest edge within 15 m and keep their side.
- Crossing records come from connectors shared with footways (above); the pipeline
  adds synthetic crossing records (flagged as such) at junctions where the pedestrian
  graph links pavements across a street and nothing is mapped.

*Circuit.* The circuit edges of 5.7 carry flag `circuit` and are excluded from traffic
and GPS routing.

**`paths.json`** — pedestrian nodes and edges with kind (`pavement, crossing,
promenade, path, steps, beach, plaza, underpass`) and width; pavements derived for both
sides of urban streets and linked across the street at real crossings and at junctions.
An `underpass` edge is drawn and walked as an at-grade crossing (5.8 case 3). No path
edge passes through a solid building: it is routed around it or ends at the door. A
`steps` edge at a footbridge follows the flight the runtime builds (5.4, `decks`).

### 5.7 Places

- **`zones`**: named areas (locality / neighbourhood). `world.zoneAt(x, z)` = the
  containing `division_area` polygon of the smallest area, county polygons excepted;
  else the nearest division point within 800 m; else the containing county polygon
  (a fallback: it contains every land point and would otherwise always win). It
  returns the name shown on the HUD, or null. Parish polygons (Cascais e Estoril,
  Alcabideche, …) cover several towns and are stored with kind `county`, so they are
  fallback zones too.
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
    A canopy does not count as a building here: canopies are not solid, and an anchor
    may lie under one.
  - Every `spawn`, `respawn` and `meet` anchor has 2 m of clear ground around it: no
    tree trunk, pole or other solid prop, barrier or parking slot within 2 m, and a way
    out for a person and for a car. Where one is in the way the pipeline moves the tree
    or prop, not the anchor. Viewpoint and beach anchors may have only a footway, with a
    street within 130 m: a car cannot always reach them.
  - `activity.circuit_grid` takes its position and heading from `start` in
    `overrides/autodromo.json` (the start/finish line).
- **Circuit.** The circuit does not exist as a road feature in the data. It is authored
  data: `tools/pipeline/overrides/autodromo.json` holds a closed centreline (lat/lon,
  about 4.2 km, traced between the paired guard rails and around the shingle polygons)
  with width 12 m, its start/finish (`start`: position and heading), plus the pit lane
  with its own width (`pitLane.width`, 6 m), which `roads` and the surface stages use
  instead of the 12 m of class `circuit`. The pipeline paints it as class 21, grades it
  like a road, emits it in `roads.json` as four one-way edges with flag `circuit` (the
  lap in three pieces and the pit lane), and adds a landmark `autodromo` labelled
  "Autódromo". Service segments inside the fence are kept as service roads. The circuit
  shares no node with the road network: where mapped service roads and paths meet it at
  grade no junction is made, and the service tunnels under it are dropped (5.8
  case 1). The file's format and how it was traced are in
  `tools/pipeline/overrides/autodromo.md`.

### 5.8 Grade separation

291 crossing points have no shared connector (151 drivable × drivable at 42 sites,
10 road × rail, 81 road × footway, 31 footway × rail). Cases are evaluated per edge part
after splitting at level/flag `between` boundaries:

1. Service-class parts with level < 0 or `is_tunnel`: dropped from surfaces and graphs.
   Where the dropped part leaves a dead end, the edge ends at the portal and that node
   and edge carry flag `garage` (control `end`). Where the tunnel opened directly onto
   a through street, the street node keeps its normal rules and gets no flag: a
   `garage` node would stop the street.
2. Non-service tunnel/covered parts with nothing above that lie inside a footprint: cut
   a carriageway-wide passage out of the building.
3. Pedestrian tunnels: no geometry; `paths.json` edge kind `underpass`, drawn as an
   at-grade crossing of the road or rail.
4. Bridge spans with nothing crossing beneath: plain graded terrain, no deck. A road whose
   ground would reach the sea gets a `road` deck and the `bridge` flag whether or not it is
   mapped as a bridge: the avenue across the Santa Marta cove, and three quay roads so close
   to the water that the triangles under them reach sea nodes (the fishing quay, the mole of
   the bay and a marina quay, near (31, 452), (139, 311) and (288, 602)). Nothing passes
   under a quay slab. It lies at the height the road on the ground would have, and one that
   ends at the head of a mole has the end state `free`.
5. Footbridges over a way: deck kind `foot` over the `is_bridge` span, 5 m clear,
   runtime stairs (5.4), no terrain change.
6. Drivable or rail crossings (about 44 sites): deck = the `is_bridge` span of the
   upper way (or the part of the upper way over a tunnel span), extended to at least
   lower corridor width + 2 × 8 m. The deck profile is the straight chord between its
   end heights. Terrain under the deck is graded to the lower way only. Abutment walls
   are runtime geometry, never height-field slopes. The upper edge is split at the
   two ends of the deck span (not only at the `is_bridge` boundaries), and the part on
   the deck carries the `bridge` flag and `y`, so `roads.heightAlong` never dips to the
   terrain under a deck. A deck can still cover only a part of its edge: a slab along a
   quay, or one that runs on 8 m past a junction at the end of a bridge (four edges in this
   release, one of them a motorway edge of 881 m with 13 m of slab). The whole edge then
   carries the flag and `y`, and `y` follows the terrain on the rest; such an edge takes its
   line from `grade` (`edge_heights`), the same line with more vertices.
7. Profiles: solve offsets from the smoothed DEM for both ways on the graph, minimising
   `Σ w·offset²` subject to `z_upper − z_lower ≥ 6.5 m` (3.5 m over footways). Weights:
   motorway and rail 10, primary 3, others 1. Maximum grade: motorway and rail 4 %,
   primary 6 %, others 10 %. The clearance is a hard constraint of the solution and a grade
   limit is not: that gives way where the ground is much steeper over hundreds of metres
   (about 1 % of road length, nearly all round Malveira da Serra, 14.6 % at most). On the
   stored data, under the whole slab, road and rail clearances hold to about 0.2 m (6.28 m
   is the least over a road, 6.58 m over the railway, and 4.93 m under a footbridge over a
   road). Paths are not safe to rely on: some footpaths beside the ends of a bridge have
   less than 3.5 m, a few meet the slab. `tools/pipeline/qa.py` measures and lists them
   (figures of build `5d4c8a7414eb0ff4`). Carriageways side by side are held level with
   each other. Near the water a way starts from the shelf level of 5.2 step 3 (1.2–2.5 m),
   because the ground itself slopes to zero at the coast. Skip where the DEM already gives
   the clearance.

Deck polylines extend 5 m into each abutment and match the graded terrain there within
± 5 cm, measured on unrounded heights. Deck heights are stored in whole decimetres,
which alone uses up to 5 cm, so the checks on the stored files allow 0.06 m
(`docs/DATA_FORMAT.md` 13.5) and `grade` reads the deck heights there from the finished
terrain (5.2 step 4). The solved profile is also stored on the road edges (`y`, 5.6),
because `world.heightAt` returns the terrain under a bridge.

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
world.tileSet, world.farSet                 Sets of the keys 'ix_iz' and 'cx_cz' that have
                                            a file (read-only); hasTile and hasFarChunk
                                            ask the same
world.loadTile(ix, iz) → Promise<TileData>  cached, decoded to absolute typed arrays;
                                            an EMPTY TileData when the tile has no file
world.getTile(ix, iz) → TileData | null     only if already decoded
world.retainTile(ix, iz), world.releaseTile(ix, iz)   a retained tile is never evicted
                                            from the cache; the stream retains active tiles
world.surfaceGrid(ix, iz), world.surfaceGridJob(ix, iz)   the 1 m class grid (below)
world.roads  → RoadGraph: nodes, edges, names, edgesNear(x, z, r), nearestEdge(x, z, opts),
               nodeNear(x, z), route(from, to, opts) (A*), pointAlong(edge, s),
               heightAlong(edge, s) → m (edge.y when present, else heightAt)
world.paths  → PedGraph (same style); null until `await world.loadPaths()` resolves
world.places → zones, landmarks, facilities, anchors
world.zoneAt(x, z), world.streetAt(x, z), world.anchor(id)
world.hasFarChunk(cx, cz)
world.loadFarChunk(cx, cz) → Promise<FarChunk>     world.loadChart() → Promise<Chart>
world.loadBackdrop() → Promise<Backdrop>           heights and land mask of backdrop.png
```

The decoded shapes (`TileData`, `RoadGraph`, `PedGraph`, `FarChunk`, `Chart`,
`Backdrop`, `places`) are defined in `docs/DATA_FORMAT.md`; every method, with options,
costs and examples, in `docs/systems/world.md` (lane geometry, `tangentAlong`,
`controlAt`, `turnAllowed`, `routeLine`, `railAlong`, `walkHeightAlong` for feet on
paths, `zoneIndexAt` and more). The overview picture is not data: `terrain` loads it
with `ctx.assets.bitmap(world.manifest.terrain.overview.file)` (a path that resolves
against the data root, 1.5).

Rules of the API that callers rely on:

- Tile and chunk indices are integers. A string (from splitting a key) or a fraction
  throws `RangeError` in the synchronous calls and rejects in `loadTile` and
  `loadFarChunk`; so does an index outside the world in the loaders.
- `route(from, to, opts)` takes a node id, `{ node }`, `{ edge, s, dir? }` or
  `{ x, z, heading?, y? }` and returns `{ edges, s0, s1, length, cost }` (directed
  edges) or null. **Null means only that no route exists.** A node or edge that does not
  exist, or a `dir` other than 0, 1 and −1, throws `RangeError`; an end that is
  malformed (no id and no object, no position, NaN) throws `TypeError`.
- `world.anchor(id)` returns `{ id, kind, type, x, y, z, heading, zone }` or null; `y` is
  the anchor's deck height or the ground. Pass it on when placing something there
  (4.8 S9).

`loadWorld({ baseUrl, fetchJson, fetchBytes })` builds it from `manifest.json`,
`height.png`, `roads.json` and `places.json`; everything else is loaded lazily by the
methods above. The browser passes `ctx.assets.json` / `ctx.assets.bytes`; Node tests
pass file readers: `loadFromDisk(root?)` of `tests/lib/node-world.mjs` (default root:
the fixture, `tests/fixtures/world/`).

`world.surfaceAt` reads a 1 m class grid per loaded tile (`Uint8Array`, 500 × 500, cell
(i, j) covering `[x0 + i, x0 + i + 1] × [z0 + j, z0 + j + 1]`), rasterised in
`src/world/data`: the grid is initialised with `coverAt` at each cell centre and then
painted with the tile `surf` polygons in painter's order (scanline fill, even-odd
holes). On a raised pavement (class 11) the walking and wheel surface is
`heightAt` + the class's `raise` (0.12 m); `surfaceAt` itself adds no raise and knows
nothing of decks. The grid is built lazily on the first query inside the tile; the
stream also builds it in a scheduler job right after `tile:enter`
(`world.surfaceGridJob(ix, iz)`, a generator), so the per-wheel path never pays for
it. For a tile that is not loaded `surfaceAt` returns `coverAt`. An EMPTY tile (no
file: open sea) never gets a grid: `surfaceGrid` and `surfaceGridJob` give null for it
and `surfaceAt` answers with `coverAt`.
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
built from its edge coordinates and draped with `roads.heightAlong`), and the helper
`mitres(points, closed)` (mitred offsets of a polyline; physics builds barriers with
it). Meshes come with named index groups; details in `docs/systems/world.md`.

`buildDeckMesh` builds the slab and parapets and, by end state: nothing at a `cut`; at
an `abutment` a cap and (except for piers) a wall across the lower way with two wing
walls; at `stairs` the outward flight of 5.4; at `free` a cap and railing. The abutment
wall stands where the graded bank has reached the lower ground, at most
`deckAbutment + 2·gridStep` (15 m) from the end. That search continues past a `cut`
end — along the next record of the same tile, or straight on over the terrain when the
continuation is in another tile — and the wall always belongs to the record with the
`abutment` end, so it can stand up to 15 m outside that record's quadrant. Pier piles
are not built.

### 5.10 Pipeline stages and checks

Run with `.venv/bin/python tools/pipeline/run.py <stage…|all> [--out DIR]`. A stage is
one file `tools/pipeline/stages/<name>.py` that declares its name, the stages it reads
(`DEPS`, `OPTIONAL`) and the override files it reads, and writes only
`.cache/stage/<stage>/`. A stage is skipped while nothing it depends on has changed.
The framework, the `common` modules, the options (`--force`, `--deps`, `--stage-dir`,
`--overrides`, `--list`) and the preview renderer are documented in
`tools/pipeline/README.md`; what each stage writes for other stages in
`tools/pipeline/stages/<name>.md`.

A stage computes in world metres and hands its final records to `assemble` as plain
tables with classes by name (`common.records`; the contract is
`tools/pipeline/RECORDS.md`). A stage never rounds, clips to the world, cuts at tile or
quadrant lines, orients rings, sorts or numbers anything, and it names other records by
text keys. `assemble` does all of that in one place and is the only writer of the data
root (`data/`, or the `--out` directory; while several pipeline tasks work at once,
each gives `assemble` an `--out` of its own and never `data/`).

| stage | produces | reads |
|---|---|---|
| `fetch` | makes sure the inputs exist: the map extract in `.cache/raw/` and the elevation tiles in `.cache/dem/` (z14 for the world, z10 for the backdrop), with their hashes; always runs | the network, only for a missing file |
| `terrain_base` | the height field before road grading on the 5 m nodes (5.2 steps 1–3 and 5), the shelf level, sea mask, coast distance, coastline, land polygons | `fetch`: elevation, `base/water` |
| `roads` | edges, nodes, classes, fitted widths, lanes, one-way, roundabouts, connectors and crossing points, the grade-separation cases of 5.8 with deck spans, dropped garage tunnels, passages, plain bridges, the non-drivable ways and rail pieces, the circuit edges (5.6) | `fetch`; overrides `roads.json`, `autodromo.json` |
| `streets` | carriageway and raised-pavement `surf` polygons, `kerbs`; for other stages the junction areas (where no mark is painted), per-edge half-widths and 5 m coverage rasters (5.4) | `fetch`, `roads`, `terrain_base`; override `roads.json` |
| `grade` | solved road, rail and circuit profiles; the final graded height field (5.2 step 4); `decks` records of all four kinds; per-vertex heights of every edge with a deck or a non-zero level (5.8) | `fetch`, `roads`, `terrain_base`, `streets` |
| `buildings` | cleaned footprints, masses, party walls, the inference of 5.4, canopies, passages | `roads`, `terrain_base`; override `buildings.json` |
| `buildings_heights` | base and eave heights of every footprint on the final terrain; the one stage that hands over the `bld` records | `buildings`, `terrain_base`, `grade` |
| `far_buildings` | the `far` outlines of 5.5 | `buildings`, `buildings_heights` |
| `graph_roads` | the content of `roads.json`: nodes and edges as `roads` made them, with `y` from `grade` and flag `bridge` added to a plain bridge that got a deck; turn restrictions; give-way and stop, signal, crossing and bus-stop records | `fetch`, `roads`, `streets`, `grade`; override `names.json` |
| `graph_paths` | the content of `paths.json` (5.6) | `fetch`, `roads`, `streets`, `grade`, `graph_roads`, `buildings`, `terrain_base` |
| `marks` | `marks` records (5.4) | `roads`, `streets`, `graph_roads` |
| `rail` | whole tracks with formation heights and the stations for `roads.json`; ballast and platform surfaces | `fetch`, `roads`, `grade`, `buildings` |
| `surfaces` | every `surf` polygon that is not carriageway or raised pavement: beaches, rock, parks, gardens, pools, plazas, paths, car parks, quays and the rest (5.4) | `fetch`, `roads`, `terrain_base`, `streets`, `buildings`, `rail`, `grade` |
| `chart` | land rings, beach outlines, depth contours for `chart.json` | `terrain_base`, `surfaces`, `grade` |
| `cover` | the coarse cover raster (5.3) | `fetch`, `terrain_base`, `surfaces`, `grade` |
| `overview` | the overview picture (5.2) | `terrain_base`, `surfaces`, `streets`, `cover`, `grade`, `buildings`, `roads` |
| `backdrop` | backdrop heights and land mask (5.2) | `fetch`: elevation z10, `base/water` |
| `places` | zones, landmarks, facilities, anchors; the invented venue structures as `bld`, `props` and `barriers` records (5.7) | `fetch`, `roads`, `streets`, `grade`, `buildings`, `graph_roads`, `graph_paths`, `surfaces`, `terrain_base`; overrides `landmarks.json`, `anchors.json`, `autodromo.json`, `names.json` |
| `landmark_link` | which building masses a landmark designates (flag and `ref`, 5.4) | `places`, `buildings`; override `landmarks.json` |
| `parking` | `parking` records (5.4) and the street frontages of houses | `fetch`, `terrain_base`, `roads`, `streets`, `grade`, `buildings`, `graph_roads`, `graph_paths`, `places` |
| `props` | `props` records (5.4) | as `parking`, and `parking` |
| `barriers` | `barriers` records (5.4) | as `props`, and `props` |
| `trees` | `trees` records (5.4) | as `barriers`, and `barriers` |
| `assemble` | everything under the data root: tiles and quadrants, cutting, clipping, rounding, sorting, ids, encoding, the resolved control of every directed edge, derived flags, the manifest; validates the result against `docs/DATA_FORMAT.md` 13, enforces Appendix A.9 | the records and rasters of every stage above |

The last four before `assemble` share the module `stages/_furniture.py`, which is no stage;
each keeps clear of what the ones before it placed.

The "reads" column names the main inputs; the binding list is each stage's `DEPS` and
`OPTIONAL` (`run.py --list`). `assemble` depends on no stage: any subset assembles,
missing sections are empty (the log says `PARTIAL RUN`), and the validators skip the
rules a partial world has nothing for (`docs/DATA_FORMAT.md` 13). `assemble` knows the
stages by the literal list in `stages/assemble.py`: a stage that writes records and is
not in it is an error. A failed run leaves the data root as it was.

The result is checked four ways: by `assemble` itself and
`.venv/bin/python -m tools.pipeline.common.validate <root>` (an independent decoder
with every rule of DATA_FORMAT 13); by `node tools/pipeline/check_with_loader.mjs <root>`
(the game's loader plus `tests/lib/validate-world.mjs`); by
`.venv/bin/python tools/pipeline/qa.py [root]`, which cross-checks the sections over the
whole world, for what the format does not demand (nothing solid on a carriageway or in the
sea, no terrain above a deck, roads above the sea, the waterline on the mapped coast), and
exits with 1 when a check fails; and by the pipeline unit
tests (`tests/unit/pipeline.*.test.mjs`, reading `data/` or an `--out` directory and
skipped when it is absent), which assert at least: the roundabout counts of 5.6, no
land cell ≤ 0 and no sea cell ≥ 0, every record's `(edge id, s)` within range, every
anchor of `docs/GAME_DESIGN.md` present, and the budgets of Appendix A.9.

`tools/pipeline/overrides/autodromo.json` is authored by its own wave-1 task;
`landmarks.json` (the curated landmark list of 5.7), `anchors.json` and
`buildings.json` (curated floors and kinds of notable masses, located by coordinate)
are authored by the tasks that own the `places` and `buildings` stages. `names.json`
corrects street and zone names of the map or leaves them out (`null`); an entry that
matches nothing fails the stage. `.venv/bin/python tools/pipeline/list_names.py [root]`
lists every string that ships, with its place and count: read it before publishing.
`tools/preview/` renders 2D previews of any stage for QA; its layer `data` draws an
assembled data root from the stored files.

## 6. Systems

Ids and paths are fixed here; `src/systems.registry.js` lists them in this order, which
is the init and update order (4.2).

| id | path | wave | what |
|---|---|---|---|
| `era` | `src/gameplay/era.js` | 5 | which year it is: date, money of the time, figures by part of the story, what was not built yet (GAME_DESIGN C17) |
| `physics` | `src/physics/index.js` | 1 | Rapier world, all static colliders, queries, shared character controller, contact events, interpolation (6.3) |
| `debugworld` | `src/dev/debugworld.js` | 1 | throw-away flat-shaded world view for validating data; off once real renderers exist |
| `freedrive` | `src/dev/freedrive.js` | 1 | integrator-owned drive loop for the wave-1 and wave-2 builds (section 10); removed from the manifest when `player` lands |
| `environment` | `src/env/index.js` | 2 | clock, sun/moon, sky, clouds, weather, fog, environment capture, shadow configuration; writes `ctx.env`, creates no lights |
| `post` | `src/gfx/post.js` | 2 | composer of 4.4: AO, bloom, grading, AA, output |
| `terrain` | `src/world/terrain/index.js` | 2 | LOD0 quadrants (vertices on the 5 m nodes with the R4 diagonal, on every tier), LOD1 tiles, far terrain (one batched mesh, a geometry of per-tile patches per chunk, 4.8), the backdrop (`backdrop.png`, drawn outside the world rectangle and stitched to the far grid at the border), surface maps (6.4) |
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
| `audio` | `src/audio/index.js` | 3 | WebAudio engine and synthesised content; exposes its `AudioContext` as `context` (6.1) |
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
| `voice` | `src/audio/voice/index.js` | 4b | spoken dialogue: the hosting page's speech, the browser's own, or writing only (GAME_DESIGN C13) |

Ownership rules that cross systems:

- **Physics is the only creator of static colliders**: the terrain heightfield, building
  prisms, barriers, decks, kerbs, placed `trees` (trunk cylinder, radius from the
  species table in the manifest) and `props` (shape per type table). Renderers never
  create colliders. Scattered forest trees and shrubs have none. Kerb and deck geometry
  comes from the shared builders of 5.9, used by both `physics` and `streets`.
- **Water.** `ocean` draws every water surface. The sea is a camera-centred grid whose
  cells grow with distance, never one large quad: across a kilometre-sized triangle
  the interpolated depth is too coarse, and the sea bed shows through the surface from
  a few hundred metres away. `terrain` paints class 1 as the sea bed. For each class
  18 and 23 `surf` polygon in an LOD0 quadrant, `terrain` discards
  its fragments inside the polygon (water coverage channel, 6.4) and `ocean` draws the
  basin (floor 0.6 m below the rim height, vertical walls) and the water surface
  0.15 m below the rim. A pool also gets a stone rim, 0.32 m wide and 5 cm high, outside
  its polygon. At LOD1 `terrain` paints those classes as flat water colour and
  `ocean` draws nothing for them. The terrain collider stays at rim height under pools
  and ponds (a 5 m grid cannot hold a basin): a character standing on class 18 or 23
  is drawn wading — its owner lowers the visual by the basin depth and limits it to
  walking speed — and vehicles simply cross at rim height. The height of the sea is asked
  from `ocean`: `heightAt(x, z)`, waves included, for game rules, and
  `drawnHeightAt(x, z)`, the surface as it is drawn from the present camera on the present
  tier, for everything that floats and is seen (`docs/systems/ocean.md`).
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
physics.raycast(origin, dir, maxDist, mask?, opts?) → { collider, tag, distance, point, normal } | null
                                   opts: { exclude (a body), excludeCollider, solid, sensors,
                                   filter(collider), out (a result object to reuse) }
physics.shapeCast(shape, pos, rot, dir, maxDist, mask?, opts?) → hit | null
physics.groundAt(x, z, fromY?) → y (R7)
physics.ensureAround(x, z, r) → Promise<boolean>, resolved after the colliders within r
                                   exist and physics.sync() has run; false when part of
                                   the circle lies beyond the LOD0 ring, where no static
                                   colliders exist
physics.createBody({ kind, type, x, y, z, heading, colliders, sleeping, entity, … }) → RigidBody
                                   kind 'vehicle' | 'character' | 'prop' | 'sensor': groups,
                                   events, threshold and tag of R6 and R8 applied
physics.setupBody(body, kind, tag) the same for a body made with raw Rapier calls
physics.setPose(body, pose)        teleport a body (R12)
physics.sleep(body)                puts a body to sleep so that it stays asleep (R10f)
physics.pushForce(body, force, point?) / physics.pushTorque(body, torque)   (R9)
physics.addInterpolated(body, object3D) / physics.removeInterpolated(body)   (R12)
physics.tag(collider, { kind, entity }) / physics.tagOf(collider)            (R8)
physics.removeBody(body)           deferred to the end of the tick (R9)
physics.isAlive(body)              false as soon as removal is asked for; accepts null
physics.controller                 the shared character controller (R11)
physics.createCharacterBody(height, opts) / physics.moveCharacter(body, delta, out?)   (R11)
physics.events                     EventBus: impact, contact:start, contact:stop (R8)
```

`physics.GROUPS` holds the bits, `GROUPS.body.<kind>` (`{ collision, solver }` packed
words) and `GROUPS.mask.<wheel | ground | sight | character | all>` (packed query
masks). A `mask` argument is a packed word or plain bits; omitted means all. Calls that
would make Rapier panic throw a `TypeError` first (NaN, a removed or null body).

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
    gears: [/* forward ratios */], reverse, finalDrive, topSpeed,   // topSpeed in km/h;
                                 // reverse: 0 = no reverse gear
    seats: [{ x, y, z, door: 'L' }],   // hip points, driver first; door 'L' | 'R': the side
                                 // to get in by (on a two-wheeler: the mounting side)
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
R2L R2R. With six wheels the two rear axles stand 2.6 wheel radii apart, centred on
+wheelbase/2 (no catalogue entry uses them).

**Vehicle visual (`src/vehicles/visual/index.js`).**
`createVehicleVisual(ctx, typeId, { color, plate, seed })` → `{ object3D, wheels:
[Object3D ×N] (wheel order above), setWheel(i, { steer, spin, travel }), setLights({
head, brake, reverse, indL, indR, siren }), setDamage(level 0..1), deform(localPoint,
localDir, amount), setOccupants(mask), lod(distance), dispose(), bounds }`.

- `setWheel`: `steer` in radians, positive steers right; `spin` is the accumulated
  rolling angle in radians, positive rolling forward; `travel` is suspension compression
  in metres from static ride height, positive toward the body.
- `setLights` shows the indicators as given: the caller blinks them (for a vehicle entity
  the vehicles system does). A siren above 0 flashes by itself.
- `setDamage(0)` is a full repair: it also removes the dents of `deform`.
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
  onGround, steerAngle, health 0..1, wrecked, inWater, upsideDown }`. `onGround` is the
  number of wheels that touch, 0 to the number of wheels. `upsideDown`
  (boolean) is true once the body's up axis has been more than 80° from vertical for
  1 s (on its side or roof), and false again as soon as it is within 60°; the automatic
  reset of the driving layer reads it. A vehicle whose catalogue entry has `reverse: 0` has no
  reverse gear: `gear` is never −1.
- `vehicle.body`, `vehicle.object3D`, `vehicle.type`, `vehicle.seats`, `vehicle.driver`,
  `vehicle.alive`, `vehicle.setPose(x, y, z, heading)`, `vehicle.despawn()`.
  `despawn()` is deferred to the end of the tick, emits `vehicle:despawn`, then sets
  `vehicle.body = null` and `vehicle.alive = false`; holders check `vehicle.alive`.
- A seat `{ x, y, z }` is the hip point: the origin of a character playing `sit` or
  `drive`, parented to `vehicle.object3D` with zero rotation.
- `vehicles.list`, `vehicles.nearest(x, z, r, filter)`.
- `vehicles.solidAt(x, z)` → boolean: the quadrant there is at LOD0 and its static
  colliders exist. A dynamic vehicle moves only while that is true under its origin and
  both axles; otherwise it freezes where it is and goes on by itself (6.3 R10f).
- Events: `vehicle:spawn`, `vehicle:despawn`, `vehicle:wrecked`, and
  `vehicle:impact { vehicle, other, impulse, point, normal }` — impulse in N·s (peak
  per-tick contact impulse), other = tag object (`{ kind: 'vehicle' | 'character' |
  'prop' | 'static', entity }`), point/normal in world space or null, emitted at most
  once per pair per 0.25 s and only above `2·mass·9.81·h`. Physics sends no impact between
  a vehicle and a person, because the two never exchange forces: the system that owns the
  person (`player`, `peds`) detects the hit and emits `vehicle:impact` with an `other` of
  kind `'character'` itself.
- If the visual module is missing, a box stand-in is used so dynamics can be developed
  and tested alone.

**Characters (`ctx.systems.characters`).** `create({ seed, preset, outfit })` →
`{ object3D, height, play(name, { fade, loop, speed }), clipInfo(name),
setLocomotion(speed, turn), setPose(name), lookAt(point | null), attach(object3D, bone),
dispose() }`.

- Character frame: origin on the ground midway between the feet in standing clips, +Y
  up, facing −Z, metres, `object3D.scale` always 1 (size variation is in the skeleton;
  `height` 1.50–1.95 m). In `sit`, `drive`, `lieTowel`, `swim` and `tread` the origin is
  the hip point.
- Clips are in place: there is no root motion and the caller moves `object3D`.
- `setLocomotion(speed, turn)` takes m/s and rad/s and blends idle, walk, run and sprint
  at reference speeds 0 / 1.4 / 3.5 / 6.0 m/s, scaling playback so feet do not slide.
  `turn` is positive to the right (the heading grows).
- **Who has the body.** A clip keeps the body until it ends; `setLocomotion` may be called
  all the time and takes over:

  | clips | when |
  |---|---|
  | `jump, land, exitCar, punch, shoot, hit, getUp, wave` | at the first call after the clip has ended |
  | `idle, walk, run, sprint, flee, turn, aim, handsUp, cower, phone, talk` | at the first call with a speed or a turn above 0.05 |
  | `sit, drive, enterCar, knockdown, fall, lieTowel, swim, tread` | never: `play` something else or `stop()` |

- For `drive` the caller passes the depth of the floor below the hip point and the hub,
  radius and tilt of the steering wheel; they come from the vehicle visual of each type
  (`cockpitOf(typeId)`, `docs/systems/vehiclevisual.md`).
- `play(name, opts)` returns a Promise resolving true when a non-looping clip ends (it
  then holds the last frame) or false if interrupted; `clipInfo(name)` returns
  `{ duration, loop }`.
- `setPose(name)` applies the clip's first frame immediately, with no blending and no
  per-frame cost (distant or parked figures).
- `lookAt` takes a world-space point. `attach` bones: `head, chest, hips, handL, handR,
  footL, footR`.
- The characters system advances every live character in its own `update` and selects
  LOD itself in `preRender`. Near figures are a mesh each; all mid-level figures share one
  instanced draw call, and so do all far ones.
- Physics: character bodies are kinematic; they never exchange solver forces with
  vehicles. The character origin is the bottom of its capsule (6.3 R11).
- Clips: `idle, walk, run, sprint, jump, fall, land, turn, sit, drive, enterCar,
  exitCar, punch, aim, shoot, hit, knockdown, getUp, handsUp, cower, flee, phone,
  lieTowel, swim, tread, wave, talk`.

**Audio (`ctx.systems.audio`).** The audio system exposes its one `AudioContext` as
`audio.context`. Core calls `context.suspend()` when the page is hidden and
`context.resume()` when the player resumes (4.12); no other module suspends or resumes
it.

**Traffic (`ctx.systems.traffic`).** `signalState(signal, group)` → `'green' | 'amber' |
'red' | 'flash'` is the one source of what a traffic signal shows; `streets` draws it,
drivers and pedestrians obey it. `signal`: index into `world.roads.signals`; `group`: 0
or 1 for vehicles, 2 for pedestrians. `flash` occurs for group 2 only: finish crossing,
do not start. Unknown signal: `RangeError`. The state follows from the game clock alone.
`signalRemaining(signal, group)` → seconds until it changes. `carsNear(x, z, r)` lists
driving vehicles, those on rails too, which are not in `vehicles.list`. The rest of the
API is in `docs/systems/traffic.md`.

**Driving input (`src/dev/freedrive.js`, until `player` exists).** The module exports
`driveInput(input, speed, out?)` → `{ throttle −1…1, brake, steer, handbrake }`, the
one mapping from the input actions to `vehicle.setInput` (brake-when-stopped becomes
reverse, 4.5), and `roadSpot(world, x, z, heading, y?)`, a place in the right-hand lane
of the nearest public road for a reset. `player` reuses them unchanged
(`docs/systems/freedrive.md`).

### 6.2 Events

Core set (fixed names; any other event a system adds is named `'<id>:<name>'` and
documented in its `docs/systems/` file):

`game:ready` (at boot and again after every re-initialisation),
`game:progress { value, label }`, `game:pause { reason }`, `game:resume`,
`game:teleport { x, y, z, heading }` (`y`: the height to stand at, 4.8 S9),
`quality:change { quality, prev }`, `i18n:change`, `gfx:resize { w, h, pixelRatio }`,
`input:context { context, prev }`, `input:lock { locked, expected }`,
`input:device { device }`, `input:key { code }` (4.5),
`core:play` (Play was chosen), `core:interrupted { reason: 'blur' | 'hidden' }`,
`config:change { key, value, prev }`,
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
changes. Both exist: the `ctx.config` key `physics.terrain`, read at `init`, is
`'world'` (the default) or `'tiles'`; in `'tiles'` mode there is no ground beyond the
LOD1 ring. There is no ground outside the world rectangle in either mode, and nothing
stops a body from leaving it: the owner of a body keeps it inside.

**R4 Triangulation**, shared by the collider, the LOD0 terrain mesh, `world.heightAt`
and `world.normalAt`. Cell (i, j) is split along the diagonal from node (i, j+1) to
node (i+1, j): triangles [(i,j),(i,j+1),(i+1,j)] and [(i,j+1),(i+1,j+1),(i+1,j)] (what
`THREE.PlaneGeometry(...).rotateX(-Math.PI/2)` produces). With u, v in [0,1] the
position in the cell along x and z:
`u+v <= 1 ? h00 + u*(h10-h00) + v*(h01-h00) : h11 + (1-u)*(h01-h11) + (1-v)*(h10-h11)`.
LOD0 terrain vertices sit exactly on the 5 m nodes on every tier, Low included
(Appendix A.2): kerbs, marks, props, decks and colliders all follow that surface and
would float or sink on a coarser one.

**R5 Other static colliders.** Built by physics from tile data when a quadrant reaches
LOD0 (`quad:lod` to 0) and removed when it returns to LOD1, inside scheduler jobs of
priority 0: at most 3000 triangles per `createCollider` call (about 3 ms), one call per
yield. The records of a quadrant are the `qStart` ranges of the tile sections (5.4):
points by position, buildings by centroid, polylines cut at the quadrant lines. Every
trimesh uses `TriMeshFlags.FIX_INTERNAL_EDGES` (never `DELETE_BAD_TOPOLOGY_TRIANGLES`).
Never pass an empty mesh, NaN or an out-of-range index (wasm panic).

- Buildings: wall prisms from 1 m below base to eave plus a flat cap, one trimesh per
  125 m sub-chunk. Kinds that are not `solid` (canopies) have no collider. A party edge
  gets a wall only above the eave of the neighbour behind it, and never lower than
  2.5 m above the base: a hidden wall that ended in a façade line would catch a vehicle
  sliding along the terrace. When the neighbour lies in another tile its eave is
  unknown and the wall starts at 2.5 m. Roofs collide as flat caps at the eave.
- Barriers/walls: one closed trimesh prism per polyline, thickness that of the type and
  at least 0.2 m, `height` above the terrain and 0.5 m into it, mitred at the corners
  (`mitres`, 5.9). The prism is closed; where a polyline was cut at a quadrant or tile
  line its end wall stands 5 cm back from the line, so a vehicle sliding over the joint
  between two pieces does not catch. Never one cuboid per segment: a row of cuboids
  stops a sliding car at every joint.
- Decks: the complete `buildDeckMesh` (5.9): the slab on the deck profile, extended 5 m
  into each abutment, where it lies on the graded terrain (5.8), with abutment walls,
  stairs and parapets; in STATIC, tagged with the deck kind so wheels can find the
  deck's surface (R10d).
- Raised pavements/kerbs: trimesh (top + kerb face) in group KERB, with the floor between the
  two ribbons of an island platform. At a marked crossing the kerb edge is lowered to 2.5 cm, with
  slopes of 0.6 m along it, and the pavement slopes down to it (5.9: one builder for picture and collider).
- Columns under decks and masts of the railway: cylinders where they are drawn.
- Poles, trunks, signs: fixed capsules/cylinders in STATIC where the prop table marks
  them solid; a prop on a pavement stands on its `raise`; a trunk is a cylinder of 60 %
  of the tree's height.

Static colliders carry shared, frozen tags `{ kind: 'static', source, type }`, with
`source` one of `terrain, building, kerb, deck, column, barrier, prop, tree` and `type` the
class id where there is one (for a deck also as `deck`); a collider without a tag reads
`{ kind: 'static' }`. Beyond the LOD0 ring only the terrain is solid: a body that
leaves the ring falls through decks, so its owner freezes or removes it (R10f).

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
- sensor (trigger volumes; `createBody({ kind: 'sensor' })`, fixed by default): member
  SENSOR; filter VEHICLE|CHARACTER

Query masks (membership 0xFFFF): wheel rays TERRAIN|STATIC|KERB|VEHICLE|PROP excluding
the own body; `groundAt` TERRAIN|STATIC|KERB (its ray is cast against STATIC and KERB
only, R7); line of sight and shots
TERRAIN|STATIC|VEHICLE|CHARACTER|PROP; character controller
TERRAIN|STATIC|KERB|VEHICLE|PROP.

**R7 Queries.** `castRay`, `castShape`, the character controller and wheel rays see
colliders and body poses only as of the last `world.step()`; `world.timestep = 0` does
not refresh them. `physics.sync()` steps once with `world.timestep = 1e-9`, passing the
event queue, then restores 1/60: no time passes, contacts found in that step are
queued and reported by the next `step()`, and kinematic targets already set in the
tick are held back for the real step. `ensureAround()` resolves after it;
`ctx.stream.settle()`, teleport, `vehicle.setPose` and spawn-on-ground call it. It
costs about as much as a step: call it once after moving a group, not per body.
`physics.groundAt(x, z, fromY = world.heightAt(x, z) + 2.5)` returns the height of
whatever is solid below `fromY`: terrain, raised pavement, deck or roof. The terrain
part is `world.heightAt(x, z)`, exact; a ray along the direction (1e-4, −1, 1.3e-4) is
cast only against STATIC and KERB, for what stands on the terrain (a ray against the
heightfield can slip between two cells on a grid line, also when it leans; measured
rates in `docs/systems/physics.md`). A `fromY` far above lands on a building cap or a deck; the default
returns the road under a deck, so to stand ON a bridge or pier pass a `fromY` above
it.
`physics.raycast(origin, dir, maxDist, mask?, opts?)` is the one way to cast a ray,
wheel rays included: it guards against rays that slip between two terrain cells, which
a raw `castRay` does (`docs/systems/physics.md`; `distance` can be off by up to 4 mm
on a grid line). `maxDist` is required and may be `Infinity`. `physics.shapeCast`
wraps `world.castShape(pos, rot, vel, shape, targetDistance, maxToi,
stopAtPenetration, flags, groups, ...)`.

**R8 Events.** Vehicle chassis, character capsules and dynamic props set
`ActiveEvents.COLLISION_EVENTS | ActiveEvents.CONTACT_FORCE_EVENTS` and
`setContactForceEventThreshold(2 * mass * 9.81)` (`createBody` and `setupBody` do it;
the mass is that of the dynamic body: kinematic and fixed bodies do not count, and
between two dynamic bodies the lighter one decides). `physics.events` emits
`impact {a, b, impulse, point, normal}`: `impulse = event.totalForceMagnitude() * h`
(N·s); point and normal from `world.contactPair(c1, c2, (m, flipped) => ...)`: the
manifold with the strongest contact, `point` the mean of its contact points
(`m.solverContactPoint(0)` is empty for mesh contacts), the normal pointing from a to
b; both may be null. a and b are the tags registered with
`physics.tag(collider, {kind, entity})`, else `{kind: 'static'}`; b is the static side
when there is one. At most one impact per collider pair per 0.25 s, keeping the
largest (summing events overstates an impact). Also `contact:start` /
`contact:stop {a, b}` from `drainCollisionEvents`; `contact:stop` also comes when a
body is removed. A character touching static geometry emits no events.

**R9 Forces, sleep, lifetime.** `addForce`/`addTorque` persist across steps: do not use
them. Apply F·h each fixed tick with `applyImpulse` / `applyImpulseAtPoint` /
`applyTorqueImpulse(..., false)`. `wakeUp = true` every tick prevents sleeping forever;
call `body.wakeUp()` only when an input or event requires it and skip per-body work
while `body.isSleeping()`. Can-sleep is set on the `RigidBodyDesc` only. Use the
`target` argument of `translation`/`rotation`/`linvel`/`angvel`/`worldCom`. Bodies are
removed only through `physics.removeBody`, from physics' deferred queue at the end of
the tick; any call on a removed body is a wasm panic, so holders test
`physics.isAlive(body)` (false as soon as removal is asked for) or `body.isValid()`.
`physics.pushForce(body, force, point?)` and `physics.pushTorque(body, torque)` apply
newtons and N·m for one tick in this way.

**R10 Vehicles.** Custom raycast-wheel model on one dynamic body.

- a. Chassis collider: convex hull or cuboid of the body shell whose underside is
  ≥ 0.30 m above ground at rest (not the visual floor; with the visual's 0.15 m a
  braking car is stopped dead by a 12 cm kerb);
  `setMassProperties(mass, com, inertia, frame)` with the centre of mass at
  (0, comHeight, comZ).
- b. Per wheel per tick: one
  `physics.raycast(origin, dir, maxDist, physics.GROUPS.mask.wheel, { exclude: body, out })`
  from the hard point along chassis −Y, length rest + travel + radius, with one reused
  `out` object per wheel; never a raw `world.castRayAndGetNormal`, which misses the
  terrain on grid lines (R7). If the wheel had contact last tick and the ray returns
  nothing, reuse last tick's contact for that one tick.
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
  `alpha = atan2(vLat, max(|vLong|, 2))`, mw = mass × static load share. On a cross-slope
  the component of gravity along the axle joins the implicit solution: the force that
  stops the side slip also carries that weight, within the same limit. The curve alone
  would give no force without slip, so towards standstill the limit rises to the full
  grip, and a standing vehicle does not creep sideways. Longitudinal,
  with wheel spin w as JS state and inertia Iw:
  `w1 = w + (Tdrive - Tbrake)*h/Iw; Fx = clamp((w1*r - vLong) / (h*(r*r/Iw + 1/mw)), -mu*N, mu*N); w = w1 - Fx*r*h/Iw`.
  `state.slip[i] = (w*r - vLong)/max(|vLong|, 3)`. Explicit integration of slip-ratio or
  slip-angle forces is forbidden (unstable at 60 Hz below 71 m/s).
- e. Acceptance tests (`tests/unit`): braked car on a 15 % slope moves < 2 cm in 10 s;
  no lateral-velocity sign flipping while rolling at 1.5 m/s; 12 cm kerb at 100 km/h
  gives < 1 g vertical; a parked car sleeps within 2 s.
- f. Parked vehicles spawn at their analytic rest height and asleep:
  `physics.createBody({ …, sleeping: true })`, or `physics.sleep(body)` for a body that
  exists. A plain `body.sleep()` right after creating or moving a body does not hold,
  because Rapier wakes such a body in its next step. They wake by contact. A vehicle is
  dynamic only inside a quadrant at stream LOD0 (beyond it only the terrain is solid,
  R5) whose colliders have been built: `quad:lod` to 0 comes before them. Where
  `vehicles.solidAt` is false under its origin or an axle, a dynamic vehicle is put to
  sleep where it is and goes on once they exist. Elsewhere traffic moves it on rails along
  `world.roads`, at `world.roads.heightAlong`.

**R11 Characters.** Capsule `ColliderDesc.capsule(height/2 − 0.30, 0.30)` (half-height
of the cylinder part, radius; `capsule(0.55, 0.30)` for a 1.70 m character), offset so
the body translation is the capsule bottom, on a `kinematicPositionBased` body. One
shared controller: `world.createCharacterController(0.02)`,
`enableAutostep(0.35, 0.2, false)`, `enableSnapToGround(0.3)`,
`setMaxSlopeClimbAngle(45 deg)`, `setMinSlopeSlideAngle(50 deg)`.
`physics.createCharacterBody(height, opts)` and
`physics.moveCharacter(body, delta, out?)` → `{ x, y, z, grounded }` wrap all of this.
Per tick:
`computeColliderMovement(collider, delta, undefined, characterQueryGroups)`,
`computedMovement()`, `computedGrounded()`, `body.setNextKinematicTranslation(p)`. Only
the player and at most 8 NPCs use the controller (`physics.moveCharacter` costs about
70 µs per character per tick, measured in Node: about 0.6 ms for nine); other
pedestrians move along `world.paths` at `world.heightAt` (+0.12 on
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
  (1024 × 1024 = 0.25 m per texel near the focus, 512 × 512 for other LOD0 quadrants,
  one 256 × 256 per LOD1 tile = 2 m per texel). A coverage map reaches beyond its square on
  every side, by 4 m for a quadrant and 8 m for a tile, so that filtering shows no seam.
- **Coverage texture:** RGBA8, linear with mipmaps, anisotropy 4. R = carriageway
  family (classes 10, 20, 21, 25), G = hardscape family (11, 12, 13, 14, 17, 24),
  B = water and pool (18, 23), A = sand, rock and dune (2, 3, 19). The value is the
  coverage times a **level of the class** (asphalt 1, parking 0.85, cobble 0.7; pavement 1,
  plaza 0.85, concrete 0.7, gravel 0.55; the full list is `LEVEL` in
  `src/world/terrain/maps.js`), so that two classes of one family meet in a crisp line too.
- **Id texture:** RG8, NEAREST, 256 × 256 per LOD0 quadrant and per LOD1 tile, whatever the
  size of the coverage map: 250 cells across the square (1 m and 2 m) and a gutter of 3
  cells on each side. R packs one class code per hard family: bits 0–1 road, 2–4
  hardscape, 5 water, 6–7 sand. G holds the id of the natural class in bits 0–4 and the
  family of the cell itself in bits 5–7 (0 natural, 1…4 = R, G, B, A). Each family holds
  the class of its nearest cell, because an edge crosses cells whose centre lies on its
  other side; far from natural ground G is the coarse cover class. It is filled from the
  tile's 1 m class grid (5.9) by nearest sampling, never from a canvas (anti-aliased fills
  would blend ids).
- **Shader:** divides each channel by the level of its class (at most 1), gives what is
  left of 1 to natural ground, takes the two strongest of these five families and sharpens
  the border between them to about one pixel (less on the 2 m maps of LOD1 tiles, where a
  pavement is one texel wide). Two classes of one family are told apart by the level in the
  channel. Material parameters come from a 26-entry class table. Class ids are never
  linearly filtered. Terrain adds at most 6 samplers of its own (phones expose 16 texture
  units).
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
   knob; tiles own slot ranges; never one `InstancedMesh` per tile. An
   `InstancedBufferGeometry` with instance attributes of its own counts as instancing and
   follows the same rule (`flora` uses it).
3. Share materials; no unique material per object. Every light source other than the
   sun, the hemisphere light and the pool is emissive or a sprite (4.4).
4. Shadow casters follow the shadow policy of 4.4 (distance limit and shadow proxies).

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
  specifiers, `localStorage` use, `data-cdn`, i18n completeness, file types).
  Shared helpers are in `tests/lib/`: `node-world.mjs` (`loadFromDisk(root?)`, the
  world from disk, by default the fixture), `validate-world.mjs` (DATA_FORMAT.md 13)
  and `physics-rig.mjs` (`rig(…)`: the real physics system, stream and scheduler in
  Node on a world from disk; `docs/systems/physics.md`). Copies of data that a test
  makes and damages go under `tests/out/<system-id>/`.
- **Harness** (`tests/harness/index.html?sys=a,b,c&…`): boots the core with only the
  listed systems plus `debugcam`. This is how you develop a system without being broken
  by someone else's half-written module. Query parameters (local only): `sys`,
  `quality`, `seed`, `lang` (`en`, `pt`), `time` (hours), `weather`, `at` (`x,z`,
  `x,z,heading`, or an anchor or landmark id), `world` (`data` or `fixture`; default
  `data/` when it exists, else the fixture), `ground` (`1`/`0`: core's plain debug
  ground, on by default only when no system is loaded), `test=1`. `world`, `quality`,
  `seed`, `lang`, `ground` and `test` work on `index.html` too. The harness has no
  title and never reads or writes saves or settings.
- **E2E** (`tests/e2e/<system-id>.<topic>.mjs`, helpers in `tests/e2e/lib/`). Chromium
  runs WebGL2 on software rendering (ANGLE/SwiftShader, no launch flags): one browser
  at 1280 × 720 needs about 135 ms per frame for a 204 k-triangle scene, and three
  times that when eight browsers run at once. Never wait on wall-clock time: drive
  frames explicitly.
  - `tests/e2e/lib/browser.mjs` obtains Playwright with
    `createRequire(import.meta.url)('playwright')` (it is installed globally and a plain
    `import 'playwright'` fails) and exports `run()` and `launch()`; test scripts never
    import Playwright themselves.
  - `run(options, async (session) => …)` launches, checks and always closes;
    `launch(options)` returns the session and leaves closing to the caller. Options:
    `task` (`'<id>.<topic>'`, required), `sys`, `at`, `time`, `weather`, `quality`,
    `viewport`, `page` (`'harness'`, the default, or `'index'`), `world`, `lang`,
    `touch`, `hosted`, `manifest` and more (`docs/systems/core.md`). The session is
    `{ page, frame, game, shot(name), problems, close(), abort() }`. The lib starts its
    own server on port 0, holds a machine-wide semaphore of 3 browsers (lock
    directories under `os.tmpdir()/marginal-e2e`), defaults to viewport 640 × 360,
    `quality=low`, the fixture world and `test=1`, sets all Playwright timeouts to
    180 s and closes the browser in `finally`.
  - On `page: 'index'` the game starts the systems of the real manifest, whatever the
    task is called. `manifest: [ids]` starts those instead, and `manifest: []` none:
    the tests of core by itself (`core.*` on the index page) pass `manifest: []`
    themselves. The integrated build is tested in the `game.*` scripts.
  - A test fails on `pageerror`, on any `console.error`, and on a non-empty
    `__game.errors`; the lib filters no messages. It fulfils requests to the Google
    Fonts hosts with an empty stylesheet (an aborted request would log a console
    error).
  - Rules for agents: one browser per agent at a time. Functional tests render at most
    20 frames. Look-review screenshots are 1280 × 720, at most 8 per run, saved to
    `tests/out/<system-id>/`; phone pictures (390 × 844 and 844 × 390) count within the
    same 8. Use `page.screenshot` only;
    code that reads the canvas back (photo mode, pause blur) must render and read in
    the same task, because the drawing buffer is not preserved.
  - **Phone profiles.** The lib offers an iPhone and an Android profile in portrait and
    landscape, and touch helpers. Every system with a screen presence or an input is
    tested on a phone profile in both orientations on Low, with its feature driven by
    touch (`docs/PHONE.md` §7).
  - `node tests/e2e/run.mjs [prefix…]` runs the scripts whose name starts with a
    prefix. A script that needs the real world prints SKIPPED and passes while
    `data/manifest.json` does not exist.
- **Hosted mode.** `tools/serve.mjs --hosted` serves the game the way the host does: it
  sends a Content-Security-Policy modelled on the host's (script sources limited to the
  page's own files, inline scripts and the library root, plus `'wasm-unsafe-eval'`) and
  `Access-Control-Allow-Origin: *`, serves `.mjs` as `text/javascript`, wraps the game
  in an `<iframe sandbox="allow-scripts">` shell (opaque origin: storage throws, pointer
  lock and fullscreen are refused, relative fetches need the CORS header) and exposes
  `node_modules` under a fake `/npm/<pkg>@<ver>/` root addressed with `?cdn=`. One e2e
  test, `tests/e2e/core.hosted-sim.mjs`, boots and drives the game through it. That
  test ignores exactly one console error, Chromium's "Blocked pointer lock…", which
  the browser logs whenever a sandboxed frame asks for the pointer: the game has to
  ask (4.5), because other hosts grant it. The exclusion is in that test, not in the
  lib.
- **Debug API** `window.__game`: `ready` (Promise), `ctx`, `step(n, dt)`, `render()`,
  `settle()`, `teleport(x, z, heading, y?)`, `view({ x, y, z, yaw, pitch })` (makes
  `debugcam` the camera owner; `view(null)` gives the camera back), `setTime(h)`,
  `setWeather(kind)`, `setQuality(tier)`, `stats()`, `errors`, `host`, and
  `cmd['<id>.<name>'](…)` for commands that systems register with
  `ctx.debug.register('<id>.<name>', fn)`.
  - `step(n, dt)` runs n frames of the frame order of 4.2 WITHOUT rendering (exactly
    one fixed step per frame when `dt = 1/60`), including `frame` and `preRender`.
    `render()` draws one frame. `await settle()` as in 4.8 S7.
  - `stats()` returns `{ calls: { shadow, main, post, aux }, triangles: { shadow, main,
    post, aux }, programs, textures, geometries, gpuMB, bodies, ms: { [systemId]: … } }`
    for the last drawn frame. Stage `aux` holds the draws that belong to no other
    stage: the scene renders asked for with `requestSceneRender` and the environment
    captures. The budgets of Appendix A.7 are checked against `shadow`, `main` and
    `post`. `ctx.gfx.stats()` is the same without `bodies` and `ms`; it walks the
    scene, so it is for tests and the overlay, not for every frame.
  - After `view` or `teleport`: `await settle()`, `step(1)`, `render()`.
  - `host` holds the results of core's host check (`src/core/hostcheck.js`): `modules`,
    `rapier`, `wasm`, `json`, `png` (relative fetches), `clipControl`, and — after the
    first Play click — `pointerLock`, `fullscreen`, `audio` (`AudioContext.resume`) and
    `storage` (a write). `fullscreen` records `document.fullscreenEnabled` at Play, not
    the result of a real request, because Play must not throw the player into
    fullscreen; `ctx.game.toggleFullscreen()` replaces it with the real outcome. The
    debug overlay (`debugToggle`) shows them with `errors` and `stats()`.
  - Commands that exist are listed in each system's document: `physics.*`
    (`physics.stats`, `physics.debugDraw`, `physics.groundAt`, `physics.dropBoxes`),
    `debugworld.*` (`show`, `list`, `check`, `count`, `far`), `freedrive.*` (`state`,
    `reset`, `follow`). `ctx.debug` also holds `errors`, `error(id, error, where)`,
    `host` and `cam` (the debug camera: `follow`, `place`, `set`, `pose`).
- **Core delivers in wave 1:**
  1. `tests/harness/index.html` using the same boot code and import map as
     `index.html`.
  2. `sys=` as in 4.2, with `physics` and `debugworld` listed explicitly when needed.
  3. Default lights, fog, environment and a sky-colour background from `ctx.env`, so
     lit materials are visible with no environment system, with neutral grey shadows
     (4.4).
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
whole game, runs the full phone pass of `docs/PHONE.md` §7 (after every wave, not only
in the last one), fixes cross-system defects, updates `docs/SYSTEMS.md` and republishes the
package that `tools/publish` builds (1.8).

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
   copy; never committed), then published (at that time as plain files; later versions as
   the package of 1.8). The `host`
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
tier, visual review tours, device passes (phones as in `docs/PHONE.md` §1; gamepad),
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

Phones are not on this list: the target of 1.6 binds in every wave (`docs/PHONE.md`).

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

Boot builds in scheduler priority order (4.6, 4.10): colliders, then the LOD0 quadrants
together with the LOD1 of their tiles, then the LOD1 of the other tiles. First play
waits only for `ctx.stream.playable` (the LOD0 quadrants, the LOD1 of the tiles that
hold them and the colliders, 4.8 S7); the LOD1 of the farther tiles continues behind
the title menu and after play starts.

### A.2 Terrain grids

| tier | LOD0 step | LOD1 step | far step | far terrain triangles (whole world) |
|---|---|---|---|---|
| low | 5 m | 25 m | 125 m | about 30 k |
| medium | 5 m | 10 m | 50 m | about 133 k |
| high | 5 m | 10 m | 25 m | about 456 k |
| ultra | 5 m | 10 m | 25 m | about 456 k |

LOD0 terrain is on the 5 m nodes on every tier (6.3 R4): the step is not a tier knob.
Triangles: an LOD0 quadrant is 5 000; an LOD1 tile is 5 000 at 10 m and 800 at 25 m.
Skirt depth: LOD0 6 m, LOD1 12 m, far 25 m. Far terrain is one batched mesh, one draw
call, with a geometry per 2.5 km chunk (at most 20, culled one by one, all-sea chunks left
out; the sea is 30 % of the rectangle), each made of one patch per 500 m tile with a skirt
on all four sides (4.8). A patch at step s has
n = 500/s cells a side and 2n² + 8n triangles: 64 at 125 m, 280 at 50 m, 960 at 25 m.
The table counts all 475 tiles.

### A.3 Pixels and render targets

| tier | maxPixelRatio | maxPixels | scene target samples | post |
|---|---|---|---|---|
| low | 1.5 | 0.9 Mpx | — (direct to canvas) | none (tone mapping only) |
| medium | 1.25 | 1.5 Mpx | 0 | full chain |
| high | 1.5 | 2.3 Mpx | 0 | full chain |
| ultra | 2.0 | 4.2 Mpx | 4 | full chain |

`renderScale` 0.6–1.0 in steps of 0.1, at most one change per 2 s. On phones
`maxPixelRatio` does not apply: the pixel budget of the tier alone decides, 0.9 / 1.5 / 2.3 /
2.8 Mpx on low / medium / high / ultra, and `renderScale` follows `docs/PHONE.md` §1. Post memory at 1080p, scene target
included: about 75 MB without MSAA (51 MB of the passes, 24 MB of the scene target), about
175 MB with 4×.

### A.4 Shadows and lights

| tier | `sun.shadow.mapSize` | shadow distance D (`sun.shadow.camera.far`) | pool (spot + point) |
|---|---|---|---|
| low | — (`castShadow = false`) | none | 0 |
| medium | 1024 | 200 m | 2 + 2 |
| high | 2048 | 300 m | 4 + 4 |
| ultra | 2048 | 400 m | 4 + 4 |

The pool has the size of the tier the session booted in, or was last re-initialised
in (4.4): a change between medium, high and ultra in play keeps it.
Two cascades in one atlas; 67 MB at 2048, about 17 MB at 1024. Static geometry casts
only within D + 100 m of the focus; vehicles and characters cast within 60 m. Shadow
pass on High: ≤ 350 k triangles and ≤ 200 draw calls.

### A.5 Far buildings

| tier | minimum mass area | drawn as | masses in the world above the threshold |
|---|---|---|---|
| low | 270 m², and only within 3 km of the focus | 4-vertex oriented box, no floor (10 triangles) | at most about 4 000 in view (40 k triangles) |
| medium | 80 m² | outline prism | about 21 600 |
| high | 40 m² | outline prism | about 25 800 |
| ultra | 20 m² | outline prism | about 30 400 |

An outline prism of n ≤ 8 vertices is 3n − 2 triangles (walls and roof, no floor).

### A.6 Surface maps

Distance = from the focus to the nearest point of the quadrant.

| quadrant or tile | low | medium | high and ultra |
|---|---|---|---|
| LOD0 quadrant, distance ≤ 100 m | 1024 × 1024 | 1024 × 1024 | 1024 × 1024 |
| LOD0 quadrant, distance 100–150 m | 512 × 512 | 512 × 512 | 1024 × 1024 |
| other LOD0 quadrants | 512 × 512 | 512 × 512 | 512 × 512 |
| LOD1 tile | one 256 × 256 | one 256 × 256 | one 256 × 256 |

Texel sizes, the overlap of 6.4 included: 1024 = 0.25 m, 512 = 0.5 m, 256 per tile = 2 m.
At 2 m the edges of pavements bead: a tile that touches the LOD0 ring may have 512 × 512
where the memory of the tier allows it (no tier does so yet). Memory with mips:
1024² 5.6 MB, 512² 1.4 MB, 256² 0.35 MB. Totals: about 80 MB on High
(9 × 5.6 + 15 × 1.4 + 24 × 0.35), ≤ 40 MB on Low. On Low too the quadrants around the
focus are 1024 × 1024: at 512 × 512 street edges are blurred from the driver's height.
No single upload above 4.2 MB.

### A.7 Frame budgets

High tier (mid-range laptop GPU, 1080p, 60 fps):

- triangles ≤ 2.2 M in the main pass, ≤ 350 k in the shadow pass;
- draw calls ≤ 450 main + ≤ 200 shadow + ≤ 25 post;
- GPU memory ≤ 520 MB (`stats().gpuMB`): 450 MB for the free-drive build of wave 2, and 70 MB for the systems of wave 3;
- CPU ≤ 8 ms per frame for all systems, of which streaming ≤ 4 ms.

High main-pass draw-call allocation (sum 450): terrain 12, buildings 30, flora 30,
streets 45, landmarks 15, ocean + sky + environment 10, vehicles 130, characters 60,
fx 40, reserve 78.

Low tier (phone):

- triangles ≤ 400 k, draw calls ≤ 150, both whole-frame totals;
- GPU memory ≤ 160 MB;
- on a phone JavaScript heap + WASM memory + `gpuMB` together ≤ 550 MB;
- materials, environment map, shadows and post-processing restricted as stated in 4.4.

Low triangle allocation (sum 400 k): terrain 60 k, far terrain 30 k, buildings 125 k,
far buildings 40 k, flora 40 k, streets 25 k, vehicles 50 k, characters 20 k, other
10 k.

Medium must stay within the High budgets; ultra has no budget of its own on a computer.
On a phone, `medium`, `high` and `ultra` keep the draw calls and triangles of High, and memory has limits of its own (`gpuMB` / heap, array buffers, WASM memory and `gpuMB`
together): low 160 / 550 MB, medium 400 / 850, high 600 / 1,000, ultra 680 / 1,100. On
every phone tier at most 14 MB are transferred before first play, the libraries not
counted (`docs/PHONE.md` §1).

### A.8 Scheduler and physics

- `streamBudgetMs`: 4 ms per frame in play, 12 ms per frame while loading; a job yields
  at least every 2 ms.
- `createCollider`: at most 3000 triangles per call (about 3 ms), one call per yield.
- Physics tick: ≤ 2 ms per 60 Hz tick with 40 driving cars, 80 sleeping parked cars and
  80 pedestrians (measured 1.55 ms); at most 9 characters on the character controller
  (the player + 8 NPCs; about 70 µs each per tick, 6.3 R11).
- Driving vehicles of the traffic, at most, and dynamic bodies among them: low 22 and 14,
  medium 36 and 26, high 64 and 40, ultra 84 and 48; the others run on rails without a body.
- CPU memory: terrain heightfield about 30 MB; surface class grid about 250 KB per
  loaded tile that has a file (an EMPTY tile has none).

### A.9 Data sizes and file counts

- `data/`: at most 48 MiB and 420 files; no file over 4 MiB except `height.png`.
- A hosted page holds at most 512 files in one version. The published package (1.8), code
  bundle and `data/` together: at most 440 files. `src/` has no file limit of its own.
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
  brotli). Phones: the ceiling of A.7.
- Canvas text waits for fonts at most 1.5 s.

## Amendments

**23 December 2026 — in line with the finished map pipeline, wave 2, the phone addendum and
the publishing limit.**

- 1.1, 1.8, 2, 9, A.9: published page loads a bundle; at most 512 files hosted, 440 in the package.
- 1.6, 4.5, 4.7, 4.12, 9, 10, A.3, A.7, A.10: phones as in `docs/PHONE.md`; memory limits and pixel budgets of phones per tier.
- 2, 5.10: `qa.py`, `list_names.py`, `names.json`, preview layer `data`; real stage inputs.
- 4.3: the game starts at 18:30, late afternoon.
- 4.4: `replace` also takes literal shader text; post passes are subclasses; two forms of shadow proxy; camera fov; conventions between systems.
- 4.8, 6 (table), A.2: far terrain is one batched mesh with a geometry per chunk.
- 5.2: step 3 (linear fade, steep sea bed, shelf level) and step 4 (weighted, levelled grading).
- 5.3: the cover raster holds natural ground only.
- 5.4: island kerbs, marks and controls without a line, canopies as masses, sign positions, garden walls, kerb parking; under a partial deck only the covered stretch is unpainted.
- 5.5: canopies have no far outline.
- 5.6: flag `bridge` means some part is on a deck; `s` of a control; signal rule, points on crossings, common clocks.
- 5.7: parish polygons are fallback zones; reach of viewpoint and beach anchors.
- 5.8: quay decks (case 4), partial decks, grade limits that give way, measured clearances, shelf level, deck heights at abutments.
- 6 (water): pool rim, `drawnHeightAt`.
- 6.1: six wheels, lights and repair, `onGround`, `solidAt`, impacts with people; character clips and levels.
- 6.3: R10d on cross-slopes; R10f freezing until colliders exist.
- 6.4, A.6: class levels, how the shader selects a family, id packing, map overlap, texel sizes, optional 512 × 512 LOD1 maps.
- 7: rule 2 counts instanced buffer geometry; rule 4 wording.
- 10: wave 1 exit item 4 (how it was published); phone pass after every wave; phones are no longer an overrun cut.
- A.3: post memory 75 MB. A.5: Low threshold 270 m², counts of the real data.

**23 December 2026 — traffic and streets in the game.** 4.4: the reflection cube of the driven car. 5.9, 6.3 R5: kerbs are lowered at
marked crossings; columns under bridges, masts of the railway and the floor of island platforms are solid. 6.1: contract of `traffic`. A.7: 520 MB on High on a computer. A.8: driving vehicles per tier.
