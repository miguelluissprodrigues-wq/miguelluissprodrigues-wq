/** Kerb, deck and mark builders: index validity, facing, heights. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFromDisk } from '../lib/node-world.mjs';
import { buildKerbMesh, buildDeckMesh, buildMarkOutline, standingRaise } from '../../src/world/data/index.js';

const world = await loadFromDisk();
const { classes } = world;
const tiles = [];
for (const [ix, iz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) tiles.push(await world.loadTile(ix, iz));
const RAISE = world.manifest.constants.kerbHeight;
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

/** Generic checks; returns the triangles of a group as { a, b, c, n, area }. */
function triangles(mesh, group) {
  const { positions: p, normals, uvs, indices } = mesh;
  const count = p.length / 3;
  assert.deepEqual([normals.length, uvs.length], [p.length, 2 * count]);
  assert.ok([p, normals, uvs].every((a) => a.every(Number.isFinite)), 'finite');
  assert.ok(indices.every((i) => i < count), 'indices in range');
  assert.equal(indices.length % 3, 0);
  assert.equal(Object.values(mesh.groups).reduce((s, g) => s + g.count, 0), indices.length, 'groups cover all indices');
  const g = mesh.groups[group];
  const out = [];
  for (let i = g.start; i < g.start + g.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => Array.from(p.slice(3 * indices[i + k], 3 * indices[i + k] + 3)));
    const u = b.map((v, k) => v - a[k]);
    const v = c.map((q, k) => q - a[k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    assert.ok(l > 0, 'no degenerate triangle');
    const stored = Array.from(normals.slice(3 * indices[i], 3 * indices[i] + 3));
    const facing = n.reduce((s, q, k) => s + (q / l) * stored[k], 0);
    assert.ok(facing > 0.8, `winding agrees with the normal (${facing})`);
    out.push({ a, b, c, n: n.map((q) => q / l), area: l / 2 });
  }
  return out;
}

/** Along and across the nearest marked crossing: metres from its middle line and from the edge of the carriageway. */
function crossingAt(x, z) {
  const { crossings, edges } = world.roads;
  let best = { along: Infinity, across: Infinity };
  for (let i = 0; i < crossings.edge.length; i++) {
    if (!(crossings.flags[i] & 1)) continue;
    const [cx, cz, h] = world.roads.pointAlong(crossings.edge[i], crossings.s[i]);
    const along = Math.abs((x - cx) * Math.sin(h) - (z - cz) * Math.cos(h));
    const across = Math.abs((x - cx) * Math.cos(h) + (z - cz) * Math.sin(h)) - edges.width[crossings.edge[i]] / 2;
    if (across < 3 && along < best.along) best = { along, across };
  }
  return best;
}

test('kerbs are lowered to 2.5 cm across a zebra, with a slope of 0.6 m at either side, and nowhere else', () => {
  let low = 0; let slopes = 0;
  for (const t of tiles) {
    for (let q = 0; q < 4; q++) {
      const { positions: p, uvs, indices, groups: { top } } = buildKerbMesh(t, q, world);
      for (const i of new Set(indices.slice(top.start, top.start + top.count))) {
        const h = p[3 * i + 1] - world.heightAt(p[3 * i], p[3 * i + 2]);
        const { along } = crossingAt(p[3 * i], p[3 * i + 2]);
        const want = uvs[2 * i + 1] > 0 || along >= 2.6 ? RAISE : along <= 2 ? 0.025 : 0.025 + ((along - 2) / 0.6) * (RAISE - 0.025);
        near(h, want, 0.002, `at ${p[3 * i]}, ${p[3 * i + 2]}`);
        if (want === 0.025) low++;
        else if (uvs[2 * i + 1] === 0 && Math.abs(along - 2.6) < 0.01) slopes++;
      }
    }
  }
  assert.ok(low >= 4 && slopes >= 4, `${low} low, ${slopes} ends of slopes`);
  // What stands there reaches down into the slope.
  near(standingRaise(world, 0, 155.5), 0.025, 1e-6);
  near(standingRaise(world, 6, 155.5), RAISE, 1e-6);
});

test('kerb mesh: the raised top faces up, 12 cm above the terrain away from crossings', () => {
  let area = 0;
  for (const t of tiles) {
    for (let q = 0; q < 4; q++) {
      const mesh = buildKerbMesh(t, q, world);
      for (const { a, b, c, n, area: s } of triangles(mesh, 'top')) {
        assert.ok(n[1] > 0.9, 'upward');
        area += s;
        if ([a, b, c].some((p) => crossingAt(p[0], p[2]).along < 2.6)) continue;
        for (const [u, v] of [[0, 0], [1, 0], [0, 1], [0.5, 0], [0, 0.5], [0.5, 0.5], [0.33, 0.33]]) {
          const p = a.map((x, k) => x + (b[k] - x) * u + (c[k] - x) * v);
          near(p[1] - RAISE, world.heightAt(p[0], p[2]), 0.05, `at ${p[0]}, ${p[2]}`);
        }
      }
      for (let i = 0; i < mesh.groups.top.count; i += 3) {
        const u = [0, 1, 2].map((k) => mesh.uvs[2 * mesh.indices[i + k]]);       // metres along the kerb
        assert.ok(Math.max(...u) - Math.min(...u) <= 4.001, 'cross-sections at most 4 m apart');
      }
    }
  }
  // Straight lines: length × width; the island in the car park is covered completely (12 × 4 m).
  const want = 156 * 2 + 156 * 1.5 + 214 * 2 + 144 * 2 + 370 * 1.2 + 38 * 2 + 48;
  near(area, want, 2, 'area');
});

test('kerb face: on the polyline, facing the carriageway', () => {
  for (const t of tiles) {
    for (let q = 0; q < 4; q++) {
      const mesh = buildKerbMesh(t, q, world);
      for (const { a, b, c, n } of triangles(mesh, 'face')) {
        near(n[1], 0, 1e-6, 'vertical');
        const m = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3);
        for (const p of [a, b, c]) {
          const h = p[1] - world.heightAt(p[0], p[2]);
          assert.ok(h > -0.05 && h < RAISE + 1e-3);
        }
        // Half a metre out of the face there is no pavement, half a metre behind it there is.
        const { pavement } = world.ids.surface;
        assert.equal(world.surfaceAt(m[0] - n[0] * 0.6, m[2] - n[2] * 0.6), pavement);
        assert.notEqual(world.surfaceAt(m[0] + n[0] * 0.6, m[2] + n[2] * 0.6), pavement);
      }
      triangles(mesh, 'back');
    }
  }
});

test('a quadrant without kerbs gives an empty mesh', () => {
  const m = buildKerbMesh(tiles[3], 0, world);
  assert.deepEqual([m.positions.length, m.indices.length, m.groups.top.count], [0, 0, 0]);
});

const decks = tiles.flatMap((t) => Array.from({ length: t.decks.count }, (_, i) => ({ t, i, kind: classes.deckKind[t.decks.kind[i]].name })));
const deck = (kind, n = 0) => { const d = decks.filter((r) => r.kind === kind)[n]; return { ...d, mesh: buildDeckMesh(d.t, d.i, world) }; };

test('deck tops lie on the stored profile and face up', () => {
  for (const { t, i } of decks) {
    const mesh = buildDeckMesh(t, i, world);
    const d = t.decks;
    const v = d.vertStart[i];
    let area = 0;
    for (const { a, b, c, n, area: s } of triangles(mesh, 'top')) {
      assert.ok(n[1] > 0.95);
      area += s;
      for (const p of [a, b, c]) near(p[1], d.y[v], 0.05);
    }
    const len = Math.hypot(d.xz[2 * v + 2] - d.xz[2 * v], d.xz[2 * v + 3] - d.xz[2 * v + 1]);
    near(area, len * d.width[i], 0.01, 'area');
    for (const g of ['slab', 'ends', 'parapet']) triangles(mesh, g);
  }
});

test('road deck: overlaps the bank by 5 m, abutments reach the ground, parapets stand on the edges', () => {
  const { mesh } = deck('road');
  for (const x of [280, 282.5, 285, 315, 320]) near(world.heightAt(x, -250), 19.5, 0.05, 'terrain meets the deck');
  const ends = triangles(mesh, 'ends');
  const walls = ends.filter(({ n, a, b, c }) => Math.abs(n[0]) > 0.99 && Math.min(a[1], b[1], c[1]) < 13);
  assert.ok(walls.some((w) => w.n[0] > 0) && walls.some((w) => w.n[0] < 0), 'a wall faces the lower street from either side');
  for (const w of walls) {
    const x = w.a[0];
    assert.ok(x >= 285 && x <= 315 && Math.abs(x - 300) > 6, `clear of the lower street (${x})`);
    assert.ok(Math.min(w.a[1], w.b[1], w.c[1]) < world.heightAt(x, -250), 'below the ground');
  }
  const rails = triangles(mesh, 'parapet');
  const top = Math.max(...rails.flatMap(({ a, b, c }) => [a[1], b[1], c[1]]));
  near(top, 19.5 + 0.9, 1e-3);
  for (const { a } of rails) assert.ok(Math.abs(a[2] + 250) >= 4.3 - 1e-3 && Math.abs(a[2] + 250) <= 4.5 + 1e-3);
  // The slab is 0.9 m thick and leaves the street below open.
  const low = Math.min(...triangles(mesh, 'slab').flatMap(({ a, b, c }) => [a[1], b[1], c[1]]));
  near(low, 18.6, 1e-3);
});

/** The fixture's road deck cut at the given x (or turned round), as records of one tile, or of two. */
function cutDeck(cuts, { reversed = false, apart = false } = {}) {
  const xs = [280, ...cuts, 320];
  const { abutment, cut } = world.ids.deckEnd;
  const pieces = xs.slice(1).map((x1, k) => {
    const p = { x: [xs[k], x1], ends: [k ? cut : abutment, k < cuts.length ? cut : abutment] };
    return reversed ? { x: p.x.reverse(), ends: p.ends.reverse() } : p;
  });
  const tile = (list) => ({
    decks: {
      count: list.length, kind: list.map(() => world.ids.deckKind.road), width: list.map(() => 9), edge: list.map(() => 12),
      endA: list.map((p) => p.ends[0]), endB: list.map((p) => p.ends[1]), vertStart: [...list, 0].map((_, k) => 2 * k),
      xz: Float32Array.from(list.flatMap((p) => [p.x[0], -250, p.x[1], -250])), y: Float32Array.from(list.flatMap(() => [19.5, 19.5])),
    },
  });
  const built = apart ? pieces.map((p) => buildDeckMesh(tile([p]), 0, world)) : pieces.map((_, i) => buildDeckMesh(tile(pieces), i, world));
  return built.map((m) => triangles(m, 'ends').filter(({ n, a, b, c }) => Math.abs(n[0]) > 0.99 && Math.min(a[1], b[1], c[1]) < 18)
    .map(({ n, a, b, c }) => ({ x: a[0], n: Math.sign(n[0]), low: Math.min(a[1], b[1], c[1]), high: Math.max(a[1], b[1], c[1]) })));
}

test('an abutment wall stands at the foot of the bank wherever the deck is cut', () => {
  const [whole] = cutDeck([]);
  const wall = (list, n) => list.flat().filter((w) => w.n === n);
  assert.deepEqual([...new Set(whole.map((w) => `${w.x} ${w.n}`))].sort(), ['290 1', '310 -1']);
  for (const more of [{}, { reversed: true }, { apart: true }]) {
    // 3 m: inside the abutment metres; 6 to 12 m: the bank is not at its foot yet; a second cut follows.
    for (const cuts of [[283], [286], [288], [292], [314], [308], [286, 291], [286, 314]]) {
      const got = cutDeck(cuts, more);
      const where = JSON.stringify({ cuts, ...more });
      for (const n of [1, -1]) assert.deepEqual(wall(got, n), wall([whole], n), where);
      assert.equal(got.filter((l) => l.length).length, 2, where + ': built once, with the abutment');
    }
  }
});

test('footbridge: nothing at the cut, stairs down to the terrain at the other end', () => {
  for (const n of [0, 1]) {
    const { mesh } = deck('foot', n);
    const ends = triangles(mesh, 'ends');
    const zs = ends.flatMap(({ a, b, c }) => [a[2], b[2], c[2]]);
    assert.ok(n === 0 ? Math.max(...zs) <= 140.001 : Math.min(...zs) >= 179.999, 'end geometry only at the stairs');
    const treads = ends.filter((t) => t.n[1] > 0.99);
    const lowest = treads.reduce((m, t) => (t.a[1] < m.a[1] ? t : m));
    const h = lowest.a[1] - world.heightAt(lowest.a[0], lowest.a[2]);
    assert.ok(h > -0.1 && h < 0.35, `last step ${h} m above the ground`);
    const steps = [...new Set(treads.map((t) => Math.round(t.a[1] * 1000)))].sort((a, b) => a - b);
    steps.slice(1).forEach((y, i) => near(y - steps[i], 170, 2, 'riser'));
  }
});

test('pier: no parapet, a cap at the open end', () => {
  const { mesh } = deck('pier');
  assert.equal(mesh.groups.parapet.count, 0);
  assert.ok(triangles(mesh, 'ends').some(({ a, n }) => Math.abs(a[2] - 320) < 1e-3 && n[2] > 0.99));
});

test('deck with a bend and slope (tile example of the format)', async () => {
  const { TILE, REAL_WORLD } = await import('../lib/example-world.mjs');
  const { decodeTile } = await import('../../src/world/data/index.js');
  const w = { ...REAL_WORLD, gridStep: 5 };
  const mesh = buildDeckMesh(decodeTile(TILE, 12, 13, w), 0, w);
  for (const g of Object.keys(mesh.groups)) triangles(mesh, g);
  assert.ok(triangles(mesh, 'top').every((t) => t.n[1] > 0.99));
});

const marks = tiles.flatMap((t) => Array.from({ length: t.marks.count }, (_, i) => ({ t, i, type: classes.markType[t.marks.type[i]] })));

test('mark outlines lie on the road surface, within the step, inside their region', () => {
  for (const { t, i, type } of marks) {
    const pts = buildMarkOutline(t, i, world, 2);
    const m = t.marks;
    const e = m.edge[i];
    const n = pts.length / 3;
    assert.equal(pts.length % 3, 0);
    assert.ok(n >= 2);
    const closed = type.shape !== 'line';
    let area = 0;
    for (let k = 0; k < n; k++) {
      const [x, y, z] = pts.slice(3 * k, 3 * k + 3);
      const hit = world.roads.nearestEdge(x, z, { classMask: 1 << world.roads.edges.cls[e], maxDist: 10 });
      const want = world.roads.edges.yStart[e] >= 0 ? 19.5 : world.heightAt(x, z);
      near(y, want, 0.001, type.name);
      if (hit && hit.edge === e) {
        const slack = type.shape === 'symbol' ? type.width / 2 : 0;
        const side = type.shape === 'symbol' ? 1 : 0;
        assert.ok(hit.s >= m.s0[i] - slack - 0.02 && hit.s <= m.s1[i] + slack + 0.02, 's in range');
        assert.ok(hit.offset >= Math.min(m.o0[i], m.o1[i]) - side - 0.02 && hit.offset <= Math.max(m.o0[i], m.o1[i]) + side + 0.02, 'offset in range');
      }
      const w = (k + 1) % n;
      if (w || closed) {
        assert.ok(Math.hypot(pts[3 * w] - x, pts[3 * w + 2] - z) <= 2.001, 'step');
        area += (x * pts[3 * w + 2] - pts[3 * w] * z) / 2;
      }
    }
    if (type.shape === 'band') near(-area, (m.s1[i] - m.s0[i]) * (m.o1[i] - m.o0[i]), 0.05, 'band area, counter-clockwise');
    if (type.shape === 'symbol') assert.ok(-area > 0.5 && -area < 5, 'symbol area ' + area);
  }
});

test('arrows point in the travel direction and to their own side', () => {
  const pick = (name) => marks.find((m) => m.type.name === name);
  const centred = ({ t, i }) => {
    const p = buildMarkOutline(t, i, world);
    const e = t.marks.edge[i];
    const c = world.roads.pointAlong(e, t.marks.s0[i], [0, 0, 0], t.marks.o0[i]);
    const h = c[2] + (t.marks.dir[i] ? Math.PI : 0);
    const out = [];
    for (let k = 0; k < p.length; k += 3) {
      const [dx, dz] = [p[k] - c[0], p[k + 2] - c[1]];
      out.push({ ahead: dx * Math.sin(h) - dz * Math.cos(h), right: dx * Math.cos(h) + dz * Math.sin(h) });
    }
    return out;
  };
  const width = (pts, at) => { const r = pts.filter((q) => Math.abs(q.ahead - at) < 0.3).map((q) => q.right); return Math.max(...r) - Math.min(...r); };
  const straight = centred(pick('arrowStraight'));
  near(Math.max(...straight.map((q) => q.ahead)), 2.5, 0.01);
  near(Math.min(...straight.map((q) => q.ahead)), -2.5, 0.01);
  assert.ok(width(straight, 2.5) < width(straight, 0.9), 'the tip is ahead');
  for (const [name, sign] of [['arrowLeft', -1], ['arrowRight', 1], ['arrowStraightLeft', -1], ['arrowStraightRight', 1]]) {
    const r = centred(pick(name)).map((q) => q.right * sign);
    assert.ok(Math.max(...r) > 0.9 && Math.min(...r) > -0.35, name);
  }
});

test('a line mark on a bridge follows the deck', () => {
  const m = marks.find(({ t, i }) => t.marks.edge[i] === 12);
  const pts = buildMarkOutline(m.t, m.i, world, 4);
  for (let k = 1; k < pts.length; k += 3) near(pts[k], 19.5, 1e-4);
});
