/** A mission from step to step: checkpoints, failure, retry, reward; the validator; the words of chapter 1. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../../src/content/vehicles.js';
import { PRESETS } from '../../src/content/characters.js';
import { CAST } from '../../src/content/missions/cast.js';
import { ARCHIVE } from '../../src/content/missions/archive.js';
import { DIALOGUE } from '../../src/content/dialogue/index.js';
import { MISSIONS } from '../../src/content/missions/index.js';
import { STRINGS } from '../../src/content/missions/strings.js';
import { HINTS, Hints } from '../../src/gameplay/missions/hints.js';
import { Run, checkpointFor, nextOf, pathTo, stateAt } from '../../src/gameplay/missions/run.js';
import { Talk, parseLine, secondsFor } from '../../src/gameplay/missions/talk.js';
import { flat, validate } from '../../src/gameplay/missions/validate.js';
import { FakeStage, H } from './missions.stand-in.mjs';

const strings = { en: { missions: STRINGS.en, dialogue: DIALOGUE.en }, pt: { missions: STRINGS.pt, dialogue: DIALOGUE.pt } };
const env = { anchor: () => true, strings, cast: CAST, vehicleTypes: VEHICLES, hints: HINTS };
const story = () => ({
  id: 'demo', pay: 100, vehicles: { van: { type: 'van_a', name: 'missions.car.van' } }, start: { at: 'a' }, bonus: [{ clause: 'load', least: 0.8, money: 50, text: 'missions.bonus.whole' }, { under: 60, money: 10, text: 'missions.bonus.fresh' }],
  steps: [
    { id: 'one', do: 'wait', seconds: 1, checkpoint: { at: 'a', time: 9, vehicles: { van: 'a' } }, actors: { ze: { at: 'a' } } },
    { id: 'two', do: 'enter', vehicle: 'van', checkpoint: { at: 'a', vehicles: { van: 'a' } }, begin: { load: { do: 'care', vehicle: 'van', kind: 'cargo', label: 'missions.meter.cargo', fail: 'missions.fail.cargo' }, clock: { do: 'timer', seconds: 100, fail: 'missions.fail.slow' } } },
    { id: 'three', do: 'wait', seconds: 1, checkpoint: { in: 'van', vehicles: { van: 'a' } }, gone: ['ze'], end: ['clock'] },
  ],
});
const go = (run, seconds) => { for (let t = 0; t < seconds; t += H) run.tick(H); };

test('through all steps: events in order, clauses beside, pay with the bonus that was earned', async () => {
  const told = []; const stage = new FakeStage(); const run = new Run(story(), stage, { emit: (type, o) => told.push(type + ' ' + (o.step ?? '')) });
  await run.start(); assert.equal(run.state, 'play'); assert.deepEqual(stage.covered, [true, false]); assert.equal(stage.arranged[0].time, 9); assert.ok(stage.brought.ze);
  go(run, 1.2); assert.equal(run.step.id, 'two'); assert.equal(run.hud().timer > 99, true); assert.equal(run.hud().meter.value, 1); stage.seat('van'); go(run, 0.1); assert.equal(run.step.id, 'three'); assert.equal(stage.brought.ze, undefined); assert.equal(run.hud().timer, undefined, 'the clock has ended');
  go(run, 2); assert.equal(run.state, 'passed'); assert.deepEqual(run.result(), { money: 160, met: story().bonus, seconds: 2 }); assert.deepEqual(told.map((s) => s.trim()), ['mission:checkpoint one', 'mission:step one', 'mission:checkpoint two', 'mission:step two', 'mission:checkpoint three', 'mission:step three', 'mission:done']);
});

test('fails with a reason, once; goes on from the checkpoint with what it kept, also out of a save', async () => {
  const stage = new FakeStage(); const told = []; const run = new Run(story(), stage, { emit: (t, o) => told.push([t, o]) }); await run.start(); go(run, 1.1); stage.seat('van'); run.tick(H); run.impact(stage.cars.van, 6); const { left } = run.clauses.get('load'); assert.ok(left < 0.8);
  run.fail('missions.fail.cargo'); run.fail('missions.fail.lost'); assert.deepEqual(told.filter(([t]) => t === 'mission:fail').map(([, o]) => o), [{ id: 'demo', step: 'three', reason: 'missions.fail.cargo' }]); go(run, 5); assert.equal(run.state, 'failed'); assert.equal(run.hud(), null);
  const kept = JSON.parse(JSON.stringify(run.kept)); assert.equal(kept.step, 'three'); assert.ok(JSON.stringify(kept).length < 600);
  const again = new Run(story(), new FakeStage()); await again.start(kept.step, kept.bag); assert.equal(again.step.id, 'three'); assert.equal(again.clauses.get('load').left, 1, 'the checkpoint was before the blow'); assert.equal(again.clauses.has('clock'), false); assert.equal(again.stage.arranged[0].in, 'van'); assert.equal(again.stage.arranged[0].time, 18, 'the hour of then');
  go(again, 2); assert.equal(again.state, 'passed'); assert.equal(again.result().met.length, 2);
});

test('a wrecked vehicle that the step needs ends it; leaving cleans up; what an old start left behind does nothing', async () => {
  const stage = new FakeStage(); const run = new Run(story(), stage); await run.start('two'); stage.cars.van.state.wrecked = true; run.tick(H); assert.equal(run.reason, 'missions.fail.wrecked'); run.leave(); assert.equal(run.state, 'left'); assert.ok(stage.cleared > 1);
  const s = run.start(); run.leave(); await s; assert.equal(run.state, 'left');
});

test('knows its ways: next, path, state, checkpoint, choices', () => {
  const m = { id: 'm', steps: [{ id: 'a', do: 'wait', checkpoint: {} }, { id: 'b', do: 'choice', options: [{ id: 'x' }, { id: 'y', then: 'd' }] }, { id: 'c', do: 'wait', next: 'end' }, { id: 'd', do: 'wait' }] };
  assert.deepEqual(nextOf(m, 1), [2, 3]); assert.deepEqual(nextOf(m, 2), [4]); assert.deepEqual(pathTo(m, 'd').map((s) => s.id), ['a', 'b']); assert.equal(checkpointFor(m, 'c'), 'a'); assert.throws(() => pathTo(m, 'zz'), RangeError); assert.deepEqual(Object.keys(stateAt(story(), 'three').clauses), ['load', 'clock']);
});

test('talk: one line after the other, next, stop', () => {
  const said = []; const t = new Talk('m', { words: () => 'x'.repeat(30), say: (who, key) => said.push(key), hush: () => said.push(null) }, ['ze.a', 'ze.b']); t.tick(H); assert.deepEqual(said, ['dialogue.m.ze.a']); t.next(); assert.equal(said[1], 'dialogue.m.ze.b'); for (let i = 0; i < 300; i++) t.tick(H); assert.equal(t.done, true); assert.equal(said.at(-1), null); assert.equal(secondsFor(''), 1.8); assert.throws(() => parseLine('nothing'));
});

test('hints: for the device in his hands, and none for what he does already', () => {
  const shown = []; const input = { device: 'touch', axis: () => 0, down: () => false, look: { dx: 0 }, glyph: (a) => a }; const h = new Hints(input, (k) => shown.push(k)); h.set(['move', 'sprint', 'throttle']); const me = { speed: 0, vehicle: null }; const wait = (s) => { for (let t = 0; t < s; t += H) h.tick(H, me); };
  wait(2); assert.deepEqual(shown, ['missions.hint.move.touch']); me.speed = 6; wait(4); assert.equal(shown.length, 1, 'he runs: nothing to say about it'); me.vehicle = {}; me.speed = 0; input.device = 'kbm'; wait(2); assert.equal(shown[1], 'missions.hint.throttle.kbm'); for (const id of Object.keys(HINTS)) for (const d of ['kbm', 'pad', 'touch']) assert.ok(STRINGS.en.hint[id][d] && STRINGS.pt.hint[id][d]);
});

test('the validator finds nothing in chapter 1 and every fault that is put into a mission', () => {
  assert.deepEqual(validate(MISSIONS, env), []);
  const broken = (change, want) => { const m = structuredClone(MISSIONS[0]); change(m); const found = validate([m], env).map((f) => f.message); assert.ok(found.some((f) => f.includes(want)), `${want}: ${JSON.stringify(found)}`); };
  broken((m) => { m.steps[1].do = 'dance'; }, 'no such verb: dance'); broken((m) => { m.steps[1].lines.push('graca.nothing'); }, 'no English text: dialogue.regresso.graca.nothing'); broken((m) => { m.steps[1].lines.push('bob.hi'); }, 'nobody of the cast: bob');
  broken((m) => { m.steps[2].next = 'lamps'; }, 'nobody ever comes'); broken((m) => { m.steps[2].next = 'moon'; }, 'leads to no step: moon'); broken((m) => { m.steps[2].next = 'van'; }, 'it has no end'); broken((m) => { delete m.steps[3].to; }, 'go needs to'); broken((m) => { m.steps[3].speed = 4; }, 'go knows no speed');
  broken((m) => { delete m.steps[0].checkpoint; }, 'first step needs a checkpoint'); broken((m) => { delete m.steps[2].vehicles; delete m.steps[2].checkpoint; }, 'van is not there'); broken((m) => { m.steps[6].begin.crates.kind = 'eggs'; }, 'no such care'); broken((m) => { m.vehicles.van.type = 'boat'; }, 'no known type'); broken((m) => { m.steps[7].end = ['tea']; }, 'ends what has not begun'); broken((m) => { m.steps[0].world = { heat: 9 }; }, 'heat 9'); broken((m) => { m.bonus[0].clause = 'tea'; }, 'nobody can judge');
  assert.ok(validate(MISSIONS, { ...env, anchor: (id) => id !== 'meet.fish_quay' }).some((f) => f.message === 'no such anchor: meet.fish_quay'));
  const noPt = structuredClone(strings); delete noPt.pt.dialogue.regresso.ze.look; assert.ok(validate(MISSIONS, { ...env, strings: noPt }).some((f) => f.message.startsWith('no Portuguese text')));
});

test('words: the same keys in both languages, none unused among the lines, none too long for two lines', () => {
  const en = flat(strings.en); const pt = flat(strings.pt); assert.deepEqual([...en.keys()].filter((k) => !pt.has(k)), []); assert.deepEqual([...pt.keys()].filter((k) => !en.has(k)), []);
  const used = new Set(); for (const m of MISSIONS) JSON.stringify(m, (k, v) => { if (typeof v === 'string' && /^[a-z]+\.[a-z]+$/i.test(v)) used.add(`dialogue.${m.id}.${v}`); return v; });
  assert.deepEqual([...en.keys()].filter((k) => k.startsWith('dialogue.') && !used.has(k)), []);
  for (const map of [en, pt]) for (const [k, v] of map) { if (k.startsWith('dialogue.')) assert.ok(v.length <= 135, `${k}: ${v.length}`); if (/archive\.\w+\.text/.test(k)) assert.ok(v.split(/(?<=[a-zà-ú0-9]{2}[.;])\s/).length <= 5 && v.length < 290, k); assert.ok(!/[{}]/.test(v.replace(/\{\w+\}/g, ''))); }
  // The card of a phone on its side holds two lines of some 24 letters.
  for (const map of [en, pt]) for (const m of MISSIONS) for (const st of m.steps) if (!st.quiet) { const v = map.get(`missions.${m.id}.${st.id}`); assert.ok(v.length <= 46, `${v}: ${v.length}`); }
  // European Portuguese: none of the Brazilian forms that slip in most easily.
  for (const [k, v] of pt) assert.ok(!/\b(você|ônibus|trem|celular|dirigir|legal demais|caminhão|cadê)\b/i.test(v), k);
  for (const c of Object.values(CAST)) assert.ok(c.preset in PRESETS || /^(tico|mestreZe|tiaGraca|bia|nigel|iris|quintela|caixao|rocha|donaAmelia)$/.test(c.preset), c.preset);
  assert.equal(ARCHIVE.length, 8); for (const q of ARCHIVE) assert.ok(en.has(`missions.archive.${q.id}.title`));
});

test('a cut to a place that cannot be loaded does not leave him in the dark', async () => {
  const stage = new FakeStage(); const told = []; stage.ctx = { debug: { error: (...a) => told.push(a) } }; const run = new Run(story(), stage); await run.start(); stage.covered.length = 0;
  stage.arrange = () => Promise.reject(new Error('no network')); await run.cut({ to: { at: 'far' } }); assert.deepEqual(stage.covered, [true, false]); assert.equal(told.length, 1); assert.equal(run.state, 'play');
});

test('hints: the card goes when the controls are taken away and comes again afterwards; with the step it goes for good', () => {
  const shown = []; let up = false; const input = { device: 'touch', axis: () => 0, down: () => false, look: { dx: 0 }, glyph: (a) => a }; const h = new Hints(input, (k) => { up = true; shown.push(k); }, () => { up = false; }); const me = { speed: 0, vehicle: null }; const wait = (s) => { for (let t = 0; t < s; t += H) h.tick(H, me); };
  h.set(['map']); wait(2); assert.equal(up, true); h.rest(); assert.equal(up, false); wait(2); assert.equal(up, true); assert.equal(shown.length, 2); h.set([]); assert.equal(up, false); h.set(['map']); wait(3); assert.equal(up, false, 'he has seen it');
  h.set(['move']); wait(2); assert.equal(up, true); me.speed = 3; wait(2); assert.equal(up, false, 'he does it');
});
