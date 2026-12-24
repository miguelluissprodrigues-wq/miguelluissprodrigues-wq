import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameLoop } from '../../src/core/loop.js';
import { createTime } from '../../src/core/time.js';
import { SystemHost } from '../../src/core/systems.js';
import { Game } from '../../src/core/game.js';
import { EventBus } from '../../src/core/events.js';
import { Input } from '../../src/core/input/index.js';

const H = 1 / 60;

/** A context with recording fakes around the real loop, host, game and input. */
async function rig(modules, registry) {
  const log = [];
  const errors = [];
  const events = new EventBus();
  const ctx = {
    events, systems: {}, time: createTime(), scene: null, t: (k) => k,
    debug: { error: (id, e, where) => errors.push([id, where, e.message]), cam: { pose: { x: 1, z: 2, yaw: 3 } } },
  };
  ctx.input = new Input({ events });
  const host = new SystemHost(ctx, registry || Object.keys(modules).map((id) => ({ id, path: id })), async (path) => {
    if (!modules[path]) throw new Error('404 ' + path);
    return { default: modules[path] };
  });
  ctx.game = new Game(ctx, host);
  const gfx = {
    beginFrame() {}, syncCamera: () => log.push('camera'), refresh: () => log.push('uniforms'), render: () => log.push('render'),
  };
  const poll = ctx.input.poll.bind(ctx.input);
  ctx.input.poll = (rdt) => { log.push('input'); poll(rdt); };
  const loop = new FrameLoop({
    time: ctx.time, input: ctx.input, systems: host, gfx, stream: { update: () => log.push('stream') },
    scheduler: { run: (ms) => log.push('jobs ' + ms) }, budget: () => 4, afterLateUpdate: () => log.push('unpin'),
  });
  return { ctx, host, loop, log, errors };
}

const recorder = (id, log, extra = {}) => () => ({
  id,
  fixedUpdate: (h) => log().push(`${id}.fixed ${h === H}`),
  postPhysics: () => log().push(id + '.post'),
  update: () => log().push(id + '.update'),
  lateUpdate: () => log().push(id + '.late'),
  frame: () => log().push(id + '.frame'),
  preRender: (dt) => log().push(`${id}.pre ${dt > 0}`),
  ...extra,
});

test('frame order is exactly DESIGN 4.2', async () => {
  let r;
  const log = () => r.log;
  r = await rig({
    physics: recorder('physics', log, { step: () => log().push('step') }),
    b: recorder('b', log),
  });
  await r.host.load(['b', 'physics']);
  await r.host.init();
  const fixed = ['physics.fixed true', 'b.fixed true', 'step', 'physics.post', 'b.post'];
  const running = (n) => ['input', 'stream', ...Array(n).fill(fixed).flat(),
    'physics.update', 'b.update', 'physics.late', 'b.late', 'unpin',
    'physics.frame', 'b.frame', 'camera', 'physics.pre true', 'b.pre true', 'uniforms'];
  r.loop.frame(H);
  assert.deepEqual(r.log, [...running(1), 'render', 'jobs 4']);
  r.log.length = 0;
  r.loop.advance(2 * H);
  assert.deepEqual(r.log, running(2));

  const release = r.ctx.game.pause('menu');
  r.log.length = 0;
  r.loop.frame(H);
  assert.deepEqual(r.log, ['input', 'stream', 'physics.frame', 'b.frame', 'camera', 'physics.pre false', 'b.pre false',
    'uniforms', 'render', 'jobs 4']);
  assert.equal(r.ctx.time.dt, 0);
  assert.equal(r.ctx.time.realDt, H);
  release();
  r.log.length = 0;
  r.loop.advance(H);
  assert.deepEqual(r.log, running(1));
  assert.deepEqual(r.errors, []);
});

test('fixed steps: one per 1/60 step, at most 2, alpha in between, slow motion', async () => {
  let steps = 0;
  const r = await rig({ a: () => ({ id: 'a', fixedUpdate: () => steps++ }) });
  await r.host.load(['a']);
  await r.host.init();
  for (let i = 0; i < 600; i++) r.loop.advance(H);
  assert.equal(steps, 600);
  steps = 0;
  const t0 = r.ctx.time.now;
  r.loop.advance(3);                              // a hiccup: 0.1 s of the clock at most, 3 steps at most
  assert.equal(steps, 3);
  assert.equal(r.ctx.time.realDt, 0.1);
  assert.ok(Math.abs(r.ctx.time.dt - 3 * H) < 1e-12 && Math.abs(r.ctx.time.now - t0 - 3 * H) < 1e-9, 'update and the clock of the game go no further than the steps');
  r.loop.advance(0);
  assert.ok(steps <= 3);
  r.ctx.time.scale = 0.25;
  steps = 0;
  for (let i = 0; i < 40; i++) {
    r.loop.advance(H);
    assert.ok(r.ctx.time.alpha >= 0 && r.ctx.time.alpha <= 1);
  }
  assert.ok(Math.abs(steps - 10) <= 1);
  steps = 0;
  r.ctx.time.scale = 1;
  for (let i = 0; i < 144; i++) r.loop.advance(1 / 144);
  assert.ok(Math.abs(steps - 60) <= 1);
});

test('pause is reference counted and announced only at 0↔1', async () => {
  const r = await rig({});
  const seen = [];
  r.ctx.events.on('game:pause', (e) => seen.push(e.reason));
  r.ctx.events.on('game:resume', () => seen.push('resume'));
  const a = r.ctx.game.pause('menu');
  const b = r.ctx.game.pause('loading');
  assert.ok(r.ctx.game.isPausedFor('loading'));
  a();
  a();
  assert.equal(r.ctx.time.paused, true);
  b();
  assert.equal(r.ctx.time.paused, false);
  assert.deepEqual(seen, ['menu', 'resume']);
  assert.throws(() => r.ctx.game.pause('lunch'), RangeError);
});

test('systems: registry order, errors recorded, broken ones isolated, dispose reversed', async () => {
  const log = [];
  let failing = true;
  const make = (id, extra) => () => ({ id, init: async () => { log.push('init ' + id); }, dispose: () => log.push('dispose ' + id), ...extra });
  const modules = {
    a: make('a', { update: () => log.push('a') }),
    bad: make('bad', { update: () => { throw new Error('u'); } }),
    flaky: make('flaky', { update: () => { if (failing) throw new Error('f'); log.push('flaky'); } }),
    noinit: make('noinit', { init: async () => { throw new Error('i'); } }),
    wrong: () => ({ id: 'other' }),
    z: make('z'),
  };
  const r = await rig(modules, ['a', 'bad', 'flaky', 'gone', 'noinit', 'wrong', 'z'].map((id) => ({ id, path: id })));
  await r.host.load(['z', 'gone', 'wrong', 'noinit', 'flaky', 'bad', 'a', 'unheard']);
  await r.host.init();
  assert.deepEqual(Object.keys(r.ctx.systems), ['a', 'bad', 'flaky', 'z']);
  assert.deepEqual(r.errors.map((e) => e[0] + ' ' + e[1]), ['unheard import', 'gone import', 'noinit init', 'wrong init']);
  r.errors.length = 0;
  log.length = 0;
  r.loop.advance(H);
  r.loop.advance(H);
  failing = false;
  r.loop.advance(H);
  r.loop.advance(H);
  assert.deepEqual(log, ['a', 'a', 'a', 'flaky', 'a', 'flaky']);
  const bad = r.errors.filter((e) => e[0] === 'bad').map((e) => e[1]);
  assert.deepEqual(bad, ['update', 'update', 'update', 'disabled']);
  log.length = 0;
  r.host.dispose();
  assert.deepEqual(log, ['dispose z', 'dispose flaky', 'dispose bad', 'dispose a']);
  assert.deepEqual(r.ctx.systems, {});
});

test('save: round trip, bad parts skipped with one notice, start position checked', async () => {
  const got = {};
  const notices = [];
  const r = await rig({
    a: () => ({ id: 'a', serialize: () => ({ v: 1, n: 5 }), deserialize: (d) => { got.a = d; } }),
    b: () => ({ id: 'b', serialize: () => ({ v: 2 }), deserialize: () => { throw new Error('too new'); } }),
    c: () => ({ id: 'c' }),
  });
  await r.host.load(['a', 'b', 'c']);
  await r.host.init();
  r.ctx.world = { bounds: { xMin: -10, xMax: 10, zMin: -10, zMax: 10 } };
  r.ctx.events.on('ui:notify', (n) => notices.push(n));
  const { game } = r.ctx;
  const save = JSON.parse(JSON.stringify(game.buildSave()));
  assert.equal(save.v, 1);
  assert.deepEqual(save.systems, { core: { v: 1, x: 1, z: 2, heading: 3 }, a: { v: 1, n: 5 }, b: { v: 2 } });
  save.systems.removed = { v: 1 };
  const warn = console.warn;
  console.warn = () => {};
  game.applySave(save);
  console.warn = warn;
  assert.deepEqual(got.a, { v: 1, n: 5 });
  assert.equal(notices.length, 1);
  for (const broken of [null, 5, {}, { v: 99, systems: {} }, { v: 1 }]) game.applySave(broken);
  assert.equal(notices.length, 1);
  assert.deepEqual(game.savedStart(save), { x: 1, z: 2, heading: 3 });
  save.systems.core.x = 500;
  assert.equal(game.savedStart(save), null);
  assert.deepEqual(r.errors, []);
});

test('jobs get a share of time, not of frames; while loading most of a frame, and few pictures', async () => {
  const r = await rig({});
  await r.host.init();
  const given = () => Number(r.log.filter((l) => l.startsWith('jobs')).at(-1).slice(5));
  r.loop.scheduler.nearest = 100;
  for (let i = 0; i < 40; i++) r.loop.frame(1 / 60);
  assert.ok(Math.abs(given() - 1000 / 60 / 4) < 0.01);
  for (let i = 0; i < 40; i++) r.loop.frame(0.04);
  assert.ok(Math.abs(given() - 10) < 0.05);
  for (let i = 0; i < 40; i++) r.loop.frame(0.09);
  assert.equal(given(), 16);
  r.loop.scheduler.nearest = 300;
  r.loop.frame(0.09);
  assert.equal(given(), 10);
  r.loop.scheduler.nearest = Infinity;
  for (let i = 0; i < 40; i++) r.loop.frame(1 / 60);
  assert.equal(given(), 4);
  r.log.length = 0;
  r.loop.loading = () => true;
  for (let i = 0; i < 20; i++) r.loop.frame(1 / 60);
  assert.equal(given(), 28);
  assert.equal(r.log.filter((l) => l === 'render').length, 2);
});

test('warm: the game runs hidden behind the title, and stops as soon as somebody plays', async () => {
  let steps = 0; let drawn = 0; let hidden = true;
  const r = await rig({ a: () => ({ id: 'a', fixedUpdate: () => steps++ }) });
  await r.host.load(['a']);
  await r.host.init();
  r.ctx.game.pause('loading');
  const done = r.loop.warm(10, () => hidden, () => drawn++);
  for (let i = 0; i < 4; i++) { r.loop.frame(H); await null; await null; await null; }
  assert.deepEqual([steps, drawn, r.ctx.time.paused], [12, 4, true]);   // four warm frames of MAX_FIXED_STEPS (3) each
  hidden = false;
  r.loop.frame(H);
  await done;
  assert.equal(steps, 12);
});
