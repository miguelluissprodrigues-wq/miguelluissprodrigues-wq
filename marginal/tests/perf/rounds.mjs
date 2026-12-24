/**
 * K4 of the performance round: does anything grow? The lap of `session.mjs` again and again, in real time on a slowed processor; at the end of
 * every leg he stops at the same place, the queue runs empty, the garbage is collected and everything that can be counted is written down.
 *
 *   node tests/perf/rounds.mjs [--throttle 4] [--minutes 20] [--speed 70] [--quality high] [--pace] [--out file.json]
 *
 * It takes the driver of `lib.mjs`, which keeps his distance and starts again when he is jammed. `growth.mjs` drives with the traffic's own driver and
 * lost its car in most legs, so that the first and the second pass of a place were seldom the same place.
 */
import { writeFile } from 'node:fs/promises';
import { open, round } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes('--' + n);
const value = (n, d) => (flag(n) ? args[args.indexOf('--' + n) + 1] : d);
const throttle = Number(value('throttle', 4));
const minutes = Number(value('minutes', 20));
const out = value('out', null);
const PLACES = [['estoril', 1911, -475], ['saojoao', 2560, -185], ['station', 139, -45]];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const s = await open({ throttle, quality: value('quality'), pace: flag('pace') });
const visits = [];
const trail = [];
const errors = [];
const T0 = Date.now();
const count = () => s.eval(() => {
  const { ctx } = window.__game; const S = ctx.systems; const st = ctx.gfx.stats(); const w = S.physics.world;
  let objects = 0; ctx.scene.traverse(() => { objects++; });
  return {
    gpuMB: st.gpuMB, geometries: ctx.renderer.info.memory.geometries, textures: ctx.renderer.info.memory.textures, programs: ctx.renderer.info.programs.length, objects,
    dom: document.getElementsByTagName('*').length, bodies: w.bodies.len(), colliders: w.colliders.len(), vehicles: S.vehicles.list.length, tiles: ctx.stream.active.size,
    queue: ctx.scheduler.pending, sounds: S.audio.stats().megabytes, notes: S.radio.stats().megabytes, played: S.radio.stats().played, audioNodes: S.audio.stats().nodes, radioNodes: S.radio.stats().nodes, tier: ctx.config.quality,
  };
});
async function visit(place, pass) {
  await s.eval(() => { window.__perf.begin('rest', {}); window.__game.cmd['vehicles.brake']?.(); });
  await s.eval(([x, z]) => window.__game.teleport(x, z), [place[1], place[2]]);           // to the metre the same place; the tiles are there
  await s.throttle(1);
  const drained = await s.eval(async () => {
    const t0 = performance.now(); const { scheduler } = window.__game.ctx;
    while (scheduler.pending && performance.now() - t0 < 60000) await new Promise((r) => { setTimeout(r, 100); });
    await new Promise((r) => { setTimeout(r, 5000); });
    return scheduler.pending;
  });
  for (let i = 0; i < 3; i++) await s.cdp.send('HeapProfiler.collectGarbage');
  const h = await s.cdp.send('Runtime.getHeapUsage'); const m = await s.metrics();
  const v = { at: round((Date.now() - T0) / 60000, 2), place: place[0], pass, live: round(h.usedSize / 1048576, 2), buffers: round((h.backingStorageSize || 0) / 1048576, 1), nodes: m.Nodes, listeners: m.JSEventListeners, audioHandlers: m.AudioHandlers, left: drained, ...await count() };
  visits.push(v); log(JSON.stringify(v));
  await s.throttle(throttle);
}
try {
  log('K6', JSON.stringify(await s.play()));
  await s.cdp.send('HeapProfiler.enable');
  await s.eval(() => { window.__game.cmd['freedrive.vehicle']('hatch_a'); });
  await s.page.waitForFunction(() => window.__game.ctx.systems.player.vehicle);
  await s.eval(() => window.__game.ctx.systems.radio?.next());
  await visit(PLACES[2], 0);
  for (let pass = 1; Date.now() - T0 < minutes * 60000; pass++) {
    for (const place of PLACES) {
      const end = await s.segment(place[0] + pass, { drive: [place[1], place[2]], speed: Number(value('speed', 70)), seconds: 420, watch: async (x) => { if (!trail.length || x.t - trail[trail.length - 1][0] > 15000) trail.push([x.t, x.x, x.z, x.queue]); } });
      log(place[0], 'pass', pass, 'done', end.done, 'resets', end.resets, 'errors', end.errors);
      await visit(place, pass);
    }
  }
  const data = await s.collect();
  errors.push(...data.errors, ...data.problems);
  if (out) await writeFile(out, JSON.stringify({ throttle, visits, trail, data }));
} finally { await s.close(); }

console.log('\nchange from the first pass of a place to each later one, %');
for (const [name] of PLACES) {
  const l = visits.filter((v) => v.place === name && v.pass > 0); const a = l[0];
  for (const b of l.slice(1)) console.log(name, 'pass', b.pass, ['live', 'buffers', 'gpuMB', 'geometries', 'textures', 'programs', 'objects', 'dom', 'audioHandlers', 'colliders'].map((k) => `${k} ${a[k]} → ${b[k]} (${round((100 * (b[k] - a[k])) / a[k], 1)})`).join(', '));
}
const last = visits[visits.length - 1]; const late = visits.filter((v) => last.at - v.at <= 9);
const n = late.length; const mx = late.reduce((q, v) => q + v.at, 0) / n; const my = late.reduce((q, v) => q + v.live, 0) / n;
console.log('live heap over the last minutes, MB a minute (least squares of', n, 'visits):', round(late.reduce((q, v) => q + (v.at - mx) * (v.live - my), 0) / late.reduce((q, v) => q + (v.at - mx) ** 2, 0), 2));
if (errors.length) console.log('PROBLEMS', errors.slice(0, 5));
