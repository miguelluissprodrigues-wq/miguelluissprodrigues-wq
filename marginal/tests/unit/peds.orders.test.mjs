/** What a reaction does to somebody on the way or under orders: poses that hold, orders that end or go on, people let go. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Party, Ped } from '../../src/ai/peds/person.js';
import { H, fakeVehicle, pedsRig } from '../lib/peds-rig.mjs';

const PLAZA = { x: -95, z: 222 };
/** Somebody of the crowd in full stride, on an edge without a crossing. */
function stroller(r, speed = 1.45) {
  const { net } = r.peds.sim; const { edges } = r.world.paths; let e = -1;
  for (let i = 0; i < edges.count; i++) if (net.usable(i) && !net.inRoad(2 * i) && !net.onDeck(2 * i) && edges.length[i] > 30) { e = i; break; }
  const p = new Ped(r.peds.sim, { preset: 'casual', seed: 3, x: 0, z: 0 }); r.peds.list.push(p); const g = new Party(r.peds.sim, [2 * e]); g.speed = speed; p.put(g, 0, 4, 0.2); r.run(2.5); assert.equal(p.state, 'walk'); assert.ok(p.speed > 1.2, 'in stride: ' + p.speed); return p;
}

test('hands up, cowering and the call are seen on somebody who was walking or running', async () => {
  const r = await pedsRig({ at: [-60, 160], fill: false, real: true }); const from = () => ({ x: 0, z: 100 });
  for (const speed of [1.45, 3.2]) {
    let p = stroller(r, speed); const x = p.x; const z = p.z;
    for (let i = 0; i < 20; i++) { r.peds.threaten(p, from()); r.run(0.1); if (i > 11) assert.equal(p.character.anim.clip?.name, 'handsUp', `${i} at ${speed} m/s`); }
    assert.equal(p.state, 'hands'); assert.equal(p.character.anim.speed, 0); assert.ok(Math.hypot(p.x - x, p.z - z) < 2.2, 'stands'); r.run(4); assert.equal(p.state, 'walk'); assert.equal(p.character.anim.clip, null, 'arms down when he runs'); r.peds.clearArea(0, 0, 1e6);
    p = stroller(r, speed); assert.equal(p.cower(from(), 5), true); r.run(2); assert.equal(p.state, 'cower'); assert.equal(p.character.anim.clip?.name, 'cower'); r.peds.clearArea(0, 0, 1e6);
    p = stroller(r, speed); p.report = { x: 0, z: 100, done: true }; p.call(); r.run(2); assert.equal(p.state, 'call'); assert.equal(p.character.anim.clip?.name, 'phone'); assert.equal(p.character.anim.phoneOut, 1); r.run(6); assert.equal(p.state, 'walk'); assert.equal(p.character.anim.clip, null); r.peds.clearArea(0, 0, 1e6);
  }
  r.end();
});

/** The calls of `src/player/evicted.js`. */
const evict = (r, p = PLAZA) => { const a = r.peds.spawnScripted('casual', { ...p, heading: 0 }); const o = { a, ped: a.ped, ended: null }; a.runTo({ x: p.x + 20, z: p.z - 16 }, { speed: 4.6 }).then((ok) => { o.ended = ok; if (a.alive) a.release(); }); return o; };

test('a driver who runs off and is knocked down or shot lies there, let go or not', async () => {
  for (const stay of [true, false]) {
    const r = await pedsRig({ at: [-95, 200], fill: false }); const o = evict(r); await r.wait(new Promise(() => {}), 1); const { ped } = o; r.peds.knockDown(ped, { dx: 1, dz: 0, speed: 5, stay }); await r.wait(new Promise(() => {}), 1);
    assert.equal(o.ended, false); assert.equal(ped.scripted, false); assert.equal(ped.state, 'down'); const { x, z } = ped; r.run(1); assert.equal(ped.state, 'down'); assert.ok(Math.hypot(ped.x - x, ped.z - z) < 0.6);
    r.run(12); if (stay) { assert.equal(ped.state, 'down'); assert.equal(ped.health, 0); } else { assert.notEqual(ped.state, 'down'); assert.ok(ped.character.log.includes('getUp')); } assert.equal(r.peds.stats().scripted, 0, 'nobody left behind'); r.end();
  }
});

test('a driver who is aimed at, or hit, is one of the crowd afterwards and goes with it', async () => {
  for (const what of ['threaten', 'startFlee']) {
    const r = await pedsRig({ at: [-95, 200] }); r.peds.clearArea(0, 0, 1e6); r.peds.density(0); const o = evict(r); await r.wait(new Promise(() => {}), 1); const from = { x: o.ped.x, z: o.ped.z + 4 };
    if (what === 'threaten') for (let i = 0; i < 10; i++) { r.peds.threaten(o.ped, from); await r.wait(new Promise(() => {}), 0.1); } else { o.ped.startFlee(from); await r.wait(new Promise(() => {}), 0.2); }
    assert.equal(o.ended, false, what); assert.equal(o.ped.scripted, false); if (what === 'threaten') assert.equal(o.ped.state, 'hands', 'still holds them up'); r.run(6); assert.ok(Math.hypot(o.ped.x - from.x, o.ped.z - from.z) > 8, 'runs'); assert.ok(o.ped.fear);
    r.camera.position.set(5000, 20, 5000); r.camera.updateMatrixWorld(); r.run(90); assert.equal(o.ped.alive, false, 'gone when nobody looks'); r.end();
  }
});

test('an order that a reaction breaks off ends with false; guard and follow go on afterwards', async () => {
  const r = await pedsRig({ at: [-60, 160], fill: false }); const from = { x: -90, z: 200 };
  const over = { threaten: (p) => r.peds.threaten(p, from), flight: (p) => p.startFlee(from), fall: (p) => r.peds.knockDown(p, { dx: 1, dz: 0, speed: 5 }) };
  for (const [name, f] of Object.entries(over)) for (const far of [12, 60]) {
    const a = r.peds.spawnScripted('guard', { x: -100, z: 200 }); const walk = a.walkTo({ x: -100 + far, z: 205 }); await r.wait(new Promise(() => {}), 1); f(a.ped); assert.equal(await r.wait(walk, 1), false, name); r.run(10); assert.equal(a.ped.state, 'stay', name); assert.equal(a.ped.scripted, true);
    assert.equal(await r.wait(a.walkTo({ x: -98, z: 204 }), 40), true, 'and obeys again'); a.dispose();
  }
  const route = [{ x: 20, z: 134 }, { x: 26, z: 134 }]; const at = (a, p) => Math.hypot(a.position.x - p.x, a.position.z - p.z) < 0.7;
  for (const [name, f] of Object.entries(over)) {
    const a = r.peds.spawnScripted('guard', { x: 22, z: 134 }); let ended = false; const g = a.guard(route, { pause: 1 }); g.then(() => { ended = true; }); r.run(3); f(a.ped); r.run(12); let left = 0; let right = 0; let off = 0; r.run(60, () => { if (at(a, route[0])) left++; if (at(a, route[1])) right++; off = Math.max(off, Math.abs(a.position.x - 23)); });
    assert.ok(left > 30 && right > 30, `${name}: ${left} ${right}`); assert.ok(off < 5, 'stays at his post: ' + off); await null; assert.equal(ended, false); a.stop(); assert.equal(await r.wait(g), false); a.dispose();
    const leader = r.peds.spawnScripted('casual', { x: 30, z: 134 }); const b = r.peds.spawnScripted('guard', { x: 26, z: 134 }); void b.follow(leader); r.run(2); f(b.ped); r.run(9); const w = leader.walkTo({ x: 16, z: 134 }); assert.equal(await r.wait(w), true); r.run(6); assert.ok(Math.hypot(b.position.x - leader.position.x, b.position.z - leader.position.z) < 3, name + ': follows again'); b.dispose(); leader.dispose();
  }
  const dead = r.peds.spawnScripted('guard', { x: 22, z: 134 }); const g = dead.guard(route); r.run(1); r.peds.knockDown(dead.ped, { dx: 1, dz: 0, speed: 5, stay: true }); assert.equal(await r.wait(g, 1), false, 'a dead guard guards nothing'); r.end();
});

test('getting in ends with false when something comes between', async () => {
  const vehicles = { list: [] }; const r = await pedsRig({ at: [-60, 160], vehicles, fill: false }); const y = r.world.heightAt(28, 126);
  const cut = { 'another order': (a) => { void a.walkTo({ x: 20, z: 134 }); }, 'a fall': (a) => r.peds.knockDown(a.ped, { dx: 1, dz: 0, speed: 4 }), stop: (a) => a.stop(), 'let go': (a) => a.release(), 'a gun': (a) => r.peds.threaten(a.ped, { x: 0, z: 0 }), 'the vehicle goes': (a, v) => { v.alive = false; vehicles.list = []; }, away: (a) => a.dispose() };
  for (const [name, f] of Object.entries(cut)) for (const when of [0.5, 5.6]) {
    const v = fakeVehicle(28, 126, Math.PI / 2, 0, { y }); vehicles.list = [v]; const a = r.peds.spawnScripted('casual', { x: 20, z: 122 }); const p = a.enterVehicle(v, 0); await r.wait(p, when); if (a.vehicle) assert.fail('in already'); f(a, v); assert.equal(await r.wait(p, 20), false, `${name} after ${when} s`); if (a.alive) a.dispose();
  }
  // The new order is not ended by what is left of the old one.
  const v = fakeVehicle(28, 126, Math.PI / 2, 0, { y }); vehicles.list = [v]; const a = r.peds.spawnScripted('casual', { x: 20, z: 122 }); const p = a.enterVehicle(v, 0); await r.wait(p, 0.5); const w = a.walkTo({ x: 16, z: 134 }); assert.equal(await r.wait(p, 1), false); assert.equal(await r.wait(w), true); assert.equal(await r.wait(a.enterVehicle(v, 0)), true); r.end();
});

test('nobody carries the patience of one street to the next, and nobody walks out before a car', async () => {
  const vehicles = { list: [] }; const r = await pedsRig({ at: [-60, 140], vehicles, fill: false }); const { sim } = r.peds; const { net } = sim; const { edges } = r.world.paths; let e = -1; for (let i = 0; i < edges.count; i++) if (!net.inRoad(2 * i) && edges.length[i] > 8 && edges.length[i] < 200 && Math.hypot(edges.xz[2 * edges.vertStart[i]] + 60, edges.xz[2 * edges.vertStart[i] + 1] - 140) < 80) { e = i; break; }
  const q = net.point(2 * e, net.length(2 * e) / 2, 0, [0, 0, 0]); const y = r.world.heightAt(q[0], q[1]); const p = { fear: null, waited: 0, pace: 1.4, flight: 4 };
  for (const waited of [0, 13, 40]) { p.waited = waited; vehicles.list = [fakeVehicle(q[0] - 12, q[1], Math.PI / 2, 14, { y })]; r.run(H); assert.equal(sim.mayCross(p, -1, 2 * e), false, `a car 12 m away at 14 m/s, waited ${waited} s`); vehicles.list = []; r.run(H); assert.equal(sim.mayCross(p, -1, 2 * e), true); }
  // A gap of three seconds is taken by those only who have waited long.
  vehicles.list = [fakeVehicle(q[0] - 38, q[1], Math.PI / 2, 10, { y })]; r.run(H); p.waited = 0; const early = sim.mayCross(p, -1, 2 * e); p.waited = 13; const late = sim.mayCross(p, -1, 2 * e); assert.deepEqual([early, late], [false, true]); r.end();
});

test('misuse is told at the call', async () => {
  const r = await pedsRig({ at: [-95, 200], fill: false }); const a = r.peds.spawnScripted('casual', PLAZA); const x = { ...a.position };
  for (const o of [undefined, {}, { dx: 1 }, { dx: NaN, dz: 0 }, { dx: 1, dz: 0, speed: NaN }]) assert.throws(() => r.peds.knockDown(a.ped, o), TypeError); assert.throws(() => r.peds.knockDown(null, { dx: 1, dz: 0 }), TypeError);
  assert.throws(() => r.peds.threaten(null, PLAZA), TypeError); assert.throws(() => r.peds.threaten(a.ped), TypeError); assert.throws(() => r.peds.threaten(a.ped, { x: NaN, z: 0 }), TypeError); r.run(1); assert.equal(a.ped.state, 'stay'); assert.deepEqual({ ...a.position }, x); r.end();
});
