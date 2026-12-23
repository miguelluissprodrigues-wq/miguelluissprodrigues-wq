/** Lanes and ways across junctions, and that nobody ever breaks a one-way street or a turn restriction on them. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { simRig } from '../lib/traffic-rig.mjs';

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
