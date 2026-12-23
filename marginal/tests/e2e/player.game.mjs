/**
 * The player in the game itself (`index.html`, `player` in the place of `freedrive`): title, Play, the page of the pause menu, a
 * vehicle and a place kept over a reload, a driver who is handed to the pedestrians, and a host that refuses the pointer lock.
 */
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { run } from './lib/browser.mjs';

const peds = await access(new URL('../../docs/systems/peds.md', import.meta.url)).then(() => true, () => false);
const MANIFEST = ['physics', 'environment', 'terrain', 'ocean', 'buildings', 'flora', 'vehicles', 'characters', 'streets', 'player', 'traffic', ...(peds ? ['peds'] : [])];
const state = (game) => game.cmd('player.state');

await run({ task: 'player.game', page: 'index', world: 'fixture', manifest: MANIFEST, viewport: { width: 960, height: 540 } }, async ({ page, frame, game, shot }) => {
  await page.click('#card-menu li:first-child button');
  await page.waitForSelector('#card', { state: 'hidden' });
  await game.step(30);
  let s = await state(game);
  assert.equal(s.state, 'foot');
  assert.equal(await game.eval(() => window.__game.ctx.input.offered('map')), false);

  // Drag mode: right button held, the view turns; the arrows turn it too.
  await game.eval(() => window.__game.ctx.input.releaseLock());
  await page.keyboard.down('ArrowRight'); await game.step(20); await page.keyboard.up('ArrowRight');
  assert.ok(Math.abs((await state(game)).yaw - s.yaw) > 0.4);

  // A driver is pulled out and becomes one of the town.
  await game.eval(() => { const { ctx } = window.__game; const v = ctx.systems.vehicles.spawn('sedan_a', { x: 440, z: -262, heading: Math.PI, color: 0x8E2F2A }); v.driver = 'dummy'; v.owner = 'test'; window.v = v; window.__game.cmd['player.place'](442, -262, 0); });
  await game.step(5);
  await page.keyboard.press('KeyF');
  for (let i = 0; i < 60 && (await state(game)).state !== 'vehicle'; i++) await game.step(4);
  assert.equal((await state(game)).state, 'vehicle');
  await game.step(140);
  if (peds) assert.ok(await game.eval(() => window.__game.ctx.systems.peds.list.some((p) => p.scripted || p.h !== undefined)), 'handed to the pedestrians');
  await game.render(); await shot('5-game');

  // The page of the pause menu.
  await page.keyboard.press('KeyP'); await game.step(2);
  const menu = await page.$$eval('#shell button', (list) => list.map((b) => b.textContent));
  assert.ok(menu.some((t) => /Playing/.test(t)), menu.join(' | '));
  await page.getByRole('button', { name: 'Playing' }).click(); await game.step(1);
  assert.match(await page.textContent('#shell'), /Camera in a vehicle/);
  await page.keyboard.press('Escape'); await game.step(1);
  await game.eval(() => { window.__game.ctx.systems.player.view({ vehicle: 'close', foot: 'wide' }); window.__game.ctx.game.autosave(); });
  const before = await state(game);

  await page.reload({ waitUntil: 'load' });
  await frame.waitForFunction(() => window.__game && window.__game.ctx.game.phase === 'title');
  await page.click('#card-menu li:first-child button');
  await game.step(40);
  s = await state(game);
  assert.deepEqual([s.state, s.vehicle?.type, s.views.vehicle, s.views.foot], ['vehicle', 'sedan_a', 'close', 'wide']);
  assert.ok(Math.hypot(s.x - before.x, s.z - before.z) < 2, JSON.stringify([before, s]));
  assert.equal(await game.eval(() => window.__game.ctx.systems.player.vehicle.color), 0x8E2F2A);
});
console.log('player.game: done, peds:', peds);
