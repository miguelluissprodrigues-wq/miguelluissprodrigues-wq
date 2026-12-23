/** Vehicles in the browser: a drive round the fixture with keys, over a kerb, on the bridge, into the sea; lamps; cost. */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const VISUAL = 'src/vehicles/visual/index.js';
const there = await access(new URL('../../' + VISUAL, import.meta.url)).then(() => true, () => false);
console.log(there ? 'with the vehicle models' : 'with box stand-ins: no visual module yet');
const files = there ? {} : { [VISUAL]: 'export const createVehicleVisual = null;' };
const SYS = 'physics,debugworld,vehicles';
const EAST = Math.PI / 2;

/** Camera behind or beside a vehicle, then a frame. */
const look = (game, id, back, side, up) => game.eval(([i, b, s, u]) => {
  const g = window.__game;
  const p = g.cmd['vehicles.state'](i);
  const f = [Math.sin(p.heading), -Math.cos(p.heading)];
  const x = p.x - f[0] * b - f[1] * s;
  const z = p.z - f[1] * b + f[0] * s;
  const y = Math.max(p.y + u, g.ctx.world.heightAt(x, z) + 0.6);
  g.view({ x, y, z, yaw: Math.atan2(p.x - x, -(p.z - z)), pitch: Math.atan2(p.y + 0.8 - y, Math.hypot(p.x - x, p.z - z)) });
  return g.settle().then(() => { g.step(1); g.render(); });
}, [id, back, side, up]);

const drive = (game, id, frames) => game.eval(([i, n]) => {
  // The stream follows the vehicle, as it follows the player in the game.
  const g = window.__game;
  const loop = async () => {
    for (let k = 0; k < n; k += 30) {
      const p = g.cmd['vehicles.state'](i);
      g.ctx.stream.setFocus(p.x, p.z);
      await g.settle();
      g.step(30);
    }
    return { ...g.cmd['vehicles.state'](i), progress: g.cmd['vehicles.progress'](i) };
  };
  return loop();
}, [id, frames]);

await run({ task: 'vehicles.drive', sys: SYS, at: '-360,162', quality: 'high', time: 16, viewport: { width: 1280, height: 720 }, files }, async ({ game, shot }) => {
  const id = await game.cmd('vehicles.spawn', 'hatch_a', -380, 161.75, EAST);
  const n = await game.cmd('vehicles.driveTo', id, 560, -250, { speed: 50 });
  assert.ok(n > 50);
  await game.cmd('vehicles.telemetry', id);
  let s;
  let shots = 0;
  for (let k = 0; k < 90; k++) {
    s = await drive(game, id, 90);
    assert.ok(s.health > 0.99 && !s.upsideDown, JSON.stringify(s));
    if ((shots === 0 && s.x > -174) || (shots === 1 && s.x > 288)) {
      await look(game, id, 7, shots ? 4 : -4, 3);
      await shot(shots ? 'bridge' : 'roundabout');
      shots++;
    }
    if (!s.progress || s.progress.done) break;
    assert.ok(s.progress.worst < 1.8, `${s.progress.worst} m off`);
  }
  assert.equal(shots, 2);
  assert.ok(s.x > 540, `ended at ${s.x}`);
  await game.cmd('vehicles.telemetry', null);

  // Over the kerb of the avenue's north pavement at 40 km/h, and on.
  await game.teleport(-60, 162, 0);
  const k = await game.cmd('vehicles.spawn', 'sedan_a', -22, 170, 0.35, { speed: 11 });
  let high = -1;
  let kerb = 0;
  let seen = false;
  for (let i = 0; i < 20; i++) {
    const p = await drive(game, k, 6);
    high = Math.max(high, await game.eval(([x, z, y]) => y - window.__game.ctx.world.heightAt(x, z), [p.x, p.z, p.y]));
    kerb += await game.eval((v) => window.__game.ctx.systems.vehicles.list.find((o) => o.id === v).wheels.filter((o) => o.on && o.hit.tag.source === 'kerb').length, k);
    if (kerb && !seen) { seen = true; await look(game, k, 4, 5, 1.6); await shot('kerb'); }
  }
  assert.ok(kerb > 2 && high > 0.04 && high < 0.3, `${kerb} wheels on the pavement, ${high} m up`);

  // Off the quay into the sea.
  await game.teleport(60, 215, Math.PI);
  const w = await game.cmd('vehicles.spawn', 'hatch_a', 60, 205, Math.PI, { speed: 14 });
  await game.cmd('vehicles.drive', w, { throttle: 1 }, 6);
  s = await drive(game, w, 330);
  assert.ok(s.inWater && s.rpm === 0, JSON.stringify(s));
  await look(game, w, 7, 5, 3);
  await shot('sea');
  assert.deepEqual(await game.errors(), []);
});

for (const quality of ['low', 'high']) {
  await run({ task: 'vehicles.lineup', sys: SYS, at: '-300,-250', quality, time: 20.5, viewport: { width: 1280, height: 720 }, files }, async ({ game, shot }) => {
    const ids = await game.eval(() => {
      const g = window.__game;
      const types = ['city_a', 'hatch_a', 'sedan_a', 'suv_a', 'super_a', 'van_a', 'scooter_a', 'bus_a'];
      const all = types.map((t, i) => g.cmd['vehicles.spawn'](t, -340 + i * 9, -248.2, Math.PI / 2, { speed: 9 }));
      g.ctx.env.night = 1;
      return all;
    });
    await game.eval((list) => {
      const g = window.__game;
      const [a, b, c, d] = list.map((i) => g.ctx.systems.vehicles.list.find((v) => v.id === i));
      g.step(20);
      a.setInput({ brake: 1, lights: true });
      b.setInput({ steer: 0.4, throttle: 1, lights: { head: true, right: true } });
      c.setInput({ brake: 1, lights: { hazard: true } });
      d.setInput({ throttle: 1 });
      g.step(26);
    }, ids);
    await look(game, ids[3], 16, -9, 4.5);
    await shot('lineup-' + quality);

    // Cost with many: 40 driving, 80 parked.
    const cost = await game.eval(() => {
      const g = window.__game;
      const v = g.ctx.systems.vehicles;
      for (const o of v.list) o.despawn();
      g.step(2);
      for (let i = 0; i < 40; i++) v.spawn('hatch_a', { x: -380 + (i % 20) * 12, z: -262 + Math.floor(i / 20) * 16, heading: 1.57, speed: 5 }).setInput({ throttle: 0.2 });
      for (let i = 0; i < 80; i++) v.spawn('hatch_a', { x: -390 + (i % 40) * 6, z: -285 + Math.floor(i / 40) * 60, heading: 0, parked: true });
      g.step(60);
      g.render();
      const before = g.stats();
      const tick = v.stats();
      for (const o of [...v.list]) o.despawn();
      g.step(3);
      g.render();
      const after = g.stats();
      return { tick, before: { calls: before.calls, triangles: before.triangles, ms: before.ms.vehicles, bodies: before.bodies }, without: { calls: after.calls, triangles: after.triangles, bodies: after.bodies } };
    });
    console.log(quality, JSON.stringify(cost));
    assert.equal(cost.without.bodies, 0);
    assert.equal(cost.tick.count, 120);
  });
}

// A change of tier across Low takes everything down and up again.
await run({ task: 'vehicles.reinit', sys: 'physics,vehicles', at: '-300,-250', files }, async ({ game }) => {
  await game.cmd('vehicles.spawn', 'hatch_a', -300, -250, EAST);
  await game.step(5);
  await game.eval(() => window.__game.ctx.game.reinit());
  assert.deepEqual(await game.cmd('vehicles.list'), []);
  const id = await game.cmd('vehicles.spawn', 'van_a', -300, -250, EAST);
  await game.cmd('vehicles.drive', id, [{ throttle: 1, seconds: 2 }, { brake: 1, seconds: 2 }]);
  await game.step(110);
  const mid = await game.cmd('vehicles.state', id);
  await game.step(140);
  const end = await game.cmd('vehicles.state', id);
  assert.ok(mid.speed > 2 && Math.abs(end.speed) < 0.1, `${mid.speed} ${end.speed}`);
});
