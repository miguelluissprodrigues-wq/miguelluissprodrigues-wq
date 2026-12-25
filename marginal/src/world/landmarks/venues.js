/**
 * The invented places of the story (GAME_DESIGN 9), one builder per anchor, and the points other systems need at them.
 * Frame of a venue: origin at the anchor, −z along its heading (the front), x to the right hand of who looks out of it.
 */
import { C, KIND, L, look } from './looks.js';
import { edge, rect } from './shape.js';
import { chair, crate, door, lantern, parapetRoof, pot, quiet, railing, storeys, table, tyres } from './parts.js';
import { SIGNS } from './signs.js';

const paint = (hex, seed = 0) => look(KIND.PAINT, hex, { seed });
const cloth = (hex, stripe = 30, lit = 0) => look(KIND.AWNING, hex, { a: stripe, b: lit });
const net = look(KIND.MESH, '#3f6a5a', { b: 1 });
const FLOATS = ['#d9632b', '#e8b32f', '#f0ede2', '#b3352b'];

/**
 * Points of a venue: `[right, forward, facing, up]`, metres in the venue's frame, radians added to its heading (π looks at the
 * building) and metres above the ground there (default 0). `size` = `[width, depth, height]` of the structure, `centre` its middle; `level: 'anchor'`: heights count from the anchor.
 */
export const VENUES = {
  nortada: { size: [6, 4, 4.2], points: { door: [-1.6, -2.7, 0], counter: [0, 3.4, Math.PI], server: [0, 0.6, 0, 0.5], terrace: [7.5, 1.2, 0] } },
  kiosk: { size: [4, 6, 4.2], points: { door: [0, -3.7, 0], counter: [0, 4.4, Math.PI], server: [0, 1.6, 0, 0.5], terrace: [-5.4, 0.5, 0] } },   // the fixture world
  mare_store: { size: [6.1, 12, 7.2], points: { door: [0, 7.1, Math.PI], loft: [0, 5.4, 0, 3.9], load: [-1.8, 9.2, Math.PI], bench: [2.45, 6.7, 0], parking: [-3.4, 12.5, Math.PI / 2] } },
  bia_yard: { size: [12, 18, 7.6], points: { door: [-4.4, 10, Math.PI], garage: [0, 11.6, Math.PI], lift: [0, 4.6, 0], gate: [-0.1, 18, 0], parking: [6.8, 13.2, Math.PI] } },
  quintela: { size: [22, 14, 7.4], points: { door: [0, 8, Math.PI], terrace: [-5, 10.5, 0], pool: [-2.4, 20, 0], gate: [0.3, 40, 0], parking: [6.5, 33, Math.PI], garage: [8.2, 8.6, Math.PI] } },
  nigel_boat: { size: [12, 4, 6.3], centre: [-0.1, 3.3], level: 'anchor', points: { gangway: [3.1, 0, 0], berth: [-0.1, 3.3, -Math.PI / 2, -1.2], deck: [3.5, 3.3, 0, 0.05], mooring: [-4.2, 0, 0] } },
  site_cabin: { size: [8.1, 3, 3], points: { door: [-2.2, 2.6, Math.PI], desk: [1.6, 0.2, 0, 0.2], gate: [0, 15.5, 0], parking: [5.4, 9, Math.PI] } },
  spray_west: { size: [6, 9, 5], points: { entrance: [0, 7.5, Math.PI], bay: [0, 0, 0], exit: [0, -7.5, Math.PI], counter: [-3.9, 5.2, 0] } },
  spray_east: { size: [6, 9, 5], points: { entrance: [0, 7.5, Math.PI], bay: [0, 0, 0], exit: [0, -7.5, Math.PI], counter: [-3.9, 5.2, 0] } },
  garage_monte: { size: [7, 9.1, 4.5], points: { garage: [-0.7, 6.6, Math.PI], door: [2.6, 5.3, Math.PI], parking: [-0.7, 7.6, 0] } },
  boat_shed: { size: [7.9, 14.1, 8], points: { door: [3.05, 7.9, Math.PI], garage: [-0.7, 9.6, Math.PI], slip: [0, -8.6, Math.PI], parking: [-0.7, 11.5, 0] } },
};

/** Places of the heavy things in the yards, `[x, z]` or `[x, z, turn]` in the venue's frame: the models and what is solid (`SOLIDS`) share them. */
const YARD = {
  storeBoat: [5.35, 1.2, 0.12], storeCrates: [-2.52, -6.85], storeDrum: [3.55, 4.8],
  box: [9.7, 1.5], covered: [-10.6, 2.2, 0.3], wreck: [-10.9, -3.8, -0.5], tyres: [-8, -6.6], drums: [-7.67, -4.23], spares: [7, -10.2],
  pool: { x: -10.5, z: -19, w: 13, d: 4.4 }, gate: [[-2.45, -40], [3.05, -40]], leaf: [6.1, -39.45],
  toilet: [8.3, -1], pipes: [7.48, -6.6], bricks: [[-7.6, -3.2], [-7.6, -4.7]], heap: [-6.4, -9.2], mixer: [-3.6, -9.8], hoarding: [6.2, -15.32],
  shedBoat: [-6.35, -2.6, 0.1], shedCrates: [-3.55, -7.6],
};
const TRAILER = { z: -0.05, w: 1.9, h: 1.3, d: 4.9 };
/** Rim of the pool: level, flush with the ground at its upper side. `y(x, z)` = height of the ground. */
const poolRim = (y, { x, z, w, d } = YARD.pool) => Math.max(y(x - w / 2, z + d / 2), y(x + w / 2, z + d / 2), y(x, z + d / 2)) + 0.08;

const block = (y, [x, z, turn = 0], w, h, d, { up = 0, bottom = y(x, z) + up } = {}) => ({ x, y: bottom, z, w, h, d, turn });
/**
 * What nobody can walk or drive through in the yards, besides the walls that the building records give: venue → `y(x, z)` → boxes
 * `{ x, y (bottom), z, w, h, d, turn }` in the venue's frame. Not solid: plants, posts under 0.2 m, stools, pots, small gear.
 */
export const SOLIDS = {
  mare_store: (y) => [block(y, YARD.storeBoat, TRAILER.w, TRAILER.h, TRAILER.d), block(y, YARD.storeCrates, 0.7, 0.9, 1.05), block(y, YARD.storeDrum, 0.52, 0.88, 0.52)],
  bia_yard: (y) => [
    block(y, YARD.box, 2.44, 2.65, 6.06), block(y, YARD.covered, 1.64, 1.35, 3.7), block(y, YARD.wreck, 1.64, 1.45, 3.7),
    block(y, YARD.tyres, 1.35, 0.9, 1.6), block(y, YARD.drums, 1.1, 0.88, 1.1), block(y, YARD.spares, 0.6, 0.4, 0.6),
  ],
  quintela: (y) => {
    const p = YARD.pool;
    const rim = poolRim(y);
    return [
      block(y, [p.x, p.z], p.w + 1.6, 1.4, p.d + 1.6, { bottom: rim - 1.4 }),
      ...YARD.gate.map((g) => block(y, g, 0.7, 3.2, 0.7, { up: -0.3 })), block(y, YARD.leaf, 5.2, 2.2, 0.12, { up: 0.08 }),
    ];
  },
  site_cabin: (y) => [
    block(y, YARD.toilet, 1.1, 2.15, 1.1), block(y, YARD.pipes, 2.7, 1.5, 2.6), ...YARD.bricks.map((b, i) => block(y, b, 1.05, i ? 0.72 : 1.12, 1.05)),
    block(y, YARD.heap, 2, 0.9, 2), block(y, YARD.mixer, 0.8, 1.4, 0.8),
    ...[-1, 1].map((s) => block(y, [s * YARD.hoarding[0], YARD.hoarding[1]], 7.2, 2.2, 0.1)),
  ],
  spray_west: (y) => [block(y, [-4, -2.2], 0.75, 0.85, 2.4), block(y, [3.8, 1.6, 0.2], 0.6, 1.1, 1.4)],
  boat_shed: (y) => [block(y, YARD.shedBoat, TRAILER.w, TRAILER.h, TRAILER.d), block(y, YARD.shedCrates, 0.7, 0.8, 0.45)],
};
SOLIDS.spray_east = SOLIDS.spray_west;

/** Boat's hull lofted from stations `[z, half beam at the deck, half beam at the water, deck height]`, bow first. */
function hull(k, stations, side, { keel = -0.35, stripe = null, deck = L.wood } = {}) {
  for (let i = 0; i + 1 < stations.length; i++) {
    const [a, b] = [stations[i], stations[i + 1]];
    for (const s of [-1, 1]) {
      const pts = (q) => [[s * q[1], q[3], q[0]], [s * q[2], 0.05, q[0]], [s * q[2] * 0.55, keel, q[0]]];
      const [p, q] = [pts(a), pts(b)];
      for (let j = 0; j < 2; j++) {
        const face = [p[j], q[j], q[j + 1], p[j + 1]];
        k.face(j ? paint('#7d2b26') : side, s > 0 ? face.reverse() : face);
      }
      if (stripe) {
        const at = (t, c, out) => [t[0][0] + (t[1][0] - t[0][0]) * c + s * out, t[0][1] + (t[1][1] - t[0][1]) * c, t[0][2]];
        const f = [at(p, 0.12, 0.012), at(q, 0.12, 0.012), at(q, 0.24, 0.012), at(p, 0.24, 0.012)];
        quiet(k, () => k.face(stripe, s > 0 ? f.reverse() : f));
      }
    }
    if (deck) k.face(deck, [[-a[1], a[3], a[0]], [-b[1], b[3], b[0]], [b[1], b[3], b[0]], [a[1], a[3], a[0]]]);
  }
  const e = stations[stations.length - 1];
  k.face(side, [[-e[1], e[3], e[0]], [-e[2], 0.05, e[0]], [e[2], 0.05, e[0]], [e[1], e[3], e[0]]]);
}

/** Open fishing dinghy, 4.8 m, keel at y = 0 of the present origin, bow to −z. */
function dinghy(k, color, { trim = '#f3efe2' } = {}) {
  k.pushFrame(0, 0.38, 0, 0);
  const st = [[-2.4, 0.03, 0.02, 0.86], [-1.7, 0.55, 0.3, 0.72], [-0.6, 0.86, 0.62, 0.6], [0.8, 0.9, 0.7, 0.55], [2.2, 0.76, 0.6, 0.56]];
  hull(k, st, paint(color, 3), { keel: -0.32, deck: null, stripe: paint(trim) });
  for (let i = 0; i + 1 < st.length; i++) {          // inside of the hull and the bottom boards
    const [a, b] = [st[i], st[i + 1]];
    for (const s of [-1, 1]) {
      const f = [[s * a[1] * 0.96, a[3], a[0]], [s * b[1] * 0.96, b[3], b[0]], [s * b[2] * 0.9, 0.12, b[0]], [s * a[2] * 0.9, 0.12, a[0]]];
      k.face(paint('#c9d6d6'), s > 0 ? f : f.reverse());
    }
    k.face(L.wood, [[-a[2] * 0.9, 0.12, a[0]], [-b[2] * 0.9, 0.12, b[0]], [b[2] * 0.9, 0.12, b[0]], [a[2] * 0.9, 0.12, a[0]]]);
  }
  const e = st[st.length - 1];
  k.face(paint('#c9d6d6'), [[-e[1], e[3], e[0] - 0.05], [e[1], e[3], e[0] - 0.05], [e[2], 0.12, e[0] - 0.05], [-e[2], 0.12, e[0] - 0.05]].reverse());
  for (const z of [-0.9, 0.7]) k.box(L.wood, 0, 0.4, z, 1.6, 0.05, 0.26, { base: L.wood });
  k.popFrame();
}

/** Two-wheeled trailer under a dinghy. */
function trailer(k, color) {
  for (const s of [-1, 1]) {
    k.rod(L.zinc, [s * 0.55, 0.42, 2.3], [s * 0.55, 0.42, -1.6], 0.08);
    k.rod(L.zinc, [s * 0.55, 0.42, -1.6], [0, 0.42, -3.1], 0.08);
    k.pushFrame(s * 0.86, 0.3, 0.5, 0);
    wheel(k, 0.3, 0.16);
    k.popFrame();
    k.box(paint('#3a4147'), s * 0.86, 0.6, 0.5, 0.2, 0.04, 0.75);
  }
  k.rod(L.zinc, [-0.95, 0.42, 0.5], [0.95, 0.42, 0.5], 0.08);
  k.rod(L.zinc, [0, 0, -2.9], [0, 0.45, -2.9], 0.06);
  k.pushFrame(0, 0.42, 0, 0);
  dinghy(k, color);
  k.popFrame();
}

/** Upright wheel whose axle runs along x through the present origin. */
function wheel(k, r, w, hub = L.zinc) {
  const n = k.detail > 1 ? 12 : 8;
  const at = (i, q, x) => [x, q * Math.cos((i * 2 * Math.PI) / n), q * Math.sin((i * 2 * Math.PI) / n)];
  const tyre = look(KIND.PLAIN, '#1d1e20');
  for (let i = 0; i < n; i++) {
    k.face(tyre, [at(i, r, -w / 2), at(i, r, w / 2), at(i + 1, r, w / 2), at(i + 1, r, -w / 2)].reverse());
    for (const s of [-1, 1]) {
      const f = [at(i, r, s * w / 2), at(i, r * 0.55, s * w / 2), at(i + 1, r * 0.55, s * w / 2), at(i + 1, r, s * w / 2)];
      k.face(tyre, s > 0 ? f : f.reverse());
      const g = [[s * w * 0.42, 0, 0], at(i + 1, r * 0.55, s * w / 2), at(i, r * 0.55, s * w / 2)];
      k.face(hub, s > 0 ? g : g.reverse());
    }
  }
}

/** Side of the hatchback as `[z, y]`: sill, nose, bonnet, foot and top of the windscreen, roof, tail. */
const HATCH = [[-1.85, 0.3], [-1.92, 0.6], [-1.78, 0.8], [-0.85, 0.94], [-0.2, 1.4], [1.0, 1.44], [1.75, 1.02], [1.87, 0.6], [1.8, 0.3]];

/** Shell of a small hatchback of no make; origin on the ground, nose to −z. `cover`: under a sheet; `wreck`: no wheels, bonnet up, lamps gone. */
function shell(k, color, { wheels = true, cover = false, wreck = false } = {}) {
  const body = cover ? look(KIND.PLAIN, color, { seed: 5 }) : paint(color, wreck ? 9 : 0);
  const [sill, belt, cabin] = [0.82, 0.82, cover ? 0.74 : 0.66];
  const across = (i) => (i === 4 || i === 5 ? cabin : i === 3 || i === 6 ? belt : sill);
  const at = (i, s) => [s * across(i), HATCH[i][1], HATCH[i][0]];
  const glass = look(KIND.GLASS, wreck ? '#3a4347' : '#4d5a60');
  const both = (l, points, s) => k.face(l, s > 0 ? points : points.slice().reverse());
  for (const s of [-1, 1]) {
    both(body, [0, 1, 2, 3, 6, 7, 8].map((i) => at(i, s)), s);
    both(body, [3, 4, 5, 6].map((i) => at(i, s)), s);
    if (cover) continue;
    quiet(k, () => {
      // Two windows with a pillar between, door joints, a rubbing strip, arches over the wheels.
      const side = (z, y, out = 0.012) => [s * (belt + (cabin - belt) * Math.max(0, (y - 0.98) / 0.44) + out), y, z];
      both(glass, [side(-0.62, 1.0), side(-0.14, 1.33), side(0.3, 1.35), side(0.3, 1.0)], s);
      both(glass, [side(0.4, 1.0), side(0.4, 1.35), side(0.94, 1.36), side(1.42, 1.04)], s);
      for (const z of [-0.72, 0.35]) both(L.dark, [side(z, 0.36, 0.006), side(z, 0.95, 0.006), side(z + 0.02, 0.95, 0.006), side(z + 0.02, 0.36, 0.006)], s);
      both(L.dark, [side(-0.75, 0.55), side(-0.75, 0.6), side(0.8, 0.6), side(0.8, 0.55)], s);
      for (const z of [-1.2, 1.2]) {
        const n = 7;
        const arc = Array.from({ length: n + 1 }, (_, i) => side(z - 0.39 * Math.cos((i * Math.PI) / n), 0.3 + 0.39 * Math.sin((i * Math.PI) / n), 0.008));
        both(L.dark, arc, s);
      }
      if (!wreck) both(look(KIND.GLASS, '#dfe6e6'), [[s * 0.42, 0.62, -1.93], [s * 0.42, 0.76, -1.83], [s * 0.74, 0.76, -1.83], [s * 0.74, 0.62, -1.93]], -s);
      else both(L.dark, [[s * 0.42, 0.62, -1.93], [s * 0.42, 0.76, -1.83], [s * 0.74, 0.76, -1.83], [s * 0.74, 0.62, -1.93]], -s);
      both(paint('#8c2a24'), [[s * 0.5, 0.68, 1.865], [s * 0.76, 0.68, 1.865], [s * 0.76, 0.86, 1.82], [s * 0.5, 0.86, 1.82]], s);
    });
  }
  for (let i = 0; i + 1 < HATCH.length; i++) {
    if (wreck && i === 2) {                          // the engine left long ago: a dark hole under a raised bonnet
      k.face(L.dark, [at(2, 1), at(2, -1), at(3, -1), at(3, 1)]);
      k.sheet(body, [[0.78, 0.96, -0.88], [-0.78, 0.96, -0.88], [-0.74, 1.72, -1.4], [0.74, 1.72, -1.4]]);
      quiet(k, () => k.rod(L.iron, [0.6, 0.86, -1.6], [0.6, 1.5, -1.25], 0.03));
      continue;
    }
    k.face(body, [at(i, 1), at(i, -1), at(i + 1, -1), at(i + 1, 1)]);
  }
  k.face(L.dark, [[-0.82, 0.3, -1.85], [0.82, 0.3, -1.85], [0.82, 0.3, 1.8], [-0.82, 0.3, 1.8]]);
  if (!cover) {
    quiet(k, () => {
      // Screens set in their frames, bumpers.
      const pane = (i, out) => {
        const [a, b] = [at(i, 1), at(i + 1, 1)];
        const [dy, dz] = [b[1] - a[1], b[2] - a[2]];
        const l = Math.hypot(dy, dz);
        const p = (t, s) => [s * (a[0] + (b[0] - a[0]) * t - 0.07), a[1] + dy * t + (dz / l) * out, a[2] + dz * t - (dy / l) * out];
        k.face(glass, [p(0.1, 1), p(0.1, -1), p(0.9, -1), p(0.9, 1)]);
      };
      pane(3, 0.012);
      pane(5, 0.012);
      k.box(L.iron, 0, 0.36, -1.9, 1.62, 0.16, 0.14);
      k.box(L.iron, 0, 0.36, 1.86, 1.62, 0.16, 0.14);
    });
  }
  if (wheels) {
    for (const [x, z] of [[-0.75, -1.2], [0.75, -1.2], [-0.75, 1.2], [0.75, 1.2]]) {
      k.pushFrame(x, 0.3, z, 0);
      wheel(k, 0.3, 0.2);
      k.popFrame();
    }
  }
}

/** Closed clump of leaves, a flattened ball round (x, y, z). */
function clump(k, l, x, y, z, r, tall = 0.75) {
  k.dome(l, x, y, z, r, r * tall, 7, 2);
  k.tube(l, x, y - r * tall * 0.8, z, r * 0.35, r, r * tall * 0.8, 7, { cap: null, base: l });
}

/** `n` single leaves or bracts of `size` metres on the skin of a flattened ball, every one at a slant of its own. */
function sprigs(k, looks, x, y, z, r, tall, n, size, seed = 0) {
  const spin = 2.399963;                             // golden angle: even without a pattern
  for (let i = 0; i < n; i++) {
    const h = 1 - (1.75 * (i + 0.5)) / n;            // nothing grows underneath
    const a = i * spin + seed;
    const c = Math.sqrt(1 - h * h);
    const o = [Math.sin(a) * c, h, Math.cos(a) * c];
    const p = [x + o[0] * r, y + o[1] * r * tall, z + o[2] * r];
    const t = [Math.cos(a), 0.5 * Math.sin(i * 1.7 + seed), -Math.sin(a)];
    const u = [o[0] * 0.5 + 0.3 * Math.sin(i * 2.9), 0.75, o[2] * 0.5 + 0.3 * Math.cos(i * 3.7)];
    const s = size * (0.8 + 0.4 * ((i * 7) % 5) / 4);
    const at = (e, f) => [0, 1, 2].map((m) => p[m] + t[m] * e * s + u[m] * f * s);
    k.sheet(looks[(i * 5 + Math.floor(i / 3)) % looks.length], [at(0, -0.5), at(0.42, 0), at(0, 0.6), at(-0.42, 0)]);
  }
}

function drum(k, x, y, z, color) {
  const l = paint(color);
  k.tube(l, x, y, z, 0.29, 0.29, 0.88, 10);
  quiet(k, () => { for (const h of [0.28, 0.58]) k.tube(l, x, y + h, z, 0.305, 0.305, 0.035, 10); });
}

function cone(k, x, y, z) {
  quiet(k, () => {
    k.box(paint('#2a2c2e'), x, y, z, 0.38, 0.03, 0.38);
    k.tube(paint('#e0572a'), x, y + 0.03, z, 0.14, 0.09, 0.22, 7, { cap: null });
    k.tube(L.paintWhite, x, y + 0.25, z, 0.09, 0.065, 0.13, 7, { cap: null });
    k.tube(paint('#e0572a'), x, y + 0.38, z, 0.065, 0.025, 0.17, 7);
  });
}

function buoy(k, x, y, z, i, r = 0.17) {
  const l = paint(FLOATS[i % FLOATS.length]);
  k.dome(l, x, y, z, r, r, 7, 2);
  k.tube(l, x, y - r, z, 0.03, r, r, 7, { cap: null });
}

/** String of bulbs from p to q with sag. */
function bulbs(k, p, q, n = 9, sag = 0.5) {
  const at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t - sag * 4 * t * (1 - t), p[2] + (q[2] - p[2]) * t];
  quiet(k, () => {
    for (let i = 0; i < n; i++) {
      const [a, b] = [at(i / n), at((i + 1) / n)];
      k.rod(L.iron, a, b, 0.018);
      if (!i) continue;
      k.dome(look(KIND.GLOW, '#ffd08a', { a: 70 }), a[0], a[1] - 0.11, a[2], 0.05, 0.07, 6, 2);
      if (i % 2) k.glow(a[0], a[1] - 0.08, a[2], { size: 0.7, strength: 1.7 });
    }
  });
}

/** *A Nortada*: a cobalt and white kiosk, open at the counter, striped awnings, a hand-painted board, tables with parasols. */
export function* nortada(k, s) {
  const { w, d } = s;
  const [hw, hd] = [w / 2, d / 2];
  const floor = s.ground.max + 0.08;
  const side = s.tables.length ? Math.sign(s.tables.reduce((a, t) => a + t.x, 0)) || 1 : 1;
  const blue = paint(C.cobalt, 1);
  const top = floor + 2.72;
  const back = (w > 5 ? VENUES.nortada : VENUES.kiosk).points.door[0];         // the way in for who works here
  k.prism(L.limestone, rect(0, 0, w, d), -0.6, floor, { cap: L.pave });
  // Panels up to the counter, posts, lintel; the back and the far side are closed.
  const [xo, xc] = [side * hw, -side * hw];
  const ring = rect(0, 0, w - 0.24, d - 0.24);
  const open = (e) => -e.nz > 0.5 || e.nx * side > 0.5;
  const tiles = look(KIND.AZULEJO, '#eef1ef');
  for (let i = 0; i < 4; i++) {
    const e = edge(ring, i);
    const y1 = open(e) ? floor + 1.02 : top;
    k.wall(blue, e.p, e.q, floor, y1);
    k.wall(L.paintWhite, e.q, e.p, floor, y1);       // inside
    k.wall(blue, e.p, e.q, floor + 2.18, top);
    if (open(e)) k.wall(L.paintWhite, e.q, e.p, floor + 2.18, top);
    if (k.detail) {
      quiet(k, () => {
        const n = Math.max(2, Math.round(e.l / 1.2));
        for (let j = 0; j < n; j++) {
          const [a, b] = [(e.l * j) / n + 0.12, (e.l * (j + 1)) / n - 0.12];
          const p = (t) => [e.p[0] + e.dx * t + e.nx * 0.02, e.p[1] + e.dz * t + e.nz * 0.02];
          k.wall(tiles, p(a), p(b), floor + 0.16, floor + 0.88, [0, 0, b - a, 0.72]);
          if (!open(e)) k.wall(L.paintWhite, p(a), p(b), floor + 1.1, floor + 2.5);
        }
      });
    }
  }
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(L.paintWhite, x * (hw - 0.14), floor, z * (hd - 0.14), 0.16, top - floor, 0.16);
  k.flat(look(KIND.WOOD, '#e6e0d0'), [ring], top - 0.02, true);
  k.pushFrame(back, floor, hd - 0.12, Math.PI);
  door(k, 0, 0, 0.9, 2.05, { leaf: L.paintWhite, frame: blue, f: 0.1, out: 0.07 });
  quiet(k, () => {
    k.box(blue, 0, 0.12, -0.04, 0.7, 0.75, 0.03);
    k.box(L.iron, -0.33, 1.0, -0.06, 0.05, 0.16, 0.06);
  });
  k.popFrame();
  yield;
  // Counter tops.
  k.box(L.wood, 0, floor + 1.02, -hd + 0.02, w, 0.06, 0.56, { base: L.wood });
  k.box(L.wood, xo - side * 0.02, floor + 1.02, 0, 0.56, 0.06, d - 0.4, { base: L.wood });
  if (k.detail) {
    quiet(k, () => {
      // Shelves with bottles, the coffee machine, a fridge, fruit.
      for (const y of [1.25, 1.62, 1.98]) {
        k.box(L.wood, xc + side * 1.9, floor + y, hd - 0.3, 3.2, 0.03, 0.24, { base: L.wood });
        for (let i = 0; i < 14; i++) {
          const h = 0.18 + 0.1 * ((i * 7 + y * 100) % 3) / 2;
          k.tube(paint(['#2f6b4a', '#b0792c', '#e8e4d8', '#8c2f28', '#365a7a'][(i * 3 + Math.round(y * 9)) % 5]), xc + side * 1.9 - 1.45 + i * 0.22, floor + y + 0.03, hd - 0.3, 0.035, 0.02, h, 5);
        }
      }
      k.box(paint('#c9cdd0'), xc + side * 1.3, floor + 1.08, -hd + 0.12, 0.72, 0.42, 0.42);
      k.box(paint('#a5342b'), xc + side * 1.3, floor + 1.5, -hd + 0.12, 0.76, 0.06, 0.46);
      for (let i = 0; i < 6; i++) k.dome(paint('#e39a2d'), 0.6 * side + (i % 3) * 0.13, floor + 1.1 + (i > 2 ? 0.09 : 0), -hd + 0.05 + (i > 2 ? 0.06 : 0), 0.065, 0.08, 6, 2);
      k.box(paint('#e9eef0'), xc + side * 0.55, floor, hd - 0.6, 0.7, 1.9, 0.62);
      k.box(L.lamp, 0, top - 0.1, 0, 2.6, 0.05, 0.16, { base: L.lamp });
    });
    k.glow(0, top - 0.35, -0.4, { size: 3.6, strength: 1.5 });
    yield;
  }
  s.light(0, floor + 2.1, -0.2, { intensity: 26, distance: 13 });
  yield;
  // Awnings over both counters.
  const awning = cloth(C.cobalt, 24, 40);
  const flap = (p, q, nx, nz, l) => {
    const [a, b] = [[p[0] + nx * 1.5, p[1] + nz * 1.5], [q[0] + nx * 1.5, q[1] + nz * 1.5]];
    const [y1, y0] = [floor + 2.62, floor + 2.16];
    k.sheet(awning, [[a[0], y0, a[1]], [b[0], y0, b[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], [[0, 0], [l, 0], [l, 1.5], [0, 1.5]]);
    quiet(k, () => {
      k.sheet(awning, [[a[0], y0 - 0.22, a[1]], [b[0], y0 - 0.22, b[1]], [b[0], y0, b[1]], [a[0], y0, a[1]]], [[0, 0], [l, 0], [l, 0.2], [0, 0.2]]);
      for (const [u, v] of [[p, a], [q, b]]) k.rod(L.zinc, [u[0], floor + 1.9, u[1]], [v[0], y0, v[1]], 0.03);
    });
  };
  flap([hw, -hd], [-hw, -hd], 0, -1, w);
  if (side > 0) flap([hw, hd], [hw, -hd], 1, 0, d);
  else flap([-hw, -hd], [-hw, hd], -1, 0, d);
  // Roof: a low bell-cast pyramid in white sheet with cobalt edges and a finial that points into the north wind.
  const eave = rect(0, 0, w + 0.5, d + 0.5);
  const mid = rect(0, 0, w * 0.62, d * 0.62);
  const tip = rect(0, 0, 1.0, 0.7);
  k.prism(blue, eave, top, top + 0.16, { cap: null, base: L.paintWhite });
  k.prism(paint('#eef0ec', 2), eave, top + 0.16, top + 0.58, { top: mid, cap: null });
  k.prism(paint('#eef0ec', 2), mid, top + 0.58, top + 1.3, { top: tip, cap: null });
  k.prism(blue, tip, top + 1.3, top + 1.62, { cap: blue });
  k.tube(blue, 0, top + 1.62, 0, 0.3, 0.02, 0.5, 6);
  if (k.detail) {
    quiet(k, () => {
      k.rod(L.iron, [0, top + 2, 0], [0, top + 2.9, 0], 0.035);
      k.pushFrame(0, top + 2.62, 0, -k.frame.heading);
      k.rod(L.iron, [0, 0, 0.5], [0, 0, -0.45], 0.03);
      k.sheet(paint('#c4683f'), [[0, -0.02, 0.5], [0, -0.14, 0.16], [0, 0.14, 0.16]]);
      k.sheet(paint('#c4683f'), [[0, -0.09, -0.35], [0, 0.0, -0.62], [0, 0.09, -0.35]]);
      k.popFrame();
    });
  }
  k.board(SIGNS.nortada, 0, top + 0.62, -hd - 0.2, 3.7, 0.925, { light: 60, back: blue });
  yield;
  if (k.detail) {
    // Stools at the counter, the menu, plants, empties behind.
    for (const x of [-1.6, -0.7, 0.9, 1.9]) {
      const z = -hd - 0.62;
      const y = s.ground.at(x, z);
      quiet(k, () => {
        k.tube(L.iron, x, y, z, 0.16, 0.03, 0.05, 7);
        k.tube(L.iron, x, y, z, 0.025, 0.025, 0.72, 5, { cap: null });
        k.tube(L.wood, x, y + 0.72, z, 0.17, 0.17, 0.05, 9);
      });
    }
    yield;
    const by = back < 0 ? 1 : -side;                 // behind the kiosk: what stands there leaves the door free
    k.board(SIGNS.menu, back + by * 1.15, floor + 1.58, hd + 0.02, 0.62, 0.86, { turn: Math.PI });
    const ax = side * (hw + 1.4);
    const az = -hd - 1.6;
    k.pushFrame(ax, s.ground.at(ax, az), az, side * 0.5);
    k.board(SIGNS.menu, 0, 0.52, -0.1, 0.6, 0.84, { back: L.wood });
    k.popFrame();
    const cx = back + by * 1.75;
    for (let i = 0; i < 3; i++) crate(k, cx, s.ground.at(cx, hd + 0.4) + i * 0.3, hd + 0.3, 0.42, 0.3, 0.34, { turn: 0.07 * Math.sin(i * 5), l: paint(['#b3352b', '#2c5a46', '#d8a62e'][i]) });
  }
  yield;
  // The terrace: tables stand where the data has them.
  if (s.furnish !== false) s.tables.forEach((t, i) => {
    k.pushFrame(t.x, t.y, t.z, 0);
    table(k, { parasol: i !== s.tables.length - 1 || i < 2, color: i % 2 ? '#2e9aa6' : C.cobalt, turn: i * 0.7 });
    k.popFrame();
  });
  yield;
  if (k.detail && s.tables.length > 3) {
    const xs = s.tables.map((t) => t.x * side);
    const zs = s.tables.map((t) => t.z);
    const [x1, z0, z1] = [side * (Math.max(...xs) + 1.7), Math.min(...zs) - 1.7, Math.max(...zs) + 1.7];
    const poles = [[x1, z0], [x1, z1]].map(([x, z]) => {
      const y = s.ground.at(x, z);
      k.tube(L.paintWhite, x, y, z, 0.045, 0.035, 3.3, 6);
      return [x, y + 3.25, z];
    });
    bulbs(k, [xo, top + 0.1, -hd], poles[0], 9, 0.45);
    yield;
    bulbs(k, [xo, top + 0.1, hd], poles[1], 9, 0.45);
    yield;
    bulbs(k, poles[0], poles[1], 7, 0.35);
    yield;
    for (const [x, z] of [[x1, z0], [x1, (z0 + z1) / 2], [x1, z1], [side * (hw + 3.4), z0 - 0.2], [side * (hw + 3.4), z1 + 0.2]]) {
      const [px, pz] = [x + side * 0.05, z + 0.45];
      pot(k, px, s.ground.at(px, pz), pz, { r: 0.26, h: 0.42 });
    }
  }
}

/** The Maré store: a small whitewashed shed on the quay with a loft, nets drying on the wall, crates, floats, a boat on a trailer. */
export function* mareStore(k, s) {
  const { w, d, H } = s;
  const [hw, hd] = [w / 2, d / 2];
  const g = s.ground.max;
  const white = look(KIND.PLAIN, '#f6f3ea', { seed: 11 });
  const band = look(KIND.PLAIN, '#3b74ab', { seed: 12 });
  const green = look(KIND.WOOD, '#2d6a5c', { seed: 3 });
  const ring = rect(0, 0, w, d);
  k.prism(white, ring, -0.6, H, { cap: null });
  quiet(k, () => k.prism(band, rect(0, 0, w + 0.04, d + 0.04), -0.6, g + 0.8, { cap: band }));
  k.gable(L.tile, 0, H, 0, w, d, 1.75, { over: 0.35, wall: white });
  if (k.detail) quiet(k, () => {
    k.rod(L.tile, [0, H + 1.78, -hd - 0.35], [0, H + 1.78, hd + 0.35], 0.24);
    k.box(white, hw * 0.45, H + 0.9, hd * 0.5, 0.6, 1.6, 0.6, { cap: L.trim });
  });
  yield;
  k.pushFrame(0, g, -hd, 0);
  // Double doors, one leaf ajar, and the loft hatch with its hoist.
  door(k, 0, 0, 2.3, 2.5, { leaf: green, frame: L.paintWhite, f: 0.14, out: 0.06 });
  quiet(k, () => {
    k.box(L.paintWhite, 0, 0, -0.03, 0.06, 2.5, 0.05);
    for (const x of [-0.57, 0.57]) for (const y of [0.5, 1.9]) k.box(L.iron, x, y, -0.04, 0.9, 0.06, 0.03);
    door(k, 0, H - g - 1.0, 1.25, 1.35, { leaf: look(KIND.GLASS, C.glass, { a: 55 }), frame: L.paintWhite, f: 0.12, out: 0.06 });
    k.box(L.paintWhite, 0, H - g - 1.0, -0.04, 0.05, 1.35, 0.05);
    k.box(L.paintWhite, 0, H - g - 0.4, -0.04, 1.2, 0.05, 0.05);
    for (const x of [-1.05, 1.05]) k.box(green, x, H - g - 1.05, -0.04, 0.62, 1.45, 0.05);
    k.box(L.wood, 0, H - g - 1.2, -0.12, 1.5, 0.06, 0.24, { base: L.wood });
    for (const x of [-0.45, 0, 0.45]) k.dome(look(KIND.LEAVES, x ? '#b0432f' : '#5b7a35'), x, H - g - 1.12, -0.13, 0.16, 0.2, 6, 2);
    k.rod(L.wood, [0, H - g + 0.95, 0.3], [0, H - g + 0.95, -1.1], 0.14);
    k.tube(L.iron, 0, H - g + 0.66, -0.98, 0.1, 0.1, 0.2, 7);
    k.rod(look(KIND.PLAIN, '#cbb98c'), [0.5, 3.6, -0.98], [0, H - g + 0.66, -0.98], 0.03);
    k.rod(L.iron, [0.4, 3.6, -0.98], [0.62, 3.5, -0.98], 0.05);
  });
  k.board(SIGNS.mare, 0, 3.05, -0.09, 3.7, 0.69, { light: 40, back: L.wood });
  lantern(k, -1.75, 2.0, -0.38);
  k.popFrame();
  s.light(-1.75, g + 2.4, -hd - 2.0, { intensity: 14, distance: 10 });
  yield;
  if (!k.detail) return;
  // Windows on the long sides.
  for (const x of [-1, 1]) {
    for (const z of [-3.4, 0.6, 3.6]) {
      k.pushFrame(x * hw, g + 1.05, z, x * Math.PI / 2);
      door(k, 0, 0, 0.95, 1.15, { leaf: look(KIND.GLASS, C.glass, { a: 30 }), frame: L.paintWhite, f: 0.12 });
      quiet(k, () => { for (const y of [-0.76, 0.76]) k.box(green, y, -0.03, -0.04, 0.46, 1.2, 0.05); });
      k.popFrame();
    }
  }
  yield;
  // Nets drying on the left wall, hung from pegs, with cork floats along the top.
  quiet(k, () => {
    for (const [x, z0, z1, drop] of [[-1, -4.6, -1.1, 0.5], [-1, 1.6, 4.4, 0.8], [1, -5.4, -4.1, 0.6], [1, -2.6, -0.2, 0.7]]) {
      const n = 6;
      for (let i = 0; i < n; i++) {
        const f = (j) => [x * (hw + 0.1 + 0.05 * Math.sin(j * 2.1)), z0 + ((z1 - z0) * j) / n];
        const sag = (j) => g + 2.75 - 0.32 * Math.sin((j / n) * Math.PI * 2) ** 2;
        const foot = (j) => g + drop - 0.25 * Math.sin(j * 1.7);
        const [a, b] = [f(i), f(i + 1)];
        k.sheet(net, [[a[0], foot(i), a[1]], [b[0], foot(i + 1), b[1]], [b[0], sag(i + 1), b[1]], [a[0], sag(i), a[1]]]);
        k.dome(paint(FLOATS[i % 3]), a[0], sag(i), a[1], 0.07, 0.09, 6, 2);
      }
    }
  });
  yield;
  // The front: crates, floats, lobster pots, a bench made of a plank and two boxes.
  const y = (x, z) => s.ground.at(x, z);
  for (const [x, z, n] of [[-2.55, -hd - 0.55, 4], [-2.5, -hd - 1.15, 2]]) for (let i = 0; i < n; i++) crate(k, x, y(x, z) + i * 0.27, z, 0.7, 0.26, 0.45, { turn: 0.06 * Math.sin(i * 3), l: paint(['#3b74ab', '#e6e2d6', '#3b74ab', '#c4683f'][i]) });
  crate(k, 2.0, y(2.1, -hd - 0.45), -hd - 0.45, 0.34, 0.4, 0.34, { open: false });
  crate(k, 2.9, y(2.9, -hd - 0.45), -hd - 0.45, 0.34, 0.4, 0.34, { open: false });
  k.box(L.wood, 2.45, y(2.45, -hd - 0.45) + 0.4, -hd - 0.45, 1.5, 0.05, 0.36, { base: L.wood });
  quiet(k, () => {
    for (let i = 0; i < 9; i++) buoy(k, hw * 0.72 + 0.3 * Math.floor(i / 5) + 0.03 * i, g + 2.75 - 0.27 * (i % 5), -hd - 0.18, i, 0.15);
    for (let i = 0; i < 3; i++) {                    // pots
      const [x, z] = [-hw - 0.75, 5.0 - i * 0.85];
      k.box(look(KIND.MESH, '#5a4a38', { b: 1 }), x, y(x, z), z, 0.6, 0.38, 0.75, { cap: look(KIND.MESH, '#5a4a38', { b: 1 }) });
      k.box(L.wood, x, y(x, z), z, 0.64, 0.05, 0.8);
    }
    for (let i = 0; i < 4; i++) k.tube(look(KIND.PLAIN, '#cfbf95', { seed: i }), -1.75, y(-1.75, -hd - 1.7) + i * 0.07, -hd - 1.7, 0.33 - 0.02 * i, 0.32 - 0.02 * i, 0.07, 10, { cap: L.dark });
  });
  yield;
  const [bx, bz, turn] = YARD.storeBoat;
  k.pushFrame(bx, y(bx, bz), bz, turn);
  trailer(k, '#c4483a');
  k.popFrame();
  const [ox, oz] = YARD.storeDrum;
  drum(k, ox, y(ox, oz), oz, '#3b74ab');
}

/** Bia's workshop: corrugated shed, roller door up, a car on the lift, tyres, drums and a container in the yard. */
export function* biaYard(k, s) {
  const { w, d, H } = s;
  const [hw, hd] = [w / 2, d / 2];
  const g = s.ground.max;
  const sheet = look(KIND.RIBBED, '#6f9a9c', { seed: 5, a: 150 });
  const yellow = paint('#f0b429');
  const inner = look(KIND.PLAIN, '#cfc9bb', { seed: 6 });
  const [ow, oh, depth] = [4.6, 4.0, 8.5];
  const ring = rect(0, 0, w, d);
  const rise = 1.9;
  // Walls; the front one has the opening.
  for (let i = 0; i < 4; i++) {
    const e = edge(ring, i);
    if (-e.nz > 0.5) continue;
    k.wall(L.concrete, e.p, e.q, -0.6, g + 0.7);
    k.wall(sheet, e.p, e.q, g + 0.7, H);
  }
  for (const [a, b] of [[hw, ow / 2], [-ow / 2, -hw]]) {
    k.wall(L.concrete, [a, -hd], [b, -hd], -0.6, g + 0.7);
    k.wall(sheet, [a, -hd], [b, -hd], g + 0.7, H, [a, g + 0.7, b, H]);
  }
  k.wall(L.concrete, [ow / 2, -hd], [-ow / 2, -hd], -0.6, g + 0.02);
  k.wall(sheet, [ow / 2, -hd], [-ow / 2, -hd], g + oh, H, [ow / 2, g + oh, -ow / 2, H]);
  k.gable(look(KIND.RIBBED, '#8a8f8d', { seed: 2, a: 190 }), 0, H, 0, w, d, rise, { over: 0.4, wall: sheet });
  yield;
  // Inside.
  quiet(k, () => {
    const [a, b] = [-hw + 0.3, hw - 0.3];
    const [z0, z1] = [-hd + 0.12, -hd + depth];
    k.flat(look(KIND.PLAIN, '#6f6b64', { seed: 3 }), [rect(0, (z0 + z1) / 2, b - a, z1 - z0)], g + 0.03);
    k.wall(inner, [b, z1], [a, z1], g, H);
    k.wall(inner, [a, z0], [a, z1], g, H, null);
    k.face(inner, [[a, g, z1], [a, g, z0], [a, H, z0], [a, H, z1]]);
    k.face(inner, [[b, g, z0], [b, g, z1], [b, H, z1], [b, H, z0]]);
    k.flat(look(KIND.RIBBED, '#6d7370'), [rect(0, (z0 + z1) / 2, b - a, z1 - z0)], H - 0.05, true);
    // Inside of the front wall is never seen from the yard; jambs and door drum are.
    for (const x of [-1, 1]) k.box(yellow, x * (ow / 2 + 0.06), g, -hd - 0.02, 0.18, oh, 0.3);
    k.box(yellow, 0, g + oh - 0.05, -hd - 0.02, ow + 0.3, 0.2, 0.3, { base: yellow });
    k.box(L.zinc, 0, g + oh - 0.75, -hd + 0.4, ow, 0.72, 0.5, { base: L.zinc });
  });
  if (k.detail) {
    // Two-post lift with a hatchback.
    const lz = -hd + 4.4;
    for (const x of [-1, 1]) {
      k.box(paint('#a5342b'), x * 1.45, g, lz, 0.28, 3.3, 0.34);
      k.box(paint('#a5342b'), x * 1.45, g, lz, 0.6, 0.06, 0.9);
      for (const z of [-0.8, 0.8]) k.rod(paint('#a5342b'), [x * 1.45, g + 1.78, lz], [x * 0.55, g + 1.8, lz + z], 0.12);
    }
    k.pushFrame(0, g + 1.62, lz, 0.0);
    shell(k, '#e8b32f');
    k.popFrame();
    yield;
    quiet(k, () => {
      // Bench and tool board along the back wall, shelves, a compressor.
      const z = -hd + depth - 0.4;
      k.box(L.wood, -2.3, g + 0.86, z, 4.4, 0.07, 0.7, { base: L.wood });
      for (const x of [-4.3, -0.3]) k.box(L.iron, x, g, z, 0.1, 0.86, 0.6);
      k.box(paint('#b3352b'), -3.4, g + 0.05, z, 0.8, 0.8, 0.5);
      k.box(paint('#2f3a42'), -2.3, g + 1.2, z + 0.34, 4.2, 1.3, 0.05);
      for (let i = 0; i < 12; i++) k.box(L.zinc, -4.1 + i * 0.33, g + 1.4 + 0.2 * (i % 3), z + 0.3, 0.05, 0.42, 0.03);
      k.box(paint('#2e9aa6'), 1.7, g, z, 1.4, 1.7, 0.6);
      for (const y of [0.5, 0.95, 1.4]) for (let i = 0; i < 3; i++) k.box(paint(['#f0b429', '#e6e2d6', '#c4683f'][i]), 1.25 + i * 0.42, g + y, z - 0.32, 0.3, 0.26, 0.06);
      tyres(k, 3.4, g, z - 0.4, 4);
      tyres(k, 4.3, g, z - 0.4, 3);
      for (const x of [-2.6, 2.6]) k.box(look(KIND.GLOW, '#f3f3e2', { a: 90 }), x, H - 0.5, lz, 0.16, 0.08, 4.2, { base: look(KIND.GLOW, '#f3f3e2', { a: 90 }) });
    });
    k.glow(0, H - 0.9, lz, { color: [1, 0.95, 0.8], size: 5, strength: 0.7 });
  }
  s.light(0, g + 4, -hd - 2.6, { intensity: 40, distance: 18 });
  yield;
  k.board(SIGNS.bia, 0, H - 0.55 + rise * 0.18, -hd - 0.08, 5.6, 1.05, { light: 55, back: L.iron });
  k.pushFrame(-4.4, g, -hd, 0);
  door(k, 0, 0, 0.95, 2.1, { leaf: paint('#2f3a42'), frame: yellow, f: 0.08 });
  lantern(k, 0, 2.35, -0.38);
  k.popFrame();
  k.pushFrame(4.4, g + 1.1, -hd, 0);
  door(k, 0, 0, 1.6, 1.0, { leaf: look(KIND.GLASS, C.glass, { a: 40 }), frame: L.zinc, f: 0.07 });
  k.popFrame();
  if (!k.detail) return;
  yield;
  // The yard.
  const y = (x, z) => s.ground.at(x, z);
  quiet(k, () => {
    // A chain across the door keeps customers out of the pit.
    for (const x of [-1, 1]) k.box(yellow, x * (ow / 2 - 0.12), y(0, -hd - 0.5), -hd - 0.45, 0.1, 0.95, 0.1);
    for (let i = 0; i < 8; i++) {
      const p = (t) => [-ow / 2 + 0.12 + (ow - 0.24) * t, y(0, -hd - 0.5) + 0.88 - 0.9 * t * (1 - t), -hd - 0.45];
      k.rod(i % 2 ? yellow : L.iron, p(i / 8), p((i + 1) / 8), 0.045);
    }
  });
  for (const [x, z, n] of [[-7.6, -7.2, 6], [-8.35, -6.9, 4], [-7.7, -6.3, 5], [-8.4, -6.0, 3], [7.0, -10.2, 2]]) tyres(k, x, y(x, z), z, n);
  for (const [x, z, c] of [[-7.4, -4.6, '#3b74ab'], [-8.1, -4.3, '#3b74ab'], [-7.5, -3.8, '#a5342b']]) drum(k, x, y(x, z), z, c);
  yield;
  const { box, covered, wreck } = YARD;
  k.pushFrame(box[0], y(...box), box[1], 0);
  k.box(look(KIND.RIBBED, '#b4512f', { seed: 8, a: 200 }), 0, 0.12, 0, 2.44, 2.5, 6.06);
  quiet(k, () => {
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(paint('#8a3b22'), a * 1.17, 0, b * 2.98, 0.14, 2.66, 0.14);
    for (const x of [-0.75, -0.35, 0.35, 0.75]) k.rod(L.zinc, [x, 0.2, -3.08], [x, 2.5, -3.08], 0.05);
  });
  k.popFrame();
  k.pushFrame(covered[0], y(covered[0], covered[1]), covered[1], covered[2]);
  shell(k, '#6e8f9a', { cover: true });
  k.popFrame();
  yield;
  k.pushFrame(wreck[0], y(wreck[0], wreck[1]) + 0.14, wreck[1], wreck[2]);
  shell(k, '#a35a3c', { wheels: false, wreck: true });
  quiet(k, () => { for (const [a, b] of [[-0.6, -1.2], [0.6, -1.2], [-0.6, 1.2], [0.6, 1.2]]) k.box(L.concrete, a, -0.2, b, 0.3, 0.5, 0.3); });
  k.popFrame();
  for (const [x, z] of [[-2.9, -13.2], [2.9, -13.2]]) cone(k, x, y(x, z), z);
}

/** Quintela's house: white planes over glass, a terrace, a long pool along the slope, balls and cones clipped to the millimetre. */
export function* quintela(k, s) {
  const { w, d } = s;
  const [hw, hd] = [w / 2, d / 2];
  const white = look(KIND.PLAIN, '#f7f6f2', { seed: 2 });
  const stone = look(KIND.ASHLAR, '#8f8a80', { seed: 9 });
  const pane = look(KIND.GLASS, '#8fa3a8', { a: 42 });
  const g = s.ground.max + 0.12;
  const [y1, y2] = [g + 2.95, g + 6.0];
  // Plinth of dark stone fills the slope.
  k.prism(stone, rect(0, 0, w, d), -1.2, g, { cap: L.pave });
  // Ground floor: glass set back under the upper storey, a stone wall through the house, a garage at the right.
  const back = 1.7;
  const low = rect(-1.6, back / 2, w - 3.4, d - back);
  for (let i = 0; i < 4; i++) storeys(k, edge(low, i), { foot: g, y0: g, n: 1, h: y1 - g, top: y1, pattern: -edge(low, i).nz > 0.5 ? 'curtain' : 'slot', bay: -edge(low, i).nz > 0.5 ? 2.4 : 3.4, margin: 0.05, wall: white, seed: i + 40 });
  k.box(stone, -3.2, g, 0.4, 0.6, y1 - g, d - 0.8);
  k.pushFrame(8.2, g, -hd + 0.6, 0);
  k.box(white, 0, 0, d / 2 - 0.65, 5.4, y1 - g, d - 1.3, { cap: null });
  door(k, 0, 0, 4.4, 2.4, { leaf: look(KIND.WOOD, '#4a3b30', { seed: 4 }), frame: L.iron, f: 0.06 });
  k.popFrame();
  yield;
  // Upper storey: one long white box, open to the sea, resting on the glass.
  const box = rect(-0.9, -0.1, w - 1.8, d - 0.2);
  k.prism(white, box, y1, y1 + 0.42, { cap: null, base: white });
  for (let i = 0; i < 4; i++) {
    const e = edge(box, i);
    if (-e.nz > 0.5) continue;
    storeys(k, e, { foot: y1 + 0.42, y0: y1 + 0.42, n: 1, h: y2 - y1 - 0.42, top: y2 + 0.5, pattern: 'slot', bay: e.l / 3, margin: 1.4, wall: white, seed: i + 50 });
  }
  const f = box[0][1];
  const [a, b] = [box[0][0], box[2][0]];
  quiet(k, () => {
    k.wall(pane, [b - 0.4, f + 1.5], [a + 0.4, f + 1.5], y1 + 0.42, y2, [0, 0, 19, 2.6]);
    k.face(white, [[a + 0.4, y1 + 0.42, f + 1.5], [a + 0.4, y1 + 0.42, f], [a + 0.4, y2, f], [a + 0.4, y2, f + 1.5]]);
    k.face(white, [[b - 0.4, y1 + 0.42, f], [b - 0.4, y1 + 0.42, f + 1.5], [b - 0.4, y2, f + 1.5], [b - 0.4, y2, f]]);
    k.face(look(KIND.WOOD, '#9a7450'), [[b, y2, f + 1.5], [a, y2, f + 1.5], [a, y2, f], [b, y2, f]].reverse());
    k.flat(L.pave, [rect((a + b) / 2, f + 0.75, b - a, 1.5)], y1 + 0.42);
    for (let x = a + 3.4; x < b - 1; x += 3.2) k.box(L.iron, x, y1 + 0.42, f + 1.47, 0.07, y2 - y1 - 0.42, 0.07);
    k.wall(look(KIND.GLASS, '#a9bfc2'), [b - 0.4, f + 0.06], [a + 0.4, f + 0.06], y1 + 0.42, y1 + 1.35);
  });
  for (const x of [a + 0.2, b - 0.2]) k.box(white, x, y1 + 0.42, f + 0.75, 0.4, y2 - y1 - 0.42, 1.5);
  k.wall(white, [b, f], [a, f], y2, y2 + 0.5);
  parapetRoof(k, [box], y2 + 0.2, 0.3, { wall: white, coping: L.paintWhite });
  k.box(white, 4, y2 + 0.2, 1.5, 5, 1.1, 4, { cap: L.gravel });
  yield;
  k.pushFrame(0, g, -hd + back, 0);
  door(k, 0, 0, 1.5, 2.6, { leaf: look(KIND.WOOD, '#5a4636', { seed: 2 }), frame: L.iron, f: 0.05 });
  k.popFrame();
  quiet(k, () => {
    for (let x = -8; x <= 5; x += 2.6) k.box(L.lamp, x, y1 - 0.03, -hd + 0.8, 0.22, 0.04, 0.22, { base: L.lamp });
    k.box(look(KIND.GLOW, '#ffd9a0', { a: 40 }), -0.9, y1 + 0.44, f + 0.1, w - 2.8, 0.03, 0.05);
  });
  k.glow(-1.5, y1 - 0.6, -hd + 0.5, { size: 5, strength: 0.7 });
  s.light(0, g + 2.6, -hd - 2.6, { intensity: 34, distance: 18 });
  if (!k.detail) return;
  yield;
  const y = (x, z) => s.ground.at(x, z);
  // Steps from the plinth to the garden, stepping stones to the gate.
  const foot = y(0, -hd - 0.8);
  const n = Math.max(1, Math.round((g - foot) / 0.17));
  for (let i = 0; i < n; i++) k.box(L.pave, 0, foot - 0.3, -hd - 0.3 * (n - i) + 0.15, 4.4, ((g - foot) * (i + 0.5)) / n + 0.3, 0.32);
  quiet(k, () => {
    for (let z = -hd - 3.2; z > -38.5; z -= 1.15) k.box(L.pave, 0.15, y(0.15, z) - 0.2, z, 2.4, 0.25, 0.8);
  });
  // Pool along the contour, its rim level: flush at the upper side, a low wall at the lower one.
  const { pool } = YARD;
  const rim = poolRim(y);
  const shore = rect(pool.x, pool.z, pool.w + 1.6, pool.d + 1.6);
  const water = rect(pool.x, pool.z, pool.w, pool.d);
  const hole = water.slice().reverse();
  k.flat(L.pave, [shore, hole], rim);
  k.prism(stone, shore, rim - 1.4, rim, { cap: null });
  for (let i = 0; i < 4; i++) { const e = edge(water, i); k.wall(look(KIND.AZULEJO, '#cfe3e4'), e.q, e.p, rim - 0.5, rim); }
  k.flat(look(KIND.POOL, '#2ea3ae'), [water], rim - 0.12);
  k.glow(pool.x, rim, pool.z, { color: [0.2, 0.85, 0.9], size: 6, strength: 0.35 });
  yield;
  // Loungers, clipped plants in pots and in rows along the path.
  for (let i = 0; i < 3; i++) {
    const [x, z] = [pool.x - 3 + i * 3, pool.z + pool.d / 2 + 1.7];
    k.pushFrame(x, y(x, z), z, 0);
    k.box(L.paintWhite, 0, 0.24, 0, 0.68, 0.1, 1.3, { base: L.paintWhite });
    k.face(L.paintWhite, [[0.34, 0.34, 0.65], [-0.34, 0.34, 0.65], [-0.34, 0.85, 1.2], [0.34, 0.85, 1.2]]);
    k.face(L.paintWhite, [[-0.34, 0.33, 0.66], [0.34, 0.33, 0.66], [0.34, 0.84, 1.21], [-0.34, 0.84, 1.21]]);
    for (const [u, v] of [[-0.3, -0.6], [0.3, -0.6], [-0.3, 0.6], [0.3, 0.6]]) k.box(L.iron, u, -0.1, v, 0.05, 0.35, 0.05);
    k.popFrame();
  }
  for (let i = 0; i < 6; i++) {
    for (const x of [-1, 1]) {
      const z = -hd - 5.5 - i * 4.6;
      const px = x * 2.6 + 0.15;
      if (i % 2) k.tube(L.leaves, px, y(px, z) - 0.1, z, 0.5, 0.03, 2.7, 8);
      else {
        k.tube(L.leaves, px, y(px, z) - 0.1, z, 0.3, 0.62, 0.55, 9, { cap: null });
        k.dome(L.leaves, px, y(px, z) + 0.45, z, 0.62, 0.6, 9, 3);
      }
    }
  }
  yield;
  for (let i = 0; i < 9; i++) {                      // cypresses before the side walls
    for (const x of [-18.6, 18.6]) {
      const z = 5 - i * 4.8;
      k.tube(look(KIND.LEAVES, '#36542f'), x, y(x, z) - 0.1, z, 0.42, 0.5, 1.2, 7, { cap: null });
      k.tube(look(KIND.LEAVES, '#36542f'), x, y(x, z) + 1.1, z, 0.5, 0.04, 3.4, 7);
    }
  }
  yield;
  // Gate: two pillars at the ends of the wall, a steel leaf slid open behind it, lamps.
  for (const [i, [x, z]] of YARD.gate.entries()) {
    const p = y(x, z);
    k.box(stone, x, p - 0.4, z, 0.7, 3.3, 0.7, { cap: L.trim });
    quiet(k, () => k.box(L.lamp, x, p + 2.9, -40, 0.26, 0.26, 0.26));
    k.glow(x, p + 3.05, -40, { size: 1.6, strength: 2.6 });
    if (i) quiet(k, () => k.box(L.zinc, x, p + 1.2, -40.37, 0.18, 0.3, 0.06));
  }
  const [lx, lz] = YARD.leaf;
  k.box(paint('#2b3035', 3), lx, y(lx, lz) + 0.08, lz, 5.2, 2.2, 0.08);
}

/** Two parallel boards of a canopy tent, posts, stripes; a car drives through. */
export function* sprayTent(k, s) {
  const { w, d } = s;
  const [hw, hd] = [w / 2, d / 2];
  const top = s.ground.max + 3.0;
  const red = '#d2503f';
  const roof = cloth(red, 50, 50);
  const y = (x, z) => s.ground.at(x, z);
  const rise = 1.35;
  for (const x of [-1, 1]) {
    k.sheet(roof, [[x * (hw + 0.25), top - 0.12, x * (hd + 0.25)], [x * (hw + 0.25), top - 0.12, -x * (hd + 0.25)], [0, top + rise, -x * (hd + 0.25)], [0, top + rise, x * (hd + 0.25)]], [[0, 0], [d + 0.5, 0], [d + 0.5, 3], [0, 3]]);
    for (const z of [-hd + 0.12, 0, hd - 0.12]) k.rod(L.zinc, [x * (hw - 0.1), y(x * hw, z) - 0.3, z], [x * (hw - 0.1), top, z], 0.09);
    // Side curtains, rolled up at the foot.
    const n = 4;
    for (let i = 0; i < n; i++) {
      const [a, b] = [-hd + 0.12 + ((d - 0.24) * i) / n, -hd + 0.12 + ((d - 0.24) * (i + 1)) / n];
      k.sheet(cloth('#e9e4d6', 60, 30), [[x * (hw - 0.02), y(x * hw, a) + 0.25, a], [x * (hw - 0.02), y(x * hw, b) + 0.25, b], [x * (hw - 0.02), top - 0.1, b], [x * (hw - 0.02), top - 0.1, a]], [[a, 0], [b, 0], [b, 2.6], [a, 2.6]]);
    }
    k.sheet(roof, [[-hw, top - 0.05, x * (hd + 0.24)], [hw, top - 0.05, x * (hd + 0.24)], [0, top + rise, x * (hd + 0.24)]], [[-hw, 0], [hw, 0], [0, 1.4]]);
  }
  if (k.detail) quiet(k, () => {                     // scalloped edge over both ways in
    for (const z of [-hd - 0.25, hd + 0.25]) {
      for (let i = 0; i < 12; i++) {
        const [a, b] = [-hw + (w * i) / 12, -hw + (w * (i + 1)) / 12];
        const l = look(KIND.PLAIN, i % 2 ? red : '#efe9da');
        k.sheet(l, [[a, top - 0.05, z], [a + 0.08, top - 0.3, z], [(a + b) / 2, top - 0.38, z], [b - 0.08, top - 0.3, z], [b, top - 0.05, z]]);
      }
    }
    k.rod(L.zinc, [0, top + rise - 0.06, -hd], [0, top + rise - 0.06, hd], 0.08);
    for (const z of [-hd + 0.12, 0, hd - 0.12]) k.rod(L.zinc, [-hw, top - 0.05, z], [hw, top - 0.05, z], 0.07);
    for (const x of [-1.6, 1.6]) k.box(look(KIND.GLOW, '#fff2da', { a: 95 }), x, top - 0.14, 0, 0.12, 0.08, 5, { base: look(KIND.GLOW, '#fff2da', { a: 95 }) });
  });
  k.board(SIGNS.spray, 0, top + 0.36, -hd - 0.34, 3.5, 0.75, { light: 70, back: L.wood });
  k.glow(0, top - 0.5, 0, { color: [1, 0.9, 0.72], size: 5, strength: 0.9 });
  s.light(0, top - 0.7, 0, { intensity: 42, distance: 15 });
  yield;
  if (!k.detail) return;
  // Splashes of every colour that ever left here.
  const inks = ['#2e9aa6', '#e8b32f', '#d2503f', '#1f4e8c', '#e6e2d6', '#4c7a45'];
  quiet(k, () => {
    for (let i = 0; i < 16; i++) {
      const [x, z] = [((i * 37) % 23) / 23 * 4.4 - 2.2, ((i * 53) % 29) / 29 * 7 - 3.5];
      const r = 0.12 + ((i * 7) % 5) * 0.07;
      k.pushFrame(x, 0, z, i);
      k.face(paint(inks[i % 6]), [[-r, -r * 0.7], [-r * 0.8, r * 0.5], [0, r], [r, r * 0.6], [r * 1.2, -r * 0.4], [0.1, -r]].map(([a, b]) => {
        const q = k.point(a, 0, b);
        return [a, s.world(q[0], q[2]) + 0.03, b];
      }));
      k.popFrame();
    }
  });
  yield;
  // Trestle with tins, compressor with a hose, masking paper, cones, a board by the road.
  const [tx, tz] = [-hw - 1.0, -2.2];
  k.pushFrame(tx, y(tx, tz), tz, 0);
  k.box(L.wood, 0, 0.8, 0, 0.8, 0.05, 2.4, { base: L.wood });
  quiet(k, () => {
    for (const z of [-0.9, 0.9]) for (const x of [-0.3, 0.3]) k.rod(L.wood, [x, -0.1, z], [x * 0.5, 0.8, z], 0.06);
    for (let i = 0; i < 9; i++) {
      const [x, z] = [-0.2 + 0.2 * (i % 3), -1 + 0.24 * i];
      k.tube(L.zinc, x, 0.85, z, 0.09, 0.09, 0.2, 8, { cap: paint(inks[i % 6]) });
      k.tube(paint(inks[i % 6]), x, 0.93, z, 0.093, 0.093, 0.07, 8, { cap: null });
    }
  });
  k.popFrame();
  const [cx, cz] = [hw + 0.8, 1.6];
  k.pushFrame(cx, y(cx, cz), cz, 0.2);
  k.pushFrame(0, 0.55, 0, 0);
  k.rod(paint('#3b74ab'), [0, 0, -0.7], [0, 0, 0.7], 0.46);
  k.popFrame();
  k.box(paint('#2a2d30'), 0, 0.78, 0.1, 0.4, 0.4, 0.5);
  for (const x of [-1, 1]) { k.pushFrame(x * 0.32, 0.2, 0.5, 0); wheel(k, 0.2, 0.09); k.popFrame(); }
  k.popFrame();
  for (const x of [-hw + 0.1, hw - 0.1]) for (const z of [-hd - 1.4, -hd - 3]) cone(k, x, y(x, z), z);
  const [bx, bz] = [hw + 1.9, -hd - 2.6];
  k.pushFrame(bx, y(bx, bz), bz, -0.35);
  for (const x of [-1.1, 1.1]) k.box(L.wood, x, -0.4, 0.06, 0.1, 2.6, 0.1);
  k.board(SIGNS.spray, 0, 1.7, -0.02, 2.6, 0.557, { light: 45, back: L.wood });
  k.popFrame();
}

/** The site cabin: a grey steel cabin among sand, blocks and pipes, behind a printed hoarding on the yard's own fence. */
export function* siteCabin(k, s) {
  const { w, d } = s;
  const [hw, hd] = [w / 2, d / 2];
  const g = s.ground.max + 0.18;
  const steel = look(KIND.RIBBED, '#d8d9d3', { seed: 4, a: 60 });
  const orange = paint('#d9772b');
  const top = g + 2.6;
  for (const x of [-hw + 0.6, 0, hw - 0.6]) for (const z of [-hd + 0.4, hd - 0.4]) k.box(L.concrete, x, s.ground.at(x, z) - 0.3, z, 0.5, g - s.ground.at(x, z) + 0.3, 0.4);
  k.prism(steel, rect(0, 0, w - 0.06, d - 0.06), g, top, { cap: null, base: L.iron });
  k.prism(orange, rect(0, 0, w, d), top - 0.18, top + 0.04, { cap: L.zinc });
  k.prism(L.iron, rect(0, 0, w, d), g - 0.02, g + 0.14, { cap: null });
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(orange, x * (hw - 0.07), g, z * (hd - 0.07), 0.15, 2.6, 0.15);
  k.pushFrame(0, g, -hd + 0.03, 0);
  k.pushFrame(-2.2, 0, 0, 0);
  door(k, 0, 0.05, 0.9, 2.05, { leaf: paint('#4b5a63'), frame: L.iron, f: 0.06 });
  k.board(SIGNS.site, 1.35, 1.55, -0.03, 1.15, 0.383, {});
  k.popFrame();
  for (const x of [0.6, 2.7]) {
    k.pushFrame(x, 1.0, 0, 0);
    door(k, 0, 0, 1.3, 0.95, { leaf: look(KIND.GLASS, C.glass, { a: 46 }), frame: L.iron, f: 0.06 });
    quiet(k, () => { for (let i = -3; i <= 3; i++) k.rod(L.iron, [i * 0.18, -0.04, -0.1], [i * 0.18, 0.98, -0.1], 0.025); });
    k.popFrame();
  }
  k.popFrame();
  quiet(k, () => {
    const y = s.ground.at(-2.2, -hd - 0.5);
    for (let i = 0; i < 3; i++) k.box(L.wood, -2.2, y - 0.2, -hd - 0.95 + i * 0.3, 1.3, ((g - y) * (i + 1)) / 3 + 0.2, 0.3);
    k.box(L.paintWhite, 3.4, g + 1.7, hd + 0.2, 0.8, 0.55, 0.34);
  });
  lantern(k, -1.45, g + 2.1, -hd - 0.3);
  s.light(-1.5, g + 2.4, -hd - 1.9, { intensity: 16, distance: 11 });
  yield;
  // Hoarding on the inside of the front of the fence, left and right of the gate.
  const y = (x, z) => s.ground.at(x, z);
  for (const [x0, x1] of [[9.8, 2.6], [-2.6, -9.8]]) {
    const n = 3;
    for (let i = 0; i < n; i++) {
      const [a, b] = [x0 + ((x1 - x0) * i) / n, x0 + ((x1 - x0) * (i + 1)) / n];
      const z = -15.32;
      const m = (a + b) / 2;
      const low = Math.min(y(a, z), y(b, z));
      k.box(look(KIND.PAINT, '#dfe7e6'), m, low - 0.1, z, Math.abs(b - a) - 0.03, 2.45, 0.06);
      if (i === 1) {
        k.board(SIGNS.render, m, low + 1.35, z - 0.3, 2.3, 0.575, {});
        k.box(L.paintWhite, m, low + 1.0, z - 0.2, 2.36, 0.68, 0.18);
      }
      if (k.detail) quiet(k, () => { for (const x of [a, b]) k.rod(L.wood, [x, y(x, z + 1.1) - 0.1, z + 1.1], [x, low + 1.7, z + 0.05], 0.08); });
    }
  }
  if (!k.detail) return;
  yield;
  // Yard.
  const sand = look(KIND.GRAVEL, '#c9ad77');
  const { heap } = YARD;
  k.tube(sand, heap[0], y(...heap) - 0.4, heap[1], 2.2, 1.4, 1.35, 12, { cap: null });
  k.tube(sand, heap[0], y(...heap) + 0.95, heap[1], 1.4, 0.3, 0.5, 12);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4 - j; i++) {
    const [x, z] = [6.4 + (i + j / 2) * 0.72, -6.6];
    k.pushFrame(x, y(7, z) + 0.36 + j * 0.62, z, 0);
    pipe(k, 0.35, 2.6);
    k.popFrame();
  }
  for (let i = 0; i < 2; i++) {
    const [x, z] = YARD.bricks[i];
    k.box(L.wood, x, y(x, z) - 0.02, z, 1.1, 0.14, 1.1);
    k.box(look(KIND.ASHLAR, '#b5654a'), x, y(x, z) + 0.12, z, 1.0, i ? 0.6 : 1.0, 1.0);
  }
  yield;
  // Mixer, a portable toilet, a mast with floodlights.
  const [mx, mz] = YARD.mixer;
  k.pushFrame(mx, y(mx, mz), mz, 0.5);
  k.rod(orange, [-0.45, 0, 0], [0, 0.8, 0], 0.07);
  k.rod(orange, [0.45, 0, 0], [0, 0.8, 0], 0.07);
  k.rod(orange, [0, 0, 0.7], [0, 0.8, 0], 0.07);
  k.tube(orange, 0, 0.7, 0, 0.25, 0.44, 0.35, 9, { cap: null });
  k.tube(orange, 0, 1.05, 0, 0.44, 0.26, 0.4, 9, { cap: L.dark });
  k.popFrame();
  const [px, pz] = YARD.toilet;
  k.pushFrame(px, y(px, pz), pz, -Math.PI / 2);
  k.box(paint('#2e6f9a'), 0, 0, 0, 1.1, 2.15, 1.1, { cap: paint('#dfe5e6') });
  quiet(k, () => k.box(paint('#dfe5e6'), 0, 0.12, -0.56, 0.8, 1.9, 0.03));
  k.popFrame();
  const [lx, lz] = [9.2, -13.8];
  k.tube(L.zinc, lx, y(lx, lz) - 0.2, lz, 0.07, 0.05, 5.6, 6);
  for (const t of [-0.4, 0.4]) {
    quiet(k, () => k.box(look(KIND.GLOW, '#eef2ff', { a: 110 }), lx + t, y(lx, lz) + 5.2, lz + 0.1, 0.45, 0.3, 0.14));
    k.glow(lx + t, y(lx, lz) + 5.35, lz + 0.3, { color: [0.9, 0.95, 1], size: 1.8, strength: 4 });
  }
}

/** Concrete pipe lying along z through the present origin. */
function pipe(k, r, l) {
  const n = 9;
  const at = (i, q, z) => [q * Math.cos((i * 2 * Math.PI) / n), q * Math.sin((i * 2 * Math.PI) / n), z];
  for (let i = 0; i < n; i++) {
    k.face(L.concrete, [at(i, r, -l / 2), at(i + 1, r, -l / 2), at(i + 1, r, l / 2), at(i, r, l / 2)].reverse());
    k.face(L.dark, [at(i, r * 0.8, -l / 2), at(i + 1, r * 0.8, -l / 2), at(i + 1, r * 0.8, l / 2), at(i, r * 0.8, l / 2)]);
    for (const s of [-1, 1]) {
      const f = [at(i, r, s * l / 2), at(i + 1, r, s * l / 2), at(i + 1, r * 0.8, s * l / 2), at(i, r * 0.8, s * l / 2)];
      k.face(L.concrete, s > 0 ? f : f.reverse());
    }
  }
}

/** The garage at Monte Estoril: stone walls set in the slope, green doors, a roof terrace under a pergola. */
export function* garageMonte(k, s) {
  const { w, d } = s;
  const [hw, hd] = [w / 2, d / 2];
  const front = s.ground.at(0, -hd - 0.5);
  const top = Math.max(front + 3.3, s.ground.max + 1.5);
  const stone = look(KIND.RUBBLE, '#c2b190', { seed: 7 });
  const white = look(KIND.PLAIN, '#f3eee0', { seed: 8 });
  const ring = rect(0, 0, w, d);
  for (let i = 0; i < 4; i++) {
    const e = edge(ring, i);
    k.wall(-e.nz > 0.5 ? white : stone, e.p, e.q, -0.9, top + 0.75);
  }
  parapetRoof(k, [ring], top, 0.75, { wall: white, coping: L.trim, floor: look(KIND.PAVE, '#c98f6b'), t: 0.3 });
  k.pushFrame(0, front, -hd, 0);
  k.pushFrame(-0.7, 0, 0, 0);
  door(k, 0, 0, 3.4, 2.5, { leaf: look(KIND.WOOD, '#2c5a46', { seed: 3 }), frame: L.limestone, f: 0.26, out: 0.12 });
  quiet(k, () => {
    k.box(L.dark, 0, 0, -0.04, 0.04, 2.5, 0.03);
    for (const x of [-1.25, -0.45, 0.45, 1.25]) k.box(look(KIND.GLASS, C.glass, { a: 34 }), x, 1.75, -0.05, 0.6, 0.45, 0.03);
    k.box(L.iron, 0.25, 1.05, -0.07, 0.08, 0.3, 0.05);
  });
  k.popFrame();
  k.pushFrame(2.6, 0.0, 0, 0);
  door(k, 0, 0, 0.9, 2.1, { leaf: look(KIND.WOOD, '#2c5a46', { seed: 5 }), frame: L.limestone, f: 0.16 });
  k.popFrame();
  k.board(SIGNS.garage, -0.7, 3.02, -0.09, 1.9, 0.4275, { light: 50, back: L.wood });
  lantern(k, 1.65, 2.15, -0.38);
  k.popFrame();
  s.light(1.65, front + 2.5, -hd - 1.9, { intensity: 16, distance: 11 });
  yield;
  // Pergola with a bougainvillea that has won.
  const y = top + 0.02;
  for (const x of [-hw + 0.6, hw - 0.6]) for (const z of [-hd + 1.0, hd - 1.2]) k.box(L.paintWhite, x, y, z, 0.18, 2.35, 0.18);
  for (const x of [-hw + 0.6, hw - 0.6]) k.rod(L.wood, [x, y + 2.42, -hd + 0.6], [x, y + 2.42, hd - 0.8], 0.14);
  if (!k.detail) return;
  for (let z = -hd + 0.9; z < hd - 0.9; z += 0.75) k.rod(L.wood, [-hw + 0.2, y + 2.53, z], [hw - 0.2, y + 2.53, z], 0.09);
  yield;
  // One stem at the corner, a green mass over the beams with flowers on it, and a fall of both down the front.
  const pinks = ['#c23a7a', '#d14d8d', '#a82d68'].map((c) => look(KIND.LEAVES, c));
  const leaf = look(KIND.LEAVES, '#4d6d33');
  const [sx, sz] = [hw - 0.42, -hd - 0.16];
  let from = [hw + 0.12, front - 0.1, -hd - 0.1];
  for (const to of [[hw + 0.04, front + 1.3, -hd - 0.14], [hw - 0.1, top + 0.4, -hd - 0.1], [hw - 0.35, y + 2.4, -hd + 0.7]]) {
    k.rod(L.wood, from, to, 0.09);
    from = to;
  }
  const many = k.detail > 1 ? 1 : 0.45;
  const size = k.detail > 1 ? 0.17 : 0.26;
  const bloom = [pinks[0], pinks[1], pinks[0], pinks[2], pinks[1], leaf];
  for (let i = 0; i < 8; i++) {
    const [x, z] = [sx - 0.15 - (i % 3) * 0.85, -hd + 0.75 + Math.floor(i / 3) * 1.25 + (i % 3) * 0.2];
    clump(k, leaf, x, y + 2.66, z, 0.62, 0.36);
    quiet(k, () => sprigs(k, i % 4 === 3 ? [leaf, leaf, pinks[1]] : bloom, x, y + 2.67, z, 0.64, 0.42, Math.round(34 * many), size, i));
    yield;
  }
  for (let i = 0; i < 7; i++) {
    const [x, h, r] = [sx + 0.12 * Math.sin(i * 2.4), top + 0.8 - i * 0.26, 0.4 - i * 0.035];
    clump(k, leaf, x, h, sz + 0.04, r * 0.8, 0.8);
    quiet(k, () => sprigs(k, bloom, x, h, sz + 0.02, r * 0.88, 0.82, Math.round((30 - 2 * i) * many), size * 0.9, i * 1.3));
    yield;
  }
  yield;
  k.pushFrame(-1.2, y, 0.4, 0);
  table(k, { parasol: false, color: '#2c5a46' });
  k.popFrame();
  for (const [x, z] of [[-2.9, -5.1], [1.9, -5.0]]) pot(k, x, s.ground.at(x, z), z, { r: 0.27, h: 0.45 });
}

/** The boat shed: tarred stone foot, sky-blue boards, sliding doors half open on a hull in the dark. */
export function* boatShed(k, s) {
  const { w, d, H } = s;
  const [hw, hd] = [w / 2, d / 2];
  const g = s.ground.max;
  const boards = look(KIND.WOOD, '#8fb4cc', { seed: 9 });
  const white = L.paintWhite;
  const ring = rect(0, 0, w, d);
  const [x0, x1, oh] = [-3.2, 1.8, 3.9];             // the wide opening
  for (let i = 0; i < 4; i++) {
    const e = edge(ring, i);
    if (-e.nz <= 0.5) {
      k.wall(L.rubble, e.p, e.q, -0.8, g + 0.6);
      k.wall(boards, e.p, e.q, g + 0.6, H);
    } else {                                           // no plinth across the opening
      for (const [a, b] of [[hw, x1], [x0, -hw]]) k.wall(L.rubble, [a, -hd], [b, -hd], -0.8, g + 0.6);
      k.wall(L.concrete, [x1, -hd], [x0, -hd], -0.8, g + 0.09);
      k.wall(boards, [hw, -hd], [x1, -hd], g + 0.6, H);
      k.wall(boards, [x0, -hd], [-hw, -hd], g + 0.6, H);
      k.wall(boards, [x1, -hd], [x0, -hd], g + oh, H, [0, 0, x1 - x0, H - g - oh]);
    }
  }
  const rise = 2.3;
  k.gable(look(KIND.RIBBED, '#75858c', { seed: 6, a: 160 }), 0, H, 0, w, d, rise, { over: 0.45, wall: boards });
  yield;
  quiet(k, () => {
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(white, x * hw, g + 0.55, z * hd, 0.24, H - g - 0.5, 0.24);
    // Dark inside, a hull on chocks.
    const [a, b, z] = [-hw + 0.2, hw - 0.2, -hd + 7];
    const dim = look(KIND.PLAIN, '#6b6256', { seed: 3 });
    k.flat(L.concrete, [rect(0, -hd + 3.5, b - a, 7)], g + 0.64 - 0.55);
    k.wall(dim, [b, z], [a, z], g, H);
    k.face(dim, [[a, g, z], [a, g, -hd + 0.1], [a, H, -hd + 0.1], [a, H, z]]);
    k.face(dim, [[b, g, -hd + 0.1], [b, g, z], [b, H, z], [b, H, -hd + 0.1]]);
    k.flat(dim, [rect(0, -hd + 3.5, b - a, 7)], H - 0.05, true);
    // Sliding leaf: covers the right part of the opening, hangs from a rail.
    const [leaf, wide] = [0.92, 2.3];                // its right end leaves the wicket free
    k.box(L.iron, (x0 + x1) / 2 + 0.2, g + oh, -hd - 0.12, x1 - x0 + 0.5, 0.12, 0.1);
    k.box(look(KIND.WOOD, '#f0ece0', { seed: 4 }), leaf, g + 0.1, -hd - 0.12, wide, oh - 0.1, 0.1);
    for (const t of [-1, 1]) k.rod(boards, [leaf - 1.05, g + 0.3 + (t > 0 ? 0 : oh - 0.6), -hd - 0.19], [leaf + 1.05, g + 0.3 + (t > 0 ? oh - 0.6 : 0), -hd - 0.19], 0.12);
    k.box(white, x0 - 0.08, g, -hd - 0.03, 0.18, oh, 0.12);
  });
  k.pushFrame(-1.1, g + 0.72, -hd + 3.6, Math.PI);
  for (const z of [-1.4, 1.2]) k.box(L.wood, 0, -0.65, z, 1.5, 0.7, 0.24);
  dinghy(k, '#2e7f8a');
  k.popFrame();
  k.glow(-0.8, g + 3.4, -hd + 2.5, { size: 3, strength: 0.7 });
  s.light(-0.6, g + 3.2, -hd - 1.8, { intensity: 24, distance: 14 });
  k.board(SIGNS.boathouse, -0.7, g + oh + 0.62, -hd - 0.1, 3.6, 0.75, { light: 45, back: white });
  quiet(k, () => {
    // Round window and hoist beam in the gable.
    k.pushFrame(0, H + 0.95, -hd - 0.02, 0);
    const disc = (r, z) => Array.from({ length: 12 }, (_, i) => [Math.cos((i * Math.PI) / 6) * r, Math.sin((i * Math.PI) / 6) * r, z]).reverse();
    k.face(white, disc(0.56, -0.04));
    k.face(look(KIND.GLASS, C.glass, { a: 40 }), disc(0.42, -0.07));
    k.popFrame();
  });
  yield;
  if (!k.detail) return;
  k.pushFrame(3.05, Math.max(s.ground.at(3.05, -hd - 0.4), 0), -hd, 0);
  door(k, 0, 0, 0.86, 2.05, { leaf: look(KIND.WOOD, '#2d6a5c', { seed: 6 }), frame: white, f: 0.12 });
  lantern(k, 0, 2.55, -0.38);
  k.popFrame();
  for (const x of [-1, 1]) for (const z of [-3.5, 0.5, 4.3]) {
    k.pushFrame(x * hw, g + 1.7, z, x * Math.PI / 2);
    door(k, 0, 0, 1.3, 1.1, { leaf: look(KIND.GLASS, C.glass, { a: 26 }), frame: white, f: 0.12 });
    k.popFrame();
  }
  yield;
  const y = (x, z) => s.ground.at(x, z);
  const [bx, bz, turn] = YARD.shedBoat;
  k.pushFrame(bx, y(bx, bz), bz, turn);
  trailer(k, '#e3e0d4');
  k.popFrame();
  quiet(k, () => {
    for (let i = 0; i < 10; i++) buoy(k, hw + 0.2, g + 2.6 - 0.24 * (i % 5), -5.9 + 0.32 * Math.floor(i / 5), i, 0.16);
    // An old mast and oars along the wall, chain, an anchor painted white.
    k.rod(L.wood, [hw + 0.25, g + 0.5, -4.6], [hw + 0.3, g + 0.75, 5.2], 0.13);
    for (const z of [2.2, 2.7]) k.rod(L.wood, [hw + 0.12, g + 0.1, z], [hw + 0.12, g + 2.6, z + 0.3], 0.07);
    const [ax, az] = [hw + 1.0, -hd + 0.5];          // beside the shed, clear of both doors
    k.pushFrame(ax, y(ax, az) + 0.1, az, 0.6);
    k.rod(white, [0, 0, 0], [0, 1.5, 0.35], 0.12);
    k.rod(white, [-0.55, 0.35, 0], [0, 0, 0], 0.12);
    k.rod(white, [0.55, 0.35, 0], [0, 0, 0], 0.12);
    k.rod(white, [0, 1.25, -0.15], [0, 1.2, 0.8], 0.08);
    k.popFrame();
  });
  for (let i = 0; i < 3; i++) crate(k, -hw + 0.4, y(-hw, -hd - 0.6) + i * 0.27, -hd - 0.55, 0.7, 0.26, 0.45, { l: paint(['#e6e2d6', '#3b74ab', '#c4683f'][i]) });
}

/** Nigel's boat: a motor yacht that was somebody's pride forty years ago. Water line at y = 0, bow to −z, 12 m long. */
export function* nigelBoat(k) {
  const tired = look(KIND.PLAIN, '#e6e1d2', { seed: 21 });
  const blue = paint('#33527a', 4);
  const wood = look(KIND.WOOD, '#a27348', { seed: 3 });
  const st = [[-5.95, 0.04, 0.03, 1.95], [-4.9, 0.85, 0.4, 1.78], [-3.2, 1.5, 1.05, 1.58], [-1, 1.85, 1.5, 1.4], [2, 1.92, 1.66, 1.28], [5.4, 1.78, 1.6, 1.22]];
  hull(k, st, tired, { keel: -0.6, stripe: blue, deck: wood });
  yield;
  // Superstructure: long cabin, raked windscreen, flying bridge under a patched awning.
  const cabin = [[-1.35, -2.9], [-1.45, 2.4], [1.45, 2.4], [1.35, -2.9]];
  const top = [[-1.2, -1.8], [-1.32, 2.4], [1.32, 2.4], [1.2, -1.8]];
  k.prism(tired, cabin, 1.25, 2.0, { cap: null });
  k.prism(look(KIND.GLASS, '#50626a', { a: 40 }), cabin, 2.0, 2.65, { top, cap: null });
  k.prism(tired, rect(0, 0.2, 2.9, 4.8), 2.65, 2.8, { base: tired });
  quiet(k, () => {
    for (const s of [-1, 1]) for (const z of [-0.9, 0.3, 1.5]) k.rod(tired, [s * 1.4, 2.0, z], [s * 1.27, 2.65, z], 0.1);
    for (const x of [-0.45, 0.45]) k.rod(tired, [x, 2.0, -2.92], [x * 0.9, 2.65, -1.83], 0.09);
    for (const z of [-4.1, -3.4]) for (const s of [-1, 1]) k.box(look(KIND.GLASS, '#50626a', { a: 30 }), s * 0.62, 1.66, z + 0.1, 0.5, 0.08, 0.34);
  });
  k.prism(tired, rect(0, -0.6, 2.2, 1.7), 2.8, 3.45, { cap: null });
  k.face(look(KIND.GLASS, '#50626a'), [[1.05, 3.45, -1.45], [-1.05, 3.45, -1.45], [-0.95, 3.85, -1.2], [0.95, 3.85, -1.2]]);
  k.box(wood, 0, 3.05, 0.1, 1.6, 0.08, 0.5);
  yield;
  const patch = cloth('#4d7a68', 45);
  k.sheet(patch, [[1.35, 4.6, -1.1], [-1.35, 4.6, -1.1], [-1.35, 4.72, 2.1], [1.35, 4.72, 2.1]], [[0, 0], [2.7, 0], [2.7, 3.2], [0, 3.2]]);
  for (const s of [-1, 1]) for (const z of [-1.05, 2.05]) k.rod(L.zinc, [s * 1.3, 2.8, z], [s * 1.3, 4.66, z], 0.045);
  // Rails, mast, dinghy davits, everything a man collects who means to leave next week.
  railing(k, [[-1.75, 1.5], [-1.45, -3.3], [-0.75, -5.0], [0, -5.8], [0.75, -5.0], [1.45, -3.3], [1.75, 1.5]].map(([x, z]) => [x, z]), 1.5, 0.62, { l: '#c9ced0', pitch: 0.9 });
  quiet(k, () => {
    k.rod(L.paintWhite, [0, 2.8, 2.3], [0, 6.2, 2.5], 0.09);
    k.rod(L.paintWhite, [-0.8, 5.3, 2.44], [0.8, 5.3, 2.44], 0.05);
    k.box(paint('#d8dcdc'), 0, 4.75, 2.2, 0.8, 0.14, 0.3);
    for (const [z, s] of [[-2.2, -1], [0.4, -1], [2.8, -1], [-2.2, 1], [0.4, 1], [2.8, 1]]) k.tube(paint(z > 2 ? '#e8e4d6' : '#33527a'), s * 2.02, 0.35, z, 0.13, 0.13, 0.6, 7, { base: L.dark });
    ring(k, 1.5, 1.95, 1.2);
    // Laundry on a line, an armchair, a barbecue, tomatoes.
    k.rod(L.iron, [1.3, 4.1, 2.1], [0.9, 3.0, 5.2], 0.015);
    k.rod(L.iron, [0.9, 1.25, 5.2], [0.9, 3.0, 5.2], 0.04);
    for (const [t, c, h] of [[0.2, '#c4483a', 0.55], [0.42, '#e9e4d6', 0.75], [0.66, '#33527a', 0.5]]) {
      const p = [1.3 - 0.4 * t, 4.1 - 1.1 * t, 2.1 + 3.1 * t];
      k.sheet(look(KIND.PLAIN, c), [[p[0], p[1] - h, p[2]], [p[0], p[1] - h - 0.16, p[2] + 0.5], [p[0], p[1] - 0.17, p[2] + 0.5], [p[0], p[1], p[2]]]);
    }
  });
  k.box(paint('#7a3b32'), -0.6, 1.25, 4.0, 0.8, 0.42, 0.7);
  k.box(paint('#7a3b32'), -0.6, 1.6, 4.4, 0.8, 0.55, 0.2);
  for (const x of [-1, -0.2]) k.box(paint('#7a3b32'), x, 1.6, 4.0, 0.16, 0.22, 0.7);
  chair(k, 0.7, 1.25, 3.4, '#2e9aa6');
  k.tube(L.iron, 1.2, 1.25, 4.9, 0.05, 0.28, 0.6, 8, { cap: L.dark });
  for (const z of [2.9, 3.35]) pot(k, -1.4, 1.27, z, { r: 0.16, h: 0.24 });
  yield;
  k.board(SIGNS.transom, 0, 0.82, 5.42, 2.2, 0.44, { turn: Math.PI });
  k.board(SIGNS.sale, 0, 2.32, 2.43, 1.15, 0.383, { turn: Math.PI, light: 20 });
  // Gangplank to the pontoon on the port side.
  k.rod(wood, [-1.6, 1.3, 3.2], [-3.0, 0.75, 3.2], 0.09);
  k.box(wood, -2.35, 0.98, 3.2, 1.5, 0.04, 0.5, { base: wood });
  k.glow(0, 2.35, 0.2, { size: 2.4, strength: 0.9 });
  k.glow(0, 6.25, 2.5, { color: [1, 0.95, 0.85], size: 0.7, strength: 3 });
}

/** Life ring flat against the cabin side at x, facing outwards. */
function ring(k, x, y, z) {
  const n = 10;
  for (let i = 0; i < n; i++) {
    const at = (j, r) => [x, y + 0.35 + r * Math.sin((j * 2 * Math.PI) / n), z + r * Math.cos((j * 2 * Math.PI) / n)];
    k.sheet(paint(i % 5 < 2 ? '#d9632b' : '#f3efe2'), [at(i, 0.2), at(i + 1, 0.2), at(i + 1, 0.34), at(i, 0.34)]);
  }
}
