/** The acquaintances: who is about, the talk, every verb of the favours, what they remember, what they give, saving. Stand-ins for the town (`activities.stand-in.mjs`). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACQUAINTANCES } from '../../src/content/acquaintances.js';
import { blank, during, nextFavour, topic } from '../../src/gameplay/activities/locals.js';
import { tierRow } from '../../src/gameplay/activities/tiers.js';
import { rig } from './activities.stand-in.mjs';

const byId = Object.fromEntries(ACQUAINTANCES.map((a) => [a.id, a]));
/** Beside somebody, at an hour of his. */
const beside = async (id, o = {}) => { const a = byId[id]; const r = rig({ clock: a.hours ? (a.hours[0] + 1) % 24 : 12, ...o }); r.system.update(0.01); r.cmd['activities.next'](1e6); const at = r.ctx.world.anchor(a.at.anchor); r.stand(at.x + a.at.right + 40, at.z); await r.go(1); const l = r.cmd['activities.locals']().here.get(id); assert.ok(l, id + ' is there'); r.by(l.actor.position); await r.go(0.1); return { r, l, a, k: () => r.system.people().find((p) => p.id === id) }; };
const talk = async (r, answer) => { await r.use('talk'); await r.go(0.2); const q = r.town.card.asked; await r.answer(answer); return q; };

test('hours, over midnight too; how many are about by tier', () => {
  assert.ok(during([22, 4], 23)); assert.ok(during([22, 4], 1)); assert.ok(!during([22, 4], 12)); assert.ok(during(undefined, 3)); assert.ok(during([8, 12], 8)); assert.ok(!during([8, 12], 12)); assert.equal(tierRow('low', true).locals, 1); assert.equal(tierRow('high', false, 2).people, 0); assert.ok(tierRow('high', false, 1).cars < tierRow('high', false).cars);
});

test('what a talk is about follows from what he remembers', () => {
  const who = byId.odete; const k = blank(); assert.deepEqual([topic(who, k, {}).kind, topic(who, k, {}).text], ['favour', 'activities.who.odete.hello']); assert.equal(topic(who, k, { heat: 1 }).kind, 'alert'); assert.equal(topic(who, k, { busy: true }).kind, 'busy'); k.met = true; assert.equal(topic(who, k, {}).text, 'activities.who.odete.again'); k.failed = true; assert.equal(topic(who, k, {}).text, 'activities.failed'); k.hurt = 1; assert.equal(topic(who, k, {}).kind, 'angry');
  Object.assign(k, { hurt: 0, failed: false, done: ['tray'], next: 40 }); assert.equal(topic(who, k, { now: 39 }).kind, 'old'); assert.equal(topic(who, k, { now: 41 }).favour.id, 'cinnamon'); k.done.push('cinnamon'); assert.equal(topic(who, k, { now: 41 }).kind, 'choice'); k.done.push('recipe'); assert.deepEqual([topic(who, k, {}).kind, topic(who, k, {}).perk], ['perk', 'meal']); assert.equal(nextFavour(who, k), null);
  const ines = { ...blank(), met: true, done: ['kit', 'shift', 'boots'], day: 4 }; assert.equal(topic(byId.ines, ines, { day: 4 }).kind, 'old', 'once a day'); assert.equal(topic(byId.ines, ines, { day: 5 }).perk, 'patch'); const h = { ...blank(), met: true, done: ['padlock', 'van'] }; assert.equal(topic(byId.horacio, h, { heat: 2 }).perk, 'hide');
});

test('deliver: met, asked, carried, paid, remembered; then no; then too late', async () => {
  const { r, a, k } = await beside('odete'); const q = await talk(r, 'yes'); assert.equal(q.text, 'activities.who.odete.hello'); assert.equal(q.more, 'activities.who.odete.f.tray.ask'); assert.ok(q.answers.length <= 2); assert.ok(r.told.some((e) => e[0] === 'acquaintance:met' && e[1].id === 'odete')); assert.equal(r.system.active().id, 'odete.tray'); await r.go(0.3); assert.equal(r.ui.card.text, 'activities.do.deliver'); assert.ok(r.ui.card.timer > 0);
  let g = r.cmd['activities.favour']().goal(); r.stand(g.x + 60, g.z); await r.go(1); g = r.cmd['activities.favour']().goal(); r.stand(g.x + 1, g.z); await r.use('give'); assert.deepEqual(r.told.at(-1), ['acquaintance:favour', { id: 'odete', favour: 'tray', outcome: 'done' }]); assert.equal(r.economy.money, 230); assert.equal(k().done, 1); assert.equal(r.system.active(), null); assert.equal(r.items.filter((o) => String(o.prompt.key).endsWith('give')).length, 0);
  const l = r.cmd['activities.locals'](); l.of('odete').next = 0; void a; l.begin('odete', 'cinnamon'); await r.go(200, () => r.system.active() !== null); assert.equal(r.told.filter((e) => e[0] === 'acquaintance:favour').at(-1)[1].outcome, 'late'); assert.ok(l.of('odete').failed);
});

test('drive: he comes along and is not at his place for a while', async () => {
  const { r, l, k } = await beside('amparo'); await talk(r, 'yes'); assert.equal(r.system.active().id, 'amparo.home'); r.sit(r.car('hatch_a', l.actor.position.x + 3, l.actor.position.z)); await r.go(1); assert.equal(l.actor.vehicle, r.player.vehicle); r.player.vehicle.at(900, 200); await r.go(1); assert.equal(k().done, 1); assert.ok(l.actor.released); assert.equal(r.economy.money, 245);
});

test('follow: at a distance it is well, near is noticed, far is lost', async () => {
  for (const [far, outcome] of [[25, 'done'], [3, 'seen'], [100, 'lost']]) { const { r } = await beside('baltazar'); const locals = r.cmd['activities.locals'](); locals.begin('baltazar', 'shadow'); await r.go(3); const mark = r.people.find((p) => p.name === 'activities.someone'); assert.ok(mark); await r.go(260, () => { r.stand(mark.position.x + far, mark.position.z); return r.system.active() !== null; }); assert.equal(r.told.filter((e) => e[0] === 'acquaintance:favour').at(-1)[1].outcome, outcome); }
});

test('find: something lies there, warm and hot, and back with it', async () => {
  const { r, l } = await beside('valdemar'); await talk(r, 'yes'); const f = r.cmd['activities.favour'](); const a = r.ctx.world.anchor('meet.sprint_start'); r.stand(a.x + 70, a.z); await r.go(1); const thing = [...r.town.things.list][0]; assert.ok(thing); assert.ok(Math.hypot(thing.x - a.x, thing.z - a.z) <= 36); r.stand(thing.x + 5, thing.z); await r.go(0.5); assert.equal(f.hud()[1]?.warm ?? f.hud().vars.warm, 'activities.warm.hot'); r.stand(thing.x + 1, thing.z); await r.use('pick'); assert.equal(f.hud().text, 'activities.do.bringBack'); r.stand(l.home.x + 1, l.home.z); await r.use('give'); assert.equal(r.economy.money, 230);
});

test('time and bring: there by any means; the right kind, in one piece, left where he stands', async () => {
  let { r } = await beside('mirita'); r.cmd['activities.locals']().begin('mirita', 'straggler'); await r.go(0.3); const b = r.ctx.world.anchor('meet.boca'); r.stand(b.x, b.z); await r.go(0.3); assert.equal(r.economy.money, 245);
  const q = await beside('gina'); r = q.r; const l = r.cmd['activities.locals'](); l.begin('gina', 'coupe'); const wrong = r.car('van_a', q.l.home.x + 5, q.l.home.z); r.sit(wrong); await r.go(0.5); r.out(); await r.go(0.5); assert.ok(r.system.active()); const v = r.car('coupe_a', q.l.home.x + 5, q.l.home.z); v.state.health = 0.4; r.sit(v); await r.go(0.5); r.out(); await r.go(0.5); assert.ok(r.system.active(), 'too battered'); v.state.health = 0.9; await r.go(0.5); assert.equal(r.system.active(), null); assert.equal(r.economy.money, 420); assert.equal(v.owner, 'activities');
});

test('what knowing them gives', async () => {
  const friend = async (id, o) => { const q = await beside(id, o); const k = q.r.cmd['activities.locals']().of(id); Object.assign(k, { met: true, done: q.a.favours.map((f) => f.id) }); return q; };
  let { r } = await friend('odete'); assert.ok((await talk(r, 'perk')).answers.length === 2); assert.equal(r.player.health, 100); ({ r } = await friend('ines')); await talk(r, 'perk'); await talk(r, 'bye'); assert.equal(r.town.card.asked, null); ({ r } = await friend('baltazar')); await talk(r, 'perk'); assert.equal(r.player.armour, 60);
  ({ r } = await friend('amparo')); assert.ok(r.system.perk('casino')); assert.ok(!r.system.perk('boat')); ({ r } = await friend('horacio')); r.heat.level = 2; await talk(r, 'perk'); assert.equal(r.heat.hidden, true); await r.go(50); assert.equal(r.heat.hidden, false); ({ r } = await friend('celeste')); await talk(r, 'perk'); assert.ok(r.cmd['activities.state']().wait <= 2);
  const q = await friend('ruivo'); r = q.r; const v = r.car('hatch_a', q.l.home.x + 6, q.l.home.z); v.color = 0x1F4C86; r.player.lastVehicle = v; await talk(r, 'perk'); assert.ok(!v.alive); assert.equal(r.economy.money, 160); assert.ok(r.heat.sprayed); assert.notEqual(r.cars.at(-1).color, 0x1F4C86);
  const g = await friend('valdemar'); r = g.r; const car = r.car('classic_a', g.l.home.x + 6, g.l.home.z); car.color = 7; r.player.lastVehicle = car; await talk(r, 'perk'); assert.deepEqual(r.system.serialize().garage.valdemar, { type: 'classic_a', color: 7, health: 1, plate: undefined }); assert.equal(car.owner, 'activities');
  ({ r } = await friend('adelino')); await talk(r, 'perk'); const t = r.ctx.world.anchor('meet.beach_tamariz'); assert.equal(r.player.position.x, t.x);
});

test('they remember a blow, and forgive it once; money is needed for that', async () => {
  const { r, l, k } = await beside('dulce'); r.ctx.events.emit('ped:knockdown', { ped: l.actor.ped, by: r.player }); assert.ok(k().hurt); let q = await talk(r, 'bye'); assert.equal(q.text, 'activities.angry'); r.economy.money = 5; await talk(r, 'sorry'); assert.ok(k().hurt); r.economy.money = 50; await talk(r, 'sorry'); assert.ok(!k().hurt); assert.equal(r.economy.money, 30); q = await talk(r, 'later'); assert.equal(q.more, 'activities.who.dulce.f.rolls.ask');
  const m = await beside('dulce'); m.r.ctx.events.emit('ped:knockdown', { ped: m.l.actor.ped, by: { some: 'officer' } }); assert.ok(!m.k().hurt);
});

test('saved by id, and what is spoilt or from elsewhere is left out', async () => {
  const { r } = await beside('odete'); await talk(r, 'yes'); const save = JSON.parse(JSON.stringify(r.system.serialize())); assert.equal(save.v, 1); assert.equal(save.now, 'odete'); assert.ok(JSON.stringify(save).length < 600);
  save.known.odete.done = ['tray', 'tray', 'nothing']; save.known.nobody = { met: true }; save.garage = { quim: { type: 'moto_a', color: 3, plate: 'X', health: 0.5 }, nobody: {} }; const s = rig({ save }); const p = s.system.people().find((q) => q.id === 'odete'); assert.ok(p.met); assert.equal(p.done, 1); assert.equal(s.system.active(), null, 'the favour waits at the one who asked'); assert.ok(s.markers.has('who.odete') || s.cmd['activities.locals']().shown.has('odete')); assert.equal(s.system.serialize().garage.quim.type, 'moto_a'); assert.ok(!('nobody' in s.system.serialize().known));
  assert.throws(() => s.system.deserialize({ v: 2 })); s.system.deserialize({ v: 1 }); assert.deepEqual(s.system.serialize().known, {}); s.system.dispose(); assert.equal(s.items.length, 0);
});

test('the page of the menu, and what missions may call', async () => {
  const { r } = await beside('odete'); assert.equal(r.ui.page.rows().length, 1); await talk(r, 'later'); const rows = r.ui.page.rows(); assert.ok(rows.some((q) => q.id === 'odete-show')); rows.find((q) => q.id === 'odete-show').run(); assert.ok(r.markers.has('who.odete')); await assert.rejects(() => r.system.start('nothing')); await assert.rejects(() => r.system.start('odete.nothing')); assert.equal(await r.system.start('odete.tray'), true); r.system.end('snatch'); assert.ok(r.system.active()); r.system.end(); assert.equal(r.system.active(), null);
  r.ctx.systems.missions = { current: { id: 'x' } }; r.ctx.events.emit('mission:start', {}); const q = await talk(r, 'bye'); assert.equal(q.text, 'activities.busy');
});
