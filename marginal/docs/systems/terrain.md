# terrain — the ground

`src/world/terrain/`. Draws the whole ground: near quadrants and tiles, far terrain, the hills outside the
world, and every surface class (asphalt, calçada, sand, grass, …) painted on them. Contract: DESIGN 4.8, 6, 6.4,
A.2, A.6. Receives shadows, never casts. Owns channel `terrain` (R) of `ctx.gfx.tileMask`; never beside `debugworld`.

| file | content |
|---|---|
| `index.js` | the system: streaming, swaps, pools, commands. `KNOBS` at the top |
| `grid.js` | patches with skirts, far chunks, backdrop rings (pure, Node) |
| `maps.js` | class families, id packing, ring capacities (pure, Node) |
| `raster.js` | polygons → texels with exact coverage, mip levels (pure, Node) |
| `painter.js` | `surf` polygons and wheel tracks → coverage layers; `MapStore` |
| `looks.js` | `LOOKS`: colours, detail, relief, roughness of the 26 classes. **Tune the look here** |
| `facts.js` | what the shader knows of a place besides its class: pattern and direction of paving, house walls, hollows, calm cells (pure, Node) |
| `decals.js` | manholes, gullies, trenches, cracks, oil, tyre marks, leaves along the road graph and the kerbs; `Pavements`: the raised surface they lie on (pure but for `Decals`) |
| `overview.js` | GPU passes that draw the land colours of the overview picture out over its sea |
| `shader.js` | GLSL: `library` (one class at one place) and the materials |

## API (`ctx.systems.terrain`)

| call | result |
|---|---|
| `surfaceLook(name)` | `{ name, id, color, roughness, extension }`: how a class is painted. `color` = average, linear `Color`; `extension` goes into `ctx.gfx.extendMaterial` on a **white** `ctx.gfx.litMaterial`. `surfaceLook(null)`: a class per vertex, from the float attribute `aSurface` (a surface id, the same on all three corners of a triangle). Unknown name: `RangeError` |
| `surfaceMaterial(name \| null, params?)` | a finished lit material with that extension; `params` for `litMaterial`. The caller disposes of it |
| `check()` | breaches of S5 as strings, `[]` when all is well |
| `count()` | tiles, quadrants, slots and map layers in use, `capacity`, `paint`: ms of the last map, and `decals`: quadrants, triangles, `growths` and use of the two batches |
| `vertices(key, q)` | x, y, z of the 51 × 51 surface vertices of a shown LOD0 quadrant, or null |

```js
const top = terrain.surfaceMaterial('pavement');            // raised pavement: same setts as the ground beside it
const deck = terrain.surfaceMaterial(null);                 // geometry carries aSurface
```

`plaza` painted this way is plain stone: the drawings of the squares are read from the maps, which these materials do not have.
The pattern follows the WORLD position (x, z on level faces, the face itself on upright ones), so it runs on
without a joint from the ground to anything drawn with it; no uvs are needed. It includes wet darkening: do **not** pass these
materials to `ctx.gfx.registerMaterial`, it would be applied twice. Geometry must not be rotated inside a `BatchedMesh` or
`InstancedMesh` (normals use `modelMatrix` only). Wheel tracks and grime need the surface maps and are not in it.
After `quality:change` between medium, high and ultra the old materials keep working; ask again to get the
new tier's variant.

## Events, commands

Consumes `tile:enter`, `quad:lod`, `tile:exit`, `quality:change`. Emits none. Hooks: `preRender`. No saved state, no strings.
Holds `stream.hold('terrain.far')` until the overview picture and the backdrop are in.

| command | effect |
|---|---|
| `terrain.showClasses(on = true)` | flat class colours of the manifest (then tone-mapped like everything) |
| `terrain.tint(on)` | LOD0 green, LOD1 orange, far blue |
| `terrain.wireframe(on)` | |
| `terrain.atlas('map1024' \| 'map512' \| 'map256' \| 'ids' \| 'detail' \| false)` | all layers of a texture array on screen |
| `terrain.sizes()` | `{ key, distance, size }` of every LOD0 quadrant with a map |
| `terrain.overview()` | the overview picture in use, read back: `{ w, h, data }`, sRGB RGBA bytes (slow) |
| `terrain.check()`, `terrain.count()`, `terrain.vertices(key, q)` | as above |

## How it works

- **Seven draw calls**: one `BatchedMesh` each for LOD0, LOD0 with holes, LOD1, far, the decals and the grates, one mesh for the backdrop. The two of LOD0
  (both named `terrain.lod0`) share one set of buffers; only quadrants with water of their own use the one whose shader has a `discard`. LOD0 and LOD1 have fixed slots
  of equal patches, reserved for the largest ring; a patch finds its map through its instance number (`uTerPatch`).
- LOD0 is on the 5 m nodes with the R4 diagonal on **every** tier. An LOD1 tile is four parts, hidden one by one.
- Far terrain: one geometry per 2.5 km chunk of patches with skirts per tile; masked tiles collapse in the vertex shader.
- Coarse ground (LOD1 and far) lies below every road: `roadNodes` marks the nodes of the 5 m grid under roads and 3.6 m beside them (one job, 0.6 MB), and `patchVertices` lowers the vertices of a coarse cell by what its triangles
  stand above the real ground there, 10 cm more, 8 m at most (less than the skirts are deep). Until a quadrant is built `streets` lays a plain ribbon at the real height of the road, and no grass comes through it. The rim of the world keeps its height for the backdrop.
  What is left, of 257,658 points on all roads of the real map (share more than 5 cm above the road): 0.00 % on the 10 m grid, 0.05 % at 25 m, 0.13 % at 50 m (far ground of Medium) and 0.63 % at 125 m (far ground of Low). The worst lie in the cells along the
  northern rim (4.0 m at (-873, -6981) on 50 m) and on the hill road at (-1445, -6757) (9.7 m on 125 m). They show only where a tile's own LOD1 is missing, too.
- Backdrop: rings around the world, spacing growing outwards. The innermost ring shares every far-grid node of the border.
- Ground that lies wholly deeper than 9 m under the sea is not drawn near the camera; all-sea tiles never in the far field; all-sea quads
  of the backdrop neither. The `ocean` surface has to be opaque there.
- **Coverage maps** as in DESIGN 6.4 (R road, G hardscape, B water, A sand; filled by the processor, own mip chain
  per layer, uploaded in rows of at most half a megabyte), in three texture arrays of 1024², 512² and 256² layers. A map reaches 4 m (LOD1: 8 m) beyond its square so that filtering shows
  no seam. The shader sharpens the border between the two strongest families to one pixel, measured across the edge.
- **How a map is filled** (`raster.js`). Every edge of a polygon adds what it covers to a sheet of sums; the running sum of a row is then the share of each texel inside. The cost follows the length of
  the outlines, not the area, so a 1024² map costs about twice a 512² one, and nothing waits for a canvas or a driver. Until 24 December the maps were drawn on canvases: 80 to 120 ms a quadrant where this takes 6 to 15.
- **Which size.** Low and Medium within 100 m, High and Ultra within 150 m: 1024², else 512². A quadrant that comes near is painted again, as the last work of all (priority 2) and only below 17 m/s. A large
  map is never made smaller while its quadrant stands, except when a near quadrant finds no layer free: then the farthest gives its own back.
- **Additions to 6.4**, same formats:
  - The value in a channel is coverage × a `LEVEL` per class, so that classes of one family (asphalt and cobble, pavement and
    plaza) also meet in a crisp line, not on the 1 m grid. Wheel tracks are a shortfall of up to 6 % along the lanes.
  - Id texture 256² RGBA8 per quadrant or tile (1 m and 2 m cells, 3 cells of gutter). R packs one class per hard family, G the
    natural class (5 bits) and the family of the cell (3 bits). Each family holds the class of its nearest cell, because edges cross
    cells whose centre lies on the other side.
    B comes from `facts.js`: style (4 bits) and direction (4 bits) of paving. A says what lies **beside** the cell, so that one read gives both sides of a border: bits 0 to 3
    another natural class next to it (`naturalCodes`) and bits 4 to 6 its sides (`packSides`); on roads and hardscape the code of another class of the same family. Bit 7: calm.
  - Facts texture 256² RGBA4, filtered, one layer beside each id layer: R nearness of a house wall (to 2.1 m), G how likely water stands (from the curvature and slope of the
    height field), B 0 on plazas without a drawing, A nearness of the edge of the road or paving (1.5 cells). One read instead of four cells mixed in the shader.
- **Calm cells** have one class and one pattern for 4 cells around (natural ground, sand) or 2 (roads, paving), polygon outlines included. There
  the shader takes the class from one cell and skips the borders, the coverage (roads keep it for the wheel tracks) and, on natural ground, the facts. Natural cells beside a wall are never calm.
- **Calçada.** Plaza cells within the radius of a place of `patternPlaces` (squares, stations, beaches, casino, market, forts, hotels, churches) and within 45 m of
  the sea below 14 m are laid in a pattern: waves, bands, grid, compass, scales, along the nearest street (promenades: one direction for the
  whole coast). Whole stones are black or white (`matSettCentre`) while a stone covers more than about two pixels; only where a pattern fades out at its rim are they grey. All other plazas
  are plain yards in four tones, laid along the nearest house. Concrete is cast panels, slabs, washed gravel or terrazzo, by house.
- **Wet ground.** Rain darkens (limestone less than asphalt) and smooths, most of all paving, whose joints a film of water fills; pools form where the hollow value, the nearness of a kerb and
  a noise add up, grow with `uWetness`, and carry rings of drops within 30 m while `uRain` > 0. They mirror the environment map of
  the scene through their roughness (0.045); Low takes one look at `uEnvMap`. For a reflection of the scene: `terPool` (0…1) and
  `roughnessFactor` are set before the lights in all these materials. The lowest strip of sand is a sheet of water the same way.
- **Decals** (LOD0 quadrants, two blended batches of one material). `terrain.decals`, order `DECAL` − 2, under the gutter stones and markings of `streets`: covers
  every 26 to 44 m, chamber covers on pavements, trenches along and across the street, tar on cracks, oil from `parking`, tyre marks before the lines of `controls`, leaves
  under trees on paving, damp round bins. `terrain.grates`, order `DECAL` + 0.5, over both: gullies every 24 to 36 m of a kerb line of `kerbs`, flush against its face,
  not at lowered crossings and not where no kerb is. Seeded by edge and place; no decals on bridges, unpaved roads and the circuit.
- **Decals and raised pavements.** Chamber covers, leaves and damp lie on the walking surface of `buildKerbMesh`, the one `streets` and physics use, where there is one, and on
  the ground elsewhere; a patch of leaves across a kerb is cut there into its two levels. What belongs to the road ends at the kerb. A chamber cover lies wholly on
  one level or is left out. Ribbons of neighbouring tiles count; beside a tile that is not loaded no cover is placed. **Without `streets` (test runs with
  `sys=terrain`) the decals of raised pavements hang 12 cm over the ground.**
- Natural borders are ragged by noise (up to about 3 m); dirt tracks keep their width. Against roads and paved ground the
  border wavers by 1 to 2 cm at the 1024² maps, always as one line: the noise moves it towards the same side from both sides.
- Water classes are discarded in LOD0 only while `ctx.systems.ocean` exists, else painted flat; flat at LOD1. Beside such a hole no
  water is mixed into the ground.
- Sand, rock and dune are wet up to `ocean.runUp` × the exposure of the place (`ocean.shoreMap`), fading out over another 0.25 m,
  whatever polygon they belong to; without `ocean` up to 0.12 m.
- Slopes steeper than about 45° of natural classes, and of about 25° of `rock`, turn into bedded limestone, projected from two sides and blended where they meet (medium: from the nearer side only; Low too, plain
  rock with a faint shade every 1.6 m, as it has no `strata`).
  Above the reach of the waves (`ocean.shoreMap`) rock has a wet foot and a dark belt 1.7 m high. Both go on below the water line, where the rock shows between the waves.
- Natural ground meets roads and paving in a strip of about 10 cm, other natural ground in 25 cm; in it the lighter grains lie on top.
- The tone of the ground over some hundred metres and the reach of the waves are worked out at the vertices.
- Sand: trampled away from the water (high, ultra), a line of weed and shells at 0.4 and 0.95 m above the wet strip.
- Roughness grows where the relief is smaller than a pixel (`matRough`), so that wet stone does not sparkle.
- From 0.35 to 0.95 of the LOD1 radius the colour fades into the overview picture. LOD1 and far triangles stand above the water
  over cells that are sea in the picture, so at load the colours of the nearest land are drawn out over the sea there (by the
  cover class of the nodes, some hundred metres far). Pools and streams more than two texels from the sea keep their blue.
- A quadrant that finds no free layer of its map size takes the other one and is looked at again as soon as a layer is given back.
- Samplers of its own in the near material: coverage ×2, ids, facts, `uMatlib`, overview = 6 in the fragment shader (Low: and `uEnvMap`), the shore in the vertex shader; with the shadow atlas and the
  environment map of the scene 8 of 16 in the fragment shader. The decal material has 1 of its own.

## Knobs per tier

| | low | medium | high | ultra |
|---|---|---|---|---|
| 1024² maps up to (+20 m hysteresis) | 100 m | 100 m | 150 m | 150 m |
| normals | no | yes | yes | yes |
| `rich`: second octave, trodden sand, ragged sand borders, cliffs from two sides with grain, walls on grass | no | no | yes | yes |
| `stones`: patterns of whole stones | no | yes | yes | yes |
| pools on wet ground | yes, mirror the sky cube | yes | yes | yes |
| rings of drops | no | no | yes | yes |
| decals | covers, gullies, 60 % of trenches; to 60 m | all kinds, 55 % | all | all |
| anisotropy of maps and layers | 4, 2 | 4 | 4 | 8 |
| overview picture, scale (chosen at `init`: it stays over a change between medium and ultra) | 0.5 | 0.6 | 0.8 | 1 |
| backdrop spacing | 250 m | 250 m | 125 m | 125 m |
| map, id and facts memory reserved | 44 MB | 57 MB | 82 MB | about 111 MB |

Maps are reserved for the largest ring at `init`; the texels of a layer in work (6 MB at 1024², and 4 MB of sums that all jobs share) are ordinary memory, come on demand and are freed after 900 idle frames. The 512² store has one layer more than the ring needs: a near and a far quadrant change places through it. Id and facts textures have no copy in memory. The
material library (`docs/systems/matlib.md`, 33.3 MB, Low 5.0) is one copy shared with `buildings`. All world systems at the square of Cascais, High at 1280 × 720:
430 MB tracked, Low at 960 × 540: 122 MB, the library once in both.

Streaming: no step costs more than 2 ms by itself; the longest loops (nearest classes, the cover underneath a map, clearing it) are cut into halves and strips, and the upload of the ids is a slice of its own. `terrain.slices` measures every step of the maps, ids, patches and decals of the two densest tiles as the best
of nine runs, so that the load of the machine does not count (`Painter.each`, `Facts.each`: yield after every step). `LEVELS` in `decals.js` reserves the batches from the
densest ring of the real town; `tests/unit/terrain.decals.test.mjs` fails when the data outgrow them.

## What a pixel pays

Texture reads of a pixel of ground, counted while drawing (`terrain.reads`: eight places of the real town, dry and in rain). "Own" is the code of this
system, the rest is the light: at most 4 shadow comparisons, 4 more in the band between two cascades (medium: 1 more), two looks at the captured sky and one at three's table of reflectance.

| | low | medium | high |
|---|---|---|---|
| worst pixel before, all (own) | 21 (21) | 32 (26) | 35 (26) |
| worst pixel now, all (own) | 6 (6) | 13 (6) | 18 (8) |
| budget | 8 | 13 | 22 |
| average by place before, all (own) | 6.3 to 10.3 where counted | 15.0 to 19.8 (9.8 to 13.9) | 15.6 to 19.8 (9.8 to 14.0) |
| average by place now, all (own) | 3.1 to 4.2 | 8.1 to 11.4 (3.1 to 4.6) | 10.0 to 11.5 (4.3 to 5.5) |

Both rows are counted with today's light. With the shadow filter of nine comparisons that the ground pass was first published with, the worst pixel read ten more on High (worked out, not counted).
Medium's worst pixel costs 72 % of High's and its average about 90 %, **not the 60 % asked for**: most of what is left on both is the light. Together with its smaller picture (1.5 against 2.3 megapixels) Medium
reads about 60 % of what High reads in a frame. Ultra runs High's code.

What a pixel of a kind reads by itself, worked out from the code (High / Medium / Low): inside natural ground 4 / 3 / 3 (noise, id, layer, on High a second octave), road 6 / 5 / 5, paving 4 / 4 / 4, a square of whole stones 5 / 5 / 4, a border up to 8 / 5 / 5,
a border on a rocky slope up to 10 / 6 / 6 (with all of the light 21 on High; 8 is the most that was met). The vertex shader of the near ground reads the shore once, below 6 m only.
Beyond 80 to 100 % of the distance where the overview picture sets in, and where a pixel spans more than 5 m, the average of a layer (`mean` in `matlib/layers.js`) stands for it.

Decals lie 1.0 to 1.5 deep where they lie at all, over at most 4 % of the picture (`tests/out/terrain/overdraw-*`), and read one layer each.
Draw calls and triangles did not change in this round: at most 7 calls and 415,000 triangles on High with the ground alone. Six megabytes were added on High (facts).

What was given up for it: the finest noise of ragged borders (12 cm grains; borders now waver in 35 cm steps), the second octave and the setts within a border strip or
on a slope, the second octave on sand, the weed's own texture in the tide line, the grain of rock where two sides of a cliff meet, eight-fold anisotropy below ultra.

Knobs that can be shed one by one (`KNOBS` in `index.js`; reads per pixel where they act):

| knob | saves |
|---|---|
| `rich: false` | 1 read on roads, natural ground and trodden sand, 1 on sand borders, up to 2 on cliffs, 1 on natural borders |
| `stones: false` | 1 read on patterned squares within some 25 m |
| `rings: false` | no read; three rounds of hashing per pixel of a pool in rain, within 30 m |
| `relief` (metres) | no read; normals fade out nearer |
| `decals: 'half'` / `'few'` | 45 % of the decal triangles / all but covers, gullies and trenches; each decal pixel is a blended layer of 1 read of its own and the light |
| `near1024: 100` | 16 MB; softer kerb lines from 100 to 150 m |
| anisotropy 4 → 2 (`matlib/index.js`, `painter.js`) | up to half of the texel fetches of grazing ground |
| `lod0Radius`, `lod1Radius` (core) | triangles, map memory |

**Uniform vectors.** WebGL 2 promises a fragment shader 224; the ground took 228 on High and Ultra, of which 156 were three tables of the 26
classes. They now travel packed: `uTerClass` as 16-bit floats, two to a number (`looks.js`: `packHalves`; the shader takes them apart with
`unpackHalf2x16`), 52 rows instead of 104; `uTerMean` 7 instead of 26; `uTerFlat`, the colours of `terrain.showClasses`, as 0xRRGGBB, 7 instead of 26.
A value keeps 11 bits: the picture stays within one step of 255 on Low and, without the smoothing of edges, within two on High but for single
pixels. With the smoothing on, a few pixels on hard edges cross its threshold and differ by more (review of 24 December, 2233 × 1030 on High, station: 16 of 2.3 million
by more than 8 of 255, at most 67; mean 0.011), which nobody sees. The size of a tile is held in whole centimetres (at most 20.48 m), because it must be exact: it is multiplied with
places kilometres away. Far ground and backdrop paint no classes and no longer carry the tables (`common` in `shader.js`, beside `library`), and `uTime` and `uRain` are
declared only where rings of drops are drawn. Fragment vectors, before → now, counted at the six budget
places with traffic about (a variant that is compiled for weather or shadow switches can take one more):

| program | low | medium | high, ultra |
|---|---|---|---|
| `terrain.lod0`, `terrain.lod0.holes`, `terrain.lod1` | 181 → 91 | 215 → 124 | 228 → 138 |
| `terrain.look.vertex` (pavements of `streets`) | 150 → 79 | 184 → 112 | 197 → 126 |
| `terrain.far` | 152 → 22 | 186 → 55 | 199 → 68 |
| `terrain.backdrop` | 151 → 20 | 185 → 54 | 198 → 67 |

The vertex shader of the near ground takes 91 to 93, 64 of them the patches. A new table of the classes belongs into these rows, not beside them; the limit
of 200 and the table of all programs are in `core.md`, "Uniform vectors".

Programs: all are made in `init` or, after a change of tier, in `rebuild`, and compiled (`gfx.compile`) before the ground that uses them is shown; the far field covers it meanwhile. Far terrain and backdrop keep their
programs over every change but one across Low; high and ultra share the near ones.

## Known limits

- Building footprints, kerbs, markings and grass blades are other systems' work: alone, the town looks like a paved plain.
- Where three classes meet, the smallest can lose a sliver of up to about 25 cm; next to a third class of the same family
  a hair-thin line of it may show.
- Class pairs of equal level (gravel–pitch) would meet on the 1 m grid; see `LEVEL`.
- Patterns end in a circle around their place, not at a line a paver would choose; the data has no outline of a square. A drawing that meets
  another one is cut at the middle between the two.
- Raised pavements of `streets` show the class `pavement` only: no drawings and no house walls there.
- The kerb of a pool follows the 1 m cells of the maps only roughly; a car leaves no wake in it.
- LOD1 maps have 2 m texels (512² ones for the tiles of the LOD0 ring would take some 17 MB, which High has not to spare at 1080p): beyond the LOD0 ring pavement edges are soft and a little beaded, most visible on Low.
- Patterns are projected from above: they stretch on steep paved banks.
- The maps and the overview are render targets: after a lost WebGL context they are empty until they are rebuilt.
- No frame rate and no canvas time were measured on a real GPU: the cost is counted, not timed.
- Between two natural classes the border follows the 1 m cells, moved by noise; a strip one cell wide has its soft edge on one side only.
- Peaks of up to a few metres show at LOD1 and far where the coarser grid cuts banks and breakwaters; beside roads on slopes the coarse ground can lie some metres low (8 at most).

## Tests

`tests/unit/terrain.{grid,maps,decals}.test.mjs` (class tables through the packing, calm cells, hollows; no decal under a pavement, grates at the kerb, room of the batches), `tests/unit/matlib.layers.test.mjs`; `node tests/e2e/run.mjs terrain`: `stream` (S5 after every scheduler slice, holes by ray
march at four heights, mesh = collider, painted class = `surfaceAt`, leaks, tiers, disposal), `edges` (a line across a
road's border changes class once, no sea-blue ground above the water, map sizes after hops), `look` (pictures, budgets,
`surfaceLook`, real world when `data/` exists), `slices` (streaming steps against 2 ms, real world), `reads` (counts every texture read of every pixel at eight places against the budget, and how deep the decals lie; `TERRAIN_BASE` counts another copy), `town` (with `buildings` and `streets`: one library,
decals that show on pavements and in gutters, no growth of the batches). Pictures: `tests/out/terrain/`.
