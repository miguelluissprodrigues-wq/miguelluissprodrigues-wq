/** Road markings: dash phase, shapes inside their region, exact draping, arrows inside the lane, parking bays. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildMarkOutline } from '../../src/world/data/index.js';
import { LIFT, buildBays, buildMark, dashes, drape, ears, edgePoint, linePoint, markPolygons, markShapes } from '../../src/world/streets/marks.js';
import { Writer } from '../../src/world/streets/writer.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
const skip = existsSync(DATA + 'manifest.json') ? false : 'no data/';
let world;
const tiles = [];
const type = (name) => world.classes.markType[world.ids.markType[name]];
const area = (p) => {
  let a = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
  return Math.abs(a / 2);
};
before(async () => {
  world = await loadFromDisk();
  for (const key of world.tileSet) tiles.push(await world.loadTile(...key.split('_').map(Number)));
});

test('dashes keep their phase across records, however the line is cut', () => {
  for (const name of ['centreDashed', 'laneDashed']) {
    const t = type(name);
    const whole = dashes(t, 0, 200);
    assert.deepEqual(whole[1], [t.dash + t.gap, 2 * t.dash + t.gap]);
    for (const cut of [37.3, 65.5, 120]) {
      const covered = (s) => (list) => list.some(([a, b]) => s >= a && s < b);
      const parts = [...dashes(t, 0, cut), ...dashes(t, cut, 200)];
      for (let s = 0.05; s < 200; s += 0.5) if (Math.abs(s - cut) > 0.1) assert.equal(covered(s)(parts), covered(s)(whole), `${name} cut at ${cut}, s ${s}`);
    }
  }
  assert.deepEqual(dashes(type('edgeLine'), 3, 9), [[3, 9]]);
});

test('bands stay inside their region; the points of a give-way line look at the driver', () => {
  const m = { s0: 10, s1: 10.6, o0: 0, o1: 3.5, dir: 0 };
  const row = markShapes(type('giveWayLine'), m);
  assert.ok(row.length >= 4);
  for (const t of row) {
    assert.equal(t.length, 3);
    for (const [s, o] of t) assert.ok(s >= 10 && s <= 10.6 && o >= 0 && o <= 3.5);
    // dir 0 drives towards growing s: the single corner comes first on his way.
    assert.deepEqual(t.map(([s]) => s).sort(), [10, 10.6, 10.6]);
  }
  for (const t of markShapes(type('giveWayLine'), { ...m, dir: 1 })) assert.deepEqual(t.map(([s]) => s).sort(), [10, 10, 10.6]);
  const bars = markShapes(type('zebra'), { s0: 5, s1: 9, o0: -3.5, o1: 3.5, dir: 0 });
  assert.equal(bars.length, 7);
  assert.ok(Math.abs(bars[0][0][1] + 3.5 - (3.5 - bars[6][2][1])) < 1e-9, 'centred');
  for (const q of markShapes(type('busBox'), { s0: 0, s1: 12, o0: 0.5, o1: 3.5, dir: 0 }).flat()) {
    assert.ok(q[0] > -0.2 && q[0] < 12.2 && q[1] >= 0.4 && q[1] <= 3.5, String(q));
  }
  assert.equal(markShapes(type('doubleSolid'), { s0: 0, s1: 5, o0: 0, o1: 0, dir: 0 }).length, 2);
});

test('edge points follow the shared outline builder, bends included', () => {
  const at = [0, 0];
  let n = 0;
  for (const data of tiles) {
    for (let i = 0; i < data.marks.count; i++) {
      const { marks } = data;
      if (world.classes.markType[marks.type[i]].shape !== 'line') continue;
      const line = buildMarkOutline(data, i, world, 1e3);
      const last = line.length - 3;
      for (const [s, o, k] of [[marks.s0[i], marks.o0[i], 0], [marks.s1[i], marks.o1[i], last]]) {
        edgePoint(world, marks.edge[i], s, o, at);
        assert.ok(Math.hypot(at[0] - line[k], at[1] - line[k + 2]) < 1e-3);
        n++;
      }
    }
  }
  assert.ok(n > 20);
});

test('every arrow lies inside its lane and points along it', () => {
  let n = 0;
  const { roads } = world;
  for (const { marks } of tiles) {
    for (let i = 0; i < marks.count; i++) {
      if (world.classes.markType[marks.type[i]].shape !== 'symbol') continue;
      n++;
      const half = roads.laneWidth(marks.edge[i]) / 2;
      let total = 0;
      for (const p of markPolygons(world, marks, i)) {
        total += area(p);
        for (let k = 0; k < p.length; k += 2) {
          const hit = roads.nearestEdge(p[k], p[k + 1], { maxDist: 12 });
          assert.equal(hit.edge, marks.edge[i]);
          assert.ok(Math.abs(hit.offset - marks.o0[i]) < half, `arrow ${i}: ${hit.offset} in the lane at ${marks.o0[i]}`);
        }
      }
      assert.ok(total > 0.8 && total < 3, `area ${total}`);
    }
  }
  assert.equal(n, 5);
});

test('ears fill a concave outline exactly', () => {
  const p = [0, 0, 4, 0, 4, 3, 2, 1, 0, 3];
  const sum = ears(p).reduce((a, t) => a + area(t.flatMap((k) => [p[2 * k], p[2 * k + 1]])), 0);
  assert.ok(Math.abs(sum - area(p)) < 1e-9);
});

test('drape: parts add up to the polygon and each lies on one plane of the ground', () => {
  const poly = [-163, 41, -151, 44, -152.5, 58, -166, 55];
  let sum = 0;
  let parts = 0;
  drape(world, poly, (p) => {
    parts++;
    sum += area(p);
    const n = p.length / 2;
    let [cx, cz, cy] = [0, 0, 0];
    for (let k = 0; k < n; k++) {
      cx += p[2 * k] / n;
      cz += p[2 * k + 1] / n;
      cy += world.heightAt(p[2 * k], p[2 * k + 1]) / n;
    }
    assert.ok(Math.abs(world.heightAt(cx, cz) - cy) < 1e-3, 'the middle of a part lies on the plane of its corners');
  });
  assert.ok(parts > 10);
  assert.ok(Math.abs(sum - area(poly)) < 0.01, `${sum} of ${area(poly)}`);
});

test('all marks of the fixture face up and lie on the road surface', () => {
  const w = new Writer('solid');
  const bridge = world.ids.edgeFlag.bridge;
  for (const { marks } of tiles) {
    for (let i = 0; i < marks.count; i++) {
      w.reset();
      buildMark(w, world, marks, i);
      const m = w.take();
      const name = world.classes.markType[marks.type[i]].name;
      assert.ok(m, `${name} draws nothing`);
      const p = m.attributes.position.array;
      for (let k = 0; k < m.index.length; k += 3) {
        const [a, b, c] = [m.index[k], m.index[k + 1], m.index[k + 2]];
        const ny = (p[3 * b + 2] - p[3 * a + 2]) * (p[3 * c] - p[3 * a]) - (p[3 * b] - p[3 * a]) * (p[3 * c + 2] - p[3 * a + 2]);
        assert.ok(ny > -1e-6, `${name}: a triangle looks down`);
      }
      if (world.roads.edges.flags[marks.edge[i]] & (1 << bridge)) continue;
      for (let k = 0; k < p.length; k += 3) assert.ok(Math.abs(p[k + 1] - LIFT - world.heightAt(p[k], p[k + 2])) < 2e-3);
    }
  }
});

test('marks on the bridge lie on its deck', () => {
  const w = new Writer('solid');
  let n = 0;
  for (const { marks } of tiles) {
    for (let i = 0; i < marks.count; i++) {
      if (marks.edge[i] !== 12) continue;
      buildMark(w, world, marks, i);
      const p = w.take().attributes.position.array;
      for (let k = 1; k < p.length; k += 3) assert.ok(Math.abs(p[k] - LIFT - 19.5) < 0.06, String(p[k]));
      n++;
    }
  }
  assert.ok(n >= 1);
});

test('neighbouring parking bays share a line', () => {
  let lines = 0;
  for (const data of tiles) {
    for (let q = 0; q < 4; q++) {
      const w = new Writer('solid');
      let slots = 0;
      const { parking } = data;
      for (let i = parking.qStart[q]; i < parking.qStart[q + 1]; i++) if (world.classes.parkingKind[parking.kind[i]].name === 'bay') slots++;
      if (slots < 16) continue;
      for (const step = buildBays(w, world, parking, q); !step.next().done;);
      // 0.5 m² of paint per line of 5 m × 0.1 m.
      const m = w.take();
      const p = m.attributes.position.array;
      let paint = 0;
      for (let k = 0; k < m.index.length; k += 3) {
        const c = [0, 1, 2].flatMap((j) => [p[3 * m.index[k + j]], p[3 * m.index[k + j] + 2]]);
        paint += area(c);
      }
      lines += paint / 0.5;
    }
  }
  assert.ok(Math.abs(lines - 18) < 0.3, `${lines} lines for two rows of eight bays`);
});

test('a crossing on a bend is painted with straight, parallel bars; elsewhere nothing changes', () => {
  const [zebra, edge] = [world.ids.markType.zebra, 2];                       // an arc of the roundabout
  const { cum, vertStart } = world.roads.edges;
  const bend = cum[vertStart[edge] + 2];
  const marks = (s0) => ({ type: [zebra], edge: [edge], s0: [s0], s1: [s0 + 4], o0: [-3], o1: [3], dir: [0] });
  const bars = markPolygons(world, marks(bend - 2), 0);
  assert.equal(bars.length, markShapes(type('zebra'), { s0: 0, s1: 4, o0: -3, o1: 3, dir: 0 }).length);
  const along = (p) => Math.atan2(p[3] - p[1], p[2] - p[0]);
  for (const p of bars) {
    assert.equal(p.length, 8);
    assert.ok(Math.abs(along(p) - along(bars[0])) < 1e-9);
    assert.ok(Math.abs(area(p) - 4 * type('zebra').dash) < 1e-6);
  }
  // Centred on the road at the bend: two sides of 2 m that meet at 22.5° rise 2 · sin 11.25° = 0.39 m over their chord.
  const mean = [0, 1].map((k) => bars.flatMap((p) => p.filter((_, i) => i % 2 === k)).reduce((s, v) => s + v, 0) / (4 * bars.length));
  const [x, z] = world.roads.pointAlong(edge, bend, [0, 0, 0]);
  assert.ok(Math.hypot(mean[0] - x, mean[1] - z) < 0.4);
});

test('a long line painted in steps covers the same length as its dashes', () => {
  const [t, edge] = [type('centreDashed'), 0];
  const marks = { type: [world.ids.markType.centreDashed], edge: [edge], s0: [0], s1: [213], o0: [0], o1: [0], dir: [0] };
  const w = new Writer('solid');
  buildMark(w, world, marks, 0);
  const { attributes: { position: { array: p } }, index } = w.take();
  let sum = 0;
  for (let k = 0; k < index.length; k += 3) sum += area([0, 1, 2].flatMap((c) => [p[3 * index[k + c]], p[3 * index[k + c] + 2]]));
  const length = dashes(t, 0, 213).reduce((s, [a, b]) => s + b - a, 0);
  assert.ok(Math.abs(sum - length * t.width) < 0.02, `${sum} ${length * t.width}`);
});

test('lines and bars know their box: the shader can widen them where they end and nowhere else', () => {
  const edge = 0;
  const span = (m) => {
    const w = new Writer('mark');
    buildMark(w, world, m, 0);
    const { attributes: { aSpan: { array: a }, aAxis: { array: d } }, vertices } = w.take();
    return Array.from({ length: vertices }, (_, v) => ({ d0: a[4 * v], d1: a[4 * v + 1], v: a[4 * v + 2], half: a[4 * v + 3], axis: Math.hypot(d[4 * v], d[4 * v + 1]) / 127 }));
  };
  const mark = (name, s0, s1, o0, o1) => ({ type: [world.ids.markType[name]], edge: [edge], s0: [s0], s1: [s1], o0: [o0], o1: [o1], dir: [0] });

  const dash = span(mark('centreDashed', 0, 7, 0, 0));
  assert.ok(dash.length >= 4);
  for (const p of dash) {
    assert.equal(p.half, 60);
    assert.ok(Math.abs(p.v) <= 61 && Math.abs(p.axis - 1) < 0.01);
    assert.ok(Math.abs(p.d0 + p.d1 - 3000) <= 2, `one dash of 3 m: ${p.d0} ${p.d1}`);
  }
  assert.ok(dash.some((p) => p.d0 <= 1) && dash.some((p) => p.d1 <= 1) && dash.some((p) => p.v <= -59) && dash.some((p) => p.v >= 59));
  // A dash that a record cuts goes on in the next one: no soft end there.
  const cutDash = span(mark('centreDashed', 0, 2, 0, 0));
  assert.ok(cutDash.some((p) => p.d0 <= 1) && cutDash.every((p) => p.d1 > 2000));
  // Solid lines are cut into steps and records: open at both ends, however long.
  for (const p of span(mark('edgeLine', 0, 213, 2, 2))) assert.ok(p.d0 === 30000 && p.d1 === 30000 && p.half === 75 && Math.abs(p.v) <= 76, JSON.stringify(p));
  const zebra = span(mark('zebra', 20, 24, -3, 3));
  assert.ok(zebra.every((p) => p.half === 250 && Math.abs(p.d0 + p.d1 - 4000) <= 2));
  // Arrows are no boxes: left as they are.
  const arrow = span(mark('arrowStraight', 30, 35, 1.5, 1.5));
  assert.ok(arrow.every((p) => p.d0 === 30000 && p.d1 === 30000 && p.v === 0 && p.half === 30000));
});

test('real map: the double line of the Marginal at Estoril has no hard corners, and its two halves keep side by side', { skip }, async () => {
  const real = await loadFromDisk(DATA);
  const { roads } = real;
  const line = real.classes.markType[real.ids.markType.edgeLine];
  const some = [...roads.edgesNear(1620, -430, 260)].filter((e) => roads.names[roads.edges.name[e]] === 'Avenida Marginal' && !roads.edges.lanesB[e] && roads.edges.length[e] > 8);
  const halves = some.map((edge) => {
    const marks = { type: [real.ids.markType.edgeLine], edge: [edge], s0: [1], s1: [roads.edges.length[edge] - 1], o0: [-2.9], o1: [-2.9], dir: [0] };
    return markPolygons(real, marks, 0).map(({ frame }) => frame);
  });
  let sharpest = 0;
  for (const frames of halves) {
    for (let k = 1; k < frames.length; k++) {
      const [a, b] = [frames[k - 1], frames[k]];
      sharpest = Math.max(sharpest, Math.acos(Math.min(1, a.dx * b.dx + a.dz * b.dz)));
      assert.ok(Math.hypot(a.x + a.dx * a.d1 - b.x, a.z + a.dz * a.d1 - b.z) < 0.02 || a.d1 === Infinity);
    }
  }
  assert.ok(sharpest < 0.12, `${(sharpest * 57.3).toFixed(1)}° at once`);
  // Each point of one line has the other on its left, a hand or more away.
  let near = 0;
  for (const one of halves) for (const other of halves) {
    if (one === other) continue;
    for (const p of one) {
      for (let k = 0; k + 1 < other.length; k++) {
        const [q, next] = [other[k], other[k + 1]];
        const along = (p.x - q.x) * q.dx + (p.z - q.z) * q.dz;
        if (along < 0 || along > Math.hypot(next.x - q.x, next.z - q.z) || p.dx * q.dx + p.dz * q.dz > -0.9) continue;
        const left = (p.x - q.x) * q.dz - (p.z - q.z) * q.dx;
        if (Math.abs(left) > 4) continue;
        near++;
        assert.ok(left > line.width + 0.05, `${left.toFixed(2)} m apart at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
      }
    }
  }
  assert.ok(near > 10, `${near} looks`);
});

test('a rounded line leaves the corner by a hand at most and joins the straights', async () => {
  const { edges } = world.roads;
  const at = [0, 0, 0, 0]; const sharp = [0, 0, 0];
  let most = 0;
  for (let e = 0; e < edges.count; e++) {
    let last = null;
    for (let s = 0; s <= edges.length[e]; s += 0.25) {
      linePoint(world, e, s, at); world.roads.pointAlong(e, s, sharp, 0);
      most = Math.max(most, Math.hypot(at[0] - sharp[0], at[1] - sharp[1]));
      if (last) { assert.ok(Math.hypot(at[0] - last[0], at[1] - last[1]) < 0.27, `edge ${e} at ${s}`); }
      last = at.slice();
    }
  }
  assert.ok(most > 0.05 && most <= 0.36, `${most} m`);
});
