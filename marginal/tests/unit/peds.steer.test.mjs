/** Local steering, walls and the near grid. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Near, SPACE, steer, vehicleGap } from '../../src/ai/peds/steer.js';
import { TileWalls, Walls, crosses } from '../../src/ai/peds/walls.js';
import { wrap } from '../../src/ai/peds/person.js';
import { loadFromDisk } from '../lib/node-world.mjs';

/** Two streams in a corridor of `width` metres and 40 m length; everybody goes to the other end and starts again. */
function corridor({ width, people, seconds, speeds }) {
  const list = []; const near = new Near(); const out = { heading: 0, slow: 1 }; const others = []; const half = width / 2;
  for (let i = 0; i < people; i++) { const east = i % 2 === 0; list.push({ x: i / people * 40, z: (east ? 1 : -1) * Math.min(0.35, half - 0.35), h: east ? Math.PI / 2 : -Math.PI / 2, dir: east ? 1 : -1, speed: 0, v: speeds(i), stuck: 0, thin: false, passed: 0, group: null }); }
  let closest = Infinity; let worst = 0; let outside = 0; const h = 1 / 20;
  for (let t = 0; t < seconds; t += h) {
    near.fill(list);
    for (const p of list) {
      const along = p.dir > 0 ? Math.PI / 2 : -Math.PI / 2; const side = p.z * p.dir; const lane = Math.min(0.35, half - 0.35);
      const heading = Math.atan2(p.dir * 1.8, -(p.dir * lane - p.z));
      near.query(p.x, p.z, 3.2, others); steer(p, { heading, speed: p.v, side, half, along }, others, [], null, out);
      const e = wrap(out.heading - p.h); p.h += Math.max(-4.5 * h, Math.min(4.5 * h, e)); const go = p.v * out.slow * (Math.abs(e) > 1.3 ? 0.1 : 1); p.speed += Math.max(-5 * h, Math.min(2.6 * h, go - p.speed));
      const dx = Math.sin(p.h) * p.speed * h; p.x += dx; p.z -= Math.cos(p.h) * p.speed * h; p.z = Math.max(-half, Math.min(half, p.z));
      if (dx * p.dir < 0.3 * p.v * h) p.stuck += h; else p.stuck = Math.max(0, p.stuck - 2 * h); p.thin = p.stuck > 1.2; worst = Math.max(worst, p.stuck); p.passed += dx * p.dir;
      if (Math.abs(p.z) > half - 0.15) outside++;
      if (p.x > 40) p.x -= 40; if (p.x < 0) p.x += 40;
    }
    for (const a of list) for (const b of list) if (a !== b) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
  }
  return { closest, worst, outside, progress: list.map((p) => p.passed / (p.v * seconds)) };
}

test('two streams pass in a corridor of 1.8 m without a deadlock', () => {
  const r = corridor({ width: 1.8, people: 14, seconds: 180, speeds: (i) => 1.1 + (i * 37 % 10) * 0.05 });
  assert.ok(r.worst < 6, 'longest standstill ' + r.worst); assert.ok(Math.min(...r.progress) > 0.6, 'slowest progress ' + Math.min(...r.progress));
});
test('a promenade of 4 m flows freely', () => {
  const r = corridor({ width: 4, people: 20, seconds: 120, speeds: (i) => 1 + (i % 7) * 0.12 });
  assert.ok(Math.min(...r.progress) > 0.8, 'slowest ' + Math.min(...r.progress)); assert.ok(r.closest > 0.2, 'closest ' + r.closest);
});
test('head-on: both keep right', () => {
  const out = { heading: 0, slow: 1 }; const a = { x: 0, z: 0, h: Math.PI / 2, speed: 1.4, group: null }; const b = { x: 2.4, z: 0.02, h: -Math.PI / 2, speed: 1.4, group: null };
  steer(a, { heading: Math.PI / 2, speed: 1.4, side: 0, half: 1.5, along: Math.PI / 2 }, [a, b], [], null, out); assert.ok(out.heading > Math.PI / 2, 'turns to the right');
  steer(a, { heading: Math.PI / 2, speed: 1.4, side: 0, half: 1.5, along: Math.PI / 2 }, [a], [], null, out); assert.equal(out.heading, Math.PI / 2); assert.ok(SPACE > 0.4);
});
test('round a parked vehicle', () => {
  const v = { x: 3, z: 0, fx: 0, fz: -1, half: 2, wide: 0.9 }; assert.ok(Math.abs(vehicleGap(v, 0, 0) - 2.1) < 1e-9); assert.ok(vehicleGap(v, 3, 1) < 0); assert.ok(Math.abs(vehicleGap(v, 3, 5) - 3) < 1e-9);
  const out = {}; const me = { x: 1.3, z: 0, h: Math.PI / 2, speed: 1, group: null }; steer(me, { heading: Math.PI / 2, speed: 1.4, side: 0, half: Infinity, along: 0 }, [], [v], null, out); assert.ok(Math.abs(out.heading - Math.PI / 2) > 0.7);
});
test('near grid finds the same as a search through all', () => {
  const list = Array.from({ length: 300 }, (_, i) => ({ x: (i * 7919 % 1000) / 10 - 50, z: (i * 104729 % 1000) / 10 - 50 })); const near = new Near(); near.fill(list); const out = [];
  for (let k = 0; k < 60; k++) { const x = k - 30; const z = (k * 13) % 50 - 25; near.query(x, z, 5, out, 999); assert.deepEqual(new Set(out), new Set(list.filter((p) => Math.hypot(p.x - x, p.z - z) <= 5))); }
});
test('walls of the fixture: nobody ends inside, free lines', async () => {
  const world = await loadFromDisk(); const data = await world.loadTile(0, 1); const t = { ix: 0, iz: 1, x0: data.x0, z0: data.z0, x1: data.x1, z1: data.z1, data };
  const w = new TileWalls(t); for (const _ of w.build(world)) void _; const walls = new Walls(world); walls.add(w); let pushed = 0;
  for (let i = 0; i < data.bld.count; i++) {
    if (!world.classes.buildingKind[data.bld.kind[i]].solid) continue; const v = data.bld.vertStart[data.bld.ringStart[i]]; const xz = data.bld.xz; const mx = (xz[2 * v] + xz[2 * v + 2]) / 2; const mz = (xz[2 * v + 1] + xz[2 * v + 3]) / 2;
    if (mx < t.x0 + 1 || mx > t.x1 - 1 || mz < t.z0 + 1 || mz > t.z1 - 1) continue;
    const dx = xz[2 * v + 2] - xz[2 * v]; const dz = xz[2 * v + 3] - xz[2 * v + 1]; const l = Math.hypot(dx, dz); const nx = dz / l; const nz = -dx / l; if (l < 2) continue;
    assert.equal(walls.free(mx - nx, mz - nz, mx + nx, mz + nz), false, 'the wall is in the way'); const p = { x: mx + nx * 0.1, z: mz + nz * 0.1 }; assert.ok(walls.clearance(p.x, p.z) < 0.11); walls.resolve(p, 0.22); assert.ok((p.x - mx) * nx + (p.z - mz) * nz > 0.2, 'pushed out on the same side'); pushed++;
  }
  assert.ok(pushed > 3, 'walls tested: ' + pushed); assert.ok(crosses(0, 0, 2, 2, 0, 2, 2, 0)); assert.ok(!crosses(0, 0, 1, 1, 3, 0, 4, 4)); assert.equal(walls.known(1e4, 1e4), false);
});
