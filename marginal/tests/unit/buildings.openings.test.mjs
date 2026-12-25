/** What fills the bays of a wall: shader and JavaScript agree; doors, shops, sheds, the kit around windows; the character of places. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { MeshBasicMaterial } from 'three';
import { loadFromDisk } from '../lib/node-world.mjs';
import {
  doorList, openingAt, openingGlsl, OPENING, openingsOf, placeShops, roomAt, ROOM_GLSL, secondTrade, shopAt, shopByte, SHOP_GLSL, shopRuns, WINDOWS,
} from '../../src/world/buildings/openings.js';
import { Batch } from '../../src/world/buildings/batch.js';
import { instancesOf, rollerUnit, shutterUnit, surroundUnit } from '../../src/world/buildings/kit.js';
import { placeFinder, tradeOf } from '../../src/world/buildings/character.js';
import { layoutRecord, recordSteps } from '../../src/world/buildings/builder.js';
import { FootprintGrid, massIndex, insideOuter } from '../../src/world/buildings/footprint.js';
import { palettes } from '../../src/world/buildings/palette.js';
import { ICONS, ROOM_PAINTERS, ROOMS, TILE_DESIGNS, TILE_PAINTERS, TRADES } from '../../src/world/buildings/pictures.js';
import { steps } from '../../src/world/buildings/details.js';
import { SOLID } from '../../src/world/buildings/shaders.js';
import { softClasses } from '../../src/world/buildings/furnish.js';
import { Writer } from '../../src/world/buildings/writer.js';

const world = await loadFromDisk();

/** Run a scalar GLSL function as JavaScript: types become `let`, built-ins are given. */
function asJs(source, name, globals = []) {
  const body = source.replace(/float (o\w+;)/g, 'let $1')
    .replace(/(?:void|float) (\w+)\(([^)]*)\)/g, (_, n, args) => `function ${n}(${args.replace(/float /g, '')})`).replace(/float (\w+ =)/g, 'let $1');
  return new Function('fract', 'mod', 'min', 'max', 'floor', `${body}; return (...a) => { const r = ${name}(...a); return ${globals.length ? `({ ${globals.join(', ')} })` : 'r'}; };`)(
    (v) => v - Math.floor(v), (a, b) => a - b * Math.floor(a / b), Math.min, Math.max, Math.floor);
}

test('the façade shader and openingAt fill every bay alike', () => {
  const rule = asJs(openingGlsl(world.ids.style), 'bRule', ['oKind', 'oW', 'oH', 'oSill', 'oFrame', 'oShutter', 'oShut', 'oBox']);
  const seen = new Map();
  let n = 0;
  for (const [style, table] of Object.entries(WINDOWS)) {
    if (style === 'blank') continue;
    for (let seed = 0; seed < 256; seed += 3) {
      const r = (k) => (Math.imul(seed * 31 + k * 977, 2654435761) >>> 8) % 1000 / 1000;
      const floors = 1 + Math.floor(r(1) * 7);
      const cols = 1 + Math.floor(r(2) * 8);
      const low = r(3) < 0.2 ? 1 : 0;
      const door = r(4) < 0.7 ? Math.floor(r(5) * cols) : -1;
      const garage = r(6) < 0.3 && cols > 1 ? (door + 1) % cols : -1;
      const shop = r(7) < 0.4;
      const balcony = r(8) < 0.5 ? { period: 1 + Math.floor(r(9) * 4), phase: Math.floor(r(10) * 3), run: 1 + Math.floor(r(11) * 3) } : null;
      const bay = Math.round((1.5 + 3 * r(12)) * 20) / 20;
      for (let storey = low; storey < floors; storey++) {
        const height = storey ? 2.9 : 3.4;
        for (let col = 0; col < cols; col++) {
          const g = rule(...table, world.ids.style[style], seed, bay, height, floors, col, storey, low, door < 0 ? 255 : door, garage + 1, shop ? 1 : 0,
            balcony ? balcony.period : 0, balcony ? balcony.phase : 0, balcony ? balcony.run : 0);
          const o = openingAt(style, seed, { bay, height, floors, col, storey, low, door, garage, shop, balcony });
          const label = `${style} seed ${seed} col ${col} storey ${storey}`;
          assert.equal(o.kind, g.oKind, label);
          for (const [a, b] of [[o.w, g.oW], [o.h, g.oH], [o.sill, g.oSill], [o.frame, g.oFrame], [o.shutter, g.oShutter]]) assert.ok(Math.abs(a - b) < 1e-9, label);
          assert.equal(o.shut, g.oShut > 0.5, label);
          assert.equal(o.box, g.oBox > 0.5, label);
          seen.set(o.kind, (seen.get(o.kind) || 0) + 1);
          n++;
        }
      }
    }
  }
  assert.ok(n > 10000);
  for (const kind of Object.values(OPENING)) assert.ok(seen.get(kind) > 50, `kind ${kind}: ${seen.get(kind)}`);
});

test('the shader and roomAt choose the same room', () => {
  const rule = asJs(ROOM_GLSL, 'bRoomAt');
  const all = new Set();
  for (let s = 0; s < 256; s += 5) for (let k = 0; k < 6; k++) for (let c = 0; c < 9; c++) {
    assert.equal(roomAt(s, k, c), rule(s, k, c));
    all.add(roomAt(s, k, c));
  }
  assert.equal(all.size, 3);
});

test('the shops of a panel: the shader reads from the bytes what placeShops decided', () => {
  const rule = asJs(SHOP_GLSL, 'bShopAt', ['oRun', 'oBays', 'oEntry', 'oTrade', 'oOpen']);
  const b = { floor0: 0 };
  const seen = { none: 0, first: 0, second: 0, closed: 0, moved: 0 };
  let runs = 0;
  for (let k = 0; k < 6000; k++) {
    const r = (j) => (Math.imul(k * 31 + j * 977 + 7, 2654435761) >>> 8) % 1000 / 1000;
    const n = 1 + Math.floor(r(1) * (k % 5 ? 9 : 60));
    const door = r(2) < 0.6 ? Math.floor(r(3) * n) : -1;
    const w = { n, bay: 3, start: 0.4, door, p: [0, 0], edge: { dx: 1, dz: 0, nx: 0, nz: 1 }, seed: Math.floor(r(4) * 256) };
    b.trade = k % TRADES.length;
    const [tilt, up] = [(r(5) - 0.5) * 0.3, (r(6) - 0.5) * 3];
    const ground = (x) => up + tilt * (x - 1.5 * n) + 0.2 * Math.sin(x);
    placeShops(b, w, ground, null);
    const code = shopByte(w);
    assert.ok(code >= 0 && code < 256);
    for (const s of w.shops) {
      const y = ground(0.4 + (s.door + 0.5) * 3);
      assert.ok(-y >= -0.3 && -y <= 1.02 && Math.abs(s.ground - y) < 1e-9, `door ${-y} m above the ground`);
      if (s.door !== s.c0 + (s.n >> 1)) seen.moved++;
      if (!s.open) seen.closed++;
      runs++;
    }
    for (let col = 0; col < n; col++) {
      const g = rule(code, door < 0 ? 255 : door, n, w.seed, b.trade, col);
      const s = shopAt(w, col);
      const label = JSON.stringify({ n, door, col, shops: w.shops });
      assert.equal(g.oBays > 0.5, !!s, label);
      seen[s ? (s.second ? 'second' : 'first') : 'none']++;
      if (s) assert.deepEqual([g.oRun, g.oBays, g.oEntry, g.oTrade, g.oOpen], [s.c0, s.n, s.door, s.trade, s.open ? 1 : 0], label);
    }
  }
  for (const [what, count] of Object.entries(seen)) assert.ok(count > 100, `${what}: ${count}`);
  assert.ok(Math.abs(seen.closed / runs - 0.18) < 0.04, `${seen.closed} of ${runs} shops are dark at night`);
});

test('a second shop is never a chemist, and nobody else hangs out the green cross', () => {
  for (let t = 0; t < TRADES.length; t++) {
    const s = TRADES[secondTrade(t)];
    assert.ok(s && s.word !== 'FARMÁCIA' && secondTrade(t) !== t, TRADES[t].word);
  }
  assert.deepEqual(TRADES.filter((t) => t.icon === 'cross').map((t) => t.word), ['FARMÁCIA']);
});

test('pictures: every trade has a room and an icon, nothing overflows its byte', () => {
  assert.equal(TILE_PAINTERS.length, TILE_DESIGNS);
  assert.equal(ROOM_PAINTERS.length, ROOMS);
  assert.ok(TRADES.length <= 40);                   // cells of the atlas, and six bits of a vertex byte
  for (const t of TRADES) assert.ok(t.room >= 4 && t.room < ROOMS && ICONS.includes(t.icon), t.word);
  assert.equal(TRADES[tradeOf(5, 'pharmacy')].word, 'FARMÁCIA');
  for (let s = 0; s < 500; s++) assert.notEqual(TRADES[tradeOf(s, null)].word, 'FARMÁCIA', 'chemists only where the data has one');
});

test('kit: unit meshes face outwards and stretch', () => {
  for (const [name, g] of Object.entries({ surround: surroundUnit(), shutter: shutterUnit(), roller: rollerUnit() })) {
    const { position, normal, aCorner } = g.attributes;
    // As the vertex shader does for a window of 1 × 1.6 m with a frame of 0.1 m, a leaf of 0.4 m.
    const at = (i) => {
      const c = [aCorner.getX(i), aCorner.getY(i), aCorner.getZ(i)];
      if (name === 'shutter') return [c[0] * (0.55 + position.getX(i) * 0.4), c[1] * 0.8 + position.getY(i), 0.015 + position.getZ(i)];
      return [position.getX(i) + c[0] * (0.5 + (c[2] > 0.5 ? 0.1 : 0)), position.getY(i) + c[1] * (0.8 + (c[2] > 0.5 && c[2] < 1.5 ? 0.1 : 0)), position.getZ(i)];
    };
    const index = g.index.array;
    for (let t = 0; t < index.length; t += 3) {
      const [p, q, r] = [0, 1, 2].map((k) => at(index[t + k]));
      const a = q.map((v, k) => v - p[k]);
      const b = r.map((v, k) => v - p[k]);
      const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const s = [normal.getX(index[t]), normal.getY(index[t]), normal.getZ(index[t])];
      assert.ok(n.reduce((sum, v, k) => sum + v * s[k], 0) > 0, `${name}: triangle ${t / 3} faces inwards`);
    }
  }
});

/** A site as `index.js` makes it, over the tiles given. */
function siteOf(w, bld) {
  const masses = massIndex(bld);
  const grid = new FootprintGrid(bld);
  const hit = {};
  return {
    world: w, palettes: palettes(w), placesNear: placeFinder(w), soft: softClasses(w),
    street: (x, z) => (w.roads.nearestEdge(x, z, { maxDist: 80 }, hit) ? hit : null),
    eaveAt(mass, x, z, self) {
      let e = NaN;
      for (const j of masses.get(mass) || []) if (j !== self && insideOuter(bld, j, x, z)) e = Number.isNaN(e) ? bld.eave[j] : Math.max(e, bld.eave[j]);
      return e;
    },
    other(x, z, self) {
      let e = NaN;
      grid.at(x, z, (j) => { if (j !== self && !(e >= bld.eave[j])) e = bld.eave[j]; });
      return e;
    },
  };
}

const root = new URL('../../data/', import.meta.url);
const real = await access(new URL('manifest.json', root)).then(() => loadFromDisk(root.pathname), () => null);

test('the real old town: tiled fronts, shops, doors on the walls; the suburb: sheds with doors, paving in gardens only', { skip: !real && 'no data/' }, async () => {
  const town = { azulejo: 0, dado: 0, shops: 0, doors: 0, houses: 0 };
  const flagged = { shop: 0, azulejo: 0 };
  {
    const at = real.tileAt(-100, 300);
    const { bld } = await real.loadTile(at.ix, at.iz);
    const site = siteOf(real, bld);
    for (let i = 0; i < bld.count; i++) {
      const { b, panels, shops, shed } = layoutRecord(site, bld, i);
      if (b.is.blank || b.kind.name === 'canopy') continue;
      town.houses++;
      if (bld.flags[i] & (1 << real.ids.bldFlag.shop)) flagged.shop++;
      if (bld.style[i] === real.ids.style.azulejo) flagged.azulejo++;
      if (b.style.name === 'azulejo') town.azulejo++;
      if (b.is.dado) town.dado++;
      if (shops.size) town.shops++;
      const doors = doorList(b, panels, shops, shed, (x, z) => real.heightAt(x, z));
      if (doors.some((d) => d.kind === 'door')) town.doors++;
      for (const d of doors) {
        assert.ok(Math.abs(Math.hypot(d.nx, d.nz) - 1) < 1e-6 && d.width > 0.4 && d.height > 1.5, JSON.stringify([d, b.eave - b.base, b.floors, b.floorH, b.groundH]));
        // On the outline: a hand's breadth before it is outside, behind it inside.
        assert.ok(!insideOuter(bld, i, d.x + d.nx * 0.05, d.z + d.nz * 0.05), `${i} ${d.kind}: outside`);
        assert.ok(insideOuter(bld, i, d.x - d.nx * 0.05, d.z - d.nz * 0.05), `${i} ${d.kind}: inside`);
      }
      for (const w of shops) for (const [c0, n] of shopRuns(w)) assert.ok(c0 >= 0 && c0 + n <= w.n && !(w.door >= c0 && w.door < c0 + n));
      const again = layoutRecord(site, bld, i);
      assert.equal(again.b.trade, b.trade);
      const kit = instancesOf(openingsOf(b, panels), b.style.name, [232, 228, 218], 7);
      for (const list of kit) for (const o of list) assert.ok(o.every(Number.isFinite));
    }
  }
  assert.ok(town.azulejo > flagged.azulejo * 1.3 && town.azulejo < town.houses * 0.5, JSON.stringify({ town, flagged }));
  assert.ok(town.shops > flagged.shop && town.shops < town.houses * 0.7, JSON.stringify({ town, flagged }));
  assert.ok(town.doors > town.houses * 0.8);

  const at = real.tileAt(-2380, -1650);
  const { bld } = await real.loadTile(at.ix, at.iz);
  const site = siteOf(real, bld);
  const full = { overhang: true, trim: true, balconies: true, chimneys: 2, clutter: true, posts: true, sheds: 2, apron: 2, things: true };
  let sheds = 0;
  let fronts = 0;
  let paved = 0;
  for (let i = 0; i < bld.count; i++) {
    const out = { wall: new Writer('wall'), solid: new Writer('solid'), shadow: new Writer('shadow'), bars: new Writer('solid') };
    let step;
    let b;
    for (const g = recordSteps(out, site, bld, i, full); !(step = g.next()).done;);
    b = step.value;
    if (b.is.annex && b.eave - b.base > 2) {
      sheds++;
      const { look } = { look: out.solid.data[out.solid.columns.aLook] };
      if (Array.from({ length: out.solid.n }, (_, v) => look[4 * v]).includes(SOLID.DOOR)) fronts++;
    }
    const look = out.solid.data[out.solid.columns.aLook];
    for (let v = 0; v < out.solid.n; v++) {
      if (look[4 * v] !== SOLID.PATH) continue;
      paved++;
      const [x, y, z] = out.solid.data[0].subarray(3 * v, 3 * v + 3);
      const h = real.heightAt(x, z);
      assert.ok(Math.abs(y - h) < 0.13, `paving at ${x}, ${z} is ${y - h} m above the ground`);
    }
    for (const w of [out.solid, out.bars]) {        // every triangle turns its front the way its normal says
      for (let t = 0; t < w.indices.length; t += 3) {
        const [p, q, r] = [...w.indices.view().subarray(t, t + 3)].map((v) => w.data[0].subarray(3 * v, 3 * v + 3));
        const [a, c] = [q, r].map((u) => [0, 1, 2].map((k) => u[k] - p[k]));
        const n = [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
        const m = w.data[1].subarray(4 * w.indices.view()[t], 4 * w.indices.view()[t] + 3);
        const l = Math.hypot(...n);
        if (l > 1e-3) assert.ok(n.reduce((s, v, k) => s + v * m[k], 0) > 60 * l, `type ${w.data[w.columns.aLook][4 * w.indices.view()[t]]}: normal ${m} against ${n}`);
      }
    }
    for (let v = 0; v < out.bars.n; v++) assert.ok([SOLID.BARS, SOLID.AERIAL, SOLID.WASHING].includes(out.bars.data[out.bars.columns.aLook][4 * v]));
  }
  assert.ok(sheds > 50 && fronts > sheds * 0.6, `${fronts} of ${sheds} sheds have a door`);
  assert.ok(paved > 10000, `${paved} vertices of paving`);
});

test('the whole map: people can reach the door of every shop, cars every garage; steps lead up to thresholds', { skip: !real && 'no data/' }, async () => {
  const count = { shop: 0, high: 0, second: 0, flights: 0 };
  const ground = (x, z) => real.heightAt(x, z);
  for (let iz = 0; iz < real.tilesZ; iz++) {
    for (let ix = 0; ix < real.tilesX; ix++) {
      const { bld } = await real.loadTile(ix, iz);
      if (!bld.count) continue;
      const site = siteOf(real, bld);
      for (let i = 0; i < bld.count; i++) {
        const { b, panels, shops, shed } = layoutRecord(site, bld, i);
        if (b.kind.name === 'canopy') continue;
        const label = `${ix}_${iz} #${i}`;
        const doors = doorList(b, panels, shops, shed, ground);
        if (b.style.name === 'glass') assert.equal(shops.size, 0, `${label}: shops in a curtain wall`);
        for (const d of doors) {
          const up = d.y - d.ground;
          if (d.kind === 'shop') {
            count.shop++;
            assert.ok(up >= -0.3 && up <= 1.02, `${label}: the door of a shop ${up.toFixed(2)} m above the ground`);
            if (up > 0.12) count.high++;
          } else if (d.kind === 'garage') assert.ok(up > -0.5 && up < 0.4, `${label}: a garage ${up.toFixed(2)} m above the ground`);
        }
        for (const w of shops) for (const s of w.shops) {
          if (!s.second) continue;
          count.second++;
          assert.notEqual(TRADES[s.trade].word, 'FARMÁCIA', label);
        }
        if (i % 7) continue;                        // steps: a part of the houses will do
        for (const full of [true, false]) {
          const out = { solid: new Writer('solid') };
          for (const w of panels) steps(out, b, w, full);
          const p = out.solid.data[0];
          for (const d of doors) {
            if (d.kind !== 'shop' && d.kind !== 'door') continue;
            if (d.y - d.ground <= 0.12) continue;
            count.flights++;
            const on = Array.from({ length: out.solid.n }, (_, v) => v).filter((v) => Math.abs(p[3 * v + 1] - d.y) < 0.01 && Math.hypot(p[3 * v] - d.x, p[3 * v + 2] - d.z) < 1.5);
            assert.ok(on.length >= 4, `${label}: no landing before a ${d.kind} ${(d.y - d.ground).toFixed(2)} m up`);
          }
        }
      }
    }
  }
  assert.ok(count.shop > 3000 && count.high > 200 && count.second > 200 && count.flights > 1000, JSON.stringify(count));
});

test('packed positions come back within millimetres', () => {
  const w = new Writer('shadow');
  const points = [];
  for (let k = 0; k < 300; k++) {
    const p = [3000 + (k * 37) % 180, 40 + (k % 23), -2000 - (k * 61) % 210].map(Math.fround);
    points.push(p);
    w.vertex(...p);
    if (k > 1) w.triangle(k - 2, k - 1, k);
  }
  const { attributes, origin, unit } = w.take(true);
  assert.equal(attributes.position.itemSize, 4);
  points.forEach((p, i) => p.forEach((v, k) => assert.ok(Math.abs(attributes.position.array[4 * i + k] * unit + origin[k] - v) < 0.003)));
});

test('no part of the work on the fullest tile takes long: between two yields, best of four passes', { skip: !real && 'no data/' }, async () => {
  const at = real.tileAt(-49, 215);
  const { bld } = await real.loadTile(at.ix, at.iz);
  const site = siteOf(real, bld);
  const high = { overhang: true, trim: true, steps: 2, balconies: true, chimneys: 2, clutter: true, posts: true, sheds: 2, apron: 2, things: true };
  function* build(batches) {
    const out = { wall: new Writer('wall'), solid: new Writer('solid'), shadow: new Writer('shadow'), bars: new Writer('solid') };
    for (let i = 0; i < bld.count; i++) {
      yield* recordSteps(out, site, bld, i, high);
      yield;
      for (const [k, w] of Object.entries(out)) {
        if (w.n < 8000 && i < bld.count - 1) continue;
        const piece = yield* w.takeSteps(true);
        yield;
        yield* batches[k].addSteps(piece);
        yield;
      }
    }
  }
  const best = [];
  for (let pass = 0; pass < 4; pass++) {
    const batches = Object.fromEntries(['wall', 'solid', 'shadow', 'bars'].map((k) => [k, new Batch(k, new MeshBasicMaterial(), { pieces: 64, vertices: 1200000, indices: 1900032 })]));
    for (const [name, b] of Object.entries(batches)) {          // the buffers are made with the first piece, behind the loading screen
      const w = new Writer(name === 'bars' ? 'solid' : name);
      for (let v = 0; v < 3; v++) w.vertex(v, v % 2, 0, [0, 1, 0], 0, 0, [0, 0, 0, 0], [0, 0, 0, 0], ...(name === 'wall' ? [[0, 0, 0, 0], [0, 0, 0, 0]] : []));
      w.triangle(0, 1, 2);
      for (const g = b.addSteps(w.take(true)); !g.next().done;);
    }
    let k = 0;
    for (const g = build(batches); ; k++) {
      const t = performance.now();
      const { done } = g.next();
      const d = performance.now() - t;
      best[k] = Math.min(best[k] ?? Infinity, d);
      if (done) break;
    }
    for (const b of Object.values(batches)) b.dispose();
  }
  const worst = Math.max(...best);
  console.log(`longest of ${best.length} parts: ${worst.toFixed(2)} ms`);
  assert.ok(worst < 4, `${worst} ms`);
});
