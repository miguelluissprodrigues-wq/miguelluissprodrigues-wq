/** The public calls of flora that take lists from others, and the vehicles that press the grass down. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Vector4 } from 'three';
import { checkPlants } from '../../src/world/flora/checks.js';
import create from '../../src/world/flora/index.js';
import { pressVehicles } from '../../src/world/flora/press.js';
import { plantTypes, rowOf } from '../../src/world/flora/species.js';

const manifest = JSON.parse(await readFile(new URL('../fixtures/world/manifest.json', import.meta.url), 'utf8'));
const plants = plantTypes(manifest.classes.treeSpecies);
const car = (x, z, more = {}) => ({ object3D: { position: { x, y: 0, z } }, ...more });
const places = () => [0, 1, 2, 3].map(() => new Vector4(9, 9, 9, 9));
const at = (list, n) => list.slice(0, n).map((v) => [v.x, v.y]);

test('the four nearest vehicles press the grass, whatever their order in the list', () => {
  const list = [car(12, 0), car(-13, 0), car(0, 14), car(0, -15), car(4, 0), car(0, 6), car(500, 0)];
  const value = places();
  assert.equal(pressVehicles(value, 0, list, 0, 0, 21), 4);
  assert.deepEqual(at(value, 4), [[4, 0], [0, 6], [12, 0], [-13, 0]]);
  assert.deepEqual(value.map((v) => [v.z, v.w]), Array(4).fill([2.5, 1]));
  assert.equal(pressVehicles(places(), 0, [...list].reverse(), 0, 0, 21), 4);
  const other = places();
  pressVehicles(other, 0, [...list].reverse(), 0, 0, 21);
  assert.deepEqual(at(other, 4), at(value, 4));
});

test("the player's own vehicle is always among them, and what press() named keeps its places", () => {
  const list = [car(1, 0), car(2, 0), car(3, 0), car(4, 0), car(15, 0, { followed: true })];
  const value = places();
  pressVehicles(value, 0, list, 0, 0, 21);
  assert.deepEqual(at(value, 4), [[15, 0], [1, 0], [2, 0], [3, 0]]);
  const given = places();
  assert.equal(pressVehicles(given, 3, list, 0, 0, 21), 4);
  assert.deepEqual(at(given, 4), [[9, 9], [9, 9], [9, 9], [15, 0]]);
  assert.equal(pressVehicles(places(), 4, list, 0, 0, 21), 4, 'no place left');
  assert.equal(pressVehicles(places(), 0, [{}, { object3D: null }, car(30, 0)], 0, 0, 21), 0);
});

test('press(): wrong entries throw at the call and name what is wrong; the former list stays', () => {
  const flora = create({});
  flora.press([{ x: 1, z: 2, r: 3 }]);
  flora.press(null);
  for (const [list, error, text] of [
    [[null], TypeError, /list\[0\] is null/], [[{ x: 1, z: 1, r: 1 }, { x: 1 }], TypeError, /list\[1\]\.z is undefined/], [[{ x: NaN, z: 1, r: 1 }], TypeError, /\.x is NaN/],
    [{ x: 1, z: 1, r: 1 }, TypeError, /must be an array/], [[{ x: 1, z: 1, r: 0 }], RangeError, /\.r is 0/], [[{ x: 1, z: 1, r: 1, strength: NaN }], RangeError, /strength is NaN/],
  ]) assert.throws(() => flora.press(list), (e) => e instanceof error && text.test(e.message), text.source);
});

test('plant(): the same, and any whole variant is one of the species', () => {
  const ok = { type: 'plane', x: 1, z: 2 };
  checkPlants(null, plants);
  checkPlants([ok, { ...ok, y: 0, scale: 2, turn: -4, variant: -1, tint: 1 }], plants);
  for (const [entry, error, text] of [
    [null, TypeError, /list\[0\] is null/], [{ ...ok, type: 'baobab' }, RangeError, /baobab/], [{ ...ok, type: 'constructor' }, RangeError, /constructor/], [{ type: 'plane', z: 1 }, TypeError, /\.x is undefined/],
    [{ ...ok, x: NaN }, TypeError, /\.x is NaN/], [{ ...ok, scale: 0 }, RangeError, /scale is 0/], [{ ...ok, tint: 7 }, RangeError, /tint is 7/], [{ ...ok, variant: 0.5 }, RangeError, /variant is 0.5/],
  ]) assert.throws(() => checkPlants([entry], plants), (e) => e instanceof error && text.test(e.message), text.source);
  assert.throws(() => checkPlants(ok, plants), /must be an array/);
  const plane = plants.types[plants.id.plane];
  assert.deepEqual([-3, -2, -1, 0, 1, 2].map((v) => rowOf(plane, v) - plane.base), [1, 0, 1, 0, 1, 0]);
});
