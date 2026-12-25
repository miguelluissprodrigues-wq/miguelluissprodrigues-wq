/**
 * What people cost on phones: Low on a common phone, Medium and High on the reference phone, at the busiest places of the real map, with and without them; and that the
 * knob of the pace keeper takes some away and gives them back. A tap-free system. Skipped without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { PHONES, runPhone } from './lib/phone.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const SYS = 'physics,environment,post,terrain,ocean,buildings,flora,vehicles,characters,streets,player,traffic,peds';
const PLACES = [['station', 134, -57, 8.5], ['oldtown', -49, 215, 21], ['beach', 1790, -300, 14]];
const LIMIT = { low: [12, 25000], medium: [40, 130000], high: [60, 220000] };                    // calls and triangles, shadow included
/** A teleport that ends: see `peds.look.mjs`. */
const jump = (game, x, z) => game.eval(async ({ x, z }) => { const { ctx, teleport } = window.__game; let done = false; const p = teleport(x, z, 0).finally(() => { done = true; }); while (!done) { ctx.systems.physics.frame(0); await new Promise((r) => { setTimeout(r, 4); }); } await p; }, { x, z });
const sum = (o) => o.main + o.shadow + o.post;
for (const [phone, quality, places] of [[PHONES.iphone.tall, 'low', PLACES], [PHONES.pro.wide, 'medium', PLACES.slice(1, 2)], [PHONES.pro.wide, 'high', PLACES.slice(1, 2)]]) {
  await runPhone(phone, { task: 'peds.phone', sys: SYS, world: 'data', at: '134,-57', time: 8.5, quality }, async ({ game, shot }) => {
    // The rows of a phone, which tests do not take by themselves.
    await game.eval(() => { const { config, gfx } = window.__game.ctx; config.phone = true; gfx.knobs.setHand('peds.people', 1); gfx.knobs.setHand('peds.people', null); });
    for (const [name, x, z, hour] of places) {
      await game.setTime(hour); await jump(game, x, z); await game.settle(); await game.cmd('peds.fill'); await game.step(300); await game.render(); await game.step(2); await game.render();
      const s = await game.cmd('peds.stats'); 
      /** The dearest of eight pictures: shadow cascades and mirror images are not drawn in every one. */
      const dearest = async () => { let m = null; for (let i = 0; i < 8; i++) { await game.render(); const q = await game.stats(); if (!m || sum(q.triangles) > sum(m.triangles)) m = q; } return m; };
      const a = await dearest();
      // The same frame without them (and without the player's own figure).
      const show = (on) => game.eval((v) => { const { characters, peds } = window.__game.ctx.systems; characters.root.visible = v; peds.root.visible = v; }, on);
      await show(false); const b = await dearest(); await show(true); await game.render(); await shot(`${phone.name}-${quality}-${name}`);
      const ms = await game.eval(async () => { const g = window.__game; const { peds } = g.ctx.systems; const f = peds.fixedUpdate; const t = []; peds.fixedUpdate = (h) => { const q = performance.now(); f.call(peds, h); t.push(performance.now() - q); }; await g.step(300); peds.fixedUpdate = f; t.sort((p, q) => p - q); return [t[150], t[285], t[299]]; });
      if (name === 'oldtown') {
        await game.eval(() => window.__game.ctx.gfx.knobs.setHand('peds.people', 2)); await game.step(2400); const less = await game.cmd('peds.stats'); await game.eval(() => window.__game.ctx.gfx.knobs.setHand('peds.people', null)); await game.step(600); const again = await game.cmd('peds.stats');
        console.log('knob:', s.total, '→', less.total, '→', again.total); assert.ok(less.total < s.total && again.total > less.total, 'the knob');
      }
      const calls = sum(a.calls) - sum(b.calls); const triangles = sum(a.triangles) - sum(b.triangles);
      console.log(phone.name, quality, name, 'people', s.count, JSON.stringify(s.states), `${calls} calls, ${triangles} triangles; all: ${sum(a.calls)} calls, ${sum(a.triangles)} triangles, ${a.gpuMB.toFixed(0)} MB; ms a step median ${ms[0].toFixed(2)}, 95 % ${ms[1].toFixed(2)}, worst ${ms[2].toFixed(2)}`);
      assert.ok(s.count > 5, 'an empty town'); assert.ok(calls <= LIMIT[quality][0], `${calls} calls`); assert.ok(triangles <= LIMIT[quality][1], `${triangles} triangles`);
    }
  });
}
