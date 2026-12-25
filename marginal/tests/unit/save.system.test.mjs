/** save on the real `Game`, player, vehicles and physics, on a plain: triggers, opening a save and a new game in the running game, spoilt and older parts, size. No page. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Game } from '../../src/core/game.js';
import { createStorage } from '../../src/core/storage.js';
import { MISSIONS } from '../../src/content/missions/index.js';
import { WEAPONS } from '../../src/content/weapons.js';
import createEconomy from '../../src/gameplay/economy/index.js';
import createSave from '../../src/gameplay/save.js';
import { createFakeHost } from '../../src/gameplay/save/fake.js';
import { fresh } from '../../src/gameplay/save/place.js';
import { MOST, sizes } from '../../src/gameplay/save/format.js';
import { MANIFEST } from '../../src/systems.manifest.js';
import { REGISTRY } from '../../src/systems.registry.js';
import { playerRig, provingGround } from '../lib/player-rig.mjs';

const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
const PLACES = { 'spawn.default': { x: 0, z: 0, heading: 1 }, 'venue.mare_store': { x: 30, z: 0, heading: 0 } };

/** The browser that lasts from one page to the next. */
const browser = (map = new Map()) => ({ map, open: () => ({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) }) });

async function rig({ disk = browser(), denied = false, claude } = {}) {
  const given = Object.create(await provingGround()); given.anchor = (id) => (PLACES[id] ? { id, y: given.heightAt(PLACES[id].x, PLACES[id].z), ...PLACES[id] } : null);
  const r = await playerRig({ given }); const { ctx } = r; const old = ctx.game; const jobs = [];
  Object.assign(ctx, { storage: createStorage(denied ? () => null : disk.open), scheduler: { add(fn) { jobs.push(fn); return Promise.resolve(); } }, i18n: { lang: 'en', register() {}, number: String }, flags: { test: true }, uiRoot: null });
  ctx.time.clock = 9; ctx.time.day = 1;
  const game = new Game(ctx, null); game._subject = old.subject; game.start = old.start; game.phase = 'title'; game.teleport = (x, z, h, y) => old.teleport(x, z, h, y ?? given.heightAt(x, z)); ctx.game = game;
  const notes = []; ctx.events.on('ui:notify', (n) => notes.push(n.text));
  const errors = []; ctx.debug.error = (...a) => errors.push(a);
  const missions = { data: { v: 1, done: {} }, started: [], current: null, get unlocked() { return this.data.done.regresso ? ['safehouse'] : []; }, leave() { this.current = null; }, start(id, o) { this.started.push([id, o]); return Promise.resolve(); }, serialize() { return this.data; }, deserialize(d) { if (d.v !== 1) throw new Error('version'); this.data = d; } };
  const environment = { serialize: () => ({ v: 1, clock: ctx.time.clock, day: ctx.time.day }), deserialize(d) { ctx.time.clock = d.clock; ctx.time.day = d.day; } };
  const heat = { level: 0, clear() { this.level = 0; } };
  const economy = createEconomy(ctx); economy.init();
  // In registry order, as core puts them there.
  Object.assign(ctx.systems, { environment, heat, missions, economy });
  if (claude) globalThis.window = { claude }; else delete globalThis.window;
  const save = createSave(ctx); save.init(); ctx.systems.save = save;
  delete globalThis.window;
  const boot = game.loadSave(); if (boot) game.applySave(boot);
  ctx.events.emit('game:ready', {}); await settle();
  const go = async (s) => { for (let i = 0; i < s * 4; i++) { r.go(1 / 60); save.update(0.25); save.frame(0.25); for (const job of jobs.splice(0)) job(); await settle(); } };
  return { ...r, sim: r.go, disk, game, save, missions, heat, economy, notes, errors, go, play() { game.phase = 'play'; ctx.events.emit('core:play', {}); }, stored: (k = 'auto') => ctx.storage.get('save.' + k), end() { save.dispose(); r.end(); } };
}

test('autosave: soon after Play, then every minute of play; not under an alert, not in a mission; its end is saved', async () => {
  const r = await rig(); await r.go(70); assert.equal(r.stored(), undefined, 'not behind the title');
  r.play(); await r.go(3); const first = r.stored(); assert.ok(first);
  let writes = 0; r.ctx.events.on('save:done', () => writes++);
  await r.go(55); assert.equal(writes, 0); await r.go(8); assert.equal(writes, 1);
  r.heat.level = 2; await r.go(90); assert.equal(writes, 1); r.heat.level = 0; await r.go(2); assert.equal(writes, 2);
  r.missions.current = { id: 'regresso' }; await r.go(90); assert.equal(writes, 2); r.cmd['save.leave'](); assert.equal(writes, 2, 'the page is closed in the middle of a mission: its checkpoint counts');
  r.missions.current = null; r.ctx.events.emit('mission:pass', {}); await r.go(1.5); assert.equal(writes, 3);
  r.heat.level = 3; r.cmd['save.leave'](); assert.equal(writes, 4, 'closed under an alert');
  assert.deepEqual(r.errors, []); r.end();
});

test('by hand: only at the store once it is his; into a slot of its own', async () => {
  const r = await rig(); r.play(); assert.equal(r.save.cannot, 'locked'); assert.equal(r.save.save(), false);
  r.missions.data = { v: 1, done: { regresso: { seconds: 1 } } }; assert.equal(r.save.cannot, 'away');
  r.cmd['player.place'](30, 3, 0); assert.equal(r.save.cannot, null);
  r.heat.level = 1; assert.equal(r.save.cannot, 'heat'); r.heat.level = 0;
  r.economy.add(500); assert.equal(r.save.save(), true); assert.equal(r.stored('1').systems.economy.money, 500); assert.ok(r.notes.includes('save.done'));
  assert.equal(r.save.slots[1].missions, 1);
  // Later that day he opens it again.
  r.economy.add(1); r.cmd['player.place'](5, 5, 0); r.player.hurt(30); r.ctx.time.clock = 20;
  assert.equal(await r.save.load('1'), true); assert.equal(r.economy.money, 500); assert.equal(r.ctx.time.clock, 9); assert.equal(r.player.health, 100);
  assert.ok(Math.hypot(r.player.position.x - 30, r.player.position.z - 3) < 0.5); assert.equal(r.ctx.time.paused, false);
  await assert.rejects(r.save.load('7'), RangeError); assert.deepEqual(r.errors, []); r.end();
});

test('opened in the running game: his vehicle, the one he left, the checkpoint of a mission', async () => {
  const r = await rig(); r.play();
  const v = r.system.spawn('hatch_a', { x: 8, z: -20, heading: 1, color: 0x27456E }); r.physics?.sync?.(); r.player.enter(v, { now: true }); r.sim(0.5);
  const driving = JSON.parse(JSON.stringify(r.game.buildSave())); assert.equal(driving.systems.player.vehicle.type, 'hatch_a');
  r.player.leave(); r.sim(3); assert.ok(!r.player.vehicle); const walking = JSON.parse(JSON.stringify(r.game.buildSave())); assert.equal(walking.systems.player.left.type, 'hatch_a');
  r.cmd['player.place'](0, 40, 0);
  driving.systems.missions = { v: 1, done: {}, now: { id: 'carga', step: 'layby', bag: { seconds: 4 } } };
  const spawns = []; r.ctx.events.on('player:spawn', (e) => spawns.push(e));
  r.ctx.storage.set('save.1', driving); assert.equal(await r.save.load('1'), true); await r.go(1);
  assert.equal(r.player.vehicle?.type, 'hatch_a'); assert.equal(r.player.vehicle.color, 0x27456E); assert.ok(Math.hypot(r.player.position.x - 8, r.player.position.z + 20) < 1.5);
  assert.equal(r.system.list.length, 1, 'the other one is gone'); assert.equal(spawns.length, 1);
  assert.deepEqual(r.missions.started, [['carga', { step: 'layby', bag: { seconds: 4 } }]]); assert.equal(r.missions.data.now, undefined);
  r.ctx.storage.set('save.1', walking); assert.equal(await r.save.load('1'), true); await r.go(1);
  assert.ok(!r.player.vehicle); assert.equal(r.player.lastVehicle?.type, 'hatch_a', 'still his'); assert.equal(r.system.list.length, 1);
  assert.ok(Math.hypot(r.player.position.x - walking.systems.core.x, r.player.position.z - walking.systems.core.z) < 0.5);
  assert.deepEqual(r.told.filter(([t]) => t === 'crime'), []); assert.deepEqual(r.errors, []); r.end();
});

test('a new game without a reload: from Continue behind the title', async () => {
  const disk = browser(); const a = await rig({ disk }); a.play(); a.economy.add(900); a.missions.data = { v: 1, done: { regresso: {} } }; a.ctx.time.clock = 23; a.cmd['player.place'](30, 3, 0); a.player.hurt(50); a.save.save(); a.end();
  const b = await rig({ disk }); assert.equal(b.economy.money, 900); assert.equal(b.ctx.time.clock, 23);
  assert.equal(await b.save.reset(), true); assert.equal(b.economy.money, 0); assert.deepEqual(b.missions.data.done, {}); assert.equal(b.ctx.time.clock, 9); assert.equal(b.player.health, 100);
  assert.ok(Math.hypot(b.player.position.x, b.player.position.z) < 0.5); assert.equal(b.stored(), undefined); assert.ok(b.stored('1'), 'his own slot stays');
  b.play(); await b.go(4); assert.equal(b.stored().systems.economy.money, 0); assert.deepEqual(b.errors, []); b.end();
});

test('spoilt and too new parts are left out with one notice, older ones migrate', async () => {
  const disk = browser(); const a = await rig({ disk }); a.play(); a.economy.add(50); a.cmd['save.now']();
  assert.equal(a.cmd['save.corrupt']('player'), true); a.cmd['save.corrupt']('economy'); a.end();
  const warn = console.warn; console.warn = () => {};
  const b = await rig({ disk }); console.warn = warn;
  assert.deepEqual(b.notes, ['core.save.partial']); assert.equal(b.economy.money, 0); assert.equal(b.player.health, 100); b.end();
  // `freedrive` had the player's vehicle before `player` did: version 1 becomes version 2.
  const { default: createFreedrive } = await import('../../src/dev/freedrive.js');
  const c = await rig(); const f = createFreedrive(c.ctx); f.deserialize({ v: 1, type: 'hatch_a', color: 5 }); assert.throws(() => f.deserialize({ v: 3 }));
  c.ctx.systems.freedrive = f; c.game.applySave({ v: 1, t: 1, systems: { freedrive: { v: 2, gift: { type: 'hatch_a', x: 1, y: 2, z: 3, heading: 0 } } } }); assert.equal(f.serialize().v, 2); c.end();
});

test('a browser that keeps nothing: said once, the game goes on', async () => { const r = await rig({ denied: true }); r.play(); await r.go(200); assert.deepEqual(r.notes, ['save.session']); assert.ok(r.stored()); r.end(); });

test('a save that is refused is said once and does not come back every second', async () => {
  const r = await rig(); r.play(); r.missions.data = { v: 1, done: {}, much: 'x'.repeat(70000) }; await r.go(300);
  assert.deepEqual(r.notes, ['save.failed']); assert.equal(r.errors.length, 1); r.end();
});

test('free roam: nothing is saved, nothing is said to have failed, and the story comes back out of its save', async () => {
  const r = await rig(); r.play(); r.economy.add(10); await r.go(3); const story = JSON.stringify(r.stored()); r.game.phase = 'title';
  // As `freedrive.roam` does it.
  r.game.roaming = true; r.economy.add(500); r.play(); await r.go(130); r.cmd['save.leave'](); assert.equal(r.cmd['save.now'](), false);
  assert.equal(JSON.stringify(r.stored()), story); assert.deepEqual(r.notes, []); assert.equal(r.save.cannot, 'roam'); assert.equal(r.save.save(), false); assert.equal(r.stored('1'), undefined);
  // The way back that the title takes; also when somebody opens it straight away.
  assert.equal(await r.save.load('auto'), true); assert.equal(r.game.roaming, false); assert.equal(r.economy.money, 10); await r.go(3); assert.notEqual(JSON.stringify(r.stored()), story, 'saved again');
  assert.deepEqual(r.errors, []); r.end();
});

test('the copy of another device: asked while he plays, taken over by his answer', async () => {
  const it = { v: 1, t: Date.now() + 1e6, systems: { core: { v: 1, x: 12, z: -9, heading: 2 }, economy: { v: 1, money: 77 }, player: { v: 1, health: 40 } } };
  const host = createFakeHost({ data: { 'data/users/me/auto': { v: 1, t: it.t, json: JSON.stringify(it) } } });
  const r = await rig({ claude: { use: host.use } }); r.play(); await r.go(5); assert.equal(r.save.cloud, 'asking'); assert.equal(r.economy.money, 0, 'nothing happens by itself');
  assert.equal(await r.save.answer('cloud'), true); assert.equal(r.economy.money, 77); assert.equal(r.player.health, 40); assert.ok(Math.hypot(r.player.position.x - 12, r.player.position.z + 9) < 0.5);
  assert.equal(r.stored().t, it.t); r.economy.add(1); await r.go(65); assert.equal(JSON.parse(host.docs.get('data/users/me/auto').json).systems.economy.money, 78); assert.equal(r.save.cloud, 'on'); r.end();
});

const cloudy = (it) => createFakeHost({ data: { 'data/users/me/auto': { v: 1, t: it.t, json: JSON.stringify(it) } } });
/** A disk with one good autosave (10 euros), then changed by `fn`. */
async function after(fn) { const disk = browser(); const a = await rig({ disk }); a.play(); a.economy.add(10); a.cmd['save.now'](); fn(a); a.end(); return disk; }

test('an autosave that is spoilt as a whole: said once, and the good copy of the host is offered, not written over', async () => {
  const disk = await after((a) => a.cmd['save.corrupt'](null)); const { t } = JSON.parse(disk.map.get('marginal.save.auto'));
  const plain = await rig({ disk: browser(new Map(disk.map)) }); plain.play(); await plain.go(5); assert.deepEqual(plain.notes, ['save.broken']); assert.equal(plain.stored().systems.economy.money, 0); plain.play(); await plain.go(70); assert.deepEqual(plain.notes, ['save.broken']); plain.end();
  const text = await rig({ disk: browser(new Map([['marginal.save.auto', '{"v":1,"t']])) }); text.play(); await text.go(3); assert.deepEqual(text.notes, ['save.broken'], 'cut off in the middle'); text.end();
  disk.map.set('marginal.save.copies', JSON.stringify({ id: 'me', auto: t }));
  const good = { v: 1, t, systems: { economy: { v: 1, money: 999 } } }; const host = cloudy(good); const r = await rig({ disk, claude: { use: host.use } });
  r.play(); await r.go(70); assert.equal(r.save.cloud, 'asking'); assert.equal(JSON.parse(host.docs.get('data/users/me/auto').json).systems.economy.money, 999);
  assert.equal(await r.save.answer('cloud'), true); assert.equal(r.economy.money, 999); r.end();
});

test('a save of a later version: he is told before it is written over; his own slot is only replaced on purpose', async () => {
  const disk = await after((a) => { a.ctx.storage.set('save.auto', { v: 2, t: 60, systems: {} }); a.ctx.storage.set('save.1', { v: 2, t: 60, systems: {} }); });
  const r = await rig({ disk }); assert.equal(r.stored().v, 2); r.play(); assert.deepEqual(r.notes, ['save.replaced']); assert.equal(r.stored().v, 2, 'told first'); await r.go(3); assert.equal(r.stored().v, 1);
  r.missions.data = { v: 1, done: { regresso: { seconds: 1 } } }; r.cmd['player.place'](30, 3, 0);
  assert.equal(r.save.cannot, 'newer'); assert.equal(r.save.save(), false); assert.equal(r.stored('1').v, 2); assert.equal(r.save.save({ replace: true }), true); assert.equal(r.stored('1').v, 1); assert.equal(r.save.cannot, null); r.end();
  // The host has loaded the page again: he goes on from its snapshot, and nothing is lost.
  const hot = await rig({ disk: browser(new Map([['marginal.save.auto', '{']])), claude: { hot: { data: { v: 1, t: 5, systems: {} } } } }); hot.play(); await hot.go(3); assert.deepEqual(hot.notes, []); hot.end();
});

test('a save that cannot be opened leaves the game as it was, and so does the next autosave', async () => {
  const r = await rig(); r.play(); r.economy.add(5); r.ctx.storage.set('save.1', r.game.buildSave()); r.economy.add(5); r.cmd['player.place'](20, 9, 0);
  const { respawn } = r.player; for (const times of [1, 2]) {
    let n = 0; r.player.respawn = (...a) => (n++ < times ? Promise.reject(new Error('no')) : respawn.apply(r.player, a));
    assert.equal(await r.save.load('1'), false); assert.equal(r.economy.money, 10); assert.equal(r.ctx.time.paused, false);
    await r.go(65); assert.equal(r.stored().systems.economy.money, 10); assert.ok(Math.hypot(r.player.position.x - 20, r.player.position.z - 9) < 1);
  }
  assert.deepEqual(r.notes, ['save.broken', 'save.broken']); r.player.respawn = respawn; assert.equal(await r.save.load('1'), true); assert.equal(r.economy.money, 5); r.end();
});

test('the browser keeps nothing but the account does: saving by hand is saved', async () => {
  const host = createFakeHost(); const r = await rig({ denied: true, claude: { use: host.use } }); const heard = []; r.ctx.systems.audio = { play: (id) => heard.push(id) };
  r.missions.data = { v: 1, done: { regresso: { seconds: 1 } } }; r.play(); await r.go(30); r.cmd['player.place'](30, 3, 0); assert.equal(r.save.cloud, 'on');
  assert.equal(r.save.save(), true); assert.deepEqual(heard, ['ui.save']); assert.deepEqual(r.notes, ['save.done']); await r.go(30); assert.ok(host.docs.has('data/users/me/slot1')); r.end();
});

test('his own slot differs from the one of another device: both are shown, his answer counts', async () => {
  for (const which of ['cloud', 'local']) {
    const disk = await after((a) => a.ctx.storage.set('save.1', { v: 1, t: 40, systems: { economy: { v: 1, money: 100 } } }));
    const it = { v: 1, t: 50, systems: { economy: { v: 1, money: 5 } } }; const host = createFakeHost({ data: { 'data/users/me/slot1': { v: 1, t: 50, json: JSON.stringify(it) } } });
    const r = await rig({ disk, claude: { use: host.use } }); r.play(); await r.go(5); assert.deepEqual(r.notes, ['save.other.note']); assert.equal(r.stored('1').t, 40); assert.equal(r.cmd['save.state']().offers[1], true);
    assert.equal(await r.save.answer(which, '1'), true); await r.go(30); assert.equal(r.economy.money, 10, 'the game goes on'); const t = which === 'cloud' ? 50 : 40; assert.equal(r.stored('1').t, t); assert.equal(host.docs.get('data/users/me/slot1').t, t); r.end();
  }
});

test('a new game when `missions` has left the store of the old one behind: the page is loaded again', async () => {
  const r = await rig(); const marks = [{ kind: 'home' }]; r.ctx.systems.ui = { markers: () => marks }; r.play(); r.economy.add(5); r.cmd['save.now']();
  let loads = 0; globalThis.window = { location: { reload() { loads++; } } };
  void r.save.newGame(); await settle(); await r.go(1); assert.equal(loads, 1); assert.equal(r.stored(), undefined); assert.equal(r.ctx.storage.get('core.newGame'), true); r.cmd['save.leave'](); assert.equal(r.stored(), undefined, 'the page that goes writes nothing'); r.end();
  const b = await rig(); globalThis.window = { location: { reload() { loads++; } } }; b.ctx.systems.ui = { markers: () => [{ kind: 'mission' }] }; b.play(); assert.equal(await b.save.reset(), true); assert.equal(loads, 1); delete globalThis.window; b.end();
});

test('every system that saves is part of a new game, or is excused', async () => {
  // environment: taken from the running game at its start. radio: taste, not progress. core: the place.
  const excused = ['environment', 'radio']; const left = [];
  for (const { id, path } of REGISTRY) {
    let text; try { text = await readFile(new URL('../../src/' + path, import.meta.url), 'utf8'); } catch { continue; }
    if (/^\s+serialize[(:]/m.test(text) && !fresh()[id] && !excused.includes(id)) left.push(id);
  }
  assert.deepEqual(left, []); assert.ok(MANIFEST.length > 10);
});

test('the largest save there can be fits: every mission done, every weapon, a checkpoint, all pickups', () => {
  const done = Object.fromEntries(Array.from({ length: Math.max(MISSIONS.length, 60) }, (_, i) => ['mission_' + i, { seconds: 1234, money: 12345 }]));
  const save = { v: 1, t: Date.now(), systems: {
    core: { v: 1, x: -1234.5678901234, z: 1234.5678901234, heading: 1.234567890123, y: 12.345678901234 },
    environment: { v: 1, clock: 12.345678901234, day: 99, weather: { kind: 'overcast', p: 0.123456789, from: Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['field' + i, 0.1234567890123])), wetness: 0.5, hold: 1.5 } },
    player: { v: 1, health: 55.5, armour: 12.5, views: { foot: 'near', vehicle: 'chase' }, vehicle: null, left: { type: 'hatch_a', color: 1, plate: 'AA-00-AA', seed: 3, x: 1.23456789, y: 1.23456789, z: 1.23456789, heading: 1.23456789 } },
    combat: { v: 1, weapons: Object.fromEntries(Object.keys(WEAPONS).map((id) => [id, [12, 240]])), now: 'pistol', taken: Object.fromEntries(Array.from({ length: 80 }, (_, i) => ['pickup_number_' + i, 12])) },
    missions: { v: 1, done, flags: Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`mission_${i}.flag`, 'answer'])), tiles: Array.from({ length: 40 }, (_, i) => 'tile_' + i), hints: Array.from({ length: 40 }, (_, i) => 'hint_' + i), now: { id: 'mission_1', step: 'step', bag: { clauses: { a: { left: 1 } }, seconds: 600, clock: 12.5, notes: {}, flags: {} } } },
    economy: { v: 1, money: 1234567 }, radio: { v: 1, station: 'fado', at: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 } }, save: { v: 1, played: 123456 },
  } };
  const { total } = sizes(save); assert.ok(total < MOST / 4, `${total} bytes`);
});
