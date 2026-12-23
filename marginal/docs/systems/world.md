# world — world-data access layer

`src/world/data/` reads everything under the data root (`docs/DATA_FORMAT.md`) and answers
questions about it. It is not a registry system: core calls `loadWorld` at boot and puts
the result in `ctx.world`. Three-free and DOM-free; the same files run in Node 22 and in
browsers. No events, no debug commands, no quality-tier knobs.

All decoded data is in metres, metres above sea level and radians, **shared and
read-only**. Headings are compass bearings (0 = north = −Z, clockwise); headings computed
by the API lie in (−π, π], headings stored in data decode to 0…2π.

## Loading

```js
import { loadWorld } from './world/data/index.js';
const world = await loadWorld({
  baseUrl: 'data/',                 // with trailing slash; prefixed to every path
  fetchJson: ctx.assets.json,       // (path) => Promise<object>
  fetchBytes: ctx.assets.bytes,     // (path) => Promise<ArrayBuffer | Uint8Array>
  tileCacheSize: 96,                // optional
});
```

Reads `manifest.json`, `terrain/height.png`, `roads.json`, `places.json`, nothing else.
Throws on a format other than 1. The overview picture is not loaded here:
`ctx.assets.bitmap(world.manifest.terrain.overview.file)`.

In Node tests: `import { loadFromDisk, FIXTURE } from '../lib/node-world.mjs'`, then
`const world = await loadFromDisk()` (the fixture) or `loadFromDisk('data/')`.

| member | meaning |
|---|---|
| `manifest`, `classes`, `bounds {xMin,xMax,zMin,zMax}` | as in the manifest |
| `ids.<enum>.<name>` | id of a class; for flag enumerations the bit index (`1 << id`) |
| `tileSize, tilesX, tilesZ, gridW, gridH, gridStep` | numbers |
| `heightGrid: Uint16Array`, `coverGrid: Uint8Array` | index `i + j·gridW`; metres = `v·grid.scale + grid.offset` |
| `toLocal(lat, lon) → {x, z}`, `toGeo(x, z) → {lat, lon}` | projection |

## Terrain and surface queries

| call | result |
|---|---|
| `heightAt(x, z)` | exact height of the R4 triangles (DESIGN 6.3); outside the world the border value |
| `normalAt(x, z, out?)` | `[nx, ny, nz]` of the same triangle, written to `out` |
| `coverAt(x, z)` | coarse surface id of the nearest 5 m node |
| `surfaceAt(x, z)` | fine surface id from the tile's 1 m class grid; `coverAt` while the tile is not loaded |

```js
const mu = world.classes.surface[world.surfaceAt(x, z)].mu;
```

`surfaceAt` never knows about decks (use `deckKind.surface` there) and does not add the
pavement `raise`. The first query in a loaded tile builds its class grid (about 3 ms on a
fixture tile, more on a dense one). To avoid that in play, build it as a scheduler job:

```js
ctx.scheduler.add(() => world.surfaceGridJob(tile.ix, tile.iz), { priority: 0, tile, label: 'core.surfaceGrid' });
```

- `world.surfaceGridJob(ix, iz)` — generator; builds and installs the grid of a loaded tile
  and returns it (null when the tile is not loaded).
- `world.surfaceGrid(ix, iz)` — the `Uint8Array(tileSize²)`, cell (i, j) at
  `i + j·tileSize`, building it now if needed; null when the tile is not loaded.
- `buildSurfaceGrid(tileData, world)` / `surfaceGridJob(tileData, world)` — the same without
  the cache.

Measured in Node 22 on the build machine: `heightAt` 28 ns, `normalAt` 39 ns, `surfaceAt`
33 ns, `nearestEdge` 0.4 µs on the fixture and 6 µs on a synthetic 16 700-edge graph. All
are allocation-free when `out` is passed.

## Tiles

`tileKey(ix, iz)`, `tileAt(x, z, out?) → {ix, iz}` (clamped), `hasTile(ix, iz)` (has a file),
`loadTile(ix, iz) → Promise<TileData>`, `getTile(ix, iz) → TileData | null` (only if decoded).

- An in-bounds tile without a file resolves to an EMPTY `TileData` (`empty: true`, every
  `count` 0) without a request; an out-of-bounds tile rejects with `RangeError`.
- Concurrent calls share one request. A failed load rejects and can be retried.
- The cache keeps `tileCacheSize` tiles, evicting the least recently used (`loadTile` and
  `surfaceAt` count as use). The stream should call `world.retainTile(ix, iz)` when a tile
  becomes active and `world.releaseTile(ix, iz)` when it leaves: retained tiles are never
  evicted, so `surfaceAt` stays exact under slow traffic far from the player. A tile object
  already handed out stays valid after eviction.

`TileData` is exactly DATA_FORMAT 7.12:

```
{ ix, iz, key, x0, z0, x1, z1, empty,
  surf     { count, cls: Uint8, ringStart, vertStart, xz, bbox: Float32(4·count) }
  kerbs    { count, qStart, width, vertStart, xz }
  marks    { count, qStart, type: Uint8, edge: Uint32, s0, s1, o0, o1, dir: Uint8 }
  bld      { count, qStart, ringStart, vertStart, xz, party: Uint8(per vertex), base, eave,
             floors, kind, roof, palette, style, flags: Uint8, mass: Uint32, ref: Int32 (−1 none) }
  trees    { count, qStart, xz, y, species: Uint8, scale }
  props    { count, qStart, type: Uint8, xz, y, heading, ref: Int32 }
  barriers { count, qStart, type: Uint8, height, vertStart, xz }
  parking  { count, qStart, kind: Uint8, xz, y, heading }
  decks    { count, qStart, kind, endA, endB: Uint8, width, edge: Int32, vertStart, xz, y }
  rail     { count, qStart, track: Uint8, s0, vertStart, xz, y } }
```

Unnamed types are `Float32Array`; `qStart` is `Uint32Array(5)`, `ringStart` and `vertStart`
are `Uint32Array(n + 1)`.

```js
const t = await world.loadTile(0, 0);
for (let i = t.trees.qStart[q]; i < t.trees.qStart[q + 1]; i++) plant(t.trees.xz[2 * i], t.trees.y[i], t.trees.xz[2 * i + 1]);
```

## `world.roads` (RoadGraph)

Arrays as in DATA_FORMAT 8.9, plus `controls.deStart: Uint32Array(2E + 1)` (control records
of directed edge `de`). A directed edge is `de = 2·edge + dir`; `s` is ALWAYS measured from
node a. The methods live on the prototype: call them as `world.roads.x()`.

| method | result |
|---|---|
| `isPermitted(de)` | false against a one-way edge |
| `startNode(de)`, `endNode(de)` | node ids |
| `turnAllowed(from, to)` | the edges meet, both directions are permitted, no restriction. U-turns count as allowed |
| `controlAt(de)` | `control` id at the end of `de` (= `edges.ctl[de]`) |
| `controlRecord(de)` | index into `controls` of the line nearest the end, −1 if none |
| `segmentAt(edge, s)` | index of the vertex that starts the segment |
| `pointAlong(edge, s, out?, offset = 0)` | `[x, z, heading of a→b]`; `offset` metres right of a→b; s is clamped |
| `tangentAlong(edge, s, out?)` | `[dx, dz]`, unit, a→b |
| `heightAlong(edge, s, offset = 0)` | road surface: the deck profile, else `heightAt` |
| `laneCount(de)`, `laneWidth(edge)`, `dividerOffset(edge)` | lane model (DATA_FORMAT 2.10) |
| `laneOffset(de, k = 0)` | lateral offset (right of a→b) of lane k, k = 0 next to the divider; 0 on a `narrow` edge |
| `lanePoint(de, k, s, out?)` | `[x, z, heading of travel]` |
| `railAlong(track, s, out?)` | `[x, y, z, heading]` on a railway track |
| `edgesNear(x, z, r, out = [])` | ascending edge ids whose centreline passes within r |
| `nodeNear(x, z, maxDist = ∞)` | node id or −1 |
| `nearestEdge(x, z, opts?, out?)` | see below; null if none |
| `route(from, to, opts?)`, `routeLine(route)` | see below |
| `flagMask(...names)` | bit mask of `edgeFlag` names |

**`nearestEdge`** returns `{ edge, s, dist, offset, x, z, dir, heading }`: the nearest point
of a centreline, `offset` signed (right of a→b), `heading` the direction of travel `dir`.
Reuse one `out` object per caller in per-tick code. Options: `maxDist` (m), `excludeFlags`,
`requireFlags` (masks), `classMask` (bit per `roadClass` id), `named: true`, `level`,
`heading` with `headingTol` (default π/3; one-way edges only match their direction; sets
`dir`), `y` with `maxDy` (default 3 m; picks the deck or the street below it).
Circuit edges are included unless excluded by mask.

```js
const hit = {};
const near = { maxDist: 20, heading: carHeading, y: carY };
if (world.roads.nearestEdge(x, z, near, hit)) speedLimit = world.roads.edges.speed[hit.edge];
```

**`route(from, to, opts)`** takes a node id, `{ node }`, `{ edge, s, dir? }` or
`{ x, z, heading?, y? }`. It returns `{ edges: Uint32Array of directed edges, s0, s1, length
(m), cost }` or null. The first edge is entered at `s0`, the last left at `s1`. Equal ends
give an empty route. An unknown node or edge throws `RangeError`. Rules: one-way, turn
restrictions, no U-turn except at a dead end (`uTurns: true` lifts it), circuit edges only
with `circuit: true`, edges with a flag in `avoid` (mask) never, except the start and target
edges. Default cost is seconds at the speed limit × a class weight (+4 % per rank, private
× 2, unpaved × 1.5, narrow × 1.25) plus a delay per control; `metric: 'distance'` is
metres only. Corner to corner of a 16 700-edge grid: about 10 ms.

```js
const r = world.roads.route({ x, z, heading }, { x: tx, z: tz });
const line = r && world.roads.routeLine(r);      // Float32Array x, z pairs for the map
```

## `world.paths` (PedGraph)

null until `await world.loadPaths()`. Arrays as in DATA_FORMAT 9; the shared methods of the
road graph (`pointAlong`, `heightAlong`, `edgesNear`, `nearestEdge`, `nodeNear`, `route`,
`routeLine`, …). `nearestEdge` filters: `maxDist`, `kindMask` (bit per `pathKind` id),
`heading` (only chooses `dir`). `route` weighs length by `pathKind.cost`; `avoid` is a mask
of `pathKind` ids. `heightAlong` is the profile or the bare terrain; use
**`walkHeightAlong(edge, s, offset = 0)`** for feet: it adds the `raise` of the surface underfoot.

## `world.places`

Arrays as in DATA_FORMAT 11.5. `zoneAt(x, z) → name | null`, `zoneIndexAt(x, z) → index | −1`,
`streetAt(x, z) → name | null` (nearest named street within 30 m, circuit excluded),
`anchor(id) → { id, kind, type, x, y, z, heading, zone } | null` (class names; allocates).

```js
const { x, z, heading } = world.anchor('spawn.default');
```

## Loaded after play starts

`loadPaths()`, `loadChart() → Chart`, `loadBackdrop() → Backdrop`, `hasFarChunk(cx, cz)`,
`loadFarChunk(cx, cz) → FarChunk` (empty when the chunk has no file; `RangeError` out of
bounds). Shapes as in DATA_FORMAT 12, 6, 10. Results are cached for good; failures can be retried.

## Geometry builders

Exported from `src/world/data/index.js`. Meshes are
`{ positions, normals, uvs: Float32Array, indices: Uint32Array, groups }`, world metres,
front faces outwards, `uvs` in metres. `groups.<name> = { start, count }` are consecutive
index ranges. Buffers may be empty: test `indices.length` before creating a collider.

- `buildKerbMesh(tileData, q, world)` — every kerb of quadrant q. Groups `top` (pavement,
  terrain + `kerbHeight`; u along the kerb, v across from 0 at the kerb), `face` (carriageway
  side), `back` (far side and open ends). Sections at most 4 m apart, down to 1 m where the
  terrain bends by more than 2 cm. Faces reach 4 cm below the terrain.
- `buildDeckMesh(tileData, i, world)` — deck record i. Groups `top`, `slab` (sides,
  underside), `ends`, `parapet` (0.2 m thick, inside the width). Ends: `cut` nothing;
  `abutment` a cap, and unless it is a pier a wall across the lower way with two wing walls.
  The wall stands where the graded bank has reached the lower ground, at most
  `deckAbutment + 2·gridStep` from the end, so it hides the slope the 5 m grid cannot avoid;
  `stairs` a straight flight (0.17 × 0.30 m) continuing outwards from the deck end;
  `free` a cap, with a railing if the kind has a parapet. Piles are not built.
- `buildMarkOutline(tileData, i, world, maxStep = 4)` — `Float32Array` of x, y, z triples on
  the road surface (add your own lift). `line`: open centre line, dashes and doubling are the
  renderer's; `band`: closed outline, counter-clockwise from above, first point not
  repeated; `symbol`: closed arrow outline (concave: triangulate it).

```js
const m = buildDeckMesh(tile.data, i, ctx.world);
RAPIER.ColliderDesc.trimesh(m.positions, m.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES);
```

Also exported: `decodePng(bytes, { inflate? }) → { width, height, channels, data }`,
`decodeTile`, `emptyTile`, `createRoadGraph`, `createPedGraph`, `RoadGraph`, `PedGraph`, `FORMAT`.

## Fixture world and validator

- `node tools/fixture/generate.mjs [dir]` writes the world of DATA_FORMAT 15 (default
  `tests/fixtures/world/`, committed). The content is in `tools/fixture/content.mjs`.
- `node tests/lib/validate-world.mjs <data root>` checks DATA_FORMAT 13; exit code 0/1.
  `validateWorld(root) → { ok, errors: [{ rule, file, message }], warnings, skipped, stats }`.
  It shares no code with the loader. At most 20 errors are listed per rule. On the fixture,
  four rules are skipped by name: tileSize multiples, 170 roundabout rings, the anchor list
  of GAME_DESIGN 9, and the position of `meet` anchors.
- `node tests/lib/world-browser-check.mjs` loads the fixture in Chromium and compares with Node.
- `node --test 'tests/unit/world.*.test.mjs'` runs the unit tests.

Readings taken where section 15 is ambiguous or contradicts another rule:

1. Signs at control records stand 0.6 m outside the carriageway on the driver's right, not
   "2.6 m right of the centreline" (that is inside the lane of every road wider than 4 m).
2. Sea cells of the backdrop inside the world rectangle hold −5.00 m (section 6), not `H`.
3. The retaining wall ends at `z = −350`; it touches the quadrant line and is not cut.
4. The world bounds (−400…600) are not multiples of `tileSize`; the validator skips that.
5. `meet.station` lies under the canopy of mass 9.
6. The annex of mass 1 uses the storey height of its kind, `villa`.
7. `source` is `{ overture: "none", dem: "none" }`.

## Known limits

- The validator cannot prove three rules of section 13 and does not claim them: that
  no name in `places.json` came from a shop or building, whether a `free` approach should be
  `yieldRight` (needs the crossing geometry), and that `yEdge` in `paths.json` lists exactly
  the edges on or leading up to a deck.
- A pavement wider than the inside radius of its kerb is collapsed to what fits.
- The stairs of a `foot` deck go outwards; the `steps` edges of `paths.json` in the fixture run
  under the deck instead, so pedestrians on them do not follow the built flight.
- The loader has run on the fixture and on synthetic records only; the real `data/` did not exist yet.
