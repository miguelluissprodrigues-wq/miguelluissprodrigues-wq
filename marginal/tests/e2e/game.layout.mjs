/**
 * Layout on phones with the whole manifest, on the real map (docs/PHONE.md §2, §3): on foot and at the wheel, unarmed and armed, every page of the pause menu
 * and of its settings by thumb, the phone turned while a pedal is held, all sizes of the controls and both hands. Nothing overlaps, leaves the safe area,
 * is too small or is cut off. `phone.layout.mjs` asks the same of core's own menu, which `ui` has replaced.
 *   GAME_LAYOUT=iphone-tall,pro-tall   some phones only. Pictures: tests/out/game/layout-*.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { PHONES, runPhone } from './lib/phone.mjs';
import { STRAIGHT, beats, begin, survey } from './game.tools.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const only = process.env.GAME_LAYOUT?.split(',');
const { beat, end } = beats();
const LIST = [
  ['iphone-tall', PHONES.iphone.tall, PHONES.iphone.wide, 'low', 'en'], ['iphone-wide', PHONES.iphone.wide, PHONES.iphone.tall, 'low', 'pt'], ['android-tall', PHONES.android.tall, PHONES.android.wide, 'low', 'pt'],
  ['android-wide', PHONES.android.wide, PHONES.android.tall, 'low', 'en'], ['browser-tall', PHONES.browser.tall, PHONES.browser.wide, 'low', 'pt'], ['pro-tall', PHONES.pro.tall, PHONES.pro.wide, 'high', 'en'],
];

for (const [name, phone, other, quality, lang] of LIST) if (!only || only.includes(name)) await beat(name, () => runPhone(phone, { task: 'game.layout', page: 'index', world: 'data', quality, lang }, async (s) => {
  const { page, game, touch, rotate, shot } = s; const bad = [];
  const clean = async (what) => { await page.waitForTimeout(120); const l = await survey(game); for (const b of l.bad) bad.push(`${what}: ${b}`); return l; };
  const picture = async (what) => { await game.settle(); await game.render(); await page.waitForTimeout(250); await shot(`layout-${name}-${what}`); };
  await begin(s); await game.step(260); await clean('on foot');
  await game.eval(async (o) => { const T = window.__t; await T.stage(o); T.hold(); }, STRAIGHT); await game.step(330); await clean('at the wheel');
  // Turned while a thumb is on the pedal: it holds nothing any more, and everything works again.
  const gas = await touch.down('[data-touch=throttle]'); await game.step(30); await rotate(other); await game.step(3); assert.equal(await game.eval(() => window.__game.ctx.input.axis('throttle')), 0); await gas.up(); await game.step(20); await clean('turned');
  const again = await touch.down('[data-touch=throttle]'); await game.step(30); assert.ok(await game.eval(() => window.__game.ctx.input.axis('throttle')) > 0.5); await again.up(); await rotate(phone); await game.step(20);
  await game.eval(() => { const { combat, player } = window.__game.ctx.systems; combat.give(player, 'smg', 90); combat.give(player, 'pistol', 90); window.__game.cmd['heat.set'](4, true); }); await game.step(20);
  // Every size, scheme and hand, armed, with the alert, the station and a line at once.
  const speak = () => game.eval(() => { const { ui } = window.__game.ctx.systems; ui.setStation({ station: 'Onda Atlântica', artist: 'Os Limos', title: 'Maré de Terça' }, 6); ui.subtitle('police.name.patrol', 'police.say.patrol.arrest', 6); });
  for (const ride of [true, false]) {
    if (!ride) { await game.eval(() => { const { player, combat } = window.__game.ctx.systems; player.vehicle.setSpeed(0); player.leave(); window.__game.step(90); combat.select(player, 'pistol'); window.__game.cmd['heat.set'](4, true); }); await game.step(20); }
    for (const [size, scheme, left] of [[1, 'buttons', false], [2, 'buttons', false], [0, 'stick', true], [2, 'stick', false], [2, 'buttons', true]]) {
      await game.eval((v) => { const { config } = window.__game.ctx; ['touch.size', 'touch.scheme', 'touch.left'].forEach((key, i) => config.set(key, v[i])); }, [size, scheme, left]); await speak(); await game.step(12); await page.waitForTimeout(300);
      await clean(`${ride ? 'at the wheel' : 'on foot'}, armed, size ${size}, ${scheme}, ${left ? 'left' : 'right'}-handed`); if (size === 1) await picture(ride ? 'armed-car' : 'armed-foot');
    }
  }
  await game.eval(() => { const { config } = window.__game.ctx; config.set('touch.size', 1); config.set('touch.scheme', 'buttons'); config.set('touch.left', false); }); await game.step(5);
  // The menu: every entry, every link, every list, from top to bottom.
  await touch.tap('[data-touch=pause]'); await game.step(3); await clean('pause'); await picture('pause');
  const ids = (q) => page.$$eval(q, (l) => l.map((e) => e.dataset.id).filter(Boolean)); const back = async () => { await touch.tap('#menu .bar'); await game.step(2); };
  const walk = async (path, depth) => {
    await clean(path); const rows = await ids('#menu .row'); if (!rows.length) return; const deep = await page.$$eval('#menu .row.link, #menu .row.list', (l) => l.map((e) => e.dataset.id));
    await touch.reach(`#menu .row[data-id="${rows.at(-1)}"]`); await clean(path + ', the end of it'); if (!depth) return;
    for (const id of deep) { await touch.tap(`#menu .row[data-id="${id}"] .go`); await game.step(2); await walk(`${path} > ${id}`, depth - 1); await back(); }
  };
  const entries = (await ids('#menu .entries button, #menu .core-menu button')).filter((id) => !['resume', 'quality-now'].includes(id)); for (const id of ['map', 'music', 'freedrive', 'settings', 'controls', 'quit']) assert.ok(entries.includes(id), `${id}: ${entries}`);
  for (const id of [...new Set(entries)]) { await touch.tap(`#menu button[data-id="${id}"]`); await game.step(2); await walk(id, 2); await back(); }
  await touch.tap('#menu button[data-id=resume]'); await game.step(3); assert.equal(await game.eval(() => window.__game.ctx.time.paused), false);
  assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []); assert.deepEqual(await page.evaluate(() => [scrollX, scrollY, visualViewport.scale]), [0, 0, 1], 'the page itself never moves');
  assert.deepEqual(bad, []);
}));
end();
