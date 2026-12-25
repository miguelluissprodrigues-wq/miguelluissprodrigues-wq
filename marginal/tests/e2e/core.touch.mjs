/** The touch provider and the gamepad provider in a real page. */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';

const pointer = (game, type, id, x, y) => game.eval(([t, i, px, py]) => {
  const el = document.elementFromPoint(px, py) || document.body;
  const at = t === 'pointerdown' ? el : document.getElementById('touch');
  at.dispatchEvent(new PointerEvent(t, { pointerId: i, pointerType: 'touch', clientX: px, clientY: py, bubbles: true, cancelable: true }));
}, [type, id, x, y]);

await run({ task: 'core.touch', touch: true, viewport: { width: 844, height: 390 }, at: 'spawn.default' }, async ({ page, game, shot }) => {
  const read = () => game.eval(() => {
    const { input } = window.__game.ctx;
    return {
      device: input.device, x: input.axis('moveX'), y: input.axis('moveY'), sprint: input.down('sprint'), steer: input.axis('steer'),
      gas: input.axis('throttle'), brake: input.axis('brake'), look: [input.look.dx, input.look.dy],
      shown: [...document.querySelectorAll('#touch button:not([hidden])')].map((b) => b.dataset.touch).sort().join(' '),
      visible: getComputedStyle(document.getElementById('touch')).display !== 'none',
    };
  });
  await game.step(1);
  let r = await read();
  assert.equal(r.device, 'touch');
  assert.equal(r.visible, true);
  assert.equal(r.shown, 'attack jump map pause');

  // Stick: half deflection to the right and up, then beyond the rim: sprint.
  await pointer(game, 'pointerdown', 1, 150, 250);
  await pointer(game, 'pointermove', 1, 178, 222);
  await game.step(1);
  r = await read();
  assert.ok(Math.abs(r.x - 0.5) < 0.01 && Math.abs(r.y - 0.5) < 0.01 && !r.sprint, JSON.stringify(r));
  await pointer(game, 'pointermove', 1, 150, 100);
  // A second finger looks around at the same time.
  await pointer(game, 'pointerdown', 2, 500, 200);
  await pointer(game, 'pointermove', 2, 600, 180);
  await game.step(1);
  r = await read();
  assert.ok(r.y === 1 && r.sprint, JSON.stringify(r));
  assert.ok(Math.abs(r.look[0] - 0.5) < 1e-6 && Math.abs(r.look[1] - 0.1) < 1e-6);
  await pointer(game, 'pointerup', 1, 150, 100);
  await pointer(game, 'pointerup', 2, 600, 180);
  await game.step(1);
  r = await read();
  assert.deepEqual([r.x, r.y, r.sprint, ...r.look], [0, 0, false, 0, 0]);

  // Left-handed: jump and attack are on the left, the stick answers to the right half.
  await game.eval(() => window.__game.ctx.config.set('touch.left', true));
  await game.step(1);
  assert.ok((await page.locator('[data-touch=jump]').boundingBox()).x < 422, 'jump is mirrored');
  await pointer(game, 'pointerdown', 1, 694, 250);
  await pointer(game, 'pointermove', 1, 722, 222);
  await game.step(1);
  r = await read();
  assert.ok(Math.abs(r.x - 0.5) < 0.01 && Math.abs(r.y - 0.5) < 0.01, JSON.stringify(r));
  await pointer(game, 'pointerup', 1, 722, 222);
  await pointer(game, 'pointerdown', 1, 330, 180);
  await pointer(game, 'pointermove', 1, 330, 120);
  await game.step(1);
  r = await read();
  assert.ok(r.y === 0 && r.look[1] > 0, 'the other half looks round: ' + JSON.stringify(r));
  await pointer(game, 'pointerup', 1, 330, 120);
  await game.eval(() => window.__game.ctx.config.set('touch.left', false));
  await game.step(1);

  // Crouching: there while it does something; one tap on, the next off; it outlasts the finger and the pause menu, a jump ends it.
  const low = () => game.eval(() => window.__game.ctx.input.down('crouch')); const crouchTo = (on) => game.eval((o) => window.__game.ctx.input.setPrompt('crouch', o !== null, o === null ? null : { label: o ? 'core.touch.stand' : 'core.touch.crouch', icon: o ? 'stand' : undefined, on: o }), on);
  const button = () => page.$eval('[data-touch=crouch]', (b) => [b.getAttribute('aria-label'), b.getAttribute('aria-pressed'), b.classList.contains('set')]);
  await crouchTo(false); await game.step(1); assert.equal((await read()).shown, 'attack crouch jump map pause'); assert.deepEqual(await button(), ['Crouch', 'false', false]);
  await page.tap('[data-touch=crouch]'); await game.step(1); assert.equal(await low(), true); await crouchTo(true); await game.step(30); assert.equal(await low(), true, 'without the finger'); assert.deepEqual(await button(), ['Stand up', 'true', true]); await game.render(); await shot('touch-crouch');
  await game.eval(() => window.__game.ctx.i18n.setLanguage('pt')); await game.step(1); assert.deepEqual((await button())[0], 'Levantar'); await game.eval(() => window.__game.ctx.i18n.setLanguage('en'));
  await page.tap('[data-touch=pause]'); await game.step(2); await page.tap('#shell [data-id=resume]'); await game.step(1); assert.equal(await low(), true, 'also after the menu');
  await page.tap('[data-touch=crouch]'); await game.step(1); assert.equal(await low(), false); await page.tap('[data-touch=crouch]'); await game.step(1); assert.equal(await low(), true); await page.tap('[data-touch=jump]'); await game.step(1); assert.equal(await low(), false, 'a jump ends it');
  await page.tap('[data-touch=crouch]'); await game.step(1); await crouchTo(null); await game.step(1); assert.equal(await low(), false, 'nowhere to crouch'); assert.equal((await read()).shown, 'attack jump map pause');

  // A prompt brings its button; a tap is one press.
  await game.eval(() => window.__game.ctx.input.setPrompt('enterExit', true));
  await game.step(1);
  await page.tap('[data-touch=enterExit]');
  const pressed = await game.eval(() => {
    const { ctx, step } = window.__game;
    const out = [];
    for (let i = 0; i < 3; i++) { step(1); out.push(ctx.input.pressed('enterExit')); }
    return out;
  });
  assert.deepEqual(pressed, [true, false, false]);

  await game.eval(() => window.__game.ctx.input.setBase('vehicle'));
  await game.step(1);
  await game.render();
  await shot('touch-vehicle');
  r = await read();
  assert.equal(r.shown, 'brake cameraNext enterExit handbrake horn map pause steerL steerR throttle');
  const press = async (id, control) => {
    const b = await page.locator(`[data-touch=${control}]`).boundingBox();
    await pointer(game, 'pointerdown', id, b.x + 20, b.y + 20);
  };
  await press(3, 'throttle');
  await press(4, 'steerL');
  await game.step(1);
  r = await read();
  assert.ok(r.gas > 0.3 && r.steer < 0 && r.brake === 0, JSON.stringify(r));
  // The wheel reaches full lock in a quarter of a second, the pedal its stop in 0.8 s.
  await game.step(16);
  assert.equal((await read()).steer, -1);
  await game.step(33);
  r = await read();
  assert.ok(r.gas === 1 && r.steer === -1, JSON.stringify(r));
  await pointer(game, 'pointerup', 4, 0, 0);
  await press(5, 'steerR');
  await game.step(30);
  r = await read();
  assert.ok(r.gas === 1 && r.steer === 1 && r.brake === 0, JSON.stringify(r));
  await pointer(game, 'pointerup', 5, 0, 0);
  await game.step(16);
  assert.equal((await read()).steer, 0, 'and centres by itself');
  // No target smaller than 56 px, none overlapping, all on screen.
  const boxes = await game.eval(() => [...document.querySelectorAll('#touch button:not([hidden])')].map((b) => {
    const q = b.getBoundingClientRect();
    return [b.dataset.touch, q.left, q.top, q.right, q.bottom];
  }));
  for (const [id, l, t, rr, b] of boxes) {
    assert.ok(rr - l >= 56 && b - t >= 56 && l >= 0 && t >= 0 && rr <= 844 && b <= 390, id);
    for (const [other, l2, t2, r2, b2] of boxes) {
      assert.ok(id === other || rr <= l2 || r2 <= l || b <= t2 || b2 <= t, `${id} overlaps ${other}`);
    }
  }
  // Pausing hides the controls and drops what was held.
  await page.tap('[data-touch=pause]');
  await game.step(2);
  r = await read();
  assert.deepEqual([r.visible, r.gas, await game.eval(() => window.__game.ctx.input.context)], [false, 0, 'menu']);
  await page.tap('#shell [data-id=resume]');
  await game.step(1);
  assert.equal(await game.eval(() => window.__game.ctx.time.paused), false);
});

await run({
  task: 'core.touch', at: 'spawn.default',
  init: () => {
    const button = () => ({ value: 0, pressed: false, touched: false });
    window.__pad = { id: 'test', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, button) };
    navigator.getGamepads = () => [window.__pad];
  },
}, async ({ game }) => {
  const got = await game.eval(() => {
    const { ctx, step } = window.__game;
    window.dispatchEvent(new Event('gamepadconnected'));
    const press = (i, on) => { window.__pad.buttons[i] = { value: on ? 1 : 0, pressed: on }; };
    ctx.input.setBase('vehicle');
    window.__pad.axes[0] = -1;
    press(7, true);
    step(1);
    const drive = [ctx.input.device, ctx.input.axis('steer'), ctx.input.axis('throttle')];
    press(7, false);
    window.__pad.axes[0] = 0;
    press(9, true);
    step(1);
    press(9, false);
    step(1);
    const paused = [ctx.time.paused, ctx.input.context];
    press(0, true);
    step(1);
    press(0, false);
    step(1);
    return [drive, paused, [ctx.time.paused, ctx.input.context]];
  });
  assert.deepEqual(got, [['gamepad', -1, 1], [true, 'menu'], [false, 'vehicle']]);
});
