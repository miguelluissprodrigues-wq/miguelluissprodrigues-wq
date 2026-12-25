/** What the town makes of the player, added where he and the people meet: his horn, and somebody lying in the street. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { H, fakeVehicle, pedsRig } from '../lib/peds-rig.mjs';

const PLAZA = { x: -95, z: 222 };
/** Somebody who belongs to nobody, standing there. */
const stander = (r, at) => { const a = r.peds.spawnScripted('casual', at); a.release(); const p = a.ped; p.group = null; p.state = 'stay'; p.until = 1e9; return p; };

test('the horn: heads turn, nobody on the pavement jumps; without a car of his nothing', async () => {
  const vehicles = { list: [] }; const r = await pedsRig({ at: [-95, 200], vehicles, fill: false }); const p = stander(r, PLAZA); r.run(0.3);
  const v = fakeVehicle(PLAZA.x - 9, PLAZA.z, Math.PI / 2, 0, { y: r.world.heightAt(PLAZA.x, PLAZA.z) }); v.input = { horn: true, lights: {} }; vehicles.list = [v]; r.run(2, () => v.step(H)); assert.ok(!(p.lookFor > 0), 'somebody else\'s horn');
  r.ctx.systems.player = { ...r.ctx.systems.player, vehicle: v, position: { x: v.x ?? PLAZA.x - 9, y: 0, z: PLAZA.z }, state: 'vehicle' }; let looked = false; r.run(4, () => { v.step(H); looked ||= p.lookFor > 0; });
  assert.ok(looked, 'he looks round'); assert.notEqual(p.state, 'dodge'); assert.ok(Math.hypot(p.x - PLAZA.x, p.z - PLAZA.z) < 1); r.end();
});

test('somebody lies there: who is near looks, or goes away; once', async () => {
  const r = await pedsRig({ at: [-95, 200], fill: false }); const dead = stander(r, PLAZA); const near = [0, 1, 2, 3, 4, 5].map((i) => stander(r, { x: PLAZA.x + 3 * Math.cos(i), z: PLAZA.z + 3 * Math.sin(i) })); r.run(0.3);
  r.peds.knockDown(dead, { dx: 1, dz: 0, speed: 4, stay: true }); let looked = 0; let fled = 0; const seen = new Set(); r.run(3, () => { for (const p of near) { if (p.lookFor > 0 && !seen.has(p)) { seen.add(p); looked++; } if (p.fear && !seen.has(p)) { seen.add(p); fled++; } } });
  assert.equal(looked + fled, near.length, `${looked} looked, ${fled} fled`); assert.ok(looked >= 1); r.end();
});
