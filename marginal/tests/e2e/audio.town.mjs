/**
 * On foot in the real Cascais with the real player, traffic and people: the place is heard where the game begins; steps, landings, water; doors and the starter,
 * only where an engine was off; the alarm for as long as its lamps flash; the bells of an hour that came, not of one that was set; siren and thunder.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../tools/serve.mjs';
import { run } from './lib/browser.mjs';

if (!existsSync(join(ROOT, 'data/manifest.json'))) { console.log('audio.town: SKIPPED, no data'); process.exit(0); }
/** Frames at the pace of the sound: the clock of the context runs by itself, and what is stepped faster piles up in the voices. */
const pace = (game, frames) => game.eval(async (n) => { const { audio } = __game.ctx.systems; const from = audio.now(); for (let i = 1; i <= n; i++) { __game.step(1); while (audio.now() - from < i / 60) await new Promise((r) => setTimeout(r, 4)); if (i % 60 === 0 || i === n) __game.ctx.scheduler.flush(); } }, frames);
const sys = ['physics', 'environment', 'terrain', 'ocean', 'vehicles', 'characters', 'streets', 'player', 'traffic', 'peds', 'audio'];
await run({ task: 'audio.town', sys, world: 'data', at: 'spawn.default', time: 15, quality: 'low' }, async ({ game, page }) => {
  await page.mouse.click(300, 200); await page.waitForFunction(() => window.__game.ctx.systems.audio.running); await game.settle(); await game.eval(() => { window.told = []; for (const t of ['player:land', 'player:alarm', 'player:enterVehicle']) __game.ctx.events.on(t, (e) => window.told.push([t, e.water, e.speed])); });
  for (let i = 0; i < 4; i++) { await game.step(20); await game.eval(() => { __game.ctx.scheduler.flush(); }); }
  const tally = async () => { const t = await game.cmd('audio.tally'); return (...names) => names.reduce((n, k) => n + (t[k] || 0), 0); }; const STEPS = ['step.hard', 'step.stone', 'step.grass', 'step.gravel', 'step.sand', 'step.wood', 'step.water'];
  const place = (x, z, h = 0, ...y) => game.cmd('player.place', x, z, h, ...y); const state = () => game.cmd('player.state');
  const until = async (what, most, test) => { for (let i = 0; i < most; i++) { if (await test()) return; await pace(game, 4); } assert.fail(what + ' never came: ' + JSON.stringify(await state())); };

  // Where the game begins: heard, also on a telephone, with the sea in it.
  await pace(game, 420); const level = await game.eval(async () => { let sum = 0; let n = 0; for (let i = 0; i < 180; i++) { __game.step(1); await new Promise((r) => setTimeout(r, 16)); sum += __game.cmd['audio.level']().rms ** 2; n++; } return Math.sqrt(sum / n); });
  const around = await game.cmd('audio.place'); console.log('spawn.default: rms', level.toFixed(4), around); assert.ok(level > 0.022, `the place where the game begins: ${level}`); assert.ok(around.mix.surf > 0.1);

  // Steps, a jump on the spot, a jump while running.
  const start = await state(); let a = await tally(); await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft'); await pace(game, 120); let b = await tally(); console.log('steps in 2 s', b(...STEPS) - a(...STEPS)); assert.ok(b(...STEPS) - a(...STEPS) >= 4);
  await page.keyboard.press('Space'); await until('a landing', 40, () => game.eval(() => window.told.some((e) => e[0] === 'player:land'))); await pace(game, 6); await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); assert.equal((await tally())('land') - b('land'), 1, 'a running jump lands once');
  await pace(game, 60); b = await tally(); await page.keyboard.press('Space'); await pace(game, 90); assert.equal((await tally())('land') - b('land'), 1, 'a jump on the spot lands once');

  // The sea.
  const sea = await game.eval(() => { const { world, camera } = __game.ctx; for (let r = 60; r < 900; r += 10) for (let k = 0; k < 24; k++) { const x = camera.position.x + r * Math.sin(k * Math.PI / 12); const z = camera.position.z - r * Math.cos(k * Math.PI / 12); if (world.heightAt(x, z) < -3) return [x, z]; } return null; });
  await place(sea[0], sea[1]); await game.settle(); await pace(game, 30); b = await tally(); await place(sea[0], sea[1], 0, 4); await until('swimming', 60, async () => (await state()).state === 'swim'); await page.keyboard.down('KeyW'); await pace(game, 240); await page.keyboard.up('KeyW'); a = await tally(); console.log('water: splash', a('splash') - b('splash'), 'strokes', a('stroke') - b('stroke')); assert.ok(a('splash') - b('splash') >= 1 && a('stroke') - b('stroke') >= 3);

  // Vehicles. An empty one that stands is off, whether it is parked or was left; one that is taken from its driver runs.
  await game.eval(() => { __game.ctx.systems.traffic.setDensity?.(0); }); await place(start.x, start.z); await game.settle();
  const beside = (o) => game.eval((q) => {
    const { ctx, cmd } = __game; const { vehicles, player } = ctx.systems; if (window.car?.alive) window.car.despawn(); let v; const p = q.at;
    for (let i = 0; i < 40; i++) { v = vehicles.spawn(q.type, { x: p.x + 6, z: p.z, heading: 0 }); if (!q.alarmed || ctx.rng.value('player.alarm', v.id) < 0.45) break; v.despawn(); }
    window.car = v; v.parked = Boolean(q.parked); if (q.alarmed) v.locked = true; else v.free = true; if (q.driver) { v.driver = 'dummy'; v.owner = 'test'; }
    const s = v.seats[0]; const side = (s.door === 'R' ? 1 : -1) * (v.spec.dims.width / 2 + 0.9); const f = v.forward; const t = v.body.translation(); cmd['player.place'](t.x - f.z * side - f.x * s.z, t.z + f.x * side - f.z * s.z, 0); player.interactables.items.length = 0; return v.id;
  }, { ...o, at: { x: start.x, z: start.z } });
  const get = async (o) => { if ((await state()).state === 'vehicle') { await page.keyboard.press('KeyF'); await until('the street', 90, async () => (await state()).state === 'foot'); } await beside(o); await pace(game, 60); const before = await tally(); await page.keyboard.press('KeyF'); await until('the seat', 90, async () => (await state()).state === 'vehicle'); await pace(game, 50); const after = await tally(); return { starter: after('starter', 'starter.big', 'starter.small') - before('starter', 'starter.big', 'starter.small'), door: after('door.close', 'door.van') - before('door.close', 'door.van'), alarm: after('alarm') - before('alarm') }; };
  const left = await get({ type: 'van_a' }); console.log('an empty van', left); assert.deepEqual([left.starter, left.door >= 1], [1, true]);
  b = await tally(); await page.keyboard.press('KeyF'); await until('the street', 90, async () => (await state()).state === 'foot'); await pace(game, 60); a = await tally(); assert.ok(a('door.open') - b('door.open') === 1 && a('door.van') - b('door.van') === 1, 'out: open and shut');
  await page.keyboard.press('KeyF'); await until('the seat again', 90, async () => (await state()).state === 'vehicle'); await pace(game, 50); assert.equal((await tally())('starter.big') - a('starter.big'), 1, 'its engine was off');
  const taken = await get({ type: 'hatch_a', driver: true }); console.log('a driver is pulled out', taken); assert.equal(taken.starter, 0, 'the engine was running'); assert.equal((await game.cmd('audio.own')).type, 'hatch_a');

  // The alarm: thirteen seconds, one loop, from the car.
  const forced = await get({ type: 'sedan_a', parked: true, alarmed: true }); assert.ok(await game.eval(() => window.told.some((e) => e[0] === 'player:alarm')), 'forced, with an alarm'); assert.equal(forced.alarm, 1); assert.equal(forced.starter, 1);
  const sounding = async () => (await game.cmd('audio.voices')).some((v) => v.name === 'alarm' && !v.dying); await pace(game, 180); assert.ok(await sounding(), 'after some 5 s'); let more = 0; while (await sounding()) { await pace(game, 30); assert.ok((more += 0.5) < 14, 'it ends'); } console.log('alarm: at least', 3 + more, 's'); assert.ok(3 + more > 9); assert.equal(await game.eval(() => __game.ctx.systems.audio.stats().loops), 0);

  // Bells.
  b = await tally(); await game.setTime(11.999); await pace(game, 1500); a = await tally(); const noon = a('bell.church') - b('bell.church'); console.log('strokes at noon', noon); assert.ok([12, 24].includes(noon), 'one or two churches: ' + noon);
  await game.setTime(15); await pace(game, 240); assert.equal((await tally())('bell.church') - a('bell.church'), 0, 'nobody rings for a clock that was set');

  // A siren in the street, thunder in a shower.
  await game.eval(() => { const v = __game.ctx.systems.vehicles.spawn('sedan_a', { x: window.car.object3D.position.x + 14, z: window.car.object3D.position.z, heading: 0 }); v.setInput({ lights: { siren: true } }); }); for (let i = 0; i < 2; i++) await pace(game, 30); assert.ok((await game.cmd('audio.voices')).some((v) => v.name.startsWith('siren.')));
  await game.setWeather('rain'); let thunder = 0; for (let i = 0; i < 90 && !thunder; i++) { await game.step(60); thunder = (await tally())('thunder'); } assert.ok(thunder >= 1, 'thunder within 90 s of rain');
  const s = await game.cmd('audio.stats'); console.log(s); assert.deepEqual(s.unknown, []); assert.ok(s.highest <= s.limit);
});
console.log('audio.town: ok');
