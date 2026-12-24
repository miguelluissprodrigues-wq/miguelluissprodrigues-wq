/**
 * Ground cover (grass, heath, dune plants) in square cells around the camera. The cells wrap
 * around a fixed grid of slots: when the camera moves on, only the cells that came into reach are
 * planted anew. Only the cells in view are drawn.
 */
import { Vector3 } from 'three';
import { Rings } from './pictures.js';
import { StreamPool, grassGeometry, tuftGeometry } from './pools.js';

const SIDE = 10;                                    // metres
const CORNERS = [0.01, 0.99];
const scratch = new Vector3();

export class GroundCover {
  /**
   * @param {object} o `scatter`, `material`, `radius` m, `per` tufts in 100 m², `grass`, `quads`,
   *   `gridAt(x, z)` → occupancy grid or null
   */
  constructor({ scatter, material, radius, per, grass, quads, gridAt }) {
    Object.assign(this, { scatter, radius, grass, gridAt });
    this.per = Math.floor(Math.sqrt(per)) ** 2;     // as `scatter.cover` rounds it
    this.n = Math.ceil((2 * radius) / SIDE) + 1;
    const cells = this.n * this.n;
    this.cells = Array.from({ length: cells }, () => ({ i: NaN, j: NaN, n: 0, ready: false, y0: 0, y1: 0, a: new Float32Array(4 * this.per), b: new Float32Array(4 * this.per) }));
    // From above all cells within the radius are in view.
    this.pool = new StreamPool('flora.cover', tuftGeometry(quads), material, Math.ceil(((Math.PI * (radius + SIDE) ** 2) / (SIDE * SIDE)) * this.per), { receive: true });
    this.shown = new Uint8Array(cells);
    this.rings = new Rings(Math.ceil(radius / 5) + 4, 5);
    this.slots = new Int32Array(cells);
  }

  /** Tufts around the camera, in view or not. */
  get live() {
    let n = 0;
    for (const c of this.cells) if (c.ready) n += c.n;
    return n;
  }

  /**
   * Plant the cells in reach that are not planted yet, and draw those in view, the near ones first.
   * @param {number} [most] cells planted in one call
   */
  update(camera, frustum, most = 3) {
    const { x, y, z } = camera.position;
    const { n, radius, cells, shown, pool, rings } = this;
    const i0 = Math.floor((x - radius) / SIDE);
    const j0 = Math.floor((z - radius) / SIDE);
    let changed = false;
    let left = most;
    rings.clear();
    for (let j = j0; j < j0 + n; j++) {
      for (let i = i0; i < i0 + n; i++) {
        const slot = (((i % n) + n) % n) + (((j % n) + n) % n) * n;
        const c = cells[slot];
        const dx = Math.max(i * SIDE - x, 0, x - (i + 1) * SIDE);
        const dz = Math.max(j * SIDE - z, 0, z - (j + 1) * SIDE);
        const far = dx * dx + dz * dz > radius * radius;
        const same = c.i === i && c.j === j;
        if (!same) {
          Object.assign(c, { i, j, n: 0, ready: false });
          if (shown[slot]) changed = true;
        }
        if (!far && !c.ready && left > 0 && this._ready(i, j)) {
          left--;
          this._plant(c);
          if (c.n) changed = true;
        }
        let want = 0;
        if (!far && c.n) {
          scratch.set((i + 0.5) * SIDE, (c.y0 + c.y1) / 2, (j + 0.5) * SIDE);
          if (inside(frustum, SIDE * 0.75 + 1 + (c.y1 - c.y0) / 2)) {
            want = 1;
            this.slots[rings.add(Math.hypot(scratch.x - x, scratch.y - y, scratch.z - z))] = slot;
          }
        }
        if (want !== shown[slot]) {
          shown[slot] = want;
          changed = true;
        }
      }
    }
    if (!changed) return;
    pool.n = 0;
    pool.fresh = true;
    for (let r = 0; r < rings.head.length; r++) {
      for (let e = rings.head[r]; e >= 0; e = rings.next[e]) {
        const c = cells[this.slots[e]];
        const m = Math.min(c.n, pool.capacity - pool.n);
        copy(c.a, pool.a, 4 * pool.n, 4 * m);
        copy(c.b, pool.b, 4 * pool.n, 4 * m);
        pool.n += m;
      }
    }
    pool.end();
  }

  _ready(i, j) {
    for (let k = 0; k < 4; k++) {
      if (this.gridAt((i + CORNERS[k & 1]) * SIDE, (j + CORNERS[k >> 1]) * SIDE) === undefined) return false;
    }
    return true;
  }

  _plant(c) {
    fillCell(c, (put) => this.scatter.cover((x, z) => this.gridAt(x, z) || null, c.i, c.j, SIDE, this.per, this.grass, put));
  }

  dispose() {
    this.pool.dispose();
  }
}

/** Let `scatter` put its instances into a cell, and mark it as planted. */
function fillCell(c, scatter) {
  let n = 0;
  let y0 = Infinity;
  let y1 = -Infinity;
  scatter((x, y, z, scale, turn, kind, tint) => {
    const o = 4 * n++;
    c.a[o] = x; c.a[o + 1] = y; c.a[o + 2] = z; c.a[o + 3] = scale;
    c.b[o] = turn; c.b[o + 1] = kind; c.b[o + 2] = tint; c.b[o + 3] = 0;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  });
  Object.assign(c, { n, y0: n ? y0 : 0, y1: n ? y1 : 0, ready: true });
}

/** Is the ball of radius `r` round `scratch` in view? */
function inside({ planes }, r) {
  for (let k = 0; k < 4; k++) if (planes[k].distanceToPoint(scratch) < -r) return false;
  return true;
}

const PATCH = 3;                                    // metres, side of a cell of grass
const STEPS = 6;                                    // steps in which cells lose tufts with distance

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
            if (d - r < radius && inside(frustum, r)) want = Math.ceil(c.n * grassShare(Math.max(0, d - r), radius));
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
    pool.fresh = true;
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

  _plant(c) {
    fillCell(c, (put) => this.scatter.grass(this.gridAt, c.i, c.j, PATCH, this.per, put));
    this.planted++;
  }

  dispose() {
    this.pool.dispose();
  }
}

function copy(from, to, at, n) {
  for (let k = 0; k < n; k++) to[at + k] = from[k];
}
