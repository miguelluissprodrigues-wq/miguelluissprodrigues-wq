/** Where the parts of the display stand: GAME_DESIGN 7.2 and 7.17, docs/PHONE.md §2. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { RECTS, arrange, designSize, eastBottom, emOf, rectOf, southHeight } from '../../src/ui/layout.js';
import { controlRects } from '../../src/core/input/layout.js';

const none = { top: 0, right: 0, bottom: 0, left: 0 };
const inside = (r, w, h) => r.x >= 0 && r.y >= 0 && r.x + r.w <= w + 0.01 && r.y + r.h <= h + 0.01;
const meet = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('ten design pixels are one em, clamped between 0.4 and 2 of the design size', () => {
  assert.equal(emOf(1280, 720), 10);
  assert.equal(emOf(1920, 1080), 15);
  assert.equal(emOf(3840, 2160), 20);
  assert.equal(emOf(320, 180), 4);
  assert.equal(emOf(2560, 720), 10, 'a very wide view follows its height');
  assert.equal(emOf(390, 500), 390 / 72);
  assert.deepEqual(designSize(1280, 720), { w: 1280, h: 720 });
  assert.equal(Math.round(designSize(390, 490).w), 720);
});

test('at 1280 × 720 every block stands on its rectangle of the design', () => {
  for (const [id, r] of Object.entries(RECTS)) assert.deepEqual(rectOf(id, 1280, 720), { x: r.x, y: r.y, w: r.w, h: r.h }, id);
  assert.throws(() => rectOf('radar', 1280, 720), RangeError);
});

test('blocks keep their corner and stay inside at every shape and size', () => {
  for (const [w, h] of [[1920, 1080], [2560, 1080], [1024, 768], [844, 390], [640, 360], [3440, 1440]]) {
    const k = emOf(w, h) / 10;
    for (const id of Object.keys(RECTS)) assert.ok(inside(rectOf(id, w, h), w, h), `${id} at ${w} × ${h}`);
    const map = rectOf('chart', w, h);
    assert.ok(Math.abs(w - map.x - map.w - 24 * k) < 1e-6 && Math.abs(map.y - 24 * k) < 1e-6);
    const bar = rectOf('health', w, h);
    assert.ok(Math.abs(h - bar.y - bar.h - 24 * k) < 1e-6);
  }
  const notch = rectOf('health', 844, 390, { top: 0, right: 47, bottom: 21, left: 47 });
  assert.ok(notch.x > 47 && notch.y + notch.h < 390 - 21);
});

test('blocks that show together do not cover each other', () => {
  // The table of the design itself lets the weapon chip (from y 660) and the subtitles (down to y 664) share 4 px of height.
  const meet = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h - 4 && b.y < a.y + a.h - 4;
  const ids = Object.keys(RECTS).filter((id) => !['postal', 'slip', 'prompt'].includes(id));
  for (const a of ids) for (const b of ids) if (a < b) assert.ok(!meet(RECTS[a], RECTS[b]), a + ' and ' + b);
});

test('touch in a wide view: pause and map stand left of the tile map, the cluster keeps off pedals and plates', () => {
  const phones = [[844, 390, { top: 0, right: 47, bottom: 21, left: 47 }], [932, 430, { top: 0, right: 0, bottom: 21, left: 59 }], [915, 412, { ...none, left: 24 }], [750, 342, none], [667, 375, none], [640, 360, none]];
  for (const [w, h, inset] of phones) for (const size of [0.86, 1, 1.16]) for (const left of [false, true]) for (const scheme of ['buttons', 'stick']) {
    const what = `${w} × ${h} size ${size} left ${left} ${scheme}`;
    const o = { w, h, inset, touch: true, context: 'vehicle', scheme, size, left, off: ['interact'] };
    const a = arrange(o);
    assert.equal(a.mode, 'wide');
    const em = a.em;
    const mapLeft = w - inset.right - 24 * em;
    const right = parseFloat(a.vars['--touch-map-right']) + inset.right;
    assert.ok(w - right <= mapLeft - 7, what + ': the map button');
    assert.equal(parseFloat(a.vars['--touch-pause-right']), parseFloat(a.vars['--touch-map-right']) + 64);
    const shift = parseFloat(a.vars['--tape-shift']);
    assert.ok(w / 2 + 17 * em - shift <= w - right - 64 - 56 - 7, what + ': the tape ends before the pause button');
    assert.ok(w / 2 - 17 * em - shift >= inset.left + 34.4 * em, what + ': and begins after the objective');
    const { k } = a.cluster;
    const c = { w: 16 * em * k, h: 10 * em * k };
    c.x = w - a.cluster.right - c.w;
    c.y = h - a.cluster.bottom - c.h;
    assert.ok(inside(c, w, h), what + ': cluster inside');
    const rects = controlRects({ ...o, tall: false });
    for (const id of ['throttle', 'brake', 'handbrake', 'steerL', 'steerR', 'slider']) if (rects[id]) assert.ok(!meet(c, rects[id]), `${what}: cluster on ${id}`);
    const radio = { x: parseFloat(a.vars['--radio-left']), y: parseFloat(a.vars['--radio-top']), w: 262, h: 48 };
    assert.ok(inside(radio, w, h) && radio.y > inset.top + 2.4 * em + 78, what + ': the station stands under objective and health: ' + radio.y);
    for (const [id, r] of Object.entries(rects)) if (!['pause', 'map', 'cameraNext', 'enterExit', 'interact'].includes(id)) assert.ok(!meet(radio, r), `${what}: station on ${id}`);
    assert.ok(parseFloat(a.vars['--south-w']) >= 200, what);
  }
});

test('touch in a wide view: notes, words, station, cluster and controls keep apart, and at least one note always fits', () => {
  const phones = [[844, 390, { top: 0, right: 47, bottom: 21, left: 47 }], [932, 430, { top: 0, right: 0, bottom: 21, left: 59 }], [915, 412, { ...none, left: 24 }], [750, 342, none], [667, 375, none], [640, 360, none], [1024, 700, none]];
  for (const [w, h, inset] of phones) for (const size of [0.86, 1, 1.16]) for (const left of [false, true]) for (const scheme of ['buttons', 'stick']) for (const context of ['foot', 'vehicle']) {
    const what = `${w} × ${h} size ${size} left ${left} ${scheme} ${context}`;
    const off = ['interact'];
    const a = arrange({ w, h, inset, touch: true, context, scheme, size, left, off });
    const { em, vars } = a;
    const v = (name) => parseFloat(vars[name]);
    const map = v('--touch-map-right') + inset.right;
    const { top, bottom, card, gap } = a.notes;
    const most = Math.min(3, Math.floor((bottom - top + gap) / (card + gap)));
    assert.ok(most >= 1, `${what}: room for ${most} notes`);
    const south = southHeight(em);
    const boxes = {
      west: { x: inset.left + 2.4 * em, y: inset.top + 2.4 * em, w: 32 * em, h: 4.7 * em + 48 + em + 27 + em + 24 },
      east: { x: w - inset.right - 24 * em, y: inset.top + 2.4 * em, w: 21.6 * em, h: eastBottom(em, inset.top) - 21.6 * em * (1 - a.chart) - inset.top - 2.4 * em },
      tape: { x: w / 2 - 17 * em - v('--tape-shift'), y: inset.top + 2 * em, w: 34 * em, h: 6 * em },
      buttons: { x: w - map - 56 - (context === 'vehicle' ? 128 : 64), y: inset.top + 76, w: 56 + (context === 'vehicle' ? 128 : 64), h: 56 },
      notes: { x: v('--notes-left'), y: top, w: v('--notes-w'), h: most * (card + gap) - gap },
      south: { x: v('--south-x') - v('--south-w') / 2, y: h - v('--south-b') - south, w: v('--south-w'), h: south },
    };
    if (context === 'vehicle') {
      const { k } = a.cluster;
      boxes.cluster = { x: w - a.cluster.right - 16 * em * k, y: h - a.cluster.bottom - 10 * em * k, w: 16 * em * k, h: 10 * em * k };
      boxes.station = { x: v('--radio-left'), y: v('--radio-top'), w: v('--radio-w'), h: 48 };
    }
    for (const [id, r] of Object.entries(controlRects({ w, h, inset, tall: false, context, scheme, size, left, off }))) if (!['pause', 'map', 'cameraNext', 'enterExit'].includes(id)) boxes[id] = r;
    const ids = Object.keys(boxes);
    const shrink = (r) => ({ x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 });
    ids.forEach((p, i) => ids.slice(i + 1).forEach((q) => assert.ok(!meet(shrink(boxes[p]), shrink(boxes[q])), `${what}: ${p} on ${q} ${JSON.stringify([boxes[p], boxes[q]])}`)));
    assert.ok(21.6 * em * (1 - a.chart) <= 20, what + ': the map keeps its place');
    assert.ok(inside(boxes.notes, w, h) && inside(boxes.south, w, h), what);
  }
});

test('a fourth small button on the smallest phone: notes wait rather than lie on it', () => {
  const a = arrange({ w: 640, h: 360, inset: none, touch: true, context: 'vehicle', scheme: 'buttons', size: 1, left: false, off: [] });
  assert.equal(a.notes.bottom, a.notes.top);
});

test('desk and tall views need no such places', () => {
  assert.equal(arrange({ w: 1280, h: 720, inset: none, touch: false, context: 'vehicle' }).mode, 'desk');
  assert.equal(arrange({ w: 390, h: 520, inset: none, touch: true, context: 'vehicle' }).mode, 'tall');
  assert.equal(arrange({ w: 844, h: 390, inset: none, touch: true, context: 'foot', scheme: 'buttons', size: 1, left: false, off: [] }).cluster, null);
});
