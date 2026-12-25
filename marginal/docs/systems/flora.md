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

`count()` → `{ tiles, placed, wild, canopy, far` (pictures kept around the camera)`, dropped` (pictures in view that found no
room)`, capacity: { plants, clumps }, drawn: { plants, clumps, cover }` (pictures and tufts in the mesh of the last frame)`, near, nearRadius, nearTriangles` (meshes of the usual level chosen for the last frame)`, close, closeRadius, closeTriangles` (the
level with twigs)`, dress, casters, leafy, shadowTriangles` (in the near cascade)`, cover` (tufts around the camera, in view or not)`, grass` (tufts drawn)`, bakes, species }`.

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
- **Meshes** are chosen on the CPU in every frame in which the camera or the plants have changed, how far they may reach every metre, and a pool is sent to the GPU only when its list is another one. They are chosen by true distance from `ctx.camera` and by its frustum. Both radii shrink
  where all plants around, in any direction, would exceed their triangle budget; the pools are sized by it, so they cannot
  overflow. They grow by 0.4 m (`near`) and 0.2 m (`close`) per frame. The level with twigs is drawn front to back.
- **Hand-over of levels: no screen-door dither.** Every leaf card has a turn (`aCard.w`) and a point it shrinks to (`aCard.xyz`). In the first
  half of a band the cards of the next level grow one after the other, in the second half those of the old one shrink. The last 22 % of
  `close`, the last 13 % of `near`. Impostors come and go by a soft noise fixed to their own picture. Leaf cards closer than 1.5 m to
  the lens shrink away, gone at 0.45 m.
- **Only what is in view is drawn, the near before the far.** Pictures (`pictures.js`): the blocks of the tiles are kept in cells of 62 m; when the camera has
  moved 1.5 m or turned 1.5° (or a tile or a mode has changed), the cells in view are copied anew into the mesh, near ones first; the margin of the choice covers what the view can move
  meanwhile. Meshes, ground cover: the same by distance. Order of drawing (`ORDER`): after everything solid (`renderOrder` 0) grass, twigs, meshes, cover, pictures, clumps.
- **Cores.** Every mass of leaves of a crown or a shrub holds eight solid triangles with the leaf texture and no cut-out (`Mesh.core`, cell + 32). They are drawn before the
  leaves and hide the far half of the crown; then come the cards from the outside inwards (`outsideIn`). The pictures are baked with them.
- **Pictures of bare stems** are two quads: the crown, and a stem that is only as wide as it is (`widthBelow`): the empty sides are not shaded.
- **Leaf light** (`leafLight` in `materials.js`): on medium and above plants use the Standard material but not its light: no mirror image, no table of the physical model, one read of the softest
  level of the sky (at the vertices for pictures and cover), and a lookup of their own in the shadow map (`floraSunShadow`: the finest cascade that holds the point and no other, 1, 2 or 4 comparisons). It reads core's
  `sunShadowMap`, `sunShadowMatrix`, `sunShadowCascade`, `vSunShadowWorldPosition`, `vSunShadowWorldNormal`; if core renames one, plants fall back to core's filter and `tests/unit/flora.light.test.mjs` fails.
  `RE_Direct` is ours, so that light shining through a leaf is multiplied by the shadow term like the rest;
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
- **Shadows**: in the near cascade and within `leafy.radius` a mesh of its own per tree variant (trunk, limbs, a third of the leaves: up to 400 triangles), and one heap of leaves for all shrubs, stretched to their size; beyond it, and for all trees in the other cascades, proxies of 14
  triangles, within the shadow distance + 20 m, shrubs within 60 m. Instances are there during the shadow pass only, the nearest first. Low: a
  soft leafy stain on the ground under the nearest 60 trees (`blobs`).
- **Grass** takes its colour from the ground: `ground.js` draws `terrain.surfaceMaterial(name)` from above into a target of 384 × 256 px,
  one field per class, whenever the camera has moved 5 m. Blades are never thinner than 0.75 px, thin out and sink to nothing towards the radius, bend in the
  wind and lie down under vehicles and what `press()` names.
- **Wind**: `uWind` bends plants by height squared and makes leaves flutter.
- **No hitch at first sight.** A pool that was never drawn draws one instance of size 0 (`StreamPool.warm`), in the frames core draws behind the loading screen, shadow pass too; after a change of
  tier in play three pools a frame.
- `preRender` creates no objects of its own unless new cells are planted or more trees than ever before stand within `close`: the lists of what is in view are kept and used again.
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

The pace keeper can leave the blades of grass out (`flora.grass`, registered here: planting and drawing) and draw full plants less far (`flora.near`, core).
The leaf, normal and bark pictures have no copy in memory once they are on the GPU. Clumps of the far field, which know no roads, fade away within 80 to 150 m of the camera: they are that near only while a tile is late.

| | low | medium | high | ultra |
|---|---|---|---|---|
| leaf / impostor cell, bark layer (px) | 128 / 96, none | 256 / 128, 256 | = | = |
| `taps`: comparisons of a shadow lookup | none | 1 | 4 (pictures and cover 2) | = high |
| `fine`: relief and gloss of leaves within 22 m, normals of the pictures | pictures only | no | yes | yes |
| `near` (m), `nearTriangles` | 48, 30 k | 56, 150 k | 72, 300 k | 130, 1.1 M |
| `close` (m), `closeTriangles` | none | 14, 40 k | 24, 120 k | 40, 300 k |
| `wild`, `canopy` density | 0.45, 0.55 | 0.75, 0.8 | 1, 1 | 1.1, 1 |
| `far`, `farScrub` clump spacing (m) | 75, none | 50, 40 | 40, 30 | 40, 30 |
| `casters`; `leafy` radius (m), triangles | none; `blobs` 60 | 1200; 25, 8 k | 2000; 36, 14 k | 2800; 60, 24 k |
| ground cover: radius (m), tufts per 100 m² | 30, 16 | 34, 49 | 55, 100 | 70, 144 |
| grass: radius (m), tufts per m² | none | 11, 11 | 18, 24 | 26, 24 |
| `dress`: radius (m), density of beds, weeds and litter | 26, 0 | 32, 0.6 | 45, 1 | 60, 1 |
| sway | no | yes | yes | yes |

On a phone (`config.phone`) ultra has the numbers of high: DESIGN A.7 keeps its triangles and calls there.

Medium, high and ultra share textures, meshes and programs: only the pools are rebuilt between them. `taps` and `fine` are uniforms (`uFloraTaps`, `uFloraFine`).

## What a pixel pays

Texture reads of a pixel that is kept, worst case, the shadow lookup counted; in brackets reads per vertex, core's cloud shade counted. A pixel that is cut away pays one read (a leaf or a picture), before and after.
Before = the build the owner called slow (24 December, with core's nine comparisons, two cascades in the band between them).

| material | high before | high | medium before | medium | low before and after |
|---|---|---|---|---|---|
| leaves (`mesh`) | 2 + 18 + 3 = 23 (1) | 2 + 4 + 1 = 7 (1); from 22 m on 6 | 23 (1) | 1 + 1 + 1 = 3 (1) | 1 |
| bark (`mesh`) | 1 + 18 + 3 = 22 (1) | 1 + 4 + 1 = 6 (1) | 22 (1) | 1 + 1 + 1 = 3 (1) | 1 |
| pictures (`impostor`) | 2 + 18 + 3 = 23 (2) | 2 + 2 = 4 (2) | 23 (2) | 1 + 1 = 2 (2) | 2 |
| `cover` | 1 + 18 + 3 = 22 (1) | 1 + 2 = 3 (2) | 22 (1) | 1 + 1 = 2 (2) | 1 |
| `grass` | 1 + 18 + 3 = 22 (1) | 4 + 1 = 5 (2) | 22 (1) | 1 + 1 = 2 (2) | not drawn |
| `blob` | not drawn | | | | 1 |

Ultra pays what high pays. Besides the reads the pixel lost: the physical model for every lamp and the sun (kept for the gloss of the sun on near leaves on high), the second and third cascade, the mask of the tiles.
Medium pays 43, 50, 50, 67 and 40 % of high: `cover` is above the 60 % asked for, on 0 to 2 % of the picture there.

What each knob buys, for the pace keeper (high, view `wood` unless named; worked out from the counts of the view, not measured one by one):

| knob | saves |
|---|---|
| `taps` 4 → 1 | 3 reads a pixel of leaves, bark, grass; 1 of pictures and cover |
| `fine` off | 1 read on leaves nearer than 22 m and on pictures, and the gloss |
| `close` 24 m → 0 | up to 49 k triangles, 3 to 7 calls |
| `near` 72 → 56 m | about 25 k triangles; meshes with 3 layers of leaves become pictures with one |
| `grass` off | 63 k triangles (`lawn` 111 k), 1 call |
| `cover` 55 → 34 m | about 4 k triangles, 0.1 layers |
| `leafy` off | 1 to 12 calls of the shadow pass, 11 k triangles in the near cascade |
| `casters` 2000 → 1200 | 11 k triangles in every cascade |
| `dress` density 0 | up to 4 calls, 10 k triangles (`hedge`) |

### Overdraw

`FLORA_OVERDRAW=1 FLORA_SIZE=640x360` of `flora.views`, terrain and flora alone: layers on the pixels where they are, and pictures of the count (`tests/out/flora/odf-*-{runs,kept,cut}.png`, 25 grey levels a layer).
`cut`: cut-out leaves that stay; `kept`: with wood, grass and cores; `runs`: how often a shader runs, with the parts it cuts away (an upper bound: a piece of 20 triangles does not hide itself).

| view | low: runs / kept / cut | medium | high |
|---|---|---|---|
| wood | 2.98 / 1.42 / 1.34 | 4.86 / 2.29 / 1.63 | 4.09 / 2.19 / 1.72 |
| avenue | 2.50 / 1.64 / 1.56 | 2.93 / 2.07 / 1.57 | 2.99 / 2.22 / 1.63 |
| hedge | 2.29 / 1.51 / 1.36 | 3.12 / 2.08 / 1.65 | 3.26 / 2.28 / 1.63 |

So no pixel holds more than two cut-out layers on average, but the shader still runs three to five times where crowns stand; half of those runs end after one read. With culling and the shorter `near`
in place, but before the cores, the order of the cards and the narrow stems, the tool counted 6.3 (wood), 4.5 (avenue) and 4.6 (hedge) on high, in coarser pieces that overstate it; the slow build itself was not counted this way.

## Measured (24 December, after the cost pass)

`tests/e2e/flora.views.mjs`, 1280 × 720 (phone: 932 × 430), real world, with sky, ground, sea, buildings, streets and one car. Share of flora: main calls + shadow calls,
main triangles, triangles in the near cascade:

| view | low | medium | high | high, phone upright (430 × 932) | ultra on a phone |
|---|---|---|---|---|---|
| avenue | 10 + 0, 7 k, 0 | 12 + 10, 46 k, 7 k | 14 + 11, 116 k, 19 k | 13 + 11, 90 k, 19 k | |
| hedge | 12 + 0, 12 k, 0 | 23 + 13, 72 k, 10 k | 26 + 15, 154 k, 24 k | 22 + 15, 135 k, 24 k | 27 + 15, 163 k, 24 k |
| wood | 9 + 0, 16 k, 0 | 11 + 6, 112 k, 22 k | 12 + 8, 259 k, 39 k | 11 + 8, 214 k, 39 k | 12 + 8, 282 k, 39 k |
| lawn | 5 + 0, 2 k, 0 | 5 + 6, 36 k, 3 k | 6 + 9, 127 k, 7 k | | |
| shade | | | 22 + 20, 122 k, 20 k | | |
| palms | | | 10 + 10, 42 k, 7 k | | |
| villa | | | 20 + 10, 80 k, 19 k | | |
| corner | | | 20 + 14, 186 k, 14 k | | |

The wide phone view of 932 × 430 on high: wood 282 k, hedge 163 k main triangles; on medium 121 k and 77 k. Shadow calls vary by the cascades that are due in the frame. Ultra on a computer was not measured again.

High before this pass (the slow build): avenue 18 + 30, 228 k, 21 k; hedge 27 + 43, 344 k, 28 k; wood 12 + 18, 496 k, 43 k; shade 26 + 44, 326 k, 23 k; lawn 8 + 15, 235 k, 8 k.
On 23 December (the fast build): avenue 13 + 2, 148 k, 39 k; wood 11 + 2, 303 k, 72 k; lawn 10 + 2, 142 k, 14 k. So the triangles in the main pass and in the near cascade are below those of the fast build in these places; the calls are not:
the shadow pass has 6 to 18 more, all but three of them in the near cascade: one a tree species that stands within 36 m, for the shadow of its own leaves on road and car. The main pass has up to 12 more in garden streets, for hedges, beds, creepers and trees with twigs.

Tracked memory (MB): leaves 10.7 + normals 5.3, bark 1.7, impostors 16.0, meshes 4.0, ground colours 0.4: 38 on medium, high and ultra (42 before). Low: leaves 2.7, impostors 9.0,
meshes 0.4: 12. Texture units on High, those of core and of the vertex shader counted: meshes 6, impostors 5, cover 4, grass 4, casters 1; on Low 2 at most. Six programs, all compiled
and drawn once behind the loading screen (`flora.world` checks that none comes later).

Uploads: `iA` and `iB` of a pool lie side by side in one buffer (`StreamPool.data`, eight numbers an instance), so a pool that has changed is one upload; one that has not is not sent. Cross-fades go in 64 steps, or the sway of a standing player's
camera would send every pool with a plant in a fade again in each frame. Standing still, flora sends nothing. `scatter.cover` and `scatter.grass` write straight into the arrays of a cell.

Hooks of flora on the loaded build machine, camera moving 0.4 m and turning 1° a frame: median 0.4 ms. Every 5 m the casters and the colours of the ground come on top. In play the jobs of tiles and quadrants run in slices of 0.06 and 0.2 ms on average;
28 of 11 449 and 34 of 2 345 took more than 4 ms with the machine twice overloaded. The jobs of the loading screen are coarser: a cell of the leaf atlas or a tree with twigs is made in one piece, 5 to 50 ms there. They run at `init` only (start, and a change to or from Low).
No GPU time has been measured: there is no GPU where the game is built.

### What was given up

- The mirror image of the sky on leaves (a faint even sheen is left), and the softer edge of shadows on plants; on medium the relief of leaves and the normals of pictures.
- Trees become pictures from 72 m on instead of 95 m, lose their twigs at 24 m instead of 28 m; the usual level has 60 % of the cards.
- The middle of a crown is closed: less sky shows through than before.
- In the second and third cascade (from about 18 m on) trees throw the shadow of a proxy, not of their leaves.

## Known limits

- A building whose centroid lies in the neighbouring tile is not known to the scatter (it may read one tile only). In gardens the
  12 m strip avoids it. In woods and meadows a plant can stand in the part that reaches over the border: 5 of 861 000 in the
  whole real world.
- `surfaceAt` decides by 1 m cells: a street tree at the very kerb can stand 12 cm deep in the pavement.
- An impostor has one shade for the whole tree, and none beyond the shadow distance.
- Leaf cells are 256 px: from 2 m the edges of leaves are soft. 512 px would take 48 MB more.
- Seen from right below, the pads of pine needles are still recognisable as cards.
- The floor of a wood is the painted ground of `terrain` with thin grass: no needles, cones or fallen twigs.
- Every leafy shadow mesh is a draw call per tree variant and cascade: and drawn in the near cascade only: up to 20 shadow calls in a garden street with many species.
- Creepers are the same three curtains side by side; they do not climb walls of buildings.
- Meshes are culled for `ctx.camera`. Another camera (`requestSceneRender`) sees impostors only beyond the mesh radius and near
  plants only where the main camera sees them.
- Jacaranda, broom and oleander are always in flower; there are no seasons.
- On Low, scrub beyond the ring is bare ground colour. Where single shrubs give way to clumps (300 to 350 m) the scrub looks a little thinner from above.
- There are no potted plants at doors (flora does not know the doors) and no `flora.hedge(segment)`: hedges are dressed from the tile data without a call.
- From within half a metre the leaves of a hedge show as flat cards.
- Hedge barriers belong to `streets`; flora puts leaves on them within `dress.radius`.

## Tests

`tests/unit/flora.{slots,plants,pools,pictures,light,scatter,walls,press,system}.test.mjs` (`slots.js` is used by `streets` only) (`walls`: hedge leaves and gates against what `streets` builds); `node tests/e2e/run.mjs flora`: `world` (positions, hand-over after every
slice, leaks, tiers, one bake, commands), `rebuild` (changes in mid-build), `sheet` (contact sheet, and six trees from close by), `handover` (the area and brightness of a
crown while its level changes, on pixels), `views` (sixteen places of the real world with everything around them, budgets per tier, at most 30 calls; `FLORA_VIEWS`, `FLORA_TIER`, `FLORA_SIZE`,
`FLORA_NAME`; `FLORA_PHONE=1` with `FLORA_TIER=ultra`: as a phone draws it, with the triangles of the whole frame), `look` (fixture and real world, Low and High; about 20 minutes on the loaded build machine). Pictures: `tests/out/flora/`.
