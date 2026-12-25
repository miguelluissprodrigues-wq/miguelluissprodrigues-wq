/**
 * The budgets of a phone (docs/PHONE.md §1, DESIGN A.7) at six places of the real world, at noon and at night, at rest and
 * on a drive at 90 km/h, held upright and on its side, on every tier a phone uses. PHONEPERF_TIER=low|medium|high|ultra runs one tier, PHONEPERF_SHOTS=1 keeps
 * pictures (many: not for every run). After every measurement it prints the share of each limit that is used: the headroom of
 * whoever adds something. The table of docs/SYSTEMS.md, "Phone budgets", is this script's output.
 */
import assert from 'node:assert/strict';
import { PHONE_BUDGETS } from '../../src/core/config.js';
import { run } from './lib/browser.mjs';
import { PHONES, PLACES, memory, needData, pageInit, phonePixels, play, sum, transfers, visit } from '../lib/phoneperf.mjs';

await needData();
const tiers = (process.env.PHONEPERF_TIER || 'low,medium,high,ultra').split(',');
const HOURS = [13, 23.5];
const TRANSFER_MB = 14;
/**
 * DESIGN A.7. On Low calls and triangles are those of the whole frame; the other tiers have limits by stage, and drives are held to
 * their sums.
 */
const HIGH = { 'main calls': 450, 'shadow calls': 200, 'post calls': 25, 'main triangles': 2.2e6, 'shadow triangles': 350000 };
const LIMITS = {
  low: { calls: 150, triangles: 400000 }, medium: HIGH, high: HIGH, ultra: HIGH,
};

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
      if (!p || p.done) { out.ended = p ? 'done' : 'no order'; break; }
    }
    if (out.top < 20) {                            // what holds it?
      const s = g.cmd['freedrive.state']();
      out.held = { x: s.x, z: s.z, heading: s.heading, solid: g.ctx.systems.vehicles.solidAt(s.x, s.z), frozen: car.frozen, input: { ...car.input }, driver: String(car.driver?.id ?? car.driver), alive: car.alive,
        near: (g.ctx.systems.traffic?.carsNear(s.x, s.z, 12) || []).map((c) => [c.type, Math.round(c.x), Math.round(c.z), !!c.vehicle]) };
    }
  } finally {
    scheduler._slice = slice;                      // the book of hitches times them, too
    g.cmd['vehicles.follow'](car.id, []);          // let go, or it drives on from the next place
  }
  for (const k of ['top', 'slowest', 'step']) out[k] = Math.round(out[k] * 10) / 10;
  return out;
}, [x, z, seconds]);

const failures = [];
const check = (ok, text) => { if (!ok) failures.push(text); };
const most = {};                                   // tier → limit → { share, where }
/** Hold `used` against `limits`, print the shares and remember the largest. */
const hold = (quality, where, used, limits) => {
  const parts = Object.entries(used).map(([name, value]) => {
    const share = value / limits[name];
    check(share <= 1, `${quality} ${where}: ${name} ${Math.round(value * 10) / 10} of ${limits[name]}`);
    const top = (most[quality] ||= {});
    if (!(top[name]?.share >= share)) top[name] = { share, where };
    return `${name} ${Math.round(share * 100)} %`;
  });
  console.log(`${quality} ${where}: used ${parts.join(', ')}`);
};

for (const quality of tiers) {
  const budget = PHONE_BUDGETS[quality];
  const limits = { calls: 450 + 200 + 25, ...LIMITS[quality], gpuMB: budget.gpu, 'MB in all': budget.all };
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
        const { calls: c, triangles: t } = s;
        hold(quality, `${place.name} ${hour}`, {
          ...(quality === 'low' ? { calls: sum(c), triangles: sum(t) }
            : { 'main calls': c.main, 'shadow calls': c.shadow, 'post calls': c.post, 'main triangles': t.main, 'shadow triangles': t.shadow }),
          gpuMB: s.gpuMB,
        }, limits);
      }
      if (process.env.PHONEPERF_SHOTS) await shot(`${quality}-${place.name}-night`);
      await game.setTime(13);
      const moving = await drive(game, place.to, 25);
      const m = await memory(session);
      console.log(`${quality} ${place.name} drive: ${JSON.stringify(moving)}`);
      const gpuMB = Math.max(...seen.map((x) => x.gpuMB), moving ? moving.gpuMB : 0);
      const all = m.heap + m.buffers + m.wasm + gpuMB;
      console.log(`${quality} ${place.name} memory: ${JSON.stringify(m)}, heap + buffers + wasm + gpuMB at most ${Math.round(all)}`);
      hold(quality, `${place.name} in all`, { 'MB in all': all }, limits);
      check(moving, `${quality} ${place.name}: no way to drive`);
      if (moving) {
        // The figures of a car that stands are not those of a drive.
        check(moving.top >= 20, `${quality} ${place.name} drive: ${moving.top} km/h at most, ${JSON.stringify(moving.held)}`);
        // `triangles` of a drive are those of all stages but the shadow pass.
        hold(quality, `${place.name} drive`, {
          calls: moving.calls, ...(quality === 'low' ? { triangles: moving.triangles + moving.shadow } : { 'main triangles': moving.triangles, 'shadow triangles': moving.shadow }), gpuMB: moving.gpuMB,
        }, limits);
      }
    }
  });
  console.log(`${quality}: most used: ${Object.entries(most[quality]).map(([name, { share, where }]) => `${name} ${Math.round(share * 100)} % (${where})`).join(', ')}`);
}
assert.deepEqual(failures, [], 'over budget');
