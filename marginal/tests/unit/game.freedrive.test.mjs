/** The helpers of `freedrive`, in Node: input mapping, the way back to a road, heights, camera framing. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { driveInput, framing, roadSpot, standHeight } from '../../src/dev/freedrive.js';
import { VEHICLES } from '../../src/content/vehicles.js';
import { rig } from '../lib/physics-rig.mjs';

const EAST = Math.PI / 2;

test('driveInput: brake becomes reverse at a standstill, throttle brakes a rolling-back car', () => {
  const input = (gas, brake, steer = 0, hand = false) => ({
    axis: (n) => ({ throttle: gas, brake, steer })[n], down: (n) => n === 'handbrake' && hand,
  });
  const map = (i, speed) => { const o = driveInput(i, speed); return [o.throttle, o.brake, o.steer, o.handbrake]; };
  assert.deepEqual(map(input(1, 0, -0.5), 10), [1, 0, -0.5, 0]);
  assert.deepEqual(map(input(0, 0.8), 10), [0, 0.8, 0, 0]);
  assert.deepEqual(map(input(0, 0.8), 0.2), [-0.8, 0, 0, 0]);
  assert.deepEqual(map(input(0, 1), -5), [-1, 0, 0, 0]);
  assert.deepEqual(map(input(1, 0), -5), [0, 1, 0, 0]);
  assert.deepEqual(map(input(1, 1, 0, true), 0), [1, 1, 0, 1]);
});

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

test('framing: the whole vehicle is in the picture, a bus from further off than a scooter', () => {
  const distance = (id, view) => framing(VEHICLES[id].dims, view).distance;
  for (const id of Object.keys(VEHICLES)) {
    const { length } = VEHICLES[id].dims;
    for (const view of [0, 1, 2]) assert.ok(distance(id, view) > length / 2 + 1.5, `${id}, view ${view}: ${distance(id, view)} m`);
  }
  assert.ok(distance('bus_a', 0) > 12 && distance('scooter_a', 0) < 6 && Math.abs(distance('hatch_a', 0) - 7.5) < 0.5);
});
