/** Lanes and ways across junctions, and that nobody ever breaks a one-way street or a turn restriction on them. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { simRig, specOf } from '../lib/traffic-rig.mjs';

const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
const r = await simRig();
const { world, net } = r;
const { roads } = world;
const P = [0, 0, 0, 0]; const Q = [0, 0, 0, 0];

function* lanesOf(n, w) {
  for (let de = 0; de < 2 * w.roads.edges.count; de++) for (let k = 0; k < w.roads.laneCount(de); k++) { const l = net.lane(de, k); if (l) yield l; }
}

test('lanes keep to the right of the middle and on the carriageway', () => {
  let n = 0;
  for (const lane of lanesOf(net, world)) {
    const e = lane.edge; const half = roads.edges.width[e] / 2;
    const both = !(roads.edges.flags[e] & net.flags.oneway) && !lane.narrow && roads.edges.lanesF[e] === roads.edges.lanesB[e];      // of three lanes one is the middle
    for (let s = 1; s < lane.len; s += 5) {
      lane.track.at(s, P);
      const hit = roads.nearestEdge(P[0], P[1], { maxDist: half + 1 }, {});
      if (!hit || hit.edge !== e) continue;
      const off = lane.de & 1 ? -hit.offset : hit.offset;
      assert.ok(Math.abs(off) <= half - 0.8, `edge ${e} at ${s}: ${off} of ${half}`);
      if (both && !lane.zones.some((z) => s > z.u0 - 5 && s < z.u1 + 5)) assert.ok(off > 0.4, `edge ${e}, direction ${lane.de & 1}: ${off} is not on the right`);
      n++;
    }
  }
  assert.ok(n > 500);
});

test('ways across a junction join the lanes without a step or a kink', () => {
  let n = 0;
  for (const lane of lanesOf(net, world)) {
    for (const m of net.movesOf(lane)) {
      for (const [a, sa, b, sb] of [[lane.track, lane.len, m.track, 0], [m.track, m.len, m.to.track, 0]]) {
        a.at(sa, P); b.at(sb, Q);
        assert.ok(Math.hypot(P[0] - Q[0], P[1] - Q[1]) < 0.05, 'step');
        assert.ok(P[2] * Q[2] + P[3] * Q[3] > 0.85, 'kink');
      }
      n++;
    }
  }
  assert.ok(n > 20);
});

function walk(rig, start, steps) {
  const { roads: g } = rig.world; let lane = start; let done = 0;
  for (; done < steps; done++) {
    const moves = rig.net.movesOf(lane);
    if (!moves.length) break;
    const m = moves[Math.floor(rig.random() * moves.length)];
    let from = lane.de;
    for (const to of [...m.via, m.to.de]) {
      assert.ok(g.isPermitted(to), `${from} → ${to} against a one-way street`);
      assert.equal(g.endNode(from), g.startNode(to)); assert.ok(g.turnAllowed(from, to), `${from} → ${to} is forbidden`);
      assert.notEqual(to, from ^ 1, 'turned on the spot');
      from = to;
    }
    assert.ok(!(g.edges.flags[m.to.edge] & rig.net.flags.no), 'private, unpaved or circuit');
    lane = m.to;
  }
  return done;
}

test('10 000 random steps respect one-way streets and turn restrictions: fixture', () => {
  let left = 10000; const all = [...lanesOf(net, world)];
  while (left > 0) left -= walk(r, all[Math.floor(r.random() * all.length)], left) || 1;
});

test('10 000 random steps respect one-way streets and turn restrictions: real town', { skip: !existsSync(DATA + 'manifest.json') }, async () => {
  const t = await simRig({ root: DATA, at: [100, -100], reach: 500 });
  const g = t.world.roads; let steps = 0; let banned = 0;
  // Start before restrictions too, so that they are met.
  const starts = []; const { edges } = g;
  for (let de = 0; de < 2 * edges.count; de++) if (t.net.alive[de] && !t.net.interior[de >> 1]) {
    starts.push(de);
    const n = g.endNode(de);
    for (let i = t.net.armStart[n]; i < t.net.armStart[n + 1]; i++) { const to = t.net.arms[i]; if (to !== (de ^ 1) && g.isPermitted(to) && !g.turnAllowed(de, to)) { banned++; steps += walk(t, t.net.lane(de, 0), 3); break; } }
  }
  assert.ok(banned > 50, `${banned} approaches with a restriction`);
  while (steps < 10000) steps += walk(t, t.net.lane(starts[Math.floor(t.random() * starts.length)], 0), 200) || 1;
});

test('a junction worked out in slices is the same as one worked out at once, also when a lane is made anew meanwhile', async () => {
  const known = (n) => [...n.lanes.values()].filter((l) => l.moves).map((l) => [l.de, l.k, l.moves.map((m) => [m.to.de, m.to.k, m.hold, m.extra, m.sweeps, [...m.conf.values()].filter(Boolean).map((c) => c.map((v) => Math.round(v * 1e4))).sort().join()])]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const [a, b, c] = [(await simRig()).net, (await simRig()).net, (await simRig()).net];
  let slices = 0; let again = 0;
  for (const root of new Set(a.cluster)) {
    a.open(a.clusterOf(root));
    const cb = b.clusterOf(root);
    for (const steps = b.openSteps(cb); !steps.next().done; slices++) if (slices % 7 === 3) { b.open(cb); assert.ok(cb.open, 'somebody could not wait'); }
    assert.ok(cb.open);
    const cc = c.clusterOf(root); const steps = c.openSteps(cc); steps.next();
    for (const node of cc.nodes) for (let i = c.armStart[node]; i < c.armStart[node + 1] && again < 40; i++) { c.stale.add(c.arms[i] >> 1); again++; }
    c.refresh();
    while (!steps.next().done);
    assert.ok(cc.open);
    for (const node of cc.nodes) for (let i = c.armStart[node]; i < c.armStart[node + 1]; i++) for (let k = 0; k < 4; k++) for (const m of c.lanes.get((c.arms[i] ^ 1) * 4 + k)?.moves ?? []) assert.equal(c.lanes.get(m.to.de * 4 + m.to.k), m.to);
  }
  assert.ok(slices > 50);
  assert.deepEqual(known(b), known(a));
});

test('real map: buses and minibuses stay out of the street whose bend they would cut, near (112, 250); cars drive there; almost no other street is closed to them', { skip: !existsSync(DATA + 'manifest.json') }, async () => {
  const { net, sim } = await simRig({ root: DATA, at: [112, 235], reach: 200 }); const de = 2326; const lane = net.lane(de, 0); const dims = (t) => specOf(t).dims;
  assert.ok(net.overrun(lane, dims('bus_a')) > 1.5 && !net.fits(lane, dims('bus_a')) && !net.fits(lane, dims('minibus_a'))); assert.ok(net.fits(lane, dims('sedan_a')) && net.fits(lane, dims('van_a')));
  const moves = []; for (let d = 0; d < net.alive.length && moves.length < 2; d++) if (net.alive[d] && net.roads.endNode(d) === net.roads.startNode(de)) for (const m of net.movesOf(net.lane(d, 0))) if (m.to === lane) moves.push(m); assert.ok(moves.length, 'streets lead there');
  for (const m of moves) for (const [type, open] of [['bus_a', false], ['minibus_a', false], ['sedan_a', true]]) { const spec = specOf(type); assert.equal(sim._weight({ spec, large: spec.dims.length > 5.8, big: spec.dims.length > 7, segs: [], rounds: 0 }, m, false) > 0, open, type); }
  let closed = 0; let n = 0; for (let e = 0; e < net.roads.edges.length.length; e += 3) for (const d of [2 * e, 2 * e + 1]) { if (!net.alive[d] || net.weight[net.roads.edges.cls[e]] < 0.5) continue; const l = net.lane(d, 0); if (!l) continue; n++; if (!net.fits(l, dims('bus_a'))) closed++; }
  console.log(`${closed} of ${n} lanes closed to a bus`); assert.ok(closed < 0.01 * n);
});

test('real map: the lanes keep clear of whoever is parked on the carriageway, a taxi rank and motorcycles too', { skip: !existsSync(DATA + 'manifest.json') }, async () => {
  const at = { taxi: [1147, -430], moto: [-2017, 152] };
  for (const [kind, place] of Object.entries(at)) {
    const m = await simRig({ root: DATA, at: place, reach: 300 }); let n = 0;
    const t = m.world.tileAt(...place); const { parking } = m.world.getTile(t.ix, t.iz);
    for (let i = 0; i < parking.count; i++) {
      const [x, z] = [parking.xz[2 * i], parking.xz[2 * i + 1]];
      if (parking.kind[i] !== m.world.ids.parkingKind[kind] || Math.hypot(x - place[0], z - place[1]) > 25) continue;
      for (const e of m.world.roads.edgesNear(x, z, 6)) for (const de of [2 * e, 2 * e + 1]) {
        const l = m.net.lane(de, 0); if (!l) continue;
        l.track.project(x, z, l.len / 2, l.len, P); if (P[0] < 5 || P[0] > l.len - 5) continue;
        n++; assert.ok(Math.abs(P[1]) > 2.3, `${kind} at ${x}, ${z}: ${P[1]} m from the line of ${de}`);
      }
    }
    assert.ok(n > 1, `${n} ${kind} slots`);
  }
});
