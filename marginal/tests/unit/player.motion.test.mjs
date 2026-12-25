/** What an eye sees of the player's figure, drawn frame by drawn frame, at 30 to 120 of them a second: even movement, feet that stand, no jumps of him, his pose or the camera. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { angleTo, leap, motionRig, pops, provingGround, slips, steady } from '../lib/motion-rig.mjs';

const EAST = Math.PI / 2; const flat = () => provingGround(() => 5); const floor = () => 5;
const cm = (x) => (x * 100).toFixed(1) + ' cm';

test('at a steady pace every drawn frame takes him as far as the last, the camera keeps with him, and a foot that is down stays', async () => {
  const given = await flat();
  for (const hz of [30, 45, 60, 90, 120]) {
    const s = await motionRig({ given, hz, heading: EAST }); s.film(0.4);
    for (const [name, push, sprint, slip] of [['walk', 0.5, false, 0.012], ['run', 1, false, 0.01], ['sprint', 1, true, 0.02]]) {
      s.cmd['player.place'](0, 0, EAST); if (sprint) s.input.held.add('sprint'); s.film(1.8, () => s.walk(1, 0, push));
      const a = s.film(2.5, () => s.walk(1, 0, push)); const v = steady(a); const f = slips(a, floor); const what = `${name} at ${hz}`;
      assert.ok(v.uneven < 0.05, `${what}: uneven by ${v.uneven}`); assert.ok(v.against < 0.006, `${what}: the camera moves against him by ${cm(v.against)}`);
      assert.ok(f.stances > 5 && f.most < slip, `${what}: a foot slips ${cm(f.most)}`); assert.ok(pops(a).most < 13, `${what}: ${JSON.stringify(pops(a))}`);
    }
    s.end();
  }
});

test('frames of uneven length: he goes on as evenly as time does', async () => {
  const s = await motionRig({ given: await flat(), hz: 60, heading: EAST }); s.film(1.8, () => s.walk(1, 0)); const v = steady(s.film(2, () => s.walk(1, 0), { jitter: 0.5 }));
  assert.ok(v.uneven < 0.05, `uneven by ${v.uneven}`); s.end();
});

test('starts, turns and stops like a body: speed and turn grow, no foot is dragged, the head is not whipped', async () => {
  const given = await flat();
  for (const hz of [30, 60, 120]) {
    const s = await motionRig({ given, hz, heading: EAST }); s.film(0.8);
    for (const [name, dir, seconds] of [['start', [1, 0], 1.5], ['aside', [0, 1], 1.2], ['about', [0, -1], 1.2], ['stop', [0, 0], 1.5], ['round on the spot', [-1, 0], 0.1], ['stand', [0, 0], 1.5]]) {
      const a = s.film(seconds, () => s.walk(dir[0], dir[1], name === 'round on the spot' ? 0.3 : 1)); const what = `${name} at ${hz}`;
      const spin = Math.max(...a.slice(1).map((f, i) => Math.abs(angleTo(a[i].heading, f.heading)) / f.dt)); assert.ok(spin < 10, `${what}: turns ${spin} rad/s`);
      assert.ok(slips(a, floor).most < 0.06, `${what}: a foot slips ${cm(slips(a, floor).most)}`);
      const head = a.map((f) => ({ ...f, local: [f.local[2]], world: [f.world[2]] })); let most = 0;
      for (let i = 2; i < head.length; i++) { let d = 0; for (let j = 0; j < 3; j++) d += ((head[i].local[0][j] - 2 * head[i - 1].local[0][j] + head[i - 2].local[0][j]) * hz) ** 2; most = Math.max(most, Math.sqrt(d)); }
      assert.ok(most < 1.6, `${what}: the head jerks by ${most} m/s`); assert.ok(pops(a).most < 12, `${what}: ${JSON.stringify(pops(a))}`);
    }
    s.end();
  }
});

test('while he aims he goes aside and back with steps of their own', async () => {
  const s = await motionRig({ given: await flat(), hz: 60 }); s.film(0.4); s.player.setArmed({ id: 'x' }); s.input.held.add('aim'); const { anim } = s.player.character;
  for (const [x, z, pelvis, ahead] of [[1, 0, EAST, 1], [0, 1, 0, -1], [-1, 0, -EAST, 1], [0, -1, 0, 1]]) {
    s.film(0.9, () => s.walk(x, z)); const a = s.film(1.5, () => s.walk(x, z)); const what = `${x}, ${z}`;
    assert.ok(Math.abs(angleTo(a.at(-1).heading, 0)) < 0.02, 'he faces what he aims at'); assert.ok(Math.abs(anim.pelvis - pelvis) < 0.1 && Math.abs(anim.ahead - ahead) < 0.05, `${what}: ${anim.pelvis} ${anim.ahead}`);
    assert.ok(slips(a, floor).median < 0.03, `${what}: a foot slips ${cm(slips(a, floor).median)}`); assert.ok(steady(a).uneven < 0.05);
  }
  s.end();
});

test('in and out of a car, and on and off a motorcycle: no part of him and no camera jumps, at any frame rate', async () => {
  const given = await flat();
  for (const hz of [30, 60, 120]) for (const id of ['hatch_a', 'moto_a']) {
    const s = await motionRig({ given, hz }); s.car(id, { x: 3, z: -1, heading: 0 }); s.film(1); const what = `${id} at ${hz}`;
    s.press('enterExit'); const into = s.film(8, () => (s.player.vehicle ? false : undefined)); assert.ok(s.player.vehicle, what); into.push(...s.film(1)); s.press('enterExit'); const out = s.film(1.8); assert.equal(s.player.state, 'foot');
    for (const [way, a] of [['in', into], ['out', out]]) {
      const hip = leap(a, (f) => f.world[0]).most * hz; const camera = leap(a, (f) => f.camera).most * hz;
      assert.ok(hip < 7 + hz / 30, `${what}, ${way}: his hips move at ${hip} m/s`); assert.ok(camera < 13, `${what}, ${way}: the camera at ${camera} m/s`); assert.ok(pops(a, 'world').most < 16, `${what}, ${way}: ${JSON.stringify(pops(a, 'world'))}`);
    }
    s.end();
  }
});

test('out of a car at 32 km/h he rolls over and is on his feet again', async () => {
  const s = await motionRig({ given: await flat(), hz: 60, heading: EAST }); const v = s.car('hatch_a', { x: 0, z: 0, heading: EAST, speed: 9 }); s.player.enter(v, { now: true }); s.film(0.3); s.press('enterExit'); const a = s.film(2);
  assert.ok(a.some((f) => f.clip === 'roll')); assert.ok(leap(a, (f) => f.world[0]).most < 0.35); assert.ok(a.findIndex((f, i) => i > 3 && f.state === 'foot') < 66, 'soon'); assert.ok(Math.min(...a.flatMap((f) => f.world.map((w) => w[1]))) > 5 - 0.02, 'not into the ground'); s.end();
});

test('nobody walks through anybody, and he does not shake when he pushes against a person or a wall', async () => {
  const s = await motionRig({ given: await flat(), hz: 60, heading: EAST }); const other = s.characters.create({ seed: 4 }); other.object3D.position.set(4, 5, 0); s.film(2.2, () => s.walk(1, 0));
  const a = s.film(1, () => s.walk(1, 0)); for (const f of a) assert.ok(Math.hypot(f.at[0] - 4, f.at[2]) > 0.38, `at ${f.at}`); assert.ok(leap(a, (f) => f.at).most < 0.02, `moves ${cm(leap(a, (f) => f.at).most)} a frame`);
  other.dispose(); const { RAPIER, GROUPS } = s.physics; s.cmd['player.place'](0, 20, EAST);
  const c = s.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 2, 5).setTranslation(3, 7, 20).setCollisionGroups(GROUPS.body.static.collision)); s.physics.tag(c, { kind: 'static', source: 'barrier' }); s.physics.sync();
  s.film(2, () => s.walk(1, 0)); const w = s.film(1, () => s.walk(1, 0)); assert.ok(leap(w, (f) => f.at).most < 0.002, `shakes by ${cm(leap(w, (f) => f.at).most)}`); assert.ok(leap(w, (f) => f.camera).most < 0.01, `the camera by ${cm(leap(w, (f) => f.camera).most)}`); s.end();
});

test('who stands breathes, and his hands are not frozen', async () => {
  const s = await motionRig({ given: await flat(), hz: 60 }); s.film(3); const a = s.film(12); const reach = (b) => { const y = a.map((f) => f.local[b][1]); return Math.max(...y) - Math.min(...y); };
  assert.ok(reach(2) > 0.0004 && reach(3) > 0.004, `${reach(2)} ${reach(3)}`); assert.ok(slips(a, floor).most < 0.02); s.end();
});
