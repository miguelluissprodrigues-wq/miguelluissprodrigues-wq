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
        const line = [P(k, side * half, 0), P(k + 1, side * half, 0), P(k, side * (half - RAIL_T), 0), P(k + 1, side * (half - RAIL_T), 0)];
        for (const [a, b] of closed(line, cum[k + 1] - cum[k])) {
          const cut = (p, q, t) => p.map((v, c) => v + (q[c] - v) * t);
          const [o0, o1] = [cut(line[0], line[1], a), cut(line[0], line[1], b)];
          const [i0, i1] = [cut(line[2], line[3], a), cut(line[2], line[3], b)];
          const at = (t) => cum[k] + (cum[k + 1] - cum[k]) * t;
          rail(o0, o1, i0, i1, side > 0 ? r : neg(r), at(a), at(b));
          const lift = (p) => [p[0], p[1] + kind.parapet, p[2]];
          const along = [r[2], 0, -r[0]];
          if (a > 0) mesh.quad(o0, i0, lift(i0), lift(o0), neg(along), 0, RAIL_T, 0, kind.parapet);
          if (b < 1) mesh.quad(o1, i1, lift(i1), lift(o1), along, 0, RAIL_T, 0, kind.parapet);
        }
      }
      ends.forEach((e, s) => {
        if (states[s] === 'cut' || states[s] === 'stairs' || onStreet(e.at(0, side * (half - RAIL_T / 2), 0))) return;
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

  /**
   * Would a parapet stand in the carriageway of a street at this height? So it is where a bridge forks, or where its street
   * widens on the bank: the parapet of one arm must not shut the other.
   */
  function onStreet([x, h, z]) {
    if (kind.name !== 'road' || !world.roads?.nearestEdge) return false;
    const hit = world.roads.nearestEdge(x, z, { y: h, maxDist: 8 });
    return Boolean(hit) && hit.dist < world.roads.edges.width[hit.edge] / 2 + (d.edge && hit.edge !== d.edge[i] ? 0.1 : -0.3) && Math.abs(world.roads.heightAlong(hit.edge, hit.s) - h) < 1.2;
  }

  /** The stretches of a parapet, as shares `[from, to]` of its length, that stand beside the street and not in it. */
  function closed([o0, o1, i0, i1], length) {
    const n = Math.max(1, Math.ceil(length));
    const free = (t) => !onStreet([0, 1, 2].map((c) => (o0[c] + i0[c] + (o1[c] + i1[c] - o0[c] - i0[c]) * t) / 2));
    const out = [];
    for (let k = 0; k < n; k++) {
      if (!free((k + 0.5) / n)) continue;
      const last = out[out.length - 1];
      if (last && last[1] === k / n) last[1] = (k + 1) / n;
      else out.push([k / n, (k + 1) / n]);
    }
    return out;
  }

  /** Double-sided-looking thin wall along an edge: outer face, inner face, top. */
  function rail(o0, o1, i0, i1, normal, u0, u1) {
    const H = kind.parapet;
    const lift = (p) => [p[0], p[1] + H, p[2]];
    mesh.quad(o0, o1, lift(o1), lift(o0), normal, u0, u1, 0, H);
    mesh.quad(i0, i1, lift(i1), lift(i0), neg(normal), u0, u1, 0, H);
    mesh.quad(lift(o0), lift(o1), lift(i1), lift(i0), [0, 1, 0], u0, u1, 0, RAIL_T);
  }

  /** Record of the tile that goes on where a `cut` end stops at (x, z), or null: `{ i, k }`, k = its end there. */
  function continuation(x, z, seen) {
    for (let j = 0; j < d.count; j++) {
      if (d.kind[j] !== d.kind[i] || seen.has(j)) continue;
      const first = d.vertStart[j];
      const last = d.vertStart[j + 1] - 1;
      for (const [k, v, state] of [[0, first, d.endA[j]], [1, last, d.endB[j]]]) {
        if (world.classes.deckEnd[state].name !== 'cut') continue;
        if (Math.abs(d.xz[2 * v] - x) < 0.02 && Math.abs(d.xz[2 * v + 1] - z) < 0.02) return { i: j, k };
      }
    }
    return null;
  }

  /**
   * The deck as seen from end e inwards, over cuts too: a bridge cut near its abutment has
   * the foot of the bank in the next piece. Where that piece is in another tile, the
   * centreline goes straight on to `reach` metres.
   * @returns {{ limit: number, at: (s: number) => { y, dir, p } }} `limit` = how far an
   *   abutment may reach in: `reach`, or the middle of a shorter deck; `at(s)` = height of the
   *   surface, inward direction, and `p(o)`, the point `o` metres right of it
   */
  function inwards(e, reach) {
    const X = [];
    const Z = [];
    const Y = [];
    const S = [];
    const add = (x, z, h) => {
      const m0 = S.length - 1;
      const l = m0 < 0 ? 0 : Math.hypot(x - X[m0], z - Z[m0]);
      if (m0 >= 0 && l < 0.02) return;               // the vertex shared at a cut
      X.push(x);
      Z.push(z);
      Y.push(h);
      S.push(m0 < 0 ? 0 : S[m0] + l);
    };
    const seen = new Set();
    let piece = { i, k: e.k ? 1 : 0 };
    let open = true;                                 // the deck goes on beyond what is listed
    while (piece && open && (S.length ? S[S.length - 1] : 0) < 2 * reach) {
      seen.add(piece.i);
      const a = d.vertStart[piece.i];
      const b = d.vertStart[piece.i + 1] - 1;
      for (let v = piece.k ? b : a; v >= a && v <= b; v += piece.k ? -1 : 1) add(d.xz[2 * v], d.xz[2 * v + 1], d.y[v]);
      open = world.classes.deckEnd[(piece.k ? d.endA : d.endB)[piece.i]].name === 'cut';
      piece = open ? continuation(X[X.length - 1], Z[Z.length - 1], seen) : null;
    }
    const at = (s) => {
      let k = 0;
      while (k < S.length - 2 && S[k + 1] < s) k++;
      const l = S[k + 1] - S[k];
      const t = (s - S[k]) / l;                      // above 1 beyond the last known vertex
      const dx = (X[k + 1] - X[k]) / l;
      const dz = (Z[k + 1] - Z[k]) / l;
      const x = X[k] + dx * l * t;
      const z = Z[k] + dz * l * t;
      return { y: Y[k] + (Y[k + 1] - Y[k]) * t, dir: [dx, 0, dz], p: (o) => [x - dz * o, z + dx * o] };
    };
    return { limit: open ? reach : Math.min(reach, S[S.length - 1] / 2), at };
  }

  /**
   * Abutment: a wall across the way below, joined to the bank by two wing walls. The height
   * field cannot hold a vertical face, so the ground falls from bank to lower way within a
   * cell or two; the wall stands at the foot of that slope and hides it. It belongs to the
   * record with the abutment end, also when it stands under the next piece of a cut deck.
   */
  function abutment(e) {
    const inner = world.manifest.constants.deckAbutment;
    const { limit, at } = inwards(e, inner + 2 * world.gridStep);
    if (limit <= inner) return;
    const depth = (s) => {
      const c = at(s);
      const p = c.p(0);
      return c.y - world.heightAt(p[0], p[1]);
    };
    let deepest = 0;                                 // not simply at the limit: that may be the other bank
    for (let s = inner; s < limit; s += 0.5) deepest = Math.max(deepest, depth(s));
    deepest = Math.max(deepest, depth(limit));
    if (deepest <= T + 0.3) return;                 // the ground never falls away here
    let foot = inner;
    while (foot < limit && depth(foot) < 0.98 * deepest) foot = Math.min(limit, foot + 0.5);
    const ground = (s, o) => {
      const p = at(s).p(o);
      return world.heightAt(p[0], p[1]) - FOOTING;
    };
    const front = at(foot);
    const low = Math.min(ground(foot, -half), ground(foot, 0), ground(foot, half));
    const topY = front.y - T;
    const a = front.p(-half);
    const b = front.p(half);
    mesh.quad([a[0], low, a[1]], [b[0], low, b[1]], [b[0], topY, b[1]], [a[0], topY, a[1]], front.dir, -half, half, low, topY);
    for (const side of [-1, 1]) {
      const steps = Math.ceil(foot / 2);
      for (let k = 0; k < steps; k++) {
        const s0 = (foot * k) / steps;
        const s1 = (foot * (k + 1)) / steps;
        const c0 = at(s0);
        const c1 = at(s1);
        const p0 = c0.p(side * half);
        const p1 = c1.p(side * half);
        const bottom = Math.min(ground(s0, side * half), ground(s1, side * half), c0.y - T, c1.y - T);
        mesh.quad([p0[0], bottom, p0[1]], [p1[0], bottom, p1[1]], [p1[0], c1.y - T, p1[1]], [p0[0], c0.y - T, p0[1]],
          [-c0.dir[2] * side, 0, c0.dir[0] * side], s0, s1, bottom, c0.y - T);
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
