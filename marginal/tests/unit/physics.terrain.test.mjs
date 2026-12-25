import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHeightField } from '../../src/world/data/heightfield.js';
import { H, numbers, rig } from '../lib/physics-rig.mjs';

// The real world when it has been built; MARGINAL_WORLD points the test at another data root.
const REAL = process.env.MARGINAL_WORLD || fileURLToPath(new URL('../../data/', import.meta.url));

/**
 * Largest |ray − heightAt| over random points, and the number of rays that hit nothing.
 * `excess` is the largest error beyond 1 mm + 0.5 mm · (slope along x + slope along z): f32
 * coordinates are 0.5 mm apart at the edge of the real world, which a cliff turns into height.
 */
function compare(r, n, area = r.world.bounds) {
  const { world, physics } = r;
  const rnd = numbers(7);
  let worst = 0;
  let missed = 0;
  let excess = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = rnd(area.xMin, area.xMax);
    const z = rnd(area.zMin, area.zMax);
    const hit = physics.raycast({ x, y: 600, z }, { x: 0, y: -1, z: 0 }, 800, physics.GROUPS.TERRAIN);
    if (!hit) { missed++; continue; }
    const error = Math.abs(hit.point.y - world.heightAt(hit.point.x, hit.point.z));
    const [nx, ny, nz] = world.normalAt(hit.point.x, hit.point.z);
    worst = Math.max(worst, error);
    excess = Math.max(excess, error - 0.001 - (0.0005 * (Math.abs(nx) + Math.abs(nz))) / ny);
  }
  return { worst, missed, excess };
}

test('rays on the whole-world heightfield give world.heightAt to less than 1 mm', async () => {
  const r = await rig();
  const { worst, missed } = compare(r, 20000);
  assert.equal(missed, 0);
  assert.ok(worst < 0.001, `worst ${worst}`);
  r.done();
});

/** A world of the real size, 2501 × 1901 nodes, on made-up hills up to 200 m with steep sides. */
function bigWorld() {
  const [w, h, step] = [2501, 1901, 5];
  const grid = { xMin: -6500, zMin: -7000, step, w, h, scale: 0.02, offset: -100 };
  const v = new Uint16Array(w * h);
  for (let j = 0, p = 0; j < h; j++) {
    for (let i = 0; i < w; i++, p++) {
      const y = 100 + 60 * Math.sin(i / 23) * Math.cos(j / 31) + 30 * Math.sin(i / 9 + j / 11) + 4 * Math.sin(i * 1.7) * Math.sin(j * 2.3);
      v[p] = Math.round((y + 100) / 0.02);
    }
  }
  return {
    ...createHeightField(grid, v, new Uint8Array(w * h)), heightGrid: v, gridW: w, gridH: h, gridStep: step, tileSize: 500, tilesX: 25, tilesZ: 19,
    bounds: { xMin: -6500, zMin: -7000, xMax: 6000, zMax: 2500 }, manifest: { grid: { scale: 0.02, offset: -100 } },
  };
}

/** Did a ray without a hit end below the ground? On a cliff it may well end above it. */
function slipped(world, o, dir, dist) {
  const t = dist / Math.hypot(dir.x, dir.y, dir.z);
  return o.y + dir.y * t < world.heightAt(o.x + dir.x * t, o.z + dir.z * t);
}

/** Rays like those of a wheel, 1 m above the ground: how many of them slip through? */
function wheelMisses(r, n, start) {
  const { world, physics } = r;
  const rnd = numbers(5);
  let missed = 0;
  for (let i = 0; i < n; i++) {
    const [x, z] = start(rnd);
    const o = { x, y: world.heightAt(x, z) + 1, z };
    const d = { x: rnd(-0.3, 0.3), y: -1, z: rnd(-0.3, 0.3) };
    if (!physics.raycast(o, d, 40, physics.GROUPS.mask.wheel) && slipped(world, o, d, 40)) missed++;
  }
  return missed;
}

for (const [name, open] of [
  ['the fixture', () => rig()],
  ['a world of the real size', () => rig({ given: bigWorld() })],
  ...(existsSync(REAL + '/manifest.json') ? [['the built world', () => rig({ root: REAL })]] : []),
]) {
  test(`no ray slips through the terrain: ${name}`, async () => {
    const r = await open();
    const { world, physics } = r;
    const { xMin, zMin, xMax, zMax } = world.bounds;
    const s = world.gridStep;
    const inside = (rnd) => [rnd(xMin + 20, xMax - 20), rnd(zMin + 20, zMax - 20)];
    const snap = (v, min) => min + Math.round((v - min) / s) * s;
    const nearly = (rnd) => rnd(-0.0025, 0.0025);
    assert.equal(wheelMisses(r, 200000, inside), 0, 'anywhere');
    assert.equal(wheelMisses(r, 50000, (rnd) => { const [x, z] = inside(rnd); return [snap(x, xMin) + nearly(rnd), z]; }), 0, 'on lines of x');
    assert.equal(wheelMisses(r, 50000, (rnd) => { const [x, z] = inside(rnd); return [x, snap(z, zMin) + nearly(rnd)]; }), 0, 'on lines of z');
    assert.equal(wheelMisses(r, 50000, (rnd) => { const [x, z] = inside(rnd); return [snap(x, xMin), snap(z, zMin)]; }), 0, 'on nodes');
    // Tilted along the line they start on, and vertical ones at the border of the world.
    const rnd = numbers(9);
    for (let i = 0; i < 20000; i++) {
      const [x0, z0] = inside(rnd);
      const [x, z] = [snap(x0, xMin), snap(z0, zMin)];
      const d = i % 2 ? { x: rnd(-0.6, 0.6), y: -1, z: 0 } : { x: 0, y: -1, z: rnd(-0.6, 0.6) };
      const o = { x, y: world.heightAt(x, z) + 1, z };
      assert.ok(physics.raycast(o, d, 40, physics.GROUPS.mask.wheel) || !slipped(world, o, d, 40), `${x}, ${z}`);
      const e = rnd(0, 0.0015);
      const [bx, bz] = [[xMin + e, z0], [xMax - e, z0], [x0, zMin + e], [x0, zMax - e]][i % 4];
      assert.ok(physics.raycast({ x: bx, y: world.heightAt(bx, bz) + 1, z: bz }, { x: 0, y: -1, z: 0 }, 40, physics.GROUPS.TERRAIN), `border ${bx}, ${bz}`);
    }
    const { missed, excess } = compare(r, 100000);
    assert.equal(missed, 0);
    assert.ok(excess < 0, `${excess} m more than the precision of f32 explains`);
    r.done();
  });
}

test('a query that leaves the terrain out does not find it', async () => {
  const r = await rig();
  const { physics, world } = r;
  const o = { x: 3, y: world.heightAt(3, -300) + 1, z: -300 };
  const down = { x: 0, y: -1, z: 0 };
  const ground = physics.raycast(o, down, 5);
  assert.equal(ground.tag.source, 'terrain');
  assert.equal(physics.raycast(o, down, 5, physics.GROUPS.STATIC), null);
  assert.equal(physics.raycast(o, down, 5, undefined, { filter: (c) => c.handle !== ground.collider.handle }), null);
  assert.equal(physics.raycast(o, down, 5, undefined, { excludeCollider: ground.collider }), null);
  r.done();
});

test('the cells are split along the diagonal from (i, j+1) to (i+1, j)', async () => {
  const r = await rig();
  const { world, physics } = r;
  const { heightGrid: g, gridW, gridStep: s, bounds } = world;
  // The most twisted cells tell the two diagonals apart.
  const cells = [];
  for (let j = 0; j < world.gridH - 1; j++) {
    for (let i = 0; i < gridW - 1; i++) {
      const p = i + j * gridW;
      cells.push({ i, j, twist: Math.abs(g[p] + g[p + gridW + 1] - g[p + 1] - g[p + gridW]) * world.manifest.grid.scale });
    }
  }
  cells.sort((a, b) => b.twist - a.twist);
  assert.ok(cells[19].twist > 0.5);
  const h = (i, j) => g[i + j * gridW] * world.manifest.grid.scale + world.manifest.grid.offset;
  for (const { i, j, twist } of cells.slice(0, 20)) {
    const x = bounds.xMin + (i + 0.5) * s;
    const z = bounds.zMin + (j + 0.5) * s;
    const hit = physics.raycast({ x, y: 60, z }, { x: 0, y: -1, z: 0 }, 400, physics.GROUPS.TERRAIN);
    const right = (h(i, j + 1) + h(i + 1, j)) / 2;
    const wrong = (h(i, j) + h(i + 1, j + 1)) / 2;
    assert.ok(Math.abs(Math.abs(right - wrong) - twist / 2) < 1e-6);
    // The ray leans 0.16 mm per metre, so allow for a cliff's slope over 1 cm.
    assert.ok(Math.abs(hit.point.y - right) < 0.05 && Math.abs(hit.point.y - wrong) > 0.2, `cell ${i},${j}`);
  }
  r.done();
});

test('exactly vertical rays hit at every grid node', async () => {
  const r = await rig();
  const { world, physics } = r;
  for (let j = 1; j < world.gridH - 1; j++) {
    for (let i = 1; i < world.gridW - 1; i++) {
      const x = world.bounds.xMin + i * world.gridStep;
      const z = world.bounds.zMin + j * world.gridStep;
      const y = world.heightAt(x, z);
      const hit = physics.raycast({ x, y: y + 10, z }, { x: 0, y: -1, z: 0 }, 20, physics.GROUPS.TERRAIN);
      assert.ok(hit && Math.abs(hit.distance - 10) < 0.02, `node ${i},${j}`);
    }
  }
  r.done();
});

test('fallback: one heightfield per active tile, removed with it', async () => {
  const r = await rig({ settings: { 'physics.terrain': 'tiles' } });
  await r.go(0, -100);
  assert.equal(r.physics.stats().terrain.mode, 'tiles');
  assert.equal(r.physics.stats().terrain.colliders, 4);
  const { worst, missed } = compare(r, 5000);
  assert.equal(missed, 0);
  assert.ok(worst < 0.001, `worst ${worst}`);
  await r.go(5000, 5000);
  assert.equal(r.physics.stats().terrain.colliders, 0);
  assert.equal(r.physics.groundAt(-160, 160), r.world.heightAt(-160, 160));
  r.done();
});

for (const mode of ['world', 'tiles']) {
  test(`a box sliding at 25 m/s stays down (${mode})`, async () => {
    const r = await rig({ settings: { 'physics.terrain': mode } });
    const { world } = r;
    if (mode === 'tiles') await r.go(0, -100);
    // Terrain only: over the plain, the hill's foot and, at x = 100, a tile border.
    const lanes = [[-380, -340, 1, 0], [-100, -590, 0, 1], [-330, -590, 0.25, 1], [-50, -320, 1, 0.1], [-390, 100, 1, -0.3]];
    const filter = r.physics.GROUPS.TERRAIN;
    for (const [x0, z0, dx, dz] of lanes) {
      const l = Math.hypot(dx, dz);
      const v = { x: (25 * dx) / l, z: (25 * dz) / l };
      const b = r.box(x0, world.heightAt(x0, z0) + 0.35, z0, { hx: 0.9, hy: 0.3, hz: 2, mass: 1200, friction: 0, heading: Math.atan2(v.x, -v.z) });
      b.collider(0).setCollisionGroups(((0x20 << 16) | filter) >>> 0);
      let lift = 0;
      let kick = 0;
      let prev = null;
      r.tick(480, () => {}, (i) => {
        const p = b.translation();
        const u = b.linvel();
        b.setLinvel({ x: v.x, y: u.y, z: v.z }, true);
        if (i < 30) return;                                 // settling into the slope
        lift = Math.max(lift, p.y - 0.3 - Math.max(...[[0, 0], [0, 2], [0, -2]].map(([, a]) => world.heightAt(p.x + (v.x / 25) * a, p.z + (v.z / 25) * a))));
        if (prev !== null) kick = Math.max(kick, u.y - prev);
        prev = u.y;
      });
      assert.ok(lift < 0.1, `lane ${x0},${z0}: lifted ${lift.toFixed(3)} m, kick ${kick}`);
      assert.ok(kick < 1, `lane ${x0},${z0}: thrown up ${kick.toFixed(2)} m/s in one tick`);
      r.physics.removeBody(b);
      r.tick(1);
    }
    r.done();
  });
}

test('gravity and the fixed step are those of R2', async () => {
  const r = await rig();
  const b = r.box(0, 200, 0);
  r.tick(60);
  assert.equal(r.physics.world.timestep.toFixed(6), H.toFixed(6));
  assert.ok(Math.abs(b.linvel().y + 9.81) < 0.001);
  r.done();
});

test('the ray of a wheel finds what an ordinary ray finds: terrain, kerbs, decks, another vehicle', async () => {
  const r = await rig({ at: [0, 160] }); await r.go(0, 160);
  const { physics, world } = r; const random = numbers(11);
  const box = r.box(4, world.heightAt(4, 150) + 0.4, 150, { kind: 'vehicle', hx: 1, hy: 0.4, hz: 2 }); r.tick(20);
  const fresh = () => ({ collider: null, tag: null, distance: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 } });
  const a = fresh(); const b = fresh(); const kinds = new Set(); let missed = 0;
  for (let i = 0; i < 4000; i++) {
    const x = i % 10 ? random(-70, 70) : random(3, 5); const z = i % 10 ? random(120, 200) : random(148, 152);
    const o = { x, y: world.heightAt(x, z) + random(0.2, 1.4), z }; const l = [random(-0.3, 0.3), -1, random(-0.3, 0.3)]; const n = Math.hypot(...l); const d = { x: l[0] / n, y: l[1] / n, z: l[2] / n };
    const p = physics.raycast(o, d, 1.1, physics.GROUPS.mask.wheel, { out: a }); const q = physics.wheelRay(o, d, 1.1, { out: b });
    if (Boolean(p) !== Boolean(q)) { missed++; continue; }                       // within a hair of the reach
    if (!p) continue;
    kinds.add(q.tag.source ?? q.tag.kind);
    if (Math.abs(p.distance - q.distance) > 0.012) assert.fail(`${JSON.stringify([o, d])}: ${p.distance} ${p.tag.source}, ${q.distance} ${q.tag.source}`);
    if (p.tag === q.tag) assert.ok(q.normal.x * p.normal.x + q.normal.y * p.normal.y + q.normal.z * p.normal.z > 0.99 || Math.abs(p.distance - q.distance) < 0.012);
  }
  assert.ok(missed < 12, `${missed}`); assert.ok(kinds.has('terrain') && kinds.has('kerb') && kinds.has('vehicle'), [...kinds].join());
  const e = physics.wheelRay({ x: 4, y: box.translation().y + 1, z: 150 }, { x: 0, y: -1, z: 0 }, 2, { out: a, exclude: box }); assert.equal(e.tag.source, 'terrain');
  r.done();
});
