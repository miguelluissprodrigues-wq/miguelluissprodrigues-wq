/**
 * Two drivers under orders nose to nose where only one fits: one of them backs up along the street to the next place where both have room, stands
 * there at the edge and lets the other one by. Who it is follows from the street alone, so that both come to the same answer: whoever has the
 * shorter way back; when that is the same, the one who came into the world later. Three-free.
 */
import { boxesOverlap } from './track.js';

const STEP = 2;                        // m between two places that are looked at
const SURE = 3;                        // so many places in a row must be free: he swings out to the edge there
const FAR = 64;                        // m back at most
const AIR = 0.3;                       // m between the two, and to the edge of the street
const FAST = 45;                       // km/h: nobody backs out into a road on which more is allowed …
const DEAR = 70;                       // … unless the other one has no way at all: it counts as so many metres
const AHEAD = 3.2;                     // m along the line at which he aims while he backs up
const PATIENCE = 30;                   // s after which he goes on whatever the other one does
const P = [0, 0, 0];
const ME = { x: 0, z: 0, s: 0, c: 0, hl: 0, hw: 0 };
const HIM = { x: 0, z: 0, s: 0, c: 0, hl: 0, hw: 0 };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function box(o, x, z, heading, spec) { o.x = x; o.z = z; o.s = Math.sin(heading); o.c = Math.cos(heading); o.hl = spec.dims.length / 2; o.hw = spec.dims.width / 2 + 0.1; return o; }

/**
 * The way back for `me`, from the place where he stands to the first at which `other` gets past him.
 * @param {object} world @param {{ x, z, heading, y? }} at @param {{ dims: { length, width } }} me @param {{ dims }} other
 * @param {{ x, z, heading, hl, hw }[]} boxes what stands near, without the two
 * @returns {{ pts: number[], cost: number } | null} `pts` x, z in turn, a metre or two apart
 */
export function wayBack(world, at, me, other, boxes) {
  const { roads } = world; const { edges, nodes } = roads;
  const hit = roads.nearestEdge(at.x, at.z, { maxDist: 9, heading: at.heading, y: at.y }) ?? roads.nearestEdge(at.x, at.z, { maxDist: 9 });
  if (!hit) return null;
  let e = hit.edge; let s = hit.s;
  roads.pointAlong(e, s, P, 0);
  let up = Math.cos(P[2] - at.heading) < 0;            // backwards is towards larger s?
  const beside = (at.x - P[0]) * Math.cos(at.heading) + (at.z - P[1]) * Math.sin(at.heading);      // how far to his right he stands now
  const line = []; let clear = 0; const mine = me.dims.width + 0.2; const his = other.dims.width + 0.2; let extra = 0; const seen = new Set([e]);
  for (let gone = 0; gone < FAR; gone += STEP) {
    s += up ? STEP : -STEP;
    const L = edges.length[e];
    if (s < 0 || s > L) {                              // over the node into the street that goes on straightest
      const node = roads.endNode(up ? 2 * e : 2 * e + 1); const over = up ? s - L : -s; let best = -1; let least = 2.2; roads.pointAlong(e, up ? L : 0, P, 0); const back = up ? P[2] : P[2] + Math.PI;
      for (let i = nodes.adjStart[node]; i < nodes.adjStart[node + 1]; i++) {
        const de = nodes.adj[i]; const o = de >> 1; if (seen.has(o)) continue; roads.pointAlong(o, de & 1 ? edges.length[o] : 0, P, 0);
        const turn = Math.abs(wrap((de & 1 ? P[2] + Math.PI : P[2]) - back)); if (turn < least) { least = turn; best = de; }
      }
      if (best < 0) return null;
      e = best >> 1; seen.add(e); up = !(best & 1); s = up ? over : edges.length[e] - over;
      if ((edges.speed[e] || 50) > FAST) extra = DEAR;
    }
    const wide = edges.width[e]; const room = wide / 2 - me.dims.width / 2 - AIR; const side = Math.max(0, room);
    roads.pointAlong(e, s, P, 0); const heading = up ? P[2] + Math.PI : P[2]; const rx = Math.cos(heading); const rz = Math.sin(heading);   // to his right
    const x = P[0] + rx * side; const z = P[1] + rz * side; line.push(P[0], P[1], rx, rz, side);
    if (gone < 4 || wide < mine + his + 3 * AIR) { clear = 0; continue; }
    const a = box(ME, x, z, heading, me); const y = -(wide / 2 - other.dims.width / 2 - AIR); let free = true;
    for (const o of boxes) { HIM.x = o.x; HIM.z = o.z; HIM.s = Math.sin(o.heading); HIM.c = Math.cos(o.heading); HIM.hl = o.hl; HIM.hw = o.hw; if (boxesOverlap(a, HIM)) { free = false; break; } }
    // He has to get past on his side over the whole length of who waits.
    if (free) { const b = box(ME, P[0] + rx * y, P[1] + rz * y, heading, other); b.hl += me.dims.length / 2; for (const o of boxes) { HIM.x = o.x; HIM.z = o.z; HIM.s = Math.sin(o.heading); HIM.c = Math.cos(o.heading); HIM.hl = o.hl; HIM.hw = o.hw; if (boxesOverlap(b, HIM)) { free = false; break; } } }
    clear = free ? clear + 1 : 0;
    if (clear < SURE) continue;
    // The way he came, and over to the edge on the last metres.
    const n = line.length / 5; const pts = [at.x, at.z];
    for (let i = 0; i < n; i++) { const k = Math.min(1, Math.max(0, (i - n + 1 + SURE + 1) / (SURE + 1))); const lat = beside + (line[5 * i + 4] - beside) * k * k * (3 - 2 * k); pts.push(line[5 * i] + line[5 * i + 2] * lat, line[5 * i + 1] + line[5 * i + 3] * lat); }
    return { pts, cost: gone + extra };
  }
  return null;
}

/** Has `a` to make way for `b`? Both give the same answer when either asks. `x.cost`: of `wayBack`, Infinity without one. */
export const givesWay = (a, b) => (Math.abs(a.cost - b.cost) > 0.5 ? a.cost < b.cost : a.id > b.id);

export class Retreat {
  /** @param {object} vehicle @param {object} other the vehicle that is let by @param {number[]} pts of `wayBack` */
  constructor(vehicle, other, pts) { this.vehicle = vehicle; this.other = other; this.pts = pts; this.next = 1; this.t = 0; this.there = false; this.held = 0; }

  /**
   * Once a tick. @param {number} h s @param {{ x, z, heading }} b his body @param {number} free m behind him
   * @returns {boolean} false: it is over, he goes on
   */
  tick(h, b, free) {
    const { vehicle, other, pts } = this; const n = pts.length / 2; this.t += h;
    const fx = Math.sin(b.heading); const fz = -Math.cos(b.heading); const p = other.alive ? other.body.translation(O) : null;
    const along = p ? (p.x - b.x) * fx + (p.z - b.z) * fz : -99; const far = p ? Math.hypot(p.x - b.x, p.z - b.z) : 99; const long = (vehicle.spec.dims.length + other.spec.dims.length) / 2;
    if (along < -long * 0.6 || (this.there && far > 30) || this.t > PATIENCE + n * 1.6) return false;
    while (this.next < n - 1 && (pts[2 * this.next] - b.x) * fx + (pts[2 * this.next + 1] - b.z) * fz > -0.2) this.next++;
    let i = this.next; while (i < n - 1 && Math.hypot(pts[2 * i] - b.x, pts[2 * i + 1] - b.z) < AHEAD) i++;
    const dx = pts[2 * i] - b.x; const dz = pts[2 * i + 1] - b.z; const behind = dx * fx + dz * fz; const side = dz * fx - dx * fz;       // side: + to his right
    if (i === n - 1 && behind > -0.6) this.there = true;
    const back = -vehicle.state.speed; const { lock } = vehicle.tuning; const blocked = free < 0.8 + back * 0.2;
    this.held = blocked && !this.there ? this.held + h : 0; if (this.held > 6) return false;                              // somebody stands behind him: another try later
    INPUT.steer = this.there ? 0.0011 : Math.min(0.997, Math.max(-0.997, Math.atan((2 * vehicle.spec.dims.wheelbase * side) / Math.max(dx * dx + dz * dz, 1)) / lock)) || 0.0011;
    INPUT.throttle = this.there || blocked ? 0 : back < 1.8 ? -0.5 : 0; INPUT.brake = this.there || blocked ? 0.7 : back > 2.4 ? 0.3 : 0;
    vehicle.setInput(INPUT);
    return true;
  }
}
const O = { x: 0, y: 0, z: 0 };
const INPUT = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
