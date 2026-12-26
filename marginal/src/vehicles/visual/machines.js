/** The vehicles without a closed car body: scooter, motorcycle, three-wheeler. Three-free. */
import { LAMP, MAT, MOVE, ball, box, style, tiltX, tube } from './mesh.js';
import { both } from './car.js';
import { Shell } from './shell.js';
import { end, flank, occupant, patch, rect, ribbon, steeringWheel, wheel } from './details.js';

const paint = style({ mat: MAT.paint });
const black = style({ mat: MAT.trim, color: 0x1b1c1e });
const metal = style({ mat: MAT.rim, color: 0x8b8e91 });
const chrome = style({ mat: MAT.chrome, color: 0xd2d5d8 });
const vinyl = style({ mat: MAT.interior, color: 0x242325 });
const engine = style({ mat: MAT.under, color: 0x2b2d2f });
const lens = (lamp, color) => style({ mat: MAT.lens, lamp, color });
const HEAD = { ...lens(LAMP.head, 0xdde4e8), shade: 6 };             // a sealed beam
const TAIL = lens(LAMP.tail, 0x8e1414);
const steered = (s) => ({ ...s, move: MOVE.steer });
const indicator = (side) => lens(side > 0 ? LAMP.indR : LAMP.indL, 0xd98324);

/** Number plate facing backwards on a flat surface; `tilt` leans it. */
function plate(b, at, w = 0.1, h = 0.075) {
  const k = b.chunk();
  const p = (x, y) => k.v(at[0] + x * w, at[1] + y * h, at[2] - y * h * 0.25, (x + 1) / 2, (y + 1) / 2);
  k.quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), style({ mat: MAT.plate, color: 0xf2f2ee }));
  box(b, [at[0], at[1], at[2] - 0.008], [w * 2.1, h * 2.1, 0.008], 0, black, { map: tiltX(-0.24) });
}

/** The steering axis runs through the front wheel's centre; it leans back by `RAKE` (also in the shader). */
export const RAKE = 0.44;

/** Handlebars and foot rests of the machines, as `carCockpit`; `wheel` is the circle whose upper sides (70° from the top) are the grips. */
export const MACHINE_COCKPITS = {
  scooter_a: { floor: 0.31, wheel: { x: 0, y: 0.9, z: -0.26, radius: 0.29, tilt: 0 } },
  moto_a: { floor: 0.37, wheel: { x: 0, y: 0.9, z: -0.32, radius: 0.33, tilt: 0 } },
  tuk_a: { floor: 0.32, wheel: { x: 0, y: 0.98, z: -0.6, radius: 0.15, tilt: 0 } },
};

export function* buildScooter(b, entry, design, level) {
  const { dims, seats } = entry;
  const near = level === 'near' || level === 'hero';
  const far = level === 'far';
  const n = near ? 12 : far ? 5 : 7;
  const zF = -dims.wheelbase / 2; const zR = dims.wheelbase / 2; const R = dims.wheelRadius;
  const pivot = [0, R, zF];
  const rim = { kind: 'spoke', n: 5, wide: 0.9, color: 0xa7abae, rimR: 0.6, both: true };
  wheel(b, MOVE.forkWheel, [0, R, zF], dims, rim, level);
  yield;
  wheel(b, 2, [0, R, zR], dims, rim, level);
  const fork = { extra: pivot };
  yield;
  // Shield, floor, tail.
  tube(b, [[0, 0.24, -0.27], [0, 0.42, -0.4], [0, 0.66, -0.41], [0, 0.88, -0.31]], [[0.15, 0.05], [0.2, 0.05], [0.21, 0.055], [0.15, 0.06]], n, paint, { up: [0, 0, 1], squash: 0.35, crease: 70 });
  tube(b, [[0, 0.5, -0.32], [0, 0.82, -0.27]], [[0.16, 0.06], [0.12, 0.05]], n, black, { up: [0, 0, 1], squash: 0.5, crease: 70 });
  box(b, [0, 0.265, -0.05], [0.34, 0.07, 0.52], far ? 0 : 0.02, black);
  tube(b, [[0, 0.42, 0.13], [0, 0.5, 0.2], [0, 0.56, 0.42], [0, 0.61, 0.7], [0, 0.66, 0.9]], [[0.13, 0.13], [0.17, 0.2], [0.185, 0.185], [0.15, 0.13], [0.05, 0.05]], n, paint, { squash: 0.3, crease: 70 });
  tube(b, [[0, 0.7, 0.03], [0, 0.715, 0.22], [0, 0.745, 0.42], [0, 0.775, 0.6], [0, 0.78, 0.76]], [[0.07, 0.03], [0.135, 0.05], [0.14, 0.055], [0.125, 0.05], [0.06, 0.03]], n, vinyl, { squash: 0.35, crease: 75 });
  box(b, [0, 0.3, 0.42], [0.2, 0.22, 0.42], far ? 0 : 0.04, engine);
  // Fork, mudguard, handlebar with the head lamp.
  if (!far) {
    b.both(() => tube(b, [[0.075, R, zF], [0.07, 0.42, zF + 0.09]], 0.018, near ? 7 : 4, steered(metal), fork));
    const guard = [];
    for (let i = 0; i <= (near ? 9 : 4); i++) { const t = -1.15 + (2.2 * i) / (near ? 9 : 4); guard.push([0, R + 0.265 * Math.cos(t), zF + 0.265 * Math.sin(t)]); }
    tube(b, guard, [...guard.keys()].map((i) => (i === 0 || i === guard.length - 1 ? [0.045, 0.012] : [0.075, 0.016])), near ? 8 : 5, steered(paint), { ...fork, crease: 80 });
  }
  tube(b, [[0, 0.86, -0.36], [0, 0.96, -0.335], [0, 1.0, -0.29]], [[0.07, 0.07], [0.115, 0.085], [0.09, 0.045]], n, steered(paint), { up: [0, 0, 1], ...fork, crease: 80 });
  tube(b, [[-0.33, 0.985, -0.24], [-0.16, 0.99, -0.3], [0.16, 0.99, -0.3], [0.33, 0.985, -0.24]], 0.016, near ? 7 : 3, steered(metal), fork);
  ball(b, [0, 0.93, -0.415], [0.075, 0.07, 0.035], near ? 14 : 6, near ? 8 : 3, steered(HEAD), fork);
  b.both(() => {
    const d = b.flip ? -1 : 1;
    tube(b, [[0.23, 0.988, -0.275], [0.35, 0.984, -0.232]], 0.021, near ? 8 : 4, steered(black), fork);
    ball(b, [0.17, 0.8, -0.37], [0.045, 0.025, 0.025], near ? 8 : 4, near ? 5 : 3, indicator(d));
    ball(b, [0.13, 0.62, 0.83], [0.035, 0.025, 0.035], near ? 8 : 4, near ? 5 : 3, indicator(d));
    if (!far) {
      tube(b, [[0.2, 1.0, -0.29], [0.25, 1.08, -0.3]], 0.006, 4, steered(metal), fork);
      ball(b, [0.265, 1.095, -0.3], [0.055, 0.042, 0.014], near ? 10 : 6, near ? 6 : 3, steered(black), fork);
    }
  });
  ball(b, [0, 0.655, 0.89], [0.075, 0.035, 0.035], near ? 12 : 5, near ? 6 : 3, TAIL);
  if (!far) {
    plate(b, [0, 0.5, 0.93]);
    box(b, [0, 0.53, 0.86], [0.1, 0.12, 0.08], 0, black);
    tube(b, [[0.13, 0.25, 0.35], [0.15, 0.27, 0.6], [0.15, 0.33, 0.84]], [0.03, 0.05, 0.045], near ? 10 : 5, metal);
    b.both(() => tube(b, [[0.09, 0.32, 0.45], [0.09, R, zR]], 0.028, near ? 6 : 3, engine));
    b.both(() => tube(b, [[0.1, 0.8, 0.62], [0.1, 0.81, 0.84], [0, 0.81, 0.87]], 0.011, near ? 6 : 3, chrome));
  }
  if (!far) riders(b, seats, level, { hands: [0.29, 1.0, -0.26], feet: [0.12, 0.34, -0.12], back: 0.08 });
}

export function* buildMoto(b, entry, design, level) {
  const { dims, seats } = entry;
  const near = level === 'near' || level === 'hero';
  const far = level === 'far';
  const n = near ? 12 : far ? 5 : 7;
  const zF = -dims.wheelbase / 2; const zR = dims.wheelbase / 2; const R = dims.wheelRadius;
  const fork = { extra: [0, R, zF] };
  const rim = { kind: 'spoke', n: 6, wide: 0.45, color: 0x86898d, rimR: 0.7, both: true };
  wheel(b, MOVE.forkWheel, [0, R, zF], { ...dims, wheelWidth: 0.12 }, rim, level);
  yield;
  wheel(b, 2, [0, R, zR], dims, rim, level);
  yield;
  // Frame, engine, swinging arm.
  box(b, [0, 0.47, -0.06], [0.3, 0.3, 0.38], far ? 0 : 0.05, engine);
  tube(b, [[0, 0.52, -0.16], [0, 0.72, -0.24]], [[0.12, 0.09], [0.11, 0.08]], near ? 8 : 4, metal, { up: [0, 0, 1], squash: 0.8 });
  if (!far) {
    if (near) for (let i = 0; i < 5; i++) box(b, [0, 0.555 + i * 0.033, -0.175 - i * 0.013], [0.27, 0.01, 0.21], 0, engine);
    b.both(() => {
      tube(b, [[0.03, 0.88, -0.42], [0.13, 0.74, -0.16], [0.13, 0.52, 0.16], [0.09, 0.42, 0.18]], [[0.02, 0.03], [0.02, 0.035], [0.02, 0.035], [0.02, 0.03]], near ? 6 : 3, paint);
      tube(b, [[0.1, 0.42, 0.18], [0.11, R, zR + 0.02]], [[0.02, 0.045], [0.018, 0.03]], near ? 6 : 3, metal);
      tube(b, [[0.09, 0.62, 0.2], [0.09, 0.85, 0.52]], 0.014, near ? 6 : 3, black);
      box(b, [0.15, 0.36, 0.13], [0.09, 0.02, 0.04], 0, metal);
    });
    box(b, [0, 0.56, -0.33], [0.3, 0.26, 0.05], 0, engine, { map: tiltX(0.12) });
    b.both(() => { for (const x of [0.04, 0.1]) tube(b, [[x, 0.6, -0.28], [x, 0.36, -0.33], [x, 0.24, -0.14]], 0.018, near ? 7 : 3, metal, { caps: false }); });
    tube(b, [[0.08, 0.22, -0.12], [0.1, 0.23, 0.12], [0.17, 0.3, 0.3], [0.19, 0.44, 0.62]], [0.05, 0.05, 0.035, 0.055], near ? 10 : 5, metal);
  }
  yield;
  // Tank, seat, tail.
  tube(b, [[0, 0.8, -0.44], [0, 0.86, -0.34], [0, 0.875, -0.16], [0, 0.82, 0.04]], [[0.07, 0.06], [0.155, 0.125], [0.165, 0.125], [0.08, 0.075]], n, paint, { squash: 0.35, crease: 75 });
  b.both(() => tube(b, [[0.11, 0.76, -0.46], [0.17, 0.72, -0.34], [0.15, 0.66, -0.14]], [[0.02, 0.05], [0.025, 0.1], [0.012, 0.03]], near ? 8 : 4, paint, { crease: 75 }));
  tube(b, [[0, 0.8, 0.0], [0, 0.785, 0.16], [0, 0.835, 0.34], [0, 0.875, 0.5], [0, 0.9, 0.62]], [[0.08, 0.03], [0.14, 0.045], [0.12, 0.05], [0.1, 0.045], [0.07, 0.03]], n, vinyl, { squash: 0.35, crease: 75 });
  tube(b, [[0, 0.74, 0.12], [0, 0.785, 0.4], [0, 0.85, 0.66], [0, 0.89, 0.83]], [[0.1, 0.05], [0.115, 0.07], [0.09, 0.055], [0.04, 0.02]], n, paint, { squash: 0.4, crease: 75 });
  // Fork, mudguard, bars, head lamp with its small screen.
  b.both(() => tube(b, [[0.095, R, zF], [0.095, 0.62, zF + 0.145], [0.085, 0.92, zF + 0.285]], far ? 0.03 : [0.026, 0.026, 0.02], near ? 8 : 3, steered(metal), fork));
  if (!far) {
    const guard = [];
    for (let i = 0; i <= (near ? 8 : 4); i++) { const t = -0.75 + (2.0 * i) / (near ? 8 : 4); guard.push([0, R + 0.335 * Math.cos(t), zF + 0.335 * Math.sin(t)]); }
    tube(b, guard, [...guard.keys()].map((i) => (i === 0 || i === guard.length - 1 ? [0.045, 0.01] : [0.075, 0.014])), near ? 8 : 5, steered(paint), { ...fork, crease: 80 });
    b.both(() => tube(b, [[0.064, R, zF], [0.07, R, zF]], near ? 0.135 : 0.13, near ? 20 : 8, { ...metal, move: MOVE.forkWheel }, { extra: [0, R, zF] }));
  }
  tube(b, [[0, 0.82, zF + 0.15], [0, 0.92, zF + 0.2], [0, 1.04, zF + 0.28]], [[0.09, 0.05], [0.125, 0.07], [0.08, 0.012]], n, steered(paint), { up: [0, 0, 1], ...fork, squash: 0.3, crease: 75 });
  ball(b, [0, 0.88, zF + 0.125], [0.085, 0.05, 0.035], near ? 14 : 6, near ? 8 : 3, steered(HEAD), fork);
  tube(b, [[-0.36, 1.0, -0.32], [-0.2, 1.03, -0.4], [0.2, 1.03, -0.4], [0.36, 1.0, -0.32]], 0.014, near ? 7 : 3, steered(black), fork);
  b.both(() => {
    const d = b.flip ? -1 : 1;
    tube(b, [[0.27, 1.017, -0.365], [0.4, 0.99, -0.3]], 0.02, near ? 8 : 4, steered(black), fork);
    ball(b, [0.17, 0.86, zF + 0.22], [0.03, 0.02, 0.03], near ? 8 : 4, near ? 5 : 3, steered(indicator(d)), fork);
    ball(b, [0.13, 0.8, 0.79], [0.03, 0.02, 0.03], near ? 8 : 4, near ? 5 : 3, indicator(d));
    if (!far) {
      tube(b, [[0.22, 1.03, -0.4], [0.3, 1.1, -0.41]], 0.006, 4, steered(black), fork);
      ball(b, [0.325, 1.12, -0.41], [0.06, 0.038, 0.014], near ? 10 : 6, near ? 6 : 3, steered(black), fork);
      tube(b, [[0.0, 0.8, 0.79], [0.12, 0.8, 0.79]], 0.008, 4, black);
    }
  });
  patch(b, { hand: 1, at: (p, q, off) => [p, q, 0.838 + off - Math.abs(p) * 0.3] }, rect(-0.06, 0.865, 0.06, 0.905), TAIL, { nu: 4, nv: 1, off: 0.012, skirt: far ? 0 : 0.02 });
  if (design?.livery === 'police') policeMoto(b, level, fork, zF);
  if (!far) {
    tube(b, [[0, 0.8, 0.7], [0, 0.66, 0.9]], [[0.05, 0.015], [0.06, 0.01]], 5, black);
    plate(b, [0, 0.62, 0.92]);
    riders(b, seats, level, { hands: [0.33, 1.02, -0.32], feet: [0.17, 0.4, 0.12], back: -0.22, white: design?.livery === 'police' });
  }
}

/** Cases with the lettering, a taller screen, blue lamps in front and one on a pole at the rear. */
function policeMoto(b, level, fork, zF) {
  const near = level === 'near' || level === 'hero'; const far = level === 'far';
  const navy = style({ mat: MAT.fixed, color: 0x16243f }); const coral = style({ mat: MAT.fixed, color: 0xe8603c });
  const blue = (d) => lens(d > 0 ? LAMP.sirenR : LAMP.sirenL, 0x2350c8);
  b.both(() => {
    const d = b.flip ? -1 : 1;
    box(b, [0.255, 0.66, 0.56], [0.17, 0.3, 0.42], far ? 0 : 0.035, paint, { taper: [0.94, 0.94] });
    ball(b, [0.135, 0.8, zF + 0.17], [0.035, 0.03, 0.04], near ? 10 : 4, near ? 6 : 3, steered(blue(d)), fork);
    if (far) return;
    const out = { hand: -1, at: (p, q, off) => [0.341 - Math.max(q - 0.52, 0) * 0.02 + off, q, p] };
    patch(b, out, rect(0.4, 0.55, 0.72, 0.68), navy, { nu: 1, nv: 1, off: 0.003 });
    patch(b, out, rect(0.4, 0.69, 0.72, 0.705), coral, { nu: 1, nv: 1, off: 0.003 });
    patch(b, out, rect(0.42, 0.585, 0.7, 0.645), { ...style({ mat: MAT.text, color: 0xffffff }), shade: 1 }, { nu: 1, nv: 1, off: 0.006 });
  });
  box(b, [0, 0.98, 0.74], [0.34, 0.2, 0.26], far ? 0 : 0.03, paint, { taper: [0.9, 0.88] });
  if (!far) {
    const back = { hand: 1, at: (p, q, off) => [p, q, 0.872 - Math.max(q - 0.9, 0) * 0.08 + off] };
    patch(b, back, rect(-0.13, 0.94, 0.13, 1.0), { ...style({ mat: MAT.text, color: 0x16243f }), shade: 1 }, { nu: 1, nv: 1, off: 0.003 });
    tube(b, [[0.13, 1.07, 0.8], [0.13, 1.42, 0.82]], 0.011, near ? 6 : 3, metal);
  }
  ball(b, [0.13, 1.46, 0.82], [0.035, 0.05, 0.035], near ? 10 : 4, near ? 7 : 3, blue(1));
}

function riders(b, seats, level, { hands, feet, back, white = false }) {
  seats.forEach((p, i) => {
    const h = i ? [0.2, p.y + 0.1, seats[0].z + 0.02] : hands;
    const f = i ? [0.19, 0.42, p.z + 0.02] : feet;
    occupant(b, p, i, level, { helmet: white ? 0xeceae4 : true, back: i ? 0.05 : back, hands: [h, [-h[0], h[1], h[2]]], feet: [f, [-f[0], f[1], f[2]]] });
  });
}

/** The three-wheeler: a small lofted tub with a canopy on posts. */
export function* buildTuk(b, entry, design, level) {
  const { dims, seats } = entry;
  const near = level === 'near' || level === 'hero';
  const far = level === 'far';
  const shell = new Shell(dims, design);
  const floor = style({ mat: MAT.interior, color: 0x2a2a2b });
  const under = style({ mat: MAT.under, color: 0x141415 });
  yield* shell.buildSteps(b, level === 'proxy' ? 'mid' : level, (row, n0, n1, y, cav) => (row === 'floor' || row === 'well' ? under : row === 'lip' ? black
    : cav && row !== 'side' && row !== 'ledge' ? floor : row === 'side' && y < 0.33 ? black : paint));
  const { z0 } = shell;
  const zF = -dims.wheelbase / 2; const zR = dims.wheelbase / 2;
  const rim = { kind: 'steel', color: 0xc4c7ca, rimR: 0.62, cap: true };
  wheel(b, 1, [0, dims.wheelRadius, zF], dims, { ...rim, both: true }, level);
  for (const s of [-1, 1]) {
    yield;
    b.flip = s < 0;
    wheel(b, s < 0 ? 2 : 3, [dims.trackR / 2, dims.wheelRadius, zR], dims, rim, level);
    b.flip = false;
  }
  yield;
  // Canopy: a shallow vault with a valance, in cloth of its own colour.
  const cloth = style({ mat: MAT.cloth, color: 0xf0e4c6 });
  const stripe = style({ mat: MAT.cloth, color: 0x2e6f86 });
  const nu = near ? 10 : far ? 3 : 5; const nv = near ? 11 : far ? 3 : 6;
  const vault = (off) => (i, j) => {
    const u = (i / nu) * 2 - 1; const v = j / nv;
    const w = 0.6 + 0.04 * Math.sin(v * Math.PI);
    return [u * w, dims.height - 0.1 * Math.abs(u) ** 2.6 - 0.05 * (2 * v - 1) ** 2 - off, 0.52 + v * 2.12 + z0];
  };
  const up = (f) => (i, j) => f(nu - i, j);
  b.chunk(60).grid(nu, nv, up(vault(0)), (i, j) => (j % 2 ? stripe : cloth));
  b.chunk(60).grid(nu, nv, vault(0.018), cloth);
  const rail = (u) => Array.from({ length: near ? 9 : 4 }, (_, j) => { const p = vault(0.012)(u > 0 ? nu : 0, (j / (near ? 8 : 3)) * nv); return p; });
  b.both(() => tube(b, rail(1), 0.017, near ? 7 : 3, black));
  for (const j of [0, nv]) tube(b, Array.from({ length: nu + 1 }, (_, i) => vault(0.012)(i, j)), 0.017, near ? 7 : 3, black);
  b.both(() => {
    const r = near ? 7 : 3;
    tube(b, [[0.43, 1.0, 0.36 + z0], [0.54, 1.66, 0.56 + z0]], 0.02, r, black);
    tube(b, [[0.59, 0.86, 1.32 + z0], [0.605, 1.7, 1.32 + z0]], 0.017, r, black);
    tube(b, [[0.585, 0.93, 2.5 + z0], [0.6, 1.66, 2.5 + z0]], 0.02, r, black);
  });
  yield;
  // Windscreen: flat glass in a frame.
  const g = b.chunk();
  const at = (x, t) => [x * (0.43 + 0.1 * t), 1.0 + 0.64 * t, 0.36 + 0.2 * t + z0];
  const pane = [[-1, 0.02], [1, 0.02], [1, 0.98], [-1, 0.98]].map(([x, t]) => g.v(...at(x, t)));
  g.quad(pane[1], pane[0], pane[3], pane[2], style({ mat: MAT.glass, color: 0x11181a, shade: near ? 0.98 : 0.8 }));
  tube(b, [at(-1, 0), at(1, 0)], 0.02, near ? 6 : 3, black);
  if (level === 'proxy') return;
  // Lamps.
  const F = end(shell, 'front', 0.74); const R = end(shell, 'rear', 0.7);
  const c = near ? { nu: 9, nv: 7 } : { nu: far ? 1 : 4, nv: far ? 1 : 3 };
  yield;
  yield* both(b, function* tukLamps() {
    if (!far) patch(b, F, rect(0.13, 0.63, 0.31, 0.81), chrome, { ...c, round: 1, off: 0.016, bulge: 0.02, skirt: 0.04 });
    yield;
    patch(b, F, rect(0.145, 0.645, 0.295, 0.795), HEAD, { ...c, round: 1, off: 0.026, bulge: 0.03 });
    yield;
    patch(b, R, rect(0.5, 0.56, 0.6, 0.74), TAIL, { ...c, round: 0.4, off: 0.016, bulge: 0.012, skirt: far ? 0 : 0.02 });
    yield;
    if (far) return;
    const d = b.flip ? -1 : 1;
    patch(b, F, rect(0.19, 0.54, 0.27, 0.59), indicator(d), { nu: 3, nv: 2, round: 0.7, off: 0.012, bulge: 0.012 });
    patch(b, R, rect(0.5, 0.48, 0.6, 0.54), indicator(d), { nu: 3, nv: 2, round: 0.5, off: 0.016, bulge: 0.008 });
    yield;
    box(b, [0.62, 1.2, 0.48 + z0], [0.1, 0.15, 0.03], near ? 0.012 : 0, black);
    tube(b, [[0.49, 1.24, 0.44 + z0], [0.6, 1.24, 0.47 + z0]], 0.008, 4, black);
    yield;
    ribbon(b, flank(shell), [[1.42, 0.83], [2.0, 0.85], [2.64, 0.84]], 0.03, stripe, { off: near ? 0.004 : 0.014, step: near ? 0.1 : 0.4 });
  });
  yield;
  patch(b, F, rect(-0.3, 0.44, 0.3, 0.49), chrome, { nu: near ? 12 : 4, nv: near ? 2 : 1, off: 0.03, bulge: 0.01, skirt: 0.03 });
  if (far) return;
  patch(b, R, rect(-0.17, 0.52, 0.17, 0.63), style({ mat: MAT.plate, color: 0xf2f2ee }), { nu: 3, nv: 1, off: 0.02 });
  patch(b, R, rect(-0.42, 0.7, 0.42, 0.86), style({ mat: MAT.grille, color: 0x141517 }), { nu: 6, nv: 1, off: near ? 0.004 : 0.014 });
  yield;
  patch(b, R, rect(-0.6, 0.34, 0.6, 0.42), chrome, { nu: 8, nv: 1, off: 0.03, bulge: 0.01, skirt: 0.03 });
  yield;
  // Handlebar, seats.
  steeringWheel(b, [0, 1.02, -0.62], 0.55, level, 0.15);
  tube(b, [[0, 1.0, -0.63], [0, 0.6, -0.82]], 0.025, near ? 8 : 4, black);
  const s = style({ mat: MAT.interior, color: 0x8a5a3a });
  const cc = near ? 0.045 : 0;
  box(b, [0, 0.6, -0.27], [0.44, 0.12, 0.38], cc, s);
  box(b, [0, 0.45, -0.27], [0.36, 0.2, 0.3], 0, floor);
  box(b, [0, 0.86, -0.04], [0.42, 0.34, 0.08], cc * 0.7, s, { map: tiltX(0.15) });
  const y = seats[1].y;
  box(b, [0, y - 0.13, 0.62], [1.06, 0.15, 0.46], cc, s);
  box(b, [0, y - 0.3, 0.64], [1.0, 0.22, 0.4], 0, floor);
  box(b, [0, y + 0.2, 0.93], [1.06, 0.5, 0.1], cc, s, { map: tiltX(0.2) });
  for (const [i, p] of seats.entries()) { yield; occupant(b, p, i, level, i ? { back: 0.2 } : { back: 0.06, hands: [[0.14, 1.03, -0.6], [-0.14, 1.03, -0.6]] }); }
}

export const TUK = {
  top: [[0, 0.72], [0.1, 0.86], [0.32, 1.0], [0.44, 1.02], [0.6, 1.0], [2.4, 0.95], [2.72, 0.9]],
  belt: [[0, 0.7], [0.3, 0.92], [0.6, 0.94], [0.74, 0.7], [1.2, 0.68], [1.36, 0.9], [2.4, 0.93], [2.72, 0.88]],
  clad: 0.33, cuts: [0.5, 0.6, 0.7, 0.8, 0.9], sill: [[0, 0.46], [0.5, 0.45], [0.92, 0.25], [2.72, 0.26]], plan: [[0, 0.42], [0.5, 0.52], [0.85, 0.64], [2.72, 0.66]],
  side: [[0, 0.92], [0.12, 0.965], [0.45, 1], [0.8, 0.99], [0.95, 0.96], [1, 0.93]], roof: 0.5, roofY: 1.1, ledge: 0.04, corner: 0.06, arch: 0.05,
  crown: [[0, 0.06], [0.6, 0.05], [2.72, 0.03]], arches: [false, true],
  front: { depth: 0.5, tip: 0.2, p: 2.0, topDepth: 0.16, topTip: 0.66, botDepth: 0.1, botTip: 0.5 },
  rear: { depth: 0.2, tip: 0.56, p: 2.4, topDepth: 0.08, topTip: 0.86, botDepth: 0.1, botTip: 0.32 },
  cavities: [{ from: 0.62, to: 2.32, floor: 0.34, inset: 0.035 }],
};
