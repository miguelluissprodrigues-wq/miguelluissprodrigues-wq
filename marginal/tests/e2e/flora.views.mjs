/**
 * The places the look of plants is judged by, on the real world with everything around them: dappled shade on a road
 * and a car, palms on the seafront, a pine wood, a villa street, a lawn, and the low sun through leaves.
 *
 *   node tests/e2e/flora.views.mjs                     all views on High, budgets checked
 *   FLORA_VIEWS=lawn,avenue FLORA_TIER=ultra FLORA_SIZE=2233x1030 FLORA_NAME=after node tests/e2e/flora.views.mjs
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';

/** Eye h metres above the ground; yaw = compass, pitch: degrees; t: hour; car: metres ahead of the eye, metres to the right. */
const VIEWS = {
  avenue: { x: 1394, z: -992, h: 2.3, yaw: 159, pitch: -6, t: 14, car: [9, 0] },
  shade: { x: 1494, z: -1482, h: 2.3, yaw: 214, pitch: -8, t: 12, car: [8, 0] },
  palms: { x: 4386, z: 662, h: 2.2, yaw: 107, pitch: 2, t: 17 },
  wood: { x: -4750, z: -1500, h: 1.75, yaw: 60, pitch: 2, t: 16 },
  villa: { x: 1412, z: -935, h: 1.75, yaw: 172, pitch: 0, t: 15 },
  bougain: { x: 379, z: -826, h: 1.75, yaw: 178, pitch: 2, t: 16 },
  birre: { x: -2258, z: -1900, h: 1.8, yaw: 3, pitch: 0, t: 15 },
  lawn: { x: 1911, z: -475, h: 1.7, yaw: 190, pitch: -14, t: 13 },
  dusk: { x: 4308, z: 365, h: 1.75, yaw: 287, pitch: 5, t: 20 },
  lawndusk: { x: 1911, z: -475, h: 1.7, yaw: 292, pitch: -6, t: 20 },
  under: { x: -4743, z: -1504, h: 1.75, yaw: 60, pitch: 35, t: 16 },
  scrub: { x: -4560, z: -2750, h: 2, yaw: 30, pitch: -2, t: 17 },
};
const env = process.env;
const quality = env.FLORA_TIER || 'high';
const [width, height] = (env.FLORA_SIZE || '1280x720').split('x').map(Number);
const names = (env.FLORA_VIEWS || Object.keys(VIEWS).join()).split(',');
const prefix = env.FLORA_NAME || 'view';
/** Share of flora in the frame that a view may cost: calls, triangles, and triangles in one cascade of the shadows (they are drawn in turns). */
const MOST = { low: [16, 60e3, 0], medium: [40, 420e3, 25e3], high: [60, 900e3, 46e3], ultra: [60, 1400e3, 64e3] }[quality];

const there = await access(join(ROOT, 'data/manifest.json')).then(() => true, () => false);
if (!there) console.log('no data/: nothing to look at');
else {
  await run({
    task: 'flora.views', sys: env.FLORA_SYS || 'physics,environment,post,terrain,ocean,buildings,flora,vehicles,streets', world: 'data', quality,
    at: '1406,-992', viewport: { width, height },
  }, async ({ game, shot }) => {
    for (const name of names) {
      const v = VIEWS[name];
      const rad = Math.PI / 180;
      await game.setTime(v.t);
      await game.teleport(v.x, v.z, 0);
      await game.settle();
      const y = v.h + await game.eval(([x, z]) => window.__game.ctx.world.heightAt(x, z), [v.x, v.z]);
      if (v.car) {
        await game.eval(([x, z, yaw, ahead, side]) => {
          const { ctx } = window.__game;
          if (window.__car) window.__car.despawn();
          window.__car = ctx.systems.vehicles?.spawn('hatch_a', {
            x: x + Math.sin(yaw) * ahead + Math.cos(yaw) * side, z: z - Math.cos(yaw) * ahead + Math.sin(yaw) * side, heading: yaw, color: 0x9FB4C4, parked: true,
          });
        }, [v.x, v.z, v.yaw * rad, ...v.car]);
      }
      await game.view({ x: v.x, z: v.z, y, yaw: v.yaw * rad, pitch: (v.pitch || 0) * rad });
      await game.settle();
      await game.step(12);
      await game.render();
      await shot(`${prefix}-${quality}-${name}`);
      const all = await game.stats();
      assert.deepEqual(await game.cmd('flora.check'), []);
      const c = await game.cmd('flora.count');
      await game.cmd('flora.show', false);
      await game.step(1);
      await game.render();
      const rest = await game.stats();
      await game.cmd('flora.show', true);
      const of = (kind, stage) => all[kind][stage] - rest[kind][stage];
      const cost = [of('calls', 'main'), of('triangles', 'main'), c.shadowTriangles];
      console.log(`${quality} ${name}: flora ${cost[0]} + ${of('calls', 'shadow')} calls, ${cost[1]} + ${cost[2]} triangles; frame ${all.calls.main} + ${all.calls.shadow} + ${all.calls.post}, `
        + `${all.triangles.main} + ${all.triangles.shadow}, ${all.gpuMB} MB; ${JSON.stringify({ ...c, species: undefined, capacity: undefined })}`);
      assert.equal(c.dropped, 0, name);
      cost.forEach((n, i) => assert.ok(n <= MOST[i], `${name}: ${n}, at most ${MOST[i]}`));
    }
  });
}
