/** Edges that need a page: inits that wait for jobs, bad tiers, gestures, labels, the streaming gate. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const SLOW = `
export default function create(ctx) {
  return { id: 'fx', got: 0, async init() { this.got = await ctx.scheduler.add(function* () { yield; yield; return 42; }, { label: 'fx.slow' }); } };
}`;

// An init that waits for its own job: with and without the animation loop. The debug ground
// follows a change of tier, and a bad tier leaves everything as it was.
for (const test of [true, false]) {
  await run({ task: 'core.edges', sys: 'fx', test, files: { 'src/fx/index.js': SLOW }, params: { ground: '1' } }, async ({ page, game }) => {
    assert.equal(await game.eval(() => window.__game.ctx.systems.fx.got), 42);
    if (!test) await page.waitForFunction(() => window.__game.ctx.stream.ready && window.__game.ctx.stream.playable && !window.__game.ctx.stream.pinned);
    const state = () => game.eval(() => {
      const { ctx } = window.__game;
      const ground = ctx.scene.children.filter((o) => o.name === 'debugground');
      return [ctx.stream.active.size > 0, ctx.stream._frozen, ctx.config.quality, ctx.config.get('core.quality') ?? null,
        ground.length, [...new Set(ground[0].children.map((o) => o.material.type))].join()];
    });
    assert.deepEqual(await state(), [true, false, 'low', null, 1, 'MeshLambertMaterial']);
    assert.match(await game.eval(() => window.__game.ctx.game.setQuality('bogus').then(() => 'accepted', (e) => e.message)), /unknown quality tier/);
    assert.deepEqual(await state(), [true, false, 'low', null, 1, 'MeshLambertMaterial']);
    await game.setQuality('high');
    assert.deepEqual(await state(), [true, false, 'high', 'high', 1, 'MeshStandardMaterial']);
  });
}

// Play, the menu entries and Resume run inside the key event: some browsers want that for the
// pointer and for sound. No frame is drawn between the key and the check.
await run({ task: 'core.edges', page: 'index', manifest: [] }, async ({ page, game }) => {
  const press = (code) => game.eval((c) => {
    const { ctx } = window.__game;
    const { pointer } = ctx.input;
    const original = pointer.requestLock;
    let inside = false;
    let lock = null;
    pointer.requestLock = () => { lock = inside; return Promise.resolve(false); };
    inside = true;
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { code: c, key: c === 'Space' ? ' ' : c, bubbles: true, cancelable: true }));
    inside = false;
    const phase = ctx.game.phase;
    const paused = ctx.time.paused;
    const lang = ctx.i18n.lang;
    window.__game.step(1);
    document.activeElement.dispatchEvent(new KeyboardEvent('keyup', { code: c, bubbles: true }));
    window.__game.step(1);
    pointer.requestLock = original;
    return { lock, phase, paused, lang, after: [ctx.time.paused, ctx.i18n.lang, ctx.input.context] };
  }, code);
  await press('ArrowUp');                          // round to the last entry, the language
  assert.deepEqual(await press('Space'), { lock: null, phase: 'title', paused: true, lang: 'pt', after: [true, 'pt', 'menu'] });
  await press('ArrowDown');
  assert.deepEqual(await press('Enter'), { lock: true, phase: 'play', paused: false, lang: 'pt', after: [false, 'pt', 'foot'] });
  await press('KeyP');
  assert.deepEqual(await press('KeyP'), { lock: true, phase: 'play', paused: false, lang: 'pt', after: [false, 'pt', 'foot'] });
  await press('KeyP');
  // A button reached with Tab: one activation, not two.
  await page.focus('#shell [data-id=language]');
  await page.keyboard.press('Enter');
  await game.step(2);
  assert.equal(await game.eval(() => window.__game.ctx.i18n.lang), 'en');
  await page.focus('#shell [data-id=resume]');
  await page.keyboard.press('Space');
  await game.step(2);
  assert.deepEqual(await game.eval(() => [window.__game.ctx.time.paused, window.__game.ctx.input.context]), [false, 'foot']);
  await game.eval(() => window.__game.ctx.game.interrupt('blur'));
  assert.deepEqual(await press('Enter'), { lock: true, phase: 'play', paused: false, lang: 'en', after: [false, 'en', 'foot'] });
});

// Every touch button has a name from the start, in the language in use.
await run({ task: 'core.edges', touch: true, viewport: { width: 844, height: 390 } }, async ({ game }) => {
  await game.step(1);
  const labels = () => game.eval(() => Object.fromEntries([...document.querySelectorAll('#touch button')].map((b) => [b.dataset.touch, b.getAttribute('aria-label')])));
  const want = () => game.eval(() => Object.fromEntries([...document.querySelectorAll('#touch button')].map((b) => [b.dataset.touch, window.__game.ctx.t('core.touch.' + b.dataset.touch)])));
  const en = await labels();
  assert.deepEqual(en, await want());
  await game.eval(() => window.__game.ctx.i18n.setLanguage('pt'));
  const pt = await labels();
  assert.deepEqual(pt, await want());
  assert.notDeepEqual(en, pt);
  // The name goes with the action also when the picture stays: a car to get into, the same car with somebody in it.
  const named = (label) => game.eval((l) => { const { input, t } = window.__game.ctx; input.setPrompt('enterExit', true, { icon: 'car', label: l }); window.__game.step(1); return [document.querySelector('#touch [data-touch=enterExit]').getAttribute('aria-label'), t(l)]; }, label);
  for (const label of ['core.menu.quality', 'core.menu.controls', 'core.menu.quality']) { const [is, wanted] = await named(label); assert.equal(is, wanted); }
});

// Seed 0 is a seed; no seed and an unreadable one give the default.
const values = [];
for (const seed of ['0', '20260', 'x', '']) {
  await run({ task: 'core.edges', params: { seed } }, async ({ game }) => {
    values.push(await game.eval(() => window.__game.ctx.rng.value('a')));
    await assert.rejects(game.step(1, 'x'), /step/);
  });
}
assert.notEqual(values[0], values[1]);
assert.deepEqual([values[2], values[3]], [values[1], values[1]]);
