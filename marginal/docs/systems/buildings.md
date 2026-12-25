# buildings — the towns

`src/world/buildings/`, registry id `buildings`. Turns the `bld` section of the tiles and the far
chunks into architecture. Renderer only: colliders are `physics`' own prisms.

Open it: `tests/harness/index.html?sys=buildings&at=meet.oldtown_square` (`world=fixture`: no `at` needed).
With `debugworld` as the ground hide its own buildings: `debugworld.show('buildings', false)` and
`scene.getObjectByName('farBuildings').visible = false`. Never put both in the manifest: they write the same
`tileMask` channel.

## Public API

`ctx.systems.buildings`, and the same as debug commands `buildings.<name>`:

| call | result |
|---|---|
| `pick(x, z)` | record of the building at a point (metres) of the active tiles, or null: `{ tile, index, mass, kind, floors, roof, palette, style, base, eave, flags: string[], vertices, x, z, ref }`; `base`, `eave` in metres above sea level |
| `look()` | the same for the building in the middle of the picture, up to 600 m away, plus `distance` |
| `colour(mode)` → Promise | colour by `'kind' 'floors' 'mass' 'lod' 'style' 'roof' 'palette'`, or `null` for the real look. `lod`: green LOD0, orange LOD1, blue far. Rebuilds everything in the rings |
| `check()` → string[] | breaches of S5 now; `[]` when all is well |
| `doorsOf(tile, index)` | the doors of a record of an active tile (`tile` a key such as `'12_14'`; both as in `pick()`): `[{ tile, index, mass, kind, x, y, z, nx, nz, width, height, storey, ground, leaves }]`. `kind`: `'door' 'garage' 'shop' 'shed'`; (x, y, z) = middle of the threshold on the face of the wall, world metres; (nx, nz) = unit vector out of the house; `ground` = terrain height half a metre before it; `leaves` 1 or 2. `y - ground`: −0.5 to 2.2 m for house doors, −0.3 to 1.0 m for shops, −0.45 to 0.35 m for garages; above 0.12 m steps lead up to house and shop doors. `[]` for an inactive tile or an index past its last record; RangeError when `index` is not a whole number. The same on every tier and level of detail. Worked out on each call (about 0.2 ms): keep the result, do not ask every frame |
| `doorsNear(x, z, r)` | the same for all buildings within r metres, nearest first, each with `distance` (m). RangeError when a number is missing or not finite, or r < 0; so does `lightsNear` |
| `lightsNear(x, z, r)` | shop fronts that give light, in the shape of `streets.lightsNear`: `{ kind: 'shop', x, y, z, dir, cone, color, candela, reach, on, width }`; `width` m of the front; a new list on each call, so ask when the place changes, then follow `on` with `uNight` (`smoothstep(0.1, 0.4, night)`). Shops that are closed at night (18 %, `shopOpen`) are drawn dark and are not in the list |
| `count()` | `{ tiles, quads, worst: { ms, slice, key }, far: { chunks, records }, kit: { surrounds, shutters, rollers, casting, triangles }, nearWall, nearSolid, nearShadow, nearBars, midWall, midSolid }`; each batch `{ pieces, visible, triangles, vertices, capacity, free, compactions, growths }`; `worst` = slowest build job so far, in wall-clock ms |

Commands only: `buildings.far()` → Promise, resolves when the far field is in; `buildings.landmarks(on = true)`
→ Promise, also draws the records with the `landmark` or `venue` flag, which are otherwise skipped because
`landmarks` draws them. **Until `landmarks` exists those places are empty up close** while the far field shows them.

Events consumed: `tile:enter`, `quad:lod`, `tile:exit`, `game:ready` (starts the far field), `quality:change`
(medium, high and ultra: rebuilt in place, the old picture stays until the new one is ready). Emits none. Hook:
`preRender`. Nothing to serialise, no strings, no settings. Stream holds: `buildings.far`, `buildings.pictures`.
Job labels: `buildings.tile` (priority 1 or 2), `buildings.quad` (1), `buildings.kit` (1), `buildings.far` (3), `buildings.pictures` (3).

Reads `ctx.world` (`heightAt`, `surfaceAt`, `places.facilities`, `roads.nearestEdge` for the street a house faces, `getTile`), `ctx.gfx.uniforms`
(`uNight`, `uSunDir`, `uKeyDir`, `uKeyColor`, `uSkyColor`, `uTime`, `uEnvMap`, `uTileMask`) and the shared material library
(`src/gfx/matlib`, `acquireMatlib`). No other system is needed.

Used by others: `Batch` (`batch.js`) by streets; `triangulate`, `minAreaRect` (`roofs.js`), `finish`, `skeletonSteps` (`skeleton.js`) by
streets and landmarks. A piece for a `Batch` may carry `origin` and `unit` (positions as 16-bit numbers); without them nothing changed.

## Files

| file | what |
|---|---|
| `index.js` | system, `KNOBS`, tile protocol, commands |
| `footprint.js` | record → rings, neighbours, storeys, front, wall panels and window bays |
| `character.js` | what the place suggests: tiled fronts, shops and their trade, sheds (`dress`) |
| `openings.js` | **the rule for what fills a bay**, in JavaScript (`openingAt`) and GLSL (`openingGlsl`), and what follows from it: `openingsOf`, `doorList`, `shedDoor`, `roomAt`; **which bays are a shop**, its door, its trade and whether it is open at night: `placeShops`, `shopAt`, and `SHOP_GLSL` for the shader, which reads `shopByte` |
| `skeleton.js` | straight skeleton of a polygon with holes; edges at rest give gables |
| `roofs.js` | roof surfaces of every type, eave lines, wall tops |
| `walls.js`, `details.js`, `furnish.js` | vertices of walls; of roofs, balconies, trim; of doors of sheds, paving, signs, aerials, machines, washing |
| `builder.js` | `layoutRecord(site, bld, i)`: a record without geometry; `buildRecord(out, site, bld, i, detail)`: one record, runs in Node; `recordSteps` is the same as a generator that yields between its parts |
| `writer.js`, `batch.js` | packed vertices, from writers that are kept (`borrow(layout)`, `giveBack(writer)`) and lend their memory to the batch (`takeSteps(packed, lent)`: the arrays are true until something is written again); `BatchedMesh` with reuse of freed ranges, `Batch.addSteps(piece)` is a generator |
| `kit.js` | surrounds, sills, shutters, roller boxes as instances near the camera |
| `wallshader.js`, `shaders.js` | the façade shader; the other materials |
| `layers.js`, `pictures.js` | texture array of tile designs and rooms; the drawings, trades and sign atlas |
| `palette.js` | colours and debug colours |
| `far.js` | far chunks |
| `culling.js` | `cullPieces`, `onlyShadow`, `stay`: less work for the renderer with static batches, used by `terrain`, `streets`, `flora` and `ocean` too |

## How it is drawn

- **Batches.** `nearWall`, `nearSolid`, `nearBars` (LOD0), `midWall`, `midSolid` (LOD1): one `BatchedMesh`, one draw call
  each. `nearBars` holds rails, aerials and washing: the only material with `discard`, so that roofs and trim do not pay for it.
  Positions are 16-bit numbers around the middle of a piece (8 bytes a vertex, 2 mm in 130 m), scaled by the matrix of its instance. LOD1 is one piece per quadrant, hidden while that quadrant shows LOD0. A removed piece leaves its range
  to the next that fits; when nothing fits the buffers are compacted, a few pieces per slice, then grown (one
  slice). When the tier goes up every batch is asked to have the first size of the new tier (`Batch.want`) and grows to it once: one batch a frame (`grow`, in `preRender`), or when a piece finds no room before that. Both happen inside a build job; between two slices the batch is whole and can be drawn and changed. First capacities are `KNOBS.room` (on a phone `ultra` has nearly those of `high`, because it has its rings), vertices per footprint vertex of the fullest quadrant or tile (`manifest.max`): what the fullest place of the real world needs, with a little for tiles that leave late.
- **Choosing pieces.** `cullPieces` takes the place of three's own walk over the pieces of a batch: spheres in world space are kept instead of being worked out from matrices for every camera. Every camera
  that looks (the picture, each cascade of the shadow; at most seven, then the one that has waited longest gives its place) has a list of its own, with its own small texture: a camera that has not moved, over pieces that have not
  changed, costs a comparison and sends nothing, and a cascade does not overwrite the list of the picture. A list is sent only when it is another one. A second argument, `less(camera)`, names cameras that draw only the first `core` indices of a piece
  (`_geometryInfo[id].core`). `Batch` fills its ranges itself (`_reserve`, `_fill`): `BatchedMesh.setGeometryAt` copies indices number by number and writes zeros over the rest of the range, up to 10 ms for one piece. `Batch.settle(camera)` in `preRender` hides a batch with nothing in view. `stay(root)` takes the static groups out of the walk for matrices.
- **What the two levels share.** Layout and roof of a house are the same at LOD1 and LOD0. When the LOD1 of a tile is built behind a loading screen or in the pause of a jump and a quadrant of it waits for its LOD0, they are kept for that (`rec.memo`) and taken out again as it is built.
- **Shadows.** `nearShadow` is a batch of bare positions that draws in the shadow pass only (outside it, its material is one that is not drawn: `onlyShadow`): walls, roof planes with soffits, balcony slabs. It takes the place of the proxy index
  range of DESIGN 4.4, which `setDrawRange` cannot select inside a `BatchedMesh`. Shown for LOD0 quadrants within
  `shadowDistance` + 100 m of the focus. LOD1 and far never cast.
  Into the last cascade (65 m and more away on High, 35 m on Medium; texels of 30 to 40 cm) only walls and roofs are drawn: the small things (balconies, soffits, chimneys, insides of parapets) come last
  in the index of a piece (`Writer.fine`, `core` of a piece), and that cascade's list has the shorter ranges (`distant`).
- **Façades** are drawn by one shader from bytes in the vertices. Storeys hang from the eave; the rest down to the
  ground is a closed base. Storeys inside a slope have no openings. Bays keep 0.4 m from both ends of a wall.
  Terraces, townhouses and houses with walls over 14 m are cut into houses of about 7.2 m with their own tint.
  `floorH` and `groundH` are multiples of 5 cm, as in the vertex bytes, so slabs, porches and painted storeys agree;
  the ground floor takes what the rounding leaves.
  The door is in the front wall, in the bay nearest to the preferred one where the ground lies between 0.5 m above and
  2.2 m below the floor and no building stands; when the front has none, in the best other free wall. Uphill it is
  in the first storey above the ground (`low` of the panel). A garage goes beside it where the ground is within −0.45 to +0.35 m of the floor, else there is none.
  Steps lead up to every house and shop door more than 12 cm above the ground: a flight, or on Low one block with a slope (`steps` in details.js).
  Curtain walls (`glass`) have a door of two glass leaves and never shops.
- **Surfaces.** A wall has one layer of the material library (`plaster`, `roughcast`, `flaked`, `ashlar`, `rubble`, `concrete`,
  `ribbed`; by style and by the age a house gets from its seed) for tone and relief, and `stains`. High reads both, Medium **one of the two**: plaster its grain
  within about 8 m and its streaks beyond 14 m, some of both between them (two reads, there alone), masonry and sheet always their own layer; Low and LOD1 `stains` only. A tiled front reads its design in place of the layer.
  Layers fade to their mean (`MEANS`, `TILE_MEANS`) and are then not read, see Cost. Dirt has causes: streaks under the eave and under sills, damp at the foot, lichen on walls
  that look north, rust under old rails; plaster comes off old houses low down, under the eave and near sea level. Shops look after their front.
- **Openings.** Recessed by a parallax step (not on Low, not at LOD1). Within `kit[0]` metres of the camera surrounds with sills, shutters (one
  pair in seven closed) and roller boxes are instances (`kit.js`); the shader leaves out what stands there (`uKit`: centre and reach),
  and both use the rule of `openings.js`. The list is made anew every 7 m in a job, and changes places in one step with the uniform.
  They cast shadows within `kit[1]` metres, not into the third cascade.
- **Glass.** A pane mirrors a row of houses 12 to 20 m opposite (hashed, lit by the key light), the road and `uEnvMap` above the roofs.
  When G3's reflections or a scene cube exist, `bStreet` in `wallshader.js` is the one function to replace; beyond some 60 m a pane mirrors the captured sky alone. Where a pane is large on the screen (homes within about 22 m of a phone
  held level, shops within about 40 m) there is a room behind the glass: a box with a picture on its back wall, one plane of furniture, a lamp, daylight that falls off inwards; curtains and nets on the pane.
  Which room: `roomAt(seed, storey, col)` for homes, the trade for shops: **interiors that get built must use the same rule.** At night floors are
  livelier or darker by hash, one lit window in twenty is a television.
- **Shops.** Records with the shop flag, and by chance (16 % per lively facility within 130 m, 72 % at most) ground floors of terraces, townhouses, flats and commercial
  buildings within 24 m of a street, where two such facilities are near. Only ground floors of 2.6 m or more. The trade is that of the facility next door (café, chemist, grocer within
  28 m), else one of 39 generic words; a chemist only where the data has one. The shops of a wall lie on both sides of the house door.
  The door of a shop is in the bay nearest to the middle of its run (seven bays away at most) where the ground lies 0.2 m below to 0.2 m above the floor, else where it lies up to 0.3 m
  above or 1 m below it, with steps; a run without such a bay is no shop and has windows. On the real map 1 659 buildings have 3 322 shops, 497 of them with a step or steps.
  The second shop of a wall has the trade 17 places on in the list, but never the chemist; the green cross is the chemist's alone. Never a name, brand or logo.
- **Tiled fronts.** Style `azulejo`, and 26 % of the masses of plain and traditional terraces and townhouses near two lively facilities; 24 % of the others get a tiled band
  round the ground floor. Six designs and two borders, five inks. `pick()` and `colour('style')` show the style of the data, not this.
- **Sheds.** Annexes, and blank flat boxes of one storey under 4.3 m, get a door or garage door towards the street; three in four a sloping roof; one in four is bare cement block.
- **Paving.** Houses, villas and farms have a strip of 0.9 m around them, a path from the door and a drive from the garage as far as the next hard surface, on garden classes only.
  It is geometry of LOD0, 3.5 cm above the terrain: `surfaceAt`, physics and flora do not know it.
- **Roofs.** Hip, gable and pyramid come from the straight skeleton of the footprint; party walls as high as the
  eave stand still, so rows share their ridge. No eave over a neighbour of the same height. A rise above 4.4 m
  lowers the pitch. The outline keeps every bend: only vertices within 1.5 cm of a straight eave are left out. Walls
  that follow each other with bends below 7° (20° in all) are one side of the roof: together a slope, a gable or a
  party wall. No eave either over a free wall with a neighbour of the same mass within 35 cm.
  Shed, sawtooth and lean-to are planes trimmed to the footprint. If the skeleton fails with
  gables or eaves it is tried without them, then with an outline simplified to 12 cm whose gaps to the wall are closed
  by level strips; if all fails the roof is flat and `buildRoof` returns `failed`. On the real world (44 775 pitched
  footprints) neither happens; 1 730 have no eaves. Exact polygon areas: no footprint has more than 0.37 m² without
  roof (483 more than 0.05 m²); 47 roofs reach over a neighbour of the same mass and height by more than 0.6 m²
  of eave, 1.2 m² at most. Ends of eaves that meet no other eave are closed.
- **Balconies** are left out, storey by storey, where the slab would run into another footprint or the building itself;
  the tall window then has a rail on the wall.
- **Far field.** One batch and so one draw call for the whole map, a piece per 2.5 km chunk (on Low per tile, shown within `farRange`), hidden per tile in the vertex shader through channel G. Rows of windows, darker by day
  and lit at night, fade to their mean when they are smaller than a pixel; every prism has a tone of its own. The far data has
  no roof type: prisms over 11 m high or 700 m² get a grey top, others a clay one.

## Knobs per tier (`KNOBS` in `index.js`)

| | low | medium | high | ultra |
|---|---|---|---|---|
| eaves that stick out | LOD0 | LOD0, LOD1 | LOD0, LOD1 | LOD0, LOD1 |
| fascia, soffit, ridge tiles, parapet insides, porches | no | LOD0 | LOD0 | LOD0 |
| steps to doors | a sloping block | LOD0 | LOD0 | LOD0 |
| real balconies, cornices, awnings | no (painted balconies) | no (painted) | LOD0 | LOD0 |
| chimneys | plain, LOD0 | full; plain at LOD1 | full; plain | full; plain |
| roof clutter, solar panels | no | LOD0 | LOD0 | both |
| relief, glass that mirrors the street, weathering | no | yes, relief or streaks, mirrored houses without windows | yes | yes |
| rooms behind panes | no | shops only | all, offices behind curtain walls too | as high, further away |
| kit: built within, casts shadows within | – | – | 48 m, 32 m | 90 m, 30 m |
| doors of sheds | painted | with frame and window; painted at LOD1 | same | same |
| paving round houses | coarse | with edges | with edges | with edges |
| hanging signs, aerials, air conditioners, dishes, washing | no | LOD0 | LOD0 | LOD0 |
| tile designs and rooms | 8 × 128² | 16 × 256² | 16 × 256² | 16 × 256² |
| sign atlas (one channel) | 512 × 832 | 1024 × 1664 | same | same |
| far threshold | 270 m², boxes, within 3 km | 80 m², boxes | 40 m² | 20 m² |

## Cost of a pixel

`tests/e2e/buildings.cost.mjs` counts every texture read of the fragment shaders as they run (it instruments the shaders on their way to WebGL), at the size of the phone's
picture, held level (High 2233 × 1030, Medium 1803 × 832, Low 1375 × 634); `UPRIGHT=1` holds it upright. It fails when a pixel reads more of its own than below.
Rules of the façade shader: what fills a bay is worked out before anything is read; behind a pane or a door leaf the wall is not read; a room is read only in pixels that are
all pane; a layer below a pixel's size gives way to its mean. `REACH` in `wallshader.js` holds all distances, as metres of wall across a pixel.

Most reads in one pixel, own reads (the light of core comes on top: at most 8 in the overlap of two cascades and 3 for the sky, on High and Medium):

| | high before | high now | medium before | medium now | low before | low now | ultra now |
|---|---|---|---|---|---|---|---|
| wall near | 4 (streaks, noise, layer, letters or number) | 3 (streaks, layer or tiles, letters or number) | 3 | 2 | 2 | 2 | 3 |
| pane near | 6, on tiles 7 | 3 (sky, room, furniture) | 5, on tiles 6 | 2 (room and furniture, or sky) | 2 to 3 | 1, edge 2 to 3 | 3 |
| roofs, trim near | 2 | 2, one beyond the grain | 2 | 1, a pane or panel's edge 2 | 2 | 1 to 2 | 2 |
| kit | 1 | 1 within 15 m, then 0 | – | – | – | – | 1 |
| rails | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| LOD1 walls | 2 to 3 | 1, with panes 2 | same | same | same | same | same |
| far field | 0 (one in the vertex shader) | 0 | 0 | 0 | 0 | 0 | 0 |

Mean own reads over the pixels of the buildings, before → now, and milliseconds of software rendering of the buildings alone with the same light code (a rough measure of arithmetic, not
of a phone; best of five, on a shared machine):

| view | high reads | ms | medium reads | ms | low reads | ms |
|---|---|---|---|---|---|---|
| camoes | 3.53 → 1.82 | 1823 → 1481 | 2.76 → 0.96 | 979 → 659 | 1.76 → 1.58 | 269 → 206 |
| trad3m | 2.78 → 1.76 | 1362 → 1118 | 2.23 → 0.99 | 684 → 517 | 1.12 → 0.96 | 154 → 140 |
| shop3m | 3.05 → 1.76 | 2552 → 1878 | 2.56 → 1.03 | 1368 → 905 | 1.29 → 0.97 | 366 → 256 |
| oldstreet | 2.82 → 1.71 | 2382 → 1756 | 2.43 → 0.91 | 1323 → 788 | 1.38 → 1.11 | 285 → 220 |
| apartments | 2.81 → 1.62 | 843 → 600 | 2.07 → 0.91 | 394 → 254 | 1.10 → 0.92 | 104 → 78 |
| villa | 2.55 → 1.64 | 1143 → 892 | 1.92 → 0.94 | 693 → 457 | 1.03 → 0.96 | 138 → 128 |
| suburb | 2.08 → 1.06 | 992 → 688 | 1.59 → 0.88 | 603 → 411 | 1.03 → 0.87 | 128 → 110 |
| roofs | 2.01 → 1.03 | 2050 → 1305 | 1.65 → 0.89 | 1176 → 759 | 1.23 → 0.87 | 309 → 235 |

**All reads of a pixel**, the light of core included (sun's shadow map, captured sky, three's table for the gleam), mean over the pixels of the buildings, phone held level. Medium was 76 to 91 % of High
until the afternoon of 24 December, because both paid the same light; it is now lit by Lambert's law with one shadow comparison (`MATTE`, `ONE_TAP` in shaders.js), and the test holds it to 60 % in every view:

| view | high before → now | medium before → now | medium / high | low |
|---|---|---|---|---|
| camoes | 8.12 → 7.97 | 7.32 → 2.87 | 36 % | 1.58 |
| trad3m | 7.89 → 7.82 | 7.19 → 3.06 | 39 % | 0.96 |
| shop3m | 4.51 → 4.42 | 3.41 → 2.09 | 47 % | 0.97 |
| oldstreet | 6.22 → 6.15 | 5.39 → 2.48 | 40 % | 1.11 |
| apartments | 7.05 → 7.01 | 6.30 → 2.74 | 39 % | 0.92 |
| villa | 5.23 → 5.11 | 4.40 → 2.39 | 47 % | 0.96 |
| suburb | 6.44 → 6.30 | 5.29 → 2.58 | 41 % | 0.87 |
| roofs | 5.91 → 5.78 | 4.77 → 2.50 | 43 % | 0.87 |
| glass3m | 4.39 → 4.38 | 3.55 → 1.82 | 42 % | 0.83 |

(Before: with the light pass, before this change.) The most a pixel of a building reads is 14 on High (limit 22), 5 on Medium (13; it was 10) and 3 on Low (8). Rails and aerials fell from 11 to 3 on High, LOD1 walls from
9 to 7, the far field from 2 to 1. Arithmetic: software rendering takes on Medium about 60 to 77 % of High's time a pixel once the time of the vertices is taken off (it was 63 to 100 %, vertices included);
that is a rough figure of a loaded machine, not of a phone, and in the views from above it stays over 60 %.

What is lit without a gleam (Lambert): façades, roofs and trim on Medium; LOD1, the far field, rails and the kit on every tier. `bMatte` adds what the gleam of a rough surface gives on average, so tiers and LODs meet in tone (mean difference in
sRGB under 2 % by day). High and Ultra keep the full light on façades, roofs and trim near the camera: there it costs one read of eight and 1 to 10 % of the time in software.

Reads of a vertex: batches 6 (`BatchedMesh`: 1 for the index of the instance, 4 for its matrix; 1 for the shade of the clouds), casters 5, kit 1, far field 2 (tile mask, clouds); on Low, which has no cloud shade, 5, –, 0 and 1.

A read on a wall seen from the side is at most 4 times longer than wide on High (2 on Medium, 8 on Ultra), which bounds the samples of the filter.

Sheets with holes (`nearBars`): counted whole and as if no wall hid them, a covered pixel has 1.1 to 1.7 of them on average on High, 1.0 to 1.2 on Medium, none on Low (`cost-sheets-*.png`). Nothing is blended.

What each knob buys, for a pace keeper that sheds load in steps:

| knob | saves |
|---|---|
| `REACH[3].home`, `.shop`, `.front` (rooms) | 2 reads a pane; `front` alone 1 |
| `REACH[3].street` | arithmetic in every pane, no read; not measured apart |
| `REACH[3].grain`, `.blocks` | 1 read on every wall nearer than that |
| `REACH[*].lean` | samples of the filter on walls seen from the side |
| `kit` (metres built, metres casting) | 48 m: 3 main and up to 4 shadow calls, 6 000 to 28 000 triangles |
| `near.balconies` | slabs, rails, cornices and awnings: triangles, and the only sheets with holes that are common; not measured apart, needs a rebuild |
| `shader` 3 → 2 | façades, roofs and trim: 1.5 own reads and 3 to 5 in all a pixel; compiled beside the game, no rebuild needed |
| `REACH[2].street`, `.reveal` | arithmetic of the mirrored houses beyond some 28 m and of the depth of openings beyond some 70 m |
| `lightOf(3)` → matte (not used) | 1 read and the gleam of lamps on tiles and wet walls on High |

No hitch (`tests/e2e/buildings.hitch.mjs`): all programs are compiled behind the loading screen, the far field's too (a triangle of no size stands in for it); the shadow casters no longer
compile a façade shader they never used. After a change of tier the old façades draw until the new shader is ready. In Node no part of the work on the fullest tile takes more than 0.4 ms
between two yields (best of four passes; a unit test holds it under 4 ms), pieces cut, packed and put into the batch included.

What was given up: rooms of homes beyond 22 m and of shops beyond 45 m show a lit or dark pane with the shade of a room; large soft blotches of the old noise layer; on Medium wall relief and streaks
at once, trims with grain, windows in the mirrored houses; relief of plaster beyond some 60 m. On Medium also: the gleam of street lamps on tiled fronts, of wet walls and of metal sheets, old glass that is not quite flat, and soft
shadow edges on houses: within a few metres of a wall the edge of a shadow shows the texels of the map as teeth. The ground (not ours) keeps the soft filter.

## Measured

Real world, the system alone, 1280 × 720, worst of four directions 20 m above four dense places (town north of the station, old town, Parede,
Birre), `tests/e2e/buildings.data.mjs`. `gpuMB` includes core's own targets (78 MB on High at this size) and the shared material library
(33 MB, 5 MB on Low), which terrain uses as well.

| tier | main calls | main triangles | shadow triangles | `gpuMB` |
|---|---|---|---|---|
| low | 11 | 130 500, far boxes included (A.7: 125 k + 40 k) | none | 34 |
| medium | 22 | 610 000 | 87 000 | 153 |
| high | 25 (A.7: 30) | 713 000 | 118 000 (of 350 000 for everyone; all cascades) | 175 |
| ultra | 25 | 1 047 000 | 237 000 | 274 |

Before the detail pass (23 December, afternoon) High had 21 calls, 651 000 and 211 000 triangles. The four calls and a tenth more triangles are the surrounds, sills and shutters built near the
camera (three calls) and the rails in a batch of their own, which keeps `discard` out of roofs and trim.

That is the system alone. The shadow map of the whole picture, with environment, post, terrain, ocean, vegetation and streets, all three cascades drawn in one frame
(`tests/e2e/buildings.shadow.mjs`; High, four places, 17:00 and 20:00, four directions): highest 301 000 triangles in a street in Parede at 20:00, 246 000 of them buildings; before the
lighter third cascade it was 391 000. A frame in which only the due cascades are drawn has about 204 000 there. Traffic and people are not in these figures: 49 000 are left for them.

Of the own memory the pictures take 5.3 MB, the sign atlas 2 MB. The buffers shrank by about 30 MB on High (16-bit positions, first sizes measured again over the
whole map with a 125 m grid of places). The kit: 6 000 to 28 000 triangles, 3 main calls, 2 calls for
every shadow map. Texture units bound, with shadow and environment maps: façades 10 (Medium 9, Low 6), roofs and trim 9 (8, 5), rails 5, kit 4, far field 4.

At the size of the reference phone's picture, the system alone, worst of the same places and directions (`PHONE=wide` or `upright` of `buildings.data`; shadow: every cascade in one frame):

| tier, picture | main calls | main triangles | shadow triangles | `gpuMB` |
|---|---|---|---|---|
| high, 2233 × 1030 | 25 | 728 000 | 119 000 | 191 |
| high, 1030 × 2233 | 20 | 569 000 | 108 000 | 191 |
| medium, 1803 × 832 | 22 | 626 000 | 99 000 | 160 |
| medium, 832 × 1803 | 17 | 504 000 | 82 000 | 160 |
| low, 1375 × 634 | 11 | 138 000 | none | 34 |
| low, 634 × 1375 | 9 | 92 000 | none | 34 |

Building in Node on the loaded build machine: 0.5 ms a record at LOD0 of High on average; in the five fullest tiles no step between two yields takes 0.5 ms
(best of four passes; wall clock on a machine with twice as many processes as cores is another matter). In Chromium with software GL beside a dozen processes the fullest tile (`12_14`) takes 280 to 520 ms of job time, the longest slice was 14 to 18 ms.
No frame time has been measured on a GPU.
What the builders leave for the garbage collector was halved on 25 December, with the same vertices to the last bit: walls, roofs and small things are written through memory that is kept, not through lists of corners. New code of a builder follows that:
no array or closure for a vertex, `box`, `sheet` and `rail` of `details.js` for flat things.

## Tests

`tests/unit/buildings.geometry.test.mjs`, `buildings.openings.test.mjs` (the shader's rule run as JavaScript against `openingAt`, doors, shops and paving on
the real map, every shop door of it against the ground, winding of everything built); `node tests/e2e/run.mjs buildings`: `stream` (S5 after every slice,
hand-off, teleports, tiers, commands, disposal), `look` (pictures of the fixture with `physics` and `debugworld`),
`data` (budgets on the real world), `shadow` (the dearest frame of the shadow map with everything in the picture),
`cost` (texture reads of every pixel and vertex, Medium against High, sheets over each other, software timing with `COST_TIME=1`), `walls` (no bare plaster on Medium between 6 and 32 m), `hitch` (no program compiled in play, change of tier, batches grow once),
`views` (the evidence pictures by day and at night, on High on an upright and a wide phone too, texture units; `data`, `shadow`, `cost`, `hitch` and `views` print SKIPPED without `data/`). Pictures: `tests/out/buildings/`.

## Known limits

- `TILE_MEANS` and `MEANS` were measured once from the drawn layers: whoever redraws a design or a wall layer measures them again, or walls change tone with distance.
- No frame rate has been measured on a real GPU. The façade shader is the most expensive part: see Cost of a pixel.
- Growing a batch is one slice (copy of all its buffers), up to 15 ms. With the capacities above it does not happen on the real world while the tier stays
  (`data` checks it at the four densest places). A change of tier upwards grows every batch once, one a frame: 0.5 to 7 ms of copying on the loaded build machine, and that frame uploads the whole new buffer, up to about 30 MB (roofs and trim).
  Going down keeps the larger buffers.
- `distant` reads `_cameras` of the sun's shadow, a private field of core. If it goes, `init` reports an error (every test that opens the towns fails) and the small things are drawn into the last cascade as well.
- 989 of 60 122 buildings with windows have no door: 565 have no free wall wide enough, the rest no wall where the
  ground and the neighbours allow one.
- The painted plinth of a house whose ground falls away more than 0.6 m below its floor ends in mid-wall.
- Steps are drawn only: physics does not know them, as it does not know the paving.
- Doors do not know the trees or garden walls before them. Balconies and doors know the buildings of a neighbouring
  tile only when it is loaded.
- 2 of 19 471 balcony panels still touch another building (`23_1` #41, `20_10` #8). Painted balconies (low, medium,
  LOD1) are not checked against anything.
- Interiors do not exist: a camera inside a building sees through its walls. Doors are painted into the wall: whoever builds an interior has to cut the hole.
- The street in a pane is made up: it does not show the house that really stands opposite, nor cars or people.
- Paths and gates of garden walls (streets) do not know each other.
- Rooms are flat cut-outs in a box; seen from the side at under 2 m they look like scenery.
- Roofs of adjoining footprints in deep old-town blocks meet in blank triangles, as each has a skeleton of its own.
- At a tile border the eave of a neighbour in a tile that is not loaded is unknown: a full blank wall is built there.
- LOD1 has no hanging signs, aerials, paving or washing: they come and go at the edge of LOD0 (350 m on High).
