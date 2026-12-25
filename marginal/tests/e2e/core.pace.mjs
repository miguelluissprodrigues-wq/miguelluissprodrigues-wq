/**
 * A slow phone: the real game by the clock, the processor slowed four times, the pace keeper on. A minute of driving through the town: the keeper may
 * shed what it likes, but the game never stands still, no system is made anew, the console stays silent, and every tile in play has its data. Then
 * the pause menu offers the tier that would need a pause, and takes it.
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PAUSE, drive } from '../perf/pace.mjs';

const OUT = fileURLToPath(new URL('../out/core/', import.meta.url));

/** The entry of the pause menu, by touch, on the picture of a phone. */
async function offer(s) {
  await s.throttle(1);
  // The menu of `ui` where the game has that system, else core's own.
  const menu = (open) => s.eval((on) => { const { ctx } = window.__game; const m = ctx.systems.ui || ctx.game.shell; if (on) m.openPause(); else m.closePause(); }, open);
  await s.eval(() => { window.__perf.begin('stand', {}); window.__game.ctx.game.offerQuality(null); });
  await menu(true);
  const offered = s.page.getByText('Lower quality now', { exact: true }).last();
  assert.equal(await s.page.getByText('Lower quality now', { exact: true }).count(), 0, 'nothing is offered');
  await menu(false);
  await s.eval(() => { window.__game.ctx.game.offerQuality('low'); });
  await menu(true);
  await offered.waitFor({ state: 'visible' });
  await mkdir(OUT, { recursive: true });
  await s.page.screenshot({ path: OUT + 'pause-offer.png', timeout: 300000 });
  const before = await s.eval(() => window.__game.ctx.config.quality);
  await offered.tap();
  // A page that says what it takes, with one row.
  const change = s.page.getByText(/^Change now/).last();
  await change.waitFor({ state: 'visible' });
  assert.equal(await s.page.getByText('Everything is loaded again', { exact: false }).last().isVisible(), true, 'he reads that it takes some seconds');
  assert.equal(await s.eval(() => window.__game.ctx.config.quality), before, 'nothing has happened yet');
  await s.page.screenshot({ path: OUT + 'pause-offer-page.png', timeout: 300000 });
  await change.tap();
  await s.page.waitForFunction(() => window.__game.ctx.config.quality === 'low' && !window.__game.ctx.time.paused && window.__game.ctx.systems.player?.vehicle, null, { timeout: 240000 });
  return s.eval((was) => {
    const { ctx } = window.__game;
    return { was, quality: ctx.config.quality, built: ctx.config.built, auto: ctx.config.autoTier, offer: ctx.game.offer };
  }, before);
}

for (let attempt = 1; ; attempt++) {
  const r = await drive({ throttle: 4, seconds: 60, after: offer });
  console.log(JSON.stringify({ seconds: r.seconds, frames: r.frames, gaps: r.gaps, scripts: r.scripts, long: r.long, worst: r.worst, waited: r.contention, events: r.events, menu: r.more }));
  assert.deepEqual(r.pauses, [], 'the game never stood still');
  assert.equal(r.rebuilt, false, 'no system was made anew');
  assert.deepEqual([r.errors, r.problems], [[], []], 'the console is silent');
  assert.deepEqual(r.lost, [], 'every tile in play has its data');
  assert.deepEqual(r.more, { was: r.more.was, quality: 'low', built: 'low', auto: true, offer: null });
  assert.ok(r.frames > 300 && r.steps.length, 'it was slow, and the keeper did something');
  if (!r.long.length) break;
  // Other programs can take the processor away for a quarter of a second: once more, but not twice.
  assert.ok(attempt < 2, `frames over ${PAUSE} ms: ${JSON.stringify(r.long)}`);
}
