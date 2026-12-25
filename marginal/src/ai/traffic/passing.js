/**
 * Past something that stands in the way: a parked van, a wreck, the player's car. Three-free.
 *
 * How far beside his line a driver is (`agent.lat`, + right) follows from where he is, not from the time: a profile
 * goes from l0 to l1 between x0 and x1, stays, and goes to l2 between y0 and y1. So a manoeuvre works from standstill as well as at speed,
 * and the line that is tested here with the whole body is the line that is driven afterwards.
 *
 * On lanes he needs that are not his, he sets a block `{ agent, u0, u1, taken, until }`: whoever comes up to it and can still stop
 * does so at u0. Until he can go it is only a request (`taken` false): the next one who can stop easily lets him in.
 */
import { boxesOverlap, hyp } from './track.js';

const LOCK = 0.56;                     // rad, wheel angle a manoeuvre may ask for
const SIDE = 2.2;                      // m/s², side acceleration in one
const STEP = 0.4;                      // m between two tests of the body
const FULL = 0.15;                     // m of air round the body in the tests
const SPACES = [0.45, 0.25];           // m between the sides
const TAILS = [1.2, 3, 6];             // m past it before he goes back
const BACK = 7;                        // m a driver wants in front of him to get out; a long vehicle more
const FIRM = 5;                        // s after which he takes a gap that makes others brake
const LET = 9;                         // s somebody lets others go before him, at most
const TURN = 15;                       // s for which he has then done his bit

const F = [-0, -0, -0, -0];
const R = [-0, -0, -0, -0];
const ROOM = [-0, -0];
const ME = { x: 0, z: 0, s: 0, c: 0, hl: 0, hw: 0 };
const boxes = []; const pool = [];
const list = [];
const want = [];                       // [lane, u0, u1, opposite] in turn
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const profile = () => ({ x0: -0, x1: -0, l0: -0, l1: -0, y0: Infinity, y1: Infinity, l2: -0 });      // −0: see the agents in sim.js

export function latAt(p, X) {
  if (X >= p.y1) return p.l2;
  let t; let a; let b;
  if (X >= p.x1) { if (X <= p.y0) return p.l1; t = (X - p.y0) / (p.y1 - p.y0); a = p.l1; b = p.l2; } else { if (X <= p.x0) return p.l0; t = (X - p.x0) / (p.x1 - p.x0); a = p.l0; b = p.l1; }
  return a + (b - a) * t * t * (3 - 2 * t);
}

/** Metres aside per metre ahead. */
export function slopeAt(p, X) {
  if (X > p.x0 && X < p.x1) { const l = p.x1 - p.x0; const t = (X - p.x0) / l; return (6 * t * (1 - t) * (p.l1 - p.l0)) / l; }
  if (X > p.y0 && X < p.y1) { const l = p.y1 - p.y0; const t = (X - p.y0) / l; return (6 * t * (1 - t) * (p.l2 - p.l1)) / l; }
  return 0;
}

/** Speed at which `d` metres aside over `len` metres are comfortable. */
const calm = (d, len) => Math.max(1.6, len * Math.sqrt(SIDE / (6 * Math.max(Math.abs(d), 0.05))));

/** Most a driver on this profile may do at X. */
export function slideSpeed(p, X) {
  let v = Infinity;
  if (X < p.x1) v = calm(p.l1 - p.l0, p.x1 - p.x0);
  if (p.y1 < Infinity && X < p.y1) {
    const u = calm(p.l2 - p.l1, p.y1 - p.y0);
    v = Math.min(v, 8, Math.sqrt(u * u + 3.4 * Math.max(0, p.y0 - X)));
  }
  return v;
}

/** What the same thing on the road is called from tick to tick; the entries of `sim.obstacles` are used again. */
export const keyOf = (o) => o.vehicle ?? o.key ?? o;

/** Was this obstacle found to be clear of the line he drives, and is it where it was? */
export function cleared(a, o) {
  const k = keyOf(o);
  for (const c of a.clear) if (c.key === k) return Math.abs(c.x - o.x) < 0.4 && Math.abs(c.z - o.z) < 0.4;
  return false;
}

/** Everything that stands within `reach` of the agent → `boxes`. False when something that is no agent drives up. */
function collect(sim, a, reach, seconds) {
  while (boxes.length) pool.push(boxes.pop());
  const at = sim.point(a, a.X, F);
  const x = at[0]; const z = at[1];
  let quiet = true;
  for (const o of sim.obstacles) {
    if (o.agent === a) continue;
    const dx = x - o.x; const dz = z - o.z;
    const d = hyp(dx, dz);
    const v = hyp(o.vx, o.vz);
    if (o.agent && o.agent.v <= 0.5) continue;           // below, as one of us
    if (v > 0.5) {
      if (!o.person && d < v * Math.min(seconds, 7) + 12 && o.vx * dx + o.vz * dz > 0.6 * v * d) quiet = false;
      if (d > 14) continue;
    }
    if (d < reach + o.hl) put(o.x, o.z, Math.sin(o.heading), Math.cos(o.heading), o.hl, o.hw, keyOf(o));
  }
  for (const o of sim.agents) {
    if (o === a || (o.v > 0.5 && o !== a.ahead?.agent)) continue;
    const b = sim._box(o, o.box);
    if (Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach) put(b.x, b.z, b.s, b.c, b.hl, b.hw, o.phys?.vehicle ?? o, o);
  }
  return quiet;
}

function put(x, z, s, c, hl, hw, key, agent = null) {
  const b = pool.pop() ?? {};
  b.x = x; b.z = z; b.s = s; b.c = c; b.hl = hl; b.hw = hw; b.key = key; b.slack = 0; b.agent = agent;
  boxes.push(b);
}

/**
 * Drive the profile in the mind: does the body stay clear of `boxes` for `dist` metres, and can the wheels turn that far?
 * @param {{ segs: object[], front: number }} way the agent, or the lane he wants to change to
 */
function fits(sim, a, way, p, from, dist, onRoad) {
  let latR = p.l0 + (a.latR - a.lat);
  const { over, wb } = a;
  const ahead = wb / 2 + over - a.L / 2;
  ME.hl = a.L / 2 + FULL; ME.hw = a.hw + FULL;
  for (let d = 0; d <= dist; d += STEP) {
    const X = a.X + d;
    const lat = latAt(p, X);
    if (d > 0) latR += (lat - latR) * Math.min(1, STEP / wb);
    if (Math.abs(Math.atan(slopeAt(p, X)) - Math.atan2(lat - latR, wb)) > LOCK) return false;
    if (d < from) continue;
    sim.point(way, X - over, F, lat); sim.point(way, X - over - wb, R, latR);
    const dx = F[0] - R[0]; const dz = F[1] - R[1]; const l = hyp(dx, dz) || 1;
    ME.s = dx / l; ME.c = -dz / l;
    ME.x = (F[0] + R[0]) / 2 + ME.s * ahead; ME.z = (F[1] + R[1]) / 2 - ME.c * ahead;
    for (const b of boxes) {
      if (Math.abs(b.x - ME.x) > 14 || Math.abs(b.z - ME.z) > 14) continue;
      if (d === 0 && boxesOverlap(ME, b)) { b.slack = FULL + 0.04; continue; }      // he stands that close to it already
      if (boxesOverlap(ME, b, b.slack)) return false;
    }
    if (onRoad && !paved(sim.net.world)) return false;
  }
  return true;
}

/** Are all corners of `ME` on a road? Inside junctions nobody knows the kerbs. */
function paved(world) {
  const { asphalt, cobble } = world.ids.surface;
  for (let i = 0; i < 4; i++) {
    const l = i & 1 ? ME.hl : -ME.hl; const w = i & 2 ? ME.hw : -ME.hw;
    const under = world.surfaceAt(ME.x + ME.s * l + ME.c * w, ME.z - ME.c * l + ME.s * w);
    if (under !== asphalt && under !== cobble) return false;
  }
  return true;
}

/** Lengths to try for a move of `d` metres aside with `gap` metres in front → `list`, longest first. */
function lengths(a, d, gap) {
  const easy = Math.max(7, a.v * Math.sqrt(3 * Math.abs(d)));
  list.length = 0;
  for (const l of [Math.min(easy, gap + 1), gap + 0.5, gap * 0.85, 6.2, 5.2, 4.5]) {
    if (l < 4.4 || a.v > calm(d, l) * 1.2 || (list.length && l > list[list.length - 1] - 0.4)) continue;
    list.push(l);
  }
  return list;
}

// ---- lanes of others ------------------------------------------------------------------------

/**
 * May he use [u0, u1] of a lane for `seconds`? Nobody in it, and whoever comes is far enough; after a while of waiting: can stop.
 * @param {boolean} along the lane goes his way @param {number} nose his front bumper in it
 */
function laneFree(sim, a, lane, u0, u1, along, nose, seconds, firm) {
  for (const b of lane.blocks) if (b.agent !== a && b.taken && !along && b.u0 < u1 && b.u1 > u0) return false;
  for (const o of sim.agents) {
    if (o === a) continue;
    for (const p of o.segs) {
      if (p.seg !== lane) continue;
      const front = o.X - p.x0; const rear = front - o.L;
      if (rear > u1) continue;
      if (along && rear > nose + 2 + a.v && o.v > 2) continue;                    // drives on before him
      if (front > u0 - 0.1) return false;
      const d = u0 - front;
      if (o.v < 0.5) { if (o.reason === 'let' && o.still > LET) return false; continue; }      // stands; and it is his turn now
      if (along ? d < 3 + o.v * 1.1 + Math.max(0, o.v - Math.max(a.v, 3)) * 3 : d < o.v * (seconds + 1)) {
        if (!firm || d < (o.v * o.v) / 4 + o.v * 0.5 + 1.5) return false;
      }
    }
  }
  if (!along) return true;                             // who comes the other way: see `collect`
  for (const o of sim.obstacles) {                     // the player and others who are none of ours: they need not brake for him
    const v = hyp(o.vx, o.vz);
    if (o.agent || o.person || v <= 0.5) continue;
    lane.track.project(o.x, o.z, nose, 60, F);
    if (Math.abs(F[1]) > o.hw + a.hw + 0.3 || o.vx * F[2] + o.vz * F[3] < 0.5 * v) continue;
    const front = F[0] + o.hl;
    if (F[0] - o.hl > u1 || (F[0] - o.hl > nose + 2 + a.v && v > 2)) continue;
    if (u0 - front < 3 + v * 1.1 + Math.max(0, v - Math.max(a.v, 3)) * 3) return false;
  }
  return true;
}

function block(sim, a, lane, u0, u1, taken) {
  let b = null;
  for (const q of lane.blocks) if (q.agent === a) b = q;
  if (!b) { b = { agent: a, u0, u1, taken, until: 0 }; lane.blocks.push(b); a.blocks.push(lane); }
  b.u0 = Math.max(u0, 0); b.u1 = u1; b.taken = taken;
  b.until = taken ? Infinity : sim.time + 2.5;
}

/** Take back what he asked for or used on other lanes. */
export function unblock(a) {
  for (const lane of a.blocks) for (let i = lane.blocks.length - 1; i >= 0; i--) if (lane.blocks[i].agent === a) lane.blocks.splice(i, 1);
  a.blocks.length = 0;
}

/** Metres to the place where the agent has to stop for somebody who uses his lane, or Infinity. */
export function blockAhead(sim, a) {
  let best = Infinity;
  for (let i = a.front; i < a.segs.length; i++) {
    const { seg, x0 } = a.segs[i];
    if (x0 - a.X > 70) break;
    if (seg.kind !== 'lane' || !seg.blocks.length) continue;
    for (const b of seg.blocks) {
      const d = x0 + b.u0 - a.X;
      if (b.agent === a || d < 0 || d > best) continue;
      if (b.taken) { if ((a.v * a.v) / 12 < d) best = d; continue; }
      if (b.until < sim.time || a.big || a.panic > 0 || d > 55) continue;
      if (a.letting === b.agent && sim.time < a.letUntil) { if ((a.v * a.v) / 6 < d) best = d; continue; }     // made up his mind already
      if ((a.v * a.v) / 3.6 + a.v * 0.6 + 1.5 > d || sim.time < a.letNext) continue;
      a.letting = b.agent;
      a.letUntil = sim.time + LET + d / Math.max(a.v, 3); a.letNext = a.letUntil + TURN;
      best = d;
    }
  }
  return best;
}

// ---- the manoeuvres -------------------------------------------------------------------------

/** Whatever the tested line leaves behind it by X is clear of it. What stands further on is not: he has to see it again. */
function remember(sim, a, way, X) {
  a.clear.length = 0;
  sim.point(way, X, F);
  for (const b of boxes) if (b.key && (b.x - F[0]) * F[2] + (b.z - F[1]) * F[3] < -1) a.clear.push({ key: b.key, x: b.x, z: b.z });
}

/**
 * A line on to the neighbouring lane `next`, on which the agent's front bumper would be at `s`, `lat` beside its middle.
 * @param {number} on m beyond its end that have to be free as well
 * @returns {object|null} the profile
 */
export function lineInto(sim, a, next, s, lat, gap, on) {
  collect(sim, a, 45 + on, 0);
  const way = { segs: [{ seg: next, x0: a.X - s }], front: 0 };
  const p = profile();
  p.x0 = a.X; p.l0 = lat; p.y0 = p.y1 = Infinity;
  for (const len of lengths(a, lat, Math.min(gap, 40))) {
    if (s + len > next.len - 0.5) continue;
    p.x1 = a.X + len;
    if (fits(sim, a, way, p, 0, len + a.L + on, false)) { remember(sim, a, way, p.x1 + a.L); return p; }
  }
  return null;
}

export { laneFree, block };

/**
 * Round what stands in the way of the agent (`a.block`), beside it in his lane, through a neighbouring one or through the oncoming one.
 * @param {number} waited s
 * @returns {'' | 'space' | 'traffic'} '' when he is on his way, else what is missing
 */
export function around(sim, a, waited) {
  const { net } = sim;
  const { obstacles } = sim;
  let j = a.front;
  while (j < a.segs.length - 1 && a.segs[j + 1].x0 <= a.blockX) j++;
  const { seg, x0 } = a.segs[j];
  // ---- what has to be passed: this one, and what stands so close behind it that there is no way back between them
  let from = Infinity; let to = -Infinity; let left = Infinity; let right = -Infinity;
  for (let again = true, n = 0; again && n < 6; n++) {
    again = false;
    for (const o of obstacles) {
      if (o.agent === a || (o !== a.block && hyp(o.vx, o.vz) > 0.5)) continue;
      if (Math.abs(o.x - a.block.x) > 60 || Math.abs(o.z - a.block.z) > 60) continue;
      seg.track.project(o.x, o.z, a.blockX - x0, 45, F);
      const at = x0 + F[0]; const lat = F[1];
      seg.track.at(F[0], R);
      const s = Math.abs(Math.sin(o.heading) * R[3] + Math.cos(o.heading) * R[2]); const c = Math.sqrt(Math.max(0, 1 - s * s));
      const l = o.hl * c + o.hw * s; const w = o.hw * c + o.hl * s;
      if (o !== a.block && (Math.abs(lat) > w + a.hw + 0.3 || at + l < a.X || at - l > to + a.L + 9 || at + l < from - a.L - 9)) continue;
      if (at - l >= from && at + l <= to && lat - w >= left && lat + w <= right) continue;
      from = Math.min(from, at - l); to = Math.max(to, at + l); left = Math.min(left, lat - w); right = Math.max(right, lat + w);
      again = true;
    }
  }
  if (!(to > from)) return 'space';
  const gap = from - a.X;
  // ---- how much room is there?
  const inside = seg.kind === 'move';
  let l = 3.8 + a.hw; let r = l;
  if (!inside) {
    l = r = Infinity;
    for (let i = 0; i < 3; i++) { net.room(seg, clamp((from * (2 - i) + to * i) / 2 - x0, 0, seg.len), ROOM); l = Math.min(l, ROOM[0]); r = Math.min(r, ROOM[1]); }
  }
  const p = a.plan;
  let tight = false; let busy = false; let out = false;
  for (let side = 0; side < 2; side++) {
    const first = Math.abs(left - a.hw) <= Math.abs(right + a.hw) ? 0 : 1;
    const go = side === first ? -1 : 1;
    for (const space of SPACES) {
      const shift = go < 0 ? left - a.hw - space : right + a.hw + space;
      if (go < 0 ? -shift + a.hw > l - 0.05 : shift + a.hw > r - 0.05) continue;
      if (go < 0 ? shift > -0.1 : shift < 0.1) continue;                          // beside his line already
      tight = true;
      const seconds = 3 + (to - a.X + a.L + 8) / 4;
      if (!collect(sim, a, Math.min(75, to - a.X + a.L + 25), seconds)) { busy = true; continue; }
      p.x0 = a.X; p.l0 = a.lat; p.l1 = shift; p.l2 = 0;
      for (const len of lengths(a, shift - a.lat, gap)) {
        p.x1 = a.X + len;
        p.y0 = Math.max(p.x1, to) + 60; p.y1 = p.y0 + 8;
        if (!fits(sim, a, a, p, 0, Math.max(p.x1 - a.X, to - a.X), inside)) continue;
        out = true;
        for (const tail of TAILS) {
          p.y0 = Math.max(p.x1, to + tail);
          p.y1 = p.y0 + clamp(Math.abs(shift) * 4, 6, 14);
          if (!fits(sim, a, a, p, Math.max(0, p.y0 - a.X - 1), p.y1 - a.X + a.L, inside)) continue;
          if (take(sim, a, j, p, shift, (from + to) / 2, seconds, waited)) return '';
          busy = true;
          break;
        }
        if (busy) break;
      }
      if (busy) break;
    }
  }
  if (busy) return 'traffic';
  const need = a.big ? BACK + 5 : a.large ? BACK + 2 : BACK;
  if (tight && !out && gap < need && !a.slides) return backUp(sim, a, need - gap) ? '' : 'space';
  return 'space';
}

/** The line is good: do the others let him? Then it is his. */
function take(sim, a, j, p, shift, mid, seconds, waited) {
  const { net } = sim;
  const { seg, x0 } = a.segs[j];
  const end = p.y1 + 1;
  want.length = 0;
  let wide = seg.kind === 'move' ? seg.cluster : null;
  if (!wide) {
    seg.track.at(mid - x0, F);
    const x = F[0] - F[3] * shift; const z = F[1] + F[2] * shift;
    for (let dir = 0; dir < 2; dir++) {
      for (let k = 0; k < 4; k++) {
        const lane = net.lane(seg.de ^ dir, k);
        if (!lane) break;
        if (lane === seg) continue;
        lane.track.project(x, z, dir ? lane.len - (mid - x0) : mid - x0, 60, R);
        if (Math.abs(R[1]) > a.hw + 1.1) continue;
        if (dir) want.push(lane, R[0] - (end - mid), R[0] + (mid - a.X) + a.L, true); else want.push(lane, R[0] - (mid - a.X) - a.L - 1, R[0] + (end - mid), false);
      }
    }
    if (p.y1 > x0 + seg.len + 0.5 && a.segs[j + 1]?.seg.kind === 'move') wide = a.segs[j + 1].seg.cluster;
  }
  let free = true;
  for (let i = 0; i < want.length; i += 4) if (!laneFree(sim, a, want[i], want[i + 1], want[i + 2], !want[i + 3], want[i + 2] - (end - a.X), seconds, waited > FIRM)) free = false;
  if (wide) for (const h of wide.holders) if (h.agent !== a && h.gate.seg.from !== seg.from) free = false;
  if (free) {
    for (let i = 0; i < a.gates.length && a.gates[i].d < p.y1 + 0.5; i++) if (!a.gates[i].ok && !sim._ask(a, i)) { free = false; break; }
  }
  if (!free && waited < FIRM - 2) return false;
  if (!free) { for (let i = 0; i < want.length; i += 4) block(sim, a, want[i], want[i + 1], want[i + 2], false); return false; }
  for (let i = 0; i < want.length; i += 4) block(sim, a, want[i], want[i + 1], want[i + 2], true);
  remember(sim, a, a, p.y1 + a.L);
  a.plan = a.prof; a.prof = p;
  a.slides = true;
  a.latTo = a.goal = 0;
  a.bypass = { to: p.y1, wide, side: Math.sign(shift) };
  a.still = 0; a.backs = 0;
  return true;
}

const NEAR = 25;
const WAY = { x: 0, z: 0, s: 0, c: 0, hl: 0, hw: 0 };
const BACKING = 3;                     // s for which those who drive are looked ahead before somebody backs up

/** Will somebody who drives be where `ME` is within `seconds`, if he goes on as he does? */
function comes(sim, a, seconds) {
  for (const o of sim.agents) {
    if (o === a || o.v <= 0.3) continue;
    const b = sim._box(o, o.box);
    if (Math.abs(b.x - ME.x) > NEAR + o.L || Math.abs(b.z - ME.z) > NEAR + o.L) continue;
    const l = Math.min(o.v * seconds, NEAR) / 2;
    WAY.x = b.x + b.s * l; WAY.z = b.z - b.c * l; WAY.s = b.s; WAY.c = b.c; WAY.hl = b.hl + l; WAY.hw = b.hw + 0.1;
    if (boxesOverlap(ME, WAY)) return true;
  }
  return false;
}

/** Somebody comes up behind him while he backs up: does he have to stop? */
export function behindHim(sim, a) {
  const b = sim._box(a, a.box);
  ME.hl = b.hl; ME.hw = b.hw + 0.2; ME.s = b.s; ME.c = b.c;
  ME.x = b.x - b.s * 1.5; ME.z = b.z + b.c * 1.5;
  return comes(sim, a, 1.2);
}

/** Too close to get out: back, if there is space behind; if there is none, those behind have to make it, the last one first. */
export function backUp(sim, a, need, depth = 0) {
  if (a.v > 0.15 || a.backs > 2 || a.reverse > -Infinity) return false;
  if (a.wb < 1.6) return false;                         // on two wheels nobody does
  const back = Math.min(need, a.X - a.L - a.segs[0].x0 - 0.3);
  if (back < 0.8) return false;
  collect(sim, a, a.L + back + 6, 0);
  ME.hl = a.L / 2 + 0.3; ME.hw = a.hw + 0.2;
  for (let d = 0.8; d <= back + 1.2; d += 0.8) {
    sim.point(a, a.X - a.L / 2 - d, F, a.lat);
    ME.x = F[0]; ME.z = F[1]; ME.s = F[2]; ME.c = -F[3];
    for (const b of boxes) {
      if ((b.x - F[0]) * F[2] + (b.z - F[1]) * F[3] > 1 || !boxesOverlap(ME, b)) continue;
      if (b.agent && depth < 9 && b.agent.ahead?.agent === a && b.agent.ahead.gap < need + 3) { b.agent.keep = sim.time + 12; backUp(sim, b.agent, need, depth + 1); }
      return false;
    }
    if (comes(sim, a, BACKING)) return false;
  }
  a.reverse = a.X - back;
  a.reverseEnd = sim.time + 9;
  a.backs++;
  return true;
}
