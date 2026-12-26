/** The workshop of the sounds: order, share of the time, moving up, errors; and what the bank and the notes of the radio ask of it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bank, BEGIN, STOCK } from '../../src/audio/bank/index.js';
import { Samples } from '../../src/audio/radio/samples.js';
import { BEGINNING, IDLE, LATER, NOW, SOON, Workshop, makerOf } from '../../src/audio/workshop.js';
import { engineFor } from '../../src/audio/bank/engines.js';
import { TIERS } from '../../src/audio/index.js';
import { VEHICLES } from '../../src/content/vehicles.js';
import { resolveSpec } from '../../src/vehicles/index.js';
import { tuningOf } from '../../src/vehicles/tuning.js';
import { finish, tone } from '../../src/audio/synth/dsp.js';

/** A workshop whose clock moves by 1 ms a slice. */
function rig() {
  let t = 0; const log = []; const errors = []; const shop = new Workshop({ clock: () => t, onError: (e, label) => errors.push(label) });
  const job = (name, slices) => function* () { for (let i = 0; i < slices; i++) { log.push(name); t++; if (i < slices - 1) yield; } return name; };
  return { shop, log, errors, job };
}
const later = () => new Promise((r) => { setTimeout(r, 0); });

test('by rank, then by arrival; whoever is waited for moves up; the time is kept', async () => {
  const { shop, log, job } = rig(); const c = shop.add(job('c', 2), IDLE); const a = shop.add(job('a', 2), SOON); const b = shop.add(job('b', 2), SOON);
  shop.run(1); assert.deepEqual(log, ['a']); shop.hurry(c, NOW); shop.run(3); assert.deepEqual(log, ['a', 'c', 'c', 'a']); shop.hurry(b, IDLE); shop.run(100);
  assert.deepEqual(log, ['a', 'c', 'c', 'a', 'b', 'b']); assert.deepEqual(await Promise.all([a, b, c]), ['a', 'b', 'c']); assert.equal(shop.pending, 0); shop.run(5); shop.hurry(c, NOW); assert.equal(shop.spent, 6);
});

test('the share follows the clock: slow frames give as much a second as quick ones, and nobody gets it for nothing', () => {
  const { shop, job } = rig(); assert.equal(shop.share(1 / 60, true), 0); shop.add(job('x', 5), NOW);
  const perSecond = (fps, spare) => fps * shop.share(1 / fps, false, spare); assert.ok(Math.abs(perSecond(30) - perSecond(21)) < 1); assert.ok(perSecond(60) <= 110, String(perSecond(60)));
  assert.ok(shop.share(0.1) <= 7 && shop.share(1 / 60, true) > 5); assert.ok(shop.share(1 / 20, false, true) <= 5);
  const idle = rig(); idle.shop.add(idle.job('y', 1), IDLE); assert.ok(idle.shop.share(1 / 20) < shop.share(1 / 20) / 2 && idle.shop.share(1 / 20) > 0);
});

test('what a long slice took too much is taken off the next frames', () => {
  let t = 0; const at = []; const shop = new Workshop({ clock: () => t }); shop.add(function* () { for (let i = 0; i < 40; i++) { t += 5; at.push(i); yield; } }, NOW);
  let ran = 0; for (let f = 0; f < 50; f++) { const n = at.length; shop.run(2); if (at.length > n) ran++; } assert.ok(Math.abs(at.length * 5 - 100) <= 5, `${at.length * 5} ms in 50 frames of 2 ms`); assert.equal(ran, at.length, 'never two in a frame');
});

test('a job that throws is told and does not stop the others; clearing gives undefined', async () => {
  const { shop, log, errors, job } = rig(); const bad = shop.add(function* () { yield; throw new Error('no'); }, SOON, 'audio.bad'); const good = shop.add(job('g', 1), SOON);
  await assert.rejects((shop.run(50), bad), /no/); assert.deepEqual(errors, ['audio.bad']); assert.equal(await good, 'g'); let closed = false;
  const half = shop.add(function* () { try { yield; yield; } finally { closed = true; } }, SOON); shop.run(0.5); shop.clear(); assert.equal(await half, undefined); assert.ok(closed); assert.deepEqual(log, ['g']);
});

test('one workshop for a game; a scheduler that is run by hand does the work itself', () => {
  const jobs = []; const ctx = { scheduler: { manual: true, add: (fn, o) => { jobs.push(o); return Promise.resolve(); } } }; const m = makerOf(ctx); assert.equal(m, makerOf(ctx)); assert.equal(m.shop, null);
  m.run(function* () {}, NOW, 'audio.x'); m.run(function* () {}, IDLE, 'audio.y'); assert.deepEqual(jobs.map((o) => o.priority), [2, 3]);
  const real = makerOf({ scheduler: { manual: false } }); real.run(function* () {}, LATER, 'audio.z'); assert.equal(real.shop.pending, 1);
});

test('the bank: what is asked for while it waits is made next, once', async () => {
  const shop = new Workshop(); const run = (fn, rank, label) => shop.add(fn, rank, label); run.hurry = (p, rank) => shop.hurry(p, rank);
  const bank = new Bank(run, { wrap: (channels) => ({ channels }) }); for (const [n, rank] of STOCK) bank.want(n, 0, rank); const before = shop.pending;
  assert.equal(bank.get('ui.arrested'), null); assert.equal(shop.pending, before, 'not queued again'); assert.equal(shop._queue[0].label, 'audio.ui.arrested');
  while (shop.pending === before) shop.run(1); await later(); assert.ok(bank.get('ui.arrested')); bank.use(run); assert.equal(bank.pending, shop.pending, 'the same workshop goes on');
});

test('notes of a station that is only set are moved up when it is heard, not made twice', async () => {
  const shop = new Workshop(); const run = (fn, label, idle) => shop.add(fn, idle ? LATER : NOW, label); run.hurry = (p) => shop.hurry(p, NOW);
  const s = new Samples(run, { wrap: (c, sr) => ({ duration: c[0].length / sr }) }); s.want(['kick:60', 'rim:60'], true); s.wantHall(8000, true); assert.equal(shop.pending, 3); s.want(['rim:60', 'kick:60']); s.wantHall(8000);
  assert.equal(shop.pending, 3); assert.ok(shop._queue.every((j) => j.rank === NOW)); while (shop.pending) shop.run(10); await later(); assert.equal(s.count, 2); assert.equal(s.pending, 0); assert.ok(s.impulse);
});

test('a tone from the table is the tone of the formula, a rest costs nothing and keeps the phase', () => {
  const sr = 24000; const b = finish(tone(new Float32Array(sr), sr, { f: 441, a: 0.5, partials: [[1, 1], [2.003, 0.4]] })); let e = 0; let ph = 0;
  for (let i = 0; i < sr; i++) { ph += 441 / sr; e = Math.max(e, Math.abs(b[i] - 0.5 * (Math.sin(2 * Math.PI * ph) + 0.4 * Math.sin(2 * Math.PI * ph * 2.003)))); } assert.ok(e < 1e-6, String(e));
  const r = finish(tone(new Float32Array(sr), sr, { f: 441, a: (t) => (t < 0.3 || t > 0.6 ? 0.5 : 0) })); assert.equal(r[Math.round(0.45 * sr)], 0); let d = 0; for (let i = Math.round(0.61 * sr); i < sr; i++) d = Math.max(d, Math.abs(r[i] - 0.5 * Math.sin((2 * Math.PI * 441 * (i + 1)) / sr))); assert.ok(d < 1e-5, String(d));
});

test('the hall that was made before there was a context, for another sample rate: refused by a convolver, so made again', async () => {
  const { Transmitter } = await import('../../src/audio/radio/transmitter.js'); const made = []; const gone = []; const param = { setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} };
  const context = { sampleRate: 11025, currentTime: 0, state: 'running' }; const node = () => ({ gain: param, connect: (to) => to, disconnect() {} });
  const nodes = { context, live: 0, gain: node, convolver(buffer) { if (buffer.sampleRate !== context.sampleRate) throw new Error('NotSupportedError'); const n = { ...node(), buffer }; made.push(n); return n; }, drop: (...n) => gone.push(...n) };
  const shop = new Workshop(); const run = (fn, label, idle) => shop.add(fn, idle ? LATER : NOW, label); const samples = new Samples(run, { wrap: (c, sampleRate) => ({ duration: c[0].length / sampleRate, sampleRate }) });
  samples.wantHall(8000, true); while (shop.pending) shop.run(50); assert.equal(samples.impulse.rate, 8000);
  const t = new Transmitter({ run, samples, tier: () => ({ hall: true }), random: () => 0.5, onTrack() {} }); t.connect(nodes, node()); for (let i = 0; i < 4; i++) { t.pump(0.1); while (shop.pending) shop.run(50); await later(); }
  assert.equal(samples.impulse.rate, 11025); assert.equal(made.length, 1, 'once'); t.connect(nodes, node()); assert.ok(gone.includes(made[0]), 'and given back with its context');
});

test('the first minute: its sounds stand before all others, and have a large share while the loading screen shows', () => {
  const shop = new Workshop(); const run = (fn, rank, label) => shop.add(fn, rank, label); run.hurry = (p, rank) => shop.hurry(p, rank);
  const bank = new Bank(run, { wrap: (channels) => ({ channels }) }); for (const [n, rank] of [...STOCK].reverse()) bank.want(n, 0, rank);
  assert.deepEqual(shop._queue.slice(0, BEGIN.length).map((j) => j.label).sort(), BEGIN.map((n) => 'audio.' + n).sort());
  for (const n of ['step.hard', 'door.open', 'door.close', 'starter', 'horn.car', 'roll.asphalt', 'skid.hard']) assert.ok(BEGIN.includes(n), n);
  assert.ok(shop.share(1 / 60, false, false, true) >= 4); assert.ok(shop.share(1 / 60) <= 2);
  while (shop._queue[0].rank < 1) shop.run(5); assert.ok(BEGIN.every((n) => bank.get(n))); assert.ok(shop.share(1 / 60, false, false, true) <= 2, 'then the map comes first again');
});

test('the first minute: the engine of the car that stands there is made while the game loads, with the small sounds and before all the others', async () => {
  for (const tier of [TIERS.low, TIERS.high]) {
    let t = 0; const shop = new Workshop({ clock: () => (t += 0.5) }); const run = (fn, rank, label) => shop.add(fn, rank, label); run.hurry = (p, rank) => shop.hurry(p, rank);
    const bank = new Bank(run, { wrap: (channels) => ({ channels }) }); for (const [n, rank] of STOCK) bank.want(n, 0, rank);
    const spec = resolveSpec(VEHICLES, 'hatch_a'); const ask = engineFor(spec, tuningOf(spec.id, spec.class), tier); bank.engine(...ask, BEGINNING); assert.equal(shop._queue[BEGIN.length].label, 'audio.engine'); assert.equal(ask[1].speeds.length, tier.layers);
    let frames = 0; while (shop._queue[0].rank < SOON) { shop.run(shop.share(1 / 60, false, false, true)); frames++; }
    assert.equal(bank.engine(...ask, BEGINNING)?.length, tier.layers, 'there when play begins'); assert.ok(frames < 900, `${frames} frames of the loading screen`); assert.equal(bank.engines.length, 1); shop.clear();
  }
});
