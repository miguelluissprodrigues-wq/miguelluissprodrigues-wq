/**
 * The real world, when it is there: budgets of A.7 at the densest places, Low and High (TIERS=medium,ultra for the others).
 * The system alone; the shadow map of the whole picture: buildings.shadow.mjs. PHONE=wide or upright: at the size of the reference phone's picture.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const PLACES = { townNorth: [400, -1800], oldTown: [-49, 215], parede: [5250, -250], birre: [-2380, -1650] };
// Triangles of the whole system in one view: A.7 gives Low 125 k near + 40 k far.
const HIGH = { calls: 30, triangles: 900000, shadow: 350000 };
const LIMIT = { low: { calls: 30, triangles: 165000, shadow: 0 }, medium: HIGH, high: HIGH, ultra: { ...HIGH, triangles: 1200000 } };

const LONG = { low: [1375, 634], medium: [1803, 832], high: [2233, 1030], ultra: [2464, 1137] };         // the pixels of the tier on a phone held level
const phone = process.env.PHONE;

const there = await access('data/manifest.json').then(() => true, () => false);
if (!there) console.log('SKIPPED: no data/manifest.json');
else {
  for (const quality of (process.env.TIERS || 'low,high').split(',')) {
    const [long, short] = LONG[quality];
    const viewport = phone === 'wide' ? { width: long, height: short } : phone === 'upright' ? { width: short, height: long } : { width: 1280, height: 720 };
    await run({ task: 'buildings.data', sys: 'buildings', world: 'data', at: '-49,215', quality, viewport }, async ({ game }) => {
      for (const [name, [x, z]] of Object.entries(PLACES)) {
        await game.teleport(x, z);
        const worst = { calls: 0, triangles: 0, shadow: 0 };
        for (let h = 0; h < 4; h++) {
          const y = 20 + await game.eval(([a, b]) => window.__game.ctx.world.heightAt(a, b), [x, z]);
          await game.view({ x, y, z, yaw: (h * Math.PI) / 2, pitch: -0.08 });
          await game.settle();
          await game.step(1);
          await game.eval(() => { const { shadow } = window.__game.ctx.gfx.lights.sun; if (shadow.map) shadow.refresh(); });      // every cascade in this frame
          await game.render();
          const s = await game.stats();
          worst.calls = Math.max(worst.calls, s.calls.main);
          worst.triangles = Math.max(worst.triangles, s.triangles.main);
          worst.shadow = Math.max(worst.shadow, s.triangles.shadow);
        }
        const { gpuMB } = await game.stats();
        console.log(quality, name, JSON.stringify(worst), `${gpuMB} MB`);
        for (const k of Object.keys(worst)) assert.ok(worst[k] <= LIMIT[quality][k], `${quality} ${name}: ${k} ${worst[k]}`);
        assert.deepEqual(await game.cmd('buildings.check'), []);
      }
      const count = await game.cmd('buildings.count');
      console.log(quality, 'slowest job', JSON.stringify(count.worst));
      for (const [name, b] of Object.entries(count)) if (b?.capacity) assert.equal(b.growths, 0, `${quality}: ${name} grew; KNOBS.${quality}.room is too small`);
    });
  }
}
console.log('buildings.data ok');
