/**
 * The knobs of the picture on the real game (docs/systems/core.md, "Pace"): every step of the ladder of High, of Medium and of Low is
 * taken in play, in four parts, and given back; what they save in calls and triangles is printed (traffic drives on meanwhile, so
 * small numbers are noise). After the way back the counts are those of the start. PHONEPERF_TIER=high runs one tier, PHONEPERF_EACH=1 step by step. Pictures: tests/out/phoneperf/knobs-*.png.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';
import { PHONES, PLACES, pageInit, phonePixels, play, sum, visit } from '../lib/phoneperf.mjs';

const world = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => 'data', () => 'fixture');
for (const quality of (process.env.PHONEPERF_TIER || 'high,medium,low').split(',')) {
  await run({ task: 'phoneperf.knobs', page: 'index', world, quality, viewport: PHONES.wide, touch: true, init: pageInit(), wait: true }, async (session) => {
    const { game, shot } = session;
    await phonePixels(game);
    await play(session);
    if (world === 'data') await visit(game, PLACES.find((p) => p.name === (process.env.PHONEPERF_PLACE || 'marginal')), [16]);
    await game.step(120);
    /** Counts over eight frames: the far shadows are drawn every fourth. */
    const count = async () => {
      let most = null;
      for (let i = 0; i < 8; i++) {
        await game.step(1);
        await game.render();
        const s = await game.stats();
        const now = { calls: sum(s.calls), main: s.triangles.main, shadow: s.triangles.shadow, aux: s.triangles.aux, gpuMB: s.gpuMB };
        most = most ? Object.fromEntries(Object.entries(now).map(([k, v]) => [k, Math.max(v, most[k])])) : now;
      }
      return most;
    };
    const steps = await game.eval(async () => { await new Promise((r) => { setTimeout(r, 500); }); const { gfx } = window.__game.ctx; gfx.knobs.apply({ again: true }); return gfx.knobs.steps().map((s) => s.id); });
    console.log(`${quality}: ${steps.length} steps: ${steps.join(' ')}`);
    const wanted = { high: 24, medium: 14, low: 3 }[quality];
    if (world === 'data') assert.ok(steps.length >= wanted, `${quality} has ${steps.length} of ${wanted} steps`);
    const shed = (n) => game.eval(([ids, k]) => {
      const { gfx } = window.__game.ctx;
      const levels = new Map();
      for (const id of ids.slice(0, k)) { const [knob, level] = id.split(':'); levels.set(knob, Math.max(levels.get(knob) || 0, Number(level))); }
      gfx.knobs.shed(levels);
    }, [steps, n]);
    const settle = async () => { await game.settle(); await game.step(20); await game.settle(); };
    const first = await count();
    await shot(`knobs-${quality}-full`);
    let before = first;
    console.log(`${quality} full: ${JSON.stringify(first)}`);
    const parts = process.env.PHONEPERF_EACH ? steps.length : 4;
    for (let i = 1, n = 0; i <= parts; i++) {
      const from = n;
      n = Math.ceil((steps.length * i) / parts);
      await shed(n);
      await settle();
      const now = await count();
      const d = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, Math.round((v - before[k]) * 10) / 10]));
      console.log(`${quality} ${steps.slice(from, n).join(' ')}: ${JSON.stringify(d)}`);
      before = now;
      if (i === Math.floor(parts / 2)) await shot(`knobs-${quality}-some`);
    }
    await shot(`knobs-${quality}-none`);
    if (world === 'data') assert.ok(before.main + before.shadow + before.aux < (first.main + first.shadow + first.aux) * { high: 0.8, medium: 0.92, low: 1.02 }[quality], 'all of them together draw less; on Medium most of it is reads, on Low vehicles that drive about');
    // All the way back, and the values are those of the tier.
    await shed(0);
    await settle();
    await game.step(300);
    await settle();
    const last = await count();
    console.log(`${quality} back: ${JSON.stringify(last)}`);
    for (const k of ['calls', 'main']) assert.ok(Math.abs(last[k] - first[k]) < first[k] * 0.15, `${k}: ${first[k]} at first, ${last[k]} after the way back`);
    const own = await game.eval(async () => {
      const { ctx } = window.__game;
      const { shadow } = ctx.gfx.lights.sun;
      return { splits: shadow.splits.length, soft: shadow.radius, size: shadow.mapSize.x, passes: ctx.debug.cmd['post.info']?.().passes };
    });
    if (quality === 'high') assert.deepEqual(own, { splits: 3, soft: 3, size: 1024, passes: { ao: true, bloom: true, grade: true, smaa: true } });
    // By hand, over what the keeper says.
    if (quality !== 'low') {
      const hand = await game.eval(() => {
        const { gfx, debug } = window.__game.ctx;
        const ao = () => debug.cmd['post.info']().passes.ao;
        const out = [ao()];
        gfx.knobs.setHand('post.ao', 1); out.push(ao());
        gfx.knobs.setHand('post.ao', 0); gfx.knobs.shed(new Map([['post.ao', 1]])); out.push(ao());
        gfx.knobs.setHand('post.ao', null); out.push(ao());                   // back to the keeper, who has given up nothing
        return out;
      });
      assert.deepEqual(hand, [true, false, true, true]);
    }
  });
}
