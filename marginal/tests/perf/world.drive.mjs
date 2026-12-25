/**
 * What the world systems (terrain, ocean, buildings, flora, streets, the class grid) cost a phone that drives: the real game in real time, the main thread slowed.
 *   node tests/perf/world.drive.mjs [--tier high] [--throttle 4] [--pace] [--seconds 90] [--parts parked,town,a5]
 * A frame: script, drawing, jobs; garbage of the world systems (jobs and hooks, heap growth inside them) and of the whole game; what the world sends to the GPU:
 * buffers whose version has changed, and the calls that send texels while an object of the world is drawn (the index lists of the batches, one for each camera); slices of the world's jobs over 8 ms, by the clock, and how many of those a collection of garbage explains
 * (the heap fell inside them). Milliseconds depend on the machine: the share of the time the main thread waited for a processor is printed with them.
 */
import { open, column, mean, round, spread } from './lib.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const seconds = Number(arg('seconds', 90));
const WAYS = { town: { from: [140, -55, -2.81], to: [[2560, -185], [1911, -475], [139, -45]], speed: 50 }, a5: { from: [-1700, -2465, 1.26], to: [[3400, -3200]], speed: 120 } };

/** Book-keeping in the page: `window.__world.row()` gives the sums since the last call. */
function watch() {
  const { ctx } = window.__game;
  const WORLD = ['terrain', 'ocean', 'buildings', 'flora', 'streets'];
  const heap = () => performance.memory.usedJSHeapSize;
  // Asking for the size of the heap leaves something in it, too.
  const tries = Array.from({ length: 400 }, () => { const h = heap(); return heap() - h; }).filter((v) => v >= 0).sort((a, b) => a - b);
  const own = tries[tries.length >> 1];
  const sum = { frames: 0, jobBytes: 0, hookBytes: 0, allBytes: 0, uploads: 0, sending: 0, long: {}, by: {}, sent: {}, jobMs: 0 };
  const take = (field, f, name = null) => function counted(...a) {
    const h = heap();
    const r = f.apply(this, a);
    const d = heap() - h - own;
    if (d > 0) {
      sum[field] += d;
      if (name) sum.by[name] = (sum.by[name] || 0) + d;
    }
    return r;
  };
  const { scheduler } = ctx;
  const slice = scheduler._slice;
  const isWorld = (label) => WORLD.includes(label.split('.')[0]) || label === 'core.surfaceGrid';
  const inner = take('jobBytes', slice);
  scheduler._slice = function sliced(job) {
    if (!isWorld(job.label)) { slice.call(this, job); return; }
    const t = performance.now();
    const h = heap();
    inner.call(this, job);
    const ms = performance.now() - t;
    sum.jobMs += ms;
    if (ms > 8) { const l = sum.long[job.label] ||= [0, 0, 0]; l[0]++; l[1] = Math.max(l[1], ms); if (heap() < h) l[2]++; }
  };
  for (const id of WORLD) {
    const s = ctx.systems[id];
    for (const hook of ['update', 'lateUpdate', 'frame', 'preRender']) if (s?.[hook]) s[hook] = take('hookBytes', s[hook], `${id}.${hook}`);
  }
  const isMine = (o) => {
    let p = o;
    while (p.parent && p.parent !== ctx.scene) p = p.parent;
    return WORLD.includes(p.name.split('.')[0]);
  };
  // Texels: a batch keeps a list for every camera, so its versions do not tell. What is sent while it is drawn does.
  let drawn = null;
  let texels = 0;
  const mine = new WeakMap();
  const { renderer } = ctx;
  const direct = renderer.renderBufferDirect;
  renderer.renderBufferDirect = function direct_(camera, scene, geometry, material, object, group) {
    let own_ = mine.get(object);
    if (own_ === undefined) mine.set(object, own_ = isMine(object));
    drawn = own_ ? object : null;
    direct.call(this, camera, scene, geometry, material, object, group);
    drawn = null;
  };
  for (const name of ['texSubImage2D', 'texSubImage3D', 'texImage2D']) {
    const f = WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name] = function sending(...a) {
      if (drawn) {
        texels++;
        sum.sent['texels ' + drawn.name] = (sum.sent['texels ' + drawn.name] || 0) + 1;
      }
      return f.apply(this, a);
    };
  }
  /** Times each buffer of the world has been written so far, all together; what is new since the last call goes to `sum.sent` by mesh. */
  const known = new WeakMap();
  const buffers = () => {
    let n = 0;
    const add = (o, name) => {
      const a = o?.data?.isInterleavedBuffer ? o.data : o;
      if (!a) return;
      const d = a.version - (known.get(a) ?? a.version);
      known.set(a, a.version);
      if (d <= 0) return;
      n += d;
      sum.sent[name] = (sum.sent[name] || 0) + d;
    };
    for (const root of ctx.scene.children) {
      if (!WORLD.includes(root.name.split('.')[0])) continue;
      root.traverse((o) => {
        if (!o.isMesh) return;
        for (const k in o.geometry.attributes) add(o.geometry.attributes[k], o.name);
        add(o.geometry.index, o.name); add(o.instanceMatrix, o.name);
      });
    }
    return n;
  };
  buffers();
  let last = heap();
  ctx.input.addProvider({
    poll() {
      sum.frames++;
      const h = heap();
      if (h > last) sum.allBytes += h - last;
      last = h;
      const n = buffers() + texels;
      texels = 0;
      if (n) { sum.uploads += n; sum.sending++; }
      last = heap();
    },
  });
  window.__world = { own, row() { const r = JSON.parse(JSON.stringify(sum)); for (const k in sum) sum[k] = typeof sum[k] === 'number' ? 0 : {}; return r; } };
}

const tier = arg('tier', 'high');
const s = await open({ throttle: Number(arg('throttle', 4)), quality: tier, pace: process.argv.includes('--pace') });
try {
  await s.play();
  await s.eval(watch);
  console.log('a look at the size of the heap costs', await s.eval(() => window.__world.own), 'bytes: taken off');
  for (const name of arg('parts', 'town,parked,a5').split(',')) {
    if (name !== 'parked') {
      const { from } = WAYS[name];
      await s.throttle(1);
      await s.eval(async ([x, z, h]) => { await window.__game.teleport(x, z, h); if (!window.__game.ctx.systems.player.vehicle) window.__game.cmd['freedrive.vehicle']('hatch_a'); }, from);
      await s.page.waitForFunction(() => window.__game.ctx.systems.player.vehicle);
      await new Promise((ok) => { setTimeout(ok, 6000); });
      await s.throttle(Number(arg('throttle', 4)));
    } else {
      await s.throttle(1);
      await s.eval(() => window.__game.teleport(-13, 188, -0.63));                 // the car of the drive stays where it was
      await s.segment('stop', { seconds: 12 });      // the queue runs dry
      await s.throttle(Number(arg('throttle', 4)));
      await s.segment('stop', { seconds: 6 });
    }
    await s.eval(() => window.__world.row());
    const waited = await s.contention();
    if (name === 'parked') await s.segment('parked', { seconds: 15 });
    else {
      const end = Date.now() + seconds * 1000;
      for (const to of WAYS[name].to) {
        if (Date.now() < end - 4000) await s.segment(name, { drive: to, speed: WAYS[name].speed, seconds: (end - Date.now()) / 1000 });
      }
    }
    const w = await waited();
    const row = await s.eval(() => window.__world.row());
    const data = await s.collect();
    const from = data.segments.find((g) => g.name === name).frame;
    const c = (k) => column(data, k, from, data.n);
    const kb = (v) => round(v / row.frames / 1024, 1);
    console.log(`\n${name}, ${tier} (now ${data.quality}), ${arg('throttle', 4)}x: ${row.frames} frames, the main thread waited ${round((100 * w.waited) / (w.waited + w.ran), 0)} % of its time`);
    console.log(`  script ${JSON.stringify(spread(c('script')))}; render ${round(mean(c('render')))}, jobs ${round(mean(c('jobs')))} (the world's ${round(row.jobMs / row.frames)}); main draws ${round(mean(c('callsMain')), 0)}, shadow ${round(mean(c('callsShadow')), 0)}`);
    console.log(`  garbage a frame, kB: world ${kb(row.jobBytes + row.hookBytes)} (jobs ${kb(row.jobBytes)}, hooks ${kb(row.hookBytes)}); whole game ${kb(row.allBytes)}; speed ${round(mean(c('speed')) * 3.6, 0)} km/h`);
    console.log(`  the world sent ${round(row.uploads / row.frames, 2)} buffers and textures a frame, in ${round((100 * row.sending) / row.frames, 0)} % of the frames`);
    const top = (o, k) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, k).map(([name_, v]) => [name_, v / row.frames]);
    console.log(`    by mesh: ${top(row.sent, 14).map(([k, v]) => `${k} ${round(v, 2)}`).join(', ')}`);
    console.log(`    garbage of the hooks, kB: ${top(row.by, 8).map(([k, v]) => `${k} ${round(v / 1024, 1)}`).join(', ')}`);
    console.log(`  slices of the world over 8 ms: ${Object.entries(row.long).map(([k, [n, ms, gc]]) => `${k} ${n} (longest ${round(ms, 1)}, ${gc} with a collection)`).join(', ') || 'none'}`);
    if (data.errors.length || data.problems.length) console.log('  PROBLEMS', data.errors.slice(0, 3), data.problems.slice(0, 3));
  }
} finally {
  await s.close();
}
