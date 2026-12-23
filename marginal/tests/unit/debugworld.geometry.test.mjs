/** Geometry builders of debugworld: buildings, terrain patches, shapes, street geometry. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFromDisk } from '../lib/node-world.mjs';
import { buildBuilding, massIndex, minAreaRect, paletteColours, roofFaces, roofHeight } from '../../src/dev/debugworld/buildings.js';
import { boxOutline, farPrism } from '../../src/dev/debugworld/far.js';
import { allSea, patchArrays, patchSize, writePatch } from '../../src/dev/debugworld/ground.js';
import { TREE_FORMS, propShape, treeShape, treeInstances, propInstances } from '../../src/dev/debugworld/shapes.js';
import { buildDecals, buildSolids } from '../../src/dev/debugworld/streetwork.js';
import { Writer, trianglesUp } from '../../src/dev/debugworld/writer.js';

const world = await loadFromDisk();
const palette = paletteColours(world);
const tiles = [await world.loadTile(0, 0), await world.loadTile(1, 0), await world.loadTile(0, 1), await world.loadTile(1, 1)];

const drain = (job) => { for (const _ of job) { /* to the end */ } };

/** Area vector, volume, smallest triangle; checks that vertex normals agree with the winding. */
function measure(w, from = 0) {
  const p = w.positions;
  const area = [0, 0, 0];
  const o = [p[0], p[1], p[2]];
  let volume = 0;
  let smallest = Infinity;
  let up = 0;
  for (let t = from; t < w.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((d) => p[3 * w.indices[t + k] + d] - o[d]));
    const u = b.map((v, d) => v - a[d]);
    const v = c.map((q, d) => q - a[d]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    smallest = Math.min(smallest, l / 2);
    for (let d = 0; d < 3; d++) area[d] += n[d] / 2;
    volume += (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6;
    if (n[1] > 0) up += n[1] / 2;
    for (let k = 0; k < 3; k++) {
      const i = 3 * w.indices[t + k];
      const dot = (w.normals[i] * n[0] + w.normals[i + 1] * n[1] + w.normals[i + 2] * n[2]) / l;
      assert.ok(dot > 0.2, `normal against the winding: ${dot}`);
    }
  }
  return { area, volume, smallest, up };
}

/** One building of our own in the shape of `TileData.bld`. Rings: outer counter-clockwise from above. */
function building(rings, { roof = 'flat', kind = 'house', base = 10, eave = 16, party = [] } = {}) {
  const vertStart = [0];
  for (const r of rings) vertStart.push(vertStart[vertStart.length - 1] + r.length);
  const flat = rings.flat(2);
  return {
    count: 1, qStart: [0, 1, 1, 1, 1], ringStart: [0, rings.length], vertStart, xz: Float32Array.from(flat),
    party: Uint8Array.from({ length: flat.length / 2 }, (_, i) => (party.includes(i) ? 1 : 0)),
    base: [base], eave: [eave], floors: [2], kind: [world.ids.buildingKind[kind]], roof: [world.ids.roofType[roof]],
    palette: [0], style: [0], flags: [0], mass: [0],
  };
}
const RECT = [[100, 100], [100, 108], [114, 108], [114, 100]];
const TURN = RECT.map(([x, z]) => [100 + (x - 100) * 0.8 - (z - 100) * 0.6, 100 + (x - 100) * 0.6 + (z - 100) * 0.8]);
const L = [[100, 100], [100, 116], [108, 116], [108, 108], [120, 108], [120, 100]];
const HOLED = [[[100, 100], [100, 120], [120, 120], [120, 100]], [[106, 106], [114, 106], [114, 114], [106, 114]]];
const footprint = (rings) => -rings.reduce((s, r) => s + r.reduce((a, [x, z], i) => {
  const [u, v] = r[(i + 1) % r.length];
  return a + (x * v - u * z) / 2;
}, 0), 0);

test('minimum-area rectangle: long axis first, any rotation', () => {
  const r = minAreaRect(TURN.flat());
  assert.ok(Math.abs(r.hl - 7) < 1e-6 && Math.abs(r.hw - 4) < 1e-6);
  assert.ok(Math.abs(Math.abs(r.ux * 0.8 + r.uz * 0.6) - 1) < 1e-6);
});

test('roof heights: 0 at the eaves, ridge where the type puts it', () => {
  const rect = { hl: 7, hw: 4 };
  const k = Math.tan((22 * Math.PI) / 180);
  const at = (name, a, b, pitch = 22) => roofHeight(roofFaces(name, pitch, rect), a, b);
  const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, `${x} ${y}`);
  near(at('hip', 0, 0), 4 * k);
  near(at('hip', 7, 0), 0);
  near(at('hip', 5, 0), 2 * k);
  near(at('gable', 7, 0), 4 * k);
  near(at('gable', 7, 4), 0);
  near(at('pyramid', 0, 0), 4 * k);
  near(at('pyramid', 7, 0), 0);
  near(at('shed', 3, -4), 0);
  near(at('shed', 3, 4), 8 * k > 4.5 ? 4.5 : 8 * k);
  near(at('sawtooth', -7, 1), 0);
  near(at('sawtooth', -3.5, 1), 3.5 * k);
  near(at('flat', 1, 1, 0), 0);
});

for (const [name, rings] of Object.entries({ rect: [RECT], turned: [TURN], L: [L], courtyard: HOLED })) {
  for (const roof of world.classes.roofType) {
    test(`shell is closed, facing out, without slivers: ${name}, ${roof.name}`, () => {
      const w = new Writer();
      const bld = building(rings, { roof: roof.name });
      buildBuilding(w, world, bld, 0, { palette, masses: massIndex(bld) });
      const m = measure(w);
      const floor = footprint(rings);
      // With its missing floor added the surface is closed: the area vectors cancel.
      assert.ok(Math.abs(m.area[0]) < 1e-3 && Math.abs(m.area[2]) < 1e-3, 'open sideways: ' + m.area);
      assert.ok(Math.abs(m.area[1] - floor) < 1e-2, `cover ${m.area[1]} over ${floor}`);
      assert.ok(m.smallest > 1e-7);
      // Volume above the floor plane at base − 0.6: at least the prism, more with a pitched roof.
      const volume = m.volume + (floor * (w.positions[1] - 9.4)) / 3;
      const prism = floor * 6.6;
      assert.ok(roof.pitch ? volume > prism * 1.02 && volume < prism * 1.8 : Math.abs(volume - prism) < 0.05, `${volume} against ${prism}`);
    });
  }
}

test('the hip roof of a 14 x 8 m house has the volume of the textbook', () => {
  const w = new Writer();
  const bld = building([RECT], { roof: 'hip' });
  buildBuilding(w, world, bld, 0, { palette, masses: massIndex(bld) });
  const m = measure(w);
  const h = 4 * Math.tan((22 * Math.PI) / 180);
  const roof = (8 * h * (2 * 14 + 6)) / 6;                 // wedge: ridge 14 − 8 = 6 m
  const volume = m.volume + (14 * 8 * (w.positions[1] - 9.4)) / 3;
  assert.ok(Math.abs(volume - (14 * 8 * 6.6 + roof)) < 0.01, `${volume}`);
});

test('party walls: none against an equal neighbour, the part above a lower one, the gable over it', () => {
  const two = (eave2) => ({
    count: 2, qStart: [0, 2, 2, 2, 2], ringStart: [0, 1, 2], vertStart: [0, 4, 8],
    xz: Float32Array.from([100, 100, 100, 108, 110, 108, 110, 100, 110, 100, 110, 108, 120, 108, 120, 100]),
    party: Uint8Array.from([0, 0, 1, 0, 1, 0, 0, 0]), base: [10, 10], eave: [16, eave2], floors: [2, 1],
    kind: [0, 0], roof: [0, 0], palette: [0, 0], style: [0, 0], flags: [0, 0], mass: [5, 5],
  });
  const partyArea = (bld) => {
    const w = new Writer();
    buildBuilding(w, world, bld, 0, { palette, masses: massIndex(bld) });
    let a = 0;
    for (let t = 0; t < w.indices.length; t += 3) {
      const x = [0, 1, 2].map((k) => w.positions[3 * w.indices[t + k]]);
      if (!x.every((v) => Math.abs(v - 110) < 1e-4)) continue;
      const y = [0, 1, 2].map((k) => w.positions[3 * w.indices[t + k] + 1]);
      const z = [0, 1, 2].map((k) => w.positions[3 * w.indices[t + k] + 2]);
      a += Math.abs((y[1] - y[0]) * (z[2] - z[0]) - (y[2] - y[0]) * (z[1] - z[0])) / 2;
    }
    return a;
  };
  assert.equal(partyArea(two(16)), 0);
  assert.equal(partyArea(two(20)), 0);
  assert.ok(Math.abs(partyArea(two(13)) - 24) < 1e-3);
  const gabled = two(16);
  gabled.roof = [3, 3];
  assert.ok(Math.abs(partyArea(gabled) - (8 * 4 * Math.tan((22 * Math.PI) / 180)) / 2) < 1e-3);
});

test('every fixture building: normals out, no slivers; canopy has an underside', () => {
  for (const { bld } of tiles) {
    const masses = massIndex(bld);
    for (let i = 0; i < bld.count; i++) {
      for (const detail of [true, false]) {
        const w = new Writer();
        buildBuilding(w, world, bld, i, { palette, masses, detail, roofs: detail });
        const m = measure(w);
        assert.ok(m.smallest > 1e-7 && m.volume !== 0);
        const { name } = world.classes.buildingKind[bld.kind[i]];
        if (name === 'canopy') assert.ok(Math.abs(m.area[1]) < 1e-2);
        else assert.ok(m.area[1] > 1);
      }
    }
  }
});

test('terrain patch: grid nodes, R4 diagonal, outward skirts', () => {
  const size = 250;
  for (const step of [5, 10, 25]) {
    const out = patchArrays(patchSize(size / step));
    writePatch(out, world, -400, -600, size, step, 6, (x, z) => [x, z]);
    assert.equal(out.v * 3, out.position.length);
    assert.equal(out.i, out.index.length);
    const n = size / step;
    for (let v = 0; v < (n + 1) ** 2; v++) {
      const [x, y, z] = out.position.subarray(3 * v, 3 * v + 3);
      assert.ok(Math.abs(y - world.heightAt(x, z)) < 1e-4);
    }
    const p = (i) => Array.from(out.position.subarray(3 * out.index[i], 3 * out.index[i] + 3));
    assert.deepEqual([p(0), p(1), p(2)].map(([x, , z]) => [x, z]), [[-400, -600], [-400, -600 + step], [-400 + step, -600]]);
    const cx = -400 + size / 2;
    const cz = -600 + size / 2;
    for (let t = 0; t < out.index.length; t += 3) {
      const [a, b, c] = [p(t), p(t + 1), p(t + 2)];
      const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
      const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (t < 6 * n * n) assert.ok(ny > 0);
      else assert.ok(nx * (a[0] - cx) + nz * (a[2] - cz) > 0 && Math.abs(ny) < 1e-3, 'skirt faces in');
    }
  }
  // The middle of an LOD0 cell lies on the surface of heightAt only with the right diagonal.
  assert.throws(() => writePatch(patchArrays(patchSize(36)), world, -400, -600, 250, 7, 6, () => [0, 0]), RangeError);
  assert.equal(allSea(world, 100, -600, 500), false);
  assert.equal(allSea(world, 350, 150, 250), true);
});

test('prop and tree shapes: something to see, normals agree, small triangle counts', () => {
  for (const type of world.classes.propType) {
    const w = propShape(type);
    measure(w);
    assert.ok(w.indices.length >= 12 && w.indices.length / 3 <= 130, `${type.name}: ${w.indices.length / 3}`);
  }
  const forms = new Set(world.classes.treeSpecies.map((s) => s.form));
  for (const form of forms) {
    assert.ok(TREE_FORMS.includes(form), form);
    for (const far of [false, true]) {
      const w = treeShape(form, far);
      measure(w);
      const ys = w.positions.filter((_, i) => i % 3 === 1);
      assert.ok(Math.max(...ys) === 1 && w.indices.length / 3 <= (far ? 32 : 100), form);
    }
  }
  const signs = ['signStop', 'signGiveWay', 'signCrossing', 'signal'];
  for (const name of signs) {                              // the coloured face looks along −Z
    const w = propShape(world.classes.propType[world.ids.propType[name]]);
    let front = 0;
    for (let v = 0; v < w.vertexCount; v++) if (w.normals[3 * v + 2] < -0.99 && w.positions[3 * v + 2] < -0.05) front++;
    assert.ok(front >= 3, name);
  }
});

test('instances: one per record, headings and heights', () => {
  const value = () => 0.5;
  let trees = 0;
  let props = 0;
  for (const data of tiles) {
    for (let q = 0; q < 4; q++) {
      for (const l of Object.values(treeInstances(world, data, q, value))) trees += l.colours.length / 3;
      const lists = propInstances(world, data, q);
      for (const l of Object.values(lists)) props += l.colours.length / 3;
    }
  }
  assert.equal(trees, world.manifest.counts.trees);
  assert.equal(props, world.manifest.counts.props);
  // The lamp on the bridge stands on the deck; those on the pavement 12 cm above the terrain.
  const all = tiles.flatMap((d) => [0, 1, 2, 3].flatMap((q) => propInstances(world, d, q).lamp?.matrices || []));
  for (let i = 0; i < all.length; i += 16) {
    const [x, y, z] = all.slice(i + 12, i + 15);
    if (Math.abs(x - 20) < 0.1) continue;                  // exactly at the end of the pavement
    const want = x > 290 ? 19.5 : world.heightAt(x, z) + 0.12;
    assert.ok(Math.abs(y - want) < 0.02, `${x} ${y} ${want}`);
  }
});

test('street geometry: normals agree, decals lie on the road surface and face up', () => {
  let marks = 0;
  for (const data of tiles) {
    for (let q = 0; q < 4; q++) {
      const w = new Writer();
      drain(buildSolids(w, world, data, q));
      if (w.indices.length) measure(w);
      const d = new Writer();
      drain(buildDecals(d, world, data, q));
      if (!d.indices.length) continue;
      const m = measure(d);
      assert.ok(m.area[1] > 0 && Math.abs(m.up - m.area[1]) < 1e-6);
      marks += m.area[1];
      for (let v = 0; v < d.vertexCount; v++) {
        const [x, y, z] = d.positions.slice(3 * v, 3 * v + 3);
        const over = y - world.heightAt(x, z);
        const onDeck = x > 280.1 && x < 319.9 && z > -254.4 && z < -245.6;
        if (onDeck) assert.ok(Math.abs(y - 19.53) < 0.02);
        else assert.ok(over > -0.001 && over < 0.12, `${x} ${z}: ${over}`);
      }
    }
  }
  assert.ok(marks > 150, marks + ' m² of paint');
});

test('zebra bars and dashes are painted as the table says', () => {
  const { ids } = world;
  const table = (type, edge, s0, s1, o0, o1) => ({
    marks: { qStart: [0, 1, 1, 1, 1], type: [type], edge: [edge], s0: [s0], s1: [s1], o0: [o0], o1: [o1], dir: [0] },
    parking: { qStart: [0, 0, 0, 0, 0] },
  });
  const area = (data) => {
    const w = new Writer();
    drain(buildDecals(w, world, data, 0));
    return measure(w).up;
  };
  // Edge 1 is straight. 7 bars of 0.5 × 4 m; 5 dashes of 3 m in 40 m from s = 0; two solid lines.
  assert.ok(Math.abs(area(table(ids.markType.zebra, 1, 46, 50, -3.5, 3.5)) - 14) < 0.02);
  assert.ok(Math.abs(area(table(ids.markType.centreDashed, 1, 0, 40, 0, 0)) - 5 * 3 * 0.12) < 0.01);
  assert.ok(Math.abs(area(table(ids.markType.doubleSolid, 1, 0, 40, 0, 0)) - 2 * 40 * 0.12) < 0.05);
});

test('far prisms and boxes', () => {
  const w = new Writer();
  farPrism(w, L.flat(), 8, 20, [1, 1, 1], [1, 0, 0]);
  const m = measure(w);
  assert.equal(w.indices.length / 3, 3 * 6 - 2);
  assert.ok(Math.abs(m.area[1] - footprint([L])) < 1e-3 && Math.abs(m.area[0]) + Math.abs(m.area[2]) < 1e-6);
  const box = boxOutline(TURN.flat());
  const b = new Writer();
  farPrism(b, box, 8, 20, [1, 1, 1], [1, 0, 0]);
  assert.equal(b.indices.length / 3, 10);
  assert.ok(Math.abs(measure(b).area[1] - 112) < 1e-3);
});

test('polygons with holes triangulate to their area', () => {
  const rings = HOLED.map((r) => r.map(([x, y]) => ({ x, y, equals(o) { return o.x === x && o.y === y; } })));
  const pts = rings.flat();
  let a = 0;
  for (const [i, j, k] of trianglesUp(rings)) {
    a -= ((pts[j].x - pts[i].x) * (pts[k].y - pts[i].y) - (pts[j].y - pts[i].y) * (pts[k].x - pts[i].x)) / 2;
  }
  assert.equal(a, 400 - 64);
});
