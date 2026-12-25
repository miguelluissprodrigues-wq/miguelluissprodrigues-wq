/** save: the copy in the player's own store on the host. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStorage } from '../../src/core/storage.js';
import { APART, Cloud, DEBOUNCE, LIMIT } from '../../src/gameplay/save/cloud.js';
import { createFakeHost } from '../../src/gameplay/save/fake.js';
import { pack } from '../../src/gameplay/save/format.js';

const AUTO = 'data/users/me/auto'; const SLOT = 'data/users/me/slot1';
const save = (t, money = 0) => ({ v: 1, t, systems: { economy: { v: 1, money } } });
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

async function make({ host = createFakeHost(), local = null, since = local?.t ?? null, seen } = {}) {
  const map = new Map(); const storage = createStorage(() => ({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) }));
  if (local) storage.set('save.auto', local);
  if (seen) storage.set('save.copies', seen);
  const asked = []; const taken = [];
  const cloud = new Cloud({ storage, since, on: { ask: (s) => asked.push(s.t), take: (slot, s) => { taken.push([slot, s.t]); storage.set('save.' + slot, s); } } });
  const run = async (s) => { for (let i = 0; i < s; i++) { cloud.tick(1); await settle(); } };
  cloud.start(host.use); await settle();
  return { cloud, host, storage, asked, taken, run, put(it) { storage.set('save.auto', it); cloud.queue('auto', it); } };
}
const sets = (host) => host.log.filter(([what]) => what === 'set');

test('no host, or one that says no: off, and nothing is asked of it', async () => {
  const c = await make({ host: { use: undefined }, local: save(1) }); assert.equal(c.cloud.state, 'off'); await c.run(3); c.cloud.queue('auto', save(2)); c.cloud.flush();
  const no = await make({ host: createFakeHost({ absent: true }), local: save(1) }); await no.run(3); assert.equal(no.cloud.state, 'off'); assert.equal(no.host.log.length, 0);
  const broken = await make({ host: { use: () => Promise.reject(new Error('no')) } }); assert.equal(broken.cloud.state, 'off');
});

test('no write before a read has answered; then what is here goes up', async () => {
  const c = await make({ local: save(5) }); await c.run(3);
  assert.equal(c.cloud.state, 'on'); assert.deepEqual(c.asked, []);
  assert.deepEqual(c.host.log.filter(([, p]) => p === AUTO).map(([w]) => w), ['get', 'set']);
  assert.equal(c.host.docs.get(AUTO).t, 5); assert.equal(c.host.docs.has(SLOT), false, 'an empty slot is not written');
  assert.deepEqual(c.storage.get('save.copies'), { id: 'me', auto: 5 });
});

test('nothing saved anywhere: nothing is written', async () => { const c = await make(); await c.run(5); assert.equal(c.cloud.state, 'on'); assert.equal(sets(c.host).length, 0); });

test('a store that never answers: no write, given up after a while, no loop', async () => {
  const c = await make({ host: createFakeHost({ never: true }), local: save(5) });
  c.put(save(6)); await c.run(LIMIT - 1); assert.equal(c.host.log.length, 1); assert.equal(c.cloud.state, 'reading');
  await c.run(3000); assert.equal(sets(c.host).length, 0); assert.equal(c.cloud.state, 'refused'); assert.ok(c.host.log.length <= 10, String(c.host.log.length));
  const n = c.host.log.length; c.put(save(7)); await c.run(1000); assert.equal(c.host.log.length, n);
});

test('an answer from the cache is no answer', async () => {
  const c = await make({ host: createFakeHost({ cached: 1, data: { [AUTO]: pack(save(50, 9)) } }), local: save(5) });
  assert.deepEqual(c.asked, []); assert.equal(sets(c.host).length, 0);
  await c.run(8); assert.deepEqual(c.asked, [50]); assert.equal(sets(c.host).length, 0);
});

test('newer on another device: asked, nothing written until he has answered', async () => {
  for (const which of ['cloud', 'local']) {
    const c = await make({ host: createFakeHost({ data: { [AUTO]: pack(save(50, 9)) } }), local: save(5) });
    assert.deepEqual(c.asked, [50]); assert.equal(c.cloud.state, 'asking');
    c.put(save(60)); await c.run(60); assert.equal(sets(c.host).length, 0); assert.equal(c.host.docs.get(AUTO).t, 50);
    const it = c.cloud.answer(which); await c.run(30);
    assert.equal(c.cloud.state, 'on'); assert.equal(it?.t ?? null, which === 'cloud' ? 50 : null);
    assert.equal(c.host.docs.get(AUTO).t, which === 'cloud' ? 50 : 60);
    assert.equal(c.cloud.answer('local'), null, 'once');
    c.put(save(70)); await c.run(30); assert.equal(c.host.docs.get(AUTO).t, 70); assert.deepEqual(c.asked, [50]);
  }
});

test('older on another device: the one here goes up without a question', async () => { const c = await make({ host: createFakeHost({ data: { [AUTO]: pack(save(3)) } }), local: save(5) }); await c.run(3); assert.deepEqual(c.asked, []); assert.equal(c.host.docs.get(AUTO).t, 5); });

test('another device writes while he plays here: noticed before the next write', async () => {
  const c = await make({ local: save(5) }); await c.run(3);
  c.host.docs.set(AUTO, pack(save(80))); c.put(save(90)); await c.run(APART + 3);
  assert.deepEqual(c.asked, [80]); assert.equal(c.host.docs.get(AUTO).t, 80);
});

test('debounce, distance and one call at a time; the last save counts', async () => {
  const host = createFakeHost(); const c = await make({ host, local: save(1) }); await c.run(APART + 5);
  const n = sets(host).length;
  for (let t = 2; t < 12; t++) c.put(save(t));
  await c.run(DEBOUNCE - 1); assert.equal(sets(host).length, n);
  await c.run(2); assert.equal(sets(host).length, n + 1); assert.equal(host.docs.get(AUTO).t, 11);
  c.put(save(12)); await c.run(APART - 4); assert.equal(sets(host).length, n + 1, 'not twice within ' + APART + ' s');
  c.cloud.flush(); await settle(); assert.equal(host.docs.get(AUTO).t, 12, 'the page goes away: at once');
  assert.equal(host.most, 1);
});

test('refused writes: tried again a few times, then left alone', async () => {
  const c = await make({ host: createFakeHost({ refuse: true }), local: save(5) }); await c.run(1000);
  assert.equal(c.cloud.state, 'refused'); const n = sets(c.host).length; assert.ok(n >= 2 && n <= 5, String(n));
  c.put(save(6)); await c.run(1000); assert.equal(sets(c.host).length, n);
});

test('the slot of the player: the newest wins without a question', async () => {
  const c = await make({ host: createFakeHost({ data: { [SLOT]: pack(save(40)) } }), local: save(90) }); await c.run(3);
  assert.deepEqual(c.taken, [['1', 40]]); assert.equal(c.storage.get('save.1').t, 40); assert.deepEqual(c.asked, []);
  c.cloud.queue('1', save(95)); await c.run(APART + 5); assert.equal(c.host.docs.get(SLOT).t, 95);
});

test('a save of a later version of the game is never written over', async () => { const doc = { v: 2, t: 9, json: '{}' }; const c = await make({ host: createFakeHost({ data: { [AUTO]: doc } }), local: save(50) }); c.put(save(60)); await c.run(100); assert.equal(c.cloud.state, 'newer'); assert.deepEqual(c.host.docs.get(AUTO), doc); });

test('a copy that cannot be read is replaced', async () => { const c = await make({ host: createFakeHost({ data: { [AUTO]: { v: 1, t: 99, json: 'x' } } }), local: save(50) }); await c.run(3); assert.equal(c.host.docs.get(AUTO).t, 50); assert.deepEqual(c.asked, []); });

test('a new game begun on purpose: the copy this device knows raises no question', async () => { const c = await make({ host: createFakeHost({ data: { [AUTO]: pack(save(50)) } }), seen: { id: 'me', auto: 50 } }); assert.deepEqual(c.asked, []); c.put(save(70)); await c.run(30); assert.equal(c.host.docs.get(AUTO).t, 70); });
test('what another person knew on this browser does not count', async () => { const c = await make({ host: createFakeHost({ data: { [AUTO]: pack(save(50)) } }), seen: { id: 'somebody', auto: 50 } }); assert.deepEqual(c.asked, [50]); });
