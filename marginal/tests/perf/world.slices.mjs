/**
 * The scheduler's jobs one slice at a time, on a drive through the old town and one along the A5, without frames in between: for every label the
 * processor time a job takes, its longest slice, the slices over the limit, and the garbage it makes.
 *   node tests/perf/world.slices.mjs [--tier high] [--way town,a5] [--profile] [--garbage] [--limit 2] [--check] [--rounds 1]
 * Every slice is a task of its own, whose processor time the browser's trace gives: what the machine does meanwhile does not count.
 * Normal speed: 2 ms here are the 8 ms of a phone four times slower. A collection of garbage that falls into a slice is named apart.
 * `--check --rounds 3`: fails when the longest slice of a label of the world systems is over the limit in every round, by more than a quarter of it (2.5 ms
 *   for 2): the best of the rounds, because the first time a function runs it is slow and the compiler may stop any slice; a quarter for the clock.
 * `--profile`: the functions that fill the long slices; `--garbage`: those that allocate most.
 * `PERF_ROOT`: measure a copy of the project.
 */
import { open } from './lib.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const has = (name) => process.argv.includes('--' + name);
const limit = Number(arg('limit', 2));
const rounds = Number(arg('rounds', 1));
const WORLD = /^(terrain|buildings|streets|flora|ocean|core\.surfaceGrid|world)/;
const WAYS = {
  town: [[2600, -190], [2300, -240], [2000, -330], [1700, -400], [1400, -480], [1100, -400], [800, -330], [500, -180], [250, -60], [80, 120], [20, 300], [-50, 500], [-150, 800]],
  a5: [[-3200, -2150], [-2700, -2280], [-2200, -2390], [-1700, -2465], [-1200, -2560], [-700, -2650], [-200, -2760], [300, -2850]],
};

/** Drives in the page: moves the focus by 75 m, then does all jobs, one slice a task. */
async function drive({ way, stops }) {
  const { ctx } = window.__game;
  const { scheduler, stream } = ctx;
  const heap = () => performance.memory.usedJSHeapSize;
  const rows = [];
  const channel = new MessageChannel();
  let next = null;
  channel.port1.onmessage = function slice() { next(); };
  const quiet = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
  const ids = new WeakMap();
  let known = 0;
  const all = () => new Promise((done, fail) => {
    next = () => {
      const job = scheduler._queue.length ? scheduler._next ||= scheduler._choose(false) : null;
      if (!job) { done(); return; }
      if (!ids.has(job)) ids.set(job, known++);
      const h = heap();
      const t = performance.now();
      try { scheduler._slice(job); } catch (e) { fail(e); return; }
      const ms = performance.now() - t;
      rows.push([job.label, t, ms, heap() - h, ids.get(job)]);
      channel.port2.postMessage(0);
    };
    channel.port2.postMessage(0);
  });
  for (let i = 1; i < way.length; i++) {
    for (let k = 1; k <= stops; k++) {
      stream.setFocus(way[i - 1][0] + ((way[i][0] - way[i - 1][0]) * k) / stops, way[i - 1][1] + ((way[i][1] - way[i - 1][1]) * k) / stops);
      for (let n = 0; n < 6; n++) {                      // files arrive, jobs ask for others
        stream.update();
        await quiet(25);
        await all();
      }
      ctx.gfx.render?.length === 0 && ctx.renderer.getContext().flush();
    }
  }
  return rows;
}

const s = await open({ throttle: 1, quality: arg('tier', 'high'), frames: 4000 });
const SPARE = 1.25;                                 // what the clock and the compiler may add to a slice
const failed = [];
const overall = [0, 0];                             // slices of the world over the limit, and all of them
try {
  await s.play();
  await new Promise((ok) => { setTimeout(ok, 4000); });
  await s.eval(() => { window.__perf.raf = () => {}; });          // the loop asks for no further frame: the drive below has the thread to itself
  await s.eval(drive, { way: [[2600, -190], [2600, -190]], stops: 1 });
  const { browser } = { browser: s.page.context().browser() };
  for (const name of arg('way', 'town,a5').split(',')) {
    const way = WAYS[name];
    const per = [];
    let profile = null; let sampling = null; let last = null;
    for (let round = 0; round < rounds; round++) {
      await s.eval(drive, { way: [way[0], way[0]], stops: 1 });
      await browser.startTracing(s.page, { categories: ['-*', 'devtools.timeline', 'v8'] });
      if (has('profile')) { await s.cdp.send('Profiler.enable'); await s.cdp.send('Profiler.setSamplingInterval', { interval: 100 }); await s.cdp.send('Profiler.start'); }
      if (has('garbage')) await s.cdp.send('HeapProfiler.startSampling', { samplingInterval: 8192, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
      const rows = await s.eval(drive, { way, stops: 5 });
      if (has('garbage')) sampling = (await s.cdp.send('HeapProfiler.stopSampling')).profile;
      if (has('profile')) profile = (await s.cdp.send('Profiler.stop')).profile;
      const { traceEvents } = JSON.parse((await browser.stopTracing()).toString());
      const origin = await s.eval(() => performance.timeOrigin) * 1000;
      const mine = traceEvents.filter((e) => e.pid === s.pid && e.tid === s.pid && e.ph === 'X');
      const tasks = mine.filter((e) => e.name === 'FunctionCall').sort((a, b) => a.ts - b.ts);
      const gcs = mine.filter((e) => e.name === 'MinorGC' || e.name === 'MajorGC' || e.name === 'V8.GCScavenger');
      // Row k is the k-th call of the handler; both are in order, and the clocks are matched by the first of them.
      const calls = tasks.filter((e) => e.args?.data?.functionName === 'slice');
      const shift = match(rows, calls);
      const out = [];
      let c = 0;
      for (const [label, t, ms, up, id] of rows) {
        const at = t * 1000 + shift;
        while (c < calls.length && calls[c].ts + calls[c].dur < at) c++;
        const e = calls[c];
        const inside = e && e.ts <= at + 200;
        const gc = inside ? gcs.filter((g) => g.ts >= e.ts && g.ts < e.ts + e.dur).reduce((a, g) => a + (g.tdur ?? g.dur), 0) / 1000 : 0;
        out.push({ label, at, wall: ms, cpu: inside ? Math.min(ms, e.tdur / 1000) : ms, sure: inside, gc, up, id });
      }
      per.push(out);
      last = { origin, out };
    }
    report(name, per);
    if (profile) functions(profile, last.out);
    if (sampling) garbage(sampling);
  }
} finally {
  await s.close();
}
if (has('check')) {
  for (const f of failed) console.error('LONG SLICES: ' + f);
  if (failed.length) process.exitCode = 1;
  else console.log(`\n${overall[0]} of ${overall[1]} slices of the world systems over ${limit} ms; no label over ${SPARE * limit} ms in every round`);
}

/** µs between the clock of the page and that of the trace: the one with which most rows lie in a call. */
function match(rows, calls) {
  if (!calls.length) return 0;
  const long = calls.filter((e) => e.dur > 1500).slice(0, 60);
  const wide = rows.filter((r) => r[2] > 1.5).slice(0, 60);
  let best = 0; let most = -1;
  for (const e of long.slice(0, 12)) {
    for (const r of wide.slice(0, 12)) {
      const shift = e.ts - r[1] * 1000;
      let hits = 0;
      for (const q of wide) if (long.some((f) => Math.abs(q[1] * 1000 + shift - f.ts) < 400 && Math.abs(q[2] * 1000 - f.dur) < 400)) hits++;
      if (hits > most) { most = hits; best = shift; }
    }
  }
  return best;
}

function report(name, per) {
  const labels = new Map();
  for (const out of per) {
    for (const r of out) {
      const o = labels.get(r.label) || labels.set(r.label, { jobs: new Set(), slices: 0, cpu: 0, up: 0, over: 0, max: 0, wall: 0, gc: 0, rounds: [] }).get(r.label);
      const ms = r.cpu - r.gc;
      o.jobs.add(`${per.indexOf(out)}.${r.id}`); o.slices++; o.cpu += r.cpu; o.up += Math.max(0, r.up); o.gc += r.gc;
      o.wall = Math.max(o.wall, r.wall);
      o.max = Math.max(o.max, ms);
      const round = o.rounds[per.indexOf(out)] ||= { slices: 0, over: 0, max: 0 };
      round.slices++;
      round.max = Math.max(round.max, ms);
      if (ms > limit) { o.over++; round.over++; }
    }
  }
  const sure = per.flat().filter((r) => r.sure).length / per.flat().length;
  console.log(`\n${name}, ${arg('tier', 'high')}, 1x, ${per.length} round(s); processor time known of ${(100 * sure).toFixed(0)} % of the slices`);
  console.log(`${'label'.padEnd(24)}${['jobs', 'ms/job', 'kB/job', 'slices', 'over ' + limit, 'longest', 'wall', 'GC ms'].map((h) => h.padStart(9)).join('')}`);
  let [ms, kb, over, slices] = [0, 0, 0, 0];
  for (const [label, o] of [...labels].sort((a, b) => b[1].cpu - a[1].cpu)) {
    const n = o.jobs.size;
    if (WORLD.test(label)) {
      ms += o.cpu; kb += o.up / 1024;
      const all = o.rounds.filter(Boolean);
      over += o.over;
      slices += o.slices;
      if (Math.min(...all.map((r) => r.max)) > SPARE * limit) failed.push(`${name} ${label}: ${all.map((r) => `${r.over} of ${r.slices}, longest ${r.max.toFixed(2)} ms`).join('; ')}`);
    }
    console.log(label.padEnd(24) + [n, (o.cpu / n).toFixed(1), (o.up / 1024 / n).toFixed(0), o.slices, o.over, o.max.toFixed(2), o.wall.toFixed(1), o.gc.toFixed(0)].map((v) => String(v).padStart(9)).join(''));
  }
  console.log(`world systems: ${(ms / per.length).toFixed(0)} ms, ${(kb / per.length / 1024).toFixed(0)} MB a round; ${over} of ${slices} slices over ${limit} ms`);
  overall[0] += over;
  overall[1] += slices;
}

/** The functions in which the long slices spend their time, by label: with their callers, the share of samples. */
function functions(profile, out) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  for (const n of profile.nodes) for (const c of n.children || []) nodes.get(c).parent = n;
  const long = out.filter((r) => r.cpu - r.gc > limit && WORLD.test(r.label));
  let t = profile.startTime; let k = 0;
  const by = new Map();
  for (let i = 0; i < profile.samples.length; i++) {
    t += profile.timeDeltas[i];
    while (k < long.length && long[k].at + long[k].wall * 1000 < t) k++;
    if (k === long.length) break;
    if (t < long[k].at) continue;
    const path = [];
    for (let n = nodes.get(profile.samples[i]); n && path.length < 7; n = n.parent) {
      const { functionName: f, url, lineNumber } = n.callFrame;
      if (f === '_slice' || f === 'timed') break;
      path.push(`${f || '?'}@${url.split('/').pop()}:${lineNumber + 1}`);
    }
    const m = by.get(long[k].label) || by.set(long[k].label, new Map()).get(long[k].label);
    const key = path.join(' < ');
    m.set(key, (m.get(key) || 0) + 1);
  }
  for (const [label, m] of by) {
    const sum = [...m.values()].reduce((a, b) => a + b, 0);
    const n = long.filter((r) => r.label === label).length;
    console.log(`\n  ${label}: ${n} long slices`);
    for (const [key, v] of [...m].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`    ${((100 * v) / sum).toFixed(0).padStart(3)} %  ${key}`);
  }
}

function garbage(profile) {
  const self = new Map();
  const total = new Map();
  (function walk(n, path) {
    const { functionName: f, url, lineNumber } = n.callFrame;
    const key = `${f || '?'}@${url.split('/').pop()}:${lineNumber + 1}`;
    if (n.selfSize) {
      const from = `${key} < ${path[path.length - 1] || ''} < ${path[path.length - 2] || ''}`;
      self.set(from, (self.get(from) || 0) + n.selfSize);
      for (const p of new Set([...path, key])) total.set(p, (total.get(p) || 0) + n.selfSize);
    }
    for (const c of n.children || []) walk(c, [...path, key]);
  }(profile.head, []));
  const all = [...self.values()].reduce((a, b) => a + b, 0);
  console.log(`\n  allocated ${(all / 1e6).toFixed(0)} MB; most by themselves:`);
  for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 45)) console.log(`    ${(v / 1e6).toFixed(1).padStart(6)} MB  ${k}`);
  console.log('  with what they call:');
  for (const [k, v] of [...total].sort((a, b) => b[1] - a[1]).slice(0, 45)) console.log(`    ${(v / 1e6).toFixed(1).padStart(6)} MB  ${k}`);
}
