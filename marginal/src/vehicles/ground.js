/**
 * Where a vehicle may move on its own (DESIGN 6.3 R10f): quadrants at LOD0 whose static colliders
 * exist. The stream announces LOD0 before physics has built decks, kerbs and walls, so the level alone
 * is not enough: a car would fall through its bridge. Consumes `quad:lod`.
 */
import { quadRect } from '../world/stream.js';

const READY = Symbol('ready');
const AT = { ix: 0, iz: 0 };

export class SolidGround {
  /** Create it in `init`, after physics, whose own handler of `quad:lod` then runs first. */
  constructor(ctx) {
    this.ctx = ctx;
    /** tile → per quadrant null, a token while its colliders are awaited, or READY. */
    this.quads = new WeakMap();
    this.off = ctx.events.on('quad:lod', ({ tile, q, lod }) => {
      if (lod === 0) this._await(tile, q);
      else if (this.quads.has(tile)) this.quads.get(tile)[q] = null;
    });
  }

  /** May a vehicle stand on whatever is at this point? */
  at(x, z) {
    const { stream, world } = this.ctx;
    world.tileAt(x, z, AT);
    const tile = stream.active.get(world.tileKey(AT.ix, AT.iz));
    if (!tile) return false;
    const q = (x >= (tile.x0 + tile.x1) / 2 ? 1 : 0) + (z >= (tile.z0 + tile.z1) / 2 ? 2 : 0);
    if (tile.qlod[q] !== 0) return false;
    const state = this.quads.get(tile)?.[q];
    if (!state) this._await(tile, q);                  // LOD0 since before we listened
    return state === READY;
  }

  _await(tile, q) {
    if (!this.quads.has(tile)) this.quads.set(tile, [null, null, null, null]);
    const states = this.quads.get(tile);
    const token = {};
    states[q] = token;
    const r = quadRect(tile, q);
    this.ctx.systems.physics.ensureAround((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, 0).then((complete) => {
      if (states[q] === token) states[q] = complete ? READY : null;             // the quadrant may have gone and come back meanwhile
    }, (error) => this.ctx.debug.error('vehicles', error, 'ensureAround'));
  }

  dispose() {
    this.off();
  }
}
