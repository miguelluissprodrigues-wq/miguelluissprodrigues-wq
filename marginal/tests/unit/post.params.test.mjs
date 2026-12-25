/** Picture parameters: transitions, layers, checks. Tier table and glow size. SMAA patches. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Color } from 'three';
import { SMAAEdgesShader } from 'three/addons/shaders/SMAAShader.js';
import { PictureParams } from '../../src/gfx/params.js';
import { TIERS, bloomSize } from '../../src/gfx/tiers.js';
import { sharpFor } from '../../src/gfx/resolve.js';
import { patch, patchEdges } from '../../src/gfx/smaa.js';
import { TIER_KNOBS } from '../../src/core/config.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

test('a transition is monotonic, slow at both ends, and ends exactly on time', () => {
  const p = new PictureParams();
  p.set({ saturation: 0 }, { duration: 0.8 });
  assert.equal(p.now.saturation, 1);
  let last = 1;
  const steps = [];
  for (let i = 0; i < 8; i++) {
    p.step(0.1);
    assert.ok(p.now.saturation <= last);
    steps.push(last - p.now.saturation);
    last = p.now.saturation;
  }
  assert.equal(p.now.saturation, 0);
  assert.ok(steps[0] < steps[3] && steps[7] < steps[4]);
});

test('the frame rate does not change the course', () => {
  const [a, b] = [new PictureParams(), new PictureParams()];
  for (const p of [a, b]) p.set({ blur: 1 }, { duration: 1 });
  for (let i = 0; i < 30; i++) a.step(1 / 60);
  b.step(0.5);
  near(a.now.blur, b.now.blur);
  near(a.now.blur, 0.5);
});

test('turning round half way does not jump; repeating a target does not restart', () => {
  const p = new PictureParams();
  p.set({ vignette: 1 }, { duration: 1 });
  p.step(0.5);
  p.set({ vignette: 0 }, { duration: 1 });
  near(p.now.vignette, 0.5);
  for (let i = 0; i < 10; i++) {
    p.set({ vignette: 0 }, { duration: 1 });
    p.step(0.1001);
  }
  assert.equal(p.now.vignette, 0);
});

test('the same target can be asked for sooner, not later', () => {
  const p = new PictureParams();
  p.set({ fade: 1 }, { duration: 10 });
  p.step(1);
  for (let i = 0; i < 4; i++) {
    p.set({ fade: 1 }, { duration: 0.2 });
    p.set({ fade: 1 }, { duration: 10 });
    p.step(0.0501);
  }
  assert.equal(p.now.fade.amount, 1);
  p.reset({ duration: 10 });
  p.step(1);
  p.reset({ duration: 0.2 });
  p.step(0.21);
  assert.deepEqual([p.now.fade.amount, p.layers], [0, []]);
});

test('duration 0 applies at once', () => {
  const p = new PictureParams();
  p.set({ exposure: 0.5, fade: 1 }, { duration: 0 });
  assert.equal(p.now.exposure, 0.5);
  assert.deepEqual([p.now.fade.amount, p.now.fade.color.getHex()], [1, 0x000000]);
});

test('layers combine and leave one by one', () => {
  const p = new PictureParams();
  p.set({ saturation: 0.5, blur: 0.4, vignette: 0.2 }, { layer: 'ui', duration: 0 });
  p.set({ saturation: 0.5, blur: 0.2, vignette: 0.6 }, { layer: 'combat', duration: 0 });
  assert.deepEqual([p.now.saturation, p.now.blur, p.now.vignette], [0.25, 0.4, 0.6]);
  p.reset({ layer: 'ui', duration: 0.2 });
  assert.deepEqual(p.layers, ['ui', 'combat']);
  p.step(0.3);
  assert.deepEqual(p.layers, ['combat']);
  assert.deepEqual([p.now.saturation, p.now.blur], [0.5, 0.2]);
  p.reset({ layer: 'combat', duration: 0 });
  assert.deepEqual([p.layers, p.now.saturation, p.now.blur, p.now.vignette], [[], 1, 0, 0]);
  p.reset({ layer: 'nobody' });
});

test('a colour fades in as itself, moves smoothly, and lies over the one below', () => {
  const p = new PictureParams();
  p.set({ tint: { color: 0xff0000, amount: 1 } }, { layer: 'a', duration: 1 });
  p.step(0.25);
  assert.ok(p.now.tint.amount > 0 && p.now.tint.amount < 0.5);
  assert.equal(p.now.tint.color.getHex(), 0xff0000);
  p.step(1);
  p.set({ tint: { color: 0x0000ff, amount: 0.5 } }, { layer: 'b', duration: 0 });
  near(p.now.tint.amount, 1);
  near(p.now.tint.color.r, 0.5);
  near(p.now.tint.color.b, 0.5);
  p.set({ tint: null }, { layer: 'a', duration: 0 });
  assert.equal(p.now.tint.color.getHex(), 0x0000ff);
  near(p.now.tint.amount, 0.5);
});

test('nonsense is refused as a whole, ranges are clamped', () => {
  const p = new PictureParams();
  assert.throws(() => p.set({ blur: 1, sepia: 1 }, { duration: 0 }), /unknown parameter "sepia"/);
  assert.throws(() => p.set({ blur: NaN }), TypeError);
  assert.throws(() => p.set({ blur: 1 }, { duration: -1 }), RangeError);
  assert.equal(p.now.blur, 0);
  assert.deepEqual(p.layers, []);
  p.set({ blur: 7, saturation: -1 }, { duration: 0 });
  assert.deepEqual([p.now.blur, p.now.saturation], [1, 0]);
});

test('a colour alone is a colour at full amount; what is no colour is refused', () => {
  const p = new PictureParams();
  for (const [fade, hex, amount] of [['#ffffff', 0xffffff, 1], [new Color(0x336699), 0x336699, 1], [{ color: 0x336699 }, 0x336699, 1],
    [{ color: 'red', amount: 0.5 }, 0xff0000, 0.5], [0.4, 0x000000, 0.4], [null, null, 0]]) {
    p.reset({ duration: 0 });
    p.set({ fade }, { duration: 0 });
    assert.equal(p.now.fade.amount, amount);
    if (hex !== null) assert.equal(p.now.fade.color.getHex(), hex);
  }
  p.reset({ duration: 0 });
  for (const tint of ['nocolour', '#12', { color: 'nocolour', amount: 1 }, { color: null }, { color: -1 }, { color: NaN }, { color: {} },
    { amount: 0.5, colour: '#ff0000' }, { amount: '1' }, [1, 0, 0], undefined, true, NaN]) {
    assert.throws(() => p.set({ blur: 1, tint }, { duration: 0 }), { name: 'TypeError', message: /^post: tint/ });
  }
  assert.throws(() => p.set({ constructor: 1 }), /unknown parameter/);
  assert.deepEqual([p.now.blur, p.now.tint.amount, p.layers], [0, 0, []]);
});

test('all full rows of smoothing are one: its programs are compiled once', () => {
  assert.deepEqual(TIERS.high.smaa, TIERS.ultra.smaa);
});

test('every tier has a row; low has none; no tier above is cheaper than the one below', () => {
  assert.deepEqual(Object.keys(TIERS), Object.keys(TIER_KNOBS));
  assert.equal(TIERS.low, null);
  const rows = [TIERS.medium, TIERS.high, TIERS.ultra];
  for (const { ao, bloom, smaa } of rows) {
    assert.ok(ao.fade[0] < ao.fade[1] && ao.radius <= ao.maxRadius && ao.directions >= 1 && ao.steps >= 1);
    assert.ok(bloom.lines > 0 && bloom.day <= bloom.night);
    assert.ok(smaa.quick === true || (smaa.threshold > 0 && Number.isInteger(smaa.searchSteps)));
  }
  const cost = ({ ao }) => ao.directions * ao.steps;
  assert.ok(cost(rows[0]) < cost(rows[1]) && cost(rows[1]) < cost(rows[2]));
});

test('the glow image keeps its height, about a quarter to a half of the picture, in sides that halve evenly', () => {
  assert.deepEqual(bloomSize(1920, 1080, 256), { w: 512, h: 256 });
  assert.deepEqual(bloomSize(2233, 1030, 256), { w: 576, h: 256 });
  assert.deepEqual(bloomSize(1030, 2233, 256), { w: 256, h: 576 });
  assert.deepEqual(bloomSize(2732, 1536, 256), { w: 704, h: 384 });
  for (const [w, h] of [[2233, 1030], [932, 430], [1500, 692], [640, 360]]) {
    const s = bloomSize(w, h, 256);
    assert.ok(s.w % 64 === 0 && s.h % 64 === 0 && Math.abs(s.w / s.h / (w / h) - 1) < 0.15, `${w} x ${h}: ${s.w} x ${s.h}`);
  }
  assert.deepEqual(bloomSize(96, 54, 256), { w: 48, h: 27 });
  assert.deepEqual(bloomSize(2, 2, 256), { w: 1, h: 1 });
});

test('the SMAA patch finds every place in the installed library', () => {
  const edges = patchEdges(SMAAEdgesShader.fragmentShader);
  assert.equal(edges.match(/= seen\( texture2D/g).length, 7);
  assert.equal(edges.match(/texture2D\( colorTex/g).length, 7);
  assert.throws(() => patch('void main() {}', 'nothing', ''), /not found/);
  assert.throws(() => patchEdges('void main() {}'), /0 colour reads/);
  assert.throws(() => patchEdges(SMAAEdgesShader.fragmentShader.replace('= texture2D( colorTex', '= texture( colorTex')), /6 colour reads/);
});

test('sharpness comes with a smaller picture and stays bounded', () => {
  assert.equal(sharpFor(1), 0);
  assert.ok(sharpFor(0.95) > 0 && sharpFor(0.95) < sharpFor(0.8));
  assert.equal(sharpFor(0.65), sharpFor(0.75));
});
