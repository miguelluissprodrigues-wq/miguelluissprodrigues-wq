/**
 * The projection of the tile map: world metres → design px round the centre of the picture. Pure, unit-tested in Node.
 * x east, z south, headings as compass bearings; on paper x to the right and y down.
 */
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** Side of the map, design px. */
export const SIDE = 200;
const FOOT = 1.5;
const NEAR = 2;
const FAR = 4;

/** Metres of one design px: on foot 1.5; at the wheel 2 up to 50 km/h, then up to 4 at 110 km/h. @param {number} speed m/s */
export function scaleFor(driving, speed) {
  if (!driving) return FOOT;
  return NEAR + (FAR - NEAR) * clamp((Math.abs(speed) * 3.6 - 50) / 60, 0, 1);
}

/** Smooth approach: about two thirds of the way in a third of a second, all of it in one. */
export const ease = (from, to, dt) => (Math.abs(to - from) < 1e-3 ? to : from + (to - from) * (1 - Math.exp(-4 * dt)));

export class ChartView {
  constructor(side = SIDE) {
    this.side = side;
    this.x = 0;
    this.z = 0;
    /** Metres per design px. */
    this.scale = FOOT;
    /** Bearing that points up: 0 with north up. */
    this.up = 0;
    this._cos = 1;
    this._sin = 0;
  }

  set(x, z, scale, up = 0) {
    this.x = x;
    this.z = z;
    this.scale = scale;
    if (up !== this.up) {
      this.up = up;
      this._cos = Math.cos(up);
      this._sin = Math.sin(up);
    }
    return this;
  }

  /** Design px from the centre: `[right, down]`. */
  toMap(x, z, out = [0, 0]) {
    const dx = (x - this.x) / this.scale;
    const dz = (z - this.z) / this.scale;
    out[0] = dx * this._cos + dz * this._sin;
    out[1] = dz * this._cos - dx * this._sin;
    return out;
  }

  /** The way back: world metres `[x, z]`. */
  toWorld(px, py, out = [0, 0]) {
    out[0] = this.x + (px * this._cos - py * this._sin) * this.scale;
    out[1] = this.z + (px * this._sin + py * this._cos) * this.scale;
    return out;
  }

  /** As `toMap`, but what lies outside sticks to the edge, `margin` px inside it, on its bearing. `out[2]` is 1 then. */
  toEdge(x, z, margin = 8, out = [0, 0, 0]) {
    this.toMap(x, z, out);
    const half = this.side / 2 - margin;
    const over = Math.max(Math.abs(out[0]), Math.abs(out[1])) / half;
    out[2] = over > 1 ? 1 : 0;
    if (over > 1) {
      out[0] /= over;
      out[1] /= over;
    }
    return out;
  }
}

/**
 * Must the cached picture be painted again?
 * @param {{ x: number, z: number, half: number, scale: number, version: number } | null} sheet what there is: centre, half its side in metres, metres per px it was made for
 * @param {{ x: number, z: number, scale: number }} view where the window is and the scale it goes to @param {number} version of the data
 * @param {number} reach metres from the centre that the map shows
 * @returns {'' | 'none' | 'moved' | 'scale' | 'data'} why; '' = no
 */
export function staleness(sheet, view, version, reach) {
  if (!sheet) return 'none';
  const off = Math.max(Math.abs(view.x - sheet.x), Math.abs(view.z - sheet.z));
  if (off + reach > sheet.half - 0.3 * (sheet.half - reach)) return 'moved';
  const k = view.scale / sheet.scale;
  if (k > 1.22 || k < 0.75) return 'scale';
  return version !== sheet.version ? 'data' : '';
}
