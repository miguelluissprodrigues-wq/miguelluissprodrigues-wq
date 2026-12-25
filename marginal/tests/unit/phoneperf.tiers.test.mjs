/** The tier rule for phones, the crash guard and the ceiling of the device (docs/PHONE.md §1). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Config, PHONE_BUDGETS, TIER_KNOBS, initialTier, phoneScaleFloor, pixelRatio } from '../../src/core/config.js';
import { EventBus } from '../../src/core/events.js';
import { TierGuard } from '../../src/core/tierguard.js';
import { Game } from '../../src/core/game.js';
import { Pace } from '../../src/core/gfx/pace.js';
import { missingFor, tierFor } from '../../src/core/gfx/probe.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Phone) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36';

const store = (given = {}) => {
  const map = new Map(Object.entries(given));
  return { available: true, get: (k) => map.get(k), set: (k, v) => { map.set(k, v); return true; }, remove: (k) => map.delete(k), map };
};

test('a strong phone starts on high, others on low', () => {
  const phone = { touch: true, mobile: true, gpu: '' };
  const tier = (o) => initialTier({ ...phone, ...o });
  assert.equal(tier({ ua: ANDROID, cores: 8, pixelRatio: 3, width: 412 }), 'high');
  assert.equal(tier({ ua: ANDROID, cores: 4, pixelRatio: 3, width: 412 }), 'low');
  assert.equal(tier({ ua: ANDROID, cores: 8, pixelRatio: 2, width: 412 }), 'low');
  // WebKit on iOS answers 2 cores on every device.
  assert.equal(tier({ ua: IPHONE, cores: 2, pixelRatio: 3, width: 430 }), 'high', 'the owner’s phone');
  assert.equal(tier({ ua: IPHONE, cores: 2, pixelRatio: 3, width: 390 }), 'high');
  assert.equal(tier({ ua: IPHONE, cores: 2, pixelRatio: 3, width: 375 }), 'low');
  assert.equal(tier({ ua: IPHONE, cores: 2, pixelRatio: 3, width: 414 }), 'low');
  assert.equal(tier({ ua: IPHONE, cores: 2, pixelRatio: 2, width: 390 }), 'low');
  assert.equal(tier({ ua: IPHONE, cores: 8, pixelRatio: 3, width: 430, gpu: 'SwiftShader' }), 'low');
});

test('on a phone the pixel budget of the tier decides alone; ultra there has no multisampling', () => {
  const config = new Config({ storage: store(), events: new EventBus(() => {}), persist: false });
  config.applyQuality('high');
  assert.equal(config.knobs, TIER_KNOBS.high);
  config.phone = true;
  const pixels = (w, h) => pixelRatio({ device: 3, ...config.knobs, w, h }) ** 2 * w * h;
  assert.ok(Math.abs(pixels(430, 932) - 2.3e6) < 1);
  assert.ok(Math.abs(pixels(932, 430) - 2.3e6) < 1);
  assert.equal(pixelRatio({ device: 2, ...config.knobs, w: 430, h: 932 }), 2, 'never more than the screen has');
  config.applyQuality('ultra');
  assert.ok(Math.abs(pixels(430, 932) - 2.8e6) < 1);
  assert.equal(config.knobs.samples, 0);
  for (const k of ['lod0Radius', 'lod1Radius', 'shadowDistance']) assert.equal(config.knobs[k], TIER_KNOBS.high[k], k);
  config.applyQuality('low');
  assert.ok(Math.abs(pixels(390, 844) - 0.9e6) < 1);
  // The picture keeps 1.3 megapixels on the upper tiers.
  for (const [tier, budget] of [['high', 2.3e6], ['ultra', 2.8e6]]) assert.ok(budget * phoneScaleFloor(tier) ** 2 >= 1.3e6, tier);
  assert.equal(phoneScaleFloor('low'), 0.65);
});

test('the reason of the tier, for the device report', () => {
  const config = new Config({ storage: store(), events: new EventBus(() => {}) });
  config.applyQuality('high');
  assert.equal(config.reason, 'start');
  config.applyQuality('ultra');
  assert.equal(config.reason, 'raised');
  config.applyQuality('high');
  assert.equal(config.reason, 'lowered');
  config.set('core.quality', 'medium');
  config.applyQuality('medium');
  assert.equal(config.reason, 'player');
  config.admit = () => 'low';
  config.applyQuality('high');
  assert.equal(config.reason, 'device');
});

/** A page: its guard, its events and a clock for its timers. */
function session(storage, page = null) {
  const events = new EventBus(() => {});
  const timers = [];
  let ms = 1e12;
  const guard = new TierGuard({ storage, events, page, now: () => ms, later: (fn, wait) => timers.push({ fn, at: ms + wait }) });
  return {
    guard, events,
    pass(seconds) {
      ms += seconds * 1000;
      for (const t of timers.splice(0)) (t.at <= ms ? t.fn() : timers.push(t));
    },
  };
}

test('a crash before ready, or within ten seconds of play, lowers the next session by one tier', () => {
  const storage = store();
  let s = session(storage);
  assert.equal(s.guard.fallen, null);
  s.guard.arm('high', false);                      // dies while loading
  s = session(storage);
  assert.equal(s.guard.fallen, 'high');
  assert.equal(s.guard.cap('ultra'), 'medium');
  s.guard.arm('medium', false);
  s.events.emit('game:ready', {});
  s.events.emit('core:play', {});
  s.pass(9);                                       // dies after nine seconds
  s = session(storage);
  assert.equal(s.guard.fallen, 'medium');
  assert.equal(s.guard.cap('high'), 'low');
  s.guard.arm('low', false);
  s.events.emit('game:ready', {});
  s.pass(60);                                      // the title does not draw the scene: no proof yet
  assert.equal(storage.get('marginal.tierguard'), 'low');
  s.events.emit('core:play', {});
  s.pass(11);
  assert.equal(storage.get('marginal.tierguard'), undefined);
  s = session(storage);
  assert.equal(s.guard.fallen, null);
  assert.equal(s.guard.cap('high'), 'low', 'core does not climb back by itself');
  s.guard.forgive();
  assert.equal(s.guard.cap('high'), 'high', 'the player may');
});

test('a raised tier is on probation again; one that rebuilds the systems waits for them', () => {
  const storage = store();
  const s = session(storage);
  s.guard.arm('low', false);
  s.events.emit('game:ready', {});
  s.events.emit('core:play', {});
  s.pass(11);
  s.guard.arm('medium', true);
  s.pass(30);
  assert.equal(storage.get('marginal.tierguard'), 'medium');
  s.events.emit('game:ready', {});
  s.pass(5);
  s.guard.arm('high', false);
  s.pass(6);
  assert.equal(storage.get('marginal.tierguard'), 'high', 'the time of medium does not count for high');
  s.pass(5);
  assert.equal(storage.get('marginal.tierguard'), undefined);
  assert.equal(s.guard.contextLost(), false);
  s.guard.arm('ultra', false);
  assert.equal(s.guard.contextLost(), true);
  assert.equal(s.guard.cap('ultra'), 'high');
});

test('leaving or hiding the page is no crash', () => {
  const storage = store();
  const on = {};
  const document = { visibilityState: 'visible', addEventListener: (type, fn) => { on[type] = fn; } };
  const page = { document, addEventListener: (type, fn) => { on[type] = fn; } };
  const s = session(storage, page);
  s.guard.arm('high', false);
  document.visibilityState = 'hidden';
  on.visibilitychange();
  assert.equal(session(storage).guard.fallen, null);
  document.visibilityState = 'visible';
  on.visibilitychange();
  assert.equal(storage.get('marginal.tierguard'), 'high');
  on.pagehide();
  assert.equal(session(storage).guard.fallen, null);
});

test('config: the setting that crashed is lowered, the player’s next choice is respected', () => {
  const storage = store({ 'marginal.settings': { 'core.quality': 'high' }, 'marginal.tierguard': 'high' });
  const config = new Config({ storage, events: new EventBus(() => {}) });
  assert.equal(config.get('core.quality'), 'medium');
  config.applyQuality('high');
  assert.equal(config.quality, 'medium');
  config.set('core.quality', 'high');
  config.applyQuality('high');
  assert.equal(config.quality, 'high');
  // A tier fixed by the address or by a test is neither watched nor changed.
  const fixed = new Config({ storage: store({ 'marginal.tierguard': 'low' }), events: new EventBus(() => {}) });
  fixed.fixedPixelRatio = true;
  fixed.applyQuality('ultra');
  assert.equal(fixed.quality, 'ultra');
});

test('config: the same tier chosen again is the player’s word too, after a lost context', () => {
  const storage = store();
  const events = new EventBus(() => {});
  const told = [];
  events.on('config:change', ({ key, value }) => { if (key === 'core.quality') told.push(value); });
  const config = new Config({ storage, events });
  config.set('core.quality', 'high');
  config.applyQuality('high');
  config.contextLost();
  config.applyQuality('high');
  assert.deepEqual([config.quality, config.reason, config.get('core.quality')], ['medium', 'crash', 'medium'], 'the menu shows what is in effect');
  config.set('core.quality', 'high');
  config.applyQuality('high');
  assert.deepEqual([config.quality, config.reason], ['high', 'player']);
  assert.deepEqual(told, ['high', 'medium', 'high']);
  // Down to the tier that is set already: forgiven as well.
  config.contextLost();
  config.applyQuality('medium');
  assert.equal(config.reason, 'crash');
  config.set('core.quality', 'medium');
  config.applyQuality('medium');
  assert.equal(config.reason, 'player');
  assert.equal(config.guard.cap('ultra'), 'ultra');
});

test('config: a tier lowered at the start is reported as lowered until the player chooses', () => {
  const storage = store({ 'marginal.settings': { 'core.quality': 'ultra' }, 'marginal.tierguard': 'ultra' });
  const start = () => {
    const config = new Config({ storage, events: new EventBus(() => {}) });
    config.applyQuality(config.get('core.quality'));
    return config;
  };
  let config = start();
  assert.deepEqual([config.quality, config.reason, config.guard.fallen], ['high', 'crash', 'ultra']);
  storage.remove('marginal.tierguard');            // that session went well
  config = start();
  assert.deepEqual([config.quality, config.reason], ['high', 'crash'], 'also in the sessions after it');
  config.set('core.quality', 'high');
  config.applyQuality('high');
  assert.deepEqual([config.quality, config.reason], ['high', 'player']);
});

/** `ctx` as far as the pacer and `setQuality` need it, on a phone that plays; `builds` counts the times every system was made anew. */
function playing({ storage = store(), start = 'low', admit = null }) {
  const events = new EventBus(() => {});
  const config = new Config({ storage, events });
  const ctx = { events, config, time: { paused: false }, debug: { error: (id, error) => { throw error; } }, gfx: {} };
  config.phone = true;
  config.admit = admit;
  config.autoTier = true;
  ctx.game = new Game(ctx, null);
  ctx.game.phase = 'play';
  ctx.game._booted = true;
  const out = { ctx, config, pace: new Pace(ctx), builds: 0 };
  ctx.game.reinit = async (change) => { out.builds++; change(); };
  config.applyQuality(start);
  /** Frames of a display of 60 Hz. */
  out.play = async (seconds) => {
    for (let i = 0; i < seconds * 60; i++) {
      out.pace.frame(1 / 60, false);
      if (ctx.game._changing) await ctx.game._changing;
    }
  };
  return out;
}

test('a tier that the crash guard or the device refuses is never built for', async () => {
  const failed = store({ 'marginal.tierfailed': { tier: 'medium', t: Date.now() } });
  const guarded = playing({ storage: failed });
  assert.equal(guarded.pace.pacer.ceiling, 0, 'known from the start');
  await guarded.play(120);
  assert.deepEqual([guarded.builds, guarded.config.quality], [0, 'low']);

  const weak = playing({ admit: () => 'low' });
  await weak.play(120);
  assert.deepEqual([weak.builds, weak.config.quality, weak.pace.pacer.ceiling], [0, 'low', 0]);
  await weak.ctx.game.setQuality('high');          // the player asks, the device cannot
  assert.deepEqual([weak.builds, weak.config.quality, weak.config.reason], [0, 'low', 'device']);

  const able = playing({});
  await able.play(120);
  assert.deepEqual([able.builds, able.config.quality, able.ctx.game.offer], [0, 'low', 'medium'], 'others may climb, but not across the Low boundary in play');
  const next = playing({ start: 'medium' });
  await next.play(120);
  assert.deepEqual([next.builds, next.config.quality, next.config.built], [0, 'ultra', 'medium']);
  await guarded.ctx.game.setQuality('high');       // the player's word lifts the guard
  assert.deepEqual([guarded.builds, guarded.config.quality], [1, 'high']);
});

test('the budgets of a phone are those of docs/PHONE.md', async () => {
  const text = await readFile(new URL('../../docs/PHONE.md', import.meta.url), 'utf8');
  for (const [tier, { gpu, all }] of Object.entries(PHONE_BUDGETS)) {
    const row = new RegExp(`\\| \`${tier}\` \\| ${gpu} MB \\| ${all.toLocaleString('en-US')} MB \\|`);
    assert.match(text, row, tier);
  }
});

test('a device gets the highest tier it can draw', () => {
  const all = { half: true, halfTwo: true, blend: true, depth: true, compare: true, samples: true };
  assert.equal(tierFor('ultra', all), 'ultra');
  assert.equal(tierFor('ultra', { ...all, samples: false }), 'high');
  for (const k of ['half', 'halfTwo', 'blend', 'depth', 'compare']) assert.equal(tierFor('medium', { ...all, [k]: false }), 'low', k);
  const limits = { textureSize: 4096, arrayLayers: 256, texture3D: 256, fragmentTextures: 16, vertexTextures: 16, attributes: 16, varyings: 15 };
  assert.deepEqual(missingFor({ limits }), []);
  assert.equal(missingFor({ limits: { ...limits, textureSize: 2048 } }, {}).length, 2);
});
