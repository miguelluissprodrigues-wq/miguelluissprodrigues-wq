/**
 * Which single vehicle is drawn at its finest and mirrors its street: the one the camera follows. Nobody has to say which that
 * is: a chase camera looks at it, so it is close to the axis of the view, in front of the eye and near. Three-free.
 */

/** Seconds for which another vehicle must have been the better choice before it takes over. */
const PATIENCE = 2;
/** … and by how much its score must be lower. */
const BETTER = 0.9;
/** The one that has it keeps it to this many times the distance at which it can get it. */
const KEEP = 1.15;
/** Metres of distance that a metre beside the axis of the view weighs. */
const BESIDE = 6;

/**
 * Distance within which a vehicle can be the followed one: a multiple of how far the game's chase camera is behind a vehicle of
 * this length, so that a bus counts as well as a small car, at speed and in the far view too.
 * @param {number} reach the knob `hero` @param {number} length metres
 */
export const followRange = (reach, length) => reach * (2.6 + 1.2 * length);

/**
 * How well a vehicle fits: lower is better, `Infinity` cannot be chosen.
 * @param {{ position: { x, y, z }, matrixWorld: { elements: number[] }, projectionMatrix: { elements: number[] } }} camera looks along −Z
 * @param {number[]} m `matrixWorld.elements` of the vehicle @param {number[][]} bounds its local box, [min, max]
 * @param {number} distance metres
 */
export function followScore(camera, m, bounds, distance) {
  const { x, y, z } = camera.position;                        // no arrays and no closures: every vehicle asks once a frame
  const lo = bounds[0]; const hi = bounds[1];
  if (distance < hi[2] - lo[2]) {                              // from inside or from the bonnet: that is the one that is driven
    let inside = true;
    for (let a = 0; a < 3 && inside; a++) {
      const p = (x - m[12]) * m[4 * a] + (y - m[13]) * m[4 * a + 1] + (z - m[14]) * m[4 * a + 2];
      inside = p > lo[a] - 0.3 && p < hi[a] + 0.3;
    }
    if (inside) return 0;
  }
  const h = (lo[1] + hi[1]) / 2;                              // the middle of the body, from the eye
  const cx = m[12] + m[4] * h - x; const cy = m[13] + m[5] * h - y; const cz = m[14] + m[6] * h - z;
  const e = camera.matrixWorld.elements;
  const right = cx * e[0] + cy * e[1] + cz * e[2];
  const up = cx * e[4] + cy * e[5] + cz * e[6];
  const ahead = -(cx * e[8] + cy * e[9] + cz * e[10]);
  const p = camera.projectionMatrix.elements;
  if (ahead <= 0 || Math.abs(right) * p[0] > ahead || Math.abs(up) * p[5] > ahead) return Infinity;   // its middle is not in the picture
  return distance + BESIDE * Math.hypot(right, up);
}

export class Followed {
  constructor() {
    /** The vehicle that has it, or null. */
    this.owner = null;
    this._frame = -1;
    this._ownScore = Infinity;                                // of the owner in this frame, so far
    this._rival = null; this._rivalScore = Infinity;          // the best of all others
    this._since = null;                                       // since when some other one has been better
  }

  /**
   * One question per vehicle and frame. The answer rests on what all vehicles said in the frame before, so that it does not
   * depend on their order.
   * @param {object} who @param {number} score of `followScore`; below 0: this one, at once, whatever the others say
   * @param {number} distance metres @param {number} range within which it can get it
   * @param {number} frame number of the frame @param {number} now seconds
   * @returns {boolean} whether it has it
   */
  ask(who, score, distance, range, frame, now) {
    if (frame !== this._frame) this._settle(frame, now);
    if (this.owner === who) {
      if (distance < range * KEEP) { this._ownScore = score; return true; }
      this.leave(who);
    } else if (distance < range && score < this._rivalScore) { this._rival = who; this._rivalScore = score; }
    return false;
  }

  _settle(frame, now) {
    this._frame = frame;
    const best = this._rivalScore; const own = this._ownScore;
    const rival = this._rival;
    this._rival = null; this._rivalScore = this._ownScore = Infinity;
    if (!rival || best === Infinity) { this._since = null; return; }
    if (this.owner) {
      if (best >= own * BETTER && !(best < 0 && own >= 0)) { this._since = null; return; }
      this._since ??= now;                                    // whoever it is: two that take turns count as one
      if (best >= 0 && now - this._since < PATIENCE) return;
    }
    this.owner = rival;
    this._since = null;
  }

  /** A vehicle is gone or too far away. */
  leave(who) {
    if (this.owner === who) { this.owner = null; this._since = null; this._ownScore = Infinity; }
    if (this._rival === who) { this._rival = null; this._rivalScore = Infinity; }
  }
}
