/** The procedural bodies: closed shells, wheels where the catalogue puts them, dimensions, triangle budgets, dents. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../../src/content/vehicles.js';
import { MAX_DENT, applyDent, hangBumper } from '../../src/vehicles/visual/damage.js';
import { CLEAR, LAMP, MAT, TAG, openEdges, weld } from '../../src/vehicles/visual/mesh.js';
import { BOUNDS } from '../../src/vehicles/visual/bounds.js';
import { packPair, packSteer } from '../../src/vehicles/visual/material.js';
import { FRAGMENT_COLOR, FRAGMENT_HEAD } from '../../src/vehicles/visual/surfaces.js';
import { buildModel, buildModelSteps, buildShell, entryOf } from '../../src/vehicles/visual/models.js';
import { Shell } from '../../src/vehicles/visual/shell.js';

const IDS = Object.keys(VEHICLES);
/** Triangles per class, a little above what the models need. The brief: 60 000 for the followed car, 16 000, 4 500 and 800 for others. */
const CAR = { hero: 43500, near: 16000, mid: 4060, far: 700, box: 90 };
const BUDGETS = {
  bus: { hero: 47700, near: 16000, mid: 4500, far: 780, box: 90 }, minibus: { hero: 43500, near: 16000, mid: 4500, far: 700, box: 90 },
  pickup: { hero: 43500, near: 16000, mid: 4000, far: 760, box: 90 },
  scooter: { hero: 9000, near: 5800, mid: 1500, far: 500, box: 40 }, moto: { hero: 9000, near: 5800, mid: 1580, far: 500, box: 40 },
};
const LIMIT = { hero: 60000, near: 16000, mid: 4500, far: 800, box: 100 };
/** Light bar, stripes and lettering. */
const SERVICE = { hero: 6500, near: 900, mid: 400, far: 60, box: 0 };
const near = new Map(IDS.map((id) => [id, buildModel(id, 'near')]));

/** Bounds of the vertices that `keep(i)` accepts, used by the visible triangles. */
function extent(m, keep) {
  const lo = [9, 9, 9]; const hi = [-9, -9, -9];
  for (let k = 0; k < m.main; k++) {
    const i = m.index[k];
    if (!keep(i)) continue;
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], m.position[3 * i + a]); hi[a] = Math.max(hi[a], m.position[3 * i + a]); }
  }
  return { lo, hi };
}

for (const id of IDS) {
  const { dims, wheels, seats } = VEHICLES[id];

  test(`${id}: the shell is closed and has the size of the catalogue`, () => {
    for (const level of ['near', 'mid', 'far']) {
      const s = buildShell(id, level);
      if (!s) { assert.equal(wheels, 2); break; }
      assert.equal(openEdges(s.position, s.index), 0, level);
      const size = [0, 1, 2].map((a) => s.bounds[1][a] - s.bounds[0][a]);
      assert.ok(Math.abs(size[0] - dims.width) < 0.02, `${level} width ${size[0]}`);
      assert.ok(Math.abs(size[2] - dims.length) < 1e-3, `${level} length ${size[2]}`);
      if (id !== 'classic_a' && id !== 'tuk_a') assert.ok(Math.abs(s.bounds[1][1] - dims.height) < 0.04, `${level} height ${s.bounds[1][1]}`);
      assert.ok(Math.abs(s.bounds[0][2] + dims.wheelbase / 2 + dims.overhangF) < 1e-3, 'the nose is at −Z');
    }
    // Outward faces: the enclosed volume is positive and of a believable size.
    const s = buildShell(id, 'near');
    if (s) {
      let v = 0; const p = s.position;
      for (let t = 0; t < s.index.length; t += 3) {
        const [a, b, c] = [3 * s.index[t], 3 * s.index[t + 1], 3 * s.index[t + 2]];
        v += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
      }
      const hull = dims.length * dims.width * s.bounds[1][1];
      const open = ['tuk_a', 'classic_a', 'pickup_a'].includes(id);         // a cockpit or a load bed is outside
      assert.ok(v > hull * (open ? 0.2 : 0.4) && v < hull * 0.95, `volume ${v.toFixed(2)} of ${hull.toFixed(2)}`);
    }
  });

  test(`${id}: whole model within the catalogue's dimensions`, () => {
    const m = near.get(id);
    const { lo, hi } = extent(m, (i) => m.mat[4 * i] !== MAT.blob && !m.mat[4 * i + 3]);
    assert.ok(lo[1] > -0.005 && lo[1] < 0.01, `stands on the ground: ${lo[1]}`);
    assert.ok(Math.abs(hi[2] - lo[2] - dims.length) < 0.16, `length ${hi[2] - lo[2]}`);
    assert.ok(Math.abs(hi[1] - dims.height) < (VEHICLES[id].service ? 0.2 : 0.06), `height ${hi[1]}`);
    const mirrors = wheels === 2 ? 0.06 : id === 'bus_a' ? 0.75 : 0.42;
    assert.ok(hi[0] - lo[0] > dims.width * 0.97 && hi[0] - lo[0] < dims.width + mirrors, `width ${hi[0] - lo[0]}`);
    assert.ok(Math.abs(hi[0] + lo[0]) < 0.02, 'symmetric');
  });

  test(`${id}: wheels at the wheelbase and tracks`, () => {
    const z = dims.wheelbase / 2;
    const places = wheels === 2 ? [[0, -z], [0, z]] : wheels === 3 ? [[0, -z], [-dims.trackR / 2, z], [dims.trackR / 2, z]]
      : [[-dims.trackF / 2, -z], [dims.trackF / 2, -z], [-dims.trackR / 2, z], [dims.trackR / 2, z]];
    for (const level of ['near', 'mid', 'far']) {
      const m = level === 'near' ? near.get(id) : buildModel(id, level);
      places.forEach(([x, wz], k) => {
        const move = wheels === 2 && k === 0 ? 8 : k + 1;
        const of = (i) => m.mat[4 * i + 2] === move;
        const { lo, hi } = extent(m, (i) => of(i) && m.mat[4 * i] === MAT.rubber);
        const tol = level === 'far' ? 0.035 : 0.01;
        assert.ok(Math.abs((lo[0] + hi[0]) / 2 - x) < 0.006, `${level} wheel ${k} x`);
        assert.ok(Math.abs((lo[2] + hi[2]) / 2 - wz) < tol && Math.abs((lo[1] + hi[1]) / 2 - dims.wheelRadius) < tol, `${level} wheel ${k} centre`);
        assert.ok(Math.abs(hi[1] - lo[1] - 2 * dims.wheelRadius) < 0.05, `${level} wheel ${k} radius`);
        // The shader turns the wheel about this point.
        for (let i = 0; i < m.position.length / 3; i++) {
          if (!of(i)) continue;
          const c = [m.extra[3 * i], m.extra[3 * i + 1], m.extra[3 * i + 2]];
          assert.ok(Math.hypot(c[0] - x, c[1] - dims.wheelRadius, c[2] - wz) < 1e-6);
        }
      });
    }
    // The wheels stand clear of the body, and inside its width.
    const m = near.get(id);
    if (wheels > 2) assert.ok(Math.max(dims.trackF, dims.trackR) / 2 + dims.wheelWidth / 2 <= m.bounds[1][0]);
  });

  test(`${id}: levels of detail, lamps, seats`, () => {
    let last = Infinity;
    const budget = BUDGETS[VEHICLES[id].class] ?? CAR;
    for (const level of ['hero', 'near', 'mid', 'far', 'box']) {
      const m = level === 'near' ? near.get(id) : buildModel(id, level);
      const tris = m.main / 3;
      assert.ok(tris <= Math.min(budget[level] + (VEHICLES[id].service ? SERVICE[level] : 0), LIMIT[level]) && tris < last, `${level}: ${tris} triangles`);
      last = tris;
      const n = m.position.length / 3;
      assert.ok(m.index.every((i) => i < n) && m.position.every(Number.isFinite));
      for (let i = 0; i < n; i++) assert.ok(Math.abs(Math.hypot(m.normal[4 * i], m.normal[4 * i + 1], m.normal[4 * i + 2]) - 32767) < 3);
      const lamps = new Set();
      for (let i = 0; i < n; i++) if (m.mat[4 * i] === MAT.lens) lamps.add(m.mat[4 * i + 1]);
      for (const l of [LAMP.head, LAMP.tail]) assert.ok(lamps.has(l), `${level} lamp ${l}`);
      if (level === 'near' || level === 'mid') {
        for (const l of [LAMP.indL, LAMP.indR]) assert.ok(lamps.has(l), `${level} lamp ${l}`);
        assert.ok(m.proxy > 0 && m.proxy < m.main * 1.01 && m.index.length === m.main + m.proxy, 'shadow proxy');
      }
    }
    const seen = new Set();
    const m = near.get(id);
    for (let i = 0; i < m.mat.length; i += 4) if (m.mat[i + 3]) seen.add(m.mat[i + 3] - 1);
    assert.equal(seen.size, seats.length, 'a dummy for every seat');
  });

  test(`${id}: the table of bounds is that of the model`, () => {
    const { bounds } = near.get(id);
    for (const end of [0, 1]) for (let a = 0; a < 3; a++) assert.ok(Math.abs(BOUNDS[id][end][a] - bounds[end][a]) < 0.002, `bounds.js: ${id}: ${JSON.stringify(bounds)}`);
  });
}

test('lamps: indicators are on their own side', () => {
  for (const id of IDS) {
    const m = near.get(id);
    for (let i = 0; i < m.mat.length / 4; i++) {
      const l = m.mat[4 * i + 1];
      if (l === LAMP.indL || l === LAMP.sirenL) assert.ok(m.position[3 * i] < 0, id);
      if (l === LAMP.indR || l === LAMP.sirenR) assert.ok(m.position[3 * i] > 0, id);
    }
  }
});

test('drawing order: lettering and gaps on what they lie on, glass last; near models: all that is blended after all that is solid', () => {
  const { text, seam, blur, blob } = MAT;
  const orders = {
    near: (mat, clear) => (clear ? 3 : [text, seam, blur].includes(mat) ? 2 : mat === blob ? 1 : 0),
    mid: (mat, clear) => (clear ? 4 : mat === MAT.glass ? 3 : [text, seam, blur].includes(mat) ? 2 : mat === blob ? 0 : 1),
  };
  for (const id of IDS) {
    for (const level of ['near', 'mid']) {
      const m = level === 'near' ? near.get(id) : buildModel(id, level);
      let now = 0;
      for (let k = 0; k < m.main; k += 3) {
        const i = 4 * m.index[k];
        const o = orders[level](m.mat[i], m.mat[i] === MAT.glass && m.col[i + 3] > CLEAR);
        assert.ok(o >= now, `${id} ${level}`);
        now = o;
        if (level === 'near') assert.equal(k >= m.split, o > 0, `${id}: the second draw call begins at \`split\``);
      }
      assert.equal(m.layered, level === 'near');
      if (level === 'mid') assert.equal(m.split, m.main - m.glass);
    }
  }
});

test('see-through glass is the end of the index, and all of it is there', () => {
  for (const id of IDS) {
    for (const m of [near.get(id), buildModel(id, 'mid')]) {
      const clear = (k) => m.mat[4 * m.index[k]] === MAT.glass && m.col[4 * m.index[k] + 3] > CLEAR;
      for (let k = 0; k < m.main; k++) assert.equal(clear(k), k >= m.main - m.glass, id);
    }
    assert.equal(near.get(id).glass > 0, VEHICLES[id].wheels > 2, id);
  }
});

test('the shader of solid near models never discards: a phone skips what it hides', () => {
  let open = 0; let off = 0;                                  // `#ifndef VEH_SOLID` blocks, with what nests in them
  for (const line of (FRAGMENT_HEAD + FRAGMENT_COLOR).split('\n')) {
    if (/^\s*#if/.test(line)) { open++; if (!off && /#ifndef VEH_SOLID/.test(line)) off = open; }
    if (!off) assert.ok(!/\bdiscard\b/.test(line), line);
    if (/^\s*#endif/.test(line)) { if (off === open) off = 0; open--; }
  }
  assert.equal(open, 0);
});

test('unknown types throw a RangeError, names of Object.prototype too', () => {
  for (const id of ['nope', 'constructor', 'toString', undefined]) assert.throws(() => entryOf(id), RangeError);
});

test('steering angles and indicators survive packing into one float', () => {
  const f = new Float32Array(1);
  for (const l of [-1.2, -0.61, -0.001, 0, 0.3, 1.2]) {
    for (const r of [-1.2, -0.5, 0, 0.0007, 0.62, 1.2]) {
      f[0] = packSteer(l, r);
      const left = Math.floor(f[0] / 4096 + 0.5);              // as in the shader
      assert.ok(Math.abs(left / 1700 - l) < 3.1e-4 && Math.abs((f[0] - left * 4096) / 1700 - r) < 3.1e-4, `${l} ${r}`);
    }
  }
  assert.equal(packSteer(0, 0), 0);
  for (const a of [0, 0.5, 1]) for (const b of [0, 0.25, 1]) {
    f[0] = packPair(a, b);
    assert.ok(Math.abs((f[0] % 256) / 255 - a) < 0.003 && Math.abs(Math.floor(f[0] / 256) / 255 - b) < 0.003);
  }
});

test('the same model every time, in one go or in steps', () => {
  const steps = buildModelSteps('hatch_a', 'mid');
  let r; let n = 0;
  do { r = steps.next(); n++; } while (!r.done);
  assert.ok(n > 20);
  const again = buildModel('hatch_a', 'mid');
  assert.deepEqual(r.value.position, again.position);
  assert.deepEqual(r.value.index, again.index);
});

test('a dent moves the skin inwards around the point and tears nothing', () => {
  const m = near.get('hatch_a');
  const { id } = weld(m.position);
  const position = new Float32Array(m.position); const normal = new Int16Array(m.normal);
  const dent = { x: 0.85, y: 0.6, z: 0.2, dx: -1, dy: 0, dz: 0, amount: 0.2 };
  for (let k = 0; k < 4; k++) applyDent(position, normal, m.position, m.mat, dent);
  const first = new Map(); let moved = 0; let deepest = 0;
  for (let i = 0; i < id.length; i++) {
    const d = [0, 1, 2].map((a) => position[3 * i + a] - m.position[3 * i + a]);
    const l = Math.hypot(...d);
    deepest = Math.max(deepest, l);
    if (l > 1e-6) {
      moved++;
      assert.ok(d[0] < 1e-6, 'along the push');
      assert.ok(!m.mat[4 * i + 2] && !m.mat[4 * i + 3], 'wheels and people stay');
      assert.ok(Math.hypot(m.position[3 * i] - 0.85, m.position[3 * i + 1] - 0.6, m.position[3 * i + 2] - 0.2) < 1.2);
    }
    if (m.mat[4 * i + 2] || m.mat[4 * i + 3]) continue;
    const other = first.get(id[i]);
    if (other === undefined) first.set(id[i], i);
    else for (let a = 0; a < 3; a++) assert.ok(Math.abs(position[3 * i + a] - position[3 * other + a]) < 1e-3, 'coincident vertices stay together');
    assert.ok(Math.abs(Math.hypot(normal[4 * i], normal[4 * i + 1], normal[4 * i + 2]) - 32767) < 4);
  }
  assert.ok(moved > 200 && deepest > 0.15 && deepest <= MAX_DENT + 1e-6, `${moved} vertices, ${deepest} m`);
});

test('a loose bumper hangs on one side and stays above the ground', () => {
  const m = near.get('sedan_a');
  const position = new Float32Array(m.position);
  hangBumper(position, m.tags, VEHICLES.sedan_a.dims, TAG.bumperF, 1, 1);
  let low = 9; let held = 0;
  for (let i = 0; i < m.tags.length; i++) {
    const d = m.position[3 * i + 1] - position[3 * i + 1];
    if (m.tags[i] !== TAG.bumperF) { assert.equal(d, 0); continue; }
    low = Math.min(low, position[3 * i + 1]);
    if (m.position[3 * i] < -0.7) assert.ok(d > 0.05, 'the free end drops');
    if (m.position[3 * i] > 0.75) held = Math.max(held, Math.abs(d));
  }
  assert.ok(low >= 0.02 && held < 0.05, `${low}, ${held}`);
});

test('no step of a model does much at once: the samples of the hull between two yields are bounded', () => {
  const own = Shell.prototype.section; let n = 0; Shell.prototype.section = function section(...a) { n++; return own.apply(this, a); };          // that is what costs: 5000 of them take 1.5 to 2 ms on a desk computer
  try {
    for (const id of Object.keys(VEHICLES)) for (const level of ['hero', 'near', 'mid']) { let most = 0; const steps = buildModelSteps(id, level); for (;;) { n = 0; const r = steps.next(); most = Math.max(most, n); if (r.done) break; } assert.ok(most <= 5400, `${id} ${level}: ${most} in one step`); }
  } finally { Shell.prototype.section = own; }
});
