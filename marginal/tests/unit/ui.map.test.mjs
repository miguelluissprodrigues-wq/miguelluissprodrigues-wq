/** The tile map: projection, scale, when the painted sheet is made again, and what the painter draws. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ChartView, scaleFor, staleness, ease } from '../../src/ui/chart/view.js';
import { INKS, Painter } from '../../src/ui/chart/painter.js';
import { onTape } from '../../src/ui/hud/tape.js';
import { needleAt } from '../../src/ui/index.js';
import { loadFromDisk } from '../lib/node-world.mjs';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

test('north up: east is right, south is down', () => {
  const v = new ChartView().set(100, 200, 2);
  assert.deepEqual(v.toMap(140, 200), [20, 0]);
  assert.deepEqual(v.toMap(100, 260), [0, 30]);
});

test('heading up: what lies ahead is up; the way back is exact', () => {
  for (const up of [0.4, 1.9, -2.7, Math.PI]) {
    const v = new ChartView().set(-50, 30, 1.5, up);
    const [x, y] = v.toMap(-50 + 30 * Math.sin(up), 30 - 30 * Math.cos(up));
    near(x, 0); near(y, -20);
    const [wx, wz] = v.toWorld(...v.toMap(12, -77));
    near(wx, 12); near(wz, -77);
  }
});

test('markers outside stick to the inner edge on their bearing', () => {
  const v = new ChartView().set(0, 0, 1);
  const out = v.toEdge(1000, -500, 10);
  assert.deepEqual(out, [90, -45, 1]);
  assert.deepEqual(v.toEdge(30, 40, 10), [30, 40, 0]);
});

test('the scale follows seat and speed', () => {
  assert.equal(scaleFor(false, 9), 1.5);
  assert.equal(scaleFor(true, 0), 2);
  assert.equal(scaleFor(true, 50 / 3.6), 2);
  near(scaleFor(true, 80 / 3.6), 3);
  near(scaleFor(true, -110 / 3.6), 4);
  assert.equal(scaleFor(true, 90), 4);
  let s = 2;
  for (let i = 0; i < 60; i++) s = ease(s, 4, 1 / 60);
  assert.ok(s > 3.9, 'there after a second: ' + s);
});

test('the sheet is painted again when it must be, and only then', () => {
  const sheet = { x: 0, z: 0, half: 432, scale: 2, version: 3 };
  const at = (x, z, scale = 2, version = 3) => staleness(sheet, { x, z, scale }, version, 100 * scale);
  assert.equal(staleness(null, { x: 0, z: 0, scale: 2 }, 0, 200), 'none');
  assert.equal(at(0, 0), '');
  assert.equal(at(120, 90), '');
  assert.equal(at(180, 0), 'moved');
  assert.equal(at(0, -180), 'moved');
  assert.equal(at(0, 0, 4.4), 'moved', 'the wider view would leave the sheet');
  assert.equal(at(0, 0, 2.6), 'scale', 'lines would be too thin');
  assert.equal(at(0, 0, 1.45), 'scale');
  assert.equal(at(0, 0, 2, 4), 'data');
  // Never late: as long as it is not called stale, the window lies on the sheet.
  for (let x = 0; x < 300; x += 7) for (const scale of [1.6, 2, 2.3]) if (!at(x, 0, scale)) assert.ok(x + 100 * scale <= sheet.half);
});

test('the heading tape shows 120° and keeps the rest at its ends', () => {
  near(onTape(0).x, 0);
  near(onTape(Math.PI / 6).x, 30 * 34 / 120);
  assert.equal(onTape(Math.PI / 6).side, 0);
  assert.equal(onTape(2).side, 1);
  assert.equal(onTape(-2).side, -1);
  assert.equal(onTape(2 * Math.PI + 0.1).side, 0);
  assert.ok(onTape(Math.PI).x <= 17);
});

test('the north mark goes round the frame', () => {
  assert.deepEqual(needleAt(0).map(Math.round), [108, 4]);
  assert.deepEqual(needleAt(Math.PI / 2).map(Math.round), [4, 108], 'driving east, north is left');
  assert.deepEqual(needleAt(Math.PI).map(Math.round), [108, 212]);
});

test('the painter draws sea, land, houses and streets in the inks of the chart, in slices', async () => {
  const world = await loadFromDisk();
  const inks = [];
  let points = 0;
  globalThis.Path2D = class { moveTo(x, z) { assert.ok(Number.isFinite(x) && Number.isFinite(z)); points++; } lineTo(x, z) { this.moveTo(x, z); } closePath() {} };
  const g = new Proxy({ canvas: { width: 400, height: 400 } }, {
    get: (o, k) => (k in o ? o[k] : k === 'fill' ? () => inks.push(o.fillStyle) : k === 'stroke' ? () => inks.push(o.strokeStyle) : k === 'fillRect' ? () => inks.push(o.fillStyle) : () => {}),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  const painter = new Painter(world);
  await painter.load();
  const a = world.anchor('spawn.default');
  const { ix, iz } = world.tileAt(a.x, a.z);
  const data = await world.loadTile(ix, iz);
  const tile = { x0: data.x0, z0: data.z0, x1: data.x1, z1: data.z1, data };
  let slices = 0; let most = 0; let before = 0;
  for (const _ of painter.paint(g, { x: a.x, z: a.z, halfX: 250, scale: 2, tiles: [tile] })) { slices++; most = Math.max(most, points - before); before = points; }
  assert.equal(inks[0], INKS.sea);
  for (const ink of ['land', 'house', 'road', 'casing', 'coast']) assert.ok(inks.includes(INKS[ink]), ink + ' is drawn');
  assert.ok(inks.indexOf(INKS.house) < inks.indexOf(INKS.casing) && inks.indexOf(INKS.casing) < inks.indexOf(INKS.road));
  assert.ok(slices > 5 && most < 6000, `${slices} slices, at most ${most} points`);
  delete globalThis.Path2D;
});
