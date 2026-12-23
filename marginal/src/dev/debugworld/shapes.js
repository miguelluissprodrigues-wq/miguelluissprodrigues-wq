/**
 * Simple shapes for `debugworld` instances: one mesh per prop type (from the prop table of
 * the manifest) and per tree form, and the instance matrices of a quadrant.
 * Prop frame: origin on the ground, front −Z, right +X. No DOM, runs in Node.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { Writer, rgb, shade } from './writer.js';

const STEEL = rgb('#6F777C');
const DARK = rgb('#3B3F42');
const WHITE = rgb('#F2F2EC');
const RED = rgb('#C4322B');
const BLUE = rgb('#2459A6');
const GLOW = rgb('#FFE9B0');
const WOOD = rgb('#8A6A4A');

/** Sign plate: convex outline `[x, y]` around height y, facing −Z, with a plain back. */
function plate(w, y, outline, colour) {
  const front = outline.map(([a, b]) => [-a, y + b, -0.07]);
  w.poly(front, colour);
  w.poly(outline.map(([a, b]) => [a, y + b, -0.05]), STEEL);
}
const disc = (r, n, turn = 0) => Array.from({ length: n }, (_, k) => {
  const a = turn + (2 * Math.PI * k) / n;
  return [Math.cos(a) * r, Math.sin(a) * r];
});

const PROPS = {
  lamp(w, { h }) {
    w.cylinder(0, 0, 0, h, 0.11, 0.07, 5, STEEL);
    w.box(0, h - 0.05, -0.7, 0.09, 0.09, 1.5, STEEL);
    w.box(0, h - 0.13, -1.35, 0.3, 0.1, 0.6, GLOW);
  },
  lampDouble(w, { h }) {
    w.cylinder(0, 0, 0, h, 0.14, 0.09, 5, STEEL);
    w.box(0, h - 0.05, 0, 0.1, 0.1, 3.4, STEEL);
    for (const s of [-1, 1]) w.box(0, h - 0.14, s * 1.6, 0.32, 0.1, 0.65, GLOW);
  },
  signal(w, { h }) {
    w.cylinder(0, 0, 0, h, 0.08, 0.08, 5, DARK);
    w.box(0, h - 0.45, -0.18, 0.34, 0.95, 0.24, DARK);
    ['#E0402E', '#E8B02E', '#3FB55A'].forEach((c, k) => w.box(0, h - 0.15 - 0.3 * k, -0.31, 0.2, 0.2, 0.03, rgb(c)));
  },
  signalPed(w, { h }) {
    w.cylinder(0, 0, 0, h, 0.06, 0.06, 5, DARK);
    w.box(0, h - 0.3, -0.14, 0.28, 0.6, 0.2, DARK);
    ['#E0402E', '#3FB55A'].forEach((c, k) => w.box(0, h - 0.16 - 0.28 * k, -0.25, 0.18, 0.18, 0.03, rgb(c)));
  },
  signStop(w, { h }) {
    w.cylinder(0, 0, 0, h, 0.04, 0.04, 4, STEEL);
    plate(w, h - 0.35, disc(0.42, 8, Math.PI / 8), RED);
  },
  signGiveWay(w, { h }) {
    w.cylinder(0, 0, 0, h, 0.04, 0.04, 4, STEEL);
    plate(w, h - 0.3, [[0, -0.5], [0.45, 0.28], [-0.45, 0.28]], RED);
    w.poly([[0, h - 0.62, -0.08], [-0.25, h - 0.17, -0.08], [0.25, h - 0.17, -0.08]], WHITE);
  },
  signCrossing(w, { h }) {
    w.cylinder(0, 0, 0, h, 0.04, 0.04, 4, STEEL);
    plate(w, h - 0.35, [[0.33, -0.33], [0.33, 0.33], [-0.33, 0.33], [-0.33, -0.33]], BLUE);
  },
  busStopPole(w, { h }) {
    w.cylinder(0, 0, 0, h, 0.04, 0.04, 4, STEEL);
    w.box(0, h - 0.3, -0.05, 0.5, 0.55, 0.06, rgb('#E0B83A'));
  },
  busShelter(w, { hx, hy, hz }) {
    const top = 2 * hy;
    w.box(0, top - 0.06, 0, 2 * hx, 0.12, 2 * hz, DARK);
    w.box(0, top / 2, hz - 0.04, 2 * hx, top - 0.4, 0.05, rgb('#A9C9D3'));
    for (const s of [-1, 1]) w.box(s * (hx - 0.05), top / 2, -hz + 0.1, 0.1, top, 0.1, DARK);
    w.box(0, 0.45, hz - 0.35, 2 * hx - 0.8, 0.08, 0.4, WOOD);
  },
  powerPole(w, { h }) {
    w.cylinder(0, 0, 0, h, 0.15, 0.1, 5, WOOD);
    w.box(0, h - 0.4, 0, 2, 0.12, 0.12, WOOD);
  },
  recycling(w, { hx, hy, hz }) {
    ['#2F8F4E', '#2C63B0', '#E2B92E'].forEach((c, k) => w.box(((k - 1) * 4 * hx) / 3, hy, 0, (4 * hx) / 3 - 0.1, 2 * hy, 2 * hz, rgb(c)));
  },
  hydrant(w, { r, h }) {
    w.cylinder(0, 0, 0, h, r, r * 0.8, 6, RED);
  },
  viewpoint(w, { hx, hy, hz }) {
    w.box(0, 2 * hy - 0.05, 0, 2 * hx, 0.1, 2 * hz, WOOD);
    for (const x of [-hx + 0.06, 0, hx - 0.06]) w.box(x, hy - 0.05, 0, 0.1, 2 * hy - 0.1, 0.1, WOOD);
  },
  bin(w, { r, h }) {
    w.cylinder(0, 0, 0, h, r * 0.85, r, 6, rgb('#3F6B52'));
  },
  bench(w, { hx, hy, hz }) {
    w.box(0, hy, 0, 2 * hx, 0.08, 2 * hz, WOOD);
    w.box(0, 2 * hy, hz - 0.04, 2 * hx, 0.35, 0.06, WOOD);
    for (const s of [-1, 1]) w.box(s * (hx - 0.15), hy / 2, 0, 0.08, hy, 2 * hz - 0.1, DARK);
  },
  bollard(w, { r, h }) {
    w.cylinder(0, 0, 0, h, r, r, 6, DARK);
  },
  table(w, { r, h }) {
    w.cylinder(0, 0, h - 0.05, h, r, r, 8, WHITE, { bottom: true });
    w.cylinder(0, 0, 0, h - 0.05, 0.05, 0.05, 4, DARK, { top: false });
  },
  boat(w) {
    hull(w, 6, 2.1, 0.85, WHITE, BLUE);
    w.box(0, 1.1, 0.5, 1.2, 0.7, 1.5, rgb('#D8DEE2'));
  },
  venueBoat(w, { hx, hy, hz }) {
    hull(w, 2 * hz, 2 * hx, hy, BLUE, WOOD);
    w.box(0, hy + 1, 0.8, 1.4 * hx, 2, hz, WHITE);
  },
};

/** Pointed hull: bow at −Z, waterline at y = 0. */
function hull(w, length, width, height, colour, deck) {
  const outline = (k, y) => [[0, y, -length / 2], [-width / 2 * k, y, -length / 8], [-width / 2 * k, y, length / 2 * k],
    [width / 2 * k, y, length / 2 * k], [width / 2 * k, y, -length / 8]];
  const top = outline(1, height);
  const low = outline(0.8, -0.35);
  low[0][2] *= 0.8;
  w.poly(top, deck);
  top.forEach((p, k) => {
    const n = (k + 1) % top.length;
    w.poly([low[k], low[n], top[n], p], colour);
  });
}

/** Mesh of a prop type; types without a drawing get their collider shape. */
export function propShape(type) {
  const w = new Writer();
  if (PROPS[type.name]) PROPS[type.name](w, type);
  else if (type.shape === 'box') w.box(0, type.hy, 0, 2 * type.hx, 2 * type.hy, 2 * type.hz, STEEL);
  else w.cylinder(0, 0, 0, type.h || 1, type.r || 0.2, type.r || 0.2, 6, STEEL);
  return w;
}

/** Tree forms, unit size: height 1, crown radius 1 (x and z), trunk radius about 0.06. */
const CROWN = [1, 1, 1];                            // the instance colour is the leaf colour
const TRUNK = rgb('#7A6048');
const FORMS = {
  umbrella: [[0.74, 0.55, 0.83, 1], [0.83, 1, 1, 0.35]],
  conifer: [[0.18, 0.55, 0.3, 1], [0.3, 1, 1, 0]],
  round: [[0.28, 0.5, 0.5, 1], [0.5, 1, 0.8, 0.9], [0.8, 0.9, 1, 0.3]],
  spread: [[0.42, 0.4, 0.62, 1], [0.62, 1, 0.86, 0.8], [0.86, 0.8, 1, 0.2]],
  column: [[0.04, 0.7, 0.25, 1], [0.25, 1, 1, 0.1]],
  shrub: [[0, 0.8, 0.45, 1], [0.45, 1, 1, 0.45]],
};

/** Names of the tree forms that have a shape. */
export const TREE_FORMS = [...Object.keys(FORMS), 'palm'];

/** Mesh of a tree form. `far`: the few-triangle version for distant quadrants. */
export function treeShape(form, far = false) {
  const w = new Writer();
  const n = far ? 4 : 7;
  if (form === 'palm') {
    w.cylinder(0, 0, 0, 0.93, 0.13, 0.08, far ? 3 : 5, TRUNK, { top: false });
    w.levels.fill(1);                               // keeps its own colour
    const fronds = far ? 4 : 9;
    for (let k = 0; k < fronds; k++) {
      const a = (2 * Math.PI * k) / fronds;
      const at = (r, y, o) => [Math.cos(a) * r + Math.sin(a) * o, y, -Math.sin(a) * r + Math.cos(a) * o];
      for (const side of [1, -1]) {                 // both faces
        const faces = [
          [at(0, 0.93, -0.04), at(0.55, 1, -0.2), at(0.55, 1, 0.2), at(0, 0.93, 0.04)],
          [at(0.55, 1, -0.2), at(1, 0.84, 0), at(0.55, 1, 0.2)],
        ];
        for (const f of faces) w.poly(side > 0 ? f : f.reverse(), CROWN);
      }
    }
    return w;
  }
  const crown = FORMS[form] || FORMS.round;
  if (form !== 'shrub') w.cylinder(0, 0, 0, crown[0][0] + 0.05, 0.065, 0.05, far ? 3 : 5, TRUNK, { top: false });
  w.levels.fill(1);
  const rings = far ? [[crown[0][0], 0.25, crown[0][2], 1], [crown[0][2], 1, 1, 0]] : crown;
  rings.forEach(([y0, r0, y1, r1], k) => w.cylinder(0, 0, y0, y1, r0, r1, n, shade(CROWN, 0.86 + (0.14 * k) / Math.max(1, rings.length - 1)),
    { top: k === rings.length - 1, bottom: k === 0 && !far }));
  return w;
}

const LEAF = {
  umbrellaPine: '#4F7A3E', maritimePine: '#4A7048', datePalm: '#6E9440', fanPalm: '#7B9A4C', plane: '#7FA64E',
  jacaranda: '#8E78C2', olive: '#8D9B72', cypress: '#3C5F3C', eucalyptus: '#7F9A7E', oak: '#58793C', citrus: '#5C9440',
  araucaria: '#3F6B49', tamarisk: '#94A47A', bougainvillea: '#C2378A',
};

const pos = new Vector3();
const scl = new Vector3();
const quat = new Quaternion();
const eul = new Euler();
const mat = new Matrix4();

/** Instance lists by key: `{ [key]: { matrices: number[], colours: number[] } }`. */
function push(lists, key, colour) {
  const l = lists[key] || (lists[key] = { matrices: [], colours: [] });
  mat.compose(pos, quat, scl);
  l.matrices.push(...mat.elements);
  l.colours.push(colour[0], colour[1], colour[2]);
}

/** Instances of the placed trees of quadrant q, by tree form. */
export function treeInstances(world, data, q, value) {
  const t = data.trees;
  const lists = {};
  for (let i = t.qStart[q]; i < t.qStart[q + 1]; i++) {
    const s = world.classes.treeSpecies[t.species[i]];
    const x = t.xz[2 * i];
    const z = t.xz[2 * i + 1];
    const r = value('debugworld.tree', Math.round(x * 10), Math.round(z * 10));
    pos.set(x, t.y[i] - 0.1, z);
    quat.setFromEuler(eul.set(0, r * 2 * Math.PI, 0));
    scl.set(s.crownR * t.scale[i], s.height * t.scale[i], s.crownR * t.scale[i]);
    push(lists, TREE_FORMS.includes(s.form) ? s.form : 'round', rgb(LEAF[s.name] || '#6E8F4A', 0.88 + 0.24 * r));
  }
  return lists;
}

const PLAIN = [1, 1, 1];

/** Instances of the props of quadrant q, by type name. */
export function propInstances(world, data, q) {
  const p = data.props;
  const lists = {};
  scl.set(1, 1, 1);
  for (let i = p.qStart[q]; i < p.qStart[q + 1]; i++) {
    const x = p.xz[2 * i];
    const z = p.xz[2 * i + 1];
    // Props without an explicit height stand on the pavement where there is one.
    const onGround = Math.abs(p.y[i] - world.heightAt(x, z)) < 0.01;
    pos.set(x, p.y[i] + (onGround ? world.classes.surface[world.surfaceAt(x, z)].raise : 0), z);
    quat.setFromEuler(eul.set(0, -p.heading[i], 0));
    push(lists, world.classes.propType[p.type[i]].name, PLAIN);
  }
  return lists;
}
