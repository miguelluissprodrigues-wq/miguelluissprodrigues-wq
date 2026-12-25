/**
 * Far buildings (DESIGN 5.5, A.5): one batch, and so one draw call, for the whole map; a piece per 2.5 km chunk of the far data, on Low per tile,
 * filtered by the area threshold of the tier. Tiles with near geometry collapse in the vertex shader through channel G of
 * `ctx.gfx.tileMask`; on Low only the tiles in range are shown.
 */
import { Color, Group } from 'three';
import { Batch } from './batch.js';
import { hash32 } from '../../core/hash.js';
import { minAreaRect, triangulate } from './roofs.js';
import { weathered } from './palette.js';
import { pacer } from './writer.js';

const SINK = 2;                                     // metres below the ground (DESIGN 4.4)
const MOVE = 150;                                   // metres of focus movement before the range is looked at again

/** The records of a chunk a tier draws: per row of `chunk.tiles`, `[ix, iz, first, count]`. */
export function farSelection(chunk, minArea) {
  const out = [];
  for (let r = 0; r < chunk.tiles.length; r += 4) {
    const [ix, iz, start, count] = chunk.tiles.subarray(r, r + 4);
    let n = 0;
    while (n < count && chunk.area[start + n] >= minArea) n++;                     // sorted by area, descending
    if (n) out.push([ix, iz, start, n]);
  }
  return out;
}

/** Corners of the minimum-area rectangle of an outline, in the orientation of the data. */
export function boxOutline(ring) {
  const r = minAreaRect(ring);
  return [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([a, c]) => [
    r.cx + a * r.hl * r.ux - c * r.hw * r.uz, r.cz + a * r.hl * r.uz + c * r.hw * r.ux,
  ]);
}

/** Append a prism without floor to `out = { position, normal, color, index }` (plain arrays). */
export function farPrism(out, ring, y0, y1, wall, roof) {
  const n = ring.length;
  const high = Math.max(0, y1 - y0 - SINK);             // the alpha byte: height above the ground in 25 cm, for rows of windows
  const push = (x, y, z, nx, ny, nz, c, rise = 0) => {
    out.position.push(x, y, z);
    out.normal.push(nx * 127, ny * 127, nz * 127, 0);
    out.color.push(c[0], c[1], c[2], Math.min(255, Math.round(rise * 4)));
    return out.position.length / 3 - 1;
  };
  for (let k = 0; k < n; k++) {
    const p = ring[k];
    const q = ring[(k + 1) % n];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const nx = -(q[1] - p[1]) / l;
    const nz = (q[0] - p[0]) / l;
    const a = push(p[0], y0, p[1], nx, 0, nz, wall);
    push(q[0], y0, q[1], nx, 0, nz, wall);
    push(q[0], y1, q[1], nx, 0, nz, wall, high);
    push(p[0], y1, p[1], nx, 0, nz, wall, high);
    out.index.push(a, a + 1, a + 2, a, a + 2, a + 3);
  }
  const first = ring.map((p) => push(p[0], y1, p[1], 0, 1, 0, roof))[0];
  for (const [a, b, c] of triangulate([ring])) out.index.push(first + a, first + b, first + c);
}

/** Vertices and indices that `farPrism` makes of an outline of n corners, at most. */
const sizeOf = (n) => [5 * n, 9 * n - 6];

export class FarBuildings {
  /** @param {object} ctx @param {import('three').Material} material @param {object[]} palettes */
  constructor(ctx, material, palettes) {
    this.ctx = ctx;
    this.material = material;
    this.group = new Group();
    this.group.name = 'buildings.far';
    // Walls as LOD1 shows them from afar: paint and windows averaged. Bytes are linear here.
    const colour = (bytes, s) => new Color().setRGB(...bytes.map((c) => c / 255), 'srgb').multiplyScalar(s).toArray().map((c) => Math.min(255, c * 255));
    this.colours = palettes.map((p) => ({ wall: colour(p.wall, 0.8), tiles: colour(weathered(p.roof), 0.74), flat: colour([168, 164, 156], 0.85) }));
    this.version = 0;
    this.loading = Promise.resolve();
    this.at = null;
    this.debug = null;
    /** What is shown: `{ batch, pieces: [{ id, chunk, ix, iz, records }], range }`; and that of the tier before while the new one is made. */
    this.now = null;
    this.old = null;
    // The far field comes after the loading screen; a triangle of no size has its shader compiled with the others behind it.
    this.now = this._set(1, 256, 512, Infinity);
    const flat = (Type, size, normalized = false) => ({ array: new Type(3 * size), itemSize: size, normalized });
    const job = this.now.batch.addSteps({
      vertices: 3, index: new Uint16Array(3), box: [0, 0, 0, 0, 0, 0],
      attributes: { position: flat(Float32Array, 3), normal: flat(Int8Array, 4, true), color: flat(Uint8Array, 4, true), aTile: flat(Uint8Array, 2) },
    });
    let step;
    do step = job.next(); while (!step.done);
    this.now.batch.show(step.value, true);
    this.now.batch.mesh.visible = true;
    this.now.batch.mesh.name = 'buildings.far.first';
  }

  _set(pieces, vertices, indices, range) {
    const batch = new Batch('buildings.far', this.material, { pieces, vertices, indices });
    batch.mesh.receiveShadow = false;
    // An empty batch has no colours yet: drawn, three would make it a program without them, which does not compile. The first piece shows it.
    batch.mesh.visible = false;
    this.group.add(batch.mesh);
    return { batch, pieces: [], range };
  }

  /** Build all chunks of the tier, nearest first. The old ones stay until their successor is ready. */
  load({ minArea, boxes, range }) {
    const version = ++this.version;
    const stale = () => version !== this.version;
    const { ctx } = this;
    const { world } = ctx;
    const { chunksX, chunksZ, chunkTiles } = world.manifest;
    const span = chunkTiles * world.tileSize;
    const chunks = [];
    for (let cz = 0; cz < chunksZ; cz++) {
      for (let cx = 0; cx < chunksX; cx++) {
        if (!world.hasFarChunk(cx, cz)) continue;
        const x = world.bounds.xMin + (cx + 0.5) * span - ctx.stream.focus.x;
        const z = world.bounds.zMin + (cz + 0.5) * span - ctx.stream.focus.z;
        chunks.push({ cx, cz, d: Math.hypot(x, z) });
      }
    }
    chunks.sort((a, b) => a.d - b.d);
    const release = ctx.stream.hold('buildings.far');
    this.loading = (async () => {
      // All data first: the buffers are made once, for what comes into them.
      const data = await Promise.all(chunks.map(({ cx, cz }) => world.loadFarChunk(cx, cz)));
      if (stale()) return;
      const byTile = Number.isFinite(range);
      let [pieces, vertices, indices] = [0, 0, 0];
      const lots = data.map((chunk) => {
        const rows = farSelection(chunk, minArea);
        const parts = byTile ? rows.map((row) => [row]) : rows.length ? [rows] : [];
        for (const part of parts) {
          let [v, n] = [0, 0];
          for (const [, , first, count] of part) {
            for (let i = first; i < first + count; i++) {
              const [a, b] = sizeOf(boxes ? 4 : chunk.vertStart[i + 1] - chunk.vertStart[i]);
              v += a;
              n += b;
            }
          }
          pieces++;
          vertices += 256 * Math.ceil(v / 256);
          indices += 512 * Math.ceil(n / 512);
          part.size = [v, n];
        }
        return { chunk, parts };
      });
      if (this.old) this._drop(this.old);
      this.old = this.now;
      const next = this.now = this._set(Math.max(1, pieces), Math.max(256, vertices), Math.max(512, indices), range);
      for (const { chunk, parts } of lots) {
        // Before the sounds and the finest models: what is missing here is a town without houses.
        await ctx.scheduler.add(() => this._chunk(next, chunk, parts, boxes, stale), { priority: 2, label: 'buildings.far' });
        if (stale()) return;
      }
      if (this.old) this._drop(this.old);
      this.old = null;
    })().catch((error) => {
      if (!stale()) ctx.debug.error('buildings', error, 'far field');
    }).finally(release);
    return this.loading;
  }

  _drop(set) {
    set.batch.dispose();
  }

  * _chunk(set, chunk, parts, boxes, stale) {
    const due = pacer();
    const name = `${chunk.cx}_${chunk.cz}`;
    for (const part of parts) {
      const [most, room] = part.size;
      // Written straight into arrays of the final kind: lists of numbers for a chunk are megabytes of garbage.
      const into = {
        position: new Float32Array(3 * most), normal: new Int8Array(4 * most), color: new Uint8Array(4 * most), aTile: new Uint8Array(2 * most), index: new Uint32Array(room),
      };
      const out = { position: [], normal: [], color: [], index: [] };
      let [v, n, records] = [0, 0, 0];
      for (const [ix, iz, first, count] of part) {
        for (let i = first; i < first + count; i++) {
          const ring = [];
          for (let c = chunk.vertStart[i]; c < chunk.vertStart[i + 1]; c++) ring.push([chunk.xz[2 * c], chunk.xz[2 * c + 1]]);
          const c = this.colours[chunk.tone[i]];
          const tall = chunk.top[i] - chunk.base[i] > 11 || chunk.area[i] > 700;     // the far data has no roof type
          const h = hash32(Math.round(ring[0][0]), Math.round(ring[0][1]));
          const vary = (k, by) => 1 + by * (((h >>> k) & 255) / 255 - 0.5);
          const shade = vary(0, 0.30);
          const paint = [c.wall[0] * shade, c.wall[1] * shade * vary(8, 0.06), c.wall[2] * shade * vary(16, 0.20)].map((b) => Math.min(255, b));
          const cap = (tall ? c.flat : c.tiles).map((b) => Math.min(255, b * vary(12, 0.34)));
          for (const list of Object.values(out)) list.length = 0;
          farPrism(out, boxes ? boxOutline(ring) : ring, chunk.base[i] - SINK, chunk.top[i], this.debug || paint, this.debug || cap);
          const m = out.position.length / 3;
          into.position.set(out.position, 3 * v);
          into.normal.set(out.normal, 4 * v);
          into.color.set(out.color, 4 * v);
          for (let k = 2 * v; k < 2 * (v + m); k += 2) {
            into.aTile[k] = ix;
            into.aTile[k + 1] = iz;
          }
          for (let k = 0; k < out.index.length; k++) into.index[n + k] = out.index[k] + v;
          v += m;
          n += out.index.length;
          records++;
          if (due()) {
            yield;
            if (stale()) return;
          }
        }
      }
      if (!n) continue;
      const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let k = 0; k < 3 * v; k++) {
        const c = into.position[k];
        const a = k % 3;
        if (c < box[a]) box[a] = c;
        if (c > box[a + 3]) box[a + 3] = c;
      }
      yield;
      if (stale()) return;
      const attribute = (array, itemSize, normalized) => ({ array: array.subarray(0, v * itemSize), itemSize, normalized });
      const id = yield* set.batch.addSteps({
        vertices: v, index: into.index.subarray(0, n), box,
        attributes: { position: attribute(into.position, 3, false), normal: attribute(into.normal, 4, true), color: attribute(into.color, 4, true), aTile: attribute(into.aTile, 2, false) },
      });
      if (stale()) return;                          // its batch goes with it
      const [[ix, iz]] = part;
      set.pieces.push({ id, chunk: name, ix, iz, records });
      set.batch.show(id, true);
      set.batch.mesh.visible = true;
      yield;
    }
    // From here on nothing yields: the old houses go as the new ones come.
    if (this.old) for (const p of this.old.pieces) if (p.chunk === name) this.old.batch.show(p.id, false);
    this.at = null;
  }

  /** On Low: show only the tiles within `range` of the focus. */
  update(camera, settled) {
    const { batch, pieces, range } = this.now;
    if (settled) for (const set of [this.now, this.old]) if (set) set.batch.settle(camera);
    if (!Number.isFinite(range)) return;
    const { x, z } = this.ctx.stream.focus;
    if (this.at && Math.hypot(x - this.at.x, z - this.at.z) < MOVE) return;
    this.at = { x, z };
    const { world } = this.ctx;
    const ts = world.tileSize;
    for (const p of pieces) batch.show(p.id, Math.hypot(world.bounds.xMin + (p.ix + 0.5) * ts - x, world.bounds.zMin + (p.iz + 0.5) * ts - z) <= range);
  }

  count() {
    const { pieces } = this.now;
    return { chunks: new Set(pieces.map((p) => p.chunk)).size, records: pieces.reduce((s, p) => s + p.records, 0) };
  }

  dispose() {
    this.version++;
    for (const set of [this.now, this.old]) if (set) this._drop(set);
    this.now.pieces = [];
    this.old = null;
    this.group.clear();
    this.group.removeFromParent();
    this.material.dispose();
  }
}
