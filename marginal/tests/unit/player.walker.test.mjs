/** The body on foot, on real physics: speeds, turns, jumps, steps, slopes, walls, water, ledges. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rig, H } from '../lib/physics-rig.mjs';
import { provingGround } from '../lib/vehicles-rig.mjs';
import { GAIT, Walker } from '../../src/player/walker.js';

const EAST = Math.PI / 2;
/** A walker on a ground; `go(seconds, command, each)` runs it. */
async function onFoot({ at = [0, 0], y, heading = EAST, height, surface, given, seaAt } = {}) {
  const r = await rig({ at, lod0: 400, given: given ?? (height ? await provingGround(height, surface) : undefined) });
  await r.go(...at);
  const w = new Walker({ physics: r.physics, world: r.world, seaAt });
  const seen = [];
  w.place(at[0], y ?? r.physics.groundAt(...at), at[1], heading);
  r.physics.sync();
  return {
    ...r, w, seen,
    go(seconds, c = {}, each = () => {}) {
      for (let i = 0; i < Math.round(seconds / H); i++) {
        r.tick(1, () => { w.tick(H, { dx: 0, dz: 0, push: 0, ...c, jump: c.jump && i === 0 }); seen.push(...w.events.splice(0)); });
        const p = w.body.translation();
        if (each({ x: p.x, y: p.y - 0.02, z: p.z }, i) === false) break;
      }
      const p = w.body.translation();
      return { x: p.x, y: p.y - 0.02, z: p.z };
    },
    has: (type) => seen.find((e) => e.type === type),
    end() { w.remove(); r.tick(1); r.done(); },
  };
}
const east = { dx: 1, dz: 0, push: 1 };

test('walks, runs, sprints and crouches at the speeds of the table, and what is shown is the speed over the ground', async () => {
  const s = await onFoot({ height: () => 5 });
  for (const [c, v] of [[{ push: 0.5 }, 1.36], [{ push: 1 }, GAIT.run], [{ push: 1, sprint: true }, GAIT.sprint], [{ push: 1, crouch: true }, GAIT.crouch]]) {
    s.w.place(0, 5, 0, EAST);
    s.go(1, { ...east, ...c });
    const a = s.go(0, {}); const b = s.go(1, { ...east, ...c });
    assert.ok(Math.abs(b.x - a.x - v) < 0.06, `${JSON.stringify(c)}: ${b.x - a.x} of ${v}`);
    assert.ok(Math.abs(s.w.speed - v) < 0.08, 'shown ' + s.w.speed);
  }
  s.w.place(0, 5, 0, EAST);
  let t = 0;
  s.go(1, east, () => { t += H; return s.w.v < GAIT.run * 0.95; });
  assert.ok(t > 0.2 && t < 0.5, `running after ${t} s: not at once, and not late`);
  const from = s.go(0); const to = s.go(1, {});
  assert.ok(to.x - from.x < 0.85, `stops within ${to.x - from.x} m`);
  assert.equal(s.w.speed, 0);
  s.end();
});

test('turns round quickly and never moves sideways to where he faces', async () => {
  const s = await onFoot({ height: () => 5 });
  s.go(1, east);
  let t = 0; let worst = 0; let last = s.go(0);
  s.go(1, { dx: -1, dz: 0, push: 1 }, (p) => {
    const vx = (p.x - last.x) / H; const vz = (p.z - last.z) / H;
    last = p;
    worst = Math.max(worst, Math.abs(vx * Math.cos(s.w.heading) + vz * Math.sin(s.w.heading)));
    t += H;
    return Math.cos(s.w.heading + EAST) < 0.98;
  });
  assert.ok(t < 0.45, `turned in ${t} s`);
  assert.ok(worst < 1.4, `sideways ${worst} m/s`);
  s.end();
});

test('a jump: height, length, time in the air, and it lands where it began', async () => {
  const s = await onFoot({ height: () => 5 });
  s.go(0.2);
  let top = 0; let air = 0;
  s.go(1.2, { jump: true }, (p) => { top = Math.max(top, p.y - 5); if (!s.w.grounded) air += H; });
  assert.ok(top > 0.6 && top < 0.72, `height ${top}`);
  assert.ok(air > 0.55 && air < 0.68, `in the air ${air} s`);
  assert.ok(s.has('jump') && s.has('land'));
  assert.ok(Math.abs(s.go(0).y - 5) < 0.02);
  s.go(1, { ...east, sprint: true });
  let x0 = 0; let x1 = 0;
  s.go(1.2, { ...east, sprint: true, jump: true }, (p) => { if (s.w.grounded && !x1) x0 = p.x; else if (!s.w.grounded) x1 = p.x; });
  assert.ok(x1 - x0 > 3 && x1 - x0 < 4.6, `length ${x1 - x0}`);
  s.end();
});

test('stands still on a slope, walks up and down 35 % without leaving the ground', async () => {
  const s = await onFoot({ height: (x) => 40 + x * 0.35 });
  s.go(0.5);
  const a = s.go(0); const b = s.go(8);
  assert.ok(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) < 0.005, `crept ${Math.hypot(b.x - a.x, b.z - a.z)} m`);
  for (const dx of [1, -1]) {
    let off = 0; let air = 0;
    s.go(3, { dx, dz: 0, push: 1, sprint: true }, (p) => { off = Math.max(off, Math.abs(p.y - s.world.heightAt(p.x, p.z))); if (s.w.phase !== 'ground') air++; });
    assert.equal(air, 0);
    assert.ok(off < 0.14, `off the ground by ${off}`);
  }
  s.end();
});

test('kerbs and the stairs of the footbridge: no fall, and what is drawn has no jumps', async () => {
  const s = await onFoot({ at: [-60, 122], heading: Math.PI });
  let drawn = NaN; let worst = 0; let top = 0; let air = 0;
  s.go(21, { dx: 0, dz: 1, push: 1 }, (p) => {
    const y = p.y + 0.02 + s.w.lift;
    if (drawn === drawn) worst = Math.max(worst, Math.abs(y - drawn));
    drawn = y;
    top = Math.max(top, p.y);
    if (s.w.phase !== 'ground') air++;
    return p.z < 200;
  });
  assert.ok(top > 6.1, `reached ${top} m`);
  assert.ok(s.go(0).z > 195, 'and down again on the other side: z ' + s.go(0).z);
  assert.equal(air, 0, 'never in the air');
  assert.ok(worst < 0.085, `the picture jumps by ${worst} m in a tick`);
  s.end();
});

test('does not go through walls at a sprint, and stands before them without running on the spot', async () => {
  // West wall of the apartment block; the garden wall of the villa, 0.2 m thick.
  for (const [at, dir, limit] of [[[-158, -270], 1, (p) => p.x < -146.2], [[-226, -322], 1, (p) => p.x < -222]]) {
    const s = await onFoot({ at });
    let ok = true;
    s.go(3, { dx: dir, dz: 0, push: 1, sprint: true }, (p) => { ok &&= limit(p); });
    assert.ok(ok, 'through the wall at ' + at);
    assert.ok(s.w.speed < 0.3, 'shown speed ' + s.w.speed);
    s.end();
  }
});

test('climbs a wall of 1.2 m with the jump button, not one of 2 m', async () => {
  const s = await onFoot({ height: () => 5 });
  const { RAPIER, GROUPS } = s.physics;
  const wall = (x, h) => {
    const c = s.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(1, h / 2, 3).setTranslation(x, 5 + h / 2, 0).setCollisionGroups(GROUPS.body.static.collision));
    s.physics.tag(c, { kind: 'static', source: 'barrier' });
  };
  wall(4, 1.2); wall(-6, 2);
  s.physics.sync();
  s.go(1.2, east);
  s.go(1.2, { ...east, jump: true }, () => s.w.phase === 'climb' || !s.has('climbed'));
  assert.ok(s.has('climbed'));
  assert.ok(Math.abs(s.go(0.2).y - 6.2) < 0.03, 'on top: ' + s.go(0).y);
  s.seen.length = 0;
  s.w.place(-3, 5, 0, -EAST);
  s.go(1, { dx: -1, dz: 0, push: 1 });
  s.go(1, { dx: -1, dz: 0, push: 1, jump: true });
  assert.ok(!s.has('climb') && s.go(0).y < 5.7);
  s.end();
});

test('up, down and across the steepest ground that holds him, at every pace: never into it', async () => {
  // 21°, 31° and 40°, with ripples whose edges are the seams on which the controller stops.
  for (const grade of [0.38, 0.6, 0.84]) {
    const height = (x, z) => 60 + x * grade + 0.05 * Math.sin(x * 1.7) * Math.cos(z * 1.3);
    const s = await onFoot({ height, y: height(0, 0) });
    let worst = 0;
    for (let k = 0; k < 8; k++) for (const pace of [{ push: 0.5 }, { push: 1 }, { push: 1, sprint: true }]) {
      const a = (k * Math.PI) / 4; s.w.place(0, height(0, 0), 0, a); s.physics.sync();
      s.go(3, { dx: Math.sin(a), dz: -Math.cos(a), ...pace }, (p) => { worst = Math.max(worst, s.world.heightAt(p.x, p.z) - p.y); });
    }
    assert.ok(worst < 0.09, `${grade}: ${worst.toFixed(3)} m under the ground`);
    s.end();
  }
});

test('slides off ground that is too steep', async () => {
  const s = await onFoot({ height: (x) => 60 + Math.max(-40, Math.min(0, -x * 1.6)), at: [10, 0], y: 44.1 });
  const p = s.go(2);
  assert.ok(p.x > 13 && p.y < 40, JSON.stringify(p));
  s.end();
});

test('a fall: 2 m do not hurt, 6 m land at a speed that does', async () => {
  const s = await onFoot({ height: () => 5 });
  for (const [h, hurts] of [[2, false], [6, true]]) {
    s.seen.length = 0;
    s.w.place(0, 5 + h, 0, EAST);
    s.w.grounded = false;
    s.go(2);
    const { speed } = s.has('land');
    assert.equal(speed > GAIT.hurtLanding, hurts, `${h} m: ${speed} m/s`);
  }
  s.end();
});

test('wades in the shallows, swims in the deep and comes out again', async () => {
  const s = await onFoot({ height: (x) => 2 - (x + 10) * 0.1, at: [-10, 0] });
  let waded = Infinity; let swam = 0;
  s.go(26, east, (p) => {
    if (s.w.phase === 'ground' && s.world.heightAt(p.x, 0) < -0.7) waded = Math.min(waded, s.w.speed);
    if (s.w.phase === 'swim') swam++;
    return p.x < 28;
  });
  assert.ok(waded < 2.4, `wading at ${waded} m/s`);
  assert.ok(swam > 60 && s.w.phase === 'swim');
  s.go(1);
  assert.ok(Math.abs(s.go(0).y + GAIT.float) < 0.1, `floats with his feet at ${s.go(0).y}`);
  s.go(25, { dx: -1, dz: 0, push: 1 }, (p) => p.x > 5);
  assert.equal(s.w.phase, 'ground');
  s.end();
});

test('sinks into the pond, slowly, and only in the picture', async () => {
  const s = await onFoot({ at: [-24, 110] });
  const c = { dx: 1, dz: 0, push: 1 };
  s.go(3.5, c, (p) => p.x < -15);
  assert.ok(s.w.lift < -0.5, 'lift ' + s.w.lift);
  assert.ok(s.w.speed < 1.5);
  s.go(6, c);
  assert.ok(s.w.lift > -0.05);
  s.end();
});

test('off the pier into the sea, and up a quay again', async () => {
  const s = await onFoot({ at: [-40, 300], y: 1.2, heading: EAST });
  assert.ok(Math.abs(s.go(0.3).y - 1.2) < 0.05, 'stands on the pier');
  s.go(4, east, () => s.w.phase !== 'swim');
  s.go(1);
  assert.equal(s.w.phase, 'swim');
  s.go(6, { dx: -1, dz: 0, push: 1 }, () => !s.has('climbed'));
  assert.ok(s.has('climbed') && Math.abs(s.go(0.3).y - 1.2) < 0.06, `y ${s.go(0).y}, ${JSON.stringify(s.seen)}`);
  s.end();
});

test('thrown: flies, slides, comes to rest, stands', async () => {
  const s = await onFoot({ height: () => 5 });
  s.w.throw(8, 3, 0);
  let t = 0;
  const p = s.go(5, {}, () => { t += H; return s.w.rest < 0.3; });
  assert.ok(p.x > 4 && p.x < 12, 'x ' + p.x);
  assert.ok(t < 3.5);
  s.w.stand();
  s.go(1, east);
  assert.ok(s.w.speed > 3.5);
  s.end();
});

test('bent low he goes under a beam where he cannot stand, stays low while it is over him, and stands up beyond it', async () => {
  const s = await onFoot({ height: () => 5 }); const { RAPIER, GROUPS } = s.physics;
  const c = s.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(0.6, 0.5, 3).setTranslation(4, 5 + 1.45 + 0.5, 0).setCollisionGroups(GROUPS.body.static.collision)); s.physics.tag(c, { kind: 'static', source: 'barrier' }); s.physics.sync();
  assert.ok(s.go(2, east).x < 3.3, 'upright he stands before it'); assert.equal(s.w.low, false);
  s.w.place(1.5, 5, 0, EAST); let worst = 0; const flat = (p) => { worst = Math.max(worst, Math.abs(p.y - 5)); };
  const under = s.go(9, { ...east, crouch: true }, (p) => { flat(p); return p.x < 4; }); assert.ok(under.x >= 4, `under it: ${under.x}`); assert.equal(s.w.low, true);
  s.go(1, {}, flat); assert.equal(s.w.low, true, 'no room to stand'); s.go(0.4, { jump: true }, flat); assert.equal(s.w.phase, 'ground', 'nor to jump'); assert.equal(s.has('jump'), undefined);
  s.go(0.5, { ...east, sprint: true }, flat); assert.ok(s.w.speed < GAIT.crouch + 0.1, 'no faster than bent low');
  const out = s.go(4, east, flat); assert.ok(out.x > 6); assert.equal(s.w.low, false, 'up again by himself'); assert.ok(s.w.speed > GAIT.run - 0.1); assert.ok(worst < 0.03, `the feet stay down: ${worst}`);
  s.go(0.5, { dx: -1, dz: 0, push: 1 }); assert.ok(s.go(3, { dx: -1, dz: 0, push: 1 }).x > 4.8, 'and it holds him again');
  s.end();
});

test('room is asked for him as high as he is; off the ground, thrown or put elsewhere he has his whole height', async () => {
  const s = await onFoot({ height: () => 5 }); const { RAPIER, GROUPS } = s.physics;
  const c = s.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(1, 0.5, 1).setTranslation(6, 5 + 1.5 + 0.5, 0).setCollisionGroups(GROUPS.body.static.collision)); s.physics.tag(c, { kind: 'static', source: 'barrier' }); s.physics.sync();
  const a = { x: 3, y: 5, z: 0 }; const b = { x: 9, y: 5, z: 0 }; s.go(0.1); assert.equal(s.w.room(6, 5, 0), false); assert.equal(s.w.clear(a, b), false);
  s.go(0.1, { crouch: true }); assert.ok(s.w.low && s.w.room(6, 5, 0) && s.w.clear(a, b)); assert.equal(s.w.room(6, 5, 0, undefined, s.w.upright), false);
  s.w.throw(1, 2, 0); s.go(0.1, { crouch: true }); assert.equal(s.w.low, false); s.w.stand(); s.go(0.1, { crouch: true }); assert.ok(s.w.low); s.w.place(0, 5, 0); assert.equal(s.w.low, false);
  s.w.remove(); s.w.place(0, 5, 0); s.go(0.1); assert.equal(s.w.low, false); s.end();
});
