# ocean — the sea, pools and fresh water

`src/world/ocean/`. Draws every water surface: the Atlantic at y = 0 to the horizon with its shoreline, and
in LOD0 quadrants the basins and water of `pool` and `water` polygons. Answers how high the sea is at a point.

## API: `ctx.systems.ocean`

| member | result |
|---|---|
| `heightAt(x, z)` | height of the sea surface **now**, metres above y = 0, waves included; 0 on dry land. About 0.5 µs, no allocation |
| `drawnHeightAt(x, z)` | the same surface **as it is drawn** from where the camera is now, on this tier: `heightAt` near the camera, less and less of it with the distance, 0 where the mesh is flat. For everything that floats and is seen. Same cost, no allocation |
| `normalAt(x, z, out?)` | `[nx, ny, nz]`, unit, of the surface of `heightAt` over 1 m (four `heightAt`); allocation-free when `out` is given |
| `depthAt(x, z)` | depth of the still sea in metres, 0 on land (`max(0, −world.heightAt)`) |
| `exposureAt(x, z)` | 0…1, how open the place is to the Atlantic swell: about 1 at Guincho and Cabo Raso, 0.85 at Boca do Inferno, 0.35 at Tamariz, 0.12 in Cascais bay, 0 in the marina. For surf sound and spray |
| `runUp` | metres above y = 0 that waves wet on an open beach (0.26 by default) |
| `shoreMap` | `{ texture, grid }`: the exposure for shaders, red channel at `(p − worldMin) · grid.xy + 0.5 · grid.zw`. Null before `init` |
| `waves` | the live `WaveState`, read-only: `windSpeed`, `bound` (largest possible \|height\|) |

- "Now" is `ctx.time.now`: valid in every hook, still while paused.
- **Same formulas as the shader** (`waves.js`; both heights within 4 mm of the GPU in `ocean.sea.mjs`). The mesh lets
  waves go with the distance from the camera, short ones first; how soon depends much on the tier:

  | gone between, m from the camera | low | medium | high | ultra |
  |---|---|---|---|---|
  | 8 m chop | 15–26 | 38–64 | 51–85 | 77–128 |
  | surf and run-up | 40–67 | 101–168 | 134–223 | 201–335 |
  | everything | 77–122 | 461–730 | 614–973 | 922–1459 |

- **Boats** and buoys: take `drawnHeightAt` at the hull (three points give the tilt), in `preRender` or `lateUpdate`. With `heightAt`
  they would bob over a flat sea, on Low from 15 m away. What must not depend on the camera or the tier (sinking cars, swimmers,
  game rules) takes `heightAt`. The mesh is straight between its vertices: it differs from `drawnHeightAt` by 1.4 cm rms, at most 0.2 m in
  the middle of a coarse cell in open sea.
- `heightAt` and `depthAt` know the sea only. Pools and ponds: `world.surfaceAt` is `pool` or `water`; the
  surface is 0.15 m and the floor 0.6 m below the lowest point of the rim, higher for pools on a slope (`poolLevel` in `basins.js`).
- Is it the sea? `world.heightAt(x, z) < 0`, or `depthAt(x, z) > 0`; never the surface class.

```js
const y = ctx.systems.ocean ? ctx.systems.ocean.drawnHeightAt(boat.x, boat.z) : 0;
```

Events consumed: `quad:lod`, `tile:exit`, `game:teleport`, `quality:change`. Emits none. Reads
`ctx.env.weather.wind`, `ctx.env.key`, `ctx.gfx.uniforms` (light of sun or moon: `uKeyDir`, `uKeyColor`). No strings, settings, saved state or colliders.

## Debug commands

| command | effect |
|---|---|
| `ocean.waves(scale = 1)` | multiplies every wave, 0…4; 0 = flat |
| `ocean.wind(x, z)` | wind for the sea only, m/s towards +x, +z, at once; without arguments back to the weather |
| `ocean.wireframe(on = true)` | the mesh |
| `ocean.show(on = true)` | everything this system draws |
| `ocean.at(x, z)` | `{ height, depth, normal, exposure, sand, open, bound }` |
| `ocean.count()` | `{ triangles, quads, polygons }`: sea mesh; quadrants with water and polygons in them |

Beside `debugworld`, hide its plane: `debugworld.show('sea', false)`. `debugworld` leaves no holes for pools,
so basins stay hidden under its ground; `terrain` cuts them out.

## Tier knobs (`KNOBS` in `index.js`)

| | low | medium | high | ultra |
|---|---|---|---|---|
| innermost cells, and how far they reach | 2 m, 32 m | 2 m, 96 m | 1 m, 64 m | 1 m, 96 m |
| waves move the mesh within (see the table above) | 122 m | 730 m | 973 m | 1459 m |
| triangles of the sea | 9 056 | about 85 000 | 169 984 | about 380 000 |
| waves in each pixel | 4 swell | 12 | 12 | 12 |
| ripple layers, anisotropy | 2, 2 | 4, 4 | 4, 8 | 4, 8 |

Low also leaves out caustics on the sea bed and the fine bubbles in the foam. Cost: **3 draw calls** at most
(sea, basins, pool water), 1 with no pool near; no shadow casters. Textures on the real world: depth 9.1 MB, shore
map 4.5 MB, two tiles of 256². The depth texels leave the heap after their upload. CPU per frame under 0.1 ms.

## How it works

- **Mesh** (`grid.js`). One crack-free mesh of square rings, cells growing with the distance, out to 57 km. It
  moves with the camera in steps of its coarsest wave-carrying cell (8 m on Low, else 16 m), so no vertex that
  moves changes its place in the world.
- **Waves** (`waves.js`). Four fixed swells from west and north-west; up to 8 wind waves from a fixed fan
  of directions, weighted by the wind (a turning wind changes amplitudes, never phases; the sea follows it with a lag
  of 5 s); surf whose crests follow the depth contours with period 9 s; run-up at the
  waterline. Sums of cosines: zero mean, bounded.
- **Coast** (`shoremap.js`). Built once in `init`, as scheduler jobs, from the height and cover grids: a depth
  texture (5 m, half float) and a shore map (10 m: exposure, sandiness of the shores nearby, distance, openness to the wind).
  Exposure comes from sweeping the sea from W, NW, SW, S and SE: breakwaters and headlands give shelter. Sandiness is that of the
  nearest shore, averaged over a square whose half side is 0.7 of the distance from it: beach gives way to rock gradually, and the shader
  bends the border with noise.
  No scene depth is read: core renders the scene into the target that holds that depth, so sampling it there
  would be a feedback loop.
- **Shading** (`seashader.js`). Colour from the depth over sand or rock, Fresnel reflection of `uEnvMap`, glitter of
  `env.key` (sun or moon) whose width comes from the slopes that filtering hides, foam from breakers, run-up, rock
  and whitecaps (from about 5 m/s of wind), `glsl.fog`. The net of light on the bed of sea and pools (`uCaustic`, `causticStrength`) needs
  direct light: none in fog, under a closed sky or with a low sun. While there is no `environment` system the reflection gets the colour of
  `env.skyColor`, because core's stand-in sky is grey.
- **Coarse far terrain** loses breakwaters and small capes. Where the depth texture has land but the sea is in front, beyond
  350 to 700 m, the sea shader paints plain ground.
- **Basins** (`basins.js`, `pools.js`). One `BatchedMesh` for basins, one for water. Still water is level below
  its lowest bank; fresh water whose banks differ by more than 0.5 m (streams) follows the terrain triangles. Pools
  get a stone rim 0.32 m wide and 5 cm high, outside the polygon. Where the ground falls more than 1 m along the rim the pool is a terrace:
  60 % of the fall beyond that metre is built up, with a masonry retaining wall below the downhill rim; the rest is dug in, with masonry above the
  tiles. Fresh water gets a lip of bare earth, 0.25 to 0.5 m wide and 4 cm high at the water, which covers the coarse edge of terrain's cut-out.

## Hand-shakes with `terrain`

- `terrain` discards the ground inside `pool` and `water` polygons at LOD0. Basins appear when their job is
  done, without waiting for the hole; before it they are hidden by the ground.
- **Wet sand.** `terrain` darkens sand, rock and dune from below 0 up to `runUp` × exposure, fading out over another 0.25 m; it samples
  `shoreMap`. For a band that follows each wave, include
  `shoreGlsl` and `waveGlsl` from the uniforms of `ocean.sea` and wet the ground below
  `seaShoreHeight(x, z, d, e, s)`; that costs two texture units.

## Known limits

- No shadows on the sea and no reflections of boats, piers or cliffs: only the sky is reflected.
- Nothing is drawn for a camera under water; from below the surface is invisible.
- Breakers are heights with foam: they do not curl over. White water at cliffs is flat; spray belongs to `fx`.
- Crests follow the depth contours, which here depend only on the distance from the shore: at a sharp cape they
  form neat arcs.
- Beyond about 220 m the waterline is still: only foam moves there.
- Pools have no colliders, so a car drives through the retaining wall of a terrace and over the water at the height of the ground. On the real
  world 16 of 1179 downhill walls are higher than 1.5 m and 2 higher than 4 m (5.3 m near x 632, z −136), 36 banks stand more
  than 2 m over the water; only level ground under pools in the height grid would cure that.
- Two pools that overlap, or a path painted over water, are not cut out of the basin.
- `init` takes about 0.4 to 1 s of CPU on the build machine for the real world, in slices.

## Tests

`tests/unit/ocean.*.test.mjs`: shader formula run as JavaScript against the CPU one, mean and bound, wind changes, depth
texels, shelter, sand giving way to rock, mesh topology, tiles, basins, terraces, rims, banks. `node tests/e2e/run.mjs ocean`: `sea` (GPU heights, sea bed in glaring
magenta must not show, teleports, budgets, commands), `pools` (streaming, leaks, tiers), `look` (pictures in
`tests/out/ocean/`; the real world when `data/` exists).
