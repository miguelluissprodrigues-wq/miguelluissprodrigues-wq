/**
 * The weapons as small models, drawn by numbers: generic shapes of our own, no markings. Barrel along −Z, up +Y, the palm at the origin; metres.
 * One geometry a weapon, vertex colours, one material for all. `partsOf` is three-free enough to be tested in Node.
 */
import { BoxGeometry, BufferAttribute, Color, CylinderGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const STEEL = 0x2b2f35; const DARK = 0x17191c; const EDGE = 0x5a626b; const WOOD = 0x6f4427; const WALNUT = 0x4e2f1c; const SAND = 0x8a7c5c; const BRASS = 0xb98a3a; const BONE = 0xcfc6ae; const TEAL = 0x2c5a5c;

/** [w, h, d, x, y, z, colour, pitch?] a box; ['c', r, length, x, y, z, colour, r2?] a cylinder along Z; ['r', …] lying across. */
const SHAPES = {
  baton: { muzzle: [0, 0, -0.42], parts: [['c', 0.016, 0.17, 0, 0, 0, DARK], ['c', 0.02, 0.02, 0, 0, 0.09, EDGE], ['c', 0.0125, 0.36, 0, 0, -0.26, STEEL], ['c', 0.019, 0.02, 0, 0, -0.09, EDGE], ['c', 0.0155, 0.025, 0, 0, -0.44, EDGE]] },
  // Lince: a rounded slide with a stepped nose, bone grips.
  pistol: { muzzle: [0, 0.062, -0.165], eject: [0.02, 0.07, -0.03], parts: [
    [0.027, 0.034, 0.185, 0, 0.066, -0.062, STEEL], [0.023, 0.012, 0.16, 0, 0.088, -0.056, EDGE], ['c', 0.0085, 0.03, 0, 0.062, -0.158, DARK], [0.025, 0.02, 0.13, 0, 0.041, -0.055, DARK],
    [0.028, 0.105, 0.044, 0, -0.012, 0.012, DARK, 0.22], [0.032, 0.078, 0.03, 0, -0.012, 0.012, BONE, 0.22], [0.008, 0.006, 0.05, 0, 0.004, -0.05, STEEL], [0.008, 0.035, 0.006, 0, 0.02, -0.075, STEEL], [0.006, 0.02, 0.006, 0, 0.022, -0.045, EDGE], [0.005, 0.01, 0.008, 0, 0.098, -0.128, BONE],
  ] },
  // Tágide: a drum in an open frame, a ribbed barrel over a full rod.
  revolver: { muzzle: [0, 0.07, -0.245], parts: [
    ['c', 0.0115, 0.17, 0, 0.07, -0.165, EDGE], [0.012, 0.012, 0.16, 0, 0.086, -0.16, STEEL], ['c', 0.008, 0.12, 0, 0.049, -0.14, STEEL], ['c', 0.0235, 0.05, 0, 0.058, -0.05, EDGE], [0.018, 0.014, 0.085, 0, 0.09, -0.045, STEEL], [0.018, 0.014, 0.085, 0, 0.03, -0.045, STEEL],
    [0.02, 0.07, 0.022, 0, 0.055, -0.01, STEEL], [0.026, 0.095, 0.036, 0, -0.018, 0.016, WALNUT, 0.34], [0.028, 0.02, 0.046, 0, -0.062, 0.034, WALNUT, 0.34], [0.008, 0.026, 0.01, 0, 0.09, 0.012, EDGE, -0.5], [0.008, 0.006, 0.05, 0, 0.004, -0.035, STEEL], [0.005, 0.02, 0.006, 0, 0.018, -0.035, EDGE], [0.004, 0.014, 0.01, 0, 0.096, -0.235, BONE],
  ] },
  // Zangão: a short square body, the magazine before the grip, a wire stock.
  smg: { muzzle: [0, 0.062, -0.29], eject: [0.026, 0.07, -0.06], parts: [
    [0.042, 0.052, 0.25, 0, 0.062, -0.085, TEAL], [0.03, 0.012, 0.22, 0, 0.094, -0.085, DARK], ['c', 0.0165, 0.07, 0, 0.062, -0.24, DARK], ['c', 0.009, 0.02, 0, 0.062, -0.282, EDGE], [0.024, 0.15, 0.034, 0, -0.03, -0.095, DARK, -0.09], [0.034, 0.03, 0.05, 0, 0.026, -0.095, DARK],
    [0.028, 0.1, 0.038, 0, -0.012, 0.012, DARK, 0.2], [0.008, 0.007, 0.19, -0.017, 0.07, 0.13, EDGE], [0.008, 0.007, 0.19, 0.017, 0.07, 0.13, EDGE], [0.044, 0.085, 0.01, 0, 0.045, 0.226, DARK], [0.008, 0.02, 0.012, 0, 0.11, -0.19, EDGE], [0.02, 0.016, 0.012, 0, 0.108, 0.02, DARK],
  ] },
  // Trovão: a thick tube over a thin one, a ribbed fore-end of wood.
  shotgun: { muzzle: [0, 0.066, -0.6], eject: [0.025, 0.06, -0.08], parts: [
    [0.042, 0.062, 0.22, 0, 0.054, -0.055, STEEL], ['c', 0.0135, 0.46, 0, 0.066, -0.375, STEEL], ['c', 0.0115, 0.38, 0, 0.036, -0.34, DARK], [0.044, 0.044, 0.15, 0, 0.036, -0.3, WOOD], [0.047, 0.03, 0.008, 0, 0.036, -0.26, WALNUT], [0.047, 0.03, 0.008, 0, 0.036, -0.3, WALNUT], [0.047, 0.03, 0.008, 0, 0.036, -0.34, WALNUT],
    [0.03, 0.09, 0.05, 0, -0.006, 0.022, WALNUT, 0.5], [0.034, 0.075, 0.21, 0, 0.012, 0.16, WOOD, -0.14], [0.036, 0.105, 0.02, 0, -0.004, 0.268, DARK, -0.14], [0.008, 0.007, 0.06, 0, 0.004, -0.045, STEEL], [0.006, 0.01, 0.006, 0, 0.086, -0.59, BRASS],
  ] },
  // Serra: a slim barrel, a sand-coloured shroud, the magazine close to the grip.
  rifle: { muzzle: [0, 0.066, -0.66], eject: [0.026, 0.07, -0.06], parts: [
    [0.04, 0.058, 0.24, 0, 0.058, -0.06, STEEL], ['c', 0.0095, 0.34, 0, 0.066, -0.46, STEEL], ['c', 0.015, 0.06, 0, 0.066, -0.63, DARK], [0.044, 0.046, 0.22, 0, 0.058, -0.285, SAND], [0.046, 0.008, 0.18, 0, 0.072, -0.285, DARK], [0.026, 0.13, 0.055, 0, -0.026, -0.09, DARK, -0.16],
    [0.028, 0.1, 0.04, 0, -0.012, 0.014, DARK, 0.26], [0.036, 0.05, 0.18, 0, 0.05, 0.145, SAND], [0.036, 0.03, 0.1, 0, 0.018, 0.19, SAND, 0.2], [0.038, 0.12, 0.02, 0, 0.026, 0.24, DARK], [0.012, 0.03, 0.02, 0, 0.1, -0.36, DARK], [0.024, 0.026, 0.09, 0, 0.106, -0.04, DARK], ['c', 0.012, 0.012, 0, 0.108, -0.09, TEAL], [0.008, 0.007, 0.06, 0, 0.004, -0.04, STEEL],
  ] },
};

/** `{ muzzle, eject, length }` of a weapon in its own frame. */
export function anatomy(id) {
  const s = SHAPES[id];
  return s ? { muzzle: s.muzzle, eject: s.eject ?? null } : null;
}

function paint(g, colour) {
  const c = new Color(colour); const n = g.attributes.position.count; const a = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { a[3 * i] = c.r; a[3 * i + 1] = c.g; a[3 * i + 2] = c.b; }
  g.setAttribute('color', new BufferAttribute(a, 3)); g.deleteAttribute('uv');
  return g;
}

/** @returns {import('three').BufferGeometry} */
export function weaponGeometry(id) {
  const s = SHAPES[id];
  if (!s) return null;
  const list = s.parts.map((p) => {
    if (p[0] === 'c') { const [, r, l, x, y, z, colour] = p; const g = new CylinderGeometry(r, r, l, 10); g.rotateX(Math.PI / 2); g.translate(x, y, z); return paint(g, colour); }
    const [w, h, d, x, y, z, colour, pitch = 0] = p; const g = new BoxGeometry(w, h, d); if (pitch) g.rotateX(-pitch); g.translate(x, y, z); return paint(g, colour);
  });
  const g = mergeGeometries(list);
  for (const q of list) q.dispose();
  return g;
}

/** What a weapon lies in when it is found: a flat case with a coloured band. `kind`: 'case' | 'armour'. */
export function caseGeometry(kind = 'case') {
  const list = kind === 'armour'
    ? [paint(new BoxGeometry(0.46, 0.09, 0.4).translate(0, 0.06, 0), 0x24406e), paint(new BoxGeometry(0.14, 0.1, 0.12).translate(-0.17, 0.06, -0.24), 0x24406e), paint(new BoxGeometry(0.14, 0.1, 0.12).translate(0.17, 0.06, -0.24), 0x24406e), paint(new BoxGeometry(0.47, 0.05, 0.05).translate(0, 0.085, 0.06), BONE)]
    : [paint(new BoxGeometry(0.62, 0.11, 0.3).translate(0, 0.055, 0), 0x23303a), paint(new BoxGeometry(0.63, 0.02, 0.31).translate(0, 0.062, 0), EDGE), paint(new BoxGeometry(0.08, 0.116, 0.306).translate(0.16, 0.056, 0), 0xc4683f), paint(new BoxGeometry(0.14, 0.025, 0.03).translate(0, 0.06, 0.17), DARK)];
  const g = mergeGeometries(list); for (const q of list) q.dispose();
  return g;
}
