/**
 * Tile streaming: `ctx.stream` (DESIGN 4.8, rules S1–S9). Keeps two rings around a focus
 * point: active 500 m tiles (LOD1 ring) and their 250 m quadrants at LOD0. Three-free.
 * Public exports besides the class: `rectDistance`, `quadRect`, `tilesWithin`.
 *
 * Emits, only from `update()`: `tile:enter { tile }`, `quad:lod { tile, q, lod, prevLod }`,
 * `tile:exit { tile }`. After `tile:enter` it queues the 1 m surface class grid as a job.
 * Tier knobs: `lod0Radius`, `lod1Radius` of `ctx.config.knobs`.
 */
import { emptyTile } from './data/index.js';
import { sortInPlace } from '../core/sort.js';

const RETRIES = 3;

/** Distance from a point to a rectangle, 0 inside. */
export function rectDistance(x, z, x0, z0, x1, z1) {
  const dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0;
  const dz = z < z0 ? z0 - z : z > z1 ? z - z1 : 0;
  return Math.sqrt(dx * dx + dz * dz);
}

/** Ring membership with hysteresis: enters at `radius`, leaves beyond `radius + slack`. */
export function inRing(distance, radius, slack, wasIn) {
  return distance <= (wasIn ? radius + slack : radius);
}

/** Rectangle of quadrant q (0 NW, 1 NE, 2 SW, 3 SE) of a tile. */
export function quadRect(tile, q, out = { x0: 0, z0: 0, x1: 0, z1: 0 }) {
  const half = (tile.x1 - tile.x0) / 2;
  out.x0 = tile.x0 + (q & 1) * half;
  out.z0 = tile.z0 + (q >> 1) * half;
  out.x1 = out.x0 + half;
  out.z1 = out.z0 + half;
  return out;
}

const byDistance = (a, b) => a.dist - b.dist || a.iz - b.iz || a.ix - b.ix;

/**
 * In-bounds tiles whose rectangle is within `radius` of a point.
 * @param {object} world
 * @param {number} x @param {number} z @param {number} radius metres
 * @param {object[]} [out] list to fill
 * @param {(ix: number, iz: number) => { dist: number }} [cell] supplies the entries; default: new ones
 * @returns {{ ix: number, iz: number, dist: number }[]} nearest first
 */
export function tilesWithin(world, x, z, radius, out = [], cell = (ix, iz) => ({ ix, iz, dist: 0 })) {
  const { tileSize: ts, tilesX, tilesZ, bounds: { xMin, zMin } } = world;
  let n = 0;
  const ix0 = Math.max(0, Math.floor((x - radius - xMin) / ts) - 1);
  const ix1 = Math.min(tilesX - 1, Math.floor((x + radius - xMin) / ts) + 1);
  const iz0 = Math.max(0, Math.floor((z - radius - zMin) / ts) - 1);
  const iz1 = Math.min(tilesZ - 1, Math.floor((z + radius - zMin) / ts) + 1);
  for (let iz = iz0; iz <= iz1; iz++) {
    for (let ix = ix0; ix <= ix1; ix++) {
      const x0 = xMin + ix * ts;
      const z0 = zMin + iz * ts;
      const dist = rectDistance(x, z, x0, z0, x0 + ts, z0 + ts);
      if (dist > radius) continue;
      const entry = cell(ix, iz);
      entry.dist = dist;
      out[n++] = entry;
    }
  }
  out.length = n;
  return sortInPlace(out, byDistance);
}

const rect = { x0: 0, z0: 0, x1: 0, z1: 0 };
/**
 * Jobs that stand between us and complete LOD0 quadrants: all those of a tile that has one. Its
 * LOD1 counts too, because an LOD0 quadrant is shown only once the LOD1 of its tile is in (S5).
 */
const isNear = (tile) => tile.qlod.includes(0);

export class TileStream {
  /**
   * @param {object} o
   * @param {object} o.world ctx.world
   * @param {object} o.events ctx.events
   * @param {object} o.scheduler ctx.scheduler
   * @param {() => { lod0Radius: number, lod1Radius: number }} o.knobs
   * @param {number} o.slack hysteresis in metres
   * @param {() => { x: number, z: number }} o.camera focus while not pinned
   * @param {() => object|undefined} [o.physics] the physics system, when installed
   * @param {() => boolean} [o.loading] true while loading: more parallel fetches
   * @param {() => Promise<void>} [o.nextFrame] end of the next frame; absent in manual mode
   * @param {boolean} [o.manual] no frame loop: `settle()` drives `update()` and `flush()` itself
   * @param {(error: Error, where: string) => void} [o.onError]
   */
  constructor(o) {
    Object.assign(this, {
      physics: () => undefined, loading: () => false, nextFrame: null, manual: false, onError: () => {},
    }, o);
    /** Active tiles, key → tile. */
    this.active = new Map();
    /** Current focus point. */
    this.focus = { x: 0, z: 0 };
    this._pin = null;
    this._frozen = true;
    this._dirty = true;                 // rings not evaluated for the current focus yet
    this._seen = { r0: 0, r1: 0 };      // radii of the last evaluation
    this._cells = [];                   // tile index → { ix, iz, key, dist }, filled on demand
    this._cell = (ix, iz) => (this._cells[ix + iz * this.world.tilesX] ||= { ix, iz, key: this.world.tileKey(ix, iz), dist: 0 });
    this._ring = [];                    // tiles in reach at the last evaluation
    this._turn = 0;                     // number of that evaluation
    this._loads = new Map();            // key → { data, busy, failures, wait, turn }
    this._wanted = 0;                   // in-ring tiles that are not active yet
    this._wantedNear = 0;               // the same within the LOD0 radius
    this._ground = null;                // collider gate of `playable`: null, a token, 'done'
    this._holds = new Set();            // { label } of every `hold` not released yet
  }

  /** Freeze or release event delivery. Core releases it when every `init` has resolved (S3). */
  setFrozen(frozen) {
    this._frozen = frozen;
  }

  /** Pin the focus to a point; `setFocus(null)` makes it follow the camera again. */
  setFocus(x, z) {
    this._pin = x === null || x === undefined ? null : { x, z };
    this._dirty = true;
    // Only another place needs its colliders again; unpinning goes on from where we are.
    if (this._pin && (x !== this.focus.x || z !== this.focus.z)) this._ground = null;
  }

  /** True while the focus is pinned. */
  get pinned() {
    return this._pin !== null;
  }

  /** `{ x0, z0, x1, z1 }` of quadrant q of a tile. */
  quadRect(tile, q) {
    return quadRect(tile, q);
  }

  /** The active tile containing a point, or null. */
  tileAt(x, z) {
    const { ix, iz } = this.world.tileAt(x, z);
    return this.active.get(this.world.tileKey(ix, iz)) || null;
  }

  /** True when no tile in the rings is pending, no tile job is queued and nobody holds (S7). */
  get ready() {
    return !this._frozen && !this._dirty && this._wanted === 0 && this._holds.size === 0 && this.scheduler.tileJobs() === 0;
  }

  /**
   * Keep `ready` false, and `settle()` waiting, for work that is not a tile job, such as the
   * far field. Release it in a `finally`: until then every teleport waits too.
   * @param {string} label starts with the system id; see `holds`
   * @returns {() => void} release; may be called more than once
   */
  hold(label) {
    if (typeof label !== 'string' || !label) throw new TypeError('stream.hold needs a label');
    const token = { label };
    this._holds.add(token);
    return () => { this._holds.delete(token); };
  }

  /** Labels of the holds in force. */
  get holds() {
    return Array.from(this._holds, (token) => token.label);
  }

  /**
   * Weaker gate for first play: LOD0 quadrants around the focus and the LOD1 of their tiles
   * built, colliders in place (S7). Does not wait for `hold`.
   * Holds until the focus is pinned to another place.
   */
  get playable() {
    return this._ground === 'done';
  }

  /** Advance the gate behind `playable`: near quadrants first, then the colliders around the focus. */
  _checkGround() {
    if (this._ground !== null || this._frozen || this._dirty || this._wantedNear > 0) return;
    if (this.scheduler.tileJobs(isNear) > 0) return;
    const physics = this.physics();
    if (!physics || !physics.ensureAround) {
      this._ground = 'done';
      return;
    }
    const token = {};
    this._ground = token;
    const done = () => { if (this._ground === token) this._ground = 'done'; };
    physics.ensureAround(this.focus.x, this.focus.z, 150).then(done, (error) => {
      this.onError(error, 'ensureAround');
      done();
    });
  }

  /** Evaluate the rings and emit events. Called by Game once per frame. */
  update() {
    if (this._frozen) return;
    const c = this._pin || this.camera();
    if (!(Number.isFinite(c.x) && Number.isFinite(c.z))) return;
    const { x, z } = c;
    const { lod0Radius: r0, lod1Radius: r1 } = this.knobs();
    const { focus, _seen: seen } = this;
    const same = !this._dirty && x === focus.x && z === focus.z && r0 === seen.r0 && r1 === seen.r1;
    if (!same || this._loads.size > 0) {
      focus.x = x;
      focus.z = z;
      seen.r0 = r0;
      seen.r1 = r1;
      this._dirty = false;
      this._evaluate(x, z, r0, r1);
    }
    this._checkGround();
  }

  _evaluate(x, z, r0, r1) {
    const { slack } = this;

    let gone = false;
    for (const tile of this.active.values()) {
      if (!inRing(rectDistance(x, z, tile.x0, tile.z0, tile.x1, tile.z1), r1, slack, true)) {
        this._exit(tile);
        gone = true;
      }
    }
    if (gone) this.scheduler.sweep();

    const ring = tilesWithin(this.world, x, z, r1 + slack, this._ring, this._cell);
    const turn = ++this._turn;
    this._wanted = 0;
    this._wantedNear = 0;
    let busy = 0;
    for (const l of this._loads.values()) if (l.busy) busy++;
    const parallel = this.loading() ? 8 : 4;
    for (const { ix, iz, key, dist } of ring) {
      let tile = this.active.get(key);
      if (!tile) {
        let load = this._loads.get(key);
        if (!inRing(dist, r1, slack, load !== undefined)) continue;
        if (!load) {
          load = { data: null, busy: false, failures: 0, wait: 0, turn };
          this._loads.set(key, load);
        }
        load.turn = turn;
        if (load.data) {
          tile = this._enter(ix, iz, key, load.data);
          this._loads.delete(key);
        } else {
          this._wanted++;
          if (dist <= r0) this._wantedNear++;
          if (!load.busy && --load.wait <= 0 && busy < parallel) {
            busy++;
            this._fetch(ix, iz, load);
          }
          continue;
        }
      }
      this._updateQuads(tile, x, z, r0, slack);
    }
    for (const [key, load] of this._loads) if (load.turn !== turn && !load.busy) this._loads.delete(key);
  }

  /**
   * Resolves when `ready` holds for the current focus and physics has seen the colliders.
   * In manual mode it runs the scheduler to completion itself.
   */
  async settle() {
    await this._until(() => this.ready);
    this._checkGround();
    const physics = this.physics();
    if (physics && physics.sync) physics.sync();
  }

  /** Resolves when `playable` holds. `onProgress(0…1)` reports the share of LOD0 work done. */
  async settlePlayable(onProgress = () => {}) {
    let most = 1;
    await this._until(() => {
      this._checkGround();
      if (this.playable) return true;
      const left = this._wantedNear * 4 + this.scheduler.tileJobs(isNear);
      most = Math.max(most, left);
      onProgress(1 - left / most);
      return false;
    });
    onProgress(1);
  }

  /** Await a promise that may need scheduler jobs to resolve (manual mode has no loop). */
  async drain(promise) {
    return this.manual ? this.scheduler.drain(promise) : promise;
  }

  /**
   * Send every tile away (quality re-initialisation, dispose) and drop every hold, since the
   * systems go next. Leaves the stream frozen.
   */
  reset() {
    for (const tile of [...this.active.values()]) this._exit(tile);
    this.scheduler.sweep();
    this._loads.clear();
    this._holds.clear();
    this._frozen = true;
    this._dirty = true;
    this._ground = null;
  }

  async _until(condition) {
    if (!this.manual) {
      do await this.nextFrame(); while (!condition());
      return;
    }
    for (;;) {
      if (this._frozen) throw new Error('stream.settle() before the systems are initialised');
      this.update();
      const fetching = [...this._loads.values()].filter((l) => l.busy).map((l) => l.promise);
      if (fetching.length) await Promise.race(fetching);
      this.scheduler.flush();
      if (condition()) return;
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    }
  }

  _fetch(ix, iz, load) {
    load.busy = true;
    load.promise = this.world.loadTile(ix, iz).then((data) => {
      load.data = data;
    }, (error) => {
      load.failures++;
      load.wait = this.manual ? 0 : 60 * load.failures;      // frames until the next attempt
      if (load.failures >= RETRIES) {
        this.onError(error, 'loadTile');
        load.data = emptyTile(ix, iz, this.world);
      }
    }).finally(() => { load.busy = false; });
  }

  _enter(ix, iz, key, data) {
    const ts = this.world.tileSize;
    const x0 = this.world.bounds.xMin + ix * ts;
    const z0 = this.world.bounds.zMin + iz * ts;
    const tile = { ix, iz, key, x0, z0, x1: x0 + ts, z1: z0 + ts, data, alive: true, qlod: [1, 1, 1, 1] };
    this.active.set(key, tile);
    this.world.retainTile(ix, iz);
    this.events.emit('tile:enter', { tile });
    if (!data.empty) {
      this.scheduler.add(() => this.world.surfaceGridJob(ix, iz), { priority: 0, tile, label: 'core.surfaceGrid' });
    }
    return tile;
  }

  _updateQuads(tile, x, z, r0, slack) {
    for (let q = 0; q < 4; q++) {
      quadRect(tile, q, rect);
      const d = rectDistance(x, z, rect.x0, rect.z0, rect.x1, rect.z1);
      const lod = inRing(d, r0, slack, tile.qlod[q] === 0) ? 0 : 1;
      if (lod !== tile.qlod[q]) this._setLod(tile, q, lod);
    }
  }

  /** Emits `quad:lod`, then cancels the jobs queued for the quadrant before it (S4). */
  _setLod(tile, q, lod) {
    const prevLod = tile.qlod[q];
    const old = this.scheduler.quadJobs(tile, q);
    tile.qlod[q] = lod;
    this.events.emit('quad:lod', { tile, q, lod, prevLod });
    this.scheduler.cancel(old);
  }

  _exit(tile) {
    for (let q = 0; q < 4; q++) if (tile.qlod[q] === 0) this._setLod(tile, q, 1);
    tile.alive = false;
    this.active.delete(tile.key);
    this.events.emit('tile:exit', { tile });
    this.world.releaseTile(tile.ix, tile.iz);
  }
}
