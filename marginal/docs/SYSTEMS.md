# Systems, hosting and state of the build

Kept by the integrator. The contract is `DESIGN.md`; for what exists, the files below and the code win.

## Index

| id | what | entry | doc |
|---|---|---|---|
| core | boot, frame loop, input, scheduler, tile stream, shell, saves, shared graphics state, debug camera, test library; not a registry system | `src/main.js` | [systems/core.md](systems/core.md) |
| world | loader and queries for the world data, road and path graphs, geometry builders; not a registry system (`ctx.world`) | `src/world/data/index.js` | [systems/world.md](systems/world.md) |
| `physics` | Rapier world, static colliders, queries, contacts, characters, interpolation | `src/physics/index.js` | [systems/physics.md](systems/physics.md) |
| `debugworld` | flat-shaded view of all world data, overlays; throw-away | `src/dev/debugworld.js` | [systems/debugworld.md](systems/debugworld.md) |
| `freedrive` | box car, driving input, chase camera, readout; until `player` lands | `src/dev/freedrive.js` | [systems/freedrive.md](systems/freedrive.md) |

Manifest (`src/systems.manifest.js`): `physics`, `debugworld`, `freedrive`.

Content: `src/content/vehicles.js` (catalogue seed: `hatch_a`, `van_a`, `scooter_a`; units and signs in its
header) and `src/content/names.js` (display names of all 19 vehicles and the four stations).
`tests/unit/game.catalogue.test.mjs` checks every entry added later for missing fields and physical sense.

## Hosting

The game is published as static files (`index.html`, `src/`, `data/`) inside a sandboxed frame.

Verified in the real viewer's emulator, before the game existed (project rules, not repeated here):

- ES modules from own files, with the import map injected by a classic script before the first module;
- `RAPIER.init()`: WebAssembly compiles;
- WebGL2 with `EXT_clip_control` (reversed depth) in Chromium;
- relative `fetch` of own `.json` and `.png`, `DecompressionStream('deflate')`, `createImageBitmap`;
- `localStorage` (may still throw elsewhere: only `ctx.storage` touches it);
- inside a click handler: pointer lock, fullscreen, `AudioContext.resume()`. Other hosts and browsers may
  refuse them; the game must stay playable then;
- `window.claude.hot` exists. External hosts other than the pinned library CDN and Google Fonts are blocked.

`__game.host` of this build with the full manifest in our own simulation of a strict host
(`tests/e2e/core.hosted-sim.mjs`: opaque origin, Content-Security-Policy, libraries from a CDN root):

| check | result |
|---|---|
| `modules`, `rapier`, `wasm`, `json`, `png`, `clipControl` | true |
| `audio` (`AudioContext.resume` in the Play click) | true |
| `pointerLock`, `fullscreen`, `storage` | false: refused by the sandbox, as intended |

It boots, plays, pauses, resumes and teleports there. Chromium logs one error, "Blocked pointer lock…",
which the test ignores.

**Hosted smoke in the viewer emulator** (DESIGN 10, wave 1 exit, item 4), 2026-12-23: the walking
skeleton on the fixture world as `data/`, with the two libraries copied beside the page under `npm/` and
`data-cdn="npm/"` on the import-map script (temporary copy only). The title card painted, both buttons
were reachable, the Play click started the game (box car on the ground, readout live), and the page logged
no error: module loading through the import map, `RAPIER.init()` and WebGL2 all work in the viewer's frame.
When the emulator runs without WebGL the game shows its own error card with a Reload button, as designed.
Still open: the published page in Chrome, Safari and Firefox, and on a phone (needs a person).
`physics.terrain` stays at `'world'` (one heightfield, about 31 MB) until a Low-tier phone shows otherwise.

## State of the build

Wave 1, walking skeleton, 2026-12-23.

**Works** (`tests/e2e/game.skeleton.mjs`, on the fixture world): title card in both languages; Play by
click, tap and gamepad; the car drives, steers, brakes, reverses and stays on the ground; pause, language
change and resume; teleports, also on to a pier and a bridge; return to the nearest
public road on request, from the roof, from the
sea and at the world border; touch controls; a simulated gamepad; Low, High, and a change from Low to
Medium while playing; the real frame loop. No console errors, `__game.errors` empty.

**Real data.** `data/` does not exist yet, so the build has never seen real roads, buildings or anchors.
It switches by itself once `data/manifest.json` is there, and the skeleton test then runs on both worlds.
Checked in a scratch copy with the terrain-only pipeline output as `data/`: it is picked up with no code
change, and the car drove 20 s over the hills above Guincho at up to 130 km/h without leaving the ground.

**`stats()` at the default spawn of the fixture**, 1280 × 720, after everything has loaded:

| tier | draw calls | triangles | GPU memory | budget (A.7) |
|---|---|---|---|---|
| low | 26 | 21 100 | 27 MB | 150, 400 k, 160 MB |
| high | 26 main, 29 shadow, 1 post | 28 600 main, 6 300 shadow | 112 MB | 450 + 200 + 25, 2.2 M + 350 k, 450 MB |

The fixture is nearly empty: these numbers say nothing about the real town.

**Known defects and gaps**

- No frame rate has been measured on a real GPU or phone.
- The chase camera goes through buildings and trees.
- Limits of each system: the last section of its document.

**For the next wave**

- `debugworld` and the real `terrain` and `buildings` use the same `tileMask` channels: never both. Take it
  out of the manifest when they arrive.
- How to hand `freedrive` a catalogue vehicle: `systems/freedrive.md`. Keep `driveInput`.
- Read "How it follows the tile protocol" in `systems/debugworld.md` before writing a streamed renderer:
  LOD0 has to wait for the LOD1 of its tile (queue that with priority 1), far terrain needs skirts around
  every tile. Jobs queued with `{ tile, q }` are cancelled when the quadrant changes LOD: never tag a part of
  a tile's LOD1 with `q`.
- Far-field loads take `ctx.stream.hold('<id>.<what>')`, so that `settle()` waits for them.
- LOD0 terrain has to use the 5 m nodes on Low too: kerbs, marks and colliders follow that surface.
- Set the pose of an object that physics interpolates through the body only. Writing `rotation.y` of such an
  object goes wrong, because its Euler angles come from a quaternion.
- To put something at an anchor pass its height too, `ctx.game.teleport(a.x, a.z, a.heading, a.y)`, or an
  anchor on a bridge ends in the street below. `ctx.game.start` carries the height of an anchor.
- E2e tests on `page: 'index'` start the real manifest; `manifest: []` starts none. Test the build in `game.*`.
- The rig for physics unit tests is `tests/lib/physics-rig.mjs`.
