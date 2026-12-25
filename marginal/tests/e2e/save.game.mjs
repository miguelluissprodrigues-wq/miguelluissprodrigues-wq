/**
 * Saving in the game itself (`index.html`): play, be saved, load the page again, go on; without a browser store; with a stand-in for the store of the hosting page.
 *   node tests/e2e/save.game.mjs [reload|slot|newgame|denied|cloud|hot|phone]
 * Pictures: tests/out/save/. The title menu gets the edits of save.tools.mjs while the file itself lacks them.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { createFakeHost } from '../../src/gameplay/save/fake.js';
import { patched } from './save.tools.mjs';

if (!existsSync(new URL('../../data/manifest.json', import.meta.url))) { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.argv.slice(2); const part = (name) => !only.length || only.includes(name);
const manifest = ['physics', 'environment', 'terrain', 'vehicles', 'characters', 'player', 'audio', 'ui', 'heat', 'combat', 'missions', 'economy', 'save', 'radio'];
const base = { task: 'save.game', page: 'index', world: 'data', manifest, quality: 'low', viewport: { width: 960, height: 540 }, files: await patched() };
const FIRST = '#card-menu li:first-child button'; const entries = (page) => page.$$eval('#card-menu button', (l) => l.map((b) => b.dataset.id));

/** Everything the brief wants back, as the game has it now. */
const look = (game) => game.eval(() => {
  const { ctx } = window.__game; const s = ctx.systems; const p = s.player.position;
  return { x: p.x, z: p.z, vehicle: s.player.vehicle?.type ?? null, color: s.player.vehicle?.color ?? null, clock: ctx.time.clock, day: ctx.time.day, weather: ctx.env.weather.kind, money: s.economy.money, done: s.missions.done, flags: s.missions.flags,
    station: s.radio.station, health: Math.round(s.player.health), weapons: s.combat.serialize().weapons, phase: ctx.game.phase, paused: ctx.time.paused };
});
const same = (a, b, o = {}) => {
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 3, `place: ${[a.x, a.z, b.x, b.z]}`); assert.ok(Math.abs(a.clock - b.clock) < 0.1, `clock ${a.clock} ${b.clock}`);
  for (const k of ['vehicle', 'color', 'day', 'weather', 'money', 'done', 'flags', 'station', 'health', 'weapons']) if (!(k in o)) assert.deepEqual(b[k], a[k], k);
};
const again = async ({ page, frame }) => { await page.reload({ waitUntil: 'load' }); await frame.waitForFunction(() => window.__game && window.__game.ctx.game.phase !== 'loading'); await frame.evaluate(() => window.__game.ready.then(() => null)); };
const start = async ({ page, game }) => { await page.click(FIRST); await game.step(3); };
/** A frame of the game spans at most 0.05 s of play: `seconds` of it, and the jobs that are waiting. */
const pass = async (game, seconds) => { for (let t = 0; t < seconds; t++) { await game.step(20, 0.05); await flush(game); } };
const flush = (game) => game.eval(() => { window.__game.ctx.scheduler.flush(); });
/** The first mission is behind him, so that nothing begins by itself; a car, money, an hour, a weapon. */
const live = (game) => game.eval(async () => {
  const g = window.__game; const { ctx } = g; const s = ctx.systems;
  g.cmd['missions.pass']('regresso'); s.missions.leave();
  s.economy.add(1234, 'test'); s.environment.setTime(21.5); s.environment.setWeather('rain', { instant: true, hold: 5 }); s.radio.tune(s.radio.stations()[2].id);
  s.combat.give(s.player, 'pistol'); s.player.hurt(20);
  const at = ctx.world.anchor('meet.fish_quay'); await ctx.game.teleport(at.x, at.z, at.heading, at.y);
  const v = s.vehicles.spawn('hatch_a', { x: at.x, y: at.y + 0.1, z: at.z, heading: at.heading, color: 0x27456E }); s.physics.sync(); s.player.enter(v, { now: true });
});

/** Play, wait for the autosave, load the page again, Continue. */
if (part('reload')) await run(base, async (session) => {
  const { page, game, shot } = session;
  assert.deepEqual(await entries(page), ['play', 'settings', 'credits', 'language']);
  await game.eval(() => window.__game.cmd['missions.pass']('regresso')); await start(session); await live(game);
  await pass(game, 4); await game.step(1); await game.render(); await shot('sign');
  assert.equal(await page.locator('#save .sign.on').count(), 1, 'the sign');
  const cost = await game.eval(() => { const g = window.__game; const { game: core } = g.ctx; const mean = (fn) => { const t = performance.now(); for (let i = 0; i < 200; i++) fn(); return (performance.now() - t) / 200; }; const build = mean(() => core.buildSave()); const all = mean(() => core.autosave()); const d = g.cmd['save.dump'](); return { build, all, bytes: d.total, parts: d.parts }; });
  console.log('save:', JSON.stringify(cost)); assert.ok(cost.bytes < 16384);
  const before = await look(game); assert.equal(before.vehicle, 'hatch_a');
  await again(session); assert.deepEqual(await entries(page), ['continue', 'newGame', 'settings', 'credits', 'language']);
  await start(session); await game.step(2); const after = await look(game); same(before, after); assert.equal(after.paused, false);
  assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
  console.log('reload: passed');
});

/** By hand at the store, opened from the menu and from the title; the pages by keyboard. */
if (part('slot')) await run(base, async (session) => {
  const { page, game, shot } = session; await game.eval(() => window.__game.cmd['missions.pass']('regresso')); await start(session); await live(game); await game.eval(async () => { const { ctx } = window.__game; const a = ctx.world.anchor('meet.view_marina'); await ctx.game.teleport(a.x, a.z, a.heading, a.y); }); await game.step(3);
  await game.eval(() => { window.__game.ctx.systems.ui.openPause('save'); }); await game.step(2); assert.equal(await page.locator('#menu [data-id=save] button').count(), 0); await shot('page-away');
  await game.eval(async () => { const { ctx } = window.__game; ctx.systems.ui.closePause(); const a = ctx.world.anchor('venue.mare_store'); await ctx.systems.player.respawn({ x: a.x + 6, z: a.z + 6 }, { keepHealth: true }); }); await game.step(5);
  await game.eval(() => { window.__game.ctx.systems.ui.openPause('save'); }); await game.step(2); await page.click('#menu [data-id=save] button'); await game.step(5);
  const before = await look(game); const slot = await game.eval(() => window.__game.ctx.storage.get('save.1')); assert.equal(slot.systems.economy.money, 1234);
  await game.eval(() => { const { ctx } = window.__game; ctx.systems.economy.add(5000, 'test'); ctx.systems.environment.setTime(9); }); await game.teleport(-200, -300, 0); await game.step(3);
  await game.eval(() => { window.__game.ctx.systems.ui.openPause('save'); }); await game.step(2); await page.click('#menu [data-id=load] button'); await game.step(1); await shot('page-load'); await page.click('#menu [data-id=yes] button');
  await page.waitForFunction(() => !window.__game.ctx.systems.save.asking); await game.step(5); same(before, await look(game));
  await game.eval(() => { const { ctx } = window.__game; ctx.systems.economy.add(5000, 'test'); return window.__game.cmd['save.now'](); });
  await again(session); assert.deepEqual(await entries(page), ['continue', 'newGame', 'load', 'settings', 'credits', 'language']); await shot('title-load');
  assert.equal((await look(game)).money, 6234); await page.click('#card-menu [data-id=load]'); await page.waitForFunction(() => window.__game.ctx.game.phase === 'play'); await game.step(5); same(before, await look(game));
  console.log('slot: passed');
});

/** New game from Continue, without loading the page again; the story begins. */
if (part('newgame')) await run(base, async (session) => {
  const { page, game, shot } = session; await game.eval(() => window.__game.cmd['missions.pass']('regresso')); await start(session); await live(game); assert.equal(await game.cmd('save.now'), true); await again(session);
  assert.equal((await look(game)).money, 1234); await page.evaluate(() => { window.stillHere = true; });
  await page.keyboard.press('ArrowDown'); await game.step(1); await page.keyboard.press('Enter'); await game.step(1); assert.equal(await page.isVisible('#card .sheet'), true); await page.keyboard.press('ArrowDown'); await game.step(1); await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__game.ctx.game.phase === 'play'); await game.step(5); const now = await look(game);
  assert.equal(await page.evaluate(() => window.stillHere), true, 'the same page'); assert.deepEqual([now.money, now.done, now.vehicle, now.health, now.weapons], [0, [], null, 100, {}]); assert.notEqual(now.weather + now.clock, 'rain21.5');
  const start0 = await game.eval(() => { const a = window.__game.ctx.world.anchor('spawn.default'); return [a.x, a.z]; }); assert.ok(Math.hypot(now.x - start0[0], now.z - start0[1]) < 6, 'at the station');
  assert.equal(await game.eval(() => window.__game.ctx.systems.missions.current?.id), 'regresso', 'the story begins');
  await game.eval(async () => { for (let i = 0; i < 400 && window.__game.ctx.systems.missions.current?.state !== 'play'; i++) { window.__game.step(2); await new Promise((r) => { setTimeout(r, 5); }); } }); await game.render(); await shot('new-game');
  const kept = await game.eval(() => window.__game.ctx.storage.get('save.auto')); assert.equal(kept?.systems.missions.now?.id, 'regresso', 'its first checkpoint is saved'); assert.equal(kept.systems.economy.money, 0);
  await again(session); await start(session); await game.eval(async () => { for (let i = 0; i < 400 && window.__game.ctx.systems.missions.current?.state !== 'play'; i++) { window.__game.step(2); await new Promise((r) => { setTimeout(r, 5); }); } }); assert.equal(await game.eval(() => window.__game.ctx.systems.missions.current?.id), 'regresso', 'and goes on there');
  console.log('newgame: passed');
});

if (part('denied')) await run({ ...base, init: () => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('SecurityError'); } }); } }, async (session) => {
  const { page, game, shot } = session; assert.match(await page.textContent('#card-status'), /this session only/); await game.eval(() => window.__game.cmd['missions.pass']('regresso')); await start(session); await pass(game, 5); await game.render(); await shot('session-only');
  assert.match(await page.textContent('#hud'), /this session only/); await pass(game, 75); assert.doesNotMatch(await page.textContent('#hud'), /this session only/, 'said once');
  await game.eval(() => { window.__game.ctx.systems.ui.openPause('save'); }); await game.step(1); assert.match(await page.textContent('#menu [data-id=where]'), /this session only/); console.log('denied: passed');
});

/** `window.claude` of the hosting page. */
const hosted = (o) => `window.__saveHost = (${createFakeHost})(${JSON.stringify(o)}); window.claude = { use: window.__saveHost.use };`;
const other = (t, money) => { const json = { v: 1, t, systems: { core: { v: 1, x: -200, z: -300, heading: 2 }, economy: { v: 1, money }, missions: { v: 1, done: { regresso: { seconds: 300, money: 200 } } } } }; return { 'data/users/me/auto': { v: 1, t, json: JSON.stringify(json) } }; };
const docs = (page) => page.evaluate(() => Object.fromEntries([...window.__saveHost.docs].map(([k, d]) => [k, JSON.parse(d.json).systems.economy.money])));
/** Seconds for the store of the host, with time for its answers. */
const ticks = async (page, game, n) => { for (let i = 0; i < n; i++) { await game.step(10, 0.1); await page.evaluate(() => new Promise((r) => { setTimeout(r, 25); })); } };

if (part('cloud')) {
  await run({ ...base, init: hosted({ latency: 10, data: other(Date.now() + 1e6, 4321) }) }, async (session) => {
    const { page, game, shot } = session; await page.waitForFunction(() => window.__game.cmd['save.state']().offer); await game.step(1); await shot('title-other'); assert.equal(await page.isVisible('#save .sheet'), true);
    // The keys belong to the question, not to the menu under it.
    await page.keyboard.press('Enter'); await page.waitForFunction(() => window.__game.ctx.game.phase === 'play'); await game.step(5); const now = await look(game); assert.equal(now.money, 4321); assert.deepEqual(now.done, ['regresso']); assert.ok(Math.hypot(now.x + 200, now.z + 300) < 6, `${now.x} ${now.z}`);
    await game.eval(() => { window.__game.ctx.systems.economy.add(9, 'test'); window.__game.cmd['save.now'](); }); await ticks(page, game, 25); assert.deepEqual(await docs(page), { 'data/users/me/auto': 4330 }); assert.equal(await game.eval(() => window.__game.ctx.systems.save.cloud), 'on');
    await again(session); assert.equal((await entries(page))[0], 'continue'); assert.equal((await look(game)).money, 4330); console.log('cloud, newer: passed');
  });
  await run({ ...base, init: `if (!sessionStorage.seen) { sessionStorage.seen = 1; localStorage.setItem('marginal.save.auto', ${JSON.stringify(Object.values(other(1000, 50))[0].json)}); } ${hosted({ hold: true, data: other(2000, 4321) })}` }, async (session) => {
    const { page, game, shot } = session; assert.equal(await page.isVisible('#save .sheet'), false); await start(session); await ticks(page, game, 3); assert.equal((await look(game)).money, 50, 'the game did not wait');
    await page.evaluate(() => window.__saveHost.release()); await ticks(page, game, 3);
    await page.waitForFunction(() => window.__game.cmd['save.state']().offer); assert.equal((await look(game)).money, 50, 'nothing changes by itself'); await pass(game, 62); assert.ok(await game.eval(() => window.__game.ctx.storage.get('save.auto').t > 2000), 'the browser goes on being written'); await ticks(page, game, 25); assert.deepEqual(await docs(page), { 'data/users/me/auto': 4321 }, 'not written over while the question is open');
    await game.eval(() => { window.__game.ctx.systems.ui.openPause('save'); }); await game.step(2); await shot('page-other'); await page.click('#menu [data-id=keep] button'); for (let i = 0; i < 6; i++) await ticks(page, game, 5);
    assert.deepEqual(await docs(page), { 'data/users/me/auto': 50 }); console.log('cloud, late: passed');
  });
  await run({ ...base, init: hosted({ never: true }) }, async (session) => {
    const { page, game } = session; await game.eval(() => window.__game.cmd['missions.pass']('regresso')); await start(session); await pass(game, 4); await ticks(page, game, 60);
    const log = await page.evaluate(() => window.__saveHost.log.map(([w]) => w)); assert.ok(!log.includes('set')); assert.ok(log.length < 11, String(log.length)); assert.ok(await game.eval(() => window.__game.ctx.storage.get('save.auto')), 'kept in the browser'); console.log('cloud, never: passed');
  });
}

/** The host loads the page again for a new version: the same save object goes across. */
if (part('hot')) await run({ ...base, init: `const kept = sessionStorage.hot; window.claude = { hot: { data: kept ? JSON.parse(kept) : undefined, snapshot(fn) { window.__snap = fn; } } }; localStorage.setItem('marginal.save.auto', JSON.stringify({ v: 1, t: 5, systems: { economy: { v: 1, money: 3 } } }));` }, async (session) => {
  const { page, game } = session; await game.eval(() => window.__game.cmd['missions.pass']('regresso')); await start(session); await live(game); await game.step(5); const before = await look(game); before.money = 1237;
  await page.evaluate(() => { sessionStorage.hot = JSON.stringify(window.__snap()); }); await again(session); await start(session); same(before, await look(game)); console.log('hot: passed');
});

if (part('phone')) for (const [name, phone] of [['tall', PHONES.pro.tall], ['wide', PHONES.pro.wide], ['small', PHONES.browser.wide]]) for (const lang of name === 'small' ? ['pt'] : ['en', 'pt']) {
  const save = Object.values(other(1000, 50))[0].json;
  await runPhone(phone, { ...base, viewport: phone.viewport, lang, init: `localStorage.setItem('marginal.save.auto', ${JSON.stringify(save)}); localStorage.setItem('marginal.save.1', ${JSON.stringify(save)}); ${hosted({ latency: 5, data: other(2000, 4321) })}` }, async ({ page, game, shot, touch }) => {
    const boxes = (sel) => page.$$eval(sel, (l) => l.map((b) => { const r = b.getBoundingClientRect(); return { id: b.dataset.id, x: r.x, y: r.y, w: r.width, h: r.height, wide: b.scrollWidth > b.clientWidth + 1 }; }));
    const fits = (list) => { const { width, height } = page.viewportSize(); for (const b of list) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= width && b.y + b.h <= height && b.h >= 44 && !b.wide, `${name} ${lang} ${JSON.stringify(b)}`); for (const a of list) for (const b of list) assert.ok(a === b || a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5, `${a.id} over ${b.id}`); };
    await page.waitForFunction(() => window.__game.cmd['save.state']().offer); await game.step(1); await shot(`phone-${name}-${lang}-other`); const sheet = await boxes('#save .sheet button'); assert.equal(sheet.length, 2); fits(sheet);
    await touch.tap('#save .sheet [data-id=keep]'); await game.step(1); assert.equal(await page.isVisible('#save .sheet'), false); await shot(`phone-${name}-${lang}-title`); const menu = await boxes('#card-menu button'); assert.equal(menu.length, 6); fits(menu);
    await touch.tap(FIRST); await game.step(3); await game.eval(() => { window.__game.ctx.systems.save.save(); window.__game.cmd['save.now'](); }); await game.step(30); await game.render(); await shot(`phone-${name}-${lang}-sign`);
    await game.eval(() => { window.__game.ctx.systems.ui.openPause('save'); }); await game.step(1); await shot(`phone-${name}-${lang}-page`);
  });
  console.log(`phone ${name} ${lang}: passed`);
}
