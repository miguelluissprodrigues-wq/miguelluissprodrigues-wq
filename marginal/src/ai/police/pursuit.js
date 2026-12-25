/**
 * Where a police vehicle steers in a pursuit, and how fast: along the track the fugitive left, into a place round him, or at the
 * corner of his car. Pure functions and one ring of points; three-free.
 */
import { hyp } from './helm.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** The way he came, a point every few metres. */
export class Trail {
  constructor({ step = 2.5, count = 160 } = {}) { this.step = step; this.count = count; this.pts = []; }

  clear() { this.pts.length = 0; }

  /** @param {boolean} wheels was he at the wheel? */
  add(x, y, z, wheels) {
    const l = this.pts[this.pts.length - 1];
    if (l) {
      const d = hyp(x - l.x, z - l.z);
      if (d < this.step) return;
      if (d > 30) this.clear();                          // put somewhere else
    }
    this.pts.push({ x, y, z, wheels });
    if (this.pts.length > this.count) this.pts.shift();
  }

  /** Index of the point nearest to a place, the later of equals; −1 when none is within `reach`. */
  near(x, z, reach) {
    const { pts } = this; let best = -1; let bar = reach > 0.5 ? (reach - 0.5) * (reach - 0.5) : 0;      // squared: what the next one has to stay under, half a metre nearer than the last
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i]; const dx = p.x - x; const dz = p.z - z; const d2 = dx * dx + dz * dz;
      if (d2 < bar) { best = i; const d = Math.sqrt(d2) - 0.5; if (d <= 0) break; bar = d * d; }
    }
    return best;
  }

  /** Metres left from point i to the end. */
  left(i) { return (this.pts.length - 1 - i) * this.step; }

  /**
   * Highest speed at point i for what comes within `look` metres: the bends at `grip` m/s² sideways, reached with `brake` m/s².
   * @param {number} v m/s now: the way that passes until he brakes
   */
  speed(i, look, grip, brake, v) {
    const { pts, step } = this; const w = Math.max(1, Math.round(6 / step));
    let most = 70;
    for (let k = Math.max(w, i); k < pts.length - w && (k - i) * step < look; k++) {
      const a = pts[k - w]; const b = pts[k]; const c = pts[k + w];
      const ux = b.x - a.x; const uz = b.z - a.z; const wx = c.x - b.x; const wz = c.z - b.z;
      const turn = Math.abs(Math.atan2(ux * wz - uz * wx, ux * wx + uz * wz));
      if (turn < 0.04) continue;
      const r = (hyp(ux, uz) + hyp(wx, wz)) / 2 / turn;
      most = Math.min(most, Math.sqrt(grip * r + 2 * brake * Math.max(0, (k - i) * step - 3 - v * 0.25)));
    }
    return Math.max(3.5, most);
  }
}

/** Places round a fugitive's vehicle, in its frame: metres ahead and to the right. */
export const PLACES = {
  behind: { a: -7.5, s: 0 }, left: { a: 0.6, s: -2.7 }, right: { a: 0.6, s: 2.7 }, front: { a: 8.5, s: 0 }, tail: { a: -12, s: 1.4 }, second: { a: -14, s: -1 },
};

/**
 * Who takes which place: the nearest behind, the next ones beside and in front when they are to box him in.
 * @param {{ along: number, side: number, role: string }[]} units metres in his frame @param {boolean} box
 * @returns {string[]} a key of `PLACES` for each unit
 */
export function givePlaces(units, box) {
  const order = units.map((u, i) => i).sort((a, b) => hyp(units[a].along + 6, units[a].side) - hyp(units[b].along + 6, units[b].side));
  const out = new Array(units.length);
  const free = box ? ['behind', 'left', 'right', 'front', 'tail', 'second'] : ['behind', 'tail', 'second'];
  for (const i of order) {
    const u = units[i];
    let pick;
    if (u.role === 'shadow') pick = 'tail';                                      // motorcycles keep their distance and never push
    else if (box && u.role === 'flank') pick = [u.side < 0 ? 'left' : 'right', 'left', 'right', 'front'].find((p) => free.includes(p));
    pick ??= free[0] ?? 'second';
    if (pick !== 'second' && pick !== 'tail') free.splice(free.indexOf(pick), 1);
    out[i] = pick;
  }
  return out;
}

/**
 * Speed to hold a place that moves with him.
 * @param {number} gap m to the place along the way he goes, + ahead of me @param {number} his m/s @param {number} most
 */
export const holdSpeed = (gap, his, most) => clamp(his + (gap > 0 ? Math.sqrt(2 * 3 * gap) * 0.9 : gap * 0.7), 0, most);

const SIDES = [0, -1.1, 1.1, -2.2, 2, -3.2, -4.2];         // m beside the line that he tries, + right: the left is where the room is
const MET = [];                                             // reused: per thing, where on the line, how far beside, how wide, how fast along

/**
 * Round what stands or drives in the way: which offset from the line leaves most room, and how fast past or up to it.
 * @param {{ x, z, v, hw, pts?: { x, z }[], i?: number, step?: number }} me `pts`: the line he keeps to, from index `i`; without it, straight to `aim`
 * @param {{ x, z }} aim @param {{ x, z, heading, vx, vz, hl, hw }[]} things
 * @param {{ side: number, slow: number, at: number }} out metres to shift to the right, and the highest speed (Infinity: free); `at`: metres to the nearest in the way
 */
export function avoid(me, aim, things, out) {
  const { pts } = me; const reach = Math.min(9 + me.v * 1.5, 52);
  let fx = 0; let fz = 0;
  if (!pts) { const dx = aim.x - me.x; const dz = aim.z - me.z; const l = hyp(dx, dz) || 1; fx = dx / l; fz = dz / l; }
  let n = 0;
  for (let t = 0; t < things.length; t++) {
    const o = things[t];
    const rx = o.x - me.x; const rz = o.z - me.z;
    if (Math.abs(rx) > reach + 9 || Math.abs(rz) > reach + 9) continue;
    let a; let s; let vo;
    if (pts) {
      let best = 100; let k = -1; const last = Math.min(pts.length - 1, me.i + Math.ceil((reach + 6) / me.step));
      for (let j = me.i; j < last; j++) { const d = (pts[j].x - o.x) ** 2 + (pts[j].z - o.z) ** 2; if (d < best) { best = d; k = j; } }
      if (k < 0) continue;
      const q = pts[k + 1]; const w = hyp(q.x - pts[k].x, q.z - pts[k].z) || 1; fx = (q.x - pts[k].x) / w; fz = (q.z - pts[k].z) / w;
      a = (k - me.i) * me.step + (o.x - pts[k].x) * fx + (o.z - pts[k].z) * fz; s = (o.z - pts[k].z) * fx - (o.x - pts[k].x) * fz;
    } else { a = rx * fx + rz * fz; s = rz * fx - rx * fz; }
    vo = o.vx * fx + o.vz * fz;
    const turn = Math.abs(Math.sin(o.heading - Math.atan2(fx, -fz))); const long = o.hl * (1 - turn) + o.hw * turn;
    if (a < 1 || a - long > reach) continue;
    const closing = me.v - vo;
    if (a - long > 7 && closing < 0.5) continue;
    const soon = clamp(a / Math.max(closing, 3), 0, 1.6);
    const m = MET[n] ?? (MET[n] = {}); n++;
    m.a = Math.max(0, a - long - 2.4); m.s = s + clamp((o.vz * fx - o.vx * fz) * soon, -4, 4); m.half = o.hw + (o.hl - o.hw) * turn + me.hw + 0.35; m.v = vo;
  }
  out.side = 0; out.slow = Infinity; out.at = Infinity;
  let best = -Infinity;
  for (let t = 0; t < SIDES.length; t++) {
    const side = SIDES[t];
    let near = Infinity; let v = 0;
    for (let i = 0; i < n; i++) { const m = MET[i]; if (Math.abs(m.s - side) < m.half && m.a < near) { near = m.a; v = m.v; } }
    if (side === 0) out.at = near;
    const worth = Math.min(near, reach) + Math.max(0, v) * 1.2 - Math.abs(side) * 2.2;
    if (worth > best + 0.5) { best = worth; out.side = side; out.slow = near === Infinity ? Infinity : Math.max(0, Math.sign(v) * Math.sqrt(Math.max(0, v * v + 2 * 5.5 * near)) || Math.sqrt(2 * 5.5 * near)); }
    if (near === Infinity) break;
  }
  return out;
}

/** Aim at the rear corner of his car to turn it round: from behind, on the side where I am. `along`, `side`: me in his frame. */
export function pitAim(along, side) {
  const s = side < 0 ? -1 : 1;
  if (along < -5.2 || Math.abs(side) > 4.2) return { a: -2.2, s: s * 2.15, push: false };        // beside his rear wheel first
  return { a: -1.2, s: s * 0.5, push: true };
}

/**
 * Seconds towards an arrest. In a vehicle: standing, with a vehicle of ours within `unit` m or somebody at the door. Quick with somebody at the door or two vehicles round him, slow for one alone.
 * @param {number} meter 0…1 @param {{ speed, units, officers, seen }} now numbers within reach
 * @param {{ still, seconds, alone, ease }} tune @param {number} h s
 */
export function arrestMeter(meter, { speed, units, officers, seen }, tune, h) {
  const held = seen && speed < tune.still && (units > 0 || officers > 0);
  if (!held) return Math.max(0, meter - h * tune.ease);
  return Math.min(1, meter + h / (officers > 0 || units > 1 ? tune.seconds : tune.alone));
}

/**
 * On foot, the same bar: held or cornered. One of them cannot hold somebody who runs; two can. While he lies there it never gets full, and it waits until he has had time to run.
 * @param {number} meter 0…1 @param {{ near: number, speed: number, down?: boolean, rising?: boolean }} now officers within reach, m/s of the player, whether he lies on the ground, or has only just got up @param {object} tune `POLICE.grab`
 */
export function grabMeter(meter, { near, speed, down = false, rising = false }, tune, h) {
  if (near > 0 && down) return meter > tune.lying ? Math.max(tune.lying, meter - h * tune.ease) : Math.min(tune.lying, meter + (0.5 * h) / tune.seconds);
  const held = near > 0 && speed < (near >= tune.pack ? tune.run : tune.loose);
  if (held && rising) return meter;
  return held ? Math.min(1, meter + h / tune.seconds) : Math.max(0, meter - h * tune.ease);
}
