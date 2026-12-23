/**
 * Where a vehicle may move on its own (DESIGN 6.3 R10f): quadrants at LOD0 whose static colliders
 * exist. The stream announces LOD0 before physics has built decks, kerbs and walls, so the level alone
 * is not enough: a car would fall through its bridge.
 */
const AT = { ix: 0, iz: 0 };

export class SolidGround {
  constructor(ctx) {
    this.ctx = ctx;
    this._tile = null;                 // of the last question, with its corner: most come from the same tile
  }

  /** May a vehicle stand on whatever is at this point? */
  at(x, z) {
    const { stream, world, systems } = this.ctx;
    let tile = this._tile;
    if (!tile || !tile.alive || x < tile.x0 || x >= tile.x1 || z < tile.z0 || z >= tile.z1) {
      world.tileAt(x, z, AT);
      tile = stream.active.get(world.tileKey(AT.ix, AT.iz));
      this._tile = tile;
    }
    if (!tile) return false;
    const q = (x >= (tile.x0 + tile.x1) / 2 ? 1 : 0) + (z >= (tile.z0 + tile.z1) / 2 ? 2 : 0);
    return tile.qlod[q] === 0 && systems.physics.isBuilt(tile, q);
  }
}
