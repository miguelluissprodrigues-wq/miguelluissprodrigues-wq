import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './physics.rig.test.mjs';

const close = (a, b, tol) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

const KINDS = ['terrain', 'static', 'kerb', 'vehicle', 'character', 'prop', 'sensor'];

/** DESIGN 6.3 R6, transcribed: [collision filter, solver filter] by member. */
const R6 = {
  terrain: ['*', '*'],
  static: ['*', '*'],
  kerb: ['character prop', 'character prop'],
  vehicle: ['terrain static vehicle character prop sensor', 'terrain static vehicle prop'],
  character: ['terrain static kerb vehicle character prop sensor', 'prop'],
  prop: ['*', '*'],
  sensor: ['vehicle character', 'vehicle character'],
};
const wants = (a, b, i) => [[a, b], [b, a]].every(([m, o]) => R6[m][i] === '*' || R6[m][i].split(' ').includes(o));

/** Put two boxes of the given kinds into each other in empty air, step, and see what happens. */
function meet(r, ka, kb) {
  const { physics, R } = r;
  const bodies = [];
  const put = (kind, x) => {
    const desc = R.ColliderDesc.cuboid(0.5, 0.5, 0.5);
    const type = { vehicle: 'dynamic', prop: 'dynamic', character: 'kinematic', sensor: 'fixed' }[kind];
    if (type) {
      const b = physics.createBody({ kind, type, x, y: 300, z: 0, colliders: desc.setMass(100), entity: kind + x });
      bodies.push(b);
      return b;
    }
    const g = physics.GROUPS.body[kind];
    const b = physics.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(x, 300, 0));
    const c = physics.world.createCollider(desc.setCollisionGroups(g.collision).setSolverGroups(g.solver), b);
    physics.tag(c, { kind, entity: kind + x });
    bodies.push(b);
    return b;
  };
  const a = put(ka, 0);
  const b = put(kb, 0.9);
  const started = [];
  const off = physics.events.on('contact:start', (e) => started.push(e));
  r.tick(3);
  off();
  const pushed = [a, b].some((o) => o.isDynamic() && Math.abs(o.linvel().x) > 0.01);
  for (const o of bodies) physics.removeBody(o);
  r.tick(1);
  return { reported: started.length > 0, pushed };
}

test('groups matrix: every pair collides, reports and ignores as R6 says', async () => {
  const r = await rig();
  const dynamic = (k) => k === 'vehicle' || k === 'prop';
  const wrong = [];
  for (let i = 0; i < KINDS.length; i++) {
    for (let j = i; j < KINDS.length; j++) {
      const [a, b] = [KINDS[i], KINDS[j]];
      const fixed = (k) => !dynamic(k) && k !== 'character' && k !== 'sensor';
      const got = meet(r, a, b);
      // Pairs without a dynamic body: only those we ask Rapier for (character, sensor).
      const possible = dynamic(a) || dynamic(b) || (a === 'character' && b === 'character')
        || (a === 'character' && b === 'sensor');
      const reported = possible && !(fixed(a) && fixed(b)) && wants(a, b, 0);
      const pushed = (dynamic(a) || dynamic(b)) && wants(a, b, 0) && wants(a, b, 1) && a !== 'sensor' && b !== 'sensor';
      if (got.reported !== reported || got.pushed !== pushed) wrong.push(`${a}-${b} ${JSON.stringify(got)} wanted ${reported}/${pushed}`);
    }
  }
  assert.deepEqual(wrong, []);
  r.done();
});

test('the packed words are those of R6', async () => {
  const r = await rig();
  const G = r.physics.GROUPS;
  assert.equal(G.body.terrain.collision, 0x0001ffff);
  assert.equal(G.body.kerb.collision, 0x00040030);
  assert.equal(G.body.vehicle.collision, 0x0008007b);
  assert.equal(G.body.vehicle.solver, 0x0008002b);
  assert.equal(G.body.character.collision, 0x0010007f);
  assert.equal(G.body.character.solver, 0x00100020);
  assert.equal(G.mask.wheel, 0xffff002f);
  assert.equal(G.mask.ground, 0xffff0007);
  assert.equal(G.mask.sight, 0xffff003b);
  assert.equal(G.mask.character, 0xffff002f);
  r.done();
});

/** A box flying at the west wall of building mass 0 (x = -260), well above the ground. */
async function crash(speed, withSync = false) {
  const r = await rig();
  await r.go(-260, -367);
  const y = r.world.getTile(0, 0).bld.eave[0] - 2;
  const impacts = [];
  const contacts = [];
  r.physics.events.on('impact', (e) => impacts.push(e));
  r.physics.events.on('contact:start', (e) => contacts.push(e));
  const box = r.box(-261.2, y, -367, { mass: 900, friction: 0, linvel: { x: speed, y: 0, z: 0 }, entity: 'crate' });
  r.tick(40, () => { if (withSync) r.physics.sync(); });
  return { r, impacts, contacts, box };
}

for (const sync of [false, true]) {
  test(`impact impulse is m·v within 10 %${sync ? ', also when sync() runs every tick' : ''}`, async () => {
    for (const v of [6, 14, 30]) {
      const { r, impacts, contacts } = await crash(v, sync);
      const wall = impacts.filter((e) => e.b.source === 'building');
      assert.equal(wall.length, 1, `${v} m/s: ${impacts.length} impacts`);
      const [e] = wall;
      assert.ok(Math.abs(e.impulse / (900 * v) - 1) < 0.1, `${v} m/s: ${e.impulse} N·s of ${900 * v}`);
      assert.deepEqual([e.a.kind, e.a.entity, e.b.kind], ['prop', 'crate', 'static']);
      assert.ok(Math.abs(e.point.x + 260) < 0.6 && Math.abs(e.point.z + 367) < 0.6);
      assert.ok(e.normal.x > 0.99, 'points from a to b');
      assert.equal(contacts.filter((c) => c.b.source === 'building').length, 1);
      r.done();
    }
  });
}

test('resting contact gives no impacts; repeated hits are limited to one per 0.25 s', async () => {
  const r = await rig();
  const impacts = [];
  let tick = 0;
  const y = r.world.heightAt(0, -300);
  r.box(0, y + 0.51, -300);
  r.tick(20);
  r.physics.events.on('impact', (e) => impacts.push([tick, e.impulse]));
  r.tick(120);
  assert.deepEqual(impacts, []);
  // Hammer it: 5 m/s into the ground every third tick, with one harder blow in between.
  const b = r.box(20, r.world.heightAt(20, -300) + 0.5, -300, { mass: 100 });
  r.tick(10);
  r.tick(60, (i) => {
    tick = i;
    if (i % 3 === 0) b.setLinvel({ x: 0, y: i === 6 ? -12 : -5, z: 0 }, true);
  });
  assert.ok(impacts.length >= 3 && impacts.length <= 5, JSON.stringify(impacts));
  for (let i = 1; i < impacts.length; i++) assert.ok(impacts[i][0] - impacts[i - 1][0] >= 15);
  assert.ok(Math.abs(impacts[0][1] / 500 - 1) < 0.15, 'the first blow is reported at once');
  assert.ok(Math.abs(impacts[1][1] / 1200 - 1) < 0.15, 'the harder blow inside the quiet time is not lost');
  r.done();
});

test('what rests on a character is silent, light or heavy; a blow is not', async () => {
  for (const mass of [20, 500]) {
    const r = await rig();
    const y = r.world.heightAt(0, -300);
    const walker = r.physics.createCharacterBody(1.7, { x: 0, y, z: -300, entity: 'walker' });
    r.tick(2);
    const impacts = [];
    const box = r.box(0, y + 1.7 + 0.11, -300, { hx: 0.4, hy: 0.1, hz: 0.4, mass, friction: 1, canSleep: false });
    r.tick(20);
    r.physics.events.on('impact', (e) => impacts.push(e));
    r.tick(180);
    close(box.translation().y, y + 1.8, 0.02);
    assert.deepEqual(impacts.map((e) => e.impulse), [], `${mass} kg`);
    box.setLinvel({ x: 0, y: -5, z: 0 }, true);
    r.tick(5);
    assert.equal(impacts.length, 1);
    assert.ok(Math.abs(impacts[0].impulse / (5 * mass) - 1) < 0.15);
    assert.ok(walker.isValid());
    r.done();
  }
});

test('contact:stop carries the tag of a body that was removed', async () => {
  const r = await rig();
  const log = [];
  r.physics.events.on('contact:start', (e) => log.push(['start', e.a.entity, e.b.source]));
  r.physics.events.on('contact:stop', (e) => log.push(['stop', e.a.entity, e.b.source]));
  const b = r.box(0, r.world.heightAt(0, -300) + 0.5, -300, { entity: 'crate' });
  r.tick(10);
  r.physics.removeBody(b);
  r.tick(2);
  assert.deepEqual(log, [['start', 'crate', 'terrain'], ['stop', 'crate', 'terrain']]);
  r.done();
});

test('a vehicle passes through a character without a push, and both are told', async () => {
  const r = await rig();
  const y = r.world.heightAt(0, -300);
  const seen = [];
  r.physics.events.on('contact:start', (e) => seen.push([e.a.kind, e.b.kind].sort().join()));
  r.physics.createCharacterBody(1.7, { x: 5, y, z: -300, entity: 'walker' });
  const car = r.box(0, y + 1.2, -300, { kind: 'vehicle', hx: 1, hy: 0.4, hz: 1, mass: 1200, linvel: { x: 15, y: 0, z: 0 } });
  r.tick(20);
  assert.ok(seen.includes('character,vehicle'));
  assert.ok(Math.abs(car.linvel().x - 15) < 0.01);
  r.done();
});
