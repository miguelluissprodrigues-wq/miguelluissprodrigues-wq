/** Churches and chapels: whitewashed bodies, stone-edged fronts, bell towers. */
import { C, KIND, L, look } from './looks.js';
import { edge, frontEdge, on, outsideBy, rect, safeInset, simplify } from './shape.js';
import { cross, door, doubleDoor, facades, lantern, parapetRoof, quiet, storeys, tiledRoof } from './parts.js';
import { SIGNS } from './signs.js';

/** Bell tower standing inside the footprint; its front face lies at z = 0 of the present frame, x is its middle. */
function tower(k, x, t, H, { rise = 7, cap = 'spire', wall, foot }) {
  const z = t / 2;
  const top = H + rise;
  k.box(wall, x, foot, z, t, top - foot, t, { cap: L.trim });
  const belfry = top - 3.6;
  if (k.detail) {
    quiet(k, () => {
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(L.limestone, x + a * (t / 2 - 0.2), foot, z + b * (t / 2 - 0.2), 0.5, top - foot, 0.5);
    });
  }
  k.box(L.trim, x, belfry - 0.7, z, t + 0.35, 0.28, t + 0.35, { base: L.trim });
  k.box(L.trim, x, top - 0.1, z, t + 0.55, 0.34, t + 0.55, { base: L.trim });
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    k.pushFrame(x + Math.sin(a) * (t / 2 + 0.02), belfry, z - Math.cos(a) * (t / 2 + 0.02), a);
    quiet(k, () => door(k, 0, 0, t * 0.36, 2.6, { arch: true, leaf: L.dark, f: 0.2, out: 0.1 }));
    if (k.detail > 1) {
      const bell = look(KIND.PAINT, '#7a5a34');
      quiet(k, () => {
        k.tube(bell, 0, 0.9, -0.12, 0.36, 0.2, 0.62, 8);
        k.box(L.wood, 0, 1.52, -0.12, t * 0.34, 0.12, 0.12);
      });
    }
    k.popFrame();
  }
  const y = top + 0.24;
  if (cap === 'dome') {
    k.tube(L.trim, x, y, z, t * 0.4, t * 0.4, 0.5, 8, { smooth: false });
    k.dome(look(KIND.PLAIN, '#e4ddcc', { seed: 8 }), x, y + 0.5, z, t * 0.4, t * 0.46, 8, k.detail ? 5 : 2);
    k.tube(L.limestone, x, y + 0.45 + t * 0.46, z, 0.24, 0.12, 0.8, 6);
    if (k.detail) quiet(k, () => cross(k, x, y + 1.2 + t * 0.46, z, 1.1, L.iron, 0.07));
  } else {
    k.tube(cap === 'tiles' ? L.tile : look(KIND.PLAIN, '#ded6c4', { seed: 8 }), x, y, z, t * 0.62, 0.05, t * (cap === 'tiles' ? 0.55 : 1.05), 4, { smooth: false, turn: Math.PI / 4 });
    if (k.detail) quiet(k, () => cross(k, x, y + t * (cap === 'tiles' ? 0.5 : 1.0), z, 1.2, L.iron, 0.07));
  }
  if (k.detail > 1) for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.tube(L.limestone, x + a * t * 0.46, y, z + b * t * 0.46, 0.18, 0.04, 0.9, 5);
}

/**
 * Traditional church. `towers`: 0, 1 (left) or 2; `cap` of the towers; `bell`: a small bell gable instead; `azulejo`: tiled
 * panels on the front; `rise`: height of the towers above the eave.
 */
export const church = ({ towers: wanted = 1, cap = 'spire', bell = false, azulejo = false, rise = 6.5, tint = '#f5f2ea', pitch = 0.6 } = {}) => function* (k, s) {
  const { H } = s;
  const wall = look(KIND.PLAIN, tint, { seed: s.seed });
  const ring = s.rings[0];
  const front = frontEdge(ring, 4);
  const e = edge(ring, front);
  const back = ring.map((_, i) => edge(ring, i).nz > 0.97 && edge(ring, i).l > 3);
  const still = [ring.map((_, i) => i === front || back[i])];
  const floor = Math.max(s.ground.max, 0) * 0.6 + 0.1;
  facades(k, ring, s.party[0], { y0: floor, n: 1, h: H - floor - 0.6, top: H, pattern: 'church', bay: 5.2, margin: 1.4, wall, seed: s.seed },
    (d, i) => (i === front ? { bay: 1e3 } : d.l < 7 ? { bay: 1e3 } : null));
  yield;
  if (k.detail) {
    quiet(k, () => {
      for (let i = 0; i < ring.length; i++) if (i !== front) k.band(L.limestone, [ring[i], ring[(i + 1) % ring.length]], floor - 0.5, floor + 0.55, 0.06, { closed: false });
      k.band(L.trim, ring, H - 0.32, H, 0.16);
    });
  }
  tiledRoof(k, s.rings, H, { pitch, over: 0.35, maxRise: 5.5, still, wall });
  yield;

  // The front: a screen wall before the gable, between the towers.
  const ground = s.ground.at((e.p[0] + e.q[0]) / 2 + e.nx * 1.5, (e.p[1] + e.q[1]) / 2 + e.nz * 1.5);
  const mid = on(e, e.l / 2, 0.02);
  k.pushFrame(mid[0], 0, mid[1], Math.atan2(e.nx, -e.nz));
  const w = e.l;
  // Towers stand only where the footprint has room for them behind the front.
  let deep = Math.min(5.4, w * (wanted > 1 ? 0.25 : 0.32));
  const fits = (a) => [0.1, deep - 0.1].every((d) => outsideBy(ring, ...on(e, a, -d)) < 0.8);
  const stand = () => fits(deep) && fits(0.1) && (wanted < 2 || (fits(w - deep) && fits(w - 0.1)));
  while (!stand() && deep > 3.2) deep -= 0.2;
  const towers = stand() ? wanted : 0;
  const t = towers ? deep : 0;
  const x0 = -w / 2 + (towers > 1 ? t : 0);
  const x1 = w / 2 - t;                               // the lone tower stands at the left hand of who looks at the front
  const cx = (x0 + x1) / 2;
  const span = x1 - x0;
  s.enter(e, 1.8, e.l / 2 - cx);                     // x runs against the edge
  const top = H + (towers ? 0.9 : 0.5);
  const foot = Math.min(ground, 0) - 0.8;
  k.prism(wall, rect(cx, 0.25, span, 0.5), foot, top, { cap: L.trim });
  for (let i = 0; i < towers; i++) tower(k, i ? -w / 2 + t / 2 : w / 2 - t / 2, t, H, { rise, cap, wall, foot });
  yield;

  // Pediment with shoulders.
  const p = span * 0.5;
  const g = Math.min(span * 0.34, 3.6);
  const line = [[-p, 0], [-p, 0.5], [-p * 0.72, 0.62], [-p * 0.5, g * 0.55], [-p * 0.2, g * 0.9], [0, g], [p * 0.2, g * 0.9], [p * 0.5, g * 0.55], [p * 0.72, 0.62], [p, 0.5], [p, 0]];
  k.face(wall, [[0, 0], ...line].map(([a, b]) => [cx + a, top + b, 0]));
  k.face(wall, [[0, 0], ...line.slice().reverse()].map(([a, b]) => [cx + a, top + b, 0.5]));
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    if (Math.abs(b[0] - a[0]) < 1e-3) continue;
    // Coping: top and a lip in front.
    const lip = (q, z, y = 0) => [cx + q[0], top + q[1] + y, z];
    k.face(L.trim, [lip(a, 0.55, 0.14), lip(b, 0.55, 0.14), lip(b, -0.16, 0.14), lip(a, -0.16, 0.14)].reverse());
    k.face(L.trim, [lip(b, -0.16, -0.12), lip(a, -0.16, -0.12), lip(a, -0.16, 0.14), lip(b, -0.16, 0.14)]);
  }
  if (!bell) cross(k, cx, top + g, 0.25, 1.7, L.limestone, 0.16);
  yield;

  const floorY = Math.max(ground, 0) + (k.detail ? 0.34 : 0);
  const dw = Math.min(2.3, span * 0.27);
  const dh = Math.min(3.9, (H - floorY) * 0.5);
  door(k, cx, floorY, dw, dh, { leaf: look(KIND.WOOD, tint === '#f5f2ea' ? '#2d5a48' : '#6b2f25'), f: 0.32, out: 0.16, steps: 2 });
  if (k.detail) {
    // The plinth of the front, on both sides of the door.
    const plinth = Math.max(floor + 0.55, ground + 0.5);
    quiet(k, () => { for (const [a, b] of [[-w / 2, cx - dw / 2 - 0.34], [cx + dw / 2 + 0.34, w / 2]]) k.box(L.limestone, (a + b) / 2, foot, 0.05, b - a, plinth - foot, 0.24); });
    quiet(k, () => {
      const y = floorY + dh + 0.35;
      k.box(L.trim, cx, y, -0.12, dw + 1.3, 0.24, 0.5, { base: L.trim });
      k.gable(L.trim, cx, y + 0.24, -0.1, dw + 1.0, 0.36, 0.7, { over: 0.06, wall: L.trim });
      for (const x of [x0 + 0.3, x1 - 0.3]) k.box(L.limestone, x, foot, -0.02, 0.6, top - foot, 0.18);
      k.box(L.trim, cx, top - 0.14, -0.04, span + 0.2, 0.32, 0.46, { base: L.trim });
    });
    const wy = floorY + dh + 1.6;
    const room = top - wy - 0.5;
    const pane = look(KIND.GLASS, C.glass, { a: 46 });
    quiet(k, () => {
      if (room > 1.5) for (const x of span > 8 ? [-span * 0.27, 0, span * 0.27] : [0]) door(k, cx + x, wy, 1.05, Math.min(room, 2.1), { arch: true, leaf: pane, f: 0.2, out: 0.12 });
      if (g > 1.6) k.tube(L.limestone, cx, top + g * 0.36, 0.05, 0.02, 0.02, 0.01, 4);
      const n = 12;
      const r = Math.min(0.62, g * 0.2);
      if (g > 1.4) {
        const disc = (q, z) => Array.from({ length: n }, (_, i) => [cx - Math.cos((i * 2 * Math.PI) / n) * q, top + g * 0.45 + Math.sin((i * 2 * Math.PI) / n) * q, z]).reverse();
        k.face(L.limestone, disc(r + 0.2, -0.05).reverse());
        k.face(L.dark, disc(r, -0.08).reverse());
      }
    });
    if (azulejo) for (const x of [-1, 1]) if (span > 6) k.board(SIGNS.panel, cx + x * (dw / 2 + (span - dw) * 0.24), floorY + 1.95, -0.05, 1.35, 2.02, {});
    if (bell) {
      quiet(k, () => {
        for (const x of [-0.75, 0.75]) k.box(wall, cx + x, top + g - 0.35, 0.25, 0.45, 2.1, 0.6);
        k.box(L.trim, cx, top + g + 1.75, 0.25, 2.2, 0.24, 0.75, { base: L.trim });
        k.gable(L.trim, cx, top + g + 1.99, 0.25, 2.0, 0.7, 0.55, { over: 0.05, wall: L.trim });
        k.tube(look(KIND.PAINT, '#7a5a34'), cx, top + g + 0.55, 0.25, 0.4, 0.2, 0.7, 8);
        cross(k, cx, top + g + 2.5, 0.25, 1.0, L.iron, 0.07);
      });
    }
    for (const x of [-1, 1]) lantern(k, cx + x * (dw / 2 + 0.85), floorY + 2.3, -0.36, { strength: 2.2 });
    // Floodlight from below: a soft wash on the front.
    k.glow(cx, floorY + 1.2, -1.2, { color: [1, 0.78, 0.5], size: 3.4, strength: 0.5 });
  }
  k.popFrame();
};

/** A church of our time: white slabs, a tall slotted front, a free-standing blade with a bell. */
export function* modernChurch(k, s) {
  const { H } = s;
  const wall = look(KIND.PLAIN, '#f6f5f0', { seed: s.seed });
  const ring = simplify(s.rings[0], 0.3, 0.02);
  const f = frontEdge(ring, 14);
  const low = Math.max(H - 3.4, s.ground.max + 3.2);
  facades(k, ring, null, { y0: Math.max(low - 6.4, 0), n: 1, h: 6, top: low, pattern: 'slot', bay: 4.4, margin: 2.2, wall, seed: 3 },
    (e, i) => (i === f ? { pattern: 'curtain', bay: 2.4, margin: 1, y0: Math.max(s.ground.at(...on(e, e.l / 2, 1)), 0), h: 4.2 } : null));
  parapetRoof(k, [ring], low, 0.5, { wall, coping: L.paintWhite });
  yield;
  // The nave rises from the middle as a tall slab open to the light at both ends.
  const nave = safeInset(ring, 6);
  for (let i = 0; i < nave.length; i++) storeys(k, edge(nave, i), { foot: low - 0.2, y0: low + 0.6, n: 1, h: H - low + 1.6, top: H + 3, pattern: 'slot', bay: 2.6, margin: 1.5, wall, seed: i });
  parapetRoof(k, [nave], H + 3, 0.4, { wall, coping: L.paintWhite });
  yield;
  const e = edge(ring, f);
  const m = on(e, Math.min(e.l * 0.2, 3), -1.4);
  k.pushFrame(m[0], 0, m[1], Math.atan2(e.nx, -e.nz));
  k.box(wall, 0, -1, 0, 0.8, H + 13, 2.6);
  k.box(wall, 1.7, H + 7.2, 0, 2.7, 0.6, 2.6);
  k.box(wall, 2.9, -1, 0, 0.5, H + 9.3, 2.6);
  if (k.detail) {
    quiet(k, () => {
      k.tube(look(KIND.PAINT, '#8a6a3c'), 1.55, H + 5.6, 0, 0.7, 0.36, 1.2, 10);
      k.rod(L.iron, [1.55, H + 6.8, 0], [1.55, H + 7.3, 0], 0.1);
      cross(k, 0, H + 12, 0, 3, L.iron, 0.12);
    });
  }
  k.popFrame();
  s.enter(e, 1.8);
  const d = on(e, e.l / 2, 0.8);
  k.pushFrame(d[0], Math.max(s.ground.at(d[0], d[1]), 0), d[1], Math.atan2(e.nx, -e.nz));
  k.box(L.paintWhite, 0, 3.1, 0.4, Math.min(e.l * 0.7, 9), 0.25, 2.2, { base: L.paintWhite });
  k.glow(0, 2.9, 0, { size: 2.4, strength: 1.6 });
  k.pushFrame(0, 0, 0.72, 0);                        // in the plane of the glass front
  doubleDoor(k, 0, 0, 2.2, 2.6, { leaf: look(KIND.WOOD, '#8a6242', { seed: 4 }), frame: L.iron, f: 0.1 });
  k.popFrame();
  k.popFrame();
}
