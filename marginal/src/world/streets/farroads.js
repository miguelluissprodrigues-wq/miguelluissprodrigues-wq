/**
 * The main roads of the whole map as plain ribbons with their lines, built once: what is drawn of a road until the quadrant it lies in has
 * its kerbs and markings, and beyond the near ring. So a driver who is faster than the streaming still has a road with lines under his wheels,
 * and roads in the distance have lines. One batch, a piece per quadrant; `FarRoads.update` shows those within reach whose quadrant is not there.
 */
import { Batch } from '../buildings/batch.js';
import { Writer, pacer } from './writer.js';

/** Worst rank of the roads that are drawn: all that have a name; and of those that have lines, from the motorway down to the streets through a parish. */
const RANK = 7;
const LINED = 4;
const STEP = [16, 28];                              // metres between two cross-sections of a straight road, with lines and without
const MOVE = 25;                                    // metres of the camera, or frames, before the choice is made again
const FRAMES = 30;
const NONE = 30000;
const ROUND = 6;                                    // a thousand small pieces that never change: no room between them
const ALONG = 320;                                  // metres, in hundredths of a 16-bit number

/** Metres along an edge at which it gets a cross-section: every corner of its line, and more on long straights. */
function sections(e, edge, step) {
  const [v0, v1] = [e.vertStart[edge], e.vertStart[edge + 1] - 1];
  const out = [e.cum[v0]];
  for (let v = v0; v < v1; v++) {
    const [a, b] = [e.cum[v], e.cum[v + 1]];
    const n = Math.max(1, Math.ceil((b - a) / step));
    if (b < out[out.length - 1] + 0.4 && v + 1 < v1) continue;
    for (let k = 1; k <= n; k++) out.push(a + ((b - a) * k) / n);
  }
  return out;
}

/** Generator: `quadrant key 'ix_iz.q'` → a `road` piece; roads up to a rank (Low has memory for those with lines only). Pure but for the pacing, runs in Node. */
export function* roadPieces(world, worst = RANK) {
  const { roads, classes, ids, tileSize, bounds } = world;
  const writers = new Map();
  if (!roads) return writers;
  const { edges: e, nodes } = roads;
  const tunnel = (1 << ids.edgeFlag.tunnel) | (1 << ids.edgeFlag.garage) | (1 << ids.edgeFlag.unpaved);
  const due = pacer();
  const half = tileSize / 2;
  const writerAt = (x, z) => {
    const { ix, iz } = world.tileAt(x, z);
    const q = (x >= bounds.xMin + ix * tileSize + half ? 1 : 0) + (z >= bounds.zMin + iz * tileSize + half ? 2 : 0);
    const key = `${ix}_${iz}.${q}`;
    let w = writers.get(key);
    if (!w) writers.set(key, w = new Writer('road'));
    return w;
  };
  const [p, r] = [[0, 0, 0], [0, 0, 0]];
  const busy = (n) => nodes.adjStart[n + 1] - nodes.adjStart[n] > 2;
  for (let edge = 0; edge < e.count; edge++) {
    const cls = classes.roadClass[e.cls[edge]];
    if ((cls.rank > worst && cls.name !== 'circuit') || (e.flags[edge] & tunnel)) continue;
    const length = e.length[edge];
    const wide = e.width[edge] / 2;
    // Lanes of both directions side by side: lines between them, by their place across. The line between the directions is the first.
    const lined = cls.rank <= LINED;
    const both = lined && e.lanesF[edge] > 0 && e.lanesB[edge] > 0;
    const middle = both ? roads.dividerOffset(edge) : NONE / 1000;
    const lane = roads.laneWidth(edge);
    const lanes = Math.max(e.lanesF[edge], e.lanesB[edge]);
    const [start, stop] = [busy(e.a[edge]) ? 0 : 200, busy(e.b[edge]) ? 0 : 200];
    const at = sections(e, edge, STEP[lined ? 0 : 1]);
    const row = at.map((s) => {
      roads.pointAlong(edge, s, p, 0);
      const [cx, cz] = p;
      roads.pointAlong(edge, s, r, 1);
      return { s, cx, cz, rx: r[0] - cx, rz: r[1] - cz };
    });
    // At a corner the way across is the mean of the two stretches.
    for (let k = 1; k + 1 < row.length; k++) {
      const [a, b] = [row[k - 1], row[k + 1]];
      const l = Math.hypot(b.cx - a.cx, b.cz - a.cz) || 1;
      row[k].rx = -(b.cz - a.cz) / l;
      row[k].rz = (b.cx - a.cx) / l;
    }
    // Neighbouring stretches share their cross-section, as long as they lie in one quadrant and the metres along fit their number.
    let last = null;
    let from = 0;
    for (let k = 0; k + 1 < row.length; k++) {
      const [a, b] = [row[k], row[k + 1]];
      const w = writerAt((a.cx + b.cx) / 2, (a.cz + b.cz) / 2);
      const goesOn = w === last && b.s - from < ALONG;
      const n = goesOn ? w.n - 2 : w.n;
      if (!goesOn) from = a.s - (a.s % 24);
      last = w;
      for (const c of goesOn ? [b] : [a, b]) {
        const y = [-wide, wide].map((o) => roads.heightAlong(edge, c.s, o));
        const clear = Math.min(200, start + c.s, stop + length - c.s);
        [-wide, wide].forEach((o, side) => {
          w.raw(c.cx + c.rx * o, y[side] + 0.02, c.cz + c.rz * o, [0, 127, 0, 0],
            [Math.round(o * 1000), Math.round(wide * 1000), Math.round(middle * 1000), Math.round((c.s - from) * 100)],
            [Math.round(clear), lined ? lanes : 0, Math.min(255, Math.round(lane * 25)), cls.rank]);
        });
      }
      w.indices.push(n, n + 1, n + 3, n, n + 3, n + 2);
    }
    if (due()) yield;
  }
  return writers;
}

function release() {
  this.array = new this.array.constructor(0);
}

export class FarRoads {
  /** @param {object} ctx @param {import('three').Object3D} root @param {import('three').Material} material `roadMaterial` */
  constructor(ctx, root, material) {
    this.ctx = ctx;
    this.root = root;
    this.material = material;
    this.batch = null;
    this.pieces = [];                               // { id, x, z, key, ix, iz, on }
    this.covered = new Set();                       // quadrants that have their own
    this.at = { x: NaN, z: NaN };
    this.frames = 0;
    this.gone = false;
    // The ribbons come after the loading screen; a triangle of no size has their shader compiled with all others behind it.
    const w = new Writer('road');
    for (let k = 0; k < 3; k++) w.raw(0, 0, 0, [0, 127, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]);
    w.indices.push(0, 1, 2);
    this.first = this._batch('streets.roads.first', 1, 256, 512);
    const job = this.first.addSteps(w.take());
    let step;
    do step = job.next(); while (!step.done);
    this.first.show(step.value, true);
    root.add(this.first.mesh);
  }

  _batch(name, pieces, vertices, indices) {
    const batch = new Batch(name, this.material, { pieces, vertices, indices, round: ROUND });
    batch.mesh.renderOrder = this.ctx.gfx.layers.TERRAIN - 1;
    return batch;
  }

  _dropFirst() {
    if (this.first) this.first.dispose();
    this.first = null;
  }

  /** Scheduler job. */
  * build() {
    const writers = yield* roadPieces(this.ctx.world, this.ctx.config?.quality === 'low' ? LINED : RANK);
    if (this.gone || !writers.size) return;
    const sum = (f) => { let n = 0; for (const w of writers.values()) n += f(w); return n; };
    const batch = this._batch('streets.roads', writers.size, sum((w) => Math.ceil(w.n / ROUND) * ROUND), sum((w) => Math.ceil(w.indices.length / (2 * ROUND)) * 2 * ROUND));
    batch.mesh.visible = false;
    const half = this.ctx.world.tileSize / 2;
    const pieces = [];
    for (const [key, w] of writers) {
      const piece = w.take();
      const id = yield* batch.addSteps(piece);
      const [ix, iz, q] = key.split(/[_.]/).map(Number);
      const { bounds, tileSize } = this.ctx.world;
      pieces.push({ id, key, ix, iz, on: false, x: bounds.xMin + ix * tileSize + ((q & 1) + 0.5) * half, z: bounds.zMin + iz * tileSize + ((q >> 1) + 0.5) * half });
      yield;
      if (this.gone) {
        batch.dispose();
        return;
      }
    }
    // Nothing in it is ever changed or moved: the copy in memory goes when the GPU has it.
    const { geometry } = batch.mesh;
    for (const a of [...Object.values(geometry.attributes), geometry.index]) a.onUpload(release);
    this.ctx.gfx.track?.('streets.roads', [...Object.values(geometry.attributes), geometry.index].reduce((n, a) => n + a.array.byteLength, 0));
    this.batch = batch;
    this.pieces = pieces;
    this.at.x = NaN;
    this._dropFirst();
    this.root.add(batch.mesh);
  }

  /** The quadrant shows its own kerbs and markings, or no longer. */
  cover(key, on) {
    if (on ? this.covered.has(key) : !this.covered.has(key)) return;
    if (on) this.covered.add(key);
    else this.covered.delete(key);
    this.at.x = NaN;
  }

  update(camera, reach) {
    if (!this.batch) return;
    const e = camera.matrixWorld.elements;
    if (!(Math.abs(e[12] - this.at.x) + Math.abs(e[14] - this.at.z) < MOVE) || ++this.frames > FRAMES) {
      const tileMask = this.ctx.systems?.terrain ? this.ctx.gfx.tileMask : null;
      this.frames = 0;
      this.at.x = e[12];
      this.at.z = e[14];
      for (const p of this.pieces) {
        const on = Math.abs(p.x - e[12]) < reach && Math.abs(p.z - e[14]) < reach
          // Markings over the coarse ground of the far field lie under it or float: the ribbon goes only once the tile has its ground.
          && !(this.covered.has(p.key) && (!tileMask || tileMask.get('terrain', p.ix, p.iz)));
        if (on === p.on) continue;
        p.on = on;
        this.batch.show(p.id, on);
      }
    }
    this.batch.settle(camera);
  }

  dispose() {
    this.gone = true;
    this._dropFirst();
    if (this.batch) {
      this.batch.dispose();
      this.ctx.gfx.untrack?.('streets.roads');
    }
    this.batch = null;
  }
}
