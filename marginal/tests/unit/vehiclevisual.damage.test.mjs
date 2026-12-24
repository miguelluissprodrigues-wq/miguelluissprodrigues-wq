/** Dents and the parts on the skin, lamps that fail, the bumper that falls on slopes and decks, the light on the road, names of levels. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { InstancedMesh, MeshBasicMaterial, Object3D, Scene, Vector3 } from 'three';
import { VEHICLES } from '../../src/content/vehicles.js';
import { applyDent, dentRadius, hangBumper, lampFails } from '../../src/vehicles/visual/damage.js';
import { levelIndex } from '../../src/vehicles/visual/index.js';
import { instanceBuffer } from '../../src/vehicles/visual/library.js';
import { LAMP, MAT, TAG } from '../../src/vehicles/visual/mesh.js';
import { buildModel } from '../../src/vehicles/visual/models.js';
import { INNER, REACH, RoadLight, groundBelow, halfWidth } from '../../src/vehicles/visual/roadlight.js';
import { Settled } from '../../src/vehicles/visual/settled.js';
import { settle, settlingOf } from '../../src/vehicles/visual/settle.js';
import { Shed } from '../../src/vehicles/visual/shed.js';
import { FRAGMENT_COLOR } from '../../src/vehicles/visual/surfaces.js';

/** Share of the area of `mats` at the front that lies more than 3 mm behind paint, seen from ahead. */
function hidden(m, pos, mats) {
  const parts = []; const paint = [];
  for (let k = 0; k < m.main; k += 3) {
    const ids = [m.index[k], m.index[k + 1], m.index[k + 2]];
    const mat = m.mat[4 * ids[0]];
    const v = ids.map((i) => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]);
    if (m.mat[4 * ids[0] + 1] === LAMP.dash) continue;          // instruments, behind the bonnet of a van by nature
    if (m.mat[4 * ids[0] + 2] || ids.every((i) => m.position[3 * i + 2] > -1)) continue;
    if (mat === MAT.paint || mat === MAT.fixed) paint.push(v); else if (mats.includes(mat)) parts.push(v);
  }
  let all = 0; let below = 0;
  for (const t of parts) {
    const a = Math.abs((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1])) / 2;
    if (a < 1e-6) continue;
    for (const w of [[1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]]) {
      const [x, y, z] = [0, 1, 2].map((c) => w[0] * t[0][c] + w[1] * t[1][c] + w[2] * t[2][c]);
      all += a;
      for (const p of paint) {
        const d = (p[1][1] - p[2][1]) * (p[0][0] - p[2][0]) + (p[2][0] - p[1][0]) * (p[0][1] - p[2][1]);
        if (Math.abs(d) < 1e-9) continue;
        const l0 = ((p[1][1] - p[2][1]) * (x - p[2][0]) + (p[2][0] - p[1][0]) * (y - p[2][1])) / d;
        const l1 = ((p[2][1] - p[0][1]) * (x - p[2][0]) + (p[0][0] - p[2][0]) * (y - p[2][1])) / d;
        if (l0 < 0 || l1 < 0 || l0 + l1 > 1) continue;
        if (l0 * p[0][2] + l1 * p[1][2] + (1 - l0 - l1) * p[2][2] < z - 0.003) { below += a; break; }
      }
    }
  }
  return below / all;
}

const nose = (id) => -(VEHICLES[id].dims.wheelbase / 2 + VEHICLES[id].dims.overhangF);

for (const id of ['hatch_a', 'sedan_a', 'suv_a', 'van_a']) {
  test(`${id}: after a frontal crash plate, grille and lamps still lie on the paint`, () => {
    for (const level of ['near', 'hero', 'mid']) {
      const m = buildModel(id, level); const on = settlingOf(m);
      for (const amount of [0.1, 0.2, 0.3]) for (const x of [0.1, -0.5]) {
        const position = new Float32Array(m.position); const normal = new Int16Array(m.normal);
        applyDent(position, normal, m.position, m.mat, { x, y: 0.5, z: nose(id), dx: 0, dy: 0, dz: 1, amount });
        settle(position, m.position, on);
        for (const mat of [MAT.plate, MAT.grille, MAT.lens]) {
          const share = hidden(m, position, [mat]);
          assert.ok(share < 0.02, `${level}, ${amount} m at ${x}: ${(share * 100).toFixed(1)} % of material ${mat} is behind the paint`);
        }
        for (let i = 0; i < m.mat.length / 4; i++) if (m.mat[4 * i + 2]) assert.equal(position[3 * i + 2], m.position[3 * i + 2], 'wheels stay');
        // Nothing takes off: a part is no further from where it was than the dent is deep, but for the room it needs.
        for (let i = 0; i < position.length; i += 3) assert.ok(Math.hypot(position[i] - m.position[i], position[i + 1] - m.position[i + 1], position[i + 2] - m.position[i + 2]) < amount * 1.5 + 0.05);
      }
    }
  });
}

test('the table for the zone of a dent alone serves as well as that of the whole model', () => {
  for (const id of ['hatch_a', 'sedan_a', 'suv_a', 'van_a']) for (const level of ['near', 'hero']) for (const amount of [0.1, 0.2, 0.3]) {
    const m = buildModel(id, level); const dent = { x: 0.1, y: 0.5, z: nose(id), dx: 0, dy: 0, dz: 1, amount };
    const zone = settlingOf(m, [{ x: dent.x, y: dent.y, z: dent.z, r: dentRadius(amount) }]);
    const position = new Float32Array(m.position);
    applyDent(position, new Int16Array(m.normal), m.position, m.mat, dent);
    settle(position, m.position, zone);
    for (const mat of [MAT.plate, MAT.grille, MAT.lens]) { const share = hidden(m, position, [mat]); assert.ok(share < 0.02, `${id} ${level} ${amount}: ${(share * 100).toFixed(1)} % of ${mat}`); }
    for (let i = 0; i < position.length; i += 3) if (m.position[i + 2] > 0) assert.equal(position[i + 2], m.position[i + 2], 'the rear stays');
    if (amount === 0.2) assert.ok(zone.over.length < 0.6 * settlingOf(m).over.length, 'less work');
  }
});

test('the table of one vehicle: one job at a time, urgent for the driven one, over all dents there are when it begins', () => {
  const jobs = []; const settled = new Settled({ pending: 0, manual: false, add(fn, o) { jobs.push([fn, o]); return Promise.resolve(); } });
  const run = () => { for (const step of jobs.shift()[0]()) void step; };
  const m = buildModel('hatch_a', 'mid'); const own = { local: null, covers: 0, asked: false }; const dents = [{ x: 0, y: 0.5, z: -2, r: 0.5 }];
  const all = () => ({ zones: dents, last: dents.length });
  settled.patch(own, m, all, true); dents.push({ x: 0, y: 0.5, z: 2, r: 0.5 }); settled.patch(own, m, all, true);
  assert.equal(jobs.length, 1); assert.equal(jobs[0][1].priority, 1); run();
  assert.ok(own.local && own.covers === 2 && !own.asked && !m.settling);
  settled.patch(own, m, all, false); assert.equal(jobs[0][1].priority, 3);
  m.settling = settlingOf(m); const before = own.local; run(); assert.equal(own.local, before, 'that of the model is there: no work'); assert.ok(!own.asked);
  settled.patch(own, m, all, false); assert.equal(jobs.length, 0);
});

test('without a dent nothing moves, and points at one place stay together', () => {
  const m = buildModel('hatch_a', 'near'); const on = settlingOf(m);
  const position = new Float32Array(m.position);
  settle(position, m.position, on);
  assert.deepEqual(position, m.position);
  applyDent(position, new Int16Array(m.normal), m.position, m.mat, { x: 0, y: 0.5, z: nose('hatch_a'), dx: 0, dy: 0, dz: 1, amount: 0.3 });
  settle(position, m.position, on);
  for (let i = 0; i < on.same.length; i += 2) for (let a = 0; a < 3; a++) assert.ok(Math.abs(position[3 * on.same[i] + a] - position[3 * on.same[i + 1] + a]) < 2e-4);
});

test('what sits on a hanging bumper goes with it, and what sits on the body does not', () => {
  const m = buildModel('sedan_a', 'near'); const on = settlingOf(m);
  const position = new Float32Array(m.position);
  hangBumper(position, m.tags, VEHICLES.sedan_a.dims, TAG.bumperF, 1, 1);
  const base = new Float32Array(position);
  applyDent(position, new Int16Array(m.normal), base, m.mat, { x: 0, y: 0.5, z: nose('sedan_a'), dx: 0, dy: 0, dz: 1, amount: 0.15 });
  settle(position, base, on, m.tags);
  assert.ok(hidden(m, position, [MAT.plate]) < 0.05);
});

test('the lamps of the four corners fail one after the other, and the shader says the same', () => {
  for (const seed of [0, 0.137, 0.5, 0.999]) {
    const at = [0, 1, 2, 3].map((i) => lampFails(Math.fround(seed), i % 2 === 1, i > 1));
    assert.ok(at.every((v) => v >= 0.35 && v < 0.95) && new Set(at.map((v) => v.toFixed(2))).size === 4, String(at));
  }
  assert.ok(FRAGMENT_COLOR.includes('0.35 + 0.6 * fract(vVehInfo.y * 37.0 + ((vVehLocal.x > 0.0 ? 1.0 : 0.0) + (vVehLocal.z > 0.0 ? 2.0 : 0.0)) * 0.618)'));
});

test('fog lamps: two in front and two behind on whatever has bumpers of today', () => {
  for (const [id, { dims }] of Object.entries(VEHICLES)) {
    if (['classic_a', 'tuk_a', 'scooter_a', 'moto_a'].includes(id)) continue;
    for (const level of ['hero', 'near', 'mid']) {
      const m = buildModel(id, level); const sides = new Set();
      for (let i = 0; i < m.mat.length / 4; i++) {
        const lamp = m.mat[4 * i + 1];
        if (lamp !== LAMP.fogF && lamp !== LAMP.fogR) continue;
        const [x, , z] = m.position.slice(3 * i, 3 * i + 3);
        assert.ok(lamp === LAMP.fogF ? z < -dims.wheelbase / 2 : z > dims.wheelbase / 2, id);
        sides.add(lamp + (x > 0 ? 'r' : 'l'));
      }
      assert.equal(sides.size, 4, `${id} ${level}`);
    }
  }
});

/** Let the front bumper of the saloon fall off over a ground and wait until it has come to rest. */
function fall(ground, { lift = 0, speed = 10 } = {}) {
  const m = buildModel('sedan_a', 'near');
  const scene = new Scene(); const car = new Object3D(); scene.add(car);
  car.position.y = ground(0, 0, 0) + lift; car.updateMatrixWorld(true);
  const lib = { low: true, dress: [[new MeshBasicMaterial()]], material: new MeshBasicMaterial() };
  const shed = new Shed(lib, m, m.position, TAG.bumperF, instanceBuffer(1).buffer.array, car, new Vector3(0, 0, -speed), 0, ground);
  assert.ok(shed.mesh instanceof InstancedMesh);
  const eye = new Vector3(0, 3, 0);
  for (let i = 1; i <= 300; i++) { eye.copy(shed.at); shed.update(i / 60, eye); }
  // The lowest point against the ground below it, over all its corners.
  const p = shed.mesh.geometry.attributes.position; const v = new Vector3(); let low = Infinity;
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(shed.mesh.matrix); low = Math.min(low, v.y - ground(v.x, v.z, v.y)); }
  return { low, speed: shed.v.length(), shed };
}

test('a bumper that falls lies on the ground: level, on slopes, after a jump, on a deck', () => {
  const cases = {
    level: [() => 0], '8 % down': [(x, z) => 0.08 * z], '12 % down': [(x, z) => 0.12 * z, { speed: 20 }], '8 % up': [(x, z) => -0.08 * z], '12 % up': [(x, z) => -0.12 * z, { speed: 20 }],
    across: [(x) => 0.1 * x], 'in the air': [() => 0, { lift: 1.5, speed: 15 }], 'a deck that ends': [(x, z, y) => (z > -8 && y > 4.5 ? 5 : 0), { speed: 20, lift: 0 }],
  };
  for (const [name, [ground, o]] of Object.entries(cases)) {
    const start = name === 'a deck that ends' ? { ...o, lift: 5 } : o;
    const { low, speed } = fall(ground, start);
    assert.ok(Math.abs(low) < 0.08, `${name}: ${low.toFixed(3)} m above the ground`);
    assert.equal(speed, 0, name);
  }
});

test('the light on the road follows the ground, and nothing is lit without lamps', () => {
  const scene = new Scene();
  const time = { frame: 1 };
  const ctx = { scene, time, gfx: { uniforms: { uFogDensity: { value: 0 } }, layers: { DECAL: 10, WATER: 20 } } };
  const road = new RoadLight(ctx, true);
  const { dims } = VEHICLES.hatch_a; const car = new Object3D(); car.position.set(3, 7, -2); car.rotation.y = 0.6; car.updateMatrixWorld();
  const e = car.matrixWorld.elements;
  const ground = (x, z) => 7 + 0.05 * (x - 3) - 0.002 * (z + 2) ** 2;
  road.begin();
  road.add({}, e, dims, 0, 0, 0, ground);
  assert.ok(!road.mesh.visible && road.count === 0);
  for (let i = 0; i < 40; i++) road.add({}, e, dims, 1, 0.5, 0, ground);   // more than it has room for at first
  assert.ok(road.mesh.visible && road.mesh.geometry.instanceCount === 40);
  const who = {};
  for (let i = 0; i < 3; i++) road.add(who, e, dims, 1, 0.5, 0, ground);
  assert.equal(road.count, 41, 'whoever says it three times in a frame is lit once');
  const a = road.mesh.geometry.attributes; const from = dims.wheelbase / 2 + dims.overhangF - 0.1;
  const f = [-Math.sin(0.6), -Math.cos(0.6)];
  for (const i of [0, 39]) for (let r = 1; r < 5; r++) for (const [c, name] of [[-1, 'iLeft'], [-INNER, 'iInnerL'], [0, 'iMiddle'], [INNER, 'iInnerR'], [1, 'iRight']]) {
    const d = from + REACH[r]; const w = halfWidth(REACH[r]) * c;
    assert.ok(Math.abs(a[name].array[4 * i + r - 1] - (ground(3 + f[0] * d - f[1] * w, -2 + f[1] * d + f[0] * w) - 7)) < 1e-3, `${name} ${r}`);
  }
  assert.ok(REACH.at(-1) >= 25 && halfWidth(10) * 2 > dims.width * 1.5);
  time.frame++; road.begin();
  assert.ok(!road.mesh.visible, 'every frame anew');
  // A queue: each stands in the light of the one behind, whose light ends there.
  car.position.set(0, 0, 0); car.rotation.y = 0;
  for (let k = 0; k < 2; k++) {
    time.frame++;
    for (const z of [0, -9, -30]) { car.position.z = z; car.updateMatrixWorld(); road.add({}, car.matrixWorld.elements, dims, 1, 1, 0, ground); }
  }
  const lamps = road.mesh.geometry.attributes.iLamps.array;
  assert.ok(lamps[2] > 4 && lamps[2] < 6 && lamps[6] > 16 && lamps[6] < 18 && lamps[10] > 44, `${lamps.slice(0, 12)}`);
  time.frame++; road.begin();
  car.rotation.set(0, 0, Math.PI); car.updateMatrixWorld();
  road.add({}, car.matrixWorld.elements, dims, 1, 1, 0, ground);
  assert.equal(road.count, 0, 'not from a car on its roof');
  road.dispose();
  assert.equal(scene.children.length, 0);
});

test('the light on the road asks for the ground in every frame for the followed car, in every fourth for the others', () => {
  const scene = new Scene(); const time = { frame: 1 };
  const road = new RoadLight({ scene, time, gfx: { uniforms: { uFogDensity: { value: 0 } }, layers: { DECAL: 10, WATER: 20 } } }, true);
  const { dims } = VEHICLES.hatch_a; const car = new Object3D(); let asked = 0; const ground = (x, z) => { asked++; return -0.1 * z; };
  const drive = (who, frames, step) => { asked = 0; for (let i = 0; i < frames; i++) { time.frame++; car.position.z -= step; car.position.y = -0.1 * car.position.z; car.updateMatrixWorld(); road.add(who, car.matrixWorld.elements, dims, 1, 1, 0, ground); } return asked / 23; };
  assert.equal(drive({ followed: true }, 12, 0.2), 12);
  const other = {}; assert.equal(drive(other, 12, 0.2), 3);
  const seen = road.mesh.geometry.attributes.iMiddle.array[0]; const d = dims.wheelbase / 2 + dims.overhangF - 0.1 + REACH[1];
  assert.ok(Math.abs(seen - 0.1 * d) < 0.1, `old heights are off by little: ${seen}`);
  assert.equal(drive(other, 3, 5), 3, 'gone too far');
  road.dispose();
});

test('the ground below: the terrain, or the deck that physics knows of', () => {
  const asked = [];
  const ctx = { world: { heightAt: () => 2 }, systems: { physics: { groundAt: (x, z, y) => { asked.push(y); return 9; } } } };
  assert.equal(groundBelow(ctx, 0, 0, 2.1), 2);
  assert.equal(asked.length, 0, 'no ray on an ordinary road');
  assert.equal(groundBelow(ctx, 0, 0, 9), 9);
  assert.equal(groundBelow({ world: ctx.world }, 0, 0, 9), 2);
});

test('levels of detail by name or index; anything else is refused', () => {
  assert.deepEqual(['near', 'mid', 'far', 'box', 'hero', 0, 3].map(levelIndex), [0, 1, 2, 3, 4, 0, 3]);
  for (const bad of ['close', '0', -1, 5, 1.5, null, 'constructor']) assert.throws(() => levelIndex(bad), RangeError);
});
