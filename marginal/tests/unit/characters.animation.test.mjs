/** Skeleton, clips and playback of the characters. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Animator, clipInfo, gaitRate, gaitWeights, track } from '../../src/characters/animator.js';
import { buildPerson } from '../../src/characters/mesh/dress.js';
import { CLIPS, CLIP_NAMES, ENTER, GAITS, SEAT } from '../../src/characters/clips.js';
import { makePerson } from '../../src/characters/person.js';
import { B, BONE_COUNT, REFERENCE, buildSkeleton, forward, identityPose, rotate, twoBone } from '../../src/characters/skeleton.js';

const H = 1 / 60;
/** Those of DESIGN 6.1, two for GAME_DESIGN C10, and the crouch. */
const DESIGN_CLIPS = `idle walk run sprint jump fall land turn sit drive enterCar exitCar punch aim shoot hit knockdown getUp
  handsUp cower flee phone lieTowel swim tread wave talk buckle collapse crouch sneak roll`.split(/\s+/);

function plain(height = 1.75, preset = 'casual') {
  const p = makePerson({ preset, seed: 3 });
  Object.assign(p.shape, { height, legs: 1, shoulders: 1, hips: 1, head: 1, girth: 0.97 });
  Object.assign(p, { stoop: 0, female: false, manner: { arms: 1, sway: 1, phase: 0, tempo: 1, drift: 0 } });
  p.outfit = { ...p.outfit, items: [], over: null, bottom: { kind: 'trousers', color: 0 } };
  return new Animator(buildSkeleton(p.shape), p);
}
const run = (a, seconds, each) => { for (let t = 0; t < seconds - 1e-9; t += H) { a.advance(H); a.evaluate(); each?.(t); } };
const at = (a, bone, p = [0, 0, 0]) => { const i = B[bone]; const k = a.skel.legScale; const o = rotate(a.Q, i * 4, p[0] * k, p[1] * k, p[2] * k, [0, 0, 0]); return [0, 1, 2].map((j) => a.P[i * 3 + j] + o[j]); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('proportions follow the height, and the head stays nearer to one size', () => {
  let last = null;
  for (let h = 1.5; h <= 1.951; h += 0.05) {
    const s = buildSkeleton({ ...REFERENCE, height: h });
    const P = new Float32Array(BONE_COUNT * 3); const Q = new Float32Array(BONE_COUNT * 4);
    forward(s, identityPose(), 0, s.hipHeight, 0, P, Q);
    const y = (n) => P[B[n] * 3 + 1];
    const crown = y('head') + 0.19 * s.headScale;
    assert.ok(Math.abs(crown - h) < 1e-5, `crown ${crown} for ${h}`);
    assert.ok(Math.abs(y('footL') - 0.08 * s.legScale) < 1e-5, 'ankles at the ankle height');
    const heads = h / (0.23 * s.headScale);
    assert.ok(heads > 6.9 && heads < 8.2, `${heads.toFixed(2)} heads tall`);
    assert.ok(y('hips') / h > 0.52 && y('hips') / h < 0.56);
    const arm = y('armL') - y('handL'); assert.ok(arm / h > 0.27 && arm / h < 0.32, 'arm length ' + arm / h);
    if (last) { assert.ok(s.headScale > last.headScale); assert.ok(s.headScale / last.headScale < s.legScale / last.legScale); }
    last = s;
  }
});

test('two-bone IK reaches its target and bends the right way', () => {
  const q = new Float32Array(8); const o = [0, 0, 0];
  for (const [e, pole, bend] of [[[0.1, -0.4, -0.2], [0.3, -0.5, 1], 1], [[0, -0.7, 0.2], [0, 0, -1], -1], [[0.3, 0.2, -0.3], [1, -1, 0], 1]]) {
    twoBone([0, 0, 0], e, 0.42, 0.4, pole, bend, q, 0, 4);
    const mid = rotate(q, 0, 0, -0.42, 0, [0, 0, 0]); rotate(q, 4, 0, -0.4, 0, o);
    assert.ok(dist([mid[0] + o[0], mid[1] + o[1], mid[2] + o[2]], e) < 1e-5);
    const along = (mid[0] * e[0] + mid[1] * e[1] + mid[2] * e[2]) / (e[0] ** 2 + e[1] ** 2 + e[2] ** 2);
    const out = mid.map((v, i) => v - along * e[i]);
    assert.ok(out[0] * pole[0] + out[1] * pole[1] + out[2] * pole[2] > 0, 'on the side of the pole');
    // hinge about the common X axis: an elbow closes towards −Z of the upper arm, a knee towards +Z
    const lower = [0, 0, 0]; rotate(q, 4, 0, -1, 0, lower); const inv = [-q[0], -q[1], -q[2], q[3]]; rotate(inv, 0, ...lower, lower);
    assert.ok(Math.abs(lower[0]) < 1e-5 && lower[2] * bend <= 1e-6);
  }
});

test('every clip exists, has a positive duration, and loops meet at the ends', () => {
  assert.deepEqual([...CLIP_NAMES].sort(), [...DESIGN_CLIPS].sort());
  for (const name of Object.keys(CLIPS)) {
    const t = track(name);
    if (CLIP_NAMES.includes(name)) { const i = clipInfo(name); assert.ok(i.duration > 0.1 && i.duration < 10, name); assert.equal(i.loop, !!CLIPS[name].loop); }
    assert.ok(t.q.every(Number.isFinite) && t.hips.every(Number.isFinite), name);
    if (!t.loop) continue;
    const n = BONE_COUNT * 4; const last = (t.frames - 1) * n;
    for (let b = 0; b < B.eyes; b++) {
      let d = 0; let step = 0;
      for (let j = 0; j < 4; j++) { d += t.q[b * 4 + j] * t.q[last + b * 4 + j]; step += t.q[last - n + b * 4 + j] * t.q[last + b * 4 + j]; }
      assert.ok(Math.abs(d) > 0.99999, `${name}: bone ${b} differs at the ends`);
      assert.ok(Math.abs(step) > 0.95, `${name}: bone ${b} snaps in the last frame`);
    }
    for (let j = 0; j < 3; j++) assert.ok(Math.abs(t.hips[j] - t.hips[(t.frames - 1) * 3 + j]) < 1e-5, name);
  }
  assert.equal(clipInfo('knockdown').loop, false);
  assert.throws(() => clipInfo('cartwheel'));
  assert.throws(() => clipInfo('constructor'));
});

test('no clip lets a bone jump between two frames', () => {
  for (const name of Object.keys(CLIPS)) {
    const t = track(name); const n = BONE_COUNT * 4;
    for (let f = 1; f < t.frames; f++) for (let b = 0; b < B.eyes; b++) {
      let d = 0; for (let j = 0; j < 4; j++) d += t.q[(f - 1) * n + b * 4 + j] * t.q[f * n + b * 4 + j];
      const angle = 2 * Math.acos(Math.min(1, Math.abs(d)));
      assert.ok(angle < 1.15, `${name}: ${Object.keys(B)[b]} turns ${angle.toFixed(2)} rad in frame ${f}`);
    }
  }
});

test('locomotion weights sum to 1 and are pure at the reference speeds', () => {
  for (let v = 0; v <= 9; v += 0.05) {
    const w = gaitWeights(v);
    assert.ok(Math.abs(w.reduce((a, b) => a + b) - 1) < 1e-9 && w.every((x) => x >= 0), `v ${v}: ${w}`);
  }
  assert.deepEqual(gaitWeights(0).map(Math.round), [1, 0, 0, 0]);
  for (const [v, i] of [[1.4, 1], [3.5, 2], [6, 3]]) assert.ok(gaitWeights(v)[i] > 0.999, 'pure at ' + v);
});

test('playback matches the stride at 1.4, 3.5 and 6 m/s', () => {
  for (const [name, v] of [['walk', 1.4], ['run', 3.5], ['sprint', 6]]) {
    assert.ok(Math.abs(gaitRate(v) * GAITS[name].stride - v) < 1e-6);
    assert.ok(Math.abs(gaitRate(v) * clipInfo(name).duration - 1) < 1e-6, 'the clip plays at its own speed');
    assert.ok(Math.abs(gaitRate(v, 1.1) * 1.1 - gaitRate(v)) < 1e-9, 'longer legs step more slowly');
  }
});

test('feet do not slide and do not sink, for short and tall people', () => {
  for (const height of [1.5, 1.75, 1.95]) for (const v of [0.8, 1.4, 1.9, 2.8, 3.5, 6]) {
    const a = plain(height); a.setLocomotion(v); a.speed = v; run(a, 1);
    const dt = 1 / 240; const period = 1 / gaitRate(v, a.skel.legScale);
    let prev = null; let low = 0; const slip = [];
    for (let t = 0; t < period; t += dt) {
      a.advance(dt); a.evaluate();
      const now = ['footL', 'footR'].map((f) => { const ball = at(a, f, [0, -0.08, -0.135]); const heel = at(a, f, [0, -0.08, 0.055]); low = Math.min(low, ball[1], heel[1]); return { ball, heel }; });
      // The ball of the foot carries it from the time the heel strike has rolled off until push-off.
      if (prev) now.forEach((f, i) => { if (f.ball[1] < 0.004 && prev[i].ball[1] < 0.004) slip.push(Math.abs((f.ball[2] - prev[i].ball[2]) / dt - v)); });
      prev = now;
    }
    slip.sort((x, y) => x - y);
    const median = slip[slip.length >> 1];
    assert.ok(slip.length > 10, 'there is a stance');
    assert.ok(median < 0.06 * v + 0.03, `${height} m at ${v} m/s: the standing foot moves at ${median.toFixed(3)} m/s`);
    assert.ok(low > -0.012, `${height} m at ${v} m/s: a foot is ${(-low * 100).toFixed(1)} cm in the ground`);
  }
});

test('play resolves true at the end and false when interrupted', async () => {
  const a = plain(); const log = [];
  a.play('punch').then((r) => log.push(['punch', r]));
  run(a, 0.3); await null; assert.deepEqual(log, []);
  run(a, 0.4); await null; assert.deepEqual(log, [['punch', true]]);
  // it holds the last frame until something else happens
  const hold = a.clip; assert.ok(hold.ended); const body = () => a.q.slice(0, B.eyes * 4); const before = body(); run(a, 0.5); assert.deepEqual(body(), before);   // the eyes go on blinking
  a.play('wave').then((r) => log.push(['wave', r])); run(a, 0.2);
  a.play('hit').then((r) => log.push(['hit', r])); await null; await null;
  assert.deepEqual(log[1], ['wave', false]);
  a.stop(); await null; await null; assert.deepEqual(log[2], ['hit', false]);
  a.play('idle').then((r) => log.push(['idle', r])); run(a, 20); await null; assert.equal(log.length, 3, 'a loop does not end');
  a.dispose(); await null; await null; assert.deepEqual(log[3], ['idle', false]);
  assert.throws(() => plain().play('nothing'));
  const b = plain(); let looped = null; b.play('talk', { loop: false }).then((r) => { looped = r; }); run(b, 5.2); await null; assert.equal(looped, true);
});

test('who takes the body back: setLocomotion after a gesture, not after a fall', () => {
  const a = plain();
  a.play('punch'); run(a, 0.2); a.setLocomotion(1.4); assert.equal(a.clip.name, 'punch', 'a running clip is not cut off'); run(a, 0.6); a.setLocomotion(1.4); assert.equal(a.clip, null);
  a.play('talk'); a.setLocomotion(0); assert.ok(a.clip); a.setLocomotion(1); assert.equal(a.clip, null);
  a.play('knockdown'); run(a, 2); a.setLocomotion(1); assert.equal(a.clip.name, 'knockdown'); a.play('getUp'); run(a, 2.5); a.setLocomotion(1); assert.equal(a.clip, null);
});

test('a cross-fade starts at the old pose and never jumps', () => {
  const a = plain(); a.setLocomotion(3.5); run(a, 1);
  let prev = at(a, 'handR'); let most = 0;
  for (const name of ['wave', 'aim', 'cower', 'handsUp', 'talk']) {
    a.play(name, { fade: 0.25 });
    a.advance(1e-6); a.evaluate(); assert.ok(dist(prev, at(a, 'handR')) < 0.01, name + ' starts elsewhere');
    prev = at(a, 'handR');
    run(a, 0.5, () => { const h = at(a, 'handR'); most = Math.max(most, dist(h, prev)); prev = h; });
  }
  assert.ok(most < 0.2, `hand moves ${most.toFixed(2)} m in one tick`);
});

test('upper-body clips leave the legs to the walk', () => {
  const a = plain(); const b = plain(); a.setLocomotion(1.4); b.setLocomotion(1.4); a.play('phone', { layer: 'upper' });
  run(a, 1); run(b, 1);
  assert.ok(dist(at(a, 'footL'), at(b, 'footL')) < 1e-4); assert.ok(at(a, 'handR')[1] > at(b, 'handR')[1] + 0.4);
  a.stop(0.2, 'upper'); run(a, 0.4); run(b, 0.4); assert.ok(dist(at(a, 'handR'), at(b, 'handR')) < 0.01);
});

test('setPose shows the first frame at once and costs nothing afterwards', () => {
  const a = plain(); a.setPose('cower'); const q = a.q.slice();
  const t = track('cower'); let d = 0; for (let j = 0; j < 4; j++) d += q[B.shinL * 4 + j] * t.q[B.shinL * 4 + j]; assert.ok(Math.abs(d) > 0.9999);
  assert.equal(a.advance(H), false); a.setLocomotion(0); assert.equal(a.advance(H), false, 'standing still does not wake it'); a.setLocomotion(1.4); assert.equal(a.advance(H), true);
});

test('lookAt turns head and eyes within limits and gives up behind', () => {
  const a = plain(); a.play('sit', { fade: 0 }); run(a, 0.1);
  const facing = () => { const v = rotate(a.Q, B.head * 4, 0, 0, -1, [0, 0, 0]); return Math.atan2(-v[0], -v[2]); };
  const rest = facing();
  a.aimHead(5, 1, -5); run(a, 1.5); const right = facing() - rest; assert.ok(right < -0.5 && right > -1.0, 'towards +X: ' + right);
  a.aimHead(-50, 1, 0); run(a, 1.5); assert.ok(facing() - rest > 1 && facing() - rest < 1.35);
  a.aimHead(0.2, 1, 5); run(a, 1.5); assert.ok(Math.abs(facing() - rest) < 0.25, 'behind');
  a.aimHead(null); run(a, 1.5); assert.ok(Math.abs(facing() - rest) < 0.15);
});

test('seated: hands on the rim, feet on the floor, for every height', () => {
  const { x, y, z, radius } = SEAT.wheel;
  for (const h of [1.5, 1.75, 1.95]) {
    const a = plain(h); a.play('drive', { fade: 0 }); run(a, 0.2);
    for (const s of ['L', 'R']) {
      const palm = at(a, 'hand' + s, [0, -0.06, 0]);
      assert.ok(Math.abs(dist(palm, [x, y, z]) - radius) < 0.075, `${h} m: palm ${dist(palm, [x, y, z]).toFixed(3)} m from the hub`);
      const sole = at(a, 'foot' + s, [0, -0.08, 0.055])[1]; assert.ok(Math.abs(sole + SEAT.floor) < 0.05, `${h} m: heel at ${sole.toFixed(3)}`);
    }
    const left = at(a, 'handL')[1]; a.steer = 0.8; run(a, 0.1); assert.ok(at(a, 'handL')[1] > left + 0.05, 'steering right lifts the left hand');
    assert.ok(at(a, 'head', [0, 0.19, 0])[1] < 0.92, 'fits under a roof');
    a.play('sit', { fade: 0, floor: 0.45 }); run(a, 0.1); assert.ok(Math.abs(at(a, 'footL', [0, -0.08, 0.055])[1] + 0.45) < 0.03);
  }
});

test('enterCar ends exactly in the first frame of drive on the seat, from either side; exitCar goes back', () => {
  for (const h of [1.55, 1.9]) for (const [side, s] of [['L', 1], ['R', -1]]) for (const y of [0.36, ENTER.seat.y, 0.78]) {
    const a = plain(h); const seat = { x: s * 0.86, y, z: -0.05 };
    a.play('enterCar', { side, seat, fade: 0 }); a.evaluate(); assert.ok(Math.abs(at(a, 'hips')[0]) < 0.01 && Math.abs(at(a, 'footR', [0, -0.08, 0])[1]) < 0.01);
    run(a, clipInfo('enterCar').duration + 0.1);
    assert.ok(dist(at(a, 'hips'), [seat.x, seat.y, seat.z]) < 0.002, `${side} ${h}: hips at ${at(a, 'hips')}`);
    const d = plain(h); d.play('drive', { fade: 0, floor: undefined }); d.evaluate();
    const head = at(d, 'head'); assert.ok(dist(at(a, 'head'), [head[0] + seat.x, head[1] + seat.y, head[2] + seat.z]) < 0.03);
    a.play('exitCar', { side, seat, fade: 0 }); a.evaluate(); assert.ok(dist(at(a, 'hips'), [seat.x, seat.y, seat.z]) < 0.002);
    run(a, clipInfo('exitCar').duration + 0.1); assert.ok(Math.abs(at(a, 'hips')[0]) < 0.01 && Math.abs(at(a, 'footL', [0, -0.08, 0])[1]) < 0.01);
  }
});

test('a knocked-down person lands the way the push goes, on the ground, and can get up', () => {
  for (let deg = 0; deg < 360; deg += 30) {
    const heading = 0.7; const w = deg * Math.PI / 180; const a = plain();
    a.play('knockdown', { dir: { x: Math.sin(w), z: -Math.cos(w) }, heading }); run(a, 1.5);
    const [hx, , hz] = at(a, 'head'); const [fx, , fz] = at(a, 'footL');
    // the character's own frame, turned back to the world
    const lx = hx - fx; const lz = hz - fz; const wx = lx * Math.cos(heading) - lz * Math.sin(heading); const wz = lx * Math.sin(heading) + lz * Math.cos(heading);
    const off = Math.atan2(Math.sin(Math.atan2(wx, -wz) - w), Math.cos(Math.atan2(wx, -wz) - w));
    assert.ok(Math.abs(off) < 0.45, `${deg}°: fell ${(off * 57.3).toFixed(0)}° beside it`);
    for (let b = 0; b < B.eyes; b++) assert.ok(a.P[b * 3 + 1] > -0.02 && a.P[b * 3 + 1] < 0.6, `${deg}°: ${Object.keys(B)[b]} at ${a.P[b * 3 + 1].toFixed(2)}`);
    a.play('getUp'); run(a, 2.1); assert.ok(at(a, 'head')[1] > 1.5); a.setLocomotion(1.4); run(a, 0.5); assert.equal(a.clip, null);
  }
});

const cast = (preset, seed = 0, outfit = null) => { const p = makePerson({ preset, seed, outfit }); return new Animator(buildSkeleton(p.shape), p); };
/** Largest way of a joint between the pose shown now and the one after the next tick. */
function step(a) { const from = a.P.slice(0, B.eyes * 3); a.advance(H); a.evaluate(); let most = 0; for (let b = 0; b < B.eyes; b++) most = Math.max(most, Math.hypot(a.P[b * 3] - from[b * 3], a.P[b * 3 + 1] - from[b * 3 + 1], a.P[b * 3 + 2] - from[b * 3 + 2])); return most; }

test('getUp goes on from the way a person lies: no joint jumps, for every direction and on slopes', () => {
  for (const preset of ['tico', 'tiaGraca', 'caixao']) for (let deg = 0; deg < 360; deg += 30) for (const ground of [null, { x: 0.3, y: 0.95, z: 0 }, { x: 0, y: 0.95, z: -0.3 }]) {
    const w = deg * Math.PI / 180; const a = cast(preset); const id = `${preset} ${deg}° ${JSON.stringify(ground)}`;
    run(a, 0.3); a.play('knockdown', { dir: { x: Math.sin(w), z: -Math.cos(w) }, ground }); let most = 0;
    for (let i = 0; i < 90; i++) most = Math.max(most, step(a));
    assert.ok(most < 0.15, `${id}: ${most.toFixed(3)} m in a tick of the fall`);
    a.play('getUp'); const first = step(a); assert.ok(first < 0.03, `${id}: ${first.toFixed(3)} m in the first tick of getUp`);
    for (let i = 0; i < 120; i++) { const d = step(a); assert.ok(d < 0.1, `${id}: ${d.toFixed(3)} m in tick ${i} of getUp`); }
    // Every joint stays above the ground plane.
    a.play('knockdown', { dir: { x: Math.sin(w), z: -Math.cos(w) }, ground, fade: 0 }); run(a, 1.5); a.play('getUp');
    run(a, 0.6, () => { for (let b = 0; b < B.eyes; b++) { const n = ground || { x: 0, y: 1, z: 0 }; const h = (a.P[b * 3] * n.x + a.P[b * 3 + 1] * n.y + a.P[b * 3 + 2] * n.z) / Math.hypot(n.x, n.y, n.z); assert.ok(h > -0.01, `${id}: ${Object.keys(B)[b]} ${(h * 100).toFixed(0)} cm`); } });
  }
});

test('nobody sinks into the ground when lying or getting up: the skin of the stoutest and of the thinnest', () => {
  const lowest = (a, g) => {
    let low = 9; const p = g.position; a.helpers();
    for (let i = 0; i < p.length / 3; i++) { let y = 0; for (let j = 0; j < 4; j++) { const w = g.skinWeight[i * 4 + j] / 255; const o = g.skinIndex[i * 4 + j] * 12 + 4; if (w) y += w * (a.skin[o] * p[i * 3] + a.skin[o + 1] * p[i * 3 + 1] + a.skin[o + 2] * p[i * 3 + 2] + a.skin[o + 3]); } low = Math.min(low, y); }
    return low;
  };
  // Stout, tall and heavy, thin, small; the stoutest once more without her skirt and apron, which are pressed flat.
  const plainClothes = { bottom: { kind: 'trousers', color: 0 }, top: { kind: 'tee', color: 0 }, apron: null, items: [] };
  for (const [preset, outfit, allowed] of [['tiaGraca', plainClothes, 0.03], ['tiaGraca', null, 0.1], ['caixao', null, 0.035], ['mestreZe', null, 0.035], ['nigel', { hat: null }, 0.035], ['iris', null, 0.035], ['tico', null, 0.035]]) {
    const a = cast(preset, 0, outfit); const g = buildPerson(a.person, a.skel, 1);
    for (const [name, z] of [['knockdown', 1], ['knockdown', -1], ['getUp', 1], ['getUp', -1], ['lieTowel', 0]]) {
      if (z) a.play('knockdown', { dir: { x: 0, z }, fade: 0 }); if (name !== 'knockdown') a.play(name, { fade: 0 });
      for (let k = 0; k <= 12; k++) {
        a.clip.t = k / 12 * a.clip.tr.duration; a.evaluate(); const low = lowest(a, g);
        assert.ok(low > -allowed, `${preset} ${name} ${z} at ${k}/12: ${(low * 100).toFixed(1)} cm`);
        if (name === 'lieTowel' || (name === 'knockdown' && k === 12)) assert.ok(low < 0.03, `${preset} ${name}: floats ${(low * 100).toFixed(1)} cm above the ground`);
      }
    }
  }
});

test('changing clips while looking at somebody does not turn the head twice', () => {
  const a = plain(); const yaw = () => { const v = rotate(a.Q, B.head * 4, 0, 0, -1, [0, 0, 0]); return Math.atan2(-v[0], -v[2]); };
  const look = () => a.aimHead(5, 1.6, -1.5);
  look(); run(a, 1.5, look); let prev = yaw(); assert.ok(prev < -0.9, `looks to the right: ${prev}`);
  const check = (what) => run(a, 0.6, (t) => { look(); const now = yaw(); assert.ok(Math.abs(now - prev) < 0.12, `${what}: head turns ${(now - prev).toFixed(2)} rad in a tick at ${t.toFixed(2)} s`); assert.ok(Math.abs(now) < 1.5, `${what}: ${now.toFixed(2)} rad`); prev = now; });
  for (const name of ['wave', 'hit', 'talk', 'phone', 'handsUp', 'talk']) { a.play(name); check(name); }
  a.stop(); check('stop'); a.play('punch'); check('punch'); run(a, 0.3, look); prev = yaw(); a.setLocomotion(1.4); check('back to walking');
});

test('the lean into a turn goes over into a clip without a jump', () => {
  const a = plain(); a.setLocomotion(6, 1); run(a, 2); const roll = () => Math.asin(rotate(a.Q, 0, 1, 0, 0, [0, 0, 0])[1]);
  let prev = roll(); assert.ok(Math.abs(prev) > 0.2); a.play('aim');
  run(a, 0.4, () => { const r = roll(); assert.ok(Math.abs(r - prev) < 0.07); prev = r; }); assert.ok(Math.abs(prev) < 0.05);
});

test('setPose with a trolley, a stick or a telephone shows the pose that play shows', () => {
  let stick = 0; while (!makePerson({ preset: 'oldMan', seed: stick }).outfit.items.some((i) => i.kind === 'stick')) stick++;
  for (const [preset, seed] of [['donaAmelia', 0], ['oldMan', stick], ['casual', 1]]) for (const name of ['idle', 'talk', 'sit', 'lieTowel', 'handsUp', 'cower', 'phone', 'aim']) {
    const a = cast(preset, seed); run(a, 0.5); a.setPose(name); const b = cast(preset, seed); run(b, 0.5); b.play(name, { speed: 0 }); run(b, 3);
    const d = dist(at(a, 'handR'), at(b, 'handR')); assert.ok(d < 0.01, `${preset} ${name}: right hand ${d.toFixed(2)} m apart`);
    assert.ok(Math.abs(a.propScale - b.propScale) < 1e-3, `${preset} ${name}: prop ${a.propScale} and ${b.propScale}`);
  }
  const a = cast('casual', 1); a.setPose('phone'); assert.equal(a.propScale, 1, 'the telephone is there');
  const up = cast('donaAmelia'); up.play('handsUp'); run(up, 2); assert.ok(at(up, 'handR')[1] > 1.3 && at(up, 'handL')[1] > 1.3, 'both hands up');
});

test('play fades from a pose that setPose froze', () => {
  const a = plain(); a.setPose('cower'); const low = at(a, 'hips')[1];
  a.play('idle', { fade: 0.5 }); assert.ok(step(a) < 0.03); assert.ok(at(a, 'hips')[1] < low + 0.05); run(a, 0.6); assert.ok(at(a, 'hips')[1] > 0.85);
  a.setPose('cower'); a.play('idle', { fade: 0 }); step(a); assert.ok(at(a, 'hips')[1] > 0.85, 'fade 0 still means at once');
});

test('speeds that no person has, and values that are no numbers, do no lasting harm', () => {
  for (const bad of [[Infinity, 0], [-Infinity, 0], [NaN, NaN], [undefined, undefined], [1e9, -Infinity], [1, Infinity]]) {
    const a = plain(); a.setLocomotion(...bad); run(a, 1); assert.ok(a.speed >= 0 && a.speed <= 12, `${bad}: ${a.speed}`); assert.ok(a.P.every(Number.isFinite) && a.skin.every(Number.isFinite), String(bad));
    a.setLocomotion(1.4); run(a, 2); assert.ok(Math.abs(a.speed - 1.4) < 0.01 && a.P.every(Number.isFinite));
  }
});
