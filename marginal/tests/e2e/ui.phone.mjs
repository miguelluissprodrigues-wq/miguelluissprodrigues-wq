/**
 * The interface on phones, by touch alone: `index.html` upright and on its side, on foot and at the wheel. Nothing under 11 px, no target under 48, controls and
 * display apart, every page of the menu by thumb. Parts: `node tests/e2e/ui.phone.mjs [hud|words|menu]`.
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

if (wanted('words')) {
  // Everything that speaks at once: notes, a long line, the station, in every size, for both hands and all sizes of the controls.
  await runPhone(PHONES.iphone.wide, { task: 'ui.phone', page: 'index', world: 'data', quality: 'low', manifest: MANIFEST, lang: 'pt' }, async ({ page, game, touch, rotate, shot }) => {
    const settle = async () => { await page.waitForTimeout(120); await game.step(6); await page.waitForTimeout(420); };
    const snap = async (name) => { await game.settle(); await game.step(1); await game.render(); await page.waitForTimeout(300); await shot(name); };
    const set = (key, value) => game.eval(([k, v]) => window.__game.ctx.config.set(k, v), [key, value]);
    const LINES = {
      pt: 'Os documentos são genuínos, meu caro. A autoridade que os assina é que tem uma existência mais discutível.',
      en: 'The documents are perfectly genuine, my dear friend. It is the authority that signs them whose existence is open to debate.',
    };
    /** All of it; the radio's plate only at the wheel. */
    const fill = async (lang = 'pt') => {
      await game.cmd('ui.off');
      await game.eval(() => { window.__game.ctx.systems.ui.setWeapon({ id: 'pistol', clip: 12, reserve: 48 }); });
      await game.cmd('ui.objective', true, true); await game.cmd('ui.heat', 5, true); await game.cmd('ui.vitals', 60, 80); await game.cmd('ui.money', 1234567); await game.cmd('ui.ask');
      for (const kind of ['money', 'mission', 'warning']) await game.cmd('ui.notify', kind);
      await game.eval((line) => window.__game.ctx.systems.ui.subtitle('Dr. Salvaterra', line, 12), LINES[lang]);
      await game.step(40);                                    // the money has run to its sum
    };
    const words = () => game.eval(() => {
      const two = document.querySelector('#hud .subtitle.on .two'); const purse = document.querySelector('#hud .purse'); const [a, b] = [...purse.children].map((e) => e.getBoundingClientRect());
      return { cut: two.scrollHeight - two.clientHeight, text: two.lastChild.textContent, purse: Math.round(purse.scrollWidth - purse.clientWidth), gap: Math.round(b.left - a.right), notes: document.querySelectorAll('#hud .note').length };
    });
    await touch.tap('#card-menu button');
    await game.step(20);
    await game.settle();
    const SMALL = { viewport: { width: 640, height: 360 }, insets: {} };
    const PLACES = [PHONES.iphone.wide, PHONES.pro.wide, PHONES.browser.wide, PHONES.pro.tall, PHONES.iphone.tall, SMALL, { viewport: { width: 360, height: 640 }, insets: {} }];
    for (const ride of ['foot', 'vehicle']) {
      if (ride === 'vehicle') {
        await game.eval(() => {
          const { ctx } = window.__game; const s = ctx.game.subject();
          ctx.systems.player.enter(ctx.systems.vehicles.spawn('hatch_a', { x: s.x, z: s.z, heading: s.heading, color: 0x27456E }), { now: true });
        });
        await game.step(20);
      }
      for (const p of PLACES) {
        await rotate(p);
        for (const left of p.viewport.width > p.viewport.height ? [false, true] : [false]) for (const size of p.viewport.width > p.viewport.height ? [0, 1, 2] : [1]) {
          await set('touch.left', left); await set('touch.size', size);
          await fill();
          if (ride === 'vehicle') await game.eval(() => window.__game.ctx.events.emit('radio:track', { name: 'Onda Atlântica', artist: 'Os Limos', title: 'Maré de Terça' }));
          await settle();
          const what = `${ride}, ${p.viewport.width} × ${p.viewport.height}, ${left ? 'left' : 'right'}-handed, size ${size}`;
          assert.equal(await page.isVisible('#hud .station.on'), ride === 'vehicle', what);
          await clean(game, what);
          const w = await words();
          assert.deepEqual([w.cut, w.purse], [0, 0], what + ': cut ' + JSON.stringify(w));
          assert.ok(w.gap >= 3 && w.notes >= 1, what + ': ' + JSON.stringify(w));
        }
      }
    }
    await set('touch.left', false); await set('touch.size', 1);

    // Every page of the line is read, in its order.
    await rotate(PHONES.browser.wide);
    await fill(); await settle();
    const read = [];
    for (let i = 0; i < 130 && await page.isVisible('#hud .subtitle.on'); i++) { const { text } = await words(); if (read.at(-1) !== text) read.push(text); await game.step(6); }
    assert.ok(read.length >= 2, 'pages: ' + read.length);
    assert.equal(read.join(' '), LINES.pt);

    // A note that comes together with a new piece on the radio is seen for its five seconds.
    await game.cmd('ui.off'); await game.step(10 * 60);
    await game.eval(() => { const { events } = window.__game.ctx; events.emit('radio:track', { name: 'Onda Atlântica', artist: 'Os Limos', title: 'Maré de Terça' }); events.emit('ui:notify', { text: 'ui.demo.unlocked', kind: 'mission' }); });
    let seen = 0; let both = 0;
    for (let i = 0; i < 60; i++) { await game.step(6); const n = await page.isVisible('#hud .note'); seen += n; both += n && await page.isVisible('#hud .station.on'); }
    assert.ok(seen >= 48 && seen <= 52 && both >= 45, `the note was seen for ${seen / 10} s, ${both / 10} of them beside the station`);

    // Three in the tall view; turned on its side the ones that do not fit wait and come back.
    await game.cmd('ui.off'); await rotate(PHONES.pro.tall); await settle();
    for (const kind of ['money', 'mission', 'warning']) await game.cmd('ui.notify', kind);
    await game.step(6);
    const before = (await words().catch(() => null)) ?? await game.eval(() => document.querySelectorAll('#hud .note').length);
    assert.equal(before.notes ?? before, 3);
    await rotate(PHONES.browser.wide); await settle();
    assert.equal(await page.locator('#hud .note').count(), 2);
    await clean(game, 'turned with three notes');
    const texts = new Set();
    for (let i = 0; i < 100; i++) { for (const t of await page.locator('#hud .note p').allTextContents()) texts.add(t); await game.step(6); }
    assert.equal(texts.size, 3, 'all three were seen: ' + [...texts].join(' | '));
    assert.equal(await page.locator('#hud .note').count(), 0);

    // Pictures in both languages.
    for (const lang of ['pt', 'en']) {
      await game.eval((l) => window.__game.ctx.i18n.setLanguage(l), lang);
      for (const p of [PHONES.iphone.wide, PHONES.browser.wide, PHONES.pro.tall]) {
        await rotate(p); await fill(lang); await settle();
        const id = `${p.viewport.width}-${lang}`;
        await snap(`phone-words-${id}`);
        for (const kind of ['arrest', 'hospital']) {
          await game.cmd('ui.off'); await game.cmd('ui.slip', kind); await game.step(40); await page.waitForTimeout(450);
          const s = await survey(game);
          assert.deepEqual([s.words, s.small], [[], []]);
          const wrapped = await page.$$eval('#hud .slip h2, #hud .slip header span, #hud .slip dt, #hud .slip dd', (list) => list.filter((e) => e.getClientRects().length && e.offsetHeight > 1.7 * parseFloat(getComputedStyle(e).fontSize)).map((e) => e.textContent));
          assert.deepEqual(wrapped, [], 'broken over two lines');
          const wide = await page.$eval('#hud .slip', (e) => e.scrollWidth - e.clientWidth);
          assert.ok(wide <= 0, 'the slip holds its words: ' + wide);
          assert.equal(await page.isVisible('#hud .station.on'), false);
          await snap(`phone-${kind}-${id}`);
          await touch.tap('#hud .slip .ask'); await game.step(60);
        }
      }
    }
  });
}

if (wanted('menu')) {
  for (const lang of ['en', 'pt']) await runPhone(PHONES.iphone.wide, { task: 'ui.phone', page: 'index', manifest: MANIFEST, lang }, async ({ page, game, touch, rotate, shot }) => {
    const settle = async () => { await page.waitForTimeout(250); await game.step(3); };
    await touch.tap('#card-menu [data-id=credits]');
    await touch.tap('#card .sheet [data-id=back]');
    await touch.tap('#card-menu [data-id=play]');
    await game.step(20);
    for (const p of [PHONES.iphone.wide, PHONES.iphone.tall]) {
      await rotate(p); await settle();
      await touch.tap('[data-touch=pause]'); await settle();
      await clean(game, 'menu ' + p.viewport.width);
      await shot(`phone-pause-${p.viewport.width}-${lang}`);
      for (const id of ['map', 'music', 'player', 'settings', 'controls', 'credits', 'quit']) {
        await touch.tap(`#menu [data-id=${id}]`); await settle();
        const s = await survey(game);
        assert.deepEqual([s.words, s.small], [[], []], `${id}, ${p.viewport.width}`);
        if (['music', 'settings', 'controls'].includes(id)) await shot(`phone-${id}-${p.viewport.width}-${lang}`);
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
