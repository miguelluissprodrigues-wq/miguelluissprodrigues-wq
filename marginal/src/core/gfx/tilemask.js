/** `ctx.gfx.tileMask` (DESIGN 4.8): which tiles have near geometry in the scene. */
import { DataTexture, NearestFilter, RGBAFormat, UnsignedByteType } from 'three';

const CHANNELS = { terrain: 0, buildings: 1, flora: 2, R: 0, G: 1, B: 2 };

export class TileMask {
  constructor(tilesX, tilesZ) {
    this.tilesX = tilesX;
    this.tilesZ = tilesZ;
    this.data = new Uint8Array(tilesX * tilesZ * 4);
    this.texture = new DataTexture(this.data, tilesX, tilesZ, RGBAFormat, UnsignedByteType);
    this.texture.minFilter = NearestFilter;
    this.texture.magFilter = NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.name = 'core.tileMask';
    this.texture.needsUpdate = true;
  }

  /**
   * @param {'terrain'|'buildings'|'flora'|'R'|'G'|'B'} channel
   * @param {number} ix
   * @param {number} iz
   * @param {boolean} on true once the mesh of the tile is in the scene; clear it before removing the mesh
   */
  set(channel, ix, iz, on) {
    const c = CHANNELS[channel];
    if (c === undefined) throw new RangeError('unknown tile mask channel: ' + channel);
    if (!(ix >= 0 && iz >= 0 && ix < this.tilesX && iz < this.tilesZ)) throw new RangeError(`tile ${ix}_${iz}`);
    const i = (ix + iz * this.tilesX) * 4 + c;
    const v = on ? 255 : 0;
    if (this.data[i] === v) return;
    this.data[i] = v;
    this.texture.needsUpdate = true;
  }

  /** @returns {boolean} false for tiles outside the world */
  get(channel, ix, iz) {
    const c = CHANNELS[channel];
    if (c === undefined) throw new RangeError('unknown tile mask channel: ' + channel);
    if (!(ix >= 0 && iz >= 0 && ix < this.tilesX && iz < this.tilesZ)) return false;
    return this.data[(ix + iz * this.tilesX) * 4 + c] === 255;
  }

  /** Clear every channel (quality re-initialisation). */
  clear() {
    this.data.fill(0);
    this.texture.needsUpdate = true;
  }
}
