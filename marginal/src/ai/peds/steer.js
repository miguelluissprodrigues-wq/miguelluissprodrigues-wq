/** Cheap local steering: a grid of people, and the choice of a heading that hits nothing. Three-free, no allocation. */
import { hyp } from './pause.js';
import { REACH } from './walls.js';

const CELL = 4; const SIZE = 1024;
const slotOf = (i, j) => (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) & (SIZE - 1);

/** Who is near whom: refilled every tick. Items need `x`, `z`. */
export class Near {
  constructor() { this.head = new Int32Array(SIZE); this.next = new Int32Array(256); this.items = []; }
  fill(list) {
    this.head.fill(-1); this.items = list;
    if (this.next.length < list.length) this.next = new Int32Array(list.length * 2);
    for (let k = 0; k < list.length; k++) { const s = slotOf(Math.floor(list[k].x / CELL), Math.floor(list[k].z / CELL)); this.next[k] = this.head[s]; this.head[s] = k; }
  }
  /** Items within r of (x, z), into `out`; at most `max`. */
  query(x, z, r, out, max = 64) {
    out.length = 0; const r2 = r * r; const i1 = Math.floor((x + r) / CELL); const j1 = Math.floor((z + r) / CELL);
    for (let i = Math.floor((x - r) / CELL); i <= i1; i++) for (let j = Math.floor((z - r) / CELL); j <= j1; j++) {
      for (let k = this.head[slotOf(i, j)]; k >= 0; k = this.next[k]) {
        const o = this.items[k]; if (Math.floor(o.x / CELL) !== i || Math.floor(o.z / CELL) !== j) continue;
        if ((o.x - x) ** 2 + (o.z - z) ** 2 <= r2 && out.length < max) out.push(o);
      }
    }
    return out;
  }
}

/** Distance from (x, z) to the outline of a vehicle record, negative inside. */
export function vehicleGap(v, x, z) {
  const rx = x - v.x; const rz = z - v.z; const f = Math.abs(rx * v.fx + rz * v.fz) - v.half; const s = Math.abs(rz * v.fx - rx * v.fz) - v.wide;
  return f > 0 && s > 0 ? hyp(f, s) : Math.max(f, s);
}

const TRY = [0, 0.22, -0.22, 0.45, -0.45, 0.8, -0.8, 1.25, -1.25, 1.75, -1.75];
/** Personal space: centres closer than this are a collision (m). */
export const SPACE = 0.52;

/**
 * Best heading near `want.heading`. `me`: { x, z, h, speed, group, thin }, `want`: { heading, speed, side, half, along }: `side` metres right
 * of the path's line, `half` the half width that may be used (Infinity off the paths), `along` the heading of the path.
 * @param {object[]} others people near @param {object[]} vehicles records near @param {object | null} walls
 * @param {{ heading: number, slow: number }} out `slow`: factor for the speed
 */
export function steer(me, want, others, vehicles, walls, out) {
  let best = Infinity; out.heading = want.heading; out.slow = 1; const v = Math.max(0.6, want.speed);
  for (let k = 0; k < TRY.length; k++) {
    const a = want.heading + TRY[k]; const dx = Math.sin(a); const dz = -Math.cos(a);
    let cost = TRY[k] * TRY[k] * 0.9 + (TRY[k] < 0 ? 0.03 : 0); let slow = 1;   // to the right when in doubt
    if (cost >= best) continue;
    if (want.half < 100) {
      const over = Math.abs(want.side + Math.sin(a - want.along) * 0.9) - want.half + 0.18;
      if (over > 0) cost += over * 2 + over * over * 10;
    }
    if (walls) {
      const near = walls.clearance(me.x + dx * 0.45, me.z + dz * 0.45); const far = walls.clearance(me.x + dx * 1.1, me.z + dz * 1.1);
      if (near < 0.22) cost += 6; else if (near < 0.32) cost += 0.5;
      if (far < 0.22) cost += 2.2; else if (far < 0.32) cost += 0.25;
    }
    for (let i = 0; i < others.length && cost < best; i++) {
      const o = others[i]; if (o === me) continue;
      let space = o.group && o.group === me.group ? 0.34 : SPACE; if (me.thin) space *= 0.45;
      const rx = o.x - me.x; const rz = o.z - me.z; const os = o.speed || 0;
      const vx = dx * v - (os ? Math.sin(o.h) * os : 0); const vz = dz * v - (os ? -Math.cos(o.h) * os : 0);
      const v2 = vx * vx + vz * vz; let t = v2 > 1e-4 ? (rx * vx + rz * vz) / v2 : 0; t = t < 0 ? 0 : t > 2.5 ? 2.5 : t;
      const qx = rx - vx * t; const qz = rz - vz * t; const q = Math.sqrt(qx * qx + qz * qz);
      if (t === 0 && rx * dx + rz * dz <= 0) continue;       // behind, and not coming nearer
      if (q < space) { cost += (space - q) / space * (3 - t); if (t < 0.7 && q < space * 0.8) slow = Math.min(slow, 0.25 + t); }
    }
    for (let i = 0; i < vehicles.length && cost < best; i++) {
      const c = vehicles[i];
      if (vehicleGap(c, me.x + dx * 0.6, me.z + dz * 0.6) < 0.3) cost += 6; else if (vehicleGap(c, me.x + dx * 1.4, me.z + dz * 1.4) < 0.3) cost += 2;
    }
    if (cost < best) { best = cost; out.heading = a; out.slow = slow; }
  }
  if (best > 6) out.slow = Math.min(out.slow, 0.35);
  return out;
}
export { REACH };
