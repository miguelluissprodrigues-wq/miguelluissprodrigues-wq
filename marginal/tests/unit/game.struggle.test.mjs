/** The one word about a slow machine: after five seconds below fifteen frames, when the keeper has nothing left, once. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Struggle } from '../../src/dev/struggle.js';

const kit = ({ quality = 'high', phone = false, taken = [] } = {}) => {
  const said = []; const offers = [];
  const pacer = { taken, steps: () => [{ id: 'a' }, { id: 'b' }] };
  const ctx = { config: { quality, phone, autoTier: true }, time: { paused: false }, gfx: { pace: { pacer } }, events: { emit: (t, o) => said.push(o.text) }, game: { phase: 'play', covered: false, offer: null, offerQuality: (t) => offers.push(t) } };
  const s = new Struggle(ctx); const run = (fps, seconds) => { for (let i = 0; i < fps * seconds; i++) s.frame(Math.min(1 / fps, 0.1)); };
  return { s, ctx, said, offers, run, pacer };
};

test('below fifteen for five seconds: once, with the offer of the tier below', () => {
  const k = kit(); k.run(12, 4); assert.deepEqual(k.said, []); k.run(12, 2); assert.deepEqual([k.said, k.offers], [['freedrive.struggle'], ['medium']]);
  k.run(8, 30); assert.equal(k.said.length, 1); new Struggle(k.ctx); k.run(8, 30); assert.equal(k.said.length, 1);
});
test('a hitch, twenty frames, a pause: nothing', () => {
  const k = kit(); for (let i = 0; i < 20; i++) { k.run(9, 1); k.run(60, 2); } k.run(20, 30); k.ctx.time.paused = true; k.run(5, 30); assert.deepEqual(k.said, []);
});
test('a phone: only when everything is shed; on Low there is nothing to offer', () => {
  const k = kit({ phone: true, quality: 'low', taken: ['a'] }); k.run(10, 20); assert.deepEqual(k.said, []); k.pacer.taken.push('b'); k.run(10, 6); assert.deepEqual([k.said, k.offers], [['freedrive.slow'], []]);
});
