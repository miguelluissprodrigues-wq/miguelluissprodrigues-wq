/**
 * Bridges, footbridges and piers (DATA_FORMAT 7.10): slab, end treatment per `deckEnd`
 * state and parapets. Shared by physics and the street renderer. Three-free.
 */
import { MeshBuilder, mitres } from './meshbuilder.js';

const RAIL_T = 0.2;                                 // parapet thickness
const TREAD = 0.3;                                  // stair tread depth and riser, metres
const RISER = 0.17;
const MAX_STEPS = 120;
const FOOTING = 0.5;                                // walls reach this far below the terrain

/**
 * Mesh of deck record i.
 * @param {object} tileData TileData
 * @param {number} i index into `tileData.decks`
 * @param {object} world
 * @returns {{ positions, normals, uvs, indices, groups: { top, slab, ends, parapet } }}
 *   index ranges `{ start, count }`: `top` the driving or walking surface, `slab` its
 *   sides and underside, `ends` caps, abutment walls and stairs, `parapet` edge barriers
 */
export function buildDeckMesh(tileData, i, world) {
  const d = tileData.decks;
  const v0 = d.vertStart[i];
  const n = d.vertStart[i + 1] - v0;
  const kind = world.classes.deckKind[d.kind[i]];
  const half = d.width[i] / 2;
  const pts = Array.from(d.xz.subarray(2 * v0, 2 * (v0 + n)));
  const y = Array.from(d.y.subarray(v0, v0 + n));
  const m = mitres(pts, false);
  const cum = [0];
  for (let k = 1; k < n; k++) {
    cum.push(cum[k - 1] + Math.hypot(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]));
  }
  /** Point of cross-section k, `o` metres right of the centreline, `h` above the surface. */
  const P = (k, o, h) => [pts[2 * k] + m[2 * k] * o, y[k] + h, pts[2 * k + 1] + m[2 * k + 1] * o];
  /** Horizontal unit vector to the right of segment k → k+1. */
  const right = (k) => {
    const l = cum[k + 1] - cum[k];
    return [-(pts[2 * k + 3] - pts[2 * k + 1]) / l, 0, (pts[2 * k + 2] - pts[2 * k]) / l];
  };
  const neg = (a) => [-a[0], -a[1], -a[2]];
  const T = kind.thickness;
  const mesh = new MeshBuilder();

  for (let k = 0; k < n - 1; k++) {
    const g = (y[k + 1] - y[k]) / (cum[k + 1] - cum[k]);
    const r = right(k);
    const l = Math.hypot(1, g);
    const up = [(-r[2] * g) / l, 1 / l, (r[0] * g) / l];                 // travel = (r.z, −r.x)
    mesh.quad(P(k, -half, 0), P(k + 1, -half, 0), P(k + 1, half, 0), P(k, half, 0), up, cum[k], cum[k + 1], -half, half);
  }
  mesh.endGroup('top');

  for (let k = 0; k < n - 1; k++) {
    const r = right(k);
    for (const side of [-1, 1]) {
      mesh.quad(P(k, side * half, -T), P(k + 1, side * half, -T), P(k + 1, side * half, 0), P(k, side * half, 0),
        side > 0 ? r : neg(r), cum[k], cum[k + 1], -T, 0);
    }
    mesh.quad(P(k, -half, -T), P(k + 1, -half, -T), P(k + 1, half, -T), P(k, half, -T), [0, -1, 0],
      cum[k], cum[k + 1], -half, half);
  }
  mesh.endGroup('slab');

  const ends = [endFrame(0), endFrame(n - 1)];
  const states = [d.endA[i], d.endB[i]].map((id) => world.classes.deckEnd[id].name);
  const flights = [null, null];
  ends.forEach((e, side) => {
    const state = states[side];
    if (state === 'cut') return;
    mesh.quad(e.at(0, -half, -T), e.at(0, half, -T), e.at(0, half, 0), e.at(0, -half, 0), e.out, -half, half, -T, 0);
    if (state === 'abutment' && kind.name !== 'pier') abutment(e);
    if (state === 'stairs') flights[side] = stairs(e);
  });
  mesh.endGroup('ends');

  if (kind.parapet > 0) {
    for (const side of [-1, 1]) {
      for (let k = 0; k < n - 1; k++) {
        const r = right(k);
        rail(P(k, side * half, 0), P(k + 1, side * half, 0), P(k, side * (half - RAIL_T), 0), P(k + 1, side * (half - RAIL_T), 0),
          side > 0 ? r : neg(r), cum[k], cum[k + 1]);
      }
      ends.forEach((e, s) => {
        if (states[s] === 'cut' || states[s] === 'stairs') return;
        mesh.quad(e.at(0, side * half, 0), e.at(0, side * (half - RAIL_T), 0), e.at(0, side * (half - RAIL_T), kind.parapet),
          e.at(0, side * half, kind.parapet), e.out, 0, RAIL_T, 0, kind.parapet);
      });
    }
    ends.forEach((e, s) => {
      if (states[s] === 'free') {                   // railing across the open end
        rail(e.at(0, -half, 0), e.at(0, half, 0), e.at(-RAIL_T, -half, 0), e.at(-RAIL_T, half, 0), e.out, 0, 2 * half);
      }
      if (flights[s]) {
        const f = flights[s];
        const run = f.count * TREAD;
        for (const side of [-1, 1]) {
          const o = side * half;
          const p = side * (half - RAIL_T);
          rail(e.at(0, o, 0), e.at(run, o, -f.drop), e.at(0, p, 0), e.at(run, p, -f.drop),
            [e.side[0] * side, 0, e.side[2] * side], 0, run);
          mesh.quad(e.at(run, o, -f.drop), e.at(run, p, -f.drop), e.at(run, p, kind.parapet - f.drop),
            e.at(run, o, kind.parapet - f.drop), e.out, 0, RAIL_T, 0, kind.parapet);
        }
      }
    });
  }
  mesh.endGroup('parapet');
  return mesh.finish();

  /** Frame at one end: `out` points away from the deck; at(a, o, h) = a metres outwards. */
  function endFrame(k) {
    const seg = k ? n - 2 : 0;
    const r = right(seg);
    const s = k ? 1 : -1;
    const out = [r[2] * s, 0, -r[0] * s];
    const at = (a, o, h) => [pts[2 * k] + out[0] * a + r[0] * o, y[k] + h, pts[2 * k + 1] + out[2] * a + r[2] * o];
    return { k, out, side: r, at };
  }

  /** Double-sided-looking thin wall along an edge: outer face, inner face, top. */
  function rail(o0, o1, i0, i1, normal, u0, u1) {
    const H = kind.parapet;
    const lift = (p) => [p[0], p[1] + H, p[2]];
    mesh.quad(o0, o1, lift(o1), lift(o0), normal, u0, u1, 0, H);
    mesh.quad(i0, i1, lift(i1), lift(i0), neg(normal), u0, u1, 0, H);
    mesh.quad(lift(o0), lift(o1), lift(i1), lift(i0), [0, 1, 0], u0, u1, 0, RAIL_T);
  }

  /** Height of the surface and position at distance s along the centreline from end e. */
  function sectionFrom(e, s) {
    const S = e.k ? cum[n - 1] - s : s;
    let k = 0;
    while (k < n - 2 && cum[k + 1] < S) k++;
    const t = (S - cum[k]) / (cum[k + 1] - cum[k]);
    const r = right(k);
    const x = pts[2 * k] + (pts[2 * k + 2] - pts[2 * k]) * t;
    const z = pts[2 * k + 1] + (pts[2 * k + 3] - pts[2 * k + 1]) * t;
    return { y: y[k] + (y[k + 1] - y[k]) * t, r, p: (o) => [x + r[0] * o, z + r[2] * o] };
  }

  /**
   * Abutment: a wall across the way below, joined to the bank by two wing walls. The height
   * field cannot hold a vertical face, so the ground falls from bank to lower way within a
   * cell or two; the wall stands at the foot of that slope and hides it.
   */
  function abutment(e) {
    const inner = world.manifest.constants.deckAbutment;
    const total = cum[n - 1];
    const limit = Math.min(inner + 2 * world.gridStep, total / 2);
    if (limit <= inner) return;
    const depth = (s) => {
      const c = sectionFrom(e, s);
      const p = c.p(0);
      return c.y - world.heightAt(p[0], p[1]);
    };
    const deepest = depth(limit);
    if (deepest <= T + 0.3) return;                 // the ground never falls away here
    let foot = inner;
    while (foot < limit && depth(foot) < 0.98 * deepest) foot = Math.min(limit, foot + 0.5);
    const ground = (s, o) => {
      const p = sectionFrom(e, s).p(o);
      return world.heightAt(p[0], p[1]) - FOOTING;
    };
    const front = sectionFrom(e, foot);
    const facing = e.k ? [-front.r[2], 0, front.r[0]] : [front.r[2], 0, -front.r[0]];
    const low = Math.min(ground(foot, -half), ground(foot, 0), ground(foot, half));
    const topY = front.y - T;
    const a = front.p(-half);
    const b = front.p(half);
    mesh.quad([a[0], low, a[1]], [b[0], low, b[1]], [b[0], topY, b[1]], [a[0], topY, a[1]], facing, -half, half, low, topY);
    for (const side of [-1, 1]) {
      const steps = Math.ceil(foot / 2);
      for (let k = 0; k < steps; k++) {
        const s0 = (foot * k) / steps;
        const s1 = (foot * (k + 1)) / steps;
        const c0 = sectionFrom(e, s0);
        const c1 = sectionFrom(e, s1);
        const p0 = c0.p(side * half);
        const p1 = c1.p(side * half);
        const bottom = Math.min(ground(s0, side * half), ground(s1, side * half), c0.y - T, c1.y - T);
        mesh.quad([p0[0], bottom, p0[1]], [p1[0], bottom, p1[1]], [p1[0], c1.y - T, p1[1]], [p0[0], c0.y - T, p0[1]],
          side > 0 ? c0.r : neg(c0.r), s0, s1, bottom, c0.y - T);
      }
    }
  }

  /** Straight flight continuing outwards from the deck end down to the terrain. */
  function stairs(e) {
    const top = y[e.k];
    let count = 0;
    while (count < MAX_STEPS) {
      const p = e.at((count + 0.5) * TREAD, 0, 0);
      if (top - count * RISER <= world.heightAt(p[0], p[2]) + RISER) break;
      count++;
    }
    if (!count) return null;
    for (let k = 0; k < count; k++) {
      const h = -(k + 1) * RISER;
      const a = k * TREAD;
      const b = a + TREAD;
      mesh.quad(e.at(a, -half, h), e.at(a, half, h), e.at(a, half, h + RISER), e.at(a, -half, h + RISER), e.out, -half, half, h, h + RISER);
      mesh.quad(e.at(a, -half, h), e.at(b, -half, h), e.at(b, half, h), e.at(a, half, h), [0, 1, 0], a, b, -half, half);
      for (const side of [-1, 1]) {
        const o = side * half;
        mesh.quad(e.at(a, o, h - T), e.at(b, o, h - T - RISER), e.at(b, o, h), e.at(a, o, h),
          [e.side[0] * side, 0, e.side[2] * side], a, b, h - T, h);
      }
      mesh.quad(e.at(a, -half, h - T), e.at(b, -half, h - T - RISER), e.at(b, half, h - T - RISER), e.at(a, half, h - T),
        [0, -1, 0], a, b, -half, half);
    }
    return { count, drop: count * RISER };
  }
}
