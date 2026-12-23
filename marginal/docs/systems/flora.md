# flora — trees, woods, shrubs, ground cover

`src/world/flora/`, system id `flora`. Draws the placed trees of the tiles, scatters woods, scrub, garden
shrubs and dune plants, and plants ground cover around the camera. Everything (geometry, leaf textures,
impostors) is made in code at `init`. No strings, no settings, no saved state. No colliders: trunks of placed
trees are colliders of `physics`; scattered plants have none.

Open it: `tests/harness/index.html?sys=physics,debugworld,flora&world=data&at=meet.estoril_gardens&quality=high`,
then `__game.cmd['debugworld.show']('trees', false)`.

## API

| member | what |
|---|---|
| `count()` | what is in the scene, see below |
| `check()` → string[] | breaches of the hand-over (S5), tile-mask bits and slots that do not match; `[]` when all is well |
| `plant(list \| null)` → number | puts single plants anywhere: `{ type, x, z, y?, scale = 1, turn = 0 (rad), variant = 0, tint = 0.5 }`, metres; replaces the former list; `null` removes it. A change of tier or density forgets it. Unknown types throw `RangeError` |
| `typeNames` | the 14 `treeSpecies` in the order of their ids, then `lentisk broom hedge oleander`, then the clumps `clumpPine clumpGum clumpOak` |

`count()` → `{ tiles, placed, wild, canopy, far` (instances in the pools)`, dropped` (instances for which a pool had
no room)`, capacity, near` (meshes chosen for the last frame)`, nearRadius, nearTriangles, casters, cover, bakes, species }`.

Events consumed: `tile:enter`, `quad:lod`, `tile:exit`, `game:teleport`, `quality:change`. Emits none.
Hooks: `update` (wind time), `preRender` (choice of meshes, casters, ground cover; also while paused).
Uses `gfx.tileMask` channel `flora`. Holds the stream (`flora.rebuild`) while it rebuilds after a tier or density change.

### Debug commands

| command | effect |
|---|---|
| `flora.density(k = 1)` → Promise | density of scatter and clumps, 0…4; rebuilds |
| `flora.lod(near \| null)` | radius in metres within which plants are meshes, 0…400; `null` = the tier's. Returns `{ near, wild, ring }` |
| `flora.ids(on = true)` | one colour per variant, and id and name over the 40 nearest plants (as they stand now); returns their number |
| `flora.wind(on?)` | freeze or release the wind; returns the wind clock (s) |
| `flora.show(on = true)` | the whole system |
| `flora.count`, `flora.check`, `flora.plant` | as above |

## What is drawn

| layer | where | as |
|---|---|---|
| placed trees | the whole LOD1 ring; they shrink away over its last 16 % | mesh within `near`, impostor beyond |
| wild trees and shrubs | LOD0 quadrants | the same; single trees cross-fade to clumps over the last 50 m of the LOD0 radius |
| clumps (8 trees in one impostor) | forest in the rest of the ring | impostor |
| far clumps | forest beyond the ring, whole world, from the cover raster | impostor, hidden per tile by the mask |
| ground cover | 10 m cells around the camera | crossed cards; on lawns and in gardens short turf in the colour of the ground |

- **Hand-over.** The mask bit of a tile goes on in the slice that adds its placed trees and clumps. Clumps give way
  within the LOD0 radius only once the single trees of their quadrant are in; those wait for the LOD1 of the tile.
- **Meshes** are chosen on the CPU every frame: by true distance from `ctx.camera` and by its frustum. The radius shrinks
  where all plants around, in any direction, would exceed `nearTriangles`; the pools are sized by that budget, so they cannot
  overflow. It grows by 0.4 m per frame. Mesh and impostor cross-fade by dither over the last 20 % of it.
- **Impostors**: one card per plant that turns to the camera. Per variant two directions (mirrored for the other two) and two
  elevations (6° and 47°), colour and normal, baked once per `init` in one target. They are lit like everything else
  but receive no shadows.
- **Shadows**: proxies of 14 triangles (trunk, and a crown of 4 leafy cards = 8 triangles) in one pool with instances only
  during the shadow pass; within the shadow distance + 20 m, shrubs within 60 m, at most `casters`, the nearest first.
- **Wind**: `uWind` bends plants by height squared and makes leaves flutter; meshes, ground cover and shadows, not impostors.
- **Turf** takes its colour from `ctx.systems.terrain.surfaceLook('lawn' | 'garden').color` at `init` (without terrain: the
  colour of `classes.surface`), and its normal is that of level ground, so that it only roughens the lawn.
- Light shining through ground cover follows the shadows; that of meshes and impostors does not.
- `preRender` creates no objects of its own unless new cover cells are planted.
- Leaves closer than 2.2 m to the camera fade away.
- Pools are instanced buffer geometries with two vec4 per instance (32 bytes; `scatter.js`), not `InstancedMesh`
  (64 bytes and no room for the mode). They follow DESIGN 7 rule 2: one per (variant, LOD), world-global, with slot ranges
  owned by quadrants.

## Where plants grow (`scatter.js`)

Depends on the seed, world coordinates, the data of one tile, the two world grids and the road graph only. Candidates lie on grids aligned
to the world. It tests the 1 m class grid, never the cover raster alone (except for far clumps). Allowed: ground, lawn, meadow,
scrub, forest, farmland, garden, golf, dune, bare, dirt, rock; at least 0.6 m above the sea; clear of every other class (2 m for
trees, 1.1 to 1.4 m for shrubs), of footprints, barriers, parking slots, props and placed trees.

- Decks: the class grid shows what lies under them, so every deck of the tile and every edge of `world.roads` with the
  `bridge` flag (these also reach in from the next tile) is stamped with half its width + 3 m (`BLOCK.DECK`). Neither single
  plants nor clumps nor ground cover grow there, however high the deck.
- Every other road edge except tunnels is stamped with half its width: some are painted narrower than they are.


- Forest: a candidate per 7.2 m, by stands of about 130 m. West of 9.445° W below 110 m: stone and maritime pine. From 60 m up more
  and more eucalyptus and oak; elsewhere pine and oak. Bushes below.
- Scrub: a candidate per 4.6 m: lentisk, patches of flowering broom, a few small pines and olives. Dune: marram, creeping mats, few bushes.
- Garden: shrubs within 3 m of walls and buildings (30 % of candidates per 4.6 m), hardly any elsewhere (2 %).
  None within 12 m of a tile border (`GARDEN_BORDER`), where houses of the next tile may stand.
- Meadow, dry ground: patches of broom and lentisk. Lawn and golf: no shrubs.

## Tier knobs (`KNOBS` in `index.js`)

| | low | medium | high | ultra |
|---|---|---|---|---|
| leaf / impostor cell (px) | 128 / 96 | 256 / 128 | 256 / 128 | 256 / 128 |
| mesh detail (triangles per tree) | 90–420 | 160–1150 | = | = |
| `near` (m), `nearTriangles` | 48, 30 k | 65, 320 k | 95, 650 k | 130, 1.1 M |
| `wild`, `canopy` density | 0.45, 0.55 | 0.75, 0.8 | 1, 1 | 1.1, 1 |
| `far` clump spacing (m) | 75 | 50 | 40 | 40 |
| shadow proxies | none | 1200 | 2600 | 4000 |
| ground cover: radius (m), tufts per 100 m² | 30, 16, no grass | 34, 49, no grass | 55, 100 | 70, 144 |
| sway | no | yes | yes | yes |

Medium, high and ultra share textures and meshes: only the pools are rebuilt between them.

## Measured

`tests/e2e/flora.look.mjs`, 1280 × 720, with `environment` and `terrain`; share of flora (with it minus without
it; noon and golden hour do not differ):

| place | tier | main calls | main triangles | shadow calls / triangles | placed | wild | clumps in ring | meshes |
|---|---|---|---|---|---|---|---|---|
| fixture, avenue | high | 8 | 95456 | 2 / 560 | 38 | 1115 | 333 | 8 |
| fixture, palms | high | 8 | 97550 | 2 / 560 | 38 | 1053 | 333 | 8 |
| fixture, wood | high | 18 | 212116 | 2 / 43680 | 38 | 3373 | 333 | 172 |
| fixture, avenue | low | 5 | 1342 | 0 / 0 | 38 | 40 | 183 | 2 |
| fixture, palms | low | 6 | 1978 | 0 / 0 | 38 | 40 | 183 | 4 |
| fixture, wood | low | 11 | 9110 | 0 / 0 | 38 | 1082 | 183 | 12 |
| data, gardens | high | 10 | 142552 | 2 / 14028 | 8538 | 1214 | 1361 | 27 |
| data, street | high | 18 | 177356 | 2 / 38304 | 10341 | 2454 | 1815 | 67 |
| data, suburb | high | 16 | 140484 | 2 / 23576 | 7928 | 2969 | 3204 | 21 |
| data, guincho | high | 11 | 302878 | 2 / 72688 | 1366 | 17217 | 11487 | 183 |
| data, dunes | high | 6 | 155396 | 2 / 10640 | 1150 | 13764 | 6444 | 4 |
| data, alcabideche | high | 12 | 284918 | 2 / 72156 | 879 | 16149 | 10106 | 180 |
| data, gardens | low | 7 | 9318 | 0 / 0 | 1965 | 44 | 140 | 6 |
| data, street | low | 9 | 14648 | 0 / 0 | 3591 | 679 | 292 | 6 |
| data, suburb | low | 7 | 12922 | 0 / 0 | 3492 | 252 | 492 | 4 |
| data, guincho | low | 10 | 27972 | 0 / 0 | 179 | 2565 | 3856 | 29 |
| data, dunes | low | 5 | 17190 | 0 / 0 | 223 | 1646 | 853 | 0 |
| data, alcabideche | low | 11 | 22576 | 0 / 0 | 165 | 2278 | 2855 | 19 |

CPU of the hooks: 0.01 to 0.7 ms per frame, smoothed, with the camera at rest; while it moves the casters (every 5 m) and new cover
cells come on top, not measured apart. Textures by calculation: leaf atlas 8 MB (Low 2 MB), impostors 31 MB with their depth buffer
(Low 17 MB). Instance buffers about 4 MB on High on the real world.
Scheduler, real world, High, three teleports: slices average 0.1 ms; 43 of 6500 took more than 4 ms (at most 15 ms) on the
shared, loaded build machine; not told apart from preemption.

## Known limits

- A building whose centroid lies in the neighbouring tile is not known to the scatter (it may read one tile only). In gardens the
  12 m strip avoids it. In woods and meadows a plant can stand in the part that reaches over the border: 5 of 861 000 in the
  whole real world.
- **Paths.** The scatter does not read `paths.json`. Where a path is not painted in the class grid, wild plants can stand on it,
  even on its centre line: about 880 of 861 000 lie within half the width of a path, nearly all in woods and scrub on kind `path`.
  They have no colliders. Whoever walks along
  `world.paths` passes through them.
- `surfaceAt` decides by 1 m cells: a street tree at the very kerb can stand 12 cm deep in the pavement.
- The cross-fades are dithered; without temporal anti-aliasing the pattern can be seen in a still, most of all on Low.
- Impostors are lit without shadows: a tree in the shade of a building is too bright beyond the mesh radius.
- Meshes are culled for `ctx.camera`. Another camera (`requestSceneRender`) sees impostors only beyond the mesh radius and near
  plants only where the main camera sees them.
- Jacaranda, broom and oleander are always in flower; there are no seasons.
- Scrubland beyond the LOD0 radius is bare ground colour; only forest has a far representation.
- Hedges are single clipped shrubs; hedge barriers belong to `streets`.
- Triangle counts of ground cover include empty slots.

## Tests

`tests/unit/flora.{slots,plants,scatter,system}.test.mjs`; `node tests/e2e/run.mjs flora`: `world` (positions, hand-over after every
slice, leaks, tiers, one bake, commands), `rebuild` (changes in mid-build), `sheet` (contact sheet), `look` (pictures and budgets on
the fixture and, when `data/` exists, the real world). Pictures: `tests/out/flora/`.
