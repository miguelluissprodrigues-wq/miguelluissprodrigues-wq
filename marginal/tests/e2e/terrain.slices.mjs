/**
 * How long the steps of the ground's streaming jobs take on a drive along the Marginal through Estoril and Cascais, High: every
 * slice of the scheduler with a label of this system is timed. A shared machine interrupts any slice now and then: between them a
 * loop of fixed length, 1 ms when left alone, is timed too, and the slices are judged against it.
 *
 * What the steps cost by themselves is measured apart from that: the same work of the densest tiles of the old town is done several
 * times and each step takes its best time, so that no load of the machine hides or fakes a breach of the 2 ms. TERRAIN_BASE=<folder> runs another copy of the project, for comparison.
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
    assert.ok(r.all.over2 < 0.05 + r.loop.over2, `${100 * r.all.over2} % of the slices over 2 ms, ${100 * r.loop.over2} % of the loops of 1 ms`);

    const alone = await game.eval(async () => {
      const { ctx } = window.__game;
      const { world, stream } = ctx;
      const [{ MapStore, Painter }, { ID_SIZE, MARGIN0, MARGIN1, familyTable, fillIds }, { Facts, patternPlaces }, { highest, patchVertices }, { KIND, Pavements, decalPiece, placeDecals }] = await Promise.all([
        import('/src/world/terrain/painter.js'), import('/src/world/terrain/maps.js'), import('/src/world/terrain/facts.js'), import('/src/world/terrain/grid.js'), import('/src/world/terrain/decals.js')]);
      const gl = ctx.renderer.getContext();
      const painter = new Painter(ctx, { wear: true });
      painter.each = true;                          // the same steps every time
      const table = familyTable(world);
      const places = patternPlaces(world);
      const facts = new Facts(ID_SIZE);
      facts.each = true;
      const bytes = new Uint8Array(4 * ID_SIZE * ID_SIZE);
      const texels = new Uint16Array(ID_SIZE * ID_SIZE);
      const half = world.tileSize / 2;
      const out = {};
      /** Times of the steps of a job, the best of several runs each. `true` from a step: it is one of those that go on for a millisecond. */
      const best = async (name, make) => {
        let least = null;
        for (let k = 0; k < 9; k++) {
          gl.finish();
          await new Promise((ok) => { setTimeout(ok, 0); });
          const job = make();
          const steps = [];
          for (;;) {
            const t = performance.now();
            const { done, value } = job.next();
            steps.push(performance.now() - t + (value === true ? 1 : 0));
            if (done) break;
          }
          if (least && least.length !== steps.length) throw new Error(`${name}: ${steps.length} steps, then ${least.length}`);
          least = least ? least.map((v, i) => Math.min(v, steps[i])) : steps;
        }
        const longest = Math.max(...least);
        const old = out[name];
        out[name] = { steps: (old ? old.steps : 0) + least.length, longest: Math.max(old ? old.longest : 0, +longest.toFixed(2)) };
      };
      const stores = [[1024, half, MARGIN0], [512, half, MARGIN0], [256, 2 * half, MARGIN1]].map(([size, span, margin]) => [new MapStore(ctx, 'test' + size, size, 1), span, margin]);
      for (const [x, z] of [[-250, 250], [100, 0]]) {
        await window.__game.teleport(x, z, 0);
        const at = world.tileAt(x, z);
        const tile = [...stream.active.values()].find((t) => t.ix === at.ix && t.iz === at.iz);
        for (const [store, span, margin] of stores) {
          for (let q = 0; q < (span === half ? 4 : 1); q++) {
            await best('map' + store.size, () => painter.paint(tile, tile.x0 + (q & 1) * half, tile.z0 + (q >> 1) * half, span, margin, store, 0));
          }
        }
        await best('ids', () => fillIds(world, tile, tile.x0, tile.z0, 2 * half, table, bytes, facts, places, texels));
        for (let q = 0; q < 4; q++) {
          const [x0, z0] = [tile.x0 + (q & 1) * half, tile.z0 + (q >> 1) * half];
          await best('ids', () => fillIds(world, tile, x0, z0, half, table, bytes, facts, places, texels));
          await best('patch', function* patch() { highest(world, x0, z0, half); patchVertices(world, x0, z0, half, world.gridStep, 6); });
          let list;
          await best('decals.place', function* place() { list = yield* placeDecals(world, tile, q, x0, z0, half, 1, new Pavements(world, tile, x0, z0, half)); });
          await best('decals.piece', () => decalPiece(world, list, Object.values(KIND), new Pavements(world, tile, x0, z0, half)));
        }
      }
      for (const [store] of stores) store.dispose();
      painter.dispose();
      return out;
    });
    for (const [k, v] of Object.entries(alone)) console.log('alone', k, JSON.stringify(v));
    // Maps and decals gather steps until a millisecond has gone and then take one more; the ids say so themselves, the other jobs yield after every step.
    for (const [k, { longest }] of Object.entries(alone)) {
      const slice = /^(map|decals)/.test(k) ? 1 + longest : longest;
      assert.ok(slice <= 2, `${k}: a slice can take ${slice.toFixed(2)} ms`);
    }
  });
}
