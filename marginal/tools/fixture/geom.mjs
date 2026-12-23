/**
 * Integer-decimetre geometry for the fixture generator: rounding, canonical rings,
 * clipping, cutting, simplification. Points are `[x, z]`; "dm" = world decimetres.
 */

/** The one rounding rule of DATA_FORMAT 2.1. */
export const qk = (v, k) => Math.floor(v * k + 0.5) + 0;
export const q10 = (v) => qk(v, 10);

/** Metres → world decimetres. */
export const dm = (pts) => pts.map(([x, z]) => [q10(x), q10(z)]);

/** Signed area in the x–z plane; negative = counter-clockwise from above (DATA_FORMAT 2.4). */
export function areaXZ(ring) {
  let a = 0;
  ring.forEach(([x, z], i) => {
    const [x1, z1] = ring[(i + 1) % ring.length];
    a += x * z1 - x1 * z;
  });
  return a / 2;
}

export const same = (a, b) => a[0] === b[0] && a[1] === b[1];

/** Compare by z, then x. */
export const byZX = (a, b) => a[1] - b[1] || a[0] - b[0];

/** Drop repeated vertices, orient (outer counter-clockwise, hole clockwise), start canonically. */
export function canonicalRing(ring, hole = false) {
  let r = ring.filter((p, i) => !same(p, ring[(i + 1) % ring.length]));
  if (areaXZ(r) > 0 !== hole) r = r.reverse();
  let s = 0;
  r.forEach((p, i) => { if (byZX(p, r[s]) < 0) s = i; });
  return [...r.slice(s), ...r.slice(0, s)];
}

/** Axis-aligned rectangle as a ring. */
export const rect = (x0, x1, z0, z1) => [[x0, z0], [x0, z1], [x1, z1], [x1, z0]];

/** Regular n-gon. */
export function disc(x, z, r, n) {
  return Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * k) / n;
    return [x + r * Math.cos(a), z + r * Math.sin(a)];
  });
}

/** Offsets of a polyline to both sides with mitred joints and flat ends. right > 0 = right of travel. */
function offsetLine(line, o) {
  const dir = line.slice(1).map(([x, z], i) => {
    const dx = x - line[i][0];
    const dz = z - line[i][1];
    const l = Math.hypot(dx, dz);
    return [dx / l, dz / l];
  });
  return line.map(([x, z], i) => {
    const a = dir[Math.max(0, i - 1)];
    const b = dir[Math.min(dir.length - 1, i)];
    const k = o / (1 + a[0] * b[0] + a[1] * b[1]);
    return [x - (a[1] + b[1]) * k, z + (a[0] + b[0]) * k];
  });
}

/** Ribbon between the offsets `left` and `right` (metres, positive right) of a polyline. */
export const ribbon = (line, from, to) => [...offsetLine(line, from), ...offsetLine(line, to).reverse()];

/** Clip a ring to a rectangle (Sutherland–Hodgman; exact for the convex shapes that are cut). */
export function clipRing(ring, { x0, z0, x1, z1 }) {
  const sides = [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]];
  let r = ring;
  for (const [axis, at, sign] of sides) {
    const inside = (p) => (p[axis] - at) * sign >= 0;
    const out = [];
    r.forEach((p, i) => {
      const n = r[(i + 1) % r.length];
      if (inside(p)) out.push(p);
      if (inside(p) !== inside(n)) {
        const t = (at - p[axis]) / (n[axis] - p[axis]);
        const c = [0, 0];
        c[axis] = at;
        c[1 - axis] = qk(p[1 - axis] + (n[1 - axis] - p[1 - axis]) * t, 1);
        out.push(c);
      }
    });
    r = out.filter((p, i) => !same(p, out[(i + 1) % out.length]));
    if (r.length < 3) return [];
  }
  return r;
}

/**
 * Cut an open polyline of dm points at every line x ∈ xs and z ∈ zs. `extra` holds
 * per-vertex scalars interpolated and rounded the same way. Cut vertices are rounded once
 * and shared by both pieces; pieces under 0.3 m are dropped.
 * @returns {{ pts: number[][], extra: number[], s: number }[]} s = dm along the line
 */
export function cutLine(pts, xs, zs, extra = null) {
  const pieces = [];
  let cur = { pts: [pts[0]], extra: [extra ? extra[0] : 0], s: 0 };
  let along = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const cuts = [];
    for (const [axis, lines] of [[0, xs], [1, zs]]) {
      for (const at of lines) {
        const lo = Math.min(a[axis], b[axis]);
        const hi = Math.max(a[axis], b[axis]);
        if (at > lo && at < hi) cuts.push((at - a[axis]) / (b[axis] - a[axis]));
        else if (at === b[axis] && i < pts.length - 1 && (at - a[axis]) * (pts[i + 1][axis] - at) > 0) cuts.push(1);
      }
    }
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const at = (t) => [qk(a[0] + (b[0] - a[0]) * t, 1), qk(a[1] + (b[1] - a[1]) * t, 1)];
    const ex = (t) => (extra ? qk(extra[i - 1] + (extra[i] - extra[i - 1]) * t, 1) : 0);
    for (const t of [...new Set(cuts)].sort((p, q) => p - q)) {
      cur.pts.push(at(t));
      cur.extra.push(ex(t));
      pieces.push(cur);
      cur = { pts: [at(t)], extra: [ex(t)], s: along + L * t };
    }
    if (!same(cur.pts[cur.pts.length - 1], b)) {
      cur.pts.push(b);
      cur.extra.push(extra ? extra[i] : 0);
    }
    along += L;
  }
  pieces.push(cur);
  return pieces.filter((p) => p.pts.length > 1 && lineLength(p.pts) >= 3);
}

export function lineLength(pts) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return l;
}

/** Douglas–Peucker; keeps both ends. A closed line is split at its farthest vertex. */
export function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  if (same(pts[0], pts[pts.length - 1])) {
    let far = 0;
    let best = -1;
    pts.forEach((p, i) => {
      const d = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]);
      if (d > best) [best, far] = [d, i];
    });
    return [...simplify(pts.slice(0, far + 1), tol).slice(0, -1), ...simplify(pts.slice(far), tol)];
  }
  const [ax, az] = pts[0];
  const [bx, bz] = pts[pts.length - 1];
  const l = Math.hypot(bx - ax, bz - az);
  let worst = 0;
  let at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((pts[i][0] - ax) * (bz - az) - (pts[i][1] - az) * (bx - ax)) / l;
    if (d > worst) [worst, at] = [d, i];
  }
  if (worst <= tol) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}

/** Contour lines of a node grid at `level` (marching squares), as polylines of grid coordinates. */
export function contours(value, w, h, level) {
  const above = (i, j) => value(i, j) >= level;
  const segs = [];
  // Crossing on a grid edge, named by its lower node and axis, so neighbours share it.
  const cross = (i, j, axis) => `${i},${j},${axis}`;
  const where = (key) => {
    const [i, j, axis] = key.split(',').map(Number);
    const a = value(i, j);
    const b = axis ? value(i, j + 1) : value(i + 1, j);
    const t = (level - a) / (b - a);
    return axis ? [i, j + t] : [i + t, j];
  };
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const c = [above(i, j), above(i + 1, j), above(i + 1, j + 1), above(i, j + 1)];
      const e = [];
      if (c[0] !== c[1]) e.push(cross(i, j, 0));
      if (c[1] !== c[2]) e.push(cross(i + 1, j, 1));
      if (c[3] !== c[2]) e.push(cross(i, j + 1, 0));
      if (c[0] !== c[3]) e.push(cross(i, j, 1));
      if (e.length === 2) segs.push(e);
      else if (e.length === 4) segs.push(...(c[0] ? [[e[0], e[1]], [e[2], e[3]]] : [[e[0], e[3]], [e[1], e[2]]]));
    }
  }
  const at = new Map();
  segs.forEach((s, n) => s.forEach((k) => at.set(k, [...(at.get(k) || []), n])));
  const used = new Set();
  const walk = (key) => {
    const line = [key];
    for (let k = key; ;) {
      const n = at.get(k).find((x) => !used.has(x));
      if (n === undefined) return line.map(where);
      used.add(n);
      k = segs[n][0] === k ? segs[n][1] : segs[n][0];
      line.push(k);
    }
  };
  const lines = [];
  for (const [k, s] of at) if (s.length === 1 && !used.has(s[0])) lines.push(walk(k));
  segs.forEach((s, n) => { if (!used.has(n)) lines.push(walk(s[0])); });
  return lines;
}
