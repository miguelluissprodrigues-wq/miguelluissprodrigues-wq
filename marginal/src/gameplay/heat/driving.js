/**
 * How the player drives: speeding, the wrong side, red lamps, pavements. Looks five times a second at the road he is on. Three-free.
 * `driving(…)` says what goes on; whether a patrol sees it is not asked here.
 */
import { DRIVING } from '../../content/police.js';

const EVERY = 0.2;
const RAISED = new Set(['pavement', 'plaza', 'lawn', 'sand', 'garden']);

export class DrivingWatch {
  /** @param {object} world @param {(signal: number, group: number) => string} lamp @param {(kind: string) => void} on */
  constructor(world, lamp, on) {
    Object.assign(this, { world, lamp, on });
    this.t = 0; this.age = { speeding: 0, wrongWay: 0, wrongSide: 0, pavement: 0 }; this.quiet = new Map(); this.line = null; this.off = false;
    this.hit = {}; this.near = { maxDist: 14, heading: 0, y: 0, headingTol: Math.PI };
    this.public = this.world.roads.flagMask('private');
  }

  /** He has got in, perhaps where no road is: to roll off a forecourt or out of a park is no offence until he has reached the street. */
  begin() { this.reset(); this.off = true; }

  reset() { for (const k of Object.keys(this.age)) this.age[k] = 0; this.line = null; }

  _say(kind) { if ((this.quiet.get(kind) ?? 0) > 0) return; this.quiet.set(kind, DRIVING.again); this.on(kind); }

  _last(key, is, dt) { this.age[key] = is ? this.age[key] + dt : 0; return this.age[key] >= DRIVING[key]; }

  /** @param {number} dt s @param {{ x, y, z }} p @param {number} heading way he moves, rad @param {number} speed m/s ≥ 0 */
  tick(dt, p, heading, speed) {
    this.t += dt;
    if (this.t < EVERY) return;
    const step = this.t; this.t = 0;
    for (const [k, v] of this.quiet) if (v > 0) this.quiet.set(k, v - step);
    const { roads, classes } = this.world;
    this.near.heading = undefined; this.near.y = p.y;
    const e = roads.nearestEdge(p.x, p.z, this.near, this.hit);
    const { edges } = roads;
    const lane = Boolean(e) && Math.abs(e.offset) < edges.width[e.edge] / 2 + 0.4;
    if (lane) this.off = false;
    if (speed < DRIVING.slow) { this.reset(); return; }
    const surface = classes.surface[this.world.surfaceAt(p.x, p.z)].name;
    const on = e && Math.abs(e.offset) < edges.width[e.edge] / 2 + 1;
    if (this._last('pavement', !this.off && RAISED.has(surface) && !lane, step)) this._say('pavement');
    if (!on || edges.flags[e.edge] & roads.flagMask('circuit')) { this.age.speeding = this.age.wrongWay = this.age.wrongSide = 0; this.line = null; return; }
    const limit = edges.speed[e.edge] || 50;
    if (this._last('speeding', speed * 3.6 > limit * DRIVING.over + DRIVING.plus, step)) this._say('speeding');
    const along = roads.pointAlong(e.edge, e.s)[2];
    const c = Math.cos(heading - along);
    const dir = c >= 0 ? 0 : 1; const de = 2 * e.edge + dir;
    const oneway = !roads.isPermitted(2 * e.edge + 1);
    const straight = Math.abs(c) > 0.75;
    if (this._last('wrongWay', oneway && dir === 1 && straight, step)) this._say('wrongWay');
    const left = !oneway && straight && edges.width[e.edge] > 5.4 && (dir ? -e.offset : e.offset) < roads.dividerOffset(e.edge) * (dir ? -1 : 1) - 1.3;
    if (this._last('wrongSide', left, step)) this._say('wrongWay');
    // ---- the line of a lamp: he was before it while it was red, and now he is past it
    const signal = edges.signal[de];
    const toEnd = dir ? e.s : edges.length[e.edge] - e.s;
    if (this.line && (this.line.de !== de) && straight) {
      if (this.line.d < speed * step + 9 && this.line.red > 0.25) this._say('redLight');
      this.line = null;
    }
    if (signal >= 0 && toEnd < 28 && straight) {
      const red = this.lamp(signal >> 2, signal & 3) === 'red';
      if (!this.line) this.line = { de, d: toEnd, red: 0 };
      this.line.d = toEnd;
      this.line.red = red ? this.line.red + step : 0;
    } else if (this.line?.de === de) this.line = null;
  }
}
