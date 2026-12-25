/**
 * Sea forts, the citadel and the three lighthouses. Every builder is `function* (k, s)` as described in `registry.js`.
 */
import { C, KIND, L, look } from './looks.js';
import { area, cornerAngle, edge, frontEdge, inside, on, outlineDistance, rect, round, safeInset, simplify, toLocal, toWorld } from './shape.js';
import { breastwork, door, facades, parapetRoof, quiet, railing, sentry, tiledRoof } from './parts.js';

const OCHRE = '#d7b67c';
const WEAR = { stone: ['#c0ae8a', '#cbbd9c'], white: ['#efe9da', C.limestone], ochre: [OCHRE, C.limestone] };

/** Convex corners between two long walls: places of sentry boxes, at most `max`, widest apart first. */
function corners(ring, max, min = 5) {
  const all = [];
  for (let i = 0; i < ring.length; i++) {
    const turn = cornerAngle(ring, i);
    const [a, b] = [edge(ring, (i + ring.length - 1) % ring.length), edge(ring, i)];
    if (turn > 0.7 && turn < 2.3 && a.l > min && b.l > min) all.push({ i, p: ring[i], w: Math.min(a.l, b.l) });
  }
  all.sort((a, b) => b.w - a.w);
  const out = [];
  for (const c of all) if (out.length < max && out.every((o) => Math.hypot(o.p[0] - c.p[0], o.p[1] - c.p[1]) > 8)) out.push(c);
  return out;
}

/**
 * Battered curtain walls with a string course, breastwork and sentry boxes; a platform inside, 1.2 m below the top.
 * @returns {{ deck: number, inner: number[][] }}
 */
export function* curtain(k, s, { wear = 'stone', boxes = 4, step = 5, top = s.H } = {}) {
  const ring = simplify(s.rings[0], 0.5, 0.05);
  const [body, trim] = WEAR[wear];
  const wall = look(wear === 'stone' ? KIND.RUBBLE : KIND.PLAIN, body, { seed: s.seed });
  const cap = look(KIND.PLAIN, trim, { seed: 9 });
  const deck = Math.max(top - 1.25, s.ground.max + 0.1);
  const lean = Math.min(0.09 * (deck - s.ground.min), 0.8);
  const head = safeInset(ring, lean);
  k.prism(wall, ring, -1, deck, { top: head, cap: null });
  k.flat(look(KIND.PAVE, '#b7ab92', { seed: 4 }), [head], deck);
  yield;
  if (k.detail) quiet(k, () => k.band(cap, head, deck - 0.12, deck + 0.14, 0.14));
  for (let i = 0; i < head.length; i++) {
    const e = edge(head, i);
    if (e.l > 0.8) breastwork(k, e, deck, top - deck, wall, { step, cap });
  }
  yield;
  for (const c of corners(head, boxes)) sentry(k, c.p[0], deck - 0.1, c.p[1], 0.85, wall, look(KIND.PLAIN, trim, { seed: 2 }));
  yield;
  return { deck, inner: safeInset(head, 1.4), head, lean };
}

/** Gate in the wall `e` (default: the front), `w` by `h`: arch, stone surround, a carved panel above, a lamp on each side. */
function gate(k, s, head, lean, deck, { label = null, e = edge(head, frontEdge(head)), w = 2.2, h = 3.1 } = {}) {
  const mid = on(e, e.l / 2);
  const ground = s.ground.at(...on(e, e.l / 2, 1));
  const floor = Math.min(Math.max(ground, 0), deck - h - 0.5);
  const turn = Math.atan2(e.nx, -e.nz);
  // The battered wall leans back: the gate stands upright in front of it.
  const out = lean * Math.max(0, 1 - floor / Math.max(deck, 1)) + 0.12;
  k.pushFrame(mid[0] + e.nx * out, floor, mid[1] + e.nz * out, turn);
  const [jamb, top] = [w + 2.2, h + 0.8];
  k.box(L.limestone, 0, -1.2, 0.4, jamb, top + 1.2, 0.8);
  k.pushFrame(0, 0, -0.01, 0);
  door(k, 0, 0, w, h, { arch: true, leaf: look(KIND.WOOD, '#4d3a2a'), out: 0.14, f: 0.3 });
  k.popFrame();
  quiet(k, () => {
    k.box(L.trim, 0, top, 0.3, jamb + 0.4, 0.22, 1.1);
    k.box(L.trim, 0, top + 0.22, 0.3, 1.5, 1.1, 0.5);
    k.gable(L.trim, 0, top + 1.3, 0.3, 1.9, 0.6, 0.4, { over: 0.05, wall: L.trim });
    if (w > 2.6) for (const x of [-1, 1]) for (const [y, d] of [[-0.6, 1.1], [top * 0.62, 0.95]]) k.box(L.trim, x * (jamb / 2 - 0.32), y, 0.35, 0.5, top * 0.62 + (y < 0 ? 0.6 : -top * 0.24), d);
  });
  if (label) k.board(label, 0, top + 2, 0.1, label.ratio * 0.9, 0.9, { light: 40 });
  for (const x of [-1, 1]) k.glow(x * (w / 2 + 0.65), 2.6, -0.3, { size: 1.2, strength: 2 });
  k.popFrame();
}

/** The largest upright rectangle round the middle that fits the ring with `clear` metres to spare: `[w, d]`. */
function room(ring, x, z, w, d, clear) {
  for (let f = 1; f > 0.15; f *= 0.92) {
    const r = rect(x, z, w * f, d * f);
    if (r.every((p) => inside(ring, p[0], p[1]) && outlineDistance(ring, p[0], p[1]) > clear)) return [w * f, d * f];
  }
  return null;
}

/** A sea fort: low battered walls, sentry boxes, a small keep with a tiled roof on the platform. */
export const fort = ({ wear = null, keep = 0.42, floors = 1, label = null, boxes = 4, windows = false } = {}) => function* (k, s) {
  const kind = wear || (s.palette === 'white' ? 'white' : 'stone');
  const { deck, inner, head, lean } = yield* curtain(k, s, { wear: kind, boxes });
  s.enter(edge(head, frontEdge(head)), 1.8 + lean);
  s.gate = true;
  if (k.detail) gate(k, s, head, lean, deck, { label });
  yield;
  if (windows) {
    for (let i = 0; i < head.length; i++) {
      const e = edge(head, i);
      if (e.l < 7 || !k.detail) continue;
      const n = Math.floor(e.l / 4.2);
      for (let j = 0; j < n; j++) {
        const p = on(e, (e.l * (j + 0.5)) / n, 0.02 + lean * 0.35);
        if (s.ground.at(p[0], p[1]) > deck - 4) continue;
        k.pushFrame(p[0], deck - 3.1, p[1], Math.atan2(e.nx, -e.nz));
        quiet(k, () => door(k, 0, 0, 0.95, 1.5, { leaf: look(KIND.GLASS, C.glass, { a: (i * 3 + j) % 3 ? 0 : 40 }), out: 0.14, f: 0.18 }));
        k.popFrame();
      }
    }
  }
  yield;
  const c = [0, 0];
  for (const p of inner) { c[0] += p[0] / inner.length; c[1] += p[1] / inner.length; }
  const size = room(inner, c[0], c[1], s.w * keep * 1.5, s.d * keep * 1.5, 1.2);
  if (!size || size[0] < 4 || size[1] < 3.5) return;
  const [w, d] = size;
  const ring = rect(c[0], c[1], w, d);
  const h = floors * 3.1;
  const white = look(KIND.PLAIN, kind === 'ochre' ? '#e6cf9e' : '#efe9dc', { seed: 5 });
  facades(k, ring, null, { foot: deck - 0.05, y0: deck, n: floors, h: 3.1, top: deck + h, pattern: 'classic', bay: 3.4, wall: white, seed: s.seed });
  if (Math.min(w, d) > 11) parapetRoof(k, [ring], deck + h, 0.7, { wall: white });
  else tiledRoof(k, [ring], deck + h, { pitch: 0.42, over: 0.35, wall: white });
  yield;
  // Flagpole on the seaward side.
  if (k.detail) {
    const f = [c[0] + w / 2 + 1.2, c[1] + d / 2 + 0.4];
    if (inside(inner, f[0], f[1])) {
      quiet(k, () => {
        k.tube(L.paintWhite, f[0], deck, f[1], 0.05, 0.035, 8, 6);
        k.sheet(look(KIND.PLAIN, C.cobalt), [[f[0], deck + 6.8, f[1]], [f[0] + 1.5, deck + 6.7, f[1] + 0.25], [f[0] + 1.5, deck + 7.75, f[1] + 0.3], [f[0], deck + 7.9, f[1]]]);
      });
    }
  }
};

/**
 * One record of the citadel: a rampart where it is long or large, else a rendered barrack with a tiled roof. `gateAt`: metres east and south of
 * the landmark's place; the rampart wall that passes there has the gate.
 */
export const citadel = ({ gateAt }) => function* (k, s) {
  const ring = s.rings[0];
  const size = Math.abs(area(ring));
  if (s.w / s.d > 4.5 || s.d / s.w > 4.5 || size > 2000) {
    const { deck, inner, head, lean } = yield* curtain(k, s, { boxes: size > 2000 ? 3 : 2, step: 7 });
    const c = toWorld(s.frame, ...(s.landmark('cidadela_de_cascais') || [1e6, 0]));
    const at = toLocal(s.frame, c[0] + gateAt[0], c[1] + gateAt[1]);
    const i = head.findIndex((_, j) => { const e = edge(head, j); return e.l > 7 && outlineDistance([e.p, e.q], ...at) < 2.5; });
    if (i >= 0) {
      const e = edge(head, i);
      s.enter(e, 2.4 + lean);
      s.gate = true;
      gate(k, s, head, lean, deck, { e, w: 2.9, h: 4.1 });       // also from afar: people look for it
      yield;
    }
    if (size > 2000 && k.detail) {
      for (let i = 0; i < inner.length; i += 3) {     // old guns along the platform
        const e = edge(inner, i);
        if (e.l < 9) continue;
        const p = on(e, e.l / 2, -0.4);
        k.pushFrame(p[0], deck, p[1], Math.atan2(e.nx, -e.nz));
        k.box(L.wood, 0, 0.15, 0.3, 0.7, 0.4, 1.5);
        k.pushFrame(0, 0.75, 0, 0);
        k.rod(L.iron, [0, 0, 1.0], [0, 0.06, -1.5], 0.3);
        k.popFrame();
        k.popFrame();
      }
    }
    return;
  }
  const tint = ['#efe6cf', '#e9d6a6', '#f1ede2', '#e6cdaa'][s.seed % 4];
  const wall = look(KIND.PLAIN, tint, { seed: s.seed });
  const n = s.H > 6.4 ? 2 : 1;
  const h = 3.25;
  const y0 = Math.max(s.H - n * h - 0.25, 0.3);
  k.band(L.trim, ring, s.H - 0.28, s.H, 0.12);
  facades(k, ring, s.party[0], { y0, n, h, top: s.H, pattern: 'classic', bay: 3.3, wall, seed: s.seed });
  yield;
  tiledRoof(k, s.rings, s.H, { pitch: 0.4, over: 0.4, maxRise: 3.2, still: s.party, wall });
  yield;
  const i = frontEdge(ring);
  s.enter(edge(ring, i));
  if (!k.detail) return;
  const e = edge(ring, i);
  if (e.l < 5 || s.party[0][i]) return;
  const p = on(e, e.l / 2, 0.02);
  const y = Math.max(s.ground.at(p[0], p[1] - 0.5), 0);
  if (y > s.H - 3.2) return;
  k.pushFrame(p[0], y, p[1], Math.atan2(e.nx, -e.nz));
  door(k, 0, 0, 1.7, 2.7, { arch: true, leaf: look(KIND.WOOD, '#5b3a2a'), f: 0.26, out: 0.1 });
  quiet(k, () => k.box(L.trim, 0, 2.98, -0.05, 2.7, 0.2, 0.34));
  k.popFrame();
  k.glow(p[0] + e.nx * 0.4, y + 3.3, p[1] + e.nz * 0.4, { size: 1.2, strength: 1.8 });
};

/**
 * Lighthouses: `top` = metres above sea level of the gallery, `sides`, `r` = half width; light: seconds of one turn, number of
 * beams, colour. The near model, the far silhouette and the beam all read this table; positions come from `world.places`.
 */
export const LIGHTS = {
  farol_de_santa_marta: { top: 18.2, foot: 1.2, sides: 4, r: 2.3, period: 12, beams: 2, color: [1, 0.93, 0.8], turn: -111 * Math.PI / 180, reach: 420 },
  farol_da_guia: { top: 44.4, foot: 24.4, sides: 8, r: 5.0, period: 9, beams: 3, color: [1, 0.95, 0.86], turn: 0, reach: 520 },
  farol_do_cabo_raso: { top: 21.4, foot: 9.4, sides: 12, r: 1.5, period: 15, beams: 1, color: [1, 0.93, 0.82], turn: 0, reach: 560 },
};
/** Height of the lamp above the gallery. */
export const LAMP = 1.9;

/** Gallery, glazed lantern, dome and vane on a tower whose top is at y. */
export function lanternHouse(k, y, r, { paint = L.red, sides = 10 } = {}) {
  const n = k.detail ? sides : 6;
  k.tube(L.trim, 0, y - 0.55, 0, r * 0.98, r + 0.55, 0.45, n, { cap: null });
  k.tube(L.trim, 0, y - 0.1, 0, r + 0.55, r + 0.55, 0.16, n);
  if (k.detail) railing(k, round(0, 0, r + 0.45, 12).reverse(), y + 0.06, 1.05, { l: paint === L.red ? C.red : C.iron, pitch: 0.16, closed: true });
  const g = Math.min(r * 0.62, 1.55);
  k.tube(L.paintWhite, 0, y, 0, g, g, 0.9, n, { cap: null });
  k.tube(look(KIND.GLASS, '#b9cbd0', { a: 90 }), 0, y + 0.9, 0, g * 0.96, g * 0.96, 1.9, n, { cap: null });
  quiet(k, () => {
    for (let i = 0; i < n && k.detail; i++) {
      const a = (i * 2 * Math.PI) / n;
      k.rod(paint, [Math.sin(a) * g, y + 0.9, Math.cos(a) * g], [Math.sin(a) * g, y + 2.8, Math.cos(a) * g], 0.07);
    }
  });
  k.tube(look(KIND.GLOW, '#fff0cf', { a: 90 }), 0, y + 1.35, 0, 0.42, 0.42, 1.1, 8);
  k.tube(paint, 0, y + 2.8, 0, g + 0.22, g + 0.22, 0.16, n, { base: paint });
  k.dome(paint, 0, y + 2.96, 0, g + 0.1, g * 0.85, n, k.detail ? 4 : 2);
  const t = y + 2.96 + g * 0.85;
  if (k.detail) {
    k.dome(paint, 0, t - 0.05, 0, 0.24, 0.34, 8, 2);
    quiet(k, () => k.rod(L.iron, [0, t, 0], [0, t + 1.6, 0], 0.05));
  }
}

/** Santa Marta: a square tiled tower with blue and white bands. */
export function* santaMarta(k, s) {
  const ring = s.rings[0];
  const blue = look(KIND.PAINT, '#2c5f9e', { seed: 4 });
  const white = look(KIND.PAINT, '#f1f0ea', { seed: 5 });
  const bands = 9;
  s.enter(edge(ring, frontEdge(ring)));
  const y0 = 2.4;
  k.prism(L.limestone, ring, -1, y0, { cap: null });
  const h = (s.H - y0) / bands;
  for (let i = 0; i < bands; i++) k.prism(i % 2 ? blue : white, ring, y0 + i * h, y0 + (i + 1) * h, { cap: i === bands - 1 ? white : null });
  if (k.detail) {
    quiet(k, () => k.band(L.trim, ring, y0 - 0.16, y0 + 0.06, 0.1));
    const i = frontEdge(ring);
    const e = edge(ring, i);
    const p = on(e, e.l / 2, 0.01);
    k.pushFrame(p[0], Math.max(s.ground.at(p[0], p[1]), 0), p[1], Math.atan2(e.nx, -e.nz));
    door(k, 0, 0, 0.95, 2.1, { leaf: look(KIND.WOOD, C.green) });
    for (const y of [5.6, 9.8, 13.6]) quiet(k, () => door(k, 0, y, 0.6, 1.0, { leaf: L.glass, f: 0.12, out: 0.06 }));
    k.popFrame();
  }
  yield;
  k.band(L.trim, ring, s.H - 0.5, s.H - 0.1, 0.3);
  k.prism(L.trim, rect(0, 0, s.w + 1.0, s.d + 1.0), s.H - 0.12, s.H + 0.06, { base: L.trim });
  if (k.detail) railing(k, rect(0, 0, s.w + 0.8, s.d + 0.8), s.H + 0.06, 1.05, { l: C.red, pitch: 0.15, closed: true });
  yield;
  lanternHouse(k, s.H, 1.75, { sides: 10 });
}

/** A lighthouse nobody has described: the tower of Santa Marta, on a low keeper's house where the footprint is larger than a tower. */
export function* lighthouse(k, s) {
  if (s.w < 9 && s.d < 9) {
    yield* santaMarta(k, s);
    return;
  }
  const ring = s.rings[0];
  const top = Math.min(s.ground.max + 4, Math.max(s.H, 3.5));
  const wall = look(KIND.PLAIN, '#f3efe4', { seed: 6 });
  facades(k, ring, s.party[0], { y0: Math.max(top - 3.5, 0), n: 1, h: 3.3, top, pattern: 'classic', bay: 3.6, wall, seed: 11 });
  parapetRoof(k, s.rings, top, 0.7, { wall });
  yield;
  // The place farthest from the outline takes the tower.
  let [x, z, best] = [0, 0, -1];
  for (let i = 0; i < 400; i++) {
    const p = [((i % 20) / 19 - 0.5) * s.w, (Math.floor(i / 20) / 19 - 0.5) * s.d];
    const d = inside(ring, p[0], p[1]) ? outlineDistance(ring, p[0], p[1]) : -1;
    if (d > best) [x, z, best] = [p[0], p[1], d];
  }
  const r = Math.min(4.8, best * 1.35);
  const flat = { ...s, rings: [rect(0, 0, r, r)], w: r, d: r, H: Math.max(s.H, 12) + 4, ground: { at: () => top, min: top, max: top } };
  k.pushFrame(x, 0, z, 0);
  yield* santaMarta(k, flat);
  k.popFrame();
}

/** Guia: a white octagonal tower with stone edges and a red lantern; the other record is the low house at its foot. */
export function* guia(k, s) {
  const ring = s.rings[0];
  if (s.d < 14 && s.w < 14) {
    const oct = round(0, 0, 1, 8);
    const fit = (r) => oct.map(([x, z]) => [x * r, z * r]);
    let r = 6;
    while (r > 2 && !fit(r).every((p) => inside(ring, p[0], p[1]))) r -= 0.1;
    const foot = fit(r);
    const head = fit(r * 0.72);
    const wall = look(KIND.PLAIN, '#f3f1ea', { seed: 6 });
    k.prism(L.limestone, ring, -1, 1.5, { cap: L.trim });
    k.prism(wall, foot, 1.4, s.H - 0.6, { top: head, cap: null });
    if (k.detail) {
      quiet(k, () => {
        for (let i = 0; i < 8; i++) k.rod(L.limestone, [foot[i][0], 1.4, foot[i][1]], [head[i][0], s.H - 0.6, head[i][1]], 0.42);
        for (const f of [0.34, 0.66]) k.band(L.limestone, fit(r * (1 - 0.28 * f)), 1.4 + (s.H - 2) * f, 1.7 + (s.H - 2) * f, 0.12);
      });
      const e = edge(foot, frontEdge(foot));
      for (const f of [0.14, 0.44, 0.76]) {
        const p = on(e, e.l / 2, -r * 0.28 * f * 0.93 + 0.05);
        k.pushFrame(p[0], 1.4 + (s.H - 2) * f, p[1], Math.atan2(e.nx, -e.nz));
        quiet(k, () => door(k, 0, 0, 0.9, 1.7, { leaf: L.glass, f: 0.18 }));
        k.popFrame();
      }
    }
    yield;
    k.prism(L.trim, head, s.H - 0.62, s.H - 0.1, { cap: L.trim });
    lanternHouse(k, s.H, r * 0.72 * 0.93, { sides: 12 });
    return;
  }
  // The map gives this house the height of the tower; keeper's houses are one storey high.
  const top = Math.min(s.ground.max + 4.1, s.H);
  const wall = look(KIND.PLAIN, '#f3efe4', { seed: 6 });
  k.band(L.trim, ring, top - 0.24, top, 0.1);
  facades(k, ring, s.party[0], { y0: Math.max(top - 3.5, 0), n: 1, h: 3.3, top, pattern: 'classic', bay: 3.6, wall, seed: 11 });
  yield;
  const e = edge(ring, frontEdge(ring));
  s.enter(e);
  const m = on(e, e.l / 2, 0.02);
  const y = Math.max(s.ground.at(...on(e, e.l / 2, 0.5)), 0);
  if (top - y > 2.6) {
    k.pushFrame(m[0], y, m[1], Math.atan2(e.nx, -e.nz));
    k.box(wall, 0, -0.4, 0.05, 2.1, Math.min(3.3, top - y) + 0.4, 0.12);        // a blank piece of wall, whatever window was there
    k.pushFrame(0, 0, -0.03, 0);
    door(k, 0, 0, 1.0, 2.15, { leaf: look(KIND.WOOD, C.green), f: 0.2 });
    k.popFrame();
    k.popFrame();
  }
  tiledRoof(k, s.rings, top, { pitch: 0.36, over: 0.4, maxRise: 2.8, still: s.party, wall });
}

/** São Brás de Sanxete with the red iron tower of Cabo Raso on its platform. */
export function* saoBras(k, s) {
  yield* fort({ wear: 'stone', keep: 0.3, boxes: 4 })(k, s);
  const at = s.landmark('farol_do_cabo_raso');
  if (!at || !inside(s.rings[0], at[0], at[1])) return;
  const light = LIGHTS.farol_do_cabo_raso;
  k.pushFrame(at[0], 0, at[1], 0);
  yield* ironTower(k, Math.max(s.H - 1.25, s.ground.max + 0.1), light.top - s.base, light.r);
  k.popFrame();
}

function* ironTower(k, y0, y1, r) {
  const n = k.detail > 1 ? 16 : k.detail ? 12 : 8;
  k.tube(L.concrete, 0, y0, 0, r + 0.9, r + 0.8, 0.5, n);
  k.tube(L.red, 0, y0 + 0.5, 0, r, r * 0.86, y1 - y0 - 0.5, n, { cap: null });
  if (k.detail) {
    quiet(k, () => {
      for (let i = 1; i < 5; i++) {
        const f = i / 5;
        const q = r * (1 - 0.14 * f);
        k.tube(L.red, 0, y0 + 0.5 + (y1 - y0) * f, 0, q + 0.06, q + 0.06, 0.12, n);
      }
      k.pushFrame(0, y0 + 0.5, -r, 0);
      door(k, 0, 0, 0.8, 1.9, { leaf: L.dark, frame: L.red, f: 0.1 });
      k.popFrame();
    });
  }
  yield;
  lanternHouse(k, y1, r * 0.95, { sides: 10 });
}

/** Silhouettes for the far field: a shaft, its bands and the lantern, in place whatever tiles are loaded. */
export function* farLight(k, id, y0) {
  const { top, sides, r, turn } = LIGHTS[id];
  const h = top - y0;
  const n = sides;
  k.pushFrame(0, 0, 0, turn);
  if (id === 'farol_de_santa_marta') {
    for (let i = 0; i < 5; i++) k.prism(i % 2 ? look(KIND.PAINT, '#2c5f9e') : L.white, rect(0, 0, 2 * r, 2 * r), i ? (h * i) / 5 : -2, (h * (i + 1)) / 5, { cap: i === 4 ? L.white : null });
  } else {
    const l = id === 'farol_do_cabo_raso' ? L.red : L.white;
    k.tube(l, 0, -2, 0, r, r * (sides === 8 ? 0.72 : 0.86), h + 2, n, { smooth: false });
  }
  k.popFrame();
  const g = Math.min(r * 0.62, 1.55);
  k.tube(L.red, 0, h, 0, g, g, 2.9, 6);
  k.tube(L.red, 0, h + 2.9, 0, g + 0.2, 0.01, 1.5, 6);
}

/** The light at the end of the breakwater: a small white tower with red bands on a concrete block. */
export function* pierLight(k, s) {
  const y = s.ground.at(0, 0);
  k.box(L.concrete, 0, y - 2, 0, 5, 3.6, 5, { cap: L.concrete });
  k.box(L.concrete, 0, y + 1.6, 0, 3.4, 0.6, 3.4);
  for (let i = 0; i < 4; i++) k.tube(i % 2 ? L.red : L.paintWhite, 0, y + 2.2 + i * 1.3, 0, 0.95 - i * 0.05, 0.9 - i * 0.05, 1.3, k.detail ? 12 : 8, { cap: null });
  k.tube(L.trim, 0, y + 7.4, 0, 1.25, 1.25, 0.14, 10, { base: L.trim });
  if (k.detail) railing(k, round(0, 0, 1.18, 10).reverse(), y + 7.54, 0.9, { l: C.iron, closed: true });
  k.tube(look(KIND.GLOW, '#ff5a3c', { a: 90 }), 0, y + 7.54, 0, 0.32, 0.32, 0.8, 8);
  k.dome(L.red, 0, y + 8.34, 0, 0.42, 0.34, 8, 2);
  k.glow(0, y + 8, 0, { color: [1, 0.12, 0.06], size: 2.2, strength: 5 });
  yield;
}

