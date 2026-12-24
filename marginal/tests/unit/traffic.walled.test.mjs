/** Something of the map stands in a lane: the street must not jam in front of the player. Real map; skipped without `data/`. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { trafficRig } from '../lib/traffic-rig.mjs';

const root = fileURLToPath(new URL('../../data/', import.meta.url));
const skip = await access(root + 'manifest.json').then(() => false, () => 'no data/');

test('a sign stands in the turn at (2215, −371): with the player beside it the queue still moves', { skip }, async () => {
  const AT = [2214, -366];
  const r = await trafficRig({ root, at: AT, clock: 17.6 });
  let longest = 0; let ghosts = 0; let past = 0; const seen = new Set();
  r.run(150, (i) => {
    if (i % 10) return;
    for (const a of r.sim.agents) {
      if (!a.body || Math.hypot(a.body.x - AT[0], a.body.z - AT[1]) > 25) continue;
      seen.add(a);
      if (a.phys?.vehicle.ghost) ghosts++;
      longest = Math.max(longest, a.still);
    }
  });
  for (const a of seen) if (a.gone || Math.hypot(a.body?.x - AT[0], a.body?.z - AT[1]) > 25 || !a.body) past++;
  assert.ok(past > 12, `${past} came through`);
  assert.ok(ghosts > 0, 'some of them through the sign');
  assert.ok(longest < 45, `one stood for ${longest} s`);
  r.end();
});

test('a vehicle that goes through walls is solid for others, stands on the ground, and is solid again afterwards', async () => {
  const r = await trafficRig({ at: [40, -250] });
  const { vehicles, physics } = r;
  const v = vehicles.spawn('hatch_a', { x: 40, z: -248, heading: 1.57 });
  const { collision, solver } = physics.GROUPS.body.vehicle;
  v.ghost = true;
  const c = v.body.collider(0);
  assert.equal(c.collisionGroups() & physics.GROUPS.STATIC, 0);
  assert.ok(c.collisionGroups() & physics.GROUPS.VEHICLE && c.collisionGroups() & physics.GROUPS.TERRAIN);
  r.run(1);
  const p = v.body.translation();
  assert.ok(Math.abs(p.y - physics.groundAt(p.x, p.z)) < 0.1);
  v.ghost = false;
  assert.deepEqual([c.collisionGroups(), c.solverGroups()], [collision, solver]);
  r.end();
});

test('more cars about than bodies: whoever is close to the player has one', async () => {
  const AT = [40, -250];
  const r = await trafficRig({ at: AT, quality: 'low' });
  r.traffic.density(4);
  let bad = 0; let looks = 0; let most = 0;
  r.run(60, (i) => {
    if (i < 1200 || i % 10) return;
    most = Math.max(most, r.traffic.stats().real);
    for (const c of r.traffic.carsNear(...AT, 18)) { looks++; if (!c.vehicle) bad++; }
  });
  assert.ok(most <= 14, `${most} bodies`);
  assert.ok(looks > 20 && bad <= looks * 0.02, `${bad} of ${looks} looks at close ones without a body`);
  r.end();
});
