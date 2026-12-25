import { TIER_KNOBS } from '../../src/core/config.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rig } from '../lib/physics-rig.mjs';
import { BARRIERS } from '../../tools/fixture/content.mjs';
import RAPIER from '@dimforge/rapier3d-compat';
import { columnsOf } from '../../src/world/data/deckcolumns.js';
import { mastsOf } from '../../src/world/data/masts.js';
import { REACH } from '../../src/physics/statics.js';
import { rectDistance } from '../../src/world/stream.js';
import { barrierMesh, buildingGroups, buildingPrisms, splitMesh, MAX_TRIANGLES } from '../../src/physics/shapes.js';

const DOWN = { x: 0, y: -1, z: 0 };

test('building prisms: closed walls facing outwards, cap at the eave, holes left open', async () => {
  const r = await rig();
  const { world } = r;
  const data = await world.loadTile(0, 0);
  for (let q = 0; q < 4; q++) {
    for (const ids of buildingGroups(data, q, world)) {
      for (const id of ids) {
        const { positions: p, indices } = buildingPrisms(data, [id]);
        let area = 0;
        let volume = 0;
        const party = data.bld.party.subarray(data.bld.vertStart[data.bld.ringStart[id]], data.bld.vertStart[data.bld.ringStart[id + 1]]).includes(1);
        const at = (k) => [p[3 * indices[k]], p[3 * indices[k] + 1], p[3 * indices[k] + 2]];
        for (let k = 0; k < indices.length; k += 3) {
          const [a, b, c] = [at(k), at(k + 1), at(k + 2)];
          const u = b.map((v, i) => v - a[i]);
          const v = c.map((w, i) => w - a[i]);
          const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
          if (Math.abs(n[1]) > 1e-3) {
            assert.ok(n[1] > 0 && Math.abs(a[1] - data.bld.eave[id]) < 1e-4);
            area += n[1] / 2;
          }
          // Divergence theorem about the bottom plane, whose missing floor contributes 0.
          const lo = data.bld.base[id] - 1;
          if (party) continue;
          volume += (n[0] * (a[0] - p[0]) + n[1] * (a[1] - lo) + n[2] * (a[2] - p[2])) / 6;
        }
        let ringArea = 0;
        const b = data.bld;
        for (let g = b.ringStart[id]; g < b.ringStart[id + 1]; g++) {
          for (let k = b.vertStart[g], n = b.vertStart[g + 1], j = n - 1; k < n; j = k++) {
            ringArea -= (b.xz[2 * j] * b.xz[2 * k + 1] - b.xz[2 * k] * b.xz[2 * j + 1]) / 2;
          }
        }
        assert.ok(Math.abs(area - ringArea) < 0.05, `cap ${area} of ${ringArea}`);
        assert.ok(party || Math.abs(volume / (ringArea * (data.bld.eave[id] - data.bld.base[id] + 1)) - 1) < 0.01, 'outward winding');
      }
    }
  }
  r.done();
});

/**
 * A 20 × 20 m block with a 6 × 6 m courtyard, eave 10 m, whose west edge is a party wall;
 * with `annex` the lower house behind that wall, eave 4 m, is in the same tile.
 */
function courtyard(annex) {
  const rings = [[0, 0, 0, 20, 20, 20, 20, 0], [7, 7, 13, 7, 13, 13, 7, 13], ...(annex ? [[-10, 0, -10, 20, 0, 20, 0, 0]] : [])];
  const party = new Uint8Array(4 * rings.length);
  party[0] = 1;
  if (annex) party[10] = 1;
  return { bld: {
    ringStart: annex ? [0, 2, 3] : [0, 2], vertStart: rings.concat([0]).map((_, i) => 4 * i), xz: rings.flat(), party,
    base: [0, 0], eave: [10, 4], mass: annex ? [7, 7] : [7],
  } };
}

test('a building with a courtyard and a party wall has a flat, complete cap', () => {
  for (const annex of [true, false]) {
    const { positions: p, indices } = buildingPrisms(courtyard(annex), [0]);
    let cap = 0;
    const west = [];
    for (let k = 0; k < indices.length; k += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => p.subarray(3 * indices[k + j], 3 * indices[k + j] + 3));
      const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      if (Math.abs(up) > 1e-6) {
        assert.ok(up > 0 && a[1] === 10 && b[1] === 10 && c[1] === 10, 'cap triangle at the eave, facing up');
        cap += up / 2;
      } else if (a[0] === 0 && b[0] === 0 && c[0] === 0) {
        west.push(a[1], b[1], c[1]);
      }
    }
    assert.equal(cap, 400 - 36);
    // From the neighbour's eave; from 2.5 m when the neighbour is in another tile.
    assert.deepEqual([Math.min(...west), Math.max(...west)], [annex ? 4 : 2.5, 10]);
  }
});

test('a barrier that ends on a quadrant line is closed, and one that goes on there does not stop a vehicle', async () => {
  await RAPIER.init();
  const flat = { classes: { barrierType: [{ thickness: 0.25 }, { thickness: 0.8 }] }, heightAt: () => 0 };
  const half = [0.125, 0.4];
  for (const type of [0, 1]) {
    // Two records that meet on the quadrant line x = 250.
    const data = { x0: 0, z0: 0, x1: 500, z1: 500, barriers: { type: [type, type], height: [0.8, 0.8], vertStart: [0, 2, 4], xz: [150, 100, 250, 100, 250, 100, 350, 100] } };
    const make = (records) => {
      const w = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      w.createCollider(RAPIER.ColliderDesc.cuboid(300, 1, 300).setTranslation(250, -1, 100).setFriction(0));
      for (const i of records) {
        const m = barrierMesh(data, i, flat);
        w.createCollider(RAPIER.ColliderDesc.trimesh(m.positions, m.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0));
      }
      return w;
    };
    for (const [record, x, dir] of [[0, 252, -1], [1, 248, 1]]) {
      const w = make([record]);
      w.step();
      const hit = w.castRay(new RAPIER.Ray({ x, y: 0.4, z: 100.01 }, { x: dir, y: 0, z: 0 }), 50, true);
      assert.ok(Math.abs(hit.timeOfImpact - 2) < 1e-4, `open end: ${hit?.timeOfImpact}`);
      w.free();
    }
    for (let x = 236; x < 249; x += 0.7) {
      const w = make([0, 1]);
      const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, 0.36, 100 - half[type] - 1.25));
      w.createCollider(RAPIER.ColliderDesc.cuboid(2, 0.35, 0.85).setMass(1200).setFriction(0), b);
      b.setLinvel({ x: 24.6, y: 0, z: 4.3 }, true);
      for (let k = 0; k < 90; k++) {
        b.applyImpulse({ x: 0, y: 0, z: 100 }, true);
        w.step();
      }
      assert.ok(b.linvel().x > 24, `from x = ${x}: ${b.linvel().x} m/s left`);
      w.free();
    }
  }
});

test('party walls stand only above the neighbours', async () => {
  const r = await rig();
  const data = await r.world.loadTile(0, 0);
  const { bld } = data;
  const [villa, annex] = [...bld.mass.keys()].filter((i) => bld.mass[i] === 1).sort((a, b) => bld.eave[b] - bld.eave[a]);
  // Heights of the wall triangles on the shared edge x = -203, z = -328 … -324.5.
  const on = (id) => {
    const { positions: p, indices } = buildingPrisms(data, [id]);
    const ys = [];
    for (let k = 0; k < indices.length; k += 3) {
      const t = [0, 1, 2].map((j) => p.subarray(3 * indices[k + j], 3 * indices[k + j] + 3));
      if (t.every((v) => Math.abs(v[0] + 203) < 0.01 && v[2] > -328.01 && v[2] < -324.49)) ys.push(...t.map((v) => v[1]));
    }
    return ys;
  };
  const ys = on(villa);
  assert.ok(Math.abs(Math.min(...ys) - Math.max(bld.eave[annex], bld.base[villa] + 2.5)) < 1e-4);
  assert.ok(Math.abs(Math.max(...ys) - bld.eave[villa]) < 1e-4);
  assert.deepEqual(on(annex), []);
  r.done();
});

test('every solid record of the LOD0 quadrants gets its collider, nothing else does', async () => {
  const r = await rig({ lod0: 2000, lod1: 2000, settings: { 'physics.reach': 2000 } });
  await r.go(0, 0);
  const { world, physics } = r;
  const expected = {};
  const add = (k, n = 1) => { expected[k] = (expected[k] || 0) + n; };
  for (const [ix, iz] of [[0, 0], [1, 0], [0, 1]]) {
    const d = world.getTile(ix, iz);
    const c = world.classes;
    add('deck', d.decks.count);
    for (let i = 0; i < d.decks.count; i++) add('column', columnsOf(world, d.decks, i).length);
    for (let i = 0; i < d.props.count; i++) if (c.propType[d.props.type[i]].solid) add('prop');
    for (let i = 0; i < d.trees.count; i++) if (c.treeSpecies[d.trees.species[i]].solid) add('tree');
    for (let i = 0; i < d.barriers.count; i++) add('barrier');
    for (let q = 0; q < 4; q++) {
      add('building', buildingGroups(d, q, world).length);
      if (d.kerbs.qStart[q + 1] > d.kerbs.qStart[q]) add('kerb');
    }
  }
  add('prop', mastsOf(world).filter((m) => { const t = world.tileAt(m.x, m.z); return world.getTile(t.ix, t.iz); }).length);
  if (!expected.column) delete expected.column;
  const found = {};
  physics.world.forEachCollider((c) => {
    const tag = physics.tagOf(c);
    if (tag.source !== 'terrain') found[tag.source] = (found[tag.source] || 0) + 1;
    assert.equal(c.collisionGroups(), physics.GROUPS.body[tag.source === 'terrain' ? 'terrain' : tag.source === 'kerb' ? 'kerb' : 'static'].collision);
  });
  assert.deepEqual(found, expected);
  assert.equal(physics.stats().statics, Object.values(expected).reduce((a, b) => a + b));
  r.done();
});

test('colliders stand where the data says', async () => {
  const r = await rig({ lod0: 2000, lod1: 2000, settings: { 'physics.reach': 2000 } });
  await r.go(0, 0);
  const { physics, world } = r;
  const { STATIC, KERB } = physics.GROUPS;
  const top = (x, z, from = 80) => physics.raycast({ x, y: from, z }, DOWN, 200, STATIC);
  const near = (a, b, tol = 0.02) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);
  const classes = world.classes;

  const roof = top(-255, -367);
  assert.equal(roof.tag.source, 'building');
  assert.ok(roof.normal.y > 0.99);
  // The courtyard of mass 3 is open, the canopy of mass 9 has no collider.
  assert.deepEqual(top(-190, -230)?.tag, undefined);
  assert.equal(top(-197, -230).tag.source, 'building');
  assert.deepEqual(top(449, -314)?.tag, undefined);
  // A wall is hit from outside with the normal towards the ray.
  const wall = physics.raycast({ x: -270, y: roof.point.y - 1, z: -367 }, { x: 1, y: 0, z: 0 }, 50, STATIC);
  near(wall.point.x, -260);
  near(wall.normal.x, -1);

  // Lamp on the bridge: explicit y. Lamp on the pavement: 0.12 m higher than the terrain.
  near(top(300, -254.2).point.y, 19.5 + 8);
  near(top(-130, 155.9).point.y, world.heightAt(-130, 155.9) + 0.12 + 8);
  near(top(-160, 160).point.y, world.heightAt(-160, 160) + 10);
  // Shelter: a box turned by its heading, 4 m wide and 1.4 m deep.
  near(top(-38 + 1.9, 165.5).point.y, world.heightAt(-38, 165.5) + 2.5, 0.15);
  assert.deepEqual(top(-38, 165.5 + 0.8)?.tag, undefined);
  // Trunk of a tree with scale 80 %; the shrub is not solid; the moored boats have none.
  const pine = physics.raycast({ x: -250, y: world.heightAt(-250, -480) + 2, z: -470 }, { x: 0, y: 0, z: -1 }, 20, STATIC);
  assert.equal(pine.tag.type, world.ids.treeSpecies.umbrellaPine);
  near(pine.distance, 10 - 0.3 * 0.8);
  assert.equal(top(-222, -322).tag.source, 'barrier', 'the garden wall, not the shrub in front of it');

  // Decks carry their kind.
  const deck = top(290, -250);
  near(deck.point.y, 19.5);
  assert.deepEqual([deck.tag.kind, deck.tag.deck], ['static', world.ids.deckKind.road]);
  assert.equal(top(-40, 300, 5).tag.deck, world.ids.deckKind.pier);

  // Barriers: height above the draped terrain along the whole line, 0.25 m thick guard rail.
  for (let x = 195; x < 280; x += 7) near(top(x, -254.5).point.y, world.heightAt(x, -254.5) + 0.8, 0.12);
  assert.equal(top(230, -254.5).tag.type, world.ids.barrierType.guardRail);
  assert.deepEqual(top(230, -254.5 - 0.2)?.tag, undefined);
  // The retaining wall, over its bend and its cut at z = -350.
  const { line } = BARRIERS.find((b) => b.type === 'retainingWall');
  for (let k = 1; k < line.length; k++) {
    const [[ax, az], [bx, bz]] = [line[k - 1], line[k]];
    for (let t = 0.05; t < 1; t += 0.1) {
      const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
      const hit = top(x, z);
      assert.equal(hit.tag.type, world.ids.barrierType.retainingWall);
      near(hit.point.y, world.heightAt(x, z) + 2.5, 0.15);
    }
  }
  // The quay road goes through the gap in the quay wall.
  assert.equal(top(37.5, 195).tag.source, 'barrier');
  for (const x of [38.3, 40, 41.7]) assert.deepEqual(top(x, 195)?.tag, undefined);
  // Corners are closed: the outer corner point of the garden wall is inside a box.
  near(top(-222.1, -336.1).point.y, world.heightAt(-222, -336) + 1.5, 0.1);

  // Pavement.
  const kerb = physics.raycast({ x: 6, y: 80, z: 155.5 }, DOWN, 200, KERB);
  near(kerb.point.y, world.heightAt(6, 155.5) + 0.12);
  assert.equal(kerb.tag.source, 'kerb');
  assert.equal(classes.deckKind[deck.tag.deck].surface, 'asphalt');
  r.done();
});

test('a barrier follows a bend in the terrain and is at least 0.2 m thick', () => {
  const world = { classes: { barrierType: [{ thickness: 0.1 }] }, heightAt: (x) => Math.max(0, x - 20) * 0.4 };
  const data = { barriers: { type: [0], height: [2], vertStart: [0, 2], xz: [0, 0, 40, 0] } };
  const { positions: p } = barrierMesh(data, 0, world);
  assert.ok(p.length / 12 > 2);
  for (let k = 0; k < p.length; k += 12) {
    assert.ok(Math.abs(p[k + 4] - world.heightAt(p[k]) - 2) < 1e-5);
    assert.ok(Math.abs(p[k + 2] - 0.1) < 1e-6 && Math.abs(p[k + 8] + 0.1) < 1e-6);
  }
});

test('meshes are cut into pieces of MAX_TRIANGLES, and a terrace is not', async () => {
  const n = 7000;
  const indices = new Uint32Array(3 * n);
  const positions = new Float32Array(3 * (n + 2));
  for (let i = 0; i < n; i++) indices.set([i, i + 1, i + 2], 3 * i);
  for (let i = 0; i < positions.length; i++) positions[i] = i;
  const parts = splitMesh({ positions, indices });
  assert.deepEqual(parts.map((p) => p.indices.length / 3), [...Array(Math.floor(n / MAX_TRIANGLES)).fill(MAX_TRIANGLES), n % MAX_TRIANGLES]);
  let k = 0;
  for (const p of parts) for (const i of p.indices) assert.equal(p.positions[3 * i], positions[3 * indices[k++]]);
  assert.deepEqual(splitMesh({ positions: new Float32Array(0), indices: new Uint32Array(0) }), []);
  const r = await rig();
  const data = await r.world.loadTile(0, 0);
  for (let q = 0; q < 4; q++) {
    const where = new Map();
    buildingGroups(data, q, r.world).forEach((ids, g) => { for (const i of ids) { const m = data.bld.mass[i]; assert.equal(where.get(m) ?? g, g, 'houses that touch are one mesh'); where.set(m, g); } });
  }
  r.done();
});

test('quadrants come and go; ensureAround waits for them', async () => {
  const r = await rig();
  const { physics, ctx } = r;
  assert.equal(physics.stats().statics, 0);
  let told = null;
  ctx.stream.setFocus(-160, 160);
  ctx.stream.update();
  physics.ensureAround(-160, 160, 80).then((v) => { told = v; });
  await Promise.resolve();
  assert.equal(told, null, 'nothing is built yet');
  await r.go(-160, 160);
  await Promise.resolve();
  assert.equal(told, true);
  const near = physics.stats();
  assert.ok(near.statics > 50 && near.quadrants >= 4);
  assert.ok(physics.raycast({ x: -160, y: 50, z: 160 }, DOWN, 100, physics.GROUPS.STATIC));
  assert.equal(await physics.ensureAround(400, -400, 50), false, 'beyond the LOD0 ring');
  // With every collider in place it still makes new bodies visible.
  const late = r.box(-160, 100, 160);
  const seen = () => physics.raycast({ x: -160, y: 105, z: 160 }, DOWN, 10, physics.GROUPS.PROP);
  assert.equal(seen(), null);
  await physics.ensureAround(-160, 160, 50);
  assert.ok(seen());
  await assert.rejects(physics.ensureAround(NaN, 160, 50), TypeError);
  physics.removeBody(late);
  r.tick(1);

  await r.go(500, -500);
  assert.equal(physics.raycast({ x: -160, y: 50, z: 160 }, DOWN, 100, physics.GROUPS.STATIC), null);
  await r.go(5000, 5000);
  assert.deepEqual([physics.stats().statics, physics.stats().quadrants, physics.world.colliders.len()], [0, 0, 1]);

  // Back before the job has run: the stale job must not add anything twice.
  ctx.stream.setFocus(-160, 160);
  await ctx.stream.settle();
  ctx.stream.setFocus(500, -500);
  ctx.stream.update();
  ctx.stream.setFocus(-160, 160);
  ctx.stream.update();
  ctx.stream.setFocus(500, -500);
  ctx.stream.update();
  await r.go(-160, 160);
  assert.equal(physics.stats().statics, near.statics);
  assert.equal(physics.world.colliders.len(), near.colliders);
  r.done();
});

test('beyond the reach nothing is solid but the ground, and it comes and goes with the player', async () => {
  const r = await rig({ lod0: 2000, lod1: 2000, settings: { 'physics.reach': REACH } });
  const { physics, ctx } = r;
  await r.go(0, 0);
  const some = physics.stats().statics;
  const far = [...ctx.stream.active.values()].flatMap((tile) => [0, 1, 2, 3].map((q) => ({ tile, q, r: ctx.stream.quadRect(tile, q) })));
  const d = (e, x, z) => rectDistance(x, z, e.r.x0, e.r.z0, e.r.x1, e.r.z1);
  for (const e of far) assert.equal(physics.isBuilt(e.tile, e.q), d(e, 0, 0) <= REACH, `${e.tile.key}.${e.q}`);
  assert.equal(await physics.ensureAround(0, 0, 150), true);
  assert.equal(await physics.ensureAround(0, 0, 400), false, 'part of that has none');
  const walk = async (x, z) => { ctx.stream.setFocus(x, z); ctx.stream.update(); for (let i = 0; i < 10; i++) physics.frame(1 / 60); ctx.scheduler.flush(); r.tick(1); };
  await walk(-400, -400);
  for (const e of far) if (d(e, -400, -400) <= REACH) assert.ok(physics.isBuilt(e.tile, e.q));
  assert.ok(far.some((e) => d(e, 0, 0) <= REACH && !physics.isBuilt(e.tile, e.q)), 'taken down behind him');
  await walk(0, 0);
  await walk(-400, -400);
  await walk(0, 0);
  for (const e of far) if (d(e, 0, 0) <= REACH) assert.ok(physics.isBuilt(e.tile, e.q));
  let n = 0;
  physics.world.forEachCollider((c) => { if (physics.tagOf(c).source !== 'terrain') n++; });
  assert.equal(n, physics.stats().statics);
  assert.ok(n >= some);
  r.done();
});

test('a short jump without a frame in between: colliders that were out of reach are asked for, nobody waits for ever', async () => {
  const r = await rig({ at: [-160, 160], lod0: 350, settings: { 'physics.reach': 80 } });
  const { ctx, physics } = r;
  await r.go(-160, 160);
  assert.equal(await physics.ensureAround(-160, 160, 60), true);
  await r.go(60, -60);                                 // its quadrants were at LOD0 already, but without colliders
  let told = null;
  const wait = physics.ensureAround(60, -60, 60).then((v) => { told = v; });
  for (let i = 0; i < 50 && told === null; i++) { ctx.scheduler.flush(); await new Promise((resolve) => { setTimeout(resolve, 0); }); }
  assert.equal(told, true);
  await wait;
  r.done();
});

// `game.teleport` in test mode: the stream works its jobs off, but no frame runs until the promise resolves.
for (const quality of ['low', 'medium', 'high', 'ultra']) {
  test(`${quality}: a teleport resolves without a frame, wherever it goes`, async () => {
    const { lod0Radius, lod1Radius } = TIER_KNOBS[quality];
    const r = await rig({ at: [-160, 160], lod0: lod0Radius, lod1: lod1Radius, settings: { 'physics.reach': REACH } }); const { ctx, physics } = r;
    await r.go(-160, 160);
    for (const [x, z] of [[60, -60], [100, -60], [420, -380], [-160, 160], [-150, 40]]) {
      ctx.stream.setFocus(x, z); let early = null; physics.ensureAround(x, z, 330).then((v) => { early = v; });      // asked before anything is there
      await ctx.stream.settle(); await new Promise((resolve) => { setTimeout(resolve, 0); }); assert.notEqual(early, null, `(${x}, ${z}): who asked at once is told`);
      for (const radius of [80, 190, 400]) {
        const all = await Promise.race([ctx.stream.drain(physics.ensureAround(x, z, radius)), new Promise((resolve) => { setTimeout(resolve, 4000, 'never'); })]);
        assert.notEqual(all, 'never', `(${x}, ${z}), ${radius} m`); if (radius === 80) assert.ok(lod0Radius < REACH || all, `(${x}, ${z})`);
      }
      const { stream } = ctx; for (const tile of stream.active.values()) for (let q = 0; q < 4; q++) { const s = stream.quadRect(tile, q); if (rectDistance(x, z, s.x0, s.z0, s.x1, s.z1) < Math.min(80, lod0Radius)) assert.ok(physics.isBuilt(tile, q)); }
    }
    r.done();
  });
}
