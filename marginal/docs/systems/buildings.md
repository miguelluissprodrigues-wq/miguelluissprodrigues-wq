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
| `count()` | `{ tiles, quads, worst: { ms, slice, key }, far: { chunks, records }, nearWall, nearSolid, nearShadow, midWall, midSolid }`; each batch `{ pieces, visible, triangles, vertices, capacity, free, compactions, growths }`; `worst` = slowest build job so far, in wall-clock ms |

Commands only: `buildings.far()` → Promise, resolves when the far field is in; `buildings.landmarks(on = true)`
→ Promise, also draws the records with the `landmark` or `venue` flag, which are otherwise skipped because
`landmarks` draws them. **Until `landmarks` exists those places are empty up close** while the far field shows them.

Events consumed: `tile:enter`, `quad:lod`, `tile:exit`, `game:ready` (starts the far field), `quality:change`
(medium, high and ultra: rebuilt in place, the old picture stays until the new one is ready). Emits none. Hook:
`preRender`. Nothing to serialise, no strings, no settings. Stream hold: `buildings.far`.
Job labels: `buildings.tile` (priority 1 or 2), `buildings.quad` (1), `buildings.far` (3).

Reads `ctx.world` (`heightAt`, `roads.nearestEdge` for the street a house faces, `getTile`), `ctx.gfx.uniforms`
(`uNight`, `uSunDir`, `uEnvMap`, `uTileMask`). No other system is needed.

## Files

| file | what |
|---|---|
| `index.js` | system, `KNOBS`, tile protocol, commands |
| `footprint.js` | record → rings, neighbours, storeys, front, wall panels and window bays |
| `skeleton.js` | straight skeleton of a polygon with holes; edges at rest give gables |
| `roofs.js` | roof surfaces of every type, eave lines, wall tops |
| `walls.js`, `details.js` | vertices of walls; of everything else |
| `builder.js` | `buildRecord(out, site, bld, i, detail)`: one record, runs in Node; `recordSteps` is the same as a generator that yields between its parts |
| `writer.js`, `batch.js` | packed vertices; `BatchedMesh` with reuse of freed ranges, `Batch.addSteps(piece)` is a generator |
| `shaders.js`, `palette.js` | materials; colours and debug colours |
| `far.js` | far chunks |

## How it is drawn

- **Batches.** `nearWall`, `nearSolid` (LOD0), `midWall`, `midSolid` (LOD1): one `BatchedMesh`, one draw call
  each. LOD1 is one piece per quadrant, hidden while that quadrant shows LOD0. A removed piece leaves its range
  to the next that fits; when nothing fits the buffers are compacted, a few pieces per slice, then grown (one
  slice). Both happen inside a build job; between two slices the batch is whole and can be drawn and changed. First capacities are `KNOBS.room` (on a phone `ultra` has nearly those of `high`, because it has its rings), vertices per footprint vertex of the fullest quadrant or tile (`manifest.max`), 15 % above the
most that any place of the real world needs: buffers grow only if that data changes.
- **Shadows.** `nearShadow` is a batch of bare positions that draws in the shadow pass only (it empties its draw
  list in `onBeforeRender`): walls, roof planes with soffits, balcony slabs. It takes the place of the proxy index
  range of DESIGN 4.4, which `setDrawRange` cannot select inside a `BatchedMesh`. Shown for LOD0 quadrants within
  `shadowDistance` + 100 m of the focus. LOD1 and far never cast.
- **Façades** are drawn by one shader from bytes in the vertices. Storeys hang from the eave; the rest down to the
  ground is a closed base. Storeys inside a slope have no openings. Bays keep 0.4 m from both ends of a wall.
  Terraces, townhouses and houses with walls over 14 m are cut into houses of about 7.2 m with their own tint.
  `floorH` and `groundH` are multiples of 5 cm, as in the vertex bytes, so slabs, porches and painted storeys agree;
  the ground floor takes what the rounding leaves.
  The door is in the front wall, in the bay nearest to the preferred one where the ground lies between 0.5 m above and
  2.2 m below the floor and no building stands; when the front has none, in the best other free wall. Uphill it is
  in the first storey above the ground (`low` of the panel).
  Windows are recessed by a parallax step (not on Low, not at LOD1), have frames, roller blinds or shutters,
  mirror `uEnvMap`, and light up by hash and `uNight` (up to 42 % of homes).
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
- **Far field.** One mesh per 2.5 km chunk, hidden per tile in the vertex shader through channel G. The far data has
  no roof type: prisms over 11 m high or 700 m² get a grey top, others a clay one.

## Knobs per tier (`KNOBS` in `index.js`)

| | low | medium | high | ultra |
|---|---|---|---|---|
| eaves that stick out | LOD0 | LOD0, LOD1 | LOD0, LOD1 | LOD0, LOD1 |
| fascia, soffit, ridge tiles, parapet insides, porches | no | LOD0 | LOD0 | LOD0 |
| real balconies, cornices, awnings | no (painted balconies) | no (painted) | LOD0 | LOD0 |
| chimneys | plain, LOD0 | full; plain at LOD1 | full; plain | full; plain |
| roof clutter, solar panels | no | LOD0 | LOD0 | both |
| far threshold | 270 m², boxes, within 3 km | 80 m² | 40 m² | 20 m² |

## Measured

Real world, the system alone, 1280 × 720, worst of four directions 20 to 25 m above eight dense places
(town north of the station, old town, Estoril, Birre, two apartment districts, Alcabideche, Parede). `gpuMB` includes
core's own targets (78 MB on High at this size).

| tier | main calls | main triangles | shadow | `gpuMB` |
|---|---|---|---|---|
| low | 11 | 126 000, far boxes included (A.7: 125 k + 40 k) | none | 25 |
| medium | 21 | 550 000 | 2 calls, 139 000 | 111 |
| high | 21 (A.7: 30) | 651 000 | 2 calls, 211 000 (of 350 000 for everyone) | 186 |
| ultra | 21 | 848 000 | 2 calls, 297 000 | 285 |

Low and High were measured again at four of the places after the roof outlines changed, medium and ultra were not.
CPU per frame below 0.4 ms. Building time in Node: 0.4 ms per record on average on the loaded build machine; the
slowest record (`5_11` #153, a hotel with 143 vertices) takes 4 to 13 ms, in steps below 1 ms. The fullest tile
(`12_14`, about 1 490 records) takes 250 to 420 ms of job time in Chromium there.

Slices on a drive of 14.8 km in steps of 25 m, load 6 to 10 on 4 cores (never measured on an idle machine):

| tier | slices | above 2 ms | above 8 ms | median | longest |
|---|---|---|---|---|---|
| high | 16 025 | 453 (2.8 %) | 11 | 0.2 ms | 27.7 ms |
| low | 7 135 | 467 (6.5 %) | 13 | 0.7 ms | 34.9 ms |

## Tests

`tests/unit/buildings.geometry.test.mjs`; `node tests/e2e/run.mjs buildings`: `stream` (S5 after every slice,
hand-off, teleports, tiers, commands, disposal), `look` (pictures of the fixture with `physics` and `debugworld`),
`data` (budgets on the real world; prints SKIPPED without `data/`). Pictures: `tests/out/buildings/`.

## Known limits

- No frame rate has been measured on a real GPU. The façade shader is the most expensive part.
- Growing a batch is one slice (copy of all its buffers), up to 15 ms. With the capacities above it no longer happens on the real world.
- 989 of 60 122 buildings with windows have no door: 565 have no free wall wide enough, the rest no wall where the
  ground and the neighbours allow one.
- Doors do not know the trees or garden walls before them. Balconies and doors know the buildings of a neighbouring
  tile only when it is loaded.
- 2 of 19 471 balcony panels still touch another building (`23_1` #41, `20_10` #8). Painted balconies (low, medium,
  LOD1) are not checked against anything.
- Interiors do not exist: a camera inside a building sees through its walls.
- Roofs of adjoining footprints in deep old-town blocks meet in blank triangles, as each has a skeleton of its own.
- At a tile border the eave of a neighbour in a tile that is not loaded is unknown: a full blank wall is built there.
- Painted balconies (medium) and built ones (high) differ in rail type.
- `uEnvMap` holds the sky only; panes that look down show a dimmed sky in place of the street.
