/**
 * Plane geometry of footprints: records → rings, frames, fitting rectangles, insets. No three, runs in Node.
 *
 * Coordinates are (x, z). Outer rings run as in the data (counter-clockwise from above), so the outward normal of an
 * edge with direction (dx, dz) is (−dz, dx). A frame `{ x, y, z, heading }` has local x to the right, z to the back:
 * its front looks along `heading`.
 */
import { minAreaRect } from '../buildings/roofs.js';

/** World point of a local one. @returns {[number, number]} */
export function toWorld(f, x, z) {
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return [f.x + x * c - z * s, f.z + x * s + z * c];
}

/** Local point of a world one. @returns {[number, number]} */
export function toLocal(f, x, z) {
  const c = Math.cos(f.heading);
  const s = Math.sin(f.heading);
  return [(x - f.x) * c + (z - f.z) * s, -(x - f.x) * s + (z - f.z) * c];
}

/** Rings of building i of a tile: `{ rings: [x, z][][], party: number[][] }`, outer ring first, world metres. */
export function ringsOf(bld, i) {
  const rings = [];
  const party = [];
  for (let r = bld.ringStart[i]; r < bld.ringStart[i + 1]; r++) {
    const ring = [];
    const walls = [];
    for (let v = bld.vertStart[r]; v < bld.vertStart[r + 1]; v++) {
      ring.push([bld.xz[2 * v], bld.xz[2 * v + 1]]);
      walls.push(bld.party[v]);
    }
    rings.push(ring);
    party.push(walls);
  }
  return { rings, party };
}

/**
 * Frame of the minimum-area rectangle of a ring, turned so that its front is the side nearest to `heading`.
 * @returns {{ x, z, heading, w, d }} centre, front bearing (radians), width (right) and depth in metres
 */
export function fitFrame(ring, heading = 0) {
  const r = minAreaRect(ring);
  const along = Math.atan2(r.ux, -r.uz);
  const turns = Math.round((heading - along) / (Math.PI / 2));
  const h = along + turns * (Math.PI / 2);
  const swap = Math.abs(turns % 2) === 1;
  return { x: r.cx, z: r.cz, heading: Math.atan2(Math.sin(h), Math.cos(h)), w: 2 * (swap ? r.hl : r.hw), d: 2 * (swap ? r.hw : r.hl) };
}

/** Length, unit direction and outward normal of the edge that starts at vertex k. */
export function edge(ring, k) {
  const p = ring[k];
  const q = ring[(k + 1) % ring.length];
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-9;
  const dx = (q[0] - p[0]) / l;
  const dz = (q[1] - p[1]) / l;
  return { p, q, l, dx, dz, nx: -dz, nz: dx };
}

/** Point on an edge: t metres along, `out` metres outwards. */
export const on = (e, t, out = 0) => [e.p[0] + e.dx * t + e.nx * out, e.p[1] + e.dz * t + e.nz * out];

/** True when (x, z) lies inside the ring. */
export function inside(ring, x, z) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[j];
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

/** Distance from a point to the outline of a ring. */
export function outlineDistance(ring, x, z) {
  let best = Infinity;
  for (let k = 0; k < ring.length; k++) {
    const e = edge(ring, k);
    const t = Math.max(0, Math.min(e.l, (x - e.p[0]) * e.dx + (z - e.p[1]) * e.dz));
    best = Math.min(best, Math.hypot(x - e.p[0] - e.dx * t, z - e.p[1] - e.dz * t));
  }
  return best;
}

/** Metres a point lies outside a ring, 0 inside. */
export const outsideBy = (ring, x, z) => (inside(ring, x, z) ? 0 : outlineDistance(ring, x, z));

/** Signed area; negative for outer rings of the data. */
export function area(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
}

/** The ring without vertices on (nearly) straight lines and edges under `short` metres. */
export function simplify(ring, short = 0.3, bend = 0.04) {
  let r = ring.slice();
  for (let changed = true; changed && r.length > 4;) {
    changed = false;
    for (let k = 0; k < r.length && r.length > 4; k++) {
      const a = r[(k + r.length - 1) % r.length];
      const b = r[k];
      const c = r[(k + 1) % r.length];
      const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const cross = Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) / Math.max(l1 * l2, 1e-9);
      if (l1 < short || cross < bend) {
        r.splice(k, 1);
        changed = true;
        k--;
      }
    }
  }
  return r;
}

/** The ring moved inwards by `by` metres with mitred corners (cut at 2 × `by`); vertex k stays vertex k. */
export function inset(ring, by) {
  const n = ring.length;
  return ring.map((p, k) => {
    const a = edge(ring, (k + n - 1) % n);
    const b = edge(ring, k);
    let mx = -(a.nx + b.nx);
    let mz = -(a.nz + b.nz);
    const m = Math.hypot(mx, mz);
    if (m < 0.2) return [p[0] - b.nx * by, p[1] - b.nz * by];
    mx /= m;
    mz /= m;
    const scale = Math.min(2, 1 / Math.max(0.2, -(mx * b.nx + mz * b.nz)));
    return [p[0] + mx * by * scale, p[1] + mz * by * scale];
  });
}

/** Inset that is known to stay inside; `by` is halved until it does. */
export function safeInset(ring, by) {
  const whole = Math.abs(area(ring));
  for (let b = by; b > 0.05; b /= 2) {
    const r = inset(ring, b);
    const ok = Math.sign(area(r)) === Math.sign(area(ring)) && Math.abs(area(r)) < whole
      && r.every((p, k) => inside(ring, p[0], p[1]) && (edge(r, k).dx * edge(ring, k).dx + edge(r, k).dz * edge(ring, k).dz > 0));
    if (ok) return r;
  }
  return ring;
}

/** Turn at vertex k, radians, positive at an outward corner. */
export function cornerAngle(ring, k) {
  const a = edge(ring, (k + ring.length - 1) % ring.length);
  const b = edge(ring, k);
  return Math.atan2(a.dz * b.dx - a.dx * b.dz, a.dx * b.dx + a.dz * b.dz);
}

/** Rectangle ring around (x, z) in the winding of the data. */
export function rect(x, z, w, d, turn = 0) {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  return [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([a, b]) => [x + a * w / 2 * c - b * d / 2 * s, z + a * w / 2 * s + b * d / 2 * c]);
}

/** Regular polygon ring in the winding of the data; the first edge's middle looks to −z when `n` is even. */
export function round(x, z, r, n, turn = Math.PI / n) {
  return Array.from({ length: n }, (_, k) => {
    const a = turn - (k * 2 * Math.PI) / n;
    return [x + r * Math.sin(a), z - r * Math.cos(a)];
  });
}

/**
 * The edge that is the front of a local ring: the longest one that looks to −z within 35° and lies within `reach` metres of
 * the foremost point. @returns {number} its index
 */
export function frontEdge(ring, reach = 6) {
  let foremost = Infinity;
  for (const p of ring) foremost = Math.min(foremost, p[1]);
  let best = -1;
  let score = -Infinity;
  for (let k = 0; k < ring.length; k++) {
    const e = edge(ring, k);
    const facing = -e.nz;
    if (facing < 0.6) continue;
    const back = (e.p[1] + e.q[1]) / 2 - foremost;
    const s = e.l * facing - (back > reach ? 1000 + back : back);
    if (s > score) {
      score = s;
      best = k;
    }
  }
  if (best >= 0) return best;
  for (let k = 0; k < ring.length; k++) {
    const e = edge(ring, k);
    if (-e.nz * e.l > score) {
      score = -e.nz * e.l;
      best = k;
    }
  }
  return Math.max(best, 0);
}
