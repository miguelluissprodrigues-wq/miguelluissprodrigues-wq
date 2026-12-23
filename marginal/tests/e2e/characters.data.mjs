/** People in the real world: a street line-up and a walking crowd at the station forecourt. Skipped without `data/`. */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
await run({ task: 'characters.data', sys: 'physics,debugworld,characters', world: 'data', at: 'spawn.default', time: 18, quality: 'high', viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
  await game.settle();
  const s = await game.eval(() => { const { ctx } = window.__game; const p = ctx.game.start; return { x: p.x, z: p.z, heading: p.heading, y: ctx.systems.physics.groundAt(p.x, p.z) }; });
  const fx = Math.sin(s.heading); const fz = -Math.cos(s.heading);
  await game.cmd('characters.lineup', { who: 'promenade', n: 9, x: s.x + fx * 5, z: s.z + fz * 5, heading: s.heading + Math.PI, gap: 0.85 });
  await game.cmd('characters.crowd', { n: 60, who: 'street', x: s.x, z: s.z, radii: [12, 25, 60] });
  await game.view({ x: s.x, y: s.y + 1.7, z: s.z, yaw: s.heading, pitch: -0.08 });
  await game.settle(); await game.step(30); await game.render(); await shot('real-spawn');
  const c = await game.cmd('characters.count'); console.log(JSON.stringify(c), JSON.stringify((await game.stats()).calls));
  assert.equal(c.total, 69); assert.ok(c.near > 5);
});
