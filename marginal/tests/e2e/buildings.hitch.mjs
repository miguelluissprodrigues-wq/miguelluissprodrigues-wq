/**
 * Every shader of the buildings is ready before it is needed: none is compiled after the loading screen, wherever one goes and whatever the
 * hour; a change of tier compiles the next one beside the running picture, which keeps the old one until then.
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
console.log('buildings.hitch ok');
