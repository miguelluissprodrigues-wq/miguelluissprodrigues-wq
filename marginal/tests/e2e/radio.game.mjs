/**
 * The radio in the game, `index.html` on the reference phone upright and on its side, and on a computer: on in the vehicle, off in a pause and after
 * getting out, the buttons beside the plate, the keys, the menu page that lets one listen, the station in the save, a change of tier; what it costs.
 */
import assert from 'node:assert/strict';
import { run } from './lib/browser.mjs';
import { PHONES, runPhone } from './lib/phone.mjs';

const SYSTEMS = ['physics', 'freedrive', 'environment', 'terrain', 'ocean', 'vehicles', 'characters', 'player', 'audio', 'radio'];
/** He begins on foot: a car is put under him. */
const seat = async (game) => { await game.cmd('freedrive.vehicle', 'hatch_a'); assert.ok(await game.eval(() => __game.ctx.systems.player.vehicle), 'he sits in it'); };
/** Frames at the pace of the sound for `s` seconds of it, with their jobs; the level of the music and of everything. */
const hear = (game, s) => game.eval(async (seconds) => {
  const { audio } = __game.ctx.systems; const c = audio.context; if (!window.ear || window.ear.context !== c) { window.ear = c.createAnalyser(); window.ear.fftSize = 2048; audio.bus('music').connect(window.ear); }
  const from = audio.now(); const b = new Float32Array(2048); let peak = 0; let sum = 0; let n = 0; let most = 0; while (audio.now() < from + seconds) { __game.step(1); __game.ctx.scheduler.flush(); await new Promise((r) => setTimeout(r, 8)); window.ear.getFloatTimeDomainData(b); for (const v of b) { peak = Math.max(peak, Math.abs(v)); sum += v * v; n++; } most = Math.max(most, __game.cmd['radio.stats']().voices); }
  return { peak, rms: Math.sqrt(sum / Math.max(n, 1)), voices: most };
}, s);
/**
 * Frames at the pace of the game, with 4 ms for the jobs of each and nothing done at once: how long until a station plays, and its first note sounds.
 * @returns {{ frames: number, seconds: number, longest: number }} `begun`: the frame in which the piece began; `longest`: ms of the longest slice of a job of the radio; `mine`, `others`: ms of its jobs and of all others
 */
const wait = (game, station) => game.eval(async (id) => {
  const { audio, radio } = __game.ctx.systems; const { scheduler } = __game.ctx; const music = audio.bus('music'); const ear = audio.context.createAnalyser(); ear.fftSize = 2048; music.connect(ear); const b = new Float32Array(2048); let longest = 0; let mine = 0; let others = 0; let begun = 0; const slice = scheduler._slice; scheduler._slice = function (job) { const t = performance.now(); slice.call(this, job); const ms = performance.now() - t; if (job.label.startsWith('radio.')) { longest = Math.max(longest, ms); mine += ms; } else others += ms; };
  if (id) radio.tune(id); const from = performance.now(); let frames = 0; let heard = false; scheduler.manual = false;
  // The static of the dial is over before any deck may be heard: the piece must have begun, too.
  while (!heard && frames < 1200) { const t = performance.now(); __game.step(1); scheduler.run(4); frames++; await new Promise((r) => setTimeout(r, Math.max(0, 1000 / 60 - (performance.now() - t)))); if (radio.current()) { begun ||= frames; ear.getFloatTimeDomainData(b); heard = b.some((v) => Math.abs(v) > 0.01); } }
  scheduler.manual = true; scheduler._slice = slice; music.disconnect(ear); return { station: radio.station, frames, seconds: (performance.now() - from) / 1000, begun, longest, mine, others, rate: audio.context.sampleRate };
}, station);
const current = (game) => game.cmd('radio.current');
const listen = (game) => game.eval(() => { window.told = []; for (const type of ['radio:station', 'radio:track']) __game.ctx.events.on(type, (p) => window.told.push([type, p])); });

await runPhone(PHONES.pro.tall, { task: 'radio.game', page: 'index', manifest: SYSTEMS, quality: 'high' }, async ({ game, touch, page, shot, rotate }) => {
  await listen(game); assert.equal(await current(game), null);
  // As while the title stands there: what was asked for while loading gets made.
  await game.settle(); assert.ok((await game.cmd('radio.stats')).samples > 20, 'nothing made ahead'); await touch.tap('#card-menu li:first-child button'); await page.waitForFunction(() => window.__game.ctx.systems.audio.running); await seat(game);
  // How long one waits for music, with the budget of a frame. The first station was made while the game loaded.
  const first0 = await wait(game); console.log('the first music after', first0); assert.ok(first0.frames < 90, JSON.stringify(first0));
  // The plate comes by itself with the piece.
  await page.waitForSelector('#radio .plate', { state: 'visible', timeout: 5000 }); const track = await game.eval(() => window.told.at(-1)); assert.equal(track[0], 'radio:track'); assert.equal(await page.textContent('#radio .plate b'), track[1].name); assert.equal(await page.textContent('#radio .plate span'), `${track[1].artist} — ${track[1].title}`); await game.render(); assert.ok(await page.isVisible('#radio .plate')); await shot('plate-tall');
  await game.settle(); await hear(game, 0.5);
  let c = await current(game); assert.ok(c && c.station === 'marginal98' && c.at > 2 && c.at < 16, JSON.stringify(c)); const first = await hear(game, 3); console.log('in the car', c, first); assert.ok(first.rms > 0.03 && first.peak < 0.75, JSON.stringify(first)); assert.ok(first.voices > 3 && first.voices <= 28);
  const told = await game.eval(() => window.told); assert.equal(told.at(-1)[0], 'radio:track'); assert.equal(told.at(-1)[1].title, c.title);
  // By thumb: the note opens the plate, the arrow goes on.
  await game.step(330); assert.ok(await page.isVisible('#radio .note')); assert.ok(!(await page.isVisible('#radio .plate'))); await touch.tap('#radio .note'); await hear(game, 0.2); assert.ok(await page.isVisible('#radio .next'));
  const boxes = await page.$$eval('#radio button, #touch button', (l) => l.filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return { who: e.className || e.dataset.touch, x: r.x, y: r.y, w: r.width, h: r.height, mine: Boolean(e.closest('#radio')) }; })); const apart = () => { for (const a of boxes.filter((b) => b.mine)) { assert.ok(a.w >= 48 && a.h >= 48, a.who); for (const b of boxes) if (a !== b) assert.ok(a.x >= b.x + b.w + 7.9 || b.x >= a.x + a.w + 7.9 || a.y >= b.y + b.h + 7.9 || b.y >= a.y + a.h + 7.9, `${a.who} and ${b.who}`); } }; apart();
  await touch.tap('#radio .next'); await hear(game, 1.5); c = await current(game); assert.equal(c.station, 'fadoeletrico'); await game.render(); await shot('plate-tall-buttons'); await touch.tap('#radio .prev'); await touch.tap('#radio .prev'); await hear(game, 0.6); assert.equal(await game.eval(() => __game.ctx.systems.radio.station), 'off'); assert.equal(await current(game), null); await game.render(); await shot('plate-off'); await hear(game, 0.5); assert.ok((await hear(game, 0.5)).rms < 1e-4, 'off is silent');
  /** The plate closes by itself, by the clock of the frames: open it again when it has. */
  const onwards = async () => { if (!(await page.isVisible('#radio .next'))) { await touch.tap('#radio .note'); await game.step(2); } await touch.tap('#radio .next'); await game.step(2); };
  await rotate(PHONES.pro.wide); await onwards(); await hear(game, 1.5); await onwards(); await onwards(); await hear(game, 2); c = await current(game); assert.equal(c.station, 'baialounge'); boxes.length = 0; boxes.push(...await page.$$eval('#radio button, #touch button', (l) => l.filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return { who: e.className || e.dataset.touch, x: r.x, y: r.y, w: r.width, h: r.height, mine: Boolean(e.closest('#radio')) }; }))); apart(); await game.render(); await shot('plate-wide');
  // A pause is silent; the page of the menu plays.
  await touch.tap('[data-touch=pause]'); await hear(game, 1); assert.ok((await hear(game, 0.5)).rms < 1e-3, 'silent in a pause'); const open = (text) => page.evaluate((t) => [...document.querySelectorAll('#app button')].find((b) => b.offsetParent && b.textContent.trim().startsWith(t)).click(), text);
  await open('Radio'); await game.step(2); await open('Station'); await game.step(2); await open('Clássica'); await hear(game, 2); c = await current(game); assert.equal(c.station, 'classicadacosta'); assert.ok((await hear(game, 2)).rms > 0.005, 'heard in the menu'); await game.render(); await shot('menu-stations');
  // Quality across Low builds the systems anew: the station stays.
  await game.setQuality('low'); await hear(game, 2); const s = await game.cmd('radio.stats'); assert.equal(s.station, 'classicadacosta'); assert.equal(s.tier.voices, 16); assert.deepEqual((await game.eval(() => __game.ctx.game.buildSave().systems.radio)).station, 'classicadacosta'); assert.deepEqual(await game.eval(() => __game.ctx.i18n.missing()), []);
});

await run({ task: 'radio.game', page: 'index', manifest: SYSTEMS, quality: 'high', lang: 'pt', viewport: { width: 1280, height: 720 } }, async ({ game, page, shot }) => {
  await listen(game); await page.click('#card-menu li:first-child button'); await page.waitForFunction(() => window.__game.ctx.systems.audio.running); await seat(game); await game.settle(); await hear(game, 1.5); await page.keyboard.press('KeyR'); await hear(game, 1.5); let c = await current(game); assert.equal(c.station, 'fadoeletrico'); await game.render(); await shot('plate-computer'); await page.keyboard.press('KeyQ'); await hear(game, 1); assert.equal((await current(game)).station, 'marginal98');
  // Stations nobody has listened to yet, nothing made ahead.
  for (const id of ['baialounge', 'linhanoite', 'ondaatlantica', 'classicadacosta']) { const w = await wait(game, id); console.log('wait', w); assert.ok(w.frames < 180, JSON.stringify(w)); }
  // Round the dial fast: one deck at a time, nothing left over.
  await game.eval(() => { for (let i = 0; i < 30; i++) __game.ctx.systems.radio.next(); }); await hear(game, 1.5); for (let i = 0; i < 9; i++) { await game.eval(() => __game.ctx.systems.radio.next()); await hear(game, 0.4); } await game.cmd('radio.tune', 'ondaatlantica'); await hear(game, 2); const low = await game.cmd('radio.stats'); assert.ok(low.nodes < 200, JSON.stringify(low)); assert.ok(low.most < 12, low.most + ' MB');
  // To the end of a piece: ident, next piece, no gap that is long.
  c = await current(game); await game.cmd('radio.seek', c.length - 12); await hear(game, 14); let next = null; for (let i = 0; i < 12 && (!next || next.title === c.title); i++) { await hear(game, 1); next = await current(game); } assert.notEqual(next.title, c.title); assert.ok(next.at < 14, JSON.stringify(next));
  await hear(game, 10); const s = await game.cmd('radio.stats'); console.log(s); assert.ok(s.ms < 0.4, s.ms + ' ms a frame'); assert.equal(s.missing, 0); assert.ok(s.highest <= 28);
  // Out of the vehicle: the town. And in again: the piece has gone on.
  c = await current(game); await game.eval(() => { const { systems } = __game.ctx; window.him = systems.player; Object.defineProperty(systems, 'player', { value: { vehicle: null }, configurable: true, writable: true, enumerable: true }); }); await hear(game, 0.8); assert.equal(await current(game), null); assert.ok((await hear(game, 0.5)).rms < 1e-3); await hear(game, 3); await game.eval(() => { __game.ctx.systems.player = window.him; }); await hear(game, 1); const back = await current(game); assert.equal(back.title, c.title); assert.ok(back.at > c.at + 2 && back.at < c.at + 9, `${c.at} → ${back.at}`);
  // A context that stops and goes on (a call, another app).
  await game.eval(async () => { await __game.ctx.systems.audio.context.suspend(); __game.step(30); await __game.ctx.systems.audio.context.resume(); }); await hear(game, 1); assert.ok((await hear(game, 1)).rms > 0.01);
  const rest = await game.eval(() => { const { radio } = __game.ctx.systems; const nodes = __game.cmd['radio.stats']().nodes; radio.dispose(); return { nodes, after: __game.cmd['radio.stats']().nodes, plate: Boolean(document.getElementById('radio')) }; }); assert.ok(rest.nodes > 20); assert.equal(rest.after, 0); assert.equal(rest.plate, false);
});
console.log('radio.game: ok');
