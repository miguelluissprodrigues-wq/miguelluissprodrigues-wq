/** Title pictures, stamps, lockup and words: they build at any size, keep to the palette, and the words fit their plates. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { INK } from '../../src/ui/brand/palette.js';
import { CARDS, LAYERS, cardMarkup, cardStyle, layersOf } from '../../src/ui/brand/cards.js';
import { lockup } from '../../src/ui/brand/lockup.js';
import { stamp } from '../../src/ui/brand/stamp.js';
import { TIPS, TITLE_STRINGS } from '../../src/ui/brand/strings.js';
import { CORE_STRINGS } from '../../src/core/strings.js';

const inks = new Set(Object.values(INK));

/** Well-formed, finite numbers, ids used and defined once, colours of the palette only. */
function sound(svg, what) {
  assert.doesNotMatch(svg, /NaN|undefined|null|Infinity|\[object/, what);
  const open = [];
  for (const [, end, tag, self] of svg.matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
    if (end) assert.equal(open.pop(), tag, what);
    else if (!self) open.push(tag);
  }
  assert.deepEqual(open, [], what);
  const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, what + ': ids');
  for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(id), `${what}: ${id}`);
  for (const [, paint] of svg.matchAll(/(?:fill|stroke|stop-color)="([^"]+)"/g)) {
    assert.ok(paint === 'none' || paint.startsWith('url(#') || inks.has(paint), `${what}: ${paint} is not an ink`);
  }
  assert.doesNotMatch(svg, /<(text|image|use|script|foreignObject)/, what);
}

test('the nine inks of GAME_DESIGN 7.1 are the first of the palette', () => {
  assert.deepEqual(Object.values(INK).slice(0, 9), ['#1F4E8C', '#8FB3E8', '#3B82F6', '#C4683F', '#2BA6A0', '#D9A441', '#F3EBD2', '#1B1B1D', '#FFFFFF']);
  assert.equal(inks.size, Object.keys(INK).length, 'no ink twice');
});

test('ten cards, four layers each, the same every time, small enough', () => {
  assert.equal(CARDS.length, 10);
  const all = CARDS.map(({ id }) => cardMarkup(id));
  sound(all.join(''), 'all cards on one page');
  CARDS.forEach(({ id, focus }, i) => {
    const layers = layersOf(id);
    assert.deepEqual(Object.keys(layers), LAYERS);
    for (const name of LAYERS) assert.ok(layers[name].length > 0, `${id} ${name}`);
    assert.equal(cardMarkup(id), all[i]);
    assert.ok(all[i].length < 45000, `${id}: ${all[i].length}`);
    assert.ok(focus > 640 && focus < 860);
  });
});

test('the figure stays in the picture at the three sizes', () => {
  for (const [w, h] of [[1280, 720], [932, 430], [430, 932]]) {
    for (const { id, focus } of CARDS) {
      const fx = Number(cardStyle(id).split(':')[1]);
      const tall = h > w;
      const k = tall ? (h * 0.76) / 720 : Math.max(w / 1280, h / 720);
      const left = tall ? w / 2 - fx * 1280 * k : (w - 1280 * k) / 2;
      const head = [left + (focus - 65) * k, left + (focus + 65) * k];
      assert.ok(head[0] > 0 && head[1] < w, `${id} at ${w} × ${h}`);
      if (tall) assert.ok(left <= 0 && left + 1280 * k >= w, 'no gap beside the picture');
    }
  }
});

test('stamps', () => {
  sound(CARDS.map(({ id }) => stamp(id)).join(''), 'stamps');
  assert.throws(() => stamp('nobody'));
  assert.throws(() => layersOf('nobody'));
});

test('the lockup: same shape at every size, the small form under 64 px', () => {
  const box = (svg) => svg.match(/viewBox="([^"]+)"/)[1];
  for (const height of [28, 44, 64, 140, 220]) {
    for (const tone of ['sunset', 'cream']) {
      const svg = lockup({ height, tone });
      sound(svg, `lockup ${height} ${tone}`);
      const [, , w, h] = box(svg).split(' ').map(Number);
      const [, width, high] = svg.match(/ width="(\d+)" height="(\d+)"/).map(Number);
      assert.equal(high, height);
      assert.ok(Math.abs(width / high - w / h) < 0.03);
      assert.match(svg, /aria-label="Cascais City — Costa do Sol"/);
    }
  }
  assert.equal(box(lockup({ height: 64 })), box(lockup({ height: 220 })));
  assert.equal(box(lockup({ height: 28 })), box(lockup({ height: 63 })));
  assert.notEqual(box(lockup({ height: 28 })), box(lockup({ height: 220 })));
  assert.throws(() => lockup({ tone: 'bogus' }), RangeError);
  for (const height of [-5, NaN, Infinity]) assert.throws(() => lockup({ height }), RangeError);
  assert.equal(lockup({ id: 'x' }), lockup({ id: 'x' }));
  sound(lockup() + lockup(), 'two on one page');
});

/** Width in em of a text in the widest font of the stacks (a system sans, about 0.56 em a letter, capitals 0.68). */
const widthOf = (text, capitals) => [...text].reduce((s, ch) => s + (/[ .,“”’:!'iíjlt]/.test(ch) ? 0.33 : capitals || /[A-ZÀ-Ý]/.test(ch) ? 0.71 : 0.57), 0);

test('the words fit the plate in both languages, on the narrowest phone too', async () => {
  // Sizes at 1280 × 720, where 1em of the card is 10 px, from the page itself: `#card .plate b` (the name) and `span` (the line)
  const page = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
  const size = (tag) => { const [, em, px] = page.match(new RegExp(`#card \\.plate ${tag}\\{[^}]*font-size:max\\(([\\d.]+)em,(\\d+)px\\)`)); return Math.max(em * 10, +px); };
  // [inner width of the plate, name size, line size] in px at 1280 × 720, 932 × 430 and 360 wide
  for (const [room, name, line] of [[440 - 44, size('b'), size('span')], [46 * 5.97 - 28, 16.1, 13], [360 - 8 * 5 - 20, 16, 13]]) {
    for (const lang of ['en', 'pt']) {
      for (const { id } of CARDS) {
        const words = TITLE_STRINGS[lang];
        assert.ok(widthOf(words.name[id], true) * name <= room * 1.02, `${words.name[id]} in ${room}`);
        assert.ok(widthOf(words.line[id]) * line <= room * 2, `${words.line[id]} in ${room}`);
      }
    }
  }
});

test('twelve tips and all words in both languages; no trace of the old name', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, p + k + '.') : [p + k]));
  assert.deepEqual(keys(TITLE_STRINGS.en), keys(TITLE_STRINGS.pt));
  assert.equal(TIPS, 12);
  for (const lang of ['en', 'pt']) {
    assert.equal(Object.keys(TITLE_STRINGS[lang].tips).length, TIPS);
    assert.equal(CORE_STRINGS[lang].title, TITLE_STRINGS[lang]);
    assert.doesNotMatch(JSON.stringify(CORE_STRINGS[lang]), /MARGINAL|Marginal Costa/);
  }
});
