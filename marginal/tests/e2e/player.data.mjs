/**
 * The player in the real Cascais with traffic: takes a car out of the traffic, drives from the station to the bay, and the
 * cameras in the narrow streets of the old town, on foot and at the wheel. In two car parks he gets into
 * every car that is offered. Part names as arguments: `street`, `carpark`, `oldtown`, `views`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const hasData = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => true, () => false);
if (!hasData) { console.log('SKIPPED: data/manifest.json does not exist'); process.exit(0); }
const SYS = 'physics,environment,post,terrain,ocean,buildings,flora,vehicles,characters,streets,player,traffic';
const only = process.argv.slice(2);
const part = (name) => !only.length || only.includes(name);
const state = (game) => game.cmd('player.state');
/** Is something solid between him and the camera, or the camera in a wall? Posts and trunks do not count. */
const camera = (game) => game.eval(() => {
  const { ctx } = window.__game; const { physics, player } = ctx.systems; const c = ctx.camera.position; const p = player.position;
  const { GROUPS, RAPIER } = physics; const filter = (k) => !['prop', 'tree'].includes(physics.tagOf(k).source);
  const from = { x: p.x, y: p.y + 1.45, z: p.z }; const d = { x: c.x - from.x, y: c.y - from.y, z: c.z - from.z }; const l = Math.hypot(d.x, d.y, d.z);
  return {
    hidden: Boolean(physics.raycast(from, d, l, GROUPS.STATIC | GROUPS.TERRAIN, { filter })), distance: l,
    inside: Boolean(physics.shapeCast(new RAPIER.Ball(0.12), c, null, { x: 0, y: 1, z: 0 }, 0.01, GROUPS.STATIC | GROUPS.TERRAIN, { filter })), x: c.x, y: c.y, z: c.z,
  };
});

if (part('street')) await run({ task: 'player.data', sys: SYS, at: 'spawn.default', world: 'data', quality: 'high', time: 18.5, viewport: { width: 1280, height: 720 } }, async ({ page, game, shot }) => {
  await game.eval(() => { window.crimes = []; window.__game.ctx.events.on('crime', (e) => window.crimes.push(e.kind)); });
  await game.step(30); await game.render(); await shot('data-1-forecourt');
  assert.equal((await state(game)).state, 'foot');

  // Somebody in a car, slow enough, within sight: stand beside his door and take it.
  let id = null;
  for (let i = 0; i < 60 && id === null; i++) {
    await game.step(20);
    id = await game.eval(() => {
      const { ctx, cmd } = window.__game; const { vehicles, player, physics } = ctx.systems;
      for (const v of vehicles.list) {
        if (!v.agent || Math.abs(v.state.speed) > 1.5 || v.spec.wheels < 4) continue;
        const f = v.forward; const p = v.body.translation(); const s = v.seats[0]; const side = (s.door === 'R' ? 1 : -1) * (v.spec.dims.width / 2 + 1.1);
        const x = p.x - f.z * side - f.x * s.z; const z = p.z + f.x * side - f.z * s.z;
        if (!physics.groundAt(x, z) || Math.abs(physics.groundAt(x, z) - p.y) > 0.4) continue;
        cmd['player.place'](x, z, Math.atan2(f.x, -f.z));
        player.interactables.items.length = 0; window.jacked = v;
        return v.id;
      }
      return null;
    });
  }
  assert.ok(id !== null, 'no slow driver found');
  await game.step(3);
  assert.equal((await state(game)).prompt?.key, 'player.stealNamed');
  await page.keyboard.press('KeyF');
  await game.step(34); await game.render(); await shot('data-2-pulled');
  let ticks = 34;
  while ((await state(game)).state !== 'vehicle') { assert.ok(ticks < 400, JSON.stringify(await state(game))); await game.step(4); ticks += 4; }
  console.log(`carjack: ${(ticks / 60).toFixed(2)} s`);
  assert.deepEqual(await game.eval(() => [window.crimes.includes('carjack'), window.jacked.agent, window.jacked.owner]), [true, null, 'player']);
  assert.ok(await game.eval(() => window.__game.ctx.systems.traffic.stats().cars > 5), 'the others drive on');

  // From the station to the bay with the scripted driver. He heeds no lamp and nobody else, so the streets are emptied first.
  await game.eval(() => { const { traffic, player } = window.__game.ctx.systems; const p = player.position; traffic.density(0); traffic.clearArea(p.x, p.z, 700); });
  const goal = await game.eval(() => { const { ctx, cmd } = window.__game; const a = ctx.world.anchor('activity.taxi_bay'); return cmd['vehicles.driveTo'](window.jacked.id, a.x, a.z, { speed: 38 }) && { x: a.x, z: a.z }; });
  assert.ok(goal, 'a way to the bay');
  let hidden = 0; let looks = 0; let inside = 0; let worst = 0; let last = null;
  let left = Infinity;
  for (let i = 0; i < 330 && left > 30; i++) {
    if (i % 3 === 2) await game.settle();                                        // a test page builds the town only when asked
    await game.step(40);
    const c = await camera(game); looks++; if (c.hidden) hidden++; if (c.inside) inside++;
    if (last) worst = Math.max(worst, Math.hypot(c.x - last.x, c.y - last.y, c.z - last.z));
    last = c;
    if (i === 45) { await game.render(); await shot('data-3-way'); }
    const s = await state(game);
    assert.ok(s.vehicle);
    left = Math.hypot(s.x - goal.x, s.z - goal.z);
  }
  const ms = await game.eval(() => window.__game.stats().ms);
  console.log(`way: hidden ${hidden}, inside ${inside} of ${looks} looks, camera at most ${worst.toFixed(2)} m in 40 ticks; ms ${JSON.stringify(ms)}`);
  assert.ok(left <= 30, `still ${left} m from the bay`);
  assert.equal(inside, 0);
  assert.ok(hidden <= looks * 0.08);
  await game.cmd('vehicles.drive', await game.eval(() => window.jacked.id), { brake: 1 }, 2);
  await game.step(125);
  await page.keyboard.press('KeyF'); await game.step(80);
  assert.equal((await state(game)).state, 'foot');
  await game.render(); await shot('data-7-bay');
});

if (part('carpark')) await run({ task: 'player.data', sys: SYS, at: 'spawn.default', world: 'data', quality: 'medium', time: 15, viewport: { width: 960, height: 540 } }, async ({ page, game, shot }) => {
  let tried = 0; let offered = 0; let narrow = 0; let slowest = 0; let pictures = 0; const failed = []; const others = [];
  for (const [x, z] of [[-251, -1015], [-358, 672]]) {
    await game.teleport(x, z, 0); await game.step(30);
    // A parked car is a real vehicle only while somebody is near. The slots with the nearest neighbours first.
    const slots = await game.eval(() => {
      const { player, traffic } = window.__game.ctx.systems; const p = player.position;
      traffic.density(0);                                                        // nobody drives into him while he tries doors
      const near = [...traffic._parking.records.values()].filter((r) => r.full && Math.hypot(r.slot.x - p.x, r.slot.z - p.z) < 70);
      const beside = (r) => near.filter((o) => o !== r).map((o) => Math.hypot(o.slot.x - r.slot.x, o.slot.z - r.slot.z)).sort((m, n) => m - n)[1] ?? 99;
      return near.map((r) => ({ r, d: beside(r) })).sort((m, n) => m.d - n.d).slice(0, 24).map(({ r }) => [r.slot.x, r.slot.z, r.slot.heading]);
    });
    assert.ok(slots.length >= 20, slots.length + ' parked cars');
    for (const [sx, sz, sh] of slots) {
      for (const end of [-1, 1]) {
        // Behind it or in front of it, where there is room to stand.
        await game.cmd('player.place', sx + Math.sin(sh) * end * 5, sz - Math.cos(sh) * end * 5, sh); await game.step(3);
        const id = await game.eval(([x1, z1, e]) => {
          const { ctx, cmd } = window.__game; const { vehicles, physics } = ctx.systems;
          const v = vehicles.nearest(x1, z1, 1.2, (o) => o.parked); if (!v || v.spec.wheels === 2) return null;
          const d = v.spec.dims; const f = v.forward; const p = v.body.translation(); const nose = d.wheelbase / 2 + d.overhangF;
          const a = e > 0 ? nose + 0.9 : nose - d.length - 0.9;
          const q = { x: p.x + f.x * a, z: p.z + f.z * a }; const y = physics.groundAt(q.x, q.z, p.y + 1.2);
          const { STATIC, VEHICLE, TERRAIN, PROP } = physics.GROUPS;
          if (Math.abs(y - p.y) > 0.6 || physics.shapeCast(new physics.RAPIER.Capsule(0.5, 0.3), { x: q.x, y: y + 1.1, z: q.z }, null, { x: 0, y: 1, z: 0 }, 0.02, STATIC | VEHICLE | TERRAIN | PROP)) return null;
          cmd['player.place'](q.x, q.z, Math.atan2(p.x - q.x, q.z - p.z));
          return v.id;
        }, [sx, sz, end]);
        if (id === null) continue;
        tried++;
        await game.step(12);
        const s = await state(game);
        if (s.target?.id !== id) { others.push([id, end, s.target?.id ?? null]); continue; }
        offered++;
        await page.keyboard.press('KeyF');
        let ticks = 0; let tight = false; let now;
        while ((now = await state(game)).state !== 'vehicle' && ticks < 420) {
          if (now.cabin === 'squeeze' && !tight) { tight = true; narrow++; if (pictures < 2) { pictures++; await game.step(8); await game.render(); await shot('data-8-narrow-' + pictures); } }
          await game.step(6); ticks += 6;
        }
        if (now.vehicle?.id !== id) failed.push([id, end, now.cabin, now.x, now.z]);
        slowest = Math.max(slowest, ticks);
        if (now.vehicle) {
          await game.step(6); await page.keyboard.press('KeyF');
          for (let i = 0; i < 40 && (await state(game)).state !== 'foot'; i++) await game.step(6);
          assert.equal((await state(game)).state, 'foot', 'out of ' + id);
        }
        break;
      }
    }
  }
  console.log(`car parks: ${tried} tried, ${offered} offered, ${narrow} of them sideways, slowest ${(slowest / 60).toFixed(1)} s, failed ${JSON.stringify(failed)}, another one offered ${JSON.stringify(others)}`);
  assert.ok(offered >= 30 && narrow >= 5, 'enough of them');
  assert.deepEqual(failed, []);
});

if (part('oldtown')) await run({ task: 'player.data', sys: SYS.replace(',traffic', ''), at: 'meet.oldtown_square', world: 'data', quality: 'medium', time: 11, viewport: { width: 960, height: 540 } }, async ({ game, shot }) => {
  // Places on narrow streets round the square.
  const places = await game.eval(() => {
    const { ctx } = window.__game; const { world } = ctx; const { roads } = world; const a = ctx.game.start; const list = [];
    for (const e of roads.edgesNear(a.x, a.z, 130)) {
      if (roads.edges.width?.[e] > 5.2) continue;
      const l = roads.edges.length[e]; if (l < 14) continue;
      const [x, z, h] = roads.pointAlong(e, l / 2);
      list.push([x, z, h]);
    }
    return list.sort((p, q) => Math.hypot(p[0] - a.x, p[1] - a.z) - Math.hypot(q[0] - a.x, q[1] - a.z)).slice(0, 5);
  });
  assert.ok(places.length >= 4, places.length + ' narrow streets');
  let looks = 0; let bad = 0; let tight = 0;
  for (const [x, z, h] of places) {
    await game.cmd('player.place', x, z, h);
    for (let k = 0; k < 16; k++) {
      await game.cmd('player.look', h + (k * Math.PI) / 8, [-0.5, -0.1, 0.35][k % 3]);
      await game.step(5);
      const c = await camera(game); looks++; if (c.hidden || c.inside) { bad++; console.log('bad', x.toFixed(1), z.toFixed(1), k, JSON.stringify(c)); }
      if (c.distance < 1.2) tight++;
    }
  }
  console.log(`old town on foot: ${bad} of ${looks} looks bad, ${tight} closer than 1.2 m`);
  assert.equal(bad, 0);
  await game.cmd('player.place', places[0][0], places[0][1], places[0][2]); await game.step(60); await game.render(); await shot('data-4-oldtown-foot');
  // The same with a car.
  bad = looks = 0;
  for (const [x, z, h] of places.slice(0, 3)) {
    await game.eval(([a, b, c]) => { const { ctx } = window.__game; const { player, vehicles } = ctx.systems; const old = player.vehicle; const v = vehicles.spawn('hatch_a', { x: a, z: b, heading: c, color: 0x1F4C86 }); v.free = true; player.enter(v, { now: true }); old?.despawn(); }, [x, z, h]);
    for (let k = 0; k < 8; k++) {
      await game.step(6);
      const c = await camera(game); looks++; if (c.inside) bad++;
      await game.cmd('player.look', h + (k * Math.PI) / 4, -0.2);
    }
  }
  console.log(`old town in a car: camera in a wall in ${bad} of ${looks} looks`);
  assert.equal(bad, 0);
  await game.step(150); await game.render(); await shot('data-5-oldtown-car');
});

if (part('views')) await run({ task: 'player.data', sys: SYS.replace(',traffic', ''), at: 'spawn.default', world: 'data', quality: 'high', time: 17.5, viewport: { width: 960, height: 540 } }, async ({ page, game, shot }) => {
  // The straight of the Marginal at Monte Estoril.
  await game.teleport(1059, -365, -2.67);
  await game.eval(async () => {
    const { ctx } = window.__game; const { roadSpot } = await import('/src/player/drive.js'); const s = roadSpot(ctx.world, 1059, -365, -2.67);
    const v = ctx.systems.vehicles.spawn('coupe_a', { x: s.x, z: s.z, heading: s.heading, color: 0xC4632B, speed: 14 }); v.free = true; ctx.systems.player.enter(v, { now: true });
  });
  await page.keyboard.down('KeyW');
  for (const vehicle of ['close', 'bonnet', 'cinema']) {
    await game.eval((view) => { window.__game.ctx.systems.player.view({ vehicle: view }); }, vehicle);
    await game.step(45); await game.render(); await shot('data-6-' + vehicle);
  }
  await page.keyboard.up('KeyW');
});
console.log('player.data: done');
