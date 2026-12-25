/**
 * Building parts shared by the models: storeys of windows, tiled roofs, doors, parapets, small furniture.
 * Everything takes a `Kit` and local metres. No three, runs in Node.
 */
import { finish, skeletonSteps } from '../buildings/skeleton.js';
import { triangulate } from '../buildings/roofs.js';
import { C, KIND, L, PATTERN, look } from './looks.js';
import { edge, inset, on } from './shape.js';

/** Run part of a model without shadow casters. */
export function quiet(k, fn) {
  const was = k.cast;
  k.cast = false;
  fn();
  k.cast = was;
}

/**
 * Wall of storeys on an edge. `foot` is where the wall starts (below the ground), `y0` the floor of the lowest row
 * of windows, `n` storeys of `h`, `top` the end of the wall. `pattern`, `bay` (metres), `margin` at both ends.
 */
export function storeys(k, e, { foot = -0.6, y0 = 0, n = 1, h = 3.2, top = y0 + n * h, pattern = 'classic', bay = 3.2, margin = 0.6, wall = L.white, seed = 0 }) {
  const free = e.l - 2 * margin;
  const count = Math.round(free / bay);
  if (count < 1 || n < 1 || free < bay * 0.7) {
    k.wall(wall, e.p, e.q, foot, top);
    return 0;
  }
  const a = on(e, margin);
  const b = on(e, e.l - margin);
  const w = free / count;
  k.wall(wall, e.p, a, foot, top);
  k.wall(wall, b, e.q, foot, top, [e.l - margin, foot, e.l, top]);
  if (y0 > foot) k.wall(wall, a, b, foot, y0, [margin, foot, e.l - margin, y0]);
  const v1 = y0 + n * h;
  if (top > v1 + 0.02) k.wall(wall, a, b, v1, top, [margin, v1, e.l - margin, top]);
  const windows = { code: [KIND.WINDOWS, seed & 255, PATTERN[pattern], Math.round(h / 0.05)], color: [...wall.color.slice(0, 3), Math.min(255, Math.round(w / 0.05))] };
  k.wall(windows, a, b, y0, Math.min(v1, top), [0, 0, count, Math.min(v1, top) === v1 ? n : (top - y0) / h]);
  return count;
}

/** All free edges of a ring as `storeys`; party edges get a blank wall. `each(e, i)` may return other options, or false for none. */
export function facades(k, ring, party, options, each = null) {
  for (let i = 0; i < ring.length; i++) {
    const e = edge(ring, i);
    const o = each ? each(e, i) : null;
    if (o === false) continue;
    if (party && party[i]) k.wall(options.wall || L.white, e.p, e.q, options.foot ?? -0.6, options.top);
    else storeys(k, e, { ...options, seed: (options.seed || 0) + i * 7, ...o });
  }
}

/**
 * Tiled roof over any footprint from its straight skeleton. Edges with `still[r][i]` are gables. Eaves stick out by `over`.
 * @returns {boolean} false when it became a flat roof
 */
export function tiledRoof(k, rings, y, { pitch = 0.45, over = 0.45, still = null, maxRise = 6, tile = L.tile, wall = L.white } = {}) {
  const speeds = rings.map((r, i) => r.map((_, j) => (still && still[i] && still[i][j] ? 0 : 1)));
  const s = finish(skeletonSteps(rings, speeds)) || (still && finish(skeletonSteps(rings, rings.map((r) => r.map(() => 1)))));
  if (!s) {
    k.flat(L.gravel, rings, y);
    return false;
  }
  const slope = Math.min(pitch, maxRise / Math.max(s.depth, 0.1));
  for (const f of s.faces) {
    const pts = f.points.map(([x, z, t]) => [x, y + t * slope, z]);
    slopeFace(k, tile, pts, edge(rings[f.edge[0]], f.edge[1]), slope);
  }
  // Gable triangles: the roof points that stand over an edge at rest.
  rings.forEach((ring, r) => ring.forEach((_, i) => {
    if (speeds[r][i]) return;
    const e = edge(ring, i);
    const over_ = new Map();
    for (const f of s.faces) {
      for (const [x, z, t] of f.points) {
        const off = Math.abs((x - e.p[0]) * e.nx + (z - e.p[1]) * e.nz);
        const u = (x - e.p[0]) * e.dx + (z - e.p[1]) * e.dz;
        if (off < 0.03 && u > -0.02 && u < e.l + 0.02 && t > 0.02) over_.set(Math.round(u * 50), [u, t]);
      }
    }
    const tops = [...over_.values()].sort((a, b) => b[0] - a[0]);
    if (!tops.length) return;
    const at = (u, t) => [e.p[0] + e.dx * u, y + t * slope, e.p[1] + e.dz * u];
    const pts = [at(0, 0), at(e.l, 0), ...tops.map(([u, t]) => at(u, t))];
    for (let j = 1; j + 1 < pts.length; j++) k.face(wall, [pts[0], pts[j], pts[j + 1]]);
  }));
  if (over > 0) {
    const cast = k.cast;
    rings.forEach((ring, r) => {
      const out = inset(ring, -over);
      ring.forEach((p, i) => {
        if (!speeds[r][i]) return;
        const q = ring[(i + 1) % ring.length];
        const a = out[i];
        const b = out[(i + 1) % ring.length];
        const low = y - over * slope;
        if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.3) return;
        k.face(tile, [[a[0], low, a[1]], [b[0], low, b[1]], [q[0], y, q[1]], [p[0], y, p[1]]]);
        k.cast = false;
        k.face(L.white, [[b[0], low - 0.12, b[1]], [a[0], low - 0.12, a[1]], [p[0], y - 0.14, p[1]], [q[0], y - 0.14, q[1]]]);
        k.wall(L.trim, a, b, low - 0.12, low);
        k.cast = cast;
      });
    });
  }
  return true;
}

/** A face of the roof, maybe concave: it is a height field, so it is cut up in plan. u along the eave, v up the slope. */
function slopeFace(k, tile, pts, e, slope) {
  const m = Math.hypot(1, slope);
  const n = [(e.nx * slope) / m, 1 / m, (e.nz * slope) / m];
  const first = k.n;
  for (const p of pts) k.vertex(p, n, (p[0] - e.p[0]) * e.dx + (p[2] - e.p[1]) * e.dz, -((p[0] - e.p[0]) * e.nx + (p[2] - e.p[1]) * e.nz) * m, tile);
  for (const [a, b, c] of triangulate([pts.map((p) => [p[0], p[2]])])) k.tri(first + a, first + b, first + c);
}

/** Flat roof with a parapet of thickness t inside the ring. */
export function parapetRoof(k, rings, y, h = 0.9, { wall = L.white, coping = L.trim, floor = L.gravel, t = 0.3 } = {}) {
  k.flat(floor, rings, y);
  if (!k.detail && h < 0.6) return;
  rings.forEach((ring) => {
    const inner = inset(ring, t);
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      const [a, b, c, d] = [ring[i], ring[j], inner[j], inner[i]];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.25) continue;
      k.wall(wall, a, b, y, y + h);
      quiet(k, () => {
        k.wall(wall, c, d, y, y + h);
        k.face(coping, [[a[0], y + h, a[1]], [b[0], y + h, b[1]], [c[0], y + h, c[1]], [d[0], y + h, d[1]]]);
      });
    }
  });
}

/** Stone doorway with a dark or coloured leaf in a wall whose outward side is −z of the present frame. (x, y) = foot of its middle. */
export function door(k, x, y, w, h, { arch = false, leaf = L.wood, frame = L.trim, f = 0.22, out = 0.08, steps = 0 } = {}) {
  const [wx, wy, wz] = k.point(x, y, 0);
  k.doors.push({ x: wx, y: wy, z: wz, w, h });
  const n = arch && k.detail ? 6 : arch ? 3 : 1;
  const spring = arch ? h - w / 2 : h;
  const top = Array.from({ length: n + 1 }, (_, i) => {
    if (!arch) return i ? [w / 2, h] : [-w / 2, h];
    const a = Math.PI * (1 - i / n);
    return [Math.cos(a) * w / 2, spring + Math.sin(a) * w / 2];
  });
  const outline = [[-w / 2, 0], ...top, [w / 2, 0]].filter((p, i, l) => !i || Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) > 1e-4);
  const z = -0.03;
  k.face(leaf, outline.map(([a, b]) => [x + a, y + b, z]), outline.map(([a, b]) => [a, b]));
  const wide = outline.map(([a, b]) => (b <= spring && !(!arch && b >= h) ? [a + Math.sign(a) * f, b]
    : arch ? [a * (1 + f / (w / 2)), spring + (b - spring) * (1 + f / (w / 2))] : [a + Math.sign(a) * f, b + f]));
  for (let i = 0; i + 1 < outline.length; i++) {
    const [a, b] = [outline[i], outline[i + 1]];
    const [c, d] = [wide[i + 1], wide[i]];
    k.face(frame, [[x + a[0], y + a[1], -out], [x + b[0], y + b[1], -out], [x + c[0], y + c[1], -out], [x + d[0], y + d[1], -out]].reverse());
    if (k.detail > 1) {
      k.face(frame, [[x + a[0], y + a[1], -out], [x + b[0], y + b[1], -out], [x + b[0], y + b[1], z], [x + a[0], y + a[1], z]]);
      k.face(frame, [[x + c[0], y + c[1], -out], [x + d[0], y + d[1], -out], [x + d[0], y + d[1], 0], [x + c[0], y + c[1], 0]]);
    }
  }
  for (let i = 0; i < steps; i++) k.box(L.limestone, x, y - 0.17 * (i + 1), -0.2 - 0.17 * (i + 1), w + 0.7 + 0.34 * i, 0.17, 0.4 + 0.34 * i);
}

/** Double door of glazed leaves in a stone surround, as at stations and public buildings; stands like `door`. */
export function doubleDoor(k, x, y, w, h, { leaf = look(KIND.WOOD, '#2f5a4a', { seed: 6 }), frame = L.trim, f = 0.24, steps = 0 } = {}) {
  door(k, x, y, w, h, { leaf, frame, f, out: 0.12, steps });
  if (!k.detail) return;
  quiet(k, () => {
    k.box(leaf, x, y, -0.06, 0.09, h, 0.05);
    for (const s of [-1, 1]) {
      const [cx, a] = [x + s * w * 0.26, w * 0.3];
      k.face(look(KIND.GLASS, C.glass, { a: 44 }), [[cx + a / 2, y + h * 0.36, -0.05], [cx - a / 2, y + h * 0.36, -0.05], [cx - a / 2, y + h - 0.16, -0.05], [cx + a / 2, y + h - 0.16, -0.05]]);
      k.box(L.zinc, x + s * 0.1, y + 0.92, -0.1, 0.04, 0.34, 0.05);
    }
  });
}

/** Cross of iron or stone, standing at (x, y, z), facing front. */
export function cross(k, x, y, z, h, l = L.limestone, t = 0.12) {
  k.box(l, x, y, z, t, h, t);
  k.box(l, x, y + h * 0.62, z, h * 0.6, t, t);
}

/** Row of merlons and embrasures: a thick breastwork inside the edge, cut every `step` metres. */
export function breastwork(k, e, y, h, l, { t = 0.8, step = 5, gap = 0.8, cap = L.trim, back = 0 } = {}) {
  const n = k.detail ? Math.max(1, Math.round(e.l / step)) : 1;
  const w = e.l / n;
  for (let i = 0; i < n; i++) {
    const a = i * w + (i ? gap / 2 : 0);
    const b = (i + 1) * w - (i + 1 < n ? gap / 2 : 0);
    const ring = [on(e, a, -back), on(e, b, -back), on(e, b, -back - t), on(e, a, -back - t)];
    k.prism(l, ring, y, y + h, { cap });
    if (i + 1 < n) k.prism(l, [on(e, b, -back), on(e, b + gap, -back), on(e, b + gap, -back - t), on(e, b, -back - t)], y, y + h * 0.45, { cap });
  }
}

/** Sentry box on a corner: round, corbelled, with slits and a small dome. */
export function sentry(k, x, y, z, r, l, dome = l) {
  const n = k.detail > 1 ? 10 : k.detail ? 8 : 6;
  k.tube(l, x, y - 1.5, z, r * 0.25, r, 1.5, n, { cap: null });
  k.tube(l, x, y, z, r, r, 1.9, n, { cap: null });
  quiet(k, () => k.tube(L.trim, x, y - 0.06, z, r + 0.09, r + 0.09, 0.18, n, { base: L.trim }));
  k.tube(L.trim, x, y + 1.9, z, r + 0.1, r + 0.1, 0.14, n, { base: L.trim });
  k.dome(dome, x, y + 2.04, z, r, r * 0.95, n, k.detail ? 3 : 1);
  if (k.detail > 1) {
    k.dome(L.trim, x, y + 2.02 + r * 0.95, z, 0.14, 0.24, 6, 2);
    quiet(k, () => {
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + 0.4;
        k.box(L.dark, x + Math.sin(a) * (r - 0.02), y + 0.95, z - Math.cos(a) * (r - 0.02), 0.13, 0.55, 0.08, { turn: a });
      }
    });
  }
}

/** Continuous railing along a line of [x, z] points at height y. */
export function railing(k, points, y, h = 1, { l = C.iron, pitch = 0.12, closed = false } = {}) {
  const bars = look(KIND.BARS, l, { a: h / 0.05, b: pitch / 0.01 });
  quiet(k, () => {
    for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
      const p = points[i];
      const q = points[(i + 1) % points.length];
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      k.sheet(bars, [[p[0], y, p[1]], [q[0], y, q[1]], [q[0], y + h, q[1]], [p[0], y + h, p[1]]], [[0, 0], [d, 0], [d, h], [0, h]]);
    }
  });
}

/** Terrace table with chairs and, if asked, a parasol. Stands at the present origin. */
export function table(k, { parasol = true, color = C.cobalt, turn = 0 } = {}) {
  const metal = L.paintWhite;
  k.pushFrame(0, 0, 0, turn);
  k.tube(metal, 0, 0.71, 0, 0.4, 0.4, 0.035, k.detail > 1 ? 12 : 8, { base: metal });
  k.tube(L.iron, 0, 0, 0, 0.035, 0.035, 0.72, 5, { cap: null });
  quiet(k, () => k.tube(L.iron, 0, 0, 0, 0.24, 0.2, 0.04, 8));
  for (let i = 0; i < (k.detail > 1 ? 4 : 2); i++) {
    k.pushFrame(0, 0, 0, i * (k.detail > 1 ? Math.PI / 2 : Math.PI) + 0.4);
    chair(k, 0, 0, -0.78, color);
    k.popFrame();
  }
  if (k.detail > 1) {
    quiet(k, () => {
      k.tube(look(KIND.GLASS, '#d9e6e6'), 0.16, 0.745, 0.05, 0.03, 0.035, 0.12, 6);
      k.tube(look(KIND.PAINT, '#e9e4d6'), -0.13, 0.745, -0.1, 0.045, 0.05, 0.06, 7);
      k.box(look(KIND.PAINT, '#c4683f'), 0.02, 0.745, -0.2, 0.1, 0.09, 0.07);
    });
  }
  if (parasol) shade(k, 0, 0, 0, 1.45, 2.5, look(KIND.AWNING, color, { a: 38 }));
  k.popFrame();
}

/** Café chair whose sitter looks to +z. */
export function chair(k, x, y, z, color = C.cobalt) {
  const paint = look(KIND.PAINT, color);
  k.box(paint, x, y + 0.43, z, 0.42, 0.035, 0.42, { base: paint });
  if (k.detail > 1) {
    quiet(k, () => {
      for (const [a, b] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) k.rod(L.zinc, [x + a, y, z + b], [x + a, y + (b < 0 ? 0.86 : 0.43), z + b], 0.03);
    });
    k.box(paint, x, y + 0.62, z - 0.19, 0.4, 0.24, 0.025);
  } else {
    k.box(paint, x, y, z - 0.2, 0.4, 0.84, 0.03);
  }
}

/** Parasol: pole and a shallow eight-sided canopy, both sides visible. */
export function shade(k, x, y, z, r, h, cloth) {
  const n = 8;
  k.tube(L.wood, x, y, z, 0.03, 0.03, h + 0.1, 5, { cap: null });
  const p = Array.from({ length: n }, (_, i) => {
    const a = (Math.PI / n) - (i * 2 * Math.PI) / n;
    return [x + r * Math.sin(a), z - r * Math.cos(a)];
  });
  const lip = 0.2;
  for (let i = 0; i < n; i++) {
    const [a, b] = [p[i], p[(i + 1) % n]];
    // Panels take turns in colour: the stripe pattern repeats every two panels.
    const l = { code: [KIND.PLAIN, 0, 0, 0], color: i % 2 ? [...cloth.color.slice(0, 3), 0] : [240, 236, 224, 0] };
    k.sheet(l, [[a[0], y + h - 0.45, a[1]], [b[0], y + h - 0.45, b[1]], [x, y + h + 0.05, z]]);
    quiet(k, () => k.sheet(l, [[a[0], y + h - 0.45 - lip, a[1]], [b[0], y + h - 0.45 - lip, b[1]], [b[0], y + h - 0.45, b[1]], [a[0], y + h - 0.45, a[1]]]));
  }
}

/** Clipped box plant, ball or cone in a pot. */
export function pot(k, x, y, z, { r = 0.28, h = 0.5, kind = 'ball', clay = C.clay } = {}) {
  k.tube(look(KIND.PLAIN, clay), x, y, z, r * 0.7, r, h, 9, { cap: look(KIND.PLAIN, '#4a3a2c') });
  if (kind === 'ball') {
    k.dome(L.leaves, x, y + h + r * 0.95, z, r * 1.35, r * 1.3, 8, 3);
    k.tube(L.leaves, x, y + h, z, r * 0.6, r * 1.35, r * 0.95, 8, { cap: null });
  } else k.tube(L.leaves, x, y + h, z, r * 1.1, 0.02, r * 5, 8);
}

/** Fish box or crate. */
export function crate(k, x, y, z, w = 0.6, h = 0.3, d = 0.4, { turn = 0, l = L.wood, open = true } = {}) {
  k.box(l, x, y, z, w, h, d, { turn, cap: open ? L.dark : l });
}

/** Round tyre lying flat, or a stack of them. */
export function tyres(k, x, y, z, n, r = 0.32) {
  const rubber = look(KIND.PLAIN, '#1d1e20');
  for (let i = 0; i < n; i++) {
    const dx = 0.03 * Math.sin(i * 2.7 + x);
    k.tube(rubber, x + dx, y + i * 0.21, z, r * 0.94, r, 0.1, 10, { cap: null });
    k.tube(rubber, x + dx, y + i * 0.21 + 0.1, z, r, r * 0.92, 0.1, 10, { cap: i === n - 1 ? L.dark : null });
  }
}

/** Wall lantern: bracket, lit glass, glow. */
export function lantern(k, x, y, z, { strength = 2.4, size = 1.3 } = {}) {
  quiet(k, () => {
    k.box(L.iron, x, y + 0.3, z + 0.12, 0.05, 0.05, 0.3);
    k.tube(L.iron, x, y + 0.24, z, 0.15, 0.03, 0.12, 6);
    k.tube(L.lamp, x, y, z, 0.07, 0.11, 0.24, 6, { cap: null, base: L.lamp });
  });
  k.glow(x, y + 0.1, z, { strength, size });
}
