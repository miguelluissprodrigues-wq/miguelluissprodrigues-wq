/** Each verb and each clause by itself, with a stand-in for the game. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CARE, CLAUSES, Sway } from '../../src/gameplay/missions/clauses.js';
import { Run } from '../../src/gameplay/missions/run.js';
import { Gates, VERBS, sees } from '../../src/gameplay/missions/verbs.js';
import { FakeStage, car, H } from './missions.stand-in.mjs';

const kit = (o = {}) => { const stage = new FakeStage(o); const run = { stage, failed: null, notes: {}, said: [], flags: {}, fail(r) { this.failed ??= r; }, note(k, v) { this.notes[k] = v; }, names: () => ({ name: 'it' }), say(l) { this.said.push(l); }, choose(f, id, then) { this.flags[f] = id; this.then = then; } }; return { stage, run, make: (d) => VERBS[d.do].create(d, run) }; };
const tick = (v, seconds, each = () => {}) => { let done = false; for (let t = 0; t < seconds && !done; t += H) { each(t); done = Boolean(v.tick(H)); } return done; };

test('go: on foot, standing in the vehicle, too far from it', () => {
  const { stage, run, make } = kit(); const foot = make({ do: 'go', to: { x: 0, z: 100 }, by: 'foot' });
  assert.equal(foot.tick(H), false); stage.at.z = 97; assert.equal(foot.tick(H), true); assert.equal(foot.target().foot, true);
  const van = stage.cars.van = car(); stage.at = { x: 0, z: 0 }; const there = make({ do: 'go', vehicle: 'van', to: { x: 0, z: 100 }, r: 10 });
  assert.equal(there.tick(H), false); assert.equal(there.hud().text, 'missions.do.back'); assert.equal(there.target().over, true);
  stage.at.vehicle = van; stage.at.z = van.z = 95; stage.at.speed = 9; assert.equal(there.tick(H), false, 'he drives through'); assert.equal(there.target().z, 100);
  stage.at.speed = 0.2; assert.equal(there.tick(H), true);
  stage.at = { x: 0, z: 500 }; there.tick(H); assert.equal(run.failed, 'missions.fail.strayed');
});

test('enter, leave, halt, wait', () => {
  const { stage, make } = kit(); const van = stage.cars.van = car(); const enter = make({ do: 'enter', vehicle: 'van' }); assert.equal(enter.tick(), false); stage.at.vehicle = van; assert.equal(enter.tick(), true);
  assert.equal(make({ do: 'leave' }).tick(), false); stage.people.bob = { x: 7, z: 3 }; const halt = make({ do: 'halt', vehicle: 'van', seconds: 2, show: 'bob' }); assert.equal(halt.target().x, 7); van.state.speed = 5; assert.equal(tick(halt, 5), false); van.state.speed = 0; assert.equal(tick(halt, 1.5), false); assert.equal(tick(halt, 1), true);
  stage.at.vehicle = null; assert.equal(make({ do: 'leave' }).tick(), true); const w = make({ do: 'wait', seconds: 1 }); assert.equal(tick(w, 0.5), false); assert.equal(tick(w, 1), true);
});

test('talk: near and on foot, then the scene to its end', () => {
  const { stage, run, make } = kit(); stage.people.ann = { x: 0, z: 10 }; let scene = null; run.scene = () => (scene = { done: false, stop() { this.done = true; } });
  const v = make({ do: 'talk', with: 'ann', lines: ['ann.a'] }); v.tick(); assert.equal(scene, null); stage.at.z = 8; v.tick(); assert.ok(scene); assert.equal(v.target(), null); assert.equal(v.tick(), false); scene.done = true; assert.equal(v.tick(), true);
});

test('load: one after the other into the van, and what he carries is put back when he drives off', () => {
  const { stage, run, make } = kit(); const van = stage.cars.van = car(); const v = make({ do: 'load', vehicle: 'van', pile: { x: 5, z: 0 }, count: 2 });
  assert.deepEqual(v.hud().vars.n, 0); assert.equal(stage.press('missions.use.put'), false, 'nothing in his hands');
  assert.ok(stage.press('missions.use.take')); assert.equal(stage.carrying, true); assert.equal(stage.piles[0].n, 1); assert.equal(stage.press('missions.use.take'), false);
  stage.at.vehicle = van; v.tick(H); assert.equal(stage.carrying, false); assert.equal(stage.piles[0].n, 2); stage.at.vehicle = null;
  for (let i = 0; i < 2; i++) { stage.press('missions.use.take'); stage.press('missions.use.put'); } assert.equal(v.tick(H), true); v.end(); assert.equal(stage.uses.length, 0); assert.equal(stage.piles[0].gone, true); assert.equal(run.failed, null);
  const off = make({ do: 'load', vehicle: 'van', pile: { x: 5, z: 0 }, count: 1, unload: true }); stage.press('missions.use.take'); stage.press('missions.use.put'); assert.equal(off.tick(H), true); assert.equal(stage.piles[1].n, 1); off.end();
  const lost = make({ do: 'load', vehicle: 'van', pile: { x: 5, z: 0 }, count: 1 }); van.x = 90; lost.tick(H); assert.equal(run.failed, 'missions.fail.strayed');
});

test('handover: stands still long enough, and begins again when he moves', () => {
  const { stage, run, make } = kit(); const van = stage.cars.van = car(); stage.at.vehicle = van; const v = make({ do: 'handover', vehicle: 'van', with: 'ann', to: { x: 0, z: 0 }, seconds: 2, lines: ['ann.a'] });
  assert.equal(tick(v, 1.5), false); assert.ok(v.hud().meter.value > 0.6); assert.deepEqual(run.said, [['ann.a']]); van.state.speed = 4; v.tick(H); van.state.speed = 0; assert.equal(tick(v, 1.5), false); assert.equal(tick(v, 1), true); assert.equal(run.said.length, 1); v.end(); assert.equal(stage.sent.at(-1)[1], null);
});

test('pickup', () => { const { stage, make } = kit(); const v = make({ do: 'pickup', at: { x: 1, z: 1 }, item: 'folder' }); assert.equal(v.tick(), false); stage.press('missions.use.take'); assert.equal(v.tick(), true); v.end(); assert.equal(stage.uses.length, 0); });

test('escape: away far enough for long enough; boxed in; one that is wrecked counts no more; or the alert', () => {
  const { stage, run, make } = kit(); stage.cars = { mine: car(), a: car({ z: 200 }), b: car({ z: 200 }) }; stage.at.vehicle = stage.cars.mine; const v = make({ do: 'escape', vehicle: 'mine', from: ['a', 'b'], far: 150, seconds: 3 });
  assert.equal(tick(v, 2), false); stage.cars.a.z = 60; assert.equal(tick(v, 2), false); assert.equal(stage.chased.length > 0, true); stage.cars.a.state.wrecked = true; assert.equal(tick(v, 4), true); v.end(); assert.ok(stage.dismissed.includes('b'));
  stage.cars.a.state.wrecked = false; stage.cars.a.z = 3; const w = make({ do: 'escape', vehicle: 'mine', from: ['a'] }); tick(w, 6); assert.equal(run.failed, 'missions.fail.caught');
  const h = make({ do: 'escape', heat: true }); stage.level = 2; assert.equal(tick(h, 3), false); stage.level = 0; assert.equal(tick(h, 1), true);
});

test('escape: they tire', () => { const { stage, make } = kit(); stage.cars = { mine: car(), a: car({ z: 40 }) }; stage.at.vehicle = stage.cars.mine; stage.at.speed = 10; const v = make({ do: 'escape', vehicle: 'mine', from: ['a'], easier: 10 }); tick(v, 5); assert.equal(stage.chased.at(-1), 1); tick(v, 60); assert.ok(stage.chased.at(-1) < 0.85); });

test('follow: too near, too far, and to the end of its way', () => {
  for (const [z, want] of [[5, 'missions.fail.noticed'], [300, 'missions.fail.lost'], [40, null]]) {
    const { stage, run, make } = kit(); stage.cars.a = car({ z }); const v = make({ do: 'follow', target: 'a', route: [{ x: 0, z: 1 }, { x: 0, z: 2 }] }); const done = tick(v, 12, (t) => { if (want === null && t > 3) stage.reached.add('a'); }); assert.equal(run.failed, want); assert.equal(done, want === null); if (!done) assert.ok(v.hud().meter.value < 0.1);
  }
});

test('gates, race and lap', () => {
  const g = new Gates([{ x: 0, z: 0 }, { x: 0, z: 100 }], 5, 2); assert.equal(g.pass({ x: 0, z: 50 }), false); for (const z of [0, 100, 0, 100]) assert.equal(g.pass({ x: 0, z }), true); assert.equal(g.done, true);
  const { stage, run, make } = kit(); stage.cars = { mine: car(), a: car({ x: 400 }) }; stage.at.vehicle = stage.cars.mine; const gates = [{ x: 0, z: 50 }, { x: 0, z: 100 }]; const v = make({ do: 'race', gates, rivals: ['a'] });
  v.tick(H); assert.equal(v.hud().vars.of, 2); stage.at.z = 50; v.tick(H); assert.equal(v.hud().vars.place, 1); stage.at.z = 100; assert.equal(v.tick(H), true);
  stage.at.z = 0; const w = make({ do: 'race', gates, rivals: ['a'] }); for (const z of [50, 100]) { stage.cars.a.x = 0; stage.cars.a.z = z; w.tick(H); } assert.equal(run.failed, 'missions.fail.beaten');
  run.failed = null; stage.at.z = 50; const lap = make({ do: 'lap', gates, under: 10, tries: 1 }); lap.tick(H); stage.at.z = 100; tick(lap, 4); stage.at.z = 50; assert.equal(lap.tick(H), true); assert.ok(run.notes.lap > 3.9 && run.notes.lap < 4.2);
  const slow = make({ do: 'lap', gates, under: 2, tries: 1 }); slow.tick(H); stage.at.z = 100; tick(slow, 4); stage.at.z = 50; slow.tick(H); assert.equal(run.failed, 'missions.fail.slow');
});

test('stop: its bar, its goal, its lead', () => {
  const { stage, run, make } = kit(); stage.cars.a = car({ z: 50 }); const v = make({ do: 'stop', target: 'a', to: { x: 0, z: 900 } }); v.tick(H); assert.equal(v.hud().meter.value, 1); stage.cars.a.state.health = 0.3; assert.equal(v.tick(H), true);
  stage.cars.a.state.health = 1; stage.cars.a.z = 895; make({ do: 'stop', target: 'a', to: { x: 0, z: 900 } }).tick(H); assert.equal(run.failed, 'missions.fail.away');
});

test('sneak: a guard sees ahead, not behind, less who crouches, nothing through a wall', () => {
  const g = { x: 0, z: 0, heading: 0, range: 12, angle: 0.6 }; const clear = () => true;
  assert.ok(sees(g, { x: 0, z: -4 }, clear) > sees(g, { x: 0, z: -11 }, clear)); assert.equal(sees(g, { x: 0, z: 4 }, clear), 0); assert.equal(sees(g, { x: 0, z: -10, crouching: true }, clear), 0); assert.equal(sees(g, { x: 0, z: -4 }, () => false), 0); assert.ok(sees(g, { x: 0, z: 1.2 }, clear) > 0, 'close behind him he hears');
  const { stage, run, make } = kit(); stage.at.z = -3; const v = make({ do: 'sneak', to: { x: 0, z: -30 }, guards: [g] }); tick(v, 3); assert.equal(run.failed, 'missions.fail.seen'); run.failed = null; const w = make({ do: 'sneak', to: { x: 0, z: 30 }, guards: [g] }); stage.at.z = 30; assert.equal(w.tick(H), true);
});

test('choice: the answer is kept and leads on', async () => { const { stage, run, make } = kit(); const v = make({ do: 'choice', ask: 'q', flag: 'ledger', options: [{ id: 'rocha', text: 'a' }, { id: 'nigel', text: 'b', then: 'other' }] }); stage.answer = 'nigel'; assert.equal(v.tick(), false); await null; await null; assert.equal(v.tick(), true); assert.equal(run.flags.ledger, 'nigel'); assert.equal(run.then, 'other'); });

test('cut: arranges under the black', async () => { const stage = new FakeStage(); const run = new Run({ id: 'm', steps: [{ id: 'a', do: 'cut', to: { at: 'x', time: 5 } }], pay: 0 }, stage); await run.start('a', null, { exact: true }); for (let i = 0; i < 12; i++) { run.tick(H); await null; } assert.equal(stage.arranged.at(-1).time, 5); assert.equal(run.state, 'passed'); });

test('timer: runs down, is kept, and leaves enough after a restart', () => {
  const { run } = kit(); const t = CLAUSES.timer.create({ seconds: 10, fail: 'late' }, run); t.tick(4); assert.equal(t.hud().timer, 6); const u = CLAUSES.timer.create({ seconds: 10, fail: 'late', least: 5 }, run); u.restore({ left: 1 }); assert.equal(u.left, 5); const w = CLAUSES.timer.create({ par: { from: 'a', to: ['b', 'c'], factor: 1 }, stops: ['x', 'y'], fail: 'late' }, { stage: { par: (p) => p.to.length * 90 + (p.from === 'b' ? 1 : 0) } }); w.restore({ left: 3 }, 'y'); assert.equal(w.left, 91, 'the rest of the way'); u.tick(5); assert.equal(run.failed, 'late');
});

test('care: a blow, a bend too fast, gentle driving, and somebody else at the wheel', () => {
  const { stage, run } = kit(); const van = stage.cars.van = car(); stage.at.vehicle = van; const c = CLAUSES.care.create({ vehicle: 'van', kind: 'cargo', label: 'l', fail: 'f', hurts: 'me.ow' }, run);
  c.impact(van, CARE.cargo.blow * 0.9); assert.equal(c.left, 1); c.impact(van, 5); assert.ok(c.left < 0.85 && c.left > 0.7); assert.deepEqual(run.said, ['me.ow']); c.impact(van, 4.8); c.impact(van, 4.9); assert.deepEqual(run.said.length, 1); c.impact(car(), 9); const now = c.left; assert.ok(now > 0.7, 'one crash is one crash'); assert.ok(CLAUSES.care.create);
  const drive = (turn, speed, s) => { for (let t = 0; t < s; t += H) { van.heading += turn * H; van.state.speed = speed; c.tick(H); } }; drive(0.2, 12, 4); assert.equal(c.left, now, '2.4 m/s² does no harm'); drive(0.6, 14, 4); assert.ok(c.left < now - 0.15); for (let i = 0; i < 3; i++) { c.impact(van, 30); for (let t = 0; t < 0.6; t += H) c.tick(H); } assert.equal(run.failed, 'f');
});

test('sway: the same at 30, 60 and 120 pictures a second', () => { for (const h of [1 / 30, 1 / 60, 1 / 120]) { const s = new Sway(); let a = 0; for (let t = 0; t < 3; t += h) { a += 0.5 * h; s.tick(h, a, 10); } assert.ok(Math.abs(s.side - 5) < 0.05); } });

test('protect: a vehicle that must last', () => { const { stage, run } = kit(); stage.cars.a = car(); const c = CLAUSES.protect.create({ vehicle: 'a', label: 'l', fail: 'gone' }, run); c.tick(); assert.equal(c.left, 1); stage.cars.a.state.health = 0.2; c.tick(); assert.equal(run.failed, 'gone'); });

test('every verb and clause of the runtime is tested here', async () => { const { readFile } = await import('node:fs/promises'); const text = await readFile(new URL(import.meta.url), 'utf8'); for (const v of Object.keys(VERBS)) assert.ok(text.includes(`do: '${v}'`), v); for (const c of Object.keys(CLAUSES)) assert.ok(text.includes(`CLAUSES.${c}.`), c); });
