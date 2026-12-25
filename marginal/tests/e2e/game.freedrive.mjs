/**
 * Driving in the build through `index.html` on the real world (DESIGN 10, wave 2 exit), at the wheel from the start: a lap from the station forecourt
 * along the Marginal to Estoril and back, a day in time-lapse, every tier, every vehicle, the state kept over a reload.
 * GAME_PART=lap|day|tiers|vehicles|reload|spots runs one part. Prints SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { VEHICLES } from '../../src/content/vehicles.js';
import { run } from './lib/browser.mjs';

const hasData = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => true, () => false);
if (!hasData) {
  console.log('SKIPPED: data/manifest.json does not exist');
  process.exit(0);
}
const only = process.env.GAME_PART;
const part = async (name, fn) => { if (!only || only === name) await fn(); };
const VIEW = { width: 1280, height: 720 };
const SMALL = { width: 640, height: 360 };
const task = 'game.freedrive';
const page_ = { task, page: 'index', world: 'data' };

const play = async ({ page, game }) => {
  await page.click('#card-menu li:first-child button');
  await page.waitForSelector('#card', { state: 'hidden' });
  await game.step(30);
  if (!await game.cmd('freedrive.state')) await game.cmd('freedrive.reset');           // at the wheel, in the nearest lane
  await game.step(5);
  await game.settle();
};
/** The scripted driver of `vehicles` looks at nobody: these parts have the streets to themselves. Among traffic: traffic.game.mjs. */
const alone = async (game) => {
  await game.cmd('traffic.force', 0);
  await game.eval(() => {
    const { ctx, cmd } = window.__game;
    const { x, z } = ctx.stream.focus;
    ctx.systems.traffic.reserve({ x, z, r: 20000 });           // nor does he see who is parked along the way
    cmd['traffic.clear'](x, z, 5000);
  });
};
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const healthy = async (game) => {
  for (const id of ['terrain', 'buildings', 'flora']) {
    assert.deepEqual(await game.eval((i) => window.__game.ctx.systems[i].check(), id), [], id);
  }
};

/**
 * Let the scripted driver of `vehicles` drive to a point, streaming on the way. Notes how far the car was above or below
 * what is solid under it, where the game pulled it out, and how far it left its line.
 */
const driveTo = (game, x, z, speed, seconds = 420) => game.eval(async ([tx, tz, kmh, limit]) => {
  const g = window.__game;
  const { physics, freedrive, vehicles } = g.ctx.systems;
  const { car } = freedrive;
  if (!g.cmd['vehicles.driveTo'](car.id, tx, tz, { speed: kmh })) throw new Error('no route');
  const out = { seconds: 0, metres: 0, off: 0, worst: 0, frozen: 0, jumps: 0, top: 0 };
  let last = g.cmd['freedrive.state']();
  while (out.seconds < limit) {
    g.step(6);
    out.seconds += 0.1;
    if (Math.round(out.seconds * 10) % 5 === 0) await g.settle();
    const s = g.cmd['freedrive.state']();
    const d = Math.hypot(s.x - last.x, s.z - last.z);
    out.metres += d;
    if (d > 6) out.jumps++;
    out.top = Math.max(out.top, s.speed * 3.6);
    out.off = Math.max(out.off, Math.abs(s.y - physics.groundAt(s.x, s.z, s.y + 1)));
    if (!vehicles.solidAt(s.x, s.z)) out.frozen++;
    const p = g.cmd['vehicles.progress'](car.id);
    if (!p || p.done) break;
    out.worst = Math.max(out.worst, p.off);
    last = s;
  }
  const s = g.cmd['freedrive.state']();
  return { ...out, x: Math.round(s.x), z: Math.round(s.z), left: Math.hypot(s.x - tx, s.z - tz), health: s.health, speed: s.speed };
}, [x, z, speed, seconds]);

await part('lap', () => run({ ...page_, quality: 'medium', viewport: SMALL }, async (session) => {
  const { game, shot } = session;
  await play(session);
  await alone(game);
  const memory = () => game.eval(() => {
    const { memory: m } = window.__game.ctx.renderer.info;
    const s = window.__game.ctx.systems;
    return { geometries: m.geometries, textures: m.textures, colliders: s.physics.stats().statics, quadrants: s.physics.stats().quadrants };
  });
  const lap = async () => {
    let metres = 0;
    for (const [x, z, speed] of [[2560, -185, 80], [1911, -475, 60], [139, -45, 80]]) {
      const r = await driveTo(game, x, z, speed);
      console.log(`lap to ${x}, ${z}: ${JSON.stringify(r)}`);
      metres += r.metres;
      assert.ok(r.left < 60, `arrived ${r.left} m from the goal`);
      assert.ok(r.off < 0.5 && r.jumps === 0 && r.frozen === 0, 'stays on the road, on solid ground');
      await healthy(game);
      if (x === 1911) { await game.render(); await shot('lap-estoril'); }
    }
    await game.teleport(139, -45, -2.81);
    await game.step(10);
    await game.settle();
    await game.render();
    return metres;
  };
  assert.ok(await lap() > 5000, 'several kilometres');
  const first = await memory();
  await lap();
  const second = await memory();
  console.log('memory after one lap and after two', JSON.stringify([first, second]));
  // Meshes of people and shared vehicle models are kept in caches of fixed size.
  assert.ok(second.geometries <= first.geometries + 3 && second.textures <= first.textures + 3, 'nothing is leaked');
  assert.deepEqual([second.colliders, second.quadrants], [first.colliders, first.quadrants]);
}));

await part('day', () => run({ ...page_, quality: 'medium', viewport: SMALL }, async (session) => {
  const { game, shot } = session;
  await play(session);
  const log = await game.eval(async () => {
    const g = window.__game;
    const { environment } = g.ctx.systems;
    const hours = [];
    const off = g.ctx.events.on('time:hour', ({ hour }) => hours.push(hour));
    environment.setTime(0);
    hours.length = 0;
    environment.rate = 60;                               // a day in 48 s
    let bad = 0;
    for (let i = 0; i < 24 * 125; i++) {
      g.step(1);
      const { env } = g.ctx;
      if (![env.exposure, env.key.intensity, env.fogDensity, env.skyColor.r, env.ambientIntensity].every(Number.isFinite)) bad++;
      if (i % 125 === 0) g.render();
    }
    environment.rate = 1;
    off();
    return { hours, bad, clock: g.ctx.time.clock };
  });
  assert.equal(log.bad, 0);
  assert.ok(log.hours.length >= 23 && new Set(log.hours).size >= 23, JSON.stringify(log));
  for (const t of [6.5, 13, 20.7, 23]) {
    await game.setTime(t);
    await game.step(4);
    await game.render();
    await shot('day-' + Math.floor(t));
  }
}));

await part('tiers', async () => {
  for (const quality of ['low', 'medium', 'high', 'ultra']) {
    await run({ ...page_, quality, viewport: VIEW }, async (session) => {
      const { game } = session;
      await play(session);
      await game.render();
      const s = await game.stats();
      console.log(`${quality} ${JSON.stringify({ calls: s.calls, triangles: s.triangles, gpuMB: s.gpuMB })}`);
      if (quality === 'low') assert.ok(sum(s.calls) <= 150 && sum(s.triangles) <= 400000 && s.gpuMB <= 160);
      else if (quality !== 'ultra') assert.ok(s.triangles.main <= 2.2e6 && s.triangles.shadow <= 350000 && s.calls.main <= 450 && s.calls.shadow <= 200 && s.calls.post <= 25 && s.gpuMB <= 520);
      await healthy(game);
      const from = await game.cmd('freedrive.state');
      await session.page.keyboard.down('KeyW');
      await game.step(90);
      await session.page.keyboard.up('KeyW');
      const to = await game.cmd('freedrive.state');
      assert.ok(Math.hypot(to.x - from.x, to.z - from.z) > 3, quality + ' drives');
    });
  }
});

await part('vehicles', () => run({ ...page_, viewport: SMALL }, async (session) => {
  const { game } = session;
  await play(session);
  await alone(game);
  const ids = Object.keys(VEHICLES);
  for (const id of ids) {
    await game.teleport(1059, -365, -2.67, undefined);            // a straight of the Marginal
    await game.cmd('freedrive.reset');
    await game.cmd('freedrive.vehicle', id);
    await game.step(40);
    const start = await game.cmd('freedrive.state');
    assert.equal(start.type, id);
    const r = await game.eval(async () => {
      const g = window.__game;
      const { car } = g.ctx.systems.freedrive;
      const { x, z } = car.body.translation();
      // 250 m on along the road.
      const { roads } = g.ctx.world;
      const f = car.forward;
      const hit = roads.nearestEdge(x, z, { heading: Math.atan2(f.x, -f.z), maxDist: 15 });
      let de = 2 * hit.edge + hit.dir;
      let left = 250 - (hit.dir ? hit.s : roads.edges.length[hit.edge] - hit.s);
      while (left > 0) {
        const at = roads.endNode(de);
        let best = -1; let most = -2;
        const h = roads.lanePoint(de, 0, de & 1 ? 0 : roads.edges.length[de >> 1])[2];
        for (let i = roads.nodes.adjStart[at]; i < roads.nodes.adjStart[at + 1]; i++) {
          const to = roads.nodes.adj[i];
          if (!roads.turnAllowed(de, to)) continue;
          const c = Math.cos(roads.lanePoint(to, 0, to & 1 ? roads.edges.length[to >> 1] : 0)[2] - h);
          if (c > most) { most = c; best = to; }
        }
        de = best;
        left -= roads.edges.length[de >> 1];
      }
      const [tx, tz] = roads.lanePoint(de, 0, roads.edges.length[de >> 1] / 2);
      if (!g.cmd['vehicles.driveTo'](car.id, tx, tz, { speed: 45 })) throw new Error('no route');
      let metres = 0;
      let last = { x, z };
      for (let i = 0; i < 900; i++) {
        g.step(6);
        if (i % 5 === 0) await g.settle();
        const s = g.cmd['freedrive.state']();
        metres += Math.hypot(s.x - last.x, s.z - last.z);
        last = s;
        const p = g.cmd['vehicles.progress'](car.id);
        if (metres > 200 || !p || p.done) break;
      }
      return { metres, state: g.cmd['freedrive.state']() };
    });
    console.log(`${id}: ${r.metres.toFixed(0)} m, ${(r.state.speed * 3.6).toFixed(0)} km/h, health ${r.state.health.toFixed(2)}`);
    assert.ok(r.metres > 190 && r.state.upright > 0.8 && !r.state.wrecked, `${id}: ${JSON.stringify(r)}`);
  }
}));

await part('reload', () => run({ ...page_, viewport: SMALL, params: { roam: '0' } }, async (session) => {
  const { game, page } = session;
  await play(session);
  await game.eval(() => { const { missions } = window.__game.ctx.systems; window.__game.cmd['missions.pass']?.('regresso'); missions?.leave(); });       // free roam keeps nothing
  await game.step(30);
  await game.cmd('freedrive.vehicle', 'van_a');
  await game.step(4);
  await game.teleport(1866, -842, 1.8);
  await game.step(30);
  await game.setTime(7.25);
  await game.setWeather('rain');
  await game.step(2);
  const before = await game.cmd('freedrive.state');
  const save = await game.eval(() => JSON.parse(JSON.stringify(window.__game.ctx.game.buildSave())));
  assert.ok(JSON.stringify(save).length < 8192);
  // The page writes the save itself when it goes; the next visit starts from it.
  await game.eval(() => window.__game.ctx.game.autosave());
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__game && window.__game.ctx.game.phase === 'title');
  await play(session);
  const after = await game.cmd('freedrive.state');
  assert.equal(after.type, 'van_a');
  assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 1 && Math.abs(Math.sin(after.heading - before.heading)) < 0.05, JSON.stringify([before, after]));
  const now = await game.eval(() => ({ clock: window.__game.ctx.time.clock, kind: window.__game.ctx.env.weather.kind }));
  assert.ok(Math.abs(now.clock - 7.25) < 0.1 && now.kind === 'rain', JSON.stringify(now));
  await game.eval(() => window.localStorage.clear());
}));

/** The three reference spots of the budget table in docs/SYSTEMS.md. */
await part('spots', async () => {
  for (const quality of ['high', 'low']) {
    await run({ ...page_, quality, viewport: VIEW }, async (session) => {
      const { game } = session;
      await play(session);
      for (const [name, x, z, heading] of [['oldtown', -13, 188, -0.63], ['seafront', 1866, -330, 1.9], ['hills', 2354, -5435, -2.71]]) {
        await game.teleport(x, z, heading);
        await game.step(10);
        await game.cmd('freedrive.reset', {});
        for (const time of [13, 23.5]) {
          await game.setTime(time);
          await game.step(90);
          await game.settle();
          await game.step(60);
          await game.render();
          const s = await game.stats();
          console.log(`${quality} ${name} ${time}: ${JSON.stringify(s)}`);
          if (quality === 'low') assert.ok(sum(s.calls) <= 150 && sum(s.triangles) <= 400000 && s.gpuMB <= 160, `${name} ${time}`);
          else assert.ok(s.triangles.main <= 2.2e6 && s.triangles.shadow <= 350000 && s.calls.main <= 450 && s.calls.shadow <= 200 && s.gpuMB <= 520, `${name} ${time}`);
        }
      }
    });
  }
});
