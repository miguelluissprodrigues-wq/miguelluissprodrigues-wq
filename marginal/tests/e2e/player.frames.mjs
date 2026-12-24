/**
 * How the chase camera frames each class of vehicle standing, at 60 and at 150 km/h (or its top speed) on the Marginal, how he sits in
 * them, and the camera under the footbridge of the fixture. Measures the vehicle in the picture; pictures: `f-<type>-<km/h>`, `f-seat-<type>`.
 * Part names as arguments: `speed`, `seat`, `bridge`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { VEHICLES } from '../../src/content/vehicles.js';
import { run } from './lib/browser.mjs';

const only = process.argv.slice(2);
const part = (name) => !only.length || only.includes(name);
const hasData = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => true, () => false);
/** The vehicle in the picture: its box in shares of the view, 0 left or top, 1 right or bottom. */
const framed = (game) => game.eval(() => {
  const { ctx } = window.__game; const { player } = ctx.systems; const v = player.vehicle; const d = v.spec.dims; const c = ctx.camera; c.updateMatrixWorld();
  const p = v.object3D.position.clone(); let x0 = 9; let x1 = -9; let y0 = 9; let y1 = -9;
  for (const x of [-1, 1]) for (const y of [0, 1]) for (const z of [-1, 1]) {
    p.set((x * d.width) / 2, y * d.height, (z * d.length) / 2); v.object3D.localToWorld(p); p.project(c);
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  }
  return { left: (x0 + 1) / 2, right: (x1 + 1) / 2, top: (1 - y1) / 2, bottom: (1 - y0) / 2, distance: c.position.distanceTo(v.object3D.position), fov: c.fov, kmh: v.state.speed * 3.6 };
});

if (part('speed') && hasData) await run({ task: 'player.frames', sys: 'physics,environment,post,terrain,ocean,buildings,flora,vehicles,characters,streets,player', at: '1059,-365,-2.67', world: 'data', quality: 'high', time: 17, viewport: { width: 640, height: 360 } }, async ({ page, game, shot }) => {
  await game.step(10); await game.settle();
  for (const type of ['city_a', 'super_a', 'suv_a', 'van_a', 'bus_a', 'moto_a', 'scooter_a']) {
    let rest = null;
    for (const kmh of [0, 60, 150]) {
      const asked = Math.min(kmh, VEHICLES[type].topSpeed * 0.95);
      await game.eval(async ([t, speed]) => {
        const { ctx } = window.__game; const { roadSpot } = await import('/src/player/drive.js'); const { player, vehicles } = ctx.systems;
        const s = roadSpot(ctx.world, ctx.game.start.x, ctx.game.start.z, ctx.game.start.heading);
        const old = player.vehicle; if (old) { old.despawn(); await window.__game.step(2); }
        const v = vehicles.spawn(t, { x: s.x, z: s.z, heading: s.heading, color: 0x1F4F8C, speed }); v.free = true; player.enter(v, { now: true }); player.view({ vehicle: 'chase' });
      }, [type, asked / 3.6]);
      if (kmh) await page.keyboard.down('KeyW');
      await game.step(kmh > 100 ? 75 : 80);
      const f = await framed(game);
      await game.render(); await shot(`f-${type}-${kmh}`);
      if (kmh) await page.keyboard.up('KeyW');
      console.log(type.padEnd(9), String(kmh).padStart(3), Object.entries(f).map(([k, n]) => `${k} ${n.toFixed(2)}`).join('  '));
      const middle = (f.left + f.right) / 2;
      assert.ok(f.left > 0.02 && f.right < 0.98 && f.top > 0.02 && f.bottom < 1, `${type} at ${kmh}: cut off`);
      assert.ok(Math.abs(middle - 0.5) < 0.2, `${type} at ${kmh}: middle at ${middle.toFixed(2)}`);
      assert.ok(f.bottom - f.top > 0.1 && f.bottom - f.top < 0.75, `${type} at ${kmh}: ${(f.bottom - f.top).toFixed(2)} of the height`);
      if (!kmh) rest = f; else assert.ok(f.distance > rest.distance * 0.97 && f.fov > rest.fov - 0.1, `${type} at ${kmh}: draws back`);
    }
  }
});

if (part('seat')) await run({ task: 'player.frames', sys: 'physics,environment,terrain,vehicles,characters,player', at: '-160,219', quality: 'high', time: 15, viewport: { width: 640, height: 400 } }, async ({ game, shot }) => {
  for (const type of ['hatch_a', 'classic_a', 'van_a', 'bus_a', 'tuk_a', 'moto_a', 'scooter_a']) {
    await game.eval(async (t) => {
      const { player, vehicles } = window.__game.ctx.systems; const old = player.vehicle; if (old) { old.despawn(); await window.__game.step(2); }
      const v = vehicles.spawn(t, { x: -160, z: 219, heading: 0, color: 0xC23A2B }); v.free = true; player.enter(v, { now: true });
    }, type);
    await game.step(30);
    const s = await game.eval(() => {
      const { ctx } = window.__game; const { player } = ctx.systems; const v = player.vehicle; const o = player.character.object3D; const seat = v.seats[0];
      o.updateWorldMatrix(true, false); const p = v.object3D.worldToLocal(o.getWorldPosition(o.position.clone()));
      const eye = v.object3D.localToWorld(p.clone().set(seat.x + (v.spec.wheels === 2 ? 1.6 : (seat.x < 0 ? -1 : 1) * 1.9), seat.y + 0.75, seat.z - (v.spec.wheels === 2 ? 1.2 : 1.1)));
      const at = v.object3D.localToWorld(p.clone().set(seat.x * 0.7, seat.y + 0.3, seat.z - 0.15));
      return { off: Math.hypot(p.x - seat.x, p.z - seat.z), visible: o.visible, parent: Boolean(o.parent), eye: eye.toArray(), at: at.toArray() };
    });
    console.log('seat', type, s.off.toFixed(3), s.visible);
    assert.ok(s.visible && s.parent, type + ': drawn');
    assert.ok(s.off < 0.6, `${type}: ${s.off} m from his seat`);
    const [dx, dy, dz] = s.at.map((n, i) => n - s.eye[i]);
    await game.view({ x: s.eye[0], y: s.eye[1], z: s.eye[2], yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }); await game.step(1); await game.render(); await shot('f-seat-' + type); await game.view(null);
  }
});

if (part('bridge')) await run({ task: 'player.frames', sys: 'physics,environment,terrain,buildings,vehicles,characters,streets,player', at: '-60,162', quality: 'medium', time: 12, viewport: { width: 640, height: 360 } }, async ({ game, shot }) => {
  // On foot under the deck and beside its stairs, looking all round, up and down.
  let bad = 0; let looks = 0;
  for (const [x, z] of [[-60, 162], [-60, 168], [-60, 174], [-57.6, 150], [-62.4, 150]]) {
    await game.cmd('player.place', x, z, 0, 0);
    for (let k = 0; k < 16; k++) {
      await game.cmd('player.look', (k * Math.PI) / 8, [-0.7, -0.1, 0.4][k % 3]); await game.step(6);
      const c = await game.eval(() => {
        const { ctx } = window.__game; const { physics, player } = ctx.systems; const { GROUPS, RAPIER } = physics; const e = ctx.camera.position; const p = player.position; const mask = GROUPS.STATIC | GROUPS.TERRAIN;
        const from = { x: p.x, y: p.y + 1.45, z: p.z }; const d = { x: e.x - from.x, y: e.y - from.y, z: e.z - from.z }; const filter = (q) => !['prop', 'tree'].includes(physics.tagOf(q).source);
        return { y: p.y, hidden: Boolean(physics.raycast(from, d, Math.hypot(d.x, d.y, d.z), mask, { filter })), inside: Boolean(physics.shapeCast(new RAPIER.Ball(0.1), e, null, { x: 0, y: 1, z: 0 }, 0.01, mask, { filter })) };
      });
      looks++; if (c.hidden || c.inside) { bad++; console.log('bad', x, z, k, JSON.stringify(c)); }
    }
  }
  console.log(`bridge: ${bad} of ${looks} looks bad`);
  await game.cmd('player.place', -60, 168, 0.6, 0); await game.step(60); await game.render(); await shot('f-bridge');
  assert.equal(bad, 0);
});
console.log('player.frames: done');
