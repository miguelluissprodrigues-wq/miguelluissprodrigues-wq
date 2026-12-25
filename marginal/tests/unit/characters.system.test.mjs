/** The system without a browser: people, levels, harm, pieces, knobs, and that everything is given back. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, PerspectiveCamera, Scene, ShaderLib, Vector3 } from 'three';
import create from '../../src/characters/index.js';
import { LIMBS } from '../../src/characters/injury.js';
import { B, BONE_COUNT } from '../../src/characters/skeleton.js';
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

test('a cut has a direction and is told to the shader, on the body and on the piece; everybody else has none', async () => {
  const w = await start('high'); const c = w.system.create({ seed: 1, preset: 'guard' }); const other = w.system.create({ seed: 2 }); other.object3D.position.x = 1; frame(w, 4);
  const cut = (d) => { const list = []; for (let b = 0; b < BONE_COUNT; b++) { const o = b * 16; const m = [0, 1, 2, 4, 5, 6, 8, 9, 10].reduce((s, i) => s + d[o + i] ** 2, 0); if (d[o + 15] === 0) { assert.equal(m, 0); list.push([b, Math.hypot(d[o + 3], d[o + 7], d[o + 11])]); } else assert.equal(d[o + 15], 1); } return list; };
  const piece = c.sever('thighL'); frame(w); const on = cut(c.bones);
  assert.deepEqual(on.map((x) => x[0]).sort((a, b) => a - b), [...LIMBS.thighL.index].sort((a, b) => a - b)); for (const [, l] of on) assert.ok(Math.abs(l - 1) < 1e-5);
  const p = cut(piece.object3D.children[0].skeleton.boneTexture.image.data); assert.equal(p.length, BONE_COUNT - LIMBS.thighL.index.length); for (const [b, l] of p) if (b) assert.ok(Math.abs(l - 1) < 1e-5);
  assert.equal(cut(other.bones).length, 0); c.heal(); frame(w); assert.equal(cut(c.bones).length, 0); w.system.dispose();
});

test('what a lost hand held is out of sight, the trolley stands, the stick is gone; healed, all is back', async () => {
  const w = await start('high'); const { system } = w; const lady = system.create({ preset: 'donaAmelia' }); const man = system.create({ preset: 'casual', outfit: { items: ['stick'] } }); man.object3D.position.x = 1;
  const gun = new Object3D(); const anchor = man.attach(gun, 'handR'); const left = man.attach(new Object3D(), 'handL'); frame(w, 40); assert.ok(anchor.visible); assert.ok(man.anim.propScale > 0.2);
  man.sever('foreR'); lady.sever('armR'); assert.equal(anchor.visible, false); frame(w, 40);
  assert.equal(anchor.visible, false); assert.equal(left.visible, true); assert.equal(man.anim.propScale, 0); assert.equal(lady.anim.propScale, 1);
  const p = B.prop * 3; assert.ok(Math.abs(lady.anim.P[p + 1]) < 1e-6 && lady.anim.Q[B.prop * 4] === 0, 'upright on the ground'); man.play('phone', { fade: 0 }); frame(w, 4); assert.equal(man.anim.propScale, 0);
  man.stop({ fade: 0 }); man.heal(); frame(w, 60); assert.ok(anchor.visible && man.anim.propScale > 0.2); w.system.dispose();
});

test('the foot that stood on a kerb is level again as soon as nobody measures it', async () => {
  const w = await start('high'); w.ctx.systems.physics = { groundAt: (x) => (x < 0 ? 0.12 : 0) }; const c = w.system.create({ seed: 4 }); frame(w, 30); assert.ok(Math.max(...c.anim.floors) > 0.1, c.anim.floors.join());
  w.ctx.camera.position.z = 17; frame(w, 3); assert.equal(c.lod, 1); assert.deepEqual([...c.anim.floors], [0, 0]); frame(w, 60); assert.deepEqual([...c.anim.floorNow], [0, 0]); w.system.dispose();
});

test('wrong words and numbers for harm throw, too much is clamped', async () => {
  const w = await start('high'); const c = w.system.create({ seed: 1 }); frame(w, 2);
  c.setInjury({ armL: 5, legL: -9 }); assert.equal(c.anim.wantSlack[0], 1); assert.equal(c.anim.wantLame[0], 0);
  assert.throws(() => c.setInjury({ armX: 1 }), /unknown limb: armX/); assert.throws(() => c.setInjury({ armL: NaN }), /armL is NaN/); assert.throws(() => c.setInjury({ legR: '1' }), /legR/);
  assert.throws(() => c.wound({ x: NaN, y: 1, z: 0 }), /place/); assert.throws(() => c.wound({ x: 0, y: 1, z: 0, zone: 'tail' }), /unknown zone: tail/); assert.throws(() => c.wound({ x: 0, y: 1, z: 0, radius: 0 }), /radius/);
  assert.ok(c.wound({ x: 0, y: 1, z: 0, zone: null })); w.system.dispose();
});

test('the setting turned down while limbs lie about: people are whole and the pieces gone; turned up, what was lost is lost', async () => {
  const w = await start('high'); const c = w.system.create({ seed: 1 }); frame(w, 2); c.sever('shinL'); frame(w); const pieces = () => w.system.root.children.filter((o) => o.name === 'characters.piece').length; assert.equal(pieces(), 1);
  w.ctx.gore = 'off'; frame(w); assert.equal(pieces(), 0); assert.equal(c.anim.cuts, null); assert.equal(c.bones[7], 0); w.ctx.gore = 'full'; frame(w); assert.deepEqual(c.anim.cuts, ['shinL']); w.system.dispose();
});

test('a pixel of a wounded person reads two wounds on Medium, four on High; the weave is off on Medium until somebody asks for it', async () => {
  for (const [q, n, level] of [['medium', 2, 1], ['high', 4, 0]]) { const w = await start(q); const c = w.system.create({ seed: 1 }); frame(w, 2); for (let i = 0; i < 4; i++) c.wound({ x: 0, y: 1 + i / 10, z: -0.1 }); frame(w); assert.equal(c.bones[7], n); assert.equal(w.knobs.find((k) => k.id === 'characters.fine').start[q], level); w.system.dispose(); }
});

test('solid middle and far figures have no discard; who dissolves is drawn by a call of his own', async () => {
  const w = await start('high'); const { system } = w; const mesh = (name) => system.root.children.find((o) => o.name === name); const people = [];
  for (let i = 0; i < 6; i++) { const c = system.create({ seed: i }); c.object3D.position.set(i - 3, 0, i < 3 ? -40 : -120); people.push(c); } frame(w);
  assert.deepEqual([mesh('characters.mid').count, mesh('characters.far').count, mesh('characters.mid.fading').visible, mesh('characters.far.fading').visible], [3, 3, false, false]);
  people[0].fadeOut(1); people[4].fadeOut(1); frame(w, 20); assert.deepEqual(['mid', 'far', 'mid.fading', 'far.fading'].map((n) => mesh('characters.' + n).count), [2, 2, 1, 1]);
  const text = (m) => { const s = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader }; m.onBeforeCompile(s); return s.fragmentShader; };
  assert.ok(!text(mesh('characters.mid').material).includes('discard')); assert.ok(text(mesh('characters.mid.fading').material).includes('discard')); w.system.dispose();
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
