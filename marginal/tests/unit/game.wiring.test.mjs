/** Where two systems meet: rolling off a forecourt is no offence, and a line that is taken back takes its note along. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DrivingWatch } from '../../src/gameplay/heat/driving.js';
import { Notes } from '../../src/ui/hud/words.js';

test('who gets in on raised ground may roll to the street; back on the pavement it counts', () => {
  // A straight street 8 m wide along z = 0, driven to the east; beside it the pavement.
  const world = {
    classes: { surface: { 1: { name: 'asphalt' }, 2: { name: 'pavement' } } },
    surfaceAt: (x, z) => (Math.abs(z) < 4 ? 1 : 2),
    roads: {
      edges: { width: [8], length: [500], speed: [50], flags: [0], signal: [-1, -1] },
      nearestEdge: (x, z) => ({ edge: 0, s: x, offset: z, dir: 0 }), pointAlong: (e, s) => [s, 0, Math.PI / 2],
      flagMask: () => 0, isPermitted: () => true, dividerOffset: () => 0,
    },
  };
  const said = [];
  const watch = new DrivingWatch(world, () => 'green', (kind) => said.push(kind));
  const drive = (z) => { for (let i = 0; i < 12; i++) watch.tick(0.21, { x: 20 + i * 1.7, y: 0, z }, Math.PI / 2, 8); };
  watch.begin();
  drive(5.5);
  assert.ok(!said.includes('pavement'), 'he comes from there');
  drive(2);
  drive(5.5);
  assert.ok(said.includes('pavement'), 'now he had been on the street');
});

test('Notes.drop: only what came from that line, on the display and in the queue', () => {
  const [a, b] = [{}, {}];
  const notes = Object.assign(Object.create(Notes.prototype), {
    queue: [{ text: 'one', from: a }, { text: 'two', from: b }, { text: 'three' }],
    shown: [{ note: { from: a }, left: 6 }, { note: {}, left: 6 }],
  });
  notes.drop(a);
  assert.deepEqual(notes.queue.map((n) => n.text), ['two', 'three']);
  assert.ok(notes.shown[0].left < 0.5 && notes.shown[1].left === 6);
});
