/** save: when it is kept, which of two saves counts, what a save is. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStorage } from '../../src/core/storage.js';
import { check, describe, pack, sizes, unpack, usable } from '../../src/gameplay/save/format.js';
import { Clock, EVERY, decide, held, refused } from '../../src/gameplay/save/rules.js';

const PLAY = { phase: 'play', mission: false, heat: 0, health: 100, busy: false };
const save = (t = 5, systems = {}) => ({ v: 1, t, systems });

test('every sixty seconds of play, at heat 0, outside missions', () => {
  assert.equal(held(PLAY), null);
  assert.equal(held({ ...PLAY, heat: 1 }), 'heat');
  assert.equal(held({ ...PLAY, mission: true }), 'mission');
  assert.equal(held({ ...PLAY, health: 0 }), 'down');
  assert.equal(held({ ...PLAY, phase: 'title' }), 'phase');
  assert.equal(held({ ...PLAY, busy: true }), 'busy');
  const c = new Clock(); let writes = 0; let asked = 0; let ok = true;
  const run = (s) => { for (let i = 0; i < s * 10; i++) if (c.tick(0.1, () => { asked++; return ok; })) { writes++; c.wrote(); } };
  run(EVERY - 1); assert.equal(writes, 0); assert.equal(asked, 0, 'nobody is asked before it is time');
  run(2); assert.equal(writes, 1);
  run(EVERY * 3); assert.equal(writes, 4);
  ok = false; run(EVERY + 30); assert.equal(writes, 4); assert.ok(asked < 60, 'asked once a second, not every frame: ' + asked);
  ok = true; run(1.2); assert.equal(writes, 5, 'as soon as the moment has come');
});

test('the page goes away: saved under an alert, too, but never in the middle of a mission', () => {
  assert.equal(held({ ...PLAY, heat: 3 }, { leaving: true }), null);
  assert.equal(held({ ...PLAY, mission: true }, { leaving: true }), 'mission');
  assert.equal(held({ ...PLAY, phase: 'title' }, { leaving: true }), 'phase');
});

test('the end of a mission is saved within a second, once, also when the mission saves itself', () => {
  const c = new Clock(); c.soon(1);
  let n = 0; for (let i = 0; i < 30; i++) if (c.tick(0.1, () => true)) { n++; c.wrote(); }
  assert.equal(n, 1);
  c.soon(1); c.wrote();
  for (let i = 0; i < 30; i++) assert.equal(c.tick(0.1, () => true), false);
});

test('he saves himself only at the store on the quay', () => {
  assert.equal(refused(PLAY, 4), null);
  assert.equal(refused(PLAY, 200), 'away');
  assert.equal(refused(PLAY, null), 'locked');
  assert.equal(refused({ ...PLAY, heat: 1 }, 4), 'heat');
  assert.equal(refused({ ...PLAY, mission: true }, 4), 'mission');
  assert.equal(refused({ ...PLAY, busy: true }, 4), 'busy');
  assert.equal(refused({ ...PLAY, roaming: true }, 4), 'roam');
});

test('local and cloud: the newest stamp wins, what another device has written since is asked about', () => {
  const d = (cloud, local, base, since) => decide({ cloud, local, base, since });
  assert.equal(d(null, null, null, null), 'none');
  assert.equal(d(null, 10, null, 10), 'push');
  assert.equal(d(10, 10, null, 10), 'same');
  assert.equal(d(10, 20, 10, 20), 'push', 'nobody else has written');
  assert.equal(d(15, 20, 10, 20), 'push', 'another device has, but before this one');
  assert.equal(d(30, 20, 10, 20), 'ask');
  assert.equal(d(30, null, null, null), 'ask', 'a new device');
  assert.equal(d(30, 40, 10, 20), 'ask', 'the session went on from 20: its later stamps prove nothing');
  assert.equal(d(30, null, 30, null), 'none', 'a new game begun here on purpose');
});

test('what a save is', () => {
  assert.equal(check(save()), 'ok');
  for (const bad of [null, undefined, 5, 'x', [], {}, { v: 1 }, { v: 1, t: 5, systems: [] }, { v: 1, t: 'now', systems: {} }]) { assert.equal(check(bad), 'bad'); assert.equal(usable(bad), null); }
  assert.equal(check({ v: 2, t: 5, systems: {} }), 'newer');
  const it = save(7, { a: { v: 1, list: [[1, 2]], gone: undefined } });
  assert.deepEqual(unpack(pack(it)).save, JSON.parse(JSON.stringify(it)));
  assert.deepEqual(unpack({ v: 1, t: 7, json: '{' }), { t: 7, save: null, newer: false });
  assert.equal(unpack({ v: 9, t: 7, json: '…' }).newer, true);
  assert.deepEqual(unpack(undefined), { t: null, save: null, newer: false });
  assert.deepEqual(describe(save(3, { core: { v: 1, x: 1, z: 2 }, economy: { v: 1, money: 99.6 }, missions: { v: 1, done: { a: {}, b: {} } }, save: { v: 1, played: 600 } })), { t: 3, x: 1, z: 2, money: 100, missions: 2, played: 10 });
  assert.equal(describe(save()).money, 0);
  assert.deepEqual(Object.keys(sizes(save(1, { a: { v: 1 }, b: { v: 1, text: 'long' } })).parts), ['b', 'a']);
});

test('storage.watch tells of every write and never breaks one', () => {
  const s = createStorage(() => null); const seen = [];
  const off = s.watch((key, value, kept) => seen.push([key, value, kept]));
  const warn = console.warn; console.warn = () => {};
  const bad = s.watch(() => { throw new Error('no'); });
  assert.equal(s.set('save.auto', 5), false); assert.equal(s.get('save.auto'), 5);
  console.warn = warn; bad(); off();
  s.set('save.auto', 6);
  assert.deepEqual(seen, [['marginal.save.auto', 5, false]]);
  const map = new Map(); const kept = createStorage(() => ({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) }));
  kept.watch((...a) => seen.push(a)); assert.equal(kept.set('x', 1), true); assert.deepEqual(seen[1], ['marginal.x', 1, true]);
});
