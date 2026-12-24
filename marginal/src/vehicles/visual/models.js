/**
 * From a catalogue id to geometry: the levels of detail of every vehicle, built on demand.
 * Three-free, so the tests measure in Node exactly what the game draws.
 */
import { VEHICLES } from '../../content/vehicles.js';
import { buildCar, carCockpit } from './car.js';
import { LIVERIES, designOf } from './designs.js';
import { MACHINE_COCKPITS, TUK, buildMoto, buildScooter, buildTuk } from './machines.js';
import { Builder, LAMP, MAT, box, style } from './mesh.js';
import { Shell } from './shell.js';

/** Levels of detail, nearest first. `hero` is a finer `near` for the one vehicle the camera is closest to. */
export const LEVELS = ['near', 'mid', 'far', 'box', 'hero'];

/** Name of the model of a type in a livery. Throws a RangeError for a livery that the type does not have. */
export function modelName(id, livery) {
  entryOf(id);
  if (!livery) return id;
  if (!Object.hasOwn(LIVERIES, livery) || !LIVERIES[livery].includes(id)) throw new RangeError(`no livery '${livery}' for ${id}`);
  return `${id}:${livery}`;
}

/** Catalogue entry of a type or of a model name (`id:livery`); throws a RangeError for anything the catalogue does not have. */
export function entryOf(name) {
  const id = typeof name === 'string' ? name.split(':', 1)[0] : name;
  if (!Object.hasOwn(VEHICLES, id)) throw new RangeError('unknown vehicle type: ' + id);
  return VEHICLES[id];
}

const cockpits = new Map();

/**
 * Driver's place of a type, vehicle frame, metres and radians: `{ hip: { x, y, z }, floor (height),
 * wheel: { x, y, z, radius, tilt } }` with the hub of the steering wheel, or the middle of the handlebar.
 * Shared and read-only.
 */
export function cockpitOf(id) {
  if (!cockpits.has(id)) {
    const entry = entryOf(id);
    const { x, y, z } = entry.seats[0];
    cockpits.set(id, { hip: { x, y, z }, ...(MACHINE_COCKPITS[id] ?? carCockpit(new Shell(entry.dims, designOf(id)), entry, designOf(id))) });
  }
  return cockpits.get(id);
}

const MACHINES = { scooter_a: buildScooter, moto_a: buildMoto, tuk_a: buildTuk };

function* build(id, level) {
  const entry = entryOf(id);
  const make = MACHINES[id.split(':', 1)[0]];
  const b = new Builder();
  b.layered = level === 'near' || level === 'hero';
  if (level !== 'proxy') contactShadow(b, entry.dims);
  if (level !== 'proxy' && level !== 'box') roadLight(b, entry.dims);
  if (level === 'box') boxes(b, id, entry);
  else if (make) yield* make(b, entry, id === 'tuk_a' ? TUK : designOf(id), level === 'proxy' && id !== 'tuk_a' ? 'mid' : level);
  else yield* buildCar(b, entry, designOf(id), level);
  const m = yield* b.finishSteps();
  // Paint needs no place on a pane: the third number is how hard a spot was hit, for `damage.js`.
  for (let i = 0; i < m.mat.length; i += 4) if (m.mat[i] < 2 && !m.mat[i + 2]) m.extra[(i / 4) * 3 + 2] = 0;
  return m;
}

/** A soft dark patch on the ground; the shader shapes it. First in the index, under everything else. */
function contactShadow(b, d) {
  const k = b.chunk();
  const s = style({ mat: MAT.blob, color: 0 });
  const w = d.trackR ? d.width / 2 + 0.3 : 0.4;
  const z0 = -(d.wheelbase / 2 + d.overhangF) - 0.3; const z1 = z0 + d.length + 0.6;
  k.quad(k.v(-w, 0.012, z1, 0, 0), k.v(w, 0.012, z1, 1, 0), k.v(w, 0.012, z0, 1, 1), k.v(-w, 0.012, z0, 0, 1), s);
}

/**
 * What the head lamps throw on the road, for vehicles without a light of the pool: a strip that rises with the distance, so
 * that a road which is not quite even does not swallow it. The shader draws the cones; they add light and cover nothing.
 */
function roadLight(b, d) {
  const k = b.chunk(80);
  const s = style({ mat: MAT.beam, color: 0 });
  const z = -(d.wheelbase / 2 + d.overhangF) - 0.15;
  const n = 5;
  k.grid(1, n, (i, j) => { const t = j / n; const w = 1.5 + 3.2 * t; return [(i * 2 - 1) * w, 0.03 + 0.12 * t, z - 24 * t, i, t]; }, s);
}

/** Two or three boxes: what is left of a car beyond a few hundred metres. */
function boxes(b, id, entry) {
  const d = entry.dims;
  const z0 = -(d.wheelbase / 2 + d.overhangF);
  const paint = style({ mat: MAT.paint });
  const glass = style({ mat: MAT.glass, color: 0x11181a, shade: 0 });
  const lamp = (which, color) => style({ mat: MAT.lens, lamp: which, color });
  if (d.trackR === 0) {
    box(b, [0, d.height * 0.42, 0], [0.26, d.height * 0.5, d.length * 0.8], 0, paint);
    box(b, [0, d.height * 0.68, z0 + 0.12], [0.16, 0.12, 0.05], 0, lamp(LAMP.head, 0xdde4e8));
    box(b, [0, d.height * 0.55, z0 + d.length - 0.05], [0.14, 0.08, 0.05], 0, lamp(LAMP.tail, 0x8e1414));
    return;
  }
  const shell = new Shell(d, designOf(id) ?? TUK);
  const mid = shell.section(d.length * 0.5);
  const y0 = mid.yb; const belt = shell.section(d.length * 0.3).ys;
  box(b, [0, (y0 + belt) / 2, z0 + d.length / 2], [d.width * 0.96, belt - y0, d.length * 0.97], 0, paint, { taper: [0.96, 0.97] });
  const design = designOf(id) ?? { screen: [0.4, 0.7] };
  const s = design.screen ?? [1.5, 1.8];
  const a = (s[0] + s[1]) / 2; const e = design.open ? 2.95 : design.bed ? 3.44 : design.backlight ? (design.backlight[0] + design.backlight[1]) / 2 : d.length - 0.06;
  const cloth = id === 'tuk_a';
  const h = design.open ? 0.1 : d.height - belt;
  const w = (shell.section(d.length * 0.5).xB + (design.roof ?? 0.6)) * 0.98;
  box(b, [0, belt + h * 0.42, z0 + (a + e) / 2], [w, h * 0.84, e - a], 0, cloth || design.slide ? paint : glass, { taper: [0.9, 0.86] });
  if (!design.open) box(b, [0, d.height - h * 0.09, z0 + (a + e) / 2], [w * 0.88, h * 0.18, (e - a) * 0.86], 0, id === 'taxi_a' ? style({ mat: MAT.fixed, color: 0x1d2023 }) : cloth ? style({ mat: MAT.cloth, color: 0xf0e4c6 }) : paint);
  const y = y0 + (belt - y0) * 0.62;
  for (const x of [-1, 1]) {
    box(b, [x * d.width * 0.34, y, z0 + 0.07], [0.24, 0.12, 0.06], 0, lamp(LAMP.head, 0xdde4e8));
    box(b, [x * d.width * 0.36, y + 0.08, z0 + d.length - 0.07], [0.22, 0.12, 0.06], 0, lamp(LAMP.tail, 0x8e1414));
  }
}

/**
 * Geometry of one level of one vehicle. For `near` and `mid` a simplified caster for the shadow
 * pass follows the visible triangles in the index.
 * @param {string} id catalogue id
 * @param {'hero'|'near'|'mid'|'far'|'box'} level
 * @returns {{ position: Float32Array, normal: Int16Array, mat: Uint8Array, col: Uint8Array, extra: Float32Array, tags: Uint8Array,
 *   index: Uint16Array|Uint32Array, bounds: number[][], main: number, glass: number, proxy: number }} index counts: `main` all visible triangles,
 *   `glass` the see-through ones at their end, `beam` the light on the road before those, `split` where the second draw call
 *   begins, `layered` whether that one holds all that is blended, `proxy` the shadow caster behind the visible ones
 */
export function buildModel(id, level) {
  const steps = buildModelSteps(id, level);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

/** `buildModel` as a generator that yields every few milliseconds, for a scheduler job. */
export function* buildModelSteps(id, level) {
  const m = yield* build(id, level);
  m.main = m.index.length;
  m.proxy = 0;
  m.layered = false;
  if (level === 'far' || level === 'box') return m;
  const p = yield* build(id, 'proxy');
  const n = m.position.length / 3;
  const total = n + p.position.length / 3;
  // A little inside the visible skin, so that it does not shade the car it belongs to.
  const c = [0, (p.bounds[0][1] + p.bounds[1][1]) / 2, (p.bounds[0][2] + p.bounds[1][2]) / 2];
  for (let i = 0; i < p.position.length; i++) {
    const v = p.position[i] - c[i % 3];
    p.position[i] = c[i % 3] + (Math.abs(v) < 0.04 ? v : v - Math.sign(v) * 0.018);
  }
  yield;
  const join = (key, Type) => { const a = new Type(m[key].length + p[key].length); a.set(m[key]); a.set(p[key], m[key].length); return a; };
  const index = new (total > 65535 ? Uint32Array : Uint16Array)(m.index.length + p.index.length);
  index.set(m.index);
  for (let i = 0; i < p.index.length; i++) index[m.index.length + i] = p.index[i] + n;
  return {
    position: join('position', Float32Array), normal: join('normal', Int16Array), mat: join('mat', Uint8Array),
    col: join('col', Uint8Array), extra: join('extra', Float32Array), tags: join('tags', Uint8Array),
    index, bounds: m.bounds, main: m.index.length, glass: m.glass, beam: m.beam, split: m.split, layered: level !== 'mid', proxy: p.index.length,
  };
}

/** Only the shell of a type, for the tests: closed-surface and dimension checks. Null for the two-wheelers. */
export function buildShell(id, level) {
  const design = designOf(id) ?? (id === 'tuk_a' ? TUK : null);
  if (!design) return null;
  const b = new Builder();
  const shell = new Shell(VEHICLES[id].dims, design);
  for (const step of shell.buildSteps(b, level, () => style({ mat: MAT.paint }))) void step;
  return b.finish();
}
