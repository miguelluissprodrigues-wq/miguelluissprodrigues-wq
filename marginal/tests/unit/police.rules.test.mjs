/** Arithmetic of a pursuit: places, bends, what is in the way, arrest, road blocks on real roads. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POLICE } from '../../src/content/police.js';
import { Trail, arrestMeter, avoid, givePlaces, grabMeter, holdSpeed, pitAim } from '../../src/ai/police/pursuit.js';
import { blockSpot, closeRoad, entries, pointOn, predict } from '../../src/ai/police/roads.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const H = 1 / 60;
const seconds = (step, need = 1) => { let m = 0; let t = 0; while (m < need && t < 60) { m = step(m); t += H; } return t; };

test('arrest: standing with them round him for a few seconds, not for passing by', () => {
  const now = { speed: 0.2, units: 2, officers: 0, seen: true }; const A = POLICE.arrest;
  const boxed = seconds((m) => arrestMeter(m, now, A, H)); assert.ok(Math.abs(boxed - A.seconds) < 0.1, `${boxed}`);
  assert.ok(Math.abs(seconds((m) => arrestMeter(m, { ...now, units: 1 }, A, H)) - A.alone) < 0.1);
  assert.ok(seconds((m) => arrestMeter(m, { ...now, units: 0, officers: 1 }, A, H)) < A.alone);
  for (const no of [{ speed: 4 }, { units: 0 }, { seen: false }]) assert.equal(arrestMeter(0.5, { ...now, ...no }, A, H) < 0.5, true, JSON.stringify(no));
});

test('on foot: a hand on the shoulder holds who does not run', () => {
  const G = POLICE.grab;
  assert.ok(Math.abs(seconds((m) => grabMeter(m, { near: true, speed: 0 }, G, H)) - G.seconds) < 0.05);
  assert.equal(grabMeter(0, { near: true, speed: 6.4 }, G, H), 0);
  assert.equal(grabMeter(0.4, { near: false, speed: 0 }, G, H) < 0.4, true);
});

test('places: the nearest behind, others beside and before him; motorcycles never push', () => {
  const u = (along, side, role = 'chase') => ({ along, side, role });
  assert.deepEqual(givePlaces([u(-9, 0), u(-22, 1), u(-30, 0, 'shadow')], false), ['behind', 'tail', 'tail']);
  const box = givePlaces([u(-9, 0), u(-14, -3, 'flank'), u(-20, 2), u(-30, 0), u(-15, 0, 'shadow')], true);
  assert.equal(box[0], 'behind'); assert.equal(box[1], 'left'); assert.equal(box[2], 'right'); assert.equal(box[3], 'front'); assert.equal(box[4], 'tail');
  assert.equal(new Set(box.slice(0, 4)).size, 4);
  assert.ok(holdSpeed(20, 15, 40) > 15 && holdSpeed(-5, 15, 40) < 15 && holdSpeed(300, 15, 40) === 40);
  assert.equal(pitAim(-3, 2).push, true); assert.equal(pitAim(-9, 2).push, false); assert.ok(pitAim(-9, -2).s < 0);
});

test('his trail: found again, forgotten after a jump, slow before a bend', () => {
  const t = new Trail({ step: 2.5, count: 100 });
  for (let i = 0; i < 300; i++) t.add(0, 0, -i, true);
  assert.ok(t.pts.length <= 100);
  for (let i = 0; i < 100; i++) t.add(i, 0, -299, true);
  const corner = t.pts.findIndex((p) => p.x > 1);
  const far = t.speed(corner - 30, 100, 6, 5, 20); const near = t.speed(corner - 4, 100, 6, 5, 20);
  assert.ok(near < 8 && far > near + 8, `${near} ${far}`);
  assert.ok(Math.abs(t.near(20, -300, 13) - (corner + 8)) < 3); assert.equal(t.near(20, -200, 13), -1);
  t.add(900, 0, 900, true); assert.equal(t.pts.length, 1);
});

test('round what is in the way: past a standing car, slower behind one with no room, by along a line too', () => {
  const car = (x, z, o = {}) => ({ x, z, heading: 0, vx: 0, vz: 0, hl: 2.1, hw: 0.9, ...o }); const out = {};
  const me = { x: 0, z: 0, v: 14, hw: 0.9 }; const aim = { x: 0, z: -40 };
  avoid(me, aim, [], out); assert.deepEqual([out.side, out.slow], [0, Infinity]);
  avoid(me, aim, [car(0.4, -22)], out); assert.ok(out.side < -1.5 && out.slow > 14, JSON.stringify(out));
  avoid(me, aim, [car(0, -14), car(-3, -14), car(3, -14), car(-5.5, -14)], out); assert.ok(out.slow < 13, JSON.stringify(out));
  avoid(me, aim, [car(6, -22)], out); assert.equal(out.side, 0);
  const pts = []; for (let i = 0; i < 40; i++) pts.push(i < 10 ? { x: 0, z: -2 * i } : { x: 2 * (i - 10), z: -20 });
  avoid({ ...me, pts, i: 0, step: 2 }, aim, [car(7, -20, { heading: Math.PI / 2 })], out); assert.ok(out.side !== 0, 'round the corner');
  avoid({ ...me, pts, i: 0, step: 2 }, aim, [car(0, -32)], out); assert.equal(out.side, 0, 'straight on, where he does not go');
});

test('a closed road leaves the gap and reaches the other edge', () => {
  const patrol = { length: 4.06, width: 1.76 };
  for (const width of [5.5, 7, 9.5, 13]) for (const side of [-1, 1]) {
    const n = Math.ceil((width + 0.8 - POLICE.block.gap) / 3.6); const list = closeRoad(width, Array(n).fill(patrol), POLICE.block.gap, side);
    const span = list.map((p) => { const half = (patrol.length * Math.abs(Math.sin(p.turn)) + patrol.width * Math.cos(p.turn)) / 2; return [p.s - half, p.s + half]; });
    const free = side > 0 ? width / 2 + 0.4 - Math.max(...span.map((s) => s[1])) : width / 2 + 0.4 + Math.min(...span.map((s) => s[0]));
    assert.ok(free > 2.5 && free < 5.2, `width ${width} side ${side}: ${free.toFixed(2)} m free`);
  }
});

test('the way he takes, and a place for a block on it: on both maps', async () => {
  const roots = [undefined, new URL('../../data/', import.meta.url).pathname];
  for (const root of roots) {
    let world; try { world = await loadFromDisk(root); } catch { continue; }
    const at = root ? [[1560, -430], [900, -250], [140, -45], [-2000, -2690]] : [[0, 0], [100, -100]];
    let found = 0;
    for (const [x, z] of at) {
      const e = world.roads.nearestEdge(x, z, { connected: true }); const way = predict(world, e.x, e.z, e.heading, 450);
      assert.ok(way.length); for (let i = 1; i < way.length; i++) assert.ok(world.roads.turnAllowed(way[i - 1].de, way[i].de));
      const p = pointOn(world, way, 30); if (p) assert.ok(Math.hypot(p.x - e.x, p.z - e.z) <= 30.5);
      const b = blockSpot(world, way, POLICE.block, () => true);
      if (b) { found++; assert.ok(b.metres >= POLICE.block.ahead[0] - 1 && b.metres <= POLICE.block.ahead[1] && b.width >= 4.4); }
    }
    if (root) assert.ok(found >= 2, `${found} places`);
    let s = 1; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const he = { x: at[0][0], z: at[0][1], heading: 0 }; let n = 0;
    for (const q of entries(world, he, 85, 260, random, { tries: 40 })) {
      n++; assert.ok(q.d >= 85 && q.d <= 260);
      const near = world.roads.nearestEdge(q.x, q.z, { heading: q.heading, headingTol: 0.5 }); assert.ok(near.dist < 5, 'in a lane, looking along it');
    }
    if (root) assert.ok(n > 5);
  }
});
