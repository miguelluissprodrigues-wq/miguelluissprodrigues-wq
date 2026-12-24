# flora — trees, woods, shrubs, gardens, grass

`src/world/flora/`, system id `flora`. Draws the placed trees of the tiles, scatters woods, scrub, garden
shrubs and dune plants, dresses hedges, garden walls and beds, and grows grass around the camera. Everything (geometry, leaf and
bark textures, impostors) is made in code at `init`. No strings, no settings, no saved state. No colliders: trunks of placed
trees are colliders of `physics`; scattered plants have none.

Open it: `tests/harness/index.html?sys=physics,debugworld,flora&world=data&at=meet.estoril_gardens&quality=high`,
then `__game.cmd['debugworld.show']('trees', false)`.

## API

| member | what |
|---|---|
| `count()` | what is in the scene, see below |
| `check()` → string[] | breaches of the hand-over (S5), tile-mask bits and slots that do not match; `[]` when all is well |
| `plant(list \| null)` → number | puts single plants anywhere: `{ type, x, z, y?, scale = 1, turn = 0 (rad), variant = 0, tint = 0.5 }`, metres; replaces the former list; `null` removes it. A change of tier or density forgets it. `variant`: any whole number, taken modulo the variants of the type. A wrong entry (not an object, unknown type, a number that is not finite, `scale` ≤ 0, `tint` outside 0…1) throws `TypeError` or `RangeError` that names it, before anything changes |
| `press(list \| null)` | up to four things that press the grass down: `{ x, z, r, strength = 1 }`, metres; kept until the next call; `r` > 0, `strength` 0…1. A wrong entry throws `TypeError` or `RangeError` at the call and the former list stays. Free places go to the vehicle the player drives (`followed`), then to the nearest entries of `ctx.systems.vehicles.list` (2.5 m each), so cars need no call; feet do |
| `typeNames` | the 14 `treeSpecies` in the order of their ids, then the shrubs `lentisk broom hedge oleander pittosporum agave pricklyPear`, the clumps `clumpPine clumpGum clumpOak clumpScrub`, and the dressing `lavender aloe bedWarm bedCool weed litterDry litterViolet hedgeFace hedgeEnd creeperIvy creeperMagenta` |

`count()` → `{ tiles, placed, wild, canopy, far` (instances in the pools)`, dropped` (instances for which a pool had
no room)`, capacity, near, nearRadius, nearTriangles` (meshes of the usual level chosen for the last frame)`, close, closeRadius, closeTriangles` (the
level with twigs)`, dress, casters, leafy, shadowTriangles` (in one cascade)`, cover, grass` (tufts)`, bakes, species }`.

Events consumed: `tile:enter`, `quad:lod`, `tile:exit`, `game:teleport`, `quality:change`. Emits none.
Hooks: `update` (wind time), `preRender` (choice of meshes, casters, ground cover, grass; also while paused).
Uses `gfx.tileMask` channel `flora`. Holds the stream (`flora.rebuild`) while it rebuilds after a tier or density change.

### Debug commands

| command | effect |
|---|---|
| `flora.density(k = 1)` → Promise | density of scatter and clumps, 0…4; rebuilds |
| `flora.lod(near \| null)` | radius in metres within which plants are meshes, 0…400; `null` = the tier's. Returns `{ near, wild, ring }` |
| `flora.ids(on = true)` | one colour per variant, and id and name over the 40 nearest plants (as they stand now); returns their number |
| `flora.wind(on?)` | freeze or release the wind; returns the wind clock (s) |
| `flora.show(on = true)` | the whole system |
| `flora.count`, `flora.check`, `flora.plant`, `flora.press` | as above |

## What is drawn

| layer | where | as |
|---|---|---|
| placed trees | the whole LOD1 ring; they shrink away over its last 16 % | twigs within `close` (12 common species), mesh within `near`, impostor beyond |
| wild trees and shrubs | LOD0 quadrants | the same; single trees give way to clumps over the last 50 m of the LOD0 radius |
| clumps (8 trees, or 12 shrubs, in one impostor) | forest and scrub in the rest of the ring | impostor |
| far clumps | forest, and scrub on medium and above, beyond the ring, whole world, from the cover raster | impostor, hidden per tile by the mask |
| dressing | LOD0 quadrants, within `dress.radius` | mesh only, shrinks away over the last 28 % |
| ground cover: heath, dune plants, dry tufts | 10 m cells around the camera | crossed cards |
| grass: lawn, garden, golf, meadow, forest, scrub | 3 m cells around the camera, medium and above | solid blades, 8 of 3 triangles in a tuft, no alpha test |

- **Hand-over of tiles.** The mask bit of a tile goes on in the slice that adds its placed trees and clumps. Clumps give way
  within the LOD0 radius only once the single trees of their quadrant are in; those wait for the LOD1 of the tile.
- **Meshes** are chosen on the CPU every frame: by true distance from `ctx.camera` and by its frustum. Both radii shrink
  where all plants around, in any direction, would exceed their triangle budget; the pools are sized by it, so they cannot
  overflow. They grow by 0.4 m (`near`) and 0.2 m (`close`) per frame. The level with twigs is drawn front to back.
- **Hand-over of levels: no screen-door dither.** Every leaf card has a turn (`aCard.w`) and a point it shrinks to (`aCard.xyz`). In the first
  half of a band the cards of the next level grow one after the other, in the second half those of the old one shrink. The last 22 % of
  `close`, the last 20 % of `near`. Impostors come and go by a soft noise fixed to their own picture. Leaf cards closer than 1.5 m to
  the lens shrink away, gone at 0.45 m.
- **Leaf light** (`LEAF_LIGHT`): `RE_Direct` is wrapped, so that light shining through a leaf is multiplied by the shadow term like the rest;
  thickness is the B channel of the atlas. The occlusion baked into the vertices darkens sky light fully and sunlight by 30 % of it.
- **Bark**: an array of five tileable layers (`bark.js`: plates, ridges, mottled, rings, scars), 1.2 m a repeat, with relief. Low takes the bark
  cells of the leaf atlas. The normal frames come from derivatives; there are no tangents.
- **Hedges**: `streets` draws the box, flora lays leaves on it. A piece is 1.28 m long and always as thick as the box (0.8 m); its cards lie 3 to 8 cm
  outside the faces of the profile (`HEDGE_BOX` in `treegen.js`, the same numbers as in `streets/barriers.js`), with rows of their own along the
  rim and on the top. `hedgeEnd` has its +x end dressed too. The height and slope of the hedge, and the length of a piece on a short segment, travel in the
  tint of the instance (`shaped` in `walls.js`); at corners the pieces go on as far as the outer face does. If `streets` changes the box, `tests/unit/flora.walls.test.mjs` fails.
- **Groups of dressing** (`group` in `species.js`): herbs, flowers, weeds and fallen leaves share one mesh and one call, both creepers another, both
  hedge pieces a third. An instance shows the vertices of its own type, the others collapse; the counts of triangles include them.
- **Impostors**: one card per plant that turns to the camera. Per variant two directions (mirrored for the other two) and two
  elevations (6° and 47°), colour (square root) and a two-channel normal, baked once per `init` in one target. Species with a bare
  stem (`split`) give it 30 % of the height of the cell and the crown the rest. The card is lit like everything else; its shadow is looked up
  at the crown's sunny side, not on the card, so that a tree behind a house is in shade. Sways with the wind.
- **Shadows**: within `leafy.radius` a mesh of its own per tree variant (trunk, limbs, a third of the leaves: up to 400 triangles), and one heap of leaves for all shrubs, stretched to their size; beyond it proxies of 14
  triangles, within the shadow distance + 20 m, shrubs within 60 m. Instances are there during the shadow pass only, the nearest first. Low: a
  soft leafy stain on the ground under the nearest 60 trees (`blobs`).
- **Grass** takes its colour from the ground: `ground.js` draws `terrain.surfaceMaterial(name)` from above into a target of 384 × 256 px,
  one field per class, whenever the camera has moved 5 m. Blades are never thinner than 0.75 px, thin out and sink to nothing towards the radius, bend in the
  wind and lie down under vehicles and what `press()` names.
- **Wind**: `uWind` bends plants by height squared and makes leaves flutter.
- `preRender` creates no objects of its own unless new cells are planted or more trees than ever before stand within `close`: their records are kept and used again.
- Pools are instanced buffer geometries with two vec4 per instance (32 bytes; `scatter.js`), not `InstancedMesh`
  (64 bytes and no room for the mode). They follow DESIGN 7 rule 2: one per (variant or group, LOD), world-global; the impostors take two, `flora.plants` (placed and wild) and `flora.clumps` (ring and far). A vertex of a plant takes 40 bytes. Umbrella pine, plane, jacaranda and eucalyptus have two variants, the others one.

## Where plants grow (`scatter.js`)

Depends on the seed, world coordinates, the data of one tile, the two world grids, the road and the path graph only. Candidates lie on grids aligned
to the world. It tests the 1 m class grid, never the cover raster alone (except for far clumps). Allowed: ground, lawn, meadow,
scrub, forest, farmland, garden, golf, dune, bare, dirt, rock; at least 0.6 m above the sea; clear of every other class (2 m for
trees, 1.1 to 1.4 m for shrubs), of footprints, barriers, parking slots, props and placed trees.

- Decks: the class grid shows what lies under them, so every deck of the tile and every edge of `world.roads` with the
  `bridge` flag (these also reach in from the next tile) is stamped with half its width + 3 m (`BLOCK.DECK`). Neither single
  plants nor clumps nor ground cover grow there, however high the deck.
- Every other road edge except tunnels is stamped with half its width: some are painted narrower than they are.
- Every edge of `world.paths` except underpasses with half its width + 0.3 m: many footpaths are not painted. The system loads the path
  graph itself at the end of `init`; tile jobs asked for before it is in wait for it, under the hold `flora.paths`.

- Forest: a candidate per 7.2 m, by stands of about 130 m. West of 9.445° W below 110 m: stone and maritime pine. From 60 m up more
  and more eucalyptus and oak; elsewhere pine and oak. Bushes below.
- Scrub: a candidate per 4.6 m: lentisk, patches of flowering broom, a few small pines and olives. Dune: marram, creeping mats, few bushes.
- Garden: along walls and houses (within 3 m) half of the candidates per 3.1 m, in groups of about 9 m of one kind; on the open lawn a few
  islands, else almost none. Agave and prickly pear in gardens below 45 m. None within 12 m of a tile border (`GARDEN_BORDER`), where houses of the next tile may stand.
- Clumps: wood every 15 m, scrub (six shrubs, 4 to 5 m across) every 11 m in the ring; beyond it scrub every `farScrub` metres, larger, in the same patches.
- Dressing (`dress`), from the barriers and trees of the tile: leaves on `hedge` barriers (`streets` draws the box), creepers over garden walls that border a garden, never over a gate (`gateStretches`: the `gatesOf` of `streets`),
  weeds at the foot of walls and fences, beds of lavender, aloe and flowers along the borders, fallen leaves under planes, oaks and gums, violet ones under jacarandas.
- Meadow, dry ground: patches of broom and lentisk. Lawn and golf: no shrubs.

## Tier knobs (`KNOBS` in `index.js`)

| | low | medium | high | ultra |
|---|---|---|---|---|
| leaf / impostor cell, bark layer (px) | 128 / 96, none | 256 / 128, 256 | = | = |
| leaf normals | no | yes | yes | yes |
| `near` (m), `nearTriangles` | 48, 30 k | 65, 320 k | 95, 650 k | 130, 1.1 M |
| `close` (m), `closeTriangles` | none | 15, 60 k | 28, 190 k | 40, 300 k |
| `wild`, `canopy` density | 0.45, 0.55 | 0.75, 0.8 | 1, 1 | 1.1, 1 |
| `far`, `farScrub` clump spacing (m) | 75, none | 50, 40 | 40, 30 | 40, 30 |
| `casters`; `leafy` radius (m), triangles | none; `blobs` 60 | 1200; 25, 8 k | 2000; 45, 18 k | 2800; 60, 24 k |
| ground cover: radius (m), tufts per 100 m² | 30, 16 | 34, 49 | 55, 100 | 70, 144 |
| grass: radius (m), tufts per m² | none | 11, 11 | 18, 24 | 26, 24 |
| `dress`: radius (m), density of beds, weeds and litter | 26, 0 | 32, 0.6 | 45, 1 | 60, 1 |
| sway | no | yes | yes | yes |

On a phone (`config.phone`) ultra has the numbers of high: DESIGN A.7 keeps its triangles and calls there.

Medium, high and ultra share textures and meshes: only the pools are rebuilt between them.

## Measured (23 December)

`tests/e2e/flora.views.mjs`, 1280 × 720, real world, with sky, ground, sea, buildings, streets and one car. Share of flora: main calls + shadow calls,
main triangles, triangles in one of the three cascades:

| view | low | medium | high | ultra |
|---|---|---|---|---|
| avenue | 12 + 0, 26 k, 0 | 17 + 19, 96 k, 7 k | 24 + 33, 206 k, 21 k | 29 + 33, 521 k, 30 k |
| palms | 12 + 0, 18 k, 0 | 14 + 6, 66 k, 3 k | 20 + 35, 165 k, 8 k | 22 + 39, 329 k, 11 k |
| wood | 12 + 0, 34 k, 0 | 15 + 12, 194 k, 22 k | 16 + 21, 469 k, 43 k | 16 + 21, 899 k, 58 k |
| lawn | 9 + 0, 20 k, 0 | 8 + 8, 88 k, 3 k | 11 + 16, 192 k, 8 k | |
| villa | 14 + 0, 26 k, 0 | | 27 + 29, 157 k, 21 k | |

Before this pass, High: avenue 13 + 2 calls, 148 k, 39 k; wood 11 + 2, 303 k, 72 k; Low: avenue 7 calls, 16 k; wood 10, 28 k.

Tracked memory (MB): leaves 10.7 + normals 5.3, bark 1.7, impostors 18.0, meshes 5.9, ground colours 0.4: 42 on medium, high and ultra. Low: leaves 2.7, impostors 10.1,
meshes 0.5: 13. Instance buffers are not tracked. Texture units on High, those of core counted: meshes 7, impostors 7, cover 5, grass 5, casters 1; on Low 3 at most.

Hooks of flora: 0.01 to 0.43 ms per frame, smoothed, camera at rest (`flora.look`); while it moves the casters (every 5 m), the ground colours (every 5 m) and new cells come on top, not measured
apart. No GPU time has been measured: there is no GPU where the game is built.

## Known limits

- A building whose centroid lies in the neighbouring tile is not known to the scatter (it may read one tile only). In gardens the
  12 m strip avoids it. In woods and meadows a plant can stand in the part that reaches over the border: 5 of 861 000 in the
  whole real world.
- `surfaceAt` decides by 1 m cells: a street tree at the very kerb can stand 12 cm deep in the pavement.
- An impostor has one shade for the whole tree, and none beyond the shadow distance.
- Leaf cells are 256 px: from 2 m the edges of leaves are soft. 512 px would take 48 MB more.
- Seen from right below, the pads of pine needles are still recognisable as cards.
- The floor of a wood is the painted ground of `terrain` with thin grass: no needles, cones or fallen twigs.
- Every leafy shadow mesh is a draw call per tree variant and cascade: @@SHADOW@@ shadow calls in a garden street with many species.
- Creepers are the same three curtains side by side; they do not climb walls of buildings.
- Meshes are culled for `ctx.camera`. Another camera (`requestSceneRender`) sees impostors only beyond the mesh radius and near
  plants only where the main camera sees them.
- Jacaranda, broom and oleander are always in flower; there are no seasons.
- On Low, scrub beyond the ring is bare ground colour. Where single shrubs give way to clumps (300 to 350 m) the scrub looks a little thinner from above.
- There are no potted plants at doors (flora does not know the doors) and no `flora.hedge(segment)`: hedges are dressed from the tile data without a call.
- From within half a metre the leaves of a hedge show as flat cards.
- Hedge barriers belong to `streets`; flora puts leaves on them within `dress.radius`.
- Triangle counts of ground cover include empty slots.

## Tests

`tests/unit/flora.{slots,plants,scatter,walls,press,system}.test.mjs` (`walls`: hedge leaves and gates against what `streets` builds); `node tests/e2e/run.mjs flora`: `world` (positions, hand-over after every
slice, leaks, tiers, one bake, commands), `rebuild` (changes in mid-build), `sheet` (contact sheet, and six trees from close by), `handover` (the area and brightness of a
crown while its level changes, on pixels), `views` (sixteen places of the real world with everything around them, budgets per tier, at most 30 calls; `FLORA_VIEWS`, `FLORA_TIER`, `FLORA_SIZE`,
`FLORA_NAME`; `FLORA_PHONE=1` with `FLORA_TIER=ultra`: as a phone draws it, with the triangles of the whole frame), `look` (fixture and real world, Low and High; about 20 minutes on the loaded build machine). Pictures: `tests/out/flora/`.
