/**
 * Sound in the game itself, `index.html` on a phone: silent until the first tap, heard after Play; the sounds of the first minute are there when the title is; he
 * begins on foot and hears his steps; at the wheel the engine follows the pedal, the horn sounds, pause is
 * silent, the settings work and stay in the page; and three hosts that refuse sound, where the game must play on. Three boots; frames are driven, never waited for.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';

const SYSTEMS = ['physics', 'freedrive', 'environment', 'terrain', 'ocean', 'vehicles', 'characters', 'player', 'audio'];
/** Frames until the clock of the sound has moved on by `s` seconds; the loudest and the mean level on the way. */
const hear = (game, s) => game.eval(async (seconds) => {
  const { audio } = __game.ctx.systems; const from = audio.now(); let peak = 0; let sum = 0; let n = 0;
  for (let i = 0; i < 4000 && audio.now() < from + seconds; i++) { __game.step(1); await new Promise((r) => setTimeout(r, 8)); const l = __game.cmd['audio.level'](); if (l) { peak = Math.max(peak, l.peak); sum += l.rms ** 2; n++; } }
  return { peak, rms: Math.sqrt(sum / Math.max(n, 1)) };
}, s);

/** Two frames ask for the sounds of this place, then they are made at once (`test=1` runs no jobs by itself). */
const make = async (game) => { for (let i = 0; i < 2; i++) { await game.step(20); await game.eval(() => { __game.ctx.scheduler.flush(); }); } };

await runPhone(PHONES.pro.tall, { task: 'audio.game', page: 'index', manifest: SYSTEMS, quality: 'high', init: () => {
  Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' }, configurable: true });
} }, async ({ game, touch, page, shot }) => {
  let s = await game.cmd('audio.stats'); assert.equal(s.state, 'waiting', 'no context before a gesture'); assert.deepEqual(s.unknown, []);
  assert.ok(s.engines.some((k) => k.startsWith('engine.four.')), 'the engine of his car is made when the title is there: ' + s.engines);
  await touch.tap('#card-menu li:first-child button');
  await page.waitForFunction(() => window.__game.ctx.systems.audio.running); assert.equal(await game.eval(() => navigator.audioSession.type), 'playback');
  await game.settle(); await make(game); s = await game.cmd('audio.stats'); assert.ok(s.limit === 40);
  // On foot first: steps, and no engine.
  assert.equal(await game.cmd('audio.own'), null, 'he begins on foot'); await game.eval(() => { window.__walk = true; __game.ctx.input.addProvider({ poll(i) { if (window.__walk) i.addAxis('moveY', 1); } }); }); await hear(game, 2.5); await game.eval(() => { window.__walk = false; });
  const steps = Object.entries(await game.cmd('audio.tally')).filter(([k]) => k.startsWith('step.')).reduce((a, [, n]) => a + n, 0); console.log('steps', steps); assert.ok(steps >= 3, `${steps} steps`);
  await game.cmd('freedrive.reset'); await game.step(30); await make(game); await hear(game, 2);
  const idle = await hear(game, 2.5); console.log('idle', idle); assert.ok(idle.rms > 0.004 && idle.peak < 0.98);
  let own = await game.cmd('audio.own'); assert.equal(own.type, 'hatch_a'); assert.ok(own.ready && own.start <= 0, 'the engine runs');
  const gas = await touch.down('[data-touch=throttle]'); const pull = await hear(game, 3); await gas.up(); own = await game.cmd('audio.own'); console.log('pulling away', pull, own.rpm); assert.ok(own.rpm > 1400); assert.ok(pull.rms > 1.5 * idle.rms, 'louder under load');
  const horn = await touch.down('[data-touch=horn]'); await hear(game, 0.4); assert.ok((await game.cmd('audio.voices')).some((v) => v.name === 'horn.car')); await horn.up(); await hear(game, 0.5); assert.ok(!(await game.cmd('audio.voices')).some((v) => v.name === 'horn.car' && !v.dying));

  await touch.tap('[data-touch=pause]'); await hear(game, 0.9); const paused = await hear(game, 0.6); console.log('paused', paused); assert.ok(paused.rms < 0.002, 'a paused game is silent: ' + paused.rms);
  await page.evaluate(() => [...document.querySelectorAll('#app button')].find((b) => b.textContent.trim() === 'Sound').click()); await game.step(2); await game.render(); await shot('settings-phone');
  assert.ok(await page.evaluate(() => ['Volume', 'Effects', 'Music'].every((t) => document.getElementById('app').innerText.includes(t)))); const clicks = (await game.cmd('audio.tally'))['ui.confirm']; console.log('clicks', clicks); assert.ok(clicks >= 1, 'the buttons of the menu click');
  await game.eval(() => { __game.ctx.systems.audio.play('ui.passed'); }); assert.ok((await hear(game, 0.5)).peak > 0.01, 'the menu is heard while the game is paused');
  const g = await game.eval(() => { const { config, systems } = __game.ctx; config.set('audio.master', 0); return systems.audio.bus('master') instanceof GainNode; }); assert.ok(g); await hear(game, 0.8);
  await game.eval(() => { __game.ctx.systems.audio.play('ui.passed'); }); assert.ok((await hear(game, 0.5)).peak < 0.002, 'volume 0 is silence'); await game.eval(() => { __game.ctx.config.set('audio.master', 0.9); });

  // The interface of the other systems.
  const api = await game.eval(async () => {
    const { audio } = __game.ctx.systems; const out = {}; out.none = audio.play('no.such.sound'); out.unknown = audio.stats().unknown.length; const h = audio.loop('alarm', { position: { x: 1, y: 2, z: 3 } }); h.set({ gain: 0.5 }); out.alive = h.alive; h.stop(); out.stopped = h.alive;
    audio.duck(0.6, 1); audio.setListenerInterior(1); audio.setListenerInterior(null); audio.attachVehicle(null); try { audio.bus('nothing'); } catch (e) { out.error = e.name; } out.music = audio.bus('music').numberOfInputs; out.context = audio.context.state;
    await audio.context.suspend(); out.suspended = audio.play('ui.move'); audio.start(); await audio.context.resume(); return out;
  });
  assert.deepEqual(api, { none: null, unknown: 1, alive: true, stopped: false, error: 'RangeError', music: 1, context: 'running', suspended: null });
  assert.equal((await game.errors()).length, 0);
});

// A tier change across Low builds all systems anew: the same context goes on, without another tap. And no context at all: the game plays on.
await run({ task: 'audio.game', page: 'index', manifest: SYSTEMS, quality: 'low' }, async ({ game, page }) => {
  await page.click('#card-menu li:first-child button'); await page.waitForFunction(() => window.__game.ctx.systems.audio.running); await game.settle(); await make(game); await game.eval(() => { window.before = __game.ctx.systems.audio.context; }); await hear(game, 0.5);
  await game.setQuality('high'); await make(game); assert.ok(await game.eval(() => __game.ctx.systems.audio.context === window.before && __game.ctx.systems.audio.running)); const s = await hear(game, 1.5); assert.ok(s.rms > 0.003); assert.equal((await game.cmd('audio.stats')).limit, 40);
});
for (const [what, init] of [['missing', () => { delete window.AudioContext; }], ['refused', () => { window.AudioContext = class { constructor() { throw new Error('refused'); } }; }]]) {
  await run({ task: 'audio.game', page: 'index', manifest: SYSTEMS, init }, async ({ game, page }) => {
    await page.click('#card-menu li:first-child button'); await game.settle(); await game.step(30); const s = await game.eval(() => { const { audio } = __game.ctx.systems; audio.play('ui.move'); audio.loop('alarm').stop(); audio.duck(1, 1); return { state: audio.stats().state, bus: audio.bus('music'), context: audio.context }; });
    assert.deepEqual(s, { state: what === 'missing' ? 'none' : 'refused', bus: null, context: null }); assert.equal(await game.eval(() => __game.ctx.time.paused), false);
  });
}
console.log('audio.game: ok');
