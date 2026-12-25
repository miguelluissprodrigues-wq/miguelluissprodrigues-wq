/**
 * Free roam in Node: places at the kerb on the map, and with real physics, vehicles and player the waiting car, a vehicle brought,
 * a change of vehicle at the wheel, saves of both forms. Input mapping, road spots and heights: player.logic, player.vehicle, below.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import createFreedrive, { PLACES, kerbSpots } from '../../src/dev/freedrive.js';
import { roadSpot, standHeight } from '../../src/player/index.js';
import { VEHICLES } from '../../src/content/vehicles.js';
import { loadFromDisk } from '../lib/node-world.mjs';
import { rig } from '../lib/physics-rig.mjs';
import { playerRig } from '../lib/player-rig.mjs';

const EAST = Math.PI / 2;
const real = existsSync(new URL('../../data/manifest.json', import.meta.url)) ? await loadFromDisk('data/') : null;
const skip = !real && 'data/ does not exist';
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

test('roadSpot: right-hand lane, permitted direction, deck or street by height', async () => {
  const r = await rig();
  const { world } = r;
  const near = (a, b, tol = 0.05) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);
  let s = roadSpot(world, 0, -240, EAST);
  near(s.heading, EAST);
  assert.ok(s.z > -249, 'eastbound traffic drives on the south side');
  s = roadSpot(world, 100, -249, -1.4);
  near(Math.abs(s.heading), EAST);
  assert.ok(s.heading < 0 && s.z < -250, 'westbound on the north side');
  // The one-way street 14 → 13 runs west whatever the car did.
  s = roadSpot(world, -60, -19, EAST);
  near(s.heading, -EAST);
  // Under and on the bridge.
  near(roadSpot(world, 300, -250, 0, 12.5).y, 12.5, 0.1);
  near(roadSpot(world, 300, -250, EAST, 19.5).y, 19.5);
  // Height only chooses between levels: it does not send the car to a far road that is as high.
  const far = roadSpot(world, 300, -250, EAST, 19.5);
  s = roadSpot(world, 0, -240, EAST, far.y);
  assert.ok(Math.hypot(s.x, s.z + 240) < 30, JSON.stringify(s));
  // Never at the very end of a road, where the world stops.
  assert.ok(roadSpot(world, -399, -250, EAST).x >= -394.01);
  r.done();
});

test('roadSpot: private plots only when there is no public road', async () => {
  const r = await rig();
  const { world } = r;
  const { roads } = world;
  const flagsAt = (s) => roads.edges.flags[roads.nearestEdge(s.x, s.z).edge];
  const closed = roads.flagMask('private', 'garage');
  assert.ok(flagsAt({ x: 40, z: 187.5 }) & closed, 'a private road is the nearest here');
  for (const y of [undefined, world.heightAt(40, 187.5)]) {
    const s = roadSpot(world, 40, 187.5, 0, y);
    assert.equal(flagsAt(s) & closed, 0, JSON.stringify(s));
  }
  // The aisle of the car park is no way out either.
  const { cls, vertStart, xz } = roads.edges;
  const aisle = cls.indexOf(world.ids.roadClass.parkingAisle);
  const v = vertStart[aisle + 1] - 1;
  const s = roadSpot(world, xz[2 * v], xz[2 * v + 1], 0);
  assert.notEqual(cls[roads.nearestEdge(s.x, s.z).edge], world.ids.roadClass.parkingAisle);
  // A world with nothing but private roads.
  const gated = Object.create(roads);
  gated.nearestEdge = (x, z, o, out) => (o && o.excludeFlags ? null : roads.nearestEdge(x, z, o, out));
  assert.ok(flagsAt(roadSpot({ roads: gated, ids: world.ids }, 40, 187.5, 0)) & closed);
  r.done();
});

test('standHeight: street, bridge deck, pier decks of any height', async () => {
  const r = await rig({ at: [300, -250] });
  const { physics, world } = r;
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.1, `${a} is not ${b}`);
  await r.go(300, -250);
  near(standHeight(physics, world, 300, -250), world.heightAt(300, -250));
  near(standHeight(physics, world, 300, -250, world.heightAt(300, -250)), world.heightAt(300, -250));
  near(standHeight(physics, world, 300, -250, 19.5), 19.5);
  const pier = world.anchor('meet.pier');
  await r.go(pier.x, pier.z);
  near(standHeight(physics, world, pier.x, pier.z), pier.y);
  // A deck of 8 m over the sea, higher than any in the fixture.
  let asked = null;
  const high = { groundAt: (x, z, y) => { asked = y; return y > 8 ? 8 : -5; } };
  assert.equal(standHeight(high, { heightAt: () => -5 }, 0, 0), 8, 'looked for from ' + asked);
  assert.equal(standHeight(high, { heightAt: () => -5 }, 0, 0, -5), 8, 'the ground height of a teleport is no wish');
  r.done();
});

/** What a kerb place promises, on any map. */
function checkKerbs(world, x, z, dims) {
  const { roads, ids } = world;
  const spots = kerbSpots(world, x, z, dims, { y: world.heightAt(x, z) });
  for (const s of spots) {
    const hit = roads.nearestEdge(s.x, s.z, { y: s.y });
    const { width, length, flags, cls } = roads.edges;
    // At a junction another edge may be the nearer one: then it is off that street altogether.
    if (Math.abs(hit.offset) + dims.width / 2 <= width[hit.edge] / 2 && hit.s > 1 && hit.s < length[hit.edge] - 1) {
      const dir = Math.cos(roads.pointAlong(hit.edge, hit.s)[2] - s.heading) > 0 ? 0 : 1;
      if (turn(roads.pointAlong(hit.edge, hit.s)[2] + dir * Math.PI, s.heading) < 0.2) assert.ok(roads.isPermitted(2 * hit.edge + dir), 'against a one-way street');
    }
    assert.equal(flags[hit.edge] & roads.flagMask('garage'), 0);
    assert.notEqual(cls[hit.edge], ids.roadClass.motorway);
  }
  return spots;
}

test('kerbSpots: beside the kerb, nose with the traffic, his side first, nothing at junctions and crossings', async () => {
  const r = await rig();
  const { world } = r;
  const { dims } = VEHICLES.hatch_a;
  // A two-way street, he stands on its south side.
  const spots = checkKerbs(world, 0, -240, dims);
  assert.ok(spots.length > 4);
  const [s] = spots;
  const hit = world.roads.nearestEdge(s.x, s.z);
  const half = world.roads.edges.width[hit.edge] / 2;
  assert.ok(Math.abs(Math.abs(hit.offset) + dims.width / 2 + 0.2 - half) < 0.05, `${hit.offset} of ${half}`);
  assert.ok(s.z > hit.z && turn(s.heading, EAST) < 0.2, 'on the south side, eastbound');
  const { edgeStart, s: at } = world.roads.crossings;
  for (const p of spots) {
    const h = world.roads.nearestEdge(p.x, p.z);
    for (let i = edgeStart[h.edge]; i < edgeStart[h.edge + 1]; i++) assert.ok(Math.abs(at[i] - h.s) > 7);
  }
  assert.deepEqual(spots.map((p) => p.score), spots.map((p) => p.score).sort((a, b) => a - b));
  r.done();
});

test('the real world: every place of the page exists, and all but a few have a kerb or bay for a hatchback', { skip }, () => {
  const { dims } = VEHICLES.hatch_a;
  for (const { id } of PLACES) assert.ok(real.anchor(id), id);
  const without = PLACES.filter(({ id, track }) => { const a = real.anchor(id); return !track && !checkKerbs(real, a.x, a.z, dims).length; }).map((p) => p.id);
  console.log('no street within reach:', without.join(' ') || 'none');
  assert.ok(without.length <= 6);
});

/** `playerRig` and free roam on top of it. */
async function roam({ saved, ...o } = {}) {
  const r = await playerRig(o);
  const { ctx } = r;
  const lines = [];
  ctx.game.shell = { page: (id, { rows }) => { r.rows = rows; return { remove() {} }; }, line: () => ({ set: (t) => lines.push(t), remove() {} }) };
  ctx.i18n ??= { register() {} };
  const system = createFreedrive(ctx);
  if (saved) system.deserialize(saved);
  system.init();
  ctx.systems.freedrive = system;
  ctx.events.emit('player:spawn', {});
  return { ...r, system, lines, frames(n, each) { for (let i = 0; i < n; i++) { system.fixedUpdate(1 / 60); r.go(1 / 60); system.update(1 / 60); each?.(); } }, quit() { system.dispose(); r.end(); } };
}
const gap = (v, p) => { const t = v.body.translation(); return Math.hypot(t.x - p.x, t.z - p.z); };

test('on foot a car waits within 15 m; he gets in without a crime and it is his', async () => {
  const r = await roam({ at: [0, -240] });
  const { system, player } = r;
  const car = system.waiting;
  assert.ok(car && player.state === 'foot' && system.car === null);
  assert.ok(gap(car, player.position) <= 15 && gap(car, player.position) > 1.5, `${gap(car, player.position)} m`);
  assert.equal(car.free, true);
  // Another one is brought: the first goes.
  const van = system.bring('van_a');
  r.frames(3);
  assert.deepEqual([van.type, car.alive, system.waiting === van], ['van_a', false, true]);
  player.enter(van, { now: true });
  r.frames(3);
  assert.equal(system.car, van);
  assert.equal(system.waiting, null);
  assert.equal(van.owner, 'player');
  assert.equal(r.heard('crime').length, 0);
  // One brought to him at the wheel does not touch the one he drives.
  const moto = system.bring('moto_a');
  r.frames(3);
  assert.ok(moto && van.alive && system.car === van);
  assert.throws(() => system.bring('spaceship'), RangeError);
  r.quit();
});

test('drive: at the wheel at once, another vehicle in place of this one', async () => {
  const r = await roam({ at: [0, -240] });
  const { system, player } = r;
  assert.equal(r.cmd['freedrive.state'](), null);
  const unused = system.waiting;
  r.cmd['freedrive.reset']();
  r.frames(3);
  assert.deepEqual([unused.alive, system.waiting], [false, null], 'the one that waited does not stay behind');
  const first = system.car;
  const s = r.cmd['freedrive.state']();
  assert.equal(first.type, 'hatch_a');
  assert.ok(s.upright > 0.95 && s.id === first.id && s.onGround >= 3, JSON.stringify(s));
  assert.ok(world_dist(r, s) < 4, 'on a road');
  r.cmd['freedrive.vehicle']('bus_a');
  r.frames(6);
  const t = r.cmd['freedrive.state']();
  assert.deepEqual([t.type, first.alive, player.state], ['bus_a', false, 'vehicle']);
  assert.ok(Math.hypot(t.x - s.x, t.z - s.z) < 1 && turn(t.heading, s.heading) < 0.1);
  r.quit();
});
const world_dist = (r, s) => r.ctx.world.roads.nearestEdge(s.x, s.z).dist;

test('saves: the waiting car comes back where it stood; the old form puts him at its wheel', async () => {
  const r = await roam({ at: [0, -240] });
  r.system.bring('classic_a');
  r.frames(30);
  const part = JSON.parse(JSON.stringify(r.system.serialize()));
  assert.equal(part.v, 2);
  r.quit();
  const again = await roam({ at: [0, -240], saved: part });
  assert.equal(again.system.waiting.type, 'classic_a');
  assert.ok(Math.abs(gap(again.system.waiting, part.gift)) < 0.3);
  assert.ok(turn(part.gift.heading, again.system.serialize().gift.heading) < 0.05);
  again.quit();

  const old = await roam({ at: [0, -248], saved: { v: 1, type: 'van_a', color: 0x123456, view: 1 } });
  old.frames(3);
  assert.deepEqual([old.player.state, old.system.car.type, old.system.car.color, old.system.waiting], ['vehicle', 'van_a', 0x123456, null]);
  old.quit();
  assert.throws(() => createFreedrive(r.ctx).deserialize({ v: 9 }), /version 9/);
});

test('every place of the page on the real map: a car waits, a motorcycle can be brought, and whoever walks away stays on the ground', { skip }, async () => {
  for (const { id, track } of PLACES) {
    const a = real.anchor(id);
    const r = await roam({ given: real, at: [a.x, a.z], heading: a.heading });
    const { system, player, lines, cmd } = r;
    r.frames(2);
    // `player:spawn` looks for a car within 15 m; a jump looks as far as the page does. He asked for nothing: nothing is refused.
    assert.ok(!lines.some((l) => l.includes('noRoom')), `${id}: ${lines}`);
    assert.ok(system.waiting ?? system.bring('hatch_a', { ground: track }), `${id}: no car, ${lines}`);
    assert.ok(system.bring('moto_a'), id + ': no motorcycle');
    if (id === 'meet.view_parede') assert.match(lines.at(-1), /above/, 'on the road above him');
    let worst = 0; let where = null; let metres = 0;
    for (let k = 0; k < 12; k++) {
      const h = (k * Math.PI) / 6;
      cmd['player.place'](a.x, a.z, h, a.y);
      r.walk(Math.sin(h), -Math.cos(h));
      const from = { ...player.position };
      r.frames(60 * 8, () => {
        const p = player.position;
        const under = real.heightAt(p.x, p.z) - p.y;
        if (player.phase !== 'swim' && under > worst) { worst = under; where = [k, p.x.toFixed(1), p.z.toFixed(1)]; }
      });
      r.input.axes.moveX = r.input.axes.moveY = 0;
      metres += Math.hypot(player.position.x - from.x, player.position.z - from.z);
    }
    console.log(`${id}: ${metres.toFixed(0)} m on foot, at most ${worst.toFixed(2)} m under the ground, ${JSON.stringify(cmd['freedrive.scene']())}`);
    assert.ok(worst < 0.12, `${id}: ${worst.toFixed(2)} m under the ground at ${where}`);
    assert.equal(cmd['freedrive.scene']().lifts, 0, id + ': the walker keeps himself on the ground, the net of free roam had nothing to do');
    r.quit();
  }
});
