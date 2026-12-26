/** The saga: what its missions need of the runtime, the three of the street of 1987 as data, the rule of inheritance, what a lead holds. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { VEHICLES } from '../../src/content/vehicles.js';
import { PRESETS } from '../../src/content/characters.js';
import { DIALOGUE, DIALOGUE_SAGA } from '../../src/content/dialogue/index.js';
import { CAST, CAST_SAGA, castOf } from '../../src/content/missions/cast.js';
import { BEGINNING, FLAGS } from '../../src/content/missions/flags.js';
import { ALL, MISSIONS, SAGA } from '../../src/content/missions/index.js';
import { STRINGS } from '../../src/content/missions/strings.js';
import { HINTS } from '../../src/gameplay/missions/hints.js';
import { THING_NAMES } from '../../src/gameplay/missions/names.js';
import { Run, checkpointFor, nextOf, stateAt } from '../../src/gameplay/missions/run.js';
import { Talk, spoken } from '../../src/gameplay/missions/talk.js';
import { thingGeometry } from '../../src/gameplay/missions/things.js';
import { flat, validate } from '../../src/gameplay/missions/validate.js';
import { VERBS } from '../../src/gameplay/missions/verbs.js';
import { Saga, answerOf, inheritance, stanceOf } from '../../src/gameplay/save/saga.js';
import { FakeStage, car, H } from './missions.stand-in.mjs';

const strings = Object.fromEntries(['en', 'pt'].map((l) => [l, { missions: STRINGS[l], dialogue: { ...DIALOGUE[l], ...DIALOGUE_SAGA[l] } }]));
const env = { anchor: () => true, strings, cast: { ...CAST, ...CAST_SAGA }, vehicleTypes: VEHICLES, hints: HINTS, flags: FLAGS };
const kit = () => { const stage = new FakeStage(); Object.assign(stage, { window: () => ({ x: 1.5, z: 0, heading: 0 }), stand(k, at) { this.stood = k; Object.assign(this.people[k], at); }, signal(k) { this.signalled = k; } }); const run = { stage, failed: null, flags: {}, fail(r) { this.failed ??= r; }, names: () => ({ name: 'it' }), turnTo(id) { this.then = id; }, choose(f, id, then) { this.flags[f] = id; this.then = then; }, scene(lines, who, at) { this.at = at; return (this.talk = { lines, done: false, stop() { this.done = true; } }); } }; return { stage, run, make: (d) => VERBS[d.do].create(d, run) }; };
const tick = (v, seconds) => { let done = false; for (let t = 0; t < seconds && !done; t += H) done = Boolean(v.tick(H)); return done; };

test('halt within: in time, too late, and standing when the time is up', () => {
  const o = { do: 'halt', vehicle: 'van', seconds: 1, within: 4, else: 'run' };
  { const { stage, run, make } = kit(); const van = stage.cars.van = car(); stage.at.vehicle = van; const v = make(o); van.state.speed = 9; assert.equal(tick(v, 2), false); assert.ok(v.hud().timer < 2.1 && v.hud().timer > 1.9); van.state.speed = 0; assert.equal(tick(v, 1.2), true); assert.equal(run.then, undefined); }
  { const { stage, run, make } = kit(); const van = stage.cars.van = car(); stage.at.vehicle = van; van.state.speed = 9; assert.equal(tick(make(o), 4.2), true); assert.equal(run.then, 'run'); }
  { const { stage, run, make } = kit(); const van = stage.cars.van = car(); stage.at.vehicle = van; van.state.speed = 9; const v = make(o); tick(v, 3.6); van.state.speed = 0.2; assert.equal(tick(v, 1.2), true); assert.equal(run.then, undefined, 'he stood in time'); }
});

test('talk at the window: he comes, the player stays at the wheel; who drives on sends him back; who finds no way is there after nine seconds', () => {
  const { stage, run, make } = kit(); const van = stage.cars.van = car(); stage.at.vehicle = van; stage.people.lapis = { x: 1.5, z: 9 }; const v = make({ do: 'talk', with: 'lapis', comes: true, vehicle: 'van', side: 'left', lines: ['lapis.papers'] });
  van.state.speed = 5; tick(v, 1); assert.equal(stage.sent.length, 0); assert.equal(v.hud().text, 'missions.do.still'); van.state.speed = 0; tick(v, 1); assert.equal(stage.sent[0][0], 'lapis'); assert.equal(v.hud().text, 'missions.do.window'); assert.ok(v.target().over); van.state.speed = 5; tick(v, 0.1); assert.equal(stage.sent.at(-1)[1], null); van.state.speed = 0;
  stage.people.lapis.z = 0.4; tick(v, 0.1); assert.ok(run.talk); assert.equal(run.at, 'van'); assert.equal(stage.stood, 'lapis'); assert.equal(v.target(), null); run.talk.done = true; assert.equal(v.tick(H), true);
  stage.people.lapis.z = 30; run.talk = null; const w = make({ do: 'talk', with: 'lapis', comes: true, vehicle: 'van', side: 'left', lines: ['lapis.papers'] }); tick(w, 8); assert.equal(run.talk, null); tick(w, 1.5); assert.ok(run.talk);
  stage.at = { x: 400, z: 0, speed: 0, vehicle: null }; make({ do: 'talk', with: 'lapis', comes: true, vehicle: 'van', side: 'left', lines: [] }).tick(H); assert.equal(run.failed, 'missions.fail.strayed');
});

test('escape: gentle ones do not ram, the signal is given once, and after so many seconds they let him go', () => {
  const { stage, make } = kit(); stage.cars = { mine: car(), a: car({ z: 40 }) }; stage.at.vehicle = stage.cars.mine; stage.at.speed = 9; const mild = []; stage.chase = (k, t, f, m) => mild.push(m); const v = make({ do: 'escape', vehicle: 'mine', from: ['a'], mild: true, signal: true, until: 5 });
  assert.equal(tick(v, 4.8), false); assert.ok(mild.every((m) => m === true)); assert.equal(stage.signalled, 'a'); assert.equal(tick(v, 0.5), true); assert.deepEqual(stage.dismissed, ['a']);
});

test('lines: somebody on a telephone, another line after an answer, the built one without', () => {
  const line = { line: 'ze.go', by: 'vespera.stop', is: { ran: 'ze.goRan' } }; assert.deepEqual(spoken(line), { line: 'ze.go', voice: null }); assert.equal(spoken(line, () => 'ran').line, 'ze.goRan'); assert.equal(spoken(line, () => 'papers').line, 'ze.go');
  const said = []; const t = new Talk('m', { words: () => 'x', say: (who, key, s, voice) => said.push([key, voice]), hush() {} }, [{ line: 'albano.cafe', voice: 'phone' }, line], () => 'ran'); t.tick(H); t.next(); assert.deepEqual(said, [['dialogue.m.albano.cafe', 'phone'], ['dialogue.m.ze.goRan', null]]); assert.ok(t.lines.every((l) => typeof l === 'string'), '`voice` reads them');
});

test('a step writes a flag, puts things down, shows what he only watches, and turns to another step; a restart has them, too', async () => {
  const m = { id: 'demo', date: '1987-06-12', pay: 1, fails: { lost: 'missions.vespera.fail.caught' }, vehicles: { van: { type: 'van_a', name: 'missions.car.van' } }, start: { at: 'a' }, steps: [
    { id: 'one', do: 'halt', vehicle: 'van', seconds: 1, within: 2, else: 'run', checkpoint: { in: 'van', vehicles: { van: 'a' } }, things: { hat: 'a', coat: { at: 'b', after: 2 } } }, { id: 'two', do: 'wait', seconds: 1, next: 'last' },
    { id: 'run', do: 'wait', seconds: 1, flags: { stop: 'ran' }, stage: { crime: { at: 'a', npc: true } }, gone: ['hat'] }, { id: 'last', do: 'wait', seconds: 1, checkpoint: { in: 'van', vehicles: { van: 'a' } } }] };
  const stage = new FakeStage(); const things = []; Object.assign(stage, { thing: (k, at, after) => things.push([k, at, after]), show(s) { this.shown = s; } }); const run = new Run(m, stage, { answer: (f) => (f === 'old.x' ? 'y' : undefined) });
  assert.deepEqual(nextOf(m, 0), [1, 2]); assert.deepEqual(Object.keys(stateAt(m, 'last').things), ['hat', 'coat']); assert.equal(checkpointFor(m, 'run'), 'one');
  await run.start(); assert.equal(stage.arranged[0].date, '1987-06-12'); assert.deepEqual(things.map((t) => t[2]), [undefined, 2]); stage.cars.van.state.speed = 9; for (let i = 0; i < 130; i++) run.tick(H); assert.equal(run.step.id, 'run'); assert.ok(stage.shown.crime); assert.equal(run.flags.stop, 'ran'); assert.equal(run.answer('demo.stop'), 'ran'); assert.equal(run.answer('old.x'), 'y');
  for (let i = 0; i < 70; i++) run.tick(H); assert.equal(run.step.id, 'last'); assert.equal(run.kept.bag.flags.stop, 'ran', 'kept by the checkpoint'); run.fail('missions.fail.lost'); assert.equal(run.reason, 'missions.vespera.fail.caught', 'words of its own'); await run.start('last', run.kept.bag); assert.equal(run.flags.stop, 'ran'); await run.start(); assert.equal(run.flags.stop, undefined, 'from the beginning nothing is answered yet');
});

test('the sheets of 1987: nothing for the validator to find, every line used, short enough, both languages', () => {
  assert.deepEqual(validate(ALL, env), []);
  const en = flat(strings.en); const pt = flat(strings.pt); assert.deepEqual([...en.keys()].filter((k) => !pt.has(k)), []); assert.deepEqual([...pt.keys()].filter((k) => !en.has(k)), []);
  const used = new Set(); for (const m of ALL) JSON.stringify(m, (k, v) => { if (typeof v === 'string' && /^[a-z]+\.[a-z]+$/i.test(v)) used.add(`dialogue.${m.id}.${v}`); return v; }); assert.deepEqual([...en.keys()].filter((k) => k.startsWith('dialogue.') && !used.has(k)), []);
  for (const map of [en, pt]) for (const [k, v] of map) { if (k.startsWith('dialogue.')) assert.ok(v.length <= 135, `${k}: ${v.length}`); assert.ok(!/[{}]/.test(v.replace(/\{\w+\}/g, '')), k); }
  for (const map of [en, pt]) for (const m of SAGA) for (const s of m.steps) { if (!s.quiet) { const v = map.get(`missions.${m.id}.${s.id}`); assert.ok(v.length <= 46, `${v}: ${v.length}`); } if (s.do === 'talk') assert.ok(s.lines.length <= 8, s.id); }
  for (const [k, v] of pt) assert.ok(!/\b(você|ônibus|trem|celular|dirigir|legal demais|caminhão|cadê)\b/i.test(v), k);
  for (const [k, c] of Object.entries(CAST_SAGA)) { assert.ok(c.voice || c.preset === 'tico' || c.preset in PRESETS, k); assert.equal(castOf(k), c); assert.ok(!(k in CAST), k); for (const l of ['en', 'pt']) assert.ok(STRINGS[l].who[k]); }
  for (const m of SAGA) { assert.equal(m.part, 1); assert.equal(m.lead, 'street'); assert.equal(m.steps.filter((s) => s.do === 'choice').length, 1); assert.ok(m.fails.struck && m.fails.strayed && m.fails.wrecked); }
  assert.deepEqual(SAGA.map((m) => [m.id, m.number, m.date, m.pay]), [['vespera', 1, '1987-06-12', 5000], ['latas', 2, '1988-11-04', 6000], ['nevoeiro', 3, '1989-06-13', 10000]]);
  for (const name of THING_NAMES) { const g = thingGeometry(name); assert.ok(g.attributes.position.count > 20 && g.attributes.color, name); g.computeBoundingBox(); assert.ok(g.boundingBox.min.y > -0.05, name); }
});

test('the rule of inheritance: every way to break it is found', () => {
  const broken = (change, want, flags = FLAGS) => { const list = structuredClone(ALL); const table = structuredClone(flags); change(list, table); const found = validate(list, { ...env, flags: table }).map((f) => f.message); assert.ok(found.some((f) => f.includes(want)), `${want}: ${JSON.stringify(found)}`); };
  const mission = (list, id) => list.find((m) => m.id === id); const step = (list, id, s) => mission(list, id).steps.find((q) => q.id === s);
  broken((l, t) => { t['vespera.stop'].other = 'gone'; }, 'has no default'); broken((l, t) => { t['latas.aviso'].number.warn = { debt: 1, marbles: 2 }; }, 'more than one figure'); broken((l, t) => { t['latas.aviso'].stance.of = 'patrols'; }, 'two flags for patrols');
  broken((l) => { step(l, 'carga', 'layby').say.push(structuredClone(step(l, 'carga', 'layby').say[0])); }, 'is read by 2 lines'); broken((l) => { step(l, 'carga', 'layby').say[0] = 'ze.go'; }, 'no line reads vespera.stop'); broken((l) => { step(l, 'carga', 'beach').say.push({ line: 'tico.one', by: 'vespera.stop', is: {} }); }, 'does not say so');
  broken((l) => { step(l, 'vespera', 'card').options[0].id = 'smile'; }, 'has no answer smile'); broken((l) => { delete step(l, 'vespera', 'run').flags; }, 'nothing answers vespera.stop with ran'); broken((l) => { step(l, 'latas', 'word').flag = 'other'; }, 'not in the table'); broken((l) => { step(l, 'latas', 'warn').flags = { more: 'x' }; }, '2 flags for one mission');
  broken((l) => { step(l, 'vespera', 'lamp').else = 'moon'; }, 'leads to no step: moon'); broken((l) => { delete step(l, 'vespera', 'lamp').else; }, 'belong together'); broken((l) => { step(l, 'vespera', 'phone').lines[1].voice = 'smoke'; }, 'voice smoke'); broken((l) => { delete step(l, 'vespera', 'window').side; }, 'whoever comes');
  broken((l) => { step(l, 'latas', 'spill').things = { bomb: 'a' }; }, 'no such thing: bomb'); broken((l) => { step(l, 'latas', 'shots').stage.crime.npc = false; }, 'never his'); broken((l) => { delete mission(l, 'latas').date; }, 'needs a date'); broken((l) => { step(l, 'vespera', 'phone').actors.albano = { at: 'a' }; }, 'only a voice');
});

test('what a lead holds: debt, marbles, purses; another answer the second time; saved and read; nothing of it for whoever never began', () => {
  const s = new Saga(); assert.equal(s.begun, false); const [vespera, latas, nevoeiro] = SAGA;
  assert.deepEqual(s.open('street', 1, { from: 5, purse: { money: 640, currency: 'EUR' } }), { money: 0 }); assert.equal(s.begun, true); assert.equal(s.leads.street.debt, 1500);
  s.passed(vespera, { first: true, before: {}, now: { 'vespera.stop': 'ran' } }); assert.equal(s.marbles, 2); s.passed(latas, { first: true, before: {}, now: { 'latas.aviso': 'warn' } }); assert.equal(s.leads.street.debt, 1200); assert.equal(s.marbles, 3); s.passed(nevoeiro, { first: true, before: {}, now: { 'nevoeiro.paga': 'paper' } }); assert.equal(s.leads.street.debt, 300);
  s.passed(vespera, { first: false, before: { 'vespera.stop': 'ran' }, now: { 'vespera.stop': 'bottle' } }); assert.equal(s.marbles, 1); s.passed(latas, { first: false, before: { 'latas.aviso': 'warn' }, now: { 'latas.aviso': 'warn' } }); assert.equal(s.leads.street.debt, 300); s.finish('street', 1);
  const t = new Saga(); assert.equal(t.deserialize(JSON.parse(JSON.stringify(s.serialize()))), true); assert.deepEqual(t.serialize(), s.serialize()); assert.ok(JSON.stringify(s.serialize()).length < 400); assert.deepEqual(t.open('street', 5, { from: 1, purse: { money: 21000, currency: 'PTE' } }), { money: 640, currency: 'EUR' }); assert.deepEqual(t.open('street', 1, { from: 5, purse: { money: 640, currency: 'EUR' } }), { money: 21000, currency: 'PTE' });
  t.restart('street'); assert.equal(t.leads.street.debt, 1500); assert.equal(t.marbles, 0); assert.equal(t.leads.street.purses[5].money, 640); assert.equal(t.deserialize({ v: 9 }), false); assert.equal(t.begun, false); assert.equal(t.deserialize(undefined), true); assert.throws(() => t.open('nobody', 1, { from: 5, purse: {} }), RangeError);
});

test('what the present reads: the defaults, the figures of STORY 4.9, one stance a flag', () => {
  assert.equal(answerOf({}, 'vespera.stop'), 'papers'); assert.equal(answerOf({ 'vespera.stop': 'nonsense' }, 'vespera.stop'), 'papers'); assert.equal(stanceOf({}, 'fortunata'), 'owes'); assert.equal(stanceOf({ 'latas.aviso': 'warn' }, 'fortunata'), 'cold'); assert.equal(stanceOf({}, 'patrols'), null); assert.throws(() => answerOf({}, 'x.y'), RangeError);
  const debts = new Set(); for (const a of ['wait', 'warn']) for (const b of ['suitcase', 'paper']) debts.add(inheritance({ 'latas.aviso': a, 'nevoeiro.paga': b }).debt); assert.deepEqual([...debts].sort((p, q) => p - q), [300, 600, 1200, 1500]);
  assert.deepEqual(inheritance({}), { debt: BEGINNING.street.debt, account: 0, standing: 85, marbles: 2 }); assert.equal(inheritance({ 'farol.van': 'farol', 'valores.saco': 'skim', 'auto.linha': 'drowned' }).account, 810);
  // Whoever never played it hears the built lines.
  for (const m of MISSIONS) JSON.stringify(m, (k, v) => { if (v && v.by) assert.equal(spoken(v).line, v.line); return v; });
});
