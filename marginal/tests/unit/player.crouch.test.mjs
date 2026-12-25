/** When the player counts as crouching, and when his button is there. On real physics and vehicles. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playerRig, provingGround } from '../lib/player-rig.mjs';

const flat = () => provingGround(() => 5);

test('`crouching` is true only on foot, on the ground and in control of himself', async () => {
  const s = await playerRig({ given: await flat() }); s.go(0.3); const v = s.system.spawn('sedan_a', { x: 3, z: 0, heading: 0 }); s.go(0.3); assert.equal(s.player.crouching, false);
  s.input.held.add('crouch'); s.go(0.3); assert.equal(s.player.crouching, true); assert.deepEqual(s.input.prompts.get('crouch'), { label: 'core.touch.stand', icon: 'stand', on: true });
  // Into a car with the key held: neither on the way, nor at the wheel, with the key held or not.
  assert.equal(s.player.enter(v), true); let seen = false; s.go(8, () => { seen ||= s.player.crouching; return !s.player.vehicle; }); assert.ok(s.player.vehicle === v); assert.equal(seen, false); assert.equal(s.input.prompts.has('crouch'), false);
  s.go(1); assert.equal(s.player.crouching, false); s.input.held.delete('crouch'); s.go(1); assert.equal(s.player.crouching, false);
  s.player.leave(); s.go(4); assert.equal(s.player.state, 'foot'); assert.equal(s.player.crouching, false); assert.equal(s.input.prompts.get('crouch').on, false);
  // Knocked down.
  s.input.held.add('crouch'); s.go(0.3); assert.equal(s.player.crouching, true); s.player.knockDown({ x: 1, z: 0 }, { speed: 4 }); assert.equal(s.player.crouching, false); s.input.held.delete('crouch'); s.go(0.5); assert.equal(s.player.state, 'down'); assert.equal(s.player.crouching, false); assert.equal(s.input.prompts.has('crouch'), false);
  s.go(6); assert.equal(s.player.state, 'foot'); assert.equal(s.player.crouching, false);
  // A jump, and a scene.
  s.press('jump'); s.go(0.3); assert.equal(s.player.phase, 'air'); s.input.held.add('crouch'); s.go(0.05); assert.equal(s.player.crouching, false); s.go(1); assert.equal(s.player.crouching, true); s.player.lock('scene'); s.go(0.1); assert.equal(s.player.crouching, false); assert.equal(s.input.prompts.has('crouch'), false); s.player.unlock('scene');
  s.end();
});

test('under a beam he stays bent low when the key is let go, and says so', async () => {
  const s = await playerRig({ given: await flat() }); const { RAPIER, GROUPS } = s.physics; s.go(0.3);
  const c = s.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(3, 0.5, 0.5).setTranslation(0, 5 + 1.45 + 0.5, -3).setCollisionGroups(GROUPS.body.static.collision)); s.physics.tag(c, { kind: 'static', source: 'barrier' }); s.physics.sync();
  s.input.held.add('crouch'); s.walk(0, -1); s.go(8, () => s.player.position.z > -3); assert.ok(s.player.position.z <= -3, `z ${s.player.position.z}`); s.input.held.delete('crouch'); s.walk(0, 0, 0); s.go(0.5); assert.equal(s.player.crouching, true);
  s.walk(0, -1); s.go(2); assert.ok(s.player.position.z < -4); assert.equal(s.player.crouching, false); s.end();
});

test('through his own eyes, with a weapon up, he is seen over the shoulder; without one, or lowered, as before', async () => {
  const s = await playerRig({ given: await flat() }); s.go(0.3); s.player.view({ foot: 'first' });
  const frames = (n) => { for (let i = 0; i < n; i++) { s.go(1 / 60); s.player.lateUpdate(); } const c = s.ctx.camera.position; const p = s.player.position; return Math.hypot(c.x - p.x, c.z - p.z); };
  assert.ok(frames(60) < 0.1); s.input.held.add('aim'); assert.ok(frames(60) < 0.1, 'bare hands'); s.player.setArmed({ id: 'rifle' }); assert.ok(frames(60) > 0.8); assert.equal(s.player.view().foot, 'first', 'what he has chosen stays'); s.input.held.delete('aim'); assert.ok(frames(60) < 0.1); s.end();
});
