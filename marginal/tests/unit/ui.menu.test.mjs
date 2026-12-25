/** The menus have no dead ends: from every entry every other one can be reached, and every page leads back. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTIONS, directionOf, reach, step } from '../../src/ui/menu/focus.js';
import { createPages } from '../../src/ui/menu/pages.js';

test('every entry reaches every other, in one and in several columns, whichever way they are read', () => {
  for (let n = 1; n <= 14; n++) for (const columns of [1, 2, 3, 5]) for (const flow of ['column', 'row']) for (let i = 0; i < n; i++) {
    assert.equal(reach(n, i, { columns, flow }).size, n, `${n} entries, ${columns} ${flow}, from ${i}`);
    for (const d of DIRECTIONS) {
      const j = step(n, i, d, { columns, flow });
      assert.ok(Number.isInteger(j) && j >= 0 && j < n);
    }
  }
});

test('one column: up and down go round, left and right are free for the controls', () => {
  assert.equal(step(5, 4, 'down'), 0);
  assert.equal(step(5, 0, 'up'), 4);
  assert.equal(step(5, 2, 'left'), 2);
  assert.equal(step(5, 2, 'right'), 2);
});

test('two columns filled downwards: sideways changes the column', () => {
  const o = { columns: 2, flow: 'column' };
  assert.equal(step(9, 1, 'right', o), 6);
  assert.equal(step(9, 6, 'left', o), 1);
  assert.equal(step(9, 4, 'right', o), 8, 'the last column is short');
  assert.equal(step(9, 6, 'right', o), 6);
  assert.equal(step(9, 4, 'down', o), 5);
});

test('menu actions as directions', () => {
  for (const [a, d] of [['menuUp', 'up'], ['menuDown', 'down'], ['menuLeft', 'left'], ['menuRight', 'right']]) assert.equal(directionOf((x) => x === a), d);
  assert.equal(directionOf(() => false), null);
});

test('every page can be built, on every device, and its rows are of known kinds with unique ids', () => {
  const store = new Map();
  const systems = {
    traffic: {}, audio: {}, radio: { station: 'off', stations: () => [{ id: 'a', name: 'A' }], tune() {}, audition() {} },
  };
  for (const device of ['kbm', 'gamepad', 'touch']) for (const title of [false, true]) {
    const host = {
      title, foreign: () => new Map([['audio', { id: 'audio', title: 'audio.title', rows: () => [] }]]), rebuild() {}, language() {}, quality() {}, back() {}, quit() {}, nowPlaying() {}, chartPage() {},
      ctx: {
        systems, t: (k) => k, i18n: { lang: 'en' }, flags: { touch: device === 'touch', mobile: device === 'touch' }, input: { device }, storage: { available: true },
        config: { quality: 'low', get: (k, d) => store.get(k) ?? d, set: (k, v) => store.set(k, v) }, game: { shell: { overlay: { visible: false } } },
      },
    };
    globalThis.document = { fullscreenEnabled: true, fullscreenElement: null };
    const pages = createPages(host);
    const kinds = new Set(['action', 'choice', 'list', 'toggle', 'range', 'link', 'text', 'figure', 'keys', 'pick']);
    for (const [name, make] of Object.entries(pages)) {
      const page = make();
      assert.equal(page.id, name);
      const rows = page.rows();
      assert.ok(rows.length, name);
      const ids = rows.map((r) => r.id || r.key.split('.').pop());
      assert.equal(new Set(ids).size, ids.length, `${name}: ${ids}`);
      for (const r of rows) {
        assert.ok(kinds.has(r.type), `${name}: ${r.type}`);
        if (r.type === 'link') assert.equal(typeof r.page().rows, 'function');
        if (r.options && r.get) assert.ok(r.options().some((o) => o.value === r.get()), `${name}.${r.id}: ${r.get()} is one of its options`);
        if (r.type === 'range') assert.ok(r.get() >= r.min && r.get() <= r.max && typeof r.format(r.get()) === 'string');
      }
    }
    // The settings that core's own pages had are all here.
    const all = [...pages.settings().rows(), ...pages.picture().rows(), ...pages.handling().rows()].map((r) => r.id);
    for (const id of ['language', 'quality', 'saver', 'look', 'invert', 'traffic', ...(device === 'touch' ? ['scheme', 'steer', 'size', 'left'] : []), ...(title ? [] : ['report'])]) assert.ok(all.includes(id), id);
    assert.equal(all.includes('assist'), device !== 'touch', 'steering help where there are keys');
    delete globalThis.document;
  }
});
