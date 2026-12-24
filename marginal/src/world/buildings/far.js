/**
 * Far buildings (DESIGN 5.5, A.5): one mesh per 2.5 km chunk from the far chunks, filtered by the
 * area threshold of the tier. Tiles with near geometry collapse in the vertex shader through
 * channel G of `ctx.gfx.tileMask`; on Low the index buffers hold only the tiles in range.
 */
import { Box3, BufferAttribute, BufferGeometry, Color, Group, Mesh, Sphere, Vector3 } from 'three';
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
    // The far field comes after the loading screen; a triangle of no size has its shader compiled with the others behind it.
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
    g.setAttribute('normal', new BufferAttribute(new Int8Array(12), 4, true));
    g.setAttribute('color', new BufferAttribute(new Uint8Array(12), 4, true));
    g.setAttribute('aTile', new BufferAttribute(new Uint8Array(6), 2));
    this.first = new Mesh(g, material);
    this.first.name = 'buildings.far.first';
    this.first.frustumCulled = false;
    this.group.add(this.first);
  }

  _dropFirst() {
    if (!this.first) return;
    this.first.geometry.dispose();
    this.group.remove(this.first);
    this.first = null;
  }

  /** Build all chunks of the tier, nearest first. The old ones stay until their successor is ready. */
  load({ minArea, boxes, range }) {
    const version = ++this.version;
    const stale = () => version !== this.version;
    const { ctx } = this;
    const { world } = ctx;
    const { chunksX, chunksZ, chunkTiles } = world.manifest;
    const span = chunkTiles * world.tileSize;
    this.range = range;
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
      for (const { cx, cz } of chunks) {
        const chunk = await world.loadFarChunk(cx, cz);
        if (stale()) return;
        await ctx.scheduler.add(() => this._chunk(chunk, minArea, boxes, stale), { priority: 3, label: 'buildings.far' });
        if (stale()) return;
      }
    })().catch((error) => {
      if (!stale()) ctx.debug.error('buildings', error, 'far field');
    }).finally(release);
    return this.loading;
  }

  * _chunk(chunk, minArea, boxes, stale) {
    const out = { position: [], normal: [], color: [], index: [] };
    const tile = [];
    const parts = [];
    const due = pacer();
    let records = 0;
    for (const [ix, iz, first, count] of farSelection(chunk, minArea)) {
      const from = out.index.length;
      for (let i = first; i < first + count; i++) {
        const ring = [];
        for (let v = chunk.vertStart[i]; v < chunk.vertStart[i + 1]; v++) ring.push([chunk.xz[2 * v], chunk.xz[2 * v + 1]]);
        const c = this.colours[chunk.tone[i]];
        const tall = chunk.top[i] - chunk.base[i] > 11 || chunk.area[i] > 700;     // the far data has no roof type
        const h = hash32(Math.round(ring[0][0]), Math.round(ring[0][1]));
        const vary = (k, by) => 1 + by * (((h >>> k) & 255) / 255 - 0.5);
        const shade = vary(0, 0.30);
        const paint = [c.wall[0] * shade, c.wall[1] * shade * vary(8, 0.06), c.wall[2] * shade * vary(16, 0.20)].map((v) => Math.min(255, v));
        const wall = this.debug || paint;
        const cap = (tall ? c.flat : c.tiles).map((v) => Math.min(255, v * vary(12, 0.34)));
        farPrism(out, boxes ? boxOutline(ring) : ring, chunk.base[i] - SINK, chunk.top[i], wall, this.debug || cap);
        while (tile.length < (out.position.length / 3) * 2) tile.push(ix, iz);
        records++;
        if (due()) {
          yield;
          if (stale()) return;
        }
      }
      parts.push({ ix, iz, from, to: out.index.length });
    }
    const name = `buildings.far.${chunk.cx}_${chunk.cz}`;
    const typed = function* (Type, list) {
      const array = new Type(list.length);
      for (let k = 0; k < list.length; k++) {
        array[k] = list[k];
        if ((k & 8191) === 8191 && due()) yield;
      }
      return array;
    };
    const g = new BufferGeometry();
    if (out.index.length) {
      const position = yield* typed(Float32Array, out.position);
      g.setAttribute('position', new BufferAttribute(position, 3));
      g.setAttribute('normal', new BufferAttribute(yield* typed(Int8Array, out.normal), 4, true));
      g.setAttribute('color', new BufferAttribute(yield* typed(Uint8Array, out.color), 4, true));
      g.setAttribute('aTile', new BufferAttribute(yield* typed(Uint8Array, tile), 2));
      g.setIndex(new BufferAttribute(yield* typed(position.length / 3 > 65535 ? Uint32Array : Uint16Array, out.index), 1));
      const box = new Box3();
      const p = new Vector3();
      for (let k = 0; k < position.length; k += 3) {
        box.expandByPoint(p.fromArray(position, k));
        if ((k & 4095) === 0 && due()) yield;
      }
      g.boundingSphere = box.getBoundingSphere(new Sphere());
      yield;
      if (stale()) return;                          // from here on nothing yields: the old mesh goes as the new one comes
    }
    const old = this.group.children.find((m) => m.name === name);
    if (old) {
      old.geometry.dispose();
      this.group.remove(old);
    }
    if (!out.index.length) return;
    const mesh = new Mesh(g, this.material);
    mesh.name = name;
    mesh.receiveShadow = false;
    this._dropFirst();
    mesh.userData = { parts, records, full: Number.isFinite(this.range) ? g.index.array.slice() : null };
    this.group.add(mesh);
    this.at = null;
  }

  /** On Low: keep only the tiles within `range` of the focus in the index buffers. */
  update() {
    if (!Number.isFinite(this.range)) return;
    const { x, z } = this.ctx.stream.focus;
    if (this.at && Math.hypot(x - this.at.x, z - this.at.z) < MOVE) return;
    this.at = { x, z };
    const { world } = this.ctx;
    const ts = world.tileSize;
    for (const mesh of this.group.children) {
      const { parts, full } = mesh.userData;
      if (!parts) continue;                           // the triangle that stands in while loading
      const { index } = mesh.geometry;
      let n = 0;
      for (const p of parts) {
        const cx = world.bounds.xMin + (p.ix + 0.5) * ts - x;
        const cz = world.bounds.zMin + (p.iz + 0.5) * ts - z;
        if (Math.hypot(cx, cz) > this.range) continue;
        index.array.set(full.subarray(p.from, p.to), n);
        n += p.to - p.from;
      }
      mesh.geometry.setDrawRange(0, n);
      mesh.visible = n > 0;
      index.needsUpdate = true;
    }
  }

  count() {
    const meshes = this.group.children.filter((m) => m !== this.first);
    return { chunks: meshes.length, records: meshes.reduce((s, m) => s + m.userData.records, 0) };
  }

  dispose() {
    this.version++;
    for (const m of this.group.children) m.geometry.dispose();
    this.group.clear();
    this.group.removeFromParent();
    this.material.dispose();
  }
}
