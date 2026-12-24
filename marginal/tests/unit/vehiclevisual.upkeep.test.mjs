/** What the vehicle models cost while one plays: tables for dents only where there are dents, and nothing sent to the GPU that has not changed. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, BufferAttribute, MeshBasicMaterial, PerspectiveCamera, Sphere, Vector3 } from 'three';
import { VehicleBatch } from '../../src/vehicles/visual/batch.js';
import { buildModel, buildModelSteps } from '../../src/vehicles/visual/models.js';
import { KEPT, Settled } from '../../src/vehicles/visual/settled.js';
import { settlingOf } from '../../src/vehicles/visual/settle.js';
import { STRIDE } from '../../src/vehicles/visual/material.js';

test('tables for dents: once per model, for one that is hit; the last few are kept', () => {
  const jobs = []; const scheduler = { manual: false, get pending() { return jobs.length; }, add(fn, o) { jobs.push([fn, o]); return Promise.resolve(); } };
  const run = () => { while (jobs.length) for (const x of jobs.shift()[0]()) void x; };
  const settled = new Settled(scheduler); const models = ['scooter_a', 'moto_a', 'tuk_a', 'city_a', 'hatch_a'].map((id) => buildModel(id, 'mid'));
  settled.ask(models[0]); settled.ask(models[1]); settled.ask(models[0]); assert.equal(jobs.length, 2, 'once per model'); run();
  assert.ok(models[0].settling && models[1].settling); settled.ask(models[0]); assert.equal(jobs.length, 0);
  settled.ask(models[2]); run(); settled.used(models[0]); settled.ask(models[3]); run(); assert.equal(models.filter((m) => m.settling).length, KEPT); assert.equal(models[1].settling, null, 'the one unused for longest'); assert.ok(models[0].settling);
  settled.ask(models[1]); run(); assert.ok(models[1].settling, 'made again for another dent');
  settled.ask(models[4]); settled.dispose(); run(); assert.ok(!models[4].settling, 'not after the end');
  const s = settlingOf(models[4]); assert.ok(s.over instanceof Uint16Array && s.on instanceof Uint16Array, 'two bytes an index');
});

test('the driven one ahead of its first dent: in quiet frames, never in the queue, and a dent goes on from there', () => {
  let pending = 0; const jobs = []; const scheduler = { manual: false, get pending() { return pending; }, add(fn) { jobs.push(fn); return Promise.resolve(); } };
  const settled = new Settled(scheduler); const m = buildModel('hatch_a', 'mid'); const plain = settlingOf(m); pending = 3; for (let i = 0; i < 50; i++) settled.ahead(m); assert.equal(settled.early, null, 'others have work');
  pending = 0; settled.ahead(m); assert.ok(settled.early && !m.settling); assert.equal(jobs.length, 0); settled.ask(m); assert.equal(settled.early, null); settled.ahead(m); assert.equal(settled.early, null, 'the job has it'); for (const x of jobs[0]()) void x;
  assert.deepEqual(m.settling, plain, 'the same as in one go'); m.settling = null; let frames = 0; while (!m.settling && frames < 5000) { settled.ahead(m); frames++; } assert.ok(frames > 2 && frames < 5000, String(frames)); assert.deepEqual(m.settling, plain);
});

test('making a model does not hold up the picture: many small steps on every level', () => {
  for (const id of ['tuk_a', 'bus_a', 'super_a']) for (const [level, least] of [['mid', 40], ['near', 90], ['hero', 150]]) { let n = 0; for (const x of buildModelSteps(id, level)) { void x; n++; } assert.ok(n > least, `${id} ${level}: ${n}`); }
});

/** A batch over a stand-in of the library; `sent()` gives what would go to the GPU, and takes it off the list as three does. */
function rig() {
  const plain = () => { const m = new MeshBasicMaterial(); m.userData.depthMaterial = m; return m; }; const glass = plain(); const body = plain(); const models = new Map();
  const model = (id, level) => { const key = id + level; if (!models.has(key)) models.set(key, { attributes: { position: new BufferAttribute(new Float32Array(9), 3) }, indexAttribute: new BufferAttribute(new Uint16Array(3), 1), main: 3, split: 3, glass: 0, proxy: 0, layered: false, box: new Box3(new Vector3(-1, 0, -2), new Vector3(1, 1.5, 2)), sphere: new Sphere(new Vector3(0, 0.7, 0), 2.4) }); return models.get(key); };
  const lib = { low: false, gfx: { layers: { DECAL: 1, WATER: 2, TRANSPARENT: 3 } }, material: body, glass, dress: [[body, glass], [body, glass], [body, glass]], road: { begin() {}, add() {} }, handover() {}, model };
  const camera = new PerspectiveCamera(60, 1.7, 0.1, 2000); const time = { now: 0 };
  const ctx = { camera, time, config: { quality: 'high' }, env: { key: { intensity: 3 }, dusk: 0 }, gfx: { uniforms: { uNight: { value: 0 } } }, world: { heightAt: () => 0 } };
  const batch = new VehicleBatch(ctx, () => lib, (a) => { a[0] = 0.5; });
  const sent = () => batch._all.flatMap((p) => [p.mesh.instanceMatrix, p.data.buffer].flatMap((b) => b.updateRanges.splice(0).map((r) => ({ of: p.mesh.name, start: r.start, count: r.count, stride: b === p.data.buffer ? STRIDE : 16 }))));
  return { batch, sent, step: () => { time.now += 1 / 60; batch.update(); } };
}

test('cars that stand still are sent once; one that moves is sent alone', () => {
  const { batch, sent, step } = rig(); const ids = Array.from({ length: 6 }, (_, i) => batch.add({ type: 'hatch_a', x: i * 3 - 8, y: 0, z: -40, heading: 0.1 }));
  step(); const first = sent(); assert.equal(first.length, 2); assert.ok(first.every((r) => r.start === 0 && r.count === 6 * r.stride));
  for (let i = 0; i < 5; i++) { for (const [k, id] of ids.entries()) { batch.setPose(id, { x: k * 3 - 8, y: 0, z: -40, heading: 0.1 }); batch.setWheels(id, 0, 0); batch.setLights(id, {}); } step(); }
  assert.deepEqual(sent(), [], 'said again, but the same');
  batch.setPose(ids[2], { x: -2, y: 0, z: -40.4, heading: 0.1 }); batch.setWheels(ids[2], 0.1, 2); step(); const one = sent(); assert.equal(one.length, 2); assert.ok(one.every((r) => r.start === 2 * r.stride && r.count === r.stride), JSON.stringify(one));
  const pool = batch._all[0]; assert.ok(Math.abs(pool.mesh.instanceMatrix.array[2 * 16 + 14] + 40.4) < 1e-5); assert.ok(Math.abs(pool.data.buffer.array[2 * STRIDE + 13] - 2) < 1e-6);
  // Two frames, of which the first was not drawn: both changes go.
  batch.setLights(ids[1], { brake: 1 }); step(); batch.setLights(ids[4], { brake: 1 }); step(); const both = sent().filter((r) => r.stride === STRIDE); assert.ok(both[0].start <= STRIDE && both[0].start + both[0].count >= 5 * STRIDE);
  // One goes: those behind it move up.
  batch.remove(ids[0]); step(); sent(); assert.equal(pool.mesh.count, 5); assert.ok(Math.abs(pool.mesh.instanceMatrix.array[12] - (3 - 8)) < 1e-5); step(); assert.deepEqual(sent().filter((r) => r.of !== pool.mesh.name), []);
  // Nobody of that kind left: its pool is given back after a while, and made again when one comes.
  for (const id of ids) batch.remove(id); for (let i = 0; i < 39 * 60; i++) step(); assert.equal(batch._all.length, 1); for (let i = 0; i < 3 * 60; i++) step(); assert.equal(batch._all.length, 0); assert.equal(batch.object3D.children.length, 0);
  batch.add({ type: 'hatch_a', x: 0, y: 0, z: -40 }); step(); assert.equal(batch._all.length, 1); assert.equal(sent().length, 2);
  batch.dispose(); assert.equal(batch.size, 0);
});
