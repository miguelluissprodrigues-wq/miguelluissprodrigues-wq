/** Arithmetic of a pursuit: places, bends, what is in the way, arrest, road blocks on real roads. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POLICE, tierRow } from '../../src/content/police.js';
import { Trail, arrestMeter, avoid, givePlaces, grabMeter, holdSpeed, pitAim } from '../../src/ai/police/pursuit.js';
import { blockSpot, closeRoad, entries, exits, howMany, pointOn, predict } from '../../src/ai/police/roads.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const H = 1 / 60; const DATA = new URL('../../data/', import.meta.url).pathname;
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

const SIZES = { van: { length: 5.25, width: 1.98 }, patrol: { length: 4.06, width: 1.76 } };
/** What each vehicle of a block covers across the road, metres right of the middle. */
const spans = (width, side, van = false) => {
  const all = [van ? SIZES.van : SIZES.patrol, SIZES.patrol, SIZES.patrol, SIZES.patrol]; const n = howMany(width, all, POLICE.block.gap); assert.ok(n <= 4, `${width} m: ${n}`);
  return closeRoad(width, all.slice(0, n), POLICE.block.gap, side).map((p) => { const d = all[p.unit]; const half = (d.length * Math.abs(Math.sin(p.turn)) + d.width * Math.cos(p.turn)) / 2; return [p.s - half, p.s + half]; }).sort((a, b) => a[0] - b[0]);
};
/** Free stretches between `from` and `to`. */
const holes = (list, from, to) => { const out = []; let at = from; for (const [a, b] of list) { if (a > at) out.push(a - at); at = Math.max(at, b); } if (to > at) out.push(to - at); return out.sort((a, b) => b - a); };

test('a closed road leaves the gap and nothing else, from a lane to four of them', () => {
  for (let width = 5; width <= POLICE.block.most; width += 0.5) for (const side of [-1, 1]) for (const van of [false, true]) {
    const free = holes(spans(width, side, van), -width / 2 - 0.4, width / 2 + 0.4);
    assert.ok(free[0] > 2.5 && free[0] < 4.6 && (free[1] ?? 0) < 1, `width ${width} side ${side}: ${free.map((f) => f.toFixed(2))} m free`);
  }
  assert.equal(howMany(40, [SIZES.patrol], 3.6), Infinity);
});

test('on the real streets a block closes all the asphalt there is beside each other, both directions, but for the gap', async () => {
  let world; try { world = await loadFromDisk(DATA); } catch { return; }
  const { roads } = world; const { edges } = roads; const rank = (e) => world.classes.roadClass[edges.cls[e]].rank; const { asphalt, cobble } = world.ids.surface;
  const list = []; for (let e = 0; e < edges.count; e++) { const p = roads.pointAlong(e, edges.length[e] / 2); if (p[0] > -1500 && p[0] < 4500 && p[1] > -1800 && p[1] < 900 && rank(e) <= 4 && edges.length[e] > 40 && roads.isConnected(e)) list.push(e); }
  let s = 7; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  let n = 0; let none = 0; let two = 0;
  for (let k = 0; k < 160; k++) {
    const e = list[Math.floor(random() * list.length)]; const back = roads.isPermitted(2 * e + 1) && random() < 0.5 ? Math.PI : 0; const p = roads.pointAlong(e, edges.length[e] / 2);
    for (const x of [-400, 0, 400]) for (const z of [-400, 0, 400]) { const t = world.tileAt(p[0] + x, p[1] + z); await world.loadTile(t.ix, t.iz); }
    const b = blockSpot(world, predict(world, p[0], p[1], p[2] + back, 420), POLICE.block, () => true); if (!b) { none++; continue; }
    n++; assert.ok(b.edges.includes(b.edge)); if (b.edges.length > 1) two++;
    const c = Math.cos(b.heading); const m = Math.sin(b.heading); const road = (q) => { const u = world.surfaceAt(b.x + c * q, b.z + m * q); return u === asphalt || u === cobble; };
    let from = -b.width / 2 + 1; let to = b.width / 2 - 1; while (road(from - 0.25) && from > -30) from -= 0.25; while (road(to + 0.25) && to < 30) to += 0.25;
    for (const side of [-1, 1]) { const free = holes(spans(b.width, side), Math.min(from, -b.width / 2), Math.max(to, b.width / 2)); assert.ok(free[0] < 4.6 && free[0] > 2.2 && (free[1] ?? 0) < 1.5, `${b.x.toFixed(0)}, ${b.z.toFixed(0)}: ${b.width} m wide, free ${free.map((f) => f.toFixed(2))}`); }
  }
  assert.ok(n > none * 2, `${n} places, ${none} ways without one`); assert.ok(two > 15, `${two} with both directions`);
});

test('the streets that lead away from him: reached by the lanes, leading out, larger ones first', async () => {
  let world; try { world = await loadFromDisk(DATA); } catch { return; }
  const { roads } = world; const rank = (e) => world.classes.roadClass[roads.edges.cls[e]].rank;
  let all = 0;
  for (const [x, z] of [[1560, -430], [900, -250], [140, -45]]) {
    const list = exits(world, x, z, 130, 330); all += list.length; assert.ok(list.length >= 2, `${x}, ${z}: ${list.length}`); assert.equal(new Set(list.map((p) => p.de)).size, list.length);
    let last = 0; for (const p of list) {
      assert.ok(p.from <= 330 && p.from + Math.abs(p.s1 - p.s0) >= 130); assert.ok(rank(p.edge) >= last); last = rank(p.edge);
      const a = roads.pointAlong(p.edge, p.s0).slice(); const b = roads.pointAlong(p.edge, p.s1).slice(); assert.ok(Math.hypot(b[0] - x, b[1] - z) > Math.hypot(a[0] - x, a[1] - z));
    }
  }
  assert.ok(all > 10, `${all}`);
});

test('the way he takes, and a place for a block on it: on both maps', async () => {
  const roots = [undefined, DATA];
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

test('fewer at once on a phone, and fewer still when the pace keeper sheds them; never less than a pursuit needs', () => {
  for (const quality of ['low', 'medium', 'high', 'ultra']) for (const phone of [false, true]) {
    const full = tierRow(quality, phone); const less = tierRow(quality, phone, 1); const desk = tierRow(quality, false);
    for (let level = 0; level <= 5; level++) {
      assert.ok(full.units[level] <= desk.units[level] && less.units[level] <= full.units[level]); assert.ok(less.units[level] >= Math.min(level + 1, 3), `${quality} ${level}: ${less.units[level]}`);
      if (level) assert.ok(full.units[level] >= full.units[level - 1] && less.units[level] >= less.units[level - 1], 'never fewer at a higher level');
    }
    assert.deepEqual(less.units.slice(1, 3), full.units.slice(1, 3)); assert.ok(less.units[5] < full.units[5]); assert.ok(less.officers >= 3 && less.officers <= full.officers && less.closed >= 1 && less.posts === 1);
  }
  assert.equal(tierRow('unknown', false), tierRow('low', false));
});

test('a point of the trail: the later of equals, as before the squares', () => {
  const t = new Trail({ step: 2.5, count: 200 }); for (let i = 0; i < 160; i++) t.add(Math.sin(i / 9) * 60 + i, 0, Math.cos(i / 7) * 50, true);
  const old = (x, z, reach) => { let best = -1; let least = reach; for (let i = t.pts.length - 1; i >= 0; i--) { const d = Math.hypot(t.pts[i].x - x, t.pts[i].z - z); if (d < least - 0.5) { least = d; best = i; } } return best; };
  for (let k = 0; k < 400; k++) { const x = (k * 37) % 220 - 60; const z = (k * 53) % 140 - 70; for (const reach of [0.4, 9, 13]) assert.equal(t.near(x, z, reach), old(x, z, reach)); }
});
