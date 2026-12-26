/**
 * Two drivers under orders nose to nose where only one fits: one of them backs up along the street to the next place where both have room and stands
 * there at the edge, or round the next corner into a side street the other one does not want, and lets him by. Who it is follows from the street alone, so that both come to the same answer: whoever has the
 * shorter way back; when that is the same, the one who came into the world later. Three-free.
 */
import { boxesOverlap } from './track.js';

const STEP = 2;                        // m between two places that are looked at
const SURE = 3;                        // so many places in a row must be free: he swings out to the edge there
const FAR = 420;                       // m back at most
const CORNER = 10;                     // a side street counts as so many metres more than a wide place: it is backed into round a corner …
const DEEP = 30;                       // m into a side street at most: two streets may run side by side for a while
const SHARP = 20;                      // … and this many if the corner is a sharp one
const AIR = 0.3;                       // m between the two, and to the edge of the street
const FAST = 45;                       // km/h: nobody backs out into a road on which more is allowed …
const DEAR = 70;                       // … unless the other one has no way at all: it counts as so many metres
const AHEAD = 3.2;                     // m along the line at which he aims while he backs up
const IDLE = 6;                        // s that the other one stands although there is room for him
const PATIENCE = 30;                   // s after which he goes on whatever the other one does
const P = [0, 0, 0];
const ME = { x: 0, z: 0, s: 0, c: 0, hl: 0, hw: 0 };
const HIM = { x: 0, z: 0, s: 0, c: 0, hl: 0, hw: 0 };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function box(o, x, z, heading, spec) { o.x = x; o.z = z; o.s = Math.sin(heading); o.c = Math.cos(heading); o.hl = spec.dims.length / 2; o.hw = spec.dims.width / 2 + 0.1; return o; }

/** The street that leaves a node with the least bend from `heading`, or -1. @param {(e: number) => boolean} no edges out of the question */
function straightest(roads, node, heading, no, most) {
  const { nodes, edges } = roads; let best = -1; let least = most;
  for (let i = nodes.adjStart[node]; i < nodes.adjStart[node + 1]; i++) {
    const de = nodes.adj[i]; const o = de >> 1; if (no(o)) continue; roads.pointAlong(o, de & 1 ? edges.length[o] : 0, P, 0);
    const turn = Math.abs(wrap((de & 1 ? P[2] + Math.PI : P[2]) - heading)); if (turn < least) { least = turn; best = de; }
  }
  return best;
}

const hits = (a, boxes) => {
  for (const o of boxes) { HIM.x = o.x; HIM.z = o.z; HIM.s = Math.sin(o.heading); HIM.c = Math.cos(o.heading); HIM.hl = o.hl; HIM.hw = o.hw; if (boxesOverlap(a, HIM)) return true; }
  return false;
};

/** Where `other` drives round a node: along `from`, a street that ends there, and along those of `avoid` that begin there. As boxes. */
function corridor(roads, node, from, avoid, other) {
  const { nodes, edges } = roads; const out = [];
  for (let i = nodes.adjStart[node]; i < nodes.adjStart[node + 1]; i++) {
    const de = nodes.adj[i]; const e = de >> 1; if (e !== from && !avoid.has(e)) continue; const L = edges.length[e]; const hw = Math.max(other.dims.width / 2 + AIR, Math.min(edges.width[e] / 2, 2.2));
    for (let s = 1; s < Math.min(L, 24); s += 2) { roads.pointAlong(e, de & 1 ? L - s : s, P, 0); out.push({ x: P[0], z: P[1], heading: P[2], hl: 1.2, hw }); }
  }
  return out;
}

/** Into the street `de` from its beginning, tail first, until he is off the way of the other: x, z in turn every metre, or null. */
function pocket(roads, de, me, wide, boxes, way, no) {
  const { edges } = roads; const deep = me.dims.length / 2 + wide / 2 + 1.5; const pts = []; const seen = new Set([de >> 1]); let s = 0;
  for (let gone = 1; ; gone++) {
    s++;
    if (s > edges.length[de >> 1]) {
      const back = de & 1; roads.pointAlong(de >> 1, back ? 0 : edges.length[de >> 1], P, 0); s -= edges.length[de >> 1];
      de = straightest(roads, roads.endNode(de), back ? P[2] + Math.PI : P[2], (o) => seen.has(o) || no(o), 1.2); if (de < 0) return null; seen.add(de >> 1);
    }
    roads.pointAlong(de >> 1, de & 1 ? edges.length[de >> 1] - s : s, P, 0); pts.push(P[0], P[1]);
    if (gone < deep) continue;
    if (gone > DEEP || hits(box(ME, P[0], P[1], P[2], me), boxes)) return null;
    if (!hits(ME, way)) return pts;
  }
}

/**
 * The way back for `me`, from the place where he stands to the first at which `other` gets past him: a stretch of street wide enough for both, or a
 * side street that is not on the way of `other`.
 * @param {object} world @param {{ x, z, heading, y? }} at @param {{ dims: { length, width } }} me @param {{ dims }} other
 * @param {{ x, z, heading, hl, hw }[]} boxes what stands near, without the two
 * @param {{ avoid?: Set<number>, tried?: number[] }} [o] `avoid`: edges on which `other` goes on; `tried`: x, z in turn of places he could not get to
 * @returns {{ pts: number[], cost: number } | null} `pts` x, z in turn, a metre or two apart
 */
export function wayBack(world, at, me, other, boxes, { avoid = NOWHERE, tried = [] } = {}) {
  const { roads } = world; const { edges, nodes } = roads;
  const hit = roads.nearestEdge(at.x, at.z, { maxDist: 9, heading: at.heading, y: at.y }) ?? roads.nearestEdge(at.x, at.z, { maxDist: 9 });
  if (!hit) return null;
  let e = hit.edge; let s = hit.s;
  roads.pointAlong(e, s, P, 0);
  let up = Math.cos(P[2] - at.heading) < 0;            // backwards is towards larger s?
  const beside = (at.x - P[0]) * Math.cos(at.heading) + (at.z - P[1]) * Math.sin(at.heading);      // how far to his right he stands now
  const failed = (x, z) => { for (let i = 0; i < tried.length; i += 2) if (Math.hypot(tried[i] - x, tried[i + 1] - z) < 5) return true; return false; };
  const line = []; let clear = 0; const mine = me.dims.width + 0.2; const his = other.dims.width + 0.2; let extra = 0; const seen = new Set([e]); let side = null;
  // The way he came: beside the middle as he stands, as far as the street is wide enough.
  const along = (n, last) => {
    const pts = [at.x, at.z];
    for (let i = 0; i < n; i++) { const edge = Math.max(line[5 * i + 4], 0.2); const lat = last(i, Math.min(edge, Math.max(-edge, beside))); pts.push(line[5 * i] + line[5 * i + 2] * lat, line[5 * i + 1] + line[5 * i + 3] * lat); }
    return pts;
  };
  for (let gone = 0; gone < FAR && !(side && side.cost <= gone); gone += STEP) {
    s += up ? STEP : -STEP;
    const L = edges.length[e];
    if (s < 0 || s > L) {                              // over the node into the street that goes on straightest
      const node = roads.endNode(up ? 2 * e : 2 * e + 1); const over = up ? s - L : -s; roads.pointAlong(e, up ? L : 0, P, 0); const back = up ? P[2] : P[2] + Math.PI; const nx = P[0]; const nz = P[1];
      const way = corridor(roads, node, e, avoid, other);
      for (let i = nodes.adjStart[node]; i < nodes.adjStart[node + 1]; i++) {
        const de = nodes.adj[i]; const o = de >> 1; if (seen.has(o) || avoid.has(o)) continue;
        const pts = pocket(roads, de, me, edges.width[e], boxes, way, (q) => seen.has(q) || avoid.has(q)); if (!pts || failed(pts[pts.length - 2], pts[pts.length - 1])) continue;
        const turn = Math.abs(wrap(Math.atan2(pts[4] - nx, nz - pts[5]) - back));
        const cost = gone + pts.length / 2 + extra + CORNER + (turn > 2 ? SHARP : 0) + ((edges.speed[o] || 50) > FAST ? DEAR : 0);
        if (!side || cost < side.cost) side = { cost, pts, n: line.length / 5 };
      }
      const best = straightest(roads, node, back, (o) => seen.has(o), 2.2);
      if (best < 0) break;
      e = best >> 1; seen.add(e); up = !(best & 1); s = up ? over : edges.length[e] - over;
      if ((edges.speed[e] || 50) > FAST) extra = DEAR;
    }
    const wide = edges.width[e]; const room = wide / 2 - me.dims.width / 2 - AIR; const edge = Math.max(0, room);
    roads.pointAlong(e, s, P, 0); const heading = up ? P[2] + Math.PI : P[2]; const rx = Math.cos(heading); const rz = Math.sin(heading);   // to his right
    const x = P[0] + rx * edge; const z = P[1] + rz * edge; line.push(P[0], P[1], rx, rz, edge);
    if (gone < 4 || wide < mine + his + 3 * AIR || failed(x, z)) { clear = 0; continue; }
    const a = box(ME, x, z, heading, me); const y = -(wide / 2 - other.dims.width / 2 - AIR); let free = !hits(a, boxes);
    // He has to get past on his side over the whole length of who waits.
    if (free) { const b = box(ME, P[0] + rx * y, P[1] + rz * y, heading, other); b.hl += me.dims.length / 2; free = !hits(b, boxes); }
    clear = free ? clear + 1 : 0;
    if (clear < SURE) continue;
    // Over to the edge on the last metres.
    const n = line.length / 5; const pts = along(n, (i, lat) => { const k = Math.min(1, Math.max(0, (i - n + 1 + SURE + 1) / (SURE + 1))); return lat + (line[5 * i + 4] - lat) * k * k * (3 - 2 * k); });
    return { pts, cost: gone + extra };
  }
  if (!side) return null;
  // Round the corner in a bow that begins and ends some metres from it.
  const n = Math.max(0, side.n - 2); const pts = along(n, (i, lat) => lat * Math.max(0, 1 - i / 8)); const m = pts.length; const q = side.pts;
  const ax = pts[m - 2]; const az = pts[m - 1]; const cx = q[8]; const cz = q[9]; const nx = 1.5 * q[0] - 0.5 * q[2]; const nz = 1.5 * q[1] - 0.5 * q[3];
  for (let i = 1; i < 6; i++) { const t = i / 6; const u = 1 - t; pts.push(u * u * ax + 2 * u * t * nx + t * t * cx, u * u * az + 2 * u * t * nz + t * t * cz); }
  for (let i = 8; i < q.length; i += 2) pts.push(q[i], q[i + 1]);
  return { pts, cost: side.cost };
}
const NOWHERE = new Set();

/** Has `a` to make way for `b`? Both give the same answer when either asks. `x.cost`: of `wayBack`, Infinity without one. */
export const givesWay = (a, b) => (Math.abs(a.cost - b.cost) > 0.5 ? a.cost < b.cost : a.id > b.id);

export class Retreat {
  /** @param {object} vehicle @param {object} other the vehicle that is let by @param {number[]} pts of `wayBack` */
  constructor(vehicle, other, pts) { this.vehicle = vehicle; this.other = other; this.pts = pts; this.next = 1; this.t = 0; this.there = false; this.held = 0; this.idle = 0; }

  /** Did he get to where he was going, and did the other one use the room? If not, that place is no answer. */
  get failed() { return !this.there || this.idle > IDLE; }

  /** He has not moved at all: something stands right behind him. */
  get wedged() { return !this.there && this.next < 3; }

  /**
   * Once a tick. @param {number} h s @param {{ x, z, heading }} b his body @param {number} free m behind him
   * @returns {boolean} false: it is over, he goes on
   */
  tick(h, b, free) {
    const { vehicle, other, pts } = this; const n = pts.length / 2; this.t += h;
    const fx = Math.sin(b.heading); const fz = -Math.cos(b.heading); const p = other.alive ? other.body.translation(O) : null;
    const along = p ? (p.x - b.x) * fx + (p.z - b.z) * fz : -99; const far = p ? Math.hypot(p.x - b.x, p.z - b.z) : 99; const u = p ? other.body.linvel(U) : U; const leaves = p && far > 0.1 ? (u.x * (p.x - b.x) + u.z * (p.z - b.z)) / far : 0;       // m/s away from here
    const long = (vehicle.spec.dims.length + other.spec.dims.length) / 2;
    if (along < -long * 0.6 || (this.there && (far > 30 || (leaves > 1 && far > long + 2))) || this.t > PATIENCE + n * 1.6) return false;
    while (this.next < n - 1 && (pts[2 * this.next] - b.x) * fx + (pts[2 * this.next + 1] - b.z) * fz > -0.2) this.next++;
    let i = this.next; while (i < n - 1 && Math.hypot(pts[2 * i] - b.x, pts[2 * i + 1] - b.z) < AHEAD) i++;
    this.idle = this.there && p && Math.hypot(u.x, u.z) < 0.3 ? this.idle + h : 0; if (this.idle > IDLE) return false;      // arrived, or he still finds no way past
    const dx = pts[2 * i] - b.x; const dz = pts[2 * i + 1] - b.z; const behind = dx * fx + dz * fz; const side = dz * fx - dx * fz;       // side: + to his right
    if (i === n - 1 && behind > -0.6) this.there = true;
    const back = -vehicle.state.speed; const pace = n - i > 8 ? 2.2 : 1.8; const { lock } = vehicle.tuning; const blocked = free < 0.8 + back * 0.2;
    this.held = blocked && !this.there ? this.held + h : 0; if (this.held > 6) return false;                              // somebody stands behind him: another try later
    INPUT.steer = this.there ? 0.0011 : Math.min(0.997, Math.max(-0.997, Math.atan((2 * vehicle.spec.dims.wheelbase * side) / Math.max(dx * dx + dz * dz, 1)) / lock)) || 0.0011;
    INPUT.throttle = this.there || blocked ? 0 : back < pace ? -0.5 : 0; INPUT.brake = this.there || blocked ? 0.7 : back > pace + 0.5 ? 0.3 : 0;
    vehicle.setInput(INPUT);
    return true;
  }
}
const O = { x: 0, y: 0, z: 0 };
const U = { x: 0, y: 0, z: 0 };
const INPUT = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
