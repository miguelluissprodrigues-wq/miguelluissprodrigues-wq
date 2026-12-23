/** Kerbs, walls, decks with their stairs, wires, poles and the railway on the fixture world. */
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { buildDeckMesh } from '../../src/world/data/index.js';
import { buildBarrier, buildBarrierFar, gatesOf } from '../../src/world/streets/barriers.js';
import { kerbDrop } from '../../src/world/data/index.js';
import { axis, buildDeck, columnsUnder } from '../../src/world/streets/decks.js';
import { KERB, buildIsland, buildKerbs, railDistance } from '../../src/world/streets/kerbs.js';
import { MAST_GAP, buildTrack, mastsOf } from '../../src/world/streets/rail.js';
import { armHeadings, clearSpan, hang, linkPoles, sagOf, wire } from '../../src/world/streets/wires.js';
import { CODE, Writer, rgb } from '../../src/world/streets/writer.js';
import { loadFromDisk } from '../lib/node-world.mjs';

let world;
const tiles = [];
const writers = () => ({ paved: new Writer('paved'), solid: new Writer('solid'), panel: new Writer('panel'), shadow: new Writer('shadow') });
const run = (gen) => { while (!gen.next().done); };
const areaXZ = (m) => {
  const p = m.attributes.position.array;
  let a = 0;
  for (let k = 0; k < m.index.length; k += 3) {
    const [i, j, l] = [m.index[k], m.index[k + 1], m.index[k + 2]].map((v) => 3 * v);
    a += Math.abs((p[j] - p[i]) * (p[l + 2] - p[i + 2]) - (p[j + 2] - p[i + 2]) * (p[l] - p[i])) / 2;
  }
  return a;
};
before(async () => {
  world = await loadFromDisk();
  for (const key of world.tileSet) tiles.push(await world.loadTile(...key.split('_').map(Number)));
});

test('a pavement keeps its area when the kerb stone is split off, and the stone is one hand wide', () => {
  for (const data of tiles) {
    const { kerbs } = data;
    for (let i = 0; i < kerbs.count; i++) {
      const plain = writers();
      const split = writers();
      run(buildKerbs(plain, world, data, i, i + 1, false));
      run(buildKerbs(split, world, data, i, i + 1, true));
      const whole = areaXZ(plain.paved.take());
      const paved = split.paved.take();
      const stone = split.solid.take();
      const length = (() => {
        let l = 0;
        for (let v = kerbs.vertStart[i]; v < kerbs.vertStart[i + 1] - 1; v++) l += Math.hypot(kerbs.xz[2 * v + 2] - kerbs.xz[2 * v], kerbs.xz[2 * v + 3] - kerbs.xz[2 * v + 1]);
        return l;
      })();
      assert.ok(Math.abs(areaXZ(paved) + areaXZ(stone) - whole) < 0.01 * whole);
      assert.ok(areaXZ(stone) < 1.15 * KERB * length, `${areaXZ(stone)} for ${length} m`);
      for (let k = 0; k < paved.attributes.aSurface.array.length; k += 4) assert.equal(world.classes.surface[paved.attributes.aSurface.array[k]].name, 'pavement');
    }
  }
});

test('every barrier has a near mesh that spans from the ground to its height', () => {
  const seen = new Set();
  for (const data of tiles) {
    const b = data.barriers;
    for (let i = 0; i < b.count; i++) {
      const name = world.classes.barrierType[b.type[i]].name;
      for (const rich of [true, false]) {
        const out = writers();
        buildBarrier(out, world, data, i, { rich });
        const pieces = [out.solid.take(), out.panel.take()].filter(Boolean);
        assert.ok(pieces.length, name);
        let top = -Infinity;
        for (const m of pieces) {
          const p = m.attributes.position.array;
          for (let k = 0; k < p.length; k += 3) top = Math.max(top, p[k + 1] - world.heightAt(p[k], p[k + 2]));
          for (const v of m.attributes.normal.array) assert.ok(Number.isFinite(v));
        }
        assert.ok(top > b.height[i] - 0.05 && top < b.height[i] + 0.45, `${name}: ${top} for ${b.height[i]}`);
      }
      seen.add(name);
    }
  }
  assert.equal(seen.size, world.classes.barrierType.length);
});

test('the pieces of a wall that was cut have one colour', () => {
  const half = { x0: 0, z0: 0, x1: 500, z1: 500 };
  const flat = { ...world, heightAt: () => 0 };
  const colour = (xz) => {
    const w = new Writer('solid');
    buildBarrierFar(w, flat, { ...half, barriers: { type: [world.ids.barrierType.gardenWall], height: [1.6], vertStart: [0, xz.length / 2], xz: Float32Array.from(xz) } }, 0);
    return w.take().attributes.aTint.array.slice(0, 3).join();
  };
  for (let k = 0; k < 20; k++) assert.equal(colour([200, 30 + k * 7, 250, 40 + k * 7]), colour([250, 40 + k * 7, 290, 47 + k * 7]));
});

test('stairs: comfortable risers and treads, and they reach the ground', () => {
  let flights = 0;
  for (const data of tiles) {
    const { decks } = data;
    for (let i = 0; i < decks.count; i++) {
      const ends = [decks.endA[i], decks.endB[i]].filter((e) => world.classes.deckEnd[e].name === 'stairs').length;
      if (!ends) continue;
      flights += ends;
      const m = buildDeckMesh(data, i, world);
      const { start, count } = m.groups.ends;
      const levels = new Map();
      for (let k = start; k < start + count; k++) {
        const v = m.indices[k];
        if (m.normals[3 * v + 1] > 0.9) levels.set(Math.round(m.positions[3 * v + 1] * 1000), v);
      }
      const y = [...levels.keys()].sort((a, b) => b - a);
      const deck = Math.max(...decks.y.slice(decks.vertStart[i], decks.vertStart[i + 1]));
      let above = deck * 1000;
      for (const h of y) {
        assert.ok(above - h >= 150 && above - h <= 185, `riser of ${above - h} mm`);
        above = h;
      }
      const v = levels.get(y[y.length - 1]);
      const foot = m.positions[3 * v + 1] - world.heightAt(m.positions[3 * v], m.positions[3 * v + 2]);
      assert.ok(foot > -0.1 && foot < 0.35, `last tread ${foot} m above the ground`);
      const out = writers();
      run(buildDeck(out, world, data, i, { rich: true }));
      assert.ok(out.panel.n > 0, 'railings, not solid parapets');
    }
  }
  assert.equal(flights, 2);
});

test('pontoons stand on piles in the sea and are made of planks', () => {
  let n = 0;
  for (const data of tiles) {
    for (let i = 0; i < data.decks.count; i++) {
      if (world.classes.deckKind[data.decks.kind[i]].name !== 'pier') continue;
      const out = writers();
      run(buildDeck(out, world, data, i, { rich: true }));
      const m = out.solid.take();
      const look = m.attributes.aLook.array;
      const y = m.attributes.position.array.filter((_, k) => k % 3 === 1);
      assert.ok(look.some((v, k) => k % 4 === 0 && v === CODE.WOOD));
      assert.ok(Math.min(...y) < -1, 'piles go down into the water');
      assert.equal(out.paved.n, 0);
      n++;
    }
  }
  assert.ok(n >= 1);
});

test('columns stand under long spans, never on a way', () => {
  const surface = (x) => (Math.abs(x - 50) < 1.6 ? world.ids.surface.lawn : Math.abs(x - 50) < 14 ? world.ids.surface.asphalt : world.ids.surface.meadow);
  const flat = { ...world, classes: world.classes, heightAt: () => 5, surfaceAt: surface };
  const decks = { kind: [world.ids.deckKind.road], width: [10], vertStart: [0, 2], xz: [0, 0, 100, 0], y: [12, 12] };
  const at = columnsUnder(flat, decks, 0);
  assert.ok(at.some((s) => Math.abs(s - 50) < 1.6), 'one in the median: ' + at);
  for (const s of at) {
    const x = axis(decks, 0).at(s)[0];
    assert.notEqual(surface(x), world.ids.surface.asphalt);
  }
  assert.deepEqual(columnsUnder({ ...flat, heightAt: () => 10.5 }, decks, 0), [], 'none where the deck is low');
});

test('a hanging wire meets both ends and sags by what was asked', () => {
  const p = hang([0, 9, 0], [40, 11, 0], 0.6, 8);
  assert.deepEqual(p[0], [0, 9, 0]);
  assert.deepEqual(p[8], [40, 11, 0]);
  assert.ok(Math.abs(10 - p[4][1] - 0.6) < 1e-9);
  assert.ok(sagOf(50) > sagOf(20) && sagOf(75) < 2);
  const w = new Writer('wire');
  wire(w, p, 0.007);
  assert.equal(w.indices.length, 8 * 6);
});

test('poles are joined along the line: no more than two spans, no sharp turns, no long leaps', () => {
  const xz = [0, 0, 40, 3, 81, 2, 120, 8, 41, 60, 300, 0];
  const links = linkPoles(xz);
  assert.deepEqual(links.map((l) => l.join()).sort(), ['0,1', '1,2', '2,3']);
  assert.deepEqual(linkPoles([0, 0]), []);
});

test('the track: sleepers keep their spacing across pieces, masts stand clear of it', () => {
  const at = [];
  for (const data of tiles) {
    for (let i = 0; i < data.rail.count; i++) {
      const out = writers();
      run(buildTrack(out, world, data, i, { rich: false }));
      const m = out.solid.take();
      const look = m.attributes.aLook.array;
      const p = m.attributes.position.array;
      for (let v = 0; v < m.vertices; v += 4) if (look[4 * v] === CODE.CONCRETE) at.push((p[3 * v + 2] + p[3 * v + 5]) / 2);
    }
  }
  at.sort((a, b) => a - b);
  assert.ok(at.length > 450);
  for (let k = 1; k < at.length; k++) assert.ok(Math.abs(at[k] - at[k - 1] - 0.6) < 0.02, `gap ${at[k] - at[k - 1]}`);
  const masts = mastsOf(world);
  assert.equal(masts.length, Math.round(300 / MAST_GAP) + 1);
  for (const m of masts) {
    assert.ok(railDistance(world, m.x, m.z) > 2.5);
    // The bracket reaches over the track.
    const [x, z] = [m.x + Math.sin(m.heading) * 2.75, m.z - Math.cos(m.heading) * 2.75];
    assert.ok(railDistance(world, x, z) < 0.1);
  }
});

test('writer: colours, empty pieces, reuse', () => {
  assert.deepEqual(rgb('#FF8000', 0.5), [128, 64, 0]);
  const w = new Writer('solid');
  assert.equal(w.take(), null);
  for (let k = 0; k < 3000; k++) w.quad([k, 0, 0], [k + 1, 0, 0], [k + 1, 1, 0], [k, 1, 0], 0, 0, 1);
  const m = w.take();
  assert.equal(m.vertices, 12000);
  assert.deepEqual(m.box, [0, 0, 0, 3000, 1, 0]);
  assert.equal(w.n, 0);
});

test('front faces look where the normals say', () => {
  for (const data of tiles) {
    const out = writers();
    for (let i = 0; i < data.barriers.count; i++) buildBarrier(out, world, data, i, { rich: true });
    for (let i = 0; i < data.kerbs.count; i++) run(buildKerbs(out, world, data, i, i + 1, true));
    for (let i = 0; i < data.decks.count; i++) run(buildDeck(out, world, data, i, { rich: true }));
    for (let i = 0; i < data.rail.count; i++) run(buildTrack(out, world, data, i, { rich: true }));
    for (const w of [out.solid, out.paved]) {
      const m = w.take();
      if (!m) continue;
      const p = m.attributes.position.array;
      const n = m.attributes.normal.array;
      for (let k = 0; k < m.index.length; k += 3) {
        const [a, b, c] = [m.index[k], m.index[k + 1], m.index[k + 2]].map((v) => 3 * v);
        const u = [0, 1, 2].map((q) => p[b + q] - p[a + q]);
        const v = [0, 1, 2].map((q) => p[c + q] - p[a + q]);
        const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(...x);
        if (l < 1e-3) continue;
        const o = (4 * a) / 3;
        const dot = (x[0] * n[o] + x[1] * n[o + 1] + x[2] * n[o + 2]) / (127 * l);
        assert.ok(dot > 0.5, `triangle ${k / 3} at ${p[a]}, ${p[a + 2]} (${m.attributes.aLook ? m.attributes.aLook.array[o] : 'paved'}): ${dot}`);
      }
    }
  }
});

test('a kerb has a worn round edge and a gutter on the side of the road', () => {
  let [round, setts] = [0, 0];
  for (const data of tiles) {
    for (let i = 0; i < data.kerbs.count; i++) {
      const out = { ...writers(), gutter: new Writer('mark') };
      run(buildKerbs(out, world, data, i, i + 1, true));
      const p = out.solid.take();
      for (let v = 0; v < p.vertices; v++) {
        const [y, ny] = [p.attributes.position.array[3 * v + 1], p.attributes.normal.array[4 * v + 1] / 127];
        const [x, z] = [p.attributes.position.array[3 * v], p.attributes.position.array[3 * v + 2]];
        const h = y - world.heightAt(x, z);
        const kerb = 0.12 - 0.095 * kerbDrop(world, x, z);           // lowered at a zebra
        if (Math.abs(ny) > 0.4 && ny < 0.9) {
          round++;
          assert.ok(h > kerb - 0.045 && h < kerb - 0.004 + (kerb < 0.119 ? 0.01 : 0), `the edge is lower than the stone: ${h}`);
        }
        if (ny < 0.1) assert.ok(h < 0.121);
      }
      const g = out.gutter.take();
      if (!g) continue;
      setts += areaXZ(g);
      const q = g.attributes.position.array;
      for (let k = 0; k < q.length; k += 3) assert.ok(Math.abs(q[k + 1] - world.heightAt(q[k], q[k + 2]) - 0.02) < 1e-3);
      for (let k = 0; k < g.index.length; k += 3) {
        const [a, b, c] = [g.index[k], g.index[k + 1], g.index[k + 2]].map((v) => 3 * v);
        assert.ok((q[b + 2] - q[a + 2]) * (q[c] - q[a]) - (q[b] - q[a]) * (q[c + 2] - q[a + 2]) > -1e-6, 'looks up');
      }
    }
  }
  assert.ok(round > 50);
  assert.ok(setts > 50, `${setts} m² of gutter`);
});

test('an island platform is closed between its two ribbons, whichever way they are cut', () => {
  // Two edges 8 m apart that face away from each other, 3 m of ribbon each: a trough of 2 m.
  const flat = { ...world, heightAt: () => 4, surfaceAt: () => world.ids.surface.pavement };
  const kerbs = { count: 3, width: [3, 3, 3], vertStart: [0, 2, 5, 7], xz: Float32Array.from([0, 0, 50, 0, 50, -8, 20, -8, 0, -8, 0, 9, 50, 9]) };
  const w = new Writer('paved');
  run(buildIsland(w, flat, kerbs, 0, () => true));
  const m = w.take();
  assert.ok(Math.abs(areaXZ(m) - 100) < 1, `${areaXZ(m)} m²`);
  const p = m.attributes.position.array;
  for (let k = 0; k < p.length; k += 3) {
    assert.ok(p[k + 2] <= -2.99 && p[k + 2] >= -5.01);
    assert.ok(Math.abs(p[k + 1] - 4.12) < 1e-6);
  }
  for (let k = 0; k < m.index.length; k += 3) {
    const [a, b, c] = [m.index[k], m.index[k + 1], m.index[k + 2]].map((v) => 3 * v);
    assert.ok((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]) > 0);
  }
});

test('gates: inside the wall, clear of its ends and corners, closed by a leaf between two pillars', () => {
  const flat = { ...world, heightAt: () => 0 };
  let [people, cars] = [0, 0];
  for (let k = 0; k < 60; k++) {
    const length = 5 + k * 0.7;
    const data = { x0: -500, z0: -500, x1: 500, z1: 500, barriers: { type: [world.ids.barrierType.gardenWall], height: [1.5], vertStart: [0, 2], xz: Float32Array.from([3 + k, 7, 3 + k + length, 7]) } };
    const out = writers();
    buildBarrier(out, flat, data, 0, { rich: true });
    const m = out.solid.take();
    const p = m.attributes.position.array;
    let [x0, x1, top] = [Infinity, -Infinity, 0];
    for (let v = 0; v < p.length; v += 3) [x0, x1, top] = [Math.min(x0, p[v]), Math.max(x1, p[v]), Math.max(top, p[v + 1])];
    assert.ok(x0 > 3 + k - 0.01 && x1 < 3 + k + length + 0.01);
    if (top > 1.6) people++;
    // From end to end something solid or barred stands everywhere, as the collider does.
    const cover = [];
    for (const piece of [m, out.panel.take()]) {
      if (!piece) continue;
      const q = piece.attributes.position.array;
      for (let t = 0; t < piece.index.length; t += 3) {
        const v = [0, 1, 2].map((c) => 3 * piece.index[t + c]);
        const ys = v.map((c) => q[c + 1]);
        if (Math.max(...ys) - Math.min(...ys) > 0.8) cover.push([Math.min(...v.map((c) => q[c])), Math.max(...v.map((c) => q[c]))]);
      }
    }
    for (let x = 3 + k + 0.05; x < 3 + k + length; x += 0.1) assert.ok(cover.some(([a, b]) => x >= a - 0.01 && x <= b + 0.01), `gap at ${x} in a wall of ${length} m`);
  }
  assert.ok(people > 20 && people < 60, `${people} of 60 walls have a gate`);
  const line = (n, ...xz) => {
    const u = [0];
    for (let k = 1; k < n; k++) u.push(u[k - 1] + Math.hypot(xz[2 * k] - xz[2 * k - 2], xz[2 * k + 1] - xz[2 * k - 1]));
    return { n, closed: false, line: xz, y: new Array(n).fill(0), u };
  };
  for (let seed = 0; seed < 200; seed++) {
    for (const [from, to, drive] of gatesOf(line(3, 0, 0, 20, 0, 20, 20), seed)) {
      if (drive) cars++;
      assert.ok(from > 0.8 && to < 39.2 && (to < 19.2 || from > 20.8), `${from} to ${to}`);
    }
    assert.deepEqual(gatesOf(line(2, 0, 0, 3, 0), seed), []);
  }
  assert.ok(cars > 20);
});

test('long spans: only straight on, and not where something is in the way; arms stand across the line', () => {
  const xz = [0, 0, 120, 0, 240, 5, 245, 130];                // three in line, one round the corner
  assert.deepEqual(linkPoles(xz).map((l) => l.join()).sort(), ['0,1', '1,2']);
  assert.deepEqual(linkPoles(xz, (i, j) => Math.min(i, j) !== 0).map((l) => l.join()), ['1,2']);
  assert.deepEqual(linkPoles([0, 0, 170, 0]), []);
  const h = armHeadings([0, 0, 50, 0, 99, 99], [[0, 1]]);
  assert.ok(Math.abs(Math.abs(Math.sin(h[0])) - 1) < 1e-9 && Math.abs(Math.sin(h[1])) > 0.999);
  assert.equal(h[2], null);
  assert.ok(sagOf(160) < 3);
});

test('a long span keeps clear of the ground and of houses', () => {
  const house = { count: 1, eave: [7], ringStart: [0, 1], vertStart: [0, 4], xz: [45, -5, 55, -5, 55, 5, 45, 5] };
  const at = (ground, bld) => ({ heightAt: ground, tileAt: () => ({ ix: 0, iz: 0 }), getTile: () => ({ bld }) });
  const [a, b] = [{ x: 0, y: 8.8, z: 0 }, { x: 100, y: 8.8, z: 0 }];
  const none = { ...house, count: 0 };
  assert.equal(clearSpan(at(() => 0, none), a, b), true);
  assert.equal(clearSpan(at(() => 0, house), a, b), false);
  assert.equal(clearSpan(at(() => 0, { ...house, eave: [2] }), a, b), true, 'above a shed');
  assert.equal(clearSpan(at((x) => (Math.abs(x - 50) < 10 ? 4 : 0), none), a, b), false, 'a rise in the ground');
});

test('a piece handed over in steps is the piece handed over at once', () => {
  const fill = () => {
    const w = new Writer('mark');
    for (let k = 0; k < 5000; k++) w.quad([k, k % 7, 0], [k + 1, 0, 0], [k + 1, 1, 0], [k, 1, 0], 0, 0, 1);
    return w;
  };
  const w = fill();
  let r;
  let n = 0;
  for (const g = w.takeSteps(); !(r = g.next()).done;) n++;
  assert.ok(n > 5);
  assert.deepEqual(r.value, fill().take());
  assert.equal(w.n, 0);
});
