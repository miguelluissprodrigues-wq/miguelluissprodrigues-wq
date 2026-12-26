/**
 * The verbs that chapter 1 does not use, on the real streets among the traffic: `pickup choice follow stop` and the `escape` from named cars, in a mission that only this test has
 * (served beside the real ones). `follow` fails when he sits on their tail and when he loses them, `stop` when they get away; each is taken up again.
 *   STREETS_CARS density (0.5)      Pictures: tests/out/missions/streets-*.png. SKIPPED without `data/`.
 */
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { MANIFEST } from '../../src/systems.manifest.js';
import { run } from './lib/browser.mjs';
import { pilot } from './missions.pilot.mjs';

try { await access(new URL('../../data/manifest.json', import.meta.url)); } catch { console.log('SKIPPED: no data/manifest.json'); process.exit(0); }
const LANE = { lane: 'meet.drop_layby' }; const way = (on) => ({ from: 'meet.drop_layby', toward: 'venue.nortada', on });
const DEMO = {
  id: 'streets', number: 1, chapter: 9, after: [], pay: 0, police: false, start: { at: 'meet.drop_layby' }, bonus: [],
  vehicles: { mine: { type: 'sedan_a', color: 0x8A2A2A, name: 'missions.car.grey' }, them: { type: 'estate_a', color: 0xE0B030, name: 'missions.car.black' }, hunter: { type: 'sedan_a', color: 0x222222, name: 'missions.car.black', speed: 60 } },
  steps: [
    { id: 'take', do: 'pickup', at: { anchor: 'meet.drop_layby', right: 3, ahead: 2, loose: true }, item: 'folder', checkpoint: { at: { anchor: 'meet.drop_layby', loose: true }, time: 11, weather: 'clear', vehicles: { mine: LANE } } },
    { id: 'car', do: 'enter', vehicle: 'mine' },
    { id: 'pick', do: 'choice', quiet: true, ask: 'missions.streets.title', flag: 'side', options: [{ id: 'a', text: 'missions.retry' }, { id: 'b', text: 'missions.leaveIt' }] },
    { id: 'tail', do: 'follow', target: 'them', route: [way(700)], near: 14, far: 110, speed: 38, grace: 4, checkpoint: { in: 'mine', vehicles: { mine: LANE } }, drivers: { them: { at: way(45) } } },
    { id: 'ram', do: 'stop', target: 'them', to: way(1700), speed: 40, least: 0.75, checkpoint: { in: 'mine', vehicles: { mine: way(640) } }, drivers: { them: { at: way(690) } } },
    { id: 'flee', do: 'escape', vehicle: 'mine', from: ['hunter'], far: 120, seconds: 4, easier: 5, checkpoint: { in: 'mine', vehicles: { mine: way(900) } }, drivers: { hunter: { at: { behind: 70 } } } },
  ],
};
const WORDS = { title: 'Streets', told: 'A test.', take: 'Take it', car: 'Get in', tail: 'Stay behind', ram: 'Stop them', flee: 'Get away' };
const text = (path) => readFile(new URL('../../' + path, import.meta.url), 'utf8'); const I = 'src/content/missions/index.js'; const W = 'src/content/missions/strings.js'; const V = 'src/audio/voice/index.js';
const files = { [I]: `${await text(I)}\nALL.push(${JSON.stringify(DEMO)});`, [W]: `${await text(W)}\nfor (const l of ['en', 'pt']) STRINGS[l].streets = ${JSON.stringify(WORDS)};` }; void V;

await run({ task: 'missions.streets', page: 'index', world: 'data', quality: 'low', lang: 'en', manifest: MANIFEST, files, viewport: { width: 800, height: 450 }, init: pilot }, async ({ page, game, shot }) => {
  const state = () => game.cmd('missions.state'); const picture = async (n) => { await game.eval(async () => { await window.__game.settle(); }); await game.render(); await shot('streets-' + n); };
  const playing = (step) => game.eval((s) => window.__pilot.until(() => { const c = window.__game.cmd['missions.state']().current; return c?.state === 'play' && c.step === s; }, 25), step);
  const go = async (order, seconds = 200) => { const r = await game.eval((o) => window.__pilot.go(o), { seconds, order }); console.log(JSON.stringify({ step: (await state()).current, ...r })); return state(); };
  const again = async (step) => { await game.step(30); await game.eval(() => window.__pilot.press('confirm')); assert.ok(await playing(step), 'again at ' + step); };
  await page.click('#card-menu li:first-child button'); await page.waitForSelector('#card', { state: 'hidden' }); await game.eval((k) => { window.__pilot.take(); window.__game.ctx.systems.traffic.density(k); void window.__game.cmd['missions.start']('streets'); }, Number(process.env.STREETS_CARS ?? 0.5));
  assert.ok(await playing('take')); await game.step(20); await picture('0-take'); await go(null, 60); assert.equal((await state()).current.step, 'car'); await go(null, 60);
  assert.equal((await state()).current.step, 'pick'); await game.step(10); await picture('1-choice'); await game.eval(() => window.__pilot.press('menuRight')); await game.eval(() => window.__pilot.press('confirm')); assert.ok(await playing('tail'));

  let s = await go({ key: 'them', gap: 1, speed: 80 }); assert.equal(s.reason, 'missions.fail.noticed'); await again('tail');
  s = await game.eval(() => window.__pilot.until(() => window.__game.cmd['missions.state']().current?.state === 'failed', 60)).then(state); assert.equal(s.reason, 'missions.fail.lost', 'he stood still'); await again('tail');
  void go; const half = await game.eval((o) => window.__pilot.go(o), { seconds: 12, order: { key: 'them', gap: 30, speed: 60 } }); void half; await picture('2-follow'); s = await go({ key: 'them', gap: 30, speed: 60 }); assert.equal(s.current.step, 'ram', s.reason);

  await game.eval((o) => window.__pilot.go(o), { seconds: 7, order: { key: 'them', ram: true, speed: 110 } }); await picture('3-stop'); s = await go({ key: 'them', ram: true, speed: 110 }); if (s.current.state === 'failed') { console.log('got away once: ' + s.reason); await again('ram'); s = await go({ key: 'them', ram: true, speed: 120 }); }
  assert.equal(s.current.step, 'flee', s.reason);
  await game.cmd('missions.start', 'streets', 'ram'); assert.ok(await playing('ram')); s = await game.eval(() => window.__pilot.until(() => window.__game.cmd['missions.state']().current?.state === 'failed', 200)).then(state); assert.ok(['missions.fail.away', 'missions.fail.lost'].includes(s.reason), s.reason); console.log('nobody after them: ' + s.reason);

  await game.cmd('missions.leave'); await game.cmd('missions.start', 'streets', 'flee'); assert.ok(await playing('flee')); await game.eval(() => { window.__pilot.goals = ['venue.nortada', 'meet.boca']; }); await game.step(90); await picture('4-escape'); s = await go(null, 240); assert.ok(s.done.includes('streets'), JSON.stringify(s)); assert.equal(await game.eval(() => window.__game.ctx.systems.missions.flags['streets.side']), undefined, 'begun at a later step nothing was answered');
});
console.log('missions.streets: ok');
