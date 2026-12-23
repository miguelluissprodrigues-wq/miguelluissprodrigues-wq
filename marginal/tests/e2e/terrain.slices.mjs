/**
 * How long the steps of the ground's streaming jobs take on a drive along the Marginal through Estoril and Cascais, High: every
 * slice of the scheduler with a label of this system is timed. A shared machine interrupts any slice now and then: between them a
 * loop of fixed length, 1 ms when left alone, is timed too, and the slices are judged against it. TERRAIN_BASE=<folder> runs another copy of the project, for comparison.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';

const base = process.env.TERRAIN_BASE;
const { run } = await import(base ? join(base, 'tests/e2e/lib/browser.mjs') : './lib/browser.mjs');

if (!existsSync(join(ROOT, 'data/manifest.json'))) {
  console.log('SKIPPED: data/manifest.json does not exist');
} else {
  await run({ task: 'terrain.slices', sys: 'terrain', quality: 'high', world: 'data', at: '2600,-190' }, async ({ game }) => {
    const r = await game.eval(async () => {
      const { ctx } = window.__game;
      const { scheduler, stream } = ctx;
      const at = [[2600, -190], [2300, -240], [2000, -330], [1700, -400], [1400, -480], [1100, -400], [800, -330], [500, -180], [250, -60], [80, 120], [20, 300], [-50, 500], [-150, 800]];
      const out = {};
      let jobs = 0;
      const spin = (n) => { let x = 1; for (let i = 0; i < n; i++) x = (x * 1103515245 + 12345) % 2147483648; return x; };
      const time = (n) => { const t = performance.now(); spin(n); return performance.now() - t; };
      let n1 = 20000;
      for (let k = 0; k < 30; k++) time(n1);
      const best = Math.min(...Array.from({ length: 60 }, () => time(200000)));
      n1 = Math.round(200000 / best);
      const idle = [];
      const gl = ctx.renderer.getContext();
      for (let i = 1; i < at.length; i++) {
        for (let k = 1; k <= 4; k++) {
          stream.setFocus(at[i - 1][0] + ((at[i][0] - at[i - 1][0]) * k) / 4, at[i - 1][1] + ((at[i][1] - at[i - 1][1]) * k) / 4);
          stream.update();
          for (let n = 0; n < 30; n++) await new Promise((ok) => { setTimeout(ok, 0); });
          stream.update();
          while (scheduler._queue.length) {
            const job = scheduler._queue[0];
            const t = performance.now();
            scheduler._slice(job);
            const ms = performance.now() - t;
            if (job.label.startsWith('terrain')) (out[job.label] ??= []).push(ms);
            jobs++;
            if (jobs % 4 === 0) idle.push(time(n1));
            if (jobs % 50 === 0) gl.finish();       // the software GPU works off its queue between slices, not in them
          }
        }
      }
      const all = Object.values(out).flat();
      const sum = (list) => {
        const s = [...list].sort((a, b) => a - b);
        const q = (p) => +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2);
        return { slices: s.length, total: Math.round(s.reduce((a, b) => a + b, 0)), p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(1), over2: +(s.filter((v) => v > 2).length / s.length).toFixed(4), over4: +(s.filter((v) => v > 4).length / s.length).toFixed(4) };
      };
      return { loop: sum(idle), all: sum(all), ...Object.fromEntries(Object.entries(out).map(([k, v]) => [k, sum(v)])), paint: window.__game.cmd['terrain.count']().paint };
    });
    for (const [k, v] of Object.entries(r)) console.log(k, JSON.stringify(v));
    if (base) return;
    assert.ok(r.all.slices > 1000, 'the drive streams');
    assert.ok(r.all.p50 <= 2 * Math.max(1, r.loop.p50), `half of the slices take ${r.all.p50} ms`);
    assert.ok(r.all.over4 < 0.05 + r.loop.over4, `${100 * r.all.over4} % of the slices over 4 ms, ${100 * r.loop.over4} % of the loops of 1 ms`);
  });
}
