/** The signal controller: no conflicting greens, sensible cycles, the same lamps at the same moment. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Signals } from '../../src/ai/traffic/signals.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
for (const [name, root] of [['fixture', undefined], ['real town', DATA]]) {
  test(`signals: ${name}`, { skip: root && !existsSync(root + 'manifest.json') }, async () => {
    const world = await loadFromDisk(root);
    let now = 0;
    const s = new Signals(world, () => now); const again = new Signals(world, () => now);
    const { signals } = world.roads;
    if (root) { assert.equal(s.clocks.filter((c) => c.junction).length, 11); assert.equal(s.clocks.filter((c) => !c.junction).length, 42); }
    for (const c of s.clocks) {
      const { cycle } = c.plan;
      assert.ok(cycle >= 40 && cycle <= 90, `cycle ${cycle}`);
      const seen = [new Set(), new Set(), new Set()]; let before = null; let clear = 9;
      for (now = 1000; now < 1000 + 2 * cycle; now += 0.1) {
        const lamps = [0, 1, 2].map((g) => s.state(c.members[0], g));
        const open = lamps.filter((l) => l !== 'red').length;
        assert.ok(open <= 1, `${lamps} at ${now}`);
        for (const m of c.members) assert.deepEqual([0, 1, 2].map((g) => again.state(m, g)), lamps, 'one clock');
        lamps.forEach((l, g) => seen[g].add(l));
        if (before) for (const g of [0, 1]) {
          assert.ok(!(before[g] === 'green' && lamps[g] === 'red'), 'amber between green and red');
          if (before[g] === 'red' && lamps[g] === 'green') assert.ok(clear > 0.85, `all red for ${clear} s only`);
        }
        clear = open ? 0 : clear + 0.1; before = lamps;
      }
      for (const g of c.groups) assert.ok(seen[g].has('green') && seen[g].has('amber') && seen[g].has('red'), `group ${g}`);
      assert.ok(seen[2].has('green') && seen[2].has('flash'), 'pedestrians');
      // remaining() tells the moment of the change
      now = 1234.5;
      for (const g of [...c.groups, 2]) { const l = s.state(c.members[0], g); const left = s.remaining(c.members[0], g); now += left - 0.05; assert.equal(s.state(c.members[0], g), l); now += 0.1; assert.notEqual(s.state(c.members[0], g), l); }
    }
    for (let i = 0; i < signals.count; i++) assert.ok(s.of[i]);
    assert.throws(() => s.state(9999, 0), RangeError);
  });
}
