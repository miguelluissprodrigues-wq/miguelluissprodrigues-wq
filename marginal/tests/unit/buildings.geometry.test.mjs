/** Geometry of the buildings system: skeleton, roofs, walls, façade layout, far field selection. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MeshBasicMaterial } from 'three';
import { loadFromDisk } from '../lib/node-world.mjs';
import { hasBalcony, insideOuter, insideRings, massIndex, readBuilding, wallPanels, findFront, rankFronts, storeyFloor } from '../../src/world/buildings/footprint.js';
import { ringArea, straightSkeleton } from '../../src/world/buildings/skeleton.js';
import { buildRoof, eaveStrips, roofHeight, roofOutline } from '../../src/world/buildings/roofs.js';
import { buildRecord, recordSteps } from '../../src/world/buildings/builder.js';
import { Batch } from '../../src/world/buildings/batch.js';
import { boxOutline, farPrism, farSelection } from '../../src/world/buildings/far.js';
import { palettes, wallTint } from '../../src/world/buildings/palette.js';
import { SOLID } from '../../src/world/buildings/shaders.js';
import { Writer } from '../../src/world/buildings/writer.js';

const world = await loadFromDisk();
const { ids } = world;
const pal = palettes(world);

const FULL = { overhang: true, trim: true, balconies: true, chimneys: 2, clutter: true, posts: true };
const BARE = { overhang: false, trim: false, balconies: false, chimneys: 0, clutter: false, posts: false };

// Rings as in the data: outer counter-clockwise seen from above (negative area in x, z).
const rect = (x0, z0, x1, z1) => [[x0, z0], [x0, z1], [x1, z1], [x1, z0]];
const hole = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
/** Points on a circle from angle a to c (degrees), in n steps. */
const arc = (cx, cz, r, a, c, n) => Array.from({ length: n + 1 }, (_, k) => {
  const t = ((a + ((c - a) * k) / n) * Math.PI) / 180;
  return [cx + r * Math.cos(t), cz + r * Math.sin(t)];
});
// Walls with gentle bends: 6° at a corner, and less than 1°.
const CURVED = {
  bowed: [[[0, 0], [0, 6], ...arc(10, -12, 20.6, 119, 61, 10), [20, 6], [20, 0]]],
  bowedIn: [[[0, 0], [0, 14], [20, 14], [20, 0], ...arc(10, -12, 15, 53, 127, 12)]],
  slightlyBowed: [[[0, 0], [0, 9], [5, 9.2], [10, 9.3], [15, 9.2], [20, 9], [20, 0]]],
  halfRing: [[...arc(10, 0.2, 9.9, 180, 0, 30), ...arc(10, 0.2, 3.1, 0, 180, 18)]],
  nearCircle: [arc(10, 10, 9, 0, -351, 39)],
  circle12: [arc(10, 10, 9, 0, -330, 11)],
};
const SHAPES = {
  rectangle: [rect(0, 0, 14, 8)],
  square: [rect(0, 0, 9, 9)],
  L: [[[0, 0], [0, 14], [6, 14], [6, 7], [16, 7], [16, 0]]],
  T: [[[0, 0], [0, 6], [6, 6], [6, 16], [12, 16], [12, 6], [18, 6], [18, 0]]],
  U: [[[0, 0], [0, 14], [5, 14], [5, 5], [13, 5], [13, 14], [18, 14], [18, 0]]],
  courtyard: [rect(0, 0, 20, 24), hole(6, 6, 14, 14)],
  evenRing: [rect(0, 0, 20, 20), hole(6, 6, 14, 14)],
  skewed: [[[0.3, 0], [-1.2, 9.1], [6.4, 11.7], [13.8, 8.2], [12.1, 1.4], [7, 3.1]]],
};
const shifted = (rings, x, z) => rings.map((r) => r.map((p) => [p[0] + x, p[1] + z]));

/** `bld` columns from readable records; party edges are given as `party: [edge, …]`. */
function makeBld(list) {
  const b = {
    count: list.length, ringStart: [0], vertStart: [0], xz: [], party: [], base: [], eave: [], floors: [], kind: [], roof: [], palette: [],
    style: [], flags: [], mass: [], ref: [],
  };
  for (const r of list) {
    let k = 0;
    for (const ring of r.rings) {
      for (const [x, z] of ring) {
        b.xz.push(x, z);
        b.party.push((r.party || []).includes(k++) ? 1 : 0);
      }
      b.vertStart.push(b.xz.length / 2);
    }
    b.ringStart.push(b.vertStart.length - 1);
    b.base.push(r.base ?? 20);
    b.eave.push(r.eave ?? 26);
    b.floors.push(r.floors ?? 2);
    b.kind.push(ids.buildingKind[r.kind || 'house']);
    b.roof.push(ids.roofType[r.roof || 'hip']);
    b.palette.push(ids.palette[r.palette || 'white']);
    b.style.push(ids.style[r.style || 'plain']);
    b.flags.push((r.flags || []).reduce((s, f) => s | (1 << ids.bldFlag[f]), 0));
    b.mass.push(r.mass ?? 0);
    b.ref.push(-1);
  }
  return b;
}

function siteOf(bld) {
  const masses = massIndex(bld);
  return {
    world: { ...world, heightAt: () => 20, classes: world.classes, ids },
    palettes: pal, street: () => ({ x: 7, z: 60 }),
    eaveAt(mass, x, z, self) {
      let e = NaN;
      for (const j of masses.get(mass) || []) if (j !== self && insideOuter(bld, j, x, z)) e = Number.isNaN(e) ? bld.eave[j] : Math.max(e, bld.eave[j]);
      return e;
    },
  };
}

function build(bld, i, detail) {
  const out = { wall: new Writer('wall'), solid: new Writer('solid'), shadow: new Writer('shadow') };
  const b = buildRecord(out, siteOf(bld), bld, i, detail);
  return { b, wall: triangles(out.wall), solid: triangles(out.solid), shadow: out.shadow };
}

/** Triangles of a writer as `{ p: [3 points], n: area vector, stored: vertex normal, type }`; checks the winding. */
function triangles(w) {
  const out = [];
  const look = w.columns.aLook;
  for (let t = 0; t < w.indices.length; t += 3) {
    const v = [...w.indices.view().subarray(t, t + 3)];
    const p = v.map((i) => [0, 1, 2].map((k) => w.data[0][3 * i + k]));
    assert.ok(p.flat().every(Number.isFinite), 'finite coordinates');
    const a = p[1].map((c, k) => c - p[0][k]);
    const c = p[2].map((q, k) => q - p[0][k]);
    const n = [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]].map((q) => q / 2);
    const l = Math.hypot(...n);
    const stored = [0, 1, 2].map((k) => w.data[1][4 * v[0] + k] / 127);
    if (l > 1e-3) assert.ok(n.reduce((s, q, k) => s + q * stored[k], 0) > 0.85 * l, `normal against the winding: ${stored} / ${n.map((q) => q / l)}`);
    out.push({ p, n, type: w.data[look][4 * v[0]] });
  }
  return out;
}

const areaOf = (rings) => -rings.reduce((s, r) => s + ringArea(r), 0);
const sum = (list) => list.reduce((s, t) => s.map((v, k) => v + t.n[k]), [0, 0, 0]);

test('straight skeleton: faces fill every shape, one per edge, planar', () => {
  for (const [name, rings] of Object.entries(SHAPES)) {
    const s = straightSkeleton(rings, rings.map((r) => r.map(() => 1)));
    assert.ok(s, name);
    assert.equal(s.faces.length, rings.flat().length, name);
    const area = s.faces.reduce((a, f) => a + ringArea(f.points), 0);
    assert.ok(Math.abs(area + areaOf(rings)) < 1e-6, name);
  }
  assert.ok(Math.abs(straightSkeleton(SHAPES.rectangle, [[1, 1, 1, 1]]).depth - 4) < 1e-9);
});

test('straight skeleton: edges at rest make gables', () => {
  const s = straightSkeleton(SHAPES.rectangle, [[0, 1, 0, 1]]);      // the short ends stand still
  assert.equal(s.faces.length, 2);
  for (const f of s.faces) assert.equal(f.points.length, 4);
  assert.equal(straightSkeleton(SHAPES.rectangle, [[0, 0, 0, 0]]), null);
});

test('roofs are closed over the walls, never below the eave, one layer thick', () => {
  for (const [name, rings] of Object.entries({ ...SHAPES, ...CURVED })) {
    for (const roof of ['hip', 'gable', 'pyramid', 'shed', 'sawtooth', 'flat']) {
      const label = `${name} ${roof}`;
      const bld = makeBld([{ rings, roof, kind: roof === 'sawtooth' ? 'industrial' : 'house', style: 'plain' }]);
      assert.ok(ringArea(rings[0]) < 0, `${name}: the test shape itself`);
      const { wall, solid } = build(bld, 0, BARE);
      const roofs = solid.filter((t) => [SOLID.TILE, SOLID.METAL, SOLID.GRAVEL, SOLID.PAVE].includes(t.type));
      const total = sum([...wall, ...solid]);
      assert.ok(Math.abs(total[1] - areaOf(rings)) < 0.05, `${label}: covers the footprint, ${total[1]} of ${areaOf(rings)}`);
      const lip = roof === 'flat' ? 0.5 : 0;        // a closed parapet has no net area anyway
      assert.ok(Math.hypot(total[0], total[2]) < 0.35 + lip, `${label}: open sides, ${total}`);
      for (const t of roofs) {
        assert.ok(t.n[1] > 0, `${label}: roof faces up, ${t.n}`);
        for (const p of t.p) assert.ok(p[1] > 26 - 1e-3, `${label}: below the eave at ${p}`);
      }
      for (let x = -1.9; x < 21; x += 1.37) {
        for (let z = -1.1; z < 25; z += 1.61) {
          const hits = roofs.filter((t) => inTriangle(t.p, x, z)).length;
          assert.equal(hits, insideRings(rings, x, z) ? 1 : 0, `${label}: ${hits} layers at ${x}, ${z}`);
        }
      }
      if (['hip', 'gable', 'pyramid'].includes(roof)) assert.ok(roofs.every((t) => t.n[1] < 0.99 * Math.hypot(...t.n)), `${label}: no flat lid`);
    }
  }
});

/** Area in m² of a footprint that a roof leaves open, by sampling every `step` metres. */
function openArea(b, faces, step = 0.35) {
  const rings = b.rings.map((r) => r.map((e) => e.p));
  const xs = rings[0].map((p) => p[0]);
  const zs = rings[0].map((p) => p[1]);
  let open = 0;
  for (let x = Math.min(...xs) + 0.01; x < Math.max(...xs); x += step) {
    for (let z = Math.min(...zs) + 0.013; z < Math.max(...zs); z += step * 1.003) {
      if (Number.isNaN(roofHeight(faces, x, z)) && insideRings(rings, x, z, 0.02)) open++;
    }
  }
  return open * step * step;
}

test('roofs with eaves cover curved walls; what lies within centimetres of a straight eave is left out', () => {
  for (const [name, rings] of Object.entries({ ...SHAPES, ...CURVED })) {
    for (const roof of ['hip', 'gable']) {
      const b = readBuilding(world, makeBld([{ rings, roof }]), 0, () => NaN);
      const built = buildRoof(b);
      assert.ok(built.pitched && !built.failed && built.lines.length, `${name} ${roof}`);
      assert.equal(openArea(b, built.faces, 0.2), 0, `${name} ${roof}: open to the sky`);
    }
  }
  const outline = (rings, tol) => roofOutline(readBuilding(world, makeBld([{ rings }]), 0, () => NaN), tol)[0].length;
  assert.equal(outline([[[0, 0], [0, 8], [7, 8.01], [14, 8], [14, 0]]]), 4, 'a wobble of 1 cm');
  assert.equal(outline(CURVED.slightlyBowed), CURVED.slightlyBowed[0].length);
  // A coarse outline, for want of a better one, is closed with level strips at the eave.
  for (const [name, rings] of Object.entries(CURVED)) {
    const b = readBuilding(world, makeBld([{ rings }]), 0, () => NaN);
    const coarse = roofOutline(b, 0.5);
    if (name !== 'circle12') assert.ok(coarse[0].length < rings[0].length, name);
    const flat = { points: coarse[0].map((v) => [v.p[0], 26, v.p[1]]), y0: 26, slope: 0, ox: 0, oz: 0, ux: 1, uz: 0 };
    assert.equal(openArea(b, [flat, ...eaveStrips(coarse, 26)], 0.2), 0, name);
  }
});

test('roofs cover the footprints of the real world', async (t) => {
  const root = new URL('../../data/', import.meta.url);
  if (!(await access(new URL('manifest.json', root)).then(() => true, () => false))) return t.skip('no data/');
  const real = await loadFromDisk(root.pathname);
  let n = 0;
  for (const [ix, iz] of [[19, 8], [12, 9], [7, 10], [21, 13], [12, 14]]) {
    if (ix >= real.tilesX || iz >= real.tilesZ) continue;
    const { bld } = await real.loadTile(ix, iz);
    const { eaveAt } = siteOf(bld);
    for (let i = 0; i < bld.count; i++) {
      const b = readBuilding(real, bld, i, eaveAt);
      if (b.is.annex || b.kind.name === 'canopy' || !['hip', 'gable', 'pyramid'].includes(b.roof.name)) continue;
      const roof = buildRoof(b);
      assert.ok(!roof.failed, `${ix}_${iz} #${i}: no roof`);
      const open = openArea(b, roof.faces, 0.5);
      assert.ok(open <= 0.5, `${ix}_${iz} #${i}: ${open} m² open to the sky`);
      n++;
    }
  }
  assert.ok(n > 500, `${n} roofs`);
});

test('the end of an eave is closed where no other eave meets it', () => {
  const bld = makeBld([{ rings: [rect(0, 0, 9, 8)], party: [2] }, { rings: [[[9, 0], [9, 8], [18, 8], [18, 0]]], party: [0], eave: 26.3 }]);
  const caps = (i) => build(bld, i, { ...BARE, overhang: true, trim: true }).solid.filter((t) => t.type === SOLID.PLAIN
    && t.p.every((p) => Math.abs(p[0] - 9) < 1e-3) && Math.abs(t.n[0]) > 1e-3);
  assert.ok(caps(0).length >= 2 && caps(0).every((t) => t.n[0] > 0), 'towards the neighbour');
  assert.ok(caps(1).length >= 2 && caps(1).every((t) => t.n[0] < 0));
  const alone = build(makeBld([{ rings: [rect(0, 0, 9, 8)] }]), 0, { ...BARE, overhang: true, trim: true }).solid;
  assert.equal(alone.filter((t) => t.type === SOLID.PLAIN && Math.abs(t.n[0]) > 1e-3 && Math.abs(t.n[2]) > 1e-3).length, 0, 'corners need none');
});

function inTriangle(p, x, z) {
  let sign = 0;
  for (let k = 0; k < 3; k++) {
    const a = p[k];
    const b = p[(k + 1) % 3];
    const s = Math.sign((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]));
    if (sign && s && s !== sign) return false;
    sign = sign || s;
  }
  return true;
}

test('eaves stick out on free sides and never into a neighbour', () => {
  const west = rect(0, 0, 9, 8);
  const east = [[9, 0], [9, 8], [18, 8], [18, 0]];
  const bld = makeBld([{ rings: [west], party: [2] }, { rings: [east], party: [0] }]);
  for (const i of [0, 1]) {
    const { solid } = build(bld, i, FULL);
    const xs = solid.filter((t) => t.type === SOLID.TILE).flatMap((t) => t.p.map((p) => p[0]));
    if (i === 0) assert.ok(Math.max(...xs) <= 9 + 1e-4 && Math.min(...xs) < -0.2, `${Math.min(...xs)}…${Math.max(...xs)}`);
    else assert.ok(Math.min(...xs) >= 9 - 1e-4 && Math.max(...xs) > 18.2);
  }
  // A lower annex on part of a side does not stop the eave; a neighbour as high does, there only.
  for (const [eave, reach] of [[23, 0.4], [26, 0]]) {
    const house = [[0, 0], [0, 8], [12, 8], [12, 5], [12, 2], [12, 0]];
    const other = makeBld([{ rings: [house], party: [3] }, { rings: [rect(12, 2, 15, 5)], party: [0], eave }]);
    const roof = buildRoof(readBuilding(world, other, 0, siteOf(other).eaveAt));
    const h = roofHeight(roof.faces, 12.3, 3.5);
    assert.equal(!Number.isNaN(h), reach > 0, `eave ${eave}`);
    assert.ok(!Number.isNaN(roofHeight(roof.faces, 12.3, 0.8)), 'beside the neighbour the eave is there');
  }
});

test('walls: outward, holes kept, nothing on party edges but what stands above the neighbour', () => {
  const bld = makeBld([
    { rings: [rect(0, 0, 10, 8)], party: [2], roof: 'flat', eave: 29, floors: 3 },
    { rings: [[[10, 0], [10, 8], [20, 8], [20, 0]]], party: [0], roof: 'flat', eave: 26 },
  ]);
  const high = build(bld, 0, BARE).wall.filter((t) => t.n[0] > 0.9 * Math.hypot(...t.n));
  assert.ok(high.length > 0);
  for (const t of high) for (const p of t.p) assert.ok(p[1] >= 26 - 1e-3, 'blank wall starts at the eave of the neighbour');
  const low = build(bld, 1, BARE).wall.filter((t) => t.n[0] < -0.9 * Math.hypot(...t.n));
  assert.equal(low.length, 0, 'no wall behind the higher neighbour');

  const court = makeBld([{ rings: SHAPES.courtyard, roof: 'flat' }]);
  const { wall } = build(court, 0, BARE);
  const facing = (x) => wall.filter((t) => Math.abs(t.p[0][0] - x) < 0.01 && t.p.every((p) => Math.abs(p[0] - x) < 0.01));
  assert.ok(facing(6).length && facing(6).every((t) => t.n[0] > 0), 'the west side of the court looks east');
  assert.ok(facing(0).length && facing(0).every((t) => t.n[0] < 0));
  assert.ok(Math.min(...wall.flatMap((t) => t.p.map((p) => p[1]))) < 19.5, 'walls reach below the ground');
});

test('façade: bays stay clear of corners and party walls, floors hang from the eave', () => {
  let bays = 0;
  for (const style of ['plain', 'traditional', 'azulejo', 'villa', 'balconies', 'modern', 'glass', 'stone']) {
    for (let l = 1.2; l < 40; l += 0.83) {
      const kind = style === 'balconies' ? 'apartments' : 'house';
      const bld = makeBld([{ rings: [rect(3, 5, 3 + l, 5 + 9)], style, kind, floors: 4, eave: 32 }]);
      const b = readBuilding(world, bld, 0, () => NaN);
      const panels = wallPanels(b, { front: findFront(b, () => null), ground: () => 20 });
      for (const w of panels) {
        if (!w.n) continue;
        bays += w.n;
        assert.ok(w.start >= 0.4 - 1e-6 && w.start + w.n * w.bay <= w.l - 0.4 + 1e-6, `${style} ${w.l}: ${w.start} + ${w.n} × ${w.bay}`);
        assert.ok(Math.abs(w.bay * 20 - Math.round(w.bay * 20)) < 1e-6, 'the bay fits its byte');
        assert.ok(w.door < w.n && w.garage < w.n);
        if (kind === 'house' && l > 15) assert.ok(w.l < 14, 'long rows are cut into houses');
      }
    }
  }
  assert.ok(bays > 1000);
  // 5 m more than two floors need: the excess is a closed base, not taller storeys.
  const slope = readBuilding(world, makeBld([{ rings: SHAPES.rectangle, eave: 20 + 5.9 + 5 }]), 0, () => NaN);
  assert.ok(Math.abs(slope.floor0 - 25) < 1e-4 && slope.floorH === 2.9 && slope.groundH === 3);
  const uphill = wallPanels(slope, { front: null, ground: () => 28.5 });
  assert.ok(uphill.every((w) => !w.n || w.low === 1), 'storeys inside the slope get no windows');
  assert.deepEqual([0, 1, 2, 3].map((c) => hasBalcony({ period: 3, phase: 1, run: 2 }, c)), [true, false, true, true]);
});

test('storey heights fit their bytes, so that slabs and painted storeys agree', () => {
  for (const [floors, height] of [[18, 51.1], [13, 36.8], [3, 8.13], [1, 2.2]]) {
    const b = readBuilding(world, makeBld([{ rings: SHAPES.rectangle, kind: 'apartments', floors, eave: 20 + height }]), 0, () => NaN);
    for (const h of [b.floorH, b.groundH]) assert.ok(Math.abs(h * 20 - Math.round(h * 20)) < 1e-6, `${h}`);
    assert.ok(b.floor0 >= 20 - 1e-4 && b.floor0 < 20.051, `ground floor at ${b.floor0}`);
    assert.ok(Math.abs(storeyFloor(b, floors) - b.eave) < 1e-4);
  }
});

test('doors: another wall when the front has no place, an upper storey uphill, never against a neighbour', () => {
  const bld = makeBld([{ rings: [rect(0, 0, 14, 8)], floors: 2, eave: 25.9 }]);
  const b = readBuilding(world, bld, 0, () => NaN);
  const fronts = rankFronts(b, () => ({ x: 7, z: 60 }));
  assert.equal(fronts[0], findFront(b, () => ({ x: 7, z: 60 })));
  assert.ok(fronts[0].nz > 0.9);
  const doors = (ground, taken) => wallPanels(b, { front: fronts[0], fronts, ground, taken }).filter((w) => w.door >= 0);
  assert.ok(doors(() => 20).length === 1 && doors(() => 20)[0].front);
  // The ground falls away before the front: the door is at the back.
  const back = doors((x, z) => (z > 4 ? 14 : 20));
  assert.ok(back.length === 1 && !back[0].front && back[0].edge.nz < 0.5);
  // The hill covers the ground floor all around: the door is in the storey above.
  const up = doors(() => 22.9);
  assert.ok(up.length === 1 && up[0].low === 1 && Math.abs(storeyFloor(b, 1) - up[0].doorGround) <= 0.5);
  const beside = doors(() => 20, (x, z) => z > 8);
  assert.ok(beside.length === 1 && !beside[0].front);
});

test('balconies keep clear of other buildings and of the house itself', () => {
  const place = { kind: 'apartments', style: 'balconies', roof: 'flat', floors: 5, eave: 35 };
  const reach = (list, seeds = 1) => {
    let deep = 0;
    for (let k = 0; k < seeds; k++) {
      const bld = makeBld(list(k * 40));
      const site = siteOf(bld);
      site.other = (x, z, self) => {
        for (let j = 0; j < bld.count; j++) if (j !== self && insideOuter(bld, j, x, z)) return bld.eave[j];
        return NaN;
      };
      const out = { wall: new Writer('wall'), solid: new Writer('solid'), shadow: null };
      const b = buildRecord(out, site, bld, 0, { ...BARE, balconies: true });
      const rings = b.rings.map((r) => r.map((e) => e.p));
      for (let v = 0; v < out.solid.n; v++) {
        const [x, y, z] = out.solid.data[0].slice(3 * v, 3 * v + 3);
        if (y > 34 || y < 21) continue;
        assert.ok(!insideRings(rings, x, z, 0.01), `slab in its own wall at ${x}, ${z}`);
        const eave = site.other(x, z, 0);
        assert.ok(!(eave > y + 0.3), `slab in the neighbour at ${x}, ${y}, ${z}`);
        if (!insideRings(rings, x, z) && Math.min(...rings[0].map((p) => Math.abs(p[1] - z))) > 0.8) deep++;
      }
    }
    return deep;
  };
  assert.ok(reach((x) => [{ ...place, rings: [rect(x, 0, x + 24, 12)] }], 5) > 0, 'there are balconies at all');
  reach((x) => [{ ...place, rings: [rect(x, 0, x + 24, 12)] }, { ...place, mass: 1, rings: [rect(x + 6, 12.6, x + 15, 20)] }], 8);
  reach((x) => [{ ...place, rings: [[[x, 0], [x, 30], [x + 9, 30], [x + 9, 14], [x + 11, 14], [x + 11, 30], [x + 20, 30], [x + 20, 0]]] }], 8);
});

test('a record in parts is the same as in one go', () => {
  const bld = makeBld([{ rings: CURVED.halfRing, kind: 'villa' }]);
  const make = () => ({ wall: new Writer('wall'), solid: new Writer('solid'), shadow: new Writer('shadow') });
  const [a, c] = [make(), make()];
  buildRecord(a, siteOf(bld), bld, 0, FULL);
  let parts = 0;
  for (const g = recordSteps(c, siteOf(bld), bld, 0, FULL); !g.next().done;) parts++;
  assert.ok(parts > 20, `${parts} parts`);
  for (const k of ['wall', 'solid', 'shadow']) assert.deepEqual(a[k].take(), c[k].take());
});

test('batch: pieces survive compaction in parts while others come and go', () => {
  const piece = (tag, vertices, triangles) => {
    const at = (Type, size, f) => ({ array: Type.from({ length: vertices * size }, f), itemSize: size, normalized: false });
    return {
      attributes: { position: at(Float32Array, 3, () => tag), aTint: at(Uint8Array, 4, () => tag) },
      index: Uint32Array.from({ length: triangles * 3 }, (_, k) => (k * 7) % vertices), vertices, box: [0, 0, 0, 1, 1, 1],
    };
  };
  const batch = new Batch('test', new MeshBasicMaterial(), { pieces: 4, vertices: 40 * 256, indices: 40 * 512 });
  const live = new Map();
  const intact = () => {
    for (const [id, p] of live) {
      const g = batch.mesh.getGeometryRangeAt(batch.live.get(id).geometry);
      const { attributes, index } = batch.mesh.geometry;
      assert.equal(g.count, p.index.length);
      for (let k = 0; k < p.index.length; k++) {
        const v = index.array[g.start + k];
        assert.equal(v - g.vertexStart, p.index[k]);
        assert.equal(attributes.position.array[3 * v], p.tag);
        assert.equal(attributes.aTint.array[4 * v + 3], p.tag);
      }
    }
  };
  const put = (tag, vertices, between = () => {}) => {
    const p = { ...piece(tag, vertices, Math.ceil(vertices / 2)), tag };
    const steps = batch.addSteps(p);
    for (let r = steps.next(); ; r = steps.next()) {
      if (r.done) {
        live.set(r.value, p);
        return r.value;
      }
      between();
      intact();
    }
  };
  const ids = Array.from({ length: 13 }, (_, k) => put(k + 1, 700));
  for (let k = 0; k < 13; k += 2) {
    batch.remove(ids[k]);
    live.delete(ids[k]);
  }
  batch._compact = ((whole) => function some() { return whole.call(this, -1) || whole.call(this, 1); })(batch._compact);
  let busy = 0;
  put(40, 5000, () => {                             // too large for any gap
    if (busy++) return;
    put(41, 300);
    batch.remove(ids[1]);
    live.delete(ids[1]);
  });
  intact();
  assert.ok(batch.compactions >= 1 && busy > 0);
  put(42, 20000);
  assert.ok(batch.growths >= 1);
  intact();
  assert.equal(batch.count().pieces, live.size);
  batch.dispose();
});

test('records with a real roof over every fixture building; annexes lean, canopies stand on posts', async () => {
  let seen = 0;
  for (const [ix, iz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const { bld } = await world.loadTile(ix, iz);
    const site = { ...siteOf(bld), world };
    for (let i = 0; i < bld.count; i++) {
      const out = { wall: new Writer('wall'), solid: new Writer('solid'), shadow: new Writer('shadow') };
      const b = buildRecord(out, site, bld, i, FULL);
      triangles(out.wall);
      const solid = triangles(out.solid);
      assert.ok(out.shadow.indices.length > 0);
      if (b.kind.name === 'canopy') {
        assert.equal(out.wall.n, 0);
        assert.ok(solid.some((t) => t.n[1] < 0) && Math.min(...solid.flatMap((t) => t.p.map((p) => p[1]))) < b.base + 0.3, 'underside and posts');
      } else assert.ok(out.wall.n > 0);
      if (b.is.annex) assert.ok(solid.every((t) => t.type !== SOLID.TILE || t.n[1] < Math.hypot(...t.n)));
      seen++;
    }
  }
  assert.equal(seen, 24);
});

test('colours vary by footprint within the family and are the same on every visit', () => {
  const yellow = pal[ids.palette.yellow];
  const all = new Set();
  for (let s = 0; s < 50; s++) {
    const c = wallTint(yellow, s * 7919);
    assert.deepEqual(c, wallTint(yellow, s * 7919));
    assert.ok(c[0] > c[2] && c[0] > 190, `${c} is a yellow`);
    all.add(c.join());
  }
  assert.ok(all.size > 40);
});

test('far field: area thresholds select a prefix of each tile, boxes have ten triangles', async () => {
  const chunk = await world.loadFarChunk(0, 0);
  let before = Infinity;
  for (const area of [20, 40, 80, 270]) {
    const rows = farSelection(chunk, area);
    const n = rows.reduce((s, r) => s + r[3], 0);
    let expected = 0;
    for (let i = 0; i < chunk.count; i++) if (chunk.area[i] >= area) expected++;
    assert.equal(n, expected);
    for (const [, , first, count] of rows) for (let i = first; i < first + count; i++) assert.ok(chunk.area[i] >= area);
    assert.ok(n <= before);
    before = n;
  }
  const out = { position: [], normal: [], color: [], index: [] };
  farPrism(out, boxOutline(SHAPES.L[0]), 3, 9, [1, 2, 3], [4, 5, 6]);
  assert.equal(out.index.length / 3, 10);
  const o2 = { position: [], normal: [], color: [], index: [] };
  farPrism(o2, SHAPES.T[0], 3, 9, [1, 2, 3], [4, 5, 6]);
  assert.equal(o2.index.length / 3, 3 * 8 - 2);
  for (let t = 0; t < o2.index.length; t += 3) {
    const v = o2.index.slice(t, t + 3);
    const [p, q, r] = v.map((i) => o2.position.slice(3 * i, 3 * i + 3));
    const a = q.map((c, k) => c - p[k]);
    const c = r.map((d, k) => d - p[k]);
    const n = [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
    assert.ok(n[0] * o2.normal[4 * v[0]] + n[1] * o2.normal[4 * v[0] + 1] + n[2] * o2.normal[4 * v[0] + 2] > 0, 'outward');
  }
});

test('batch: the size of a new tier comes once, and before any other growth', () => {
  const piece = (vertices) => ({
    attributes: { position: { array: new Float32Array(vertices * 3).fill(vertices), itemSize: 3, normalized: false } },
    index: Uint32Array.from({ length: vertices }, (_, k) => k), vertices, box: [0, 0, 0, 1, 1, 1],
  });
  const put = (batch, vertices) => { const s = batch.addSteps(piece(vertices)); let r = s.next(); while (!r.done) r = s.next(); return r.value; };
  const make = () => new Batch('test', new MeshBasicMaterial(), { pieces: 4, vertices: 4 * 256, indices: 4 * 512 });
  const asked = make();
  const id = put(asked, 700);
  asked.want({ vertices: 64 * 256, indices: 64 * 512 });
  assert.equal(asked.grow(), true);
  assert.equal(asked.grow(), false);
  assert.equal(asked.vertices, 64 * 256);
  const { vertexStart } = asked.mesh.getGeometryRangeAt(asked.live.get(id).geometry);
  assert.equal(asked.mesh.geometry.attributes.position.array[3 * vertexStart], 700, 'what is in the buffers stays');
  const full = make();
  put(full, 700);
  full.want({ vertices: 64 * 256, indices: 64 * 512 });
  for (let k = 0; k < 20; k++) put(full, 700);     // before anyone called grow()
  assert.deepEqual([full.vertices, full.growths], [64 * 256, 0]);
  full.want({ vertices: 256, indices: 512 });      // back to a smaller tier: nothing shrinks
  assert.equal(full.grow(), false);
  assert.equal(full.vertices, 64 * 256);
});

test('the near level built from what the far level has left is the one built from nothing', async () => {
  const tile = await world.loadTile(...[...world.tileSet][0].split('_').map(Number));
  const site = { world, palettes: pal, eaveAt: () => NaN, street: () => null };
  const mid = { ...BARE, overhang: true, chimneys: 1 };
  const writers = () => ({ wall: new Writer('wall'), solid: new Writer('solid'), shadow: new Writer('shadow') });
  const run = (steps) => { while (!steps.next().done); };
  const memo = new Map();
  const [far, near, alone] = [writers(), writers(), writers()];
  const n = Math.min(40, tile.bld.count);
  for (let i = 0; i < n; i++) run(recordSteps(far, { ...site, memo, keep: true }, tile.bld, i, mid));
  assert.equal(memo.size > 0, true);
  for (let i = 0; i < n; i++) {
    run(recordSteps(near, { ...site, memo }, tile.bld, i, FULL));
    run(recordSteps(alone, site, tile.bld, i, FULL));
  }
  assert.equal(memo.size, 0, 'what has been taken is gone');
  for (const name of Object.keys(near)) assert.deepEqual(near[name].take(), alone[name].take(), name);
});
