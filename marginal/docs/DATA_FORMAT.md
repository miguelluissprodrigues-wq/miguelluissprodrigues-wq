# MARGINAL — world data format (format 1)

The exact encoding of every file under `data/`, and of the fixture world under
`tests/fixtures/world/`, which uses the same format with smaller numbers. The loader
(`src/world/data/`), the fixture generator and the pipeline's `assemble` stage all
implement this document. `docs/DESIGN.md` section 5 says what the data means; this
file says how it is written and what the loader hands to the game. Where this file
decides something DESIGN.md left open or said differently, the decision is marked
**[D n]** and collected in section 16.

Only the integrator edits this file. A change to anything here raises `format` (3.1).

Contents: 1 files · 2 conventions · 3 manifest and classes · 4 height.png ·
5 overview · 6 backdrop.png · 7 tiles · 8 roads.json · 9 paths.json · 10 far chunks ·
11 places.json · 12 chart.json · 13 validation · 14 determinism · 15 fixture world ·
16 decisions.

## 1. Files

| path (relative to the data root) | section | loaded | frame of its coordinates |
|---|---|---|---|
| `manifest.json` | 3 | boot | metres (world), degrees (projection) |
| `terrain/height.png` | 4 | boot | raster, node-registered, 5 m |
| `terrain/overview.webp` (name from the manifest) | 5 | after play starts | raster, cell-registered, 5 m |
| `terrain/backdrop.png` | 6 | after play starts | raster, cell-registered |
| `tiles/t_{ix}_{iz}.json` | 7 | streamed | tile-local decimetres |
| `roads.json` | 8 | boot | world decimetres |
| `paths.json` | 9 | after play starts | world decimetres |
| `far/f_{cx}_{cz}.json` | 10 | after play starts | chunk-local metres |
| `places.json` | 11 | boot | world decimetres |
| `chart.json` | 12 | after play starts | world decimetres |

The data root is `data/` in the game and `tests/fixtures/world/` in tests
(`loadWorld({ baseUrl })`). Tile and far-chunk file names are fixed by the format;
`{ix}`, `{iz}`, `{cx}`, `{cz}` are decimal integers without padding. A tile or chunk
without content has no file and is absent from `manifest.tiles` / `manifest.far`.
Nothing else may exist under the data root (13.1).

## 2. Conventions

### 2.1 Frames and units

World frame (DESIGN.md section 3): **+X east, +Y up, +Z south**, metres, sea level
`y = 0`. Every size comes from the manifest; no code may assume the constants of the
real world.

| frame | used by | unit | integer type | definition |
|---|---|---|---|---|
| world metres | manifest, all decoded data | m | — | `x`, `z` |
| world decimetres | `roads.json`, `paths.json`, `places.json`, `chart.json` | 0.1 m | Int32 | `X = q10(x)`, `Z = q10(z)` |
| tile-local decimetres | `tiles/*.json` | 0.1 m | Int16 | `lx = q10(x − x0)`, `lz = q10(z − z0)` with `x0 = xMin + tileSize·ix`, `z0 = zMin + tileSize·iz` (the tile's north-west corner); `+lx` east, `+lz` south |
| chunk-local metres | `far/*.json` | 1 m | Int16 | `mx = q1(x − xc0)`, `mz = q1(z − zc0)` with `xc0 = xMin + chunkTiles·tileSize·cx`, `zc0 = zMin + chunkTiles·tileSize·cz` |

`qk(v) = floor(v·k + 0.5)` (round half up) is the only rounding rule in the pipeline.
Decoding is exact: `x = x0 + lx/10`, and so on.

Other stored units:

- **Heights** are integer decimetres above sea level (Int16, may be negative), except
  in far chunks (integer metres) and in the two PNG rasters (4, 6).
- **Lengths along an edge** (`s`), widths, lateral offsets and barrier heights are
  integer decimetres.
- **Headings** are integer degrees 0–359, compass bearing clockwise from north
  (0 = north = −Z, 90 = east = +X), the same sense as `h` in DESIGN.md section 3.
- **Decoded** data (everything the loader exposes) is in metres, metres above sea
  level and radians, as `Float32Array` unless stated. A Float32 holds a world
  coordinate of ±7000 m to 0.5 mm.

Tile, quadrant and chunk of a world point (all from the manifest):

```
ix = clamp(floor((x − xMin)/tileSize), 0, tilesX − 1)      iz likewise with z
q  = (x ≥ x0 + tileSize/2 ? 1 : 0) + 2·(z ≥ z0 + tileSize/2 ? 1 : 0)
cx = floor(ix/chunkTiles)                                   cz = floor(iz/chunkTiles)
```

### 2.2 Rasters: node-registered and cell-registered

- **Node-registered** (`height.png`): pixel (i, j) is a sample AT the grid node
  `x = xMin + step·i`, `z = zMin + step·j`. The image is `(cells + 1)` pixels wide,
  so its outer pixels lie exactly on the world border.
- **Cell-registered** (`overview`, `backdrop.png`, and the runtime 1 m surface grid):
  pixel (i, j) COVERS the cell `[xMin + c·i, xMin + c·(i + 1)] × [zMin + c·j,
  zMin + c·(j + 1)]`; its sample point is the cell centre.

In every raster, column 0 is the west edge and **row 0 is the north edge** (minimum
z); rows run south. Pixels are stored in PNG order (row 0 first).

### 2.3 JSON rules

Every `.json` file is one JSON object, UTF-8 without BOM, with no whitespace outside
strings and no trailing newline. Keys appear exactly in the order this document lists
them. A loader ignores keys it does not know and fails on a missing one.

- Every file except the manifest starts with `"v": 1` (equal to `manifest.format`).
- **Bulk data is columns**: a section is an object whose values are flat arrays of
  integers, one array per field ("column"), all describing the same records in the
  same order. There are no per-record objects and no nested arrays. Why: `JSON.parse`
  creates a few large arrays instead of 100 000 small ones, each column converts to
  its typed array with one `TypedArray.from`, and key names cost bytes once per file.
- Numbers in columns are integers in minimal decimal form: no fraction, no exponent,
  no leading zero, no `-0`. Their magnitude is below 2³¹ except the `party` words
  (7.5), which are unsigned 32-bit.
- Strings occur only in `manifest.json`, in `roads.json` (`names`) and in
  `places.json` (`id`, `name` columns). Non-ASCII characters are written as UTF-8,
  not as `\u` escapes.
- Fractions occur only in `manifest.json` (projection constants, class parameters).

Column types are written `u8`, `u16`, `i16`, `u32`, `i32`: the JSON integer range a
column may hold, and the typed array the loader may use for it.

### 2.4 Rings (polygons)

A polygon record is one outer ring and zero or more holes. All rings of a section
share two columns:

- `n` — one entry per RING: its vertex count, **positive for an outer ring (which
  starts a new record), negative for a hole of the record in progress**. `|n| ≥ 3`.
  The record count is the number of positive entries.
- `xz` — vertex coordinates of all rings, concatenated in ring order, two integers
  per vertex. **Within each ring the first vertex is absolute and every following
  vertex is the difference to the vertex before it.** Length `2·Σ|n|`.

Rules:

- **Closure:** the last vertex is not a repeat of the first; the closing edge is
  implied. No two consecutive vertices are equal (no zero delta pair), including the
  last and the first.
- **Orientation:** an outer ring is **counter-clockwise when seen from above with
  north up** (looking down the −Y direction: east on the right, north at the top);
  a hole is clockwise. Because +Z points south this means, in data coordinates,

  ```
  A_xz = ½ · Σ (x_i · z_{i+1} − x_{i+1} · z_i)      A_xz < 0 for outer rings, > 0 for holes
  ```

  Consequences the runtime may rely on: a triangle whose corners follow the stored
  order of an outer ring faces +Y (a roof needs no index flip); for the edge from
  vertex k to vertex k+1 with direction `(dx, dz)` the outward horizontal normal is
  `(−dz, dx)`, to the right of the direction of travel.
- **Edge k** of a ring is the edge from its vertex k to its vertex `(k + 1) mod |n|`.
- **Start vertex:** a ring starts at its vertex with the smallest `z`, then the
  smallest `x` (canonical, 14).
- Rings are simple (no self-intersection); holes lie inside their outer ring and do
  not touch it or each other.

Why counts with a sign instead of an offset table or nested arrays: counts are the
smallest thing to store, a prefix sum is one loop, and the sign removes the second
"rings per record" column that 99.9 % of buildings would fill with `1`.

### 2.5 Polylines

A section of polylines has `n` (one entry per polyline: vertex count ≥ 2, always
positive) and `xz` (as for rings: first vertex of each polyline absolute, then
deltas). Polylines are open. A closed loop is stored as an open polyline whose last
vertex equals its first; that is the only case in which a vertex may repeat. A
polyline has a direction (first to last vertex); "left" and "right" of it are
`(dz, −dx)` and `(−dz, dx)` for a segment direction `(dx, dz)`.

A per-vertex scalar that accompanies a polyline (`y`) is a separate column encoded
the same way: per polyline the first value absolute, then deltas.

### 2.6 Points and sparse columns

Point sections store positions in one column `xz`: absolute pairs, no deltas.

A **sparse column** holds a value for a few records only: a flat array of pairs
`[index, value, index, value, …]`, indices strictly ascending. Records not listed
have the default stated for that column.

### 2.7 Quadrant order (tile sections)

Every tile section except `surf` stores its records **sorted by quadrant** and has a
column `q` with exactly four counts `[n0, n1, n2, n3]`: the records of quadrant q are
those at positions `Σ_{p<q} n_p … Σ_{p≤q} n_p − 1`. The loader exposes the prefix sum
as `qStart` (`Uint32Array(5)`), so a `quad:lod` handler touches only its own range.

- A point belongs to the quadrant of its position; a building to the quadrant of the
  centroid of its outer ring.
- Polylines (kerbs, barriers, decks, rail) and `line` marks (7.4) are **cut by the
  pipeline at the tile border and at the two quadrant lines**, so every record lies
  inside one quadrant (borders included). Both pieces of a cut share the identical cut
  vertex.
  A piece lying exactly on a quadrant line goes to the quadrant given by the formula
  of 2.1 applied to its midpoint. Pieces shorter than 0.3 m are dropped, and so is a
  line that is shorter than that without any cut. When the dropped piece is the end of
  a deck, its end state (7.10) passes to the neighbouring piece.
- Tile records that reach outside the world rectangle are cut off at its border (points
  and buildings outside it are dropped). A deck cut by the world border ends there
  with state `cut` and has no matching piece.

### 2.8 Heights: stored or derived

`world.heightAt(x, z)` is the terrain (DESIGN.md 6.3 R4). The data stores a height
only where the terrain is not the answer:

| what | height |
|---|---|
| terrain, sea bed | stored: `height.png` |
| surface polygons, kerbs, barriers, marks, trees, graph nodes | derived: `heightAt` at each vertex (the runtime drapes them) |
| raised pavement | derived: `heightAt + classes.surface[pavement].raise` (0.12 m) |
| building base | stored per record (`base`): the lowest terrain height under the footprint, chosen by the pipeline |
| building eave | stored as height above `base` |
| decks, rail | stored per vertex (`y`): top surface of the deck, rail formation level |
| road and path edges | derived, except edges that are on a deck for some of their length or have level ≠ 0: stored per vertex (`y`) |
| props, parking slots, anchors | derived, except records standing on a deck or floating: sparse `y` |
| far buildings | stored (`base`, `height`), integer metres |

The loader fills every decoded `y` array (override where present, else `heightAt`), so
consumers never branch.

### 2.9 Ids, indices and what a save may hold

| identifier | form | stable across pipeline runs | may be stored in a save |
|---|---|---|---|
| anchor id (`spawn.default`) | string | yes (content id) | **yes** |
| landmark id (`boca_do_inferno`) | string | yes (content id) | **yes** |
| world coordinates, headings | numbers | yes | **yes** |
| class NAME (`asphalt`, `lamp`) | string | yes within a format | yes, but saves should not need them |
| class id (the number) | integer | only within one build | no |
| tile index, quadrant, chunk | integers | follow the manifest | no |
| record index inside a tile section | integer | no | no |
| `mass` (building mass id) | integer, unique in the world | no | no |
| road/path node id, edge id, directed edge id | integer | no | no |
| name index, signal, crossing, bus-stop, control index | integer | no | no |
| zone, landmark, facility, anchor INDEX | integer | no | no |
| `manifest.build` | string | changes with any byte of data | diagnostics only |

Cross-file references (a tile mark naming a road edge, a building naming a landmark)
are indices and are valid only between files of the same `manifest.build`. Game code
resolves them to ids, names or coordinates before keeping them longer than the tile.

### 2.10 Edge references, directed edges, the lane model

Everything that sits on a road refers to it as **(edge id, s)**:

- `edge id` is the index of the edge in `roads.json` (0-based).
- `s` is the planar arc length from the edge's node `a` along its stored polyline, in
  metres; on disk it is integer decimetres. The length of an edge is
  `Σ hypot(Δx, Δz)` over its decoded vertices (heights are ignored), computed in
  double precision; `0 ≤ s ≤ length`.
- A **lateral offset** `o` is measured from the centreline, positive to the RIGHT of
  the a→b direction: `P(s, o) = C(s) + o·R(s)`, `C` = the point at arc length s,
  `R = (−dz, dx)/|d|` for the segment containing s.
- A **directed edge** is `de = 2·edge + dir`, `dir = 0` for travel a→b (arriving at
  b) and `dir = 1` for travel b→a (arriving at a).

Lane model, shared by the pipeline (marks) and the AI. For an edge of width `W`,
`lanesF` lanes a→b and `lanesB` lanes b→a, `lw = W/(lanesF + lanesB)`:

```
divider offset      od = (lanesB − lanesF)·lw/2          (−W/2 for a one-way edge)
a→b lane k centre   o = od + (k + 0.5)·lw                k = 0 next to the divider
b→a lane k centre   o = od − (k + 0.5)·lw
```

Traffic keeps right: a→b lanes lie to the right of the divider. An edge with flag
`narrow` has `lanesF = lanesB = 1` by convention and is one shared lane on the
centreline.

### 2.11 Decode helpers used by the pseudo-code below

```js
const prefix = (counts) => { const p = new Uint32Array(counts.length + 1);
  for (let i = 0; i < counts.length; i++) p[i + 1] = p[i] + counts[i]; return p; };

const scaled = (col, k) => { const a = new Float32Array(col.length);
  for (let i = 0; i < col.length; i++) a[i] = col[i] * k; return a; };

const sparse = (pairs, n, fill, T, k = 1) => { const a = new T(n).fill(fill);
  for (let i = 0; i < pairs.length; i += 2) a[pairs[i]] = pairs[i + 1] * k; return a; };

function decodePoints(xz, ox, oz, k) {          // absolute pairs → metres
  const a = new Float32Array(xz.length);
  for (let i = 0; i < xz.length; i += 2) { a[i] = ox + xz[i] * k; a[i + 1] = oz + xz[i + 1] * k; }
  return a;
}

function decodeLines(n, xz, ox, oz, k) {        // polylines → { count, vertStart, xz }
  const vertStart = prefix(n), out = new Float32Array(xz.length);
  for (let p = 0, v = 0; p < n.length; p++) {
    let x = 0, z = 0;
    for (let i = 0; i < n[p]; i++, v++) {
      x = i ? x + xz[2 * v] : xz[2 * v]; z = i ? z + xz[2 * v + 1] : xz[2 * v + 1];
      out[2 * v] = ox + x * k; out[2 * v + 1] = oz + z * k;
    }
  }
  return { count: n.length, vertStart, xz: out };
}

function decodeRuns(n, col, k) {                // per-polyline delta-coded scalar (y)
  const out = new Float32Array(col.length);
  for (let p = 0, v = 0; p < n.length; p++)
    for (let i = 0, y = 0; i < n[p]; i++, v++) { y = i ? y + col[v] : col[v]; out[v] = y * k; }
  return out;
}

function decodeRings(n, xz, ox, oz, k) {        // polygons → { count, ringStart, vertStart, xz }
  let count = 0; for (const c of n) if (c > 0) count++;
  const ringStart = new Uint32Array(count + 1), vertStart = new Uint32Array(n.length + 1);
  const out = new Float32Array(xz.length);
  for (let r = 0, v = 0, rec = 0; r < n.length; r++) {
    if (n[r] > 0) ringStart[rec++] = r;
    let x = 0, z = 0;
    for (let i = 0, m = Math.abs(n[r]); i < m; i++, v++) {
      x = i ? x + xz[2 * v] : xz[2 * v]; z = i ? z + xz[2 * v + 1] : xz[2 * v + 1];
      out[2 * v] = ox + x * k; out[2 * v + 1] = oz + z * k;
    }
    vertStart[r + 1] = v;
  }
  ringStart[count] = n.length;
  return { count, ringStart, vertStart, xz: out };
}

const groundY = (world, xz, pairs) => {         // heights of points: terrain unless overridden
  const y = new Float32Array(xz.length / 2);
  for (let i = 0; i < y.length; i++) y[i] = world.heightAt(xz[2 * i], xz[2 * i + 1]);
  for (let i = 0; i < pairs.length; i += 2) y[pairs[i]] = pairs[i + 1] * 0.1;
  return y;
};
```

Decoded geometry shapes, used throughout:

- **Rings:** record i owns rings `ringStart[i] … ringStart[i+1] − 1`, the first is the
  outer ring and the rest are holes; ring r owns vertices `vertStart[r] …
  vertStart[r+1] − 1`; vertex v is `(xz[2v], xz[2v+1])` in world metres.
- **Lines:** polyline i owns vertices `vertStart[i] … vertStart[i+1] − 1`.
- **Points:** point i is `(xz[2i], y[i], xz[2i+1])`.

All decoded arrays are shared and read-only.

## 3. `manifest.json`

### 3.1 Fields

Keys in this order. Metres and degrees; this is the one file with fractions and
string-keyed objects (it is small).

| key | type | meaning |
|---|---|---|
| `format` | integer | version of this document: `1`. The loader refuses any other value. |
| `name` | string | `"costa-do-sol"` for the real world, `"fixture"` for the fixture; any other name is a test world. The rules of section 13 marked "real world" apply only to `costa-do-sol` |
| `build` | string | 16 lower-case hex digits identifying the content (14) |
| `attribution` | string | the map-data credit of DESIGN.md section 0, verbatim |
| `source` | object | `{ "overture": "2026-12-16.0", "dem": "terrarium-z14" }`; informative (the fixture writes `"none"` for both) |
| `projection` | object | `{ lat0, lon0, kx, kz }`: `x = (lon − lon0)·kx`, `z = −(lat − lat0)·kz` |
| `world` | object | `{ xMin, xMax, zMin, zMax }` in metres. The width `xMax − xMin` and the depth `zMax − zMin` are multiples of `tileSize`; the bounds themselves need not be (the fixture lies at −400…600) |
| `tileSize` | integer | 500. A quadrant is `tileSize/2`. |
| `tilesX`, `tilesZ` | integers | `(xMax − xMin)/tileSize`, `(zMax − zMin)/tileSize` |
| `chunkTiles` | integer | tiles per chunk side: 5 |
| `chunksX`, `chunksZ` | integers | `ceil(tilesX/chunkTiles)`, `ceil(tilesZ/chunkTiles)` |
| `grid` | object | `{ step, w, h, scale, offset }`: height grid of `w × h` NODES, `w = (xMax − xMin)/step + 1`; `height = v·scale + offset` |
| `terrain` | object | `{ height: { file }, overview: { file, w, h }, backdrop: { file, w, h, xMin, zMin, size } }` (4–6) |
| `constants` | object | numbers the data was built with (below) |
| `tiles` | integer array | flat pairs `[ix, iz, …]` of the tiles that have a file, sorted by `iz` then `ix` |
| `far` | integer array | flat pairs `[cx, cz, …]` of the far chunks that have a file, sorted by `cz` then `cx` |
| `counts` | object | world totals (below) |
| `max` | object | capacities for batched and instanced meshes (below) |
| `classes` | object | every enumeration (3.2) |

`constants`:

| key | value | meaning |
|---|---|---|
| `surfMargin` | 8 | metres of margin kept around a tile when clipping `surf` |
| `kerbHeight` | 0.12 | metres; equals `classes.surface[pavement].raise` |
| `deckAbutment` | 5 | metres a deck polyline extends into each abutment |
| `pierHeight` | 1.2 | metres above sea level of every `pier` deck |
| `zonePointRadius` | 800 | metres, for `world.zoneAt` (11.1) |
| `farMinArea` | 20 | m²; smaller masses are not in the far chunks |
| `railGauge` | 1.668 | metres (Iberian gauge) |

`counts` (integers; world totals after cutting): `tiles, farChunks, masses, surf, kerbs,
marks, bld, trees, props, barriers, parking, decks, rail, farBuildings, roadNodes,
roadEdges, pathNodes, pathEdges, zones, landmarks, facilities, anchors`.

`max` (integers):

```
"max": {
  "tile":  { "surf", "surfRings", "surfVerts", "kerbs", "kerbVerts", "marks", "bld", "bldRings",
             "bldVerts", "trees", "props", "barriers", "barrierVerts", "parking", "decks",
             "deckVerts", "rail", "railVerts" },          largest value found in any one tile
  "quad":  { the same keys without the three surf keys },   largest value in any one quadrant
  "quadProps": [ … ],     per propType id: largest count of that type in any one quadrant
  "quadTrees": [ … ],     per treeSpecies id: likewise
  "chunk": { "far", "farVerts" }                            largest value in any one far chunk
}
```

The real world's manifest (abbreviated):

```json
{"format":1,"name":"costa-do-sol","build":"9f2c41d07a3be518",
 "attribution":"Map data © OpenStreetMap contributors (ODbL), via Overture Maps Foundation. Elevation: Mapzen Terrain Tiles on AWS (EU-DEM, SRTM, GMTED, ETOPO1).",
 "source":{"overture":"2026-12-16.0","dem":"terrarium-z14"},
 "projection":{"lat0":38.7,"lon0":-9.42,"kx":86991,"kz":111010},
 "world":{"xMin":-6500,"xMax":6000,"zMin":-7000,"zMax":2500},
 "tileSize":500,"tilesX":25,"tilesZ":19,"chunkTiles":5,"chunksX":5,"chunksZ":4,
 "grid":{"step":5,"w":2501,"h":1901,"scale":0.02,"offset":-100},
 "terrain":{"height":{"file":"terrain/height.png"},
            "overview":{"file":"terrain/overview.webp","w":2500,"h":1900},
            "backdrop":{"file":"terrain/backdrop.png","w":1024,"h":1024,"xMin":-40000,"zMin":-40000,"size":80000}},
 "constants":{"surfMargin":8,"kerbHeight":0.12,"deckAbutment":5,"pierHeight":1.2,"zonePointRadius":800,"farMinArea":20,"railGauge":1.668},
 "tiles":[3,0,4,0,…],"far":[0,0,1,0,…],
 "counts":{"tiles":360,…},"max":{…},"classes":{…}}
```

Decode:

```js
async function loadManifest(fetchJson, baseUrl) {
  const m = await fetchJson(baseUrl + 'manifest.json');
  if (m.format !== 1) throw new Error('data format ' + m.format + ' not supported');
  const world = { manifest: m, classes: m.classes, bounds: m.world, tileSize: m.tileSize,
                  tilesX: m.tilesX, tilesZ: m.tilesZ, gridW: m.grid.w, gridH: m.grid.h,
                  gridStep: m.grid.step, ids: {} };
  for (const [enumName, entries] of Object.entries(m.classes)) {
    world.ids[enumName] = {};
    entries.forEach((e, i) => {
      if (e.id !== i) throw new Error(enumName + ': id must equal its index');
      world.ids[enumName][e.name] = i;
    });
  }
  world.tileSet = new Set();                            // "ix_iz" of tiles with a file
  for (let i = 0; i < m.tiles.length; i += 2) world.tileSet.add(m.tiles[i] + '_' + m.tiles[i + 1]);
  world.farSet = new Set();
  for (let i = 0; i < m.far.length; i += 2) world.farSet.add(m.far[i] + '_' + m.far[i + 1]);
  return world;
}
```

`world.classes.<enum>[id]` is the entry; `world.ids.<enum>.<name>` is the id
**[D 14]**. Game code writes `world.ids.surface.asphalt`, never `10`.

### 3.2 `classes`

`classes` is an object of arrays. In every array the entry at index i has `"id": i`
and a unique `"name"` (lower camel case, ASCII). Ids and names below are part of the
format. Parameter VALUES are data: the integrator may tune them in the pipeline's
class table (`tools/pipeline/overrides/classes.json` **[D 19]**, copied verbatim into every manifest, the
fixture's included) without a format change. Lengths are metres, speeds km/h,
colours `"#RRGGBB"` sRGB.

Keys of `classes`, in this order: `surface, buildingKind, roofType, palette, style,
treeSpecies, propType, barrierType, markType, deckKind, deckEnd, parkingKind,
roadClass, control, signalKind, pathKind, zoneKind, landmarkKind, facilityKind,
anchorKind, meetType, edgeFlag, nodeFlag, bldFlag, crossingFlag, busStopFlag`.

The columns of each table below are the keys of an entry, in that order. Worked
example, `classes.surface[10]`:

```json
{"id":10,"name":"asphalt","hard":true,"family":"road","layer":10,"mu":1,"muWet":0.72,"roll":0.013,"raise":0,"color":"#55575A"}
```

→ `world.ids.surface.asphalt === 10`; a hard-edged carriageway class painted late
(layer 10), tyre friction 1.0 dry and 0.72 fully wet, rolling resistance 0.013, flush
with the terrain.

**`surface`** (26 entries; ids fixed by DESIGN.md 5.3). `hard`: needs a crisp edge.
`family`: coverage channel of DESIGN.md 6.4 (`road` R, `hardscape` G, `water` B,
`sand` A, `natural` none). `layer`: painter's rank, lower is painted first (7.2).
`mu`, `muWet`: tyre friction coefficient dry and at wetness 1. `roll`: rolling
resistance coefficient. `raise`: height of the walking and wheel surface above
`heightAt`. `color`: flat colour for the overview, the maps and `debugworld`.

| id | name | hard | family | layer | mu | muWet | roll | raise | color |
|---|---|---|---|---|---|---|---|---|---|
| 0 | ground | false | natural | 0 | 0.70 | 0.50 | 0.030 | 0 | #B9A77C |
| 1 | sea | false | natural | 0 | 0.30 | 0.30 | 0.200 | 0 | #2F6F8F |
| 2 | sand | false | sand | 1 | 0.45 | 0.45 | 0.150 | 0 | #E3D3A1 |
| 3 | rock | false | sand | 0 | 0.75 | 0.55 | 0.030 | 0 | #8E8676 |
| 4 | lawn | false | natural | 0 | 0.55 | 0.35 | 0.060 | 0 | #7FA35A |
| 5 | meadow | false | natural | 0 | 0.55 | 0.38 | 0.070 | 0 | #B5B06A |
| 6 | scrub | false | natural | 0 | 0.50 | 0.38 | 0.100 | 0 | #7C8B55 |
| 7 | forest | false | natural | 0 | 0.55 | 0.40 | 0.080 | 0 | #4F6B3C |
| 8 | farmland | false | natural | 0 | 0.50 | 0.33 | 0.100 | 0 | #C2B36B |
| 9 | dirt | false | natural | 3 | 0.65 | 0.42 | 0.035 | 0 | #A58B62 |
| 10 | asphalt | true | road | 10 | 1.00 | 0.72 | 0.013 | 0 | #55575A |
| 11 | pavement | true | hardscape | 9 | 0.85 | 0.55 | 0.018 | 0.12 | #CFCBC0 |
| 12 | plaza | true | hardscape | 7 | 0.85 | 0.55 | 0.018 | 0 | #DAD6CC |
| 13 | concrete | true | hardscape | 6 | 0.95 | 0.70 | 0.014 | 0 | #A9A7A0 |
| 14 | ballast | true | hardscape | 6 | 0.60 | 0.50 | 0.120 | 0 | #7A736A |
| 15 | garden | false | natural | 2 | 0.55 | 0.36 | 0.060 | 0 | #8DAA68 |
| 16 | golf | false | natural | 2 | 0.50 | 0.32 | 0.050 | 0 | #6FA85A |
| 17 | pitch | true | hardscape | 4 | 0.80 | 0.55 | 0.020 | 0 | #4F8F6A |
| 18 | water | false | water | 5 | 0.30 | 0.30 | 0.200 | 0 | #4F87A0 |
| 19 | dune | false | sand | 1 | 0.40 | 0.40 | 0.200 | 0 | #D9C68F |
| 20 | parking | true | road | 8 | 0.98 | 0.70 | 0.014 | 0 | #606266 |
| 21 | track | true | road | 11 | 1.15 | 0.80 | 0.012 | 0 | #3F4043 |
| 22 | bare | false | natural | 0 | 0.62 | 0.40 | 0.040 | 0 | #B8A690 |
| 23 | pool | true | water | 5 | 0.30 | 0.30 | 0.200 | 0 | #5FC3D6 |
| 24 | gravel | false | hardscape | 3 | 0.60 | 0.45 | 0.040 | 0 | #BDB09A |
| 25 | cobble | true | road | 10 | 0.80 | 0.50 | 0.022 | 0 | #7F7A72 |

**`buildingKind`**. `floorH`, `groundH`: storey heights the pipeline used for `height`
(upper floors, ground floor). `solid`: physics builds a prism. `windows`: façade gets
openings. `roof`: default roofType name.

| id | name | floorH | groundH | solid | windows | roof |
|---|---|---|---|---|---|---|
| 0 | house | 2.9 | 3.0 | true | true | hip |
| 1 | villa | 3.0 | 3.2 | true | true | hip |
| 2 | terrace | 2.9 | 3.0 | true | true | gable |
| 3 | townhouse | 3.1 | 3.4 | true | true | hip |
| 4 | apartments | 2.9 | 3.4 | true | true | parapet |
| 5 | commercial | 3.4 | 4.2 | true | true | parapet |
| 6 | hotel | 3.1 | 4.5 | true | true | parapet |
| 7 | industrial | 4.5 | 6.0 | true | false | shed |
| 8 | civic | 3.6 | 4.2 | true | true | hip |
| 9 | church | 6.0 | 8.0 | true | false | gable |
| 10 | station | 4.0 | 5.0 | true | true | hip |
| 11 | farm | 3.0 | 3.2 | true | true | gable |
| 12 | annex | 2.6 | 2.6 | true | false | flat |
| 13 | canopy | 0 | 0 | false | false | flat |
| 14 | grandstand | 4.0 | 5.0 | true | false | shed |
| 15 | kiosk | 2.8 | 2.8 | true | true | flat |

**`roofType`**. `pitch` in degrees, `overhang` and `parapet` in metres. The ridge
direction is not stored: the runtime takes the long axis of the footprint's
minimum-area rectangle.

| id | name | pitch | overhang | parapet |
|---|---|---|---|---|
| 0 | flat | 0 | 0 | 0 |
| 1 | parapet | 0 | 0 | 0.9 |
| 2 | hip | 22 | 0.4 | 0 |
| 3 | gable | 22 | 0.3 | 0 |
| 4 | shed | 10 | 0.2 | 0 |
| 5 | pyramid | 30 | 0.3 | 0 |
| 6 | sawtooth | 20 | 0 | 0 |

**`palette`** (wall, trim and roof colour of a mass; far buildings use the same ids).

| id | name | wall | trim | roof |
|---|---|---|---|---|
| 0 | white | #F4F1E8 | #D9D2C0 | #B5553A |
| 1 | cream | #EFE3C2 | #FFFFFF | #B5553A |
| 2 | yellow | #EBCB7A | #FFFFFF | #A84E33 |
| 3 | pink | #E2A9A0 | #FFFFFF | #A84E33 |
| 4 | ochre | #D2A04C | #F4F1E8 | #9C4A30 |
| 5 | skyBlue | #A9C7DD | #FFFFFF | #B5553A |
| 6 | salmon | #E6B48F | #F4F1E8 | #A84E33 |
| 7 | terracotta | #C9765A | #F4F1E8 | #8F4630 |
| 8 | stone | #BDB8AC | #8E897D | #6E6A64 |
| 9 | concrete | #C8C6C0 | #9A9892 | #8B8D8F |
| 10 | glass | #7FA3B5 | #DDE5E8 | #9AA0A4 |
| 11 | metal | #C9CDD0 | #8A9096 | #7E8A93 |
| 12 | azulejo | #DCE6F0 | #1F4E8C | #B5553A |
| 13 | sage | #B9CDB0 | #FFFFFF | #B5553A |

**`style`** (façade style). `bay`: window spacing in metres. `glazing`: fraction of
the wall that is glass.

| id | name | bay | glazing | balconies | shutters | cornice |
|---|---|---|---|---|---|---|
| 0 | plain | 3.0 | 0.18 | false | false | false |
| 1 | traditional | 2.6 | 0.22 | false | true | true |
| 2 | azulejo | 2.4 | 0.22 | true | false | true |
| 3 | villa | 3.4 | 0.25 | true | true | true |
| 4 | balconies | 3.2 | 0.35 | true | false | false |
| 5 | modern | 3.6 | 0.45 | true | false | false |
| 6 | glass | 1.5 | 0.85 | false | false | false |
| 7 | industrial | 6.0 | 0.05 | false | false | false |
| 8 | stone | 5.0 | 0.06 | false | false | true |
| 9 | blank | 0 | 0 | false | false | false |

**`treeSpecies`**. Values at scale 1: `trunkR` trunk radius (the physics cylinder),
`height`, `crownR`. `form`: `umbrella | conifer | palm | round | spread | column |
shrub`. `solid`: has a collider.

| id | name | trunkR | height | crownR | form | evergreen | solid |
|---|---|---|---|---|---|---|---|
| 0 | umbrellaPine | 0.30 | 14 | 5.5 | umbrella | true | true |
| 1 | maritimePine | 0.22 | 16 | 3.5 | conifer | true | true |
| 2 | datePalm | 0.40 | 11 | 3.2 | palm | true | true |
| 3 | fanPalm | 0.22 | 15 | 1.8 | palm | true | true |
| 4 | plane | 0.30 | 15 | 5.0 | round | false | true |
| 5 | jacaranda | 0.20 | 9 | 4.0 | spread | false | true |
| 6 | olive | 0.25 | 5 | 2.8 | round | true | true |
| 7 | cypress | 0.18 | 12 | 1.0 | column | true | true |
| 8 | eucalyptus | 0.30 | 20 | 4.0 | round | true | true |
| 9 | oak | 0.30 | 9 | 4.5 | round | true | true |
| 10 | citrus | 0.10 | 3.5 | 1.6 | round | true | true |
| 11 | araucaria | 0.30 | 20 | 3.0 | conifer | true | true |
| 12 | tamarisk | 0.15 | 5 | 2.5 | spread | false | true |
| 13 | bougainvillea | 0 | 2.5 | 1.8 | shrub | true | false |

**`propType`**. `solid`: physics builds a fixed collider (group STATIC). `shape`:
`cylinder | capsule | box | none`. For `cylinder` and `capsule`: radius `r`, total
height `h`, axis vertical, base on the ground at the prop position. For `box`:
half-extents `hx` (right), `hy` (up), `hz` (forward) in the prop's local frame, centre
at height `hy`. `night`: emits light at night. `ref`: what the sparse `ref` column
means for this type (`none | signal | anchor`, 7.7). Unused dimensions are 0.

| id | name | solid | shape | r | h | hx | hy | hz | night | ref |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | lamp | true | cylinder | 0.09 | 8.0 | 0 | 0 | 0 | true | none |
| 1 | lampDouble | true | cylinder | 0.12 | 10.0 | 0 | 0 | 0 | true | none |
| 2 | signal | true | cylinder | 0.10 | 3.6 | 0 | 0 | 0 | true | signal |
| 3 | signalPed | true | cylinder | 0.07 | 2.6 | 0 | 0 | 0 | true | signal |
| 4 | signStop | true | cylinder | 0.04 | 2.4 | 0 | 0 | 0 | false | none |
| 5 | signGiveWay | true | cylinder | 0.04 | 2.4 | 0 | 0 | 0 | false | none |
| 6 | signCrossing | true | cylinder | 0.04 | 2.6 | 0 | 0 | 0 | false | none |
| 7 | busStopPole | true | cylinder | 0.04 | 2.6 | 0 | 0 | 0 | false | none |
| 8 | busShelter | true | box | 0 | 0 | 2.0 | 1.25 | 0.7 | true | none |
| 9 | powerPole | true | cylinder | 0.14 | 9.0 | 0 | 0 | 0 | false | none |
| 10 | recycling | true | box | 0 | 0 | 1.8 | 0.9 | 0.7 | false | none |
| 11 | hydrant | true | cylinder | 0.12 | 0.8 | 0 | 0 | 0 | false | none |
| 12 | viewpoint | true | box | 0 | 0 | 1.5 | 0.55 | 0.1 | false | none |
| 13 | bin | true | cylinder | 0.22 | 0.9 | 0 | 0 | 0 | false | none |
| 14 | bench | true | box | 0 | 0 | 0.9 | 0.4 | 0.3 | false | none |
| 15 | bollard | true | cylinder | 0.08 | 0.9 | 0 | 0 | 0 | false | none |
| 16 | table | true | cylinder | 0.6 | 0.75 | 0 | 0 | 0 | false | anchor |
| 17 | boat | false | none | 0 | 0 | 0 | 0 | 0 | false | none |
| 18 | venueBoat | true | box | 0 | 0 | 2.0 | 1.0 | 6.0 | true | anchor |

**`barrierType`**. `height`: default the pipeline uses when nothing is mapped (the
stored height is always explicit). `thickness`: collider and mesh thickness. `solid`:
physics builds a collider (one closed prism per polyline, DESIGN.md 6.3 R5). `opaque`:
blocks sight.

| id | name | height | thickness | solid | opaque |
|---|---|---|---|---|---|
| 0 | wall | 2.0 | 0.30 | true | true |
| 1 | retainingWall | 2.5 | 0.50 | true | true |
| 2 | fence | 1.6 | 0.20 | true | false |
| 3 | hedge | 1.4 | 0.80 | true | true |
| 4 | guardRail | 0.8 | 0.25 | true | false |
| 5 | gardenWall | 1.5 | 0.25 | true | true |

**`markType`**. `shape` decides how a mark record is read (7.4): `line | band |
symbol`. `width`: painted line width (for `symbol`: the symbol's length along the
road). `dash`, `gap`: metres, 0 = solid. `double`: two parallel lines `width` apart.

| id | name | shape | width | dash | gap | double | color |
|---|---|---|---|---|---|---|---|
| 0 | centreDashed | line | 0.12 | 3 | 5 | false | #F2F2EC |
| 1 | centreSolid | line | 0.12 | 0 | 0 | false | #F2F2EC |
| 2 | doubleSolid | line | 0.12 | 0 | 0 | true | #F2F2EC |
| 3 | edgeLine | line | 0.15 | 0 | 0 | false | #F2F2EC |
| 4 | laneDashed | line | 0.12 | 3 | 9 | false | #F2F2EC |
| 5 | stopLine | band | 0 | 0 | 0 | false | #F2F2EC |
| 6 | giveWayLine | band | 0 | 0 | 0 | false | #F2F2EC |
| 7 | zebra | band | 0 | 0.5 | 0.5 | false | #F2F2EC |
| 8 | busBox | band | 0 | 0 | 0 | false | #E8C547 |
| 9 | arrowStraight | symbol | 5.0 | 0 | 0 | false | #F2F2EC |
| 10 | arrowLeft | symbol | 5.0 | 0 | 0 | false | #F2F2EC |
| 11 | arrowRight | symbol | 5.0 | 0 | 0 | false | #F2F2EC |
| 12 | arrowStraightLeft | symbol | 5.0 | 0 | 0 | false | #F2F2EC |
| 13 | arrowStraightRight | symbol | 5.0 | 0 | 0 | false | #F2F2EC |

**`deckKind`**. `thickness`: slab depth below the stored top surface. `parapet`:
height of the edge barrier (0 = none). `surface`: the surface class NAME whose grip
applies on the deck (`world.surfaceAt` reports what lies underneath, 7.10).

| id | name | thickness | parapet | surface |
|---|---|---|---|---|
| 0 | road | 0.9 | 0.9 | asphalt |
| 1 | rail | 1.0 | 0.5 | ballast |
| 2 | foot | 0.35 | 1.1 | concrete |
| 3 | pier | 0.25 | 0 | concrete |

**`deckEnd`** (state of one end of a deck record): 0 `cut` (the deck continues in
another record; build nothing), 1 `abutment` (the polyline already runs
`deckAbutment` metres into the terrain; the runtime builds the abutment wall),
2 `stairs` (elevated end of a foot deck; the runtime builds a straight flight of
stairs that continues the deck axis outwards and down to the terrain, 7.10), 3 `free`
(open end: end cap and railing; pier heads).

**`parkingKind`**. `length`, `width`: the bay. `marked`: the runtime paints bay lines
around the slot (parking-bay markings are not mark records **[D 9]**). `fill`: default
share of slots holding a parked car.

| id | name | length | width | marked | fill |
|---|---|---|---|---|---|
| 0 | kerb | 5.5 | 2.0 | false | 0.6 |
| 1 | bay | 5.0 | 2.4 | true | 0.5 |
| 2 | taxi | 5.5 | 2.2 | true | 0.5 |
| 3 | private | 5.0 | 2.4 | false | 0.7 |
| 4 | moto | 2.2 | 1.0 | true | 0.4 |

**`roadClass`**. `rank`: priority, lower wins ("the lower road class yields" = the
higher rank number yields). `width`, `lanes`: two-way carriageway width and lanes per
direction; `widthOneWay`, `lanesOneWay`: for one-way edges (the table of DESIGN.md
5.6). `speed`: default limit, 0 = none. `traffic`: relative density of ambient
traffic. `gradeMax`: maximum grade the profile solver allowed.

| id | name | rank | width | lanes | widthOneWay | lanesOneWay | speed | traffic | gradeMax |
|---|---|---|---|---|---|---|---|---|---|
| 0 | motorway | 0 | 9.5 | 2 | 9.5 | 2 | 120 | 1.0 | 0.04 |
| 1 | motorwayLink | 1 | 5.0 | 1 | 5.0 | 1 | 60 | 0.6 | 0.10 |
| 2 | primary | 2 | 7.0 | 1 | 6.5 | 2 | 50 | 1.0 | 0.06 |
| 3 | secondary | 3 | 7.0 | 1 | 6.5 | 2 | 50 | 0.8 | 0.10 |
| 4 | tertiary | 4 | 6.5 | 1 | 4.5 | 1 | 50 | 0.6 | 0.10 |
| 5 | unclassified | 5 | 5.5 | 1 | 4.0 | 1 | 50 | 0.3 | 0.10 |
| 6 | residential | 6 | 6.0 | 1 | 4.0 | 1 | 40 | 0.3 | 0.10 |
| 7 | livingStreet | 7 | 4.5 | 1 | 4.5 | 1 | 20 | 0.1 | 0.10 |
| 8 | service | 8 | 4.0 | 1 | 4.0 | 1 | 20 | 0.05 | 0.10 |
| 9 | driveway | 9 | 3.0 | 1 | 3.0 | 1 | 20 | 0 | 0.10 |
| 10 | parkingAisle | 9 | 5.0 | 1 | 5.0 | 1 | 20 | 0.05 | 0.10 |
| 11 | alley | 9 | 3.5 | 1 | 3.5 | 1 | 20 | 0.02 | 0.10 |
| 12 | circuit | 10 | 12.0 | 1 | 12.0 | 2 | 0 | 0 | 0.10 |

**`control`** (what a driver meets at the end of a directed edge, 8.2): 0 `free`
(has priority), 1 `yieldRight` (junction of equal rank: give way to traffic from the
right), 2 `giveWay`, 3 `stop`, 4 `signal`, 5 `roundabout` (entering a ring: give way
to traffic on it), 6 `end` (dead end, world edge or garage portal), 7 `noEntry`
(travel in this direction is not allowed on this edge).

**`signalKind`**: 0 `junction`, 1 `crossing`.

**`pathKind`**. `width`: default. `cost`: routing cost per metre relative to 1.

| id | name | width | cost |
|---|---|---|---|
| 0 | pavement | 1.8 | 1.0 |
| 1 | crossing | 3.0 | 1.5 |
| 2 | promenade | 4.0 | 0.9 |
| 3 | path | 1.5 | 1.1 |
| 4 | steps | 2.0 | 2.0 |
| 5 | beach | 6.0 | 1.6 |
| 6 | plaza | 6.0 | 0.9 |
| 7 | underpass | 3.0 | 1.5 |

**`zoneKind`**. `rank`: label priority on maps (lower = more prominent). `fallback`:
used by `zoneAt` only when nothing else matches (11.1).

| id | name | rank | fallback |
|---|---|---|---|
| 0 | county | 0 | true |
| 1 | locality | 1 | false |
| 2 | district | 2 | false |
| 3 | neighbourhood | 3 | false |
| 4 | quarter | 4 | false |

(Overture subtypes: county → `county`; locality → `locality`; macrohood → `district`;
neighborhood → `neighbourhood`; microhood → `quarter`. Parish polygons are stored as
`county` whatever their subtype, 11.1.)

**`landmarkKind`**. `generic: true` means the data carries no name for landmarks of
this kind and the UI shows its own translated generic label (DESIGN.md section 0).

| id | name | generic |   | id | name | generic |
|---|---|---|---|---|---|---|
| 0 | cape | false |   | 8 | casino | true |
| 1 | beach | false |   | 9 | hotel | true |
| 2 | fort | false |   | 10 | hospital | true |
| 3 | lighthouse | false |   | 11 | shopping | true |
| 4 | park | false |   | 12 | circuit | true |
| 5 | station | false |   | 13 | church | true |
| 6 | viewpoint | false |   | 14 | market | true |
| 7 | harbour | false |   | 15 | stadium | true |

**`facilityKind`**. `map`: shown on the full map.

| id | name | map |   | id | name | map |
|---|---|---|---|---|---|---|
| 0 | hospital | true |   | 10 | pharmacy | false |
| 1 | police | true |   | 11 | marinaBerth | false |
| 2 | fireStation | true |   | 12 | beach | true |
| 3 | fuel | true |   | 13 | viewpoint | true |
| 4 | garage | true |   | 14 | taxiRank | true |
| 5 | supermarket | false |   | 15 | busStop | false |
| 6 | hotel | false |   | 16 | trainStation | true |
| 7 | cafe | false |   | 17 | square | false |
| 8 | school | false |   | 18 | carPark | true |
| 9 | church | false |   |   |   |   |

**`anchorKind`**: 0 `spawn`, 1 `respawn`, 2 `venue`, 3 `meet`, 4 `activity`. The name
is the prefix of the anchor id.

**`meetType`**: 0 `none`, 1 `square`, 2 `carpark`, 3 `viewpoint`, 4 `beach`, 5 `quay`,
6 `layby`, 7 `garden`, 8 `forecourt`.

**Flag enumerations.** For these the `id` is a BIT INDEX: the mask is `1 << id`.

| enumeration | bits (id name) |
|---|---|
| `edgeFlag` | 0 bridge · 1 tunnel · 2 link · 3 roundabout · 4 unpaved · 5 private · 6 deadEnd · 7 narrow · 8 garage · 9 worldEdge · 10 circuit · 11 oneway |
| `nodeFlag` | 0 worldEdge · 1 ring · 2 signal · 3 garage |
| `bldFlag` | 0 shop · 1 annex · 2 landmark · 3 venue · 4 blank |
| `crossingFlag` | 0 marked · 1 signal · 2 island · 3 synthetic |
| `busStopFlag` | 0 left · 1 shelter |

Each entry is `{ "id": bit, "name": "…" }`, for example
`"edgeFlag":[{"id":0,"name":"bridge"},{"id":1,"name":"tunnel"},…]`. Code tests
`flags & (1 << world.ids.edgeFlag.bridge)`.

## 4. `terrain/height.png`

The graded height field and the coarse cover raster, **node-registered** (2.2).

- PNG, `manifest.grid.w × manifest.grid.h` pixels (2501 × 1901), bit depth 8,
  **colour type 2 (RGB)**, compression 0, filter method 0, **interlace 0**.
- Chunks: exactly `IHDR`, one or more consecutive `IDAT`, `IEND`. No `gAMA`, `sRGB`,
  `iCCP`, `cHRM`, `pHYs`, `tEXt`, `tIME` or any other chunk.
- Written with adaptive row filters and zlib level 9 (14). At most 6 MiB (the one
  file allowed above the general 4 MiB limit, 13.1).
- Decoded only by `src/world/data/png.js`, never by the browser's image decoder.

**[D 1]** `height.png` has no alpha channel. Measured on a synthetic 2501 × 1901
terrain with the real statistics, RGBA with constant alpha is 7 % larger than RGB
(4.12 MB against 3.84 MB), and the file is the largest one loaded at boot. Wherever a data PNG
does have an alpha channel (`backdrop.png`, 6), every alpha byte is 255.

Pixel (i, j) is the node at `x = xMin + step·i`, `z = zMin + step·j`:

| channel | meaning |
|---|---|
| R, G | `v = R·256 + G` (0…65535); `height = v·scale + offset` = `v·0.02 − 100` metres (−100…1210.7 m, step 2 cm) |
| B | coarse cover class at the node: a `surface` id (0…25). The real world holds natural ground only: `sea` and the classes of layer 0–2 (DESIGN.md 5.3) |

Sea rule, per node: `B = 1` (sea) exactly when the height is negative. With
`v0 = −offset/scale = 5000`: sea nodes have `v ≤ v0 − 1`, all other nodes
`v ≥ v0 + 1`; `v = v0` does not occur.

Worked example: pixel (1214, 1320) holds RGB (22, 18, 10). It is the node at
`x = −6500 + 5·1214 = −430`, `z = −7000 + 5·1320 = −400`; `v = 22·256 + 18 = 5650`,
height `5650·0.02 − 100 = 13.00 m`; cover class 10 (asphalt; the example shows the
encoding only, class 10 does not occur in the real world's raster). A sea node 70 m off the
shore holds (18, 229, 1): `v = 4837`, height −3.26 m.

Decoded shape (DESIGN.md 5.9):

```
world.heightGrid  Uint16Array(gridW·gridH)   v at index i + j·gridW (row 0 = north)
world.coverGrid   Uint8Array(gridW·gridH)    surface id, same index
world.gridW, world.gridH, world.gridStep
```

```js
async function loadHeight(world, fetchBytes, baseUrl) {
  const g = world.manifest.grid;
  const png = await decodePng(await fetchBytes(baseUrl + world.manifest.terrain.height.file));
  // png = { width, height, channels: 3 | 4, data: Uint8Array } (rows top to bottom)
  if (png.width !== g.w || png.height !== g.h) throw new Error('height.png size');
  const n = g.w * g.h, c = png.channels, d = png.data;
  const heightGrid = new Uint16Array(n), coverGrid = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    heightGrid[p] = (d[p * c] << 8) | d[p * c + 1];
    coverGrid[p] = d[p * c + 2];
  }
  world.heightGrid = heightGrid; world.coverGrid = coverGrid;
}
```

Queries on it (the triangulation is DESIGN.md 6.3 R4; restated so the loader needs no
other document):

```
heightAt(x, z):  fx = (x − xMin)/step, fz = (z − zMin)/step
                 i = clamp(floor(fx), 0, gridW − 2), j = clamp(floor(fz), 0, gridH − 2)
                 u = clamp(fx − i, 0, 1), v = clamp(fz − j, 0, 1)
                 h00 = H(i, j), h10 = H(i+1, j), h01 = H(i, j+1), h11 = H(i+1, j+1)
                 u + v ≤ 1 ? h00 + u·(h10 − h00) + v·(h01 − h00)
                           : h11 + (1 − u)·(h01 − h11) + (1 − v)·(h10 − h11)
                 with H(i, j) = heightGrid[i + j·gridW]·scale + offset
coverAt(x, z):   i = clamp(floor((x − xMin)/step + 0.5), 0, gridW − 1), j likewise
                 coverGrid[i + j·gridW]
```

**[D 2]** The cover class is a node sample, so `coverAt` returns the class of the
NEAREST node (each node owns the 5 m square centred on it), not of a cell.

## 5. `terrain/overview.webp`

A colour picture of the whole world for the far-field terrain and nothing else. It
carries no data: it is decoded by the browser (`ctx.assets.bitmap`) and never in
Node.

- File name, width and height come from `manifest.terrain.overview`. **[D 3]** The
  file may be `.webp`, `.jpg` or `.png`. The real world writes
  `terrain/overview.webp`: lossy WebP, quality 80, method 6, no alpha, no ICC, EXIF
  or XMP chunk, at most 1.2 MB. The fixture writes `terrain/overview.png` (RGB, the
  PNG rules of section 4) so its generator needs no image library.
- **Cell-registered:** `w = gridW − 1`, `h = gridH − 1` (2500 × 1900). Pixel (i, j)
  covers `x ∈ [xMin + step·i, xMin + step·(i + 1)]`, `z` likewise. Texture
  coordinates: `u = (x − xMin)/(xMax − xMin)`, `v = (z − zMin)/(zMax − zMin)` with
  row 0 at `v = 0`, so the texture is uploaded with `flipY = false`.
- Colours are sRGB. Content (pipeline stage `overview`): the ground of each cell in land
  colours quieter than `surface.color`, with a slight mottling, shaded by the height field
  with weak light from the north-west, roads and roofs drawn over it; the sea is
  `surface[sea].color` everywhere. The fixture, and a pipeline run without that stage,
  use `surface.color` itself.

Worked example: pixel (1214, 1320) covers `x ∈ [−430, −425]`, `z ∈ [−400, −395]`: the
cell whose north-west node is the node of the example in section 4. World point
(−427.5, −397.5) has `u = 6072.5/12500 = 0.4858`, `v = 6602.5/9500 = 0.6950`.

```js
async function loadOverview(world, assets) {              // browser only
  const o = world.manifest.terrain.overview;
  const bitmap = await assets.bitmap(o.file);            // colorSpaceConversion: 'none'
  if (bitmap.width !== o.w || bitmap.height !== o.h) throw new Error('overview size');
  return { bitmap, w: o.w, h: o.h,                        // texture: sRGB, flipY false
           uOf: (x) => (x - world.bounds.xMin) / (world.bounds.xMax - world.bounds.xMin),
           vOf: (z) => (z - world.bounds.zMin) / (world.bounds.zMax - world.bounds.zMin) };
}
```

## 6. `terrain/backdrop.png`

Distant relief and coast outside the world rectangle.

- PNG, `manifest.terrain.backdrop.w × h` pixels (1024 × 1024), bit depth 8, **colour
  type 6 (RGBA) with A = 255 in every pixel**, non-interlaced, the chunk rules of
  section 4. (The two data PNGs use the two colour types `png.js` supports, so both
  decoder paths run in every boot.)
- **[D 4]** **Cell-registered.** It covers the square `[xMin, xMin + size] ×
  [zMin, zMin + size]` given in `manifest.terrain.backdrop` (−40 000…40 000 m both
  ways, centred on the origin); a pixel is `size/w` = 78.125 m. Pixel (i, j) is the
  height at the CENTRE of its cell: `x = xMin + (i + 0.5)·size/w`.

| channel | meaning |
|---|---|
| R, G | height, same encoding as `height.png`: `(R·256 + G)·scale + offset` |
| B | 255 land, 0 sea (nothing in between) |
| A | 255 |

Sea pixels hold exactly −5.00 m (`v = 4750`, R 18, G 142); land pixels hold at least
0.02 m. Heights inside the world rectangle are present but unused: the terrain system
draws the backdrop only outside it.

Worked example: pixel (700, 120) holds (97, 168, 255, 255): centre
`x = −40000 + 700.5·78.125 = 14 726.6`, `z = −40000 + 120.5·78.125 = −30 585.9`;
`v = 97·256 + 168 = 25 000`, height 400.00 m; land.

Decoded shape, from `world.loadBackdrop()`:

```
Backdrop { w, h, xMin, zMin, size, cell,
           height: Float32Array(w·h)   metres at index i + j·w
           land:   Uint8Array(w·h)     1 land, 0 sea }
```

```js
async function loadBackdrop(world, fetchBytes, baseUrl) {
  const b = world.manifest.terrain.backdrop, g = world.manifest.grid;
  const png = await decodePng(await fetchBytes(baseUrl + b.file));
  if (png.width !== b.w || png.height !== b.h) throw new Error('backdrop.png size');
  const n = b.w * b.h, c = png.channels, d = png.data;
  const height = new Float32Array(n), land = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    height[p] = ((d[p * c] << 8) | d[p * c + 1]) * g.scale + g.offset;
    land[p] = d[p * c + 2] >= 128 ? 1 : 0;
  }
  return { w: b.w, h: b.h, xMin: b.xMin, zMin: b.zMin, size: b.size, cell: b.size / b.w, height, land };
}
```

## 7. `tiles/t_{ix}_{iz}.json`

Everything inside one tile. Coordinates are **tile-local decimetres** (2.1), `i16`.

### 7.1 Layout

All ten sections are always present, in this order, with empty arrays where the tile
has nothing (`"q":[0,0,0,0]`). A tile with no record at all has no file.

```json
{"v":1,"ix":12,"iz":13,
 "surf":{"cls":[12],"n":[5,-4],"xz":[880,1085,0,145,80,45,76,-45,0,-145,940,1140,40,0,0,40,-40,0]},
 "kerbs":{"q":[1,0,0,0],"width":[18],"n":[4],"xz":[688,975,125,-1,88,-8,56,-34]},
 "marks":{"q":[3,0,0,0],"type":[0,13,7],"edge":[9051,9051,9051],"s0":[150,700,880],"s1":[812,700,920],
          "o0":[0,15,-30],"o1":[0,15,30],"dir":[0,0,0]},
 "bld":{"q":[1,0,0,0],"n":[6],"xz":[1116,880,0,137,72,0,0,-72,43,0,0,-65],"base":[143],"height":[96],
        "floors":[3],"kind":[3],"roof":[2],"palette":[2],"style":[2],"mass":[18344],"flags":[1],
        "party":[17],"ref":[]},
 "trees":{"q":[1,0,0,0],"xz":[1012,1166],"species":[4],"scale":[115]},
 "props":{"q":[1,0,0,0],"type":[2],"xz":[1312,1009],"heading":[232],"y":[],"ref":[0,69]},
 "barriers":{"q":[1,0,0,0],"type":[0],"height":[18],"n":[3],"xz":[1285,1017,0,-141,113,-5]},
 "parking":{"q":[1,0,0,0],"kind":[1],"xz":[2241,468],"heading":[99],"y":[0,185]},
 "decks":{"q":[1,0,0,0],"kind":[0],"width":[90],"ends":[1],"edge":[9120],"n":[3],
          "xz":[2100,450,196,32,204,-32],"y":[186,-2,-2]},
 "rail":{"q":[0,0,1,0],"track":[0],"s0":[31204],"n":[3],"xz":[0,3564,587,44,663,82],"y":[41,0,1]}}
```

(Shown with line breaks; the file has none.) This is tile 12_13 of the real world:
`x0 = −6500 + 500·12 = −500`, `z0 = −7000 + 500·13 = −500`. Sections 7.2–7.11 decode
each record of it.

### 7.2 `surf` — surface polygons

Painter's order: a later polygon paints over an earlier one. Not sorted by quadrant.

| column | type | per | range | meaning |
|---|---|---|---|---|
| `cls` | u8 | polygon | 0…25, never 1 | `surface` id |
| `n` | i16 | ring | ±3… | vertex count, negative = hole (2.4) |
| `xz` | i16 | vertex ×2 | −80…5080 | tile-local dm; rings as in 2.4 |

- Polygons are clipped to the tile grown by `surfMargin` (8 m), so coordinates run
  from −80 to 5080. **[D 18]** A polygon that lies only in the margin (does not
  intersect the tile itself) is not written.
- Order: ascending `surface.layer`; within a layer, ascending class id; then the
  canonical order of 14.
- Where no polygon covers a point, the surface is the coarse cover (`coverAt`). The
  runtime 1 m class grid (DESIGN.md 5.9) is therefore initialised with `coverAt` at
  each cell centre and then painted with the polygons in order, even-odd per polygon.
- The sea is never a polygon. Class `pavement` (11) is by definition the raised
  pavement: every such polygon is the strip to the left of a `kerbs` polyline.

Example (the first record of 7.1): `cls 12`, `n [5, −4]`,
`xz [880,1085, 0,145, 80,45, 76,−45, 0,−145,  940,1140, 40,0, 0,40, −40,0]`.
A plaza with one hole. Outer ring, local dm: (880,1085) (880,1230) (960,1275)
(1036,1230) (1036,1085); in world metres (−412.0, −391.5) (−412.0, −377.0)
(−404.0, −372.5) (−396.4, −377.0) (−396.4, −391.5): north-west corner, then south,
the southern tip, east, north — counter-clockwise from above, `A_xz = −261.3 m²`.
Hole, local: (940,1140) (980,1140) (980,1180) (940,1180) = a 4 × 4 m square with its
north-west corner at world (−406.0, −386.0), clockwise from above (`A_xz = +16`): a
fountain basin through which the surface below shows.

### 7.3 `kerbs` — raised-pavement edges

| column | type | per | range | meaning |
|---|---|---|---|---|
| `q` | u16 ×4 | section | | quadrant counts (2.7) |
| `width` | u8 | polyline | 8…40 | pavement width in dm |
| `n` | u16 | polyline | ≥ 2 | vertex count |
| `xz` | i16 | vertex ×2 | 0…5000 | tile-local dm (2.5) |

The polyline is the asphalt edge. **The pavement is on the left of the direction of
travel along the polyline** (left = `(dz, −dx)`), the carriageway on the right. The
raised pavement is the ribbon between the polyline and its left offset by `width`,
`kerbHeight` above the draped terrain; the kerb face is on the polyline. A kerb
around an island is a closed loop (2.5), counter-clockwise from above.

Example: `width 18`, `n 4`, `xz [688,975, 125,−1, 88,−8, 56,−34]` → local
(688,975) (813,974) (901,966) (957,932) → world (−431.2, −402.5) (−418.7, −402.6)
(−409.9, −403.4) (−404.3, −406.8): a kerb running east then curving north-east, with a
1.8 m pavement on its left (north) side.

### 7.4 `marks` — road markings

**[D 9]** A mark stores no geometry. It is a region in the coordinates of a road edge
(2.10): the runtime builds it from `world.roads` and drapes it with
`roads.heightAlong`, so marks follow decks and dashes stay in phase across tiles.

| column | type | per | range | meaning |
|---|---|---|---|---|
| `q` | u16 ×4 | section | | quadrant counts |
| `type` | u8 | mark | | `markType` id |
| `edge` | u32 | mark | < roadEdges | road edge id |
| `s0`, `s1` | u16 | mark | 0…length·10 | arc lengths in dm, `s0 ≤ s1` |
| `o0`, `o1` | i16 | mark | ±200 | lateral offsets in dm, positive right of a→b |
| `dir` | u8 | mark | 0, 1 | travel direction addressed: 0 = a→b, 1 = b→a |

Reading by `markType.shape`:

- `line`: painted along the edge from `s0` to `s1`. The centre of the line is at
  offset `o0` at `s0` and `o1` at `s1`, linear in between (equal for a parallel
  line). The dash pattern is anchored at `s = 0` of the edge. `dir` is 0.
- `band`: the area `s ∈ [s0, s1] × o ∈ [o0, o1]` (`s0 < s1`, `o0 < o1`). A stop line
  is 5 dm deep and a give-way line 6 dm, both spanning the lanes of `dir`; a zebra
  spans the carriageway and is as deep as the crossing; a bus box covers the kerb
  lane at a stop.
- `symbol`: placed at `s0` (`s1 = s0`) and offset `o0` (`o1 = o0`), pointing in the
  travel direction `dir`; its length (`markType.width`) is centred on `s0`.

Only `line` marks are cut at quadrant lines and tile borders (where the centreline
crosses them); `band` and `symbol` marks are whole and belong to the quadrant of
`C((s0 + s1)/2)`. Parking-bay lines are not marks: they follow from `parking` slots
whose kind is `marked`.

Examples, the three records of 7.1 in stored order (sorted by `s0`, 14), all on edge
9051 (8.2; length 94.97 m):

- `type 0, s0 150, s1 812, o0 0, o1 0, dir 0`: dashed centre line from 15.0 m to
  81.2 m along the edge, on the centreline.
- `type 13, s0 700, s1 700, o0 15, o1 15, dir 0`: a straight-or-right arrow at 70.0 m,
  1.5 m right of the centreline (the middle of the a→b lane), pointing towards b.
- `type 7, s0 880, s1 920, o0 −30, o1 30, dir 0`: zebra crossing between 88.0 m and
  92.0 m, from 3.0 m left to 3.0 m right of the centreline (a 6.0 m carriageway).

### 7.5 `bld` — buildings

One record per footprint fragment whose outer-ring centroid lies in the tile.
Footprints are NOT clipped: vertices may lie outside the tile.

| column | type | per | range | meaning |
|---|---|---|---|---|
| `q` | u16 ×4 | section | | quadrant counts (quadrant of the centroid) |
| `n` | i16 | ring | ±3… | vertex count, negative = hole |
| `xz` | i16 | vertex ×2 | ±30000 | tile-local dm, rings as in 2.4 |
| `base` | i16 | building | −100…12000 | dm above sea level: lowest terrain height under the footprint |
| `height` | u16 | building | 20…1500 | dm from `base` to the eave (for a canopy: to the underside of the slab) |
| `floors` | u8 | building | 0…40 | storeys above ground; 0 for a canopy |
| `kind` | u8 | building | | `buildingKind` id |
| `roof` | u8 | building | | `roofType` id |
| `palette` | u8 | building | | `palette` id |
| `style` | u8 | building | | `style` id |
| `mass` | u32 | building | < counts.masses | mass id, unique in the world (not per tile) |
| `flags` | u8 | building | | `bldFlag` bits |
| `party` | u32 | word | 0…2³²−1 | party-wall bit mask, `ceil(V/32)` words per building |
| `ref` | sparse i32 | | | `[record, index, …]`; default −1 |

- **Party-wall mask.** Let V be the building's total vertex count (outer ring, then
  holes, in stored order) and number its vertices 0…V−1 in that order. Bit k of the
  mask (word `k >> 5`, bit `k & 31`, least significant first) is set when the edge
  STARTING at vertex k — to the next vertex of the same ring, the last vertex of a
  ring connecting to that ring's first — is a party wall. Unused high bits are 0.
- **[D 7]** The pipeline inserts vertices at the ends of every shared boundary, so an
  edge is either wholly shared (within 0.3 m of another footprint of the same mass)
  or wholly free. The 0.3 m is measured on the stored, rounded coordinates, from the
  midpoint of the edge: a shared wall that rounding pushes beyond it is written as a
  free edge by `assemble` (which fails if the gap exceeds 0.45 m). On a party edge the
  runtime builds no façade, windows or eave; it builds a blank wall there only above
  the neighbour's eave.
- `mass`: fragments with the same value form one mass and have the same `kind` and
  `palette` and — annex records excepted — the same `floors`, `roof` and `style`. A
  record with flag `annex` has `floors` 1, roof `flat` and style `blank`. A mass may
  span tiles.
- A `canopy` is a mass of its own: it has no party walls and no far outline (10). A curated
  building may be a mass of its own although it touches its neighbours; the walls between
  them are then ordinary free edges.
- `flags`: `shop` (shop fronts at street level), `annex` (1 floor, flat roof, no
  windows), `landmark`, `venue`, `blank` (no openings at all). With `landmark`, `ref`
  holds the index into `places.landmarks`; with `venue`, the index into
  `places.anchors`; the two flags exclude each other and `ref` exists exactly for
  them. The `buildings` system skips such records and `landmarks` draws them.
  **[D 10]** This replaces the "footprint building ids" of a landmark.
- **[D 6]** A footprint whose bounding box exceeds 240 m in x or z is cut by the
  pipeline along the quadrant lines into fragments of the same mass, the cut edges
  being party walls, so no building reaches further than a streaming ring from the
  quadrant that owns it. A fragment that still exceeds 240 m after that (a quadrant is
  250 m wide) is cut again half way; no stored record has a bounding box above 240 m
  (13.5).
- **[D 8]** No seed is stored. Per-fragment variety derives from hashing the first
  vertex in world decimetres (`Math.round(xz[2·v]·10)`), per-mass variety from
  `mass`.
- Roof height, ridge direction, window layout and the 1 m collider skirt below
  `base` are runtime matters (`classes.roofType`, `classes.style`, DESIGN.md 6.3 R5).

Example: `n [6]`, `xz [1116,880, 0,137, 72,0, 0,−72, 43,0, 0,−65]`, `base 143`,
`height 96`, `floors 3`, `kind 3`, `roof 2`, `palette 2`, `style 2`, `mass 18344`,
`flags 1`, `party [17]`, no `ref`.
An L-shaped old-town house. Local vertices (1116,880) (1116,1017) (1188,1017)
(1188,945) (1231,945) (1231,880) → world (−388.4, −412.0) (−388.4, −398.3)
(−381.2, −398.3) (−381.2, −405.5) (−376.9, −405.5) (−376.9, −412.0); counter-clockwise
from above, 126.6 m². Ground at 14.3 m, eave at 14.3 + 9.6 = 23.9 m, three floors
(3.4 + 2 × 3.1), kind `townhouse`, hipped roof, yellow walls, azulejo style, with a
shop front. `party = 17 = 0b010001`: edge 0 (the west wall, vertex 0 → 1, outward
normal (−1, 0)) and edge 4 (the east wall, vertex 4 → 5, outward normal (+1, 0)) are
shared with the neighbours of mass 18344; the other four edges get façades.

### 7.6 `trees` — placed trees

| column | type | per | range | meaning |
|---|---|---|---|---|
| `q` | u16 ×4 | section | | quadrant counts |
| `xz` | u16 | tree ×2 | 0…5000 | tile-local dm, absolute |
| `species` | u8 | tree | | `treeSpecies` id |
| `scale` | u8 | tree | 40…250 | size in percent of the species' table values |

Height is `heightAt`; rotation and shape variety are hashed from the position. The
trunk collider is a cylinder of radius `trunkR·scale/100`. A point with coordinate
5000 exists only on the world's east or south border.

Example: `xz [1012,1166]`, `species 4`, `scale 115` → a plane tree at world
(−398.8, −383.4), 15 % larger than the table: 17.25 m tall, trunk radius 0.345 m.

### 7.7 `props` — point props

| column | type | per | range | meaning |
|---|---|---|---|---|
| `q` | u16 ×4 | section | | quadrant counts |
| `type` | u8 | prop | | `propType` id |
| `xz` | u16 | prop ×2 | 0…5000 | tile-local dm, absolute |
| `heading` | u16 | prop | 0…359 | degrees; the direction the prop's front (local −Z) faces |
| `y` | sparse i16 | | | `[record, dm above sea level, …]`; default `heightAt` |
| `ref` | sparse i32 | | | `[record, value, …]`; default −1 |

- Front: a sign or signal head shows its face to drivers approaching against its
  heading (heading = the direction the face looks); a lamp's arm, a bench's sitter
  and a shelter's open side point along the heading; a boat's bow points along it.
- No solid prop stands on a carriageway. The sign of a control record (8.4) stands
  beside the carriageway of its approach on the driver's right, clear of every
  other carriageway and of the junction area: 0.38 m from the kerb on a pavement of 2 m,
  behind the walking line on a narrower one, 0.6 m from the carriageway where there is no
  pavement (DESIGN.md 5.4). It need not stand at the record's `s`.
- `y` is present for props on a deck (lamps and signs on a bridge) and for floating
  props (boats: `y = 0`) **[D 17]**. Props on a raised pavement have no `y`: the
  renderer adds `surface.raise`.
- `ref` by `propType.ref`: `signal` → `4·signal + group` (8.5; group 0 or 1 for
  vehicle heads, 2 for pedestrian heads); `anchor` → index into `places.anchors` (the
  venue this prop belongs to).

Example: `type 2`, `xz [1312,1009]`, `heading 232`, `ref [0, 69]` → a traffic-signal
pole at world (−368.8, −399.1) whose lamps face south-west (232°), towards drivers
heading north-east; it shows group `69 & 3 = 1` of signal `69 >> 2 = 17`. Its height
is the terrain's.

### 7.8 `barriers`

| column | type | per | range | meaning |
|---|---|---|---|---|
| `q` | u16 ×4 | section | | quadrant counts |
| `type` | u8 | polyline | | `barrierType` id |
| `height` | u8 | polyline | 3…120 | dm above the draped terrain (always explicit) |
| `n` | u16 | polyline | ≥ 2 | vertex count |
| `xz` | i16 | vertex ×2 | 0…5000 | tile-local dm (2.5) |

The polyline is the centre line of the barrier; thickness comes from the type. A
closed loop repeats its first vertex; once cut at a tile border or quadrant line it is
open pieces. No barrier crosses a carriageway: where a road passes through a wall, the
wall is two records with a gap (DESIGN.md 5.4).

Example: `type 0`, `height 18`, `n 3`, `xz [1285,1017, 0,−141, 113,−5]` → a 1.8 m wall
from world (−371.5, −398.3) north to (−371.5, −412.4), then east to (−360.2, −412.9).

### 7.9 `parking` — parked-car slots

| column | type | per | range | meaning |
|---|---|---|---|---|
| `q` | u16 ×4 | section | | quadrant counts |
| `kind` | u8 | slot | | `parkingKind` id |
| `xz` | u16 | slot ×2 | 0…5000 | centre of the slot, tile-local dm |
| `heading` | u16 | slot | 0…359 | direction the parked vehicle's nose points |
| `y` | sparse i16 | | | `[record, dm, …]` for slots on a deck; default `heightAt` |

Example: `kind 1`, `xz [2241,468]`, `heading 99`, `y [0, 185]` → a marked bay centred
at world (−275.9, −453.2), nose towards 99° (just south of east), standing on the deck of
7.10 at 18.5 m, not on the terrain below it.

### 7.10 `decks`

| column | type | per | range | meaning |
|---|---|---|---|---|
| `q` | u16 ×4 | section | | quadrant counts |
| `kind` | u8 | deck | | `deckKind` id |
| `width` | u16 | deck | 10…400 | full width of the slab in dm |
| `ends` | u8 | deck | 0…15 | `endA + 4·endB`, each a `deckEnd` id; A = first vertex |
| `edge` | i32 | deck | −1, < roadEdges | road edge carried by a `road` deck; −1 otherwise |
| `n` | u16 | deck | ≥ 2 | vertex count |
| `xz` | i16 | vertex ×2 | 0…5000 | centreline, tile-local dm (2.5) |
| `y` | i16 | vertex | | top surface in dm above sea level; per deck first absolute, then deltas |

- The slab is level across its width; `y` is the driving or walking surface. Between
  vertices `y` is linear in arc length.
- A deck cut at a quadrant line has `cut` at the cut ends (**[D 5]**); abutment walls,
  stairs and end caps are built only where `ends` says so. A `road` deck is also cut
  at every road node that lies on it, so one record carries exactly one edge.
- A `road` deck may cover only a part of its edge (a slab along a quay, or one that runs
  on past a junction). The record is then the only place that says which part: outside it
  the edge is an ordinary street on the ground (8.2).
- At an `abutment` end the polyline runs `deckAbutment` metres past the end of the
  span, on the graded terrain (13.5). For a `road` deck that reaches the end of its edge
  those metres lie beyond that end, along the edge that follows; when the deck ends
  inside its edge they lie on that same edge, whose `y` is the terrain there.
  A quadrant line or tile border may cut
  the deck inside those metres: then the short piece has the `abutment` end and the
  piece with the span has a `cut` end that already lies past the end of its edge, on
  the terrain. The runtime builds the abutment wall with the record that has the
  `abutment` end; the wall may stand up to 15 m beyond that record, under the other
  piece (DESIGN.md 5.9).
- At a `stairs` end the runtime builds a straight flight that continues the deck axis
  OUTWARDS, from the deck end down to the ground, in treads of 0.30 m and risers of
  0.17 m, as wide as the deck; it never turns back under the deck. The `steps` edges
  of `paths.json` follow that flight, from the deck end to the ground behind the last
  tread (9).
- `pier` decks are flat at `pierHeight`. **[D 11]** A pier mapped as a polygon is
  converted by the pipeline to centreline and width.
- **[D 12]** Grip on a deck is that of `deckKind.surface`: `world.surfaceAt` knows
  nothing of decks and reports what lies below (the lower road, or the sea under a
  pier). Physics tags deck colliders with the kind.

Example: `kind 0`, `width 90`, `ends 1`, `edge 9120`, `n 3`,
`xz [2100,450, 196,32, 204,−32]`, `y [186, −2, −2]` → a road deck 9.0 m wide carrying
edge 9120. Centreline, world: (−290.0, −455.0) (−270.4, −451.8) (−250.0, −455.0) at
18.6, 18.4 and 18.2 m. `ends = 1`: end A is an `abutment` (1); end B is a `cut` (0),
because the last vertex lies on the quadrant line `lx = 2500` and the deck continues
in quadrant 1.

### 7.11 `rail`

| column | type | per | range | meaning |
|---|---|---|---|---|
| `q` | u16 ×4 | section | | quadrant counts |
| `track` | u8 | polyline | < tracks | track index in `roads.json` `rail` (8.8) |
| `s0` | u32 | polyline | | arc length along that track of the first vertex, dm |
| `n` | u16 | polyline | ≥ 2 | vertex count |
| `xz` | i16 | vertex ×2 | 0…5000 | track centreline, tile-local dm |
| `y` | i16 | vertex | | formation level in dm, encoded like deck `y` |

The pieces of a track run in the track's direction. `s0` keeps sleepers in phase
across pieces and locates the train.

Example: `track 0`, `s0 31204`, `n 3`, `xz [0,3564, 587,44, 663,82]`, `y [41, 0, 1]` →
a piece of track 0 that starts 3120.4 m from the track's beginning, entering at the
tile's west border: world (−500.0, −143.6) (−441.3, −139.2) (−375.0, −131.0) at 4.1,
4.1 and 4.2 m.

### 7.12 Decoded shape: `TileData`

`world.loadTile(ix, iz)` resolves to this object (cached, shared, read-only). World
metres, metres above sea level, radians; geometry shapes as in 2.11.

```
TileData {
  ix, iz, key, x0, z0, x1, z1        numbers; key = `${ix}_${iz}`
  empty                              true when the tile has no file

  surf     { count, cls: Uint8Array, ringStart, vertStart, xz,
             bbox: Float32Array(4·count)  [xMin, zMin, xMax, zMax] of each outer ring }
  kerbs    { count, qStart, width: Float32Array, vertStart, xz }
  marks    { count, qStart, type: Uint8Array, edge: Uint32Array,
             s0, s1, o0, o1: Float32Array (m), dir: Uint8Array }
  bld      { count, qStart, ringStart, vertStart, xz,
             party: Uint8Array(vertCount)   1 = the edge starting at this vertex is a party wall
             base: Float32Array, eave: Float32Array (m above sea level = base + height),
             floors, kind, roof, palette, style, flags: Uint8Array,
             mass: Uint32Array, ref: Int32Array (−1 = none) }
  trees    { count, qStart, xz, y, species: Uint8Array, scale: Float32Array (1 = 100 %) }
  props    { count, qStart, type: Uint8Array, xz, y, heading: Float32Array, ref: Int32Array }
  barriers { count, qStart, type: Uint8Array, height: Float32Array, vertStart, xz }
  parking  { count, qStart, kind: Uint8Array, xz, y, heading: Float32Array }
  decks    { count, qStart, kind: Uint8Array, width: Float32Array, endA, endB: Uint8Array,
             edge: Int32Array, vertStart, xz, y: Float32Array(vertCount) }
  rail     { count, qStart, track: Uint8Array, s0: Float32Array (m), vertStart, xz,
             y: Float32Array(vertCount) }
}
```

Strides: `xz` 2 (x, z); `bbox` 4; every other array 1 per record, per ring
(`vertStart`) or per vertex (`party`, deck and rail `y`). `qStart` is
`Uint32Array(5)`; `ringStart`, `vertStart` are `Uint32Array` with one more entry than
records or rings. The EMPTY TileData has `empty: true`, every `count` 0, every data
array of length 0, `qStart = [0,0,0,0,0]`, `ringStart = [0]`, `vertStart = [0]`.

```js
function decodeTile(j, ix, iz, world) {
  const ts = world.tileSize, x0 = world.bounds.xMin + ts * ix, z0 = world.bounds.zMin + ts * iz;
  const u8 = (c) => Uint8Array.from(c), deg = Math.PI / 180;
  const lines = (s) => ({ qStart: prefix(s.q), ...decodeLines(s.n, s.xz, x0, z0, 0.1) });
  const points = (s) => { const xz = decodePoints(s.xz, x0, z0, 0.1);
    return { count: xz.length / 2, qStart: prefix(s.q), xz, y: groundY(world, xz, s.y || []) }; };
  const t = { ix, iz, key: ix + '_' + iz, x0, z0, x1: x0 + ts, z1: z0 + ts, empty: false };
  t.surf = { ...decodeRings(j.surf.n, j.surf.xz, x0, z0, 0.1), cls: u8(j.surf.cls) };
  t.surf.bbox = ringBounds(t.surf);                       // one pass over the outer rings
  t.kerbs = { ...lines(j.kerbs), width: scaled(j.kerbs.width, 0.1) };
  const m = j.marks;
  t.marks = { count: m.type.length, qStart: prefix(m.q), type: u8(m.type), edge: Uint32Array.from(m.edge),
              s0: scaled(m.s0, 0.1), s1: scaled(m.s1, 0.1), o0: scaled(m.o0, 0.1), o1: scaled(m.o1, 0.1), dir: u8(m.dir) };
  t.bld = decodeBld(j.bld, x0, z0);                       // below
  t.trees = { ...points(j.trees), species: u8(j.trees.species), scale: scaled(j.trees.scale, 0.01) };
  t.props = { ...points(j.props), type: u8(j.props.type), heading: scaled(j.props.heading, deg),
              ref: sparse(j.props.ref, j.props.type.length, -1, Int32Array) };
  t.barriers = { ...lines(j.barriers), type: u8(j.barriers.type), height: scaled(j.barriers.height, 0.1) };
  t.parking = { ...points(j.parking), kind: u8(j.parking.kind), heading: scaled(j.parking.heading, deg) };
  const d = j.decks, r = j.rail;
  t.decks = { ...lines(d), kind: u8(d.kind), width: scaled(d.width, 0.1), endA: u8(d.ends.map((e) => e & 3)),
              endB: u8(d.ends.map((e) => e >> 2)), edge: Int32Array.from(d.edge), y: decodeRuns(d.n, d.y, 0.1) };
  t.rail = { ...lines(r), track: u8(r.track), s0: scaled(r.s0, 0.1), y: decodeRuns(r.n, r.y, 0.1) };
  return t;
}

function decodeBld(b, x0, z0) {
  const g = decodeRings(b.n, b.xz, x0, z0, 0.1), n = g.count;
  const party = new Uint8Array(b.xz.length / 2), eave = new Float32Array(n);
  for (let i = 0, w = 0; i < n; i++) {                    // w = next party word
    const v0 = g.vertStart[g.ringStart[i]], V = g.vertStart[g.ringStart[i + 1]] - v0;
    for (let k = 0; k < V; k++) party[v0 + k] = (b.party[w + (k >>> 5)] >>> (k & 31)) & 1;
    w += Math.ceil(V / 32);
    eave[i] = (b.base[i] + b.height[i]) * 0.1;
  }
  return { ...g, qStart: prefix(b.q), party, base: scaled(b.base, 0.1), eave,
           floors: Uint8Array.from(b.floors), kind: Uint8Array.from(b.kind), roof: Uint8Array.from(b.roof),
           palette: Uint8Array.from(b.palette), style: Uint8Array.from(b.style), flags: Uint8Array.from(b.flags),
           mass: Uint32Array.from(b.mass), ref: sparse(b.ref, n, -1, Int32Array) };
}
```

```js
async function loadTile(world, ix, iz, fetchJson, baseUrl) {   // cached by the caller
  if (!world.tileSet.has(ix + '_' + iz)) return emptyTile(world, ix, iz);   // no fetch, no 404
  const j = await fetchJson(`${baseUrl}tiles/t_${ix}_${iz}.json`);
  if (j.v !== 1 || j.ix !== ix || j.iz !== iz) throw new Error('tile ' + ix + '_' + iz + ': wrong file');
  return decodeTile(j, ix, iz, world);
}
```

`src/world/data` also exports the geometry builders that turn these records into
positions and indices (three-free): `buildKerbMesh(tileData, q, world)`,
`buildDeckMesh(tileData, i, world)` (DESIGN.md 5.9) and, for marks,
`buildMarkOutline(tileData, i, world, maxStep)` → the mark's outline or centre line as
a `Float32Array` of `x, y, z` triples (**[D 9]**).

## 8. `roads.json`

The drivable road graph, its rules, and the railway tracks. Coordinates are **world
decimetres** (`i32`).

### 8.1 Layout

```json
{"v":1,
 "nodes":{"xz":[…],"flags":[…]},
 "edges":{"a":[…],"b":[…],"n":[…],"xz":[…],"cls":[…],"name":[…],"lanesF":[…],"lanesB":[…],"speed":[…],
          "width":[…],"flags":[…],"level":[…],"ctlF":[…],"ctlR":[…],"yEdge":[…],"y":[…]},
 "names":["","Avenida Marginal",…],
 "turns":[…],
 "controls":{"de":[…],"s":[…],"kind":[…]},
 "signals":{"kind":[…],"ref":[…],"n":[…],"de":[…],"group":[…]},
 "crossings":{"edge":[…],"s":[…],"flags":[…]},
 "busStops":{"edge":[…],"s":[…],"flags":[…]},
 "rail":{"n":[…],"xz":[…],"y":[…],"stations":{"track":[…],"s":[…],"name":[…]}}}
```

### 8.2 Nodes and edges

A node id is its index in `nodes`; an edge id its index in `edges`. Nodes are sorted
by `Z`, then `X`. Edges are in the order of DESIGN.md 5.6 (segment id, start
fraction), the authored circuit edges after all others.

| column | type | per | range | meaning |
|---|---|---|---|---|
| `nodes.xz` | i32 | node ×2 | world rectangle | position, world dm, absolute |
| `nodes.flags` | u8 | node | | `nodeFlag` bits: `worldEdge` (on the world border), `ring` (on a roundabout), `signal` (junction signal), `garage` (portal where a dropped service tunnel began; set only where that leaves a dead end, never on a node of a through street) |
| `a`, `b` | u32 | edge | < nodes, `a ≠ b` | end nodes; the edge runs from a to b (digitisation direction) |
| `n` | u16 | edge | ≥ 0 | number of INTERIOR vertices |
| `xz` | i32 | interior vertex ×2 | | deltas: each interior vertex is the difference to the vertex before it, the first one to node `a` |
| `cls` | u8 | edge | | `roadClass` id |
| `name` | u16 | edge | < names | index into `names`; 0 = unnamed |
| `lanesF`, `lanesB` | u8 | edge | 1…4, 0…4 | lanes a→b and b→a; `lanesB = 0` exactly when flag `oneway` is set |
| `speed` | u8 | edge | 0…120 | limit in km/h; 0 = none (circuit) |
| `width` | u16 | edge | 28…200 | fitted carriageway width in dm |
| `flags` | u16 | edge | | `edgeFlag` bits |
| `level` | i8 | edge | −3…3 | grade-separation level; 0 = ground |
| `ctlF`, `ctlR` | u8 | edge | | `control` id met by a→b traffic at node b (`ctlF`) and by b→a traffic at node a (`ctlR`) |
| `yEdge` | u32 | listed edge | ascending | ids of the edges that carry heights |
| `y` | i16 | vertex | | for each edge of `yEdge` in order: one height per vertex INCLUDING both ends (`n + 2` values), dm above sea level, first absolute, then deltas |

- The polyline of an edge is node `a`, its interior vertices, node `b`. Its first
  vertex is therefore absolute (the node table) and the rest are deltas (2.5); storing
  the ends once guarantees that edges meet exactly at nodes. Consecutive vertices
  differ. A loop (a segment returning to its own start) is split by the pipeline with
  a degree-2 node, so `a ≠ b` always; two edges may join the same pair of nodes.
- A one-way edge allows travel a→b only. A roundabout edge is one-way and runs
  anticlockwise seen from above.
- **[D 13]** `ctlF`/`ctlR` resolve the rules of the road per approach, so the AI
  looks up one value. For a directed edge arriving at a node the first rule that
  applies decides:
  1. `noEntry` for the direction a one-way edge forbids;
  2. `end` at a dead end (degree 1), a world-border node or a garage portal;
  3. `signal` where a junction signal governs the node — also at a node of a ring and
     for a ring edge arriving there: a signal wins over `roundabout` and `free`;
  4. `free` on a ring edge;
  5. `roundabout` on every other approach entering a ring;
  6. `stop` / `giveWay` where a control record (8.4) applies;
  7. `free` at a degree-2 node;
  8. otherwise, at a node of degree ≥ 3, by class: `free` when no other approach has
     a better (lower) `roadClass.rank`, `giveWay` when one has, and `yieldRight` when
     the best rank is shared with a crossing approach.

  An "other approach" is another PERMITTED directed edge arriving at the node: a
  one-way edge that only leaves it does not count. A "crossing approach" is another
  such approach of the same best rank whose direction of arrival is more than 45°
  away from head-on; directions are taken over the last 10 m of each edge.
- `y` is present exactly for edges with flag `bridge` or `level ≠ 0`; for all others
  the road surface is `heightAt`. Where a `decks` record covers the edge, `y` is the
  profile of that deck; everywhere else on the edge it is the terrain height.
- Flag `bridge` means that some part of the edge is on a deck, not that all of it is. The
  covered stretch is that of the `decks` records (7.10) that name the edge: in the present
  build 4 of the 107 flagged edges are covered only in part, one of them a motorway edge
  of 881 m with 13 m of deck. Do not treat the whole of a flagged edge as a bridge. An
  edge with `level ≠ 0` and no flag has no deck; its `y` is the terrain.
- `flags` as in DESIGN.md 5.6, plus `oneway` (bit 11).

Example (edge 9051 between nodes 4711 and 4718): `nodes.xz` holds
`[−4523, −4029]` for node 4711 and `[−3718, −4460]` for node 4718; the edge columns
hold `a 4711`, `b 4718`, `n 3`, `xz [213,−22, 214,−67, 194,−149]`, `cls 6`,
`name 812`, `lanesF 1`, `lanesB 1`, `speed 40`, `width 60`, `flags 0`, `level 0`,
`ctlF 2`, `ctlR 0`.
Vertices in world dm: (−4523,−4029) (−4310,−4051) (−4096,−4118) (−3902,−4267)
(−3718,−4460) = world metres (−452.3, −402.9) (−431.0, −405.1) (−409.6, −411.8)
(−390.2, −426.7) (−371.8, −446.0). Cumulative lengths 0, 21.413, 43.838, 68.299,
94.965 m. A two-way residential street (`names[812]`, say "Rua das Flores"), one lane
each way, 40 km/h, 6.0 m wide; traffic arriving at node 4718 gives way, traffic
arriving at node 4711 has priority. The point `(edge 9051, s = 50.0)` is
(−404.71, −415.55), heading 52.5°; the centre of the a→b lane (offset +1.5 m, right
normal (0.609, 0.793)) is (−403.80, −414.36).

Example of `y`: edge 9120 has `n 1`, flags `bridge`, `level 1`; it is listed in
`yEdge` and owns three consecutive values of `y`: `186, −2, −2` → 18.6, 18.4, 18.2 m
at node a, the interior vertex and node b.

### 8.3 `names`, `turns`

- `names`: array of strings; `names[0]` is `""`. Street names and station names
  (public place names; DESIGN.md section 0), each once, in the order of first use: by
  the edges in id order, then by the stations (14).
- `turns` (u32): flat pairs `[deFrom, deTo, …]`, sorted by `deFrom`, then `deTo`. A
  vehicle arriving on directed edge `deFrom` may not continue on `deTo` (which leaves
  the node where `deFrom` arrives). **[D 20]** A mapped restriction over more than
  two segments is stored as its last transition. Entering an edge against `noEntry`
  is never listed; it is always forbidden.

Example: `[18102, 18221]` → having driven edge 9051 from a to b (`18102 = 2·9051 + 0`),
a vehicle may not turn into edge 9110 towards its node a (`18221 = 2·9110 + 1`).

### 8.4 `controls` — give-way and stop points

Sorted by `de`, then `s`.

| column | type | range | meaning |
|---|---|---|---|
| `de` | u32 | < 2·edges | directed edge whose traffic must obey |
| `s` | u16 | 0…length·10 | where the traffic waits: the edge of the line nearer to the junction, dm from node a |
| `kind` | u8 | 2, 3 | `control` id: `giveWay` or `stop` |

Every record is matched by the `ctl` value of its directed edge (`giveWay` or `stop`;
for an approach to a ring the record is `giveWay` and the `ctl` is `roundabout`). The
sign prop and the line mark are separate tile records: the sign beside the approach near
`s` (7.7), and the line as a band that begins at `s` and lies behind it, away from the
junction, 0.5 m (stop) or 0.6 m (give way) deep: `[s − depth, s]` for `dir` 0 and
`[s, s + depth]` for `dir` 1. The mark can differ: where the edge has no room outside the
junction area the line lies farther back or on the edge before, and some controls have
none (DESIGN.md 5.4). Rules of the road read this record, not the mark.

Example: `de 18102`, `s 930`, `kind 2` → traffic on edge 9051 heading for node b gives
way at a line 93.0 m from node a (2 m before the junction).

### 8.5 `signals`

| column | type | per | meaning |
|---|---|---|---|
| `kind` | u8 | signal | `signalKind`: 0 junction, 1 crossing |
| `ref` | u32 | signal | junction: node id; crossing: index into `crossings` |
| `n` | u8 | signal | number of approaches |
| `de` | u32 | approach | directed edge arriving at the signal |
| `group` | u8 | approach | phase group: 0 or 1 |

Signals are written in the order (`kind`, `ref`), the approaches of a signal in the
order of `de` (14). A junction signal lists every directed edge that may arrive at
its node, each once; approaches along the axis of the best-ranked road are group 0,
the others group 1.
The two groups are never green together. A crossing signal lists the one or two
permitted directions of its crossing's edge in group 0; its pedestrians are group 2
(green while group 0 is red). Timing is runtime (`traffic`): junction signals whose nodes
are joined by an edge of 30 m or less run on one clock, which the runtime derives from the
graph (DESIGN.md 5.6). Signal heads in tiles
refer here with `4·signal + group` (7.7).

Example: signal 17: `kind 0`, `ref 5120`, `n 3`, `de [18240, 18251, 18306]`,
`group [0, 1, 0]` → a junction signal at node 5120; edges 9120 (a→b) and 9153 (a→b)
share a phase, edge 9125 (b→a, `18251 = 2·9125 + 1`) has the other.

### 8.6 `crossings`

Sorted by `edge`, then `s`.

| column | type | meaning |
|---|---|---|
| `edge` | u32 | road edge crossed |
| `s` | u16 | position, dm from node a |
| `flags` | u8 | `crossingFlag` bits: `marked` (zebra), `signal`, `island`, `synthetic` (added by the pipeline at a junction; nothing mapped) |

Every `paths.json` edge of kind `crossing` refers to one of these (9). Example:
`edge 9051`, `s 900`, `flags 1` → a marked zebra crossing 90.0 m along edge 9051 (the
zebra mark of 7.4).

### 8.7 `busStops`

Sorted by `edge`, then `s`.

| column | type | meaning |
|---|---|---|
| `edge` | u32 | road edge served |
| `s` | u16 | position, dm from node a |
| `flags` | u8 | `busStopFlag` bits: `left` (the stop is on the left of a→b; default right), `shelter` |

Example: `edge 9051`, `s 412`, `flags 2` → a stop with a shelter on the right-hand
side 41.2 m along edge 9051, serving a→b traffic.

### 8.8 `rail`

**[D 13]** The railway as whole tracks, for the train and the maps (tiles hold the
same lines cut into pieces for drawing, 7.11).

| column | type | per | meaning |
|---|---|---|---|
| `n` | u16 | track | vertex count ≥ 2 |
| `xz` | i32 | vertex ×2 | world dm, per track first vertex absolute, then deltas |
| `y` | i16 | vertex | formation level, dm; per track first absolute, then deltas |
| `stations.track` | u8 | station | track index |
| `stations.s` | u32 | station | stopping point (platform centre), dm along the track |
| `stations.name` | u16 | station | index into `names` |

Tracks are written in canonical order (14: by first vertex `z`, then `x`), stations in
the order (`track`, `s`).

Example: track 1 (the opposite track to the one of 7.11): `n 3`,
`xz [59780,−8210, −7420,1630, −9950,2440]`, `y [62, −9, −12]` → (5978.0, −821.0)
(5236.0, −658.0) (4241.0, −414.0) at 6.2, 5.3 and 4.1 m; station `track 1`,
`s 13870`, `name 2391` → trains on track 1 stop 1387.0 m from its start at
`names[2391]`.

### 8.9 Decoded shape: `world.roads`

```
RoadGraph {
  nodes { count, xz: Float32Array(2N), flags: Uint8Array, degree: Uint8Array,
          adjStart: Uint32Array(N+1), adj: Uint32Array }     directed edges that may LEAVE the node
  edges { count, a, b: Uint32Array,
          vertStart: Uint32Array(E+1), xz: Float32Array      all vertices, both ends included
          cum: Float32Array(vertCount)                        metres from node a at each vertex
          length: Float32Array, width: Float32Array (m),
          cls, lanesF, lanesB, speed: Uint8Array, name: Uint16Array, flags: Uint16Array, level: Int8Array,
          ctl: Uint8Array(2E)                                 by directed edge: ctl[2e] = ctlF, ctl[2e+1] = ctlR
          signal: Int32Array(2E)                              by directed edge: 4·signal + group, or −1
          yStart: Int32Array(E)                               index of the edge's first height in y, or −1
          y: Float32Array }
  names: string[]
  turns: Uint32Array                                          pairs (deFrom, deTo), sorted
  controls  { count, de: Uint32Array, s: Float32Array, kind: Uint8Array }
  signals   { count, kind: Uint8Array, ref: Uint32Array, appStart: Uint32Array(S+1),
              de: Uint32Array, group: Uint8Array }
  crossings { count, edge: Uint32Array, s: Float32Array, flags: Uint8Array,
              signal: Int32Array (−1 or signal index), edgeStart: Uint32Array(E+1) }
  busStops  { count, edge: Uint32Array, s: Float32Array, flags: Uint8Array, edgeStart: Uint32Array(E+1) }
  rail      { count, vertStart, xz, y, cum: Float32Array, length: Float32Array,
              stations { count, track: Uint8Array, s: Float32Array, name: Uint16Array } }

  edgesNear(x, z, r) · nearestEdge(x, z, opts) · nodeNear(x, z) · route(from, to, opts)
  pointAlong(edge, s, out) → out = [x, z, heading]      heightAlong(edge, s) → m
  turnAllowed(deFrom, deTo) → boolean
}
```

`crossings.edgeStart` and `busStops.edgeStart`: the records of edge e are
`edgeStart[e] … edgeStart[e+1] − 1` (the columns are sorted by edge). `heightAlong`
interpolates `y` linearly in arc length when `yStart[e] ≥ 0` and is `heightAt` of
`pointAlong` otherwise. The loader adds `controls.deStart: Uint32Array(2E + 1)` (the
control records of directed edge `de` are `deStart[de] … deStart[de + 1] − 1`). All
methods, with their options, are documented in `docs/systems/world.md`. `route`
returns null only when no route exists; an end that does not exist throws
`RangeError` and a malformed one `TypeError` (DESIGN.md 5.9).

```js
function decodeGraph(j) {                                   // shared by roads.json and paths.json
  const e = j.edges, N = j.nodes.xz, E = e.a.length, k = 0.1;
  const vertStart = new Uint32Array(E + 1);
  for (let i = 0; i < E; i++) vertStart[i + 1] = vertStart[i] + e.n[i] + 2;
  const V = vertStart[E], xz = new Float32Array(2 * V), cum = new Float32Array(V), length = new Float32Array(E);
  for (let i = 0, p = 0; i < E; i++) {                      // p = next interior vertex in e.xz
    let X = N[2 * e.a[i]], Z = N[2 * e.a[i] + 1], len = 0, v = vertStart[i];
    xz[2 * v] = X * k; xz[2 * v + 1] = Z * k;
    for (let m = 1; m <= e.n[i] + 1; m++) {
      const last = m > e.n[i];
      const nx = last ? N[2 * e.b[i]] : X + e.xz[2 * p], nz = last ? N[2 * e.b[i] + 1] : Z + e.xz[2 * p + 1];
      if (!last) p++;
      len += Math.hypot(nx - X, nz - Z) * k; X = nx; Z = nz;
      xz[2 * (v + m)] = X * k; xz[2 * (v + m) + 1] = Z * k; cum[v + m] = len;
    }
    length[i] = len;
  }
  const yStart = new Int32Array(E).fill(-1), y = new Float32Array(e.y.length);
  for (let q = 0, p = 0; q < e.yEdge.length; q++) {
    yStart[e.yEdge[q]] = p;
    for (let m = 0, h = 0, c = e.n[e.yEdge[q]] + 2; m < c; m++, p++) { h = m ? h + e.y[p] : e.y[p]; y[p] = h * k; }
  }
  return { nodeXZ: decodePoints(N, 0, 0, k), vertStart, xz, cum, length, yStart, y };
}
```

`loadRoads` then copies the plain columns into their typed arrays, fills
`ctl[2e] = ctlF[e]` and `ctl[2e + 1] = ctlR[e]`, builds `adj` (directed edge `2e` is
listed at node `a`; `2e + 1` is listed at node `b` unless the edge is one-way) and
`degree` (incident edge ends, whatever their direction), fills `signal` from the
junction signals and `crossings.signal` from the crossing signals, prefix-sums
`edgeStart`, and decodes `rail` with `decodeLines` / `decodeRuns` (origin 0, k 0.1).

## 9. `paths.json`

The pedestrian graph. Same structure and decoding as the road graph, world
decimetres.

```json
{"v":1,
 "nodes":{"xz":[…]},
 "edges":{"a":[…],"b":[…],"n":[…],"xz":[…],"kind":[…],"width":[…],"ref":[…],"yEdge":[…],"y":[…]}}
```

| column | type | per | meaning |
|---|---|---|---|
| `nodes.xz` | i32 | node ×2 | world dm, absolute; nodes sorted by `Z`, then `X` |
| `a`, `b`, `n`, `xz` | | edge | exactly as in 8.2. An edge is stored from its lower to its higher node id (`a < b`); edges sorted by `(a, b)`, then canonically (14) |
| `kind` | u8 | edge | `pathKind` id |
| `width` | u8 | edge | walkable width in dm (8…120) |
| `ref` | sparse i32 | | `[edge, crossing index, …]` into `roads.json` `crossings`; present for every edge of kind `crossing`; default −1 |
| `yEdge`, `y` | u32, i16 | | as in 8.2: per-vertex heights for edges that run on a deck (footbridges, piers) or lead up to one (stairs) |

- Walking height is `heightAt` plus the `raise` of the surface underfoot, except on
  edges listed in `yEdge`.
- An `underpass` edge is walked and drawn as an at-grade crossing (DESIGN.md 5.8
  case 3); it has a `ref` when it crosses a road and none when it crosses the railway.
- Path edges are two-way.
- A `steps` edge at the `stairs` end of a foot deck follows the flight the runtime
  builds there (7.10): from the deck end straight outwards along the deck axis to the
  ground behind the last tread, with `y` from the deck height down to the ground.
- No path edge passes through a solid building.

Example: path edge 20311: `a 15102`, `b 15103`, `n 1`, `xz [84, 3]`, `kind 0`,
`width 18`; nodes 15102 and 15103 are at `[−4301, −4012]` and `[−4130, −4010]` →
a 1.8 m pavement from (−430.1, −401.2) through (−421.7, −400.9) to (−413.0, −401.0),
17.11 m long, at terrain height + 0.12 m.

Decoded shape, from `await world.loadPaths()` (then also `world.paths`):

```
PedGraph {
  nodes { count, xz: Float32Array(2N), adjStart: Uint32Array(N+1), adj: Uint32Array }   2e + dir, both directions
  edges { count, a, b: Uint32Array, vertStart, xz, cum, length: Float32Array,
          kind: Uint8Array, width: Float32Array (m), ref: Int32Array (−1 = none),
          yStart: Int32Array, y: Float32Array }
  edgesNear · nearestEdge · nodeNear · route · pointAlong · heightAlong     as for roads
}
```

```js
async function loadPaths(world, fetchJson, baseUrl) {
  const j = await fetchJson(baseUrl + 'paths.json');
  if (j.v !== 1) throw new Error('paths.json version');
  const g = decodeGraph(j), E = j.edges.a.length, N = j.nodes.xz.length / 2;
  const adjStart = new Uint32Array(N + 1), adj = new Uint32Array(2 * E);
  for (let i = 0; i < E; i++) { adjStart[j.edges.a[i] + 1]++; adjStart[j.edges.b[i] + 1]++; }
  for (let i = 0; i < N; i++) adjStart[i + 1] += adjStart[i];
  const fill = adjStart.slice(0, N);                         // next free slot per node
  for (let i = 0; i < E; i++) { adj[fill[j.edges.a[i]]++] = 2 * i; adj[fill[j.edges.b[i]]++] = 2 * i + 1; }
  world.paths = { nodes: { count: N, xz: g.nodeXZ, adjStart, adj },
    edges: { count: E, a: Uint32Array.from(j.edges.a), b: Uint32Array.from(j.edges.b), vertStart: g.vertStart,
             xz: g.xz, cum: g.cum, length: g.length, kind: Uint8Array.from(j.edges.kind),
             width: scaled(j.edges.width, 0.1), ref: sparse(j.edges.ref, E, -1, Int32Array),
             yStart: g.yStart, y: g.y } };
  return world.paths;                                       // the loader adds the spatial index and methods
}
```

## 10. `far/f_{cx}_{cz}.json`

Far buildings of one chunk: one simplified outline per building mass. All numbers
are **integer metres**; coordinates are chunk-local (2.1).

```json
{"v":1,"cx":2,"cz":2,
 "tiles":[…],"n":[…],"xz":[…],"base":[…],"height":[…],"tone":[…],"area":[…]}
```

| column | type | per | range | meaning |
|---|---|---|---|---|
| `tiles` | u16 | tile ×4 | | flat rows `[ix, iz, start, count]`: the records of tile (ix, iz) are `start … start + count − 1`. Only tiles with records; rows sorted by `iz`, then `ix`; ranges consecutive and covering all records |
| `n` | u8 | mass | 3…8 | vertex count of the outline (one outer ring, no holes) |
| `xz` | i16 | vertex ×2 | about −300…2800 | chunk-local metres; per ring first vertex absolute, then deltas; orientation, closure and start vertex as in 2.4 |
| `base` | i16 | mass | | ground height, metres above sea level (rounded down) |
| `height` | u8 | mass | 2…255 | metres from `base` to the top of the prism (eave plus half the roof rise): the rounded height of the top minus the stored `base`, so that `base + height` is the top to the nearest metre |
| `tone` | u8 | mass | | `palette` id of the mass |
| `area` | u16 | mass | 20…65535 | footprint area of the mass in m², clamped |

- A mass belongs to the tile that holds its centroid, so its outline may reach
  beyond the chunk. Masses below `constants.farMinArea` and canopies are omitted.
- No record tells the roof type, and the format has no bit for it: the runtime tells flat
  from pitched roofs by the height and area of the prism.
- **[D 15]** Within a tile, records are sorted by `area` DESCENDING, so a tier's
  area threshold (DESIGN.md Appendix A.5) selects a prefix of each tile's range.
- The runtime sinks bases by 2 m and writes the per-vertex tile index
  (`ix + tilesX·iz`) itself (DESIGN.md 4.8).

Example (chunk 2_2 of the real world: `xc0 = −6500 + 2·2500 = −1500`,
`zc0 = −7000 + 2·2500 = −2000`): `tiles` row `[12, 13, 0, 214]`, and the first
record `n 4`, `xz [1112,1588, 0,14, 11,0, 0,−14]`, `base 14`, `height 11`, `tone 2`,
`area 154` → the largest mass of tile 12_13, a rectangle with chunk-local corners
(1112,1588) (1112,1602) (1123,1602) (1123,1588) = world (−388, −412) (−388, −398)
(−377, −398) (−377, −412), starting at its north-west corner (smallest z, then
smallest x) and counter-clockwise from above; ground 14 m, top 25 m, yellow palette,
154 m².

Decoded shape, from `world.loadFarChunk(cx, cz)` (an empty FarChunk when the chunk has
no file):

```
FarChunk { cx, cz, count,
           tiles: Uint16Array(4·T)       rows [ix, iz, start, count]
           vertStart: Uint32Array(count+1), xz: Float32Array   world metres, stride 2
           base, top: Float32Array       metres above sea level (top = base + height)
           tone: Uint8Array, area: Uint16Array }
```

```js
async function loadFarChunk(world, cx, cz, fetchJson, baseUrl) {
  const empty = { n: [], xz: [], tiles: [], base: [], height: [], tone: [], area: [] };
  const j = world.farSet.has(cx + '_' + cz) ? await fetchJson(`${baseUrl}far/f_${cx}_${cz}.json`) : empty;
  const span = world.manifest.chunkTiles * world.tileSize;
  const g = decodeLines(j.n, j.xz, world.bounds.xMin + span * cx, world.bounds.zMin + span * cz, 1);
  const base = scaled(j.base, 1), top = new Float32Array(g.count);
  for (let i = 0; i < g.count; i++) top[i] = j.base[i] + j.height[i];
  return { cx, cz, count: g.count, tiles: Uint16Array.from(j.tiles), vertStart: g.vertStart, xz: g.xz,
           base, top, tone: Uint8Array.from(j.tone), area: Uint16Array.from(j.area) };
}
```

(`decodeLines` serves because every far ring is a single outer ring.)

## 11. `places.json`

Zones, landmarks, facilities and anchors. World decimetres. The file is small; it
uses the same columns, with string columns for ids and names.

```json
{"v":1,
 "zones":{"name":[…],"kind":[…],"label":[…],"area":[…],"rings":[…],"n":[…],"xz":[…]},
 "landmarks":{"id":[…],"kind":[…],"name":[…],"xz":[…],"radius":[…]},
 "facilities":{"kind":[…],"xz":[…],"heading":[…]},
 "anchors":{"id":[…],"kind":[…],"type":[…],"xz":[…],"heading":[…],"zone":[…],"y":[…]}}
```

### 11.1 `zones`

| column | type | per | meaning |
|---|---|---|---|
| `name` | string | zone | the name shown on the HUD |
| `kind` | u8 | zone | `zoneKind` id |
| `label` | i32 | zone ×2 | label point (the division point), world dm |
| `area` | u32 | zone | area of the full, unclipped division polygon in units of 100 m²; 0 for a point zone, at least 1 for a zone with a polygon however small |
| `rings` | u16 | zone | number of rings of this zone in `n`; 0 = a point zone (no polygon) |
| `n` | i16 | ring | signed vertex count (2.4): positive starts a new polygon of the zone, negative is a hole of it |
| `xz` | i32 | vertex ×2 | world dm, rings as in 2.4; polygons clipped to the world rectangle and simplified to 2 m |

Zones are sorted by `kind`, then `name`, then `label` (`X`, then `Z`); the polygons of
a zone by their first vertex (`z`, then `x`). `world.zoneAt(x, z)`, exactly:

1. among zones with `rings > 0` whose kind is not `fallback` and whose polygons
   contain the point (even-odd over all rings of the zone): the one with the smallest
   `area`, ties to the lower index;
2. else the point zone (`rings = 0`) whose `label` is nearest, if within
   `constants.zonePointRadius`;
3. else, among `fallback` zones containing the point, the one with the smallest area;
4. else `null`.

**[D 16]** Step 3 exists because the county polygon contains every land point and
would otherwise always win over the point zones. For the same reason the parish polygons
(Cascais e Estoril, Alcabideche, …), which cover several towns each, have kind `county`.

Example: `name "Monte Estoril"`, `kind 3`, `label [20510, −3320]`, `area 4201`,
`rings 1`, and in `n`/`xz` one ring `n 5`,
`xz [21990,−7530, −5770,590, −310,3980, 3620,2870, 4410,−2260]` → a neighbourhood
of 0.420 km² labelled at (2051.0, −332.0), bounded by (2199.0, −753.0)
(1622.0, −694.0) (1591.0, −296.0) (1953.0, −9.0) (2394.0, −235.0): from its
northernmost vertex west, down the west side, east along the south and back north —
counter-clockwise from above.

### 11.2 `landmarks`

| column | type | meaning |
|---|---|---|
| `id` | string | stable content id, `[a-z0-9_]+`, unique |
| `kind` | u8 | `landmarkKind` id |
| `name` | string | public place name; `""` when the kind is `generic` |
| `xz` | i32 ×2 | reference point, world dm |
| `radius` | u16 | metres: the extent used for "at the landmark" tests and map labels |

Sorted by `id`. The buildings of a landmark are the `bld` records whose `ref` is its
index (7.5). Curation notes stay in the pipeline's sources and are not shipped.

Example: `id "boca_do_inferno"`, `kind 0`, `name "Boca do Inferno"`,
`xz [−8870, 9550]`, `radius 60` → a cape-kind natural landmark at (−887.0, 955.0).
A casino would be `id "casino"`, `kind 8`, `name ""`.

### 11.3 `facilities`

| column | type | meaning |
|---|---|---|
| `kind` | u8 | `facilityKind` id |
| `xz` | i32 ×2 | world dm: the public access point (entrance side, on public ground) |
| `heading` | u16 | degrees: from the access point towards the facility |

Sorted by `kind`, then `Z`, then `X`. No names. Example: `kind 3`, `xz [10420, −15930]`,
`heading 270` → a fuel station whose forecourt entrance is at (1042.0, −1593.0); the
station lies to the west of that point.

### 11.4 `anchors`

| column | type | meaning |
|---|---|---|
| `id` | string | stable content id `kind.name` (`spawn.default`); unique; the prefix equals the kind's name |
| `kind` | u8 | `anchorKind` id |
| `type` | u8 | `meetType` id; 0 unless the kind is `meet` |
| `xz` | i32 ×2 | world dm |
| `heading` | u16 | degrees: the facing of whatever is placed there |
| `zone` | i16 | index into `zones` (the result of `zoneAt` at build time); −1 = none |
| `y` | sparse i16 | `[anchor, dm above sea level, …]` for anchors on a deck; default `heightAt` |

Sorted by `id`. A `spawn`, `respawn` or `meet` anchor has 2 m of clear ground around it
and may lie under a canopy, never inside a solid building (DESIGN.md 5.7). Example:
`id "spawn.default"`, `kind 0`, `type 0`, `xz [1850, −640]`,
`heading 215`, `zone 3`, no `y` → the new-game start at (185.0, −64.0), facing
south-west, in `zones.name[3]`, standing on the terrain.

### 11.5 Decoded shape: `world.places`

```
places.zones      { count, name: string[], kind: Uint8Array, label: Float32Array(2n), area: Float32Array (m²),
                    ringStart: Uint32Array(n+1)   zone → its rings
                    hole: Uint8Array(rings)       1 = hole of the nearest preceding non-hole ring
                    vertStart: Uint32Array(rings+1), xz: Float32Array, bbox: Float32Array(4n) }
places.landmarks  { count, id: string[], kind: Uint8Array, name: string[], xz, y, radius: Float32Array,
                    index: Map<id, i> }
places.facilities { count, kind: Uint8Array, xz, y, heading: Float32Array }
places.anchors    { count, id: string[], kind: Uint8Array, type: Uint8Array, xz, y, heading: Float32Array,
                    zone: Int16Array, index: Map<id, i> }
world.anchor(id)  → { id, kind, type, x, y, z, heading, zone } | null
                    kind and type as class NAMES, heading in radians, zone as the zone's name or null
```

```js
function decodePlaces(j, world) {
  const z = j.zones, Z = z.name.length, k = 0.1, deg = Math.PI / 180;
  const ringStart = prefix(z.rings), R = z.n.length, vertStart = new Uint32Array(R + 1);
  const xz = new Float32Array(z.xz.length), hole = new Uint8Array(R);
  for (let r = 0, v = 0; r < R; r++) {
    hole[r] = z.n[r] < 0 ? 1 : 0;
    for (let i = 0, m = Math.abs(z.n[r]), X = 0, Y = 0; i < m; i++, v++) {
      X = i ? X + z.xz[2 * v] : z.xz[2 * v]; Y = i ? Y + z.xz[2 * v + 1] : z.xz[2 * v + 1];
      xz[2 * v] = X * k; xz[2 * v + 1] = Y * k;
    }
    vertStart[r + 1] = vertStart[r] + Math.abs(z.n[r]);
  }
  const pts = (s) => { const p = decodePoints(s.xz, 0, 0, k); return { xz: p, y: groundY(world, p, s.y || []) }; };
  const a = j.anchors, f = j.facilities, l = j.landmarks;
  return {
    zones: { count: Z, name: z.name, kind: Uint8Array.from(z.kind), label: decodePoints(z.label, 0, 0, k),
             area: scaled(z.area, 100), ringStart, hole, vertStart, xz },          // + bbox
    landmarks: { count: l.id.length, id: l.id, kind: Uint8Array.from(l.kind), name: l.name, ...pts(l),
                 radius: scaled(l.radius, 1), index: new Map(l.id.map((id, i) => [id, i])) },
    facilities: { count: f.kind.length, kind: Uint8Array.from(f.kind), ...pts(f), heading: scaled(f.heading, deg) },
    anchors: { count: a.id.length, id: a.id, kind: Uint8Array.from(a.kind), type: Uint8Array.from(a.type), ...pts(a),
               heading: scaled(a.heading, deg), zone: Int16Array.from(a.zone),
               index: new Map(a.id.map((id, i) => [id, i])) } };
}
```

## 12. `chart.json`

The base of the tile map and the full map. World decimetres, simplified to 2 m. At
most 400 KB.

```json
{"v":1,
 "land":{"n":[…],"xz":[…]},
 "beach":{"n":[…],"xz":[…]},
 "depth":{"level":[…],"n":[…],"xz":[…]}}
```

| column | type | per | meaning |
|---|---|---|---|
| `land.n`, `land.xz` | i16, i32 | ring | land polygons (mainland and islets) clipped to the world rectangle; rings as in 2.4 (holes = enclosed sea, normally none) |
| `beach.n`, `beach.xz` | i16, i32 | ring | beach polygons (surface classes `sand` and `dune` at the shore); rings as in 2.4 |
| `depth.level` | i16 | line | depth of the contour in dm: −20, −50 or −100 |
| `depth.n`, `depth.xz` | u16, i32 | line | contour polylines (2.5); a closed contour repeats its first vertex |

Land rings are sorted by area descending, beaches by area descending, contours by
`level` descending (−20 first), then canonically. A beach "at the shore" is a `sand` or
`dune` surface polygon that comes within 40 m of a sea node and measures at least
100 m²; islets below 25 m² and contours shorter than 20 m are left out. `assemble`
derives all three sections from the land polygons, the `surf` records and the height
grid; a `chart` stage may hand over better ones (`tools/pipeline/RECORDS.md`). Roads,
railway and street names for
the maps come from `roads.json`; buildings from the loaded tiles and, on the full map
beyond them, from the far chunks (10).

Example: `depth`: `level −50`, `n 3`, `xz [−21500, 19000, 4000,600, 3900,−900]` → the
5 m depth contour through (−2150.0, 1900.0) (−1750.0, 1960.0) (−1360.0, 1870.0).
`land`: `n 4`, `xz [−31250,14820, −60,90, 110,40, 30,−120]` → an islet with corners
(−3125.0, 1482.0) (−3131.0, 1491.0) (−3120.0, 1495.0) (−3117.0, 1483.0),
counter-clockwise from above.

Decoded shape, from `world.loadChart()`:

```
Chart { land:  { count, ringStart, vertStart, xz }        rings (2.11)
        beach: { count, ringStart, vertStart, xz }
        depth: { count, level: Float32Array (m, negative), vertStart, xz } }
```

```js
async function loadChart(world, fetchJson, baseUrl) {
  const j = await fetchJson(baseUrl + 'chart.json');
  if (j.v !== 1) throw new Error('chart.json version');
  return { land: decodeRings(j.land.n, j.land.xz, 0, 0, 0.1),
           beach: decodeRings(j.beach.n, j.beach.xz, 0, 0, 0.1),
           depth: { ...decodeLines(j.depth.n, j.depth.xz, 0, 0, 0.1), level: scaled(j.depth.level, 0.1) } };
}
```

## 13. Validation

The `assemble` stage checks all of this on the files it has just written (by reading
them back and decoding them) and fails, writing nothing usable, when any rule is
broken. The same checks run on the fixture in `tests/unit/`. Byte sizes: 1 KB = 1000
bytes, 1 MB = 10⁶ bytes, 1 MiB = 2²⁰ bytes.

There are two validators, which share no code with each other, with the encoder or
with the loader: `tools/pipeline/common/validate.py`
(`.venv/bin/python -m tools.pipeline.common.validate <data root>`), which `assemble`
runs, and `tests/lib/validate-world.mjs` (`node tests/lib/validate-world.mjs
<data root> [--all]`; `validateWorld(root, { all?, gameDesign? })`), which the unit
tests and `tools/pipeline/check_with_loader.mjs` run. The second lists at most 20
errors per rule, every one with `--all`, and names every rule it left out.

- **Real world.** Rules marked "real world" apply only to a world whose
  `manifest.name` is `costa-do-sol`. The fixture and every test world skip them.
- **Partial worlds.** A world that has nothing of a kind skips the rules about it, so
  that the output of a few pipeline stages can be validated without filtering: without
  road edges, the roundabout count and every comparison of a `road` deck with its edge
  (existence, flag, position, heights, cuts at road nodes); without anchors, the anchor
  list of `docs/GAME_DESIGN.md`.
- **Tolerances.** Stored values are rounded to 1 dm, so a rule stated in centimetres on
  the unrounded world is checked on the stored values with the rounding added: for
  abutment heights 0.05 m becomes 0.06 m (13.5).

### 13.1 Files and budgets (DESIGN.md Appendix A.9)

- The data root holds exactly: `manifest.json`, the three `terrain/` files named in
  the manifest, `roads.json`, `paths.json`, `places.json`, `chart.json`, one tile file
  per pair in `manifest.tiles` and one far file per pair in `manifest.far`. No other
  file, no other extension than `.json`, `.png`, `.webp`, `.jpg`.
- At most **420 files** and **48 MiB** (50 331 648 bytes) in total; **no file over
  4 MiB** (4 194 304 bytes) except `height.png`.
- Every tile file ≤ **600 KB** (600 000 bytes): failure. All tile files together over
  25 MB: warning.
- `height.png` ≤ 6 MiB (6 291 456 bytes; a warning above 4 MiB); the overview ≤ 1.2 MB; `chart.json` ≤ 400 KB; all far chunks
  together ≤ 4 MB.
- A tile file exists exactly when the tile has at least one record; a far file
  exactly when the chunk has at least one mass.
- No string appears in any tile or far file. `places.json` holds no name that came
  from `places/place` or from a building.

### 13.2 Manifest

- `format = 1`; the width and the depth of `world` are multiples of `tileSize` (its
  bounds need not be); `tilesX`, `tilesZ`, `chunksX`, `chunksZ`, `grid.w`, `grid.h`
  equal the formulas of 3.1; `xMin < xMax`, `zMin < zMax`.
- `tiles` and `far` are sorted, without duplicates, in range, and equal the files
  present. `counts` and `max` equal what the files contain.
- Every enumeration of 3.2 is present; `id` equals the index; names are unique within
  an enumeration and match `[a-z][A-Za-z0-9]*`. `surface` has the 26 names of 3.2 in
  order. Names referenced by other entries exist (`buildingKind.roof`,
  `deckKind.surface`). `constants.kerbHeight = surface[pavement].raise`.
- `build` equals the hash of 14.

### 13.3 Rasters

- PNG structure as in sections 4 and 6: signature, `IHDR` with the stated size, bit
  depth 8, colour type 2 (`height.png`) or 6 (`backdrop.png`), interlace 0; only
  `IHDR`, `IDAT`, `IEND`; valid CRCs; the inflated size is exactly
  `h·(1 + w·channels)`.
- `height.png`: every `B ≤ 25`; `B = 1` exactly where `v ≤ v0 − 1`; no `v = v0`
  ("no land cell ≤ 0 and no sea cell ≥ 0"); every `v ≥ 4250` (−15 m, the deepest sea).
- `backdrop.png`: every `A = 255`; every `B` is 0 or 255; `B = 0` exactly where
  `v = 4750`; land `v ≥ 5001`.
- The overview has the size the manifest states.

### 13.4 Columns and geometry (every JSON file)

- **Key order** (rule `2.3 json`): in every file, every section and every class entry
  the keys stand in the order this document lists them. Keys the document does not
  know are ignored; a missing key is an error of its own.
- Every column named in this document is present, is an array of integers (or of
  strings where stated) within its type's range, and has the length its neighbours
  imply: one entry per record for per-record columns; `Σ|n|` pairs in `xz`; `Σ n`
  values in a per-vertex `y`.
- Class ids are below the length of their enumeration; flag columns use only defined
  bits.
- `q` has four entries that sum to the record count, and every record lies in the
  quadrant its position in the section implies (points and centroids by the formula
  of 2.1; polyline vertices inside the closed quadrant rectangle).
- Rings: `|n| ≥ 3`; a hole never comes first; no zero-length edge; outer rings have
  `A_xz < 0`, holes `A_xz > 0`; each ring starts at its canonical vertex; rings are
  simple; holes lie inside their outer ring; area ≥ 0.05 m².
- Polylines: `n ≥ 2`; no zero-length segment; a repeated vertex only as the closing
  vertex of a loop.
- Sparse columns: even length, indices strictly ascending and below the record count.
- Sort orders stated in sections 7–12 hold. Five orders are rules for the writer only
  (14) and are not checked, because no reader depends on them: the order of `names`,
  of signals and their approaches, of rail tracks and stations, of the polygons within
  a zone, and `a < b` on path edges.

### 13.5 Tiles

- `v = 1`; `ix`, `iz` match the file name. Coordinates within the ranges of the
  tables in section 7.
- `surf`: no class 1; every polygon intersects the tile rectangle.
- `kerbs`: for every kerb a `surf` polygon of class `pavement` lies on its left.
- `marks`: `edge` exists; `0 ≤ s0 ≤ s1 ≤` edge length (in dm, rounded up); the shape
  rules of 7.4 (`line`: `s0 < s1`, `dir = 0`; `band`: `s0 < s1`, `o0 < o1`; `symbol`:
  `s0 = s1`, `o0 = o1`); `|o| ≤` half the edge width + 1 m.
- `bld`: at most 512 vertices per building; `party` has exactly `Σ ceil(V/32)` words
  and no bit at or above V is set; `mass < counts.masses`; all records of a mass (in
  all tiles) agree in `kind` and `palette` and — annexes aside — in `floors`, `roof`
  and `style`; an annex has `floors` 1, roof `flat` and style `blank`; `floors = 0`
  exactly for kind `canopy`; `ref` is present exactly for records with flag
  `landmark` or `venue` (never both) and is a valid index; every
  party edge has another footprint of the same mass within 0.3 m of its midpoint, on
  the stored coordinates (7.5);
  no bounding box above 240 m.
- `props`: `ref` only on types whose `propType.ref` is not `none`, and valid for it.
- `decks`: `ends` uses defined ids; the centreline of an `abutment` end of a `road`,
  `rail` or `foot` deck lies on the terrain over its last `deckAbutment` metres
  (`pier` decks are exempt: a pier is flat at `pierHeight` and its landward end is an
  `abutment` wherever it meets the land). The tolerance is ± 0.05 m on unrounded
  heights. Deck heights are stored in whole decimetres and terrain heights in steps
  of 0.02 m, so the check on the stored values allows 0.06 m against `heightAt`
  along the centreline. Where a quadrant line or tile border cuts a deck inside its
  abutment metres (7.10), the rule holds for those metres on BOTH pieces: on the
  piece with the `abutment` end as far as it reaches, and on the other piece from its
  `cut` end to the end of the edge. A `cut` end lies on a quadrant line or tile
  border, or at a road node, and has a matching piece on the other side with the same
  vertex and height — except on the world border, where the deck simply ends (2.7).
  `pier` decks have `y = pierHeight` throughout; a `road` deck's `edge` exists and
  carries flag `bridge` or `level ≠ 0`.
- `rail`: `track` exists; `s0` matches the position of the first vertex on that track
  within 0.2 m.
- Parking slots and props with a `y` lie on a deck (within its width) or on water.

### 13.6 Graphs

- Nodes lie inside the world rectangle and are sorted; no two nodes coincide.
- `a`, `b` valid and different; `lanesF ≥ 1`; `lanesB = 0` exactly with flag `oneway`;
  flag `roundabout` implies `oneway`; flag `narrow` implies `lanesF = lanesB = 1`.
- `ctlF`, `ctlR` follow the rule of 8.2: `noEntry` exactly for the reverse of a
  one-way edge; `end` exactly at nodes of degree 1 or with flag `worldEdge` or
  `garage` (a flag that only dead-end portals carry, 8.2); `signal` exactly for the
  other approaches of junction signals, ring nodes included; `roundabout` exactly for
  non-ring approaches to a node with flag `ring` that no junction signal governs.
- `yEdge` is ascending and lists exactly the edges with flag `bridge` or `level ≠ 0`;
  `y` has `Σ (n + 2)` values.
- `names[0] = ""`; every `name` index is valid; names are unique.
- `turns`: both directed edges exist and are permitted directions; `deTo` leaves the
  node at which `deFrom` arrives.
- `controls`: `de` is a permitted direction; `kind` is 2 or 3; `s` within the edge;
  the `ctl` of `de` agrees (8.4).
- `signals`: `ref` valid for its kind; a junction signal lists exactly the permitted
  arriving directed edges of its node; groups are 0 or 1; a crossing signal's
  crossing has flag `signal`, and each such crossing has exactly one signal.
- `crossings`, `busStops`: edge exists, `s` within the edge, sorted.
- Real world (DESIGN.md 5.6): at least 170 roundabout rings; skipped in a world
  without road edges. Every world: no two-way roundabout edge (flag `roundabout`
  implies `oneway`, above).
- `rail`: track vertices inside the world rectangle; stations reference a track and
  an `s` within it.
- `paths.json`: the same structural rules; every edge of kind `crossing` has a `ref`
  to an existing crossing; `yEdge` rules as above.

### 13.7 Places, far chunks, chart

- Anchor and landmark ids are unique and match `[a-z0-9_.]+`; an anchor id starts
  with its kind's name and a dot; `type ≠ 0` exactly for kind `meet`; `zone` is −1 or
  a valid index and equals `zoneAt` of the anchor. Real world: every anchor of
  `docs/GAME_DESIGN.md` section 9 is present (skipped in a world without anchors); no
  `meet` anchor lies on surface class `garden`.
- No `spawn`, `respawn` or `meet` anchor lies inside the footprint of a solid building.
  A canopy is not solid (`buildingKind.solid`): an anchor may lie under one.
- Every `spawn`, `respawn` and `meet` anchor has 2 m of clear ground (rule `13.7 clear
  ground`): no solid prop, trunk, barrier, wall of a solid building or parking slot
  within 2 m of it, measured to the surface of the thing (collider shape, trunk radius
  × scale, half the barrier thickness, slot rectangle). Both positions are rounded to
  1 dm, so the check on the stored values allows 0.1 m. Only what reaches into the 2 m
  above the anchor counts, not what stands on or under another deck. Things in a tile
  that is not part of the data are not looked for.
- A landmark's `name` is `""` exactly when its kind is `generic`.
- Zones: `rings` sums to the length of `n`; a zone's first ring is not a hole;
  `area = 0` exactly when `rings = 0` (so a polygon zone has `area ≥ 1`).
- Far chunks: `cx`, `cz` match the file name; `tiles` rows are sorted, lie in this
  chunk, and their ranges are consecutive from 0 and cover all records; `3 ≤ n ≤ 8`;
  `area ≥ farMinArea`, descending within a tile; `tone` valid.
- Chart: `level` ∈ {−20, −50, −100}; rings and lines inside the world rectangle.

### 13.8 Cross-file

- Every edge id, directed edge id, crossing index, signal reference, track index,
  landmark index and anchor index used in one file exists in the file it points to.
- Every tile `rail` piece lies on its track; every `road` deck lies on its edge
  (within 0.3 m) and has the heights of that edge's `y`, apart from the last `deckAbutment`
  metres at an `abutment` end, which lie at terrain height: on the neighbouring edge
  when the deck reaches the end of its edge, on the same edge when it ends inside it.
  Where a quadrant line or tile border cuts the deck inside those metres, BOTH pieces are
  exempt from the on-edge rule there: the piece with the `abutment` end over
  its whole abutment length, and the other piece from its `cut` end, which lies
  past the end of the edge, back to the end of the edge; those metres are checked
  against the terrain instead (13.5). Skipped in a world without road edges.

## 14. Determinism

Running the pipeline twice on the same inputs with the same `.venv` produces a
byte-identical data root. A pipeline unit test assembles twice and compares
`manifest.build`. Identity is promised for one environment only: the deflate stream of
a PNG, and through it `manifest.build`, depends on the zlib build that wrote it, while
the decoded pixels do not. Rules that make this hold:

1. **No ambient input:** no clock, no random numbers, no host name, no absolute path,
   no environment-dependent locale in any output. Procedural choices derive from
   hashes of coordinates.
2. **No unordered iteration:** every collection is sorted by an explicit key before
   it is written or numbered. Never rely on `dict`/`set` order or on the order in
   which parallel workers finish.
3. **One rounding rule:** `qk(v) = floor(v·k + 0.5)`, applied once, at the moment a
   value becomes an integer. Cut vertices are rounded once and the same integers are
   written to both pieces.
4. **Canonical order of records.** Sections are ordered by the keys stated in
   sections 7–12 (tile sections: quadrant first). Records equal in those keys are
   ordered by their first vertex (`z`, then `x`), then by vertex count (for a polygon:
   of all its rings together), then by their remaining integers in column order.
   Specifically:
   `surf` (layer, class); `kerbs`, `barriers`, `decks` (quadrant, type or kind);
   `marks` (quadrant, edge, `s0`, type, `o0`); `bld` (quadrant, mass);
   `trees`, `props`, `parking` (quadrant, class column, `z`, `x`);
   `rail` (quadrant, track, `s0`).
   In `roads.json`: `names` in the order of first use, by the edges in id order and
   then by the stations; signals by (`kind`, `ref`) and the approaches of a signal by
   `de`; rail tracks by first vertex; stations by (`track`, `s`). In `paths.json`:
   every edge from its lower to its higher node id. In `places.json`: the polygons of
   a zone by their first vertex.
5. **Canonical rings:** orientation as in 2.4, start vertex = smallest `z`, then
   smallest `x`.
6. **Ids:** mass ids number the masses by (tile `iz`, tile `ix` of the mass centroid,
   centroid `Z`, centroid `X`). The centroid of a mass is the area-weighted centroid
   of its stored footprints, holes subtracted, rounded to 1 dm. Node ids, edge ids and
   all record indices follow from the sort orders above.
7. **JSON:** exactly the serialisation of 2.3 — fixed key order, integers in minimal
   form, UTF-8, no whitespace, no trailing newline. In `manifest.json` a fraction is
   written as the shortest decimal that reads back to the same double.
8. **PNG:** only `IHDR`, one `IDAT`, `IEND`. Each row is filtered with the filter
   type (0–4) that minimises the sum of absolute values of the filtered bytes taken
   as signed, ties to the lower type; the stream is deflated with zlib level 9,
   default strategy, window 15.
9. **WebP:** `quality 80, method 6`, no metadata, written by the Pillow of the pinned
   `.venv`.
10. **`build`:** list every file under the data root except `manifest.json`, sorted
    by relative path as bytes; concatenate, for each, `path + "\n" + sha256hex(bytes)
    + "\n"`; `build` is the first 16 hex digits of the SHA-256 of that text. The
    manifest is written last.

## 15. Fixture world

`tests/fixtures/world/` holds a hand-made world in exactly this format: 1000 × 1000 m,
2 × 2 tiles, one chunk. The wave-0 task writes its generator (a script outside the
data root) and commits the output; the generator needs nothing beyond zlib,
follows sections 13 and 14, and its `classes` object is the table of 3.2 verbatim, so
code written against the fixture runs on the real world. Everything below is in world
metres. Street and zone names are invented.

The generator is `node tools/fixture/generate.mjs [dir]`; its tables are
`tools/fixture/content.mjs`, which tests import to compare decoded data with what was
authored. It is deterministic. Because the PNG bytes, and with them `manifest.build`,
depend on the zlib of the Node version that ran it (14), the test of the committed
files compares the JSON files byte for byte, the PNG files by their decoded pixels,
and `manifest.json` without `build`.

Four rules hold throughout the fixture, and a unit test (`world.fixture-places`) checks
them: nothing solid — post, sign, trunk, wall, building or parked car — stands on a
carriageway; control records, stop lines, give-way lines and crossings lie outside
every junction (15.3); nothing solid stands within 0.6 m of the centre line of a path
edge, measured to its surface, or on a crossing; and every `spawn`, `respawn` and
`meet` anchor has 2 m of clear ground around it (13.7).

### 15.1 Manifest values

```
name "fixture"          world { xMin −400, xMax 600, zMin −600, zMax 400 }
tileSize 500, tilesX 2, tilesZ 2          chunkTiles 5, chunksX 1, chunksZ 1
projection as the real world              grid { step 5, w 201, h 201, scale 0.02, offset −100 }
terrain.height   { file "terrain/height.png" }                       201 × 201, RGB
terrain.overview { file "terrain/overview.png", w 200, h 200 }       RGB PNG (section 5)
terrain.backdrop { file "terrain/backdrop.png", w 64, h 64, xMin −3900, zMin −4100, size 8000 }   RGBA
constants as the real world               tiles [0,0, 1,0, 0,1]     far [0,0]
```

The origin is deliberately neither a corner nor the centre; the bounds are deliberately
no multiples of `tileSize` (only the width and depth must be, 3.1); and tile (1, 1) —
the south-east — is open sea with no file, so the EMPTY TileData path is exercised.
Tiles: (0,0) `x −400…100, z −600…−100`; (1,0) `x 100…600`; (0,1) `z −100…400`.
Quadrant lines: `x = −150`, `x = 350`, `z = −350`, `z = 150`.

### 15.2 Terrain

```
zs(x)      = 252.5 + 30·sin(2π·(x + 400)/1000)                south shore of the town
land(x, z) = z < −107.5  or  (x < 92.5 and z < zs(x))
sea:   H = −min(15, 0.4 + 0.04·d),   d = min(z + 107.5, max(x − 92.5, z − zs(x)))
land:  H = max(0.4, 0.5 + 0.024·(250 − z)) + hill + emb
hill = 30·exp(−((x + 280)² + (z + 480)²)/(2·130²))
emb  = 7·rx(|x − 300|)·rz(|z + 250|)                          embankment of the bridge
  rx(d) = 0 (d ≤ 10) · (d − 10)/5 (d < 15) · 1 (d ≤ 20) · 1 − (d − 20)/90 (d < 110) · 0
  rz(d) = 1 (d ≤ 7.5) · 1 − (d − 7.5)/15 (d < 22.5) · 0
```

Node (i, j) stores `v = q50(H + 100)` and the cover class: `sea` where not land; else
`sand` if `x < 92.5`, `z > 0` and `z ≥ zs(x) − 30`; else `forest` if `hill ≥ 12`;
`scrub` if `hill ≥ 4`; `meadow` if `z < −300`; else `ground`. The land is a plane
falling 2.4 % to the south, a 30 m hill in the north-west (slopes up to 15 %), a
7 m embankment carrying the main road over a street, a beach along the south shore
and cliffs around the bay in the south-east.

Check values (tests allow ± 0.03 m against these; the R4 test itself compares
`heightAt` with the formula evaluated on the decoded grid, exactly):

| point | heightAt | | point | heightAt |
|---|---|---|---|---|
| (−160, 160) roundabout centre | 2.66 | | (300, −250) street under the bridge | 12.50 |
| (−160, −250) signal junction | 16.60 | | (285, −250), (315, −250) bridge ends | 19.50 |
| (−230, −380) end of the hill road | 36.34 | | (480, −600) / (480, −300) rail | 20.90 / 13.70 |
| (−280, −480) hilltop | 48.02 | | (−40, 221) pier root | 1.20 |
| (−163.2, −247.6) off-node sample | 16.50 | | (−40, 320) sea bed at the pier head | −2.18 |
| (40, 215) quay | 1.34 | | (350, 150) bay, tile (1,1) | −10.70 |
| (100, −100) shared tile corner | −0.70 | | (550, 350) deep sea | −15.00 |

`overview.png`: each pixel the `surface.color` of the cover class at its cell's
north-west node. `backdrop.png`: 64 × 64 cells of 125 m; a cell centre inside the
world takes `H` where it is land and is sea (−5.00 m, as section 6 demands of every
sea pixel) where it is not; outside the world it is land north of `z = −107.5` with
height `20 + 150·max(0, sin(x/900))·min(1, (−107.5 − z)/1500)` and sea (−5.00 m)
elsewhere.

### 15.3 Roads (`roads.json`)

Nodes, sorted as the format requires (flags: W = worldEdge, R = ring, S = signal):

| id | x, z | | id | x, z | | id | x, z | | id | x, z |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 300, −600 W | | 6 | −160, −250 S | | 12 | 300, −130 | | 18 | −148, 160 R |
| 1 | 40, −400 | | 7 | 40, −250 | | 13 | −160, −20 | | 19 | 40, 160 |
| 2 | 300, −400 | | 8 | 285, −250 | | 14 | 40, −20 | | 20 | −160, 172 R |
| 3 | −230, −380 | | 9 | 315, −250 | | 15 | −160, 148 R | | 21 | −160, 205 |
| 4 | 440, −290 | | 10 | 440, −250 | | 16 | −400, 160 W | | 22 | 40, 215 |
| 5 | −400, −250 W | | 11 | 600, −250 W | | 17 | −172, 160 R | | | |

`names`: 0 `""`, 1 "Avenida da Costa", 2 "Rotunda da Vila", 3 "Rua do Monte",
4 "Caminho do Monte", 5 "Estrada Alta", 6 "Rua do Cais", 7 "Rua Nova",
8 "Rua da Ribeira", 9 "Travessa do Mar", 10 "Alto".

Edges (classes by name; lanes F+B; width in m; `ctl` as F / R; flags by name):

| id | a→b | name | class | lanes | km/h | width | ctl F / R | flags, notes |
|---|---|---|---|---|---|---|---|---|
| 0 | 16→17 | 1 | secondary | 1+1 | 50 | 7.0 | roundabout / end | worldEdge |
| 1 | 18→19 | 1 | secondary | 1+1 | 50 | 7.0 | free / roundabout | |
| 2 | 18→15 | 2 | secondary | 1+0 | 30 | 6.0 | free / noEntry | roundabout, oneway |
| 3 | 15→17 | 2 | secondary | 1+0 | 30 | 6.0 | free / noEntry | roundabout, oneway |
| 4 | 17→20 | 2 | secondary | 1+0 | 30 | 6.0 | free / noEntry | roundabout, oneway |
| 5 | 20→18 | 2 | secondary | 1+0 | 30 | 6.0 | free / noEntry | roundabout, oneway |
| 6 | 15→13 | 3 | tertiary | 1+1 | 50 | 6.4 | free / roundabout | |
| 7 | 13→6 | 3 | tertiary | 1+1 | 50 | 6.4 | signal / free | |
| 8 | 6→3 | 4 | residential | 1+1 | 30 | 4.5 | end / signal | unpaved, deadEnd, narrow; via (−170, −300), (−195, −345) |
| 9 | 5→6 | 5 | primary | 2+1 | 50 | 10.5 | signal / end | worldEdge |
| 10 | 6→7 | 5 | primary | 1+1 | 50 | 7.0 | free / signal | |
| 11 | 7→8 | 5 | primary | 1+1 | 50 | 7.0 | free / free | |
| 12 | 8→9 | 5 | primary | 1+1 | 50 | 7.0 | free / free | bridge, level 1, `y` 19.5, 19.5 |
| 13 | 9→10 | 5 | primary | 1+1 | 50 | 7.0 | free / free | |
| 14 | 10→11 | 5 | primary | 1+1 | 50 | 7.0 | end / free | worldEdge |
| 15 | 19→14 | 6 | residential | 1+1 | 40 | 6.0 | free / giveWay | |
| 16 | 14→7 | 6 | residential | 1+1 | 40 | 6.0 | stop / free | |
| 17 | 7→1 | 6 | residential | 1+1 | 40 | 6.0 | free / stop | |
| 18 | 1→2 | 7 | residential | 1+1 | 40 | 6.0 | yieldRight / free | |
| 19 | 12→2 | 8 | residential | 1+1 | 40 | 6.0 | yieldRight / end | deadEnd; passes under the bridge |
| 20 | 2→0 | 8 | residential | 1+1 | 40 | 6.0 | end / yieldRight | worldEdge |
| 21 | 14→13 | 9 | residential | 1+0 | 30 | 4.0 | stop / noEntry | oneway |
| 22 | 20→21 | 0 | parkingAisle | 1+1 | 20 | 5.0 | end / roundabout | deadEnd |
| 23 | 19→22 | 0 | service | 1+1 | 20 | 4.0 | end / giveWay | deadEnd, private |
| 24 | 10→4 | 0 | service | 1+1 | 20 | 4.0 | end / stop | deadEnd |

The ring (edges 2–5) has centre (−160, 160) and radius 12, runs anticlockwise from
above (east → north → west → south) and each edge has three interior vertices at
22.5° steps: edge 2 through (−148.9, 155.4) (−151.5, 151.5) (−155.4, 148.9); the
others are its rotations. Each ring edge is 18.75 m long. All other edges are
straight except edge 8.

Records:

- `turns [18, 16]`: no left turn from Estrada Alta eastbound (edge 9, a→b) into
  Caminho do Monte (edge 8, a→b).
- `controls` (de, s in m, kind): (0, 222.5, giveWay) (3, 5.5, giveWay)
  (13, 5.2, giveWay) (31, 5.5, giveWay) (32, 224.5, stop) (35, 5.5, stop)
  (42, 194.8, stop) (45, 5, giveWay) (47, 5.5, giveWay) (49, 5.5, stop). Every record
  lies half the width of the widest road at its node plus 2 m back from the node,
  measured along the approach: 2 m before the junction area, at least 2 m before the
  carriageway of the crossing road or of the ring. A vehicle that stops with its nose at
  the record's `s` is clear of the crossing road.
- `signals`: 0 = junction at node 6, `de [14, 17, 18, 21]`, `group [1, 1, 0, 0]`;
  1 = crossing signal for crossing 1, `de [2, 3]`, `group [0, 0]`.
- `crossings`: 0 = (edge 1, s 48, marked); 1 = (edge 1, s 148, marked + signal). Both
  lie more than 30 m from the junctions at the ends of the edge.
- `busStops`: 0 = (edge 1, s 110, shelter, right side); 1 = (edge 10, s 100, left).
- `rail`: track 0 = (480, −600) (480, −450) (480, −300) with `y` 20.9, 17.3, 13.7;
  one station: track 0, s 260 (the platform centre, z = −340), name 10.

Routing checks the loader test can use (by distance): node 16 → node 11 is edges
0, 4, 5, 1, 15, 16, 11, 12, 13, 14 = 1423.50 m (the ring is entered at node 17 and
left at node 18; the alternative over Rua do Monte is 1442.25 m). Node 13 → node 14
cannot use the one-way edge 21: the route is edge 6 backwards, ring edges 3, 4, 5,
then edges 1 and 15 = 592.25 m. Node 14 → node 13 is edge 21, 200 m. A route that
turns from edge 9 into edge 8 at node 6 is refused. Node 12 is reachable only through
node 2.

### 15.4 Tile content

Surfaces (`surf`; rectangles as `x range × z range`; "strip" = the edge's polyline
buffered by half its width, flat ends). Each shape is one polygon, clipped per tile;
no union is taken, painter's order resolves overlaps.

| class | shapes |
|---|---|
| rock | bay cliff `92.5…600 × −115…−107.5` |
| lawn | roundabout island, disc r 9 at (−160, 160) as a 16-gon; park `−50…20 × 60…130` |
| sand | the beach: between `z = zs(x) − 30` and `z = zs(x)` for `x = −400…90`, sampled every 10 m |
| garden | villa plots `−222…−196 × −336…−308` and `−266…−244 × −378…−356` |
| dirt | strip of edge 8 |
| gravel | park path, strip 2 m wide from (−50, 95) to (20, 95) |
| pitch | `120…150 × −200…−184` |
| water | park pond, disc r 5 at (−15, 110) as a 12-gon |
| pool | `−215…−207 × −316…−312` |
| concrete | quay `10…90 × 195…250`; platform `473…477 × −380…−300` |
| ballast | `477.5…482.5 × −600…−300` |
| plaza | beach square `−120…−70 × 195…235`; station forecourt `430…464 × −340…−288` |
| parking | car park `−190…−130 × 195…235` |
| pavement | the strip to the left of each kerb line below |
| asphalt | strips of edges 0, 1, 6, 7, 9–11, 13–20, 22–24 (not the bridge edge 12: under a deck only the lower way paints, so the bank and the street under the span carry no strip of the bridge; the strips of edges 11 and 13 reach to the ends of edge 12); a 16-gon disc of the widest half-width at every node of degree ≥ 3; the roundabout carriageway as ONE polygon with a hole: outer 24-gon r 15, hole 24-gon r 9 |
| cobble | strip of edge 21 |

Kerb lines (pavement on the left; cut at tile borders and quadrant lines):

| line | width | note |
|---|---|---|
| (−136, 156.5) → (20, 156.5) | 2.0 | north side of Avenida da Costa |
| (20, 163.5) → (−136, 163.5) | 1.5 | south side |
| (−156.8, −240) → (−156.8, −26) | 2.0 | east side of Rua do Monte; crosses the tile border `z = −100` |
| (−156.8, −14) → (−156.8, 130) | 2.0 | east side, south of Travessa do Mar |
| (−163.2, 130) → (−163.2, −240) | 1.2 | west side; crosses `z = −100` |
| (−148, −253.5) → (−110, −253.5) | 2.0 | north side of Estrada Alta |
| (−166, 213) → (−166, 217) → (−154, 217) → (−154, 213) → (−166, 213) | 2.0 | closed loop: an island in the car park |

Buildings (24 records, 12 masses; rectangles; heights from `classes.buildingKind`):

| mass | what | footprints | kind, floors, roof, palette, style | flags |
|---|---|---|---|---|
| 0 | villa | `−260…−250 × −372…−362` | villa, 2, hip, white, villa | |
| 1 | villa + annex | `−215…−203 × −330…−320`; annex `−203…−200 × −328…−324.5` | villa, 2, hip, cream, villa (annex: 1 floor, flat, blank) | annex on the second |
| 2 | apartment block, 2 × 2 | `−146…−134` and `−134…−122` × `−280…−268` and `−268…−256` | apartments, 5, parapet, salmon, balconies | shop on the two southern ones |
| 3 | civic, with courtyard | `−200…−180 × −240…−220`, hole `−194…−186 × −234…−226` | civic, 2, hip, stone, stone | landmark → `hospital` |
| 4 | terrace of four | `−154…−144 ×` `−118…−110`, `−110…−102`, `−102…−94`, `−94…−86` | terrace, 2, gable, yellow, traditional | spans tiles (0,0) and (0,1) |
| 5, 6 | two houses | `150…160 × −416…−408`; `180…190 × −416…−408` | house, 2, hip, white / pink, plain | |
| 7 | station | `464…472 × −340…−316` | station, 1, hip, cream, traditional | landmark → `station` |
| 8 | shed | `380…410 × −330…−312` | industrial, 1, shed, metal, industrial | |
| 9 | canopy | `446…452 × −320…−308` | canopy, 0, flat, concrete, blank | height 3.5 m |
| 10 | row of six | `−130 + 8k … −122 + 8k × 144…154`, k = 0…5 | townhouse, 3, hip, azulejo, azulejo | shop on k = 2, 3 |
| 11 | kiosk | `−100…−96 × 205…211` | kiosk, 1, flat, white, plain | venue → `venue.kiosk` |

Party walls: every edge shared by two rectangles of a mass. In mass 1 the villa's
east wall is shared only between `z = −328` and `z = −324.5`, so the villa's ring has
two extra vertices there (6 vertices, one party edge) — the case of **[D 7]**.

Decks:

| kind | centreline | y | width | ends | edge |
|---|---|---|---|---|---|
| road | (280, −250) → (320, −250) | 19.5 | 9.0 | abutment, abutment | 12 |
| pier | (−40, 221) → (−40, 320) | 1.2 | 2.5 | abutment, free | −1 |
| foot | (−60, 140) → (−60, 180), cut at `z = 150` into two records | 6.2 | 3.0 | stairs, cut / cut, stairs | −1 |

Rail: track 0 cut at `z = −350` into two pieces (`s0` 0 and 250).

Marks (before cutting; s and o in metres; every `markType` occurs):

| type | edge | s | o | dir |
|---|---|---|---|---|
| centreDashed | 0 | 0…213 | 0 | |
| centreDashed | 1 | 15…43, 53…143, 153…173 | 0 | |
| centreDashed | 9 | 0…200 | −1.7 | |
| doubleSolid | 9 | 200…225 | −1.7 | |
| laneDashed | 9 | 0…225 | 1.8 | |
| edgeLine | 9 | 0…225 | −5.1 and 5.1 | |
| centreSolid | 11, 12, 13 | 150…245, 0…30, 0…95 | 0 | |
| stopLine | 9; 10; 7; 8 | 232.7…233.2; 6.8…7.3; 222.7…223.2; 6.8…7.3 | −1.7…5.2; −3.5…0; 0…3.2; −2.2…0 | 0; 1; 0; 1 |
| stopLine | 16; 17; 21; 24 | 224.5…225; 5…5.5; 194.8…195.3; 5…5.5 | 0…3; −3…0; −2…2; −2…0 | 0; 1; 0; 1 |
| giveWayLine | 0; 1; 6; 22; 15; 23 | 222.5…223.1; 4.9…5.5; 4.6…5.2; 4.4…5; 4.9…5.5; 4.9…5.5 | 0…3.5; −3.5…0; −3.2…0; −2.5…0; −3…0; −2…0 | 0; 1; 1; 1; 1; 1 |
| zebra | 1 | 46…50; 146…150 | −3.5…3.5 | 0 |
| busBox | 1 | 104…116 | 0.5…3.5 | 0 |
| arrowStraight, arrowStraightRight | 9 | 210 | 0; 3.5 | 0 |
| arrowStraightLeft | 10 | 25 | −1.7 | 1 |
| arrowLeft | 7 | 200 | 1.6 | 0 |
| arrowRight | 8 | 30 | −1.1 | 1 |

The line of a control record begins at the record's `s` and runs from there towards the
node. The stop lines on edges 9, 10, 7 and 8 belong to the junction signal at node 6
and follow the same rule: they begin 7.3 m before the node (half of 10.5 m, plus 2 m,
rounded up).

Props (x, z, heading). "At a control" = 0.6 m outside the carriageway of the approach
on the driver's right, facing the approaching traffic, at the record's `s`. (The
generator would move a sign back along its approach in steps of 0.5 m to be 0.6 m clear
of every other carriageway and junction area — the asphalt disc of a node of degree
≥ 3; the roundabout, radius 15 — but every sign is clear at its record.) On Avenida da
Costa the props stand on the kerb side of the north pavement and on the far side of the
south one, so that the walking lines of 15.5 stay free:

| type | where |
|---|---|
| lamp | (−130, 155.9, 180) (−70, 155.9, 180) (−10, 155.9, 180) (−106, 164.9, 0) (−46, 164.9, 0) (14, 164.9, 0); on the bridge (300, −254.2, 180) with `y` 19.5 |
| lampDouble | (−160, 160, 0) |
| signal | at node 6, one per approach: (−168, −244.2, 270) ref 0; (−152, −254, 90) ref 0; (−156.2, −242, 180) ref 1; (−164.6, −258, 0) ref 1 |
| signalPed | (2.6, 155.9, 180) and (−2.6, 164.9, 0), beside the zebra; ref 6 (signal 1, group 2) |
| signStop | one at each `stop` record of 15.3: (36.4, −255.5, 0) for de 35; (43.6, −244.5, 180) for de 32; (437.4, −255.5, 0) for de 49; (−154.8, −22.6, 90) for de 42 |
| signGiveWay | one at each `giveWay` record: (−163.8, 142.8, 0) for de 13; (−177.5, 164.1, 270) for de 0; (−156.9, 177, 180) for de 45; (36.4, 154.5, 0) for de 31; (−142.5, 155.9, 90) for de 3; (42.6, 165.5, 180) for de 47 |
| signCrossing | (−97.4, 155.9, 90) and (−102.6, 164.9, 270): on the driver's right, 0.6 m before the zebra |
| busShelter, busStopPole | (−38, 165.5, 0); (−60, −254.3, 180) |
| powerPole | (−162, −290, 0) (−183, −335, 0) (−216, −376, 0) |
| recycling, hydrant | (−135, 200, 270); (−120, 155.9, 0) |
| viewpoint | (300, −122, 180) and (−280.9, −481.8, 135), 2 m beyond the end of the hill path |
| bin, bench | (−35.2, 165.8, 0) (−96.2, 196, 0); (−42, 165.8, 0) (−90, 230, 180) (−20, 90, 90) |
| bollard | (−118, 195, 0) (−106, 195, 0) (−94, 195, 0) (−82, 195, 0) |
| table | (−103, 207, 0) (−103, 210, 0), ref = index of `venue.kiosk` |
| boat | (−36, 300, 180) and (−44, 310, 0), `y` 0 |

Trees: `plane` every 14 m from (−123, 156.1) to (−25, 156.1) (8), between the walking
line of the pavement (z = 155.1) and the kerb (z = 156.5); `datePalm` at
(−115 + 9k, 232), k = 0…5; `umbrellaPine` at (−280 + 30·cos(36°·k), −480 +
30·sin(36°·k)), k = 0…9, scale 80 + 5k %; `citrus` (−219, −333) (−199, −333)
(−263, −375); `olive` (−219, −311) (−247, −359); `cypress` (432, −338) (432, −326)
(432, −314) (432, −302); `jacaranda` (−45, 65) (15, 65) (−45, 125) (15, 125);
`bougainvillea` (−222, −322) (non-solid). Scale 100 % unless stated.

Barriers:

| type | height | line |
|---|---|---|
| gardenWall | 1.5 | closed loop (−222, −308) → (−222, −336) → (−196, −336) → (−196, −308) → (−222, −308) |
| fence | 1.8 | closed loop (375, −335) → (415, −335) → (415, −307) → (375, −307) → (375, −335) |
| hedge | 1.2 | (−50, 60) → (20, 60) |
| guardRail | 0.8 | (190, −254.5) → (280, −254.5); (190, −245.5) → (280, −245.5); (320, −254.5) → (410, −254.5), which crosses the quadrant line `x = 350` |
| retainingWall | 2.5 | (−180, −310) → (−198, −342) → (−212, −356), about 4 m west of the centreline of the hill road (edge 8); it crosses the quadrant line `z = −350` and is cut there at (−206, −350) |
| wall | 2.0 | (10, 195) → (38, 195) and (42, 195) → (90, 195): the quay wall, with a 4 m gap through which the quay road (edge 23, 4 m wide) passes |

After cutting at the quadrant lines the fixture holds 11 barrier records.

Parking slots (x, z, heading):

| kind | slots |
|---|---|
| bay | (−185.2 + 2.6k, 222, 0) and (−185.2 + 2.6k, 228, 180), k = 0…7 |
| kerb | (44.1, −200 + 6k, 0), k = 0…5: beside Rua do Cais (edge 16), outside its carriageway, so both lanes stay free (every fixture street is exactly as wide as its lanes) |
| taxi | (449, −300, 0) (449, −305.5, 0) |
| private | (−199, −304.5, 90): the villa's slot, outside the garden wall |
| kerb, on the bridge deck (test only) | (300, −253.4, 90) with `y` 19.5 |

### 15.5 Paths (`paths.json`)

Nodes, sorted: 0 (−280, −480) · 1 (470, −420) · 2 (490, −420) · 3 (600, −420) ·
4 (−230, −380) · 5 (475, −340) · 6 (445, −296) · 7 (−60, 134.9) · 8 (−60, 140) ·
9 (−136, 155.1) · 10 (−100, 155.1) · 11 (−60, 155.1) · 12 (0, 155.1) ·
13 (20, 155.1) · 14 (−136, 164.1) · 15 (−100, 164.1) · 16 (−60, 164.1) ·
17 (0, 164.1) · 18 (20, 164.1) · 19 (−60, 180) · 20 (−60, 187.2) · 21 (−95, 190) ·
22 (−40, 221) · 23 (−95, 235) · 24 (−95, 262) · 25 (−40, 320).

The walking lines of the avenue lie 0.6 m inside the far edge of the north pavement
(z = 154.5…156.5) and 0.6 m behind the kerb of the south one (z = 163.5…165), on the
side away from the props and trunks (15.4).

Nodes 8 and 19 are the two ends of the footbridge deck; nodes 7 and 20 are the feet of
its stairs, on the ground behind the last tread. The flights are the ones
`buildDeckMesh` builds at the `stairs` ends (7.10): outwards along the deck axis, 17
steps (5.1 m) to the north and 24 steps (7.2 m) to the south.

Edges, sorted by (a, b), default widths of the kind; straight except edges 4, 6 and 18:

| id | a–b | kind |
|---|---|---|
| 0 | 0–4 | path |
| 1 | 1–2 | underpass (under the railway; no ref) |
| 2 | 1–5 | path |
| 3 | 2–3 | path |
| 4 | 5–6 | plaza, via (475, −312), (452, −293): round the station building and the taxi rank |
| 5 | 7–8 | steps: the north flight, `y` 3.3 → 6.2 |
| 6 | 7–11 | path, via (−57, 134.9), (−57, 152.5): from the foot of the north flight beside the footbridge to the pavement |
| 7 | 8–19 | path on the footbridge, `y` 6.2, 6.2 |
| 8 | 9–10 | pavement |
| 9 | 10–11 | pavement |
| 10 | 10–15 | crossing, ref 0 |
| 11 | 11–12 | pavement |
| 12 | 12–13 | pavement |
| 13 | 12–17 | crossing, ref 1 |
| 14 | 14–15 | pavement |
| 15 | 15–16 | pavement |
| 16 | 15–21 | path |
| 17 | 16–17 | pavement |
| 18 | 16–20 | path, via (−57, 167.5), (−57, 187.2): from the pavement beside the footbridge to the foot of the south flight |
| 19 | 17–18 | pavement |
| 20 | 19–20 | steps: the south flight, `y` 6.2 → 2.0 |
| 21 | 21–23 | plaza |
| 22 | 22–23 | promenade |
| 23 | 22–25 | path on the pier, `y` 1.2, 1.2 |
| 24 | 23–24 | beach |

So `ref = [10, 0, 13, 1]`, `yEdge = [5, 7, 20, 23]`,
`y = [33, 29, 62, 0, 62, −42, 12, 0]`. The graph has three components (coast,
station, hill); route tests stay inside one. A walker who crosses the avenue by the
footbridge takes edges 6, 5, 7, 20, 18.

### 15.6 Places, far chunk, chart

Zones (sorted as the format requires; rectangles are single 4-vertex rings):

| i | name | kind | label | polygon | `area` |
|---|---|---|---|---|---|
| 0 | Concelho | county | (100, −100) | the world rectangle | 10000 |
| 1 | Alto | locality | (100, −300) | `−400…600 × −600…−107.5` | 4925 |
| 2 | Vila | locality | (−160, 100) | `−400…92.5 × −107.5…285` | 1933 |
| 3 | Baía | neighbourhood | (400, 200) | none (point zone) | 0 |
| 4 | Monte | neighbourhood | (−250, −400) | `−400…−100 × −600…−200` | 1200 |

`zoneAt` checks: (−250, −400) → Monte (inside Alto too, smaller area wins);
(300, −300) → Alto; (−160, 100) → Vila; (350, 150) → Baía (no polygon, point 71 m
away); (−390, 390) → Concelho (no polygon, Baía 812 m away: the fallback).

Landmarks (sorted by id): 0 `beach` (beach, "Praia da Vila", (−200, 262), r 150);
1 `hospital` (hospital, `""`, (−190, −230), r 20); 2 `miradouro` (viewpoint,
"Miradouro do Monte", (−280, −480), r 25); 3 `station` (station, "Estação de Alto",
(468, −328), r 30).

Facilities: trainStation (463, −328, 90); taxiRank (449, −303, 0); busStop
(−38, 165, 0) and (−60, −254, 180); carPark (−160, 210, 180); beach (−200, 250, 180);
viewpoint (300, −124, 180) and (−280, −476, 0); square (−95, 193, 180); hospital
(−190, −242.5, 180); marinaBerth (−40, 300, 180).

Anchors (sorted by id; kind = prefix):

| i | id | type | x, z | heading | zone | y |
|---|---|---|---|---|---|---|
| 0 | `activity.bridge` | none | 300, −250 | 90 | 1 | 19.5 (on the road deck) |
| 1 | `meet.carpark` | carpark | −145, 205 | 0 | 2 | |
| 2 | `meet.pier` | quay | −40, 300 | 180 | 3 | 1.2 (on the pier) |
| 3 | `meet.station` | forecourt | 450, −312 | 90 | 1 | |
| 4 | `meet.viewpoint` | viewpoint | 300, −135 | 180 | 1 | |
| 5 | `respawn.hospital` | none | −190, −242.5 | 0 | 4 | |
| 6 | `respawn.police` | none | −74, 155.5 | 180 | 2 | |
| 7 | `spawn.default` | none | 445, −296 | 180 | 1 | |
| 8 | `venue.kiosk` | none | −98, 208 | 0 | 2 | |

`world.anchor('activity.bridge').y` is 19.5 while `heightAt(300, −250)` is 12.5: the
test for explicit heights. `meet.station` lies under the canopy of mass 9, which is not
solid, 2 m clear of the taxi slots; `respawn.police` stands on the pavement midway
between two plane trees.

Far chunk `far/f_0_0.json` (`xc0 = −400`, `zc0 = −600`): the 12 masses, each as the
outline of its union in integer metres (mass 1 keeps its 8 vertices; mass 3 has no
hole); `tiles` rows `[0,0,0,5, 1,0,5,5, 0,1,10,2]`; within a tile by area descending
(tile (0,0): masses 2, 3, 4, 1, 0).

`chart.json`: `land` = one ring, the land mask of 15.2 (from the north-west corner
south along the west border, east along `zs(x)`, north along `x = 92.5`, east along
`z = −107.5`, and back along the east and north borders), simplified to 2 m; `beach`
= the sand polygon; `depth` = the −2, −5 and −10 m contours of the height grid
(marching squares, simplified to 2 m).

### 15.7 What the fixture covers and what it does not

Covered: every tile section; holes in `surf` and `bld`; a mass spanning two tiles; an
inserted party vertex; polylines cut at tile borders and quadrant lines; a closed
kerb and two closed barriers; a wall with a gap for a road; deck ends of all four
kinds; stairs with their `steps` path edges; sparse `y` on a prop, a slot
and two anchors; `ref` of all three meanings; every `markType`, `control`,
`pathKind`, `deckEnd`, `barrierType` and surface family; unequal lanes; a one-way
street and a roundabout; a junction signal and a crossing signal; a turn restriction;
a bridge edge with `y`; a point zone and the fallback zone; an empty tile.

Not covered (tests for these use synthetic records): edge flags `tunnel`, `link`,
`garage`, `circuit`; node flag `garage`; road classes motorway, motorwayLink,
unclassified, livingStreet, driveway, alley, circuit; deck kind `rail`; a zone with
several polygons or a hole; more than one far chunk; buildings with more than 32
vertices (a second `party` word); a deck cut inside its abutment metres; a signal at
a ring node.

Where the fixture is not a model of the real data: the footbridge clears the street by
about 3 m, not the 5 m of DESIGN.md 5.8; the crossing signal (signal 1) has pedestrian
heads but neither vehicle heads nor stop lines, so a vehicle has to take its stopping
place from the crossing record; only the two crossings of Avenida da Costa exist, none
at a junction; and Rua do Monte, Estrada Alta and Rua do Cais have no pedestrian edges,
although the first two have pavements.

## 16. Decisions that add to or differ from DESIGN.md

Each is binding here and is reflected in DESIGN.md (sections 2, 4.8, 5.2–5.9, 6.3
and 10).

| # | decision | where |
|---|---|---|
| D 1 | `height.png` is 8-bit RGB (colour type 2), 7 % smaller than RGBA (cap 6 MiB); `backdrop.png` is RGBA with alpha 255. No data PNG carries a varying alpha. | 4, 6 |
| D 2 | The cover channel is node-registered; `coverAt` returns the nearest node's class, not that of a 5 m cell. | 4 |
| D 3 | The overview's file name comes from the manifest; `.webp` in the real world, `.png` in the fixture. | 5 |
| D 4 | `backdrop.png` is cell-registered (heights at cell centres); sea pixels hold −5.00 m. | 6 |
| D 5 | Every tile section except `surf` is sorted by quadrant with a `q` count table; polylines and line marks are cut at quadrant lines as well as tile borders; decks carry an end state per end (`deckEnd`); the stairs of a `stairs` end go outwards along the deck axis. | 2.7, 7.10 |
| D 6 | A footprint with a bounding box over 240 m is cut along quadrant lines into fragments of one mass, and a fragment still over 240 m again half way. | 7.5 |
| D 7 | The pipeline splits footprint edges so each is wholly party or wholly free; a party edge gets a blank wall only above the neighbour's eave. | 7.5 |
| D 8 | No `seed` is stored for buildings; variety is hashed from coordinates and `mass`. | 7.5 |
| D 9 | Marks are stored without geometry, as regions in (edge, s, lateral offset) coordinates, and built by a shared three-free builder (`buildMarkOutline`); parking-bay lines derive from `parking` slots. | 7.4 |
| D 10 | Buildings point at their landmark or venue (`ref`); landmarks carry no "footprint building ids" and no notes. | 7.5, 11.2 |
| D 11 | Pier polygons become centreline-and-width decks. | 7.10 |
| D 12 | Grip on a deck comes from `deckKind.surface`, not from `world.surfaceAt` (6.3 R10d must use the deck's kind when the wheel ray hits a deck collider). | 3.2, 7.10 |
| D 13 | `roads.json` additionally holds: the resolved control per directed edge (`ctlF`, `ctlR`; a junction signal wins over `roundabout`), the `oneway` flag bit, 13 road classes (service subclasses, motorway link and circuit are classes), synthetic crossing records at junctions, and a `rail` section with whole tracks and stations for the train and the maps. | 8 |
| D 14 | `world.ids.<enum>.<name>` is added to the WorldData API; `manifest.classes` gains `deckEnd, parkingKind, control, signalKind, zoneKind, landmarkKind, facilityKind, anchorKind, meetType` and the flag enumerations `edgeFlag, nodeFlag, bldFlag, crossingFlag, busStopFlag`. `world.loadBackdrop()` is added. | 3 |
| D 15 | Far chunks: chunk-local integer metres; the `tiles` table is flat with stride 4; records within a tile are sorted by area descending; masses under 20 m² are omitted; `tone` is the palette id; heights are integer metres. | 10 |
| D 16 | `zoneAt` treats `county` zones as a fallback after the point zones; parish polygons are `county` zones. | 11.1 |
| D 17 | Props, like parking slots and anchors, may carry an explicit `y` (on decks, afloat). | 7.7 |
| D 18 | `surf` polygons lying only in a tile's 8 m margin are not written; where no polygon covers a cell the class grid holds `coverAt`. | 7.2 |
| D 19 | The class table is one authored file, `tools/pipeline/overrides/classes.json`, copied into every manifest including the fixture's. | 3.2 |
| D 20 | A turn restriction over more than two segments is stored as its last transition. | 8.3 |

## Amendments

**23 December 2026 — in line with the finished map pipeline.** No change of encoding;
`format` stays 1.

- 3.2 (`zoneKind`), 11.1, D 16: parish polygons are `county` zones, a fallback.
- 4: in the real world the cover channel holds natural ground only; the worked example shows the encoding.
- 2.8, 7.10, 8.2, 13.8: a road deck may cover only a part of its edge; what flag `bridge`, `y` and the abutment metres then mean.
- 5: the overview uses quieter land colours and comes from the stage `overview`.
- 7.5, 10: a canopy is a mass of its own without party walls or far outline; curated buildings may be separate masses.
- 7.7: distance of control signs from the kerb.
- 8.4: which edge of the line `s` marks; when the painted line lies elsewhere or is missing.
- 8.5: signal nodes joined by 30 m or less share a clock, derived at runtime.
- 10: no roof type is stored.
