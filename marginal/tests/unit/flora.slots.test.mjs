/** Slot allocator of the instance pools. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SlotAllocator } from '../../src/world/flora/slots.js';
import { mulberry32 } from '../../src/core/hash.js';

test('allocates, frees, merges and reuses', () => {
  const s = new SlotAllocator(100);
  const a = s.alloc(30);
  const b = s.alloc(30);
  const c = s.alloc(30);
  assert.deepEqual([a.start, b.start, c.start, s.top, s.used], [0, 30, 60, 90, 90]);
  s.release(b);
  assert.equal(s.top, 90, 'a hole does not lower the top');
  assert.deepEqual(s.alloc(20), { start: 30, count: 20 }, 'the hole is used first');
  s.release(c);
  assert.equal(s.top, 50);
  assert.deepEqual(s.free, [[50, 50]], 'neighbouring free ranges merge');
  s.release(a);
  s.release({ start: 30, count: 20 });
  assert.deepEqual(s.free, [[0, 100]]);
  assert.equal(s.used + s.top, 0);
});

test('an overflow is cut short and counted, never thrown', () => {
  const s = new SlotAllocator(10);
  assert.deepEqual(s.alloc(8), { start: 0, count: 8 });
  assert.deepEqual(s.alloc(5), { start: 8, count: 2 });
  assert.deepEqual(s.alloc(4), { start: 0, count: 0 });
  assert.equal(s.dropped, 7);
  s.release({ start: 0, count: 0 });                // the empty range of the failed request
  s.release({ start: 8, count: 2 });
  s.release({ start: 0, count: 8 });
  assert.deepEqual(s.free, [[0, 10]]);
  assert.deepEqual(new SlotAllocator(0).alloc(3), { start: 0, count: 0 });
});

test('releasing twice throws', () => {
  const s = new SlotAllocator(10);
  const a = s.alloc(4);
  s.alloc(2);
  s.release(a);
  assert.throws(() => s.release(a), RangeError);
  assert.throws(() => s.release({ start: 8, count: 5 }), RangeError);
});

test('ranges never overlap under random use', () => {
  const s = new SlotAllocator(500);
  const rng = mulberry32(5);
  const owner = new Int32Array(500).fill(-1);
  const live = [];
  for (let k = 0; k < 4000; k++) {
    if (rng() < 0.55 || !live.length) {
      const r = s.alloc(1 + Math.floor(rng() * 60));
      for (let i = r.start; i < r.start + r.count; i++) {
        assert.equal(owner[i], -1);
        owner[i] = k;
      }
      if (r.count) live.push(r);
    } else {
      const [r] = live.splice(Math.floor(rng() * live.length), 1);
      owner.fill(-1, r.start, r.start + r.count);
      s.release(r);
    }
    assert.equal(s.used, owner.filter((o) => o >= 0).length);
    assert.equal(s.top, owner.findLastIndex((o) => o >= 0) + 1);
  }
});
