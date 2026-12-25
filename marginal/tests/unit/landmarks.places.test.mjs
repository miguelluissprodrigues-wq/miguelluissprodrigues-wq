/** Named points of the venues: in place without any tile, reachable, on the right side of the walls. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { VENUES } from '../../src/world/landmarks/registry.js';
import { inside, outlineDistance, ringsOf } from '../../src/world/landmarks/shape.js';
import { Kit } from '../../src/world/landmarks/kit.js';
import { itemsOf, recordBox, siteOf, venueOf } from '../../src/world/landmarks/site.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
const real = existsSync(DATA + 'manifest.json') ? await loadFromDisk(DATA) : null;
const fixture = await loadFromDisk();

/** Points inside the structure; all others stand in the open. */
const INDOORS = new Set(['server', 'loft', 'lift', 'desk', 'bay']);
/** Points that belong to the plot and not to the walls: metres they may be away. */
const PLOT = new Set(['gate', 'parking', 'terrace', 'pool', 'load', 'counter', 'garage', 'entrance', 'exit', 'slip']);

async function tilesAt(world, x, z) {
  const { ix, iz } = world.tileAt(x, z);
  const out = [];
  for (let a = ix - 1; a <= ix + 1; a++) for (let b = iz - 1; b <= iz + 1; b++) if (a >= 0 && b >= 0 && a < world.tilesX && b < world.tilesZ) out.push(await world.loadTile(a, b));
  return out;
}

for (const [name, world] of [['fixture', fixture], ['data', real]]) {
  test(`${name}: points of the venues stand inside or before their venue and in no other building`, { skip: !world }, async () => {
    const ids = world.places.anchors.id.filter((id) => id.startsWith('venue.'));
    assert.ok(ids.length);
    for (const id of ids) {
      assert.ok(VENUES[id], id + ' has a builder');
      const v = venueOf(world, id);
      const a = world.anchor(id);
      assert.deepEqual(v.position, { x: a.x, y: a.y, z: a.z });
      assert.ok(v.entrance && Number.isFinite(v.entrance.x), id + ' has an entrance');
      const tiles = await tilesAt(world, a.x, a.z);
      if (id === 'venue.nigel_boat') continue;
      const index = world.places.anchors.index.get(id);
      let own = null;
      const others = [];
      for (const t of tiles) {
        for (let i = 0; i < t.bld.count; i++) {
          const ring = ringsOf(t.bld, i).rings[0];
          if ((t.bld.flags[i] & (1 << world.ids.bldFlag.venue)) && t.bld.ref[i] === index) own = ring;
          else others.push(ring);
        }
      }
      assert.ok(own, id + ' has a record');
      for (const [x, z] of own) assert.ok(x > v.bounds.min.x - 0.3 && x < v.bounds.max.x + 0.3 && z > v.bounds.min.z - 0.3 && z < v.bounds.max.z + 0.3, id + ' lies in its bounds');
      for (const [point, p] of Object.entries(v.points)) {
        const label = `${id} ${point}`;
        const within = inside(own, p.x, p.z);
        assert.equal(within, INDOORS.has(point), label + (within ? ' is inside' : ' is outside'));
        const far = within ? 0 : outlineDistance(own, p.x, p.z);
        assert.ok(far <= (PLOT.has(point) ? 36 : 2), `${label} is ${far.toFixed(1)} m away`);
        assert.ok(!within ? far >= 0.45 : true, `${label} has ${far.toFixed(2)} m to the wall`);
        assert.ok(Math.abs(p.y - world.heightAt(p.x, p.z)) <= 4, label + ' height');
        assert.ok(p.heading >= -Math.PI && p.heading <= Math.PI);
        for (const ring of others) assert.ok(!inside(ring, p.x, p.z), label + ' is in another building');
        assert.ok(world.heightAt(p.x, p.z) > 0 , label + ' is on land');
      }
    }
  });
}

test('data: gates of the yards are where their fences have the gap', { skip: !real }, async () => {
  for (const id of ['venue.bia_yard', 'venue.quintela', 'venue.site_cabin']) {
    const v = venueOf(real, id);
    const g = v.points.gate;
    let near = Infinity;
    const ends = [];
    for (const t of await tilesAt(real, v.position.x, v.position.z)) {
      const b = t.barriers;
      for (let i = 0; i < b.count; i++) {
        for (let k = b.vertStart[i]; k + 1 < b.vertStart[i + 1]; k++) {
          near = Math.min(near, outlineDistance([[b.xz[2 * k], b.xz[2 * k + 1]], [b.xz[2 * k + 2], b.xz[2 * k + 3]]], g.x, g.z));
        }
        for (const k of [b.vertStart[i], b.vertStart[i + 1] - 1]) ends.push(Math.hypot(b.xz[2 * k] - g.x, b.xz[2 * k + 1] - g.z));
      }
    }
    ends.sort((a, b) => a - b);
    assert.ok(near > 1.8, `${id}: fence ${near.toFixed(2)} m from the middle of the gate`);
    assert.ok(ends[1] < 3.6, `${id}: both ends of the fence are beside the gate`);
  }
});

test('data: the boat lies at its berth', { skip: !real }, async () => {
  const v = venueOf(real, 'venue.nigel_boat');
  const { berth } = v.points;
  const { ix, iz } = real.tileAt(berth.x, berth.z);
  const { props } = await real.loadTile(ix, iz);
  const i = Array.from(props.type).indexOf(real.ids.propType.venueBoat);
  assert.ok(Math.hypot(props.xz[2 * i] - berth.x, props.xz[2 * i + 1] - berth.z) < 0.3);
  assert.ok(Math.abs(Math.sin(props.heading[i] - berth.heading)) < 0.05);
});

/** Doorways that a model draws: tall enough for a person, their foot on the ground or a few steps up. */
const doorways = (world, kit) => kit.doors.filter((d) => d.h > 1.9 && d.w > 0.8 && Math.abs(d.y - world.heightAt(d.x, d.z)) < 1.2);

test('data: the entrance of every landmark leads to a door that is drawn', { skip: !real }, async () => {
  const found = new Map();                           // landmark id → doors before its stated entrances
  const drawn = new Set();
  let gates = 0;
  for (const key of real.tileSet) {
    const data = await real.loadTile(...key.split('_').map(Number));
    for (const item of itemsOf(real, data)) {
      if (item.kind !== 'landmark') continue;
      const { build, site } = siteOf(real, data, item);
      const kit = new Kit(site.frame, { detail: 2 });
      for (const _ of build(kit, site)) { /* run it through */ }
      drawn.add(item.id);
      if (item.id === 'cidadela_de_cascais' && site.gate) gates++;
      if (!site.door) continue;                      // nothing stated: stands, links between houses
      const { entrance: e, area, gate } = recordBox(site);
      const near = Math.min(...doorways(real, kit).map((d) => Math.hypot(d.x - e.x, d.z - e.z)));
      const old = found.get(item.id);
      const rank = area * (gate ? 100 : 1);
      if (!old || rank > old.rank) found.set(item.id, { rank, near });
    }
  }
  assert.equal(gates, 1, 'one gate in the walls of the citadel');
  const missing = [...found].filter(([, { near }]) => !(near < 3.3)).map(([id, { near }]) => `${id} ${near.toFixed(1)}`);
  assert.deepEqual(missing, []);
  const none = [...real.places.landmarks.id].filter((id) => drawn.has(id) && !found.has(id));
  assert.deepEqual(none, ['autodromo'], 'all but the stands of the circuit state a way in');
});

for (const [name, world] of [['fixture', fixture], ['data', real]]) {
  test(`${name}: a door is drawn at every point of a venue that is called one`, { skip: !world }, async () => {
    for (const key of world.tileSet) {
      const data = await world.loadTile(...key.split('_').map(Number));
      for (const item of itemsOf(world, data)) {
        if (item.kind !== 'venue') continue;
        const { build, site } = siteOf(world, data, item);
        const kit = new Kit(site.frame, { detail: 2 });
        for (const _ of build(kit, site)) { /* run it through */ }
        const p = venueOf(world, item.id).points.door;
        if (!p) continue;
        const near = Math.min(...doorways(world, kit).map((d) => Math.hypot(d.x - p.x, d.z - p.z)));
        assert.ok(near < 3, `${item.id}: the nearest door is ${near.toFixed(1)} m from its point`);
      }
    }
  });
}

test('data: the way into every landmark is in the open before its front, the same at every detail', { skip: !real }, async () => {
  let n = 0;
  for (const key of real.tileSet) {
    const data = await real.loadTile(...key.split('_').map(Number));
    for (const item of itemsOf(real, data)) {
      if (item.kind !== 'landmark') continue;
      const [first, second] = [2, 0].map((detail) => {
        const { build, site } = siteOf(real, data, item);
        for (const _ of build(new Kit(site.frame, { detail }), site)) { /* run it through */ }
        return recordBox(site);
      });
      const label = `${item.id} ${item.key}`;
      assert.deepEqual(first, second, label);
      const { entrance: e, bounds: b } = first;
      if (first.area < 100 || (item.id === 'cidadela_de_cascais' && !first.gate)) continue;         // links between houses, houses inside the walls
      n++;
      const own = ringsOf(data.bld, item.i).rings[0];
      const out = outlineDistance(own, e.x, e.z);
      assert.ok(!inside(own, e.x, e.z) && out > 0.5 && out < 4, `${label}: ${out.toFixed(1)} m before the wall`);
      const ahead = [e.x + Math.sin(e.heading) * (out + 3), e.z - Math.cos(e.heading) * (out + 3)];
      assert.ok(inside(own, ...ahead), label + ': its heading leads in');
      assert.ok(Math.abs(e.y - real.heightAt(e.x, e.z)) < 0.05 && e.y < b.max.y, label + ' height');
      if (first.gate || ['casino', 'station_cascais', 'market_cascais'].includes(item.id)) {
        for (const t of await tilesAt(real, e.x, e.z)) for (let i = 0; i < t.bld.count; i++) assert.ok(!inside(ringsOf(t.bld, i).rings[0], e.x, e.z), label + ' is in no house');
      }
    }
  }
  assert.ok(n > 40, `${n} landmarks`);
});
