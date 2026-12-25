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
  tileCacheSize: 24,                // optional; 24 is the default, those of the rings counted
  onWarning: (text) => {},          // optional: told when height.png needed the second decoder
});
```

Reads `manifest.json`, `terrain/height.png`, `roads.json`, `places.json`, nothing else.
`heightDecoder` is `'browser'`, or `'own'` when the browser could not inflate `height.png` or gave bytes that do not match the checksum
of the zlib stream; then `inflate.js` has done it (about 0.7 s instead of 0.4 in Node). If that fails too, or a height probe of the manifest
(`terrain.height.probes = [i, j, value, …]`, optional, not written by the pipeline yet) reads another value, `loadWorld` throws.
Throws on a format other than 1. The overview picture is not loaded here:
`ctx.assets.bitmap(world.manifest.terrain.overview.file)`.

In Node tests: `import { loadFromDisk, FIXTURE } from '../lib/node-world.mjs'`, then
`const world = await loadFromDisk()` (the fixture) or `loadFromDisk('data/')`.

| member | meaning |
|---|---|
| `manifest`, `classes`, `bounds {xMin,xMax,zMin,zMax}` | as in the manifest |
| `ids.<enum>.<name>` | id of a class; for flag enumerations the bit index (`1 << id`) |
| `tileSize, tilesX, tilesZ, gridW, gridH, gridStep` | numbers |
| `tileSet`, `farSet` | `Set` of the keys `'ix_iz'` and `'cx_cz'` that have a file. Read-only; `hasTile` and `hasFarChunk` ask the same |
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
  and returns it (null when the tile is not loaded, or EMPTY).
- `world.surfaceGrid(ix, iz)` — the `Uint8Array(tileSize²)`, cell (i, j) at
  `i + j·tileSize`, building it now if needed; null when the tile is not loaded, or EMPTY.
  An EMPTY tile never gets a grid: `surfaceAt` answers with `coverAt` there.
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
- Tile and chunk indices are integers. Strings (from splitting a key) and fractions throw
  `RangeError` in `hasTile`, `getTile`, `retainTile`, `releaseTile`, `surfaceGrid` and
  `surfaceGridJob`, and reject in `loadTile` and `loadFarChunk`.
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
| `isConnected(edge)` | the rest of the network can be reached from this edge and it from there. False for 46 of 1,079 km of the real world: one-way roads that leave it, courtyards, islands, and the circuit. First call about 12 ms |
| `flagMask(...names)` | bit mask of `edgeFlag` names |

**`nearestEdge`** returns `{ edge, s, dist, offset, x, z, dir, heading }`: the nearest point
of a centreline, `offset` signed (right of a→b), `heading` the direction of travel `dir`.
Reuse one `out` object per caller in per-tick code. Options: `maxDist` (m), `excludeFlags`,
`requireFlags` (masks), `classMask` (bit per `roadClass` id), `named: true`, `connected: true` (only edges with `isConnected`), `level`,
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
give an empty route. Null means that there is no route. A node or edge that does not exist (also 1.5 or −1), or a
`dir` other than 0, 1 and −1, throws `RangeError`; an end that is no id and no object, has no
position or holds NaN throws `TypeError`. Rules: one-way, turn
restrictions, no U-turn except at a dead end (`uTurns: true` lifts it); a turn sharper than 150° at a node that is no dead end, also
across a piece of road under 5 m, costs 120 s (1500 m with `metric: 'distance'`), so routes do not turn back between two carriageways; circuit edges only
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
  terrain bends by more than 2 cm. Faces reach 4 cm below the terrain. **Lowered kerbs**: across a marked
  crossing (4 m along the road) the kerb edge is 2.5 cm high, with slopes of 0.6 m on either side; the
  far edge stays at `kerbHeight`, so the pavement slopes to the road over its whole width. The places are
  those of `roads.crossings` with the flag `marked` and not of the zebra marks of the tile, because the kerb of a zebra may
  lie in the next tile: 2 812 of the map's 2 815 zebras are among them.
- `kerbDrop(world, x, z, beyond = 1.2)` — how far the kerb line is lowered at a point: 0…1. `standingRaise(world, x, z)` — metres above
  the ground for the foot of a post or sign on a raised surface: deep enough at a crossing not to hang over the slope. The true height of the
  pavement at a point is `physics.groundAt`.
- Not in the index, shared by `streets` and `physics`: `platforms.js` (`buildIsland`, `isPlatform`, `pavingUnder`, `railDistance`),
  `deckcolumns.js` (`columnsOf(world, decks, i)` → `{ x, z, foot, top, r }`), `masts.js` (`mastsOf(world)`, once per world; foot at most 1 m below the rails, never on a carriageway).
- `buildDeckMesh(tileData, i, world)` — deck record i. Groups `top`, `slab` (sides,
  underside), `ends`, `parapet` (0.2 m thick, inside the width; left out where it would stand in the carriageway of a street at the same height, as where a
  bridge forks: at 47 of the 130 road decks). Ends: `cut` nothing;
  `abutment` a cap, and unless it is a pier a wall across the lower way with two wing walls.
  The wall stands where the graded bank has reached the lower ground, at most
  `deckAbutment + 2·gridStep` from the end, so it hides the slope the 5 m grid cannot avoid.
  The search goes on past a `cut` end: along the next record of the same tile, or straight on
  over the terrain when that is in another tile. The wall always belongs to the record with the
  `abutment` end, so it can stand up to 15 m outside that record's quadrant;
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

- `mitres(points, closed)`, a public export of `src/world/data/meshbuilder.js` — `points` are x, z
  pairs, `closed` = the last repeats the first. Returns a `Float64Array` of mx, mz pairs: vertex i
  moved by `offset · (mx, mz)` lies on the line `offset` metres to the right, with mitred corners.
  At corners sharper than about 130° of turn the mitre is cut short. Physics builds barriers with it.

Also exported: `decodePng(bytes, { inflate?, fallback?, onFallback? }) → { width, height, channels, data }`,
`decodeTile`, `emptyTile`, `createRoadGraph`, `createPedGraph`, `RoadGraph`, `PedGraph`, `FORMAT`.

## Fixture world and validator

- `node tools/fixture/generate.mjs [dir]` writes the world of DATA_FORMAT 15 (default
  `tests/fixtures/world/`, committed). The content is in `tools/fixture/content.mjs`.
- `node tests/lib/validate-world.mjs <data root> [--all]` checks DATA_FORMAT 13; exit code 0/1.
  `validateWorld(root, { all?, gameDesign? }) → { ok, errors: [{ rule, file, message }], warnings,
  skipped, stats }`. It shares no code with the loader. At most 20 errors are listed per rule,
  every one with `--all`; `stats.errorCount` counts them all.
  - Rules of the real world — 170 roundabout rings, the anchor list of GAME_DESIGN 9, no `meet` anchor
    on a garden — run only when `manifest.name` is `costa-do-sol`. A partial world skips what it has
    nothing of: without road edges the ring count and the edges of road decks, without anchors the
    anchor list. `skipped` names every rule left out, with the reason.
  - `spawn`, `respawn` and `meet` anchors, in every world: not inside a solid building (a canopy is not
    solid), and 2 m of clear ground (rule `13.7 clear ground`; 0.1 m of it is allowed for rounding).
    Obstacles count when they reach into the 2 m above the anchor, so a deck and the street under it do
    not disturb each other. The pipeline's validator checks both rules as well.
  - Key order (rule `2.3 json`): every file, every section, every class entry. Unknown keys are ignored.
  - Width and depth of the world are multiples of `tileSize`; its bounds need not be.
  - A road deck cut inside its abutment metres: both pieces are exempt there from lying on the edge,
    and both have to lie on the terrain.
  - A `cut` end on the world border needs no matching piece; a junction signal at a ring node wins over
    `roundabout`.
- `node tests/lib/world-browser-check.mjs` loads the fixture in Chromium and compares with Node.
- `node --test 'tests/unit/world.*.test.mjs'` runs the unit tests. The test of the committed fixture
  compares the pixels of the PNG files and the bytes of the JSON files, because the deflate stream
  (and with it `manifest.build`) depends on the zlib of the Node version. Damaged copies are made
  under `tests/out/world/`. `world.fixture-places.test.mjs` checks that nothing solid stands on
  carriageways, within 0.6 m of a path edge, on a crossing or around anchors, and that control
  records, stop and give-way lines and crossings lie outside every junction.

Readings taken where section 15 is ambiguous or contradicts another rule:

1. The sign of a control record stands 0.6 m outside the carriageway of its approach on the driver's
   right, at the record's `s`; the generator would move it back along the approach (steps of 0.5 m) to the
   first place that is 0.6 m clear of every other carriageway and of every junction area: the asphalt disc
   of a node of degree 3 or more, the roundabout with radius 15. Control records and signal stop lines lie
   half the width of the widest road at the node plus 2 m before the node (rounded up to 0.1 m); the
   painted line runs from there towards the node.
2. Sea cells of the backdrop inside the world rectangle hold −5.00 m (section 6), not `H`.
3. The garden wall is a closed loop; the private slot of the villa is outside, south of it.
4. Kerb slots stand beside Rua do Cais, off the carriageway: every fixture street is exactly as wide
   as its lanes.
5. `meet.station` lies under the canopy of mass 9 (a canopy is not solid).
6. The annex of mass 1 uses the storey height of its kind, `villa`.
7. `source` is `{ overture: "none", dem: "none" }`.
8. Edge 12 (the bridge) paints no asphalt strip. Edges 11 and 13 do, up to the ends of edge 12.
9. The `steps` edges are the flights `buildDeckMesh` builds at the footbridge, from the deck end to the
   ground behind the last tread, rounded to 0.1 m.

## Known limits

- The validator cannot prove three rules of section 13 and does not claim them: that
  no name in `places.json` came from a shop or building, whether a `free` approach should be
  `yieldRight` (needs the crossing geometry), and that `yEdge` in `paths.json` lists exactly
  the edges on or leading up to a deck.
- A pavement wider than the inside radius of its kerb is collapsed to what fits.
- An abutment wall that lies past a cut is built with its own record: while only one of the two
  quadrants is at LOD0 it shows without the slab above it, or is missing under it.
- `surfaceAt` decides each 1 m cell by its centre, so a strip of up to 0.5 m along the edge of a pavement
  reads as the neighbouring class: the fixture's plane trees, 0.4 m from the kerb, get no `raise` and
  stand 12 cm deep in the pavement.
- In the fixture the footbridge clears the street by about 3 m only.

## Measuring what the world costs

All need a browser but `stream.virtual` and take a copy of the project with `PERF_ROOT=<dir>`, so that two versions can be compared on the same busy machine.

| script | tells |
|---|---|
| `tests/perf/world.cpu.mjs [--tier high]` | processor time of the main thread for the jobs of the five densest tiles, system by system |
| `tests/perf/world.profile.mjs [--system terrain]` | the functions in which that time goes |
| `tests/perf/world.calls.mjs [--list]` | draw calls by pass and object, buffers and textures sent, `preRender` of the world's systems, standing and turning at three places |
| `tests/perf/world.slices.mjs [--profile] [--garbage] [--check --rounds 3]` | every slice of the jobs on a drive through town and along the A5, by processor time: the long ones, the functions in them, the garbage by function; `--check` fails when a world system has long slices |
| `tests/perf/world.drive.mjs [--tier high]` | the real game at a quarter of the speed, driving and parked: script, garbage of the world systems, uploads, slices over 8 ms |
| `tests/perf/world.look.mjs --out <dir> [--against <dir>]` | pictures of the world alone at the places of `phoneperf.budget`, and the share of pixels in which two versions differ |
| `tests/perf/stream.cost.mjs` | the same jobs by the clock, with their longest slices |

### The numbers of 25 December

High, frozen copies of the same tree with the old and the new world files, one after the other on a busy machine.

| | before | after |
|---|---|---|
| drive through town, every slice by processor time (`world.slices`): heap left behind by the world's jobs | 3 262 MB | 1 437 MB |
| the same along the A5 | 2 544 MB | 1 299 MB |
| parked, garbage of the world's hooks a frame (`world.drive`, High / Low) | not measured alone | 8 / 5 kB |
| processor time of these jobs, town / A5 | 9.1 / 8.4 s | 5.7 / 5.6 s |
| slices of them over 2 ms, town; longest | 37 of 28 400; 9.0 ms | 20 of 66 800 (three rounds); 3.1 ms |
| the same along the A5 | 112 of 25 600; 34.3 ms | 27 of 69 800 (three rounds); 3.3 ms |
| parked in town, uploads of the world systems a frame | about 2 buffers and 3 index textures | none, but now and then one when the sway of the camera takes a piece in or out (0.06 a frame) |
| parked in town, draws of the main pass, all systems / world systems | 78 / 43 | 78 / 43 |
| objects three walks for matrices, world systems (whole game) | 5 (330) | 1 (326) |

Driving in town at a quarter of the speed the world's jobs and hooks still leave 170 to 430 kB a frame on High (550 before) and about 120 on Low (180 before): with 8 to 14 frames a second a frame holds much building work, and its share follows what waits in the queue.
By the clock, on a machine that keeps the thread waiting a fifth of its time, single slices of 8 to 25 ms still show there; by processor time none is over 3.3 ms at normal speed.

`hash32` for code under `src/world` comes from `src/world/data/hashes.js`: the same numbers as core's without a list per call. Indices are gathered in an `IndexList` (`src/world/data/indexlist.js`), a typed array that grows and is kept.
