/** Ways across junctions far away are let go, and come back the same. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { simRig } from '../lib/traffic-rig.mjs';

/** What a driver knows of a junction. */
const known = (net, lane) => net.movesOf(lane).map((m) => { net.open(m.cluster); return [m.to.de, m.to.k, m.len, m.hold, m.extra, m.sweeps, m.track.minRadius, [...m.conf.values()].map((c) => (c ? c.map((v) => Math.round(v * 1e6)).join() : '-')).sort().join('|')]; });

test('junctions out of reach are let go; the lanes stay; whoever comes back finds the same ways', async () => {
  const { net, world } = await simRig(); const lanes = [];
  for (let de = 0; de < 2 * world.roads.edges.count; de++) for (let k = 0; k < world.roads.laneCount(de); k++) { const l = net.lane(de, k); if (l && net.movesOf(l).length) lanes.push(l); }
  const before = lanes.map((l) => JSON.stringify(known(net, l))); const open = [...net.clusters.values()].filter((c) => c.open).length; assert.ok(open > 5);
  const one = lanes[0].to; assert.equal(net.forget(one.x, one.z, 1e5), 0, 'all in reach'); assert.equal(net.forget(one.x + 1e5, one.z, 5000), open); assert.ok(lanes.every((l) => l.moves === null || l.moves.length));
  assert.ok(lanes.filter((l) => l.moves).length < lanes.length / 10); assert.ok(lanes.every((l) => net.lane(l.de, l.k) === l), 'the same lanes');
  lanes.forEach((l, i) => assert.equal(JSON.stringify(known(net, l)), before[i], `lane ${l.de}`));
});

test('a junction that somebody uses, or is about to, stays; traffic goes on past what was forgotten', async () => {
  const r = await simRig({ seed: 5 }); r.fill(25, ['hatch_a', 'van_a', 'bus_a']); let kept = 0; let gone = 0;
  r.run(40, (sim, i) => {
    if (i % 60) return true;
    const used = new Set(sim.agents.flatMap((a) => a.segs.filter((p) => p.seg.kind === 'move').map((p) => p.seg)));
    gone += r.net.forget(1e6, 1e6, 10);                      // everywhere is far away
    for (const m of used) { kept++; assert.ok(m.cluster.open && m.from.moves.includes(m), 'the way under a driver is still the one'); }
    return true;
  });
  assert.ok(kept > 100 && gone > 0, `${kept} ${gone}`); assert.ok(r.sim.agents.some((a) => a.v > 2), 'they drive');
});
