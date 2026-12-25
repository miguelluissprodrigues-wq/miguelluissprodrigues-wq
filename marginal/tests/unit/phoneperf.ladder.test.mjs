/** The ladder of the pace keeper with the game's own knobs, against simulated GPUs and hitch patterns (docs/systems/core.md, "Pace"). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GOALS, Pace, Pacer, PlayLog, heldRung, ladder } from '../../src/core/gfx/pace.js';
import { Knobs, ORDER } from '../../src/core/gfx/knobs.js';
import { KNOB_STRINGS, wireKnobs } from '../../src/core/gfx/wiring.js';
import { Hitches, hitchOver } from '../../src/core/gfx/hitches.js';
import { trimmedShadow } from '../../src/core/gfx/index.js';
import { SHADOWS } from '../../src/env/shadows.js';
import { Config, phoneScaleFloor } from '../../src/core/config.js';
import { EventBus } from '../../src/core/events.js';
import { Game } from '../../src/core/game.js';

const store = (given = {}) => {
  const map = new Map(Object.entries(given));
  return { available: true, get: (k) => map.get(k), set: (k, v) => { map.set(k, v); return true; }, remove: (k) => map.delete(k), map };
};

/** Every knob of the game, all of them with something to act on; `applied` tells what was put into effect. */
function allKnobs({ quality = 'high' } = {}) {
  const events = new EventBus(() => {});
  const config = new Config({ storage: store(), events });
  config._quality = quality;
  const ctx = { config, events, systems: {}, debug: { cmd: {}, error: (id, error) => { throw error; } } };
  const knobs = new Knobs(ctx);
  const applied = new Map();
  const { register } = knobs;
  knobs.register = (o) => register.call(knobs, { ...o, ready: () => true, release: undefined, apply: (level) => applied.set(o.id, level) });
  wireKnobs(ctx, {}, knobs);
  return { knobs, applied, config, events, ctx };
}
const TIME = { low: 0.15, medium: 0.45, high: 1, ultra: 1.25 };

/**
 * A phone behind a display of 60 Hz: on High with nothing shed a frame costs `load(t)` × 16.7 ms. `truth`: what the knobs really save,
 * as a factor on the estimates. `hitch(t)`: ms of a single long frame, or 0.
 */
function phone({ load, tier = 'high', goal = 'smooth', auto = true, rate = 60, truth = 1, hitch = () => 0, quick = true, taken = [] }) {
  const { knobs } = allKnobs({ quality: tier });
  const pacer = new Pacer({ knobs: (t) => knobs.steps(t), goal });
  const share = (id) => { const [knob, level] = id.split(':'); return knobs.get(knob).saves[level].share; };
  const p = { pacer, knobs, tier, t: 0, rate, tiers: [], hitches: 0 };
  p.cost = () => {
    let k = 0.2 + 0.8 * pacer.scale ** 2;
    for (const id of pacer.taken) if (!id.startsWith('scale:')) k *= 1 - share(id) * truth;
    return load(p.t) * (1000 / 60) * TIME[p.tier] * k;
  };
  pacer.restore(taken);
  if (quick) pacer.start();
  p.play = (seconds) => {
    let owed = 0;
    let lastHitch = -1;
    for (const end = p.t + seconds; p.t < end;) {
      const tick = 1000 / p.rate;
      const work = Math.max(p.cost(), tick);
      owed += work;
      const ticks = Math.max(1, Math.round(owed / tick));
      owed -= ticks * tick;
      let ms = ticks * tick;
      const h = hitch(p.t);
      if (h && Math.floor(p.t) !== lastHitch) { ms = h; lastHitch = Math.floor(p.t); p.hitches++; }
      p.t += ms / 1000;
      const next = pacer.frame(ms / 1000, { tier: p.tier, auto });
      if (next) { p.tier = next; p.tiers.push(next); pacer.retier(); }
    }
    return p;
  };
  return p;
}

test('the steps of a tier: scale to 0.9, the knobs in their order, scale to the floor; Sharp keeps the scale to the last', () => {
  const { knobs } = allKnobs();
  const steps = knobs.steps('high');
  const order = ORDER.filter((id) => knobs.get(id.split(':')[0]));   // without those that systems register themselves: `core.ladder.test.mjs`
  assert.ok(order.length >= 27);
  assert.deepEqual(steps.map((s) => s.id), order, 'High has every step, in the fixed order');
  const ids = (o) => ladder({ tier: 'high', goal: 'smooth', auto: true, knobs: steps, ...o }).map((s) => s.id);
  assert.deepEqual(ids({}), ['scale:0.95', 'scale:0.90', ...order, 'scale:0.85', 'scale:0.80']);
  assert.deepEqual(ids({ goal: 'sharp' }), [...order, 'scale:0.95', 'scale:0.90', 'scale:0.85', 'scale:0.80']);
  assert.equal(ids({ auto: false }).at(-1), 'scale:0.65', 'a tier the player chose has more room');
  assert.deepEqual(ladder({ tier: 'ultra', goal: 'smooth', auto: true, knobs: steps }).map((s) => s.id), ['scale:0.95', 'scale:0.90', 'scale:0.85'], 'ultra is left before anything is shed for it');
  assert.ok(knobs.steps('medium').length >= 12 && knobs.steps('medium').every(({ id }) => ORDER.includes(id)));
  assert.ok(knobs.steps('low').length >= 3);
});

test('a GPU 30 % too slow: jumps in the first three seconds, in order, and settles without swinging', () => {
  for (const truth of [0.6, 1, 1.4]) {
    const p = phone({ load: () => 1.3, truth }).play(3.2);
    assert.ok(p.pacer.taken.length >= 3, `${truth}: ${p.pacer.taken}`);
    p.play(3);
    assert.ok(p.cost() < 1.12 * 1000 / 60, `${truth}: ${p.cost().toFixed(1)} ms after six seconds`);
    p.play(1800);
    assert.equal(p.tier, 'high');
    assert.ok(p.cost() <= GOALS.smooth.slow, `${truth}: ${p.cost().toFixed(1)} ms`);
    // What it has given up is the beginning of the ladder, but for steps that did not hold when they were given back.
    const all = p.pacer.steps('high', true).map((s) => s.id);
    const last = Math.max(...p.pacer.taken.map((id) => all.indexOf(id)));
    assert.deepEqual(all.slice(0, last + 1).filter((id) => !p.pacer.taken.includes(id) && p.pacer.left.length === 0), []);
    const late = p.pacer.log.filter((e) => e.t > 600);
    assert.ok(late.length <= 2, `${truth}: ${late.length} changes after ten minutes`);
    for (const id of p.pacer.left) assert.ok(p.pacer.taken.includes(id), 'what did not hold twice stays down');
  }
});

test('without the quick start it goes one step at a time', () => {
  const p = phone({ load: () => 1.4, quick: false }).play(60);
  const downs = p.pacer.log.filter((e) => e.down.length);
  assert.ok(downs.length >= 3 && downs.every((e) => e.down.length === 1));
  assert.deepEqual(downs.slice(0, 3).map((e) => e.down[0]), ['scale:0.95', 'scale:0.90', ORDER[0]]);
});

test('a GPU half as fast as it should be reaches the tier below at once', () => {
  const p = phone({ load: () => 2.1 }).play(4);
  assert.deepEqual(p.tiers, ['medium']);
  p.play(900);
  assert.equal(p.tier, 'medium', 'and does not go back up');
  assert.deepEqual(p.tiers, ['medium']);
  assert.ok(p.cost() <= GOALS.smooth.slow);
  const slow = phone({ load: () => 2.1, quick: false }).play(300);
  assert.equal(slow.tier, 'medium', 'also step by step');
});

test('hitches alone shed nothing', () => {
  for (const ms of [50, 70, 120, 240, 400, 1500]) {
    for (const every of [1, 3, 7]) {
      const p = phone({ load: () => 0.8, hitch: (t) => (t > 1 && Math.floor(t) % every === 0 ? ms : 0) }).play(180);
      assert.ok(p.hitches > 20);
      assert.deepEqual([p.pacer.taken, p.tiers.filter((t) => t !== 'ultra')], [[], []], `${ms} ms every ${every} s`);
    }
  }
});

test('when the script fills the frame neither pixels nor the tier are given up, only knobs that save calls', () => {
  const { knobs } = allKnobs();
  const pacer = new Pacer({ knobs: (t) => knobs.steps(t) });
  pacer.start();
  for (let i = 0; i < 60 * 180; i++) assert.equal(pacer.frame(i % 2 ? 0.0333 : 0.0167, { tier: 'high', auto: true, script: 24 }), null);
  assert.equal(pacer.scale, 1);
  assert.ok(pacer.taken.includes('traffic.parked:1') && !pacer.taken.includes('sky.detail:1'), String(pacer.taken));
  assert.ok(pacer.log.every((e) => e.why === 'script'));
});

test('a cap of 30 Hz sheds nothing, for Smooth and Sharp; on the title it is known before play', () => {
  for (const goal of ['smooth', 'sharp']) {
    const p = phone({ load: () => 0.9, rate: 30, goal }).play(120);
    assert.deepEqual([p.pacer.taken, p.tiers, p.pacer.capped, p.pacer.scale], [[], [], true, 1], goal);
    const looked = p.pacer.log.filter((e) => e.why === 'cap');
    assert.equal(looked.length, 1, 'one look, a second long');
    p.rate = 60;
    p.play(20);
    assert.equal(p.pacer.capped, false);
  }
  const p = phone({ load: () => 0.9, rate: 30 });
  for (let i = 0; i < 90; i++) p.pacer.idle(1 / 30);
  assert.equal(p.pacer.capped, true);
  p.play(60);
  assert.deepEqual([p.pacer.log, p.pacer.taken], [[], []], 'no look needed');
});

test('headroom climbs back the same ladder, slowly, to the top', () => {
  const p = phone({ load: (t) => (t < 60 ? 1.3 : 0.7) }).play(60);
  const down = [...p.pacer.taken];
  assert.ok(down.length >= 3);
  p.play(400);
  assert.deepEqual(p.pacer.taken, []);
  const ups = p.pacer.log.filter((e) => e.t > 60 && e.up.length);
  assert.deepEqual(ups.map((e) => e.up[0]).slice(-3), down.slice(0, 3).reverse(), 'the first given up is the last to come back');
  for (const [i, e] of ups.entries()) if (i) assert.ok(e.t - ups[i - 1].t > 7, `${(e.t - ups[i - 1].t).toFixed(1)} s apart`);
});

test('a step that did not hold twice is left alone for the session', () => {
  let seen = 0;
  for (let load = 1.1; load < 1.75; load += 0.03) {
    const p = phone({ load: () => load, truth: 1.5 }).play(1500);
    for (const id of p.pacer.left) {
      seen++;
      const given = p.pacer.log.filter((e) => e.up.includes(id));
      assert.equal(given.length, 2, `${load.toFixed(2)}: ${id} given back ${given.length} times`);
      assert.ok(p.pacer.taken.includes(id));
    }
    assert.ok(p.pacer.log.filter((e) => e.t > 1000).length <= 1, `${load.toFixed(2)} settles`);
  }
  assert.ok(seen >= 3, String(seen));
});

test('Sharp keeps the pixels and lets frames grow to 25 ms before it sheds', () => {
  const p = phone({ load: () => 1.3, goal: 'sharp' }).play(120);
  assert.deepEqual([p.pacer.taken, p.pacer.scale], [[], 1]);
  const q = phone({ load: () => 1.7, goal: 'sharp' }).play(120);
  assert.equal(q.pacer.scale, 1);
  assert.ok(q.pacer.taken.length >= 3);
});

test('a knob set by hand is no step of the ladder, and keeps its level', () => {
  const { knobs, applied, config } = allKnobs();
  knobs.setHand('post.ao', 0);
  knobs.setHand('vehicles.cube', 1);
  const pacer = new Pacer({ knobs: (t) => knobs.steps(t) });
  for (let i = 0; i < 60 * 120; i++) if (pacer.frame(0.0235, { tier: 'high', auto: false })) assert.fail('the tier is the player’s');
  assert.ok(pacer.taken.length > 15, 'everything else has gone');
  knobs.shed(pacer.levels);
  assert.deepEqual([applied.get('post.ao'), applied.get('vehicles.cube'), applied.get('post.smaa')], [0, 1, 1]);
  assert.equal(config.get('gfx.knob.post.ao'), 0);
  knobs.setHand('post.ao', null);
  assert.equal(knobs.steps('high').some((s) => s.knob === 'post.ao'), true);
});

test('knobs: levels by tier, registering again, a value applied once', () => {
  const { knobs, ctx } = allKnobs({ quality: 'medium' });
  assert.equal(knobs.level('shadow.soft'), 1, 'Medium starts there');
  assert.deepEqual(knobs.choices('shadow.soft'), [0, 1, 2], 'a uniform: finer than the tier is possible by hand');
  assert.deepEqual(knobs.choices('vehicles.near'), [1, 2]);
  assert.equal(knobs.list().some((d) => d.id === 'vehicles.cube'), false, 'Medium has none');
  delete knobs.register;                           // the real one from here on
  let n = 0;
  const o = { id: 'test.one', system: 'test', label: 'x', levels: ['a', 'b'], saves: [null, { share: 0.01 }], start: { medium: 0 }, apply: () => { n++; } };
  const remove = knobs.register(o);
  knobs.apply();
  knobs.apply();
  assert.equal(n, 1);
  knobs.shed(new Map([['test.one', 1]]));
  assert.equal(n, 2);
  assert.equal(knobs.steps().at(-1).id, 'test.one:1', 'a knob outside the order comes last');
  let again = 0;
  knobs.register({ ...o, apply: () => { again++; } });
  remove();                                        // of the old one: no effect
  knobs.apply();
  assert.deepEqual([n, again, !!knobs.get('test.one')], [2, 1, true]);
  assert.throws(() => knobs.register({ ...o, saves: [null, {}] }), /what it saves/);
  assert.throws(() => knobs.register({ ...o, id: 'one' }), /<system>/);
  assert.throws(() => knobs.setHand('test.one', 5), RangeError);
  const told = [];
  ctx.debug.error = (id, error, where) => told.push(where);
  knobs.register({ ...o, id: 'test.bad', apply: () => { throw new Error('no'); } });
  knobs.apply();
  assert.deepEqual(told, ['knob test.bad'], 'one that fails is recorded and stops nothing');
});

test('every knob has its words in both languages, and stands in the table of core.md with its share', async () => {
  const { knobs } = allKnobs();
  const doc = await readFile(new URL('../../docs/systems/core.md', import.meta.url), 'utf8');
  for (const def of knobs.list('high')) {
    for (const lang of ['en', 'pt']) for (const key of [def.label, ...def.levels]) assert.ok(key.split('.').slice(1).reduce((o, k) => o[k], KNOB_STRINGS[lang]), `${lang} ${key}`);
    for (let i = 1; i < def.levels.length; i++) {
      const row = doc.split('\n').find((l) => l.startsWith('|') && l.includes(`\`${def.id}:${i}\``));
      assert.ok(row, `${def.id}:${i} in core.md`);
      assert.ok(row.includes(`${+(def.saves[i].share * 100).toFixed(1)} %`), `${def.id}:${i}: share in core.md`);
    }
  }
});

test('shadows: what each level asks core for', () => {
  const { high, medium } = SHADOWS;
  assert.deepEqual(trimmedShadow(high, {}), { ...high });
  assert.equal(trimmedShadow(high, { soft: 1 }).soft, 1);
  assert.equal(trimmedShadow(medium, { soft: 1 }).soft, 1);
  assert.equal(trimmedShadow(medium, { soft: 0 }).soft, 1, 'as asked');
  assert.equal(trimmedShadow(high, { soft: 2 }).soft, 0);
  assert.deepEqual(trimmedShadow(high, { far: 1, size: 1 }), { mapSize: 768, splits: [35, 160], every: [1, 2], soft: 2 });
  assert.deepEqual(trimmedShadow(medium, { far: 2 }).splits, [30, 90]);
  assert.deepEqual(high.splits, [18, 65, 260], 'the table is left alone');
});

test('the book of hitches: when, how long, and what ran', () => {
  const book = new Hitches();
  const held = { programs: 5, textures: 10, geometries: 20 };
  const scheduler = { ms: 0, _slice() { const end = performance.now() + this.ms; while (performance.now() < end); } };
  book.watch(scheduler);
  let t = 0;
  const frame = (ms, script = 3) => { t += ms / 1000; return book.frame(ms / 1000, t, { script, ...held }); };
  for (let i = 0; i < 60; i++) assert.equal(frame(16.7), null);
  assert.equal(frame(33.4), null, 'one frame dropped is no hitch');
  // A long slice in one frame shows as the time to the next.
  scheduler.ms = 30;
  scheduler._slice({ label: 'terrain.maps' });
  frame(16.7);
  assert.equal(frame(60).label, 'terrain.maps');
  frame(16.7);
  held.programs++;
  frame(16.7);
  assert.equal(frame(90).label, 'shaders');
  held.textures++;
  frame(16.7);
  assert.equal(frame(90).label, 'uploads');
  frame(16.7, 80);
  assert.equal(frame(90).label, 'script');
  frame(16.7);
  assert.equal(frame(200).label, 'other');
  assert.equal(book.count, 5);
  scheduler._slice({ label: 'terrain.maps' });
  frame(16.7);
  assert.equal(frame(60).ms, 60);
  assert.deepEqual(book.commonest(1), [['terrain.maps', 2]]);
  assert.ok(hitchOver(33.3) > 60, 'under a cap of 30 Hz one dropped frame is none either');
});

test('the log: median and slowest hundredth of the last minute', () => {
  const log = new PlayLog();
  assert.equal(log.recent(), null);
  for (let i = 0; i < 6000; i++) log.frame(i < 3000 ? 0.05 : i % 100 === 0 ? 0.04 : 1 / 60);
  const r = log.recent();
  assert.equal(r.frames, 3600);
  assert.ok(Math.abs(r.median - 1000 / 60) < 0.01 && r.low > 39, JSON.stringify(r));
});

/** The game around `Pace`, as far as it needs one. */
function game({ storage = store(), start = 'high' } = {}) {
  const events = new EventBus(() => {});
  const config = new Config({ storage, events });
  const ctx = { events, config, storage, systems: {}, time: { paused: false }, debug: { cmd: {}, error: (id, error) => { throw error; } }, gfx: {} };
  config.phone = true;
  config.autoTier = !config.get('core.quality');
  ctx.game = new Game(ctx, null);
  ctx.game.phase = 'play';
  const knobs = new Knobs(ctx);
  const applied = new Map();
  for (const id of ['shadow.soft', 'post.ao']) knobs.register({ id, system: 'x', label: 'x', levels: ['a', 'b'], saves: [null, { share: 0.1 }], start: { high: 0 }, apply: (level) => applied.set(id, level) });
  const pace = new Pace(ctx, knobs);
  config.applyQuality(config.get('core.quality') || start);
  events.emit('core:play', {});
  return { ctx, config, knobs, pace, applied, events, async play(seconds, ms = 1000 / 60) {
    for (let t = 0; t < seconds; t += ms / 1000) {
      pace.frame(ms / 1000, false);
      if (ctx.game._changing) await ctx.game._changing;
    }
  } };
}

test('the rung that held is kept for this phone and used at the next start', async () => {
  const storage = store();
  const a = game({ storage });
  await a.play(1.6, 21);
  const { taken } = a.pace.pacer;
  assert.ok(taken.length >= 2 && a.config.renderScale === 0.9, String(taken));
  assert.equal(heldRung(storage), null, 'not yet proven');
  await a.play(25, 18);
  assert.deepEqual([heldRung(storage).tier, heldRung(storage).taken], ['high', taken]);
  storage.remove('marginal.tierguard');            // the session ended well
  const b = game({ storage });
  assert.deepEqual([b.pace.pacer.taken, b.config.renderScale, b.applied.get('shadow.soft') ?? 0], [taken, 0.9, a.applied.get('shadow.soft') ?? 0], 'before the first frame');
  assert.equal(b.config.reason, 'start');
  const old = store({ pace: { ...heldRung(storage), t: Date.now() - 4 * 24 * 3600 * 1000 } });
  assert.deepEqual(game({ storage: old }).pace.pacer.taken, [], 'forgotten after three days');
});

test('a tier that could not be held is not tried again by itself; the player may', async () => {
  const storage = store();
  const a = game({ storage });
  await a.play(4, 45);
  assert.equal(a.config.quality, 'medium');
  await a.play(40);
  const held = heldRung(storage);
  assert.deepEqual([held.tier, held.lost], ['medium', 'high']);
  storage.remove('marginal.tierguard');            // the session ended well
  const b = game({ storage });
  assert.deepEqual([b.config.quality, b.config.reason, b.pace.pacer.ceiling], ['medium', 'held', 1]);
  await b.play(120);
  assert.equal(b.config.quality, 'medium');
  await b.ctx.game.setQuality('high');
  assert.equal(b.config.quality, 'high');
});

test('the player’s tier and scale floor: auto off keeps the tier at any speed', async () => {
  const g = game({ storage: store({ 'marginal.settings': { 'core.quality': 'high' } }) });
  await g.play(60, 60);
  assert.deepEqual([g.config.quality, g.config.renderScale], ['high', 0.65]);
  assert.ok(phoneScaleFloor('high') > 0.65);
  g.config.set('gfx.goal', 'sharp');
  assert.equal(g.pace.pacer.goal, 'sharp');
  assert.equal(g.config.renderScale, 1, 'Sharp starts with all pixels');
});

test('back to the title within the wipe of the poster: it stays', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const card = { style: {}, classList: { add() {}, remove() {} } };
  globalThis.document = { getElementById: () => card };
  try {
    const g = new Game({ events: new EventBus(() => {}) }, null);
    g.hideCard();
    t.mock.timers.tick(200);
    g.showCard();
    t.mock.timers.tick(1000);
    assert.equal(card.style.display, '');
    g.hideCard();
    t.mock.timers.tick(450);
    assert.equal(card.style.display, 'none');
  } finally {
    delete globalThis.document;
  }
});
