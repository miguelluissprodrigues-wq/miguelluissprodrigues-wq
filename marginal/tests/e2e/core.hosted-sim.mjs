/**
 * The game as its host serves it: sandboxed frame with an opaque origin, a Content-Security-
 * Policy, libraries from a CDN root, no storage, no pointer lock, no fullscreen.
 */
import assert from 'node:assert/strict';
import { launch } from './lib/browser.mjs';

const session = await launch({ task: 'core.hosted-sim', page: 'index', hosted: true, viewport: { width: 960, height: 540 } });
const { page, frame, game, shot, problems } = session;
try {
  assert.equal(await frame.evaluate(() => window.origin), 'null', 'opaque origin');
  const libs = await frame.evaluate(() => performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname).filter((p) => p.startsWith('/npm/')));
  assert.ok(libs.some((p) => p.includes('/npm/three@0.187.0/')) && libs.some((p) => p.endsWith('/dist/rapier.mjs')), String(libs));
  assert.equal(await game.eval(() => window.__game.ctx.storage.available), false);
  assert.match(await frame.textContent('#card-status'), /this session only/);
  await shot('hosted-title');

  await frame.click('#card-menu li:first-child button');
  await frame.waitForFunction(() => window.__game.host.audio !== null && window.__game.host.pointerLock !== null);
  const host = await game.host();
  console.log('host', JSON.stringify(host));
  assert.deepEqual({ ...host, audio: null }, {
    modules: true, rapier: true, wasm: true, json: true, png: true, clipControl: true,
    pointerLock: false, fullscreen: false, audio: null, storage: false,
  });

  // Playable without any of it: drag to look, walk, pause, resume, teleport.
  await game.step(1);
  const look = () => game.eval(() => window.__game.ctx.debug.cam.pose.yaw);
  const before = await look();
  await page.mouse.move(500, 300);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(600, 300);
  await game.step(1);
  await page.mouse.up({ button: 'right' });
  assert.ok(Math.abs(await look() - before - 0.22) < 0.01);
  await page.keyboard.down('KeyW');
  await game.step(30);
  await page.keyboard.up('KeyW');
  await page.keyboard.press('Escape');
  await game.step(1);
  assert.equal(await game.eval(() => window.__game.ctx.time.paused), true);
  await frame.click('#shell [data-id=resume]');
  await game.teleport(480, -120, -0.9);
  await game.step(2);
  await game.render();
  assert.ok((await game.stats()).triangles.main > 0);
  await frame.waitForSelector('#card', { state: 'hidden' });
  await shot('hosted-play');

  // Chromium itself logs an error when a sandboxed frame asks for the pointer; the game has
  // to ask, because other hosts allow it. Anything else fails the test.
  assert.deepEqual(problems.filter((p) => !p.includes('Blocked pointer lock on an element because the element\'s frame is sandboxed')), []);
  assert.deepEqual(await game.errors(), []);
} finally {
  await session.abort();
}
