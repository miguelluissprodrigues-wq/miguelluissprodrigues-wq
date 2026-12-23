import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFromDisk } from '../lib/node-world.mjs';
import { decodePlaces, zoneIndexAt } from '../../src/world/data/places.js';
import { shoreZ, ANCHORS, FACILITIES, LANDMARKS } from '../../tools/fixture/content.mjs';

const world = await loadFromDisk();
const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('zoneAt: smallest polygon, then point zone, then the county', () => {
  for (const [x, z, name] of [[-250, -400, 'Monte'], [300, -300, 'Alto'], [-160, 100, 'Vila'], [350, 150, 'Baía'], [-390, 390, 'Concelho']]) {
    assert.equal(world.zoneAt(x, z), name);
  }
  assert.equal(world.zoneAt(5000, 5000), null);
  assert.equal(world.zoneIndexAt(5000, 5000), -1);
});

test('zones with several polygons and holes use even-odd', () => {
  const sq = (x0, z0, s) => [x0, z0, 0, s, s, 0, 0, -s];
  const hole = [200, 200, 200, 0, 0, 200, -200, 0];
  const p = decodePlaces({
    v: 1, zones: { name: ['A'], kind: [1], label: [0, 0], area: [1], rings: [3], n: [4, -4, 4], xz: [...sq(0, 0, 1000), ...hole, ...sq(5000, 0, 1000)] },
    landmarks: { id: [], kind: [], name: [], xz: [], radius: [] }, facilities: { kind: [], xz: [], heading: [] },
    anchors: { id: [], kind: [], type: [], xz: [], heading: [], zone: [], y: [] },
  }, world);
  const at = (x, z) => zoneIndexAt(p.zones, world.classes.zoneKind, 800, x, z);
  assert.deepEqual([at(10, 10), at(30, 30), at(550, 50), at(300, 50)], [0, -1, 0, -1]);
  assert.deepEqual([...p.zones.hole], [0, 1, 0]);
});

test('streetAt', () => {
  assert.equal(world.streetAt(-300, 163), 'Avenida da Costa');
  assert.equal(world.streetAt(-60, -22), 'Travessa do Mar');
  assert.equal(world.streetAt(550, 350), null);
  assert.equal(world.streetAt(41, 214), null, 'the unnamed quay road has no other street within 30 m');
});

test('anchors: explicit and derived heights, names, ids', () => {
  assert.deepEqual(world.anchor('activity.bridge'), {
    id: 'activity.bridge', kind: 'activity', type: 'none', x: 300, y: 19.5, z: -250, heading: Math.fround(Math.PI / 2), zone: 'Alto',
  });
  near(world.heightAt(300, -250), 12.5, 0.03);
  assert.equal(world.anchor('nope'), null);
  for (const a of ANCHORS) {
    const g = world.anchor(a.id);
    near(g.x, a.x);
    near(g.z, a.z);
    near(g.y, a.y ?? world.heightAt(a.x, a.z));
    assert.equal(g.type, a.type);
    assert.equal(g.zone, world.places.zones.name[a.zone]);
    assert.equal(world.zoneAt(a.x, a.z), g.zone);
  }
});

test('landmarks and facilities', () => {
  const { landmarks: l, facilities: f } = world.places;
  LANDMARKS.forEach((m, i) => {
    assert.equal(l.index.get(m.id), i);
    assert.deepEqual([l.name[i], world.classes.landmarkKind[l.kind[i]].name, l.xz[2 * i], l.xz[2 * i + 1], l.radius[i]], [m.name, m.kind, m.x, m.z, m.radius]);
  });
  assert.equal(f.count, FACILITIES.length);
  for (const [kind, x, z, heading] of FACILITIES) {
    const i = Array.from(f.kind).findIndex((k, n) => world.classes.facilityKind[k].name === kind && f.xz[2 * n] === x && f.xz[2 * n + 1] === z);
    near(f.heading[i], (heading * Math.PI) / 180);
  }
});

test('far chunk', async () => {
  const c = await world.loadFarChunk(0, 0);
  assert.equal(c.count, 12);
  assert.deepEqual([...c.tiles], [0, 0, 0, 5, 1, 0, 5, 5, 0, 1, 10, 2]);
  assert.deepEqual([...c.area.slice(0, 5)], [576, 336, 320, 131, 100]);
  assert.deepEqual([...c.xz.slice(0, 8)], [-146, -280, -146, -256, -122, -256, -122, -280]);
  assert.equal(c.vertStart[4] - c.vertStart[3], 8);
  for (let i = 0; i < c.count; i++) assert.ok(c.top[i] >= c.base[i] + 2);
  assert.equal(world.hasFarChunk(0, 0), true);
  await assert.rejects(world.loadFarChunk(1, 0), RangeError);
});

test('chart', async () => {
  const c = await world.loadChart();
  assert.deepEqual([c.land.count, c.beach.count], [1, 1]);
  const inLand = (x, z) => {
    let s = false;
    const { xz } = c.land;
    const n = c.land.vertStart[1];
    for (let v = 0, w = n - 1; v < n; w = v++) {
      if ((xz[2 * v + 1] > z) !== (xz[2 * w + 1] > z)
        && x < ((xz[2 * w] - xz[2 * v]) * (z - xz[2 * v + 1])) / (xz[2 * w + 1] - xz[2 * v + 1]) + xz[2 * v]) s = !s;
    }
    return s;
  };
  for (let x = -395; x < 90; x += 15) {
    assert.equal(inLand(x, shoreZ(x) - 2.5), true);
    assert.equal(inLand(x, shoreZ(x) + 2.5), false);
  }
  assert.equal(inLand(300, -100), false);
  assert.deepEqual([...new Set(c.depth.level)], [-2, -5, -10]);
  for (let i = 0; i < c.depth.count; i++) {
    for (let v = c.depth.vertStart[i]; v < c.depth.vertStart[i + 1]; v++) near(world.heightAt(c.depth.xz[2 * v], c.depth.xz[2 * v + 1]), c.depth.level[i], 0.05);
  }
});
