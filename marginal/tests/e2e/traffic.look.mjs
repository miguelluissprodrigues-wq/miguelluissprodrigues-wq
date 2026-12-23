/**
 * Traffic on the real map: pictures of places and hours to judge by eye, with the cars in view, draw calls and memory.
 * `TRAFFIC_VIEW=name[,name]` takes only some, `TRAFFIC_TIER` another tier. Skipped without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const SYS = 'physics,environment,post,terrain,ocean,buildings,flora,streets,vehicles,characters,traffic';
/** Name, place, hour, least number of vehicles in view; `back`: metres behind the lane's point, `up`: height of the eye. */
const VIEWS = [
  ['marginal-1830', 1750, -345, 18.5, 5], ['station-1830', 134, -57, 18.5, 4], ['signals-estoril', 1505, -486, 18, 4],
  ['roundabout', -1990, -2700, 17.6, 4], ['oldtown-11', -49, 215, 11, 1], ['suburb-19', -2700, -900, 19, 2],
  ['a5-0830', 1683, -2812, 8.5, 3], ['marginal-2130', 1750, -345, 21.5, 2],
];
const only = process.env.TRAFFIC_VIEW?.split(',');
const tier = process.env.TRAFFIC_TIER || 'high';
await run({ task: 'traffic.look', sys: SYS, world: 'data', at: '1750,-345', time: 18.5, quality: tier, viewport: { width: 1280, height: 720 } }, async ({ game, shot }) => {
  for (const [name, x, z, hour, least] of VIEWS) {
    if (only && !only.includes(name)) continue;
    await game.setTime(hour); await game.teleport(x, z, 0); await game.settle(); await game.step(600);
    // Eye behind a point of the busiest street here, looking the way the traffic goes, where most vehicles are in sight.
    const best = await game.eval(({ x, z }) => {
      const { ctx } = window.__game; const { roads } = ctx.world; const { edges } = roads;
      const w = (i) => ctx.world.classes.roadClass[edges.cls[i]].traffic * 100 + Math.min(60, edges.length[i]);
      const some = [...roads.edgesNear(x, z, 60)].filter((i) => ctx.systems.traffic._net.usable[i]).sort((a, b) => w(b) - w(a)).slice(0, 4);
      const all = []; const G = ctx.systems.physics.GROUPS;
      for (const e of some) for (let s = 8; s < edges.length[e]; s += 20) for (const dir of [0, 1]) for (const up of [2.3, 5.5]) {
        const p = roads.pointAlong(e, s); const h = p[2] + (dir ? Math.PI : 0); const o = 1.6;
        const px = p[0] + Math.cos(h) * o; const pz = p[1] + Math.sin(h) * o; if (Math.hypot(px - x, pz - z) > 130) continue;
        const v = { x: px, y: roads.heightAlong(e, s) + up, z: pz, yaw: h, pitch: up > 3 ? -0.09 : -0.03 };
        if (ctx.systems.physics.raycast({ x: v.x, y: v.y, z: v.z }, { x: Math.sin(h), y: 0, z: -Math.cos(h) }, 12, G.TERRAIN | G.STATIC)) continue;
        all.push(v);
      }
      return all;
    }, { x, z });
    let top = null; const score = best.map(() => 0);
    for (let round = 0; round < 4; round++) { await game.step(240); for (const [i, v] of best.entries()) { await game.view(v); const c = await game.eval((v) => { const { ctx, cmd } = window.__game; ctx.camera.position.set(v.x, v.y, v.z); ctx.camera.rotation.set(v.pitch, -v.yaw, 0, 'YXZ'); ctx.camera.updateMatrixWorld(true); return cmd['traffic.visible'](120); }, v); score[i] += c.moving * 2 + c.parked * 0.5 + c.within25; } }
    for (const [i, v] of best.entries()) if (!top || score[i] > top.k) top = { k: score[i], v };
    assert.ok(top, 'a street to look at');
    await game.view(top.v); await game.settle(); let sum = 0; let empty = 0;
    for (let i = 0; i < 12; i++) { await game.step(150); const c = await game.cmd('traffic.visible'); sum += c.moving; if (!c.moving) empty++; }
    await game.render(); await shot((tier === 'high' ? '' : tier + '-') + name);
    const seen = await game.cmd('traffic.visible'); const s = await game.stats(); const t = await game.cmd('traffic.stats');
    console.log(name, 'moving in view, mean over 30 s', (sum / 12).toFixed(1), 'empty', empty, 'of 12; now', JSON.stringify(seen), 'cars', t.cars, 'real', t.real, 'parked', t.parked, 'calls', JSON.stringify(s.calls), 'tri', JSON.stringify(s.triangles), 'gpuMB', s.gpuMB.toFixed(1), 'ms', s.ms.traffic.toFixed(2), 'tick', t.tickMs.toFixed(2), 'frame', t.frameMs.toFixed(2));
    assert.ok(seen.moving + seen.parked >= least, `${name}: only ${JSON.stringify(seen)}`);
  }
});
