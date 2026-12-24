# Systems, hosting and state of the build

Kept by the integrator. The contract is `DESIGN.md`; for what exists, the files below and the code win.

## Index

| id | what | entry | doc |
|---|---|---|---|
| core | boot, frame loop, input, scheduler, tile stream, shell, saves, shared graphics state, debug camera, test library; not a registry system | `src/main.js` | [systems/core.md](systems/core.md) |
| world | loader and queries for the world data, road and path graphs, geometry builders; not a registry system (`ctx.world`) | `src/world/data/index.js` | [systems/world.md](systems/world.md) |
| `physics` | Rapier world, static colliders, queries, contacts, characters, interpolation | `src/physics/index.js` | [systems/physics.md](systems/physics.md) |
| `freedrive` | a catalogue vehicle with a driver, driving input, chase camera, readout, people at the start; until `player` lands | `src/dev/freedrive.js` | [systems/freedrive.md](systems/freedrive.md) |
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
| `audio` | sound; being built, not in the manifest yet | `src/audio/index.js` | [systems/audio.md](systems/audio.md) |
| `player` | walking, getting in and out, cameras; being built, not in the manifest yet | `src/player/index.js` | [systems/player.md](systems/player.md) |
| brand | the name, the title and the loading screen; used by the shell, not a registry system | `src/ui/brand/index.js` | [systems/brand.md](systems/brand.md) |
| `debugworld` | flat view of all world data; harness only, never in the manifest | `src/dev/debugworld.js` | [systems/debugworld.md](systems/debugworld.md) |
| publish | builds and checks the package that is published; not part of the game | `tools/publish` | [systems/publish.md](systems/publish.md) |
| pipeline | makes `data/` from the map sources; not part of the game | `tools/pipeline/run.py` | [systems/pipeline.md](systems/pipeline.md) |

Manifest (`src/systems.manifest.js`): `physics freedrive environment post terrain ocean buildings flora vehicles characters streets traffic`.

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

Wave 2, free-drive build, 2026-12-23, on `data/` build `5d4c8a7414eb0ff4`.

**Works**, tested through `index.html` on the real world: all four tiers; an 8.1 km lap (station, Marginal, São João, Estoril and back), driven
twice by the scripted driver with streaming: no fall, no frozen quadrant, the same number of geometries, textures and colliders after each
lap; all 19 vehicles drive 200 m; a day in time-lapse; vehicle, place, clock and weather kept over a reload; keyboard, touch and gamepad.

**Measured**, 1280 × 720, `tests/e2e/game.freedrive.mjs` part `spots`; noon and 23:30 differ by one main call. Budget (A.7): High 450 + 200 + 25
calls, 2.2 M + 350 k triangles, 450 MB; Low 150 calls, 400 k, 160 MB.

| place | tier | calls main + shadow + post | triangles main + shadow (the larger hour) | `gpuMB` |
|---|---|---|---|---|
| old town of Cascais | high | 78 + 62 + 22 | 1.25 M + 307 k | 400 |
| Marginal, Estoril seafront | high | 64 + 71 + 22 | 797 k + 187 k | 399 |
| hills above the circuit | high | 69 + 50 + 22 | 1.26 M + 226 k | 404 |
| old town of Cascais | low | 50 + 0 + 0 | 148 k + 0 k | 128 |
| Marginal, Estoril seafront | low | 47 + 0 + 0 | 121 k + 0 k | 129 |
| hills above the circuit | low | 34 + 0 + 0 | 139 k + 0 k | 130 |

- Start on the other tiers: medium 71 + 52 + 22 calls, 643 k + 160 k triangles, 293 MB; ultra 94 + 63 + 22, 1.77 M + 372 k, 543 MB.
- **High at 1920 × 1080 is at 440 to 443 MB of 450** (13 MB of it staging canvases that go after some idle seconds). `streets`, `landmarks` and `fx` have
  next to nothing to spend: about 64 MB are the shadow maps, 72 MB post and scene targets.
- CPU per frame, all systems' hooks, camera at rest: 0.6 to 1.4 ms on High, 0.3 to 1.0 ms on Low, on a busy machine without a GPU.
- Streaming, scripted drive along the Marginal, asked for 120 km/h (104 reached, bends slow it), 9000 frames with 4 ms for jobs, on a loaded 4-core
  machine with software GL: no frame waited for colliders. Time in jobs per frame, High / Low: 95 % below 7.0 / 5.5 ms, 99 % below 14 / 12.5 ms,
  longest 60 / 52 ms. **The 4 ms are not kept in the slowest 5 %**: the long slices are `terrain.resize`, `.quad` and `.tile` (one canvas raster and
  upload is one slice; together 3.3 s of 8.6 s in all on High). Cheapest remedy: upload in strips. 20 to 23 % of `buildings` slices were over 2 ms there; its
  buffers no longer grow.
- Load, everything served locally, software GL: first paint 0.08 s; playable after 9.2 s on High, 4.7 s on Low (not a statement about real
  machines). Transfer until playable, gzip: 9.2 MB on High, 8.7 on Low. The 8 MB of A.10 are for boot steps 1 to 4; this figure includes 2.1 MB that DESIGN 4.10
  wants after play starts: overview, backdrop and `paths.json` are requested during boot. Remedy: ask for them once `stream.playable` is true.

**What hurts the picture**, worst first (12 places, noon, golden hour, night, from the car and from 150 m up; `tests/out/game/`):

1. Night streets are dark: lamps, signals and signs give no light. Everywhere, most in the old town. `streets`, `fx`.
2. Boca do Inferno and the capes are smooth mounds without cliffs, cave or arch, walls stand free on the rock. Height data; `landmarks`.
3. Empty streets: no traffic, no walkers beyond the start. Wave 3.
4. Bridges, walls, kerbs and marks are a sketch, end at the LOD0 ring, and fences are opaque dark panels (circuit, citadel). `streets`.
5. Venues and landmarks are missing up close (citadel, lighthouses, casino). `landmarks`.
6. From above, the sea in the bay, at the marina and at Boca has large dark blotches and a murky brown rim along rock. `ocean`.
7. Beyond the LOD0 ring pavements and road edges are soft or beaded; scrub ends at the ring (Guincho). `terrain`, `flora`.
8. Large flat grey roofs and pale empty plazas (old town, marina, circuit). `buildings`, map data.
9. Shadows of palms and small trees are star-shaped blots (Birre, gardens). `flora`.
10. Low: no light from headlamps at night, so the road ahead is dark. `vehiclevisual`, by design of the tier.

**Known defects and gaps**

- No frame rate has been measured on a real GPU or phone; Safari and Firefox are untested.
- The scripted driver scrapes the bridge parapet near (2230, −340).
- The chase camera respects buildings, decks and ground only; trees, poles and garden walls can hide the car.
- 512² LOD1 ground maps were not done: about 17 MB that High does not have at 1080p.
- The map has slivers of a third class a few centimetres wide between road and lawn (plaza at 1235.4, −484.9, 4 to 5 cm); the ground maps draw
  them about twice as wide.
- Vehicles drive through people; nothing reports it (the next wave tests that itself).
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
  pavements and decks in one mesh (`streetsketch.js`).
- Traffic leaves rails only where `vehicles.solidAt` is true under the vehicle and both axles. `physics.isBuilt(tile, q)` is the test for one quadrant.

Where the real APIs differ from DESIGN, or help:

- `world.roads.route` avoids turning on the spot; `nearestEdge({ connected: true })` leaves out roads without a way back. Use it for spawns.
- `cockpitOf(type)` gives hip, floor and steering wheel for the `drive` clip (example in `systems/vehiclevisual.md`).
- `world.paths` is loaded during boot by `flora` (hold `flora.paths`), but `null` in `init`.
- `vehicle.state.onGround` is a number of wheels. `freedrive.car` is null for two frames while the vehicle changes: `despawn` is deferred.
- `streets` replaces `src/dev/streetsketch.js`, which stops by itself; `player` takes `driveInput`, `roadSpot`, `standHeight` and `framing`.
- Read "How it follows the tile protocol" in `systems/debugworld.md` before writing a streamed renderer.
- Far-field loads take `ctx.stream.hold('<id>.<what>')`, so that `settle()` waits for them.
- Set the pose of an object that physics interpolates through the body only.
- To put something at an anchor pass its height too, `ctx.game.teleport(a.x, a.z, a.heading, a.y)`.
- E2e tests on `page: 'index'` start the real manifest; `manifest: []` starts none. Test the build in `game.*`.
- Rigs for Node tests: `tests/lib/physics-rig.mjs`, `tests/lib/vehicles-rig.mjs`.

## Phone budgets

Measured 2026-12-23, 20:32 to 21:33 UTC, on `data/` build `5d4c8a7414eb0ff4` and a copy of the tree of 20:30 with eleven systems: the free-drive build with `streets`; no
traffic, `landmarks`, sound or people of wave 3. `tests/e2e/phoneperf.budget.mjs` prints these numbers and, after each, the share of every limit that is used; it fails when a tier
leaves its budget (docs/PHONE.md §1; the memory limits stand in `PHONE_BUDGETS` of `src/core/config.js`).

| tier | calls main + shadow + post | triangles main + shadow | `gpuMB` | in all, MB |
|---|---|---|---|---|
| low | 150 for the frame | 400 k for the frame | 160 | 550 |
| medium | 450 + 200 + 25 | 2.2 M + 350 k | 400 | 850 |
| high | 450 + 200 + 25 | 2.2 M + 350 k | 600 | 1,000 |
| ultra | 450 + 200 + 25 | 2.2 M + 400 k | 680 | 1,100 |

**Headroom**, most used share of each limit over the six places:

| tier | calls | triangles | `gpuMB` | in all |
|---|---|---|---|---|
| low | 39 % | 45 % | 78 % | 56 % |
| medium | 17 % main, 19 % shadow | 44 % main, 44 % shadow | **94 %** | 81 % |
| high | 21 %, 44 % | 74 %, **99 %** (old town, on its side) | 82 % | 86 % |
| ultra | 23 %, 51 % | **98 %** (marina, on its side), 97 % | 82 % | 87 % |

What is left: Low 35 MB, medium 23 MB, high 108 MB, ultra 122 MB of `gpuMB`. **The shadow pass of high is full**, and so are the triangles of ultra.

**How measured.** Chromium with software rendering, the reference phone as a profile (430 × 932, ratio 3, the pixels a phone gets). Calls, triangles and `gpuMB`: the
largest of 13:00, 23:30 (upright) and 23:30 on its side. Drive: 25 s by the scripted driver, asked for 90 km/h (top speed reached; bends slow it), calls and
triangles of all stages but the shadow pass. JavaScript memory after a garbage collection, `buffers` are array buffers. "In all" = heap + buffers + WASM + `gpuMB`; the canvas itself
(about 26 MB without multisampling, estimated) comes on top. Slices are scheduler slices over 50 ms in the drive, and the longest, on a busy 4-core machine.

| tier | place | calls main + shadow + post | triangles, k, main + shadow | drive: km/h: calls, k triangles | `gpuMB` | heap + buffers + WASM, MB | in all, MB | textures, geometries | slices over 50 ms, longest |
|---|---|---|---|---|---|---|---|---|---|
| low | station forecourt | 53 + 0 + 0 | 181 + 0 | 68: 47, 162 | 124 | 28 + 110 + 30 | 292 | 67, 60 | 0, 9 |
| low | old town | 52 + 0 + 0 | 144 + 0 | 65: 46, 161 | 124 | 29 + 112 + 31 | 296 | 66, 80 | 0, 18 |
| low | marina | 48 + 0 + 0 | 179 + 0 | 74: 47, 153 | 124 | 29 + 113 + 31 | 297 | 66, 93 | 0, 11 |
| low | Marginal, Estoril | 58 + 0 + 0 | 119 + 0 | 88: 46, 126 | 124 | 30 + 116 + 31 | 301 | 69, 103 | 0, 12 |
| low | Birre | 41 + 0 + 0 | 176 + 0 | 58: 38, 160 | 124 | 32 + 121 + 31 | 308 | 69, 107 | 0, 8 |
| low | A5, west end | 42 + 0 + 0 | 124 + 0 | 88: 42, 131 | 124 | 32 + 123 + 31 | 309 | 69, 111 | 0, 14 |
| medium | station forecourt | 76 + 25 + 22 | 762 + 116 | 68: 106, 728 | 376 | 33 + 232 + 34 | 676 | 104, 93 | 0, 7 |
| medium | old town | 73 + 24 + 22 | 804 + 152 | 65: 108, 793 | 375 | 34 + 233 + 38 | 680 | 106, 130 | 0, 21 |
| medium | marina | 77 + 38 + 22 | 966 + 120 | 74: 120, 808 | 377 | 35 + 235 + 38 | 684 | 104, 165 | 0, 37 |
| medium | Marginal, Estoril | 74 + 20 + 22 | 668 + 52 | 88: 101, 595 | 376 | 32 + 239 + 38 | 685 | 106, 182 | 0, 38 |
| medium | Birre | 63 + 30 + 22 | 739 + 127 | 58: 103, 634 | 377 | 33 + 242 + 38 | 690 | 107, 193 | 0, 16 |
| medium | A5, west end | 58 + 14 + 22 | 819 + 51 | 88: 98, 718 | 375 | 32 + 244 + 38 | 690 | 104, 189 | 0, 26 |
| high | station forecourt | 89 + 46 + 22 | 1354 + 269 | 68: 149, 1348 | 490 | 35 + 281 + 37 | 842 | 112, 106 | 0, 13 |
| high | old town | 84 + 48 + 22 | 1346 + 348 | 65: 156, 1365 | 488 | 32 + 284 + 39 | 843 | 109, 145 | 0, 17 |
| high | marina | 94 + 87 + 22 | 1626 + 305 | 74: 182, 1397 | 490 | 32 + 283 + 39 | 844 | 105, 182 | 0, 17 |
| high | Marginal, Estoril | 83 + 57 + 22 | 1090 + 154 | 88: 156, 1062 | 489 | 33 + 285 + 39 | 846 | 108, 191 | 0, 21 |
| high | Birre | 72 + 66 + 22 | 1319 + 298 | 58: 150, 1240 | 492 | 35 + 292 + 39 | 857 | 112, 212 | 0, 17 |
| high | A5, west end | 64 + 45 + 22 | 1307 + 145 | 88: 136, 1264 | 488 | 34 + 291 + 39 | 852 | 105, 204 | 0, 8 |
| ultra | station forecourt | 97 + 59 + 22 | 1815 + 296 | 68: 159, 1761 | 555 | 37 + 310 + 45 | 947 | 113, 117 | 0, 17 |
| ultra | old town | 93 + 54 + 22 | 1713 + 359 | 65: 172, 1685 | 554 | 38 + 312 + 45 | 948 | 110, 152 | 0, 13 |
| ultra | marina | 102 + 102 + 22 | 2167 + 389 | 74: 207, 1886 | 556 | 38 + 310 + 45 | 949 | 105, 193 | 0, 18 |
| ultra | Marginal, Estoril | 92 + 60 + 22 | 1529 + 181 | 88: 175, 1459 | 555 | 38 + 311 + 45 | 948 | 113, 204 | 0, 14 |
| ultra | Birre | 83 + 72 + 22 | 1843 + 344 | 58: 175, 1684 | 558 | 40 + 318 + 45 | 960 | 113, 219 | 0, 17 |
| ultra | A5, west end | 77 + 45 + 22 | 1744 + 183 | 88: 163, 1709 | 553 | 39 + 317 + 45 | 953 | 105, 210 | 0, 15 |

- Before first play (as plain modules, without the libraries, 2.0 MB): low 253 requests, 11.4 MB, 6.6 MB gzipped; medium 262, 12.0, 6.8; high 268, 12.6, 7.0; ultra 281, 13.9, 7.5. Limit 14.
- **Two laps of 8.1 km**: Low 25.0 → 25.5 MB heap, 108.1 → 108.1 buffers, 32.8 → 32.8 WASM, 115.4 → 115.4 `gpuMB`; high 25.2 → 25.9, 245.9 → 246.5, 41.2 → 41.5,
  404.7 → 404.7. Textures, geometries and programs do not grow.
- **Without `WEBGL_multi_draw`** (Firefox): at most 94 calls on Low, 503 on high (189 main, 119 shadow, 22 post, 173 for the reflections of the followed car). It runs; Low needs no merged path.
- **Every system built again** (quality across Low, a lost context): WebGL holds the same number of bytes after the third low → high → low as after the first (`phoneperf.leak.mjs`,
  part `tiers`). `gpuMB` counts only what the scene shows and cannot see a leak of this kind.
- CPU per frame of all systems' hooks at rest: under 2 ms on every tier on the test machine. This says nothing about a phone.
- Not measured, because it needs a phone: frame rate, heat, the frame time of uploads, whether WebKit keeps a page of this size, every pixel WebKit draws.
  The device report (pause menu, "Device report") is the way to get these numbers.

## Devices

No report from a real phone yet. One line per device report: device, system, tier, pixels, minute 1 and 10, memory, what looked wrong.
