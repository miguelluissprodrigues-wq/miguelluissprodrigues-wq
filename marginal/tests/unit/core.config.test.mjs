import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Config, RenderScaler, TIERS, TIER_KNOBS, autoTier, initialTier, pixelRatio,
} from '../../src/core/config.js';
import { EventBus } from '../../src/core/events.js';
import { createStorage } from '../../src/core/storage.js';

test('pixel ratio is the smallest of device, cap and pixel budget, times the render scale', () => {
  const high = { maxPixelRatio: 1.5, maxPixels: 2.3e6 };
  assert.equal(pixelRatio({ device: 1, ...high, w: 800, h: 600 }), 1);
  assert.equal(pixelRatio({ device: 3, ...high, w: 800, h: 600 }), 1.5);
  const big = pixelRatio({ device: 2, ...high, w: 1920, h: 1080 });
  assert.ok(Math.abs(big * big * 1920 * 1080 - 2.3e6) < 1);
  assert.equal(pixelRatio({ device: 1, ...high, w: 800, h: 600, renderScale: 0.6 }), 0.6);
});

test('initial tier', () => {
  assert.equal(initialTier({ touch: false, mobile: false, gpu: 'ANGLE (Vulkan, SwiftShader)' }), 'low');
  assert.equal(initialTier({ touch: true, mobile: false, gpu: 'x' }), 'low');
  assert.equal(initialTier({ touch: false, mobile: false, gpu: 'Some GPU' }), 'medium');
});

test('auto-tier steps one tier at a time and never picks ultra', () => {
  assert.equal(autoTier('medium', 40, 0.6), 'low');
  assert.equal(autoTier('low', 60, 0.6), 'low');
  assert.equal(autoTier('medium', 16.7, 1), 'high');
  assert.equal(autoTier('medium', 16.7, 0.9), 'medium');
  assert.equal(autoTier('high', 16.7, 1), 'high');
  assert.equal(autoTier('high', 22, 1), 'high');
});

test('render scale: 0.1 steps, at most one per 2 s, within 0.6…1, no fast flapping', () => {
  const s = new RenderScaler();
  let changes = 0;
  let last = 1;
  let lastAt = -10;
  const play = (ms, seconds) => {
    for (let t = 0; t < seconds; t += ms / 1000) {
      clock += ms / 1000;
      const v = s.frame(ms / 1000);
      if (v !== last) {
        assert.ok(Math.abs(Math.abs(v - last) - 0.1) < 1e-9);
        assert.ok(clock - lastAt > 1.99);
        lastAt = clock;
        last = v;
        changes++;
      }
    }
  };
  let clock = 0;
  play(30, 30);
  assert.equal(last, 0.6);
  assert.equal(changes, 4);
  play(16.6, 60);
  assert.equal(last, 1);
  // A machine that holds 60 at 0.9 only: tries again ever more rarely.
  changes = 0;
  for (let i = 0; i < 60; i++) play(last > 0.95 ? 25 : 16.6, 5);
  assert.ok(changes < 24, 'changes ' + changes);
});

test('config: settings persist, quality change is announced, knobs follow', () => {
  const map = new Map();
  const open = () => ({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) });
  const events = new EventBus();
  const seen = [];
  events.on('quality:change', (e) => seen.push(e));
  events.on('config:change', (e) => seen.push(e));
  const c = new Config({ storage: createStorage(open), events });
  c.set('audio.volume', 0.5);
  c.set('audio.volume', 0.5);
  c.applyQuality('high');
  c.applyQuality('high');
  assert.deepEqual(seen, [{ key: 'audio.volume', value: 0.5, prev: undefined }, { quality: 'high', prev: 'medium' }]);
  assert.equal(c.knobs, TIER_KNOBS.high);
  assert.throws(() => c.applyQuality('best'), RangeError);
  const again = new Config({ storage: createStorage(open), events });
  assert.equal(again.get('audio.volume', 1), 0.5);
  assert.equal(again.get('nothing', 7), 7);
  map.set('marginal.settings', '[1,2]');
  assert.equal(new Config({ storage: createStorage(open), events }).get('0', 'default'), 'default');
});

test('terrain steps match Appendix A.2 and divide a 500 m tile; the LOD0 step is no knob', () => {
  assert.deepEqual(TIERS.map((t) => [TIER_KNOBS[t].terrainStep1, TIER_KNOBS[t].terrainStepFar]), [[25, 125], [10, 50], [10, 25], [10, 25]]);
  for (const t of TIERS) {
    assert.ok(!('terrainStep0' in TIER_KNOBS[t]), t);
    for (const k of ['terrainStep1', 'terrainStepFar']) assert.equal(500 % TIER_KNOBS[t][k], 0, `${t} ${k}`);
  }
});

test('tier table matches Appendix A.1, A.3 and A.4', () => {
  const rows = TIERS.map((t) => {
    const k = TIER_KNOBS[t];
    return [k.lod0Radius, k.lod1Radius, k.maxPixelRatio, k.maxPixels / 1e6, k.samples, k.shadowMapSize, k.shadowDistance, k.spotLights, k.pointLights];
  });
  assert.deepEqual(rows, [
    [150, 500, 1.5, 0.9, 0, 0, 0, 0, 0],
    [300, 900, 1.25, 1.5, 0, 1024, 160, 2, 2],
    [350, 1100, 1.5, 2.3, 0, 1024, 260, 4, 4],
    [500, 1500, 2, 4.2, 4, 1536, 320, 4, 4],
  ]);
});
