/**
 * The life of the page on a phone (docs/PHONE.md §4): hidden and back, the graphics context lost and given back, the frame cap,
 * the wake lock. PHONE_PART=hidden|context|page|giveup|cap runs one part.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { PHONES, launchPhone, runPhone } from './lib/phone.mjs';

const world = await access(new URL('../../data/manifest.json', import.meta.url)).then(() => 'data', () => 'fixture');
const only = process.env.PHONE_PART;
const part = async (name, fn) => {
  if (only && only !== name) return;
  await fn();
  console.log(name + ' ok');
};
const base = { task: 'phone.lifecycle', page: 'index' };
/** Counts wake locks and lets the test say whether the page is hidden. */
const init = () => {
  window.__wake = [];
  Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => {
    window.__wake.push('on');
    return { addEventListener() {}, release: async () => { window.__wake.push('off'); } };
  } } });
  let state = 'visible';
  Object.defineProperty(document, 'visibilityState', { get: () => state });
  window.__show = (on) => { state = on ? 'visible' : 'hidden'; document.dispatchEvent(new Event('visibilitychange')); };
};
const start = async ({ page, touch }) => {
  await touch.tap('#card-menu li:first-child button');
  await page.waitForSelector('#card', { state: 'hidden' });
};
const paused = (game) => game.eval(() => window.__game.ctx.time.paused);

// With the real loop: hidden pauses and saves, showing the page does not resume, a tap does.
await part('hidden', () => runPhone(PHONES.iphone.tall, { ...base, world: 'fixture', test: false, init }, async (session) => {
  const { page, game, touch } = session;
  await start(session);
  assert.equal(await paused(game), false);
  await page.waitForFunction(() => window.__wake.join() === 'on');
  await game.eval(() => { localStorage.removeItem('marginal.save.auto'); window.__show(false); });
  assert.equal(await paused(game), true);
  assert.ok(await game.eval(() => localStorage.getItem('marginal.save.auto')), 'saved');
  await page.waitForFunction(() => window.__wake.join() === 'on,off');
  await game.eval(() => window.__show(true));
  await page.waitForSelector('#shell .resume', { state: 'visible' });
  assert.equal(await paused(game), true, 'never goes on by itself');
  assert.equal(await page.textContent('#shell .resume'), 'Tap to resume');
  await touch.tap('#shell .resume');
  assert.equal(await paused(game), false);
  await page.waitForFunction(() => window.__wake.join() === 'on,off,on');
}));

/** Mean colour of the picture just drawn and how much it varies: an empty canvas has no variation. */
const picture = (game) => game.eval(() => {
  window.__game.render();
  const { canvas } = window.__game.ctx;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  g.drawImage(canvas, 0, 0, 64, 64);
  const { data } = g.getImageData(0, 0, 64, 64);
  let sum = 0;
  let square = 0;
  for (let i = 0; i < data.length; i += 4) {
    const v = (data[i] + data[i + 1] + data[i + 2]) / 3;
    sum += v;
    square += v * v;
  }
  const n = data.length / 4;
  return { mean: sum / n, deviation: Math.sqrt(Math.max(square / n - (sum / n) ** 2, 0)) };
});

await part('context', async () => {
  for (const quality of ['low', 'high']) {
    await runPhone(PHONES.iphone.wide, { ...base, world, quality, init }, async (session) => {
      const { page, game, touch, shot } = session;
      await start(session);
      await game.cmd('freedrive.reset');                       // it begins on foot
      await game.step(20);
      await game.settle();
      const gas = await touch.down('[data-touch=throttle]');
      await game.step(90);
      await gas.up();
      const at = () => game.eval(() => { const s = window.__game.ctx.game.subject(); return [s.x, s.z]; });
      const before = await picture(game);
      const place = await at();
      await shot(`context-${quality}-before`);
      await game.eval(() => {
        window.__lose = window.__game.ctx.renderer.getContext().getExtension('WEBGL_lose_context');
        window.__lose.loseContext();
      });
      await page.waitForFunction(() => window.__game.ctx.gfx.lost);
      assert.equal(await paused(game), true);
      await game.step(1);
      const card = page.locator('#shell .resume');
      assert.equal(await card.isVisible(), true);
      assert.equal(await card.isDisabled(), true, 'nothing to tap before the picture is back');
      await game.eval(() => { window.__game.restoring = null; window.__lose.restoreContext(); });
      await page.waitForFunction(() => window.__game.restoring);
      await game.eval(() => window.__game.restoring);
      assert.equal(await card.isDisabled(), false);
      assert.equal(await card.textContent(), 'Tap to continue');
      assert.equal(await paused(game), true);
      await touch.tap('#shell .resume');
      await game.step(30);
      await game.settle();
      assert.equal(await paused(game), false);
      const after = await picture(game);
      await shot(`context-${quality}-after`);
      const now = await at();
      console.log(quality, JSON.stringify({ before, after, moved: Math.hypot(now[0] - place[0], now[1] - place[1]) }));
      assert.ok(after.deviation > 0.7 * before.deviation && Math.abs(after.mean - before.mean) < 25, 'the world draws again');
      assert.ok(Math.hypot(now[0] - place[0], now[1] - place[1]) < 8, 'the car is where it was');
      const again = await touch.down('[data-touch=throttle]');
      await game.step(120);
      await again.up();
      const then = await at();
      assert.ok(Math.hypot(then[0] - now[0], then[1] - now[1]) > 2, 'and drives');
    });
  }
});

// Lost while the page "Free roam" is open: the page comes back whole, and with the systems that were built for it.
await part('page', () => runPhone(PHONES.pro.wide, { ...base, world, quality: 'low', init }, async (session) => {
  const { page, game, touch } = session;
  await start(session);
  await game.step(2);
  await touch.tap('[data-touch=pause]');
  await game.step(2);
  const close = '#shell .row[data-id=cameraVehicle] button[data-value=close]';
  await touch.tap('#shell .core-menu [data-id=player]');
  await touch.tap(close);
  await touch.tap('#shell .bar');
  await touch.tap('#shell .core-menu [data-id=freedrive]');
  const rows = () => game.eval(() => [...document.querySelectorAll('#shell .row')].map((r) => r.dataset.id));
  const all = await rows();
  assert.deepEqual(all, ['place', 'vehicle', 'time', 'weather']);
  await game.eval(() => {
    window.__lose = window.__game.ctx.renderer.getContext().getExtension('WEBGL_lose_context');
    window.__lose.loseContext();
  });
  await page.waitForFunction(() => window.__game.ctx.gfx.lost);
  await game.eval(() => { window.__game.restoring = null; window.__lose.restoreContext(); });
  await page.waitForFunction(() => window.__game.restoring);
  await game.eval(() => window.__game.restoring);
  assert.deepEqual(await rows(), all);
  await touch.tap('#shell .resume');
  assert.equal(await paused(game), true, 'the menu is still open');
  await touch.tap('#shell .row[data-id=weather] .go');
  await touch.tap('#shell .row[data-id=rain] .go');
  assert.equal(await game.eval(() => window.__game.ctx.env.weather.kind), 'rain');
  await touch.tap('#shell .bar');                              // from the list to the page
  await touch.tap('#shell .bar');
  await touch.tap('#shell .core-menu [data-id=player]');
  assert.equal(await page.getAttribute(close, 'aria-pressed'), 'true', 'the chosen camera stays');
  await touch.tap('#shell .bar');
  await touch.tap('#shell .core-menu [data-id=resume]');
  await game.step(2);
  assert.equal(await paused(game), false);
}));

// A context that does not come back: the reload card, after three seconds.
await part('giveup', async () => {
  const session = await launchPhone(PHONES.iphone.tall, { ...base, world: 'fixture', manifest: [], init });
  try {
    await start(session);
    await session.game.eval(() => window.__game.ctx.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
    await session.page.waitForSelector('.core-error button');
    await session.shot('context-gone');
    await session.close();
  } finally {
    await session.abort();
  }
});

// The cap itself is tested in Node (`phone.feel.test.mjs`); here: which frames the loop draws under it.
await part('cap', () => runPhone(PHONES.iphone.wide, {
  ...base, world: 'fixture', manifest: [], test: false,
  // A display of 120 Hz: animation frames only when the test says so, 8.33 ms apart.
  init: () => {
    const waiting = [];
    let clock = performance.now();
    let id = 0;
    window.requestAnimationFrame = (fn) => { waiting.push(fn); return ++id; };
    window.__display = (n) => {
      for (let i = 0; i < n; i++) { clock += 1000 / 120; for (const fn of waiting.splice(0)) fn(clock); }
    };
    window.__pump = setInterval(() => window.__display(1), 4);       // until the test takes over
  },
}, async ({ game, touch, page }) => {
  await touch.tap('#card-menu li:first-child button');
  await page.waitForFunction(() => window.__game.ctx.game.phase === 'play');
  await game.eval(() => clearInterval(window.__pump));
  const drawn = () => game.eval(() => {
    const { time } = window.__game.ctx;
    const from = time.frame;
    window.__display(240);
    return time.frame - from;
  });
  assert.ok(Math.abs(await drawn() - 120) <= 1, 'Low draws 60 frames a second at most');
  await game.eval(() => window.__game.ctx.config.set('frame.cap30', true));
  assert.ok(Math.abs(await drawn() - 60) <= 1, 'the battery saver 30');
  await game.eval(async () => { window.__game.ctx.config.set('frame.cap30', false); });
}));
