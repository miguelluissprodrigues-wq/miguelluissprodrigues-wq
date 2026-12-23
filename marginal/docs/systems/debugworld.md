# debugworld — flat-shaded view of the world data

`src/dev/debugworld.js` and `src/dev/debugworld/`. Shows everything in the data in 3D, so that
pipeline authors and the integrator can judge it before the real renderers exist. Throw-away: take
it out of the manifest once `terrain`, `ocean`, `buildings`, `flora` and `streets` are in; it draws
the same things and owns the same `tileMask` channels (`terrain`, `buildings`), so it must not run
beside them.

Open it: `node tools/serve.mjs`, then `tests/harness/index.html?sys=debugworld&at=spawn.default`
(add `physics` to `sys` for colliders, `world=data` or `world=fixture`, `quality=…`). Fly with the
debug camera (`core.md`); commands run in the console as `__game.cmd['debugworld.show']('roads', true)`.

## Commands

| command | effect |
|---|---|
| `debugworld.show(name, on = true)` → Promise | show or hide a layer or overlay (next table). Resolves true when it is in the scene; false when unavailable (`colliders` without physics); an unknown name rejects with the list |
| `debugworld.list()` | all names |
| `debugworld.check()` → string[] | breaches of S5: tiles or quadrants drawn twice or not at all, masks that do not match. `[]` when all is well |
| `debugworld.count()` | `{ tiles, quads, meshes, geometries, vertices, trees, props }` in the scene now |
| `debugworld.far()` → Promise | resolves when the overview picture and all far buildings are in. `stream.settle()` waits for them too (`stream.hold`) |

The same functions are on the instance: `ctx.systems.debugworld.show/names/check/count`.

### Layers (on by default)

| name | shows |
|---|---|
| `terrain` | near ground: LOD0 quadrants and LOD1 tiles. Colour = `classes.surface[].color`: the coarse cover, with the `surf` polygons painted over it |
| `far` | far terrain (overview picture) and far buildings |
| `sea` | plane at y = 0. Hide it to see the sea bed |
| `buildings` | walls in the palette's wall colour, a darker band per storey (count them: `floors`), pitched roofs in the palette's roof colour, flat roofs in a grey of its trim colour, a coloured ground floor where the `shop` flag is set, canopies as slabs on posts |
| `solids` | raised pavements, decks with abutments, stairs and parapets, barriers by type, ballast and rails |
| `marks` | road markings; parking slots with a tick at the nose end: white bay and moto, light blue kerb, yellow taxi, lilac private |
| `trees` | placed trees by form; colour by species (jacaranda violet, bougainvillea magenta) |
| `props` | one simple shape per prop type; the front looks along the heading |

### Overlays (off by default)

`roads`, `paths` cover 700 m around the focus, `places` 2500 m; they rebuild after 200 m of movement.

| name | shows |
|---|---|
| `roads` | centrelines at `heightAlong`, coloured by class; dark arrow heads on one-way edges; at both ends a drum in the lane of arrival, coloured by what the driver meets; dark cubes = nodes |
| `paths` | pedestrian edges by kind, cubes = nodes (loads `paths.json`) |
| `places` | anchors (pink post, arrow = heading, id) and landmarks (yellow post, name, or id and kind when generic) |
| `tiles` | borders of every active quadrant, green LOD0, orange LOD1, labelled `ix_iz.q` |
| `grid` | the ground of LOD0 quadrants as the raw 1 m cells of `world.surfaceAt`: what grip and footsteps see |
| `colliders` | passes on to `physics.debugDraw` |

Colours: road classes motorway red, motorwayLink salmon, primary orange, secondary yellow, tertiary
lime, unclassified green, residential light blue, livingStreet blue, service lilac, driveway dull
purple, parkingAisle pink, alley dark purple, circuit magenta. Controls free green, yieldRight light
green, giveWay amber, stop red, signal purple, roundabout cyan, end grey, noEntry white. Path kinds
pavement cyan, crossing white, promenade orange, path green, steps pink, beach yellow, plaza lilac,
underpass red. Exact values: `src/dev/debugworld/overlays.js`.

## Events and hooks

Consumes `tile:enter`, `quad:lod`, `tile:exit`, `game:ready` (starts loading the far field),
`quality:change` (between Medium, High and Ultra: far field rebuilt; across Low core re-creates the
system). Emits none. Hook: `preRender`. No `serialize`, no translated strings, no settings.

## How it follows the tile protocol

Useful as a model for the real renderers.

- `tile:enter` queues one job (priority 1 for a tile within the LOD0 radius, else 2) that builds the LOD1 terrain and buildings of the whole
  tile, one mesh each with the indices sorted by quadrant. When it is complete, mesh and `tileMask`
  bits change in the same slice. A quadrant is hidden by rewriting the index buffer: one draw call
  per tile whatever is hidden.
- `quad:lod` 0 queues one job (priority 1): ground, buildings, solids and marks as one mesh each,
  trees and props as blocks in world-global instanced meshes. All appear together.
- **LOD0 waits for LOD1.** The mask has one bit per tile, so until the LOD1 of a tile is complete
  the far field covers all of it, and an LOD0 quadrant shown then would be drawn over far terrain.
- **Old jobs.** Core cancels the jobs of a quadrant when it changes LOD. The turn counter per quadrant
  is for rebuilds at the same LOD (`show('grid')`); a renderer without those needs none.
- Far terrain has one patch per tile with skirts on all sides, and hides a tile by collapsing its
  vertices (vertex attribute `aTile`, texture fetch in the vertex shader). Skirts only around
  2.5 km chunks, or discarding by world position, leave cracks where a masked tile ends inside a chunk.

## Knobs per tier

| | low | medium, high, ultra |
|---|---|---|
| ground texture per LOD0 quadrant | 1024² (5.6 MB) | 1024² |
| ground texture per LOD1 tile | 512² (1.4 MB) | 512² |
| pitched roofs at LOD1 | no, flat caps | yes |

From core: `terrainStep1`, `terrainStepFar`, ring radii. LOD0 always uses the 5 m nodes, on Low
too, because kerbs, marks and props are draped on that surface. Far buildings use the thresholds of
DESIGN A.5; on Low as boxes within 3 km of the camera. LOD0 casts shadows, LOD1 does not.

## Readings and simplifications

- Roofs are a height function over the minimum-area rectangle, **trimmed to the footprint**: no
  overhang, courtyards stay open, L-shapes stay closed. The rise is limited to 4.5 m by lowering
  the pitch. `sawtooth` is drawn as ridges 8 m apart.
- Party edges get a wall only above the neighbour's eave. The neighbour is looked up in the same
  tile; when it lies in another tile the wall starts at the own eave, so a lower neighbour across a
  tile border leaves an open strip.
- LOD1 has no kerbs, decks, barriers, marks or props: bridges appear within the LOD0 radius only.
- Landmark and venue buildings are drawn like all others.
- Pools and ponds are flat colour. No forest scatter, no backdrop outside the world rectangle: the
  land ends in a cut face there.
- Double solid lines: gap of one line width. Give-way lines are plain bands.
- At the coast the ground is as ragged as the 5 m cover raster.

## Tests

`tests/unit/debugworld.geometry.test.mjs`; `node tests/e2e/run.mjs debugworld`: `look` (views, overlays,
Low budget), `stream` (S5 after every scheduler slice, holes, leaks, tier changes, disposal),
`tiers`, `physics`, `data` (real world; prints SKIPPED while `data/manifest.json` is missing).
Pictures: `tests/out/debugworld/`.
