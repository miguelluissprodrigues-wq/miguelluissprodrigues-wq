/** Every model of `landmarks` on real footprints and on made-up ones: fits its ground, stands upright, stays small. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { Kit } from '../../src/world/landmarks/kit.js';
import { GENERIC, KINDS, LANDMARKS, VENUES, landmarkBuilder } from '../../src/world/landmarks/registry.js';
import { crossesBerth, itemsOf, siteOf, solidsOf, venueOf } from '../../src/world/landmarks/site.js';
import { LAMP, LIGHTS } from '../../src/world/landmarks/forts.js';
import { edge, fitFrame, inside, on, outlineDistance, outsideBy, rect, ringsOf, toLocal, toWorld } from '../../src/world/landmarks/shape.js';
import { ATLAS, SIGNS } from '../../src/world/landmarks/signs.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
const real = existsSync(DATA + 'manifest.json') ? await loadFromDisk(DATA) : null;
const fixture = await loadFromDisk();

/** Metres a model of each family may stick out: porches, awnings, sentry boxes, stairs. */
const OVERHANG = { fort: 1.2, lighthouse: 1.2, church: 2.4, station: 2.2, casino: 8.3, hotel: 4.4, hospital: 4.4, shopping: 4.8, circuit: 1.2, market: 1.2 };
/** Metres from the walls of a venue to the farthest thing in its yard: the plots that the data keeps free. */
const YARD = { nortada: 13, kiosk: 13, mare_store: 5, bia_yard: 7, quintela: 34, site_cabin: 15.3, spray_west: 5, spray_east: 5, garage_monte: 1.2, boat_shed: 5 };

function make(build, site, detail) {
  const kit = new Kit(site.frame, { detail });
  for (const _ of build(kit, site)) { /* run it through */ }
  return kit.take();
}

function sound(piece, name) {
  assert.ok(piece && piece.triangles > 0, name + ' draws something');
  assert.equal(piece.clamped, 0, name + ': no u or v beyond what the buffer holds');
  const p = piece.attributes.position.array;
  const n = piece.attributes.normal.array;
  assert.ok(p.every(Number.isFinite), name + ' has finite vertices');
  assert.ok(Math.max(...[piece.index, piece.shadow].map((l) => l.reduce((a, b) => Math.max(a, b), 0))) < piece.vertices, name + ' indices');
  for (let i = 0; i < n.length; i += 4) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]);
    assert.ok(l > 120 && l < 134, `${name}: normal ${i / 4} has length ${l / 127}`);
  }
  // Triangles are wound like their normals.
  let wrong = 0;
  for (let t = 0; t < piece.index.length; t += 3) {
    const [a, b, c] = [piece.index[t], piece.index[t + 1], piece.index[t + 2]];
    const e = [0, 1, 2].map((k) => p[3 * b + k] - p[3 * a + k]);
    const f = [0, 1, 2].map((k) => p[3 * c + k] - p[3 * a + k]);
    const x = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    if (Math.hypot(...x) > 1e-3 && x[0] * n[4 * a] + x[1] * n[4 * a + 1] + x[2] * n[4 * a + 2] < 0) wrong++;
  }
  assert.equal(wrong, 0, `${name}: ${wrong} of ${piece.triangles} triangles face the wrong way`);
}

function outside(piece, site) {
  const p = piece.attributes.position.array;
  let out = 0;
  for (let i = 0; i < p.length; i += 3) out = Math.max(out, outsideBy(site.rings[0], ...toLocal(site.frame, p[i], p[i + 2])));
  return out;
}

/** Along the whole outline the walls start below the ground: no gap to see under. Canopies on posts have none. */
function stands(piece, site, name, id) {
  if (id.startsWith('venue.spray') || id === 'venue.site_cabin') return;         // on posts, on blocks
  const p = piece.attributes.position.array;
  const ring = site.rings[0];
  for (let k = 0; k < ring.length; k++) {
    const e = edge(ring, k);
    if (e.l < 1) continue;
    const at = (t) => on(e, e.l * t);
    let low = Infinity;                              // lowest vertex near this wall
    for (let i = 0; i < p.length; i += 3) {
      const [x, z] = toLocal(site.frame, p[i], p[i + 2]);
      const [u, out] = [(x - e.p[0]) * e.dx + (z - e.p[1]) * e.dz, (x - e.p[0]) * e.nx + (z - e.p[1]) * e.nz];
      if (u > -1 && u < e.l + 1 && Math.abs(out) < 1.1) low = Math.min(low, p[i + 1]);
    }
    for (let t = 0; t <= 1; t += 0.125) {
      const g = site.ground.at(...at(t)) + site.frame.y;
      assert.ok(low < g - 0.05, `${name}: wall ${k} ends ${(low - g).toFixed(2)} m over the ground`);
    }
  }
}

async function everyItem(world, fn) {
  let n = 0;
  for (const key of world.tileSet) {
    const data = await world.loadTile(...key.split('_').map(Number));
    for (const item of itemsOf(world, data)) {
      n++;
      fn(item, siteOf(world, data, item), data);
    }
  }
  return n;
}

const kindOf = (world, id) => {
  const i = world.places.landmarks.index.get(id);
  return world.classes.landmarkKind[world.places.landmarks.kind[i]].name;
};

for (const [name, world] of [['fixture', fixture], ['data', real]]) {
  test(`${name}: every flagged record has a model that keeps to its footprint at every detail`, { skip: !world }, async () => {
    const n = await everyItem(world, (item, { build, site, source }) => {
      for (const detail of [2, 1, 0]) {
        const piece = make(build, site, detail);
        const label = `${item.id} ${item.key} detail ${detail}`;
        sound(piece, label);
        if (item.kind === 'boat' || item.kind === 'extra') continue;
        stands(piece, site, label, item.id);
        if (item.kind === 'venue') {
          const reach = YARD[item.id.replace('venue.', '')];
          assert.ok(outside(piece, site) <= reach, `${label}: ${outside(piece, site).toFixed(1)} m from its walls`);
          const top = piece.box[4] - site.frame.y;
          assert.ok(top > site.H * 0.8 && top < site.H + 5, `${label}: ${top.toFixed(1)} m high for ${site.H.toFixed(1)}`);
          assert.ok(piece.triangles < (detail ? 7000 : 2600), `${label}: ${piece.triangles} triangles`);
          continue;
        }
        const kind = kindOf(world, item.id);
        const out = outside(piece, site);
        assert.ok(out <= OVERHANG[kind], `${label} (${kind}, ${source}) reaches ${out.toFixed(2)} m outside`);
        const top = piece.box[4] - site.frame.y;
        assert.ok(top > Math.min(site.H * 0.45, 7), `${label}: only ${top.toFixed(1)} m high for ${site.H.toFixed(1)}`);
        assert.ok(top < site.H + 17, `${label}: ${top.toFixed(1)} m high for ${site.H.toFixed(1)}`);
        assert.ok(piece.box[1] < site.frame.y + 0.2, `${label} floats`);
        assert.ok(piece.triangles < 12000, `${label}: ${piece.triangles} triangles`);
        if (detail === 0) assert.ok(piece.triangles < 2600, `${label}: ${piece.triangles} triangles at LOD1`);
      }
    });
    assert.ok(n > 2, `${n} items`);
  });
}

test('data: no model reaches into a neighbour', { skip: !real }, async () => {
  const houses = [];
  const flag = 1 << real.ids.bldFlag.landmark;        // blocks of one landmark may join
  for (const key of real.tileSet) {
    const { bld } = await real.loadTile(...key.split('_').map(Number));
    for (let i = 0; i < bld.count; i++) {
      const ring = ringsOf(bld, i).rings[0];
      const [xs, zs] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
      houses.push({ key, bld, i, ring, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), y0: bld.base[i], y1: bld.eave[i] });
    }
  }
  await everyItem(real, (item, { build, site }, data) => {
    if (item.kind === 'boat') return;
    const { box, attributes: { position: { array: p } } } = make(build, site, 2);
    const near = houses.filter((h) => !(h.key === data.key && h.i === item.i) && !(h.bld.flags[h.i] & flag && h.bld.ref[h.i] === data.bld.ref[item.i]) && h.x0 < box[3] && h.x1 > box[0] && h.z0 < box[5] && h.z1 > box[2]);
    for (let v = 0; v < p.length; v += 3) {
      for (const h of near) {
        if (p[v + 1] < h.y0 || p[v + 1] > h.y1 - 0.05 || !inside(h.ring, p[v], p[v + 2])) continue;
        const deep = outlineDistance(h.ring, p[v], p[v + 2]);
        // Eaves and cornices may meet those of a house that shares the wall.
        assert.ok(deep < 1.05, `${item.id} ${item.key} is ${deep.toFixed(2)} m inside house ${h.i}`);
      }
    }
  });
});

test('data: no balcony of the hotel on the bay hangs over its neighbour', { skip: !real }, async () => {
  let seen = 0;
  await everyItem(real, (item, { build, site }, data) => {
    if (item.id !== 'hotel_bay') return;
    seen++;
    const p = make(build, site, 2).attributes.position.array;
    const others = Array.from({ length: data.bld.count }, (_, i) => i).filter((i) => i !== item.i).map((i) => ringsOf(data.bld, i).rings[0]);
    for (let v = 0; v < p.length; v += 3) assert.ok(!others.some((r) => inside(r, p[v], p[v + 2]) && outlineDistance(r, p[v], p[v + 2]) > 0.3), `vertex ${v / 3}`);
  });
  assert.equal(seen, 1);
});

test('data: the boat of a venue has its berth to itself once `ownsProp` is asked', { skip: !real }, async () => {
  const { propType } = real.ids;
  const hull = [];
  const boats = [];
  for (const key of real.tileSet) {
    const { props } = await real.loadTile(...key.split('_').map(Number));
    for (let i = 0; i < props.count; i++) {
      const at = [props.xz[2 * i], props.xz[2 * i + 1], props.heading[i]];
      if (props.type[i] === propType.boat) boats.push(at);
      else if (props.type[i] === propType.venueBoat) hull.push(at);
    }
  }
  assert.equal(hull.length, 1);
  const ring = ([x, z, turn], w, d) => rect(x, z, w, d, turn);
  const own = ring(hull[0], 3.9, 12);
  const meets = (b) => {                             // sampled every quarter of a metre
    for (let u = -1.5; u <= 1.5; u += 0.25) for (let v = -4.25; v <= 4.25; v += 0.25) if (inside(own, ...toWorld({ x: b[0], z: b[1], heading: b[2] }, u, v))) return true;
    return false;
  };
  const gone = boats.filter((b) => crossesBerth(real, ...b));
  assert.ok(gone.length <= 4, `${gone.length} boats make room, no more than have to`);
  assert.deepEqual(boats.filter((b) => meets(b) && !gone.includes(b)), []);
  assert.deepEqual(gone.filter((b) => Math.hypot(b[0] - hull[0][0], b[1] - hull[0][1]) > 9), []);
});

test('data: what is solid in a yard is where the model has it, on the ground, out of the way of every named point', { skip: !real }, async () => {
  let n = 0;
  await everyItem(real, (item, { build, site }) => {
    if (item.kind !== 'venue') return;
    const boxes = solidsOf(real, item.id);
    const p = make(build, site, 1).attributes.position.array;
    const v = venueOf(real, item.id);
    for (const [k, b] of boxes.entries()) {
      n++;
      const label = `${item.id} solid ${k}`;
      const frame = { x: b.x, z: b.z, heading: b.heading };
      const size = [0, 0, 0, 0];                     // how far the model goes to each side of the box, at most to its faces
      let top = -Infinity;
      for (let i = 0; i < p.length; i += 3) {
        const [x, z] = toLocal(frame, p[i], p[i + 2]);
        if (Math.abs(x) > b.w / 2 + 0.12 || Math.abs(z) > b.d / 2 + 0.12 || p[i + 1] < b.y - b.h / 2 - 0.5 || p[i + 1] > b.y + b.h / 2 + 0.4) continue;
        size[0] = Math.max(size[0], x); size[1] = Math.max(size[1], -x); size[2] = Math.max(size[2], z); size[3] = Math.max(size[3], -z);
        top = Math.max(top, p[i + 1]);
      }
      assert.ok(size[0] + size[1] > Math.min(b.w * 0.75, b.w - 0.1) && size[2] + size[3] > Math.min(b.d * 0.75, b.d - 0.1), `${label}: the model there is ${(size[0] + size[1]).toFixed(1)} by ${(size[2] + size[3]).toFixed(1)} m, the box ${b.w} by ${b.d}`);
      assert.ok(top > b.y + b.h / 2 - 0.35, `${label}: the box is higher than the model`);
      const g = real.heightAt(b.x, b.z);
      assert.ok(b.y - b.h / 2 < g + 0.35 && b.y + b.h / 2 > g, label + ' stands on the ground');
      for (const [name, q] of Object.entries(v.points)) {
        const [x, z] = toLocal(frame, q.x, q.z);
        const away = Math.hypot(Math.max(0, Math.abs(x) - b.w / 2), Math.max(0, Math.abs(z) - b.d / 2));
        assert.ok(away > 0.45, `${label} is ${away.toFixed(2)} m from ${name}`);
      }
      assert.ok(outsideBy(site.rings[0], ...toLocal(site.frame, b.x, b.z)) > 0, label + ' is in the open');
    }
  });
  assert.ok(n > 20, `${n} boxes`);
});

test('data: every landmark with records and every venue has a builder of its own', { skip: !real }, async () => {
  const seen = new Set();
  await everyItem(real, (item, { source }) => {
    seen.add(item.id);
    assert.equal(source, 'dedicated', item.id);
  });
  for (const id of real.places.anchors.id) if (id.startsWith('venue.')) assert.ok(seen.has(id), id + ' is drawn');
  for (const id of Object.keys(LANDMARKS)) assert.ok(seen.has(id), id + ' of the registry is in the data');
});

// Rectangle, turned rectangle, L, U, triangle: none of them known to any builder.
const turned = (ring, a) => ring.map(([x, z]) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)]);
const SHAPES = {
  rectangle: [[-15, -8], [-15, 8], [15, 8], [15, -8]],
  turned: turned([[-15, -8], [-15, 8], [15, 8], [15, -8]], 0.7),
  L: [[-16, -12], [-16, 12], [-4, 12], [-4, 0], [16, 0], [16, -12]],
  'turned L': turned([[-16, -12], [-16, 12], [-4, 12], [-4, 0], [16, 0], [16, -12]], -1.1),
  U: [[-20, -12], [-20, 12], [-10, 12], [-10, -2], [10, -2], [10, 12], [20, 12], [20, -12]],
  triangle: [[-14, -8], [0, 16], [14, -8]],
};

/** A site on sloping ground without a world. */
function invented(ring, H = 9) {
  const fit = fitFrame(ring, 0.4);
  const frame = { ...fit, y: 30 };
  const local = ring.map((p) => toLocal(frame, p[0], p[1]));
  const at = (x, z) => 0.6 + 0.03 * x - 0.02 * z;
  const g = local.map((p) => at(...p));
  return {
    frame, rings: [local], party: [local.map(() => 0)], w: fit.w, d: fit.d, H, base: 30, floors: 2, palette: 'white', seed: 7, tables: [],
    ground: { at, min: Math.min(...g), max: Math.max(...g) }, world: () => 0, landmark: () => null, light() {}, lights: [], enter() {}, free: () => true,
  };
}

test('builders of every kind and the generic one fit rectangles, turned ones, L, U and triangles', () => {
  for (const [shape, ring] of Object.entries(SHAPES)) {
    for (const [kind, build] of [...Object.entries(KINDS), ['generic', GENERIC]]) {
      const site = invented(ring);
      const piece = make(build, site, 2);
      const label = `${kind} on ${shape}`;
      sound(piece, label);
      const out = outside(piece, site);
      assert.ok(out <= (OVERHANG[kind] || 4.4), `${label} reaches ${out.toFixed(2)} m outside`);
    }
  }
});

test('fitFrame: size, centre and a front on the side nearest to the wish', () => {
  const ring = turned([[-15, -8], [-15, 8], [15, 8], [15, -8]], 0.3).map(([x, z]) => [x + 100, z - 40]);
  for (const heading of [0, 1, 2, 3, -1, -2.5]) {
    const f = fitFrame(ring, heading);
    assert.ok(Math.abs(f.x - 100) < 1e-6 && Math.abs(f.z + 40) < 1e-6);
    assert.deepEqual([f.w, f.d].map((v) => Math.round(v * 1e6) / 1e6).sort((a, b) => a - b), [16, 30]);
    const off = Math.abs(Math.atan2(Math.sin(f.heading - heading), Math.cos(f.heading - heading)));
    assert.ok(off <= Math.PI / 4 + 1e-9, `${off}`);
    for (const p of ring) {
      const [x, z] = toLocal(f, p[0], p[1]);
      assert.ok(Math.abs(x) <= f.w / 2 + 1e-6 && Math.abs(z) <= f.d / 2 + 1e-6);
    }
  }
});

test('registry: own builder, that of the kind, the generic one', () => {
  assert.equal(landmarkBuilder('casino', 'casino').source, 'dedicated');
  assert.deepEqual(landmarkBuilder('somewhere', 'fort'), { build: KINDS.fort, source: 'kind' });
  assert.deepEqual(landmarkBuilder('somewhere', 'cape'), { build: GENERIC, source: 'generic' });
  for (const [id, { build }] of Object.entries({ ...LANDMARKS, ...VENUES })) assert.equal(typeof build, 'function', id);
});

test('lighthouses: the near tower ends where the table says, which is where silhouette and beam are', { skip: !real }, async () => {
  const host = { farol_de_santa_marta: 'farol_de_santa_marta', farol_da_guia: 'farol_da_guia', forte_de_sao_bras: 'farol_do_cabo_raso' };
  const found = new Set();
  await everyItem(real, (item, { build, site }) => {
    const id = host[item.id];
    if (!id) return;
    const { landmarks } = real.places;
    const i = landmarks.index.get(id);
    const [x, z] = [landmarks.xz[2 * i], landmarks.xz[2 * i + 1]];
    const piece = make(build, site, 2);
    const p = piece.attributes.position.array;
    let top = -Infinity;
    for (let v = 0; v < p.length; v += 3) if (Math.hypot(p[v] - x, p[v + 2] - z) < 3) top = Math.max(top, p[v + 1]);
    const lamp = LIGHTS[id].top + LAMP;
    if (top < lamp - 5) return;                      // the keeper's house of Guia
    found.add(id);
    assert.ok(top > lamp + 1 && top < lamp + 6, `${id}: top ${top.toFixed(1)}, lamp ${lamp.toFixed(1)}`);
  });
  assert.deepEqual([...found].sort(), Object.keys(LIGHTS).sort());
});

test('signs: inside the atlas, none over another', () => {
  const list = Object.values(SIGNS).map((s) => s.px);
  for (const [i, [x, y, w, h]] of list.entries()) {
    assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS.w && y + h <= ATLAS.h);
    for (const [a, b, c, d] of list.slice(i + 1)) assert.ok(a >= x + w || a + c <= x || b >= y + h || b + d <= y);
  }
});
