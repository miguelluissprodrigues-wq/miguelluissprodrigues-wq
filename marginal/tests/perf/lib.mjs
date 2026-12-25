/**
 * Measuring the game as a phone runs it: the real page, frames by the clock, a tiny canvas, a slowed processor.
 *
 *   import { open } from './lib.mjs';
 *   const s = await open({ throttle: 4 });
 *   await s.play();                                   // taps Play, resolves when he can walk
 *   await s.segment('drive', { drive: [2560, -185], speed: 50 });
 *   const data = await s.collect();                   // one row per frame, see `FIELDS`
 *   await s.close();
 *
 * What is real: index.html, the systems and their order, the frame loop, the HUD at phone size, touch input as the device,
 * the audio context, the world data, the tier a strong phone starts on. What is not: the canvas has about 96 × 54 pixels, and
 * with `draw: false` (default) WebGL draw calls are counted but not carried out, because software drawing (the shadow map above
 * all) would fill the machine and hold up the frames. Uploads, state changes and uniforms still go to the browser. So the
 * numbers are the main thread's own work without the time a driver needs for a draw call.
 *
 * The machine is shared: `contention()` tells what share of the time in which the page's main thread wanted to run it had to
 * wait for a processor. Above a few per cent, milliseconds are too high, counts are not.
 */
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';

/** Project the page is served from: `PERF_ROOT` to measure a copy, so that edits under way do not disturb a long run. */
export const ROOT = process.env.PERF_ROOT || fileURLToPath(new URL('../../', import.meta.url));
const { chromium } = createRequire(import.meta.url)('playwright');
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const VIEWS = { wide: { width: 932, height: 430 }, tall: { width: 430, height: 932 } };

/** Numbers of one frame, in this order; hook times follow in the order of `collect().hooks`. All times in ms. */
export const FIELDS = [
  'at',            // ms of the page clock (performance.now)
  'gap',           // since the frame before
  'script',        // all animation frame callbacks, without what the test itself does in them
  'steps',         // fixed steps
  'syncs', 'sync', // extra steps of the physics world made to refresh its queries (`physics.sync`), and their ms: inside the hooks and jobs
  'jobs', 'slices', 'longest', 'longestLabel', 'queue', 'oldest', 'oldestLabel',   // scheduler: ms, count, ms, label index, length, ms waiting, label
  'stream', 'input', 'refresh', 'render', 'shadow', 'adapt',                    // the parts of the frame that are no system hook
  'heap', 'heapUp',                                                   // bytes used now; growth since the frame before, 0 when it fell
  'callsMain', 'callsShadow', 'callsPost', 'trianglesMain', 'trianglesShadow',
  'geometries', 'textures', 'programs', 'uploads',                            // uploads: bytes given to WebGL in this frame
  'segment', 'x', 'z', 'speed', 'vehicles', 'tiles', 'own',                        // own: ms the test took
];

/** Runs in the page before any script. */
function pageInit({ draw, passes }) {
  Object.defineProperty(window, 'devicePixelRatio', { get: () => 3 });
  const P = WebGL2RenderingContext.prototype;
  const get = P.getParameter;
  P.getParameter = function getParameter(k) { return k === 0x9246 ? 'Apple GPU' : get.call(this, k); };      // or the game starts on `low`
  // `off`: nothing is carried out but what goes into the few pixels of core's test drawings (`probe.js`), or the tier would fall to `low`.
  const gl = { off: !draw, uploads: 0, draws: 0, small: false };
  const viewport = P.viewport;
  P.viewport = function sized(x, y, w, h) { gl.small = w <= 8 && h <= 8; viewport.call(this, x, y, w, h); };
  const quiet = (proto, name) => {
    const f = proto[name];
    // `passes`: full-screen passes, by which light and pictures are made, are carried out, too: for whoever draws a picture in the end.
    const pass = !passes ? () => false : name === 'drawArrays' ? (a) => a[2] <= 36 : name === 'drawElements' ? (a) => a[1] <= 36 : name === 'clear' || name === 'generateMipmap' ? () => true : () => false;
    if (f) proto[name] = function drawn(...a) { gl.draws++; if (!gl.off || gl.small || pass(a)) f.apply(this, a); };
  };
  if (!draw) {
    for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements', 'clear', 'clearBufferfv', 'blitFramebuffer', 'generateMipmap']) quiet(P, n);
    const ext = P.getExtension;
    const seen = new WeakSet();
    P.getExtension = function getExtension(name) {
      const e = ext.call(this, name);
      if (e && name === 'WEBGL_multi_draw' && !seen.has(e)) {
        seen.add(e);
        const proto = Object.getPrototypeOf(e);
        for (const n of ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawElementsInstancedWEBGL', 'multiDrawArraysInstancedWEBGL']) quiet(proto, n);
      }
      return e;
    };
  }
  const count = (name, bytes) => {
    const f = P[name];
    P[name] = function counted(...a) { gl.uploads += bytes(a) || 0; return f.apply(this, a); };
  };
  count('bufferData', (a) => (typeof a[1] === 'number' ? 0 : a[4] ? a[4] * a[1].BYTES_PER_ELEMENT : a[1]?.byteLength));
  count('bufferSubData', (a) => (a[4] ? a[4] * a[2].BYTES_PER_ELEMENT : a[2]?.byteLength));
  count('texSubImage2D', (a) => a[8]?.byteLength ?? 0);
  count('texSubImage3D', (a) => a[10]?.byteLength ?? 0);

  const perf = window.__perf = { gl, raf: null, long: [], intervals: { calls: 0, ms: 0 } };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((ts) => (perf.raf ? perf.raf(cb, ts) : cb(ts)));
  const timer = window.setInterval.bind(window);
  window.setInterval = (fn, ms, ...a) => timer(() => {
    const t0 = performance.now();
    fn(...a);
    perf.intervals.calls++;
    perf.intervals.ms += performance.now() - t0;
  }, ms);
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) perf.long.push([e.startTime, e.duration]);
  }).observe({ type: 'longtask', buffered: true });
}

/** Runs in the page once `__game` is ready: book-keeping round the loop, the systems, the scheduler and the drawing. */
async function instrument({ fields, frames, pace, heat, src }) {
  const g = window.__game;
  const { ctx } = g;
  const perf = window.__perf;
  const host = ctx._host;
  const now = () => performance.now();
  const F = fields.length;
  const HOOKS = 220;
  const at = Object.fromEntries(fields.map((n, i) => [n, i]));
  const rows = new Float64Array(frames * F);
  const cost = new Float32Array(frames * HOOKS);
  const hooks = [];
  const labels = ['-'];
  const labelIndex = new Map([['-', 0]]);
  const label = (s) => {
    if (!labelIndex.has(s)) { labelIndex.set(s, labels.length); labels.push(s); }
    return labelIndex.get(s);
  };
  const segments = [];
  const slices = {};                                 // label → [count, ms, longest, jobs, slices over 2 ms, over 8 ms]
  const notes = [];
  let n = 0;
  let last = 0;
  let own = 0;
  let row = new Float64Array(F);
  let mine = new Float64Array(HOOKS);
  let steps = 0;
  let recording = false;
  const cell = (id, hook) => {
    const name = id + '.' + hook;
    let i = hooks.indexOf(name);
    if (i < 0) { i = hooks.length; hooks.push(name); }
    return i;
  };

  // --- system hooks
  const cells = new Map();
  const run = host._run;
  host._run = function timed(entry, hook, fn, arg) {
    let m = cells.get(entry);
    if (!m) cells.set(entry, m = {});
    const i = m[hook] ??= cell(entry.id, hook);
    if (hook === 'step') steps++;
    const t0 = now();
    run.call(this, entry, hook, fn, arg);
    mine[i] += now() - t0;
  };
  const wrap = (o, name, field) => {
    const f = o[name];
    o[name] = function timed(...a) {
      const t0 = now();
      try { return f.apply(this, a); } finally { row[at[field]] += now() - t0; }
    };
  };
  wrap(ctx.stream, 'update', 'stream');
  wrap(ctx.input, 'poll', 'input');
  wrap(ctx.gfx, 'refresh', 'refresh');
  wrap(ctx.gfx, 'render', 'render');
  wrap(ctx.renderer.shadowMap, 'render', 'shadow');
  if (!pace) ctx.gfx.pace.frame = () => true;           // the tier and its knobs stay as they are
  wrap(ctx.game, 'adapt', 'adapt');

  const { world } = ctx.systems.physics || {};
  if (world) {
    const { step } = world;
    world.step = function timed(queue) {
      if (this.timestep > 1e-6) { step.call(this, queue); return; }
      const t0 = now();
      step.call(this, queue);
      row[at.syncs]++;
      row[at.sync] += now() - t0;
    };
  }

  // --- scheduler
  const { scheduler } = ctx;
  wrap(scheduler, 'run', 'jobs');
  const slice = scheduler._slice;
  scheduler._slice = function timed(job) {
    const fresh = !job.gen;
    const t0 = now();
    slice.call(this, job);
    const ms = now() - t0;
    const s = slices[job.label] ||= [0, 0, 0, 0, 0, 0];
    s[0]++; s[1] += ms; s[2] = Math.max(s[2], ms); if (fresh) s[3]++; if (ms > 2) s[4]++; if (ms > 8) s[5]++;
    row[at.slices]++;
    if (ms > row[at.longest]) { row[at.longest] = ms; row[at.longestLabel] = label(job.label); }
  };

  // --- a canvas of 96 × 54
  const { config } = ctx;
  const proto = Object.getPrototypeOf(config);
  const real = Object.getOwnPropertyDescriptor(proto, 'knobs').get;
  const tiny = new Map();
  let whole = false;                                 // `size(true)`: the canvas of the phone, for a picture
  Object.defineProperty(config, 'knobs', {
    get() {
      const k = real.call(this);
      if (whole) return k;
      if (!tiny.has(k)) tiny.set(k, { ...k, maxPixels: 96 * 54 });
      return tiny.get(k);
    },
  });
  ctx.gfx.resize(ctx.gfx.width, ctx.gfx.height);

  // --- the player's hands
  const { AutoDrive } = await import(src + 'vehicles/autodrive.js');
  let auto = null;
  const tick = AutoDrive.prototype.tick;
  AutoDrive.prototype.tick = function kept(h) { auto = this; tick.call(this, h); };
  const hands = { walk: null, drive: null, look: 0 };
  const cmd = g.cmd;
  const sys = ctx.systems;
  const state = () => cmd['player.state']();
  if (heat === 0) cmd['heat.lock']?.(0);
  ctx.input.addProvider({
    poll(input, dt) {
      const t0 = now();
      if (!sys.player) return;                           // another tier: the systems are made anew
      if (hands.walk) walk(input, dt);
      else if (hands.drive) drive(dt);
      const ms = now() - t0;
      own += ms;
      row[at.input] -= ms;
    },
  });
  function walk(input, dt) {
    const w = hands.walk;
    const p = sys.player.position;
    let [x, z] = w.points[w.next];
    while (Math.hypot(x - p.x, z - p.z) < 1.6) {
      w.stuck = 0;
      w.next = (w.next + 1) % w.points.length;
      [x, z] = w.points[w.next];
    }
    w.stuck += dt;
    if (w.stuck > 9) {                                  // a wall, a parked car: set down at the point he cannot reach
      cmd['player.place'](x, z);
      w.stuck = 0; w.placed++;
      return;
    }
    cmd['player.look'](Math.atan2(x - p.x, p.z - z), -0.08);
    input.addAxis('moveY', w.stuck > 5 ? 0.7 : w.push);
    if (w.stuck > 5) input.addAxis('moveX', 0.7);
  }
  function drive(dt) {
    const d = hands.drive;
    const v = sys.player.vehicle;
    d.t += dt;
    if (!v || !auto || auto.vehicle !== v) return;
    if (d.t - d.looked < 0.1) return;
    const passed = d.t - d.looked;
    d.looked = d.t;
    const p = v.object3D.position;
    const f = v.forward;
    const speed = v.state.speed;
    let limit = d.speed / 3.6;
    // He keeps his distance. Red lights he does not see.
    const cars = sys.traffic ? sys.traffic.carsNear(p.x + f.x * 18, p.z + f.z * 18, 24) : [];
    for (const c of cars) {
      if (c.vehicle === v) continue;
      const dx = c.x - p.x; const dz = c.z - p.z;
      const ahead = dx * f.x + dz * f.z;
      const side = Math.abs(dx * -f.z + dz * f.x);
      const facing = Math.sin(c.heading) * f.x - Math.cos(c.heading) * f.z;
      if (ahead < 0 || side > 1.9 || facing < -0.5) continue;
      const gap = ahead - (c.length + v.spec.dims.length) / 2 - 2.5;
      limit = Math.min(limit, Math.max(0, c.speed * Math.max(facing, 0)) + Math.sqrt(2 * 3 * Math.max(gap, 0)));
    }
    auto.limit = limit;
    if (v.state.health < 0.7) v.repair();
    sys.player.heal(100);
    d.done = auto.done;
    d.still = Math.abs(speed) < 0.6 ? d.still + passed : 0;
    if (d.still > 7 && !d.done) {                         // jammed: back on the road, further on
      d.still = 0; d.resets++;
      const [x, z] = auto.points[Math.min(auto.next + 5, auto.points.length - 1)];
      const [x1, z1] = auto.points[Math.min(auto.next + 6, auto.points.length - 1)];
      cmd['traffic.clear'](x, z, 25);
      v.body.setTranslation({ x, y: ctx.world.heightAt(x, z) + 1, z }, true);
      const h = Math.atan2(x1 - x, z - z1);
      v.body.setRotation(sys.physics.headingQuat(h), true);
      v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      route(d);
    }
  }
  function route(d) {
    const ok = cmd['vehicles.driveTo'](sys.player.vehicle.id, d.to[0], d.to[1], { speed: d.speed, analogue: true });
    if (!ok) throw new Error('no way to ' + d.to);
  }

  // --- the book
  let stamp = -1;
  perf.raf = (cb, ts) => {
    const t0 = now();
    if (ts !== stamp) {
      stamp = ts;
      close();
      row[at.at] = t0;
      row[at.gap] = last ? t0 - last : 0;
      last = t0;
    }
    try { cb(ts); } finally { row[at.script] += now() - t0; }
  };
  function close() {
    const t0 = now();
    if (recording && n < frames && row[at.at]) {
      const queue = scheduler._queue;
      let oldest = 0; let who = 0;
      for (const job of queue) {
        if (job._at === undefined) job._at = t0;
        else if (t0 - job._at > oldest) { oldest = t0 - job._at; who = label(job.label); }
      }
      const heap = performance.memory.usedJSHeapSize;
      row[at.queue] = queue.length;
      row[at.oldest] = oldest;
      row[at.oldestLabel] = who;
      row[at.heapUp] = Math.max(0, heap - perf.heapBefore || 0);
      row[at.heap] = perf.heapBefore = heap;
      row[at.steps] = steps;
      const { calls, triangles } = ctx.gfx._counts;
      const { memory, programs } = ctx.renderer.info;
      row[at.callsMain] = calls.main; row[at.callsShadow] = calls.shadow; row[at.callsPost] = calls.post;
      row[at.trianglesMain] = triangles.main; row[at.trianglesShadow] = triangles.shadow;
      row[at.geometries] = memory.geometries; row[at.textures] = memory.textures; row[at.programs] = programs.length;
      row[at.uploads] = perf.gl.uploads;
      row[at.segment] = segments.length - 1;
      const p = sys.player?.position;
      if (p) { row[at.x] = p.x; row[at.z] = p.z; row[at.speed] = sys.player.speed; }
      row[at.vehicles] = sys.vehicles?.list.length || 0;
      row[at.tiles] = ctx.stream.active.size;
      row[at.script] -= own;
      row[at.own] = own;
      rows.set(row, n * F);
      for (let i = 0; i < hooks.length; i++) cost[n * HOOKS + i] = mine[i];
      n++;
    }
    perf.gl.uploads = 0;
    row.fill(0);
    mine.fill(0);
    steps = 0;
    own = 0;
  }

  Object.assign(perf, {
    record(on) { recording = on; },
    size(on) { whole = on; perf.gl.off = !on; ctx.gfx.resize(ctx.gfx.width, ctx.gfx.height); },
    begin(name, o) {
      segments.push({ name, at: now(), frame: n });
      hands.walk = null; hands.drive = null;
      if (o.walk) hands.walk = { points: o.walk, next: 0, stuck: 0, placed: 0, push: o.push ?? 1 };
      if (o.drive) {
        hands.drive = { to: o.drive, speed: o.speed, t: 0, looked: 0, still: 0, resets: 0, done: false };
        route(hands.drive);
      }
    },
    status() {
      const h = hands.drive || hands.walk;
      return { t: now(), frames: n, gone: now() - segments[segments.length - 1].at, done: !!h?.done, resets: h?.resets ?? h?.placed ?? 0, ...state(), quality: config.quality, queue: scheduler.pending, errors: g.errors.length };
    },
    note(o) { notes.push({ t: now(), ...o }); },
    collect() {
      const out = { n, hooks, labels, segments, slices, notes, long: perf.long, intervals: perf.intervals, errors: g.errors.map((e) => `[${e.id} ${e.where}] ${e.message}`), quality: config.quality };
      return out;
    },
    part(from, to) {
      const list = [];
      for (let i = from; i < Math.min(to, n); i++) {
        list.push([
          Array.from(rows.subarray(i * F, i * F + F), (v) => Math.round(v * 1000) / 1000),
          Array.from(cost.subarray(i * HOOKS, i * HOOKS + hooks.length), (v) => Math.round(v * 1000) / 1000),
        ]);
      }
      return list;
    },
  });
}

/** Points along the streets for somebody on foot: at the right-hand kerb. */
function onFoot([from, to]) {
  const { world } = window.__game.ctx;
  const { roads } = world;
  const plan = roads.route({ x: from[0], z: from[1] }, { x: to[0], z: to[1] });
  if (!plan) return null;
  const out = [];
  const p = [0, 0, 0];
  for (const de of plan.edges) {
    const e = de >> 1;
    const { length, width } = roads.edges;
    const back = de & 1;
    for (let s = 3; s < length[e] - 3; s += 8) {
      roads.pointAlong(e, back ? length[e] - s : s, p, (back ? -1 : 1) * (width[e] / 2 + 0.8));
      out.push([p[0], p[1]]);
    }
  }
  return out;
}

/**
 * Open the game.
 * @param {object} [o]
 * @param {number} [o.throttle] CPU throttling, 4 by default; from Play on (loading runs at full speed unless `slowStart`)
 * @param {boolean} [o.slowStart] throttle the loading, too
 * @param {boolean} [o.draw] carry the draw calls out
 * @param {boolean} [o.pace] let the pace keeper change tier and knobs (it will: it sees slow frames); default false
 * @param {string} [o.quality] the player's choice of tier; default none: a strong phone's start, `high`
 * @param {'wide'|'tall'} [o.view]
 * @param {number|null} [o.heat] 0 (default): no police heat, whatever the scripted driver runs into
 * @param {number} [o.frames] room for so many frames
 * @param {string[]} [o.flags] more switches for Chromium
 * @param {boolean} [o.passes] carry full-screen passes out although `draw` is false
 */
export async function open({ throttle = 4, slowStart = false, draw = false, pace = false, quality, view = 'wide', heat = 0, frames = 80000, flags = [], manifest = null, passes = false } = {}) {
  const { serve } = await import(pathToFileURL(join(ROOT, 'tools/serve.mjs')).href);
  const { acquire } = await import(new URL('../e2e/lib/semaphore.mjs', import.meta.url).href);
  const undo = process.env.PERF_SLOT === 'held' ? [] : [await acquire('perf.session')];      // held: whoever started us has the slot
  const close = async () => { for (const f of undo.splice(0).reverse()) await f().catch((e) => console.error('cleanup:', e.message)); };
  try {
    const server = await serve();
    undo.push(server.close);
    const browser = await chromium.launch({
      args: ['--enable-precise-memory-info', '--js-flags=--expose-gc', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...flags],
    });
    undo.push(() => browser.close());
    const context = await browser.newContext({ viewport: VIEWS[view], userAgent: IOS, hasTouch: true, isMobile: true, deviceScaleFactor: 1, locale: 'en-GB' });
    context.setDefaultTimeout(400000);
    await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.fulfill({ status: 200, contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: '' }));
    // An isolated page has a clock of 5 µs instead of 100.
    await context.route((url) => url.pathname === '/index.html', async (route) => {
      const r = await route.fetch();
      await route.fulfill({ response: r, headers: { ...r.headers(), 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'credentialless' } });
    });
    if (manifest) {
      await context.route((url) => url.pathname === '/src/systems.manifest.js', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: `export const MANIFEST = ${JSON.stringify(manifest)};` }));
    }
    await context.addInitScript(pageInit, { draw, passes });
    if (quality) await context.addInitScript((q) => localStorage.setItem('marginal.settings', JSON.stringify({ 'core.quality': q })), quality);
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    if (slowStart) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
    const t0 = Date.now();
    await page.goto(server.origin + '/index.html?world=data&lang=en&roam=1', { waitUntil: 'commit' });
    const dead = new Promise((_, no) => { page.on('console', (m) => { if (/dynamically imported module/.test(m.text())) no(new Error(m.text())); }); });
    await Promise.race([dead, page.waitForFunction(() => window.__game && window.__game.ctx.game.phase !== 'loading', null, { polling: 250 })]).catch(async (e) => {
      const where = await page.evaluate(() => [document.getElementById('card-status')?.textContent, document.getElementById('card-percent')?.textContent, window.__game?.errors.map((x) => x.message)]).catch(() => 'the page does not answer');
      throw new Error(`boot: ${JSON.stringify(where)}; ${problems.join('; ')}; ${e.message}`);
    });
    if (await page.evaluate(() => window.__game.ctx.game.phase) !== 'title') throw new Error('boot failed: ' + problems.join('; '));
    const loadMs = Date.now() - t0;
    await page.evaluate(() => window.__game.ready.then(() => null));
    await page.evaluate(instrument, { fields: FIELDS, frames, pace, heat, src: server.origin + '/src/' });
    const session = {
      page, cdp, problems, loadMs, close,
      pid: await rendererPid(browser),
      eval: (fn, arg) => page.evaluate(fn, arg),
      cmd: (name, ...a) => page.evaluate(([n, args]) => Promise.resolve(window.__game.cmd[n](...args)).then((r) => r ?? null), [name, a]),
      status: () => page.evaluate(() => window.__perf.status()),
      metrics: async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value])),
      throttle: (rate) => cdp.send('Emulation.setCPUThrottlingRate', { rate }),
      /** Tap Play. @returns ms from the tap to the first frame in which he moves, and ms until the title is gone */
      async play() {
        await session.throttle(throttle);
        await session.eval(() => {
          const g = window.__game;
          window.__start = { tap: 0, play: 0, moved: 0, clear: 0 };
          const s = window.__start;
          g.ctx.canvas.ownerDocument.addEventListener('touchstart', () => { s.tap ||= performance.now(); }, { capture: true, once: true });
          g.ctx.events.on('core:play', () => { s.play = performance.now(); });
          let from = null;
          g.ctx.input.addProvider({
            poll(input) {
              if (!s.play || s.moved) return;
              input.addAxis('moveY', 1);
              const p = g.ctx.systems.player.position;
              from ||= { x: p.x, z: p.z };
              if (Math.hypot(p.x - from.x, p.z - from.z) > 0.05) s.moved = performance.now();
            },
          });
          window.__perf.record(true);
          window.__perf.begin('start', {});
        });
        await page.locator('#card-menu li:first-child button').first().tap();
        await page.waitForFunction(() => window.__start.moved, null, { polling: 100 });
        await page.waitForFunction(() => getComputedStyle(document.getElementById('card')).display === 'none', null, { polling: 100 });
        return session.eval(() => {
          const s = window.__start;
          return { tapToPlay: s.play - s.tap, tapToMove: s.moved - s.tap };
        });
      },
      onFoot: (from, to) => page.evaluate(onFoot, [from, to]),
      /**
       * One part of the session: `walk` points, or `drive` to `[x, z]` at `speed` km/h; ends on arrival or after `seconds`.
       * @returns status at the end
       */
      async segment(name, o) {
        const { watch, ...rest } = o;
        await session.eval(([n, a]) => window.__perf.begin(n, a), [name, rest]);
        const end = Date.now() + (o.seconds ?? 900) * 1000;
        for (;;) {
          await new Promise((r) => { setTimeout(r, 2000); });
          const s = await session.status();
          if (watch) watch(s);
          if (s.done || Date.now() > end) return s;
        }
      },
      async collect() {
        const head = await session.eval(() => window.__perf.collect());
        head.rows = []; head.cost = [];
        for (let i = 0; i < head.n; i += 4000) {
          for (const [r, c] of await session.eval(([a, b]) => window.__perf.part(a, b), [i, i + 4000])) { head.rows.push(r); head.cost.push(c); }
        }
        return { fields: FIELDS, ...head, problems };
      },
      /**
       * Trace the page until the function returned is called. It gives, in ms of the page clock, `{ frames, gc, tasks }` with rows
       * `[at, wall, cpu, name]`: animation frame callbacks, garbage collections, other tasks over 4 ms. `cpu` leaves out the time in which
       * the main thread was ready but had no processor, so it stays true on a busy machine.
       */
      async trace() {
        await browser.startTracing(page, { categories: ['-*', 'devtools.timeline', 'v8'] });
        return async () => {
          const { traceEvents } = JSON.parse((await browser.stopTracing()).toString());
          const origin = (await session.metrics()).NavigationStart * 1e6;
          const out = { frames: [], gc: [], tasks: [] };
          for (const e of traceEvents) {
            if (e.pid !== session.pid || e.tid !== session.pid || e.ph !== 'X') continue;
            const list = e.name === 'FireAnimationFrame' ? out.frames : e.name === 'MinorGC' || e.name === 'MajorGC' ? out.gc : e.dur > 4000 ? out.tasks : null;
            if (list) list.push([(e.ts - origin) / 1000, e.dur / 1000, (e.tdur ?? e.dur) / 1000, e.name]);
          }
          return out;
        };
      },
      /** Start watching how the main thread of the page is scheduled; the function returned gives `{ ran, waited }` in s since. */
      async contention() {
        const read = async () => (await readFile(`/proc/${session.pid}/task/${session.pid}/schedstat`, 'utf8')).split(' ').map(Number);
        const a = await read();
        return async () => { const b = await read(); return { ran: (b[0] - a[0]) / 1e9, waited: (b[1] - a[1]) / 1e9 }; };
      },
    };
    return session;
  } catch (error) {
    await close();
    throw error;
  }
}

/** The page's process: the child of this browser of type renderer with the most memory. */
async function rendererPid(browser) {
  const cdp = await browser.newBrowserCDPSession();
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
  const list = processInfo.filter((p) => p.type === 'renderer').map((p) => p.id);
  const sizes = await Promise.all(list.map(async (id) => Number((await readFile(`/proc/${id}/statm`, 'utf8').catch(() => '0 0')).split(' ')[1])));
  const pid = list[sizes.indexOf(Math.max(...sizes))];
  await readdir(`/proc/${pid}/task`);
  return pid;
}

// --- arithmetic ------------------------------------------------------------------------

export const quantile = (list, q) => {
  if (!list.length) return NaN;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
export const mean = (list) => list.reduce((a, b) => a + b, 0) / (list.length || 1);
export const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** Column `name` of the frames `[from, to)`. */
export function column(data, name, from = 0, to = data.n) {
  const i = data.fields.indexOf(name);
  return data.rows.slice(from, to).map((r) => r[i]);
}

/** Median, 95th percentile, maximum and mean. */
export const spread = (list) => ({ p50: round(quantile(list, 0.5)), p95: round(quantile(list, 0.95)), p99: round(quantile(list, 0.99)), max: round(list.length ? list.reduce((a, b) => Math.max(a, b)) : NaN), mean: round(mean(list)) });

/** Mean ms a frame by hook over `[from, to)`, dearest first: `[name, mean, p95, max]`. */
export function byHook(data, from = 0, to = data.n, least = 0.02) {
  return data.hooks.map((name, i) => {
    const l = data.cost.slice(from, to).map((c) => c[i] || 0);
    return [name, round(mean(l), 3), round(quantile(l, 0.95), 2), round(l.reduce((a, b) => Math.max(a, b), 0), 1)];
  }).filter((h) => h[1] >= least).sort((a, b) => b[1] - a[1]);
}
