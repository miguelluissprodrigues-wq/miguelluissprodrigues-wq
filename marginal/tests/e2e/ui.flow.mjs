/**
 * The way through the game itself (`index.html`): title → play → on foot → at the wheel → pause → every setting takes effect → language → resume → quit → go on;
 * by keyboard alone, and the menus once more by gamepad alone. Parts: `node tests/e2e/ui.flow.mjs [keys|pad|tier]`.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const only = process.argv.slice(2);
const wanted = (part) => !only.length || only.includes(part);
const MANIFEST = ['physics', 'environment', 'terrain', 'vehicles', 'characters', 'player', 'audio', 'ui', 'radio'];
const get = (game, key) => game.eval((k) => window.__game.ctx.config.get(k), key);
const state = (game) => game.cmd('ui.state');
const phase = (game) => game.eval(() => { const { ctx } = window.__game; return [ctx.game.phase, ctx.input.context, ctx.time.paused]; });

if (wanted('keys')) {
  await run({ task: 'ui.flow', page: 'index', manifest: MANIFEST, viewport: { width: 1280, height: 720 } }, async ({ page, frame, game, shot }) => {
    const press = async (...codes) => { for (const c of codes) { await page.keyboard.press(c); await game.step(1); } };
    /** Go to an entry or row by the arrow keys, as somebody without a mouse would. */
    const to = async (id) => {
      for (let i = 0; i < 40; i++) {
        if ((await state(game)).entry === id) return;
        await press('ArrowDown');
      }
      assert.fail('cannot reach ' + id + ' by the keys');
    };
    // The title: core has said "title", the interface draws the menu.
    assert.deepEqual(await page.$$eval('#card-menu button', (l) => l.map((b) => b.textContent)), ['Play', 'Settings', 'Credits', 'Português']);
    assert.equal(await page.locator('#card-menu button.sel').count(), 1, 'the choice is marked');
    await press('ArrowDown', 'ArrowDown', 'Enter');
    assert.equal(await page.isVisible('#card .sheet'), true);
    await press('Escape');
    assert.equal(await page.isVisible('#card .sheet'), false);
    await press('ArrowUp', 'Enter');
    assert.equal((await state(game)).page, 'settings', 'settings over the title');
    await press('Escape');
    assert.equal((await state(game)).open, false);
    await press('ArrowUp', 'Enter');
    await page.waitForSelector('#card', { state: 'hidden' });
    assert.deepEqual(await phase(game), ['play', 'foot', false]);
    await game.step(30);
    await game.settle();
    await game.step(2);
    assert.equal(await page.isVisible('#hud [data-hud=chart]'), true);
    assert.equal(await page.isVisible('#hud [data-hud=cluster]'), false);

    // The player's own prompt, then at the wheel.
    await game.eval(() => {
      const { ctx } = window.__game; const p = ctx.systems.player.position;
      window.car = ctx.systems.vehicles.spawn('hatch_a', { x: p.x + 2.4, z: p.z, heading: 0, color: 0x27456E });
      window.car.free = true;
    });
    await game.step(20);
    assert.match(await page.textContent('#hud [data-hud=prompt].on'), /^F/);
    await press('KeyF');
    await game.step(150);
    assert.equal((await phase(game))[1], 'vehicle');
    assert.equal(await page.isVisible('#hud [data-hud=cluster]'), true);
    await page.keyboard.down('KeyW');
    await game.step(60);
    await page.keyboard.up('KeyW');
    assert.ok(Number(await page.textContent('#hud .cluster .speed')) > 5);
    await press('KeyR');
    assert.match(await page.textContent('#hud [data-hud=station].on'), /\w/, 'the radio names its station');
    assert.equal(await page.isVisible('#radio .plate'), false, 'one plate, ours');
    await game.eval(() => window.__game.ctx.events.emit('radio:track', { station: 'x', name: 'Contramaré FM', artist: 'A', title: 'B', length: 1 }));
    await game.step(1);
    assert.match(await page.textContent('#hud [data-hud=station].on'), /Contramaré FM.*A — B/);
    await game.eval(() => window.__game.ctx.events.emit('ui:notify', { text: 'Hello', kind: 'info' }));
    await game.eval(() => window.__game.ctx.events.emit('heat:change', { level: 2, prev: 0 }));
    await game.step(2);
    assert.equal(await page.locator('#hud .note').count(), 1);
    assert.equal(await page.locator('#hud .pip:visible').count(), 2);
    await game.eval(() => window.__game.ctx.events.emit('heat:change', { level: 0, prev: 2 }));

    // Pause: the world stands, the context is the menu's.
    await press('KeyP');
    assert.deepEqual(await phase(game), ['play', 'menu', true]);
    assert.equal(await game.eval(() => window.__game.ctx.game.isPausedFor('menu')), true);
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('hud')).visibility), 'hidden');
    await game.step(5); await game.render(); await page.waitForTimeout(300); await shot('pause-en');
    const entries = await page.$$eval('#menu .entries button', (l) => l.map((b) => b.dataset.id));
    assert.deepEqual(entries, ['resume', 'map', 'music', 'player', 'settings', 'controls', 'credits', 'quit']);
    for (const id of entries) await to(id);
    // No dead end: into every page and back.
    for (const id of ['map', 'music', 'player', 'settings', 'controls', 'credits', 'quit']) {
      await to(id);
      await press('Enter');
      assert.ok((await state(game)).page, id);
      if (id === 'map') { await game.settle(); await page.waitForSelector('#menu [data-id=chart][data-ready]', { state: 'attached' }); }
      if (id === 'music') {
        await press('ArrowDown', 'Enter');
        assert.equal(await game.eval(() => { const { radio } = window.__game.ctx.systems; return radio.station === radio.stations()[1].id || radio.station !== 'off'; }), true);
      }
      if (['map', 'music'].includes(id)) { await page.waitForTimeout(200); await shot(`page-${id}`); }
      await press('Escape');
      assert.equal((await state(game)).page, null, id + ' leads back');
      assert.equal((await state(game)).entry, id, 'to where one was');
    }

    // The settings, one after another, by the arrows.
    await to('settings'); await press('Enter');
    await to('map'); await press('ArrowRight');
    assert.equal(await get(game, 'ui.mapUp'), 'heading');
    await to('language'); await press('ArrowRight');
    assert.equal(await game.eval(() => window.__game.ctx.i18n.lang), 'pt');
    assert.equal(await page.textContent('#menu .bar'), 'Definições');
    assert.match(await page.textContent('#menu .rows'), /Rumo em cima/);
    await shot('settings-pt');
    await to('sound'); await press('Enter');
    await to('master'); await press('ArrowLeft');
    assert.equal(await get(game, 'audio.master'), 0.8);
    await press('Escape');
    await to('picture'); await press('Enter');
    await to('saver'); await press('ArrowRight');
    assert.equal(await get(game, 'frame.cap30'), true);
    await press('ArrowLeft');
    assert.equal(await get(game, 'frame.cap30'), false);
    if (await page.locator('#menu [data-id=advanced]').count()) {          // a page of core, taken over as it is
      await to('advanced'); await press('Enter');
      assert.equal((await state(game)).page, 'advanced');
      assert.ok(await page.locator('#menu .row').count() >= 1);
      await press('Escape');
      assert.deepEqual([(await state(game)).page, (await state(game)).entry], ['picture', 'advanced']);
    }
    await press('Escape');
    await to('controls'); await press('Enter');
    await to('look'); await press('ArrowRight', 'ArrowRight');
    assert.ok(Math.abs(await get(game, 'core.sensitivity') - 1.2) < 1e-9);
    await to('invert'); await press('ArrowRight');
    assert.equal(await get(game, 'core.invertY'), true);
    await to('keys'); await press('Enter');
    assert.match(await page.textContent('#menu .rows'), /Travão de mão\s*Espaço/);
    await press('ArrowRight');
    assert.match(await page.textContent('#menu .rows'), /Travão de mão\s*A/, 'the keys of a gamepad');
    await shot('keys-pt');
    const top = await page.$eval('#menu .scroll', (e) => e.scrollTop);
    await press('ArrowDown', 'ArrowDown');
    assert.ok(await page.$eval('#menu .scroll', (e) => e.scrollTop) > top, 'the list scrolls by the keys');
    await press('Escape', 'Escape', 'Escape');
    await to('player'); await press('Enter');
    await to('lamps'); await press('ArrowRight', 'Escape');
    await press('KeyP');
    assert.deepEqual(await phase(game), ['play', 'vehicle', false]);
    await game.step(5);
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('hud')).visibility), 'visible');
    assert.notEqual(await page.$eval('#hud .needle', (e) => e.style.transform), 'translate(10.80em,0.40em)', 'heading up: the north mark has moved');
    assert.equal(await game.eval(() => window.__game.ctx.game.cameraOwner), 'player', 'the camera is the player\'s again');
    // The map key, both ways.
    await press('KeyM');
    assert.equal((await state(game)).page, 'map');
    await press('KeyM');
    assert.deepEqual(await phase(game), ['play', 'vehicle', false]);

    // Quit to the title and go on from there; then a new game.
    const at = await game.eval(() => ({ ...window.__game.ctx.systems.player.position }));
    await press('KeyP'); await to('quit'); await press('Enter'); await to('yes'); await press('Enter');
    assert.deepEqual(await phase(game), ['title', 'menu', true]);
    assert.equal(await page.isVisible('#card'), true);
    assert.deepEqual(await page.$$eval('#card-menu button', (l) => l.map((b) => b.dataset.id)), ['continue', 'newGame', 'settings', 'credits', 'language']);
    await page.waitForTimeout(700);
    await shot('title-again');
    await press('Enter');
    await page.waitForSelector('#card', { state: 'hidden' });
    assert.deepEqual(await phase(game), ['play', 'vehicle', false]);
    const now = await game.eval(() => ({ ...window.__game.ctx.systems.player.position }));
    assert.ok(Math.hypot(now.x - at.x, now.z - at.z) < 3, 'he is where he was');
    await game.step(10);

    // Interrupted: a click goes on.
    await game.eval(() => window.__game.ctx.game.interrupt('hidden'));
    assert.equal(await page.textContent('#menu .resume.on'), 'Clica para continuar');
    await page.click('#menu .resume');
    assert.deepEqual(await phase(game), ['play', 'vehicle', false]);
    assert.deepEqual(await game.eval(() => window.__game.ctx.i18n.missing()), []);

    await press('KeyP'); await to('quit'); await press('Enter'); await to('yes'); await press('Enter');
    await press('ArrowDown', 'Enter', 'ArrowDown');
    await Promise.all([page.waitForEvent('load'), page.keyboard.press('Enter')]);
    await frame.waitForFunction(() => window.__game && window.__game.ctx.game.phase === 'title');
    assert.equal(await page.locator('#card-menu button').count(), 4, 'no save: Play and no "new game"');
    assert.match(await page.textContent('#card-status'), /Novo jogo pronto|New game ready/);
  });
}

if (wanted('pad')) {
  await run({
    task: 'ui.flow', page: 'index', manifest: MANIFEST, viewport: { width: 960, height: 540 },
    init: () => {
      const button = () => ({ pressed: false, value: 0 });
      window.__pad = { id: 'test', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, button) };
      navigator.getGamepads = () => [window.__pad];
    },
  }, async ({ page, game }) => {
    const pad = (b) => game.eval((on) => { window.__pad.buttons.forEach((x, i) => { x.value = on.includes(i) ? 1 : 0; x.pressed = x.value > 0.5; }); }, b);
    const tap = async (...list) => { for (const i of list) { await pad([i]); await game.step(1); await pad([]); await game.step(1); } };
    const [A, B, MENU, UP, DOWN, LEFT, RIGHT] = [0, 1, 9, 12, 13, 14, 15];
    await game.eval(() => { window.dispatchEvent(new Event('gamepadconnected')); });
    await tap(DOWN, UP, A);
    assert.deepEqual(await phase(game), ['play', 'foot', false]);
    await game.step(10);
    await tap(MENU);
    assert.equal((await phase(game))[1], 'menu');
    const to = async (id) => { for (let i = 0; i < 40; i++) { if ((await state(game)).entry === id) return; await tap(DOWN); } assert.fail('cannot reach ' + id); };
    await to('settings'); await tap(A);
    await to('language'); await tap(RIGHT);
    assert.equal(await game.eval(() => window.__game.ctx.i18n.lang), 'pt');
    await tap(LEFT);
    await to('controls'); await tap(A);
    await to('keys'); await tap(A);
    assert.match(await page.textContent('#menu .rows'), /JumpA|Jump, climb\s*A/, 'opens with the device in use');
    await tap(B, B, B, B);
    assert.deepEqual(await phase(game), ['play', 'foot', false]);
    // A failed mission asks: B leaves, A tries again.
    await game.cmd('ui.postal', true); await game.step(2);
    await tap(B);
    await game.cmd('ui.postal', true); await game.step(2);
    await tap(A);
    await game.cmd('ui.slip', 'arrest'); await game.step(40);
    await tap(A); await game.step(60);
    assert.deepEqual(await game.cmd('ui.answers'), ['leave', 'retry', 'arrest']);
  });
}

if (wanted('tier')) {
  await run({ task: 'ui.flow', page: 'index', manifest: MANIFEST, viewport: { width: 1280, height: 720 } }, async ({ page, frame, game }) => {
    await page.click('#card-menu button >> nth=0');
    await game.step(10);
    // A change across Low builds every system again under the open page.
    await game.eval(() => window.__game.ctx.systems.ui.openPause('picture'));
    await game.step(2);
    await page.click('#menu [data-value=medium]');
    assert.equal(await page.isVisible('#menu .busy.on'), true);
    // Core drives the rebuild by itself, in test mode, too.
    await frame.waitForFunction(() => { const { ctx } = window.__game; return ctx.config.quality === 'medium' && !ctx.game.isPausedFor('loading') && Boolean(ctx.systems.radio); });
    await game.step(3);
    const s = await state(game);
    assert.deepEqual([s.open, s.page, await game.eval(() => window.__game.ctx.config.quality)], [true, 'picture', 'medium']);
    assert.equal(await page.isVisible('#menu .busy.on'), false);
    assert.equal(await page.getAttribute('#menu [data-value=medium]', 'aria-pressed'), 'true');
    assert.equal(await page.locator('#hud').count(), 1);
    assert.equal(await page.locator('#menu').count(), 1);
    await page.keyboard.press('Escape');
    await game.step(5);
    assert.deepEqual(await phase(game), ['play', 'foot', false]);
    assert.equal(await page.isVisible('#hud [data-hud=chart]'), true);
    assert.equal(await page.locator('style[data-ui]').count(), 1);
  });
}
console.log('ui.flow: done');
