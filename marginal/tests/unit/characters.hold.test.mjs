/** Firearms in the hands: carried, raised, loaded, out of a window; the crouch. In Node, without pictures. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Animator } from '../../src/characters/animator.js';
import { GRIP, LOADING } from '../../src/characters/hold.js';
import { makePerson } from '../../src/characters/person.js';
import { ANKLE, B, buildSkeleton, mul, rotate } from '../../src/characters/skeleton.js';
import { VEHICLES } from '../../src/content/vehicles.js';
import { windowOf } from '../../src/gameplay/combat/cars.js';
import { gripOf } from '../../src/gameplay/combat/models.js';
import { designOf } from '../../src/vehicles/visual/designs.js';

const H = 1 / 60; const LONG = ['smg', 'shotgun', 'rifle']; const GUNS = ['pistol', 'revolver', ...LONG];
function person(height = 1.75, preset = 'casual', seed = 3) { const p = makePerson({ preset, seed }); p.shape.height = height; return new Animator(buildSkeleton(p.shape), p); }
const run = (a, seconds, each) => { for (let t = 0; t < seconds - 1e-9; t += H) { a.advance(H); a.evaluate(); each?.(t); } };
const palm = (a, side) => { const i = B['hand' + side]; const o = rotate(a.Q, i * 4, 0, -0.08 * a.skel.armScale, 0, [0, 0, 0]); return [0, 1, 2].map((j) => a.P[i * 3 + j] + o[j]); };
/** The weapon as it is drawn: fixed to the palm of the hand `side`. */
function weapon(a, grip, side = 'R') {
  const q = new Float32Array(4); mul(a.Q, B['hand' + side] * 4, GRIP[grip.long ? 'long' : 'short'], 0, q, 0); const at = palm(a, side);
  return { at, point: (p) => rotate(q, 0, ...p, [0, 0, 0]).map((v, j) => v + at[j]), way: rotate(q, 0, 0, 0, -1, [0, 0, 0]), up: rotate(q, 0, 0, 1, 0, [0, 0, 0]) };
}
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const angle = (p, q) => Math.acos(Math.min(1, (p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) / Math.hypot(...q)));
const raise = (a, d = [0, 0, -1]) => { const l = Math.hypot(...d); a.hold.up = 1; for (let j = 0; j < 3; j++) a.hold.d[j] = d[j] / l; };

test('a long gun: the left hand is at the fore-end while he stands, walks, runs, turns, jumps, crouches and aims, whatever his height', () => {
  for (const height of [1.55, 1.75, 1.93]) for (const id of LONG) for (const [speed, up, crouch, clip] of [[0, 0, 0], [1.4, 0, 0], [3.5, 0, 0], [6, 0, 0], [0, 1, 0], [1.9, 1, 0], [0, 0, 1], [1.1, 0, 1], [0, 1, 1], [0, 0, 0, 'fall'], [0, 0, 0, 'land']]) {
    const a = person(height); const grip = gripOf(id); a.setHold(grip); a.setLocomotion(speed); a.wantCrouch = crouch; if (up) { a.play('aim', { layer: 'upper' }); raise(a); } if (clip) a.play(clip);
    run(a, 1.2); let worst = 0; run(a, 1, () => { worst = Math.max(worst, dist(palm(a, 'L'), weapon(a, grip).point(grip.fore))); });
    assert.ok(worst < 0.03, `${id}, ${height} m, ${speed} m/s, up ${up}, crouch ${crouch}, ${clip}: ${(100 * worst).toFixed(1)} cm`);
  }
});

test('raised, the barrel lies on the line of fire, sights up, the stock at the shoulder, up a slope and down', () => {
  for (const id of GUNS) for (const d of [[0, 0, -1], [0.3, 0, -1], [-0.3, 0, -1], [0, 0.6, -1], [0, -0.5, -1]]) for (const speed of [0, 1.4]) {
    const a = person(); const grip = gripOf(id); a.setHold(grip); a.setLocomotion(speed); a.play('aim', { layer: 'upper' }); raise(a, d); run(a, 0.8);
    run(a, 0.5, () => { const w = weapon(a, grip); assert.ok(angle(w.way, d) < 0.03, `${id} ${d}: ${angle(w.way, d).toFixed(3)} rad`); assert.ok(w.up[1] > 0.8); });
    const w = weapon(a, grip); if (grip.long) { const s = B.armR * 3; assert.ok(dist(w.point([0, ...grip.butt]), [a.P[s], a.P[s + 1], a.P[s + 2]]) < 0.13, id + ' at the shoulder'); }
    const eye = a.P[B.head * 3 + 1] + 0.075; const sight = w.point([0, 0.1, 0])[1]; if (d[1] === 0) assert.ok(eye - sight < 0.13 && eye - sight > -0.05, `${id}: the eye is ${(100 * (eye - sight)).toFixed(0)} cm over the sights`);
  }
});

test('lowered, a short gun leaves the arms to the walk; nothing jumps when it comes up, is loaded, or he runs off', () => {
  const free = person(); const a = person(); a.setHold(gripOf('pistol')); free.setLocomotion(1.4); a.setLocomotion(1.4); run(free, 1); run(a, 1); assert.ok(dist(palm(a, 'R'), palm(free, 'R')) < 1e-5);
  for (const id of GUNS) {
    const b = person(); b.setHold(gripOf(id)); run(b, 0.5); let last = [palm(b, 'L'), palm(b, 'R')]; let most = 0; let where = '';
    const watch = () => { const now = [palm(b, 'L'), palm(b, 'R')]; for (const i of [0, 1]) { const d = dist(now[i], last[i]); if (d > most) { most = d; where = `${i ? 'right' : 'left'}, raised ${b.hold.up.toFixed(2)}, loaded ${b.hold.loaded.toFixed(2)}, ${b.speed.toFixed(1)} m/s`; } } last = now; };
    const over = (seconds, f) => { const n = Math.round(seconds / H); for (let i = 0; i < n; i++) { f(i / n); b.advance(H); b.evaluate(); watch(); } };
    over(0.3, (k) => { raise(b); b.hold.up = Math.min(1, k * 0.3 * 6.5); }); over(1.6, (k) => { b.hold.up = Math.max(0, 1 - k * 1.6 * 6.5); b.hold.loaded = k; }); b.hold.loaded = -1; over(0.4, () => {}); b.setLocomotion(3); over(0.6, () => {}); b.setLocomotion(0); over(0.5, () => {});
    assert.ok(most < 0.2, `${id}: a hand goes ${(100 * most).toFixed(0)} cm in one tick, ${where}`);
  }
});

test('loading: the left hand goes to the weapon, to the belt and back; the shells one by one', () => {
  for (const id of GUNS) {
    const grip = gripOf(id); const a = person(); a.setHold(grip); a.hold.loaded = 0; run(a, 0.4); const near = { well: Infinity, belt: Infinity }; let high = 0;
    for (let t = 0; t < 1; t += H / 1.6) {
      a.hold.loaded = t; a.advance(H); a.evaluate(); const l = palm(a, 'L'); const w = weapon(a, grip); near.well = Math.min(near.well, dist(l, w.point(grip.well))); near.belt = Math.min(near.belt, dist(l, [a.P[0] - 0.165, a.P[1] + 0.05, a.P[2] - 0.15])); high = Math.max(high, l[1]);
      assert.ok(w.at[1] > a.P[1] && w.at[1] < a.P[B.neck * 3 + 1], id + ': before the chest');
    }
    assert.ok(near.well < 0.04 && near.belt < 0.09, `${id}: ${JSON.stringify(near)}`);
  }
  for (const list of Object.values(LOADING)) { assert.equal(list[0][0], 0); assert.equal(list.at(-1)[0], 1); for (let i = 1; i < list.length; i++) assert.ok(list[i][0] > list[i - 1][0]); }
  assert.deepEqual(LOADING.shells[0].slice(1, 2), LOADING.shells.at(-1).slice(1, 2), 'the next shell begins where the last one ended');
});

test('at the wheel: one hand out of the window, the other on the rim; both come in to load', () => {
  for (const [side, d, pane] of [['L', [-1, 0, -0.2], 0.46], ['L', [0, 0, -1], 0.46], ['R', [1, 0, -0.3], 0], ['R', [0.3, 0.1, -1], 0]]) {
    const a = person(); const grip = gripOf('smg', true); a.play('drive', { fade: 0 }); a.setHold(grip); a.hold.side = side === 'L' ? 0 : 1; a.hold.pane = pane; run(a, 0.5); const other = side === 'L' ? 'R' : 'L'; const rim = palm(a, other);
    raise(a, d); run(a, 0.6); assert.ok(angle(weapon(a, grip, side).way, d) < 0.03, `${side} ${d}`); if (pane) assert.ok(palm(a, side)[0] < -(pane + 0.05), `${side} ${d}: the hand is out, ${palm(a, side)[0].toFixed(2)}`);
    assert.ok(dist(palm(a, other), rim) < 0.12, 'the other one steers');
    a.hold.up = 0; run(a, 0.2); a.hold.side = 1; a.hold.loaded = 0.5; run(a, 0.5); for (const s of ['L', 'R']) assert.ok(Math.abs(palm(a, s)[0]) < 0.4 && palm(a, s)[2] < 0, 'inside');
  }
});

/** A driver of a vehicle of the catalogue with a pistol at his left window, or at the one across. */
function atWheel(id, spec, height = 1.75, side = 0) {
  const seat = spec.seats[0]; const w = windowOf(id, spec.dims, seat); const pane = spec.dims.width * 0.46 + (side ? -seat.x : seat.x);
  const a = person(height); a.play('drive', { fade: 0 }); a.setHold(gripOf('pistol', true)); Object.assign(a.hold, { side, pane, sill: w.sill, front: w.front, rear: w.rear }); return { a, w, pane, seat };
}
const CLOSED = Object.entries(VEHICLES).filter(([, spec]) => spec.wheels > 3 && spec.seats[0].x < 0);

test('out of the window the arm lies over the door and goes through the window beside the driver, not through a pillar, the rear window or the panel, in every car and direction', () => {
  assert.ok(CLOSED.length > 12); let bodies = 0;
  for (const [id, spec] of CLOSED) for (const height of [1.6, 1.79, 1.9]) {
    // The opening itself, from the design: m from the nose, which is half the wheelbase and the overhang before the middle between the axles.
    const { a, w, pane, seat } = atWheel(id, spec, height); const opening = designOf(id)?.windows?.[0]; const n = (z) => seat.z + z + spec.dims.wheelbase / 2 + spec.dims.overhangF; if (opening) bodies++;
    assert.ok(w.sill > -0.4 && w.sill < 0.6, `${id}: ${w.sill}`);
    for (const d of [[0, 0, -1], [-0.3, 0, -1], [-0.7, 0, -0.7], [-1, 0, -0.35], [-1, -0.1, -0.4], [-1, 0.1, 0], [-1, 0, 0], [-1, 0, 0.3], [-0.85, 0, 0.5]]) {
      raise(a, d); run(a, 0.6); const what = `${id}, ${height} m, ${d}`; let met = 0;
      assert.ok(palm(a, 'L')[0] < -(pane + 0.05), what + ': the hand is out'); assert.ok(angle(weapon(a, a.hold.what, 'L').way, d) < 0.03, what);
      for (const [from, to] of [['armL', 'foreL'], ['foreL', 'handL']]) {
        const p = B[from] * 3; const q = B[to] * 3; const t = (-pane - a.P[p]) / (a.P[q] - a.P[p]); if (!(t > 0 && t < 1)) continue; met++;
        const y = a.P[p + 1] + t * (a.P[q + 1] - a.P[p + 1]); const at = n(a.P[p + 2] + t * (a.P[q + 2] - a.P[p + 2]));
        assert.ok(y > w.sill + 0.02, `${what}: ${(100 * (y - w.sill)).toFixed(1)} cm over the sill`);
        if (opening) assert.ok(at > opening[0] + 0.05 && at < opening[1] - 0.05, `${what}: crosses the pane ${at.toFixed(2)} m from the nose, the window is from ${opening[0]} to ${opening[1]}`);
      }
      assert.equal(met, 1, what + ': out through the pane once'); assert.ok(palm(a, 'L')[1] < Math.max(w.sill, 0.42) + 0.3, what);
    }
  }
  assert.ok(bodies > 30);
});

test('the arm goes from one direction to the next without a jump, also where a pillar stops it', () => {
  for (const id of ['sedan_a', 'van_a', 'coupe_a']) {
    const { a } = atWheel(id, VEHICLES[id]); const joints = () => ['foreL', 'handL'].map((b) => [0, 1, 2].map((j) => a.P[B[b] * 3 + j])); raise(a); run(a, 0.6); let last = joints(); let most = 0;
    for (let t = 0; t <= 2.6; t += 0.01) { raise(a, [-Math.sin(t), 0, -Math.cos(t)]); a.advance(H); a.evaluate(); const now = joints(); now.forEach((p, i) => { most = Math.max(most, dist(p, last[i])); }); last = now; }
    assert.ok(most < 0.025, `${id}: ${(100 * most).toFixed(1)} cm for a hundredth of a radian`);
  }
});

test('to the window across he leans over, and the weapon comes nearer to it by more than a hand', () => {
  const { a, pane } = atWheel('sedan_a', VEHICLES.sedan_a, 1.79, 1); assert.ok(a.hold.across); raise(a, [1, 0, 0]); run(a, 0.6); const reach = palm(a, 'R')[0]; assert.ok(angle(weapon(a, a.hold.what, 'R').way, [1, 0, 0]) < 0.03);
  a.hold.pane = 0; run(a, 0.3); assert.ok(reach - palm(a, 'R')[0] > 0.1, `${(reach - palm(a, 'R')[0]).toFixed(2)} m`); assert.ok(reach < pane - 0.1, 'and stays inside');
});

test('other business takes the hands: a fall, a swim, hands up; a hanging arm hangs, a lost one is left alone', () => {
  const grip = gripOf('rifle');
  for (const clip of ['knockdown', 'handsUp', 'punch']) { const a = person(); const b = person(); a.setHold(grip); run(a, 0.5); a.play(clip); b.play(clip); run(a, 0.4); run(b, 0.4); assert.ok(dist(palm(a, 'L'), palm(b, 'L')) < 0.02, clip); }
  const a = person(); a.setHold(grip); a.wantSlack[0] = 1; run(a, 1.5); assert.ok(palm(a, 'L')[1] < 0.85, 'hangs');
  a.setHold(null); assert.equal(a.hold.on, false); run(a, 0.2);
});

test('the crouch: lower by a third of a metre, both soles on the ground, and the feet stand still while he steals along', () => {
  for (const height of [1.55, 1.75, 1.93]) {
    const a = person(height); run(a, 0.5); const tall = a.P[B.head * 3 + 1]; a.wantCrouch = 1; run(a, 1); const low = a.P[B.head * 3 + 1]; assert.ok(low < tall * 0.8 && low > tall * 0.6, `${(low / tall).toFixed(2)} of his height`);
    a.setLocomotion(1.1); run(a, 1.5); let last = null; const slip = []; let deep = 0;
    run(a, 1.5, () => { const now = ['footL', 'footR'].map((f) => { const i = B[f]; const o = rotate(a.Q, i * 4, 0, -0.08 * a.skel.legScale, -0.135 * a.skel.legScale, [0, 0, 0]); return [a.P[i * 3 + 1] + o[1], a.P[i * 3 + 2] + o[2]]; }); if (last) now.forEach((f, i) => { deep = Math.min(deep, f[0]); if (f[0] < 0.004 && last[i][0] < 0.004) slip.push(Math.abs((f[1] - last[i][1]) / H - 1.1)); }); last = now; });
    slip.sort((x, y) => x - y); assert.ok(slip.length > 20 && slip[slip.length >> 1] < 0.12, `slides at ${slip[slip.length >> 1]?.toFixed(2)} m/s`); assert.ok(deep > -0.012, 'in the ground');
    a.wantCrouch = 0; a.setLocomotion(0); run(a, 2); assert.ok(Math.abs(a.P[B.head * 3 + 1] - tall) < 0.03); void ANKLE;
  }
});

test('a call makes no more garbage than the numbers that the engine boxes', () => {
  const a = person(); const grip = gripOf('rifle'); a.setHold(grip); raise(a); run(a, 1); a.hold.loaded = 0.4; run(a, 1);
  for (let i = 0; i < 20000; i++) a.hold.solve();
  let least = Infinity; for (let k = 0; k < 8; k++) { const before = process.memoryUsage().heapUsed; for (let i = 0; i < 2000; i++) a.hold.solve(); const n = process.memoryUsage().heapUsed - before; if (n >= 0) least = Math.min(least, n); }
  assert.ok(least < 2000 * 2000, `${(least / 2000).toFixed(0)} bytes a call`);
});
