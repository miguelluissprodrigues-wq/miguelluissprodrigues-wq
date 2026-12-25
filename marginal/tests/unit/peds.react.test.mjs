/** Reactions and scripted people, on the fixture with stand-in figures and vehicles. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { H, fakeVehicle, pedsRig } from '../lib/peds-rig.mjs';

const types = (r, t) => r.heard.filter((e) => e[0] === t).map((e) => e[1]);
/** Somebody standing on the plaza of the fixture. */
const PLAZA = { x: -95, z: 222 };

test('knocked down by a vehicle: falls, events, gets up and limps away; or stays down and fades', async () => {
  const vehicles = { list: [] }; const r = await pedsRig({ at: [-95, 200], vehicles, fill: false });
  for (const [speed, stays] of [[7, false], [15, true]]) {
    r.heard.length = 0; const a = r.peds.spawnScripted('casual', { ...PLAZA, heading: 1 }); a.release(); const p = a.ped; p.group = null; p.state = 'stay'; p.until = 1e9; r.run(0.5);
    const y = r.world.heightAt(PLAZA.x, PLAZA.z); const v = fakeVehicle(PLAZA.x - 9, PLAZA.z + 0.3, Math.PI / 2, speed, { y }); vehicles.list = [v]; p.dodgedAt = 1e9; p.dodged = v.id; p.age = 1;
    r.run(1.6, () => v.step(H)); const [k] = types(r, 'ped:knockdown'); assert.ok(k, 'knocked at ' + speed); assert.equal(k.ped, p); assert.equal(k.by, v); assert.equal(p.state, 'down'); assert.ok(p.x > PLAZA.x + 1, 'thrown ahead');
    const [i] = types(r, 'vehicle:impact'); assert.equal(i.other.kind, 'character'); assert.equal(i.other.entity, p); assert.ok(Math.abs(i.impulse - 75 * speed) < 1); assert.equal(types(r, 'ped:knockdown').length, 1, 'once');
    vehicles.list = [];
    if (stays) { r.camera.position.set(400, 60, -400); r.run(40); assert.equal(p.alive, false, 'gone'); } else { r.run(9); assert.ok(p.character.log.includes('getUp')); assert.ok(['walk', 'goto'].includes(p.state), p.state); assert.ok(p.pace < 1); r.peds.clearArea(0, 0, 1e6); }
  }
  r.end();
});

test('at walking pace a vehicle harms nobody', async () => {
  const vehicles = { list: [] }; const r = await pedsRig({ at: [-95, 200], vehicles, fill: false }); r.peds.spawnScripted('casual', PLAZA); const v = fakeVehicle(PLAZA.x - 4, PLAZA.z, Math.PI / 2, 1.5, { y: r.world.heightAt(PLAZA.x, PLAZA.z) }); vehicles.list = [v]; r.run(3, () => v.step(H)); assert.equal(types(r, 'ped:knockdown').length, 0); r.end();
});

test('people jump aside from a car on the square', async () => {
  const vehicles = { list: [] }; const r = await pedsRig({ at: [-95, 200], vehicles, fill: false }); let dodged = 0; let hit = 0; const n = 24;
  for (let i = 0; i < n; i++) {
    r.heard.length = 0; const a = r.peds.spawnScripted('casual', { ...PLAZA, heading: i }); a.release(); const p = a.ped; p.state = 'stay'; p.until = 1e9; r.run(0.1); const v = fakeVehicle(PLAZA.x - 14, PLAZA.z + (i % 5 - 2) * 0.3, Math.PI / 2, 7, { y: r.world.heightAt(PLAZA.x, PLAZA.z), id: i + 10 }); vehicles.list = [v];
    let seen = false; r.run(3, () => { v.step(H); if (p.state === 'dodge') seen = true; }); if (seen) dodged++; if (types(r, 'ped:knockdown').length) hit++; r.peds.clearArea(0, 0, 1e6);
  }
  assert.ok(dodged >= n * 0.7, 'jumped: ' + dodged); assert.ok(hit <= n * 0.4, 'hit: ' + hit); r.end();
});

test('a shot: people run away or cower, somebody phones, one report', async () => {
  const r = await pedsRig({ at: [-95, 200], hour: 18 }); r.run(2); const at = { x: -95, z: 215 }; const near = r.peds.list.filter((p) => Math.hypot(p.x - at.x, p.z - at.z) < 40); assert.ok(near.length > 4, 'people there: ' + near.length); const before = near.map((p) => Math.hypot(p.x - at.x, p.z - at.z));
  r.ctx.events.emit('crime', { kind: 'gunfire', ...at, severity: 3, witnessed: false }); r.run(6); assert.ok(types(r, 'ped:flee').length >= near.length * 0.6); const after = near.map((p) => Math.hypot(p.x - at.x, p.z - at.z)); const farther = after.filter((d, i) => d > before[i] + 3).length; assert.ok(farther >= near.length * 0.5, `farther: ${farther} of ${near.length}`);
  r.run(40); const reports = types(r, 'crime').filter((c) => c.witnessed); assert.equal(reports.length, 1, 'one call'); assert.equal(reports[0].kind, 'gunfire'); assert.ok(reports[0].by.alive); r.run(30); assert.ok(!r.peds.list.some((p) => p.fear), 'calm again'); r.end();
});

test('a magazine emptied is one incident; shots of others frighten and are not reported', async () => {
  const r = await pedsRig({ at: [-95, 200], hour: 18 }); r.run(2); const at = { x: -95, z: 215 };
  for (let i = 0; i < 24; i++) { r.ctx.events.emit('crime', { kind: 'gunfire', x: at.x + i * 0.2, z: at.z, severity: 3, witnessed: false }); r.run(0.25); }
  r.run(45); assert.equal(types(r, 'crime').filter((c) => c.witnessed).length, 1); assert.ok(types(r, 'ped:flee').length <= 2 * r.peds.stats().spawned, 'one flight each, more or less');
  r.heard.length = 0; r.run(20); r.ctx.events.emit('crime', { kind: 'gunfire', ...at, severity: 3, witnessed: false, npc: true }); r.run(45);
  assert.ok(types(r, 'ped:flee').length > 0); assert.equal(types(r, 'crime').filter((c) => c.witnessed).length, 0); r.end();
});

test('the dead lie until nobody looks or their time is up; only so many', async () => {
  const r = await pedsRig({ at: [-95, 200], fill: false, quality: 'low' }); r.camera.position.set(PLAZA.x, r.world.heightAt(PLAZA.x, PLAZA.z) + 9, PLAZA.z + 14); r.camera.lookAt(PLAZA.x, r.world.heightAt(PLAZA.x, PLAZA.z), PLAZA.z); r.camera.updateMatrixWorld();
  const all = []; for (let i = 0; i < 6; i++) { const a = r.peds.spawnScripted('casual', { x: PLAZA.x + i - 3, z: PLAZA.z }); a.release(); all.push(a.ped); r.run(0.2); r.peds.knockDown(a.ped, { dx: 1, dz: 0, speed: 4, stay: true }); }
  r.run(20); assert.equal(all.filter((p) => p.alive).length, 4, 'as many as the tier keeps'); const last = all.at(-1); assert.ok(last.alive && last.state === 'down');
  r.camera.position.z += 400; r.run(3); assert.equal(all.filter((p) => p.alive).length, 0, 'gone when nobody looks'); r.end();
});

test('hands up while aimed at, then away', async () => {
  const r = await pedsRig({ at: [-95, 200], fill: false }); const a = r.peds.spawnScripted('casual', PLAZA); a.release(); const p = a.ped; p.state = 'stay'; p.until = 1e9; const from = { x: PLAZA.x + 5, z: PLAZA.z };
  for (let i = 0; i < 30; i++) { r.peds.threaten(p, from); r.run(0.1); } assert.equal(p.state, 'hands'); assert.ok(p.character.log.includes('handsUp')); assert.ok(Math.abs(p.h - Math.PI / 2) < 0.1, 'faces the danger'); r.run(8); assert.notEqual(p.state, 'hands'); assert.ok(Math.hypot(p.x - from.x, p.z - from.z) > 6); r.end();
});

test('the player bumps into somebody: a look and a gesture, no fall', async () => {
  const r = await pedsRig({ at: [-95, 200], fill: false }); const a = r.peds.spawnScripted('casual', PLAZA); a.release(); const p = a.ped; p.state = 'stay'; p.until = 1e9; const player = { position: { x: PLAZA.x - 3, y: r.world.heightAt(PLAZA.x, PLAZA.z), z: PLAZA.z }, state: 'foot' }; r.ctx.systems.player = player;
  r.run(2, () => { player.position.x += 1.6 * H; }); assert.ok(p.character.look, 'looks'); assert.deepEqual(p.character.last[1].layer, 'upper'); assert.equal(types(r, 'ped:knockdown').length, 0); r.end();
});

test('scripted people: walk, run, face, follow, guard, see, play, vehicles, stop', async () => {
  const vehicles = { list: [] }; const r = await pedsRig({ at: [-60, 160], vehicles, fill: false }); const a = r.peds.spawnScripted('guard', { x: -100, z: 200, heading: 0 }); const at = (p, d = 0.6) => Math.hypot(a.position.x - p.x, a.position.z - p.z) < d;
  assert.equal(await r.wait(a.walkTo({ x: -98, z: 205 })), true); assert.ok(at({ x: -98, z: 205 }));
  const far = { x: 60, z: 134 }; const used = new Set(); const walk = a.runTo(far); for (let i = 0; i < 100 && a.done; i++) { r.run(0.5); await null; await null; if (a.ped.group) used.add(a.ped.edge() >> 1); } assert.equal(await r.wait(walk, 90), true, 'arrived'); assert.ok(at(far), JSON.stringify(a.position)); assert.ok(used.size > 1, 'along the paths');
  assert.equal(await r.wait(a.face(2)), true); assert.ok(Math.abs(a.heading - 2) < 0.05); assert.equal(await r.wait(a.play('wave')), true);
  const spot = { x: far.x + Math.sin(2) * 6, y: a.position.y, z: far.z - Math.cos(2) * 6 }; assert.equal(a.canSee(spot), true); assert.equal(a.canSee({ x: far.x - Math.sin(2) * 6, z: far.z + Math.cos(2) * 6 }), false, 'behind'); assert.equal(a.canSee(spot, { range: 4 }), false);
  const first = a.walkTo({ x: 40, z: 134 }); r.run(1); const second = a.walkTo({ x: 50, z: 134 }); assert.equal(await r.wait(first), false, 'interrupted'); assert.equal(await r.wait(second), true);
  const leader = r.peds.spawnScripted('casual', { x: 52, z: 134 }); const f = a.follow(leader); const w = leader.walkTo({ x: 20, z: 134 }); assert.equal(await r.wait(w), true); r.run(4); assert.ok(at(leader.position, 3), 'keeps up'); a.stop(); assert.equal(await r.wait(f), false);
  const route = [{ x: 20, z: 134 }, { x: 26, z: 134 }]; const g = a.guard(route, { pause: 1 }); let left = 0; let right = 0; r.run(40, () => { if (at(route[0])) left++; if (at(route[1])) right++; }); assert.ok(left > 30 && right > 30, `${left} ${right}`); a.stop(); assert.equal(await r.wait(g), false);
  const v = fakeVehicle(28, 126, Math.PI / 2, 0, { y: r.world.heightAt(28, 126) }); vehicles.list = [v]; for (const seat of [0, 1]) { assert.equal(await r.wait(a.enterVehicle(v, seat)), true, 'in seat ' + seat); assert.equal(a.vehicle, v); assert.equal(v.occupants[seat], a.ped); assert.equal(await r.wait(a.exitVehicle()), true); assert.equal(a.vehicle, null); assert.equal(v.occupants[seat], null); assert.ok(Math.hypot(a.position.x - 28, a.position.z - 126) < 2.5); }
  r.peds.knockDown(a.ped, { dx: 1, dz: 0, speed: 5 }); assert.equal(a.down, true); assert.equal(await r.wait(a.walkTo(far)), false, 'cannot walk now'); r.run(9); assert.equal(a.down, false); assert.throws(() => a.walkTo('no.such'), RangeError); a.release(); r.run(3); assert.equal(a.ped.scripted, false); leader.dispose(); assert.equal(leader.alive, false); r.end();
});

test('nearest, density, clearArea; the same seed gives the same people', async () => {
  const one = async () => { const r = await pedsRig({ at: [0, 100], hour: 18 }); r.run(20); const s = r.peds.list.map((p) => [p.preset, p.seed, +p.x.toFixed(3), +p.z.toFixed(3)].join()).sort(); return [r, s]; }; const [r, a] = await one(); const [r2, b] = await one(); assert.deepEqual(a, b); r2.end();
  const p = r.peds.list[0]; assert.equal(r.peds.nearest(p.x, p.z, 1), r.peds.list.reduce((m, q) => (Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(m.x - p.x, m.z - p.z) ? q : m))); assert.equal(r.peds.nearest(p.x, p.z, 1, () => false), null); const n = r.peds.clearArea(p.x, p.z, 30, 5); assert.ok(n > 0); r.run(4); assert.ok(!r.peds.list.some((q) => q.age < 4 && Math.hypot(q.x - p.x, q.z - p.z) < 28), 'kept clear');
  r.peds.density(0); r.camera.position.set(5000, 10, 5000); r.run(60); assert.equal(r.peds.list.length, 0, 'all gone: ' + r.peds.list.length); assert.throws(() => r.peds.density(-1), RangeError); r.end();
});

test('strings exist in both languages', async () => {
  const { STRINGS } = await import('../../src/ai/peds/strings.js'); const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [p + k] : keys(v, p + k + '.'))); assert.deepEqual(keys(STRINGS.en), keys(STRINGS.pt));
});
