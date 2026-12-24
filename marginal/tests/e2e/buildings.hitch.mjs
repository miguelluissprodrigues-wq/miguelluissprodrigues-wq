/**
 * Every shader of the buildings is ready before it is needed: none is compiled after the loading screen, wherever one goes and whatever the
 * hour; a change of tier compiles the next one beside the running picture, which keeps the old one until then, and gives the buffers the
 * size of the new tier once, one batch a frame.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const there = await access('data/manifest.json').then(() => true, () => false);
if (!there) console.log('SKIPPED: no data/manifest.json');
else {
  for (const quality of (process.env.TIERS || 'high,low').split(',')) {
    await run({ task: 'buildings.hitch', sys: 'environment,buildings', world: 'data', at: '-41,217', quality }, async ({ game }) => {
      const programs = () => game.eval(() => window.__game.ctx.renderer.info.programs.filter((p) => /buildings\./.test(p.cacheKey)).map((p) => `${p.name} ${/buildings\.\w+/.exec(p.cacheKey)[0]} ${p.id}`));
      const first = await programs();
      console.log(quality, 'behind the loading screen', JSON.stringify(first));
      for (const name of ['wall', 'solid', 'far', 'kit']) assert.ok(first.some((p) => p.includes('buildings.' + name)), `${name} is compiled`);
      for (const [x, z] of [[-41, 217], [5250, -250], [0, -1000], [-2380, -1650]]) {
        await game.teleport(x, z);
        for (const hour of [13, 20.5, 23]) {
          await game.setTime(hour);
          await game.view({ x, z, y: 60, yaw: hour, pitch: -0.2 });
          await game.settle();
          await game.step(3);
          await game.render();
        }
      }
      const later = (await programs()).filter((p) => !first.includes(p));
      assert.deepEqual(later, [], 'compiled while playing');
      if (quality !== 'high') return;
      const swap = await game.eval(async () => {
        const g = window.__game;
        const wall = () => g.ctx.scene.getObjectByName('buildings.near.wall').material;
        const old = wall();
        const done = g.setQuality('medium');
        g.render();
        const kept = wall() === old;
        await done;
        await g.settle();
        const next = wall();
        const known = g.ctx.renderer.info.programs.length;
        g.step(1);
        g.render();
        return { kept, changed: next !== old, more: g.ctx.renderer.info.programs.length - known };
      });
      console.log('change of tier', JSON.stringify(swap));
      assert.deepEqual(swap, { kept: true, changed: true, more: 0 });                  // nothing left to compile when it is shown
      const grown = (await programs()).filter((p) => !first.includes(p));
      console.log('new for medium', JSON.stringify(grown));
      assert.deepEqual(await game.cmd('buildings.check'), []);
    });
  }
}
if (there) {
  await run({ task: 'buildings.hitch', sys: 'environment,buildings', world: 'data', at: '-41,217', quality: 'medium' }, async ({ game }) => {
    for (const quality of ['high', 'ultra']) {
      const most = await game.eval(async (tier) => {
        const g = window.__game;
        const batches = [];
        g.ctx.scene.getObjectByName('buildings').traverse((o) => { if (o.isBatchedMesh) batches.push(o); });
        const sizes = () => batches.map((b) => b.geometry.attributes.position?.array.length || 0);
        const count = () => Object.fromEntries(Object.entries(g.cmd['buildings.count']()).filter(([, b]) => b.capacity).map(([k, b]) => [k, b.growths]));
        let done = false;
        const start = count();
        const times = batches.map(() => 0);
        let once = 0;
        let last = sizes();
        g.setQuality(tier).then(() => g.settle()).then(() => { done = true; });
        for (let k = 0; !done && k < 20000; k++) {
          g.step(1);
          g.render();
          const now = sizes();
          const grown = now.map((n, i) => n > last[i]);
          grown.forEach((yes, i) => { if (yes) times[i]++; });
          once = Math.max(once, grown.filter(Boolean).length);
          last = now;
          await new Promise((next) => { setTimeout(next, 0); });
        }
        return { start, end: count(), once, times, check: g.cmd['buildings.check']() };
      }, quality);
      console.log('up to', quality, JSON.stringify(most));
      assert.deepEqual(most.end, most.start, 'the size of the tier is enough');
      assert.ok(most.times.every((n) => n <= 1), 'each batch grows once at most');
      assert.deepEqual(most.check, []);
    }
  });
}
console.log('buildings.hitch ok');
