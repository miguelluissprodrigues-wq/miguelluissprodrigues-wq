/** Changes of density and tier in the middle of a build: the last one wins, nothing is left behind. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

await run({ task: 'flora.rebuild', sys: 'flora', at: '-160,-250', quality: 'high' }, async ({ game }) => {
  await game.settle();
  const want = await game.cmd('flora.count');
  await game.eval(async () => {
    const { __game: g } = window;
    const { ctx } = g;
    const { scheduler, stream } = ctx;
    scheduler.manual = false;
    for (let round = 0; round < 12; round++) {
      // Two changes without waiting; the second meets jobs of the first, queued and half done.
      const jobs = [round % 2 ? 'medium' : 'ultra', 'high'].map((quality, i, all) => {
        const prev = i ? all[0] : 'high';
        ctx.config.quality = quality;
        ctx.events.emit('quality:change', { quality, prev });
        return null;
      });
      for (let k = 0; k < 3 * round + jobs.length; k++) {
        scheduler.run(0);
        if (k % 4 === 0) await new Promise((r) => { setTimeout(r, 0); });
        g.step(1);
      }
    }
    scheduler.manual = true;
    await stream.settle();
    g.step(1);
  });
  assert.deepEqual(await game.cmd('flora.check'), []);
  const got = await game.cmd('flora.count');
  for (const k of ['tiles', 'placed', 'wild', 'canopy', 'far', 'dropped', 'species']) assert.deepEqual(got[k], want[k], k);
});
