/** The mouth on the real animator: the jaw of the skin moves down as far as it is told, whatever the clip does with it; everything else is as before. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Mouth } from '../../src/audio/voice/mouth.js';
import { Animator } from '../../src/characters/animator.js';
import { makePerson } from '../../src/characters/person.js';
import { B, buildSkeleton } from '../../src/characters/skeleton.js';

test('the jaw follows the mouth, and the clip again afterwards', () => {
  const p = makePerson({ preset: 'tiaGraca', seed: 1 }); const make = () => new Animator(buildSkeleton(p.shape), p); const a = make(); const b = make(); const mouth = new Mouth(); mouth.take({ alive: true, anim: a });
  const step = (open) => { for (const q of [a, b]) q.advance(1 / 60); mouth.set(open); a.evaluate(); b.evaluate(); return [a, b].map((q) => q.skin[B.jaw * 12 + 7]); };
  for (const q of [a, b]) q.play('talk', { layer: 'upper' }); const shut = step(0)[0]; const [wide] = step(1); assert.ok(shut - wide > 0.006, `${((shut - wide) * 1000).toFixed(1)} mm`);
  for (let i = 0; i < 60; i++) { step(i % 2); for (let k = 0; k < B.jaw * 12; k++) assert.equal(a.skin[k], b.skin[k]); }
  mouth.free(); const [x, y] = step(0); assert.equal(x, y); assert.ok(!Object.hasOwn(a, '_skin'));
});
