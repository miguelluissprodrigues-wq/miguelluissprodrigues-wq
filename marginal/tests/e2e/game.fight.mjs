/**
 * Fists and firearms as a player has them, through `index.html` with the whole manifest on the real map, by mouse and keys and by thumb:
 *   fists    a new game begins unarmed; three blows fell a man, and it is a crime
 *   roam     the page "Free roam" gives each weapon; the row of weapons, the chip with its rounds
 *   pistol   on foot against an armed guard: he fires, is hit, falls; blood on the ground and under him
 *   car      from the wheel at a guard beside the road
 *   off      "Blood and gore" at "Off", set in the menu: the same shot leaves no mark; at "Full" it does again
 *   phone    weapon by the menu, draw, fire, reload, from the wheel, and the setting, by thumb on the reference phone upright and an iPhone on its side
 *   GAME_FIGHT=fists,phone   some parts only; GAME_TIER=low|high (desktop, default high). Pictures: tests/out/game/fight-*.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { SLOTS } from '../../src/content/weapons.js';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { STRAIGHT, beats, begin, survey } from './game.tools.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.GAME_FIGHT?.split(','); const part = (name) => !only || only.includes(name);
const { beat, end } = beats();
const DESK = ['fists', 'roam', 'pistol', 'car', 'off'];

const look = async ({ game, page, shot }, name, { has = [], not = [] } = {}) => {
  await game.settle(); await game.step(1); await game.render(); await page.waitForTimeout(350); await shot('fight-' + name);
  const s = await survey(game); assert.deepEqual(s.bad, [], name + ': layout'); for (const id of has) assert.ok(s.hud.includes(id) || s.touch.includes(id), `${name}: ${id} is not there: ${s.hud} ${s.touch}`); for (const id of not) assert.ok(!s.hud.includes(id) && !s.touch.includes(id), `${name}: ${id} is there`); return s;
};
/** The street without the police, him on foot in it; `combat.seed` makes it the same every time. */
const stage = (game, o = {}) => game.eval(async (v) => { const T = window.__t; await T.stage(v); T.hold(); }, { ...STRAIGHT, type: null, ...o });
const combat = (game) => game.cmd('combat.state');
/** Pages of the pause menu by the ids of their entries, then back into the game. @param {(s: string) => Promise<void>} press */
const menu = async ({ page, game }, press, pause, ids, value) => {
  await pause(); await game.step(4); for (const id of ids) { await press(['freedrive', 'settings'].includes(id) ? `#menu [data-id="${id}"]` : `#menu [data-id="${id}"] .go`); await game.step(2); await page.waitForTimeout(60); }
  if (!value) return; await press(value); await game.step(2); await page.waitForTimeout(60);
};
const resume = async ({ page, game }, press) => { for (let i = 0; i < 4 && await game.eval(() => window.__game.ctx.systems.ui.menuOpen); i++) { const b = await page.$('#menu [data-id=resume]'); if (b && await b.isVisible()) await press('#menu [data-id=resume]'); else await press('#menu .bar'); await game.step(3); await page.waitForTimeout(60); } assert.equal(await game.eval(() => window.__game.ctx.time.paused), false); };
/** A guard so many metres ahead, and to the right; he has begun it when `hostile`. */
const guard = (game, ahead, side = 0, o = {}) => game.eval(([d, w, more]) => { const T = window.__t; const { combat: c } = window.__game.ctx.systems; window.foe = c.enemies.spawn({ ...T.at(d, w), heading: T.h + Math.PI, weapon: 'pistol', ...more }); window.__game.step(20); return Boolean(window.foe); }, [ahead, side, o]);
const onHim = (game, up = 1.2) => game.eval((h) => { const f = window.foe; window.__t.sight(f.x, f.y + (f.down ? 0.2 : h), f.z); }, up);

if (DESK.some(part)) await run({ task: 'game.fight', page: 'index', world: 'data', quality: process.env.GAME_TIER ?? 'high', viewport: { width: 1280, height: 720 } }, async (s) => {
  const { page, game } = s; await begin(s); await game.setTime(16);
  const press = (q) => page.click(q); const pause = () => page.keyboard.press('KeyP');

  if (part('fists')) await beat('fists', async () => {
    assert.deepEqual(await game.eval(() => { const { combat: c, player } = window.__game.ctx.systems; return [Object.keys(c.serialize().weapons), player.armed]; }), [[], null], 'a new game begins unarmed');
    await stage(game); await game.eval(() => { const T = window.__t; const { characters, physics } = window.__game.ctx.systems; const q = T.at(1.05); const c = characters.create({ seed: 3, preset: 'business' }); c.object3D.position.set(q.x, physics.groundAt(q.x, q.z), q.z); c.object3D.rotation.y = -(T.h + Math.PI); window.man = c; window.__game.step(20); });
    await page.mouse.move(640, 360); const turn = (a) => game.eval((v) => { window.__game.cmd['player.look'](window.__t.h + v, -0.12); window.__game.step(1); }, a); await game.step(2);
    for (let i = 0; i < 3; i++) { await turn(0.5); await page.mouse.down(); await game.step(3); await page.mouse.up(); await game.step(10); if (i === 1) { await turn(0.9); await look(s, 'fists-blow', { not: ['weapon'] }); } await game.step(16); }
    await turn(0.9); await game.step(6); await look(s, 'fists-down'); const told = await game.eval(() => window.__t.told); assert.equal(told.filter((e) => e.type === 'combat:hit' && e.by === 'player').length, 3, JSON.stringify(told)); assert.equal(told.filter((e) => e.type === 'combat:down').length, 1); assert.ok(told.some((e) => e.type === 'crime' && e.kind === 'punch')); await game.eval(() => { window.man.dispose(); });
  });

  if (part('roam')) await beat('roam', async () => {
    await stage(game);
    for (const id of SLOTS.filter((w) => w !== 'fists')) { await menu(s, press, pause, ['freedrive', 'weapon']); if (id === 'baton') await look(s, 'roam-list'); await press(`#menu [data-id="${id}"] .go`); await page.waitForFunction(() => !window.__game.ctx.time.paused); await game.step(20); assert.equal((await combat(game)).arm?.id, id, id + ' is in his hand'); if (id === 'rifle') { await look(s, 'roam-row', { has: ['weapon'] }); await game.step(120); await look(s, 'roam-chip', { has: ['weapon'] }); assert.match(await page.textContent('[data-hud=weapon] .chip'), /20 · 20/); } }
    assert.equal(await game.eval(() => Object.keys(window.__game.ctx.systems.combat.serialize().weapons).length), SLOTS.length - 1);
  });

  if (part('pistol')) await beat('pistol', async () => {
    await stage(game); await game.eval(() => { const { combat: c, player } = window.__game.ctx.systems; c.give(player, 'pistol', 120); c.select(player, 'pistol'); window.__game.step(30); }); assert.ok(await guard(game, 14, 1.5));
    await page.mouse.move(640, 360); await page.mouse.down({ button: 'right' }); await game.step(16); await onHim(game); await look(s, 'pistol-aim', { has: ['weapon'] });
    let first = true;
    for (let i = 0; i < 40 && !(await game.eval(() => window.foe.down)); i++) { await onHim(game); await page.mouse.down(); await game.step(3); await page.mouse.up(); if (first && await game.eval(() => window.__t.heard('combat:hit', (e) => e.by === 'player').length > 0)) { first = false; await look(s, 'pistol-hit'); } await game.step(14); await game.eval(() => { const { player } = window.__game.ctx.systems; if (player.health < 40) player.heal(50); }); }
    const e = await game.eval(() => ({ down: window.foe.down, hits: window.__t.heard('combat:hit', (h) => h.by === 'player').length, his: window.__t.heard('combat:shot', (h) => h.by === 'other').length, health: window.__game.ctx.systems.player.health })); assert.ok(e.down && e.hits >= 1, JSON.stringify(e)); await page.mouse.up({ button: 'right' });
    await game.step(500); await onHim(game); await game.step(10); const { blood } = await combat(game); console.log('  ', JSON.stringify(e), JSON.stringify({ marks: blood.marks, pools: blood.pools.length })); assert.ok(blood.marks > 0 && blood.pools.length >= 1, JSON.stringify(blood)); await look(s, 'pistol-after');
  });

  if (part('car')) await beat('car', async () => {
    await stage(game, { type: 'hatch_a', speed: 6 }); await game.eval(() => { const { combat: c, player } = window.__game.ctx.systems; c.give(player, 'smg', 200); }); assert.ok(await guard(game, 26, 5, { health: 120 }));
    await page.mouse.move(640, 360); await onHim(game); await page.mouse.down(); await game.step(24); await onHim(game); await look(s, 'car-fire', { has: ['weapon', 'cluster'] });
    for (let i = 0; i < 40 && !(await game.eval(() => window.foe.down)); i++) { await onHim(game); await game.step(6); } await page.mouse.up(); const r = await game.eval(() => ({ shots: window.__t.heard('combat:shot', (e) => e.by === 'player').length, hits: window.__t.heard('combat:hit', (e) => e.by === 'player' && e.kind === 'shot').length, state: window.__game.ctx.systems.player.state })); console.log('  ', JSON.stringify(r)); assert.ok(r.shots > 6 && r.hits >= 3 && r.state === 'vehicle', JSON.stringify(r)); await game.eval(() => window.__game.ctx.systems.player.vehicle.setSpeed(0));
  });

  if (part('off')) await beat('off', async () => {
    const shoot = async () => { await stage(game); await game.eval(() => { const { combat: c, player } = window.__game.ctx.systems; c.give(player, 'pistol', 60); c.select(player, 'pistol'); window.__game.step(30); }); assert.ok(await guard(game, 5, 0, { hostile: false, health: 40 })); await page.mouse.move(640, 360); await page.mouse.down({ button: 'right' }); await game.step(16); for (let i = 0; i < 12 && !(await game.eval(() => window.foe.down)); i++) { await onHim(game); await page.mouse.down(); await game.step(3); await page.mouse.up(); await game.step(14); } await page.mouse.up({ button: 'right' }); await game.step(420); assert.ok(await game.eval(() => window.foe.down)); await onHim(game); return (await combat(game)).blood; };
    await menu(s, press, pause, ['settings', 'combat']); await look(s, 'off-page'); await press('#menu [data-id=gore] button[data-value=off]'); await resume(s, press); assert.equal(await game.eval(() => window.__game.ctx.systems.combat.gore), 'off');
    const none = await shoot(); assert.deepEqual([none.marks, none.pools.length, none.limbs], [0, 0, 0], JSON.stringify(none)); await look(s, 'off-after');
    await menu(s, press, pause, ['settings', 'combat'], '#menu [data-id=gore] button[data-value=full]'); await resume(s, press); const full = await shoot(); assert.ok(full.marks > 0 && full.pools.length > 0, JSON.stringify(full)); await look(s, 'off-full');
  });
});

if (part('phone')) for (const [name, phone, quality, lang] of [['pro-tall', PHONES.pro.tall, 'high', 'en'], ['iphone-wide', PHONES.iphone.wide, 'low', 'pt']]) await beat('phone ' + name, () => runPhone(phone, { task: 'game.fight', page: 'index', world: 'data', quality, lang }, async (s) => {
  const { page, game, touch } = s; await begin(s); await game.setTime(16); await game.step(270); const press = (q) => touch.tap(q); const pause = () => touch.tap('[data-touch=pause]');
  await look(s, name + '-unarmed', { has: ['attack'], not: ['aim', 'reload', 'weapon'] }); await stage(game);
  await menu(s, press, pause, ['freedrive', 'weapon']); await look(s, name + '-list'); await press('#menu [data-id=pistol] .go'); await page.waitForFunction(() => !window.__game.ctx.time.paused); await game.step(150); assert.equal((await combat(game)).arm?.id, 'pistol');
  assert.ok(await guard(game, 12, 2)); const thumb = await touch.down('[data-touch=attack]'); await game.eval(() => window.__t.go(1.2)); await look(s, name + '-fire', { has: ['aim', 'weapon', 'attack'] }); await game.eval(() => window.__t.go(14, () => window.foe.down, 6, () => { const { player } = window.__game.ctx.systems; if (player.health < 40) player.heal(50); })); await thumb.up(); await game.step(40);
  assert.ok(await game.eval(() => window.foe.down && window.__t.heard('combat:hit', (e) => e.by === 'player').length > 0), JSON.stringify(await game.eval(() => window.__t.told.slice(-12))));
  if (await page.$('[data-arm=reload]:not([hidden])')) { await touch.tap('[data-arm=reload]'); await game.step(110); assert.equal((await combat(game)).arm.clip, 12); }
  await game.step(300); await look(s, name + '-after');
  await touch.tap('[data-arm=weapon]'); await game.step(20); assert.equal((await combat(game)).arm, null, 'the next one: his fists');
  await stage(game, { type: 'hatch_a' }); await game.eval(() => { const { combat: c, player } = window.__game.ctx.systems; c.give(player, 'smg', 120); }); assert.ok(await guard(game, 14, 4)); const fire = await touch.down('[data-arm=fire]'); await game.step(50); await look(s, name + '-wheel', { has: ['fire', 'weapon', 'throttle', 'steerL'] }); await fire.up(); assert.ok(await game.eval(() => window.__t.heard('combat:hit', (e) => e.by === 'player').length) > 0, 'hit from the wheel');
  await menu(s, press, pause, ['settings', 'combat']); await look(s, name + '-setting'); await press('#menu [data-id=gore] button[data-value=off]'); await resume(s, press); assert.equal(await game.eval(() => window.__game.ctx.config.get('combat.gore')), 'off'); assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
}));
end();
