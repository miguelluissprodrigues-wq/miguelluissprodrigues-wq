# Systems, hosting and state of the build

Kept by the integrator. The contract is `DESIGN.md`; for what exists, the files below and the code win.

## Index

| id | what | entry | doc |
|---|---|---|---|
| core | boot, frame loop, input, scheduler, tile stream, shell, saves, shared graphics state, debug camera, test library; not a registry system | `src/main.js` | [systems/core.md](systems/core.md) |
| world | loader and queries for the world data, road and path graphs, geometry builders; not a registry system (`ctx.world`) | `src/world/data/index.js` | [systems/world.md](systems/world.md) |
| `era` | which year it is: date, money, figures by part of the story, and the world without what was not built yet | `src/gameplay/era.js` | [systems/era.md](systems/era.md) |
| `physics` | Rapier world, static colliders, queries, contacts, characters, interpolation | `src/physics/index.js` | [systems/physics.md](systems/physics.md) |
| `freedrive` | the car that waits for the player; free roam, the sandbox without story: vehicles brought to the kerb, jumps to places, hour, weather, weapons; the word about a slow machine | `src/dev/freedrive.js` | [systems/freedrive.md](systems/freedrive.md) |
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
| `peds` | the people of the town | `src/ai/peds/index.js` | [systems/peds.md](systems/peds.md) |
| `audio` | all synthesised sound: vehicles, steps, ambience, town, menus | `src/audio/index.js` | [systems/audio.md](systems/audio.md) |
| `radio` | six stations of generated music | `src/audio/radio/index.js` | [systems/radio.md](systems/radio.md) |
| `voice` | dialogue spoken as well as written, asked once, a voice for everyone | `src/audio/voice/index.js` | [systems/voice.md](systems/voice.md) |
| `player` | on foot, in and out of vehicles, driving input, cameras, health, prompts, readout | `src/player/index.js` | [systems/player.md](systems/player.md) |
| `heat` | the alert of the police, 0 to 5, seen and search, slips and fines | `src/gameplay/heat.js` | [systems/heat.md](systems/heat.md) |
| `police` | officers, patrol cars, the pursuit and the arrest | `src/ai/police/index.js` | [systems/police.md](systems/police.md) |
| `combat` | fists and firearms, being hit, blood, armed people | `src/gameplay/combat/index.js` | [systems/combat.md](systems/combat.md) |
| `activities` | happenings in the streets and people to know; not in the manifest yet | `src/gameplay/activities/index.js` | [systems/activities.md](systems/activities.md) |
| `landmarks` | models of the landmarks and the venues, the beams of the lighthouses; not in the manifest yet | `src/world/landmarks/index.js` | [systems/landmarks.md](systems/landmarks.md) |
| `missions` | the story: missions 1 to 3, the eight tiles, the log | `src/gameplay/missions/index.js` | [systems/missions.md](systems/missions.md) |
| `economy` | the wallet | `src/gameplay/economy/index.js` | [systems/missions.md](systems/missions.md), "Wallet" |
| `save` | when the game is kept, the player's own slot, its copy on the hosting page, going on and a new game | `src/gameplay/save.js` | [systems/save.md](systems/save.md) |
| `landmarks` | lighthouses, forts, churches, stations and the invented places of the story: kiosk, store, boat | `src/world/landmarks/index.js` | none yet; brief LM1, head of the file |
| `ui` | the display over the game, the tile map, the menus, slips and postcards | `src/ui/index.js` | [systems/ui.md](systems/ui.md) |
| brand | the name, the title and the loading screen; used by the shell, not a registry system | `src/ui/brand/index.js` | [systems/brand.md](systems/brand.md) |
| `debugworld` | flat view of all world data; harness only, never in the manifest | `src/dev/debugworld.js` | [systems/debugworld.md](systems/debugworld.md) |
| publish | builds and checks the package that is published; not part of the game | `tools/publish` | [systems/publish.md](systems/publish.md) |
| pipeline | makes `data/` from the map sources; not part of the game | `tools/pipeline/run.py` | [systems/pipeline.md](systems/pipeline.md) |

Manifest (`src/systems.manifest.js`): `era physics freedrive environment post terrain ocean buildings flora vehicles characters streets player traffic peds audio ui landmarks heat police combat missions economy save radio`.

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

The first full build, 2026-12-25: the story with its first three missions, wallet and saving, free roam beside it, traffic, people, police and weapons; twenty-four systems, on `data/` build `5d4c8a7414eb0ff4`.

**From the title** (`tests/e2e/game.story.mjs`, by keys on High, by thumb on Low on the reference phone upright and wide; a pilot turns the player's own sticks):

- *New game* begins at half past six in the evening at the station with mission 1: black with the place and the hour, the objective on the display, the way on the tile map, no car. Played to its end among the traffic: seven to eight minutes of the game, €150 and €50 more for whole crates, the postcard,
  the word that a job is waiting, its marker and the house of the store on the map, saved.
- *Continue* after the page was loaded again: place, vehicle and its colour, clock, day, weather, money, health, weapons, missions done, radio station.
- Mission 2 failed by death (the hospital's slip, €200, then the postcard), by arrest (slip, fine, postcard) and by losing the van: each time on from the checkpoint, in the van.
- Between missions hospital and police station take their money from the wallet, and a car of his waits there; a tile is found, read and counted.
- *Free roam* is the town of a new game without story; nothing of it is saved. *Continue* puts the story back. *New game* over a save asks first and begins without loading the page again.

**The people** (`tests/e2e/game.town.mjs`, High and the reference phone on Low): about 80 people at a time on High, 30 on Low, 22 and 11 of them within 40 m in the old town; on foot and at 50 km/h nobody came into being in view (further off than `hidden` of the tier they dissolve in) and nobody stood in a carriageway;
the horn turns heads and clears the street, a car at 29 km/h at six people hit none; hands go up before a gun; a shot: he falls and bleeds, 30 to 50 run or cower, one phones, the alert comes; nothing is paid; who passes a body looks or goes away.

**The first minutes of free roam**, tested through `index.html` on the real map by `tests/e2e/game.play.mjs`, by keyboard (High) and by thumb (Low) on an iPhone and an Android phone, upright and wide:

- A new game begins on foot on the station forecourt; a red hatchback stands 6 m away, unlocked. He runs, gets in (1.3 to 1.5 s from the button), drives 320 m of the Marginal among the traffic at up to 49 km/h and gets out.
- "Free roam" in the pause menu takes him to the casino gardens of Estoril with his car. There he takes a parked car of the traffic (a theft), drives up behind somebody who waits at the lamps of the Marginal,
  gets out, pulls the driver out (a carjack; the driver stumbles off and runs) and drives away in that car. One car is his; the ones he left are nobody's, and `traffic` drives round them and takes them away out of sight.
- In every picture he stands on the ground (within 12 cm) or sits in the seat (within 35 cm); in about 300 looks a run the camera was never in a wall and nothing solid stood between it and him.
- The touch layouts change with him; every control is at least 48 px, inside the safe area, and none overlaps another or the text. Buttons that nothing answers are off.
- Motorcycle, three-wheeler, van and bus, brought by the menu: in, away, out.
- **Sound** (`GAME_PLAY=sound`): none before the first tap, then the town, steps, door, starter, engine, horn, a blow, the clicks of the menu; three volumes and a mute; a browser without sound plays the same opening.
- **The display** (`ui`): clock and money, health and armour, the weapon with its rounds, alert row with the search, vehicle dial, station, prompts, notes and lines, the tile map with police and search zone; its menu has every page the shell had, "Settings" holds
  picture (Smooth or Sharp, Advanced), sound, controls, language, weapons ("Blood and gore") and the device report. The readout of the shell is gone.
- **The police** (`game.police`, by keys and mouse on High, by thumb on four phones): too fast before a patrol and then stopped, an officer comes to the door, a word, €60, over. Driven on: level 2, a second patrol and a motorcycle with sirens; out of their sight the search drains
  and ends. Boxed in: the slip, the fine, his weapons gone, the pavement before the station four hours later. On foot he is run after; standing with empty hands he is taken unharmed. A shot in the street is level 3 at once: officers stop some 11 m off and fire. Knocked out: the
  hospital's slip, €200, the pavement before the hospital. No unit came into being in view or moved faster than it drives.
- **Fists and guns** (`game.fight`): a new game begins unarmed; the page "Free roam" gives each weapon. Three blows fell a man; an armed guard is hit and lies in a pool; from the wheel with pistol and sub-machine gun; at "Off" nothing red is drawn.
- Fines and bills are paid from the wallet; what is not there is forgiven.
- The package plays the same opening (`dist.smoke`), with the picture and the counts of the plain modules.

**The traffic**, tested again on 25 December with the manifest of that day (`tests/e2e/traffic.game.mjs`; `low` and `phone` with the numbers of vehicles a phone gets, `high` a desktop):

- The 8.1 km lap (station, Marginal, São João, Estoril and back) in the traffic of 17:30, twice round on Low and on High on a phone; once round on High on a desktop (its second round was not repeated on 25 December). No console error, nobody of the traffic drove into the player or into another, nobody came or went in view, no
  geometries, textures or vehicles left over. None touched a parked vehicle either. Longest stand in view 48 s, at a lamp. Vehicles at once: 18 on Low and 42 on High on a phone (11 and 12 real), 64 on High on a desktop (40 real).
- The player's car left standing in a lane: they brake, go round it (Marginal: 51 past in 150 s on High), and wait behind it at 15 km/h. Parked cars are solid and move when they are hit.
- All 19 vehicles drive; vehicle, place, clock and weather are kept over a reload; keyboard, touch and gamepad.
- Kerbs are lowered at marked crossings; columns under bridges, railway masts and the floor of island platforms are solid.

**What a player trips over in the first ten minutes**, in order (owner):

1. Upright, "Turn the phone on its side" covers the bottom of the view just when the first line is said (4 s, once). `core`.
2. The walk to the kiosk is 430 m and more than a minute with nothing to do but look; the hint about running comes late in it. `missions`.
3. On Low the player's head and shoulders from behind are a few flat faces, and it is what he looks at all the time. `characters`.
4. Doors do not open; he vanishes into the seat, and on Low nobody is seen at the wheel of a closed car. `characters`, `vehicles`.
5. With the phone on its side the plate of the radio lies over his own car for 5 s with every new piece. `ui`, `radio`.
6. The lanes at the fish quay are narrow and one-way: who misses the turn drives round a large block. Map data, `missions`.
7. Beside the van at dusk the camera is so near that its side fills half the picture. `player`.
8. By night the kiosk's lamps still burn a hole into the picture when one stands under them. `landmarks`.
9. After mission 1 a note says that a job is waiting; if he misses it, only two small signs on the map say where. `missions`, `ui`.
10. Who drives as he likes past a patrol is told to pull over; if he stops he waits some ten seconds for the officer, and nothing says that he should. `police`.
11. Guns lie at eight public places (`src/content/weapons.js`) and nothing tells him so. `combat`, `missions`.
12. Officers do not kneel, show no handcuffs, and the crews in their vehicles wear no uniform. `characters`, `police`.
13. "Rua Particular" and the like: signs of the map data that say nothing to a player. Map data.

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
3. The people of the far pavement are drawn with few faces on Low. `characters`.
4. `landmarks` is in the game since the kiosk, the store and the boat of the story are drawn by it, but its task was never reviewed.
5. The far carriageway of the A5 is bare in places on Low: 22 vehicles do not fill a motorway.
6. Large pale plain walls and flat roofs beside the railway. `buildings`, map data.

**Known defects and gaps**

- **Tests and the story.** `index.html` with the game's own manifest on the real map begins as free roam in tests (`roam=1`, `tests/e2e/lib/browser.mjs`), without story and without saving; `params: { roam: '0' }` is the game as the player has it. `tools/publish/measure.mjs` opens the page itself and needs `&roam=1`.
- **Lines changed on 25 December for the first full build**, in files of other tasks: `src/core/game.js`, `src/main.js` (`game.roaming`); `src/ui/menu/screens.js` (the title), `src/ui/index.js` (tile map painted behind the title, old notes go with Play), `src/ui/style.js` (the district takes two lines); `src/ai/police/index.js`, `unit.js` (cars
  see their own officers on foot; past one who runs on the side where no post stands); `src/ai/traffic/driver.js` (`off`: back to the street from rails no faster than he drives); `src/ai/peds/index.js`, `person.js` (the horn, somebody lying in the street, a third look before somebody appears); `src/world/landmarks/material.js`, `index.js` (less glare by night).
  `src/gameplay/missions/index.js` (nothing of the story in free roam; "Rest and save" writes the player's own slot).
- **Tests and the start on foot.** `phone.layout` and `phone.lifecycle` begin on foot, go to the wheel with `freedrive.reset()` and pass (24 December, evening). `phone.drive` (part `street`), `phoneperf.leak`
  (part `laps`, Low) have the same change and pass. `traffic.game` has it too; on phones it now runs with the numbers of vehicles a phone
  gets (`TRAFFIC_TIER=low|phone|high`), and `meet` passes on all three. `tools/publish/measure.mjs` has not been run since. `audio.game`, `radio.game` and `peds.look` name `freedrive` in their own list of systems and need `player` in it: their owners.
- **The walker sinks into ground that rises by more than about 20°** (`Walker._move` in `src/player/walker.js`: the slower climb of a slope is taken for a seam, and the second try drops the rise). Seen at Parede, Boca do Inferno, Malveira and the
  marina. Until it is mended there, `freedrive` puts him back onto the ground in every step (`systems/freedrive.md`); the harness without `freedrive` still has the fault.
- **Lines changed on 25 December where two systems meet.** `src/gameplay/heat/driving.js`, `heat.js`: who gets in off the road may roll to the street without an offence (the car waits on a forecourt with an officer on it). `src/ai/police/index.js`, `src/content/police.js`: by night only the nearest unit
  with a siren keeps its head lamps on within 50 m (`POLICE.lamps`; four pairs burned the road out to white), and officers stop 11 m before one with a gun in his hand (`fire.apart`) where they had walked into it. `src/ui`: a note goes with the line it came from; upright a slip hides the line under it; the station
  is shorter by the two buttons of `combat`; the page of keys knows aim, reload and weapon by touch, and fire and weapon at the wheel.
- Lines changed for the integration in files of other tasks: `src/player/index.js` (the prompt of the seated player brings no icon, so that the button shows the arrow out of a door); `src/audio/index.js` (the setting
  `audio.on` with its row "Sound" as the mute that the brief of the integration asks for, and a guard for a missing audio context).
- No frame rate has been measured on a real GPU or phone; Safari and Firefox are untested.
- Drivers under orders (`spawnScripted`) turn in car parks wider than the aisle and can touch a wall: at (2595, −195) once a lap, 5 m/s.
- For the map: a building reaches into the carriageway at (190, 9) and near (2042, −475), a sign stands in the turn at (2215, −371).
- The camera keeps out of buildings, walls, decks and ground; faster than 7 m/s posts and trunks pass through the view.
- 512² LOD1 ground maps were not done: about 17 MB that High does not have at 1080p.
- The map has slivers of a third class a few centimetres wide between road and lawn (plaza at 1235.4, −484.9, 4 to 5 cm); the ground maps draw
  them about twice as wide.
- `phoneperf.compat.mjs` fails on High: the fragment shader of `terrain.lod0` uses 236 uniform vectors, and WebGL 2 promises only 224. Light or ground pass.
- `vehiclevisual.sea.mjs` fails narrowly on medium: the part of a wading car below the surface shows in 0.0014 of the picture, wanted 0.002; the picture looks right. Car look pass.
- Trees and signs of the map stand within half a metre of the kerb line at (−213.7, −157), (−387.9, −123.7), (194, −228), (−387, −231): once in some ten minutes somebody of the traffic touches one. Map data.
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

Measured 2026-12-25, 10:51 to 11:18 UTC, on `data/` build `5d4c8a7414eb0ff4` with all twenty-four systems of the manifest, `peds`, `landmarks`, `missions`, `economy` and `save` among them (the times per system in the log name them), in free roam and with the police at peace; no `fx`.
Other tasks were writing to the tree meanwhile. `tests/e2e/phoneperf.budget.mjs` prints these numbers and, after each, the share of every limit that is used; it fails when a tier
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
| low | 37 % (Marginal) | 48 % (station) | 90 % (Marginal) | 66 % (A5) |
| medium | 18 % main (station), 21 % shadow (marina) | 41 % main, 59 % shadow (marina) | **97 %** (Marginal) | 86 % (Birre) |
| high | 20 %, 30 % (marina) | 75 % (marina), **96 %** (old town) | 86 % (Marginal) | 92 % (Birre) |
| ultra | 29 %, 34 % (station) | 92 % (marina), **97 %** (old town) | 86 % (Birre) | 92 % (Birre) |

What is left at the worst place:

| tier | calls | triangles | `gpuMB` | in all, MB |
|---|---|---|---|---|
| low | 94 | 207 k | 16 | 189 |
| medium | 368 main, 159 shadow | 1300 k main, 144 k shadow | 11 | 117 |
| high | 362 main, 140 shadow | 551 k main, 15 k shadow | 81 | 83 |
| ultra | 320 main, 133 shadow | 167 k main, 11 k shadow | 97 | 83 |

**What the people, the story and saving cost.** The same measurement (High, slowed four times, 180 s through the town, no pace keeper, three fixed steps in nearly every frame) with and without `peds`, `landmarks`, `missions`, `economy` and `save`, on a machine that let the page wait for 19 and 22 % of the time; it was twice as slow as in the
table below, so only proportions say something:

| mean ms of script a frame | without the five | with them |
|---|---|---|
| whole frame, median / 95 % | 73 / 121 | 95 / 155 |
| `peds`, all hooks | – | 4.9 |
| `characters`, all hooks | 0.5 | 2.0 |
| `missions` | – | 0.07 |
| `landmarks` | – | 0.09 |
| `save`, `economy` | – | under 0.03 |

Of the 23 ms more some 7 are theirs: people (4.9) and their figures (1.5). The rest is spread over all systems (more fixed steps in longer frames, the neighbours on the machine). **People are the dearest thing in peace**: `peds.people` is their knob, two rungs of the ladder. `missions`, `economy`, `save` and `landmarks` have no knob: there is nothing in
them worth shedding. A save is a job of the scheduler, 0.06 ms, never built inside a frame's hooks.

**What `ui`, `heat`, `police` and `combat` cost.** `tests/perf` on High, processor slowed four times, 180 s of driving through the town in real time, no pace keeper, on a machine on which the page waited for a processor in 20 % of the time (35 % in the last column), so that
the milliseconds are too high throughout and only their proportions say something. Mean ms of script a frame at three fixed steps:

| | without the four | with them, at peace | held at level 3, 120 s |
|---|---|---|---|
| whole frame, median / 95 % | 40 / 76 | 54 / 97 | 105 / 175 |
| `police` | – | 0.9 | 5.5 |
| `ui` | – | 0.7 | 1.6 |
| `heat`, `combat` | – | 0.2, 0.2 | 0.5, 0.2 |
| `vehicles` + `physics.step` + `traffic`, fixed steps | 6.1 | 9.9 | 22.4 |

Their own hooks are 2 ms of 57, 4 %. The rest of the difference is the vehicles they bring (the patrols, at level 3 four pursuers more), more fixed steps in longer frames, and the neighbours on the machine. **A pursuit is the dearest thing in the game.** What a slow phone sheds: `police.units` (vehicles from level 3, two officers, a closed
street), `combat.blood` (limbs, pools, wounds), fewer units by `PHONE_TIERS`; bodies that stay by tier (4 to 12). `ui` and `heat` have no knob. In the table below they are at peace: a dozen MB in all, and 8 MB of `gpuMB` together with the people that were rebuilt the same day.

`player`, `audio` and `radio` together cost 5 to 10 MB in all (heap and buffers; the sounds are array buffers), 1 to 3 MB of `gpuMB` and no more than a few calls. The figures are those of a player at the wheel; on foot the
picture is lighter, but the camera is nearer to the walls and to him.

The post stage uses 22 of its 25 calls on every tier but Low. **Tightest: the shadow pass of high and ultra in the old town (15 k and 11 k triangles left), and the memory of medium (11 MB left).** `peds` cost 6 to 10 MB of `gpuMB` on every tier. Whatever comes next (`landmarks`, `fx`) has to bring its own room on medium. Medium had been at 401 MB: 21 MB came off (ribbons of the main roads without gaps and double vertices, 13.6 to 5.8 MB, on high and ultra too;
far houses of medium as boxes, 20 to 11.6 MB; its overview picture at 0.6 of the size, 15.5 to 8.7 MB). Parked and driving cars were most of that
shadow pass (381 k triangles there before): they no longer go into the last cascade, which begins where their shadows end (`spareFar` in `src/ai/traffic/index.js`).

**How measured.** Chromium with software rendering, the reference phone as a profile (430 × 932, ratio 3, the pixels a phone gets). Calls, triangles and `gpuMB`: the
largest of 13:00, 23:30 (upright) and 23:30 on its side. Drive: 25 s by the scripted driver, asked for 90 km/h (top speed reached; bends slow it), calls and
triangles of all stages but the shadow pass. JavaScript memory after a garbage collection, `buffers` are array buffers. "In all" = heap + buffers + WASM + `gpuMB`; the canvas itself
(about 26 MB without multisampling, estimated) comes on top. Slices are scheduler slices over 50 ms in the drive, and the longest, on a busy 4-core machine.

| tier | place | calls main + shadow + post | triangles, k, main + shadow | drive: km/h: calls, k triangles | `gpuMB` | heap + buffers + WASM, MB | in all, MB | textures, geometries | slices over 50 ms, longest |
|---|---|---|---|---|---|---|---|---|---|
| low | station forecourt | 52 + 0 + 0 | 193 + 0 | 68: 50, 161 | 143 | 45 + 131 + 30 | 349 | 72, 82 | 0, 22 |
| low | old town | 52 + 0 + 0 | 148 + 0 | 65: 45, 148 | 143 | 48 + 133 + 31 | 354 | 74, 103 | 0, 11 |
| low | marina | 51 + 0 + 0 | 177 + 0 | 74: 48, 136 | 143 | 48 + 134 + 31 | 356 | 73, 105 | 0, 5 |
| low | Marginal, Estoril | 56 + 0 + 0 | 125 + 0 | 88: 45, 117 | 144 | 49 + 135 + 31 | 358 | 74, 111 | 0, 11 |
| low | Birre | 39 + 0 + 0 | 139 + 0 | 58: 40, 114 | 144 | 50 + 128 + 31 | 352 | 73, 112 | 0, 6 |
| low | A5, west end | 42 + 0 + 0 | 91 + 0 | 88: 40, 90 | 143 | 50 + 137 + 31 | 361 | 73, 109 | 0, 7 |
| medium | station forecourt | 82 + 29 + 22 | 763 + 146 | 68: 122, 674 | 384 | 52 + 248 + 33 | 717 | 123, 150 | 0, 11 |
| medium | old town | 66 + 33 + 22 | 741 + 148 | 65: 109, 658 | 383 | 54 + 252 + 33 | 721 | 116, 181 | 0, 13 |
| medium | marina | 71 + 41 + 22 | 900 + 206 | 74: 121, 740 | 387 | 54 + 251 + 33 | 724 | 112, 197 | 0, 11 |
| medium | Marginal, Estoril | 72 + 33 + 22 | 613 + 90 | 88: 131, 539 | 389 | 56 + 251 + 33 | 727 | 112, 202 | 0, 4 |
| medium | Birre | 66 + 38 + 22 | 708 + 169 | 57: 116, 612 | 386 | 57 + 257 + 34 | 733 | 112, 204 | 0, 16 |
| medium | A5, west end | 54 + 21 + 22 | 621 + 78 | 88: 97, 516 | 386 | 57 + 255 + 34 | 731 | 112, 203 | 0, 9 |
| high | station forecourt | 79 + 49 + 22 | 1342 + 261 | 68: 162, 1562 | 516 | 55 + 304 + 33 | 908 | 121, 148 | 0, 17 |
| high | old town | 73 + 51 + 22 | 1405 + 335 | 65: 155, 1574 | 515 | 57 + 301 + 33 | 906 | 120, 198 | 0, 15 |
| high | marina | 88 + 60 + 22 | 1649 + 309 | 74: 159, 1647 | 517 | 57 + 305 + 33 | 912 | 113, 207 | 0, 48 |
| high | Marginal, Estoril | 77 + 41 + 22 | 1023 + 150 | 88: 191, 1144 | 519 | 54 + 306 + 33 | 911 | 117, 207 | 0, 43 |
| high | Birre | 77 + 43 + 22 | 1386 + 289 | 58: 146, 1448 | 517 | 55 + 312 + 33 | 917 | 113, 209 | 0, 16 |
| high | A5, west end | 60 + 31 + 22 | 1220 + 154 | 88: 122, 1404 | 516 | 55 + 310 + 33 | 914 | 115, 207 | 0, 11 |
| ultra | station forecourt | 130 + 67 + 22 | 1700 + 292 | 68: 170, 1869 | 580 | 57 + 333 + 32 | 1002 | 137, 167 | 1, 66 |
| ultra | old town | 75 + 54 + 22 | 1724 + 339 | 65: 149, 1910 | 581 | 59 + 328 + 32 | 1001 | 121, 196 | 0, 33 |
| ultra | marina | 87 + 57 + 22 | 2030 + 322 | 75: 160, 2033 | 582 | 57 + 335 + 32 | 1006 | 113, 210 | 0, 28 |
| ultra | Marginal, Estoril | 89 + 49 + 22 | 1344 + 162 | 88: 183, 1434 | 583 | 59 + 337 + 32 | 1011 | 119, 216 | 1, 54 |
| ultra | Birre | 75 + 37 + 22 | 1643 + 277 | 58: 151, 1727 | 583 | 60 + 341 + 33 | 1017 | 113, 213 | 0, 17 |
| ultra | A5, west end | 65 + 29 + 22 | 1492 + 158 | 88: 124, 1677 | 582 | 59 + 338 + 33 | 1012 | 113, 213 | 0, 26 |

- Before first play (as plain modules, without the libraries, 2.0 MB): low 453 requests, 13.8 MB, 7.4 gzipped; medium 462 requests, 14.4 MB, 7.6 gzipped; high 468 requests, 14.9 MB, 7.8 gzipped; ultra 481 requests, 16.2 MB, 8.3 gzipped. Limit 14 (gzipped).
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
