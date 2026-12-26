/**
 * Today nothing is different: the six places of `phoneperf.budget`, at noon and at night, without the system `era` and with it: the same draw calls, the same triangles, the
 * same pictures. ERA_TIER=low|high runs one tier. Pictures: tests/out/era/.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MANIFEST } from '../../src/systems.manifest.js';
import { decodePng } from '../../src/world/data/png.js';
import { PLACES, needData, play } from '../lib/phoneperf.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';

await needData();
const without = MANIFEST.filter((id) => id !== 'era');
const visit = async (tier, ids, label) => {
  const out = []; const files = { 'src/systems.manifest.js': `export const MANIFEST = ${JSON.stringify(ids)};` };
  await runPhone(PHONES.iphone.wide, { task: 'era.today', page: 'index', world: 'data', quality: tier, files, params: { seed: '7' } }, async (s) => {
    const { game, shot } = s; await play(s);
    await game.eval(() => { const { systems } = window.__game.ctx; systems.traffic.density(0); systems.peds.density(0); });
    for (const p of PLACES) {
      await game.teleport(p.x, p.z, p.heading); await game.step(10); await game.cmd('traffic.clear', p.x, p.z, 2000).catch(() => {});
      for (const h of [13, 23.5]) {
        await game.setTime(h); await game.step(30); await game.settle(); await game.step(10); await game.render();
        const { calls, triangles } = await game.stats(); out.push({ where: `${p.name} ${h}`, calls, triangles, file: await shot(`${tier}-${p.name}-${h}-${label}`) });
      }
    }
  });
  return out;
};

for (const tier of (process.env.ERA_TIER || 'low,high').split(',')) {
  const a = await visit(tier, without, 'without'); const b = await visit(tier, ['era', ...without], 'with');
  const bad = [];
  for (let i = 0; i < a.length; i++) {
    const [p, q] = await Promise.all([a[i], b[i]].map((o) => decodePng(readFileSync(o.file)))); let d = 0; for (let k = 0; k < p.data.length; k++) d += Math.abs(p.data[k] - q.data[k]); d /= p.data.length;
    const all = (o) => Object.values(o).reduce((x, y) => x + y, 0); const [calls, more] = [all(a[i].calls), all(b[i].calls)]; const [tris, other] = [all(a[i].triangles), all(b[i].triangles)];
    console.log(tier, a[i].where, `calls ${calls} ${more}, triangles ${tris} ${other}, picture ${d.toFixed(3)}`);
    if (Math.abs(calls - more) > 2 || Math.abs(tris - other) > 0.01 * tris || d > 0.6) bad.push(a[i].where);
  }
  assert.deepEqual(bad, [], tier);
}
console.log('era.today: ok');
