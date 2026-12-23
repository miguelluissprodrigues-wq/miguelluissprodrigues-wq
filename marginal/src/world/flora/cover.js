/**
 * Ground cover (grass, heath, dune plants) in square cells around the camera. The cells wrap
 * around a fixed grid of slots: when the camera moves on, only the cells that came into reach are
 * planted anew.
 */
import { Vector3 } from 'three';
import { BlockPool, StreamPool, grassGeometry, tuftGeometry } from './pools.js';

const SIDE = 10;                                    // metres
const EMPTY = 1e9;
const CORNERS = [0.01, 0.99];

export class GroundCover {
  /**
   * @param {object} o `scatter`, `material`, `radius` m, `per` tufts in 100 m², `grass`, `quads`,
   *   `gridAt(x, z)` → occupancy grid or null
   */
  constructor({ scatter, material, radius, per, grass, quads, gridAt }) {
    Object.assign(this, { scatter, radius, grass, gridAt });
    this.per = Math.floor(Math.sqrt(per)) ** 2;     // as `scatter.cover` rounds it
    this.n = Math.ceil((2 * radius) / SIDE) + 1;
    this.pool = new BlockPool('flora.cover', tuftGeometry(quads), material, this.n * this.n * this.per, { receive: true });
    this.key = new Float64Array(2 * this.n * this.n).fill(EMPTY);
    this.full = new Uint8Array(this.n * this.n);    // planted completely (all its tiles were there)
    this.live = 0;
    this.pool.geometry.instanceCount = this.pool.slots.capacity;
  }

  /** Plant the cells in reach that are not planted yet. */
  update(x, z) {
    const { n, radius } = this;
    const i0 = Math.floor((x - radius) / SIDE);
    const j0 = Math.floor((z - radius) / SIDE);
    let changed = false;
    for (let j = j0; j < j0 + n; j++) {
      for (let i = i0; i < i0 + n; i++) {
        const slot = (((i % n) + n) % n) + (((j % n) + n) % n) * n;
        const same = this.key[2 * slot] === i && this.key[2 * slot + 1] === j;
        if (same && this.full[slot]) continue;
        const dx = Math.max(i * SIDE - x, 0, x - (i + 1) * SIDE);
        const dz = Math.max(j * SIDE - z, 0, z - (j + 1) * SIDE);
        const far = dx * dx + dz * dz > radius * radius;
        if (far && this.key[2 * slot] === EMPTY) continue;
        const ready = !far && this._ready(i, j);
        if (same && !ready) continue;
        this._plant(slot, i, j, far, ready);
        changed = true;
      }
    }
    if (changed) {
      let live = 0;
      const { array } = this.pool.geometry.attributes.iA;
      for (let k = 3; k < array.length; k += 4) if (array[k] > 0) live++;
      this.live = live;
    }
    this.pool.mesh.visible = this.live > 0;
  }

  _ready(i, j) {
    for (let k = 0; k < 4; k++) {
      if (this.gridAt((i + CORNERS[k & 1]) * SIDE, (j + CORNERS[k >> 1]) * SIDE) === undefined) return false;
    }
    return true;
  }

  _plant(slot, i, j, far, ready) {
    const { per, pool } = this;
    const a = pool.geometry.attributes.iA.array;
    const b = pool.geometry.attributes.iB.array;
    const start = slot * per;
    let k = start;
    if (!far) {
      this.scatter.cover((x, z) => this.gridAt(x, z) || null, i, j, SIDE, per, this.grass, (x, y, z, scale, turn, kind, tint) => {
        a[4 * k] = x; a[4 * k + 1] = y; a[4 * k + 2] = z; a[4 * k + 3] = scale;
        b[4 * k] = turn; b[4 * k + 1] = kind; b[4 * k + 2] = tint; b[4 * k + 3] = 0;
        k++;
      });
    }
    a.fill(0, 4 * k, 4 * (start + per));
    this.key[2 * slot] = far ? EMPTY : i;
    this.key[2 * slot + 1] = far ? EMPTY : j;
    this.full[slot] = ready ? 1 : 0;
    pool._mark('iA', { start, count: per });
    pool._mark('iB', { start, count: per });
  }

  /** Forget everything: the tiles around have changed. */
  clear() {
    this.key.fill(EMPTY);
    this.full.fill(0);
    this.pool.geometry.attributes.iA.array.fill(0);
    this.pool._mark('iA', { start: 0, count: this.pool.slots.capacity });
    this.live = 0;
    this.pool.mesh.visible = false;
  }

  dispose() {
    this.pool.dispose();
  }
}

const PATCH = 3;                                    // metres, side of a cell of grass
const STEPS = 6;                                    // steps in which cells lose tufts with distance
const scratch = new Vector3();

/** Tufts of grass that are left of all, at `d` metres from the eye when grass ends at `reach`. */
export const grassShare = (d, reach) => {
  const t = Math.min(1, Math.max(0, (d - 4) / (reach - 4)));
  return Math.ceil(STEPS * (1 - 0.72 * t)) / STEPS;
};

/**
 * Blades of grass around the camera. Cells keep their tufts in an order in which every beginning is spread evenly, so
 * that a cell further off draws the first ones only. The instances drawn are put together anew when the
 * cells in view change.
 */
export class GrassField {
  /** @param {object} o `scatter`, `material`, `radius` m, `per` tufts in a square metre, `gridAt(x, z)` → occupancy grid, null or undefined */
  constructor({ scatter, material, radius, per, gridAt }) {
    Object.assign(this, { scatter, radius, gridAt });
    this.per = Math.round(per * PATCH * PATCH);
    this.n = Math.ceil((2 * radius) / PATCH) + 1;
    const cells = this.n * this.n;
    this.cells = Array.from({ length: cells }, () => ({ i: NaN, j: NaN, n: 0, ready: false, y0: 0, y1: 0, a: new Float32Array(4 * this.per), b: new Float32Array(4 * this.per) }));
    this.pool = new StreamPool('flora.grass', grassGeometry(), material, Math.ceil(cells * this.per * 0.62), { receive: true });
    this.shown = new Int32Array(cells).fill(-1);
    this.planted = 0;
  }

  /** @param {number} [most] cells planted in one call: the nearest come first over the next frames */
  update(camera, frustum, most = 24) {
    const { x, y, z } = camera.position;
    const { n, radius, cells, shown, pool } = this;
    const i0 = Math.floor((x - radius) / PATCH);
    const j0 = Math.floor((z - radius) / PATCH);
    let changed = false;
    let left = most;
    for (let ring = 0; ring <= n; ring++) {
      const im = Math.floor(x / PATCH);
      const jm = Math.floor(z / PATCH);
      for (let j = Math.max(j0, jm - ring); j <= Math.min(j0 + n - 1, jm + ring); j++) {
        for (let i = Math.max(i0, im - ring); i <= Math.min(i0 + n - 1, im + ring); i++) {
          if (Math.max(Math.abs(i - im), Math.abs(j - jm)) !== ring) continue;
          const slot = (((i % n) + n) % n) + (((j % n) + n) % n) * n;
          const c = cells[slot];
          const same = c.i === i && c.j === j;
          if (!same || !c.ready) {
            const cx = (i + 0.5) * PATCH;
            const cz = (j + 0.5) * PATCH;
            if (!same) {
              c.n = 0;
              c.i = i;
              c.j = j;
              c.ready = false;
              if (shown[slot] > 0) changed = true;
            }
            if (left > 0 && Math.hypot(cx - x, cz - z) < radius + PATCH && this.gridAt(cx, cz) !== undefined) {
              left--;
              this._plant(c);
              changed = true;
            }
          }
          let want = 0;
          if (c.n) {
            scratch.set((i + 0.5) * PATCH, (c.y0 + c.y1) / 2, (j + 0.5) * PATCH);
            const d = scratch.distanceTo(camera.position);
            const r = PATCH * 0.75 + (c.y1 - c.y0) / 2;
            if (d - r < radius && this._inside(frustum, r)) want = Math.ceil(c.n * grassShare(Math.max(0, d - r), radius));
          }
          if (want !== shown[slot]) {
            shown[slot] = want;
            changed = true;
          }
        }
      }
    }
    if (!changed) return;
    pool.n = 0;
    for (let k = 0; k < cells.length; k++) {
      const m = Math.min(shown[k], pool.capacity - pool.n);
      if (m <= 0) continue;
      const c = cells[k];
      copy(c.a, pool.a, 4 * pool.n, 4 * m);
      copy(c.b, pool.b, 4 * pool.n, 4 * m);
      pool.n += m;
    }
    pool.end();
  }

  _inside({ planes }, r) {
    for (let k = 0; k < 4; k++) if (planes[k].distanceToPoint(scratch) < -r) return false;
    return true;
  }

  _plant(c) {
    let n = 0;
    let y0 = Infinity;
    let y1 = -Infinity;
    this.scatter.grass(this.gridAt, c.i, c.j, PATCH, this.per, (x, y, z, scale, turn, kind, tint) => {
      const o = 4 * n++;
      c.a[o] = x; c.a[o + 1] = y; c.a[o + 2] = z; c.a[o + 3] = scale;
      c.b[o] = turn; c.b[o + 1] = kind; c.b[o + 2] = tint; c.b[o + 3] = 0;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    });
    Object.assign(c, { n, y0: n ? y0 : 0, y1: n ? y1 : 0, ready: true });
    this.planted++;
  }

  /** Forget everything: the tiles around have changed. */
  clear() {
    for (const c of this.cells) Object.assign(c, { i: NaN, j: NaN, n: 0, ready: false });
    this.shown.fill(-1);
    this.pool.begin();
    this.pool.end();
  }

  dispose() {
    this.pool.dispose();
  }
}

function copy(from, to, at, n) {
  for (let k = 0; k < n; k++) to[at + k] = from[k];
}
