/** The fixture makes sense as a place: roads, paths and anchors are free of what stands in the world. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFromDisk } from '../lib/node-world.mjs';
import { buildDeckMesh } from '../../src/world/data/index.js';
import * as C from '../../tools/fixture/content.mjs';

const world = await loadFromDisk();
const paths = await world.loadPaths();
const { classes, roads } = world;
const tiles = [];
for (const [ix, iz] of [[0, 0], [1, 0], [0, 1]]) tiles.push(await world.loadTile(ix, iz));
const WALK_CLEAR = 0.6;                              // a pedestrian's 0.3 m radius (DESIGN 6.3) and as much again

function segmentDistance(x, z, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
/** Distance to the centreline of edge e of a graph. */
function toEdge(graph, e, x, z) {
  const { vertStart, xz } = graph.edges;
  let d = Infinity;
  for (let v = vertStart[e]; v < vertStart[e + 1] - 1; v++) d = Math.min(d, segmentDistance(x, z, xz[2 * v], xz[2 * v + 1], xz[2 * v + 2], xz[2 * v + 3]));
  return d;
}
/** Metres to the nearest carriageway at ground level but `own`'s (negative on one), and its edge. */
function toCarriageway(x, z, own = -1) {
  let best = { d: Infinity, e: -1 };
  for (let e = 0; e < roads.edges.count; e++) {
    if (e === own) continue;
    const d = toEdge(roads, e, x, z) - roads.edges.width[e] / 2;
    if (roads.edges.level[e] === 0 && d < best.d) best = { d, e };
  }
  return best;
}
/** Metres to the nearest junction area: the disc of the widest half-width at a node of degree 3, the roundabout. */
function toJunction(x, z) {
  let d = Math.hypot(x - C.RING.x, z - C.RING.z) - C.RING_SURFACE.outer;
  C.NODES.forEach(([nx, nz], n) => {
    const at = C.EDGES.filter((e) => e.a === n || e.b === n);
    if (at.length >= 3) d = Math.min(d, Math.hypot(x - nx, z - nz) - Math.max(...at.map((e) => e.width)) / 2);
  });
  return d;
}
const atGround = (s, i) => Math.abs(s.y[i] - world.heightAt(s.xz[2 * i], s.xz[2 * i + 1])) < 0.05;
/** A rectangle by centre, half extents and heading; its local z axis points along the heading. */
const box = (x, z, hx, hz, heading) => ({ x, z, hx, hz, c: Math.cos(heading), s: Math.sin(heading) });
function toBox(b, x, z) {
  const [dx, dz] = [x - b.x, z - b.z];
  return Math.hypot(Math.max(0, Math.abs(dx * b.c + dz * b.s) - b.hx), Math.max(0, Math.abs(dx * b.s - dz * b.c) - b.hz));
}
function* outline(b) {
  for (let u = -1; u <= 1; u += 0.25) for (let v = -1; v <= 1; v += 0.25) yield [b.x + b.c * b.hx * u + b.s * b.hz * v, b.z + b.s * b.hx * u - b.c * b.hz * v];
}

/** Solid things that stand on the ground: `{ name, distance(x, z) }`; `raised`: those on decks. */
const posts = [];
const slots = [];
const raised = [];
const walls = [];
const houses = [];
for (const t of tiles) {
  const { props, trees, parking, barriers, bld } = t;
  for (let i = 0; i < props.count; i++) {
    const type = classes.propType[props.type[i]];
    if (!type.solid) continue;
    const [x, z] = props.xz.slice(2 * i, 2 * i + 2);
    const b = box(x, z, type.shape === 'box' ? type.hx : 0, type.shape === 'box' ? type.hz : 0, props.heading[i]);
    (atGround(props, i) ? posts : raised).push({ name: `${type.name} (${x.toFixed(1)}, ${z.toFixed(1)})`, type: type.name, x, z, b, r: type.r, distance: (px, pz) => toBox(b, px, pz) - type.r });
  }
  for (let i = 0; i < trees.count; i++) {
    const s = classes.treeSpecies[trees.species[i]];
    if (!s.solid) continue;
    const [x, z] = trees.xz.slice(2 * i, 2 * i + 2);
    const r = s.trunkR * trees.scale[i];
    posts.push({ name: `${s.name} (${x.toFixed(1)}, ${z.toFixed(1)})`, type: 'tree', x, z, b: box(x, z, 0, 0, 0), r, distance: (px, pz) => Math.hypot(px - x, pz - z) - r });
  }
  for (let i = 0; i < parking.count; i++) {
    const k = classes.parkingKind[parking.kind[i]];
    const [x, z] = parking.xz.slice(2 * i, 2 * i + 2);
    const b = box(x, z, k.width / 2, k.length / 2, parking.heading[i]);
    (atGround(parking, i) ? slots : raised).push({ name: `${k.name} slot (${x.toFixed(1)}, ${z.toFixed(1)})`, b, distance: (px, pz) => toBox(b, px, pz) });
  }
  for (let i = 0; i < barriers.count; i++) {
    const type = classes.barrierType[barriers.type[i]];
    for (let v = barriers.vertStart[i]; v < barriers.vertStart[i + 1] - 1; v++) {
      const s = Array.from(barriers.xz.slice(2 * v, 2 * v + 4));
      walls.push({ name: `${type.name} (${s})`, s, half: type.thickness / 2, distance: (x, z) => segmentDistance(x, z, ...s) - type.thickness / 2 });
    }
  }
  for (let i = 0; i < bld.count; i++) {
    if (!classes.buildingKind[bld.kind[i]].solid) continue;
    const rings = [];
    for (let r = bld.ringStart[i]; r < bld.ringStart[i + 1]; r++) rings.push(Array.from(bld.xz.slice(2 * bld.vertStart[r], 2 * bld.vertStart[r + 1])));
    const inside = (x, z) => rings.reduce((odd, r) => {
      for (let k = 0, j = r.length - 2; k < r.length; j = k, k += 2) {
        if ((r[k + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[k]) * (z - r[k + 1])) / (r[j + 1] - r[k + 1]) + r[k]) odd = !odd;
      }
      return odd;
    }, false);
    const distance = (x, z) => (inside(x, z) ? 0 : Math.min(...rings.flatMap((r) => r.map((_, k) => (k & 1 ? Infinity : segmentDistance(x, z, r[k], r[k + 1], r[(k + 2) % r.length], r[(k + 3) % r.length]))))));
    houses.push({ name: `building of mass ${bld.mass[i]}`, inside, distance });
  }
}

/** Corners and middle of a band across a road edge. */
function* band(e, s0, s1, o0, o1) {
  for (const s of [s0, s1]) for (const o of [o0, (o0 + o1) / 2, o1]) yield roads.pointAlong(e, s, undefined, o);
}
/** Half the width of the widest road at a node. */
const halfWidthAt = (n) => Math.max(...C.EDGES.filter((e) => e.a === n || e.b === n).map((e) => e.width)) / 2;

test('control records, stop lines and give-way lines lie before the junction, 2 m clear of the crossing road', () => {
  const { controls } = roads;
  const setback = (de, s) => (de & 1 ? s : roads.edges.length[de >> 1] - s);
  assert.equal(controls.count, C.CONTROLS.length);
  const stops = new Map();                           // directed edge → s of the record or signal line
  for (let i = 0; i < controls.count; i++) {
    const de = controls.de[i];
    const e = de >> 1;
    stops.set(de, controls.s[i]);
    assert.ok(Math.abs(setback(de, controls.s[i]) - halfWidthAt(roads.endNode(de)) - C.CONTROL_SETBACK) < 0.051, `directed edge ${de}`);
    // The whole front of a vehicle that stops there.
    const half = roads.edges.width[e] / 2;
    for (const [x, z] of band(e, controls.s[i], controls.s[i], -half, half)) {
      const { d, e: other } = toCarriageway(x, z, e);
      assert.ok(d >= C.CONTROL_SETBACK - 0.01, `directed edge ${de}: ${d.toFixed(2)} m before the carriageway of edge ${other}`);
      assert.ok(toJunction(x, z) >= C.CONTROL_SETBACK - 0.01, `directed edge ${de}: in a junction`);
    }
  }
  const { stopLine, giveWayLine } = world.ids.markType;
  let painted = 0;
  for (const { marks } of tiles) {
    for (let i = 0; i < marks.count; i++) {
      if (marks.type[i] !== stopLine && marks.type[i] !== giveWayLine) continue;
      painted++;
      const de = 2 * marks.edge[i] + marks.dir[i];
      const [near, far] = marks.dir[i] ? [marks.s1[i], marks.s0[i]] : [marks.s0[i], marks.s1[i]];
      const signal = roads.edges.ctl[de] === world.ids.control.signal;
      if (signal) assert.ok(setback(de, near) >= halfWidthAt(roads.endNode(de)) + C.CONTROL_SETBACK - 0.01, `signal line of ${de}`);
      else assert.ok(Math.abs(near - stops.get(de)) < 1e-3, `line of ${de} at its record`);
      for (const [x, z] of band(marks.edge[i], near, far, marks.o0[i], marks.o1[i])) {
        assert.ok(toCarriageway(x, z, marks.edge[i]).d >= 0.9 && toJunction(x, z) >= 0.9, `line of ${de} reaches the junction`);
      }
    }
  }
  assert.equal(painted, controls.count + 4, 'one per record and per approach of the signal junction');
});

test('crossing records and zebras lie outside every junction and on each other', () => {
  const zebras = C.MARKS.filter((m) => m.type === 'zebra');
  assert.equal(zebras.length, roads.crossings.count);
  for (let i = 0; i < roads.crossings.count; i++) {
    const [e, s] = [roads.crossings.edge[i], roads.crossings.s[i]];
    const m = zebras.find((z) => z.edge === e && Math.abs((z.s0 + z.s1) / 2 - s) < 0.01);
    assert.ok(m, `crossing ${i} has its zebra`);
    for (const [x, z] of band(e, m.s0, m.s1, m.o0, m.o1)) assert.ok(toJunction(x, z) >= 2 && toCarriageway(x, z, e).d >= 2, `crossing ${i}`);
  }
});

test('control signs are clear of every carriageway and junction, beside their own approach', () => {
  const signs = posts.filter((p) => /^sign(Stop|GiveWay)$/.test(p.type));
  assert.equal(signs.length, C.CONTROLS.length);
  for (const [de, s, kind] of C.CONTROLS) {
    const e = de >> 1;
    const back = de & 1;
    const own = signs.filter((p) => p.type === (kind === 'stop' ? 'signStop' : 'signGiveWay')).map((p) => {
      const [x, z, h] = roads.pointAlong(e, s);
      const travel = h + (back ? Math.PI : 0);
      const [dx, dz] = [p.x - x, p.z - z];
      return { p, right: dx * Math.cos(travel) + dz * Math.sin(travel), before: -(dx * Math.sin(travel) - dz * Math.cos(travel)) };
    }).filter((q) => Math.abs(q.right - roads.edges.width[e] / 2 - 0.6) < 0.08 && q.before > -0.1 && q.before < 12);
    assert.equal(own.length, 1, `directed edge ${de}`);
  }
  for (const p of signs) {
    const { d, e } = toCarriageway(p.x, p.z);
    assert.ok(d >= 0.55, `${p.name}: ${d.toFixed(2)} m from the carriageway of edge ${e}`);
    assert.ok(toJunction(p.x, p.z) >= 0.55, `${p.name}: in a junction`);
  }
});

test('no post, trunk, parked car, wall or building stands on a carriageway', () => {
  for (const p of posts) for (const [x, z] of outline(p.b)) assert.ok(toCarriageway(x, z).d - p.r > 0 || (p.type === 'lampDouble'), p.name);
  for (const p of slots) for (const [x, z] of outline(p.b)) assert.ok(toCarriageway(x, z).d > -1e-3, `${p.name} takes a lane of edge ${toCarriageway(x, z).e}`);
  for (const w of walls) {
    const [ax, az, bx, bz] = w.s;
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.1);
    for (let k = 0; k <= n; k++) {
      const { d, e } = toCarriageway(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
      assert.ok(d > -1e-3, `${w.name} reaches ${(-d).toFixed(2)} m into edge ${e}`);
    }
  }
  for (const h of houses) {
    for (let e = 0; e < roads.edges.count; e++) {
      for (let s = 0; s <= roads.edges.length[e]; s += 1) {
        const [x, z] = roads.pointAlong(e, s);
        assert.ok(h.distance(x, z) >= roads.edges.width[e] / 2, `${h.name} on edge ${e}`);
      }
    }
  }
});

test('barriers: enclosures are closed loops, the retaining wall is cut at z = -350', () => {
  for (const type of ['gardenWall', 'fence']) {
    for (const b of C.BARRIERS.filter((r) => r.type === type)) assert.deepEqual(b.line[0], b.line.at(-1), type);
  }
  const pieces = [];
  const { barriers } = tiles[0];
  for (let q = 0; q < 4; q++) {
    for (let i = barriers.qStart[q]; i < barriers.qStart[q + 1]; i++) {
      if (classes.barrierType[barriers.type[i]].name !== 'retainingWall') continue;
      const zs = Array.from(barriers.xz.slice(2 * barriers.vertStart[i], 2 * barriers.vertStart[i + 1])).filter((_, k) => k & 1);
      pieces.push({ q, from: Math.min(...zs), to: Math.max(...zs) });
    }
  }
  assert.deepEqual(pieces, [{ q: 0, from: -356, to: -350 }, { q: 2, from: -350, to: -310 }]);
});

test('paths: nothing solid within 0.6 m of a walking line, nothing on a crossing', () => {
  const { crossing } = world.ids.pathKind;
  const solids = [...posts, ...slots, ...raised, ...walls, ...houses];
  let crossings = 0;
  for (let e = 0; e < paths.edges.count; e++) {
    const L = paths.edges.length[e];
    for (let k = 0, n = Math.ceil(L / 0.1); k <= n; k++) {
      const [x, z] = paths.pointAlong(e, (L * k) / n);
      for (const o of solids) assert.ok(o.distance(x, z) >= WALK_CLEAR - 0.01, `path edge ${e} at ${x.toFixed(1)}, ${z.toFixed(1)}: ${o.name} is ${o.distance(x, z).toFixed(2)} m away`);
    }
    if (paths.edges.kind[e] !== crossing) continue;
    // The crossing with its two waiting areas: the width of the zebra, 1.5 m beyond both ends of the edge.
    crossings++;
    const zebra = C.MARKS.find((m) => m.type === 'zebra' && Math.abs((m.s0 + m.s1) / 2 - roads.crossings.s[paths.edges.ref[e]]) < 0.01);
    const [ax, az, h] = paths.pointAlong(e, 0);
    for (let s = -1.5; s <= L + 1.5; s += 0.1) {
      for (let o = (zebra.s0 - zebra.s1) / 2; o <= (zebra.s1 - zebra.s0) / 2; o += 0.1) {
        const [x, z] = [ax + Math.sin(h) * s + Math.cos(h) * o, az - Math.cos(h) * s + Math.sin(h) * o];
        for (const p of posts) assert.ok(p.distance(x, z) > 0, `${p.name} stands on the crossing of path edge ${e}`);
      }
    }
  }
  assert.equal(crossings, roads.crossings.count);
});

test('spawn, respawn and meet anchors have 2 m of clear ground', () => {
  const a = world.places.anchors;
  const wanted = a.id.filter((id) => /^(respawn|spawn|meet)\./.test(id));
  assert.equal(wanted.length, 7);
  for (const id of wanted) {
    const { x, z } = world.anchor(id);
    for (const o of [...posts, ...slots, ...walls, ...houses]) assert.ok(o.distance(x, z) >= 2, `${id}: ${o.name} is ${o.distance(x, z).toFixed(2)} m away`);
  }
});

test('under the bridge only the lower street is painted', () => {
  const { asphalt } = world.ids.surface;
  for (const x of [287, 290, 294, 306, 310, 313]) assert.notEqual(world.surfaceAt(x, -250), asphalt, `bank at x = ${x}`);
  for (const [x, z] of [[300, -250], [298, -252], [283, -250], [317, -250]]) assert.equal(world.surfaceAt(x, z), asphalt, `${x}, ${z}`);
});

test('the steps of paths.json lie on the flights that buildDeckMesh builds', () => {
  const treads = [];
  for (const t of tiles) {
    for (let i = 0; i < t.decks.count; i++) {
      if (classes.deckKind[t.decks.kind[i]].name !== 'foot') continue;
      const { positions: p, indices, groups: { ends } } = buildDeckMesh(t, i, world);
      for (let k = ends.start; k < ends.start + ends.count; k += 3) {
        const v = [0, 1, 2].map((n) => Array.from(p.slice(3 * indices[k + n], 3 * indices[k + n] + 3)));
        if (Math.max(...v.map((q) => q[1])) - Math.min(...v.map((q) => q[1])) > 1e-3) continue;               // not level
        treads.push({ y: v[0][1], z0: Math.min(...v.map((q) => q[2])), z1: Math.max(...v.map((q) => q[2])) });
      }
    }
  }
  const { steps } = world.ids.pathKind;
  let flights = 0;
  for (let e = 0; e < paths.edges.count; e++) {
    if (paths.edges.kind[e] !== steps) continue;
    flights++;
    const L = paths.edges.length[e];
    for (let s = 0.05; s < L - 0.05; s += 0.1) {
      const [x, z] = paths.pointAlong(e, s);
      assert.equal(x, -60);
      const under = treads.filter((t) => z >= t.z0 - 1e-3 && z <= t.z1 + 1e-3).map((t) => t.y);
      const gap = paths.heightAlong(e, s) - Math.max(...under);
      assert.ok(gap > -0.12 && gap < 0.2, `edge ${e}, z ${z.toFixed(2)}: ${gap.toFixed(2)} m off the tread`);
    }
    // One end is the deck, the other the ground just past the last tread.
    const ends = [0, L].map((s) => ({ y: paths.heightAlong(e, s), at: paths.pointAlong(e, s) })).sort((a, b) => a.y - b.y);
    assert.ok(Math.abs(ends[0].y - world.heightAt(ends[0].at[0], ends[0].at[1])) < 0.06, 'foot of the flight on the ground');
    assert.ok(Math.abs(ends[1].y - 6.2) < 1e-4);
    const far = ends[0].at[1] < 160 ? Math.min(...treads.map((t) => t.z0)) : Math.max(...treads.map((t) => t.z1));
    assert.ok(Math.abs(far - ends[0].at[1]) < 0.06, `the flight ends at ${far}`);
  }
  assert.equal(flights, 2);
});
