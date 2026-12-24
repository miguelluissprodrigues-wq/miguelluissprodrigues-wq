/**
 * The player on the fixture, by keyboard: appears on foot, walks to a car, gets in, drives round a corner, gets out; the
 * footbridge, the pond, the sea; every camera; pause at the wheel; a tier change across Low keeps vehicle and place.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const SYS = 'physics,environment,terrain,ocean,buildings,flora,vehicles,characters,streets,player';
const VIEW = { width: 640, height: 360 };
const state = (game) => game.cmd('player.state');
const near = (a, x, z) => Math.hypot(a.x - x, a.z - z);
/** Turn the camera so that "ahead" leads to a point, and look where he is. */
const headTo = async (game, x, z) => { const s = await state(game); await game.cmd('player.look', Math.atan2(x - s.x, s.z - z), -0.12); return s; };
/** Hold W towards points until he is there. */
async function walk(session, points, { seconds = 30, shift = false, near: close = 0.6, each = () => {} } = {}) {
  const { page, game } = session;
  if (shift) await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  for (const [x, z] of points) {
    let left = seconds;
    for (;;) {
      const s = await headTo(game, x, z);
      each(s);
      if (near(s, x, z) < close) break;
      assert.ok((left -= 0.1) > 0, `never reached ${x}, ${z}: ${JSON.stringify(s)}`);
      await game.step(6);
    }
  }
  await page.keyboard.up('KeyW');
  if (shift) await page.keyboard.up('ShiftLeft');
}
/** The camera is never inside something: free sight from his head (or the middle of the vehicle), and above the ground. */
const camera = (game) => game.eval(() => {
  const { ctx } = window.__game; const { physics, player } = ctx.systems; const c = ctx.camera.position; const p = player.position;
  const from = { x: p.x, y: p.y + 1.3, z: p.z }; const d = { x: c.x - from.x, y: c.y - from.y, z: c.z - from.z }; const l = Math.hypot(d.x, d.y, d.z);
  const hit = physics.raycast(from, d, l, physics.GROUPS.STATIC | physics.GROUPS.TERRAIN, { filter: (k) => !['prop', 'tree'].includes(physics.tagOf(k).source) });
  return { hidden: Boolean(hit), above: c.y - ctx.world.heightAt(c.x, c.z), distance: l, fov: ctx.camera.fov, owner: ctx.game.cameraOwner };
});

await run({ task: 'player.town', sys: SYS, at: 'spawn.default', quality: 'medium', viewport: VIEW, time: 17 }, async (session) => {
  const { page, game, shot } = session;
  await game.eval(() => { window.told = []; for (const t of ['player:spawn', 'player:enterVehicle', 'player:exitVehicle', 'player:zone', 'player:street', 'player:hurt', 'player:down']) window.__game.ctx.events.on(t, (e) => window.told.push([t, e.name ?? null])); });
  await game.step(30);
  let s = await state(game);
  assert.deepEqual([s.state, s.phase, s.health], ['foot', 'ground', 100]);
  assert.ok(near(s, 445, -296) < 0.5);
  assert.equal((await camera(game)).owner, 'player');
  await game.render(); await shot('1-start');

  // To a car, in, and off. The key is pressed while he is still getting in.
  const id = await game.eval(() => { const v = window.__game.ctx.systems.vehicles.spawn('hatch_a', { x: 440, z: -262, heading: Math.PI, color: 0xB5552B }); v.free = true; return v.id; });
  await walk(session, [[443, -272]], { shift: true, near: 1 });
  await walk(session, [[442.6, -264]], { near: 1.2 });
  await game.step(10);
  s = await state(game);
  assert.equal(s.target?.id, id);
  assert.match(await page.textContent('#shell [data-line="player.prompt"]'), /^F: Get in/);
  await page.keyboard.press('KeyF');
  let ticks = 0; let pressed = false;
  while ((s = await state(game)).state !== 'vehicle') { assert.ok(ticks < 260, JSON.stringify(s)); await game.step(4); ticks += 4; if (s.cabin === 'board' && !pressed) { pressed = true; await page.keyboard.down('KeyW'); } }
  assert.equal(await game.eval(() => window.__game.ctx.input.context), 'vehicle');
  await game.render(); await shot('2-in');
  await game.step(110);
  s = await state(game);
  assert.ok(s.speed > 5, 'the pedal that was down before he sat counts: ' + s.speed);
  await page.keyboard.up('KeyW');
  assert.match(await page.textContent('#shell [data-line="player.speed"]'), /km\/h · \d/);

  // Round the block with the scripted driver, watching the camera; the player's own keys rest.
  await game.eval((n) => { window.__game.cmd['vehicles.driveTo'](n, 40, -200, { speed: 40 }); }, id);
  const seen = { hidden: 0, looks: 0 };
  for (let i = 0; i < 60; i++) {
    await game.step(15);
    const c = await camera(game);
    seen.looks++; if (c.hidden) seen.hidden++;
    assert.ok(c.above > 0.25, 'under the ground');
    if (i === 30) { await game.render(); await shot('3-drive'); }
  }
  assert.ok(seen.hidden <= 3, `the car hidden from the camera in ${seen.hidden} of ${seen.looks} looks`);

  // Pause at the wheel: nothing moves, and it goes on.
  await page.keyboard.press('KeyP'); await game.step(2);
  const a = await state(game); await game.step(30); const b = await state(game);
  assert.deepEqual([a.x, a.z], [b.x, b.z]);
  await page.click('#shell [data-id=resume]'); await game.step(5);

  // Every camera, on the move.
  const views = [];
  for (let i = 0; i < 4; i++) { await page.keyboard.press('KeyV'); await game.step(50); views.push((await state(game)).views.vehicle); assert.ok(!(await camera(game)).hidden || views[i] === 'cinema'); }
  assert.deepEqual(views, ['close', 'bonnet', 'cinema', 'chase']);

  // Stop and get out, then all cameras on foot.
  await game.cmd('vehicles.drive', id, { brake: 1 }, 0.1);                        // ends the scripted driver
  await page.keyboard.down('Space'); await page.keyboard.down('KeyS');
  for (let i = 0; i < 40 && (await state(game)).speed > 0.5; i++) await game.step(6);
  await page.keyboard.up('KeyS'); await page.keyboard.up('Space');
  await page.keyboard.press('KeyF');
  await game.step(70);
  s = await state(game);
  assert.deepEqual([s.state, s.vehicle, s.last?.id], ['foot', null, id]);
  assert.equal(await game.eval(() => window.__game.ctx.input.context), 'foot');
  // Beside the car he has just left he is in the picture, from every side.
  for (let k = 0; k < 8; k++) {
    await game.cmd('player.look', s.heading + (k * Math.PI) / 4, -0.12); await game.step(25);
    const c = await camera(game);
    assert.ok(c.distance > 1 && !c.hidden, `looks ${k * 45}° from ahead: ${JSON.stringify(c)}`);
    assert.ok(await game.eval(() => { const { ctx } = window.__game; const c2 = ctx.camera.position; const o = ctx.systems.player.lastVehicle.object3D; const l = o.worldToLocal(c2.clone()); return ctx.systems.player.character.object3D.visible && !(Math.abs(l.x) < 0.85 && Math.abs(l.z) < 2 && l.y < 1.45); }), 'drawn, and the camera not in the car: ' + k);
    if (k === 0) { await game.render(); await shot('6-out'); }
  }
  const feet = [];
  for (let i = 0; i < 3; i++) { await page.keyboard.press('KeyV'); await game.step(45); feet.push((await state(game)).views.foot); }
  assert.deepEqual(feet, ['wide', 'first', 'near']);

  // Put elsewhere while he is getting in: he goes alone, stays in one piece, and nobody is left at the wheel. The same with no health left.
  const me = await game.eval(() => { window.me = window.__game.ctx.systems.player.character; return window.me.object3D.uuid; });
  await page.keyboard.press('KeyF');
  for (let i = 0; i < 80 && (await state(game)).cabin !== 'board'; i++) await game.step(3);
  assert.equal((await state(game)).cabin, 'board');
  await game.teleport(-60, 128, Math.PI); await game.step(10);
  assert.deepEqual(await game.eval((n) => {
    const { ctx } = window.__game; const { player, vehicles, characters } = ctx.systems; const v = vehicles.list.find((o) => o.id === n);
    return [player.state, player.character.object3D.uuid, player.character.alive, player.character.object3D.parent === characters.root, player.character.object3D.visible, v ? v.driver : null];
  }, id), ['foot', me, true, true, true, null]);
  await game.cmd('player.hurt', 1000); await game.step(60);
  assert.deepEqual([(await state(game)).state, (await state(game)).health], ['down', 0]);
  await game.teleport(-60, 128, Math.PI); await game.step(10);
  assert.deepEqual([(await state(game)).state, (await state(game)).health], ['foot', 100]);
  await game.eval(() => { window.told = window.told.filter(([t]) => t !== 'player:hurt'); });

  // Over the footbridge.
  await game.teleport(-60, 128, Math.PI); await game.step(10);
  let top = 0; let air = 0;
  await walk(session, [[-60, 150], [-60, 196]], { each: (q) => { top = Math.max(top, q.y); if (q.phase !== 'ground') air++; } });
  assert.ok(top > 6 && air === 0, `top ${top}, in the air ${air}`);

  // Through the pond: lower and slow.
  await game.teleport(-24, 110, Math.PI / 2); await game.step(10);
  let low = 0;
  await walk(session, [[-5, 110]], { each: (q) => { low = Math.min(low, q.lift); } });
  assert.ok(low < -0.5, 'lift ' + low);

  // Into the sea and swimming.
  await game.teleport(-100, 232, Math.PI); await game.step(10);
  await page.keyboard.down('KeyW');
  await game.cmd('player.look', Math.PI, -0.12);
  for (let i = 0; i < 160 && (await state(game)).state !== 'swim'; i++) await game.step(15);
  await game.step(90);
  s = await state(game);
  assert.equal(s.state, 'swim');
  assert.ok(s.speed > 1);
  await page.keyboard.up('KeyW');
  await game.render(); await shot('4-swim');

  const told = await game.eval(() => window.told);
  assert.ok(told.some(([t]) => t === 'player:enterVehicle') && told.some(([t]) => t === 'player:exitVehicle'));
  assert.ok(told.filter(([t, n]) => t === 'player:street' && n).length >= 2, JSON.stringify(told));
  assert.ok(!told.some(([t]) => t === 'player:hurt'), 'nothing of this hurts');

  // Built anew across the Low boundary, at the wheel.
  await game.teleport(-160, 219, 0);
  await game.eval(() => { const { ctx } = window.__game; const v = ctx.systems.vehicles.spawn('van_a', { x: -156, z: 219, heading: 0 }); ctx.systems.player.enter(v, { now: true }); });
  await game.step(20);
  await game.setQuality('low'); await game.settle(); await game.step(20);
  s = await state(game);
  assert.deepEqual([s.state, s.vehicle.type], ['vehicle', 'van_a']);
  assert.ok(near(s, -156, 219) < 1.5, JSON.stringify(s));
  assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
  console.log('town: camera hidden', seen.hidden, 'of', seen.looks);
});
