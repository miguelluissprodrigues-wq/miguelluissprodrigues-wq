/**
 * Crossing the street: may one step off the kerb now, and who is on which crossing. Three-free.
 *
 * Vehicles are plain records `{ x, z, fx, fz, speed, half, wide }`: position, unit nose direction, signed speed (m/s), half
 * length and half width (m).
 */

/** Does a value of `traffic.signalState` mean "go"? Accepts a word or `{ state }`. */
export const isGreen = (s) => (s && typeof s === 'object' ? s.state : s) === 'green';
export const isRed = (s) => (s && typeof s === 'object' ? s.state : s) === 'red';
/** Phase group of the pedestrians of a crossing signal (DATA_FORMAT 8.5). */
export const PED_GROUP = 2;
const NEAR_JUNCTION = 25;                          // m from the end of the edge: the crossing goes with the junction's signal
const COMFORT = 2.5;                               // m/s²: the braking one may expect of a driver at a zebra

/** May one step into the street at (x, z), where there is no crossing? Nobody comes within the next `seconds` and `wide` metres of there. */
export function quiet(x, z, seconds, vehicles, wide = 5) {
  for (const v of vehicles) {
    const speed = Math.abs(v.speed); if (speed < 0.6) continue; const s = v.speed < 0 ? -1 : 1; const rx = x - v.x; const rz = z - v.z; const f = (rx * v.fx + rz * v.fz) * s;
    if (f > -v.half - 1 && f < v.half + 1.5 + speed * seconds && Math.abs(rx * v.fz - rz * v.fx) < wide + 0.1 * Math.max(0, f)) return false;
  }
  return true;
}

export class Crossings {
  /** @param {object} world @param {() => object | undefined} traffic the traffic system, when there is one */
  constructor(world, traffic) {
    this.roads = world.roads; this.traffic = traffic;
    this.on = new Uint8Array(world.roads.crossings.count); this.waiting = new Uint8Array(world.roads.crossings.count); this.touched = [];
    this.marked = 1 << world.ids.crossingFlag.marked; this.p = [0, 0, 0];
  }

  // ---- who is where: refilled every tick
  begin() { for (const c of this.touched) { this.on[c] = 0; this.waiting[c] = 0; } this.touched.length = 0; }
  note(c, stepping) { if (c < 0) return; if (!this.on[c] && !this.waiting[c]) this.touched.push(c); const a = stepping ? this.on : this.waiting; if (a[c] < 255) a[c]++; }

  /** What drivers ask: people on the carriageway, and, on a zebra without a signal, those who wait to cross. */
  count(c) {
    if (!(c >= 0 && c < this.on.length)) return 0;
    const { crossings } = this.roads; const waiting = this.waiting[c];
    // Close to a junction they wait for the signal of the street: nobody need stop for them while it is green for drivers.
    return this.on[c] + (waiting && crossings.flags[c] & this.marked && crossings.signal[c] < 0 && this.signal(c) !== false ? waiting : 0);
  }

  /** `true` go, `false` wait, `null` no signal rules here. */
  signal(c) {
    const t = this.traffic(); if (!t || typeof t.signalState !== 'function') return null;
    const { crossings, edges } = this.roads;
    if (crossings.signal[c] >= 0) return isGreen(t.signalState(crossings.signal[c], PED_GROUP));
    const e = crossings.edge[c]; let rule = null;
    for (let dir = 0; dir < 2; dir++) {
      const code = edges.signal[2 * e + dir]; if (code < 0) continue;
      const left = dir ? crossings.s[c] : edges.length[e] - crossings.s[c]; if (left > NEAR_JUNCTION) continue;
      rule = (rule ?? true) && isRed(t.signalState(code >> 2, code & 3));
    }
    return rule;
  }

  /**
   * May somebody step onto crossing `c` now?
   * @param {number} c @param {number} seconds they need @param {object[]} vehicles @param {number} waited s @param {boolean} [hurry] runs for their life
   */
  clear(c, seconds, vehicles, waited, hurry = false) {
    const { roads, p } = this; const { crossings } = roads; const e = crossings.edge[c];
    const sig = hurry ? null : this.signal(c);
    if (sig === false) return false;
    roads.pointAlong(e, crossings.s[c], p); const [x, z] = p; const half = roads.edges.width[e] / 2;
    const yields = sig === true || (crossings.flags[c] & this.marked) !== 0 || waited > 20;
    for (const v of vehicles) {
      const rx = x - v.x; const rz = z - v.z; if (rx * rx + rz * rz > 8100) continue;
      const s = v.speed < 0 ? -1 : 1; const f = (rx * v.fx + rz * v.fz) * s; const l = Math.abs(rx * v.fz - rz * v.fx); const speed = Math.abs(v.speed);
      if (speed < 0.6) { if (Math.abs(f) < v.half + 1 && l < half + 1 && waited < 8) return false; continue; }
      if (f < -v.half - 1.5 || l > half + 2 + 0.12 * Math.max(0, f)) continue;
      const gap = f - v.half - 1.5; const eta = gap / speed;
      if (eta > (hurry ? 1.6 : seconds + 1)) continue;
      if (!hurry && yields && gap - 1 > speed * speed / (2 * COMFORT) + 0.7 * speed) continue;
      return false;
    }
    return true;
  }
}
