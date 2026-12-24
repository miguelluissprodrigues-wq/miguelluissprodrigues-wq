/**
 * The interface on phones, by touch alone: `index.html` upright and on its side, on foot and at the wheel. Nothing under 11 px, no target under 48, controls and
 * display apart, every page of the menu by thumb. Parts: `node tests/e2e/ui.phone.mjs [hud|menu]`.
 */
import assert from 'node:assert/strict';
import { PHONES, runPhone } from './lib/phone.mjs';

const only = process.argv.slice(2);
const wanted = (part) => !only.length || only.includes(part);
const MANIFEST = ['physics', 'environment', 'terrain', 'buildings', 'vehicles', 'characters', 'player', 'audio', 'ui', 'radio'];

/** What is on the screen: words that are too small, targets that are too small, and what lies on what. */
const survey = (game) => game.eval(() => {
  const shown = (e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return e.offsetParent !== null && s.visibility !== 'hidden' && s.opacity !== '0' && r.width > 1; };
  const all = [...document.querySelectorAll('#hud *, #menu *')].filter(shown);
  const words = all.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && !e.closest('.seal')).map((e) => [e.className || e.tagName, e.textContent.slice(0, 20), parseFloat(getComputedStyle(e).fontSize)]).filter((w) => w[2] < 10.99);
  const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, id: e.dataset.hud || e.dataset.touch || e.dataset.id || e.className }; };
  const targets = [...document.querySelectorAll('#hud button, #menu button, #menu .track')].filter((e) => shown(e) && getComputedStyle(e).pointerEvents !== 'none' && !e.closest('.prompt')).map(box);
  const blocks = [...document.querySelectorAll('#hud [data-hud], #hud .radio-key, #touch button, #touch .slider')].filter((e) => shown(e) && !e.closest('.off')).map(box);
  const meet = (a, b) => a.x + 1 < b.x + b.w && b.x + 1 < a.x + a.w && a.y + 1 < b.y + b.h && b.y + 1 < a.y + a.h;
  const on = [];
  blocks.forEach((a, i) => blocks.slice(i + 1).forEach((b) => { if (meet(a, b)) on.push(`${a.id} / ${b.id}`); }));
  const v = document.getElementById('app').getBoundingClientRect();
  return { words, small: targets.filter((t) => t.w < 47.5 || t.h < 47.5).map((t) => `${t.id} ${t.w.toFixed(0)}x${t.h.toFixed(0)}`), on, out: blocks.filter((b) => b.x < -1 || b.y < -1 || b.x + b.w > v.width + 1 || b.y + b.h > v.height + 1).map((b) => b.id) };
});
const clean = async (game, what) => assert.deepEqual(await survey(game), { words: [], small: [], on: [], out: [] }, what);

if (wanted('hud')) {
  await runPhone(PHONES.iphone.wide, { task: 'ui.phone', page: 'index', world: 'data', manifest: MANIFEST, lang: 'pt' }, async ({ page, game, touch, rotate, shot }) => {
    const settle = async () => { await page.waitForTimeout(150); await game.step(6); await page.waitForTimeout(450); };
    const snap = async (name) => { await game.settle(); await game.step(2); await game.render(); await page.waitForTimeout(300); await shot(name); };
    await touch.tap('#card-menu button');
    await game.step(20);
    await game.settle();
    const fill = async () => { await game.cmd('ui.objective'); await game.cmd('ui.heat', 5, true); await game.cmd('ui.vitals', 60, 80); await game.cmd('ui.money', 1250); await game.cmd('ui.markers'); await game.cmd('ui.weapon'); };
    await fill();
    await game.cmd('ui.ask');
    const PLACES = [PHONES.iphone.wide, PHONES.pro.wide, PHONES.browser.wide, PHONES.pro.tall, PHONES.iphone.tall, { viewport: { width: 640, height: 360 }, insets: {} }];
    for (const p of PLACES) {
      await rotate(p); await settle();
      await clean(game, `on foot, ${p.viewport.width} × ${p.viewport.height}`);
      if (p === PHONES.iphone.wide || p === PHONES.pro.tall) await snap(`phone-foot-${p.viewport.width}`);
    }
    await game.eval(() => {
      const { ctx } = window.__game; const s = ctx.game.subject();
      ctx.systems.player.enter(ctx.systems.vehicles.spawn('hatch_a', { x: s.x, z: s.z, heading: s.heading, color: 0x27456E }), { now: true });
    });
    await game.cmd('ui.ask', null);
    await game.step(20);
    // The station with its arrows, then the button with the note instead.
    for (const p of PLACES) {
      await rotate(p); await settle();
      await game.cmd('ui.off'); await game.step(30);
      await fill(); await settle();
      // A piece that has just begun is named first.
      for (let i = 0; i < 20 && !(await page.isVisible('#hud .radio-key')); i++) await game.step(40);
      await fill(); await settle();
      await clean(game, `at the wheel, ${p.viewport.width} × ${p.viewport.height}`);
      assert.equal(await page.isVisible('#hud .radio-key'), true);
      if (p === PHONES.iphone.wide || p === PHONES.iphone.tall) await snap(`phone-drive-${p.viewport.width}`);
      await touch.tap('#hud .radio-key');
      await settle();
      assert.equal(await page.isVisible('#hud .radio-key'), false);
      const before = await game.eval(() => window.__game.ctx.systems.radio.station);
      await touch.tap('#hud .station .next');
      assert.notEqual(await game.eval(() => window.__game.ctx.systems.radio.station), before);
      await clean(game, `radio open, ${p.viewport.width} × ${p.viewport.height}`);
      await game.step(5 * 60 + 10);
    }
    await rotate(PHONES.iphone.wide); await settle();
    // The buttons that core draws answer where the display has put them.
    await touch.tap('[data-touch=pause]'); await game.step(2);
    assert.equal((await game.cmd('ui.state')).open, true);
    await touch.tap('#menu [data-id=resume]'); await game.step(2);
    await touch.tap('#hud .chart'); await game.step(2);
    assert.equal((await game.cmd('ui.state')).page, 'map', 'a tap on the tile map opens the map');
    await touch.tap('#menu .bar'); await game.step(2);
    // Papers by thumb.
    for (const p of [PHONES.iphone.wide, PHONES.pro.tall]) {
      await rotate(p); await settle();
      await game.cmd('ui.postal', true, 'graca'); await settle();
      const s = await survey(game);
      assert.deepEqual([s.words, s.small], [[], []]);
      await snap(`phone-postal-${p.viewport.width}`);
      await touch.tap('#hud .postal .ask'); await game.step(30);
      await game.cmd('ui.slip', 'hospital'); await game.step(40); await page.waitForTimeout(450);
      const q = await survey(game);
      assert.deepEqual([q.words, q.small], [[], []]);
      await touch.tap('#hud .slip .ask'); await game.step(60);
    }
    assert.deepEqual(await game.cmd('ui.answers'), ['retry', 'hospital', 'retry', 'hospital']);
  });
}

if (wanted('menu')) {
  await runPhone(PHONES.iphone.wide, { task: 'ui.phone', page: 'index', manifest: MANIFEST, lang: 'en' }, async ({ page, game, touch, rotate, shot }) => {
    const settle = async () => { await page.waitForTimeout(250); await game.step(3); };
    await touch.tap('#card-menu [data-id=credits]');
    await touch.tap('#card .sheet [data-id=back]');
    await touch.tap('#card-menu [data-id=play]');
    await game.step(20);
    for (const p of [PHONES.iphone.wide, PHONES.iphone.tall]) {
      await rotate(p); await settle();
      await touch.tap('[data-touch=pause]'); await settle();
      await clean(game, 'menu ' + p.viewport.width);
      await shot(`phone-pause-${p.viewport.width}`);
      for (const id of ['map', 'music', 'player', 'settings', 'controls', 'credits', 'quit']) {
        await touch.tap(`#menu [data-id=${id}]`); await settle();
        const s = await survey(game);
        assert.deepEqual([s.words, s.small], [[], []], `${id}, ${p.viewport.width}`);
        if (id === 'music') await shot(`phone-music-${p.viewport.width}`);
        await touch.tap('#menu .bar'); await settle();
        assert.equal((await game.cmd('ui.state')).page, null);
      }
      await touch.tap('#menu [data-id=controls]'); await settle();
      const left = p === PHONES.iphone.wide;
      await touch.tap(`#menu [data-id=left] [data-value=${left}]`);
      assert.equal(await game.eval(() => window.__game.ctx.config.get('touch.left')), left);
      // A drag scrolls the page and changes no slider on the way.
      const look = await game.eval(() => window.__game.ctx.config.get('core.sensitivity', 1));
      await touch.drag('#menu [data-id=size]', [200, 60], 6);
      assert.equal(await game.eval(() => window.__game.ctx.config.get('core.sensitivity', 1)), look);
      await touch.tap('#menu .bar'); await settle();
      await touch.tap('#menu [data-id=settings]'); await settle();
      await touch.tap('#menu [data-id=report] button'); await settle();
      assert.equal(await page.isVisible('.device-report'), true);
      await touch.tap('.device-report button');
      assert.equal(await page.isVisible('.device-report'), false);
      await touch.tap('#menu .bar'); await settle();
      await touch.tap('#menu [data-id=resume]'); await settle();
      assert.equal(await game.eval(() => window.__game.ctx.input.context), 'foot');
    }
  });
}
console.log('ui.phone: done');
