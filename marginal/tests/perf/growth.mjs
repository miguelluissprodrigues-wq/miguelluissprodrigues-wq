/**
 * What accumulates while one plays: a long session of `index.html` on the real map with a tiny canvas and no drawing, that walks and drives
 * the same round again and again with the radio on, and writes one line of counts every ten seconds and one after a garbage collection at each return.
 *   GROWTH_MINUTES=20  GROWTH_ROUNDS=9  GROWTH_TIER=high|low|auto  GROWTH_THROTTLE=4  GROWTH_FAST=1 (frames as fast as they come, 1/30 s each)
 *   GROWTH_SNAP=dir  (heap snapshot at each return)   GROWTH_ALLOC=n (allocation samples after round n)   GROWTH_OUT=file.jsonl
 *   GROWTH_ROOT=dir  (a copy of the project to serve, so that a session does not see edits)   GROWTH_ROUTE=short|town|all  GROWTH_STEP=30 (frames a second of game time with GROWTH_FAST; 0: by the clock, at most 60, without waiting for the compositor of a browser that draws in software)
 *   GROWTH_FRESH=1  (at the end the same place in this page and in a new one, by turns)
 * Not a test of the suite: it asserts nothing. With the processor throttled by the browser a frame of this script takes far longer than the work in it, and
 * nobody has found out why: use `session.mjs` for that. `growth.traffic.mjs` does the drivers and the physics alone, in Node.
 */
import { createRequire } from 'node:module';
import { createWriteStream } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { acquire } from '../e2e/lib/semaphore.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const env = process.env;
const MINUTES = Number(env.GROWTH_MINUTES || 20);
const ROUNDS = Number(env.GROWTH_ROUNDS || 99);
const TIER = env.GROWTH_TIER || 'high';
const THROTTLE = Number(env.GROWTH_THROTTLE || 1);
const FAST = env.GROWTH_FAST === '1';
const ALLOC = Boolean(env.GROWTH_ALLOC);
const out = createWriteStream(env.GROWTH_OUT || '/tmp/growth.jsonl');
const root = env.GROWTH_ROOT ? resolve(env.GROWTH_ROOT) : resolve(new URL('../..', import.meta.url).pathname);
const { serve } = await import(pathToFileURL(root + '/tools/serve.mjs'));
let started = Date.now();
const say = (o) => { const line = JSON.stringify({ at: +((Date.now() - started) / 1000).toFixed(1), ...o }); out.write(line + '\n'); if (o.kind !== 'tick') console.log(line.slice(0, 1200)); };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** In the page before any script: books on listeners, timers, audio nodes and frames; the drawing switched off by `__growth.dry`. */
function books({ fast, rate }) {
  const G = window.__growth = { dry: false, listeners: 0, byType: {}, timers: new Set(), intervals: new Set(), audio: { made: 0, buffers: 0, bufferBytes: 0, byKind: {} }, frames: [], long: [], draws: 0 };
  const seen = new WeakMap();
  const { addEventListener: add, removeEventListener: remove } = EventTarget.prototype;
  const kind = (t) => (t === window ? 'window' : t === document ? 'document' : t?.constructor?.name || '?');
  EventTarget.prototype.addEventListener = function addEventListener(type, fn, o) {
    if (fn) {
      let m = seen.get(this); if (!m) seen.set(this, m = new Map());
      const k = type + (o === true || o?.capture ? '!' : ''); let s = m.get(k); if (!s) m.set(k, s = new Set());
      if (!s.has(fn)) { s.add(fn); const n = `${kind(this)}:${type}`; G.byType[n] = (G.byType[n] || 0) + 1; G.listeners++; }
    }
    return add.call(this, type, fn, o);
  };
  EventTarget.prototype.removeEventListener = function removeEventListener(type, fn, o) {
    const s = seen.get(this)?.get(type + (o === true || o?.capture ? '!' : ''));
    if (s?.delete(fn)) { G.byType[`${kind(this)}:${type}`]--; G.listeners--; }
    return remove.call(this, type, fn, o);
  };
  const st = window.setTimeout; const ct = window.clearTimeout; const si = window.setInterval; const ci = window.clearInterval;
  window.setTimeout = (fn, ms, ...a) => { const id = st(() => { G.timers.delete(id); fn(...a); }, ms); G.timers.add(id); return id; };
  window.clearTimeout = (id) => { G.timers.delete(id); ct(id); };
  window.setInterval = (fn, ms, ...a) => { const id = si(fn, ms, ...a); G.intervals.add(id); return id; };
  window.clearInterval = (id) => { G.intervals.delete(id); ci(id); };
  const B = BaseAudioContext.prototype;
  G.alive = new Map(); const gone = new FinalizationRegistry((k) => G.alive.set(k, G.alive.get(k) - 1));
  for (const name of Object.getOwnPropertyNames(B).filter((n) => /^create/.test(n))) {
    const f = B[name];
    B[name] = function made(...a) {
      const r = f.apply(this, a); const k = name.slice(6);
      G.audio.byKind[k] = (G.audio.byKind[k] || 0) + 1; G.audio.made++;
      if (r && typeof r === 'object') { G.alive.set(k, (G.alive.get(k) || 0) + 1); gone.register(r, k); }
      return r;
    };
  }
  // Drawing off: everything else, uploads included, goes on.
  const P = WebGL2RenderingContext.prototype;
  for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements', 'clear', 'blitFramebuffer', 'generateMipmap']) {
    const f = P[n]; P[n] = function draw(a, b, c, d, e, g, h, i, j, k) { G.draws++; if (!G.dry) f.call(this, a, b, c, d, e, g, h, i, j, k); };
    if (n === 'drawElements') P[n] = function drawElements(a, b, c, d) { G.draws++; if (!G.dry) f.call(this, a, b, c, d); };
    if (n === 'drawArrays') P[n] = function drawArrays(a, b, c) { G.draws++; if (!G.dry) f.call(this, a, b, c); };
    if (n === 'drawElementsInstanced') P[n] = function drawElementsInstanced(a, b, c, d, e) { G.draws++; if (!G.dry) f.call(this, a, b, c, d, e); };
    if (n === 'drawArraysInstanced') P[n] = function drawArraysInstanced(a, b, c, d) { G.draws++; if (!G.dry) f.call(this, a, b, c, d); };
    if (n === 'drawRangeElements') P[n] = function drawRangeElements(a, b, c, d, e, g) { G.draws++; if (!G.dry) f.call(this, a, b, c, d, e, g); };
    if (n === 'clear' || n === 'generateMipmap') P[n] = function one(a) { if (!G.dry) f.call(this, a); };
  }
  // Storage that WebGL was asked for and that was not given back, by object; and the memory of WebAssembly.
  const live = new Map(); let buf = {}; let tex = null; const wasm = [];
  const BYTES = { 0x8229: 1, 0x822D: 2, 0x822E: 4, 0x822B: 2, 0x822F: 4, 0x8230: 8, 0x8051: 3, 0x8058: 4, 0x8C43: 4, 0x8C41: 3, 0x881A: 8, 0x8814: 16, 0x8C3A: 4, 0x81A5: 2, 0x81A6: 4, 0x8CAC: 4, 0x88F0: 4, 0x8CAD: 8, 0x1908: 4, 0x1907: 3, 0x1903: 1, 0x8236: 4, 0x8D70: 16, 0x8D7C: 4, 0x8232: 1, 0x8056: 2, 0x8059: 4, 0x8C3E: 4 };
  const patch = (name, make) => { const f = P[name]; P[name] = make(f); };
  patch('bindBuffer', (f) => function bindBuffer(t, o) { buf[t] = o; f.call(this, t, o); });
  patch('bindTexture', (f) => function bindTexture(t, o) { if (o) tex = o; f.call(this, t, o); });
  for (const n of ['deleteBuffer', 'deleteTexture', 'deleteRenderbuffer']) patch(n, (f) => function gone1(o) { live.delete(o); f.call(this, o); });
  const levels = (n, w, h, d, b) => { let s = 0; for (let i = 0; i < n; i++) s += Math.max(w >> i, 1) * Math.max(h >> i, 1) * d * b; return s; };
  patch('texStorage2D', (f) => function texStorage2D(t, n, c, w, h) { live.set(tex, levels(n, w, h, t === 0x8513 ? 6 : 1, BYTES[c] || 4)); f.call(this, t, n, c, w, h); });
  patch('texStorage3D', (f) => function texStorage3D(t, n, c, w, h, d) { live.set(tex, levels(n, w, h, d, BYTES[c] || 4)); f.call(this, t, n, c, w, h, d); });
  const instantiate = WebAssembly.instantiate; WebAssembly.instantiate = (...a) => instantiate.apply(WebAssembly, a).then((r) => { for (const v of Object.values((r.instance || r).exports)) if (v instanceof WebAssembly.Memory) wasm.push(v); return r; });
  G.gl = () => { const o = { buffers: 0, textures: 0, nBuffers: 0, nTextures: 0 }; for (const [k, b] of live) { const q = k instanceof WebGLBuffer ? 'uffers' : 'extures'; o[(q === 'uffers' ? 'b' : 't') + q] += b; o['n' + (q === 'uffers' ? 'B' : 'T') + q]++; } o.buffers = Math.round(o.buffers / 104857.6) / 10; o.textures = Math.round(o.textures / 104857.6) / 10; return o; };
  G.wasm = () => Math.round(wasm.reduce((s, m) => s + m.buffer.byteLength, 0) / 104857.6) / 10;
  // What goes to the GPU: bytes of buffers and textures since the start, and the largest in one frame.
  G.up = { buffer: 0, texture: 0, calls: 0, frame: 0, most: 0 };
  const PIXEL = { 0x1908: 4, 0x8D99: 4, 0x1907: 3, 0x8227: 2, 0x1903: 1, 0x8D94: 1 };
  const gave = (k, n) => { G.up[k] += n; G.up.frame += n; G.up.calls++; };
  const sub = P.bufferSubData; P.bufferSubData = function bufferSubData(t, at, d, o, n) { gave('buffer', d ? (n ? n * (d.BYTES_PER_ELEMENT || 1) : d.byteLength - (o || 0) * (d.BYTES_PER_ELEMENT || 1)) : 0); if (o === undefined) sub.call(this, t, at, d); else sub.call(this, t, at, d, o, n || 0); };
  const whole = P.bufferData; P.bufferData = function bufferData(t, d, u) { live.set(buf[t], typeof d === 'number' ? d : d?.byteLength || 0); gave('buffer', typeof d === 'number' ? 0 : d?.byteLength || 0); whole.call(this, t, d, u); };
  for (const [n, w, f] of [['texSubImage2D', [4, 5], 6], ['texSubImage3D', [5, 6, 7], 8]]) { const g = P[n]; P[n] = function sub3(...a) { gave('texture', a.length > f + 1 ? w.reduce((x, i) => x * a[i], PIXEL[a[f]] || 4) : (a[a.length - 1]?.width || 0) * (a[a.length - 1]?.height || 0) * 4); g.apply(this, a); }; }
  const get = P.getExtension;
  P.getExtension = function getExtension(name) {
    const x = get.call(this, name);
    if (x && name === 'WEBGL_multi_draw' && !x.__dry) {
      x.__dry = true;
      for (const n of ['multiDrawElementsWEBGL', 'multiDrawArraysWEBGL', 'multiDrawElementsInstancedWEBGL', 'multiDrawArraysInstancedWEBGL']) { const f = x[n]; x[n] = function multi(...a) { G.draws++; if (!G.dry) f.apply(x, a); }; }
    }
    return x;
  };
  // Frames: real ones, or one after another without a pause, each a thirtieth of a second later than the last.
  const raf = window.requestAnimationFrame.bind(window);
  let clock = 0; const channel = new MessageChannel(); let queue = [];
  const during = (fn, now) => { const t = performance.now(); G.up.frame = 0; fn(now); G.up.most = Math.max(G.up.most, G.up.frame); const ms = performance.now() - t; G.frames.push(ms); };
  G.hold = false; G.go1 = () => { G.hold = false; if (queue.length) channel.port2.postMessage(0); };
  channel.port1.onmessage = () => { if (G.hold) return; if (!rate && performance.now() - clock < 15.5) { setTimeout(() => channel.port2.postMessage(0), 2); return; } const list = queue; queue = []; clock = rate ? clock + 1000 / rate : performance.now(); for (const fn of list) during(fn, clock); };
  window.requestAnimationFrame = (fn) => {
    if (!fast || !G.dry) return raf((now) => { clock = now; during(fn, now); });
    queue.push(fn); if (queue.length === 1) channel.port2.postMessage(0); return 0;
  };
}

/** In the page after Play: the player's hands, and everything that can be counted. */
function hands() {
  const g = window.__game; const G = window.__growth; const { ctx } = g; const S = ctx.systems;
  const ID = { x: 0, z: 0 };
  G.where = () => { const s = g.cmd['player.state'](); return { x: Math.round(s.x), z: Math.round(s.z), speed: s.speed, vehicle: s.vehicle?.type || null, state: s.state, health: s.health }; };
  /** Walk towards points of a street, a little to the right of the lane. */
  G.stroll = async (to) => {
    const { laneRoute } = await import('/src/vehicles/autodrive.js'); const p = S.player.position;
    const l = laneRoute(ctx.world, { x: p.x, z: p.z }, to) || [[p.x, p.z], [to.x, to.z]];
    G.path = { line: l.filter((_, i) => i % 2 === 0), i: 0, still: 0, x: p.x, z: p.z }; return l.length;
  };
  G.stride = () => {
    const w = G.path; const p = S.player.position; if (!w) return true;
    while (w.i < w.line.length - 1 && Math.hypot(w.line[w.i][0] - p.x, w.line[w.i][1] - p.z) < 5) w.i++;
    if (w.i >= w.line.length - 1) return true;
    const d = Math.hypot(p.x - w.x, p.z - w.z); w.x = p.x; w.z = p.z; w.still = d < 0.3 ? w.still + 1 : 0;
    let yaw = Math.atan2(w.line[w.i][0] - p.x, -(w.line[w.i][1] - p.z)); if (w.still > 4) yaw += (w.still % 8 < 4 ? 1.4 : -1.4);
    if (w.still > 24) { w.i++; w.still = 0; g.cmd['player.place'](w.line[w.i][0], w.line[w.i][1]); }
    g.cmd['player.look'](yaw, -0.12); return false;
  };
  G.car = () => { const v = S.freedrive.bring('hatch_a', { quiet: true, ground: true }) || S.freedrive.waiting; return v ? (g.cmd['player.enter'](v.id, true), v.id) : null; };
  G.driving = null;
  G.go = (x, z, speed) => {
    const car = S.player.vehicle; if (!car) return false;
    if (G.driving?.vehicle !== car || !G.driving.alive) { G.driving?.release?.(); G.driving = S.traffic.spawnScripted(car, { driver: car.driver }); }
    G.arrived = null; G.driving.driveTo({ x, z }, { speed, lawful: false }).then((ok) => { G.arrived = ok; }); return true;
  };
  G.stop = () => { const d = G.driving; G.driving = null; if (d) { const v = d.vehicle; d.stop?.(); const who = v.driver; d.release(); if (v.driver !== who) v.driver = who; if (S.player.vehicle === v) v.owner = 'player'; } };
  G.pct = (list, q) => (list.length ? list[Math.min(list.length - 1, Math.floor(list.length * q))] : 0);
  const spare = (f) => { try { return f(); } catch (e) { return 'x:' + e.message; } };
  const bytesOf = (root) => { const s = new Set(); let n = 0; let o = 0; let geo = 0; const add = (a) => { const r = a && (a.isInterleavedBufferAttribute ? a.data.array : a.array); if (r && !s.has(r)) { s.add(r); n += r.byteLength; } }; root.traverse((m) => { o++; const q = m.geometry; if (q) { geo++; for (const k in q.attributes) add(q.attributes[k]); add(q.index); } add(m.instanceMatrix); add(m.instanceColor); }); return { mb: Math.round(n / 104857.6) / 10, objects: o, meshes: geo }; };
  /** Milliseconds of a fixed piece of arithmetic, best of seven: how fast is the machine just now? */
  G.speed = () => { let best = 1e9; for (let k = 0; k < 7; k++) { const t = performance.now(); let x = 1; for (let i = 0; i < 400000; i++) x = Math.imul(x, 1664525) + 1013904223 | 0; const d = performance.now() - t; if (x !== 0.5 && d < best) best = d; } return +best.toFixed(3); };
  G.sample = () => {
    const t0 = performance.now(); const { memory: m } = performance; const { gfx, scheduler, stream, scene, time } = ctx; const f = G.frames.sort((a, b) => a - b); G.frames = [];
    const st = gfx.stats(); const seen = new Set(); let objects = 0; const roots = {};
    for (const c of scene.children) { const b = bytesOf(c); objects += b.objects; const k = c.name || c.type; const r = roots[k] ||= { mb: 0, objects: 0 }; r.mb = Math.round((r.mb + b.mb) * 10) / 10; r.objects += b.objects; }
    const tracked = {}; for (const [k, b] of gfx._tracked) { const id = k.split(/[.:]/)[0]; tracked[id] = Math.round(((tracked[id] || 0) + b / 1048576) * 100) / 100; }
    const labels = {}; for (const j of scheduler._queue) labels[j.label] = (labels[j.label] || 0) + 1;
    let events = 0; for (const l of ctx.events._handlers.values()) events += l.length;
    const world = S.physics.world; const T = spare(() => S.traffic.stats()); const au = spare(() => S.audio.stats()); const ra = spare(() => S.radio.stats());
    const ms = g.stats().ms; const batches = {};
    for (const id of ['buildings', 'streets']) { const c = spare(() => g.cmd[id + '.count']()); for (const k in c) if (c[k]?.compactions !== undefined) batches[`${id}.${k}`] = [c[k].pieces, c[k].free, Math.round(c[k].vertices / 1000), Math.round(c[k].capacity / 1000), c[k].compactions, c[k].growths]; }
    const up = { buffer: Math.round(G.up.buffer / 104857.6) / 10, texture: Math.round(G.up.texture / 104857.6) / 10, calls: G.up.calls, most: Math.round(G.up.most / 104857.6) / 10 }; G.up.most = 0;
    const r = {
      speed1: G.speed(), ...G.where(), game: Math.round(time.now), clock: +time.clock.toFixed(2), tier: ctx.config.quality, frames: f.length, med: +G.pct(f, 0.5).toFixed(1), p95: +G.pct(f, 0.95).toFixed(1), worst: +(f[f.length - 1] || 0).toFixed(0), draws: G.draws, up, batches,
      heap: m ? Math.round(m.usedJSHeapSize / 104857.6) / 10 : 0, wasm: G.wasm(), gl: G.gl(),
      gpuMB: st.gpuMB, geometries: st.geometries, textures: st.textures, programs: st.programs, tracked, roots, objects,
      bodies: world.bodies.len(), colliders: world.colliders.len(), quads: S.physics.stats().quadrants, tiles: stream.active.size,
      vehicles: S.vehicles.list.length, owners: S.vehicles.list.reduce((o, v) => { const k = String(v.owner?.id || v.owner || (v.agent ? 'agent' : 'none')); o[k] = (o[k] || 0) + 1; return o; }, {}),
      people: S.characters?.list?.length ?? spare(() => g.cmd['characters.stats']?.()), traffic: T, audio: au, radio: { station: ra.station, voices: ra.voices, nodes: ra.nodes, samples: ra.samples, mb: ra.megabytes, pending: ra.pending, missing: ra.missing, played: ra.played, skipped: ra.skipped },
      nodesAlive: Object.fromEntries(G.alive), madeAudio: G.audio.made, queue: scheduler.pending, labels, events, listeners: G.listeners, timers: G.timers.size, intervals: G.intervals.size, dom: document.getElementsByTagName('*').length, ms, errors: g.errors.length,
    };
    r.cost = +(performance.now() - t0).toFixed(1); G.frames = []; return r;
  };
  /** Sizes of every list, map, set and typed array that can be reached from `ctx` by plain properties. */
  G.census = () => {
    const sizes = new Map(); const seen = new Set([window, document]); const stack = [[ctx, 'ctx', 0]]; let n = 0;
    while (stack.length && n < 3e6) {
      const [o, path, depth] = stack.pop(); if (!o || typeof o !== 'object' && typeof o !== 'function' || seen.has(o)) continue; seen.add(o); n++;
      if (o instanceof Node || depth > 14) continue;
      const put = (k) => sizes.set(path, (sizes.get(path) || 0) + k);
      if (ArrayBuffer.isView(o)) { sizes.set(path + ' B', (sizes.get(path + ' B') || 0) + o.byteLength); continue; }
      if (Array.isArray(o)) { put(o.length); for (let i = 0; i < o.length && i < 20000; i++) if (o[i] && typeof o[i] === 'object') stack.push([o[i], path + '[]', depth + 1]); continue; }
      if (o instanceof Map) { put(o.size); for (const [k, v] of o) { if (v && typeof v === 'object') stack.push([v, path + '{}', depth + 1]); if (k && typeof k === 'object') stack.push([k, path + '{k}', depth + 1]); } continue; }
      if (o instanceof Set) { put(o.size); for (const v of o) if (v && typeof v === 'object') stack.push([v, path + '{}', depth + 1]); continue; }
      const props = Object.getOwnPropertyDescriptors(o); for (const k in props) { const d = props[k]; if ('value' in d && d.value && (typeof d.value === 'object')) stack.push([d.value, path + '.' + (/^\d|_\d/.test(k) ? '#' : k), depth + 1]); }
    }
    return [...sizes].filter(([, v]) => v > 8);
  };
}

const release = env.GROWTH_HELD ? async () => {} : await acquire('perf.growth');
const server = await serve({});
const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc', '--autoplay-policy=no-user-gesture-required', '--disable-frame-rate-limit'.slice(0, 0) || '--mute-audio'] });
let closing = false;
const close = async () => { if (closing) return; closing = true; await browser.close().catch(() => {}); await server.close(); await release(); out.end(); };
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { close().then(() => process.exit(1)); });
try {
  const auto = TIER === 'auto';
  const context = await browser.newContext(auto
    ? { viewport: { width: 430, height: 932 }, screen: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' }
    : { viewport: { width: 640, height: 360 } });
  context.setDefaultTimeout(600000);
  await context.route(/^https:\/\/fonts\./, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await context.addInitScript(books, { fast: FAST, rate: Number(env.GROWTH_STEP || 30) });
  const page = await context.newPage();
  page.on('pageerror', (e) => say({ kind: 'pageerror', text: String(e.stack || e).slice(0, 400) }));
  page.on('console', (m) => { if (m.type() === 'error') say({ kind: 'console', text: m.text().slice(0, 300) }); });
  page.on('crash', () => say({ kind: 'crash' }));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable'); await cdp.send('HeapProfiler.enable');
  await page.goto(`${server.origin}/index.html?world=data&lang=en&roam=1${auto ? '' : '&quality=' + TIER}`);
  await page.waitForFunction(() => window.__game?.ctx.game.phase === 'title', null, { timeout: 600000 });
  started = Date.now(); say({ kind: 'title' });
  await page.locator('#card-menu li:first-child button').click();
  await page.waitForSelector('#card', { state: 'hidden' });
  await page.setViewportSize(auto ? { width: 96, height: 54 } : { width: 96, height: 54 });
  await page.evaluate(hands);
  await page.evaluate(() => { window.__growth.dry = true; });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  const G = (fn, arg) => page.evaluate(fn, arg);
  const cpu = async () => { const { metrics } = await cdp.send('Performance.getMetrics'); const m = Object.fromEntries(metrics.map((x) => [x.name, x.value])); return { nodes: m.Nodes, js: m.JSEventListeners, script: +m.ScriptDuration.toFixed(1), task: +m.TaskDuration.toFixed(1), docs: m.Documents }; };
  let last = 0; let round = 0;
  const tick = async (stage, force) => {
    if (!force && Date.now() - last < 10000) return;
    last = Date.now(); const s = await G(() => window.__growth.sample()); say({ kind: 'tick', round, stage, ...s, cdp: await cpu() });
  };
  const collect = async (stage) => {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
    const h = await cdp.send('Runtime.getHeapUsage'); const s = await G(() => window.__growth.sample());
    say({ kind: 'visit', round, stage, live: +(h.usedSize / 1048576).toFixed(2), buffers: +((h.backingStorageSize || 0) / 1048576).toFixed(2), embedder: +((h.embedderHeapUsedSize || 0) / 1048576).toFixed(2), ...s, cdp: await cpu() });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  };
  /** Always the same place, hour and view; the queue empty. */
  const comeBack = async (stage) => {
    await G(() => { const g = window.__game; window.__growth.stop(); if (g.ctx.systems.player.vehicle) g.cmd['player.leave'](); });
    await sleep(3000);
    // By the clock and with a slow processor a teleport, which waits for the whole ring, takes minutes: there he is only put back.
    await G(async (wait) => { const g = window.__game; if (wait) await g.teleport(139, -45, -2.81); else g.cmd['player.place'](139, -45, -2.81); g.setTime(17); g.setWeather('clear'); }, FAST && env.GROWTH_STEP !== '0');
    const t = Date.now(); do { await sleep(500); await tick(stage); } while (Date.now() - t < 60000 && await G(() => window.__game.ctx.scheduler.pending) > 0);
    await sleep(6000); await tick(stage, true); await collect(stage);
    if (env.GROWTH_CENSUS === '1') out.write(JSON.stringify({ kind: 'census', round, list: await G(() => window.__growth.census()) }) + '\n');
    if (env.GROWTH_SNAP) await snapshot(`${env.GROWTH_SNAP}/r${round}.heapsnapshot`);
  };
  const snapshot = async (file) => {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const w = createWriteStream(file); const on = ({ chunk }) => w.write(chunk); cdp.on('HeapProfiler.addHeapSnapshotChunk', on);
    await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false, captureNumericValue: false }); cdp.off('HeapProfiler.addHeapSnapshotChunk', on); await new Promise((r) => { w.end(r); });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE }); say({ kind: 'snapshot', file });
  };
  const left = () => started + MINUTES * 60000 - Date.now();
  const walk = async (to, seconds) => {
    await G((p) => window.__growth.stroll(p), to); await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW');
    const t = await G(() => window.__game.ctx.time.now);
    for (;;) { await sleep(FAST ? 40 : 250); const [done, now] = await G(() => [window.__growth.stride(), window.__game.ctx.time.now]); await tick('walk'); if (done || now - t > seconds || left() < 0) break; }
    await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
  };
  const drive = async (name, x, z, speed) => {
    if (!await G((a) => window.__growth.go(...a), [x, z, speed])) { say({ kind: 'note', text: 'no car for ' + name }); return; }
    let still = 0; let again = 0; const t0 = Date.now(); let was = await G(() => window.__growth.where()); const from = await G(() => window.__game.ctx.time.now); let metres = 0;
    for (;;) {
      await sleep(FAST ? 200 : 1000); await tick('drive ' + name);
      const [a, w, now] = await G(() => [window.__growth.arrived, window.__growth.where(), window.__game.ctx.time.now]); metres += Math.hypot(w.x - was.x, w.z - was.z); still = Math.hypot(w.x - was.x, w.z - was.z) < 1 ? still + 1 : 0; was = w;
      if (a === false && now - from < 450 && again++ < 6) {                          // the car is a wreck: another one
        say({ kind: 'note', text: `lost the car on the way to ${name}`, ...w }); await G(() => { window.__growth.stop(); window.__game.cmd['freedrive.bring']('hatch_a'); window.__game.cmd['freedrive.reset'](); }); await sleep(2500);
        await G((q) => window.__growth.go(...q), [x, z, speed]); still = 0; continue;
      }
      if (a !== null || left() < 0 || now - from > 500) { say({ kind: 'leg', name, arrived: a, metres: Math.round(metres), game: Math.round(now - from), real: Math.round((Date.now() - t0) / 1000), ...w }); break; }
      if (!w.vehicle || w.state === 'dead' || still > 25) {                     // wrecked, thrown out or stuck: as the menu would put him right
        say({ kind: 'note', text: `stuck on the way to ${name}`, ...w }); await G(() => { window.__growth.stop(); window.__game.cmd['freedrive.reset'](); }); await sleep(2000);
        if (!await G((q) => window.__growth.go(...q), [x, z, speed])) break; still = 0;
      }
    }
  };
  await comeBack('first');
  while (left() > 0 && round < ROUNDS) {
    round++;
    await walk({ x: -13, z: 188 }, Number(env.GROWTH_WALK || 75));
    say({ kind: 'note', text: 'car ' + await G(() => window.__growth.car()) }); await sleep(1500);
    if (await G(() => !window.__game.ctx.systems.player.vehicle)) await G(() => { window.__game.cmd['freedrive.reset'](); }); await sleep(1500);
    await G((n) => { const r = window.__game.ctx.systems.radio; const l = r.stations(); r.tune(l[n % l.length].id); }, round - 1);
    for (const [n, x, z, v] of (env.GROWTH_ROUTE === 'short' ? [['out', 1050, -369, 80], ['back', 139, -45, 80]] : [['estoril', 1911, -475, 90], ['saojoao', 2560, -185, 90], ['station', 139, -45, 90]])) if (left() > 0) await drive(n, x, z, v);
    if (!['town', 'short'].includes(env.GROWTH_ROUTE)) for (const [n, x, z, v] of [['birre', -1751, -1425, 80], ['a5west', -1700, -2465, 90], ['a5east', -199, -3008, 125], ['home', 139, -45, 80]]) if (left() > 0) await drive(n, x, z, v);
    await comeBack('return');
    if (ALLOC && round === (Number(env.GROWTH_ALLOC) || 1)) await alloc();
  }
  /** What is allocated, by function, garbage included: standing still for 25 s, then driving for a minute. Jobs of the scheduler apart. */
  async function alloc() {
    await sleep(2000); await sampled('standing', 25000);
    await G(() => { window.__game.cmd['freedrive.reset'](); }); await sleep(2000); await G(() => window.__growth.go(1911, -475, 80)); await sleep(5000); await sampled('driving', 60000);
    await G(() => { window.__growth.stop(); });
  }
  async function sampled(what, ms) {
    const frame = () => G(() => window.__game.ctx.time.frame); const f0 = await frame();
    await cdp.send('HeapProfiler.startSampling', { samplingInterval: 8192, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    await sleep(ms); const { profile } = await cdp.send('HeapProfiler.stopSampling'); const frames = await frame() - f0; const sum = { game: 0, jobs: 0, harness: 0 }; const by = new Map(); const area = new Map();
    const visit = (n, mine, zone, job) => {
      const c = n.callFrame; const u = (c.url || '').replace(/^.*?\/(src|node_modules)\//, '$1/').replace(/\?.*/, ''); const inside = /^(src|node_modules)\//.test(u);
      if (inside && /^src\//.test(u)) mine = `${c.functionName || '(anon)'} ${u.slice(4)}:${c.lineNumber + 1}`;
      if (/scheduler\.js/.test(u) && c.functionName === '_slice') job = true;
      if (/^src\/(?!core\/(loop|systems|scheduler|events)|main)/.test(u) && !zone) zone = u.split('/').slice(1, 3).join('/');
      if (inside) mine ??= u; else if (!mine || (!inside && c.url === '' && c.functionName && !c.functionName.startsWith('('))) { sum.harness += n.selfSize; for (const q of n.children) visit(q, mine, zone, job); return; }
      if (n.selfSize) { sum[job ? 'jobs' : 'game'] += n.selfSize; const k = (job ? 'job ' : '') + mine; by.set(k, (by.get(k) || 0) + n.selfSize); const z = (job ? 'job ' : '') + (zone || 'core'); area.set(z, (area.get(z) || 0) + n.selfSize); }
      for (const q of n.children) visit(q, mine, zone, job);
    };
    visit(profile.head, null, null, false); const per = (v) => +(v / frames / 1024).toFixed(2); const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([q, v]) => [q, per(v)]);
    say({ kind: 'alloc', what, frames, gameKB: per(sum.game), jobsKB: per(sum.jobs), harnessKB: per(sum.harness), areas: top(area, 16) }); out.write(JSON.stringify({ kind: 'allocFunctions', what, by: top(by, 60) }) + '\n');
  }
  // What Rapier's own bookkeeping after every step costs (`World.mapNewSoftBodies`: every body and collider asked, for soft bodies the game does not have).
  if (THROTTLE > 1) {
    const sum = { as: [], without: [] };
    for (let i = 0; i < 8; i++) {
      const way = i % 2 ? 'without' : 'as';
      await G((w) => { const { world } = window.__game.ctx.systems.physics; if (w === 'without') world.mapNewSoftBodies = () => {}; else delete world.mapNewSoftBodies; window.__growth.frames = []; window.__growth.t = [window.__game.ctx.time.now, performance.now()]; }, way);
      await sleep(10000);
      sum[way].push(await G(() => { const { frames: f, t, pct } = window.__growth; f.sort((a, b) => a - b); const s = window.__game.ctx.systems.physics.stats(); return { frames: f.length, med: +pct(f, 0.5).toFixed(1), p95: +pct(f, 0.95).toFixed(1), worst: +f[f.length - 1].toFixed(0), step: s.stepMs, colliders: s.colliders, gamePerSecond: +((window.__game.ctx.time.now - t[0]) / ((performance.now() - t[1]) / 1000)).toFixed(2) }; }));
    }
    await G(() => { delete window.__game.ctx.systems.physics.world.mapNewSoftBodies; }); say({ kind: 'softBodies', throttle: THROTTLE, ...sum });
  }
  // The same place in the page that has played and in a new one, by turns: is the old one slower?
  if (env.GROWTH_FRESH) {
    const fresh = await context.newPage(); await G(() => { window.__growth.hold = true; });
    await fresh.goto(page.url()); await fresh.waitForFunction(() => window.__game?.ctx.game.phase === 'title', null, { timeout: 600000 }); await fresh.setViewportSize({ width: 640, height: 360 });
    await fresh.locator('#card-menu li:first-child button').click(); await fresh.waitForSelector('#card', { state: 'hidden' }); await fresh.setViewportSize({ width: 96, height: 54 });
    await fresh.evaluate(hands); await fresh.evaluate(() => { window.__growth.dry = true; }); await sleep(45000);
    const all = { old: page, fresh }; const got = { old: [], fresh: [] };
    for (const p of Object.values(all)) { await p.evaluate(() => { window.__growth.go1(); }); await p.evaluate(async () => { const g = window.__game; await g.teleport(139, -45, -2.81); g.setTime(17); g.cmd['traffic.force'](45); }); await sleep(25000); await p.evaluate(() => { window.__growth.hold = true; }); }
    for (let i = 0; i < 12; i++) {
      const k = i % 2 ? 'fresh' : 'old'; const p = all[k]; await p.evaluate(() => { window.__growth.go1(); }); await sleep(1500); await p.evaluate(() => { window.__growth.frames = []; }); await sleep(12000);
      got[k].push(await p.evaluate(() => { const o = window.__growth.sample(); window.__growth.hold = true; return { machine: o.speed1, frames: o.frames, med: o.med, p95: o.p95, worst: o.worst, heap: o.heap, vehicles: o.vehicles, colliders: o.colliders, objects: o.objects, geometries: o.geometries, ms: Object.fromEntries(Object.entries(o.ms).filter(([, v]) => v > 0.2)) }; }));
    }
    say({ kind: 'fresh', ...got });
  }
  if (env.GROWTH_END) say({ kind: 'end', value: await page.evaluate(env.GROWTH_END) });
} catch (e) { say({ kind: 'failed', text: String(e.stack).slice(0, 1500) }); process.exitCode = 1; } finally { await close(); }
