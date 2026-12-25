/**
 * By thumb, upright and on its side: walk with the stick, look by dragging, get in with the one button, drive, get out;
 * sizes of the targets; pointer lock is never needed.
 */
import assert from 'node:assert/strict';
import { PHONES, runPhone } from './lib/phone.mjs';

const SYS = 'physics,environment,terrain,buildings,flora,vehicles,characters,streets,player';
const state = (game) => game.cmd('player.state');

for (const [name, phone] of [['tall', PHONES.iphone.tall], ['wide', PHONES.iphone.wide]]) {
  await runPhone(phone, { task: 'player.phone', sys: SYS, at: '-160,215,0', quality: 'low', time: 17 }, async ({ page, game, touch, shot }) => {
    await game.eval(() => { const { ctx } = window.__game; const v = ctx.systems.vehicles.spawn('hatch_a', { x: -158, z: 206, heading: 0, color: 0xC23A2B }); v.free = true; window.car = v; });
    // The first touch makes it a phone.
    await touch.tap([phone.viewport.width * 0.6, phone.viewport.height * 0.2]);
    await game.step(20);
    const shown = () => page.$$eval('[data-touch]', (list) => list.filter((e) => e.offsetParent !== null && e.dataset.touch).map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.touch, Math.round(r.width), Math.round(r.height)]; }));

    // Drag on the view: look. 60 px = 0.3 rad.
    const yaw = (await state(game)).yaw;
    const look = await touch.down([phone.viewport.width * 0.7, phone.viewport.height * 0.35]);
    await look.by(60, 0, 4); await game.step(2); await look.up(); await game.step(2);
    const turned = (await state(game)).yaw - yaw;
    assert.ok(Math.abs(turned) > 0.15, 'looked by ' + turned);
    await game.cmd('player.look', 0.1, -0.12);

    // Stick up: he walks; to the brim: he sprints.
    const ground = name === 'tall' ? [phone.viewport.width * 0.22, phone.viewport.height * 0.82] : [phone.viewport.width * 0.2, phone.viewport.height * 0.62];
    const stick = await touch.down(ground);
    await stick.by(0, -26, 3); await game.step(50);
    const walks = (await state(game)).speed;
    await stick.by(0, -40, 3); await game.step(35);
    const runs = (await state(game)).speed;
    assert.ok(walks > 0.8 && walks < 2.5 && runs > 5, `walks ${walks}, runs ${runs}`);
    await stick.up(); await game.step(20);
    // Crouch by its button and stand up again; the name says what it will do.
    const crouch = () => game.eval(() => [window.__game.ctx.systems.player.crouching, document.querySelector('[data-touch=crouch]').getAttribute('aria-label')]);
    assert.deepEqual(await crouch(), [false, 'Crouch']); await touch.tap('[data-touch=crouch]'); await game.step(30); assert.deepEqual(await crouch(), [true, 'Stand up']); await game.render(); await shot(`phone-${name}-crouch`);
    await touch.tap('[data-touch=crouch]'); await game.step(20); assert.deepEqual(await crouch(), [false, 'Crouch']);
    let s = await state(game);
    assert.ok(s.prompt, 'the car is offered: ' + JSON.stringify(s));
    await game.render(); await shot(`phone-${name}-foot`);

    // One button in, one button out.
    await touch.tap('[data-touch=enterExit]');
    let ticks = 0;
    while ((s = await state(game)).state !== 'vehicle') { assert.ok((ticks += 4) < 260, JSON.stringify(s)); await game.step(4); }
    const gas = await touch.down('[data-touch=throttle]');
    await game.step(90);
    assert.ok((await state(game)).speed > 4);
    await game.render(); await shot(`phone-${name}-drive`);
    await gas.up();
    const brake = await touch.down('[data-touch=brake]');
    for (let i = 0; i < 40 && (await state(game)).speed > 0.8; i++) await game.step(4);
    await brake.up(); await game.step(10);
    for (const [id, w, h] of await shown()) assert.ok(w >= 48 && h >= 48, `${id}: ${w} × ${h}`);
    await touch.tap('[data-touch=enterExit]');
    await game.step(70);
    assert.equal((await state(game)).state, 'foot');
    assert.equal(await game.eval(() => window.__game.ctx.input.pointerLocked), false);
    const n = await game.stats();
    console.log(name, 'calls', n.calls.main + n.calls.shadow + n.calls.post, 'triangles', n.triangles.main, 'gpuMB', Math.round(n.gpuMB), 'ms', JSON.stringify(n.ms?.player ?? n.ms));
  });
}
