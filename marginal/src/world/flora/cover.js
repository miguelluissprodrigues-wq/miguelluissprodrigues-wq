/**
 * Ground cover (grass, heath, dune plants) in square cells around the camera. The cells wrap
 * around a fixed grid of slots: when the camera moves on, only the cells that came into reach are
 * planted anew.
 */
import { BlockPool, tuftGeometry } from './pools.js';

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
