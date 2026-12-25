/**
 * The title and loading screen (docs/systems/brand.md): what stands there before any script; the ten pictures at three sizes,
 * nothing cut off or overlapping in either language; the menu and its pages by mouse, keys and touch; the sequence by itself
 * and with reduced motion; the wipe. Pictures: tests/out/brand/.
 */
import assert from 'node:assert/strict';
import { launch, run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';
import { CARDS } from '../../src/ui/brand/cards.js';

const only = process.argv[2];                      // a part by name, for work on the pictures
const base = { task: 'brand.title', page: 'index', manifest: [] };
const desktop = { width: 1280, height: 720 };
const OLD = /MARGINAL|Marginal Costa/;

/** Texts and buttons of the title: over the safe area, cut off by a box, over one another, too small. @returns {Promise<string[]>} */
const faults = (frame, inset = {}) => frame.evaluate((i) => {
  const bad = [];
  const app = document.getElementById('app').getBoundingClientRect();
  const safe = { l: i.left || 0, t: i.top || 0, r: app.width - (i.right || 0), b: app.height - (i.bottom || 0) };
  const seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const sheet = document.querySelector('#card .sheet');
  const boxes = [];
  const note = (name, r, group) => {
    if (r.left < safe.l - 1 || r.top < safe.t - 1 || r.right > safe.r + 1 || r.bottom > safe.b + 1) bad.push(`${name} leaves the safe area ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
    for (const [other, o, g] of boxes) {
      if (g !== group && r.left < o.right - 1 && o.left < r.right - 1 && r.top < o.bottom - 1 && o.top < r.bottom - 1) bad.push(`${name} over ${other}`);
    }
    boxes.push([name, r, group]);
  };
  for (const e of document.querySelectorAll(sheet ? '#card .sheet .text, #card .sheet button' : '#card h1, #card .stamp, #card .plate, #card button, #card-status, #card-percent, #card-progress, #card-tip, #card .credit')) {
    const r = e.getBoundingClientRect();
    if (!seen(e) || !r.width || !r.height || (e.tagName !== 'svg' && !e.textContent && !e.querySelector('svg'))) continue;
    note(e.id || e.dataset.id || e.className || e.tagName, r, e);
    if (e.tagName === 'BUTTON' && 'touch' in document.getElementById('app').dataset && (r.width < 47.5 || r.height < 47.5)) bad.push(`${e.dataset.id}: ${r.width} × ${r.height}`);
  }
  const walker = document.createTreeWalker(document.getElementById('card'), NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const e = walker.currentNode.parentElement;
    if (!walker.currentNode.textContent.trim() || /STYLE|SCRIPT/.test(e.tagName) || !seen(e) || (sheet && !sheet.contains(e))) continue;
    const size = parseFloat(getComputedStyle(e).fontSize);
    if (size < 10.95) bad.push(`text of ${size} px: ${e.textContent.slice(0, 30)}`);
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    const r = range.getBoundingClientRect();
    if (r.left < safe.l - 1 || r.right > safe.r + 1 || r.top < safe.t - 1 || r.bottom > safe.b + 1) bad.push(`text cut off: ${e.textContent.slice(0, 40)}`);
    for (let box = e; box.id !== 'card'; box = box.parentElement) {
      const b = box.getBoundingClientRect();
      if (r.left < b.left - 1 || r.right > b.right + 1 || r.bottom > b.bottom + 2 || r.top < b.top - 2) bad.push(`text over the edge of ${box.className || box.tagName}: ${e.textContent.slice(0, 40)}`);
    }
  }
  // The plate stays off the head: the chin is the origin of the figure's `face` group, 60 units to each side, and upright the hair above it.
  const plate = document.querySelector('#card .plate');
  const head = !sheet && seen(plate) && [...document.querySelectorAll('#card .postcard:last-child .figure g')].find((g) => g.getAttribute('transform') === 'translate(0 20)');
  if (!sheet && seen(plate) && !head) bad.push('no head in the picture');
  if (head) {
    const m = head.getScreenCTM();
    const at = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
    const p = plate.getBoundingClientRect();
    const [[ax, top], [bx, chin]] = [at(-50, app.height > app.width ? -175 : -145), at(50, 0)];
    const [l, r] = [Math.min(ax, bx), Math.max(ax, bx)];
    if (p.left < r && l < p.right && p.top < chin && top < p.bottom) bad.push(`plate ${[p.left, p.top, p.right, p.bottom].map(Math.round)} on the head ${[l, top, r, chin].map(Math.round)}`);
    if (chin > safe.b * 0.68) bad.push('the face stands behind the menu');
  }
  return bad;
}, inset);

const parts = {
  /** The picture, the lockup, plate, stamp and credit are the page's own. */
  async noscript() {
    for (const [name, viewport] of [['1280x720', desktop], ['932x430', { width: 932, height: 430 }], ['430x932', { width: 430, height: 932 }]]) {
      const s = await launch({ ...base, viewport, wait: false, context: { javaScriptEnabled: true }, init: () => { window.__still = true; }, files: { 'src/boot/start.js': '' } });
      try {
        const got = await s.frame.evaluate(() => ({
          layers: [...document.querySelectorAll('#card .postcard svg')].map((e) => e.childElementCount), name: document.querySelector('#card h1 svg').getAttribute('aria-label'),
          title: document.title, text: document.body.innerText, game: typeof window.__game,
        }));
        assert.equal(got.game, 'undefined');
        assert.ok(got.layers.length === 4 && got.layers.every((n) => n > 0));
        assert.equal(got.name, 'Cascais City — Costa do Sol');
        assert.equal(got.title, 'Cascais City');
        assert.doesNotMatch(got.text, OLD);
        assert.match(got.text, /TICO MARÉ/i);
        assert.deepEqual(await faults(s.frame), []);
        await s.shot('first-paint-' + name);
      } finally {
        await s.abort();
      }
    }
  },

  async pictures() {
    for (const [name, lang, open, insets] of [
      ['1280x720', 'en', (o, fn) => run({ ...base, ...o, viewport: desktop }, fn), {}],
      ['932x430', 'pt', (o, fn) => runPhone(PHONES.pro.wide, { ...base, ...o, context: { deviceScaleFactor: 1 } }, fn), PHONES.pro.wide.insets],
      ['640x360', 'pt', (o, fn) => run({ ...base, ...o, viewport: { width: 640, height: 360 } }, fn), {}],
      ['667x375', 'en', (o, fn) => run({ ...base, ...o, viewport: { width: 667, height: 375 } }, fn), {}],
      ['360x640', 'pt', (o, fn) => run({ ...base, ...o, viewport: { width: 360, height: 640 } }, fn), {}],
      ['844x390', 'en', (o, fn) => runPhone(PHONES.iphone.wide, { ...base, ...o, context: { deviceScaleFactor: 1 } }, fn), PHONES.iphone.wide.insets],
      ['390x844', 'en', (o, fn) => runPhone(PHONES.iphone.tall, { ...base, ...o, context: { deviceScaleFactor: 1 } }, fn), PHONES.iphone.tall.insets],
      ['430x932', 'en', (o, fn) => runPhone(PHONES.pro.tall, { ...base, ...o, context: { deviceScaleFactor: 1 } }, fn), PHONES.pro.tall.insets],
    ]) {
      await open({ lang }, async ({ frame, game, shot }) => {
        for (const { id } of CARDS) {
          for (const l of ['en', 'pt']) {
            await game.eval(([card, to]) => {
              const { title } = window.__game.ctx.game.shell;
              window.__game.ctx.i18n.setLanguage(to);
              title.show(card);
              title._drop();
            }, [id, l]);
            assert.deepEqual(await faults(frame, insets), [], `${name} ${id} ${l}`);
            if (l === lang) await shot(`${name}-${id}`);
          }
        }
        assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
      });
    }
  },

  /** Mouse and keys: settings, credits, language, Play, the wipe, the pause menu's header. */
  async keys() {
    await run({ ...base, viewport: desktop }, async ({ page, frame, game, shot }) => {
      const state = () => game.eval(() => {
        const { ctx } = window.__game;
        const open = getComputedStyle(document.querySelector('#shell .veil')).display !== 'none';
        return [ctx.game.phase, ctx.input.context, open, document.querySelector('#card .sheet')?.dataset.page || null];
      });
      const selected = () => page.textContent('#card-menu .sel');
      const press = async (key) => {
        await page.keyboard.press(key);
        await game.step(1);
      };
      assert.equal(await selected(), 'Play');
      await press('ArrowDown');
      assert.equal(await selected(), 'Settings');
      await press('Enter');
      assert.deepEqual(await state(), ['title', 'menu', true, null]);
      assert.deepEqual(await page.$$eval('#shell .core-menu button', (all) => all.map((b) => b.dataset.id)), ['back', 'language', 'core.controls', 'core.picture']);
      await shot('settings');
      await page.click('#shell .core-menu [data-id="core.controls"]');
      const before = await game.eval(() => window.__game.ctx.config.get('core.invertY', false));
      await page.click('#shell .row[data-id=invert] button[data-value=true]');
      assert.deepEqual([before, await game.eval(() => window.__game.ctx.config.get('core.invertY', false))], [false, true]);
      await press('Escape');
      await press('Escape');
      assert.deepEqual(await state(), ['title', 'menu', false, null]);
      await page.click('#card-menu [data-id=credits]');
      assert.deepEqual(await state(), ['title', 'menu', false, 'credits']);
      assert.doesNotMatch(await page.innerText('#card'), OLD);
      assert.deepEqual(await faults(frame), []);
      await shot('credits');
      await press('Enter');
      assert.deepEqual(await state(), ['title', 'menu', false, null]);
      await page.click('#card-menu [data-id=language]');
      assert.equal(await page.textContent('#card-menu li:first-child button'), 'Jogar');
      assert.match(await page.textContent('#card .plate'), /Tudo boia/);
      await page.hover('#card-menu li:first-child button');
      await press('Enter');
      assert.equal((await state())[0], 'play');
      assert.equal(await page.evaluate(() => document.getElementById('card').classList.contains('gone')), true);
      await page.waitForSelector('#card', { state: 'hidden' });
      await page.waitForFunction(() => !document.querySelector('#card .postcard'));
      assert.equal(await game.eval(() => window.__game.ctx.game.shell.title.running), false);
      await press('KeyP');
      await game.render();
      assert.deepEqual(await state(), ['play', 'menu', true, null]);
      assert.doesNotMatch(await page.innerText('#app'), OLD);
      await shot('pause');
      // Back to the title, as "quit to title" will do it.
      await game.eval(() => {
        window.__game.ctx.game.showCard();
        window.__game.ctx.game.shell.title.start();
      });
      assert.equal(await page.getAttribute('#card .postcard', 'data-card'), 'tico');
      assert.equal(await page.locator('#card-menu').evaluate((e) => e.childElementCount), 0, 'no dead menu');
      // At once after "Play" as well, and a menu drawn meanwhile stays.
      const [menu, picture] = await game.eval(() => {
        const { title } = window.__game.ctx.game.shell;
        const host = document.getElementById('card-menu');
        host.innerHTML = '<ul id="old"></ul>';
        title.stop();
        host.insertAdjacentHTML('beforeend', '<ul id="fresh"></ul>');
        title.start();
        return [[...host.children].map((e) => e.id), document.querySelectorAll('#card .postcard').length];
      });
      assert.deepEqual([menu, picture], [['fresh'], 1]);
      assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
    });
  },

  /** With a save: Continue first; a new game asks, then forgets it. */
  async newgame() {
    const save = JSON.stringify({ v: 1, t: 1, systems: { core: { v: 1, x: -200, z: -300, heading: 2 } } });
    await run({ ...base, viewport: desktop, init: `if (!sessionStorage.seen) { sessionStorage.seen = 1; localStorage.setItem('marginal.save.auto', ${JSON.stringify(save)}); }` }, async ({ page, frame, shot }) => {
      assert.deepEqual(await page.$$eval('#card-menu button', (all) => all.map((b) => b.dataset.id)), ['continue', 'newGame', 'settings', 'credits', 'language']);
      assert.deepEqual(await faults(frame), []);
      await page.click('#card-menu [data-id=newGame]');
      assert.deepEqual(await faults(frame), []);
      await shot('new-game');
      await page.click('#card .sheet [data-id=back]');
      assert.ok(await page.evaluate(() => localStorage.getItem('marginal.save.auto')));
      await page.click('#card-menu [data-id=newGame]');
      await Promise.all([page.waitForEvent('load'), page.click('#card .sheet [data-id=newYes]')]);
      await page.waitForFunction(() => window.__game && window.__game.ctx.game.phase === 'title');
      assert.equal(await page.textContent('#card-menu li:first-child button'), 'Play');
      assert.match(await page.textContent('#card-status'), /New game ready/);
      assert.deepEqual(await faults(frame), []);
      await shot('new-game-ready');
      assert.equal(await page.evaluate(() => localStorage.getItem('marginal.core.newGame')), null, 'said once');
      assert.equal(await page.evaluate(() => localStorage.getItem('marginal.save.auto')), null);
    });
  },

  /** By finger, upright and wide, with a save (the longest menu); the small window of a phone's browser as well. */
  async touch() {
    const init = () => localStorage.setItem('marginal.save.auto', JSON.stringify({ v: 1, t: 1, systems: { core: { v: 1, x: -200, z: -300, heading: 2 } } }));
    for (const phone of [PHONES.pro.tall, PHONES.pro.wide, PHONES.browser.tall, PHONES.browser.wide]) {
      await runPhone(phone, { ...base, lang: 'pt', init }, async ({ page, frame, game, touch, shot }) => {
        const check = async (what) => assert.deepEqual(await faults(frame, phone.insets), [], `${phone.name}, ${what}`);
        await check('title');
        await shot(`${phone.name}-title`);
        await touch.tap('#card-menu [data-id=credits]');
        await check('credits');
        await shot(`${phone.name}-credits`);
        await touch.tap('#card .sheet [data-id=back]');
        await touch.tap('#card-menu [data-id=newGame]');
        await check('new game');
        await touch.tap('#card .sheet [data-id=back]');
        await touch.tap('#card-menu [data-id=settings]');
        await shot(`${phone.name}-settings`);
        await touch.tap('#shell .core-menu [data-id="core.picture"]');
        await touch.tap('#shell .bar');
        await touch.tap('#shell .core-menu [data-id=back]');
        await touch.tap('#card-menu li:first-child button');
        await page.waitForSelector('#card', { state: 'hidden' });
        assert.equal(await game.eval(() => window.__game.ctx.game.phase), 'play');
      });
    }
  },

  /** The show runs by itself; six seconds pass in a moment here. */
  async sequence() {
    const init = () => {
      const set = window.setTimeout;
      window.setTimeout = (fn, ms, ...a) => set(fn, ms === 6000 ? 60 : ms, ...a);
      window.__cards = new Set();
      window.__most = 0;
      new MutationObserver(() => {
        const all = [...document.querySelectorAll('#card .postcard')];
        window.__most = Math.max(window.__most, all.length);
        for (const e of all) window.__cards.add(e.dataset.card);
      }).observe(document, { subtree: true, childList: true });
    };
    await run({ ...base, viewport: desktop, test: false, init }, async ({ page }) => {
      await page.waitForFunction(() => window.__cards.size === 10);
      assert.ok(await page.evaluate(() => window.__most) <= 2, 'never more than two pictures');
      await page.click('#card-menu li:first-child button');
      await page.waitForFunction(() => !document.querySelector('#card .postcard'));
    });
    for (const reducedMotion of ['reduce', 'no-preference']) {
      await run({ ...base, viewport: desktop, context: { reducedMotion } }, async ({ game }) => {
        const names = await game.eval(() => {
          window.__game.ctx.game.shell.title.next();
          return ['.in', '.in .figure', '.out'].map((s) => getComputedStyle(document.querySelector('#card ' + s)).animationName);
        });
        assert.deepEqual(names, reducedMotion === 'reduce' ? ['pc-fade', 'none', 'none'] : ['pc-in', 'pc-figure', 'pc-out']);
      });
    }
  },
};

for (const [name, part] of Object.entries(parts)) {
  if (only && only !== name) continue;
  await part();
  console.log(name + ' ok');
}
