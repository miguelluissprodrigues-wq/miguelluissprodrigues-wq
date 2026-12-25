/**
 * The pace keeper where frames are long in steady patterns, for seconds at the start, by our own script, or over a quarter of a second; and
 * what it remembers from one day and one build to the next (docs/systems/core.md, "Pace").
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CRAWL, Crawl, GOALS, Pace, Pacer, TIER_PIXELS, buildOf, heldRung } from '../../src/core/gfx/pace.js';
import { stepRows } from '../../src/core/gfx/report.js';
import { Knobs } from '../../src/core/gfx/knobs.js';
import { wireKnobs } from '../../src/core/gfx/wiring.js';
import { BUILDERS, Config, TIERS } from '../../src/core/config.js';
import { EventBus } from '../../src/core/events.js';
import { Game } from '../../src/core/game.js';

const store = (given = {}) => {
  const map = new Map(Object.entries(given));
  return { available: true, get: (k) => map.get(k), set: (k, v) => { map.set(k, v); return true; }, remove: (k) => map.delete(k), map };
};
/** The game's own knobs, all with something to act on. */
function allKnobs() {
  const ctx = { config: new Config({ storage: store(), events: new EventBus(() => {}) }), events: new EventBus(() => {}), systems: {}, debug: { cmd: {}, error: (id, error) => { throw error; } } };
  const knobs = new Knobs(ctx);
  const { register } = knobs;
  knobs.register = (o) => register.call(knobs, { ...o, ready: () => true, release: undefined, apply() {} });
  wireKnobs(ctx, {}, knobs);
  return knobs;
}
/** Frames of given lengths, whatever is shed. `ms(i, t, tier)`; `script(i, t, tier)`: ms of our own. */
function pattern({ ms, script = () => 4, seconds = 300, tier = 'high', auto = true, goal = 'smooth', start = true }) {
  const knobs = allKnobs();
  const pacer = new Pacer({ knobs: (t) => knobs.steps(t), goal });
  if (start) pacer.start();
  const p = { pacer, tier, tiers: [], at: [], t: 0 };
  for (let i = 0; p.t < seconds; i++) {
    const s = ms(i, p.t, p.tier) / 1000;
    p.t += s;
    const next = pacer.frame(s, { tier: p.tier, auto, script: script(i, p.t, p.tier) });
    if (next) { p.tier = next; p.tiers.push(next); p.at.push(p.t); pacer.retier(); }
  }
  return p;
}
const raised = (p, from = 'high') => [from, ...p.tiers].some((t, i, all) => i && TIERS.indexOf(t) > TIERS.indexOf(all[i - 1]));

/** A GPU behind 60 Hz: on High with nothing shed a frame costs `load(t)` × 16.7 ms. */
const TIME = { low: 0.15, medium: 0.45, high: 1, ultra: 1.25 };
function gpu({ load, seconds }) {
  const knobs = allKnobs();
  const pacer = new Pacer({ knobs: (t) => knobs.steps(t) });
  pacer.start();
  const p = { pacer, tier: 'high', tiers: [], at: [], t: 0 };
  const share = (id) => { const [knob, level] = id.split(':'); return knobs.get(knob).saves[level].share; };
  const tick = 1000 / 60;
  let owed = 0;
  while (p.t < seconds) {
    let k = 0.2 + 0.8 * pacer.scale ** 2;
    for (const id of pacer.taken) if (!id.startsWith('scale:')) k *= 1 - share(id);
    owed += Math.max(tick, load(p.t) * tick * TIME[p.tier] * k);
    const ticks = Math.max(1, Math.round(owed / tick));
    owed -= ticks * tick;
    p.t += (ticks * tick) / 1000;
    const next = pacer.frame((ticks * tick) / 1000, { tier: p.tier, auto: true, script: 4 });
    if (next) { p.tier = next; p.tiers.push(next); p.at.push(p.t); pacer.retier(); }
  }
  return p;
}

test('every third, fourth or sixth frame long is a slow game, not a row of hitches: it sheds and never raises', () => {
  for (const every of [2, 3, 4, 6]) {
    for (const long of [50, 66, 100]) {
      for (const goal of ['smooth', 'sharp']) {
        const p = pattern({ ms: (i) => (i % every === 0 ? long : 1000 / 60), goal });
        const mean = ((every - 1) * 1000 / 60 + long) / every;
        const what = `${goal}, every ${every}. frame ${long} ms`;
        assert.equal(raised(p), false, what + ': raised');
        assert.ok(p.pacer.log.every((e) => !e.up.length || mean <= GOALS[goal].slow), what + ': gave a step back');
        if (mean > GOALS[goal].slow) assert.ok(p.pacer.taken.length + p.tiers.length > 0, what + ': shed nothing');
      }
    }
  }
});

test('rare hitches that eat the goal shed nothing, but nothing is given back or raised for them either', () => {
  for (const ms of [120, 240, 400]) {
    let next = 1;
    const p = pattern({ ms: (i, t) => { if (t < next) return 1000 / 60; next = Math.floor(t) + 1; return ms; } });
    assert.deepEqual([p.tiers, p.pacer.taken], [[], []], `${ms} ms every second`);
  }
});

test('a phone that needs more than a quarter of a second for every frame is helped, too', () => {
  for (const ms of [249, 251, 260, 300, 400, 700]) {
    const p = pattern({ ms: () => ms, seconds: 60 });
    assert.deepEqual([p.tiers, p.pacer.wish], [['medium'], 'low'], `${ms} ms`);
    assert.ok(p.pacer.taken.length > 12 && p.pacer.scale === 0.65, `${ms} ms: all of Medium that can go`);
    assert.ok(p.at[0] < 7.5, `${ms} ms: ${p.at[0].toFixed(1)} s to the first step`);
    const own = pattern({ ms: () => ms, seconds: 60, auto: false });
    assert.deepEqual(own.tiers, [], 'the player’s tier stays');
    assert.ok(Math.abs(own.pacer.scale - 0.65) < 1e-9 && own.pacer.taken.length > 20, `${ms} ms: everything else goes`);
  }
  const mixed = pattern({ ms: (i) => (i % 3 ? 1000 / 60 : 300), seconds: 60 });
  assert.deepEqual([mixed.tier, mixed.pacer.wish], ['medium', 'low'], 'every third frame 300 ms');
  // Loading: three long frames in a row now and then.
  const loading = pattern({ ms: (i) => (i > 300 && i % 600 < 3 ? 400 : 1000 / 60), seconds: 120 });
  assert.deepEqual([loading.tiers.filter((t) => t !== 'ultra'), loading.pacer.taken], [[], []]);
});

test('a slow first moment does not decide the session: steps go first, the tier only when a later window confirms it', () => {
  for (const [load, until] of [[2.2, 2.4], [1.9, 3]]) {
    const p = gpu({ load: (t) => (t < until ? load : 0.6), seconds: 120 });
    assert.deepEqual(p.tiers.filter((t) => t !== 'ultra'), [], `${load} for ${until} s`);
    const quick = p.pacer.log[0];
    assert.ok(quick.why === 'quick' && quick.down.some((id) => !id.startsWith('scale:')), 'scale and knobs');
  }
});

test('a tier lost at the start comes back once after two minutes of room, and is left alone after the second failure', () => {
  for (const [load, until] of [[2.2, 3], [2.6, 3], [2.6, 4], [2.1, 10], [3, 6]]) {
    const p = gpu({ load: (t) => (t < until ? load : 0.6), seconds: 1800 });
    assert.ok(['high', 'ultra'].includes(p.tier), `${load} for ${until} s: ${p.tier}, ${p.tiers}`);
    assert.ok(p.tiers.length <= 3);
  }
  // Slow all the time: a look with more pixels on Medium tells, High is not built for it.
  const slow = gpu({ load: () => 2.2, seconds: 1800 });
  assert.deepEqual(slow.tiers, ['medium']);
  assert.equal(slow.pacer.log.filter((e) => e.why === 'look').length, 1, 'one look');
  // The look deceives: High is tried once more, then never again.
  const again = pattern({ ms: (i, t, tier) => (tier === 'high' ? 41 : 1000 / 60), seconds: 3600 });
  assert.deepEqual(again.tiers, ['medium', 'high', 'medium']);
  assert.ok(again.at[1] - again.at[0] > 120);
});

test('the look at the tier above draws its pixels', () => {
  const config = new Config({ storage: store(), events: new EventBus(() => {}) });
  config.phone = true;
  for (const tier of TIERS) {
    config._quality = tier;
    assert.equal(TIER_PIXELS[tier] * 1e6, config.knobs.maxPixels, tier);
  }
});

test('our own script in the way: known behind a display of 60 Hz, sheds what costs calls, then the tier once', () => {
  // 18 ms of script are 33 ms of frame: no GPU is slow here.
  for (const ms of [18, 22, 26]) {
    const p = pattern({ ms: () => 1000 / 30, script: () => ms, seconds: 40 });
    assert.equal(p.pacer.scale, 1, `${ms} ms: the pixels stay`);
    assert.ok(p.pacer.log.every((e) => e.why === 'script'), JSON.stringify(p.pacer.log.map((e) => e.why)));
    assert.ok(p.pacer.taken.includes('traffic.cars:1') || p.tiers.length, 'what costs calls is gone');
  }
  // Every third frame is a long one of ours.
  const jobs = pattern({ ms: (i) => (i % 3 ? 1000 / 60 : 66.7), script: (i) => (i % 3 ? 5 : 55), seconds: 40 });
  assert.equal(jobs.pacer.scale, 1);
  assert.ok(jobs.pacer.log.length && jobs.pacer.log.every((e) => e.why === 'script'));
  // Medium does less: it helps, and holds.
  const helped = pattern({ ms: (i, t, tier) => (tier === 'high' ? 50 : 1000 / 60), script: (i, t, tier) => (tier === 'high' ? 38 : 12), seconds: 60 });
  assert.deepEqual(helped.tiers, ['medium']);
  // It does not: not further down for it.
  const not = pattern({ ms: () => 50, script: () => 38, seconds: 600 });
  assert.deepEqual(not.tiers, ['medium']);
  // A slow GPU and a little script: the GPU is what is slow.
  const p = pattern({ ms: () => 21, script: () => 6, seconds: 20 });
  assert.ok(p.pacer.scale < 1);
});

/** The game around `Pace`. */
function game({ storage, build = 'a', data = 'd1', phone = true }) {
  const events = new EventBus((error) => { throw error; });
  const config = new Config({ storage, events });
  const ctx = { build, world: { manifest: { build: data } }, events, config, storage, systems: {}, time: { paused: false }, debug: { cmd: {}, error: (id, error) => { throw error; } }, gfx: {} };
  config.phone = phone;
  config.autoTier = true;
  ctx.game = new Game(ctx, null);
  ctx.game.phase = 'play';
  ctx.game._booted = true;
  const out = { builds: 0, told: [] };
  ctx.game.reinit = async (change) => { out.builds++; change(); config.rebuilt(); };
  events.forOwner('terrain').on('quality:change', ({ quality }) => out.told.push('terrain ' + quality));
  events.forOwner('peds').on('quality:change', ({ quality }) => out.told.push('peds ' + quality));
  const pace = new Pace(ctx, new Knobs(ctx));
  config.applyQuality('high');
  events.emit('core:play', {});
  return Object.assign(out, { ctx, config, pace, async play(seconds, ms = 1000 / 60) {
    for (let t = 0; t < seconds; t += ms / 1000) {
      pace.frame(ms / 1000, false);
      if (ctx.game._changing) { await ctx.game._changing; await null; await null; await null; }
    }
  } });
}
const DAY = 24 * 3600 * 1000;

test('a lost tier is forgotten three days after it was lost, however often one plays', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const storage = store();
  const first = game({ storage });
  await first.play(6, 45);
  assert.equal(first.config.quality, 'medium');
  await first.play(20);
  assert.equal(heldRung(storage, 'a').lost, 'high');
  for (let day = 1; day <= 5; day++) {
    t.mock.timers.tick(DAY);
    storage.remove('marginal.tierguard');
    const g = game({ storage });
    if (day < 3) assert.deepEqual([g.config.quality, g.config.reason], ['medium', 'held'], `day ${day}`);
    else assert.ok(TIERS.indexOf(g.config.quality) >= 2, `day ${day}: ${g.config.quality}`);
    await g.play(60);                              // too short for another try
  }
});

test('the second loss of a tier counts from its own day, and holds across sessions', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const storage = store();
  const a = game({ storage });
  await a.play(6, 45);
  await a.play(300);
  assert.ok(a.config.quality !== 'medium', 'two minutes of room: ' + a.config.quality);
  a.pace.pacer.ceiling = 2;
  if (a.config.quality === 'ultra') await a.ctx.game.setQuality('high', { auto: true });
  await a.play(40, 45);
  assert.ok(['medium', 'low'].includes(a.config.quality));
  await a.play(20);
  t.mock.timers.tick(DAY);
  storage.remove('marginal.tierguard');
  const b = game({ storage });
  await b.play(900);
  assert.ok(['medium', 'low'].includes(b.config.quality), 'twice is enough: ' + b.config.quality);
});

test('two tiers lost: the lower one comes back, the upper one is still known as lost; every session keeps its side of Low', async () => {
  const storage = store();
  const next = () => { storage.remove('marginal.tierguard'); return game({ storage }); };
  const a = next();
  a.told.length = 0;
  await a.play(30, 45);
  assert.deepEqual([a.config.quality, a.config.built, a.builds, a.ctx.game.offer, heldRung(storage, 'a').tier], ['medium', 'high', 0, 'low', 'low']);
  assert.deepEqual(a.told, ['peds medium'], 'a light change: the world is not told');
  const b = next();
  assert.deepEqual([b.config.quality, b.config.built, b.config.reason, b.ctx.game.offer], ['low', 'low', 'held', null]);
  for (let i = 0; i < 60 && !b.ctx.game.offer; i++) await b.play(10);
  assert.deepEqual([b.config.quality, b.ctx.game.offer, b.builds], ['low', 'medium', 0]);
  const g = next();
  assert.equal(g.config.quality, 'medium');
  await g.play(20);
  const { lost, losses } = heldRung(storage, 'a');
  assert.deepEqual([lost, losses.tier, losses.n], ['high', 'high', 1]);
});

test('a game that crawls is brought to Low at once; nothing less is', async () => {
  const c = new Crawl();
  const run = (ms, seconds) => { for (let t = 0; t < seconds; t += ms / 1000) if (c.frame(ms / 1000)) return t; return -1; };
  assert.equal(run(80, 300), -1, 'twelve and a half a second');
  const at = run(90, 60);
  assert.ok(at >= CRAWL.seconds - 1 && at < CRAWL.seconds + 2, String(at));
  c.reset();
  for (let k = 0; k < 40; k++) { assert.equal(run(120, 7), -1); assert.equal(run(16, 2), -1); }
  c.reset();
  assert.equal(c.frame(30), false, 'one freeze is one second');
  assert.equal(run(16, 5), -1);
  c.reset(5);
  assert.equal(run(120, 14), -1, 'a wait is not counted');
  assert.ok(run(120, 3) >= 0);
  for (const phone of [true, false]) {
    const g = game({ storage: store(), phone });
    // On a phone the keeper has made the light change and shed everything long before; a computer has only this.
    await g.play(CRAWL.start + CRAWL.seconds + (phone ? -1 : 2), 100);
    assert.deepEqual([g.builds, g.config.quality, g.config.built], [0, 'medium', 'high'], 'the light change is tried first');
    await g.play(3 * (CRAWL.settle + CRAWL.seconds), 100);
    assert.deepEqual([g.builds, g.config.quality, g.config.built], [1, 'low', 'low'], phone ? 'phone' : 'computer');
    if (phone) assert.deepEqual(g.pace.pacer.steps('medium', true).length, new Set(g.pace.pacer.log.filter((e) => !e.tier || e.tier === 'medium').flatMap((e) => e.down)).size, 'no step was left');
  }
});

test('no loading pause for a slow start, after a teleport, or for a High that crawls while Medium runs', async () => {
  for (const phone of [true, false]) {
    const start = game({ storage: store(), phone });
    await start.play(14, 100);                     // uploads, shaders, the first tiles
    await start.play(120, 40);
    assert.equal(start.builds, 0);
    start.ctx.events.emit('game:teleport', {});
    start.ctx.events.emit('game:resume', {});
    await start.play(14, 120);
    await start.play(60, 40);
    assert.equal(start.builds, 0, 'the same after a teleport');

    const g = game({ storage: store(), phone });
    for (let t = 0; t < 180; t += 0.5) await g.play(0.5, g.config.quality === 'high' ? 100 : 50);
    assert.deepEqual([g.builds, g.config.quality, g.config.built], [0, 'medium', 'high'], phone ? 'phone' : 'computer');
  }
});

test('one heavy place does not cost the next session its tier: a Medium that runs again, with whatever steps, is what is stored', async () => {
  const storage = store();
  for (let session = 0; session < 3; session++) {
    storage.remove('marginal.tierguard');
    const g = game({ storage });
    if (session) assert.equal(g.config.quality, 'medium');
    // Whole Medium takes a little too long for 60 Hz: it holds with a step or two of its scale.
    const ms = (heavy) => (g.config.quality === 'high' ? 45 : heavy ? 60 : g.pace.pacer.scale > 0.91 ? 20 : 1000 / 60);
    const play = async (seconds, heavy = false) => { for (let t = 0; t < seconds; t += 0.25) await g.play(0.25, ms(heavy)); };
    await play(90);
    await play(30, true);
    assert.deepEqual([g.ctx.game.offer, heldRung(storage, 'a').tier], ['low', 'low'], 'while it is that slow Low is what would run');
    await play(60);
    const held = heldRung(storage, 'a');
    assert.deepEqual([g.ctx.game.offer, held.tier, held.lost, g.builds], [null, 'medium', 'high', 0]);
    assert.ok(g.pace.pacer.taken.length > 0, 'with something shed');
  }
});

test('the offer: taken it changes the tier now and goes on choosing by itself; on a computer it waits for the next start, too', async () => {
  const g = game({ storage: store() });
  await g.play(30, 45);
  assert.equal(g.ctx.game.offer, 'low');
  await g.ctx.game.takeOffer();
  assert.deepEqual([g.builds, g.config.quality, g.ctx.game.offer, g.config.autoTier, g.pace.pacer.wish], [1, 'low', null, true, null]);

  const storage = store();
  const desk = game({ storage, phone: false });
  await desk.ctx.game.setQuality('low', { auto: true });         // the rule of main.js
  assert.deepEqual([desk.builds, desk.config.quality, desk.ctx.game.offer, heldRung(storage, 'a').tier], [0, 'high', 'low', 'low']);
  storage.remove('marginal.tierguard');
  assert.equal(game({ storage, phone: false }).config.quality, 'low');
  // The player’s own word is always carried out whole.
  const own = game({ storage: store() });
  await own.play(8, 45);
  assert.deepEqual([own.config.quality, own.config.built], ['medium', 'high']);
  own.told.length = 0;
  await own.ctx.game.setQuality('medium');
  assert.deepEqual([own.config.built, own.told], ['medium', ['terrain medium', 'peds medium']]);
});

test('a light change takes one frame for every system, and a rebuild or the next change waits for nobody', async () => {
  const g = game({ storage: store() });
  const { ctx, told } = g;
  ctx.stream = { manual: false };                  // frames by the clock
  const passes = [];
  ctx.gfx.knobs = g.pace.knobs;
  g.pace.knobs.register({ id: 'post.ao', system: 'post', label: 'x', levels: ['a', 'b'], start: { medium: 0, high: 0 }, saves: [null, { share: 0.1 }], apply: (l) => passes.push(l) });
  ctx.events.forOwner('audio').on('quality:change', ({ quality, prev }) => told.push(`audio ${prev} ${quality}`));
  told.length = passes.length = 0;
  let done = false;
  const change = ctx.game.setQuality('medium', { auto: true }).then(() => { done = true; });
  await null; await null; await null;
  assert.deepEqual([g.config.quality, g.config.built, told], ['medium', 'high', []], 'before the first frame');
  const frames = [];
  for (let i = 0; i < 20 && !done; i++) {
    const n = told.length;
    ctx.game.takeTurn();
    frames.push(told.length - n);
    for (let k = 0; k < 6; k++) await null;
  }
  await change;
  assert.deepEqual(told, ['peds medium', 'audio high medium']);
  assert.ok(Math.max(...frames) === 1, String(frames));
  assert.ok(!passes.includes(1), 'no pass rests during the change: its programs were made while the game loaded');
  const back = ctx.game.setQuality('high', { auto: true });
  await null; await null; await null;
  ctx.game._endTurns();                            // what `reinit` does
  await back;
  assert.equal(ctx.game.takeTurn(), undefined);
});

test('every system that builds the world is left alone by a light change', async () => {
  const { readFile, readdir } = await import('node:fs/promises');
  const src = new URL('../../src/', import.meta.url);
  const found = [];
  for (const dir of ['world/', 'dev/']) {
    for (const file of await readdir(new URL(dir, src), { recursive: true })) {
      if (!file.endsWith('.js')) continue;
      const text = await readFile(new URL(dir + file, src), 'utf8');
      if (!/\.on\('quality:change'/.test(text)) continue;
      const id = /^ {2,4}id: '(\w+)'/m.exec(text)?.[1];
      assert.ok(id, `${dir + file} listens to quality:change and is no system: its owner cannot be told apart`);
      found.push(id);
      assert.ok(BUILDERS.has(id), `${id} would build anew in the middle of play: add it to BUILDERS in src/core/config.js`);
    }
  }
  assert.ok(found.length >= 6, String(found));
});

test('a light change keeps what programs and buffers were made for', () => {
  const config = new Config({ storage: store(), events: new EventBus(() => {}) });
  config.phone = true;
  config.applyQuality('high');
  const high = config.knobs;
  config.applyQuality('medium', { light: true });
  const k = config.knobs;
  assert.equal(k, config.knobs, 'the same object every frame');
  assert.deepEqual([k.maxPixels, k.lod0Radius, k.shadowDistance], [1.5e6, 300, 160]);
  assert.deepEqual([k.spotLights, k.pointLights, k.terrainStepFar, k.keep0, k.keep1], [high.spotLights, high.pointLights, high.terrainStepFar, high.lod0Radius, high.lod1Radius]);
  config.applyQuality('high', { light: true });
  assert.equal(config.knobs, high);
  config.applyQuality('medium');
  config.applyQuality('high', { light: true });
  assert.deepEqual([config.knobs.lod0Radius, config.knobs.maxPixels, config.knobs.pointLights], [300, 2.3e6, 2], 'a world of Medium has no room for the rings of High');
});

test('a new build, of the code or of the map, is measured afresh', async () => {
  const storage = store();
  const a = game({ storage });
  await a.play(6, 45);
  await a.play(20);
  assert.equal(heldRung(storage, 'a').tier, 'medium');
  assert.equal(heldRung(storage, 'b'), null);
  storage.remove('marginal.tierguard');
  const code = game({ storage: store(Object.fromEntries(storage.map)), build: 'b' });
  assert.deepEqual([code.config.quality, code.config.reason], ['high', 'start']);
  const map = game({ storage, data: 'd2' });       // known only when the world is there: it climbs at once instead of in two minutes
  await map.play(40);
  assert.ok(['high', 'ultra'].includes(map.config.quality), map.config.quality);
});

test('the report keeps the jump at the start and every change of tier, and counts rows of steps', () => {
  const step = (t, why, o) => ({ t, why, ms: 20, down: [], up: [], ...o });
  const log = [step(1.4, 'quick', { down: ['scale:0.95', 'a.b:1'] }), step(3.8, 'slow', { tier: 'medium', ms: 31 })];
  for (let i = 0; i < 9; i++) log.push(step(20 + 2 * i, 'slow', { down: [`k.x:${i + 1}`] }));
  for (let i = 0; i < 9; i++) log.push(step(60 + 8 * i, 'calm', { up: [`k.x:${9 - i}`] }));
  log.push(step(300, 'calm', { tier: 'high' }));
  const rows = stepRows(log);
  assert.deepEqual(rows.map((e) => [e.t, e.why, e.tier, e.down.length, e.up.length]), [
    [1.4, 'quick', undefined, 2, 0], [3.8, 'slow', 'medium', 0, 0], [20, 'slow', undefined, 9, 0], [60, 'calm', undefined, 0, 9], [300, 'calm', 'high', 0, 0],
  ]);
  assert.equal(rows[2].until, 36);
  assert.equal(log[2].down.length, 1, 'the log is left alone');
  // An hour of swinging does not push the start out of the log.
  const pacer = new Pacer();
  pacer._note('quick', 40, { down: ['scale:0.95'] });
  for (let i = 0; i < 200; i++) pacer._note(i % 2 ? 'slow' : 'calm', 20, {});
  assert.deepEqual([pacer.log.length, pacer.log[0].why], [60, 'quick']);
});

test('builds are told apart by the place of the core in the one code file, in the words of both engines', () => {
  const chrome = (line) => `Error\n    at buildOf (https://host.example/v1/src/app.js:${line}:9)\n    at new Pace (https://host.example/v1/src/app.js:${line + 60}:5)`;
  const safari = 'buildOf@https://host.example/v2/src/app.js:120:9\nPace@https://host.example/v2/src/app.js:180:5';
  assert.equal(buildOf(chrome(120)), '0.120.180');
  assert.equal(buildOf(safari), '0.120.180', 'whatever the address of the version');
  assert.notEqual(buildOf(chrome(121)), buildOf(chrome(120)));
  assert.equal(buildOf('Error\n at buildOf (http://localhost/src/core/gfx/pace.js:9:1)'), '', 'served from its sources');
});
