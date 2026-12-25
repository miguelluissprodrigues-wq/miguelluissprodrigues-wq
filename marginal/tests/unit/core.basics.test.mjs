import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../src/core/events.js';
import { JobScheduler } from '../../src/core/scheduler.js';
import { createStorage } from '../../src/core/storage.js';
import { I18n, browserLanguage } from '../../src/core/i18n.js';
import { CORE_STRINGS } from '../../src/core/strings.js';
import { createRng, hash32, hashString, mulberry32 } from '../../src/core/hash.js';

test('events: order, off, once, changes while emitting', () => {
  const bus = new EventBus();
  const seen = [];
  const offA = bus.on('x', (v) => { seen.push('a' + v); offB(); });
  const offB = bus.on('x', (v) => seen.push('b' + v));
  bus.on('x', (v) => { seen.push('c' + v); if (v === 1) bus.on('x', () => seen.push('late')); });
  bus.once('x', (v) => seen.push('once' + v));
  bus.emit('x', 1);
  assert.deepEqual(seen, ['a1', 'c1', 'once1']);        // b was removed by a; "late" was not there yet
  offA();
  offA();
  bus.emit('x', 2);
  assert.deepEqual(seen.slice(3), ['c2', 'late']);
  bus.emit('nobody', 0);
});

test('events: turns are the handlers of an event, one by one, for those who are asked for', () => {
  const errors = [];
  const bus = new EventBus((e, type, owner) => errors.push([e.message, type, owner]));
  const seen = [];
  bus.on('x', (v) => seen.push('core' + v));
  bus.forOwner('a').on('x', () => { throw new Error('no'); });
  bus.forOwner('b').on('x', (v) => seen.push('b' + v));
  bus.forOwner('c').on('x', (v) => seen.push('c' + v));
  const turns = bus.turns('x', 1, (owner) => owner !== 'b');
  assert.deepEqual([turns.length, seen], [3, []]);
  bus.removeOwner('c');
  for (const turn of turns) turn();
  assert.deepEqual([seen, errors], [['core1'], [['no', 'x', 'a']]]);
  assert.deepEqual(bus.turns('nobody', 0), []);
});

test('events: a throwing handler is reported with its owner and does not stop the rest', () => {
  const errors = [];
  const bus = new EventBus((e, type, owner) => errors.push([e.message, type, owner]));
  let after = 0;
  bus.owner = 'sys';
  bus.on('x', () => { throw new Error('boom'); });
  bus.owner = null;
  bus.on('x', () => after++);
  bus.emit('x');
  assert.deepEqual(errors, [['boom', 'x', 'sys']]);
  assert.equal(after, 1);
  bus.removeOwner('sys');
  assert.equal(bus.count('x'), 1);
});

test('scheduler: priority, then arrival; results; plain functions', async () => {
  const s = new JobScheduler();
  const log = [];
  const job = (name, n) => function* () { for (let i = 0; i < n; i++) { log.push(name + i); yield; } return name; };
  const a = s.add(job('a', 2), { priority: 2 });
  const b = s.add(job('b', 2), { priority: 1 });
  const c = s.add(job('c', 1), { priority: 1 });
  const d = s.add(() => 42);
  assert.equal(s.pending, 4);
  s.flush();
  assert.deepEqual(log, ['b0', 'b1', 'c0', 'a0', 'a1']);
  assert.deepEqual(await Promise.all([a, b, c, d]), ['a', 'b', 'c', 42]);
});

test('scheduler: run respects its budget but always makes progress; urgent work goes first', () => {
  const s = new JobScheduler();
  let steps = 0;
  s.add(function* () { for (;;) { steps++; yield; } }, { priority: 3 });
  s.run(0);
  assert.equal(steps, 1);
  let urgent = false;
  s.add(function* () { urgent = true; yield; }, { priority: 0 });
  s.run(0);
  assert.ok(urgent);
  assert.equal(steps, 1);
  const t = performance.now();
  s.run(5);
  assert.ok(performance.now() - t < 50);
  assert.ok(steps > 1);
});

test('scheduler: with a focus, tile jobs go by distance, ahead before behind, a tile before its quadrants', () => {
  const s = new JobScheduler();
  const log = [];
  const tile = (ix, iz) => ({ alive: true, x0: ix * 500, z0: iz * 500, x1: ix * 500 + 500, z1: iz * 500 + 500 });
  const add = (name, t, q, priority, after) => s.add(function* () { log.push(name); yield; }, { tile: t, q, priority, after });
  const here = tile(0, 0); const ahead = tile(2, 0); const behind = tile(-2, 0);
  add('far', tile(9, 0), null, 2);
  add('behind', behind, 1, 1);
  add('decal', here, 0, 2);
  add('later', here, 0, 1, 3000);
  add('ahead.quad', ahead, 0, 1);
  add('here.quad', here, 1, 1);
  add('ahead.tile', ahead, null, 2);
  add('here.tile', here, null, 2);
  add('here.collider', here, 1, 0);
  s.focus(250, 250, 30, 0);
  s.flush();
  assert.deepEqual(log, ['here.collider', 'here.tile', 'here.quad', 'decal', 'ahead.tile', 'ahead.quad', 'behind', 'far', 'later']);
  add('x', ahead, 0, 1);
  assert.equal(s.waiting(100), 0);
  assert.ok(s.waiting(800) >= 0 && s.nearest > 350);
  s.focus(1000, 250);
  assert.ok(s.nearest <= 0);
});

test('scheduler: what he has passed comes after all that lies ahead, and neither it nor decals count as late', (t) => {
  let ms = 0;
  t.mock.method(performance, 'now', () => ms);
  const s = new JobScheduler();
  const log = [];
  const tile = (ix, iz) => ({ alive: true, x0: ix * 500, z0: iz * 500, x1: ix * 500 + 500, z1: iz * 500 + 500 });
  const add = (name, t0, q, priority) => s.add(function* () { log.push(name); yield; log.push(name); }, { tile: t0, q, priority });
  const here = tile(0, 0); const ahead = tile(1, 0); const behind = tile(-1, 0);
  add('passed', behind, 1, 1);
  s.focus(20, 125, 0, 0);
  s.run(0);
  assert.deepEqual(log, ['passed'], 'half done');
  ms = 5000;
  add('ahead', ahead, 1, 1);
  add('decal', here, 0, 2);
  s.focus(200, 125, 20, 0);
  assert.equal(s.waiting(300), 0, 'the passed one has waited for five seconds, 200 m behind him');
  s.flush();
  assert.deepEqual(log, ['passed', 'decal', 'decal', 'ahead', 'ahead', 'passed']);
  add('decal', here, 0, 2);
  s.focus(200, 125);
  ms = 9000;
  assert.equal(s.waiting(300), 0, 'decals wait for all others by design');
  add('wall', behind, 1, 1);
  ms = 12000;
  s.focus(200, 125);
  assert.equal(s.waiting(300), 3, 'standing still nothing is passed');
});

test('scheduler: the background gets its share while the world never stops, one system no more than another', (t) => {
  let ms = 0;                                       // a clock of our own: the machine is shared
  t.mock.method(performance, 'now', () => ms);
  const s = new JobScheduler();
  const spent = { world: 0, a: 0, b: 0, dents: 0 };
  const work = (k, by) => { ms += by; spent[k] += by; };
  s.focus(0, 0);
  s.add(function* () { for (;;) { work('world', 0.2); yield; } }, { priority: 1 });
  for (let i = 0; i < 60; i++) s.add(function* () { work('a', 0.5); }, { priority: 3, label: 'a.sound' });
  for (let i = 0; i < 60; i++) s.add(function* () { work('b', 0.5); }, { priority: 3, label: 'b.far' });
  s.add(function* () { work('dents', 1); }, { priority: 4, label: 'c.nice' });
  for (let i = 0; i < 40; i++) s.run(5);
  const share = (spent.a + spent.b) / (spent.world + spent.a + spent.b);
  assert.ok(share > 0.17 && share < 0.23, JSON.stringify(spent));
  assert.ok(Math.abs(spent.a - spent.b) <= 0.5, JSON.stringify(spent));
  assert.equal(spent.dents, 0, 'priority 4 waits for the world');
});

test('scheduler: jobs of a dead tile are cancelled, with their finally block', async () => {
  const s = new JobScheduler();
  const tile = { alive: true, qlod: [0, 1, 1, 1] };
  let disposed = 0;
  const started = s.add(function* () { try { for (;;) yield; } finally { disposed++; } }, { tile, q: 0 });
  const queued = s.add(function* () { disposed += 100; yield; }, { tile });
  s.run(0);
  assert.equal(s.tileJobs(), 2);
  assert.equal(s.tileJobs((t, q) => q === 0), 1);
  tile.alive = false;
  assert.equal(s.tileJobs(), 0);
  s.sweep();
  assert.equal(await started, undefined);
  assert.equal(await queued, undefined);
  assert.equal(disposed, 1);
  assert.equal(s.pending, 0);
});

test('scheduler: errors are reported and reject; manual mode only flushes', async () => {
  const errors = [];
  const s = new JobScheduler({ manual: true, onError: (e, label) => errors.push(label + ':' + e.message) });
  const p = s.add(function* () { yield; throw new Error('bad'); }, { label: 'x.y' });
  s.run(100);
  assert.equal(s.pending, 1);
  s.flush();
  await assert.rejects(p, /bad/);
  assert.deepEqual(errors, ['x.y:bad']);
});

test('storage: falls back to memory when access throws, when writing throws, and never throws', () => {
  const denied = createStorage(() => { throw new Error('SecurityError'); });
  assert.equal(denied.available, false);
  assert.equal(denied.set('a', { b: 1 }), false);
  assert.deepEqual(denied.get('marginal.a'), { b: 1 });
  denied.remove('a');
  assert.equal(denied.get('a'), undefined);
  assert.equal(createStorage(() => undefined).available, false);

  const map = new Map();
  let full = false;
  const store = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { if (full) throw new Error('QuotaExceeded'); map.set(k, v); },
    removeItem: (k) => map.delete(k),
  };
  const s = createStorage(() => store);
  assert.equal(s.available, true);
  assert.equal(map.size, 0, 'the probe is removed');
  assert.equal(s.set('settings', { x: 1 }), true);
  assert.deepEqual([...map], [['marginal.settings', '{"x":1}']]);
  full = true;
  assert.equal(s.set('settings', { x: 2 }), false);
  assert.deepEqual(s.get('settings'), { x: 2 }, 'the newest value wins for this session');
  map.set('marginal.bad', '{not json');
  assert.equal(s.get('bad'), undefined);
  const loop = {};
  loop.loop = loop;
  assert.equal(s.set('loop', loop), false);
});

test('i18n: variables, fallback, change, numbers, missing()', () => {
  const changes = [];
  const i = new I18n({ lang: 'pt', onChange: (l) => changes.push(l) });
  i.register('a', { en: { hi: 'Hello {name}', deep: { x: 'X' }, only: 'only en' }, pt: { hi: 'Olá {name}', deep: { x: 'Xis' } } });
  assert.equal(i.t('a.hi', { name: 'Rita' }), 'Olá Rita');
  assert.equal(i.t('a.hi', {}), 'Olá {name}');
  assert.equal(i.t('a.deep.x'), 'Xis');
  assert.equal(i.t('a.only'), 'only en');
  assert.equal(i.t('a.nope'), 'a.nope');
  assert.deepEqual(i.missing().sort(), ['?:a.nope', 'pt:a.only']);
  assert.equal(i.number(1250.5, 1), '1\u00a0250,5');
  i.setLanguage('en');
  i.setLanguage('en');
  i.setLanguage('xx');
  assert.deepEqual(changes, ['en']);
  assert.equal(i.number(1250), '1,250');
  assert.equal(i.number(-0.4), '0');
  assert.equal(browserLanguage(['pt-BR', 'en']), 'pt');
  assert.equal(browserLanguage(['de']), 'en');
  assert.equal(browserLanguage(undefined), 'en');
});

test('i18n: the core strings are complete in both languages', () => {
  const i = new I18n();
  i.register('core', CORE_STRINGS);
  assert.deepEqual(i.missing(), []);
});

test('hash and rng are deterministic and well spread', () => {
  assert.equal(hash32(1, 2, 3), hash32(1, 2, 3));
  assert.notEqual(hash32(1, 2, 3), hash32(3, 2, 1));
  assert.notEqual(hash32(0), hash32(0, 0));
  assert.equal(hashString('Cascais'), hashString('Cascais'));
  assert.notEqual(hashString('ab'), hashString('ba'));
  // Frozen values: changing the hash would change the look of the whole town.
  assert.deepEqual([hash32(1, 2, 3), hashString('Estoril'), Math.floor(mulberry32(7)() * 1e9)], FROZEN);
  const a = createRng(5).stream('trees', 3, 4);
  const b = createRng(5).stream('trees', 3, 4);
  assert.deepEqual([a.next(), a.int(1, 6), a.range(2, 3)], [b.next(), b.int(1, 6), b.range(2, 3)]);
  assert.notEqual(createRng(5).value('x'), createRng(6).value('x'));
  const bins = new Array(10).fill(0);
  for (let i = 0; i < 10000; i++) bins[Math.floor(createRng(1).value(i, 0) * 10)]++;
  for (const n of bins) assert.ok(n > 850 && n < 1150, 'bin ' + n);
  const s = createRng(1).stream(0);
  for (let i = 0; i < 200; i++) {
    const v = s.int(2, 4);
    assert.ok(v >= 2 && v <= 4);
  }
  assert.equal(s.weighted([0, 0]), -1);
  assert.equal(s.weighted([0, 5, 0]), 1);
  assert.deepEqual(s.shuffle([1, 2, 3]).sort(), [1, 2, 3]);
});
const FROZEN = [1932100742, 1780593570, 11704753];
