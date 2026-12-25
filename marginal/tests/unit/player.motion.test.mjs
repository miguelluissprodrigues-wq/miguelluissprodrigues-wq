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
      assert.ok(slips(a, floor).most < 0.03, `${what}: a foot slips ${cm(slips(a, floor).most)}`);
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
    assert.ok(slips(a, floor).most < 0.03, `${what}: a foot slips ${cm(slips(a, floor).most)}`); assert.ok(steady(a).uneven < 0.05);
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

test('whatever the phase of his stride, and also while he aims: no foot that is down slips 3 cm, or sinks into the ground', async () => {
  const s = await motionRig({ given: await flat(), hz: 60 }); s.player.setArmed({ id: 'x' }); const worst = {};
  for (const [gait, push, held] of [['walk', 0.5, null], ['run', 1, null], ['sprint', 1, 'sprint'], ['aim', 1, 'aim'], ['aim, ahead', 1, 'aim']]) for (const [what, before, after] of [['start', [0, 0], [1, 0]], ['stop', [1, 0], [0, 0]], ['about', [1, 0], [-1, 0]], ['aside', [1, 0], [0, 1]]]) for (let k = 0; k < 12; k++) {
    const go = ([x, z]) => (gait === 'aim, ahead' ? s.walk(z, x, push) : s.walk(x, z, push));
    s.input.held.clear(); s.cmd['player.place'](0, 0, 0); if (held) s.input.held.add(held); s.film(0.5); s.film((what === 'start' ? 0.1 : 0.8) + k * 0.06, () => go(before));
    const a = s.film(1.2, () => go(after)); const slip = slips(a, floor).most; const name = `${gait}, ${what}`; worst[name] = Math.max(worst[name] ?? 0, slip);
    const low = Math.min(...a.slice(gait === 'sprint' ? 12 : 0).flatMap((f) => f.soles.flat().map((p) => p[1]))) - 5; assert.ok(low > -0.012, `${name} ${k}: a sole ${cm(-low)} in the ground`);
  }
  for (const [name, slip] of Object.entries(worst)) assert.ok(slip < 0.03, `${name}: a foot slips ${cm(slip)}`);
  s.end();
});

test('up a slope he keeps the speed that the slope leaves him, evenly, and the sprint is faster than the run', async () => {
  for (const g of [0.08, 0.1, 0.15, 0.2, 0.25, 0.3]) {
    const s = await motionRig({ given: await provingGround((x) => 5 + g * Math.max(-60, Math.min(60, x))), hz: 60, heading: EAST });
    for (const [name, full] of [['run', 3.8], ['sprint', 6.4]]) {
      s.input.held.clear(); if (name === 'sprint') s.input.held.add('sprint'); s.cmd['player.place'](0, 0, EAST); s.film(1.8, () => s.walk(1, 0)); const v = steady(s.film(2, () => s.walk(1, 0)));
      assert.ok(v.speed > full * (1 - 0.9 * g), `${name} up ${g * 100} %: ${v.speed.toFixed(2)} m/s`); assert.ok(v.uneven < 0.06, `${name} up ${g * 100} %: uneven by ${v.uneven}`);
    }
    s.end();
  }
});

test('knocked down, up again, rolled out of a car, into the water and out: the camera eases there', async () => {
  const given = await flat(); const sea = await provingGround((x) => Math.max(-4, Math.min(3, 1.5 - (x - 6) * 0.35)));
  for (const device of ['kbm', 'touch']) for (const hz of [60, 120]) {
    const s = await motionRig({ given, hz, heading: EAST, device }); s.film(0.6); const fits = (what, a, most) => { const c = leap(a, (f) => f.camera).most * hz; assert.ok(c < most, `${what}, ${device} at ${hz}: the camera at ${c} m/s`); };
    const from = [s.look()]; s.player.knockDown({ x: 1, z: 0 }, { speed: 4 }); fits('knocked down', [...from, ...s.film(1.2)], 6); fits('up again', s.film(3.5), 5);
    const v = s.car('hatch_a', { x: 0, z: 60, heading: EAST, speed: 9 }); s.player.enter(v, { now: true }); s.film(0.5); s.press('enterExit'); fits('out of a car at 32 km/h', s.film(3), 16.5); s.end();
  }
  const s = await motionRig({ given: sea, hz: 60, heading: EAST }); const a = s.film(9, () => s.walk(1, 0)); a.push(...s.film(9, () => s.walk(-1, 0)));
  assert.ok(a.some((f) => f.phase === 'swim') && a.at(-1).phase === 'ground', 'in and out'); const c = leap(a, (f) => f.camera).most * 60; assert.ok(c < 8.5, `the camera at ${c} m/s`); s.end();
});

test('on a phone the view that comes round by itself begins and ends gently', async () => {
  const given = await flat();
  for (const hz of [60, 120]) {
    const s = await motionRig({ given, hz, device: 'touch' }); s.film(0.6); const stick = (x, y) => () => { s.input.axes.moveX = x; s.input.axes.moveY = y; };
    s.input.look.dx = 0.01; s.film(0.3, stick(1, 0)); s.input.look.dx = 0; s.film(0.5, stick(1, 0)); let most = 0;
    for (const [what, x, y, seconds] of [['aside', 1, 0, 2.5], ['about', 0, -1, 3], ['askew', -0.7, 0.7, 2], ['stop', 0, 0, 1.5]]) {
      const a = s.film(seconds, stick(x, y)); const rate = a.slice(1).map((f, i) => angleTo(a[i].yaw, f.yaw) / f.dt); most = Math.max(most, ...rate.map(Math.abs));
      const jerk = Math.max(...rate.slice(1).map((r, i) => Math.abs(r - rate[i]))) * hz; assert.ok(jerk < 6.5, `${what} at ${hz}: the turn changes by ${jerk} rad/s²`);
    }
    assert.ok(most > 1, `it does come round: ${most}`); s.end();
  }
});

test('into a van, a minibus and a bus and out again: the camera goes round them, and is never at once elsewhere', async () => {
  const given = await flat();
  for (const hz of [60, 120]) for (const [id, x] of [['van_a', 3.5], ['minibus_a', 3.5], ['bus_a', -4]]) {
    const s = await motionRig({ given, hz }); const car = s.car(id, { x, z: -3, heading: 0 }); s.film(1); const { dims } = car.spec; const box = [dims.width / 2 - 0.1, -(dims.wheelbase / 2 + dims.overhangF)];
    s.press('enterExit'); const into = s.film(8, () => (s.player.vehicle ? false : undefined)); assert.ok(s.player.vehicle, id); into.push(...s.film(1.5)); s.press('enterExit'); const out = s.film(3.4); assert.equal(s.player.state, 'foot');
    for (const [way, a] of [['in', into], ['out', out]]) {
      const hip = leap(a, (f) => f.world[0]).most * hz; const camera = leap(a, (f) => f.camera).most * hz; assert.ok(hip < 11, `${id} at ${hz}, ${way}: his hips at ${hip} m/s`); assert.ok(camera < 18, `${id} at ${hz}, ${way}: the camera at ${camera} m/s`);
    }
    assert.ok(Math.abs(angleTo(out.at(-1).yaw, 0)) < 0.12, `${id}: the view ends along the vehicle, not at ${out.at(-1).yaw}`);
    const p = car.body.translation(); for (const f of out) assert.ok(!(Math.abs(f.camera[0] - p.x) < box[0] && f.camera[2] - p.z > box[1] && f.camera[2] - p.z < box[1] + dims.length && f.camera[1] - p.y < dims.height), `${id}: the camera inside it`);
    s.end();
  }
});

test('who stands gives way to somebody who walks into him, with steps, and is not pushed along', async () => {
  const s = await motionRig({ given: await flat(), hz: 60, heading: EAST }); const o = s.characters.create({ seed: 4 }); o.setLocomotion(1, 0, 0); o.object3D.rotation.y = -EAST; o.object3D.position.set(-2, 5, 0); s.film(0.5); let near = 9;
  const a = s.film(4, (t) => { o.object3D.position.set(-2 + t, 5, 0); const f = s.look(); near = Math.min(near, Math.hypot(f.at[0] + 2 - t, f.at[2])); });
  assert.ok(near > 0.36, `to ${near} m`); assert.ok(Math.hypot(a.at(-1).at[0], a.at(-1).at[2]) < 0.8, `ends at ${a.at(-1).at}`); assert.ok(leap(a, (f) => f.at).most * 60 < 1.7); assert.ok(slips(a, floor).most < 0.03); s.end();
});
