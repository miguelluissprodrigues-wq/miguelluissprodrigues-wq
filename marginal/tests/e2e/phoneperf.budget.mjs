/**
 * The budgets of a phone (docs/PHONE.md §1, DESIGN A.7) at six places of the real world, at noon and at night, at rest and
 * on a drive at 90 km/h, held upright and on its side, on every tier a phone uses. PHONEPERF_TIER=low|medium|high|ultra runs one tier, PHONEPERF_SHOTS=1 keeps
 * pictures (many: not for every run). The table of docs/SYSTEMS.md, "Phone budgets", is this script's output.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';
import { PHONES, PLACES, memory, needData, pageInit, phonePixels, play, sum, transfers, visit } from '../lib/phoneperf.mjs';

await needData();
const tiers = (process.env.PHONEPERF_TIER || 'low,medium,high,ultra').split(',');
const HOURS = [13, 23.5];
const TOTAL_MB = { low: 550, medium: 850, high: 850, ultra: 850 };
const TRANSFER_MB = 14;

/** Drive towards a point for some seconds; draws now and then and keeps the largest numbers. */
const drive = (game, [x, z], seconds) => game.eval(async ([tx, tz, limit]) => {
  const g = window.__game;
  const { car } = g.ctx.systems.freedrive;
  const out = { seconds: 0, top: 0, calls: 0, triangles: 0, shadow: 0, gpuMB: 0, slowest: 0, label: '', over50: 0, step: 0 };
  if (!g.cmd['vehicles.driveTo'](car.id, tx, tz, { speed: 90 })) return null;
  // The scheduler's slices, timed: they are the long tasks of a drive.
  const { scheduler } = g.ctx;
  const slice = scheduler._slice;
  scheduler._slice = function timed(job) {
    const t = performance.now();
    slice.call(this, job);
    const ms = performance.now() - t;
    if (ms > 50) out.over50++;
    if (ms > out.slowest) { out.slowest = ms; out.label = job.label; }
  };
  try {
    for (let i = 0; out.seconds < limit; i++) {
      const t = performance.now();
      g.step(30);
      out.step = Math.max(out.step, (performance.now() - t) / 30);
      out.seconds += 0.5;
      await g.settle();
      out.top = Math.max(out.top, g.cmd['freedrive.state']().speed * 3.6);
      if (i % 4 === 3) {
        g.render();
        const s = g.stats();
        const all = (o) => Object.values(o).reduce((a, b) => a + b, 0);
        out.calls = Math.max(out.calls, all(s.calls));
        out.triangles = Math.max(out.triangles, all(s.triangles) - s.triangles.shadow);
        out.shadow = Math.max(out.shadow, s.triangles.shadow);
        out.gpuMB = Math.max(out.gpuMB, s.gpuMB);
      }
      const p = g.cmd['vehicles.progress'](car.id);
      if (!p || p.done) break;
    }
  } finally {
    delete scheduler._slice;
    g.cmd['vehicles.follow'](car.id, []);          // let go, or it drives on from the next place
  }
  for (const k of ['top', 'slowest', 'step']) out[k] = Math.round(out[k] * 10) / 10;
  return out;
}, [x, z, seconds]);

const failures = [];
const check = (ok, text) => { if (!ok) failures.push(text); };

for (const quality of tiers) {
  const init = `${pageInit()}`;
  await run({ task: 'phoneperf.budget', page: 'index', world: 'data', quality, viewport: PHONES.owner, touch: true, init, wait: true }, async (session) => {
    const { game, shot, page } = session;
    const ratio = await phonePixels(game);
    const loaded = transfers(page);                // a second visit, for its requests: the first had begun before we could listen
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__game && window.__game.ctx.game.phase === 'title');
    const files = await loaded();
    await phonePixels(game);
    const own = files.filter((f) => !f.library);
    const mb = (list, k) => Math.round(list.reduce((s, f) => s + f[k], 0) / 104857.6) / 10;
    console.log(`${quality}: ratio ${ratio.toFixed(2)}, before first play ${own.length} requests, ${mb(own, 'bytes')} MB, gzip ${mb(own, 'gzip')} MB; libraries gzip ${mb(files.filter((f) => f.library), 'gzip')} MB`);
    check(mb(own, 'gzip') <= TRANSFER_MB, `${quality}: transfer`);
    await play(session);
    /** The same scene on the other side of the phone; the hour is that of the last visit. */
    const turned = async (name) => {
      const { width, height } = page.viewportSize();
      const turn = async (w, h) => {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForFunction(() => { const { gfx, canvas } = window.__game.ctx; return gfx.width === canvas.clientWidth && gfx.width > 0 && (gfx.width > gfx.height) === (innerWidth > innerHeight); });
      };
      await turn(height, width);
      await game.step(5);
      await game.render();
      const s = await game.stats();
      if (process.env.PHONEPERF_SHOTS) await shot(`${quality}-${name}-wide`);
      await turn(width, height);
      await game.render();
      return s;
    };
    for (const place of PLACES) {
      const seen = await visit(game, place, HOURS);
      seen.push(await turned(place.name));
      for (const [i, s] of seen.entries()) {
        const hour = HOURS[i] || 'wide';
        console.log(`${quality} ${place.name} ${hour}: calls ${s.calls.main}+${s.calls.shadow}+${s.calls.post}, triangles ${s.triangles.main}+${s.triangles.shadow}, gpuMB ${s.gpuMB}, canvasMB ${s.canvasMB}, textures ${s.textures}, geometries ${s.geometries}, programs ${s.programs}, ms ${JSON.stringify(s.ms)}`);
        const where = `${quality} ${place.name} ${hour}`;
        if (quality === 'low') {
          check(sum(s.calls) <= 150, `${where}: ${sum(s.calls)} calls`);
          check(sum(s.triangles) <= 400000, `${where}: ${sum(s.triangles)} triangles`);
          check(s.gpuMB <= 160, `${where}: ${s.gpuMB} MB`);
        } else if (quality !== 'ultra') {              // which has no budget of its own but the memory
          check(s.calls.main <= 450 && s.calls.shadow <= 200 && s.calls.post <= 25, `${where}: calls ${JSON.stringify(s.calls)}`);
          check(s.triangles.main <= 2.2e6 && s.triangles.shadow <= 350000, `${where}: triangles ${JSON.stringify(s.triangles)}`);
          check(s.gpuMB <= 450, `${where}: ${s.gpuMB} MB`);
        }
      }
      if (process.env.PHONEPERF_SHOTS) await shot(`${quality}-${place.name}-night`);
      await game.setTime(13);
      const moving = await drive(game, place.to, 25);
      const m = await memory(session);
      console.log(`${quality} ${place.name} drive: ${JSON.stringify(moving)}`);
      const total = Math.round(m.heap + m.buffers + seen[0].gpuMB);
      console.log(`${quality} ${place.name} memory: ${JSON.stringify(m)}, heap + buffers + wasm + gpuMB at most ${Math.round(total + m.wasm)}`);
      check(total + m.wasm <= TOTAL_MB[quality], `${quality} ${place.name}: ${total + m.wasm} MB in all`);
      if (moving && quality === 'low') check(moving.calls <= 150 && moving.triangles <= 400000 && moving.gpuMB <= 160, `${quality} ${place.name} drive: ${JSON.stringify(moving)}`);
      if (moving && (quality === 'medium' || quality === 'high')) check(moving.triangles <= 2.2e6 && moving.shadow <= 350000 && moving.gpuMB <= 450, `${quality} ${place.name} drive: ${JSON.stringify(moving)}`);
    }
  });
}
assert.deepEqual(failures, [], 'over budget');
