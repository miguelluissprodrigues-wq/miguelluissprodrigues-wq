/**
 * Pictures to judge, and the share of flora in the budgets of DESIGN A.7, on Low and High, with the real
 * sky and ground, at noon and in the golden hour. On the fixture and, when `data/` exists, the real world.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';

const NOON = 13;
const GOLDEN = 20.2;                                // the sun sets at about 21
/** Eye h metres above the ground; yaw, pitch in degrees; t = hours. */
const REAL = {
  gardens: { x: 1911, z: -475, h: 1.9, yaw: 190, t: [NOON, GOLDEN] },
  street: { x: 1500, z: -900, h: 2, yaw: 90, t: [GOLDEN] },
  suburb: { x: -2258, z: -1900, h: 1.8, yaw: 3, t: [NOON, GOLDEN] },
  guincho: { x: -4750, z: -1500, h: 1.8, yaw: 60, t: [GOLDEN] },
  dunes: { x: -4560, z: -2750, h: 2, yaw: 30, t: [NOON] },
  alcabideche: { x: -597, z: -6197, h: 2, yaw: -46, t: [NOON, GOLDEN] },
};
const FIXTURE = {
  avenue: { x: -150, z: 160, h: 2, yaw: 93, t: [NOON] },
  palms: { x: -60, z: 262, h: 3, yaw: 300, t: [GOLDEN] },
  wood: { x: -300, z: -300, h: 30, yaw: 40, pitch: -20, t: [NOON] },
};
const there = await access(join(ROOT, 'data/manifest.json')).then(() => true, () => false);

for (const [world, views] of [['fixture', FIXTURE], ...(there ? [['data', REAL]] : [])]) {
  for (const quality of ['high', 'low']) {
    await run({ task: 'flora.look', sys: 'physics,environment,terrain,flora', world, quality, at: '0,0', viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
      for (const [place, v] of Object.entries(views)) for (const time of v.t) {
        const name = `${place}-${time === NOON ? 'noon' : 'golden'}`;
        await game.setTime(time);
        await game.teleport(v.x, v.z, 0);
        const y = v.h + await game.eval(([x, z]) => window.__game.ctx.world.heightAt(x, z), [v.x, v.z]);
        const rad = Math.PI / 180;
        await game.view({ x: v.x, z: v.z, y, yaw: v.yaw * rad, pitch: (v.pitch || 0) * rad });
        await game.settle();
        await game.step(1);
        await game.render();
        await shot(`${world}-${quality}-${name}`);
        const all = await game.stats();
        assert.deepEqual(await game.cmd('flora.check'), []);
        const c = await game.cmd('flora.count');
        assert.equal(c.dropped, 0, name);
        await game.step(60);
        const { ms } = await game.stats();
        await game.cmd('flora.show', false);
        await game.step(1);
        await game.render();
        const rest = await game.stats();
        await game.cmd('flora.show', true);
        const of = (kind, stage) => all[kind][stage] - rest[kind][stage];
        const calls = of('calls', 'main');
        const triangles = of('triangles', 'main');
        console.log(`${world} ${quality} ${name}: ${calls} calls, ${triangles} triangles, shadow ${of('calls', 'shadow')} / ${of('triangles', 'shadow')}, `
          + `${ms.flora.toFixed(2)} ms, scene ${all.gpuMB} MB; placed ${c.placed}, wild ${c.wild}, clumps ${c.canopy} + ${c.far}, meshes ${c.near} within ${c.nearRadius} m`);
        assert.ok(calls <= (quality === 'low' ? 30 : 45), `${name}: ${calls} calls`);
        if (quality === 'low') assert.ok(triangles <= 40000 && of('calls', 'shadow') === 0, `${name}: ${triangles} triangles`);
        else assert.ok(c.shadowTriangles <= 46000, `${name}: ${c.shadowTriangles} triangles in a cascade`);
      }
    });
  }
}
