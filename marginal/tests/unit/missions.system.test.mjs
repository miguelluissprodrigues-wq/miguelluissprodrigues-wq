/** The system on real physics, vehicles and player, on a plain: begin, fail, retry, pass, pay, save and go on. A document of a few lines stands in for the browser. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, MeshBasicMaterial } from 'three';
import createEconomy from '../../src/gameplay/economy/index.js';
import createMissions from '../../src/gameplay/missions/index.js';
import { playerRig, provingGround } from '../lib/player-rig.mjs';

const element = () => ({ style: {}, classList: { toggle() {}, add() {}, remove() {} }, append() {}, after() {}, remove() {}, setAttribute() {}, addEventListener() {}, querySelector: () => null, textContent: '' });
globalThis.document ??= { createElement: element, head: element(), addEventListener() {}, removeEventListener() {} };

const PLACES = { 'spawn.default': { x: 0, z: 0 }, far: { x: 0, z: -24 }, car: { x: 6, z: 0 }, 'venue.mare_store': { x: 40, z: 40 } };
const DEMO = [{
  id: 'regresso', number: 1, chapter: 1, after: [], pay: 100, picture: 'graca', police: false, start: { at: 'spawn.default', auto: true }, unlocks: ['safehouse'], vehicles: { van: { type: 'van_a', name: 'missions.car.van' } },
  steps: [
    { id: 'walk', do: 'go', to: 'far', by: 'foot', r: 4, checkpoint: { at: 'spawn.default' } },
    { id: 'van', do: 'enter', vehicle: 'van', world: { heat: 2, traffic: 0.5 }, vehicles: { van: 'car' }, checkpoint: { at: 'spawn.default', vehicles: { van: 'car' } } },
    { id: 'home', do: 'halt', vehicle: 'van', seconds: 1, checkpoint: { in: 'van', vehicles: { van: 'car' } }, begin: { crates: { do: 'care', vehicle: 'van', kind: 'cargo', label: 'missions.meter.cargo', fail: 'missions.fail.cargo' } } },
  ],
  bonus: [{ clause: 'crates', least: 0.9, money: 25, text: 'missions.bonus.whole' }],
}, { id: 'carga', number: 2, chapter: 1, after: ['regresso'], pay: 10, police: 'calm', start: { at: 'far' }, vehicles: {}, steps: [{ id: 'morning', do: 'wait', seconds: 0.5, checkpoint: { at: 'far' } }] }];

const SAVED = async () => { const a = await rig(); await a.play(); void a.missions.start('regresso', { step: 'home' }); await a.go(8, () => a.missions.current?.state === 'play'); const kept = a.saves.at(-1); a.end(); return kept; };

async function rig(save, { list = DEMO, era } = {}) {
  const ground = Object.create(await provingGround()); ground.anchor = (id) => (PLACES[id] ? { id, y: 0, heading: 0, ...PLACES[id] } : null);
  const cards = []; const heat = { level: 0, floor: 0, clear() { this.level = 0; }, setFloor(n) { this.floor = n; } }; const police = { held: 0, suspend() { this.held++; return () => { this.held--; }; } }; let density = 1;
  const ui = { notify() {}, setObjective(o) { this.card = o; }, setMarker(id, m) { (this.markers ??= new Map()).set(id, m); }, setRoute() {}, subtitle() {}, postcard: (o) => new Promise((ok) => { cards.push({ o, ok }); }), addPage: (id, p) => { ui.page = p; return { refresh() {}, remove() {} }; } };
  const traffic = { density(k) { if (k !== undefined) density = k; return density; }, clearArea() {}, release() {} };
  const r = await playerRig({ given: ground, systems: { ui, heat, police, traffic } }); const { ctx } = r; ctx.time.clock = 12; ctx.game.phase = 'title'; const saves = []; ctx.game.autosave = () => { saves.push(JSON.parse(JSON.stringify({ m: missions.serialize(), e: economy.serialize() }))); return true; };
  // The vehicles were made without a scene and must not see this one.
  const view = Object.create(ctx); Object.assign(view, { scene: new Group(), gfx: { litMaterial: () => new MeshBasicMaterial(), registerMaterial: (m) => m, fovFor: (a) => a }, uiRoot: element(), flags: { dev: false } }); ctx.input.push = () => () => {}; ctx.input.releaseLock = () => {}; view.i18n = { register() {} }; if (era) view.era = era;
  const economy = createEconomy(view); economy.init(); ctx.systems.economy = economy; const missions = createMissions(view, { missions: list }); await missions.init(); ctx.systems.missions = missions; if (save) { economy.deserialize(save.e); missions.deserialize(save.m); }
  const told = []; for (const t of ['start', 'step', 'checkpoint', 'fail', 'pass', 'leave']) ctx.events.on('mission:' + t, (e) => told.push([t, e]));
  ctx.events.emit('game:ready', {}); const go = async (seconds, until = () => false) => { for (let t = 0; t < seconds; t += 0.1) { r.go(0.1, () => { missions.update(1 / 60); }); await null; await null; if (until()) return true; } return false; };
  const play = async () => { ctx.game.phase = 'play'; ctx.events.emit('core:play', {}); return go(6, () => missions.current?.state === 'play'); };
  return { ...r, missions, economy, ui, heat, police, cards, saves, told, go, play, density: () => density, async drive() { ctx.systems.player.enter(r.system.list.find((v) => v.missionKey === 'van'), { now: true }); await go(0.3); }, end() { missions.dispose(); r.end(); } };
}

test('a new game begins the story when it is played; every part of the way, the pay, and what is open then', async () => {
  const r = await rig(); await r.go(1); assert.equal(r.missions.current, null, 'not behind the title'); assert.ok(await r.play()); assert.equal(r.missions.current.step, 'walk'); assert.equal(r.police.held, 1);
  r.walk(0, -1); assert.ok(await r.go(12, () => r.missions.current?.step === 'van')); r.walk(0, 0, 0); assert.equal(r.heat.floor, 2); assert.equal(r.density(), 0.5); assert.equal(r.ui.card.title, 'missions.regresso.title');
  await r.drive(); assert.equal(r.missions.current.step, 'home'); assert.ok(await r.go(3, () => !r.missions.current)); assert.deepEqual(r.missions.done, ['regresso']); assert.equal(r.economy.money, 125); assert.deepEqual(r.missions.unlocked, ['safehouse']);
  assert.equal(r.police.held, 0); assert.equal(r.heat.floor, 0); assert.equal(r.density(), 1); assert.deepEqual(r.told.at(-1)[1], { id: 'regresso', seconds: r.told.at(-1)[1].seconds, money: 125, bonus: ['missions.bonus.whole'], unlocks: ['safehouse'] }); assert.equal(r.cards.at(-1).o.money, 125);
  await r.go(0.5); assert.deepEqual(r.missions.waiting, ['carga']); assert.ok(r.ui.markers.get('mission.carga')); assert.ok(r.ui.markers.get('home')); assert.deepEqual(r.missions.log().map((l) => l.state), ['done', 'open']); assert.ok(r.saves.length >= 4);
  // Once more: half the money, and it is not open twice.
  void r.missions.start('carga'); assert.ok(await r.go(8, () => r.missions.done.length === 2)); assert.equal(r.economy.money, 135); assert.equal(r.ui.page.rows().some((q) => q.id === 'carga-again'), true); void r.missions.start('carga'); await r.go(8, () => r.economy.money > 135); assert.equal(r.economy.money, 140); r.end();
});

test('fails: the card, then again from the checkpoint; or leave, and it waits as before', async () => {
  const r = await rig(); await r.play(); void r.missions.start('regresso', { step: 'home' }); assert.ok(await r.go(8, () => r.missions.current?.state === 'play')); assert.ok(r.player.vehicle);
  r.ctx.events.emit('vehicle:impact', { vehicle: r.player.vehicle, impulse: r.player.vehicle.mass * 40, other: { kind: 'static' } }); r.missions.update(1 / 60); assert.equal(r.missions.current.state, 'play', 'one crash, however hard, is not the end'); r.cmd['missions.fail']('missions.fail.cargo'); assert.equal(r.missions.current.state, 'failed'); assert.equal(r.cards.at(-1).o.reason, 'missions.fail.cargo');
  r.cards.at(-1).ok('retry'); assert.ok(await r.go(8, () => r.missions.current?.state === 'play')); assert.equal(r.missions.current.step, 'home'); r.cmd['missions.fail'](); r.cards.at(-1).ok('leave'); await r.go(0.5); assert.equal(r.missions.current, null); assert.equal(r.police.held, 0); assert.deepEqual(r.missions.waiting, ['regresso']); assert.equal(r.economy.money, 0); assert.ok(r.ui.markers.get('mission.regresso')); r.end();
});

test('calm: no patrols while nothing is wrong, all of them at an alert, and none are held back afterwards', async () => {
  const r = await rig(); await r.play(); r.cmd['missions.leave'](); await r.go(0.3); assert.equal(r.police.held, 0); r.cmd['missions.pass']('regresso');
  void r.missions.start('carga'); assert.equal(r.police.held, 1); r.heat.level = 1; await r.go(0.3); assert.equal(r.police.held, 0, 'they come'); r.heat.level = 0; await r.go(0.3); assert.equal(r.police.held, 1);
  assert.ok(await r.go(8, () => !r.missions.current)); await r.go(0.3); assert.equal(r.police.held, 0); r.end();
});

test('in hospital the card waits until he is out of it', async () => { const r = await rig(); await r.play(); r.ctx.events.emit('player:down', {}); await r.go(0.3); assert.equal(r.missions.current.state, 'failed'); assert.equal(r.cards.length, 0); r.ctx.events.emit('player:respawn', {}); await r.go(0.2); assert.equal(r.cards.length, 1); r.end(); });

test('a save under way goes on at the last checkpoint, in the vehicle; unknown versions are refused', async () => {
  const a = await rig(); a.economy.add(7, 'test'); await a.play(); void a.missions.start('regresso', { step: 'home' }); await a.go(8, () => a.missions.current?.state === 'play'); const kept = a.saves.at(-1); a.end(); assert.equal(kept.m.now.step, 'home'); assert.ok(JSON.stringify(kept).length < 1200);
  const b = await rig(kept); assert.equal(b.economy.money, 7); assert.ok(await b.play()); assert.equal(b.missions.current.step, 'home'); assert.equal(b.player.vehicle.missionKey, 'van'); assert.deepEqual(b.missions.serialize().now, kept.m.now); assert.throws(() => b.missions.deserialize({ v: 9 })); b.missions.deserialize({ v: 1, done: { nothing: {} }, now: { id: 'gone', step: 'x' } }); assert.deepEqual(b.missions.done, []); b.end();
});

test('wallet: adds, spends only what is there unless forced, tells everybody, is saved', () => {
  const told = []; const ctx = { events: { emit: (t, e) => told.push([t, e]) } }; const w = createEconomy(ctx); assert.equal(w.add(120, 'mission'), 120); assert.equal(w.can(121), false); assert.equal(w.spend(200, 'car'), false); assert.equal(w.money, 120); assert.equal(w.spend(20, 'paint'), true); assert.equal(w.spend(500, { reason: 'fine', force: true }), false); assert.equal(w.money, 0);
  assert.deepEqual(told.map(([, e]) => [e.money, e.delta, e.reason]), [[120, 120, 'mission'], [100, -20, 'paint'], [0, -100, 'fine']]); assert.throws(() => w.add(NaN), RangeError); assert.throws(() => w.spend(-1), RangeError); w.add(33); const v = createEconomy(ctx); v.deserialize(w.serialize()); assert.equal(v.money, 33); assert.throws(() => v.deserialize({ v: 2 }));
});

test('a place that does not load at once is tried again, behind the black', async () => {
  const r = await rig(); const real = r.ctx.world.loadTile; let refused = 0; const { warn } = console; console.warn = () => {};
  try { r.ctx.world.loadTile = (...a) => (refused++ < 2 ? Promise.reject(new Error('no network')) : real?.call(r.ctx.world, ...a) ?? Promise.resolve()); await r.play(); await r.go(6, () => r.missions.current?.state === 'play'); } finally { console.warn = warn; r.ctx.world.loadTile = real; }
  assert.equal(refused >= 3, true, String(refused)); assert.equal(r.missions.current.step, 'walk'); assert.equal(r.missions.current.state, 'play'); r.end();
});

test('a save written while a continued mission is still loading keeps the checkpoint', async () => {
  const kept = await SAVED(); const r = await rig(kept); assert.deepEqual(r.missions.serialize().now, kept.m.now, 'behind the title'); r.ctx.game.phase = 'play'; r.ctx.events.emit('core:play', {});
  assert.equal(r.missions.current.state, 'wait'); assert.deepEqual(r.missions.serialize().now, kept.m.now); await r.go(0.2); assert.deepEqual(r.missions.serialize().now, kept.m.now); assert.ok(await r.go(6, () => r.missions.current?.state === 'play')); assert.equal(r.missions.current.step, 'home'); r.end();
});

test('the place of a checkpoint cannot be loaded: the checkpoint is kept and he is asked; again when the net is back, or given up', async () => {
  const kept = await SAVED(); const { warn } = console; console.warn = () => {};
  try {
    const r = await rig(kept); const real = r.ctx.world.loadTile; const off = () => Promise.reject(new Error('no network')); r.ctx.world.loadTile = off; r.ctx.game.phase = 'play'; r.ctx.events.emit('core:play', {});
    assert.ok(await r.go(15, () => r.cards.length === 1)); assert.equal(r.missions.current, null); assert.equal(r.cards[0].o.reason, 'missions.fail.place'); assert.equal(r.cards[0].o.failed, true); assert.deepEqual(r.missions.serialize().now, kept.m.now); await r.go(1); assert.equal(r.cards.length, 1); assert.equal(r.police.held, 0);
    r.cards[0].ok('retry'); assert.ok(await r.go(15, () => r.cards.length === 2)); assert.deepEqual(r.missions.serialize().now, kept.m.now);
    r.ctx.world.loadTile = real; r.cards[1].ok('retry'); assert.ok(await r.go(6, () => r.missions.current?.state === 'play')); assert.equal(r.missions.current.step, 'home');
    // The same when he goes back to the checkpoint in the middle of a game.
    r.ctx.world.loadTile = off; void r.missions.retry(); assert.ok(await r.go(15, () => r.cards.length === 3)); assert.equal(r.missions.serialize().now.step, 'home'); r.cards[2].ok('leave'); await r.go(0.5); assert.equal(r.missions.serialize().now, undefined); assert.deepEqual(r.missions.waiting, ['regresso']); assert.ok(r.ui.markers.get('mission.regresso')); r.ctx.world.loadTile = real;
    assert.equal(r.errors.splice(0).filter((e) => e.includes('no network')).length, 3, 'each reported once'); r.end();
  } finally { console.warn = warn; }
});

test('the card of a success tells the time, always, and what was asked beside it, met or missed', async () => {
  const r = await rig(); await r.play(); void r.missions.start('regresso', { step: 'home' }); await r.go(8, () => !r.missions.current); const { o } = r.cards.at(-1); assert.deepEqual(o.lines, ['missions.card.both', 'missions.unlock.safehouse']); assert.match(o.vars.time, /^\d+:\d\d$/); assert.equal(o.vars.bonus, 'missions.card.met'); assert.equal(o.money, 125);
  void r.missions.start('regresso', { step: 'home' }); await r.go(8, () => r.missions.current?.state === 'play'); r.ctx.events.emit('vehicle:impact', { vehicle: r.player.vehicle, impulse: r.player.vehicle.mass * 40, other: { kind: 'static' } }); await r.go(8, () => !r.missions.current); const two = r.cards.at(-1).o; assert.deepEqual(two.lines, ['missions.time', 'missions.card.bonus'], 'nothing new to open'); assert.equal(two.vars.bonus, 'missions.card.missed'); assert.equal(two.money, 50); r.end();
});

test('another save in the same page: nothing of the old game stays', async () => {
  const r = await rig(); await r.play(); r.missions.leave(); r.cmd['missions.pass']('regresso'); await r.go(0.5); assert.ok(r.ui.markers.get('home')); assert.ok(r.ui.markers.get('mission.carga'));
  r.missions.deserialize({ v: 1, done: {} }); await r.go(1); assert.deepEqual(r.missions.waiting, ['regresso']); assert.deepEqual(r.cmd['missions.offers']().map((q) => q.id), ['regresso']); assert.equal(r.ui.markers.get('home'), null); assert.equal(r.ui.markers.get('mission.carga'), null); assert.deepEqual(r.missions.unlocked, []);
  // Also in the middle of a mission.
  void r.missions.start('regresso'); await r.go(6, () => r.missions.current?.state === 'play'); r.missions.deserialize({ v: 1, done: { regresso: {} } }); assert.equal(r.missions.current, null); assert.equal(r.police.held, 0); await r.go(0.5); assert.ok(r.ui.markers.get('home')); assert.deepEqual(r.cmd['missions.offers']().map((q) => q.id), ['carga']); r.end();
});

// ---- the saga ------------------------------------------------------------------------------------------

const PAST = [...DEMO,
  { id: 'vespera', number: 1, chapter: 1, part: 1, lead: 'street', date: '1987-06-12', after: [], pay: 5000, police: false, start: { at: 'spawn.default', auto: true }, fails: { struck: 'missions.vespera.fail.struck' }, vehicles: {}, steps: [{ id: 'phone', do: 'wait', seconds: 1, flags: { stop: 'ran' }, checkpoint: { at: 'spawn.default' } }], radio: ['pirata.van'] },
  { id: 'latas', number: 2, chapter: 1, part: 1, lead: 'street', date: '1988-11-04', after: ['vespera'], pay: 6000, closes: true, start: { at: 'far' }, vehicles: {}, steps: [{ id: 'tins', do: 'wait', seconds: 1, flags: { aviso: 'warn' }, checkpoint: { at: 'far' } }] }];
/** The year as `era` tells it, where nothing was built in between: only the date changes. */
const calendar = () => ({ part: 5, year: 2026, month: 6, day: 22, sets: [], get currency() { return this.part === 1 ? 'PTE' : 'EUR'; }, written: () => '', dress: { hidden: new Set() }, async set(d) { this.sets.push(d); if (d === 5) { Object.assign(this, { part: 5, year: 2026, month: 6, day: 22 }); return false; } const [year, month, day] = (d === 1 ? '1987-06-12' : d).split('-').map(Number); Object.assign(this, { year, month, day, part: year < 1990 ? 1 : 5 }); return false; } });

test('the saga: from today to 1987 and back; a purse for each story, the date at each mission, flags, debt, marbles, the end of the part; all of it in the save', async () => {
  const era = calendar(); const r = await rig(undefined, { list: PAST, era }); await r.play(); r.missions.leave(); r.economy.add(640, 'test'); await r.go(0.3); assert.deepEqual(r.missions.waiting, ['regresso']); assert.equal(r.missions.serialize().saga, undefined, 'the save of the present is the one it was'); assert.deepEqual(r.missions.log().map((l) => l.id), ['regresso', 'carga']);
  void r.missions.saga.begin('street', 1); assert.ok(await r.go(8, () => r.missions.current?.id === 'vespera' && r.missions.current.state === 'play')); assert.equal(era.part, 1); assert.equal(r.economy.money, 0); assert.equal(r.economy.currency, 'PTE'); assert.equal(r.missions.saga.debt, 1500);
  assert.ok(await r.go(8, () => !r.missions.current)); assert.equal(r.economy.money, 5000); assert.deepEqual(r.missions.flags, { 'vespera.stop': 'ran' }); assert.equal(r.missions.saga.marbles, 2); await r.go(0.3); assert.deepEqual(r.missions.waiting, ['latas']); assert.deepEqual(r.missions.log().map((l) => l.id), ['vespera', 'latas']);
  const spoken = []; r.ctx.events.on('speech', (e) => spoken.push(e)); r.cards.at(-1).ok('done'); await r.go(0.3); assert.equal(spoken[0].key, 'dialogue.vespera.pirata.van'); assert.equal(spoken[0].through, 'radio'); assert.equal(spoken[0].speaker, 'missions.who.pirata_radio');
  void r.missions.start('latas'); assert.ok(await r.go(8, () => r.missions.current?.state === 'play')); assert.deepEqual([era.year, era.month, era.day], [1988, 11, 4]); assert.ok(await r.go(8, () => !r.missions.current)); assert.equal(r.missions.saga.debt, 1200); assert.equal(r.missions.saga.marbles, 3, 'and one whatever he chose'); assert.deepEqual(r.missions.saga.finished(), [1]); assert.deepEqual(r.cards.at(-1).o.lines, ['missions.card.debt', 'missions.card.marbles']);
  assert.equal(r.missions.saga.stance('fortunata'), 'cold'); assert.equal(r.missions.saga.flag('nevoeiro.paga'), 'suitcase'); assert.equal(r.missions.saga.chose('nevoeiro.paga'), false); const kept = JSON.parse(JSON.stringify({ m: r.missions.serialize(), e: r.economy.serialize() })); assert.equal(kept.m.saga.leads.street.purses[5].money, 640);
  assert.ok(r.ui.page.rows().some((q) => q.id === 'saga-today')); void r.missions.saga.begin('street', 5); assert.ok(await r.go(8, () => era.part === 5)); await r.go(0.5); assert.equal(r.economy.money, 640); assert.equal(r.economy.currency, 'EUR'); assert.deepEqual(r.missions.waiting, ['regresso']); r.missions.leave(); r.end();
  const past = calendar(); await past.set('1988-11-04'); const b = await rig(kept, { list: PAST, era: past }); assert.equal(b.missions.saga.debt, 1200); assert.deepEqual(b.missions.flags, { 'vespera.stop': 'ran', 'latas.aviso': 'warn' }); assert.deepEqual(b.missions.done, ['vespera', 'latas']); assert.equal(b.economy.money, 11000); b.missions.deserialize({ v: 1, done: {} }); assert.equal(b.missions.saga.begun, false, 'a new game'); b.end();
});

test('the saga in free roam is a trial: offers follow one another, today has none; the year alone begins no story', async () => {
  const era = calendar(); const r = await rig(undefined, { list: PAST, era }); r.ctx.game.roaming = true; r.ctx.game.phase = 'play'; r.ctx.events.emit('core:play', {}); await r.go(0.5); assert.equal(r.missions.current, null); assert.deepEqual(r.cmd['missions.offers'](), []); await era.set(1); await r.go(0.3); assert.deepEqual(r.missions.waiting, [], 'the year alone tells no story'); await era.set(5);
  const rows = r.ui.page.rows(); assert.deepEqual(rows.filter((q) => q.id?.startsWith('saga')).map((q) => q.id), ['saga', 'saga-trial', 'saga-begin', 'saga-vespera', 'saga-latas']); rows.find((q) => q.id === 'saga-begin').run(); assert.ok(await r.go(8, () => r.missions.current?.id === 'vespera')); assert.equal(r.missions.saga.trial, true); assert.ok(await r.go(8, () => !r.missions.current)); await r.go(0.3); assert.deepEqual(r.cmd['missions.offers']().map((q) => q.id), ['latas']);
  // Another answer from the beginning; one mission by itself.
  rows.find((q) => q.id === 'saga-begin').run(); await r.go(0.3); assert.deepEqual(r.missions.done, []); assert.equal(r.missions.saga.marbles, 0); r.missions.leave(); rows.find((q) => q.id === 'saga-latas').run(); assert.ok(await r.go(8, () => r.missions.current?.id === 'latas')); r.missions.leave();
  await assert.rejects(r.missions.saga.begin('badge', 1), RangeError); await era.set(5); await r.go(0.3); assert.deepEqual(r.cmd['missions.offers'](), []); r.end();
});

test('somebody on foot is struck: the end where the mission has words for it, and only when it was he', async () => {
  const era = calendar(); const r = await rig(undefined, { list: PAST, era }); await r.play(); const hit = (o = {}) => r.ctx.events.emit('crime', { kind: 'hitAndRun', x: 0, z: 0, severity: 2, witnessed: false, ...o }); await r.go(0.2); hit(); assert.equal(r.missions.current.state, 'play', 'not in the present'); void r.missions.saga.begin('street', 1); await r.go(8, () => r.missions.current?.id === 'vespera' && r.missions.current.state === 'play');
  hit({ npc: true }); hit({ witnessed: true }); hit({ kind: 'gunfire' }); hit({ by: {} }); assert.equal(r.missions.current.state, 'play'); hit(); assert.equal(r.missions.current.state, 'failed'); assert.equal(r.cards.at(-1).o.reason, 'missions.vespera.fail.struck'); r.end();
});
