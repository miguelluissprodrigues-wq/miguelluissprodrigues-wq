/** index.html: poster, title, Play, pause, language, saving, error card; both languages. */
import assert from 'node:assert/strict';
import { launch, run } from './lib/browser.mjs';

const big = { width: 1280, height: 720 };
const words = {
  en: { play: 'Play', resume: 'Resume', other: 'Português', html: 'en' },
  pt: { play: 'Jogar', resume: 'Retomar', other: 'English', html: 'pt-PT' },
};

for (const lang of ['en', 'pt']) {
  const w = words[lang];
  await run({
    task: 'core.shell', page: 'index', manifest: [], lang, viewport: big, wait: false, params: { sys: 'ignored' },
    // Hold the game back so that the first paint can be looked at.
    init: () => {
      window.__labels = [];
      new MutationObserver(() => {
        const s = document.getElementById('card-status');
        const p = document.getElementById('card-percent');
        if (s && p && p.textContent) window.__labels.push([parseInt(p.textContent, 10), s.textContent]);
      }).observe(document, { subtree: true, childList: true, characterData: true });
    },
  }, async ({ page, game, shot }) => {
    if (lang === 'en') await shot('title-first-paint');
    await page.waitForFunction(() => window.__game && window.__game.ctx.game.phase === 'title');
    const labels = await game.eval(() => window.__labels);
    const values = labels.map((l) => l[0]);
    assert.ok(values.every((v, i) => i === 0 || v >= values[i - 1]), 'progress only grows: ' + values);
    assert.ok(values.length > 5);
    assert.equal(await page.getAttribute('#card-progress', 'aria-valuenow'), '100');
    assert.equal(new Set(labels.map((l) => l[1])).has('core.load.data'), false);
    await shot('title-' + lang);
    assert.equal(await page.textContent('#card-menu li:first-child button'), w.play);
    assert.equal(await page.textContent('#card-menu li:last-child button'), w.other);
    assert.equal(await page.evaluate(() => document.documentElement.lang), w.html);
    assert.equal(await page.title(), 'Marginal Costa do Sol');
    assert.deepEqual(await game.eval(() => [window.__game.ctx.time.paused, window.__game.ctx.input.context]), [true, 'menu']);

    await page.click('#card-menu li:first-child button');
    await game.step(2);
    assert.deepEqual(await game.eval(() => [
      window.__game.ctx.game.phase, window.__game.ctx.time.paused, window.__game.ctx.input.context, document.activeElement.id,
    ]), ['play', false, 'foot', 'game']);
    await page.waitForFunction(() => window.__game.host.audio !== null && window.__game.host.pointerLock !== null);
    const line = await game.eval(() => {
      window.__line = window.__game.ctx.game.shell.line('core');
      window.__line.set('83 km/h');
      return document.querySelector('#shell [data-line=core]').textContent;
    });
    assert.equal(line, '83 km/h');
    await page.waitForSelector('#card', { state: 'hidden' });
    await game.view({ x: 480, y: 40, z: -120, yaw: -0.9, pitch: -0.2 });
    await game.step(1);
    await game.render();
    await shot('play-' + lang);
    await game.eval(() => window.__line.remove());

    // Pause with the key, look, walk the menu, resume with the key.
    await page.keyboard.press('KeyP');
    await game.step(1);
    await game.render();
    await shot('pause-' + lang);
    assert.equal(await page.textContent('#shell .sel'), w.resume);
    assert.match(await page.textContent('#shell .credit'), /OpenStreetMap contributors \(ODbL\)/);
    await page.keyboard.press('ArrowDown');
    await game.step(1);
    await page.keyboard.press('Enter');             // the language entry
    await game.step(1);
    assert.equal(await page.textContent('#shell .sel'), lang === 'en' ? 'English' : 'Português');
    await page.keyboard.press('Escape');
    await game.step(1);
    assert.equal(await game.eval(() => window.__game.ctx.time.paused), false);
    // An unlock nobody asked for opens it too.
    
    if (await game.eval(() => window.__game.ctx.input.pointerLocked)) {
      await game.eval(() => new Promise((done) => {
        document.addEventListener('pointerlockchange', () => setTimeout(done, 0), { once: true });
        document.exitPointerLock();
      }));
      assert.equal(await game.eval(() => window.__game.ctx.time.paused), true);
    }
    assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);
  });
}

// A save brings "Continue" and the old position; `release()` empties the screen.
await run({
  task: 'core.shell', page: 'index', manifest: [],
  init: () => localStorage.setItem('marginal.save.auto', JSON.stringify({
    v: 1, t: 1, systems: { core: { v: 1, x: -200, z: -300, heading: 2 } },
  })),
}, async ({ page, game }) => {
  assert.equal(await page.textContent('#card-menu li:first-child button'), 'Continue');
  assert.deepEqual(await game.eval(() => {
    const p = window.__game.ctx.camera.position;
    return [Math.round(p.x), Math.round(p.z)];
  }), [-200, -300]);
  await page.keyboard.press('Enter');
  await game.step(1);
  const saved = await game.eval(() => {
    const { ctx } = window.__game;
    const ok = ctx.game.autosave();
    ctx.game.shell.release();
    window.__game.step(1);
    return [ok, ctx.game.phase, ctx.storage.get('save.auto').systems.core.x, document.getElementById('shell')];
  });
  assert.deepEqual(saved, [true, 'play', -200, null]);
});

// Without WebGL: a card, not a blank page.
const s = await launch({
  task: 'core.shell', page: 'index', manifest: [], viewport: big, wait: false, lang: 'pt',
  init: () => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function none(type, ...a) { return type === 'webgl2' ? null : get.call(this, type, ...a); };
  },
});
try {
  await s.page.waitForSelector('.core-error');
  await s.shot('error-pt');
  assert.match(await s.page.textContent('.core-error'), /WebGL 2/);
} finally {
  await s.abort();                                   // errors are the point here
}

// A phone in both orientations: everything on the card stays inside the screen.
for (const viewport of [{ width: 390, height: 780 }, { width: 780, height: 360 }]) {
  await run({ task: 'core.shell', page: 'index', manifest: [], touch: true, viewport }, async ({ game, shot }) => {
    await shot(`title-phone-${viewport.width}`);
    const out = await game.eval(() => [...document.querySelectorAll('#card h1, #card .title p, #card button, #card .credit')]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1; })
      .map((e) => e.textContent));
    assert.deepEqual(out, []);
  });
}
