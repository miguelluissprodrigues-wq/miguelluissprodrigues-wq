/**
 * The people of the town on the real map: eight pictures of places and hours to judge by eye, with counts.
 * `PEDS_VIEW=name[,name]` takes only some. Skipped without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const SYS = 'physics,environment,post,terrain,ocean,buildings,flora,vehicles,characters,streets,player,traffic,peds';
/** Name, place, hour, and what to look at: a kind of spot or a state; `back`, `up`: camera distance and height. */
const VIEWS = [
  ['oldtown-21', -49, 215, 21, { spot: 'chat', back: 9, up: 1.9 }], ['terrace-20', -36, 330, 20, { spot: 'table', back: 6, up: 1.9 }],
  ['station-0830', 134, -57, 8.5, { back: 14, up: 2.4 }], ['beach-14', 1790, -300, 14, { spot: 'towel', back: 9, up: 2.6 }],
  ['bay-20', 100, 200, 20, { back: 12, up: 2.2 }], ['gardens-17', 1911, -475, 17, { spot: 'bench', back: 5, up: 1.7 }],
  ['conceicao-14', 306, -18, 14, { spot: 'towel', back: 24, up: 7 }], ['suburb-18', -2700, -900, 18, { back: 12, up: 2.4 }],
];
const only = process.env.PEDS_VIEW?.split(',');
/**
 * A teleport that ends. In a test no frames run meanwhile, and `physics.ensureAround` waits for a frame to look at quadrants that are at LOD0 already and come into the reach
 * of colliders only with the jump (reported to physics): so give it its frames.
 */
const jump = (game, x, z) => game.eval(async ({ x, z }) => { const { ctx, teleport } = window.__game; let done = false; const p = teleport(x, z, 0).finally(() => { done = true; }); while (!done) { ctx.systems.physics.frame(0); await new Promise((r) => { setTimeout(r, 4); }); } await p; }, { x, z });

await run({ task: 'peds.look', sys: SYS, world: 'data', at: '-49,215', time: 21, quality: process.env.PEDS_TIER || 'high', viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
  for (const [name, x, z, hour, o] of VIEWS) {
    if (only && !only.includes(name)) continue;
    await game.setTime(hour); await jump(game, x, z); await game.settle();
    // People come with the places to stay, which are found after the first look around.
    await game.eval(() => window.__game.cmd['peds.fill']()); await game.step(240);
    const s = await game.cmd('peds.stats');
    const cam = await game.eval(({ x, z, o }) => {
      const { ctx } = window.__game; const all = ctx.systems.peds.list; const { heightAt } = ctx.world;
      const near = (p) => all.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < 14).length;
      const some = all.filter((p) => (o.spot ? p.spot?.kind === o.spot && p.state === 'stay' : p.state === 'walk') && Math.hypot(p.x - x, p.z - z) < 110);
      some.sort((a, b) => near(b) - near(a)); const p = some[0] || all[0]; if (!p) return null;
      let best = null;                                   // the side with the freest view
      for (let k = 0; k < 16; k++) {
        const a = p.h + Math.PI + 0.5 + k * Math.PI / 8; const cx = p.x - Math.sin(a) * o.back; const cz = p.z + Math.cos(a) * o.back; const y = Math.max(heightAt(cx, cz), p.y) + o.up;
        const d = { x: p.x - cx, y: p.y + 1 - y, z: p.z - cz }; const l = Math.hypot(d.x, d.y, d.z); const G = ctx.systems.physics.GROUPS;
        if (ctx.systems.physics.raycast({ x: cx, y, z: cz }, d, l - 0.5, G.TERRAIN | G.STATIC)) continue;
        const seen = all.filter((q) => { const dx = q.x - cx; const dz = q.z - cz; const f = dx * Math.sin(a) - dz * Math.cos(a); const s = dx * Math.cos(a) + dz * Math.sin(a); return f > 2 && f < 45 && Math.abs(s) < f * 0.8; }).length;
        if (!best || seen > best.seen) best = { seen, x: cx, y, z: cz, yaw: a, pitch: Math.asin(d.y / l) };
      }
      return best;
    }, { x, z, o });
    console.log(name, JSON.stringify(s)); assert.ok(cam, 'somebody to look at');
    await game.view(cam); await game.settle(); await game.step(20); await game.render(); await shot(name);
    const c = await game.stats(); console.log(name, 'calls', JSON.stringify(c.calls), 'tri', JSON.stringify(c.triangles), 'gpuMB', c.gpuMB.toFixed(1), 'ms', c.ms.peds, JSON.stringify(await game.cmd('characters.count')));
  }
});
