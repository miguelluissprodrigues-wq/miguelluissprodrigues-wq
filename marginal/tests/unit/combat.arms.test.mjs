/** The firearms: models within their budget, parts that move and come home, cases, marks in glass, the layers of a shot. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three';
import { CASES, HITS, WEAPONS } from '../../src/content/weapons.js';
import { ACTION, Action, TOLD } from '../../src/gameplay/combat/action.js';
import { Effects, TIERS } from '../../src/gameplay/combat/fx.js';
import { MARK } from '../../src/gameplay/combat/marks.js';
import { anatomy, gripOf, partsOf, roundGeometry, weaponGeometry } from '../../src/gameplay/combat/models.js';
import { Report } from '../../src/gameplay/combat/report.js';
import { CARRIED } from '../../src/characters/hold.js';

const GUNS = Object.keys(WEAPONS).filter((id) => WEAPONS[id].kind === 'gun'); const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m}: ${a} ${b}`);
const triangles = (g) => g.index.count / 3;

test('models: two builds within their budget, whole, with outward faces, and every kind its own shape', () => {
  const boxes = {};
  for (const id of [...GUNS, 'baton']) for (const fine of [true, false]) {
    const g = weaponGeometry(id, { fine }); assert.ok(triangles(g) < (fine ? 2400 : 900), `${id} ${fine} ${triangles(g)}`); const p = g.attributes.position; const n = g.attributes.normal; for (const v of p.array) assert.ok(Number.isFinite(v)); assert.ok(g.index.array.every((i) => i < p.count));
    let wrong = 0; const [a, b, c, m] = Array.from({ length: 4 }, () => new Vector3());
    for (let i = 0; i < g.index.count; i += 3) { const [x, y, z] = [0, 1, 2].map((k) => g.index.array[i + k]); a.fromBufferAttribute(p, x); b.fromBufferAttribute(p, y).sub(a); c.fromBufferAttribute(p, z).sub(a); b.cross(c); m.fromBufferAttribute(n, x).add(a.fromBufferAttribute(n, y)).add(a.fromBufferAttribute(n, z)); if (b.length() > 1e-12 && b.dot(m) < 0) wrong++; }
    assert.equal(wrong, 0, `${id} ${fine}: faces that look inwards`); g.computeBoundingBox(); if (fine) boxes[id] = g.boundingBox.getSize(new Vector3());
  }
  assert.ok(boxes.pistol.z < boxes.revolver.z && boxes.revolver.z < boxes.smg.z && boxes.smg.z < boxes.shotgun.z && boxes.shotgun.z <= boxes.rifle.z + 0.05, 'lengths tell them apart');
});

test('models: the parts make the whole; each muzzle and port is where the metal is', () => {
  for (const id of GUNS) {
    const sum = partsOf(id).reduce((n, part) => n + triangles(weaponGeometry(id, { part, fine: true })), 0); assert.equal(sum, triangles(weaponGeometry(id, { fine: true })), id); assert.ok(partsOf(id).includes('mover'), id); assert.equal(partsOf(id).includes('mag'), gripOf(id).load === 'magazine', id);
    const g = weaponGeometry(id); g.computeBoundingBox(); const { muzzle, eject } = anatomy(id); near(g.boundingBox.min.z, muzzle[2], 0.006, id + ' muzzle'); if (eject) assert.ok(eject[0] > 0 && eject[2] > muzzle[2] && eject[2] < 0, id + ' throws to the right'); assert.ok(roundGeometry(id, true) && CASES[WEAPONS[id].case], id);
  }
});

const run = (a, s, clip, share = () => -1) => { const seen = { slide: 0, swing: 0, told: 0, x: -9, low: 9, moving: 0, order: [] }; for (let t = 1 / 60; t <= s; t += 1 / 60) { a.frame(1 / 60, clip, share(t)); seen.slide = Math.max(seen.slide, a.slide); seen.swing = Math.max(seen.swing, a.swing); seen.x = Math.max(seen.x, a.x); seen.low = Math.min(seen.low, a.x); seen.told |= a.told; if (a.moving) seen.moving = t; for (const k in TOLD) if (a.told & TOLD[k]) seen.order.push(k); } return seen; };

test('a shot: the part runs back and home, the drum turns a sixth, the blow rises at once and settles', () => {
  for (const id of GUNS) {
    const a = new Action(id); a.fired(); const seen = run(a, 1.5, 3); const { def } = a; const [push] = def.blow; near(seen.x, push, push * 0.35, id + ' blow'); assert.ok(seen.low > -0.12, id + ' does not swing about'); assert.equal(a.x, 0, id); assert.equal(a.moving, false); assert.equal(a.live, false, id + ' costs nothing any more');
    if (def.travel) { assert.ok(seen.slide > def.travel * 0.8, id); assert.equal(a.slide, 0); } if (def.drum) near(a.turn, Math.PI / 3, 1e-6, 'a sixth');
    if (def.pump) assert.deepEqual(seen.order, ['back', 'forth']); assert.ok(seen.moving < WEAPONS[id].every + 0.001, `${id} is home before the next shot ${seen.moving}`);
  }
  assert.ok(ACTION.revolver.blow[0] > ACTION.pistol.blow[0] && ACTION.shotgun.blow[0] > ACTION.rifle.blow[0] && ACTION.smg.blow[0] < ACTION.pistol.blow[0], 'each kind its own');
});

test('empty: pistol and rifle stay open until they are loaded; the hands and the parts keep time', () => {
  for (const id of ['pistol', 'rifle']) { const a = new Action(id); a.fired(); run(a, 1, 0); near(a.slide, a.def.travel, 1e-9, id + ' open'); assert.equal(a.live, false, 'and rests'); run(a, 0.9, 0, (t) => t); near(a.slide, a.def.travel, 1e-9, id); run(a, 0.2, 0, (t) => 0.9 + t / 2); a.frame(1 / 60, 12, -1); run(a, 0.3, 12); assert.equal(a.slide, 0, id + ' closed'); }
  const full = (id, seconds) => { const a = new Action(id); a.frame(1 / 60, 0, 0); return [a, run(a, seconds, 0, (t) => t / seconds)]; };
  const [, mag] = full('rifle', 2.2); assert.deepEqual(mag.order, ['magOut', 'magIn', 'rack']); const [drum, seen] = full('revolver', 2.3); assert.deepEqual(seen.order, ['open', 'empty', 'round', 'close']); assert.ok(seen.swing > 0.99); drum.frame(1 / 60, 6, -1); drum.frame(1 / 60, 6, -1); assert.equal(drum.moving, false);
  assert.ok(CARRIED.magazine[0] === 0.2 && CARRIED.magazine[3] === 0.74, 'the shares of `hold.js` that `action.js` keeps time with');
  const shells = new Action('shotgun'); shells.work(); assert.deepEqual(run(shells, 0.6, 6).order, ['back', 'forth']);
});

const GLSL = { fogPars: '', fog: '' }; const u = (v) => ({ value: v });
function stage(quality = 'high') {
  const gfx = { uniforms: { uFogColor: u(0), uFogDensity: u(0), uCamPos: u(0), uNight: u(0), uTime: u(0) }, glsl: GLSL, layers: { DECAL: 10, TRANSPARENT: 30, FX: 40 }, litMaterial: (o) => new MeshStandardMaterial(o), lights: { request: () => ({ set() {}, release() {} }) } };
  const ctx = { config: { quality }, gfx, systems: { physics: { groundAt: () => 0 } }, camera: new PerspectiveCamera() }; const root = new Group(); return { ctx, root, fx: new Effects(ctx, root) };
}

test('effects: pooled; a shot makes no more objects than there are; every kind of hit throws something', () => {
  for (const quality of Object.keys(TIERS)) {
    const { fx, root } = stage(quality); const pool = new Set(fx.bits); const p = { x: 0, y: 1, z: -5 }; const d = { x: 0, y: 0, z: -1 };
    for (const id of GUNS) for (let i = 0; i < 30; i++) { fx.flash(p, d, WEAPONS[id].flash); fx.tracer(p, { x: 0, y: 1, z: -40 }); fx.casing(p, { x: 1, z: 0 }, d, WEAPONS[id].case); if (i % 7 === 0) fx.update(1 / 60); }
    assert.ok(fx.bits.every((b) => pool.has(b)) && fx.bits.length === TIERS[quality].bits, quality); for (const m of root.children) assert.ok(!m.isInstancedMesh || m.count === TIERS[quality].casings);
    for (const what of Object.keys(HITS)) { fx.clear(); fx.impact(p, { x: 0, y: 0, z: 1 }, what); assert.ok(fx.count > 0, what); fx.thin(true); const n = fx.count; fx.clear(); fx.impact(p, { x: 0, y: 0, z: 1 }, what); assert.ok(fx.count > 0 && fx.count <= n, what + ' stays when it is thinned'); fx.thin(false); const before = fx.marks.count; fx.hole(p, { x: 0, y: 0, z: 1 }, what); assert.equal(fx.marks.count > before, Boolean(HITS[what].mark), what); }
    for (let i = 0; i < 300; i++) fx.hole({ x: i, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, 'plaster'); assert.equal(fx.marks.count, TIERS[quality].marks, 'no more than the cap');
    fx.clear(); assert.equal(fx.count, 0); fx.dispose(); assert.equal(root.children.length, 0);
  }
});

test('a case: flies, rings on stone and not on grass, lies, and goes', () => {
  for (const [ground, rings] of [['stone', true], ['earth', false]]) {
    const { fx } = stage(); const heard = []; fx.ground = () => ground; fx.rings = (c, hard) => heard.push(hard); fx.casing({ x: 0, y: 1.4, z: 0 }, { x: 1, z: 0 }, { x: 0, z: -1 }, 'small'); let t = 0; for (; fx.falling && t < 6; t += 1 / 60) fx.update(1 / 60);
    const c = fx.shells[0]; assert.ok(t > 0.4 && t < 4, ground + ' ' + t); near(c.y, c.r, 1e-6, 'lies on the ground'); assert.ok(c.x > 0.5 && c.x < 3.5); assert.equal(heard[0], rings); if (rings) assert.ok(heard.length >= 2, 'more than once'); assert.ok(fx.casings.visible); for (let i = 0; i < 60 * 24; i++) fx.update(1 / 60); assert.equal(fx.casings.visible, false, 'and its draw call goes');
  }
});

test('marks on vehicles: holes, a star, the third round takes the pane, the windscreen stays; mended; the oldest vehicle makes room', () => {
  const { fx } = stage('low'); const car = () => ({ object3D: new Group() }); const a = car(); const side = { x: 1, y: 0, z: 0 }; const front = { x: 0, y: 0.4, z: -0.9 }; const { marks } = fx;
  marks.body(a, { x: 0.8, y: 0.5, z: 0 }, side); assert.equal(marks.glass(a, { x: 0.8, y: 1.1, z: 0 }, side), 'star'); assert.equal(marks.glass(a, { x: 0.8, y: 1.1, z: 0.2 }, side), 'star'); assert.equal(marks.glass(a, { x: 0.8, y: 1.1, z: 0.05 }, side), 'falls'); assert.equal(marks.glass(a, { x: 0.8, y: 1.1, z: 0.0 }, side), 'gone');
  for (let i = 0; i < 6; i++) assert.equal(marks.glass(a, { x: 0, y: 1.2, z: -1 }, front), 'star'); assert.equal(marks.glass(a, { x: -0.8, y: 1.1, z: 0 }, { x: -1, y: 0, z: 0 }), 'star', 'the other side is another pane'); assert.equal(a.object3D.children.length, 1, 'one draw call'); assert.ok([...a.object3D.children[0].geometry.attributes.aSort.array].includes(MARK.gap));
  const more = Array.from({ length: TIERS.low.skins }, car); for (const v of more) marks.body(v, { x: 0.8, y: 0.5, z: 0 }, side); assert.equal(a.object3D.children.length, 0, 'the one hit longest ago'); marks.mend(more[0]); assert.equal(more[0].object3D.children.length, 0);
});

test('a shot is heard in three layers: by the place, late from afar, and with the bank\'s own sounds as soon as it has them', () => {
  const heard = []; const own = new Set(); let walls = 8; const sys = { physics: { GROUPS: { STATIC: 1 }, raycast: () => (walls ? { distance: walls } : null) }, sound: (name, p, o) => { if (name === 'gun.blast.rifle') return null; heard.push({ name, ...o }); return {}; }, has: (n) => own.has(n) }; const p = { x: 0, y: 1.4, z: 0 };
  let r = new Report(sys); r.shot('pistol', 'shot.pistol', p, p); const [blast, works, ...answers] = heard.splice(0); assert.equal(blast.delay, 0); assert.ok(works.delay > 0 && works.delay < 0.05); assert.equal(answers.length, 2); assert.ok(answers.every((o) => o.delay > 0.03 && o.delay < 0.2 && o.gain < blast.gain && o.pitch < 0.8), 'the street, at once');
  walls = 0; r = new Report(sys); r.shot('rifle', 'shot.rifle', p, p); const open = heard.splice(0); assert.equal(open.length, 3); assert.ok(open[2].delay > 0.25 && open[2].gain < 0.2, 'the open, late and low'); r.shot('rifle', 'shot.rifle', p, { x: 343, y: 1.4, z: 0 }); const far = heard.splice(0); assert.equal(far.length, 1); near(far[0].delay, 1, 1e-6, 'a second for 343 m');
  own.add('gun.works.smg').add('gun.street').add('gun.open').add('gun.blast.smg').add('gun.blast.rifle'); r = new Report(sys); walls = 8; r.shot('smg', 'shot.smg', p, p); assert.deepEqual(heard.splice(0).map((o) => o.name), ['gun.blast.smg', 'gun.works.smg', 'gun.street']); r.shot('rifle', 'shot.rifle', p, p); assert.equal(heard.splice(0)[0].name, 'shot.rifle', 'the old one until it is made'); r.hands(TOLD.magOut | TOLD.rack, p, true); assert.equal(heard.splice(0).length, 2); r.ring({ size: 'small', l: 0.024, hits: 1 }, false, 3); assert.equal(heard.length, 0);
});
