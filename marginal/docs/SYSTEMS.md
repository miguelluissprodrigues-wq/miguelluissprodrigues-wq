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

On foot and at the wheel among traffic, with sound, 2026-12-24, fifteen systems, on `data/` build `5d4c8a7414eb0ff4`.

**The first minutes**, tested through `index.html` on the real map by `tests/e2e/game.play.mjs`, by keyboard (High) and by thumb (Low) on an iPhone and an Android phone, upright and wide:

- A new game begins on foot on the station forecourt; a red hatchback stands 6 m away, unlocked. He runs, gets in (1.3 to 1.5 s from the button), drives 320 m of the Marginal among the traffic at up to 49 km/h and gets out.
- "Free roam" in the pause menu takes him to the casino gardens of Estoril with his car. There he takes a parked car of the traffic (a theft), drives up behind somebody who waits at the lamps of the Marginal,
  gets out, pulls the driver out (a carjack; the driver stumbles off and runs) and drives away in that car. One car is his; the ones he left are nobody's, and `traffic` drives round them and takes them away out of sight.
- In every picture he stands on the ground (within 12 cm) or sits in the seat (within 35 cm); in about 300 looks a run the camera was never in a wall and nothing solid stood between it and him.
- The touch layouts change with him; every control is at least 48 px, inside the safe area, and none overlaps another or the text. Buttons that nothing answers (map) are off.
- Motorcycle, three-wheeler, van and bus, brought by the menu: in, away, out.
- **Sound** (`GAME_PLAY=sound`): none before the first tap, then the town, steps, door, starter, engine, horn, a blow, the clicks of the menu; three volumes and a mute; a browser without sound plays the same opening.
- The package plays the same opening (`dist.smoke`), with the picture and the counts of the plain modules.

**The traffic**, tested before `player` was in (`tests/e2e/traffic.game.mjs`; since then only its part `meet` on Low was repeated, see "Known defects and gaps"):

- The 8.1 km lap (station, Marginal, São João, Estoril and back) in the traffic of 17:30, twice round on Low and on High. No console error, nobody of the traffic drove into the player or into another, nobody came or went in view, no
  geometries, textures or vehicles left over. Longest stand in view 45 s, at a lamp. Vehicles at once: 22 on Low (14 real), 64 on High (40 real).
- The player's car left standing in a lane: they brake, go round it (Marginal: 51 past in 150 s on High), and wait behind it at 15 km/h. Parked cars are solid and move when they are hit.
- All 19 vehicles drive; vehicle, place, clock and weather are kept over a reload; keyboard, touch and gamepad.
- Kerbs are lowered at marked crossings; columns under bridges, railway masts and the floor of island platforms are solid.

**What a player trips over in the first two minutes**, in order:

1. Upright, "Turn the phone on its side" covers the bottom of the view just when he looks at himself for the first time (4 s, once).
2. The people on the forecourt stand like posts; he walks through them, and so does a car.
3. The car waits on the paving of the forecourt, about 10 m from the lane: the first metres go over paving, grass and a kerb. Nothing tells him where to go: no objective, no map.
4. Doors do not open; he vanishes into the seat. On Low nobody is seen at the wheel of a closed car.
5. Beside a car the camera has a roof in the lower half of the picture, upright most of all.
6. The first music needs a second or more after the tap, and each new station too.
7. A theft or a carjack has no consequence: no police, no heat.
8. The pause menu has nine entries; on a phone held wide it has to be scrolled.
9. "Rua Particular" and the like: signs of the map data that say nothing to a player.

**Vehicles in view** up to 200 m, moving, mean of 30 s (the High figure of `systems/traffic.md` in brackets):

| | Marginal 18:30 | Estoril signals 18:00 | roundabout 17:36 | old town 11:00 | station 18:30 | A5 08:30 | Marginal 23:30 |
|---|---|---|---|---|---|---|---|
| high | 16.5 (16.0) | 18.3 (20.3) | 14.8 (11.5) | 6.8 (4.4) | 3.4 (2.3) | 10.0 (12.3) | 2.3 |
| low | 8.4 | 14.8 | 9.4 | 1.6 | 1.7 | 2.7 | 0.4 |

High has up to 64 driving vehicles, of which at most 40 are dynamic bodies; the others run on rails (DESIGN A.8).

**Measured** in that lap, heaviest frame: Low 62 calls, 175 k triangles, 123 MB; High (1280 × 720) 104 + 78 + 22 calls, 1.37 M + 216 k triangles, 449 MB. Per tier and place: "Phone budgets" below.

From the build of 23 December, not measured again:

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

- **Tests and the start on foot.** `phone.layout` and `phone.lifecycle` begin on foot, go to the wheel with `freedrive.reset()` and pass (24 December, evening). `phone.drive` (part `street`), `phoneperf.leak`
  (part `laps`, Low) have the same change and pass. `traffic.game` has it too, but its part `meet` fails on Low: two vehicles of the traffic
  touch each other (three reports in 345 s; nobody touches the player's car, they go round it and keep behind it). `traffic`. The other parts and `tools/publish/measure.mjs` have not been run since. `audio.game`, `radio.game` and `peds.look` name `freedrive` in their own list of systems and need `player` in it: their owners.
- **The walker sinks into ground that rises by more than about 20°** (`Walker._move` in `src/player/walker.js`: the slower climb of a slope is taken for a seam, and the second try drops the rise). Seen at Parede, Boca do Inferno, Malveira and the
  marina. Until it is mended there, `freedrive` puts him back onto the ground in every step (`systems/freedrive.md`); the harness without `freedrive` still has the fault.
- Lines changed for the integration in files of other tasks: `src/player/index.js` (the prompt of the seated player brings no icon, so that the button shows the arrow out of a door); `src/audio/index.js` (the setting
  `audio.on` with its row "Sound" as the mute that the brief of the integration asks for, and a guard for a missing audio context).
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

Measured 2026-12-24, 12:05 to 12:48 UTC, on `data/` build `5d4c8a7414eb0ff4` with all fifteen systems of the manifest: `player`, `audio` and `radio` are in; no
`landmarks`, `fx`, `ui`, police or walking people. The other tasks were writing to the tree meanwhile. `tests/e2e/phoneperf.budget.mjs` prints these numbers and, after each, the share of every limit that is used; it fails when a tier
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
| low | 43 % (Marginal) | 44 % (station) | 80 % (Marginal) | 61 % (A5) |
| medium | 19 % main (station), 20 % shadow (marina) | 46 % main, 54 % shadow (marina) | **95 %** (Marginal) | 86 % (A5) |
| high | 24 % (Marginal), 31 % (marina) | 74 %, **91 %** (marina) | 82 % (Birre) | 89 % (Birre) |
| ultra | 30 % (station), 28 % (marina) | **92 %**, **91 %** (marina) | 82 % (Birre) | 90 % (Birre) |

What is left at the worst place:

| tier | calls | triangles | `gpuMB` | in all, MB |
|---|---|---|---|---|
| low | 86 | 222 k | 31 | 217 |
| medium | 364 main, 161 shadow | 1.19 M main, 162 k shadow | 19 | 122 |
| high | 340, 139 | 568 k, 32 k | 108 | 107 |
| ultra | 315, 143 | 178 k, 31 k | 125 | 112 |

`player`, `audio` and `radio` together cost 5 to 10 MB in all (heap and buffers; the sounds are array buffers), 1 to 3 MB of `gpuMB` and no more than a few calls. The figures are those of a player at the wheel; on foot the
picture is lighter, but the camera is nearer to the walls and to him.

The post stage uses 22 of its 25 calls on every tier but Low. **Tightest: the shadow pass of high and ultra at the marina, and the memory of medium.** Parked and driving cars were most of that
shadow pass (381 k triangles there before): they no longer go into the last cascade, which begins where their shadows end (`spareFar` in `src/ai/traffic/index.js`).

**How measured.** Chromium with software rendering, the reference phone as a profile (430 × 932, ratio 3, the pixels a phone gets). Calls, triangles and `gpuMB`: the
largest of 13:00, 23:30 (upright) and 23:30 on its side. Drive: 25 s by the scripted driver, asked for 90 km/h (top speed reached; bends slow it), calls and
triangles of all stages but the shadow pass. JavaScript memory after a garbage collection, `buffers` are array buffers. "In all" = heap + buffers + WASM + `gpuMB`; the canvas itself
(about 26 MB without multisampling, estimated) comes on top. Slices are scheduler slices over 50 ms in the drive, and the longest, on a busy 4-core machine.

| tier | place | calls main + shadow + post | triangles, k, main + shadow | drive: km/h: calls, k triangles | `gpuMB` | heap + buffers + WASM, MB | in all, MB | textures, geometries | slices over 50 ms, longest |
|---|---|---|---|---|---|---|---|---|---|
| low | station forecourt | 56 + 0 + 0 | 178 + 0 | 68: 53, 154 | 128 | 36 + 115 + 30 | 309 | 72, 89 | 0, 15 |
| low | old town | 57 + 0 + 0 | 138 + 0 | 65: 49, 147 | 127 | 39 + 117 + 31 | 314 | 70, 109 | 0, 16 |
| low | marina | 54 + 0 + 0 | 177 + 0 | 74: 51, 140 | 128 | 40 + 118 + 31 | 317 | 70, 115 | 0, 13 |
| low | Marginal, Estoril | 64 + 0 + 0 | 110 + 0 | 88: 54, 121 | 129 | 42 + 121 + 31 | 322 | 73, 122 | 0, 18 |
| low | Birre | 49 + 0 + 0 | 164 + 0 | 58: 43, 141 | 128 | 44 + 125 + 31 | 329 | 70, 126 | 0, 12 |
| low | A5, west end | 43 + 0 + 0 | 99 + 0 | 88: 44, 103 | 128 | 45 + 128 + 31 | 333 | 70, 129 | 0, 15 |
| medium | station forecourt | 86 + 27 + 22 | 774 + 112 | 68: 118, 769 | 373 | 43 + 242 + 34 | 692 | 110, 155 | 0, 19 |
| medium | old town | 78 + 26 + 22 | 808 + 137 | 65: 115, 777 | 373 | 45 + 242 + 38 | 698 | 110, 189 | 0, 16 |
| medium | marina | 86 + 39 + 22 | 1010 + 188 | 74: 136, 829 | 379 | 47 + 245 + 38 | 708 | 108, 200 | 0, 20 |
| medium | Marginal, Estoril | 85 + 32 + 22 | 675 + 77 | 88: 138, 601 | 381 | 50 + 250 + 38 | 718 | 110, 216 | 0, 15 |
| medium | Birre | 79 + 32 + 22 | 785 + 145 | 58: 118, 671 | 380 | 53 + 254 + 38 | 725 | 111, 215 | 0, 12 |
| medium | A5, west end | 61 + 16 + 22 | 756 + 56 | 88: 98, 642 | 381 | 55 + 255 + 38 | 728 | 108, 220 | 0, 11 |
| high | station forecourt | 96 + 47 + 22 | 1287 + 227 | 68: 147, 1315 | 485 | 46 + 289 + 37 | 857 | 112, 165 | 0, 18 |
| high | old town | 89 + 44 + 22 | 1347 + 279 | 65: 156, 1313 | 487 | 49 + 294 + 39 | 870 | 113, 198 | 0, 10 |
| high | marina | 103 + 61 + 22 | 1632 + 318 | 74: 167, 1391 | 489 | 51 + 292 + 39 | 872 | 109, 206 | 0, 21 |
| high | Marginal, Estoril | 110 + 51 + 22 | 1028 + 159 | 88: 202, 1147 | 491 | 54 + 296 + 39 | 880 | 112, 227 | 0, 14 |
| high | Birre | 90 + 52 + 22 | 1399 + 303 | 58: 154, 1250 | 492 | 58 + 303 + 40 | 893 | 116, 234 | 0, 16 |
| high | A5, west end | 65 + 32 + 22 | 1182 + 142 | 88: 124, 1131 | 491 | 55 + 303 + 40 | 889 | 109, 238 | 0, 41 |
| ultra | station forecourt | 135 + 56 + 22 | 1620 + 255 | 68: 168, 1613 | 545 | 49 + 317 + 45 | 956 | 114, 173 | 0, 37 |
| ultra | old town | 97 + 45 + 22 | 1684 + 282 | 65: 170, 1641 | 548 | 52 + 320 + 45 | 964 | 114, 198 | 0, 37 |
| ultra | marina | 112 + 57 + 22 | 2022 + 319 | 74: 182, 1795 | 549 | 53 + 320 + 45 | 966 | 109, 207 | 0, 26 |
| ultra | Marginal, Estoril | 118 + 54 + 22 | 1342 + 164 | 88: 193, 1434 | 554 | 56 + 321 + 45 | 976 | 117, 228 | 1, 62 |
| ultra | Birre | 101 + 54 + 22 | 1692 + 314 | 58: 165, 1522 | 555 | 61 + 328 + 45 | 988 | 117, 230 | 0, 38 |
| ultra | A5, west end | 84 + 30 + 22 | 1494 + 143 | 88: 134, 1397 | 553 | 63 + 328 + 45 | 988 | 109, 236 | 0, 30 |

- Before first play (as plain modules, without the libraries, 2.0 MB): low 318 requests, 12.2 MB, 6.8 MB gzipped; medium 327, 12.8, 7.1; high 333, 13.4, 7.3; ultra 346, 14.7, 7.7. Limit 14 (gzipped).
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
