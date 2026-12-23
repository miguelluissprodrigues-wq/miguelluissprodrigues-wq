/** Where the on-screen controls go: every size, scheme and hand, on every phone shape. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIZES, controlRects, deckHeight, layoutOf } from '../../src/core/input/layout.js';
import { fovForAspect } from '../../src/core/gfx/index.js';

const NONE = { top: 0, right: 0, bottom: 0, left: 0 };
// Width, height, safe areas: phones upright and on their side, with and without the bars of a browser, and tablets.
const TALL = [
  [360, 640, NONE], [360, 780, { ...NONE, top: 24 }], [390, 664, NONE], [390, 844, { ...NONE, top: 47, bottom: 34 }],
  [412, 915, { ...NONE, top: 24 }], [430, 932, { ...NONE, top: 59, bottom: 34 }], [768, 1024, NONE],
];
const WIDE = [
  [640, 320, NONE], [667, 375, NONE], [750, 342, { ...NONE, left: 47, right: 47 }], [844, 390, { ...NONE, left: 47, right: 47, bottom: 21 }],
  [915, 412, { ...NONE, left: 24 }], [932, 430, { ...NONE, left: 59, bottom: 21 }], [932, 430, { ...NONE, right: 59, bottom: 21 }],
  [780, 320, { ...NONE, left: 59, right: 59, bottom: 21 }], [1024, 768, NONE],
];
const DRIVING = ['throttle', 'brake', 'handbrake', 'steerL', 'steerR', 'slider'];

test('layout and deck height', () => {
  assert.deepEqual([layoutOf(800, 400), layoutOf(400, 400), layoutOf(399, 400)], ['wide', 'wide', 'tall']);
  assert.deepEqual([600, 664, 844, 932, 1024].map(deckHeight), [248, 252, 321, 348, 348]);
});

for (const [name, sizes, tall] of [['tall', TALL, true], ['wide', WIDE, false]]) {
  test(`${name}: nothing overlaps or leaves the safe area, every target is large enough`, () => {
    for (const [w, full, inset] of sizes) {
      const h = tall ? deckHeight(full) + inset.bottom : full;
      for (const context of ['vehicle', 'foot']) for (const scheme of ['buttons', 'stick']) for (const size of SIZES) for (const left of [false, true]) for (const off of [[], ['map']]) {
        const rects = controlRects({ w, h, inset, tall, context, scheme, size, left, off });
        const what = JSON.stringify({ w, full, context, scheme, size, left, off });
        const list = Object.entries(rects);
        assert.equal(rects.map === undefined, off.length > 0, what);
        for (const [id, r] of list) {
          const min = DRIVING.includes(id) ? 56 : 48;
          assert.ok(r.w >= min - 1e-6 && r.h >= min - 1e-6, `${id} is ${r.w.toFixed(1)} × ${r.h.toFixed(1)}: ${what}`);
          assert.ok(r.x >= inset.left && r.x + r.w <= w - inset.right + 1e-6, `${id} beside the safe area: ${what}`);
          assert.ok(r.y >= (tall ? 0 : inset.top) && r.y + r.h <= h - inset.bottom + 1e-6, `${id} above or below it: ${what}`);
          for (const [other, o] of list) {
            if (other <= id) continue;
            const dx = Math.max(o.x - r.x - r.w, r.x - o.x - o.w);
            const dy = Math.max(o.y - r.y - r.h, r.y - o.y - o.h);
            assert.ok(Math.max(dx, dy) >= 8 - 1e-6, `${id} and ${other} are ${Math.max(dx, dy).toFixed(1)} apart: ${what}`);
          }
        }
        if (context === 'foot') {
          assert.equal(!!rects.stick, tall, what);
          const middle = (r) => r.x + r.w / 2 - inset.left - (w - inset.left - inset.right) / 2;
          for (const id of ['jump', 'attack']) assert.ok(left ? middle(rects[id]) < 0 : middle(rects[id]) > 0, `${id} on the wrong side: ${what}`);
          if (tall) assert.ok(left ? middle(rects.stick) > 0 : middle(rects.stick) < 0, `the stick on the wrong side: ${what}`);
          continue;
        }
        // Under the thumbs: the accelerator outermost, left is left, and in the wide layout the middle of the view stays free.
        const pedals = left ? -1 : 1;
        assert.ok((rects.throttle.x - rects.brake.x) * pedals > 0, what);
        assert.ok(DRIVING.every((id) => !rects[id] || rects[id].w * rects[id].h <= rects.throttle.w * rects.throttle.h || id === 'slider'), 'the accelerator is the largest: ' + what);
        assert.ok(Math.abs(rects.handbrake.x - rects.brake.x) < 1e-6 && rects.handbrake.y < rects.brake.y, what);
        if (rects.steerL) assert.ok(rects.steerL.x < rects.steerR.x, what);
        if (!tall) for (const id of DRIVING) assert.ok(!rects[id] || rects[id].x + rects[id].w < w * 0.42 || rects[id].x > w * 0.58, `${id} covers the car: ${what}`);
      }
    }
  });
}

test('field of view: as given in a wide view, the width of a 16:9 picture below, at most 80 degrees', () => {
  assert.equal(fovForAspect(60, 2.1), 60);
  assert.equal(fovForAspect(60, 1.5), 60);
  const horizontal = (v, a) => 2 * Math.atan(Math.tan((v * Math.PI) / 360) * a);
  assert.ok(Math.abs(horizontal(fovForAspect(50, 1.2), 1.2) - horizontal(50, 16 / 9)) < 1e-9);
  assert.equal(fovForAspect(60, 0.7), 80);
  assert.equal(fovForAspect(100, 0.7), 100);
});
