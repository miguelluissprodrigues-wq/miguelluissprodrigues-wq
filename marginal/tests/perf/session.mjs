/**
 * The owner's session in real time, on a slowed processor and a tiny canvas (see `lib.mjs`): on foot from the station through the
 * old town, into the car, radio on, the lap of 8.1 km at the pace of traffic, out, on foot again, the A5 at 120 km/h, back to the
 * station. About twenty-five minutes at 4×, eighteen at 1×.
 *
 *   node tests/perf/session.mjs [--throttle 4] [--short] [--pace] [--draw] [--quality high] [--profile] [--trace] [--slow-start] [--view tall]
 *                               [--parts walk,lap,out,a5,back] [--out file.json]
 *                               [--legs 1] [--seconds 240]     fewer legs of the lap, shorter ones
 *
 * `--short`: a tenth of it, to try something. `--pace`: with the pace keeper. `--profile`: samples the main thread every ms and names
 * the functions, over all and in the worst hundred frames. `--trace`: processor time of every frame, right on a busy machine too, and
 * garbage collections. `PERF_ROOT=<dir>`: measure a copy of the project.
 * Prints K1, K2, K5 and K6 of the performance round and what each system costs. It judges nothing: no assertion.
 */
import { writeFile } from 'node:fs/promises';
import { byHook, column, mean, open, quantile, round, spread } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes('--' + name);
const value = (name, d) => (flag(name) ? args[args.indexOf('--' + name) + 1] : d);
const throttle = Number(value('throttle', 4));
const short = flag('short');
const parts = value('parts', 'walk,lap,out,a5,back').split(',');
const legs = Number(value('legs', 3));
const out = value('out', null);
const LAP = [[2560, -185], [1911, -475], [139, -45]];
const A5 = { from: [-1700, -2465, 1.26], to: [3400, -3200] };

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const s = await open({ throttle, draw: flag('draw'), pace: flag('pace'), quality: value('quality'), slowStart: flag('slow-start'), view: value('view', 'wide') });
const profiles = [];
let profiling = null;
const contention = {};
const traces = { frames: [], gc: [], tasks: [] };
let waited = null;
/** Profiles are taken in pieces of one segment, or they grow too large. */
const part = async (name, o) => {
  if (flag('profile')) {
    await s.cdp.send('Profiler.start');
    profiling = true;
  }
  const stopTrace = flag('trace') ? await s.trace() : null;
  waited = await s.contention();
  const m0 = await s.metrics();
  const t0 = Date.now();
  let told = 0;
  const end = await s.segment(name, { ...o, watch: (x) => { if (x.t - told > 30000) { told = x.t; log(name, `${round(x.gone / 1000, 0)} s, frame ${x.frames}, (${round(x.x, 0)}, ${round(x.z, 0)}) ${round(x.speed * 3.6, 0)} km/h, queue ${x.queue}, resets ${x.resets}, ${x.quality}${x.errors ? ', errors ' + x.errors : ''}`); } } });
  const m1 = await s.metrics();
  const w = await waited();
  contention[name] = { seconds: (Date.now() - t0) / 1000, task: m1.TaskDuration - m0.TaskDuration, script: m1.ScriptDuration - m0.ScriptDuration, layout: m1.LayoutDuration - m0.LayoutDuration + m1.RecalcStyleDuration - m0.RecalcStyleDuration, layouts: m1.LayoutCount - m0.LayoutCount, styles: m1.RecalcStyleCount - m0.RecalcStyleCount, ...w };
  log(name, 'ends', JSON.stringify(contention[name]), `resets ${end.resets}`);
  if (stopTrace) {
    const t = await stopTrace();
    for (const k of Object.keys(traces)) for (const e of t[k]) traces[k].push(e);
  }
  if (profiling) {
    const { profile } = await s.cdp.send('Profiler.stop');
    profiling = null;
    profiles.push({ name, profile });
  }
  return end;
};

const report = { throttle, args, loadMs: s.loadMs };
try {
  if (flag('profile')) {
    await s.cdp.send('Profiler.enable');
    await s.cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
  }
  report.start = await s.play();
  log('loaded in', s.loadMs, 'ms; K6', JSON.stringify(report.start));
  if (parts.includes('walk')) {
    const at = await s.status();
    const way = [...(await s.onFoot([at.x, at.z], [-13, 188])), ...(await s.onFoot([-13, 188], [60, 60]) || [])];
    await part('walk', { walk: way, push: 1, seconds: short ? 20 : 125 });
  }
  if (parts.includes('lap')) {
    await s.eval(() => { const { player } = window.__game.ctx.systems; if (!player.vehicle) window.__game.cmd['freedrive.vehicle']('hatch_a'); });
    await s.page.waitForFunction(() => window.__game.ctx.systems.player.vehicle);
    await s.cmd('radio.tune', 'off');
    await s.cmd('radio.next').catch(() => {});
    await s.eval(() => window.__game.ctx.systems.radio?.next());
    for (const [i, to] of (short ? LAP.slice(0, 1) : LAP.slice(0, legs)).entries()) await part('lap' + (i + 1), { drive: to, speed: 58, seconds: short ? 45 : Number(value('seconds', 420)) });
    log('audio', JSON.stringify(await s.cmd('audio.stats')), JSON.stringify(await s.cmd('radio.stats')));
  }
  if (parts.includes('out')) {
    await s.eval(() => window.__game.ctx.systems.player.leave());
    await new Promise((r) => { setTimeout(r, 3000); });
    const at = await s.status();
    await part('out', { walk: await s.onFoot([at.x, at.z], [-13, 188]), push: 1, seconds: short ? 10 : 60 });
  }
  if (parts.includes('a5')) {
    await s.eval(async ([x, z, h]) => { await window.__game.teleport(x, z, h); window.__game.cmd['freedrive.vehicle']('hatch_a'); }, A5.from);
    await s.page.waitForFunction(() => window.__game.ctx.systems.player.vehicle);
    await part('a5', { drive: A5.to, speed: 120, seconds: short ? 40 : 200 });
  }
  if (parts.includes('back')) {
    await s.eval(async () => { await window.__game.teleport(140, -55, -2.81); if (!window.__game.ctx.systems.player.vehicle) window.__game.cmd['freedrive.vehicle']('hatch_a'); });
    await s.page.waitForFunction(() => window.__game.ctx.systems.player.vehicle);
    await part('back', { drive: LAP[0], speed: 58, seconds: short ? 20 : 90 });
  }
  await s.eval(() => window.__perf.begin('end', {}));
  report.traffic = await s.cmd('traffic.stats').catch(() => null);
  report.physics = await s.cmd('physics.stats').catch(() => null);
  const data = await s.collect();
  Object.assign(report, { contention, traces, data });
  if (traces.frames.length) useProcessorTime(data, traces);
  if (out) await writeFile(out, JSON.stringify(report));
  if (out && profiles.length) await writeFile(out.replace(/\.json$/, '') + '.profiles.json', JSON.stringify({ origin: await s.metrics(), profiles }));
  print(report, profiles, await s.metrics());
} finally {
  await s.close();
}

/**
 * Put the processor time of each frame, less the test's own work, in place of the time by the clock, and scale the parts of the frame
 * with it. Where a frame lost its processor nobody knows in which part: its parts are then right on the average only.
 */
function useProcessorTime(data, { frames }) {
  const f = Object.fromEntries(data.fields.map((n, i) => [n, i]));
  const parts = ['jobs', 'longest', 'stream', 'refresh', 'render', 'shadow', 'adapt', 'sync'].map((n) => f[n]);
  let i = 0;
  let found = 0;
  data.rows.forEach((r, n) => {
    let cpu = 0; let wall = 0;
    while (i < frames.length && frames[i][0] < r[f.at] - 3) i++;
    const next = data.rows[n + 1]?.[f.at] ?? Infinity;
    for (; i < frames.length && frames[i][0] < Math.min(next - 0.5, r[f.at] + r[f.script] + r[f.own] + 50); i++) { cpu += frames[i][2]; wall += frames[i][1]; }
    if (!wall) return;
    found++;
    const k = cpu / wall;
    r[f.script] *= k;
    for (const p of parts) r[p] *= k;
    for (let h = 0; h < data.cost[n].length; h++) data.cost[n][h] *= k;
  });
  console.log(`processor time from the trace for ${found} of ${data.n} frames`);
}

function print({ data, traces: { gc } }, list, metrics) {
  const col = (name) => column(data, name);
  const t0 = data.rows[0]?.[0] ?? 0;
  const played = data.rows.findIndex((r) => r[0] - t0 > 5000);
  const script = col('script').slice(played);
  console.log('\nK1 script a frame, ms', JSON.stringify(spread(script)), 'over 50 ms:', script.filter((v) => v > 50).length, 'of', script.length);
  console.log('   frame to frame, ms', JSON.stringify(spread(col('gap').slice(played))));
  const steps = col('steps').slice(played);
  const tally = [0, 0, 0, 0, 0, 0];
  for (const n of steps) tally[n]++;
  console.log('K2 frames by fixed steps 0…5:', tally.join(' '), ' over two:', round((100 * steps.filter((n) => n > 2).length) / steps.length, 1), '%');
  console.log('K5 heap growth a frame, kB:', round(mean(col('heapUp').slice(played)) / 1024, 1));
  console.log('long tasks', data.long.length, 'ms', JSON.stringify(spread(data.long.map((l) => l[1]))));
  if (gc.length) {
    for (const kind of ['MinorGC', 'MajorGC']) { const l = gc.filter((g) => g[3] === kind); console.log(kind, l.length, 'cpu ms', JSON.stringify(spread(l.map((g) => g[2]))), 'sum', round(l.reduce((a, g) => a + g[2], 0), 0)); }
  }
  if (data.errors.length || data.problems.length) console.log('PROBLEMS', data.errors.slice(0, 5), data.problems.slice(0, 5));

  for (const [i, seg] of data.segments.entries()) {
    const from = seg.frame; const to = data.segments[i + 1]?.frame ?? data.n;
    if (to - from < 20) continue;
    const c = (name) => column(data, name, from, to);
    console.log(`\n== ${seg.name}: ${to - from} frames, script ${JSON.stringify(spread(c('script')))}, gap ${JSON.stringify(spread(c('gap')))}, steps ${round(mean(c('steps')))}, syncs ${round(mean(c('syncs')))} of ${round(mean(c('sync')))} ms, heap up ${round(mean(c('heapUp')) / 1024, 1)} kB, uploads ${round(mean(c('uploads')) / 1024, 1)} kB, vehicles ${round(mean(c('vehicles')), 0)}, tiles ${round(mean(c('tiles')), 0)}, calls ${round(mean(c('callsMain')), 0)}+${round(mean(c('callsShadow')), 0)}+${round(mean(c('callsPost')), 0)}, queue ${JSON.stringify(spread(c('queue')))}, oldest ${JSON.stringify(spread(c('oldest')))}`);
    console.log('   ' + ['render', 'shadow', 'jobs', 'longest', 'stream', 'input', 'refresh', 'adapt'].map((k) => `${k} ${round(mean(c(k)))}/${round(quantile(c(k), 0.95))}`).join('  '));
    console.log('   ' + byHook(data, from, to).slice(0, 26).map((h) => `${h[0]} ${h[1]}/${h[2]}/${h[3]}`).join('  '));
  }

  const worst = [...data.rows.keys()].slice(played).sort((a, b) => data.rows[b][2] - data.rows[a][2]).slice(0, 100);
  console.log('\nworst hundred frames: mean ms by part');
  const w = (name) => { const i = data.fields.indexOf(name); return round(mean(worst.map((n) => data.rows[n][i])), 1); };
  console.log('   script', w('script'), 'render', w('render'), 'jobs', w('jobs'), 'longest slice', w('longest'), 'stream', w('stream'), 'steps', w('steps'), 'refresh', w('refresh'));
  console.log('   ' + data.hooks.map((h, i) => [h, round(mean(worst.map((n) => data.cost[n][i] || 0)))]).sort((a, b) => b[1] - a[1]).slice(0, 14).map((h) => h.join(' ')).join('  '));
  for (const n of worst.slice(0, 25)) {
    const r = Object.fromEntries(data.fields.map((f, i) => [f, data.rows[n][i]]));
    const h = data.hooks.map((name, i) => [name, data.cost[n][i] || 0]).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([a, b]) => `${a} ${round(b, 1)}`).join(', ');
    console.log(`   ${data.segments[r.segment]?.name} +${round((r.at - data.segments[r.segment].at) / 1000, 1)} s: script ${round(r.script, 1)} steps ${r.steps} render ${round(r.render, 1)} jobs ${round(r.jobs, 1)} (${data.labels[r.longestLabel]} ${round(r.longest, 1)}) stream ${round(r.stream, 1)} | ${h}`);
  }
  console.log('\njob labels by ms: count of slices, ms, longest slice, jobs, slices over 2 ms, over 8 ms (by the clock)');
  for (const [l, v] of Object.entries(data.slices).sort((a, b) => b[1][1] - a[1][1]).slice(0, 40)) console.log('  ', l, v.map((x) => round(x, 1)).join(' '));
  if (list.length) functions(data, list, metrics, new Set(worst));
}

/** Self time by function from the samples, over all and in the worst frames. */
function functions(data, list, metrics, worst) {
  const origin = metrics.NavigationStart * 1e6;            // µs of the profiler's clock at performance.now() = 0
  const starts = data.rows.map((r) => r[0]);
  const at = (ms) => { let a = 0; let b = starts.length; while (b - a > 1) { const m = (a + b) >> 1; if (starts[m] <= ms) a = m; else b = m; } return a; };
  const all = new Map(); const bad = new Map();
  let total = 0; let badTotal = 0;
  for (const { profile } of list) {
    const nodes = new Map(profile.nodes.map((n) => [n.id, n.callFrame]));
    let t = profile.startTime;
    profile.samples.forEach((id, i) => {
      t += profile.timeDeltas[i];
      const f = nodes.get(id);
      if (f.functionName === '(idle)' || f.functionName === '(program)') return;
      const name = `${f.functionName || '(anonymous)'} ${f.url.replace(/^.*?\/(src|node_modules)\//, '')}:${f.lineNumber + 1}`;
      const ms = Math.min(profile.timeDeltas[i + 1] ?? 0, 20000) / 1000;
      all.set(name, (all.get(name) || 0) + ms); total += ms;
      const now = (t - origin) / 1000; const n = at(now);
      if (worst.has(n) && now - starts[n] < data.rows[n][2] + 5) { bad.set(name, (bad.get(name) || 0) + ms); badTotal += ms; }
    });
  }
  for (const [title, map, sum] of [['all frames', all, total], ['the worst hundred', bad, badTotal]]) {
    console.log(`\nself time by function, ${title}: % of ${round(sum / 1000, 1)} s`);
    for (const [name, ms] of [...map].sort((a, b) => b[1] - a[1]).slice(0, 70)) console.log('  ', round((100 * ms) / sum, 2), name);
  }
}
