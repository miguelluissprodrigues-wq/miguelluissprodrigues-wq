/** Wounds, limbs that fail and limbs that are gone (GAME_DESIGN C10). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Animator } from '../../src/characters/animator.js';
import { Injury, LIMBS, WOUNDS } from '../../src/characters/injury.js';
import { buildPerson } from '../../src/characters/mesh/dress.js';
import { makePerson } from '../../src/characters/person.js';
import { B, buildSkeleton } from '../../src/characters/skeleton.js';

const person = (preset = 'tico') => { const p = makePerson({ preset }); return new Animator(buildSkeleton(p.shape), p); };
/** Vertices as they are drawn. */
function drawn(a, g) {
  a.helpers(); const out = new Float32Array(g.position.length);
  for (let i = 0; i < g.position.length / 3; i++) for (let j = 0; j < 4; j++) {
    const w = g.skinWeight[i * 4 + j] / 255; const o = g.skinIndex[i * 4 + j] * 12; const [x, y, z] = g.position.subarray(i * 3, i * 3 + 3); const m = a.skin;
    for (let r = 0; r < 3; r++) out[i * 3 + r] += w * (m[o + r * 4] * x + m[o + r * 4 + 1] * y + m[o + r * 4 + 2] * z + m[o + r * 4 + 3]);
  }
  return out;
}

test('a wound lies on the skin where the hit was, whatever the pose', () => {
  for (const [clip, t] of [['idle', 0], ['run', 0.2], ['aim', 0], ['drive', 0]]) {
    const a = person(); if (clip !== 'run') a.play(clip, { fade: 0, time: t, speed: 0 }); else { a.setLocomotion(3.5); for (let i = 0; i < 80; i++) a.advance(1 / 60); }
    a.evaluate(); const g = buildPerson(a.person, a.skel, 1); const v = drawn(a, g);
    for (const [bone, zone] of [['shinL', 'leg'], ['armR', 'arm'], ['chest', 'torso'], ['head', 'head']]) {
      // A place on the skin of that part, as it is drawn now
      let i = 0; let best = 0; for (let k = 0; k < g.position.length / 3; k++) { for (let j = 0; j < 4; j++) if (g.skinIndex[k * 4 + j] === B[bone] && g.skinWeight[k * 4 + j] > best) { best = g.skinWeight[k * 4 + j]; i = k; } }
      const at = new Injury(a.person, a.skel, a).locate(v[i * 3], v[i * 3 + 1], v[i * 3 + 2], zone);
      const d = Math.hypot(at.x - g.position[i * 3], at.y - g.position[i * 3 + 1], at.z - g.position[i * 3 + 2]);
      assert.ok(d < 0.075, `${clip} ${bone}: ${(d * 100).toFixed(1)} cm from the place, on ${at.bone}`);
      if (at.side) assert.equal(at.side, bone.at(-1));
    }
  }
});

test('no more wounds than can be drawn; they dry', () => {
  const a = person(); const n = new Injury(a.person, a.skel, a); n.cut('foreL');
  for (let i = 0; i < 9; i++) n.add(n.locate(0, 1.2, -0.2), 0.04);
  assert.equal(n.wounds.length, WOUNDS); assert.ok(n.wounds.some((w) => w.cap === 'foreL'), 'the end of a limb stays bloody');
  const w = n.wounds[0]; assert.equal(Injury.dry(w), 0); for (let i = 0; i < 100; i++) n.age(1); assert.ok(Injury.dry(w) > 0.95);
});

test('a limb that is off is drawn in its joint, with fingers and all, and the cut is closed', () => {
  for (const limb of Object.keys(LIMBS)) {
    const a = person(); const g = buildPerson(a.person, a.skel, 1); const n = new Injury(a.person, a.skel, a);
    assert.equal(n.cut(limb), true); assert.equal(n.cut(limb), false); a.cuts = [...n.off]; a.evaluate(); const v = drawn(a, g);
    const inside = new Set(LIMBS[limb].index); const j = B[LIMBS[limb].joint] * 3; let count = 0;
    for (let i = 0; i < v.length / 3; i++) {
      let w = 0; for (let k = 0; k < 4; k++) if (inside.has(g.skinIndex[i * 4 + k])) w += g.skinWeight[i * 4 + k] / 255;
      if (w > 0.99) { count++; assert.ok(Math.hypot(v[i * 3] - a.P[j], v[i * 3 + 1] - a.P[j + 1], v[i * 3 + 2] - a.P[j + 2]) < 0.012, `${limb}: a vertex stands away from the joint`); }
    }
    assert.ok(count > 50, limb);
  }
  const a = person(); const n = new Injury(a.person, a.skel, a); n.cut('armL'); assert.equal(n.cut('foreL'), false, 'the forearm went with the arm'); assert.throws(() => n.cut('tail'), /unknown limb/);
});

test('an arm that hangs hangs, in a walk and while aiming, and comes back; a bad leg makes him sink', () => {
  for (const clip of [null, 'aim']) {
    const a = person(); if (clip) a.play(clip, { fade: 0 }); else a.setLocomotion(1.4); a.wantSlack[1] = 1;
    for (let i = 0; i < 120; i++) a.advance(1 / 60); a.evaluate();
    const s = B.armR * 3; const h = B.handR * 3; const down = a.P[s + 1] - a.P[h + 1]; assert.ok(down > 0.46 * a.skel.armScale, `${clip}: the hand is ${down.toFixed(2)} m below the shoulder`);
    a.wantSlack[1] = 0; for (let i = 0; i < 120; i++) a.advance(1 / 60); a.evaluate(); if (clip) assert.ok(a.P[s + 1] - a.P[h + 1] < 0.2);
  }
  const low = (lame) => { const a = person(); a.setLocomotion(1.2); a.wantLame[0] = lame; let y = 9; for (let i = 0; i < 180; i++) { a.advance(1 / 60); a.evaluate(); if (i > 90) y = Math.min(y, a.P[1]); } return y; };
  assert.ok(low(1) < low(0) - 0.02);
});

test('the player finds his own hands: a fist closes in every joint', () => {
  const a = person(); a.play('punch', { fade: 0, time: 0.02, speed: 0 }); a.evaluate(); a.helpers();
  const f = B.fingR * 3; const t = B.tipR * 3; const h = B.handR * 3; const fold = Math.hypot(a.P[t] - a.P[h], a.P[t + 1] - a.P[h + 1], a.P[t + 2] - a.P[h + 2]);
  assert.ok(fold < 0.118 * a.skel.armScale, 'the fingers come back to the palm: ' + fold); assert.ok(f > 0);
});

test('feet stand on what is under them: on a kerb the hips follow the lower foot, and both soles touch', () => {
  const a = person(); for (let i = 0; i < 60; i++) a.advance(1 / 60); a.evaluate(); const y = a.P[1]; const flat = a.soles();
  a.floors[0] = 0.12; for (let i = 0; i < 60; i++) a.advance(1 / 60); a.evaluate(); const up = a.soles(); assert.ok(Math.abs(up[0] - flat[0] - 0.12) < 0.02 && Math.abs(up[1] - flat[1]) < 0.02, up.join()); assert.ok(Math.abs(a.P[1] - y) < 0.02);
  a.floors[0] = -0.1; for (let i = 0; i < 60; i++) a.advance(1 / 60); a.evaluate(); const down = a.soles(); assert.ok(Math.abs(down[0] + 0.1 - flat[0]) < 0.02 && Math.abs(down[1] - flat[1]) < 0.02, down.join()); assert.ok(a.P[1] < y - 0.07);
});
