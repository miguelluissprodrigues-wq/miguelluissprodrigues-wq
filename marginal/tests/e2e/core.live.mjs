/** The page as a player gets it, without systems: animation loop, scheduler in slices, interruptions, resize. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

await run({ task: 'core.live', page: 'index', manifest: [], test: false, viewport: { width: 480, height: 270 } }, async ({ page, game }) => {
  assert.equal(await game.eval(() => window.__game.ctx.game.phase), 'title');
  await page.click('#card-menu li:first-child button');
  // Frames arrive by themselves; the rest of the world loads behind them.
  await page.waitForFunction(() => window.__game.ctx.world.paths && window.__game.ctx.stream.ready && window.__game.ctx.time.now > 0.2);
  assert.ok((await game.stats()).triangles.main > 0);

  await game.teleport(-300, 160, 1);
  await page.waitForFunction(() => !window.__game.ctx.stream.pinned);
  assert.deepEqual(await game.eval(() => {
    const p = window.__game.ctx.camera.position;
    return [Math.round(p.x), Math.round(p.z)];
  }), [-300, 160]);

  // Losing focus pauses; only a click resumes.
  await game.eval(() => window.dispatchEvent(new Event('blur')));
  await page.waitForFunction(() => window.__game.ctx.time.paused);
  await page.click('#shell .resume');
  await page.waitForFunction(() => !window.__game.ctx.time.paused);

  // Hidden: pauses and saves.
  await game.eval(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.visibilityState;
  });
  assert.equal(await game.eval(() => window.__game.ctx.time.paused), true);
  assert.equal(await game.eval(() => Math.round(JSON.parse(localStorage.getItem('marginal.save.auto')).systems.core.x)), -300);
  await page.click('#shell .resume');

  await page.setViewportSize({ width: 600, height: 300 });
  await page.waitForFunction(() => window.__game.ctx.canvas.width === 600 && Math.abs(window.__game.ctx.camera.aspect - 2) < 1e-6);
});
