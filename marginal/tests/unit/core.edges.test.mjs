/** Edges of the core contract: async inits, invalid arguments, ownership, streaming gate. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../src/core/events.js';
import { JobScheduler } from '../../src/core/scheduler.js';
import { FrameLoop } from '../../src/core/loop.js';
import { createTime } from '../../src/core/time.js';
import { SystemHost } from '../../src/core/systems.js';
import { Game } from '../../src/core/game.js';
import { Config } from '../../src/core/config.js';
import { createStorage } from '../../src/core/storage.js';
import { createEnv } from '../../src/core/gfx/env.js';
import { Lights } from '../../src/core/gfx/lights.js';
import { TileMask } from '../../src/core/gfx/tilemask.js';
import { Input } from '../../src/core/input/index.js';
import { Gamepads } from '../../src/core/input/gamepad.js';
import { TileStream } from '../../src/world/stream.js';
import { emptyTile } from '../../src/world/data/index.js';

const tick = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });
const orTimeout = (promise, ms = 1500) => Promise.race([promise.then(() => 'done'), tick(ms).then(() => 'timeout')]);

function hostRig(modules, { manual = false } = {}) {
  const errors = [];
  const events = new EventBus((e, type, owner) => errors.push([owner, type, e.message]));
  const ctx = {
    events, systems: {}, time: createTime(), scene: null, t: (k) => k, input: new Input({ events }),
    scheduler: new JobScheduler({ manual, onError: (e, label) => errors.push([label, 'job', e.message]) }),
    debug: { error: (id, e, where) => errors.push([id, where, e.message]), cam: { pose: { x: 1, z: 2, yaw: 3 } } },
  };
  ctx.config = new Config({ storage: createStorage(() => null), events, persist: false });
  const host = new SystemHost(ctx, Object.keys(modules).map((id) => ({ id, path: id })), async (path) => ({ default: modules[path] }));
  ctx.game = new Game(ctx, host);
  return { ctx, host, errors, events, load: () => host.load(Object.keys(modules)) };
}

for (const manual of [false, true]) {
  test(`an init may await its own scheduler jobs (${manual ? 'manual' : 'live'} scheduler)`, async () => {
    let got = 0;
    const r = hostRig({
      slow: (ctx) => ({ id: 'slow', async init() { got = await ctx.scheduler.add(function* () { yield; yield; return 42; }, { label: 'slow.x' }); } }),
      bad: (ctx) => ({ id: 'bad', async init() { await ctx.scheduler.add(function* () { yield; throw new Error('job'); }, { label: 'bad.x' }); } }),
      last: () => ({ id: 'last' }),
    }, { manual });
    await r.load();
    assert.equal(await orTimeout(r.host.init()), 'done');
    assert.equal(got, 42);
    assert.deepEqual(Object.keys(r.ctx.systems), ['slow', 'last']);
    assert.deepEqual(r.errors.map((e) => e.slice(0, 2)), [['bad.x', 'job'], ['bad', 'init']]);
  });
}

test('event handlers belong to the system that registered them, whenever it did', async () => {
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  let calls = 0;
  const r = hostRig({
    first: (ctx) => ({ id: 'first', init() { gate.then(() => ctx.events.on('x', () => calls++)); } }),
    failing: (ctx) => ({
      id: 'failing',
      async init() {
        ctx.events.on('x', () => { calls += 100; });
        open();
        await tick(5);
        ctx.events.on('x', () => { calls += 100; });
        throw new Error('no');
      },
    }),
  });
  await r.load();
  await r.host.init();
  r.events.emit('x');
  assert.equal(calls, 1, 'the handler of `first` survives, those of `failing` are gone');
  r.host.dispose();
  assert.equal(r.events.count('x'), 0, 'a handler registered late is removed too');
});

test('core modules marked for it are re-created with the systems', async () => {
  const log = [];
  const r = hostRig({ a: () => ({ id: 'a', init: () => { log.push('a+'); }, dispose: () => log.push('a-') }) });
  await r.load();
  r.host.addInternal('ground', { init: () => log.push('g+'), dispose: () => log.push('g-') }, { recreate: true });
  r.host.addInternal('shell', { init: () => log.push('never'), dispose: () => log.push('never') });
  await r.host.init();
  r.host.dispose();
  await r.host.init();
  assert.deepEqual(log, ['g+', 'a+', 'a-', 'g-', 'g+', 'a+']);
});

function gameRig() {
  const r = hostRig({ a: () => ({ id: 'a' }) });
  const calls = [];
  r.ctx.stream = {
    setFocus: () => {}, reset: () => calls.push('reset'), setFrozen: (f) => calls.push('frozen ' + f), settle: async () => {},
  };
  r.ctx.gfx = { applyTier: () => calls.push('tier') };
  return { ...r, calls };
}

test('setQuality with an unknown tier rejects and changes nothing', async () => {
  const r = gameRig();
  await r.load();
  await r.host.init();
  r.ctx.config.applyQuality('low');
  r.ctx.game._booted = true;
  const a = r.ctx.systems.a;
  await assert.rejects(r.ctx.game.setQuality('bogus'), /unknown quality tier/);
  assert.equal(r.ctx.config.get('core.quality'), undefined);
  assert.equal(r.ctx.config.quality, 'low');
  assert.deepEqual(r.calls, []);
  assert.equal(r.ctx.systems.a, a);
  await r.ctx.game.setQuality('high');
  assert.equal(r.ctx.config.quality, 'high');
  assert.notEqual(r.ctx.systems.a, a);
});

test('reinit brings the systems back even when the change throws', async () => {
  const r = gameRig();
  await r.load();
  await r.host.init();
  await assert.rejects(r.ctx.game.reinit(() => { throw new Error('change'); }), /change/);
  assert.ok(r.ctx.systems.a);
  assert.equal(r.calls.at(-1), 'frozen false');
  assert.equal(r.ctx.time.paused, false);
  // One failed change does not block the next.
  r.ctx.game._changing = Promise.reject(new Error('before'));
  await r.ctx.game.setQuality('low');
  assert.equal(r.ctx.config.quality, 'low');
});

test('a light pull on an analog trigger is not a press, whatever the browser says', () => {
  const pad = { mapping: 'standard', connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })) };
  const target = new EventTarget();
  const input = new Input({ events: new EventBus() });
  input.addProvider(new Gamepads({ read: () => [pad], target, settings: () => ({ sensitivity: 1, invertY: false }) }));
  target.dispatchEvent(new Event('gamepadconnected'));
  const down = (button) => {
    pad.buttons[7] = button;
    input.poll(1 / 60);
    return input.down('attack');
  };
  assert.equal(down({ pressed: true, value: 0.2 }), false);
  assert.equal(down({ pressed: false, value: 0.6 }), true);
  assert.equal(down({ pressed: true, value: 0.5 }), false);
  assert.equal(down({ pressed: true }), true, 'without a value the flag decides');
});

/** Stream on empty 500 m tiles around the origin; `physics` is optional. */
function streamRig({ physics, manual = false } = {}) {
  const world = {
    tileSize: 500, tilesX: 25, tilesZ: 19, bounds: { xMin: -6500, xMax: 6000, zMin: -7000, zMax: 2500 },
    tileKey: (ix, iz) => ix + '_' + iz, retainTile() {}, releaseTile() {},
  };
  world.loadTile = async (ix, iz) => emptyTile(ix, iz, world);
  const events = new EventBus();
  const scheduler = new JobScheduler({ manual });
  const camera = { x: 100, z: 100 };
  const knobs = { lod0Radius: 150, lod1Radius: 500 };
  const stream = new TileStream({ world, events, scheduler, knobs: () => knobs, slack: 40, camera: () => camera, physics: () => physics, manual });
  stream.setFrozen(false);
  const frames = async (n) => { for (let i = 0; i < n; i++) { stream.update(); scheduler.run(4); await tick(); } };
  return { stream, camera, frames, events, knobs };
}

test('playable is a plain reading: true once built, kept when the focus is unpinned', async () => {
  const asked = [];
  let built;
  const physics = { ensureAround: (...a) => { asked.push(a); return new Promise((r) => { built = r; }); } };
  const { stream, frames } = streamRig({ physics });
  stream.setFocus(100, 100);
  for (let i = 0; i < 5; i++) assert.equal(stream.playable, false);
  assert.deepEqual(asked, [], 'reading asks nobody');
  await frames(20);
  assert.deepEqual(asked, [[100, 100, 150]]);
  assert.equal(stream.playable, false);
  built();
  await tick();
  assert.equal(stream.playable, true);
  stream.setFocus(null);
  assert.equal(stream.playable, true, 'unpinning keeps it');
  stream.setFocus(100, 100);
  assert.equal(stream.playable, true, 'the same place keeps it');
  stream.setFocus(2000, -2000);
  assert.equal(stream.playable, false, 'another place starts over');
  await frames(20);
  built();
  await tick();
  assert.equal(stream.playable, true);
  assert.equal(asked.length, 2);
});

test('the rings follow every cause of a change: camera, tier knobs, new pins', async () => {
  const { stream, camera, frames, events, knobs } = streamRig();
  let seen = 0;
  for (const type of ['tile:enter', 'tile:exit', 'quad:lod']) events.on(type, () => seen++);
  await frames(20);
  assert.ok(stream.ready && stream.playable);
  const before = stream.active.size;
  seen = 0;
  await frames(5);
  assert.equal(seen, 0);
  knobs.lod1Radius = 1100;
  await frames(20);
  assert.ok(stream.active.size > before);
  knobs.lod0Radius = 400;
  seen = 0;
  await frames(1);
  assert.ok(seen > 0, 'LOD0 radius');
  camera.x = 400;
  seen = 0;
  await frames(20);
  assert.ok(seen > 0, 'camera');
  camera.x = NaN;
  await frames(2);
  assert.equal(stream.focus.x, 400);
});

test('light slots stay stable while more requests than slots move about', () => {
  const env = createEnv();
  const lights = new Lights();
  lights.setPool(2, 1);
  const eye = { x: 0, y: 0, z: 0, isVector3: true };
  const all = [10, 20, 30, 40].map((d) => {
    const r = lights.request({ kind: 'spot' });
    r.set({ position: { x: 0, y: 0, z: -d }, intensity: d });
    return r;
  });
  const state = () => [all.map((r) => r.lit), lights.pool.spot.map((l) => l.intensity)];
  lights.update(env, eye);
  assert.deepEqual(state(), [[true, true, false, false], [10, 20]]);
  all[2].set({ position: { x: 0, y: 0, z: -5 } });
  lights.update(env, eye);
  assert.deepEqual(state(), [[true, false, true, false], [10, 30]], 'the slot of the loser is reused, the other stays');
  all[0].set({ intensity: 0 });
  lights.update(env, eye);
  assert.deepEqual(state(), [[false, true, true, false], [20, 30]]);
  for (const r of all) r.release();
  lights.update(env, eye);
  assert.deepEqual(lights.pool.spot.map((l) => l.intensity), [0, 0]);
});

test('misuse is refused, or harmless', () => {
  const time = createTime();
  const nothing = { beginFrame() {}, syncCamera() {}, refresh() {}, render() {} };
  const loop = new FrameLoop({
    time, gfx: nothing, input: { poll() {}, beginFixed() {}, endFixed() {} }, stream: { update() {} },
    systems: { call() {}, step() {} }, scheduler: { run() {} }, budget: () => 4,
  });
  for (const bad of [NaN, Infinity, undefined]) loop.advance(bad);
  loop.advance(1 / 60);
  assert.ok(Math.abs(time.now - 1 / 60) < 1e-9 && Math.abs(time.realNow - 1 / 60) < 1e-9, `${time.now} ${time.realNow}`);

  const mask = new TileMask(25, 19);
  assert.throws(() => mask.get('zz', 0, 0), RangeError);
  mask.set('terrain', 0, 1, true);
  assert.equal(mask.get('terrain', 25, 0), false, 'outside the world, not the next row');
  assert.equal(mask.get('terrain', -1, 0), false);

  const input = new Input({ events: new EventBus() });
  for (const method of ['pressed', 'released']) {
    assert.throws(() => input[method]('throttle'), RangeError);
    assert.throws(() => input[method]('fly'), RangeError);
    assert.equal(input[method]('jump'), false);
  }

  const storage = createStorage(() => null);
  assert.equal(storage.get(5), undefined);
  storage.set(5, 'five');
  assert.equal(storage.get('5'), 'five');
  storage.remove(5);
  storage.remove(undefined);
  assert.equal(storage.get(5), undefined);
});
