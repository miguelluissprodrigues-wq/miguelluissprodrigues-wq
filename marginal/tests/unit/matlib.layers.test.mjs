/** The shared material library: which layers a tier has, what it takes, and that all systems hold one and the same copy. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { RenderTarget } from 'three';
import { LAYERS, bytes, layerSize, layout } from '../../src/gfx/matlib/layers.js';
import { acquireMatlib } from '../../src/gfx/matlib/index.js';

test('every tier draws its own layers, and every name leads to one of them', () => {
  assert.equal(new Set(LAYERS.map((l) => l.name)).size, LAYERS.length);
  for (const low of [true, false]) {
    const { index, drawn } = layout(low);
    assert.deepEqual(Object.keys(index).sort(), LAYERS.map((l) => l.name).sort());
    drawn.forEach((k, i) => assert.equal(index[LAYERS[k].name], i));
    for (const { name, low: own, as } of LAYERS) {
      if (low && own === false) {
        assert.ok(!drawn.some((k) => LAYERS[k].name === name), `${name} is not drawn on Low`);
        assert.ok(drawn.some((k) => LAYERS[k].name === as), `${as} stands in for ${name}`);
        assert.equal(index[name], index[as]);
      }
    }
  }
  assert.equal(layout(false).drawn.length, LAYERS.length);
});

test('memory: every layer with its mips', () => {
  for (const low of [true, false]) {
    let sum = 0;
    for (let s = layerSize(low); s >= 1; s /= 2) sum += 4 * s * s;
    const { length } = layout(low).drawn;
    assert.ok(Math.abs(bytes(low) - sum * length) < 4 * length, `${bytes(low)} of ${sum * length}`);
  }
});

/** A `ctx` as core has it, and one of its own for every system, as `src/core/systems.js` makes them. */
function core(quality) {
  const tracked = new Map();
  const ctx = {
    config: { quality }, tracked, jobs: 0, renderer: {},
    gfx: { track: (k, v) => tracked.set(k, v), untrack: (k) => tracked.delete(k) },
    scheduler: { add() { ctx.jobs++; return Promise.resolve(); } },
  };
  return { ctx, system: () => Object.create(ctx, { events: { value: {} } }) };
}

test('two systems hold the same texture; it lives until the last one lets go', (t) => {
  const { ctx, system } = core('high');
  const a = acquireMatlib(system());
  const b = acquireMatlib(system());
  assert.equal(a.texture, b.texture);
  assert.equal(a.uniforms.uMatlib, b.uniforms.uMatlib);
  assert.equal(ctx.jobs, 1, 'drawn once');
  assert.deepEqual([...ctx.tracked], [['matlib', bytes(false)]]);
  let freed = 0;
  const { dispose } = RenderTarget.prototype;
  t.mock.method(RenderTarget.prototype, 'dispose', function count() {
    if (this.texture === a.texture) freed++;
    dispose.call(this);
  });
  a.release();
  a.release();                                      // twice does no harm to the other
  assert.equal(freed, 0);
  assert.equal(ctx.tracked.get('matlib'), bytes(false), 'still accounted for');
  b.release();
  assert.equal(freed, 1);
  assert.equal(ctx.tracked.size, 0);
  const c = acquireMatlib(system());
  assert.notEqual(c.texture, a.texture, 'drawn again');
  c.release();
});

test('Low has another one; both count while both live', () => {
  const { ctx, system } = core('low');
  const a = acquireMatlib(system());
  ctx.config.quality = 'medium';
  const b = acquireMatlib(system());
  ctx.config.quality = 'ultra';
  const c = acquireMatlib(system());
  assert.notEqual(a.texture, b.texture);
  assert.equal(b.texture, c.texture);
  assert.equal(ctx.tracked.get('matlib'), bytes(true) + bytes(false));
  a.release();
  assert.equal(ctx.tracked.get('matlib'), bytes(false));
  b.release();
  c.release();
  assert.equal(ctx.tracked.size, 0);
  assert.notEqual(acquireMatlib(core('low').system()).texture, a.texture, 'another game, another library');
});

test('unknown layers are refused, inherited names too', () => {
  const lib = acquireMatlib(core('high').system());
  assert.equal(lib.layer('asphalt'), 0);
  for (const name of ['lava', 'toString', 'constructor', '__proto__', 'hasOwnProperty', '', undefined]) {
    assert.throws(() => lib.layer(name), RangeError, String(name));
  }
});
