import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../../src/core/input/index.js';
import { KeyboardMouse } from '../../src/core/input/keyboard.js';
import { Gamepads, radialDeadZone, trigger } from '../../src/core/input/gamepad.js';
import { stickVector } from '../../src/core/input/touch.js';
import { BUTTONS, KEYS, PAD, AXES } from '../../src/core/input/bindings.js';
import { createGlyphs } from '../../src/core/input/glyphs.js';
import { EventBus } from '../../src/core/events.js';

const DT = 1 / 60;
const settings = () => ({ sensitivity: 1, invertY: false });

function rig() {
  const events = new EventBus();
  const seen = [];
  for (const t of ['input:context', 'input:lock', 'input:device']) events.on(t, (e) => seen.push([t, e]));
  return { events, seen, input: new Input({ events }) };
}

function keyboard() {
  const r = rig();
  const canvas = new EventTarget();
  const target = new EventTarget();
  const doc = new EventTarget();
  doc.pointerLockElement = null;
  doc.exitPointerLock = () => { doc.pointerLockElement = null; doc.dispatchEvent(new Event('pointerlockchange')); };
  canvas.requestPointerLock = () => Promise.reject(new Error('refused'));
  const kbm = new KeyboardMouse({ input: r.input, canvas, target, doc, events: r.events, settings });
  r.input.pointer = kbm;
  r.input.addProvider(kbm);
  const fire = (el, type, props) => {
    const e = Object.assign(new Event(type, { cancelable: true }), props);
    el.dispatchEvent(e);
    return e;
  };
  return { ...r, kbm, canvas, target, doc, fire, key: (type, code, more) => fire(target, 'key' + type, { code, ...more }) };
}

test('every binding names a known action', () => {
  const known = new Set([...BUTTONS, ...AXES.flatMap((a) => [a + '+', a + '-']), 'lookX+', 'lookX-', 'lookY+', 'lookY-']);
  for (const tables of [KEYS, PAD]) {
    for (const [context, table] of Object.entries(tables)) {
      for (const action of Object.keys(table)) assert.ok(known.has(action), `${context}.${action}`);
    }
  }
});

test('edges live for one frame; a tap between two polls is not lost', () => {
  const { input } = rig();
  input.press('Space');
  input.release('Space');
  input.poll(DT);
  assert.ok(input.down('jump') && input.pressed('jump') && !input.released('jump'));
  input.poll(DT);
  assert.ok(!input.down('jump') && !input.pressed('jump') && input.released('jump'));
  input.poll(DT);
  assert.ok(!input.released('jump'));
  input.press('KeyC');
  input.poll(DT);
  input.release('KeyC');
  input.press('KeyC');
  input.poll(DT);
  assert.ok(input.pressed('crouch'), 'a quick second press counts');
});

test('fixed-phase edges reach exactly the next fixed step that runs', () => {
  const { input } = rig();
  const fixed = () => {
    input.beginFixed();
    const p = input.pressed('jump');
    input.endFixed();
    return p;
  };
  input.press('Space');
  input.poll(DT);                                // a frame without a fixed step
  assert.ok(input.pressed('jump'));
  input.poll(DT);                                // held: no new edge
  assert.ok(!input.pressed('jump'));
  assert.deepEqual([fixed(), fixed()], [true, false]);
  assert.ok(input.down('jump'));
});

test('context stack: held inputs read as up until released, edges are cleared', () => {
  const { input, seen } = rig();
  input.press('KeyW');
  input.press('KeyD');
  input.poll(DT);
  assert.ok(input.axis('moveY') > 0.7 && input.axis('moveY') < 0.71, 'diagonal is normalised');
  const popMenu = input.push('menu');
  input.poll(DT);
  assert.ok(!input.down('menuUp'), 'KeyW is still held from before');
  const popDialog = input.push('dialog');
  popMenu();                                       // out of order
  assert.equal(input.context, 'dialog');
  popDialog();
  popDialog();
  assert.equal(input.context, 'foot');
  input.poll(DT);
  assert.equal(input.axis('moveY'), 0);
  input.release('KeyW');
  input.press('KeyW');
  input.poll(DT);
  assert.equal(input.axis('moveY'), 1);
  input.setBase('vehicle');
  input.setBase('vehicle');
  assert.deepEqual(seen.filter((s) => s[0] === 'input:context').map((s) => s[1].context), ['menu', 'dialog', 'foot', 'vehicle']);
  assert.throws(() => input.push('foot'), RangeError);
  assert.throws(() => input.setBase('menu'), RangeError);
  assert.throws(() => input.down('fly'), RangeError);
  assert.throws(() => input.axis('jump'), RangeError);
});

test('keyboard: modifiers, repeat, forms, prevented defaults', () => {
  const k = keyboard();
  assert.equal(k.key('down', 'KeyW', { ctrlKey: true }).defaultPrevented, false);
  k.input.poll(DT);
  assert.equal(k.input.axis('moveY'), 0);
  assert.equal(k.key('down', 'KeyW').defaultPrevented, true);
  assert.equal(k.key('down', 'Tab').defaultPrevented, true);
  assert.equal(k.key('down', 'F5').defaultPrevented, false);
  k.input.poll(DT);
  assert.equal(k.input.axis('moveY'), 1);
  k.input.releaseAll();
  k.key('down', 'KeyW', { repeat: true });
  k.input.poll(DT);
  assert.equal(k.input.axis('moveY'), 0, 'auto-repeat does not press again');
  k.key('down', 'ArrowRight');
  k.input.poll(0.5);
  assert.ok(Math.abs(k.input.look.dx - 1.1) < 1e-9);
  k.input.setBase('vehicle');
  k.key('up', 'ArrowRight');
  k.key('down', 'ArrowRight');
  k.key('down', 'KeyS');
  k.input.poll(DT);
  assert.deepEqual([k.input.axis('steer'), k.input.axis('brake'), k.input.axis('throttle'), k.input.look.dx], [1, 1, 0, 0]);
  k.input.push('menu');
  assert.equal(k.key('down', 'KeyF').defaultPrevented, false);
});

test('mouse: lock, refusal, drag mode, unexpected unlock', async () => {
  const k = keyboard();
  // First click only asks for the pointer.
  k.fire(k.canvas, 'mousedown', { button: 0 });
  k.input.poll(DT);
  assert.ok(!k.input.down('attack'));
  assert.equal(await k.input.requestLock(), false);
  // Refused: LMB attacks, RMB drags and aims, movement alone does nothing.
  k.fire(k.target, 'mousemove', { movementX: 50, movementY: 0 });
  k.input.poll(DT);
  assert.equal(k.input.look.dx, 0);
  k.fire(k.canvas, 'mousedown', { button: 0 });
  k.fire(k.canvas, 'mousedown', { button: 2 });
  k.fire(k.target, 'mousemove', { movementX: 100, movementY: -10 });
  k.input.poll(DT);
  assert.ok(k.input.down('attack') && k.input.down('aim'));
  assert.ok(Math.abs(k.input.look.dx - 0.22) < 1e-9 && Math.abs(k.input.look.dy - 0.022) < 1e-9, 'up is positive');
  k.input.releaseAll();
  await Promise.resolve();
  await new Promise((r) => { setTimeout(r, 0); });
  // Granted.
  k.canvas.requestPointerLock = () => {
    k.doc.pointerLockElement = k.canvas;
    k.doc.dispatchEvent(new Event('pointerlockchange'));
  };
  assert.equal(await k.input.requestLock(), true);
  assert.equal(k.input.pointerLocked, true);
  k.key('down', 'KeyW');
  k.doc.exitPointerLock();                         // the player pressed Escape
  k.input.poll(DT);
  assert.equal(k.input.axis('moveY'), 0, 'losing the lock releases everything');
  await k.input.requestLock();
  k.input.releaseLock();
  assert.deepEqual(k.seen.filter((s) => s[0] === 'input:lock').map((s) => s[1]), [
    { locked: true, expected: true }, { locked: false, expected: false },
    { locked: true, expected: true }, { locked: false, expected: true },
  ]);
  k.canvas.requestPointerLock = () => { throw new Error('not allowed'); };
  assert.equal(await k.input.requestLock(), false);
  k.fire(k.canvas, 'wheel', { deltaY: 1 });
  k.input.poll(DT);
  assert.ok(k.input.pressed('weaponNext'));
});

test('gamepad: dead zones, analog triggers, blocking, menu repeat', () => {
  assert.deepEqual(radialDeadZone(0.1, 0.1), { x: 0, y: 0 });
  assert.ok(Math.abs(radialDeadZone(1, 0).x - 1) < 1e-12);
  assert.ok(Math.abs(radialDeadZone(0.59, 0).x - 0.5) < 1e-9);
  assert.equal(trigger(0.05), 0);
  assert.equal(trigger(1), 1);

  const r = rig();
  const target = new EventTarget();
  const pad = {
    mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })),
  };
  const set = (i, value) => { pad.buttons[i] = { value, pressed: value > 0.5 }; };
  r.input.addProvider(new Gamepads({ read: () => [null, pad], target, settings }));
  pad.axes[0] = 1;
  r.input.poll(DT);
  assert.equal(r.input.axis('moveX'), 0, 'nothing before gamepadconnected');
  target.dispatchEvent(new Event('gamepadconnected'));
  r.input.setBase('vehicle');
  set(7, 0.53);
  pad.axes[2] = 1;
  r.input.poll(DT);
  assert.equal(r.input.device, 'gamepad');
  assert.equal(r.input.axis('steer'), 1);
  assert.ok(Math.abs(r.input.axis('throttle') - 0.5) < 1e-9);
  assert.ok(Math.abs(r.input.look.dx - 2.8 * DT) < 1e-9);
  const pop = r.input.push('menu');
  pop();
  r.input.poll(DT);
  assert.equal(r.input.axis('throttle'), 0, 'trigger held across a context change');
  set(7, 0);
  r.input.poll(DT);
  set(7, 1);
  r.input.poll(DT);
  assert.equal(r.input.axis('throttle'), 1);

  pad.axes[0] = 0;
  r.input.push('menu');
  r.input.poll(DT);
  pad.axes[1] = 1;                                 // stick down
  const at = [];
  for (let i = 0; i < 60; i++) {
    r.input.poll(DT);
    if (r.input.pressed('menuDown')) at.push(i);
  }
  assert.equal(at[0], 0);
  assert.ok(Math.abs(at[1] * DT - 0.35) < 0.02 && Math.abs((at[2] - at[1]) * DT - 0.12) < 0.02, String(at));
  assert.equal(r.input.axis('moveY'), 0);
  pad.connected = false;
  r.input.poll(DT);
  assert.ok(!r.input.down('menuDown'));
});

test('touch stick vector is clamped to the unit circle', () => {
  assert.deepEqual(stickVector(28, 0), { x: 0.5, y: 0 });
  const v = stickVector(300, 400);
  assert.ok(Math.abs(v.x - 0.6) < 1e-9 && Math.abs(v.y - 0.8) < 1e-9);
});

test('glyphs follow device, context and language key', () => {
  const g = createGlyphs((k) => k);
  assert.equal(g('interact', 'kbm', 'foot'), 'E');
  assert.equal(g('handbrake', 'kbm', 'vehicle'), 'core.key.Space');
  assert.equal(g('interact', 'gamepad', 'foot'), 'X');
  assert.equal(g('throttle', 'gamepad', 'vehicle'), 'RT');
  assert.equal(g('horn', 'kbm', 'foot'), 'H');
  assert.equal(g('jump', 'touch', 'foot'), 'core.touch.jump');
  assert.equal(g('sprint', 'touch', 'foot'), 'core.touch.tap');
});

test('at the wheel: fire, weapon out and the next weapon by mouse, key and pad, and none of them is taken by anything else there', () => {
  const k = keyboard(); k.input.setBase('vehicle'); k.kbm.locked = true;
  k.fire(k.canvas, 'mousedown', { button: 0 }); k.fire(k.canvas, 'mousedown', { button: 2 }); k.key('down', 'KeyX'); k.input.poll(DT); assert.ok(k.input.pressed('attack') && k.input.down('aim') && k.input.pressed('weaponNext'));
  k.fire(k.target, 'mouseup', { button: 0 }); k.fire(k.target, 'mouseup', { button: 2 }); k.key('up', 'KeyX'); k.input.poll(DT); assert.ok(!k.input.down('attack') && !k.input.down('aim') && !k.input.down('weaponNext'));
  for (const code of ['Pad1', 'Touch:attack']) { k.input.press(code); k.input.poll(DT); assert.ok(k.input.pressed('attack'), code); k.input.release(code); k.input.poll(DT); } k.input.press('Pad15'); k.input.poll(DT); assert.ok(k.input.pressed('weaponNext')); k.input.release('Pad15');
  for (const table of [KEYS.vehicle, PAD.vehicle]) { const seen = new Map(); for (const [action, codes] of Object.entries(table)) for (const code of codes) { assert.ok(!seen.has(code), `${code}: ${action} and ${seen.get(code)}`); seen.set(code, action); } }
  // Held through the door it counts for nothing until it is pressed anew.
  k.input.setBase('foot'); k.fire(k.canvas, 'mousedown', { button: 0 }); k.input.poll(DT); assert.ok(k.input.down('attack')); k.input.setBase('vehicle'); k.input.poll(DT); assert.ok(!k.input.down('attack'));
});
