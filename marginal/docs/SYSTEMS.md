# Systems, hosting and state of the build

Kept by the integrator. The contract is `DESIGN.md`; for what exists, the files below and the code win.

## Index

| id | what | entry | doc |
|---|---|---|---|
| core | boot, frame loop, input, scheduler, tile stream, shell, saves, shared graphics state, debug camera, test library; not a registry system | `src/main.js` | [systems/core.md](systems/core.md) |
| world | loader and queries for the world data, road and path graphs, geometry builders; not a registry system (`ctx.world`) | `src/world/data/index.js` | [systems/world.md](systems/world.md) |
| `physics` | Rapier world, static colliders, queries, contacts, characters, interpolation | `src/physics/index.js` | [systems/physics.md](systems/physics.md) |
| `freedrive` | free roam: the car that waits at the start, vehicles brought to the kerb, jumps to places, hour, weather, people at the start; until missions and `peds` | `src/dev/freedrive.js` | [systems/freedrive.md](systems/freedrive.md) |
| `environment` | clock, sun, moon, sky, clouds, weather, all light values | `src/env/index.js` | [systems/environment.md](systems/environment.md) |
| `post` | occlusion, glow, grading, antialiasing, tone mapping; nothing on Low | `src/gfx/post.js` | [systems/post.md](systems/post.md) |
| `terrain` | the ground: near, far, backdrop, all surface classes | `src/world/terrain/index.js` | [systems/terrain.md](systems/terrain.md) |
| `ocean` | sea, shoreline, pools, fresh water; height of the sea | `src/world/ocean/index.js` | [systems/ocean.md](systems/ocean.md) |
| `buildings` | houses of all levels of detail, far buildings | `src/world/buildings/index.js` | [systems/buildings.md](systems/buildings.md) |
| `flora` | trees, woods, shrubs, ground cover | `src/world/flora/index.js` | [systems/flora.md](systems/flora.md) |
| `streets` | kerbs, markings, signs, lamps and their light, signals, barriers, decks, rail | `src/world/streets/index.js` | [systems/streets.md](systems/streets.md) |
| shared surfaces | tileable surface layers for all world systems (`matlib`); a library, not a registry system | `src/gfx/matlib/index.js` | [systems/matlib.md](systems/matlib.md) |
| `vehicles` | vehicle entities and dynamics | `src/vehicles/index.js` | [systems/vehicles.md](systems/vehicles.md) |
| vehicle models | procedural models and the catalogue; used by `vehicles`, not a registry system | `src/vehicles/visual/index.js` | [systems/vehiclevisual.md](systems/vehiclevisual.md) |
| `characters` | procedural people and animation | `src/characters/index.js` | [systems/characters.md](systems/characters.md) |
| `traffic` | moving vehicles, parked cars, signals, the train | `src/ai/traffic/index.js` | [systems/traffic.md](systems/traffic.md) |
| `audio` | all synthesised sound: vehicles, steps, ambience, town, menus | `src/audio/index.js` | [systems/audio.md](systems/audio.md) |
| `radio` | six stations of generated music | `src/audio/radio/index.js` | [systems/radio.md](systems/radio.md) |
| `player` | on foot, in and out of vehicles, driving input, cameras, health, prompts, readout | `src/player/index.js` | [systems/player.md](systems/player.md) |
| `heat` | the alert of the police, 0 to 5, seen and search; being built | `src/gameplay/heat.js` | [systems/heat.md](systems/heat.md) |
| `police` | officers, patrol cars and the pursuit; being built | `src/ai/police/index.js` | [systems/police.md](systems/police.md) |
| `ui` | the display over the game and its menus; being built | `src/ui/index.js` | [systems/ui.md](systems/ui.md) |
| brand | the name, the title and the loading screen; used by the shell, not a registry system | `src/ui/brand/index.js` | [systems/brand.md](systems/brand.md) |
| `debugworld` | flat view of all world data; harness only, never in the manifest | `src/dev/debugworld.js` | [systems/debugworld.md](systems/debugworld.md) |
| publish | builds and checks the package that is published; not part of the game | `tools/publish` | [systems/publish.md](systems/publish.md) |
| pipeline | makes `data/` from the map sources; not part of the game | `tools/pipeline/run.py` | [systems/pipeline.md](systems/pipeline.md) |

Manifest (`src/systems.manifest.js`): `physics freedrive environment post terrain ocean buildings flora vehicles characters streets player traffic audio radio`.

Content: `src/content/vehicles.js` (19 vehicles), `src/content/characters.js` (cast, presets, outfits), `src/content/names.js`.

## Mesh names

The car the player drives mirrors its street: `src/vehicles/visual/street.js` draws a small cube of what stands round it, and finds that by
name. These names are a contract. Each is a mesh in the group of its system (`terrain`, `buildings`, `streets`, `landmarks`), directly in
the scene; who renames one changes `SEEN` there and this list. `tests/e2e/game.names.mjs` fails when one is missing on High at the start.

`terrain.lod0` `terrain.lod1` `buildings.near.wall` `buildings.near.solid` `buildings.mid.wall` `buildings.mid.solid`
`streets.paved` `streets.mark` `streets.mid` `landmarks.main` (once that system exists)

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

**Hosted smoke in the viewer emulator** (DESIGN 10, wave 1 exit, item 4), 2026-12-23, wave 1: the walking
skeleton on the fixture world as `data/`, with the two libraries copied beside the page under `npm/` and
`data-cdn="npm/"` on the import-map script (temporary copy only). The title card painted, both buttons
were reachable, the Play click started the game (box car on the ground, readout live), and the page logged
no error: module loading through the import map, `RAPIER.init()` and WebGL2 all work in the viewer's frame.
When the emulator runs without WebGL the game shows its own error card with a Reload button, as designed.
Still open: the published page in Chrome, Safari and Firefox, and on a phone (needs a person).
`physics.terrain` stays at `'world'` (one heightfield, about 31 MB) until a Low-tier phone shows otherwise.

## State of the build

Free drive among traffic, 2026-12-24, twelve systems, on `data/` build `5d4c8a7414eb0ff4`.

**Works**, tested through `index.html` on the real world:

- `tests/e2e/traffic.game.mjs`: the 8.1 km lap (station, Marginal, São João, Estoril and back) with a driver at the wheel of the player's car, in the traffic of 17:30,
  twice round on Low (reference phone) and on High. No console error, nobody of the traffic drove into the player or into another, nobody came or went in view, nobody on
  rails was near the player's car, no geometries, textures or vehicles left over. Longest stand in view 45 s, at a lamp. Vehicles at once: 22 on Low (14 real), 64 on High (40 real).
- The player's car left standing in a lane: they brake, go round it (Marginal: 51 past in 150 s on High), and wait behind it at 15 km/h. Parked cars are solid and move when they are hit.
- All 19 vehicles drive; two-wheelers go back at walking pace; vehicle, place, clock and weather are kept over a reload; keyboard, touch and gamepad.
- Kerbs are lowered at marked crossings; columns under bridges, railway masts and the floor of island platforms are solid.

**Vehicles in view** up to 200 m, moving, mean of 30 s (the High figure of `systems/traffic.md` in brackets):

| | Marginal 18:30 | Estoril signals 18:00 | roundabout 17:36 | old town 11:00 | station 18:30 | A5 08:30 | Marginal 23:30 |
|---|---|---|---|---|---|---|---|
| high | 16.5 (16.0) | 18.3 (20.3) | 14.8 (11.5) | 6.8 (4.4) | 3.4 (2.3) | 10.0 (12.3) | 2.3 |
| low | 8.4 | 14.8 | 9.4 | 1.6 | 1.7 | 2.7 | 0.4 |

High has up to 64 driving vehicles, of which at most 40 are dynamic bodies; the others run on rails (DESIGN A.8).

**Measured** in the lap, heaviest frame: Low 62 calls, 175 k triangles, 123 MB; High (1280 × 720) 104 + 78 + 22 calls, 1.37 M + 216 k triangles, 449 MB. Per tier and place: "Phone budgets" below.

From the free-drive build of 23 December, not measured again:

- CPU per frame, all systems' hooks, camera at rest: 0.6 to 1.4 ms on High, 0.3 to 1.0 ms on Low, on a busy machine without a GPU.
- Streaming, scripted drive along the Marginal, asked for 120 km/h (104 reached, bends slow it), 9000 frames with 4 ms for jobs, on a loaded 4-core
  machine with software GL: no frame waited for colliders. Time in jobs per frame, High / Low: 95 % below 7.0 / 5.5 ms, 99 % below 14 / 12.5 ms,
  longest 60 / 52 ms. **The 4 ms are not kept in the slowest 5 %**: the long slices are `terrain.resize`, `.quad` and `.tile` (one canvas raster and
  upload is one slice; together 3.3 s of 8.6 s in all on High). Cheapest remedy: upload in strips. 20 to 23 % of `buildings` slices were over 2 ms there; its
  buffers no longer grow.
- Load, everything served locally, software GL: first paint 0.08 s; playable after 9.2 s on High, 4.7 s on Low (not a statement about real
  machines). Transfer until playable, gzip: 9.2 MB on High, 8.7 on Low. The 8 MB of A.10 are for boot steps 1 to 4; this figure includes 2.1 MB that DESIGN 4.10
  wants after play starts: overview, backdrop and `paths.json` are requested during boot. Remedy: ask for them once `stream.playable` is true.

**What hurts the picture**, worst first (seven places by day, six at 23:30, High and Low):

1. Night away from the lamps is very dark: the marina, Birre and the A5 have no or one lamp within 60 m in the map, so only the car's own lights are there, and on Low their pool is faint. Under
   the lamps (station, old town, Marginal) the light is good on High; on Low the pools lie on the ground only, walls and cars stay dark. Map data, car look pass.
2. Boca do Inferno and the capes are smooth mounds without cliffs, cave or arch. Height data; `landmarks`.
3. Nobody walks but the player: a few people stand at the start. `peds`.
4. Venues and landmarks are missing up close (citadel, lighthouses, casino). `landmarks`.
5. The far carriageway of the A5 is bare in places on Low: 22 vehicles do not fill a motorway.
6. Double lines and edge lines have visible corners in bends (Estoril signals). `streets`.
7. Large pale plain walls and flat roofs beside the railway. `buildings`, map data.

**Known defects and gaps**

- No frame rate has been measured on a real GPU or phone; Safari and Firefox are untested.
- Drivers under orders (`spawnScripted`) turn in car parks wider than the aisle and can touch a wall: at (2595, −195) once a lap, 5 m/s.
- For the map: a building reaches into the carriageway at (190, 9) and near (2042, −475), a sign stands in the turn at (2215, −371).
- The camera keeps out of buildings, walls, decks and ground; faster than 7 m/s posts and trunks pass through the view.
- 512² LOD1 ground maps were not done: about 17 MB that High does not have at 1080p.
- The map has slivers of a third class a few centimetres wide between road and lawn (plaza at 1235.4, −484.9, 4 to 5 cm); the ground maps draw
  them about twice as wide.
- Vehicles drive through the people who stand at the start; the player himself is hit, thrown and hurt. He walks through people.
- `phoneperf.compat.mjs` fails on High: the fragment shader of `terrain.lod0` uses 236 uniform vectors, and WebGL 2 promises only 224. Light or ground pass.
- `vehiclevisual.sea.mjs` fails narrowly on medium: the part of a wading car below the surface shows in 0.0014 of the picture, wanted 0.002; the picture looks right. Car look pass.
- Three unit tests of `peds`, which is not in the manifest yet, fail.
- Limits of each system: the last sections of its document.

**For the next wave**

Conventions that hold in this build:

- Transparent objects use `renderOrder` −99 or more, to be drawn after the sky, and 30 or more to show in front of vehicle glass.
- Glow sprites: `depthWrite: false`, exposed brightness below 4 by day.
- Read `uFogColor` from `ctx.gfx.uniforms` at draw time; `env.sunDir` for glitter. `uKeyDir` and `uKeyColor` are there for sun or moon.
  Share the uniform object of `uEnvMap`: its value changes with every capture.
- `post.set(…, { layer: <own system id> })`, and again on `game:ready` after a tier change across Low.
- Boats and floating things: `ocean.drawnHeightAt`. Game rules: `ocean.heightAt`.
- Street surfaces: `terrain.surfaceMaterial(…)`, not passed to `registerMaterial` a second time. `surfaceMaterial(null)` with `aSurface` works for
  pavements and decks in one mesh.
- Traffic leaves rails only where `vehicles.solidAt` is true under the vehicle and both axles. `physics.isBuilt(tile, q)` is the test for one quadrant.

Where the real APIs differ from DESIGN, or help:

- `world.roads.route` avoids turning on the spot; `nearestEdge({ connected: true })` leaves out roads without a way back. Use it for spawns.
- `cockpitOf(type)` gives hip, floor and steering wheel for the `drive` clip (example in `systems/vehiclevisual.md`).
- `world.paths` is loaded during boot by `flora` (hold `flora.paths`), but `null` in `init`.
- `vehicle.state.onGround` is a number of wheels. `player.vehicle` is null on foot and until he sits. `despawn` is deferred to the end of the tick.
- A test that begins at the wheel: after Play `freedrive.reset()` puts the player into a hatchback in the nearest free lane; `freedrive.state()` is null on foot, `player.state()` always answers.
- `driveInput`, `roadSpot`, `freeSpot` and `standHeight` are exported by `src/player/index.js`. Something to use on foot: `player.interactables.add`. A vehicle he may take: `vehicle.free = true`; one that `traffic` must leave alone: `vehicle.owner`.
- Read "How it follows the tile protocol" in `systems/debugworld.md` before writing a streamed renderer.
- Far-field loads take `ctx.stream.hold('<id>.<what>')`, so that `settle()` waits for them.
- Set the pose of an object that physics interpolates through the body only.
- To put something at an anchor pass its height too, `ctx.game.teleport(a.x, a.z, a.heading, a.y)`.
- E2e tests on `page: 'index'` start the real manifest; `manifest: []` starts none. Test the build in `game.*`.
- Rigs for Node tests: `tests/lib/physics-rig.mjs`, `tests/lib/vehicles-rig.mjs`.

## Phone budgets

Measured 2026-12-24, 06:55 to 07:20 UTC, on `data/` build `5d4c8a7414eb0ff4` and a copy of the tree of 06:52 with twelve systems: `streets` and `traffic` are in; no
`player`, `landmarks`, sound or people of wave 3. `tests/e2e/phoneperf.budget.mjs` prints these numbers and, after each, the share of every limit that is used; it fails when a tier
leaves its budget (docs/PHONE.md §1; the memory limits stand in `PHONE_BUDGETS` of `src/core/config.js`).

| tier | calls main + shadow + post | triangles main + shadow | `gpuMB` | in all, MB |
|---|---|---|---|---|
| low | 150 for the frame | 400 k for the frame | 160 | 550 |
| medium | 450 + 200 + 25 | 2.2 M + 350 k | 400 | 850 |
| high | 450 + 200 + 25 | 2.2 M + 350 k | 600 | 1,000 |
| ultra | 450 + 200 + 25 | 2.2 M + 350 k | 680 | 1,100 |

**Headroom**, most used share of each limit over the six places:

| tier | calls | triangles | `gpuMB` | in all |
|---|---|---|---|---|
| low | 43 % (Marginal) | 44 % (marina) | 80 % (Marginal) | 59 % (A5) |
| medium | 20 % main (station), 20 % shadow (marina) | 46 % main, 56 % shadow (marina) | **94 %** (Marginal) | 84 % (A5) |
| high | 23 % (station), 30 % (marina) | 74 %, 90 % (marina) | 82 % (Birre) | 88 % (Birre) |
| ultra | 29 % (station), 31 % (Marginal) | **92 %**, 90 % (marina) | 81 % (Birre) | 89 % (Birre) |

What is left at the worst place:

| tier | calls | triangles | `gpuMB` | in all, MB |
|---|---|---|---|---|
| low | 85 | 223 k | 32 | 223 |
| medium | 360 main, 160 shadow | 1.18 M main, 153 k shadow | 23 | 135 |
| high | 348, 141 | 574 k, 36 k | 111 | 121 |
| ultra | 318, 139 | 176 k, 36 k | 127 | 121 |

The post stage uses 22 of its 25 calls on every tier but Low. **Tightest: the shadow pass of high and ultra at the marina, and the memory of medium.** Parked and driving cars were most of that
shadow pass (381 k triangles there before): they no longer go into the last cascade, which begins where their shadows end (`spareFar` in `src/ai/traffic/index.js`).

**How measured.** Chromium with software rendering, the reference phone as a profile (430 × 932, ratio 3, the pixels a phone gets). Calls, triangles and `gpuMB`: the
largest of 13:00, 23:30 (upright) and 23:30 on its side. Drive: 25 s by the scripted driver, asked for 90 km/h (top speed reached; bends slow it), calls and
triangles of all stages but the shadow pass. JavaScript memory after a garbage collection, `buffers` are array buffers. "In all" = heap + buffers + WASM + `gpuMB`; the canvas itself
(about 26 MB without multisampling, estimated) comes on top. Slices are scheduler slices over 50 ms in the drive, and the longest, on a busy 4-core machine.

| tier | place | calls main + shadow + post | triangles, k, main + shadow | drive: km/h: calls, k triangles | `gpuMB` | heap + buffers + WASM, MB | in all, MB | textures, geometries | slices over 50 ms, longest |
|---|---|---|---|---|---|---|---|---|---|
| low | station forecourt | 56 + 0 + 0 | 174 + 0 | 68: 53, 153 | 127 | 32 + 114 + 30 | 304 | 71, 89 | 0, 16 |
| low | old town | 57 + 0 + 0 | 138 + 0 | 65: 49, 146 | 127 | 34 + 116 + 31 | 308 | 70, 106 | 0, 16 |
| low | marina | 54 + 0 + 0 | 177 + 0 | 74: 51, 140 | 128 | 35 + 117 + 31 | 311 | 70, 114 | 0, 16 |
| low | Marginal, Estoril | 65 + 0 + 0 | 112 + 0 | 88: 54, 117 | 128 | 37 + 120 + 31 | 316 | 73, 122 | 0, 23 |
| low | Birre | 47 + 0 + 0 | 163 + 0 | 58: 43, 140 | 128 | 40 + 125 + 31 | 324 | 73, 126 | 0, 13 |
| low | A5, west end | 43 + 0 + 0 | 99 + 0 | 88: 44, 102 | 128 | 41 + 127 + 31 | 327 | 73, 129 | 0, 13 |
| medium | station forecourt | 88 + 23 + 22 | 770 + 120 | 68: 118, 770 | 370 | 39 + 238 + 34 | 680 | 108, 155 | 0, 13 |
| medium | old town | 78 + 26 + 22 | 809 + 163 | 65: 117, 779 | 370 | 40 + 238 + 38 | 687 | 110, 187 | 0, 12 |
| medium | marina | 88 + 39 + 22 | 1015 + 197 | 65: 135, 829 | 377 | 43 + 242 + 38 | 700 | 108, 197 | 0, 8 |
| medium | Marginal, Estoril | 87 + 32 + 22 | 678 + 76 | 88: 137, 603 | 377 | 45 + 246 + 38 | 706 | 110, 211 | 0, 13 |
| medium | Birre | 83 + 34 + 22 | 794 + 160 | 58: 125, 678 | 377 | 48 + 250 + 38 | 713 | 111, 212 | 0, 9 |
| medium | A5, west end | 60 + 12 + 22 | 759 + 50 | 88: 96, 644 | 377 | 49 + 251 + 38 | 715 | 108, 217 | 0, 9 |
| high | station forecourt | 102 + 41 + 22 | 1303 + 219 | 68: 150, 1295 | 483 | 41 + 289 + 37 | 849 | 116, 170 | 0, 40 |
| high | old town | 91 + 44 + 22 | 1353 + 280 | 65: 158, 1366 | 484 | 45 + 292 + 39 | 860 | 113, 198 | 0, 12 |
| high | marina | 101 + 59 + 22 | 1626 + 314 | 74: 166, 1384 | 486 | 46 + 291 + 39 | 862 | 109, 203 | 0, 11 |
| high | Marginal, Estoril | 101 + 54 + 22 | 1029 + 158 | 88: 190, 1166 | 488 | 49 + 295 + 39 | 870 | 112, 221 | 0, 14 |
| high | Birre | 91 + 50 + 22 | 1406 + 293 | 58: 163, 1300 | 489 | 49 + 301 + 39 | 879 | 116, 230 | 0, 18 |
| high | A5, west end | 66 + 30 + 22 | 1180 + 134 | 88: 127, 1110 | 488 | 50 + 301 + 39 | 878 | 109, 235 | 0, 20 |
| ultra | station forecourt | 132 + 53 + 22 | 1624 + 240 | 68: 177, 1577 | 543 | 44 + 316 + 45 | 948 | 117, 177 | 0, 21 |
| ultra | old town | 103 + 43 + 22 | 1681 + 272 | 58: 170, 1602 | 545 | 47 + 318 + 45 | 954 | 114, 202 | 0, 7 |
| ultra | marina | 113 + 57 + 22 | 2024 + 314 | 74: 178, 1789 | 548 | 49 + 317 + 45 | 959 | 109, 208 | 0, 22 |
| ultra | Marginal, Estoril | 122 + 61 + 22 | 1354 + 182 | 88: 194, 1422 | 552 | 50 + 320 + 45 | 966 | 117, 233 | 0, 10 |
| ultra | Birre | 101 + 54 + 22 | 1697 + 311 | 58: 157, 1562 | 553 | 55 + 326 + 45 | 979 | 117, 230 | 0, 8 |
| ultra | A5, west end | 84 + 31 + 22 | 1490 + 141 | 88: 136, 1368 | 551 | 57 + 325 + 45 | 978 | 109, 233 | 0, 13 |

- Before first play (as plain modules, without the libraries, 2.0 MB): low 270 requests, 11.7 MB, 6.7 MB gzipped; medium 279, 12.3, 6.9; high 285, 12.9, 7.1; ultra 298, 14.2, 7.6. Limit 14.
- Before `traffic` (23 December). **Two laps of 8.1 km**: Low 25.0 → 25.5 MB heap, 108.1 → 108.1 buffers, 32.8 → 32.8 WASM, 115.4 → 115.4 `gpuMB`; high 25.2 → 25.9, 245.9 → 246.5, 41.2 → 41.5,
  404.7 → 404.7. Textures, geometries and programs do not grow.
- **Without `WEBGL_multi_draw`** (Firefox), with `traffic`: at most 113 calls on Low, 658 on high (276 main, 123 shadow, 22 post, 237 for the reflections of the followed car: old town). It runs; Low needs no merged path.
- **Every system built again** (quality across Low, a lost context): WebGL holds the same number of bytes after the third low → high → low as after the first (`phoneperf.leak.mjs`,
  part `tiers`). `gpuMB` counts only what the scene shows and cannot see a leak of this kind.
- CPU per frame of all systems' hooks at rest: under 2 ms on every tier on the test machine. This says nothing about a phone.
- Not measured, because it needs a phone: frame rate, heat, the frame time of uploads, whether WebKit keeps a page of this size, every pixel WebKit draws.
  The device report (pause menu, "Device report") is the way to get these numbers.

## Devices

No report from a real phone yet. One line per device report: device, system, tier, pixels, minute 1 and 10, memory, what looked wrong.
