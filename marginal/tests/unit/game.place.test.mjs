/** The height of a deck survives a teleport and a save, so that nobody lands in the street below. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../../src/core/game.js';

function make() {
  const events = [];
  const ctx = {
    world: { heightAt: () => 12, bounds: { xMin: -10, xMax: 10, zMin: -10, zMax: 10 } },
    stream: { setFocus() {}, settlePlayable: async () => {}, settle: async () => {} },
    systems: {}, time: { paused: false },
    events: { emit: (type, payload) => events.push([type, payload]) },
  };
  return { game: new Game(ctx, {}), moves: () => events.filter(([t]) => t === 'game:teleport').map(([, p]) => p) };
}

test('teleport carries the height it is given, else the ground', async () => {
  const { game, moves } = make();
  await game.teleport(1, 2, 3);
  await game.teleport(1, 2, 3, 19.5);
  assert.deepEqual(moves(), [{ x: 1, y: 12, z: 2, heading: 3 }, { x: 1, y: 19.5, z: 2, heading: 3 }]);
  await assert.rejects(game.teleport(1, 2, 3, NaN), TypeError);
  await assert.rejects(game.teleport(NaN, 2), TypeError);
});

test('the save keeps the height of the subject when it has one', () => {
  const { game } = make();
  const trip = (subject) => {
    game.setSubject(() => subject);
    return game.savedStart(JSON.parse(JSON.stringify(game.buildSave())));
  };
  assert.deepEqual(trip({ x: 1, y: 19.5, z: 2, heading: 3 }), { x: 1, y: 19.5, z: 2, heading: 3 });
  assert.deepEqual(trip({ x: 1, z: 2, heading: 3 }), { x: 1, z: 2, heading: 3 });
});
