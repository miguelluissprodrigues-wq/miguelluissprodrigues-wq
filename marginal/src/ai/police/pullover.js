/**
 * A driver of the town who answers the player's lamp: a stand-in on the orders of `traffic.spawnScripted` for as long as the traffic has no such driver of its own (docs/systems/police.md, "Needs from others"). He goes on for a moment, then rolls to the kerb
 * and stands; or he runs. Three-free.
 */
import { keepTo } from './helm.js';
import { Trail, avoid, yieldTo } from './pursuit.js';
import { pointOn, predict } from './roads.js';

const P = { x: 0, y: 0, z: 0 }; const Q = { x: 0, y: 0, z: 0, w: 1 }; const ME = {}; const WAY = { side: 0, slow: Infinity, at: Infinity }; const HIT = {};
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export class PullOver {
  /** @param {object} sys of index.js @param {object} vehicle @param {object} driver of `traffic.spawnScripted` @param {{ how: string, after: number }} answer see `answerLamp` */
  constructor(sys, vehicle, driver, answer) {
    Object.assign(this, { sys, vehicle, driver, answer }); this.t = 0; /** 'goes' | 'pulls' | 'stands' | 'runs' */ this.state = 'goes'; this.line = null; this.x = this.z = this.y = this.heading = this.v = 0; this.off = 0; this.turn = 0; this.input = { throttle: 0, brake: 0, steer: 0, handbrake: 0, off: 0, turn: 0 }; this.still = 0; this.n = 0;
    this.read(); this.ahead();
  }

  read() { const { body, state } = this.vehicle; const p = body.translation(P); const q = body.rotation(Q); this.x = p.x; this.y = p.y; this.z = p.z; this.v = state.speed; this.heading = Math.atan2(-2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); }

  /** On along his lane for as long as he has not made up his mind. */
  ahead() { const { world } = this.sys.ctx; const way = predict(world, this.x, this.z, this.heading, 500, this.y); let q = null; for (let m = 460; m > 60 && !q; m -= 80) q = pointOn(world, way, m); if (q) void this.driver.driveTo({ x: q.x, z: q.z }, { speed: Math.max(25, Math.min(60, this.v * 3.6)) }); }

  /** The line from his lane to the kerb: it ends where he stands. */
  lay() {
    const { world } = this.sys.ctx; const { roads } = world; const { dims } = this.vehicle.spec; const way = predict(world, this.x, this.z, this.heading, 200, this.y); if (!way.length) return false;
    const first = roads.nearestEdge(this.x, this.z, { maxDist: 25, y: this.y }, HIT); const flip = way[0].de & 1 ? -1 : 1; const from = first && first.edge === way[0].edge ? first.offset * flip : 0;
    let end = Math.max(16, (this.v * this.v) / 4.4 + 9); const line = new Trail({ step: 2, count: Infinity });
    // Not in the mouth of a street: on to the piece behind it.
    for (let k = 0; k < 6; k++) { const q = pointOn(world, way, end); if (!q) break; const l = roads.edges.length[q.edge]; if (l > 26 && Math.min(q.s, l - q.s) < 9) end += 8; else break; }
    for (let m = 0; m <= end; m += 2) {
      const q = pointOn(world, way, m); if (!q) break; const side = roads.edges.width[q.edge] / 2 - dims.width / 2 - 0.25; const k = clamp((m - 2) / Math.min(26, end * 0.75), 0, 1); const s = from + (side - from) * k * k * (3 - 2 * k);
      line.pts.push({ x: q.x + Math.cos(q.heading) * s, z: q.z + Math.sin(q.heading) * s });
    }
    if (line.pts.length < 5) return false; this.line = line; return true;
  }

  /** @param {number} h s @returns {string} state */
  tick(h) {
    const { vehicle, driver, sys } = this; if (!vehicle.alive || vehicle.state.wrecked || !driver.alive) { this.state = 'gone'; return this.state; } this.t += h; this.read(); this.still = Math.abs(this.v) < 0.4 ? this.still + h : 0;
    if (this.state === 'goes' && this.t > this.answer.after) {
      if (this.answer.how === 'runs') { this.state = 'runs'; void driver.flee(sys.him.vehicle ?? { x: sys.him.x, z: sys.him.z }, { speed: 95 }); } else if (vehicle.mode !== 'rails') { this.state = 'pulls'; if (!this.lay()) this.line = null; driver.stop(); }
    }
    if (this.state === 'runs') { if (driver.order !== 'flee' && this.t % 1 < h) void driver.flee(sys.him.vehicle ?? { x: sys.him.x, z: sys.him.z }, { speed: 95 }); return this.state; }
    if (this.state === 'pulls') this.roll(); else if (this.state === 'stands' && this.n++ % 15 === 0) this.stand();
    return this.state;
  }

  roll() {
    const { vehicle, line, input, sys } = this; const v = Math.max(0, this.v); let want = 0;
    if (line) {
      const i = line.near(this.x, this.z, 9); const left = i < 0 ? 0 : line.left(i); want = left < 1.6 ? 0 : Math.min(Math.sqrt(2 * 2.2 * Math.max(0, left - 1.2)), Math.max(4, line.speed(i, 20, 4, 3, v)));
      if (i >= 0) { ME.x = this.x; ME.z = this.z; ME.v = v; ME.hw = vehicle.spec.dims.width / 2; ME.pts = line.pts; ME.i = i; ME.step = 2; ME.self = vehicle; ME.other = null; avoid(ME, line.pts[Math.min(i + 4, line.pts.length - 1)], sys.things(), WAY); ME.pts = null; want = Math.min(want, WAY.slow, yieldTo(ME, this.heading, sys.people(), vehicle.spec.dims.length / 2)); keepTo(vehicle, this, line.pts, i, 0, want, input); }
    }
    if (want < 0.3) { input.throttle = 0; input.brake = Math.min(1, 0.3 + v * 0.1); if (!line) input.steer = 0.0011; }
    vehicle.setInput(input); const { lights } = vehicle.input; if (!lights?.right) vehicle.input.lights = { ...(typeof lights === 'object' ? lights : null), right: true };
    if (this.still > 0.4 && want < 1.2) { this.state = 'stands'; this.stand(); } else if (this.still > 6) { this.state = 'stands'; this.stand(); }
  }

  stand() { this.vehicle.setInput({ throttle: 0, brake: 0.6, steer: 0, handbrake: 1, lights: { hazard: true } }); }

  /** Off he drives again, by the rules; `sys.follow` takes him away when nobody looks. */
  go() { this.state = 'free'; this.vehicle.setInput({ handbrake: 0, brake: 0, lights: undefined }); this.ahead(); }
}
