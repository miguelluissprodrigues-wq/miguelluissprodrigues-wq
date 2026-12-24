/** The system without a browser: people, levels, harm, pieces, knobs, and that everything is given back. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import create from '../../src/characters/index.js';
import { extendMaterial, litMaterial } from '../../src/core/gfx/materials.js';
import { JobScheduler } from '../../src/core/scheduler.js';

function world(quality = 'high', { gore = 'full' } = {}) {
  const errors = []; const heard = {}; const knobs = [];
  const scheduler = new JobScheduler({ manual: true, onError: (e) => errors.push(e) });
  const ctx = {
    scene: new Scene(), camera: new PerspectiveCamera(60, 16 / 9, 0.1, 1000), scheduler,
    config: { quality, get: (k, d) => (k === 'combat.gore' ? ctx.gore : d) }, gore, systems: {}, i18n: { register() {} }, rng: { value: (n, i) => (i * 0.37) % 1 },
    events: { on: (n, f) => { heard[n] = f; } }, debug: { register() {}, error: (id, e) => errors.push(e) },
    gfx: { litMaterial: (p) => litMaterial(quality === 'low', p), extendMaterial, registerMaterial: (m) => m, uniforms: { uNight: { value: 0 } }, knobs: { register: (o) => { knobs.push(o); return () => knobs.splice(knobs.indexOf(o), 1); } } },
  };
  ctx.camera.position.set(0, 1.7, 5);
  return { ctx, errors, knobs, heard, system: create(ctx) };
}
async function start(o, q) { const w = world(o, q); const ready = w.system.init(); w.ctx.scheduler.flush(); await ready; return w; }
const frame = (w, n = 1) => { for (let i = 0; i < n; i++) { w.system.update(1 / 60); w.system.preRender(); } w.ctx.scene.updateMatrixWorld(true); };

test('people get their mesh, the player the finest, and all goes when the system goes', async () => {
  const w = await start('high'); const { system } = w; const tico = system.create({ preset: 'tico' }); const other = system.create({ seed: 3 }); other.object3D.position.set(1, 0, 0);
  for (const who of ['policeIntervention', 'policeTraffic', 'donaAmelia']) system.create({ preset: who }).object3D.position.set(-1, 0, -2);
  frame(w, 4); assert.deepEqual(w.errors, []); assert.equal(tico.lod, 1); assert.equal(other.lod, 1);
  assert.ok(tico.mesh.geometry.index.count > 2 * other.mesh.geometry.index.count);
  assert.equal(w.knobs.length, 2); w.knobs[0].apply(2, 'high'); w.knobs[1].apply(1, 'high'); frame(w);
  system.dispose(); assert.equal(w.ctx.scene.children.length, 0); assert.equal(w.knobs.length, 0);
});

test('a hit: a wound in the bone texture, dry later; an arm that hangs; a limb that comes off and can be thrown', async () => {
  const w = await start('medium'); const c = w.system.create({ seed: 1, preset: 'guard' }); c.object3D.position.set(2, 0, -1); c.object3D.rotation.y = 0.7; frame(w, 3);
  const e = c.object3D.localToWorld(new Vector3(0.02, 1.25, -0.2)); const at = c.hurt({ ...e, x: e.x, y: e.y, z: e.z, amount: 30, zone: 'torso' }); assert.equal(at.bone, 'chest'); frame(w);
  assert.equal(c.bones[7], 1);
  const piece = c.sever('foreR'); assert.ok(piece.object3D.parent === w.system.root && piece.length > 0.15); frame(w); assert.equal(c.bones[7], 2);
  assert.ok(c.anim.cuts.includes('foreR')); assert.equal(c.sever('foreR'), null);
  for (let i = 0; i < 12; i++) w.system.create({ seed: 100 + i }).object3D.position.set(i * 0.3 - 2, 0, 0); frame(w, 14);
  const some = w.system.list.filter((q) => q.mesh && q !== c).slice(0, 8); for (const q of some) q.sever('shinL');
  assert.ok(w.system.root.children.filter((o) => o.name === 'characters.piece').length <= 4, 'old pieces go');
  c.heal(); frame(w); assert.equal(c.bones[7], 0); assert.equal(c.anim.cuts, null);
  assert.deepEqual(w.errors, []); w.system.dispose();
});

test('with less gore nobody shows a wound or loses a limb', async () => {
  const w = await start('high', { gore: 'reduced' }); const c = w.system.create({ seed: 1 }); frame(w, 2);
  c.wound({ x: 0, y: 1.2, z: -0.2 }); frame(w); assert.equal(c.bones[7], 0); assert.equal(c.sever('armL'), null); w.system.dispose();
});

test('a near mesh is made in slices when a frame loop runs, and the middle figure stands in until then', async () => {
  const w = await start('high'); w.ctx.scheduler.manual = false; const c = w.system.create({ seed: 5 }); frame(w);
  assert.equal(c.lod, 2); assert.equal(w.ctx.scheduler.pending, 1); frame(w); assert.equal(w.ctx.scheduler.pending, 1, 'ordered once');
  w.ctx.scheduler.flush(); await null; await null; frame(w); assert.equal(c.lod, 1); w.system.dispose();
});
